import Foundation

public protocol Transport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, Int)
}

public struct Network: Transport {
    private let session: URLSession

    public init() {
        let settings = URLSessionConfiguration.ephemeral
        settings.requestCachePolicy = .reloadIgnoringLocalCacheData
        settings.waitsForConnectivity = false
        session = URLSession(configuration: settings)
    }

    public func send(_ request: URLRequest) async throws -> (Data, Int) {
        let (data, response) = try await session.data(for: request)
        return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }
}

public enum APIError: Error, Equatable {
    /// No usable answer. The server may or may not have seen the request.
    case unreachable
    case signedOut
    case refused(status: Int, message: String?)
}

struct API: Sendable {
    var server: String
    var token: String?
    var hindi = false
    var transport: any Transport

    /// How every PDF starts.
    static let pdf = Data("%PDF-".utf8)

    func get(_ path: String, _ query: [String: String] = [:]) async throws -> Data {
        try await send("GET", path, query: query, timeout: 60)
    }

    func post(_ path: String, _ body: Data) async throws -> Data { try await send("POST", path, body: body) }

    /// 20 s: saving is safe to repeat, so a dead connection should not hold up the counter.
    func send(_ method: String, _ path: String, query: [String: String] = [:], body: Data? = nil, timeout: TimeInterval = 20) async throws -> Data {
        var url = URLComponents(string: "\(server)/api/v1\(path)")!
        if !query.isEmpty {
            url.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
            // PHP reads + as a space
            url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        var request = URLRequest(url: url.url!, timeoutInterval: timeout)
        request.httpMethod = method
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if hindi { request.setValue("hi", forHTTPHeaderField: "X-Language") }

        let data: Data, status: Int
        do {
            (data, status) = try await transport.send(request)
        } catch {
            if Task.isCancelled { throw CancellationError() }
            throw APIError.unreachable
        }
        let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        switch status {
        case 200..<300:
            // A Wi-Fi login page also answers 200
            guard answer != nil || data.starts(with: Self.pdf) else { throw APIError.unreachable }
            return data
        case 502, 503, 504: throw APIError.unreachable
        case 401: throw APIError.signedOut
        default:
            let errors = (answer?["errors"] as? [String: [String]])?.sorted { $0.key < $1.key }.flatMap(\.value)
            throw APIError.refused(status: status, message: errors?.joined(separator: "\n") ?? answer?["message"] as? String)
        }
    }

    /// Whether an ERP server answers at this address.
    static func answers(_ server: String, _ transport: any Transport) async -> Bool {
        let request = URLRequest(url: URL(string: "\(server)/up")!, timeoutInterval: 10)
        guard let (_, status) = try? await transport.send(request) else { return false }
        return (200..<300).contains(status)
    }
}
