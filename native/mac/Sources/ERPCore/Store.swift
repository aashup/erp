import Foundation
import SQLite3

public struct StoreError: Error, CustomStringConvertible {
    public let description: String
}

/// A document or customer the server doesn't have yet.
public struct Waiting: Sendable, Identifiable, Equatable {
    public enum Kind: String, Sendable { case party, batch, ledger, pos, purchase, payment }

    public var id: String
    var companyId: String
    public var kind: Kind
    /// What is sent.
    var body: String
    /// The bill or customer as shown meanwhile.
    var local: String
    public var error: String?
    public var createdAt: Double

    public var invoice: Invoice? { kind == .pos ? JSON.read(Invoice.self, local) : nil }
    public var party: Party? { kind == .party ? JSON.read(Party.self, local) : nil }
    public var batch: Batch? { kind == .batch ? JSON.read(Batch.self, local) : nil }
    public var purchase: PurchaseInvoice? { kind == .purchase ? JSON.read(PurchaseInvoice.self, local) : nil }
    public var ledger: Ledger? { kind == .ledger ? JSON.read(Ledger.self, local) : nil }
    public var payment: PartyPayment? { kind == .payment ? JSON.read(PartyPayment.self, local) : nil }
    public var name: String {
        invoice?.invoiceNumber ?? purchase?.invoiceNumber ?? payment.map { [$0.receiptNumber, $0.party?.name].compactMap(\.self).joined(separator: " · ") }
            ?? party?.name ?? batch?.batchNumber ?? ledger?.name ?? id
    }
}

struct PulledRow: Sendable {
    var table: String
    var id: String
    /// nil when the server deleted it.
    var body: String?
}

