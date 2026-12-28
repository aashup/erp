// Imported first in main.tsx, so that crashes while the rest of the app loads are reported too.
import { startCrashReporting } from './crashReport';

startCrashReporting();
