import { db } from './db';
import api from './axios';
import type { PendingInvoice, PurchaseInvoice, SalesInvoice } from '@/types';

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
  | 'voucherLines';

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

  for (const [tableName, apiName] of pushTables) {
    const table = db.table(tableName);
    const pending = await table.where('sync_status').equals('pending').toArray();

    if (pending.length > 0) {
      changes.push({ table: apiName, records: pending });
    }
  }

  if (changes.length === 0) return 0;

  const res = await api.post('/sync/push', { changes });
  const syncedCount = res.data.synced_count as number;
  const failedIds = new Set<string>(
    ((res.data.failed as { id: string }[]) ?? []).map((f) => f.id)
  );

  // Mark pushed records as synced (or conflict if the server rejected them)
  for (const change of changes) {
    const localTable = Object.entries(tableToApiName).find(
      ([, v]) => v === change.table
    )?.[0];
    if (!localTable) continue;

    const table = db.table(localTable);
    for (const record of change.records as { id: string }[]) {
      if (failedIds.has(record.id)) {
        await table.update(record.id, { sync_status: 'conflict' });
      } else {
        await table.update(record.id, {
          sync_status: 'synced',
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

    page = (await api.get<PullPage>('/sync/pull', { params })).data;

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

export async function syncAll(): Promise<{ pushed: number; pulled: number }> {
  // Masters first: a queued bill may be for a customer that was also created offline
  let pushed = await pushPendingChanges();
  pushed += await syncPendingPOSCheckouts();
  pushed += await syncPendingInvoices();
  const pulled = await pullServerChanges();
  return { pushed, pulled };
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
 * Wipe all local Dexie tables and clear sync timestamp.
 * Call on logout so the next user starts with a clean slate.
 */
export async function clearLocalData(): Promise<void> {
  await Promise.all(
    Object.keys(tableToApiName).map((tableName) => db.table(tableName).clear())
  );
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

export function getPendingCount(): Promise<number> {
  const counts = [
    ...pushTables.map(([tableName]) =>
      db.table(tableName).where('sync_status').equals('pending').count()
    ),
    db.posPendingCheckouts.count(),
    db.pendingInvoices.count(),
  ];
  return Promise.all(counts).then((c) => c.reduce((a, b) => a + b, 0));
}

/**
 * Replay pending offline POS checkouts via /pos/checkout.
 * The queue id is sent as the invoice id, so replaying a checkout that already reached
 * the server returns the saved bill instead of creating a second one.
 */
export async function syncPendingPOSCheckouts(): Promise<number> {
  const pending = await db.posPendingCheckouts.orderBy('created_at').toArray();
  let synced = 0;
  for (const item of pending) {
    try {
      const res = await api.post<{ data: SalesInvoice }>('/pos/checkout', { ...item.payload, id: item.id });
      // Same id, so this overwrites the local placeholder
      await db.salesInvoices.put({ ...res.data.data, sync_status: 'synced' });
      await db.posPendingCheckouts.delete(item.id);
      synced++;
    } catch {
      // Keep in queue — will retry on next sync
    }
  }
  return synced;
}

/**
 * Save an invoice locally and queue it for the real invoice endpoint.
 */
export async function queueInvoice(
  kind: PendingInvoice['kind'],
  op: PendingInvoice['op'],
  id: string,
  companyId: string,
  payload: Record<string, unknown>,
): Promise<SalesInvoice | PurchaseInvoice> {
  const header = { ...payload };
  delete header.lines; // the local list shows headers only; lines stay in the queued payload
  const table = db.table(kind === 'sales' ? 'salesInvoices' : 'purchaseInvoices');

  return db.transaction('rw', table, db.pendingInvoices, async () => {
    const existing = await table.get(id);
    const queued = await db.pendingInvoices.get(id);
    const record = buildSyncRecord<SalesInvoice | PurchaseInvoice>(
      { ...existing, ...header },
      companyId,
      id,
      existing?.created_at,
    );

    await table.put(record);
    await db.pendingInvoices.put({
      id,
      company_id: companyId,
      kind,
      op: queued?.op ?? op, // editing an invoice that was never sent is still a create
      payload,
      created_at: queued?.created_at ?? new Date().toISOString(),
    });
    return record;
  });
}

/**
 * Send invoices saved offline to /sales-invoices or /purchase-invoices, which assign the
 * number and post stock and accounting entries.
 */
export async function syncPendingInvoices(): Promise<number> {
  const pending = await db.pendingInvoices.orderBy('created_at').toArray();
  let synced = 0;
  for (const item of pending) {
    try {
      const url = `/${item.kind}-invoices`;
      const res = item.op === 'create'
        ? await api.post<{ data: SalesInvoice | PurchaseInvoice }>(url, { ...item.payload, id: item.id })
        : await api.put<{ data: SalesInvoice | PurchaseInvoice }>(`${url}/${item.id}`, item.payload);
      await db
        .table(item.kind === 'sales' ? 'salesInvoices' : 'purchaseInvoices')
        .put({ ...res.data.data, sync_status: 'synced' });
      await db.pendingInvoices.delete(item.id);
      synced++;
    } catch {
      // Keep in queue — will retry on next sync
    }
  }
  return synced;
}
