import SwiftUI

struct EnrollmentView: View {
    @StateObject private var viewModel = EnrollmentViewModel()
    @StateObject private var camera = CameraService()
    @State private var confirmingRecovery = false
    @State private var isCapturing = false
    @State private var isVisible = false

    private let navy = Color(red: 0.10, green: 0.17, blue: 0.28)
    private let teal = Color(red: 0.16, green: 0.49, blue: 0.60)
    private let background = Color(red: 0.94, green: 0.96, blue: 0.97)

    private var isRecovering: Bool { !viewModel.employees.isEmpty }

    var body: some View {
        VStack(spacing: 0) {
            navigationHeader
            ScrollView {
                VStack(spacing: 0) {
                    introduction
                    VStack(alignment: .leading, spacing: 20) {
                        if isRecovering {
                            recoveryFields
                        } else {
                            personalFields
                            positionSelection
                        }
                        facialCapture
                        submitSection
                    }
                    .padding(16)
                    .frame(maxWidth: 600)
                    .frame(maxWidth: .infinity)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .background(background.ignoresSafeArea(edges: .bottom))
        }
        .alert("¿Recuperar perfil facial?", isPresented: $confirmingRecovery) {
            Button("Cancelar", role: .cancel) {}
            Button("Recuperar") { viewModel.recoverFace() }
        } message: {
            Text("Confirma que el rostro capturado pertenece al empleado seleccionado.")
        }
        .onAppear {
            isVisible = true
            viewModel.refreshEmployees()
            if !isRecovering { viewModel.refreshPositions() }
            if viewModel.facePhoto == nil { camera.checkPermissionAndStart() }
        }
        .onChange(of: viewModel.facePhoto) { photo in
            guard isVisible else { return }
            if photo == nil {
                camera.checkPermissionAndStart()
            } else {
                camera.stop()
            }
        }
        .onDisappear {
            isVisible = false
            camera.stop()
        }
    }

    private var navigationHeader: some View {
        HStack(spacing: 12) {
            Text("Registro de Empleado")
                .font(.title3.weight(.semibold))
            Spacer(minLength: 0)
        }
        .foregroundColor(.white)
        .frame(minHeight: 44)
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .background(navy)
    }

    private var introduction: some View {
        VStack(spacing: 6) {
            Image(systemName: isRecovering ? "person.crop.circle.badge.checkmark" : "person.fill")
                .font(.system(size: 30))
                .padding(.bottom, 10)
            Text(isRecovering ? "Recuperar perfil facial" : "Nuevo Empleado")
                .font(.title2.bold())
            Text(isRecovering
                 ? "Actualiza el rostro del empleado registrado"
                 : "Completa los datos para registrar al empleado")
                .font(.subheadline)
                .multilineTextAlignment(.center)
        }
        .foregroundColor(.white)
        .padding(.horizontal, 20)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [navy, teal], startPoint: .top, endPoint: .bottom))
    }

    private var personalFields: some View {
        VStack(alignment: .leading, spacing: 18) {
            sectionTitle("Datos personales")
            inputField("Nombre", icon: "person.fill", text: $viewModel.firstName)
            inputField("Apellido paterno", icon: "person.fill", text: $viewModel.lastNamePaternal)
            inputField("Apellido materno", icon: "person.fill", text: $viewModel.lastNameMaternal)
            inputField("RFC", icon: "building.2.fill", text: $viewModel.rfc, capitalization: .characters)
            inputField("CURP", icon: "person.fill", text: $viewModel.curp, capitalization: .characters)
            inputField("NSS", icon: "building.2.fill", text: $viewModel.nss, keyboard: .numberPad)
            Text("Código de empleado: se asigna automáticamente")
                .font(.caption)
                .foregroundColor(Color(red: 0.43, green: 0.47, blue: 0.49))
        }
        .disabled(viewModel.isEnrolling)
    }

