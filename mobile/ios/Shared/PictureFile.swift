import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
import WallCore

/// A picture as the server takes it: PNG, JPEG, WebP or GIF, light, without the place it was taken, and a small version of it.
/// It reads from the file and never holds the picture whole, as a share extension has little memory.
struct PictureFile {
    /// `tooHeavy` is one that cannot be made light enough: it moves.
    enum Problem: Error { case unreadable, tooHeavy }
    var data: Data
    var small: Data
    /// Its size in points of the wall, before it is made to fit.
    var width: Double
    var height: Double
    var colors: [String]
    /// The file as it was, without the place, when it was made light and the owner keeps those: to be taken or removed.
    var original: URL?

    init(_ from: URL, _ limits: Limits = Limits()) throws {
        guard let source = CGImageSourceCreateWithURL(from as CFURL, nil), let raw = try? Data(contentsOf: from, options: .mappedIfSafe) else { throw Problem.unreadable }
        try self.init(source, raw: raw, limits)
    }
    init(_ data: Data, _ limits: Limits = Limits()) throws {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { throw Problem.unreadable }
        try self.init(source, raw: data, limits)
    }

    private init(_ source: CGImageSource, raw: Data, _ limits: Limits) throws {
        guard CGImageSourceGetCount(source) > 0, let small = PictureFile.reduced(source, to: Int(Most.small)) else { throw Problem.unreadable }
        let type = CGImageSourceGetType(source).flatMap { UTType($0 as String) }
        let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let w = (info?[kCGImagePropertyPixelWidth] as? Double) ?? Double(small.width)
        let h = (info?[kCGImagePropertyPixelHeight] as? Double) ?? Double(small.height)
        let long = max(w, h) / Double(max(small.width, small.height))
        // The small one has been turned the right way up.
        (width, height) = (Double(small.width) * long, Double(small.height) * long)
        colors = PictureFile.standOut(small)
        guard let bytes = PictureFile.encoded(small) else { throw Problem.unreadable }
        self.small = bytes

        let isTaken = type == .jpeg || type == .png || type == .gif || type == .webP
        let fits = max(w, h) <= Double(Most.detail)
        let isMany = CGImageSourceGetCount(source) > 1
        func unplaced() -> Data? { type == .jpeg || (type == .png && !isMany) ? PictureFile.withoutPlace(source, type!) : raw }
        if isTaken, fits, raw.count <= min(Most.light, limits.picture), let same = unplaced() {
            data = same
        } else if isTaken, type == .gif || (type != .jpeg && isMany) {
            // To draw one that moves would stop it.
            if raw.count > limits.picture { throw Problem.tooHeavy }
            data = raw
        } else {
            // HEIC and the rest, and what is heavy, are drawn again.
            guard var drawn = PictureFile.reduced(source, to: Most.detail).flatMap(PictureFile.encoded) else { throw Problem.unreadable }
            // What is see-through is a heavy PNG here.
            var side = Most.detail * 7 / 10
            while drawn.count > limits.picture, side > Int(Most.small), let less = PictureFile.reduced(source, to: side).flatMap(PictureFile.encoded) {
                drawn = less
                side = side * 7 / 10
            }
            if isTaken, fits, raw.count <= min(drawn.count, limits.picture), let same = unplaced() {
                data = same
            } else {
                data = drawn
                if limits.originals, raw.count <= limits.file { original = PictureFile.asItWas(source, raw, type) }
            }
        }
    }

    /// The file to keep beside the light picture, without the place: nil when the place cannot be taken out of it.
    private static func asItWas(_ source: CGImageSource, _ raw: Data, _ type: UTType?) -> URL? {
        let to = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        func isPlaced(_ s: CGImageSource) -> Bool {
            (CGImageSourceCopyPropertiesAtIndex(s, 0, nil) as? [CFString: Any])?[kCGImagePropertyGPSDictionary] != nil
        }
        if !isPlaced(source) { return (try? raw.write(to: to)).map { to } }
        if let type, let out = CGImageDestinationCreateWithURL(to as CFURL, type.identifier as CFString, 1, nil),
            CGImageDestinationCopyImageSource(out, source, bare, nil), let now = CGImageSourceCreateWithURL(to as CFURL, nil), !isPlaced(now) {
            return to
        }
        try? FileManager.default.removeItem(at: to)
        return nil
    }

    /// The same bytes of the picture, without where it was taken.
    private static func withoutPlace(_ source: CGImageSource, _ type: UTType) -> Data? {
        let out = NSMutableData()
        guard let to = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else { return nil }
        return CGImageDestinationCopyImageSource(to, source, bare, nil) ? out as Data : nil
    }
    private static var bare: CFDictionary {
        [kCGImageMetadataShouldExcludeGPS: true, kCGImageDestinationMergeMetadata: true, kCGImageDestinationMetadata: CGImageMetadataCreateMutable()] as CFDictionary
    }

    /// As light as it looks the same, see-through where it was.
    private static func encoded(_ image: CGImage) -> Data? {
        encoded(image, [.none, .noneSkipFirst, .noneSkipLast].contains(image.alphaInfo) ? .jpeg : .png, 0.82)
    }

    static func reduced(_ source: CGImageSource, to most: Int) -> CGImage? {
        CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: most,
        ] as CFDictionary)
    }

    static func encoded(_ image: CGImage, _ type: UTType, _ quality: Double) -> Data? {
        let out = NSMutableData()
        guard let to = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(to, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(to) ? out as Data : nil
    }

    private static func standOut(_ image: CGImage) -> [String] {
        let n = 48
        var pixels = [UInt8](repeating: 0, count: n * n * 4)
        let drawn = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard let g = CGContext(
                data: bytes.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
                space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return false }
            g.interpolationQuality = .medium
            g.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
            return true
        }
        return drawn ? Colour.standOut(pixels) : []
    }
}
