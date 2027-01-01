import Foundation

// What two people made of the same words at the same time (web/src/data/merge.ts).

/// For each line of `a`, its place in `b` or nil, in the same order.
private func matches(_ a: [String], _ b: [String]) -> [Int?] {
    var at = [Int?](repeating: nil, count: a.count)
    var from = 0
    while from < a.count, from < b.count, a[from] == b[from] {
        at[from] = from
        from += 1
    }
    var (end, last) = (a.count, b.count)
    while end > from, last > from, a[end - 1] == b[last - 1] {
        (end, last) = (end - 1, last - 1)
        at[end] = last
    }
    let (n, m) = (end - from, last - from)
    if n == 0 || m == 0 || n * m > 4_000_000 { return at } // nobody waits for that; the middle counts as written anew
    var long = [UInt32](repeating: 0, count: (n + 1) * (m + 1))
    let row = m + 1
    for i in stride(from: n - 1, through: 0, by: -1) {
        for j in stride(from: m - 1, through: 0, by: -1) {
            long[i * row + j] = a[from + i] == b[from + j] ? long[(i + 1) * row + j + 1] + 1 : max(long[(i + 1) * row + j], long[i * row + j + 1])
        }
    }
    var (i, j) = (0, 0)
    while i < n, j < m {
        if a[from + i] == b[from + j] {
            at[from + i] = from + j
            (i, j) = (i + 1, j + 1)
        } else if long[(i + 1) * row + j] >= long[i * row + j + 1] { i += 1 } else { j += 1 }
    }
    return at
}

/// The lines each of them changed. Where both changed the same lines, both are there, so that nothing anybody wrote goes away.
public func merge(_ before: String, mine: String, theirs: String) -> String {
    if mine == before || mine == theirs { return theirs }
    if theirs == before { return mine }
    let (o, a, b) = (written(before), written(mine), written(theirs))
    let (inA, inB) = (matches(o, a), matches(o, b))
    var out: [String] = []
    var (i, j, k) = (0, 0, 0)
    while true {
        // The next line that nobody touched
        var next = i
        while next < o.count, inA[next] == nil || inB[next] == nil { next += 1 }
        let (toA, toB) = next < o.count ? (inA[next]!, inB[next]!) : (a.count, b.count)
        let (was, my, their) = (Array(o[i..<next]), Array(a[j..<toA]), Array(b[k..<toB]))
        if my == their || their == was { out += my }
        else if my == was { out += their }
        else { out += their + my.filter { !their.contains($0) && !was.contains($0) } }
        if next == o.count { return out.joined(separator: "\n") }
        out.append(o[next])
        (i, j, k) = (next + 1, toA + 1, toB + 1)
    }
}
