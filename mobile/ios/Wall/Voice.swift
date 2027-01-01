import AVFoundation
import Observation
import Speech
import SwiftUI

/// Records what one says, and writes it down when the phone can do that by itself: no sound leaves it for that.
@MainActor @Observable
final class Voice {
    private(set) var isOn = false
    private(set) var isWriting = false
    private(set) var problem: String?
    private(set) var levels: [Double] = []
    private(set) var seconds = 0.0
    @ObservationIgnored private var recorder: AVAudioRecorder?
    @ObservationIgnored private var timer: Timer?

    func begin() async {
        guard !isOn else { return }
        problem = nil
        isOn = true
        guard await AVAudioApplication.requestRecordPermission() else {
            problem = String(localized: "Wall may not use the microphone. Allow it in Settings.")
            return
        }
        do {
            let s = AVAudioSession.sharedInstance()
            try s.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
            try s.setActive(true)
            let when = Date.now.formatted(.dateTime.day().month(.abbreviated).hour().minute()).replacingOccurrences(of: ":", with: ".").replacingOccurrences(of: "/", with: "-")
            let place = Incoming.folder.appendingPathComponent(UUID().uuidString)
            try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
            let url = place.appendingPathComponent(String(localized: "Voice") + " \(when).m4a")
            let r = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44_100, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64_000,
            ])
            r.isMeteringEnabled = true
            r.record()
            recorder = r
            (levels, seconds) = ([], 0)
            Haptic.lift()
            timer = Timer.scheduledTimer(withTimeInterval: 0.06, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.hear() } }
        } catch {
            problem = String(localized: "The recording could not begin.")
        }
    }

    private func hear() {
        guard let r = recorder else { return }
        r.updateMeters()
        seconds = r.currentTime
        levels.append(pow(10, Double(r.averagePower(forChannel: 0)) / 34))
        if levels.count > 60 { levels.removeFirst() }
    }

    /// Ends the recording: the sound, and the words in it when the phone can tell them.
    func end() async -> (URL, String)? {
        guard let r = recorder else { drop(); return nil }
        timer?.invalidate()
        r.stop()
        recorder = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        Haptic.tick()
        isWriting = true
        let words = await Voice.words(r.url)
        (isOn, isWriting) = (false, false)
        return (r.url, words)
    }

    func drop() {
        timer?.invalidate()
        recorder?.stop()
        recorder?.deleteRecording()
        recorder = nil
        (isOn, isWriting, problem) = (false, false, nil)
    }

    private static func words(_ sound: URL) async -> String {
        let status = await withCheckedContinuation { done in SFSpeechRecognizer.requestAuthorization { done.resume(returning: $0) } }
        guard status == .authorized, let r = SFSpeechRecognizer(), r.isAvailable, r.supportsOnDeviceRecognition else { return "" }
        let ask = SFSpeechURLRecognitionRequest(url: sound)
        ask.requiresOnDeviceRecognition = true
        ask.shouldReportPartialResults = false
        ask.addsPunctuation = true
        let once = Once()
        return await withCheckedContinuation { done in
            r.recognitionTask(with: ask) { result, error in
                if let result, result.isFinal { once.run { done.resume(returning: result.bestTranscription.formattedString) } }
                if error != nil { once.run { done.resume(returning: "") } }
            }
        }
    }
    private final class Once: @unchecked Sendable {
        private let lock = NSLock()
        private var isDone = false
        func run(_ what: () -> Void) {
            lock.lock()
            defer { lock.unlock() }
            if !isDone { isDone = true; what() }
        }
    }
}

struct VoiceBar: View {
    let voice: Voice
    let done: (URL, String) -> Void

    var body: some View {
        HStack(spacing: 14) {
            if let problem = voice.problem {
                Text(problem).font(.subheadline).foregroundStyle(Color.danger)
                Spacer(minLength: 0)
                Button("Close", systemImage: "xmark") { voice.drop() }.labelStyle(.iconOnly).frame(width: 44, height: 44)
            } else if voice.isWriting {
                ProgressView()
                Text("Writing down what you said…").foregroundStyle(Color.muted)
                Spacer(minLength: 0)
            } else {
                Canvas { c, size in
                    let step = size.width / 60
                    for (i, level) in voice.levels.enumerated() {
                        let h = max(3, min(1, level) * size.height)
                        let r = CGRect(x: size.width - CGFloat(voice.levels.count - i) * step, y: (size.height - h) / 2, width: step * 0.55, height: h)
                        c.fill(Path(roundedRect: r, cornerRadius: step * 0.28), with: .color(.accentText))
                    }
                }
                .frame(height: 36)
                .accessibilityHidden(true)
                Text(Duration.seconds(voice.seconds).formatted(.time(pattern: .minuteSecond))).monospacedDigit().foregroundStyle(Color.muted)
                Button {
                    Task { if let (url, words) = await voice.end() { done(url, words) } }
                } label: {
                    Image(systemName: "stop.fill").foregroundStyle(.white).frame(width: 48, height: 48).background(Color.danger, in: .circle)
                }
                .accessibilityLabel("Stop recording")
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .frame(minHeight: 68)
        .background(Color.wall, in: .rect(cornerRadius: 18, style: .continuous))
    }
}
