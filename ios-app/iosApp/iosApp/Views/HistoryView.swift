import SwiftUI
import CoatiCheckShared

struct HistoryView: View {
    @StateObject private var viewModel = HistoryViewModel()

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
                    LazyVStack(alignment: .leading, spacing: 14) {
                        HStack {
                            Text("Últimos registros")
                                .font(.headline)
                                .foregroundColor(navy)
                            Spacer()
                            Text("\(viewModel.records.count)")
                                .font(.subheadline.weight(.semibold))
                                .foregroundColor(teal)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4)
                                .background(teal.opacity(0.10), in: Capsule())
                        }
                        if viewModel.records.isEmpty {
                            emptyState
                        } else {
                            ForEach(viewModel.records, id: \.idLocal) { record in
                                recordCard(record)
                            }
                            Text("Se muestran hasta 50 asistencias guardadas en este dispositivo.")
                                .font(.caption)
                                .foregroundColor(secondaryText)
                                .padding(.top, 2)
                        }
                    }
                    .padding(16)
                    .frame(maxWidth: 600)
                    .frame(maxWidth: .infinity)
                }
            }
            .background(background.ignoresSafeArea(edges: .bottom))
            .refreshable { viewModel.refresh() }
        }
        .onAppear { viewModel.refresh() }
    }

    private var navigationHeader: some View {
        HStack(spacing: 12) {
            Text("Historial de Asistencia")
                .font(.title3.weight(.semibold))
            Spacer(minLength: 0)
            Button { viewModel.refresh() } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.title3)
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel("Actualizar historial local")
        }
        .foregroundColor(.white)
        .frame(minHeight: 44)
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .background(navy)
    }

    private var introduction: some View {
        VStack(spacing: 6) {
            Image(systemName: "clock.arrow.circlepath")
                .font(.system(size: 30))
                .padding(.bottom, 10)
            Text("Tus asistencias")
                .font(.title2.bold())
            Text("Consulta tus movimientos y su estado de sincronización")
                .font(.subheadline)
                .multilineTextAlignment(.center)
        }
        .foregroundColor(.white)
        .padding(.horizontal, 20)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [navy, teal], startPoint: .top, endPoint: .bottom))
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Image(systemName: "calendar.badge.clock")
                .font(.system(size: 36))
                .foregroundColor(teal)
                .accessibilityHidden(true)
            Text("Aún no hay asistencias registradas")
                .font(.headline)
                .foregroundColor(navy)
            Text("Los movimientos que guardes en Asistencia aparecerán aquí.")
                .font(.subheadline)
                .foregroundColor(secondaryText)
        }
        .multilineTextAlignment(.center)
        .padding(24)
        .frame(maxWidth: .infinity)
        .background(.white, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.gray.opacity(0.20), lineWidth: 1))
    }

    private func recordCard(_ record: AttendanceRecordInfo) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: eventIcon(record.eventType))
                    .font(.title3)
                    .foregroundColor(teal)
                    .frame(width: 44, height: 44)
                    .background(teal.opacity(0.10), in: RoundedRectangle(cornerRadius: 10))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 5) {
                    Text(eventName(record))
                        .font(.headline)
                        .foregroundColor(navy)
                    Text(viewModel.formattedDate(record.occurredAt))
                        .font(.subheadline)
                        .foregroundColor(secondaryText)
                }
            }
            Divider()
            syncBadge(record.syncStatus)
            if let latitude = record.latitude?.doubleValue,
               let longitude = record.longitude?.doubleValue {
                Label(String(format: "Ubicación: %.5f, %.5f", latitude, longitude), systemImage: "location.fill")
                    .font(.caption)
                    .foregroundColor(secondaryText)
            } else {
                Label("Sin ubicación GPS", systemImage: "location.slash")
                    .font(.caption)
                    .foregroundColor(Color(red: 0.58, green: 0.32, blue: 0.03))
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.gray.opacity(0.20), lineWidth: 1))
    }

    private func eventIcon(_ event: String) -> String {
        switch event {
        case "CLOCK_IN": return "arrow.right.to.line"
        case "CLOCK_OUT": return "arrow.left.to.line"
        case "MEAL_START": return "cup.and.saucer.fill"
        case "MEAL_END": return "arrow.uturn.backward"
        default: return "clock"
        }
    }

    private func eventName(_ record: AttendanceRecordInfo) -> String {
        let number = record.breakNumber.map { " \($0.intValue)" } ?? ""
        switch record.eventType {
        case "CLOCK_IN": return "Entrada"
        case "CLOCK_OUT": return "Salida"
        case "MEAL_START":
            switch record.breakKind {
            case "REST": return "Descanso\(number)"
            case "MEAL": return "Comida\(number)"
            default: return "Pausa\(number)"
            }
        case "MEAL_END":
            switch record.breakKind {
            case "REST": return "Regreso del descanso\(number)"
            case "MEAL": return "Regreso de comer\(number)"
            default: return "Regreso de pausa\(number)"
            }
        default: return record.eventType
        }
    }

    private func syncBadge(_ status: String) -> some View {
        let text: String
        let icon: String
        let color: Color
        switch status {
        case "SYNCED":
            text = "Sincronizado"
            icon = "checkmark.circle.fill"
            color = Color(red: 0.12, green: 0.43, blue: 0.25)
        case "PENDING":
            text = "Pendiente de sincronizar"
            icon = "clock.fill"
            color = Color(red: 0.58, green: 0.32, blue: 0.03)
        case "ERROR":
            text = "Error de sincronización"
            icon = "exclamationmark.triangle.fill"
            color = Color(red: 0.72, green: 0.16, blue: 0.15)
        default:
            text = status
            icon = "arrow.triangle.2.circlepath"
            color = secondaryText
        }
        return Label(text, systemImage: icon)
            .font(.caption.weight(.medium))
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .foregroundColor(color)
            .background(color.opacity(0.10), in: Capsule())
    }
}

struct HistoryView_Previews: PreviewProvider {
    static var previews: some View {
        HistoryView()
    }
}
