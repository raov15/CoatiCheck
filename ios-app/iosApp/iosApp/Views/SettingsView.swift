import SwiftUI

struct SettingsView: View {
    @StateObject private var viewModel = SettingsViewModel()
    @ObservedObject private var appState = AppState.shared
    @State private var showingDeviceEnrollment = false

    private let navy = Color(red: 0.10, green: 0.17, blue: 0.28)
    private let teal = Color(red: 0.16, green: 0.49, blue: 0.60)
    private let background = Color(red: 0.94, green: 0.96, blue: 0.97)
    private let secondaryText = Color(red: 0.43, green: 0.47, blue: 0.49)

    var body: some View {
        VStack(spacing: 0) {
            navigationHeader
            ScrollView {
                VStack(spacing: 0) {
                    introduction
                    VStack(alignment: .leading, spacing: 16) {
                        serverSection
                        pinSection
                        syncSection
                    }
                    .padding(16)
                    .frame(maxWidth: 600)
                    .frame(maxWidth: .infinity)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .background(background.ignoresSafeArea(edges: .bottom))
        }
        .onAppear { appState.refreshPending() }
        .sheet(isPresented: $showingDeviceEnrollment) {
            DeviceAuthView(allowDirectRegistration: false) {
                showingDeviceEnrollment = false
            }
        }
    }

    private var navigationHeader: some View {
        HStack(spacing: 12) {
            Text("Configuración")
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
            Image(systemName: "gearshape.fill")
                .font(.system(size: 30))
                .padding(.bottom, 10)
            Text("Ajustes del dispositivo")
                .font(.title2.bold())
            Text("Administra la conexión, el PIN y la sincronización")
                .font(.subheadline)
                .multilineTextAlignment(.center)
        }
        .foregroundColor(.white)
        .padding(.horizontal, 20)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [navy, teal], startPoint: .top, endPoint: .bottom))
    }

    private var serverSection: some View {
        settingsCard("Servidor", icon: "server.rack") {
            Text("URL del servidor")
                .font(.subheadline.weight(.medium))
                .foregroundColor(navy)
            HStack(spacing: 12) {
                Image(systemName: "link").foregroundColor(teal)
                TextField("https://tu-servidor.com", text: $viewModel.serverUrl)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .foregroundColor(navy)
                    .accessibilityLabel("URL del servidor")
            }
            .padding(14)
            .frame(minHeight: 52)
            .background(background, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.gray.opacity(0.25), lineWidth: 1))
            primaryButton(
                viewModel.serverSaved ? "Guardado" : "Guardar servidor",
                icon: viewModel.serverSaved ? "checkmark" : "checkmark.circle",
                enabled: viewModel.canSaveServer
            ) {
                viewModel.saveServerUrl()
            }
            Button { showingDeviceEnrollment = true } label: {
                Label("Vincular dispositivo con código", systemImage: "qrcode")
                    .font(.subheadline.weight(.medium))
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .foregroundColor(teal)
                    .padding(.horizontal, 10)
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(teal, lineWidth: 1))
            }
            Text("URL base del servidor CoatiCheck. Utiliza una conexión HTTPS.")
                .font(.caption).foregroundColor(secondaryText)
        }
    }

    private var pinSection: some View {
        settingsCard("PIN de administrador", icon: "lock.shield.fill") {
            Text("Clave local para autorizar la recuperación de un perfil facial que no se puede utilizar. No es el código de desbloqueo del iPhone.")
                .font(.footnote).foregroundColor(secondaryText)
            if viewModel.hasPinInitially && !viewModel.pinVerified {
                pinInput("PIN actual", text: $viewModel.pinVerification)
                primaryButton("Verificar PIN", icon: "lock.open", enabled: !viewModel.pinVerification.isEmpty) {
                    viewModel.verifyAdminPin()
                }
            }
            if !viewModel.hasPinInitially || viewModel.pinVerified {
                pinInput("Nuevo PIN (mín. 4 dígitos)", text: $viewModel.newPin)
                primaryButton("Guardar PIN", icon: "lock.fill", enabled: viewModel.canSetPin) {
                    viewModel.setAdminPin()
                }
            }
            if let message = viewModel.pinMessage {
                Text(message)
                    .font(.footnote)
                    .foregroundColor(navy)
            }
            Text("El PIN se almacena con hash PBKDF2; nunca en texto plano.")
                .font(.caption).foregroundColor(secondaryText)
        }
    }

    private var syncSection: some View {
        settingsCard("Sincronización", icon: "arrow.triangle.2.circlepath") {
            HStack {
                Text("Registros pendientes")
                    .font(.subheadline)
                    .foregroundColor(navy)
                Spacer()
                Text("\(appState.pendingCount)")
                    .font(.subheadline.weight(.semibold))
                    .foregroundColor(appState.pendingCount > 0 ? Color(red: 0.58, green: 0.32, blue: 0.03) : teal)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(background, in: Capsule())
            }
            Button { viewModel.syncNow() } label: {
                HStack(spacing: 10) {
                    if viewModel.isSyncing {
                        ProgressView().tint(.white)
                    } else {
                        Image(systemName: "arrow.triangle.2.circlepath")
                    }
                    Text(viewModel.isSyncing ? "Sincronizando..." : "Sincronizar ahora")
                        .font(.headline)
                }
                .frame(maxWidth: .infinity, minHeight: 50)
                .foregroundColor(.white)
                .background(viewModel.isSyncing ? Color.gray : navy, in: RoundedRectangle(cornerRadius: 10))
            }
            .disabled(viewModel.isSyncing)
            if let message = viewModel.syncMessage {
                Label(message, systemImage: viewModel.syncSucceeded ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundColor(viewModel.syncSucceeded ? Color(red: 0.12, green: 0.43, blue: 0.25) : .red)
                    .textSelection(.enabled)
            }
            Text("Sube empleados, asistencias y ubicaciones pendientes al servidor.")
                .font(.caption).foregroundColor(secondaryText)
        }
    }

    private func settingsCard<Content: View>(
        _ title: String,
        icon: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.title3)
                    .foregroundColor(teal)
                    .frame(width: 40, height: 40)
                    .background(teal.opacity(0.10), in: RoundedRectangle(cornerRadius: 10))
                    .accessibilityHidden(true)
                Text(title).font(.headline).foregroundColor(navy)
            }
            Divider()
            content()
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.gray.opacity(0.20), lineWidth: 1))
    }

    private func primaryButton(_ title: String, icon: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.headline)
                .frame(maxWidth: .infinity, minHeight: 50)
                .foregroundColor(.white)
                .background(enabled ? navy : Color.gray, in: RoundedRectangle(cornerRadius: 10))
        }
        .disabled(!enabled)
    }

    private func pinInput(_ title: String, text: Binding<String>) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "key.fill").foregroundColor(teal)
            SecureField(title, text: text)
                .keyboardType(.numberPad)
                .foregroundColor(navy)
                .accessibilityLabel(title)
        }
        .padding(14)
        .frame(minHeight: 52)
        .background(background, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.gray.opacity(0.25), lineWidth: 1))
    }

}

struct SettingsView_Previews: PreviewProvider {
    static var previews: some View {
        SettingsView()
    }
}
