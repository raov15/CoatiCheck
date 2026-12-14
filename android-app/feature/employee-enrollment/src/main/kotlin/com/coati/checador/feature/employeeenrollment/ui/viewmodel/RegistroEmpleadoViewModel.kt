package com.coati.checador.feature.employeeenrollment.ui.viewmodel

import com.coati.checador.core.database.dao.AppSettingDao
import com.coati.checador.core.database.entity.AppSettingEntity
import com.coati.checador.core.network.CoatiApiServiceFactory
import kotlinx.coroutines.CancellationException
import android.graphics.Bitmap
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.coati.checador.core.common.Result
import com.coati.checador.core.database.model.SyncStatus
import com.coati.checador.feature.employeeenrollment.domain.model.Empleado
import com.coati.checador.feature.employeeenrollment.domain.model.ResultadoValidacionRostro
import com.coati.checador.feature.employeeenrollment.domain.model.ResultadoVerificacion
import com.coati.checador.feature.employeeenrollment.domain.usecase.RegistrarEmpleadoUseCase
import com.coati.checador.feature.employeeenrollment.domain.usecase.VerificarIdentidadUseCase
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import timber.log.Timber
import java.util.UUID
import javax.inject.Inject

/**
 * ViewModel del flujo de registro de empleado.
 *
 * Gestiona el estado de la UI a través de [EstadoRegistro] expuesto
 * como [StateFlow] inmutable para las pantallas Compose.
 *
 * Sigue MVVM + UseCase: no tiene acceso directo a Room ni a servicios,
 * solo se comunica con los casos de uso de la capa de dominio.
 */
