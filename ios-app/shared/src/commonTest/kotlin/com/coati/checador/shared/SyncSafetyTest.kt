package com.coati.checador.shared

import com.coati.checador.shared.data.db.CoatiCheckDatabase
import com.coati.checador.shared.data.db.CoatiDatabase
import com.coati.checador.shared.data.db.insertAttendance
import com.coati.checador.shared.data.db.insertEmployee
import com.coati.checador.shared.data.network.dto.*
import com.coati.checador.shared.domain.model.AttendanceRecord
import com.coati.checador.shared.domain.model.Employee
import com.coati.checador.shared.domain.model.enums.SyncStatus
import com.coati.checador.shared.domain.sync.SyncApi
import com.coati.checador.shared.domain.sync.SyncOrchestrator
import com.coati.checador.shared.domain.sync.TokenStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertTrue

class SyncSafetyTest {
    private class Api : SyncApi {
        val batches = mutableListOf<List<String>>()
        var cancel = false
        var failureOnCall: Int? = null

        override suspend fun syncEmployees(bearerToken: String, request: EmployeeSyncRequest): EmployeeSyncResponse {
            if (cancel) throw CancellationException("cancelled")
            batches.add(request.employees.map { it.idLocal })
            if (batches.size == failureOnCall) throw IllegalStateException("offline")
            delay(10)
            return EmployeeSyncResponse(synced = request.employees.map { EmployeeSyncedDto(it.idLocal, "remote-${it.idLocal}") })
        }

        override suspend fun getPositions(bearerToken: String) = emptyList<String>()
        override suspend fun getAttendanceMetadata(bearerToken: String, ids: List<String>) = emptyList<AttendanceSyncedItem>()
        override suspend fun getEmployeeWorkAssignments(bearerToken: String) = EmployeeWorkAssignmentsResponse(emptyList())
        override suspend fun syncAttendance(bearerToken: String, request: AttendanceSyncRequest) = AttendanceSyncResponse()
        override suspend fun syncForeignLocations(bearerToken: String, request: ForeignLocationSyncRequest) = ForeignLocationSyncResponse()
        override suspend fun refreshToken(bearerToken: String) = DeviceTokenRefreshResponse("new-token")
    }

    private val tokens = object : TokenStore {
        override fun getBearer() = "Bearer token"
        override fun setBearer(rawToken: String) = Unit
    }

    private fun employee(id: String) = Employee(
        idLocal = id, employeeCode = id, firstName = "Nombre", lastNamePaternal = "Apellido",
        lastNameMaternal = "", fullName = "Nombre Apellido", rfc = "", curp = "", nss = "",
        department = "", createdAt = 1000, updatedAt = 1000, syncStatus = SyncStatus.PENDING
    )

    @Test
    fun overlappingSyncsDoNotSendEmployeesTwice() = runTest {
        val driver = createTestDriver()
        try {
            val db = CoatiCheckDatabase(driver)
            db.insertEmployee(employee("employee"))
            val api = Api()
            val sync = SyncOrchestrator(api, db, tokens)
            val results = listOf(async { sync.syncPendingEmployees() }, async { sync.syncAll() }).awaitAll()
            assertEquals(2, results.size)
            assertEquals(listOf(listOf("employee")), api.batches)
        } finally {
            driver.close()
        }
    }

    @Test
    fun requestsAreBatchedAndEveryEmployeeIsAcknowledged() = runTest {
        val driver = createTestDriver()
        try {
            val db = CoatiCheckDatabase(driver)
            db.transaction { repeat(205) { db.insertEmployee(employee("e-$it")) } }
            val api = Api()
            assertIs<SyncOrchestrator.StepResult.Ok>(SyncOrchestrator(api, db, tokens).syncPendingEmployees())
            assertEquals(listOf(100, 100, 5), api.batches.map { it.size })
            assertEquals(205, api.batches.flatten().distinct().size)
            assertEquals(0L, db.employees.countPendingToSync().executeAsOne())
        } finally {
            driver.close()
        }
    }

    @Test
    fun failedLaterBatchDoesNotUndoAcknowledgedRows() = runTest {
        val driver = createTestDriver()
        try {
            val db = CoatiCheckDatabase(driver)
            db.transaction { repeat(205) { db.insertEmployee(employee("e-$it")) } }
            val api = Api().apply { failureOnCall = 2 }
            assertIs<SyncOrchestrator.StepResult.Failed>(SyncOrchestrator(api, db, tokens).syncPendingEmployees())
            assertEquals(100, db.employees.findBySyncStatus(SyncStatus.SYNCED).executeAsList().size)
            assertEquals(105L, db.employees.countPendingToSync().executeAsOne())
        } finally {
            driver.close()
        }
    }

    @Test
    fun cancellationDoesNotMarkEmployeeAsErrorAndReleasesLock() = runTest {
        val driver = createTestDriver()
        try {
            val db = CoatiCheckDatabase(driver)
            db.insertEmployee(employee("employee"))
            val api = Api().apply { cancel = true }
            val sync = SyncOrchestrator(api, db, tokens)
            assertFailsWith<CancellationException> { sync.syncPendingEmployees() }
            assertEquals(SyncStatus.PENDING, db.employees.findById("employee").executeAsOne().sync_status)
            api.cancel = false
            assertIs<SyncOrchestrator.StepResult.Ok>(sync.syncPendingEmployees())
        } finally {
            driver.close()
        }
    }

    @Test
    fun updatingEmployeeAndMigratingIndexesPreservesRelatedData() {
        val driver = createTestDriver()
        try {
            driver.execute(null, "PRAGMA foreign_keys = ON", 0)
            val db = CoatiCheckDatabase(driver)
            val original = employee("employee")
            db.insertEmployee(original)
            db.faceProfiles.insertOrReplace("profile", "employee", byteArrayOf(1, 2, 3), "model", 1.0, 1000, true)
            db.insertAttendance(AttendanceRecord(
                idLocal = "attendance", employeeId = "employee", eventType = "CLOCK_IN",
                occurredAt = 1000, createdAt = 1000, syncStatus = SyncStatus.PENDING
            ))
            db.insertEmployee(original.copy(fullName = "Actualizado"))
            assertEquals("Actualizado", db.employees.findById("employee").executeAsOne().full_name)
            assertEquals(1L, db.faceProfiles.countActiveByEmployee("employee").executeAsOne())
            assertEquals("attendance", db.attendance.getRecent(1).executeAsOne().id_local)
            for (index in listOf("index_employees_id_remote", "index_employees_employee_code", "index_employees_active_full_name", "index_attendance_records_occurred_at")) {
                driver.execute(null, "DROP INDEX $index", 0)
            }
            CoatiDatabase.Schema.migrate(driver, 2, 3)
            assertEquals(1L, db.faceProfiles.countActiveByEmployee("employee").executeAsOne())
            assertTrue(db.attendance.getRecent(1).executeAsList().isNotEmpty())
        } finally {
            driver.close()
        }
    }
}
