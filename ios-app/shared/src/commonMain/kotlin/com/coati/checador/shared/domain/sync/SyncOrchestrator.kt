package com.coati.checador.shared.domain.sync

import com.coati.checador.shared.data.db.CoatiCheckDatabase
import com.coati.checador.shared.data.network.dto.AttendanceRecordDto
import com.coati.checador.shared.data.network.dto.AttendanceSyncRequest
import com.coati.checador.shared.data.network.dto.EmployeeDto
import com.coati.checador.shared.data.network.dto.EmployeeSyncRequest
import com.coati.checador.shared.data.network.dto.ForeignLocationPointDto
import com.coati.checador.shared.data.network.dto.ForeignLocationSyncRequest
import com.coati.checador.shared.data.network.isAuthError
import com.coati.checador.shared.domain.model.enums.SyncStatus
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.datetime.Clock

/**
 * Orquestador de sincronización offline-first.
 *
 * Orden idéntico al de los workers de la app Android:
 * 1. Subir empleados pendientes.
 * 2. Descargar work-assignments (configuración SITE / FOREIGN).
 * 3. Subir asistencias.
 * 4. Subir ubicaciones foráneas.
 *
 * Ante 401/403 refresca el token una vez por paso y reintenta.
 * Los registros marcan ERROR con tope de 10 reintentos (en las tablas
 * attendance y foreign locations el tope ya lo aplica la query; aquí se
 * marca el estado).
 */
