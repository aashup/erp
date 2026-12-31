import { create } from 'zustand';
import api, { errorMessage } from './axios';
import { getKv, setKvIn, write } from './db';
import { sendOutbox } from './outbox';
import { session } from './session';
import { tr } from '@/i18n';

/** The permission needed to keep each synced table on the phone. Unlisted tables are not kept. */
const TABLE_PERMISSION: Record<string, string | null> = {
  financial_years: null,
  branches: null,
  godowns: null,
  units: null,
  items: 'inventory.view',
  item_groups: 'inventory.view',
  item_alternate_units: 'inventory.view',
  item_barcodes: 'inventory.view',
  batches: 'inventory.view',
  stock_balances: 'inventory.view',
  parties: 'party.view',
};

interface PullPage {
  data: Record<string, { id: string; deleted_at?: string | null }[]>;
  synced_at: string;
  has_more: boolean;
  next_cursor: string | null;
}

interface SyncState {
  running: boolean;
  lastSyncedAt: string | null;
  error: string | null;
}
export const useSyncStore = create<SyncState>(() => ({ running: false, lastSyncedAt: null, error: null }));

/**
 * Download master data (items, parties, stock…) changed since the last sync.
 * Invoices and vouchers are not copied: screens keep the pages the user opened (lib/axios).
 */
export async function pullChanges(permissions: string[]): Promise<void> {
  const token = session.token;
  // Someone given access to more tables needs their older rows too, and so does an app updated to keep more tables: start over
  const access = `${[...permissions].sort().join(',')}|${Object.keys(TABLE_PERMISSION).join(',')}`;
  const since = (await getKv('synced_permissions')) === access ? await getKv('last_synced_at') : null;
  let cursor: string | null = null;
  let page: PullPage;

  do {
    const params: Record<string, string> = cursor ? { cursor } : since ? { last_synced_at: since } : {};
    page = (await api.get<PullPage>('/sync/pull', { params, silent: true, noCache: true, timeout: 60000 })).data;
    const { data } = page;

    await write(async (db) => {
      if (session.token !== token) throw new Error(tr('Signed out during sync'));
      for (const [table, rows] of Object.entries(data)) {
        const needed = TABLE_PERMISSION[table];
        if (needed === undefined || (needed && !permissions.includes(needed))) continue;
        for (const row of rows) {
          if (row.deleted_at) await db.runAsync('DELETE FROM records WHERE tbl = ? AND id = ?', [table, row.id]);
          else await db.runAsync('INSERT OR REPLACE INTO records (tbl, id, data) VALUES (?, ?, ?)', [table, row.id, JSON.stringify(row)]);
        }
      }
      // Only with the last page: an interrupted download must start again, not skip the rest
      if (!page.has_more) {
        await setKvIn(db, 'last_synced_at', page.synced_at);
        await setKvIn(db, 'synced_permissions', access);
      }
    });
    cursor = page.next_cursor;
  } while (page.has_more);
}

let current: Promise<boolean> | null = null;

/** Send waiting documents, then download changes. Calls made while one is running share it. */
export function syncNow(permissions: string[]): Promise<boolean> {
  current ??= (async () => {
    useSyncStore.setState({ running: true, error: null });
    try {
      await sendOutbox();
      await pullChanges(permissions);
      useSyncStore.setState({ lastSyncedAt: new Date().toISOString() });
      return true;
    } catch (e) {
      useSyncStore.setState({ error: errorMessage(e) });
      return false;
    } finally {
      current = null;
      useSyncStore.setState({ running: false });
    }
  })();
  return current;
}
