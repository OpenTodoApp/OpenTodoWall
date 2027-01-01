import Foundation
#if canImport(CSQLite)
import CSQLite
#else
import SQLite3
#endif

/// A file that waits for the server.
public struct Waiting: Equatable, Sendable {
    public var hash: String
    /// A picture, which has a small version beside it; any other file has none.
    public var isPicture: Bool
}

/// What the device keeps, so that the walls open and change without a network: the change that holds for each field, the
/// changes the server has not had yet, and which files it has not had (web/src/data/db.ts).
public actor Kept {
    private let db: OpaquePointer
    private var made: [String: OpaquePointer] = [:]

    public struct Failure: Error, CustomStringConvertible { public let description: String }

    public init(_ path: String) throws {
        var db: OpaquePointer?
        guard sqlite3_open_v2(path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil) == SQLITE_OK,
            let db
        else {
            sqlite3_close(db)
            throw Failure(description: "the walls of this device cannot be opened")
        }
        self.db = db
        let made = sqlite3_exec(
            db,
            """
            PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
            CREATE TABLE IF NOT EXISTS held (entity TEXT, field TEXT, kind TEXT, value TEXT, at TEXT, id TEXT, step TEXT, PRIMARY KEY (entity, field)) WITHOUT ROWID;
            CREATE TABLE IF NOT EXISTS outbox (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT, kind TEXT, entity TEXT, field TEXT, value TEXT, at TEXT, step TEXT);
            CREATE TABLE IF NOT EXISTS waiting (hash TEXT PRIMARY KEY, picture INTEGER) WITHOUT ROWID;
            CREATE TABLE IF NOT EXISTS about (name TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
            """, nil, nil, nil)
        guard made == SQLITE_OK else { throw Failure(description: String(cString: sqlite3_errmsg(db))) }
    }

    deinit {
        for s in made.values { sqlite3_finalize(s) }
        sqlite3_close(db)
    }

    private enum Bound { case text(String), int(Int64) }

    /// Runs a statement and gives each row to `row`.
    private func run(_ sql: String, _ values: [Bound] = [], _ row: (OpaquePointer) -> Void = { _ in }) throws {
        var s = made[sql]
        if s == nil {
            guard sqlite3_prepare_v2(db, sql, -1, &s, nil) == SQLITE_OK else { throw failure() }
            made[sql] = s
        }
        let statement = s!
        defer {
            sqlite3_reset(statement)
            sqlite3_clear_bindings(statement)
        }
        for (i, v) in values.enumerated() {
            switch v {
            case .int(let n): sqlite3_bind_int64(statement, Int32(i + 1), n)
            case .text(let t): sqlite3_bind_text(statement, Int32(i + 1), t, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self))
            }
        }
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW: row(statement)
            case SQLITE_DONE: return
            default: throw failure()
            }
        }
    }
    private func failure() -> Failure { Failure(description: String(cString: sqlite3_errmsg(db))) }

    private func whole(_ what: () throws -> Void) throws {
        try run("BEGIN IMMEDIATE")
        do {
            try what()
            try run("COMMIT")
        } catch {
            try? run("ROLLBACK")
            throw error
        }
    }

    func held() throws -> [Change] {
        var all: [Change] = []
        try run("SELECT kind, entity, field, value, at, id, step FROM held") {
            all.append(Change(id: text($0, 5), kind: text($0, 0), entity: text($0, 1), field: text($0, 2), value: Value(json: text($0, 3)), at: text($0, 4), step: text($0, 6)))
        }
        return all
    }

    private func hold(_ c: Change) throws {
        try run(
            "INSERT INTO held (entity, field, kind, value, at, id, step) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value, at = excluded.at, id = excluded.id, step = excluded.step WHERE excluded.at > at",
            [.text(c.entity), .text(c.field), .text(c.kind), .text(c.value.json), .text(c.at), .text(c.id), .text(c.step)])
    }

    /// Keeps changes; those made here also wait for the server.
    func keep(_ changes: [Change], mine: Bool, seq: Int64? = nil) throws {
        try whole {
            for c in changes {
                try hold(c)
                if mine {
                    try run(
                        "INSERT INTO outbox (id, kind, entity, field, value, at, step) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        [.text(c.id), .text(c.kind), .text(c.entity), .text(c.field), .text(c.value.json), .text(c.at), .text(c.step)])
                }
            }
            if let seq {
                try setAbout("seq", String(seq))
                try setAbout("last", changes.last?.id ?? "")
            }
        }
    }

    /// The server went back to a backup: everything that holds here waits for it again, and its changes are asked for from the
    /// first.
    func again() throws {
        try whole {
            try run("""
                INSERT INTO outbox (id, kind, entity, field, value, at, step)
                SELECT id, kind, entity, field, value, at, step FROM held WHERE id NOT IN (SELECT id FROM outbox) ORDER BY at
                """)
            try setAbout("seq", "0")
            try setAbout("last", "")
        }
    }

    /// The changes that wait for the server, oldest first, with their place in the queue.
    func outbox(_ most: Int) throws -> [(n: Int64, change: Change)] {
        var all: [(Int64, Change)] = []
        try run("SELECT n, id, kind, entity, field, value, at, step FROM outbox ORDER BY n LIMIT ?", [.int(Int64(most))]) {
            all.append((
                sqlite3_column_int64($0, 0),
                Change(id: text($0, 1), kind: text($0, 2), entity: text($0, 3), field: text($0, 4), value: Value(json: text($0, 5)), at: text($0, 6), step: text($0, 7))
            ))
        }
        return all
    }

    /// How many changes and files wait for the server.
    public func waits() throws -> Int {
        var n = 0
        try run("SELECT (SELECT count(*) FROM outbox) + (SELECT count(*) FROM waiting)") { n = Int(sqlite3_column_int64($0, 0)) }
        return n
    }

    func sent(_ places: [Int64]) throws {
        try whole { for n in places { try run("DELETE FROM outbox WHERE n = ?", [.int(n)]) } }
    }

    /// Writes waiting changes again, with new stamps (Sync.restamp).
    func rewrite(_ changes: [(n: Int64, change: Change)]) throws {
        try whole {
            for (n, c) in changes {
                try run("UPDATE outbox SET at = ? WHERE n = ?", [.text(c.at), .int(n)])
                try run("UPDATE held SET at = ?, value = ? WHERE entity = ? AND field = ?", [.text(c.at), .text(c.value.json), .text(c.entity), .text(c.field)])
            }
        }
    }

    public func about(_ name: String) throws -> String? {
        var v: String?
        try run("SELECT value FROM about WHERE name = ?", [.text(name)]) { v = text($0, 0) }
        return v
    }
    public func setAbout(_ name: String, _ value: String) throws {
        try run("INSERT INTO about (name, value) VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value", [.text(name), .text(value)])
    }

    func waiting() throws -> [Waiting] {
        var all: [Waiting] = []
        try run("SELECT hash, picture FROM waiting") { all.append(Waiting(hash: text($0, 0), isPicture: sqlite3_column_int64($0, 1) == 1)) }
        return all
    }
    func wait(_ w: Waiting) throws {
        try run("INSERT INTO waiting (hash, picture) VALUES (?, ?) ON CONFLICT DO NOTHING", [.text(w.hash), .int(w.isPicture ? 1 : 0)])
    }
    func fileSent(_ hash: String) throws { try run("DELETE FROM waiting WHERE hash = ?", [.text(hash)]) }
}

private func text(_ s: OpaquePointer, _ column: Int32) -> String {
    sqlite3_column_text(s, column).map { String(cString: $0) } ?? ""
}
