import AVFoundation
import Foundation
import UniformTypeIdentifiers

/// A picture from near the beginning of a film.
enum Still {
    static func of(_ film: URL) async -> Data? {
        guard let type = UTType(filenameExtension: film.pathExtension), type.conforms(to: .movie) else { return nil }
        let asset = AVURLAsset(url: film)
        let maker = AVAssetImageGenerator(asset: asset)
        maker.appliesPreferredTrackTransform = true
        maker.maximumSize = CGSize(width: 1600, height: 1600)
        let length = (try? await asset.load(.duration).seconds) ?? 0
        guard let (image, _) = try? await maker.image(at: CMTime(seconds: min(1, length / 4), preferredTimescale: 600)) else { return nil }
        return PictureFile.encoded(image, .jpeg, 0.85)
    }
}
