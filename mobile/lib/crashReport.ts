/**
 * Sends crashes to the API (POST /crash-reports). Reports wait on the phone until the server has
 * them. They hold the error and the screen, never what the user typed.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import Storage from 'expo-sqlite/kv-store';

type Kind = 'render' | 'fatal' | 'error';
interface CrashReport { id: string; [field: string]: string }

const KEY = 'crashReports';
const MAX_WAITING = 20;

const seen = new Set<string>(); // the same crash is reported once until the app is restarted
let sending: Promise<void> | null = null;
let page = '';

/** The path on screen, for crashes that do not come from a known screen. */
export const setCrashPage = (path: string) => { page = path; };

// Storage is synchronous because the phone may close the app right after a fatal error
function waiting(): CrashReport[] {
  try {
    const list = JSON.parse(Storage.getItemSync(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Never throws: a failure here must not hide the crash itself. */
export function reportCrash(error: unknown, kind: Kind, componentStack?: string | null, screen = page): void {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const message = `${e.name}: ${e.message}`.slice(0, 1000);
    if (seen.has(message) || seen.size >= MAX_WAITING) return;
    seen.add(message);

    const report: CrashReport = {
      id: randomUUID(), app: 'mobile', kind, message,
      stack: (e.stack ?? '').slice(0, 8000),
      component_stack: (componentStack ?? '').slice(0, 8000),
      page: screen.slice(0, 300),
      device: `${Platform.OS} ${Platform.Version}, app ${Constants.expoConfig?.version ?? 'unknown'}`,
      occurred_at: new Date().toISOString(),
    };
    Storage.setItemSync(KEY, JSON.stringify([...waiting(), report].slice(-MAX_WAITING)));
    void sendCrashReports();
  } catch {
    // storage is full or unavailable
  }
}

export function sendCrashReports(): Promise<void> {
  // After any run in progress, which may already have looked and found nothing
  const run: Promise<void> = (sending ?? Promise.resolve()).then(sendWaiting).finally(() => { if (sending === run) sending = null; });
  sending = run;
  return run;
}

async function sendWaiting(): Promise<void> {
  try {
    for (let report = waiting()[0]; report; report = waiting()[0]) {
      try {
        // Loaded only now, so that a crash inside the API client can still be saved
        const api = (require('./axios') as typeof import('./axios')).default;
        await api.post('/crash-reports', report, { silent: true });
      } catch (e) {
        // Try again later, unless the server refused the report itself
        if ((e as { response?: { status?: number } }).response?.status !== 422) return;
      }
      const { id } = report;
      Storage.setItemSync(KEY, JSON.stringify(waiting().filter((r) => r.id !== id)));
    }
  } catch {
    // storage is unavailable
  }
}

/** Catches errors outside React's rendering, such as in a button press. Call once at startup. */
export function startCrashReporting(): void {
  const { ErrorUtils } = globalThis as unknown as {
    ErrorUtils?: { getGlobalHandler(): (e: unknown, fatal?: boolean) => void; setGlobalHandler(h: (e: unknown, fatal?: boolean) => void): void };
  };
  if (!ErrorUtils) return;
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, fatal) => {
    reportCrash(error, fatal ? 'fatal' : 'error');
    // The usual handler closes the released app, so first allow up to 3 seconds to send the report.
    // Without this, a crash on every start would never reach the server.
    if (fatal && !__DEV__) {
      Promise.race([sendCrashReports(), new Promise((done) => setTimeout(done, 3000))]).then(() => previous?.(error, fatal));
    } else {
      previous?.(error, fatal);
    }
  });
}
