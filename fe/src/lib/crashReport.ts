/**
 * Sends crashes to the API (POST /crash-reports). Reports wait in localStorage until the server
 * has them, so a crash while offline is not lost. They hold the error and the page address, never
 * what the user typed.
 */
import { isOnline, onConnectionChange } from './connection';

type Kind = 'render' | 'error' | 'promise';

interface CrashReport {
  id: string;
  app: 'web';
  kind: Kind;
  message: string;
  stack: string;
  component_stack: string;
  page: string;
  device: string;
  occurred_at: string;
}

const KEY = 'crashReports';
const MAX_WAITING = 20;
const URL = `${import.meta.env.VITE_API_URL ?? ''}/api/v1/crash-reports`;

const seen = new Set<string>(); // the same crash is reported once until the page is reloaded
let sending = false;

function waiting(): CrashReport[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Never throws: a failure here must not hide the crash itself. */
export function reportCrash(error: unknown, kind: Kind, componentStack?: string | null): void {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const message = `${e.name}: ${e.message}`.slice(0, 1000);
    if (seen.has(message) || seen.size >= MAX_WAITING) return;
    seen.add(message);

    const report: CrashReport = {
      id: crypto.randomUUID?.() ?? '00000000-0000-4000-8000-' + String(Date.now()).slice(-12),
      app: 'web', kind, message,
      stack: (e.stack ?? '').slice(0, 8000),
      component_stack: (componentStack ?? '').slice(0, 8000),
      page: window.location.pathname.slice(0, 300), // without the query, which can hold search text
      device: navigator.userAgent.slice(0, 300),
      occurred_at: new Date().toISOString(),
    };
    localStorage.setItem(KEY, JSON.stringify([...waiting(), report].slice(-MAX_WAITING)));
    void sendCrashReports();
  } catch {
    // storage is full or blocked
  }
}

/** Uses fetch, not the shared axios client, which would show a toast or sign the user out. */
export async function sendCrashReports(): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    for (let report = waiting()[0]; report; report = waiting()[0]) {
      const token = localStorage.getItem('token');
      const res = await fetch(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        body: JSON.stringify(report),
      });
      if (!res.ok && res.status !== 422) return; // try again later; a refused report never will succeed
      const { id } = report;
      localStorage.setItem(KEY, JSON.stringify(waiting().filter((r) => r.id !== id)));
    }
  } catch {
    // offline; sent when the connection returns or the app is next opened
  } finally {
    sending = false;
  }
}

/** Catches errors outside React's rendering, such as in a click handler. Call once at startup. */
export function startCrashReporting(): void {
  window.addEventListener('error', (event) => {
    if (event.error) reportCrash(event.error, 'error'); // without one it is browser noise or another site's script
  });
  window.addEventListener('unhandledrejection', (event) => {
    // A failed API call is not a crash: the user has already seen a message
    if (!event.reason?.isAxiosError) reportCrash(event.reason, 'promise');
  });
  onConnectionChange(() => { if (isOnline()) void sendCrashReports(); });
  void sendCrashReports();
}
