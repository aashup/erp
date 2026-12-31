package expo.modules.textreader

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TextReaderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TextReader")

    AsyncFunction("read") { uri: Uri, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val image = InputImage.fromFilePath(context, uri) // applies the photo's rotation
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(image)
        .addOnSuccessListener { text -> promise.resolve(text.textBlocks.flatMap { block -> block.lines.map { it.text } }) }
        .addOnFailureListener { error -> promise.reject("ERR_TEXT_READER", error.message, error) }
        .addOnCompleteListener { recognizer.close() }
    }
  }
}
