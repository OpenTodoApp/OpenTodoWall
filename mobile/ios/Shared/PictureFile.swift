import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
import WallCore

/// A picture as the server takes it: PNG, JPEG, WebP or GIF, without the place it was taken, and a small version of it. It
/// reads from the file and never holds the picture whole, as a share extension has little memory.
struct PictureFile {
    var data: Data
    var small: Data
    /// Its size in points of the wall, before it is made to fit.
    var width: Double
    var height: Double
    var colors: [String]

    init?(_ from: URL) {
        guard let source = CGImageSourceCreateWithURL(from as CFURL, nil) else { return nil }
        self.init(source, raw: try? Data(contentsOf: from, options: .mappedIfSafe))
    }
    init?(_ data: Data) {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        self.init(source, raw: data)
    }

    private init?(_ source: CGImageSource, raw: Data?) {
        guard CGImageSourceGetCount(source) > 0, let small = PictureFile.reduced(source, to: Int(Most.small)) else { return nil }
        let type = CGImageSourceGetType(source).flatMap { UTType($0 as String) }
        if type == .gif || type == .webP, let raw {
            data = raw
        } else if type == .jpeg || type == .png, let same = PictureFile.withoutPlace(source, type!) {
            data = same
        } else {
            // HEIC and the rest become a JPEG, at most as large as a screen ever shows.
            guard let image = PictureFile.reduced(source, to: 4096), let jpeg = PictureFile.encoded(image, .jpeg, 0.88) else { return nil }
            data = jpeg
        }
        let clear = ![.none, .noneSkipFirst, .noneSkipLast].contains(small.alphaInfo)
        guard let bytes = PictureFile.encoded(small, clear ? .png : .jpeg, 0.82) else { return nil }
        self.small = bytes
        let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let w = (info?[kCGImagePropertyPixelWidth] as? Double) ?? Double(small.width)
        let h = (info?[kCGImagePropertyPixelHeight] as? Double) ?? Double(small.height)
        let long = max(w, h) / Double(max(small.width, small.height))
        // The small one has been turned the right way up.
        (width, height) = (Double(small.width) * long, Double(small.height) * long)
        colors = PictureFile.standOut(small)
    }

    /// The same bytes of the picture, without where it was taken.
    private static func withoutPlace(_ source: CGImageSource, _ type: UTType) -> Data? {
        let out = NSMutableData()
        guard let to = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else { return nil }
        let options: [CFString: Any] = [kCGImageMetadataShouldExcludeGPS: true, kCGImageDestinationMergeMetadata: true, kCGImageDestinationMetadata: CGImageMetadataCreateMutable()]
        return CGImageDestinationCopyImageSource(to, source, options as CFDictionary, nil) ? out as Data : nil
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
