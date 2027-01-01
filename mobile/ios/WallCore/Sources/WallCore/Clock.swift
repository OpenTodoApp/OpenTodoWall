import Foundation

/// The device's hybrid clock: milliseconds, a counter for what happens in the same one, and the device. As text, the order of
/// two stamps is the order in time, on every device (web/src/data/clock.ts; the server checks the shape).
public final class Clock {
    private var last: Int64 = 0
    private var count = 0
    /// How far the server's clock is from this device's.
    private(set) var offset: Int64 = 0
    private let device: String
    private let now: () -> Int64

    public init(device: String, now: @escaping () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) }) {
        self.device = device
        self.now = now
    }

    public func stamp() -> String {
        let at = now() + offset
        if at > last {
            last = at
            count = 0
        } else {
            count += 1
            if count > 0xffff {
                last += 1
                count = 0
            }
        }
        return "\(padded(String(last), 13))-\(padded(String(count, radix: 16), 4))-\(device)"
    }

    /// After seeing another device's stamp, the next one here is later, whatever this clock says.
    func see(_ stamp: String) {
        let parts = stamp.utf8.split(separator: UInt8(ascii: "-"), maxSplits: 2)
        guard parts.count == 3, let at = Int64(Substring(parts[0])), at > last else { return }
        last = at
        count = Int(Substring(parts[1]), radix: 16) ?? 0
    }

    /// The server says what time it is: stamps from the future are forgotten.
    func correct(_ server: Int64) {
        offset = server - now()
        if last > server { last = server }
    }
}

private func padded(_ s: String, _ n: Int) -> String {
    String(repeating: "0", count: max(0, n - s.utf8.count)) + s
}

public func timeOf(_ stamp: String) -> Int64 { Int64(stamp.prefix(13)) ?? 0 }

/// A random name for a thing, a change or a device.
public func newID() -> String {
    var random = SystemRandomNumberGenerator()
    let bytes = (0..<12).map { _ in UInt8.random(in: .min ... .max, using: &random) }
    return Data(bytes).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
}
