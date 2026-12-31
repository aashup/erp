import type { AxiosRequestConfig } from 'axios';
import { db } from './db';
import api, { errorMessage } from './axios';
import { isOnline, isUnreachable } from './connection';
import { desktop } from './desktop';
import { currentUser, dropOldAnswers } from './offlineAnswers';
import { calcGST, calcRoundOff, round2 } from './utils';
import type { ApiResponse, PendingInvoice, POSPendingCheckout, SalesInvoice } from '@/types';

type SyncTable =
  | 'items'
  | 'parties'
  | 'godowns'
  | 'branches'
  | 'batches'
  | 'purchaseOrders'
  | 'purchaseInvoices'
  | 'salesOrders'
  | 'salesInvoices'
  | 'vouchers'
  | 'paymentReceipts'
  | 'accountingGroups'
  | 'ledgers'
  | 'itemGroups'
  | 'units'
  | 'financialYears'
  | 'purchaseInvoiceLines'
  | 'salesInvoiceLines'
  | 'poLines'
  | 'soLines'
  | 'voucherLines'
  | 'itemAlternateUnits'
  | 'stockBalances';

const tableToApiName: Record<SyncTable, string> = {
  items:                'items',
  parties:              'parties',
  godowns:              'godowns',
  branches:             'branches',
  batches:              'batches',
  purchaseOrders:       'purchase_orders',
  purchaseInvoices:     'purchase_invoices',
  salesOrders:          'sales_orders',
  salesInvoices:        'sales_invoices',
  vouchers:             'vouchers',
  paymentReceipts:      'payment_receipts',
  accountingGroups:     'accounting_groups',
  ledgers:              'ledgers',
  itemGroups:           'item_groups',
  units:                'units',
  financialYears:       'financial_years',
  purchaseInvoiceLines: 'purchase_invoice_lines',
  salesInvoiceLines:    'sales_invoice_lines',
  poLines:              'po_lines',
  soLines:              'so_lines',
  voucherLines:         'voucher_lines',
  itemAlternateUnits:   'item_alternate_units',
  stockBalances:        'stock_balances',
};

/**
 * Tables that are only ever pulled. The server refuses raw pushes of these because they
 * need numbering, stock and accounting entries. Offline sales and purchases wait in
 * posPendingCheckouts / pendingInvoices and are sent to their own endpoints.
 */
const PULL_ONLY: ReadonlySet<string> = new Set<SyncTable>([
  'salesInvoices',
  'salesInvoiceLines',
  'purchaseInvoices',
  'purchaseInvoiceLines',
  'vouchers',
  'voucherLines',
  'paymentReceipts',
  'stockBalances',
]);

const pushTables = Object.entries(tableToApiName).filter(([name]) => !PULL_ONLY.has(name));

function getLastSyncedAt(): string | null {
  return localStorage.getItem('last_synced_at');
}

function setLastSyncedAt(timestamp: string) {
  localStorage.setItem('last_synced_at', timestamp);
}

export async function pushPendingChanges(): Promise<number> {
  const changes: { table: string; records: unknown[] }[] = [];
  const companyId = currentUser()?.company_id;

  for (const [tableName, apiName] of pushTables) {
    const table = db.table(tableName);
    // Records of another company wait until one of its users signs in here
    const pending = (await table.where('sync_status').equals('pending').toArray())
      .filter((r) => !r.company_id || r.company_id === companyId);

    if (pending.length > 0) {
      changes.push({ table: apiName, records: pending });
    }
  }

  if (changes.length === 0) return 0;

  const res = await api.post('/sync/push', { changes }, { silent: true });
  const syncedCount = res.data.synced_count as number;
  const failed = new Map(((res.data.failed as { id: string; error: string }[]) ?? []).map((f) => [f.id, f.error]));

  // Mark pushed records as synced (or conflict if the server rejected them)
  for (const change of changes) {
    const localTable = Object.entries(tableToApiName).find(
      ([, v]) => v === change.table
    )?.[0];
    if (!localTable) continue;

    const table = db.table(localTable);
    for (const record of change.records as { id: string }[]) {
      if (failed.has(record.id)) {
        await table.update(record.id, { sync_status: 'conflict', sync_error: failed.get(record.id) });
      } else {
        await table.update(record.id, {
          sync_status: 'synced',
          sync_error: undefined,
          synced_at: new Date().toISOString(),
        });
      }
    }
  }

  return syncedCount;
}

interface PullPage {
  data: Record<string, { id: string; deleted_at?: string | null }[]>;
  synced_at: string;
  has_more: boolean;
  next_cursor: string | null;
}

