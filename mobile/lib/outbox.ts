/**
 * Documents that can be saved without a connection.
 *
 * Each has a client-made UUID which the API treats as "save this once": sending it again returns
 * the saved document. That makes it safe to queue after a timeout, when we cannot know whether
 * the server already saved it.
 */
import { create } from 'zustand';
import * as Crypto from 'expo-crypto';
import api, { errorMessage, isOffline } from './axios';
import { getDb, write } from './db';
import { session } from './session';

export type OutboxKind = 'pos-checkout' | 'sales-invoice' | 'purchase-invoice' | 'payment-receipt';

const ENDPOINT: Record<OutboxKind, string> = {
  'pos-checkout': '/pos/checkout',
  'sales-invoice': '/sales-invoices',
  'purchase-invoice': '/purchase-invoices',
  'payment-receipt': '/payment-receipts',
};

/** What lists show while the document waits. */
export interface OutboxSummary {
  title: string;
  amount: number;
  date: string;
}

export interface OutboxEntry {
  id: string;
  kind: OutboxKind;
  payload: Record<string, unknown>;
  summary: OutboxSummary;
  created_at: string;
  /** pending: waiting to be sent. rejected: the server refused it, the user must decide. */
  status: 'pending' | 'rejected';
  error: string | null;
}

export type SaveResult<T> = { queued: false; data: T } | { queued: true; id: string };

export const newId = () => Crypto.randomUUID();

export const useOutboxStore = create<{ entries: OutboxEntry[] }>(() => ({ entries: [] }));

export async function refreshOutbox(): Promise<OutboxEntry[]> {
  const db = await getDb();
  const rows = session.userId
    ? await db.getAllAsync<Record<'id' | 'kind' | 'payload' | 'summary' | 'created_at' | 'status', string> & { error: string | null }>(
        'SELECT * FROM outbox WHERE user_id = ? ORDER BY created_at, rowid', [session.userId])
    : [];
  const entries = rows.map((r) => ({
    ...r, payload: JSON.parse(r.payload), summary: JSON.parse(r.summary),
  })) as unknown as OutboxEntry[];
  useOutboxStore.setState({ entries });
  return entries;
}

/**
 * Save a new document: on the server if reachable, otherwise on this phone.
 * Create `id` once per form (useState(newId)), not per press, so a second press cannot
 * make a second document. Server refusals (422 etc.) are thrown for the form to show.
 */
export async function saveDocument<T>(
  kind: OutboxKind, id: string, payload: Record<string, unknown>, summary: OutboxSummary,
): Promise<SaveResult<T>> {
  try {
    const res = await api.post<{ data: T }>(ENDPOINT[kind], { ...payload, id }, { silent: true });
    // An earlier press may have queued this same document
    await write((db) => db.runAsync('DELETE FROM outbox WHERE id = ?', [id]));
    await refreshOutbox();
    return { queued: false, data: res.data.data };
  } catch (error) {
    if (!isOffline(error)) throw error;
    const userId = session.userId;
    if (!userId) throw error;
    await write((db) => db.runAsync(
      `INSERT OR REPLACE INTO outbox (id, user_id, kind, payload, summary, created_at, status, error)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL)`,
      [id, userId, kind, JSON.stringify(payload), JSON.stringify(summary), new Date().toISOString()]));
    await refreshOutbox();
    return { queued: true, id };
  }
}

/** Send waiting documents, oldest first. Stops at the first connection or server failure. */
export async function sendOutbox(): Promise<number> {
  const token = session.token;
  let sent = 0;
  for (const entry of (await refreshOutbox()).filter((e) => e.status === 'pending')) {
    if (session.token !== token) break; // signed out or changed user meanwhile
    try {
      await api.post(ENDPOINT[entry.kind], { ...entry.payload, id: entry.id }, { silent: true });
      await write((db) => db.runAsync('DELETE FROM outbox WHERE id = ?', [entry.id]));
      sent++;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      // No answer, signed out, too many requests or a server fault: try again later
      if (!status || status === 401 || status === 408 || status === 429 || status >= 500) break;
      await write((db) => db.runAsync("UPDATE outbox SET status = 'rejected', error = ? WHERE id = ?", [errorMessage(error), entry.id]));
    }
  }
  await refreshOutbox();
  return sent;
}

export async function retryRejected(id: string): Promise<void> {
  await write((db) => db.runAsync("UPDATE outbox SET status = 'pending', error = NULL WHERE id = ?", [id]));
  await refreshOutbox();
}

/** Permanently drops a document that exists only on this phone. Always confirm with the user first. */
export async function discardEntry(id: string): Promise<void> {
  await write((db) => db.runAsync('DELETE FROM outbox WHERE id = ?', [id]));
  await refreshOutbox();
}
