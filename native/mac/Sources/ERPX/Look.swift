import ERPCore
import SwiftUI

enum Appearance: String, CaseIterable {
    case system, light, dark

    @MainActor var name: String {
        switch self {
        case .system: tr("System")
        case .light: tr("Light")
        case .dark: tr("Dark")
        }
    }
}

enum Accent: String, CaseIterable {
    case blue, indigo, violet, pink, rose, amber, emerald, teal

    /// The web app's colours.
    var color: Color {
        let rgb = switch self {
        case .blue: 0x2563EB
        case .indigo: 0x4F46E5
        case .violet: 0x7C3AED
        case .pink: 0xDB2777
        case .rose: 0xE11D48
        case .amber: 0xD97706
        case .emerald: 0x059669
        case .teal: 0x0D9488
        }
        return Color(red: Double(rgb >> 16) / 255, green: Double(rgb >> 8 & 255) / 255, blue: Double(rgb & 255) / 255)
    }

    /// Light enough to read as text on a dark background.
    var text: Color {
        let color = NSColor(color)
        return Color(nsColor: NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? color.blended(withFraction: 0.4, of: .white) ?? color : color })
    }

    @MainActor var name: String {
        switch self {
        case .blue: tr("Blue")
        case .indigo: tr("Indigo")
        case .violet: tr("Violet")
        case .pink: tr("Pink")
        case .rose: tr("Rose")
        case .amber: tr("Amber")
        case .emerald: tr("Emerald")
        case .teal: tr("Teal")
        }
    }
}

/// Theme and language. Applied at once and kept.
@MainActor @Observable
final class Look {
    var appearance: Appearance { didSet { save("appearance", appearance.rawValue); apply() } }
    var accent: Accent { didSet { save("accent", accent.rawValue) } }
    var language: Language {
        didSet {
            save("language", language.rawValue)
            // The menus macOS adds itself follow this from the next start
            UserDefaults.standard.set([language.rawValue], forKey: "AppleLanguages")
            Texts.shared.language = language
        }
    }

    init() {
        func saved(_ key: String) -> String { UserDefaults.standard.string(forKey: key) ?? "" }
        appearance = Appearance(rawValue: saved("appearance")) ?? .system
        accent = Accent(rawValue: saved("accent")) ?? .blue
        language = Language(rawValue: saved("language")) ?? (Locale.preferredLanguages.first?.hasPrefix("hi") == true ? .hi : .en)
        Texts.shared.language = language
        Task { apply() } // the app object does not exist yet
    }

    private func save(_ key: String, _ value: String) { UserDefaults.standard.set(value, forKey: key) }

    private func apply() {
        NSApp.appearance = switch appearance {
        case .system: nil
        case .light: NSAppearance(named: .aqua)
        case .dark: NSAppearance(named: .darkAqua)
        }
    }
}

struct LanguagePicker: View {
    @Environment(Look.self) private var look

    var body: some View {
        @Bindable var look = look
        Picker(tr("Language"), selection: $look.language) {
            ForEach(Language.allCases, id: \.self) { Text($0.name) }
        }
    }
}

struct AppearancePicker: View {
    @Environment(Look.self) private var look

    var body: some View {
        @Bindable var look = look
        Picker(tr("Appearance"), selection: $look.appearance) {
            ForEach(Appearance.allCases, id: \.self) { Text($0.name) }
        }
    }
}
