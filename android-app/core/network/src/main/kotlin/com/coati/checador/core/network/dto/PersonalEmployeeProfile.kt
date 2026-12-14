package com.coati.checador.core.network.dto

import kotlinx.serialization.Serializable

@Serializable
data class PersonalEmployeeProfile(
    val id_remote: String,
    val id_local: String,
    val employee_code: String,
    val first_name: String?,
    val last_name_paternal: String?,
    val last_name_maternal: String?,
    val rfc: String?,
    val curp: String?,
    val nss: String?,
    val phone: String?,
    val department: String?,
    val mobile_profile_completed: Boolean = false
)

@Serializable
data class PersonalEmployeeSaveResult(val saved: Boolean, val employee_code: String)
