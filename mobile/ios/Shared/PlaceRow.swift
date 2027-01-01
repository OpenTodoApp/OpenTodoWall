import SwiftUI

/// A wall among those to choose from.
struct PlaceRow: View {
    let place: Destination.Place
    var isChosen = false
    var body: some View {
        HStack(spacing: 12) {
            BadgeMark(badge: place.badge, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(place.name).foregroundStyle(Color.ink)
                if !place.path.isEmpty {
                    Text(place.path.map { $0.isEmpty ? String(localized: "Untitled") : $0 }.joined(separator: " › "))
                        .font(.caption).foregroundStyle(Color.muted)
                }
            }
            Spacer(minLength: 0)
            if isChosen { Image(systemName: "checkmark").foregroundStyle(Color.accentText) }
        }
        .contentShape(.rect)
    }
}
