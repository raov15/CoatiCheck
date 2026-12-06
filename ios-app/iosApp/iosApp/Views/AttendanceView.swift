import SwiftUI
import CoatiCheckShared

struct AttendanceView: View {
    @StateObject private var viewModel = AttendanceViewModel()
    @StateObject private var camera = CameraService()
    @ObservedObject private var appState = AppState.shared
    @State private var confirmClockOut = false
    @State private var showingCamera = false
    @State private var isCapturing = false
    @State private var selectedEvent: String?

    private let navy = Color(red: 0.10, green: 0.17, blue: 0.28)
    private let teal = Color(red: 0.16, green: 0.49, blue: 0.60)
    private let background = Color(red: 0.94, green: 0.96, blue: 0.97)
    private let events = ["CLOCK_IN", "MEAL_START", "MEAL_END", "CLOCK_OUT"]

    var body: some View {
        VStack(spacing: 0) {
            header
            ScrollView {
                VStack(spacing: 0) {
                    introduction
                    VStack(alignment: .leading, spacing: 24) {
                        verifyButton
                        verificationStatus
                        eventSelection
                        locationStatus
                        saveSection
                    }
                    .padding(16)
                    .frame(maxWidth: 600)
                    .frame(maxWidth: .infinity)
                }
            }
            .background(background.ignoresSafeArea(edges: .bottom))
        }
        .onAppear { viewModel.refresh() }
        .onDisappear {
            camera.stop()
            if !viewModel.isProcessing { viewModel.cancelSelection() }
        }
        .onChange(of: viewModel.allowedEvents) { _ in selectedEvent = nil }
        .sheet(isPresented: $showingCamera, onDismiss: { camera.stop() }) {
            cameraSheet
        }
        .alert("Ubicación no autorizada", isPresented: $viewModel.showLocationWarning) {
            Button("Abrir Ajustes") { openSettings() }
            Button("Registrar sin ubicación") { viewModel.registerWithoutLocation() }
            Button("Cancelar", role: .cancel) { viewModel.cancelSelection() }
        } message: {
            Text("Activa la ubicación para guardar las coordenadas. Si continúas, esta asistencia se registrará sin GPS.")
        }
        .alert("¿Finalizar la jornada?", isPresented: $confirmClockOut) {
            Button("Finalizar jornada", role: .destructive) {
                viewModel.registerAttendance(eventType: "CLOCK_OUT")
            }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("Después de registrar la salida no podrás agregar movimientos hoy.")
        }
    }

    private var header: some View {
        Text("Registro de Asistencia")
            .font(.title3.weight(.semibold))
            .foregroundColor(.white)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .background(navy)
    }

