import ExpoModulesCore
import Vision

public class TextReaderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TextReader")

    // Runs off the main thread. Vision applies the photo's rotation when it opens the file itself
    AsyncFunction("read") { (url: URL) -> [String] in
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = false // it would "correct" brand names
      try VNImageRequestHandler(url: url).perform([request])
      return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    }
  }
}
