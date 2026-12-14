import SwiftUI

/// Router raíz: registro de dispositivo o la app principal.
struct ContentView: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var deviceRegistered =
        AppDependencies.shared.sharedApp.isDeviceRegistered()

    var body: some View {
        Group {
            if deviceRegistered {
                MainTabView()
            } else {
                DeviceAuthView {
                    deviceRegistered = true
                }
            }
        }
        .onAppear { AppState.shared.setActive(scenePhase == .active) }
        .onChange(of: scenePhase) { phase in
            AppState.shared.setActive(phase == .active)
        }
        .onChange(of: deviceRegistered) { registered in
            if registered { AppState.shared.syncAutomatically() }
        }
    }
}

/// Navegación principal con pestañas, equivalente al bottom nav Android.
struct MainTabView: View {
    @ObservedObject private var appState = AppState.shared
    @State private var selectedTab = 0

    var body: some View {
        TabView(selection: $selectedTab) {
            AttendanceView()
                .tag(0)
                .tabItem {
                    Label("Asistencia", systemImage: "faceid")
                }
                .badge(appState.pendingCount > 0 ? Int(appState.pendingCount) : 0)

            EnrollmentView()
                .tag(1)
                .tabItem {
                    Label("Enrolar", systemImage: "person.badge.plus")
                }

            HistoryView()
                .tag(2)
                .tabItem {
                    Label("Historial", systemImage: "clock.arrow.circlepath")
                }

            SettingsView()
                .tag(3)
                .tabItem {
                    Label("Configuración", systemImage: "gearshape")
                }
        }
        .tint(Color(red: 0.10, green: 0.17, blue: 0.28))
    }
}

struct ContentView_Previews: PreviewProvider {
    static var previews: some View {
        ContentView()
    }
}
