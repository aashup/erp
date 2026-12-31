package expo.modules.erpprint

import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Opens Android's print dialog. expo-print cannot ask for A4 there, so the dialog starts on Letter. */
class ErpPrintModule : Module() {
  // Android may throw away a page nothing refers to before it has loaded, and then it would never print
  private val loading = mutableSetOf<WebView>()

  override fun definition() = ModuleDefinition {
    Name("ErpPrint")

    AsyncFunction("print") { html: String, rollWidthMm: Int, promise: Promise ->
      val activity = appContext.throwingActivity
      val page = WebView(activity)
      page.settings.defaultTextEncodingName = "UTF-8"
      page.webViewClient = object : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String) {
          if (!loading.remove(view)) return
          try {
            // A printer without this roll size uses its own default paper. Sizes are in 1/1000 inch, as long as A4.
            val paper = if (rollWidthMm == 0) PrintAttributes.MediaSize.ISO_A4
              else PrintAttributes.MediaSize("roll_$rollWidthMm", "$rollWidthMm mm", rollWidthMm * 10000 / 254, 11690)
            val printer = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
            printer.print(
              "ERP X",
              view.createPrintDocumentAdapter("ERP X"),
              PrintAttributes.Builder().setMediaSize(paper).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build()
            )
            promise.resolve(null)
          } catch (e: Exception) {
            promise.reject(CodedException("ERR_PRINT", "Could not open the print dialog", e))
          }
        }
      }
      loading.add(page)
      page.loadDataWithBaseURL(null, html, "text/html; charset=utf-8", "UTF-8", null)
    }.runOnQueue(Queues.MAIN)
  }
}
