import Foundation

/// What a field holds, as JSON says it. Shapes this app does not know are kept whole.
public enum Value: Equatable, Sendable {
    case string(String), number(Double), bool(Bool), null
    case list([Value]), object([String: Value])

    public static func strings(_ all: [String]) -> Value { .list(all.map(Value.string)) }

    public var string: String? { if case .string(let v) = self { return v } else { return nil } }
    public var number: Double? { if case .number(let v) = self { return v } else { return nil } }
    public var bool: Bool? { if case .bool(let v) = self { return v } else { return nil } }
    public var strings: [String]? {
        guard case .list(let all) = self else { return nil }
        let found = all.compactMap(\.string)
        return found.count == all.count ? found : nil
    }
}

extension Value: Codable {
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode([Value].self) { self = .list(v) }
        else { self = .object(try c.decode([String: Value].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .null: try c.encodeNil()
        case .list(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .number(let v):
            if let whole = Int(exactly: v) { try c.encode(whole) } else { try c.encode(v) }
        }
    }

    /// As the device keeps it.
    var json: String {
        String(decoding: (try? JSONEncoder().encode([self]).dropFirst().dropLast()) ?? Data("null".utf8), as: UTF8.self)
    }

    /// Nearly every value is a short word or a number: those are read without the decoder, as a wall opens with thousands.
    init(json: String) {
        let utf8 = json.utf8
        switch json {
        case "true": self = .bool(true); return
        case "false": self = .bool(false); return
        case "null": self = .null; return
        default: break
        }
        if utf8.first == UInt8(ascii: "\""), utf8.count >= 2, !utf8.contains(UInt8(ascii: "\\")) {
            self = .string(String(json.dropFirst().dropLast()))
        } else if let n = Double(json) {
            self = .number(n)
        } else {
            self = (try? JSONDecoder().decode([Value].self, from: Data("[\(json)]".utf8)))?.first ?? .null
        }
    }
}
