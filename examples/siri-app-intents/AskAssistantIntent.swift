// Sample App Intent for an iOS app that talks to a VoiceAgent Bridge server.
// Add this file to an iOS 17+ app target. Siri then lists "Ask <App name>" as a
// shortcut phrase, prompts for the question, and speaks the answer.
//
// Siri cannot pass free-form text in the same breath as the phrase
// ("Ask Bridge about my tasks"): App Shortcut phrases may only contain
// AppEntity/AppEnum parameters, so Siri asks for the question as a follow-up.
//
// This is a starting point, not a published app. Store the token in the
// Keychain in a real app; it is a constant here only to keep the sample short.

import AppIntents
import Foundation

enum BridgeConfig {
    static let baseURL = URL(string: "https://YOUR-DOMAIN.example.com")!
    static let apiToken = "REPLACE_WITH_BRIDGE_API_TOKEN"
    static let sessionKey = "voiceagent-bridge.sessionId"
}

struct BridgeReply: Decodable {
    let status: String
    let speech: String
    let sessionId: String
    let hasMore: Bool
}

enum BridgeClientError: LocalizedError {
    case badResponse(Int)
    var errorDescription: String? {
        switch self {
        case .badResponse(let code): return "The assistant server returned an error (\(code))."
        }
    }
}

struct BridgeClient {
    func ask(_ message: String) async throws -> BridgeReply {
        var request = URLRequest(url: BridgeConfig.baseURL.appendingPathComponent("v1/ask"))
        request.httpMethod = "POST"
        request.timeoutInterval = 25
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(BridgeConfig.apiToken)", forHTTPHeaderField: "Authorization")
        request.setValue("siri-app-intent", forHTTPHeaderField: "X-Voice-Source")

        var body: [String: String] = ["message": message]
        if let session = UserDefaults.standard.string(forKey: BridgeConfig.sessionKey) {
            body["sessionId"] = session
        }
        request.httpBody = try JSONEncoder().encode(body)

        let (data, response) = try await URLSession.shared.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else { throw BridgeClientError.badResponse(code) }

        let reply = try JSONDecoder().decode(BridgeReply.self, from: data)
        UserDefaults.standard.set(reply.sessionId, forKey: BridgeConfig.sessionKey)
        return reply
    }
}

struct AskAssistantIntent: AppIntent {
    static let title: LocalizedStringResource = "Ask My Assistant"
    static let description = IntentDescription("Sends a question to your AI assistant and speaks the answer.")
    static let openAppWhenRun: Bool = false

    @Parameter(title: "Question", requestValueDialog: "What would you like to ask?")
    var question: String

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let reply = try await BridgeClient().ask(question)
        let suffix = reply.hasMore ? " There's more. Ask me to continue." : ""
        return .result(dialog: "\(reply.speech)\(suffix)")
    }
}

struct AssistantShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AskAssistantIntent(),
            phrases: [
                "Ask \(.applicationName)",
                "Ask \(.applicationName) a question",
            ],
            shortTitle: "Ask Assistant",
            systemImageName: "waveform"
        )
    }
}
