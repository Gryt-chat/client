// Electron calls pid-of <windowID> synchronously, then include <pid> for
// a window or exclude <pid> for a screen. Only capture commands emit PCM.
// Stop by closing stdin or sending any byte. Requires macOS 13+.

import CoreGraphics
import AVFoundation
import Foundation
import ScreenCaptureKit

// MARK: - Stream output delegate

@available(macOS 13.0, *)
class AudioOutputHandler: NSObject, SCStreamOutput, SCStreamDelegate {
    private let channels: Int = 2

    func stream(
        _ stream: SCStream,
        didOutputSampleBuffer sampleBuffer: CMSampleBuffer,
        of type: SCStreamOutputType
    ) {
        guard type == .audio else { return }
        // ScreenCaptureKit normally supplies planar Float32. The worklet
        // expects interleaved signed 16-bit stereo, even for a mono input.
        guard let desc = sampleBuffer.formatDescription,
              let format = CMAudioFormatDescriptionGetStreamBasicDescription(desc)?.pointee,
              format.mFormatID == kAudioFormatLinearPCM,
              format.mFormatFlags & kAudioFormatFlagIsFloat != 0,
              format.mBitsPerChannel == 32, format.mSampleRate == 48000,
              format.mChannelsPerFrame == 1 || format.mChannelsPerFrame == 2 else { return }
        let frames = sampleBuffer.numSamples
        let planar = format.mFormatFlags & kAudioFormatFlagIsNonInterleaved != 0
        let stride = planar ? 1 : Int(format.mChannelsPerFrame)
        guard frames > 0 else { return }
        try? sampleBuffer.withAudioBufferList { buffers, _ in
            guard buffers.count >= (planar ? Int(format.mChannelsPerFrame) : 1),
                  buffers.allSatisfy({ $0.mData != nil &&
                      Int($0.mDataByteSize) >= frames * stride * MemoryLayout<Float>.size }) else { return }
            var pcm = [Int16](repeating: 0, count: frames * channels)
            for ch in 0..<channels {
                let src = min(ch, Int(format.mChannelsPerFrame) - 1)
                let samples = buffers[planar ? src : 0].mData!.assumingMemoryBound(to: Float.self)
                for i in 0..<frames {
                    let value = samples[i * stride + (planar ? 0 : src)]
                    pcm[i * channels + ch] = Int16(max(-1, min(1, value)) * Float(Int16.max))
                }
            }
            pcm.withUnsafeBytes { buf in
                _ = fwrite(buf.baseAddress, 1, buf.count, stdout)
            }
            fflush(stdout)
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        reportError(error)
        exit(1)
    }
}

// electron/captureHealth.ts reads the bracketed domain and code to spot a refused permission.
func reportError(_ error: Error) {
    let ns = error as NSError
    fputs("Error: \(ns.localizedDescription) [\(ns.domain) \(ns.code)]\n", stderr)
}

// SCStream holds its outputs weakly, so a handler kept only by a local is freed and no audio arrives.
var keepAlive: [AnyObject] = []

// MARK: - Stdin watcher

func watchStdin(stopHandler: @escaping () -> Void) {
    DispatchQueue.global(qos: .utility).async {
        var buf = [UInt8](repeating: 0, count: 16)
        // Blocks until stdin receives data or EOF
        let _ = read(STDIN_FILENO, &buf, buf.count)
        stopHandler()
    }
}

// MARK: - Main

func fail(_ message: String) -> Never {
    fputs(message + "\n", stderr)
    exit(1)
}

let args = CommandLine.arguments
guard args.count == 3 else { fail("Expected pid-of <windowID>, include <pid> or exclude <pid>") }
if args[1] == "pid-of" {
    guard let id = CGWindowID(args[2]), id != kCGNullWindowID,
          let windows = CGWindowListCopyWindowInfo(.optionIncludingWindow, id) as? [[String: Any]],
          let window = windows.first(where: { $0[kCGWindowNumber as String] as? CGWindowID == id }),
          let owner = window[kCGWindowOwnerPID as String] as? pid_t, owner > 0
    else { fail("Window has no owner") }
    print(owner)
    exit(0)
}
guard ["include", "exclude"].contains(args[1]), let pid = pid_t(args[2]), pid > 0
else { fail("Invalid capture mode or process") }

if #available(macOS 13.0, *) {
    let semaphore = DispatchSemaphore(value: 0)

    Task {
        do {
            let content = try await SCShareableContent.current
            guard let display = content.displays.first else {
                fputs("No display found\n", stderr)
                exit(1)
            }

            // Never widen a closed or unresolved window to the whole system.
            guard let app = content.applications.first(where: { $0.processID == pid })
            else { fail("Application is no longer available") }
            let filter: SCContentFilter
            if args[1] == "include" {
                filter = SCContentFilter(display: display, including: [app], exceptingWindows: [])
            } else {
                // excludesCurrentProcessAudio alone only excludes this helper.
                filter = SCContentFilter(display: display, excludingApplications: [app], exceptingWindows: [])
            }

            let config = SCStreamConfiguration()
            config.capturesAudio = true
            config.excludesCurrentProcessAudio = true
            config.sampleRate = 48000
            config.channelCount = 2

            // We only want audio — minimize video overhead
            config.width = 2
            config.height = 2
            config.minimumFrameInterval = CMTime(value: 1, timescale: 1)

            let handler = AudioOutputHandler()
            let stream = SCStream(filter: filter, configuration: config, delegate: handler)
            keepAlive = [handler, stream]
            try stream.addStreamOutput(handler, type: .audio, sampleHandlerQueue: .global(qos: .userInteractive))
            try await stream.startCapture()

            watchStdin {
                Task {
                    try? await stream.stopCapture()
                    semaphore.signal()
                }
            }
        } catch {
            reportError(error)
            exit(1)
        }
    }

    semaphore.wait()
} else {
    fputs("Requires macOS 13.0 or later\n", stderr)
    exit(1)
}