export async function pullServerChanges(): Promise<number> {
  const lastSyncedAt = getLastSyncedAt();
  let totalPulled = 0;
  let cursor: string | null = null;
  let page: PullPage;

  do {
    const params: Record<string, string> = {};
    if (cursor) params.cursor = cursor;
    else if (lastSyncedAt) params.last_synced_at = lastSyncedAt;

    page = (await api.get<PullPage>('/sync/pull', { params, silent: true })).data;

    for (const [apiName, records] of Object.entries(page.data)) {
      const localTable = Object.entries(tableToApiName).find(
        ([, v]) => v === apiName
      )?.[0];
      if (!localTable) continue;

      const table = db.table(localTable);

      for (const record of records) {
        const existing = await table.get(record.id);

        if (existing && existing.sync_status === 'pending') {
          // Local has unsaved changes — flag as conflict
          await table.update(record.id, { sync_status: 'conflict' });
        } else if (record.deleted_at) {
          await table.delete(record.id);
        } else {
          // Server wins — upsert
          await table.put({ ...record, sync_status: 'synced' });
        }
        totalPulled++;
      }
    }

    cursor = page.next_cursor;
  } while (page.has_more);

  // Only after the last page: an interrupted pull must start again, not skip the rest
  setLastSyncedAt(page.synced_at);
  return totalPulled;
}

let running: Promise<{ pushed: number; pulled: number }> | null = null;

