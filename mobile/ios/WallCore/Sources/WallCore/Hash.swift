import Foundation
#if canImport(CryptoKit)
import CryptoKit
#endif

/// The name of a file on the server: the SHA-256 of what is in it.
public enum Hash {
    public static func of(_ data: Data) -> String {
        var h = Hasher256()
        h.add(data)
        return h.end()
    }

    public static func of(file: URL) throws -> String {
        let from = try FileHandle(forReadingFrom: file)
        defer { try? from.close() }
        var h = Hasher256()
        while let some = try from.read(upToCount: 1 << 20), !some.isEmpty { h.add(some) }
        return h.end()
    }
}

#if canImport(CryptoKit)
private struct Hasher256 {
    private var h = SHA256()
    mutating func add(_ data: Data) { h.update(data: data) }
    func end() -> String { h.finalize().map { String(format: "%02x", $0) }.joined() }
}
#else
/// For the tests on Linux, which has no CryptoKit.
private struct Hasher256 {
    private var all: [UInt8] = []
    mutating func add(_ data: Data) { all += data }

    private static let k: [UInt32] = {
        var (found, n): ([UInt32], Int) = ([], 2)
        while found.count < 64 {
            if (2..<n).allSatisfy({ n % $0 != 0 }) {
                let c = cbrt(Double(n))
                found.append(UInt32(truncatingIfNeeded: Int64((c - c.rounded(.down)) * 4_294_967_296)))
            }
            n += 1
        }
        return found
    }()

    func end() -> String {
        var h: [UInt32] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
        var m = all + [0x80]
        while m.count % 64 != 56 { m.append(0) }
        m += withUnsafeBytes(of: UInt64(all.count * 8).bigEndian, Array.init)
        func turn(_ v: UInt32, _ n: UInt32) -> UInt32 { v >> n | v << (32 - n) }
        for at in stride(from: 0, to: m.count, by: 64) {
            var w = (0..<16).map { i in (0..<4).reduce(UInt32(0)) { $0 << 8 | UInt32(m[at + i * 4 + $1]) } }
            for i in 16..<64 {
                let (a, b) = (w[i - 15], w[i - 2])
                let (s, t) = (turn(a, 7) ^ turn(a, 18) ^ a >> 3, turn(b, 17) ^ turn(b, 19) ^ b >> 10)
                w.append(w[i - 16] &+ s &+ w[i - 7] &+ t)
            }
            var v = h
            for i in 0..<64 {
                let s1 = turn(v[4], 6) ^ turn(v[4], 11) ^ turn(v[4], 25)
                let t1 = v[7] &+ s1 &+ (v[4] & v[5] ^ ~v[4] & v[6]) &+ Self.k[i] &+ w[i]
                let t2 = (turn(v[0], 2) ^ turn(v[0], 13) ^ turn(v[0], 22)) &+ (v[0] & v[1] ^ v[0] & v[2] ^ v[1] & v[2])
                v = [t1 &+ t2, v[0], v[1], v[2], v[3] &+ t1, v[4], v[5], v[6]]
            }
            h = zip(h, v).map { $0 &+ $1 }
        }
        return h.map { String(format: "%08x", $0) }.joined()
    }
}
#endif