    private var introduction: some View {
        VStack(spacing: 6) {
            Image(systemName: "faceid")
                .font(.system(size: 30))
                .padding(.bottom, 10)
                .accessibilityHidden(true)
            Text("Registra tu asistencia")
                .font(.title2.bold())
            Text("Verifica tu rostro y registra tus movimientos")
                .font(.subheadline)
                .multilineTextAlignment(.center)
        }
        .foregroundColor(.white)
        .padding(.horizontal, 20)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [navy, teal], startPoint: .top, endPoint: .bottom))
    }

    private var verifyButton: some View {
        Button {
            viewModel.cancelSelection()
            viewModel.lastResult = nil
            viewModel.errorMessage = nil
            showingCamera = true
        } label: {
            HStack {
                if viewModel.isProcessing { ProgressView().tint(.white) }
                Text(viewModel.isProcessing ? "Procesando..." : "Verificar rostro")
                    .font(.headline)
            }
            .frame(maxWidth: .infinity, minHeight: 54)
            .foregroundColor(.white)
            .background(navy, in: RoundedRectangle(cornerRadius: 10))
        }
        .disabled(viewModel.isProcessing)
    }

    @ViewBuilder
    private var verificationStatus: some View {
        if let error = viewModel.errorMessage {
            Label(error, systemImage: "exclamationmark.triangle.fill")
                .font(.subheadline).foregroundColor(.red)
        } else if let name = viewModel.recognizedName {
            Label("Rostro verificado: \(name)", systemImage: "checkmark.seal.fill")
                .font(.subheadline).foregroundColor(.green)
        } else if let result = viewModel.lastResult {
            resultBanner(result)
        } else {
            Color.clear.frame(height: 4).accessibilityHidden(true)
        }
    }

    private var eventSelection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Tipo de Registro").font(.headline).foregroundColor(navy)
            ForEach(events, id: \.self) { event in
                let enabled = viewModel.allowedEvents.contains(event) && !viewModel.isProcessing
                Button { selectedEvent = event } label: {
                    HStack(spacing: 14) {
                        Image(systemName: selectedEvent == event ? "largecircle.fill.circle" : "circle")
                            .font(.title2)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(eventName(event)).font(.body)
                            Text(enabled ? "Disponible para registrar" : "No disponible todavía")
                                .font(.caption)
                        }
                        Spacer(minLength: 0)
                    }
                    .foregroundColor(.white.opacity(enabled ? 1 : 0.60))
                    .padding(14)
                    .frame(maxWidth: .infinity, minHeight: 62, alignment: .leading)
                    .background(selectedEvent == event ? navy : Color(red: 0.21, green: 0.26, blue: 0.30),
                                in: RoundedRectangle(cornerRadius: 12))
                }
                .disabled(!enabled)
                .accessibilityAddTraits(selectedEvent == event ? .isSelected : [])
            }
        }
    }

    private var locationStatus: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let result = viewModel.lastResult, result.status == .ok {
                if let latitude = result.latitude?.doubleValue,
                   let longitude = result.longitude?.doubleValue {
                    Label(String(format: "Ubicación registrada: %.5f, %.5f", latitude, longitude),
                          systemImage: "location.fill")
                } else {
                    Label("Asistencia registrada sin ubicación GPS", systemImage: "location.slash")
                }
            } else {
                Label("Ubicación pendiente...", systemImage: "location")
                Text("Se solicitará al guardar la asistencia.").font(.caption)
            }
        }
        .font(.subheadline)
        .foregroundColor(Color(red: 0.30, green: 0.34, blue: 0.38))
        .padding(16)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
        .background(Color(red: 0.90, green: 0.93, blue: 0.96), in: RoundedRectangle(cornerRadius: 12))
    }

    private var saveSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(viewModel.allowedEvents.isEmpty
                 ? "Primero verifica tu rostro para habilitar el registro."
                 : "Selecciona el tipo de registro y guarda tu asistencia.")
                .font(.footnote).foregroundColor(.secondary)
            Button {
                guard let selectedEvent else { return }
                if selectedEvent == "CLOCK_OUT" {
                    confirmClockOut = true
                } else {
                    viewModel.registerAttendance(eventType: selectedEvent)
                }
            } label: {
                Text("Guardar Asistencia")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .foregroundColor(canSave ? .white : Color.gray)
                    .background(canSave ? navy : Color(red: 0.83, green: 0.86, blue: 0.89),
                                in: RoundedRectangle(cornerRadius: 10))
            }
            .disabled(!canSave)
            if appState.isAutoSyncing {
                HStack(spacing: 8) {
                    ProgressView()
                    Text("Sincronizando automáticamente...")
                }
                .font(.caption).foregroundColor(.secondary)
            } else if appState.pendingCount > 0 {
                Label("\(appState.pendingCount) registros pendientes. Se reintentará automáticamente.",
                      systemImage: "arrow.triangle.2.circlepath")
                    .font(.caption).foregroundColor(.secondary)
            }
        }
    }

    private var canSave: Bool {
        guard let selectedEvent else { return false }
        return !viewModel.isProcessing && viewModel.allowedEvents.contains(selectedEvent)
    }

    private var cameraSheet: some View {
        NavigationView {
            ZStack {
                Color.black.ignoresSafeArea()
                if camera.authorizationDenied {
                    VStack(spacing: 16) {
                        Text("Se requiere acceso a la cámara").foregroundColor(.white)
                        Button("Abrir Ajustes") { openSettings() }
                    }
                } else {
                    CameraPreview(session: camera.session).ignoresSafeArea(edges: .bottom)
                    VStack {
                        Text("Coloca tu rostro frente a la cámara")
                            .font(.headline).foregroundColor(.white)
                            .padding().background(.black.opacity(0.5), in: Capsule())
                        Spacer()
                        Button {
                            isCapturing = true
                            camera.capturePhoto { data in
                                isCapturing = false
                                showingCamera = false
                                guard let data else {
                                    viewModel.errorMessage = "No se pudo capturar la foto"
                                    return
                                }
                                viewModel.recognize(frame: data)
                            }
                        } label: {
                            Image(systemName: "circle.inset.filled")
                                .font(.system(size: 72)).foregroundColor(.white)
                        }
                        .disabled(!camera.isRunning || isCapturing)
                        .accessibilityLabel("Capturar rostro")
                        .padding(.bottom, 24)
                    }
                    .padding(.top)
                }
            }
            .navigationTitle("Verificar rostro")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { showingCamera = false }
                        .disabled(isCapturing)
                }
            }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(isCapturing)
        .onAppear { camera.checkPermissionAndStart() }
        .onDisappear { camera.stop() }
    }

    private func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) {
            UIApplication.shared.open(url)
        }
    }

    private func eventName(_ event: String) -> String {
        switch event {
        case "CLOCK_IN": return "ENTRO A TRABAJAR"
        case "MEAL_START": return "IR a comer/ descanso"
        case "MEAL_END": return "Regreso de comer/descanso"
        case "CLOCK_OUT": return "SALIO DEL TRABAJO"
        default: return event
        }
    }

    private func resultBanner(_ result: AttendanceRegistration) -> some View {
        let success = result.status == .ok
        let text: String
        switch result.status {
        case .ok: text = "Asistencia guardada: \(result.employeeName ?? "Empleado")"
        case .noFace: text = "No se detectó ningún rostro"
        case .notRecognized: text = "Rostro no reconocido"
        default: text = result.message ?? "Error en el registro"
        }
        return Label(text, systemImage: success ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
            .font(.subheadline)
            .foregroundColor(success ? .green : .orange)
    }
}

struct AttendanceView_Previews: PreviewProvider {
    static var previews: some View {
        AttendanceView()
    }
}
