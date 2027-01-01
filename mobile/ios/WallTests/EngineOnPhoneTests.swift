import UIKit
import XCTest
import WallCore
@testable import WallApp

/// What only an iPhone can tell: the typeface, the pictures, the drawings.
final class OnPhoneTests: XCTestCase {
    /// Words are as wide as in the web app, so that lines break in the same places: these are the widths a browser gives.
    func testInterIsThere() {
        Typeface.begin()
        let look = Looks.of(.text)
        XCTAssertGreaterThan(Measure.width("Everything that belongs together", look), 150)
        XCTAssertGreaterThan(Measure.width("WWW", look), Measure.width("iii", look) * 2)
        var bold = look
        bold.weight = 700
        XCTAssertGreaterThan(Measure.width("Everything that belongs together", bold), Measure.width("Everything that belongs together", look))
    }

    /// Every symbol of a wall is read to its end, arcs too, and stays in its square.
    func testSymbols() {
        for sign in Badge.signs {
            let box = SVGPath.read(sign.path).boundingBoxOfPath
            XCTAssertTrue(CGRect(x: 2, y: 2, width: 20, height: 20).contains(box), "\(sign.name) \(box)")
            XCTAssertGreaterThan(min(box.width, box.height), 7, sign.name)
        }
        // A circle of two arcs, and a path that is closed right before the next.
        let circle = SVGPath.read("M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0z").boundingBoxOfPath
        for (got, want) in zip([circle.minX, circle.minY, circle.maxX, circle.maxY], [4, 4, 18, 18] as [CGFloat]) { XCTAssertEqual(got, want, accuracy: 0.01) }
    }

    func testPicturesLoseTheirPlace() throws {
        let image = UIGraphicsImageRenderer(size: CGSize(width: 900, height: 600)).image { c in
            UIColor.red.setFill()
            c.fill(CGRect(x: 0, y: 0, width: 900, height: 600))
        }
        let out = NSMutableData()
        let to = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil)!
        CGImageDestinationAddImage(to, image.cgImage!, [
            kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 45.4, kCGImagePropertyGPSLatitudeRef: "N"],
        ] as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(to))
        func place(_ d: Data) -> Any? {
            let s = CGImageSourceCreateWithData(d as CFData, nil)!
            return (CGImageSourceCopyPropertiesAtIndex(s, 0, nil) as? [CFString: Any])?[kCGImagePropertyGPSDictionary]
        }
        XCTAssertNotNil(place(out as Data))
        let p = try PictureFile(out as Data)
        XCTAssertNil(place(p.data))
        XCTAssertNil(place(p.small))
        XCTAssertEqual(p.width / p.height, 1.5, accuracy: 0.01)
        XCTAssertEqual(p.colors.count, 1)
    }

    /// A heavy photo is made light, and kept as it was only where the owner wants that, without its place.
    func testHeavyPicturesAreMadeLight() throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: CGSize(width: 3200, height: 1600), format: format).image { c in
            for x in 0..<160 {
                for y in 0..<80 {
                    UIColor(hue: CGFloat(x * y % 97) / 97, saturation: 1, brightness: CGFloat(x % 7) / 7, alpha: 1).setFill()
                    c.fill(CGRect(x: x * 20, y: y * 20, width: 20, height: 20))
                }
            }
        }
        func size(_ s: CGImageSource?) -> [Double] {
            let info = s.flatMap { CGImageSourceCopyPropertiesAtIndex($0, 0, nil) } as? [CFString: Any]
            return [kCGImagePropertyPixelWidth, kCGImagePropertyPixelHeight].map { info?[$0] as? Double ?? 0 }
        }
        func isPlaced(_ s: CGImageSource?) -> Bool {
            (s.flatMap { CGImageSourceCopyPropertiesAtIndex($0, 0, nil) } as? [CFString: Any])?[kCGImagePropertyGPSDictionary] != nil
        }
        for kind in ["public.jpeg", "public.heic"] {
            let out = NSMutableData()
            let to = CGImageDestinationCreateWithData(out, kind as CFString, 1, nil)!
            CGImageDestinationAddImage(to, image.cgImage!, [
                kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 45.4, kCGImagePropertyGPSLatitudeRef: "N"],
            ] as CFDictionary)
            XCTAssertTrue(CGImageDestinationFinalize(to))
            let p = try PictureFile(out as Data)
            XCTAssertEqual(size(CGImageSourceCreateWithData(p.data as CFData, nil)), [2560, 1280], kind)
            XCTAssertEqual(p.width, 3200, accuracy: 1)
            XCTAssertNil(p.original)
            let kept = try PictureFile(out as Data, Limits(originals: true))
            // Where the place cannot be taken out, there is no original.
            guard let original = kept.original else { XCTAssertNotEqual(kind, "public.jpeg"); continue }
            let whole = CGImageSourceCreateWithURL(original as CFURL, nil)
            XCTAssertEqual(size(whole), [3200, 1600], kind)
            XCTAssertFalse(isPlaced(whole), kind)
            try FileManager.default.removeItem(at: original)
        }
    }

    func testDrawingsAreRead() {
        let b = SVGPath.read("M0 0L10 0Q20 0 20 10l0 5h-5v5z").boundingBoxOfPath
        XCTAssertEqual(b, CGRect(x: 0, y: 0, width: 20, height: 20))
        XCTAssertTrue(SVGPath.read("nonsense").isEmpty)
    }

    /// 1,000 cards are drawn well within what one waits for while zooming.
    @MainActor func testThousandCards() async throws {
        Typeface.begin()
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let kept = try Kept(folder.appendingPathComponent("wall.db").path)
        let store = try await Store.open(kept)
        var wall = ""
        store.edit { d in
            wall = d.add(.wall, ["title": .string("Big"), "gone": .bool(false)])
            for i in 0..<1000 {
                d.add(.card, [
                    "wall": .string(wall), "type": .string("note"), "gone": .bool(false), "w": .number(260),
                    "x": .number(Double(i % 40) * 290), "y": .number(Double(i / 40) * 190),
                    "text": .string("# Card \(i)\nSome words to read on it\n[ ] and something to do"),
                ])
            }
        }
        let sight = Sight(store, wall), pictures = Pictures(try FileStore(folder, kept: kept)), colours = Colours(.current)
        func draw() -> Double {
            let start = CACurrentMediaTime()
            XCTAssertNotNil(Painter.preview(sight, wall, width: 1290, height: 2796, pixels: 3, colours, pictures))
            return CACurrentMediaTime() - start
        }
        _ = draw()
        let took = (0..<5).map { _ in draw() }.min()!
        print("1000 cards in \(Int(took * 1000)) ms")
        XCTAssertLessThan(took, 0.5)
    }
}
