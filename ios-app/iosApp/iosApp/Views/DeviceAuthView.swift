import SwiftUI
import CoatiCheckShared

struct DeviceAuthView: View {
    var allowDirectRegistration = true
    let onSuccess: () -> Void

    @Environment(\.dismiss) private var dismiss
    @StateObject private var viewModel = DeviceAuthViewModel()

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
                        deviceSection
                        enrollmentSection
                        if allowDirectRegistration {
                            directRegistrationSection
                        }
                        if viewModel.isLoading {
                            HStack(spacing: 12) {
                                ProgressView().tint(teal)
                                Text("Verificando dispositivo...")
                                    .font(.subheadline)
                                    .foregroundColor(navy)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                        }
                        if let error = viewModel.errorMessage {
                            Label(error, systemImage: "exclamationmark.triangle.fill")
                                .font(.footnote)
                                .foregroundColor(.red)
                                .textSelection(.enabled)
                                .padding(16)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(.white, in: RoundedRectangle(cornerRadius: 12))
                                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.red.opacity(0.25), lineWidth: 1))
                        }
                    }
                    .padding(16)
                    .frame(maxWidth: 600)
                    .frame(maxWidth: .infinity)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .background(background.ignoresSafeArea(edges: .bottom))
        }
        .buttonStyle(.plain)
        .interactiveDismissDisabled(viewModel.isLoading)
        .onChange(of: viewModel.registered) { registered in
            if registered {
                onSuccess()
            }
        }
    }

    private var navigationHeader: some View {
        HStack(spacing: 12) {
            if !allowDirectRegistration {
                Button { dismiss() } label: {
                    Image(systemName: "arrow.left")
                        .font(.title3)
                        .frame(width: 44, height: 44)
                }
                .accessibilityLabel("Volver a Configuración")
                .disabled(viewModel.isLoading)
            }
            Text(allowDirectRegistration ? "Registro de Dispositivo" : "Vincular dispositivo")
                .font(.title3.weight(.semibold))
                .padding(.leading, allowDirectRegistration ? 8 : 0)
            Spacer(minLength: 0)
        }
        .foregroundColor(.white)
        .padding(.horizontal, 8)
        .frame(minHeight: 44)
        .padding(.vertical, 6)
        .background(navy)
    }

    private var introduction: some View {
        VStack(spacing: 6) {
            Image(systemName: "iphone.badge.checkmark")
                .font(.system(size: 30))
                .padding(.bottom, 10)
                .accessibilityHidden(true)
            Text(allowDirectRegistration ? "Bienvenido a CoatiCheck" : "Verificación con código")
                .font(.title2.bold())
                .multilineTextAlignment(.center)
            Text("Vincula este iPhone con tu empresa para registrar asistencias")
                .font(.subheadline)
                .multilineTextAlignment(.center)
        }
        .foregroundColor(.white)
        .padding(.horizontal, 20)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [navy, teal], startPoint: .top, endPoint: .bottom))
    }

    private var deviceSection: some View {
        deviceCard("Datos del dispositivo", icon: "iphone") {
            inputField("URL del servidor", placeholder: "https://tu-servidor.com", icon: "link", text: $viewModel.serverUrl, keyboard: .URL)
            inputField("Nombre del dispositivo", placeholder: "Nombre de este iPhone", icon: "pencil", text: $viewModel.deviceName)
            Text("Utiliza la dirección HTTPS del servidor de tu empresa.")
                .font(.caption)
                .foregroundColor(secondaryText)
        }
        .disabled(viewModel.isLoading)
    }

    private var enrollmentSection: some View {
        deviceCard("Código de enrolamiento", icon: "qrcode") {
            Text("Ingresa el código que te proporcionó el administrador para vincular este dispositivo con tu empresa.")
                .font(.footnote)
                .foregroundColor(secondaryText)
            inputField("Código", placeholder: "Ingresa el código de enrolamiento", icon: "key.fill", text: $viewModel.enrollmentCode, capitalization: .characters)
            actionButton("Enrolar con código", icon: "checkmark.shield.fill", enabled: !viewModel.isLoading && !viewModel.enrollmentCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
                viewModel.enrollDevice()
            }
            Text("Este código lo genera el servidor. No es el PIN de administrador ni el código de desbloqueo del iPhone.")
                .font(.caption)
                .foregroundColor(secondaryText)
        }
        .disabled(viewModel.isLoading)
    }

    private var directRegistrationSection: some View {
        deviceCard("Registro directo", icon: "plus.circle.fill") {
            Text("Utiliza esta opción únicamente si tu servidor permite registrar dispositivos sin código de enrolamiento.")
                .font(.footnote)
                .foregroundColor(secondaryText)
            actionButton("Registrar dispositivo", icon: "iphone", enabled: !viewModel.isLoading) {
                viewModel.registerDevice()
            }
        }
    }

    private func deviceCard<Content: View>(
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

    private func inputField(
        _ title: String,
        placeholder: String,
        icon: String,
        text: Binding<String>,
        keyboard: UIKeyboardType = .default,
        capitalization: TextInputAutocapitalization = .never
    ) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.subheadline.weight(.medium))
                .foregroundColor(navy)
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .foregroundColor(teal)
                    .frame(width: 22)
                    .accessibilityHidden(true)
                TextField(placeholder, text: text, prompt: Text(placeholder).foregroundColor(secondaryText))
                    .keyboardType(keyboard)
                    .textInputAutocapitalization(capitalization)
                    .autocorrectionDisabled()
                    .foregroundColor(navy)
                    .accessibilityLabel(title)
            }
            .padding(14)
            .frame(minHeight: 52)
            .background(background, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.gray.opacity(0.25), lineWidth: 1))
        }
    }

    private func actionButton(_ title: String, icon: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.headline)
                .frame(maxWidth: .infinity, minHeight: 50)
                .foregroundColor(.white)
                .background(enabled ? navy : Color.gray, in: RoundedRectangle(cornerRadius: 10))
        }
        .disabled(!enabled)
    }
}

struct DeviceAuthView_Previews: PreviewProvider {
    static var previews: some View {
        DeviceAuthView(allowDirectRegistration: false, onSuccess: {})
    }
}
