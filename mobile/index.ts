// Before the app itself, so that crashes while it loads are reported too
import { reportCrash, sendCrashReports, startCrashReporting } from './lib/crashReport';

startCrashReporting();
sendCrashReports(); // from the last run; the app may crash again before its first screen

// "require" keeps this after the lines above; an "import" would run before them
try {
  require('expo-router/entry');
  // The router loads this later and hides its errors, then closes the app before they can be sent
  require('./app/_layout');
} catch (error) {
  if (__DEV__) throw error;
  reportCrash(error, 'fatal');
  require('./components/StartupCrash').show();
}
