// Before the app itself, so that crashes while it loads are reported too
import { sendCrashReports, startCrashReporting } from './lib/crashReport';

startCrashReporting();
sendCrashReports(); // from the last run; the app may crash again before its first screen

// "require" keeps this after the lines above; an "import" would run before them
require('expo-router/entry');
