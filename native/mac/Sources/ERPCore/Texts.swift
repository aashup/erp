import Foundation
import Observation

public enum Language: String, CaseIterable, Sendable {
    case en, hi
    public var name: String { self == .en ? "English" : "हिन्दी" }
}

/// The app's texts. Views that show one are drawn again when the language changes.
@MainActor @Observable
public final class Texts {
    public static let shared = Texts()
    public var language = Language.en
    @ObservationIgnored public var hindi: [String: String] = [:]
}

/// A text in the app's language. The key is the English text, with {name} where a value goes.
/// Never use it for what is saved or what a customer receives.
@MainActor
public func tr(_ text: String, _ values: [String: String] = [:]) -> String {
    let found = Texts.shared.language == .hi ? Texts.shared.hindi[text] ?? text : text
    return values.isEmpty ? found : found.replacing(/\{(\w+)\}/) { values[String($0.1)] ?? String($0.0) }
}
