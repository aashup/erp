/**
 * Whether the ERP server can be reached. A browser only knows if the computer has a network; the
 * desktop app also notices when the network works but the server does not answer.
 */
import axios from 'axios';
import { desktop } from './desktop';

const CHECK_EVERY = 15_000;

let online = navigator.onLine;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const isOnline = () => online;

export function onConnectionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setOnline(value: boolean) {
  if (value) {
    clearTimeout(timer);
    timer = undefined;
  } else if (desktop) {
    timer ??= setTimeout(() => { timer = undefined; void check(); }, CHECK_EVERY);
  }
  if (online === value) return;
  online = value;
  listeners.forEach((l) => l());
}

async function check() {
  try {
    setOnline((await fetch('/up', { signal: AbortSignal.timeout(10_000) })).ok);
  } catch {
    setOnline(false);
  }
}

/** Called by the API client after each request. */
export function reportReached(reached: boolean) {
  if (desktop) setOnline(reached);
}

if (desktop) {
  window.addEventListener('online', () => void check());
  window.addEventListener('offline', () => void check()); // the server may be on this computer
  void check();
} else {
  window.addEventListener('online', () => setOnline(true));
  window.addEventListener('offline', () => setOnline(false));
}

/** True when the server gave no answer, so it may or may not have seen the request. */
export function isUnreachable(error: unknown): boolean {
  if (!axios.isAxiosError(error) || error.code === 'ERR_CANCELED') return false;
  return !error.response || [502, 503, 504].includes(error.response.status);
}