    private func inputField(
        _ title: String,
        icon: String,
        text: Binding<String>,
        keyboard: UIKeyboardType = .default,
        capitalization: TextInputAutocapitalization = .words
    ) -> some View {
        HStack(spacing: 16) {
            Image(systemName: icon)
                .foregroundColor(teal)
                .frame(width: 22)
                .accessibilityHidden(true)
            TextField(title, text: text, prompt: Text(title).foregroundColor(Color(red: 0.32, green: 0.35, blue: 0.37)))
                .keyboardType(keyboard)
                .textInputAutocapitalization(capitalization)
                .autocorrectionDisabled()
                .foregroundColor(navy)
                .accessibilityLabel(title)
        }
        .padding(.horizontal, 16)
        .frame(minHeight: 54)
        .padding(.vertical, 3)
        .background(.white, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.gray.opacity(0.35), lineWidth: 1))
    }

    private var positionSelection: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Cargo").foregroundColor(navy)
                Spacer(minLength: 8)
                Picker("Cargo", selection: $viewModel.department) {
                    if viewModel.department.isEmpty { Text("Seleccionar").tag("") }
                    ForEach(viewModel.positions, id: \.self) { position in
                        Text(position).tag(position)
                    }
                }
                .labelsHidden()
                .pickerStyle(.menu)
                .tint(navy)
                .disabled(viewModel.positions.isEmpty || viewModel.isEnrolling)
                .accessibilityLabel("Cargo del empleado")
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 54)
            .padding(.vertical, 3)
            .background(.white, in: RoundedRectangle(cornerRadius: 4))
            .overlay(RoundedRectangle(cornerRadius: 4).stroke(Color.gray.opacity(0.35), lineWidth: 1))
            if viewModel.isLoadingPositions {
                ProgressView("Actualizando cargos").font(.footnote).tint(teal)
            }
            if let message = viewModel.positionsMessage {
                Text(message).font(.footnote).foregroundColor(navy)
            }
            Button("Actualizar cargos") { viewModel.refreshPositions() }
                .font(.footnote)
                .foregroundColor(teal)
                .disabled(viewModel.isLoadingPositions || viewModel.isEnrolling)
        }
    }

    private var recoveryFields: some View {
        VStack(alignment: .leading, spacing: 14) {
            sectionTitle("Empleado registrado")
            Picker("Empleado", selection: $viewModel.selectedEmployeeId) {
                ForEach(viewModel.employees, id: \.idLocal) { employee in
                    Text(employee.fullName).tag(employee.idLocal)
                }
            }
            .pickerStyle(.menu)
            .tint(navy)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.white, in: RoundedRectangle(cornerRadius: 10))
            HStack(spacing: 16) {
                Image(systemName: "lock.fill").foregroundColor(teal)
                SecureField("PIN de administrador", text: $viewModel.recoveryPin)
                    .keyboardType(.numberPad)
                    .foregroundColor(navy)
            }
            .padding(16)
            .background(.white, in: RoundedRectangle(cornerRadius: 10))
            Text("Solo permite reemplazar un perfil que no se puede usar. Si no tienes PIN, configúralo primero en Configuración.")
                .font(.footnote).foregroundColor(navy)
        }
        .disabled(viewModel.isEnrolling)
    }

    private var facialCapture: some View {
        VStack(alignment: .leading, spacing: 14) {
            sectionTitle("Reconocimiento facial")
            if let photo = viewModel.facePhoto, let image = UIImage(data: photo) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: 240)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .accessibilityLabel("Rostro capturado del empleado")
            } else if camera.authorizationDenied {
                VStack(spacing: 12) {
                    Label("Se requiere acceso a la cámara para enrolar.", systemImage: "camera.fill")
                        .multilineTextAlignment(.center)
                    Button("Abrir Ajustes") {
                        if let url = URL(string: UIApplication.openSettingsURLString) {
                            UIApplication.shared.open(url)
                        }
                    }
                }
                .foregroundColor(navy)
                .padding(20)
                .frame(maxWidth: .infinity, minHeight: 180)
                .background(.white, in: RoundedRectangle(cornerRadius: 12))
            } else {
                CameraPreview(session: camera.session)
                    .frame(height: 220)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .accessibilityLabel("Vista previa de la cámara frontal")
            }
            Button {
                if viewModel.facePhoto != nil {
                    viewModel.facePhoto = nil
                    return
                }
                isCapturing = true
                camera.capturePhoto { data in
                    isCapturing = false
                    guard let data else {
                        viewModel.errorMessage = "No se pudo capturar la foto"
                        return
                    }
                    viewModel.facePhoto = data
                }
            } label: {
                Label(viewModel.facePhoto == nil ? "Capturar rostro" : "Volver a capturar", systemImage: "camera.fill")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 50)
            }
            .foregroundColor(teal)
            .background(.white, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(teal, lineWidth: 1))
            .disabled(camera.authorizationDenied || isCapturing || viewModel.isEnrolling || (viewModel.facePhoto == nil && !camera.isRunning))
            Text("La foto se procesa para generar el perfil facial cifrado; no se almacena la imagen en disco.")
                .font(.caption).foregroundColor(navy)
        }
    }

    private var submitSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                if isRecovering {
                    confirmingRecovery = true
                } else {
                    viewModel.enroll()
                }
            } label: {
                HStack {
                    if viewModel.isEnrolling { ProgressView().tint(.white) }
                    Text(isRecovering ? "Recuperar perfil facial" : "Registrar empleado")
                        .font(.headline)
                }
                .frame(maxWidth: .infinity, minHeight: 54)
                .foregroundColor(.white)
                .background(canSubmit ? navy : Color.gray, in: RoundedRectangle(cornerRadius: 10))
            }
            .disabled(!canSubmit)
            if let success = viewModel.successMessage {
                Label(success, systemImage: "checkmark.circle.fill")
                    .foregroundColor(.green).font(.footnote)
            }
            if let error = viewModel.errorMessage {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .foregroundColor(.red).font(.footnote)
            }
        }
        .padding(.bottom, 16)
    }

    private var canSubmit: Bool {
        !isCapturing && (isRecovering ? viewModel.canRecover : viewModel.canEnroll)
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title).font(.headline).foregroundColor(navy)
    }
}

struct EnrollmentView_Previews: PreviewProvider {
    static var previews: some View {
        EnrollmentView()
    }
}