/** Send everything that waits, then download changes. Calls made while one is running share it. */
export function syncAll(): Promise<{ pushed: number; pulled: number }> {
  running ??= (async () => {
    try {
      // Masters first: a queued bill may be for a customer that was also created offline
      let pushed = await pushPendingChanges();
      pushed += await sendWaitingDocuments();
      const pulled = await pullServerChanges();
      await prepareOffline();
      return { pushed, pulled };
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Fetch what billing and printing need, so they work offline even if never opened before. */
async function prepareOffline(): Promise<void> {
  const quietly = <T>(url: string, params: Record<string, string> = {}) =>
    api.get<{ data?: T }>(url, { params, silent: true }).then((r) => r.data.data, () => undefined);

  const templates = await quietly<unknown[]>('/thermal-templates', { per_page: '100' });
  if (templates) localStorage.setItem('pos_thermal_templates', JSON.stringify(templates));
  if (!desktop) return;
  await Promise.all([
    quietly('/company-settings'),
    quietly('/financial-years', { per_page: '50' }),
    dropOldAnswers(),
  ]);
}

/**
 * Full bootstrap pull — clears last_synced_at so ALL company data is fetched.
 * Call once after login to seed Dexie with the complete dataset.
 */
export async function bootstrapAllData(): Promise<number> {
  localStorage.removeItem('last_synced_at');
  return pullServerChanges();
}

/**
 * Remove downloaded data and clear the sync timestamp. Call on logout so the next user starts
 * with a clean slate. What the server doesn't have yet stays, and is sent when a user of the
 * same company signs in here again.
 */
export async function clearLocalData(): Promise<void> {
  await Promise.all([
    ...Object.keys(tableToApiName).map((tableName) =>
      db.table(tableName).filter((r) => r.sync_status !== 'pending' && r.sync_status !== 'conflict').delete()
    ),
    db.responses.clear(),
  ]);
  localStorage.removeItem('last_synced_at');
}

/**
 * Build a Dexie record for offline-first creates/updates.
 * Sets sync_status:'pending' so the sync engine pushes it when back online.
 */
export function buildSyncRecord<T>(
  data: Partial<T>,
  companyId: string,
  existingId?: string,
  existingCreatedAt?: string,
): T {
  const now = new Date().toISOString();
  return {
    ...data,
    id: existingId ?? crypto.randomUUID(),
    company_id: companyId,
    sync_status: 'pending' as const,
    device_id: null,
    synced_at: null,
    updated_at_local: now,
    created_at: existingCreatedAt ?? now,
    updated_at: now,
  } as T;
}

/**
 * Save a master record (party, godown…): on the server if it can be reached, otherwise here for
 * the next sync. Refusals (422 etc.) are thrown.
 */
export async function saveMaster<T extends { id: string }>(
  tableName: 'parties' | 'branches' | 'godowns' | 'ledgers',
  data: Partial<T>,
  send: () => Promise<{ data: ApiResponse<T> }>,
  id?: string,
): Promise<{ record: T; queued: boolean }> {
  const table = db.table(tableName);
  const existing = id ? await table.get(id) : undefined;

  // The server doesn't know a record that is still waiting, so changes to it must wait too
  if (isOnline() && existing?.sync_status !== 'pending') {
    try {
      const record: T = { ...(await send()).data.data, sync_status: 'synced' };
      await table.put(record);
      return { record, queued: false };
    } catch (error) {
      if (!isUnreachable(error)) throw error;
    }
  }
  const record = buildSyncRecord<T>({ is_active: true, ...existing, ...data }, currentUser()!.company_id, id, existing?.created_at);
  await table.put(record);
  return { record, queued: true };
}

const DOCUMENTS = {
  sales:    { url: '/sales-invoices',    table: 'salesInvoices' },
  purchase: { url: '/purchase-invoices', table: 'purchaseInvoices' },
  receipt:  { url: '/payment-receipts',  table: 'paymentReceipts' },
} as const;

/** These are safe to send again, so don't let a dead connection hold up the user for long. */
const SEND: AxiosRequestConfig = { silent: true, timeout: 20_000 };

function sendDocument({ kind, op, id, payload }: Pick<PendingInvoice, 'kind' | 'op' | 'id' | 'payload'>, options = SEND) {
  const { url } = DOCUMENTS[kind];
  return op === 'create'
    ? api.post<ApiResponse<{ id: string }>>(url, { ...payload, id }, options)
    : api.put<ApiResponse<{ id: string }>>(`${url}/${id}`, payload, options);
}

/**
 * Save an invoice or receipt: on the server if it can be reached, otherwise here until it can.
 * Create `id` once per form, not per press: the server saves an id only once, so sending it
 * again after a lost answer cannot make a second document. Refusals (422 etc.) are thrown.
 */
export async function saveDocument(
  kind: PendingInvoice['kind'],
  op: PendingInvoice['op'],
  id: string,
  payload: Record<string, unknown>,
): Promise<'saved' | 'queued'> {
  const waiting = await db.pendingInvoices.get(id);
  if (isOnline() && !waiting) {
    try {
      const res = await sendDocument({ kind, op, id, payload }, { timeout: SEND.timeout });
      await db.table(DOCUMENTS[kind].table).put({ ...res.data.data, sync_status: 'synced' });
      return 'saved';
    } catch (error) {
      if (!isUnreachable(error)) throw error;
    }
  }

  const companyId = currentUser()!.company_id;
  const { lines, ...header } = payload; // the local list shows headers only; lines stay in the queued payload
  const table = db.table(DOCUMENTS[kind].table);
  await db.transaction('rw', table, db.pendingInvoices, async () => {
    const existing = await table.get(id);
    const number = kind === 'receipt' || payload.invoice_number ? {} : { invoice_number: existing?.invoice_number ?? 'OFFLINE' };
    const totals = kind === 'receipt' ? {} : invoiceTotals(lines as InvoiceLine[], !!header.is_inter_state, kind === 'sales');
    await table.put(buildSyncRecord({ status: 'confirmed', ...existing, ...header, ...totals, ...number }, companyId, id, existing?.created_at));
    await db.pendingInvoices.put({
      id,
      company_id: companyId,
      kind,
      op: waiting?.op ?? op, // editing an invoice that was never sent is still a create
      payload,
      created_at: waiting?.created_at ?? new Date().toISOString(),
    });
  });
  return 'queued';
}

interface InvoiceLine {
  quantity: number;
  conversion_factor?: number;
  rate: number;
  discount_percent?: number;
  gst_rate?: number;
}

/** For the list while the invoice waits. The server works out the real amounts. */
function invoiceTotals(lines: InvoiceLine[] = [], isInterState: boolean, isSale: boolean) {
  const total = round2(lines.reduce((sum, l) => {
    const taxable = l.quantity * (l.conversion_factor ?? 1) * l.rate * (1 - (l.discount_percent ?? 0) / 100);
    const gst = calcGST(taxable, l.gst_rate ?? 0, isInterState);
    return sum + round2(taxable) + gst.cgst + gst.sgst + gst.igst;
  }, 0));
  const grand_total = isSale ? calcRoundOff(total).netPayable : total; // purchases keep the vendor's paise
  return { grand_total, balance_due: grand_total };
}

/** Save a POS bill. `localInvoice` is shown and printed if the server cannot be reached. */
export async function saveCheckout(
  payload: POSPendingCheckout['payload'] & { id: string },
  localInvoice: SalesInvoice,
): Promise<{ invoice: SalesInvoice; queued: boolean }> {
  if (isOnline()) {
    try {
      const { data } = await api.post<ApiResponse<SalesInvoice>>('/pos/checkout', payload, { timeout: SEND.timeout });
      // The server's own sync_status column says 'pending', which here would mean not sent yet
      const invoice: SalesInvoice = { ...data.data, sync_status: 'synced' };
      await db.salesInvoices.put(invoice);
      return { invoice, queued: false };
    } catch (error) {
      if (!isUnreachable(error)) throw error;
    }
  }
  await db.transaction('rw', db.salesInvoices, db.posPendingCheckouts, async () => {
    await db.salesInvoices.put(localInvoice);
    await db.posPendingCheckouts.put({
      id: payload.id, company_id: localInvoice.company_id, payload, created_at: new Date().toISOString(),
    });
  });
  return { invoice: localInvoice, queued: true };
}

/** A document the server doesn't have yet. */
export type WaitingDocument =
  | ({ queue: 'posPendingCheckouts'; kind: 'pos' } & POSPendingCheckout)
  | ({ queue: 'pendingInvoices' } & PendingInvoice);

/** This company's waiting documents, oldest first. */
export async function waitingDocuments(): Promise<WaitingDocument[]> {
  const own = { company_id: currentUser()?.company_id ?? '' };
  const [bills, documents] = await Promise.all([
    db.posPendingCheckouts.where(own).toArray(), db.pendingInvoices.where(own).toArray(),
  ]);
  return [
    ...bills.map((b) => ({ ...b, queue: 'posPendingCheckouts' as const, kind: 'pos' as const })),
    ...documents.map((d) => ({ ...d, queue: 'pendingInvoices' as const })),
  ].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * Send waiting documents to their own endpoints, which assign the number and post stock and
 * accounting entries. One the server refuses is kept with the reason until the user decides.
 */
export async function sendWaitingDocuments(): Promise<number> {
  let sent = 0;
  for (const doc of await waitingDocuments()) {
    if (doc.error) continue;
    try {
      const res = doc.kind === 'pos'
        ? await api.post<ApiResponse<{ id: string }>>('/pos/checkout', { ...doc.payload, id: doc.id }, SEND)
        : await sendDocument(doc);
      // Same id, so this overwrites the local placeholder
      await db.table(doc.kind === 'pos' ? 'salesInvoices' : DOCUMENTS[doc.kind].table).put({ ...res.data.data, sync_status: 'synced' });
      await db.table(doc.queue).delete(doc.id);
      sent++;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status ?? 0;
      if (isUnreachable(error) || [401, 408, 429].includes(status)) break; // try again later
      if (status >= 400 && status < 500) await db.table(doc.queue).update(doc.id, { error: errorMessage(error) });
    }
  }
  return sent;
}

export const retryDocument = (doc: WaitingDocument) => db.table(doc.queue).update(doc.id, { error: undefined });

/** Permanently drops a document that exists only on this computer. Always confirm first. */
export async function discardDocument(doc: WaitingDocument): Promise<void> {
  await db.table(doc.queue).delete(doc.id);
  const table = db.table(doc.kind === 'pos' ? 'salesInvoices' : DOCUMENTS[doc.kind].table);
  if (doc.kind !== 'pos' && doc.op === 'update') {
    // The server still has the invoice as it was; ask for it again
    await table.update(doc.id, { sync_status: 'synced' });
    localStorage.removeItem('last_synced_at');
  } else {
    await table.delete(doc.id);
  }
}

/** A master record changed offline: waiting, refused by the server, or also changed on the server. */
export interface UnsentRecord { table: string; id: string; name: string; waiting: boolean; error?: string }

export async function unsentRecords(): Promise<UnsentRecord[]> {
  const companyId = currentUser()?.company_id;
  const perTable = await Promise.all(pushTables.map(async ([table]) =>
    (await db.table(table).where('sync_status').anyOf('pending', 'conflict').toArray())
      .filter((r) => !r.company_id || r.company_id === companyId)
      .map((r): UnsentRecord => ({ table, id: r.id, name: r.name ?? r.batch_number ?? r.id, waiting: r.sync_status === 'pending', error: r.sync_error }))));
  return perTable.flat();
}

export const retryRecord = (r: UnsentRecord) => db.table(r.table).update(r.id, { sync_status: 'pending', sync_error: undefined });

/** Drops the local version. If the server has the record, the full pull brings its version back. */
export async function discardRecord(r: UnsentRecord): Promise<void> {
  await db.table(r.table).delete(r.id);
  localStorage.removeItem('last_synced_at');
}

export async function getPendingCount(): Promise<number> {
  const [documents, records] = await Promise.all([waitingDocuments(), unsentRecords()]);
  return documents.length + records.length;
}