@HiltViewModel
class RegistroEmpleadoViewModel @Inject constructor(
    private val registrarEmpleadoUseCase: RegistrarEmpleadoUseCase,
    private val appSettingDao: AppSettingDao,
    private val deviceDao: com.coati.checador.core.database.dao.DeviceDao,
    private val apiServiceFactory: CoatiApiServiceFactory,
    private val verificarIdentidadUseCase: VerificarIdentidadUseCase
) : ViewModel() {

    private val _estado = MutableStateFlow(EstadoRegistro())
    val estado: StateFlow<EstadoRegistro> = _estado.asStateFlow()

    private var assignedProfile: com.coati.checador.core.network.dto.PersonalEmployeeProfile? = null
    init { cargarCargos(); cargarPerfil() }
    private fun cargarPerfil() {
        viewModelScope.launch {
            _estado.update { it.copy(cargando=true) }
            try {
                val token = appSettingDao.getValue(AppSettingEntity.KEY_AUTH_TOKEN).orEmpty()
                val url = appSettingDao.getValue(AppSettingEntity.KEY_API_BASE_URL)
                val profile = apiServiceFactory.create(url).getEmployeeProfile("Bearer " + token)
                assignedProfile = profile
                _estado.update { it.copy(nombre=profile.first_name.orEmpty(),apellidoPaterno=profile.last_name_paternal.orEmpty(),apellidoMaterno=profile.last_name_maternal.orEmpty(),rfc=profile.rfc.orEmpty(),curp=profile.curp.orEmpty(),nss=profile.nss.orEmpty(),departamento=profile.department.orEmpty(),codigoEmpleado=profile.employee_code,perfilListo=true,cargando=false) }
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (e: Exception) { _estado.update { it.copy(cargando=false,errorGeneral="No se pudo cargar tu perfil. Revisa tu conexión o pide a tu empresa verificar el código.") } }
        }
    }

    fun cargarCargos() {
        viewModelScope.launch {
            val cached = appSettingDao.getValue("nexora.positions").orEmpty().split('\n').filter { it.isNotBlank() }
            _estado.update { it.copy(cargosDisponibles = cached) }
            try {
                val token = appSettingDao.getValue(AppSettingEntity.KEY_AUTH_TOKEN).orEmpty()
                if (token.isBlank()) return@launch
                val url = appSettingDao.getValue(AppSettingEntity.KEY_API_BASE_URL)
                val roles = apiServiceFactory.create(url).getPositions("Bearer " + token)
                appSettingDao.upsert(AppSettingEntity(key="nexora.positions",value=roles.joinToString("\n"),updatedAt=System.currentTimeMillis()))
                _estado.update { it.copy(cargosDisponibles = roles) }
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (error: Exception) { if (cached.isEmpty()) _estado.update { it.copy(errorGeneral="Conecta a internet para descargar los cargos configurados por el administrador") } }
        }
    }

    // ─── Actualización de campos del formulario ─────────────────────────────────

    fun actualizarNombre(valor: String) {
        _estado.update {
            it.copy(
                nombre = valor,
                errorNombre = null
            )
        }
    }

    fun actualizarApellidoPaterno(valor: String) {
        _estado.update {
            it.copy(
                apellidoPaterno = valor,
                errorApellidoPaterno = null
            )
        }
    }

    fun actualizarApellidoMaterno(valor: String) {
        _estado.update {
            it.copy(
                apellidoMaterno = valor,
                errorApellidoMaterno = null
            )
        }
    }

    fun actualizarRfc(valor: String) {
        _estado.update {
            it.copy(
                rfc = valor.uppercase().trim(),
                errorRfc = null
            )
        }
    }

    fun actualizarCurp(valor: String) {
        _estado.update {
            it.copy(
                curp = valor.uppercase().trim(),
                errorCurp = null
            )
        }
    }

    fun actualizarNss(valor: String) {
        _estado.update {
            it.copy(
                nss = valor.filter { c -> c.isDigit() }.take(11),
                errorNss = null
            )
        }
    }

    fun actualizarCodigo(valor: String) {
        _estado.update {
            it.copy(
                codigoEmpleado = valor,
                errorCodigo = null
            )
        }
    }

    fun actualizarDepartamento(valor: String) {
        _estado.update {
            it.copy(
                departamento = valor,
                errorDepartamento = null
            )
        }
    }
    
    // ─── Flujo de captura facial ─────────────────────────────────────────────────

    fun iniciarCapturaCamara() {
        Timber.d("RegistroEmpleadoViewModel: navegando a captura de cámara")
        _estado.update { it.copy(mostrarCamara = true, errorCaptura = null) }
    }

    fun cancelarCapturaCamara() {
        _estado.update { it.copy(mostrarCamara = false) }
    }

    /**
     * Procesa el resultado de la captura facial.
     * Si es válido, lanza la verificación anti-duplicados en background.
     */
    fun procesarResultadoCaptura(
        resultado: ResultadoValidacionRostro,
        bitmap: Bitmap?
    ) {
        when (resultado) {
            is ResultadoValidacionRostro.Valido -> {
                Timber.i("RegistroEmpleadoViewModel: rostro válido, calidad=${resultado.puntuacionCalidad}")
                _estado.update {
                    it.copy(
                        mostrarCamara = false,
                        bitmapRostro = bitmap,
                        rostroCapturado = true,
                        errorCaptura = null,
                        mensajeCaptura = "Rostro capturado correctamente"
                    )
                }
                // Verificar anti-duplicados en paralelo
                if (bitmap != null) verificarDuplicado(bitmap)
            }

            ResultadoValidacionRostro.SinRostro -> {
                _estado.update {
                    it.copy(errorCaptura = "No se detectó ningún rostro. Intenta de nuevo.")
                }
            }

            is ResultadoValidacionRostro.MultiplesRostros -> {
                _estado.update {
                    it.copy(errorCaptura = "Se detectaron ${resultado.cantidad} rostros. Asegúrate de estar solo frente a la cámara.")
                }
            }

            ResultadoValidacionRostro.IluminacionInsuficiente -> {
                _estado.update {
                    it.copy(errorCaptura = "Iluminación insuficiente. Busca un lugar con más luz.")
                }
            }

            ResultadoValidacionRostro.PosicionInvalida -> {
                _estado.update {
                    it.copy(errorCaptura = "Centra tu rostro y mira directo a la cámara.")
                }
            }

            is ResultadoValidacionRostro.Error -> {
                Timber.e("RegistroEmpleadoViewModel: error en captura: ${resultado.mensaje}")
                _estado.update {
                    it.copy(errorCaptura = "Error al procesar la imagen: ${resultado.mensaje}")
                }
            }
        }
    }

    private fun verificarDuplicado(bitmap: Bitmap) {
        viewModelScope.launch {
            Timber.d("RegistroEmpleadoViewModel: verificando identidad 1:N")
            _estado.update { it.copy(verificandoIdentidad = true) }

            when (val resultado = verificarIdentidadUseCase(bitmap)) {
                ResultadoVerificacion.NoEncontrado -> {
                    Timber.d("RegistroEmpleadoViewModel: no hay duplicados")
                    _estado.update { it.copy(verificandoIdentidad = false, advertenciaDuplicado = null) }
                }

                is ResultadoVerificacion.Coincidencia -> {
                    Timber.w("RegistroEmpleadoViewModel: posible duplicado: ${resultado.nombreEmpleado}")
                    _estado.update {
                        it.copy(
                            verificandoIdentidad = false,
                            advertenciaDuplicado = "Este rostro es muy similar al de '${resultado.nombreEmpleado}' " +
                                "(distancia: ${"%.2f".format(resultado.distancia)}). " +
                                "¿Deseas continuar de todas formas?"
                        )
                    }
                }

                is ResultadoVerificacion.Error -> {
                    Timber.e("RegistroEmpleadoViewModel: error en verificación: ${resultado.mensaje}")
                    _estado.update { it.copy(verificandoIdentidad = false) }
                }
            }
        }
    }

    fun descartarAdvertenciaDuplicado() {
        _estado.update { it.copy(advertenciaDuplicado = null) }
    }

    // ─── Registro final ──────────────────────────────────────────────────────────

    /**
     * Valida el formulario y ejecuta el caso de uso de registro.
     * Los datos se guardan inmediatamente en Room (OFFLINE FIRST).
     */
    fun guardarRegistro() {
        val estadoActual = _estado.value
        if(!estadoActual.perfilListo || estadoActual.cargando) return
        if (estadoActual.departamento !in estadoActual.cargosDisponibles) {
            _estado.update { it.copy(errorDepartamento="Selecciona un cargo activo del catálogo") }; return
        }

        // Validar campos
        val errores = validarFormulario(estadoActual)
        if (errores.isNotEmpty()) {
            _estado.update {
                it.copy(
                    errorNombre = errores["nombre"],
                    errorApellidoPaterno = errores["apellidoPaterno"],
                    errorApellidoMaterno = errores["apellidoMaterno"],
                    errorRfc = errores["rfc"],
                    errorCurp = errores["curp"],
                    errorNss = errores["nss"],
                    errorCodigo = null,
                    errorDepartamento = errores["departamento"],
                    errorCaptura = errores["rostro"]
                )
            }
            return
        }

        viewModelScope.launch {
            val nombreCompleto = listOf(
                estadoActual.nombre.trim(),
                estadoActual.apellidoPaterno.trim(),
                estadoActual.apellidoMaterno.trim()
            )
                .filter { it.isNotBlank() }
                .joinToString(" ")

            Timber.i(
                "RegistroEmpleadoViewModel: iniciando registro de $nombreCompleto"
            )

            _estado.update {
                it.copy(
                    cargando = true,
                    errorGeneral = null
                )
            }

            /*
             * IMPORTANTE:
             * Empleado.kt todavía usa nombreCompleto.
             * Por eso aquí armamos el nombre completo con los tres campos.
             *
             * RFC, CURP y NSS ya quedan capturados y validados en EstadoRegistro,
             * pero para persistirlos en Room/servidor también hay que agregar
             * esos campos a Empleado.kt, EmployeeEntity.kt y EmployeeDto.kt.
             */
            val empleado = Empleado(
                idLocal = assignedProfile!!.id_local,
                idRemoto = assignedProfile!!.id_remote,
                codigoEmpleado = assignedProfile!!.employee_code,

                nombre = estadoActual.nombre.trim(),
                apellidoPaterno = estadoActual.apellidoPaterno.trim(),
                apellidoMaterno = estadoActual.apellidoMaterno.trim(),
                nombreCompleto = nombreCompleto,

                rfc = estadoActual.rfc.trim().uppercase(),
                curp = estadoActual.curp.trim().uppercase(),
                nss = estadoActual.nss.trim(),

                departamento = estadoActual.departamento.trim(),
                // El horario ya NO lo captura el trabajador.
                // Debe resolverse desde la configuración asignada en servidor.
                // Se dejan vacíos temporalmente para mantener compatibilidad
                // si Empleado.kt todavía exige estos parámetros.
                horarioEntrada = "",
                horarioSalida = "",

                activo = true,
                creadoEn = System.currentTimeMillis(),
                estadoSync = SyncStatus.PENDING
            )

            val token = appSettingDao.getValue(AppSettingEntity.KEY_AUTH_TOKEN).orEmpty()
            val url = appSettingDao.getValue(AppSettingEntity.KEY_API_BASE_URL)
            try {
                val original = estadoActual.bitmapRostro!!
                val largest = maxOf(original.width, original.height)
                val resized = if(largest > 720) {
                    val ratio=720f/largest
                    Bitmap.createScaledBitmap(original,(original.width*ratio).toInt().coerceAtLeast(1),(original.height*ratio).toInt().coerceAtLeast(1),true)
                } else original
                val bytes=java.io.ByteArrayOutputStream()
                if(!resized.compress(Bitmap.CompressFormat.JPEG,82,bytes)) throw IllegalStateException("No se pudo preparar la foto")
                val photo=android.util.Base64.encodeToString(bytes.toByteArray(),android.util.Base64.NO_WRAP)
                apiServiceFactory.create(url).saveEmployeeProfile("Bearer " + token, mapOf("first_name" to estadoActual.nombre.trim(), "last_name_paternal" to estadoActual.apellidoPaterno.trim(), "last_name_maternal" to estadoActual.apellidoMaterno.trim(), "rfc" to estadoActual.rfc.trim(), "curp" to estadoActual.curp.trim(), "nss" to estadoActual.nss.trim(), "department" to estadoActual.departamento.trim(), "photo_base64" to photo))
                deviceDao.getCurrent()?.let { deviceDao.updateDeviceName(it.idLocal,"Teléfono "+estadoActual.nombre.trim()) }
            } catch (cancelled: CancellationException) { throw cancelled }
            catch(e: Exception) { _estado.update { it.copy(cargando=false,errorGeneral="No se pudo guardar tu perfil. Revisa los datos y tu conexión e intenta nuevamente.") }; return@launch }
            when (val resultado = registrarEmpleadoUseCase(empleado, estadoActual.bitmapRostro!!)) {
                is Result.Success -> {
                    Timber.i("RegistroEmpleadoViewModel: empleado registrado exitosamente")
                    _estado.update {
                        it.copy(
                            cargando = false,
                            registroExitoso = true,
                            errorGeneral = null
                        )
                    }
                }

                is Result.Error -> {
                    Timber.e(resultado.exception, "RegistroEmpleadoViewModel: error al registrar")
                    _estado.update {
                        it.copy(
                            cargando = false,
                            errorGeneral = resultado.message ?: "Error desconocido al guardar"
                        )
                    }
                }

                Result.Loading -> { /* No se emite Loading desde el UseCase */ }
            }
        }
    }

    fun limpiarEstado() {
        _estado.update { EstadoRegistro(cargosDisponibles=it.cargosDisponibles) }
    }

    fun limpiarErrorGeneral() {
        _estado.update { it.copy(errorGeneral = null) }
    }

    // ─── Validación del formulario ───────────────────────────────────────────────

    private fun validarFormulario(
        estado: EstadoRegistro
    ): Map<String, String> {

        val errores =
            mutableMapOf<String, String>()

        if (estado.nombre.isBlank()) {
            errores["nombre"] =
                "El nombre es requerido"
        } else if (estado.nombre.trim().length < 2) {
            errores["nombre"] =
                "El nombre debe tener al menos 2 caracteres"
        }

        if (estado.apellidoPaterno.isBlank()) {
            errores["apellidoPaterno"] =
                "El apellido paterno es requerido"
        }

       

        val rfcLimpio =
            estado.rfc
                .uppercase()
                .trim()

        if (rfcLimpio.isNotBlank() && rfcLimpio.length !in 12..13) {
            errores["rfc"] =
                "El RFC debe tener 12 o 13 caracteres"
        }

        val curpLimpia =
            estado.curp
                .uppercase()
                .trim()

        if (curpLimpia.isNotBlank() && curpLimpia.length != 18) {
            errores["curp"] =
                "La CURP debe tener 18 caracteres"
        }

        val nssLimpio =
            estado.nss
                .filter { it.isDigit() }

        if (nssLimpio.isNotBlank() && nssLimpio.length != 11) {
            errores["nss"] =
                "El NSS debe tener 11 dígitos"
        }

        if (estado.departamento.isBlank()) {
            errores["departamento"] =
                "El departamento es requerido"
        }

        if (
            !estado.rostroCapturado ||
            estado.bitmapRostro == null
        ) {
            errores["rostro"] =
                "Debes capturar la imagen facial del empleado"
        }

        return errores
    }
}

/**
 * Estado inmutable de la pantalla de registro de empleado.
 * Expuesto como StateFlow para las pantallas Compose.
 */
data class EstadoRegistro(

    // ─── Datos personales ────────────────────────────────────────────────────
    val cargosDisponibles: List<String> = emptyList(),
    val perfilListo: Boolean = false,
    val nombre: String = "",
    val apellidoPaterno: String = "",
    val apellidoMaterno: String = "",
    val rfc: String = "",
    val curp: String = "",
    val nss: String = "",

    // ─── Datos laborales ─────────────────────────────────────────────────────
    val codigoEmpleado: String = "",
    val departamento: String = "",

    // ─── Captura facial ──────────────────────────────────────────────────────
    val mostrarCamara: Boolean = false,
    val bitmapRostro: Bitmap? = null,
    val rostroCapturado: Boolean = false,
    val mensajeCaptura: String = "",
    val verificandoIdentidad: Boolean = false,
    val advertenciaDuplicado: String? = null,

    // ─── Errores de validación ───────────────────────────────────────────────
    val errorNombre: String? = null,
    val errorApellidoPaterno: String? = null,
    val errorApellidoMaterno: String? = null,
    val errorRfc: String? = null,
    val errorCurp: String? = null,
    val errorNss: String? = null,
    val errorCodigo: String? = null,
    val errorDepartamento: String? = null,
    val errorCaptura: String? = null,
    val errorGeneral: String? = null,

    // ─── Estado de proceso ───────────────────────────────────────────────────
    val cargando: Boolean = false,
    val registroExitoso: Boolean = false
)