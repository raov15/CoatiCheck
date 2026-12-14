import Foundation
import Network
import UIKit
import CoatiCheckShared

/// Estado global observable de la app (badge de pendientes, etc.).
@MainActor
final class AppState: ObservableObject {
    static let shared = AppState()

    @Published var pendingCount: Int64 = 0
    @Published private(set) var isAutoSyncing = false

    private let networkMonitor = NWPathMonitor()
    private var monitoringStarted = false
    private var isActive = false
    private var retryTask: Task<Void, Never>?
    private var retryDelay: UInt64 = 5
    private var syncRequested = false

    func refreshPending() {
        pendingCount = AppDependencies.shared.sharedApp.countPendingToSync()
    }

    @MainActor
    func setActive(_ active: Bool) {
        isActive = active
        if !monitoringStarted {
            monitoringStarted = true
            networkMonitor.pathUpdateHandler = { [weak self] path in
                guard path.status == .satisfied else { return }
                Task { @MainActor [weak self] in
                    guard let self, self.isActive else { return }
                    self.retryDelay = 5
                    self.syncAutomatically()
                }
            }
            networkMonitor.start(queue: DispatchQueue(label: "com.coati.checador.sync.network"))
        }
        if active {
            retryDelay = 5
            syncAutomatically()
        } else {
            retryTask?.cancel()
            retryTask = nil
        }
    }

    @MainActor
    func syncAutomatically() {
        retryTask?.cancel()
        retryTask = nil
        refreshPending()
        guard AppDependencies.shared.sharedApp.isDeviceRegistered(), pendingCount > 0 else { return }
        guard !isAutoSyncing else {
            syncRequested = true
            return
        }
        isAutoSyncing = true
        syncRequested = false
        var backgroundTask = UIBackgroundTaskIdentifier.invalid
        backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Sincronizar asistencia") {
            if backgroundTask != .invalid {
                UIApplication.shared.endBackgroundTask(backgroundTask)
                backgroundTask = .invalid
            }
        }
        AppDependencies.shared.sharedApp.syncAwait { [weak self] _, _ in
            Task { @MainActor in
                if backgroundTask != .invalid {
                    UIApplication.shared.endBackgroundTask(backgroundTask)
                    backgroundTask = .invalid
                }
                guard let self else { return }
                self.isAutoSyncing = false
                self.refreshPending()
                if self.syncRequested {
                    self.syncRequested = false
                    self.syncAutomatically()
                } else if self.pendingCount > 0, self.isActive {
                    let delay = self.retryDelay
                    self.retryDelay = min(delay * 2, 300)
                    self.retryTask = Task { @MainActor [weak self] in
                        do {
                            try await Task.sleep(nanoseconds: delay * 1_000_000_000)
                        } catch {
                            return
                        }
                        self?.syncAutomatically()
                    }
                } else {
                    self.retryDelay = 5
                }
            }
        }
    }
}

/// Contenedor de dependencias: construye SharedApp una sola vez.
///
/// Importante: el motor CoreML se registra ANTES de construir SharedApp
/// porque la fachada captura el motor en su inicialización.
final class AppDependencies {
    static let shared = AppDependencies()

    let sharedApp: SharedApp

    private init() {
        if let coreMLEngine = CoreMLFaceEngine() {
            FaceRecognitionEngineRegistry.shared.externalEngine = coreMLEngine
        }
        sharedApp = SharedApp(
            databaseDriverFactory: DatabaseDriverFactory(),
            platformContext: PlatformContext()
        )
    }
}
