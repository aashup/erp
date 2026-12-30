const { withMainActivity } = require('expo/config-plugins');

const CLASS = 'class MainActivity : ReactActivity() {\n';
const CODE = `  /**
   * Android undoes the light or dark theme chosen in the app while the splash screen closes, but AppCompat
   * believes it is still set. Set it again before a touch can open a date picker or an alert.
   */
  override fun onUserInteraction() {
    super.onUserInteraction()
    val chosen = when (androidx.appcompat.app.AppCompatDelegate.getDefaultNightMode()) {
      androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_YES -> android.content.res.Configuration.UI_MODE_NIGHT_YES
      androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_NO -> android.content.res.Configuration.UI_MODE_NIGHT_NO
      else -> return
    }
    val shown = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
    if (shown != chosen) onConfigurationChanged(resources.configuration)
  }

`;

module.exports = (config) => withMainActivity(config, (mod) => {
  const { contents } = mod.modResults;
  if (contents.includes('override fun onUserInteraction')) return mod;
  if (!contents.includes(CLASS)) throw new Error('withDialogTheme: MainActivity has changed');
  mod.modResults.contents = contents.replace(CLASS, CLASS + CODE);
  return mod;
});
