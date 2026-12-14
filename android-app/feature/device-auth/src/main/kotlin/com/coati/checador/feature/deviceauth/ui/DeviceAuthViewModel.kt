package com.coati.checador.feature.deviceauth.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.coati.checador.core.common.Result
import com.coati.checador.core.network.DEFAULT_SERVER_URL
import com.coati.checador.feature.deviceauth.domain.model.Device
import com.coati.checador.feature.deviceauth.domain.usecase.ObserveDeviceUseCase
import com.coati.checador.feature.deviceauth.domain.usecase.RegisterDeviceUseCase
import com.coati.checador.feature.deviceauth.domain.usecase.VerifyDeviceTokenUseCase
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class DeviceAuthViewModel @Inject constructor(
    private val observeDevice: ObserveDeviceUseCase,
    private val registerDevice: RegisterDeviceUseCase,
    private val employeeDao: com.coati.checador.core.database.dao.EmployeeDao,
    private val appSettings: com.coati.checador.core.database.dao.AppSettingDao,
    private val apiFactory: com.coati.checador.core.network.CoatiApiServiceFactory,
    private val faceDao: com.coati.checador.core.database.dao.EmployeeFaceProfileDao,
    private val verifyToken: VerifyDeviceTokenUseCase
) : ViewModel() {

    private val _state = MutableStateFlow(DeviceAuthUiState())
    val state: StateFlow<DeviceAuthUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            observeDevice().collect { device ->
                _state.update { it.copy(device = device) }
                if (device?.isRegistered == true && !_state.value.isLoading) {
                    val workers = employeeDao.getAllActive()
                    val ready = workers.any { faceDao.countActiveByEmployee(it.idLocal) > 0 }
                    if(ready) _state.update { it.copy(destination="attendance") }
                    else {
                        try {
                            val token=appSettings.getValue(com.coati.checador.core.database.entity.AppSettingEntity.KEY_AUTH_TOKEN).orEmpty()
                            val url=appSettings.getValue(com.coati.checador.core.database.entity.AppSettingEntity.KEY_API_BASE_URL)
                            apiFactory.create(url).getEmployeeProfile("Bearer "+token)
                            _state.update { it.copy(destination="registro_empleado") }
                        } catch(cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
                        catch(e: Exception) { _state.update { it.copy(errorMessage="Ingresa tu código personal para completar la vinculación.") } }
                    }
                }
            }
        }
    }

    fun updateDeviceName(value: String) {
        _state.update { it.copy(deviceName = value, successMessage = null, errorMessage = null) }
    }

    fun updateApiBaseUrl(value: String) {
        _state.update { it.copy(apiBaseUrl = value, successMessage = null, errorMessage = null) }
    }

    fun updateEnrollmentCode(value: String) {
        _state.update { it.copy(enrollmentCode = value, successMessage = null, errorMessage = null) }
    }

    fun enroll() {
        val current = _state.value
        if(current.isLoading) return
        if (!current.enrollmentCode.trim().uppercase().startsWith("NX-")) { _state.update { it.copy(errorMessage="Pide a tu empresa tu código personal de enrolamiento") }; return }
        if (current.enrollmentCode.isBlank()) {
            _state.update { it.copy(errorMessage = "El código de enrolamiento es obligatorio") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, successMessage = null, errorMessage = null) }
            val fingerprint = android.os.Build.FINGERPRINT.take(64).ifBlank { android.os.Build.MODEL }
            when (val result = registerDevice.enroll(android.os.Build.MODEL, fingerprint, current.enrollmentCode.trim(), DEFAULT_SERVER_URL)) {
                is Result.Success -> _state.update { it.copy(isLoading = false, device = result.data, successMessage = "Celular vinculado", destination = "registro_empleado") }
                is Result.Error -> _state.update { it.copy(isLoading = false, errorMessage = result.message ?: "No se pudo asociar el celular") }
                is Result.Loading -> Unit
            }
        }
    }

    fun register() {
        val current = _state.value
        if (current.deviceName.isBlank()) {
            _state.update { it.copy(errorMessage = "El nombre del dispositivo es obligatorio") }
            return
        }
        if (current.apiBaseUrl.isBlank()) {
            _state.update { it.copy(errorMessage = "La URL del servidor es obligatoria") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, successMessage = null, errorMessage = null) }
            val fingerprint = android.os.Build.FINGERPRINT
                .take(64)
                .ifBlank { android.os.Build.MODEL }
            when (val result = registerDevice(current.deviceName, fingerprint, current.apiBaseUrl)) {
                is Result.Success -> _state.update {
                    it.copy(
                        isLoading = false,
                        device = result.data,
                        successMessage = "Dispositivo registrado correctamente"
                    )
                }
                is Result.Error -> _state.update {
                    it.copy(
                        isLoading = false,
                        errorMessage = result.message ?: "Error al registrar el dispositivo"
                    )
                }
                is Result.Loading -> Unit
            }
        }
    }

    fun verifyCurrentToken() {
        val apiUrl = _state.value.apiBaseUrl
        if (apiUrl.isBlank()) {
            _state.update { it.copy(errorMessage = "Ingresa la URL del servidor para verificar") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, successMessage = null, errorMessage = null) }
            when (val result = verifyToken(apiUrl)) {
                is Result.Success -> _state.update {
                    it.copy(
                        isLoading = false,
                        successMessage = if (result.data) "Token valido" else "Token invalido o expirado"
                    )
                }
                is Result.Error -> _state.update {
                    it.copy(
                        isLoading = false,
                        errorMessage = result.message ?: "No se pudo verificar el token"
                    )
                }
                is Result.Loading -> Unit
            }
        }
    }
}

data class DeviceAuthUiState(
    val destination: String? = null,
    val isLoading: Boolean = false,
    val device: Device? = null,
    val deviceName: String = "",
    val apiBaseUrl: String = DEFAULT_SERVER_URL,
    val enrollmentCode: String = "",
    val successMessage: String? = null,
    val errorMessage: String? = null
)