class SyncOrchestrator(
    private val api: SyncApi,
    private val db: CoatiCheckDatabase,
    private val tokenStore: TokenStore,
    private val nowMillis: () -> Long = { Clock.System.now().toEpochMilliseconds() }
) {

    sealed class StepResult {
        data object Ok : StepResult()
        data class OkWithErrors(val count: Int, val lastError: String) : StepResult()
        data class Failed(val message: String) : StepResult()
        data class Skipped(val message: String) : StepResult()
    }

    class SyncReport(
        val employees: StepResult,
        val workAssignments: StepResult,
        val attendance: StepResult,
        val foreignLocations: StepResult
    ) {
        val hasHardFailure: Boolean
            get() = listOf(employees, workAssignments, attendance, foreignLocations)
                .any { it is StepResult.Failed }
    }

    fun cachedPositions(): List<String> =
        db.settings.getValue(positionsKey()).executeAsOneOrNull()?.value_
            ?.split('\n')?.filter { it.isNotBlank() } ?: emptyList()

    suspend fun refreshPositions(): List<String> = syncMutex.withLock {
        val bearer = tokenStore.getBearer() ?: throw IllegalStateException("Sin token de dispositivo")
        val positions = withTokenRefresh(bearer) { token -> api.getPositions(token) }
            .map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        db.settings.upsert(positionsKey(), positions.joinToString("\n"), nowMillis())
        return positions
    }

    fun clearCachedPositions() {
        db.settings.deleteByKey(positionsKey())
    }

    private fun positionsKey(): String =
        "nexora.positions.${db.devices.getCurrent().executeAsOneOrNull()?.id_local ?: "unregistered"}"

    private val syncMutex = Mutex()

    suspend fun syncAll(): SyncReport = syncMutex.withLock {
        SyncReport(
            syncEmployeeBatches(),
            downloadWorkAssignmentsUnlocked(),
            syncAttendanceBatches(),
            syncLocationBatches()
        )
    }

    suspend fun syncPendingEmployees(): StepResult = syncMutex.withLock { syncEmployeeBatches() }

    suspend fun downloadWorkAssignments(): StepResult = syncMutex.withLock { downloadWorkAssignmentsUnlocked() }

    suspend fun syncPendingAttendance(): StepResult = syncMutex.withLock { syncAttendanceBatches() }

    suspend fun syncPendingForeignLocations(): StepResult = syncMutex.withLock { syncLocationBatches() }

    private suspend fun syncEmployeeBatches(): StepResult =
        runBatches(db.employees.findPendingForSync().executeAsList(), ::syncEmployeeBatch)

    private suspend fun syncAttendanceBatches(): StepResult {
        val result = runBatches(db.attendance.getPendingForSync().executeAsList(), ::syncAttendanceBatch)
        refreshBreakMetadata()
        return result
    }

    private suspend fun syncLocationBatches(): StepResult =
        runBatches(db.foreignLocations.getPendingForSync().executeAsList(), ::syncLocationBatch)

    private suspend fun <T> runBatches(rows: List<T>, send: suspend (List<T>) -> StepResult): StepResult {
        if (rows.isEmpty()) return StepResult.Skipped("Sin registros pendientes")
        var errors = 0
        var lastError: String? = null
        for (batch in rows.chunked(100)) {
            when (val result = send(batch)) {
                is StepResult.Failed -> return result
                is StepResult.OkWithErrors -> {
                    errors += result.count
                    lastError = result.lastError
                }
                else -> Unit
            }
        }
        return stepResultFrom(errors, lastError)
    }

    // =========================================================
    // PASO 1: EMPLEADOS
    // =========================================================

    private suspend fun syncEmployeeBatch(pending: List<com.coati.checador.shared.data.db.Employees>): StepResult {

        val bearer = tokenStore.getBearer()
            ?: return StepResult.Failed("Sin token de dispositivo")

        val request = EmployeeSyncRequest(
            employees = pending.map { row ->
                EmployeeDto(
                    idLocal = row.id_local,
                    employeeCode = row.employee_code,
                    firstName = row.first_name,
                    lastNamePaternal = row.last_name_paternal,
                    lastNameMaternal = row.last_name_maternal,
                    fullName = row.full_name,
                    rfc = row.rfc,
                    curp = row.curp,
                    nss = row.nss,
                    department = row.department,
                    isActive = row.is_active
                )
            }
        )

        return try {
            val response = withTokenRefresh(bearer) { token ->
                api.syncEmployees(token, request)
            }
            db.transaction {
                for (synced in response.synced) {
                    db.employees.updateSyncResult(
                        sync_status = SyncStatus.SYNCED,
                        id_remote = synced.idRemote,
                        updated_at = nowMillis(),
                        id_local = synced.idLocal
                    )
                }
                for (error in response.errors) {
                    db.employees.updateSyncStatus(
                        sync_status = SyncStatus.ERROR,
                        id_local = error.idLocal
                    )
                }
            }
            if (response.errors.isEmpty()) {
                StepResult.Ok
            } else {
                StepResult.OkWithErrors(
                    response.errors.size,
                    response.errors.last().error
                )
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (e: Exception) {
            markEmployeesError(pending.map { it.id_local })
            StepResult.Failed("employees/sync: ${e.message}")
        }
    }

    private fun markEmployeesError(ids: List<String>) = db.transaction {
        for (id in ids) {
            db.employees.updateSyncStatus(
                sync_status = SyncStatus.ERROR,
                id_local = id
            )
        }
    }

    // =========================================================
    // PASO 2: WORK ASSIGNMENTS
    // =========================================================

    private suspend fun downloadWorkAssignmentsUnlocked(): StepResult {
        val bearer = tokenStore.getBearer()
            ?: return StepResult.Failed("Sin token de dispositivo")

        return try {
            val response = withTokenRefresh(bearer) { token ->
                api.getEmployeeWorkAssignments(token)
            }
            var inserted = 0
            var ignored = 0
            db.transaction {
                db.workSites.deleteAll()
                for ((employeeId, department) in response.departments) {
                    db.employees.updateDepartment(department, nowMillis(), employeeId)
                }
                for (assignment in response.assignments) {
                    // FK hacia employees: solo se insertan asignaciones de
                    // empleados que existen localmente.
                    val exists = db.employees.findById(assignment.employeeIdLocal)
                        .executeAsOneOrNull() != null
                    if (!exists) {
                        ignored++
                        continue
                    }
                    assignment.department?.let { department ->
                        db.employees.updateDepartment(department, nowMillis(), assignment.employeeIdLocal)
                    }
                    db.workSites.insertOrReplace(
                        employee_id = assignment.employeeIdLocal,
                        weekday = assignment.weekday.toLong(),
                        work_mode = assignment.workMode,
                        site_id = assignment.siteId,
                        site_name = assignment.siteName,
                        updated_at = nowMillis()
                    )
                    inserted++
                }
            }
            if (ignored == 0) {
                StepResult.Ok
            } else {
                StepResult.OkWithErrors(ignored, "$ignored asignaciones sin empleado local")
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (e: Exception) {
            StepResult.Failed("employees/work-assignments: ${e.message}")
        }
    }

    // =========================================================
    // PASO 3: ASISTENCIAS
    // =========================================================

    private suspend fun syncAttendanceBatch(pending: List<com.coati.checador.shared.data.db.Attendance_records>): StepResult {

        val bearer = tokenStore.getBearer()
            ?: return StepResult.Failed("Sin token de dispositivo")

        val request = AttendanceSyncRequest(
            records = pending.map { row ->
                AttendanceRecordDto(
                    idLocal = row.id_local,
                    employeeId = row.employee_id,
                    eventType = row.event_type,
                    occurredAt = row.occurred_at,
                    latitude = row.latitude,
                    longitude = row.longitude,
                    accuracyM = row.accuracy_m?.toFloat(),
                    altitudeM = row.altitude_m,
                    faceConfidence = row.face_confidence?.toFloat(),
                    siteId = row.site_id
                )
            }
        )

        return try {
            val response = withTokenRefresh(bearer) { token ->
                api.syncAttendance(token, request)
            }
            db.transaction {
                for (synced in response.synced) {
                    db.attendance.updateSyncResult(
                        sync_status = SyncStatus.SYNCED,
                        id_remote = synced.idRemote,
                        id_local = synced.idLocal
                    )
                    db.attendance.updateBreakMetadata(synced.breakKind, synced.breakNumber?.toLong(), synced.idLocal)
                }
                for (error in response.errors) {
                    db.attendance.updateSyncError(
                        sync_status = SyncStatus.ERROR,
                        last_error = error.error,
                        id_local = error.idLocal
                    )
                }
            }
            stepResultFrom(response.errors.size, response.errors.lastOrNull()?.error)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (e: Exception) {
            StepResult.Failed("attendance/sync: ${e.message}")
        }
    }

    private suspend fun refreshBreakMetadata() {
        val ids = db.attendance.getRecent(500).executeAsList().map { it.id_local }
        if (ids.isEmpty()) return
        val bearer = tokenStore.getBearer() ?: return
        try {
            val metadata = withTokenRefresh(bearer) { token -> api.getAttendanceMetadata(token, ids) }
            db.transaction {
                for (item in metadata) {
                    db.attendance.updateBreakMetadata(item.breakKind, item.breakNumber?.toLong(), item.idLocal)
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
        }
    }

    // =========================================================
    // PASO 4: UBICACIONES FORÁNEAS
    // =========================================================

    private suspend fun syncLocationBatch(pending: List<com.coati.checador.shared.data.db.Foreign_location_points>): StepResult {

        val bearer = tokenStore.getBearer()
            ?: return StepResult.Failed("Sin token de dispositivo")

        val request = ForeignLocationSyncRequest(
            points = pending.map { row ->
                ForeignLocationPointDto(
                    idLocal = row.id_local,
                    employeeId = row.employee_id,
                    workDate = row.work_date,
                    occurredAt = row.occurred_at,
                    latitude = row.latitude,
                    longitude = row.longitude,
                    accuracyM = row.accuracy_m?.toFloat(),
                    altitudeM = row.altitude_m,
                    deviceId = row.device_id
                )
            }
        )

        return try {
            val response = withTokenRefresh(bearer) { token ->
                api.syncForeignLocations(token, request)
            }
            db.transaction {
                for (synced in response.synced) {
                    db.foreignLocations.updateSyncResult(
                        sync_status = SyncStatus.SYNCED,
                        id_remote = synced.idRemote,
                        id_local = synced.idLocal
                    )
                }
                for (error in response.errors) {
                    db.foreignLocations.updateSyncError(
                        sync_status = SyncStatus.ERROR,
                        last_error = error.error,
                        id_local = error.idLocal
                    )
                }
            }
            stepResultFrom(response.errors.size, response.errors.lastOrNull()?.error)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (e: Exception) {
            StepResult.Failed("attendance/location/sync: ${e.message}")
        }
    }

    // =========================================================
    // HELPERS
    // =========================================================

    private fun stepResultFrom(errorCount: Int, lastError: String?): StepResult =
        if (errorCount == 0) {
            StepResult.Ok
        } else {
            StepResult.OkWithErrors(errorCount, lastError ?: "Error desconocido")
        }

    /**
     * Ejecuta [block] con el token actual; si el servidor responde 401/403,
     * refresca el token una vez y reintenta.
     */
    private suspend fun <T> withTokenRefresh(
        bearer: String,
        block: suspend (String) -> T
    ): T {
        return try {
            block(bearer)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (e: Exception) {
            if (!e.isAuthError()) throw e
            val refreshed = api.refreshToken(bearer).authToken
            tokenStore.setBearer("Bearer $refreshed")
            block("Bearer $refreshed")
        }
    }
}