/// Everything kept on this computer, in one SQLite file.
public actor Store {
    private nonisolated(unsafe) let db: OpaquePointer

    /// `path` nil keeps it in memory, for tests.
    public init(path: URL?) throws {
        if let path {
            // The file holds the sign-in token and customers' details: only this user may read it
            try FileManager.default.createDirectory(at: path.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            if !FileManager.default.fileExists(atPath: path.path) {
                FileManager.default.createFile(atPath: path.path, contents: nil, attributes: [.posixPermissions: 0o600])
            }
        }
        var handle: OpaquePointer?
        guard sqlite3_open(path?.path ?? ":memory:", &handle) == SQLITE_OK, let handle else {
            throw StoreError(description: "Cannot open the database")
        }
        db = handle
        sqlite3_busy_timeout(handle, 5000)
        let schema = """
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = FULL;
            CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (tbl, id)) WITHOUT ROWID;
            CREATE INDEX IF NOT EXISTS docs_lines ON docs (json_extract(body, '$.sales_invoice_id')) WHERE tbl = 'sales_invoice_lines';
            CREATE INDEX IF NOT EXISTS docs_bills ON docs (json_extract(body, '$.invoice_date')) WHERE tbl = 'sales_invoices';
            CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
                local TEXT NOT NULL, error TEXT, created_at REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS held (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, body TEXT NOT NULL, created_at REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """
        guard sqlite3_exec(handle, schema, nil, nil, nil) == SQLITE_OK else {
            throw StoreError(description: String(cString: sqlite3_errmsg(handle)))
        }
    }

    deinit { sqlite3_close_v2(db) }

    // MARK: Downloaded data

    func save(_ rows: [PulledRow]) throws {
        try transaction {
            for row in rows {
                if let body = row.body {
                    try run("INSERT OR REPLACE INTO docs VALUES (?, ?, ?)", [row.table, row.id, body])
                } else {
                    try run("DELETE FROM docs WHERE tbl = ? AND id = ?", [row.table, row.id])
                }
            }
        }
    }

    func all<T: Decodable & Sendable>(_ type: T.Type, in table: String) throws -> [T] {
        try run("SELECT body FROM docs WHERE tbl = ?", [table]).compactMap { $0[0].flatMap { JSON.read(type, $0) } }
    }

    /// The latest bills, without lines.
    func bills(limit: Int) throws -> [Invoice] {
        try run("""
            SELECT b.body, p.body FROM docs b
            LEFT JOIN docs p ON p.tbl = 'parties' AND p.id = json_extract(b.body, '$.party_id')
            WHERE b.tbl = 'sales_invoices' AND json_extract(b.body, '$.status') <> 'draft'
            ORDER BY json_extract(b.body, '$.invoice_date') DESC LIMIT \(limit)
            """).compactMap { row in
            var bill = row[0].flatMap { JSON.read(Invoice.self, $0) }
            bill?.party = row[1].flatMap { JSON.read(Party.self, $0) }
            return bill
        }
    }

    /// The latest purchase invoices or orders with their vendors, without lines.
    func latest<T: Decodable & Sendable>(_ type: T.Type, in table: String, by date: String) throws -> [(T, Party?)] {
        try run("""
            SELECT d.body, p.body FROM docs d
            LEFT JOIN docs p ON p.tbl = 'parties' AND p.id = json_extract(d.body, '$.party_id')
            WHERE d.tbl = ? ORDER BY json_extract(d.body, '$.' || ?) DESC, json_extract(d.body, '$.created_at') DESC LIMIT 500
            """, [table, date]).compactMap { row in
            row[0].flatMap { JSON.read(type, $0) }.map { ($0, row[1].flatMap { JSON.read(Party.self, $0) }) }
        }
    }

    /// The rows of `table` that belong to a document.
    func lines<T: Decodable & Sendable>(_ type: T.Type, in table: String, where key: String, is id: String) throws -> [T] {
        try run("SELECT body FROM docs WHERE tbl = ? AND json_extract(body, '$.' || ?) = ? ORDER BY json_extract(body, '$.created_at'), id", [table, key, id])
            .compactMap { $0[0].flatMap { JSON.read(type, $0) } }
    }

    func lines(of invoiceId: String) throws -> [InvoiceLine] {
        try run("""
            SELECT l.body, i.body FROM docs l
            LEFT JOIN docs i ON i.tbl = 'items' AND i.id = json_extract(l.body, '$.item_id')
            WHERE l.tbl = 'sales_invoice_lines' AND json_extract(l.body, '$.sales_invoice_id') = ?
            """, [invoiceId]).compactMap { row in
            var line = row[0].flatMap { JSON.read(InvoiceLine.self, $0) }
            line?.item = row[1].flatMap { JSON.read(InvoiceLine.ItemName.self, $0) }
            return line
        }
    }

    // MARK: Kept answers

    private struct Kept: Codable { var at: String; var body: String }

    /// Keeps the 60 latest answers, to show them without a connection. They go with the downloaded data.
    func keep(_ key: String, _ body: String, at: String) throws {
        try run("INSERT OR REPLACE INTO docs VALUES ('saved', ?, ?)", [key, JSON.text(Kept(at: at, body: body))])
        try run("DELETE FROM docs WHERE tbl = 'saved' AND id NOT IN (SELECT id FROM docs WHERE tbl = 'saved' ORDER BY json_extract(body, '$.at') DESC LIMIT 60)")
    }

    func kept(_ key: String) throws -> (body: String, at: String)? {
        try run("SELECT body FROM docs WHERE tbl = 'saved' AND id = ?", [key]).first?[0].flatMap { JSON.read(Kept.self, $0) }.map { ($0.body, $0.at) }
    }

    /// Removes what was downloaded. Waiting documents and held bills stay.
    func clearDownloaded() throws {
        try transaction {
            try run("DELETE FROM docs")
            try run("DELETE FROM meta WHERE key IN ('last_synced_at', 'last_sync', 'paper')")
        }
    }

    // MARK: Waiting documents

    func enqueue(_ row: Waiting) throws {
        try run("INSERT OR REPLACE INTO outbox VALUES (?, ?, ?, ?, ?, ?, ?)",
                [row.id, row.companyId, row.kind.rawValue, row.body, row.local, row.error, row.createdAt])
    }

    func waiting(company: String) throws -> [Waiting] {
        try run("SELECT id, company_id, kind, body, local, error, created_at FROM outbox WHERE company_id = ? ORDER BY created_at", [company]).compactMap { row in
            guard let kind = Waiting.Kind(rawValue: row[2] ?? "") else { return nil }
            return Waiting(id: row[0]!, companyId: row[1]!, kind: kind, body: row[3]!, local: row[4]!, error: row[5], createdAt: Double(row[6]!) ?? 0)
        }
    }

    func setError(_ error: String?, of id: String) throws { try run("UPDATE outbox SET error = ? WHERE id = ?", [error, id]) }

    /// The server has it: its version replaces the waiting one.
    func sent(_ id: String, saving rows: [PulledRow]) throws {
        try transaction {
            try run("DELETE FROM outbox WHERE id = ?", [id])
            for row in rows { try run("INSERT OR REPLACE INTO docs VALUES (?, ?, ?)", [row.table, row.id, row.body]) }
        }
    }

    func discard(_ id: String) throws { try run("DELETE FROM outbox WHERE id = ?", [id]) }

    // MARK: Held bills

    func hold(_ bill: Invoice, company: String) throws {
        try run("INSERT INTO held VALUES (?, ?, ?, ?)", [bill.id, company, JSON.text(bill), Date().timeIntervalSince1970])
    }

    func held(company: String) throws -> [Invoice] {
        try run("SELECT body FROM held WHERE company_id = ? ORDER BY created_at DESC", [company]).compactMap { $0[0].flatMap { JSON.read(Invoice.self, $0) } }
    }

    func deleteHeld(_ id: String) throws { try run("DELETE FROM held WHERE id = ?", [id]) }

    // MARK: Settings

    public func value(_ key: String) throws -> String? { try run("SELECT value FROM meta WHERE key = ?", [key]).first?[0] }

    public func set(_ key: String, _ value: String?) throws {
        if let value { try run("INSERT OR REPLACE INTO meta VALUES (?, ?)", [key, value]) }
        else { try run("DELETE FROM meta WHERE key = ?", [key]) }
    }

    // MARK: SQLite

    private func transaction(_ work: () throws -> Void) throws {
        try run("BEGIN IMMEDIATE")
        do {
            try work()
            try run("COMMIT")
        } catch {
            _ = try? run("ROLLBACK")
            throw error
        }
    }

    @discardableResult
    private func run(_ sql: String, _ values: [(any Sendable)?] = []) throws -> [[String?]] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { throw failure() }
        defer { sqlite3_finalize(statement) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (index, value) in values.enumerated() {
            let position = Int32(index + 1)
            switch value {
            case let text as String: sqlite3_bind_text(statement, position, text, -1, transient)
            case let number as Double: sqlite3_bind_double(statement, position, number)
            default: sqlite3_bind_null(statement, position)
            }
        }
        var rows: [[String?]] = []
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW:
                rows.append((0..<sqlite3_column_count(statement)).map { sqlite3_column_text(statement, $0).map { String(cString: $0) } })
            case SQLITE_DONE: return rows
            default: throw failure()
            }
        }
    }

    private func failure() -> StoreError { StoreError(description: String(cString: sqlite3_errmsg(db))) }
}
