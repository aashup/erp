/**
 * Answers GET requests without the server: lists of master data from the synced copy in Dexie, so
 * search and barcode scanning work offline, and in the desktop app any other page from the last
 * answer it got. In a browser the service worker keeps those (vite.config.ts).
 */
import type { AxiosRequestConfig } from 'axios';
import type { Batch, Godown, Item, ItemAlternateUnit, ItemGroup, Ledger, Party } from '@/types';
import { db, type StockBalance } from './db';
import { desktop } from './desktop';

const KEEP_DAYS = 90;

type Params = Record<string, string | undefined>;

export function currentUser(): { id: string; company_id: string } | null {
  try {
    return JSON.parse(localStorage.getItem('user') ?? 'null');
  } catch {
    return null;
  }
}

const has = (value: string | null | undefined, search: string) => !!value?.toLowerCase().includes(search.toLowerCase());
const byName = <T extends { name: string }>(rows: T[]) => rows.sort((a, b) => a.name.localeCompare(b.name));
/** One page with everything, in the shape of a Laravel page. */
const page = <T>(rows: T[]) => ({ data: rows, current_page: 1, last_page: 1, total: rows.length, per_page: rows.length });

function sumStock(rows: StockBalance[], key: (row: StockBalance) => string): Map<string, number> {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(key(row), (sums.get(key(row)) ?? 0) + Number(row.quantity));
  return sums;
}

async function items(companyId: string): Promise<Item[]> {
  const [rows, units, groups] = await Promise.all([
    db.items.where({ company_id: companyId }).toArray(), db.itemAlternateUnits.toArray(), db.itemGroups.toArray(),
  ]);
  const unitsOf = new Map<string, ItemAlternateUnit[]>();
  for (const u of units) unitsOf.set(u.item_id, [...(unitsOf.get(u.item_id) ?? []), u]);
  const group = new Map<string, ItemGroup>(groups.map((g) => [g.id, g]));
  return byName(rows.map((i) => ({ ...i, alternate_units: unitsOf.get(i.id) ?? [], item_group: group.get(i.item_group_id ?? '') })));
}

/** The answer to a master data request, with the server's own filters, or undefined if we don't keep it. */
export async function masterAnswer(url: string, params: Params, companyId: string): Promise<unknown> {
  const { search } = params;
  const own = { company_id: companyId };

  switch (url) {
    case '/pos/items': {
      const stock = sumStock(
        (await db.stockBalances.where(own).toArray()).filter((s) => !params.godown_id || s.godown_id === params.godown_id),
        (s) => s.item_id,
      );
      return {
        data: (await items(companyId))
          .filter((i) => i.is_active && (!search || has(i.name, search) || has(i.sku, search)) && (!params.item_group_id || i.item_group_id === params.item_group_id))
          .slice(0, 60)
          .map((i) => ({ ...i, current_stock: stock.get(i.id) ?? 0 })),
      };
    }
    case '/items':
      return page((await items(companyId)).filter((i) => (!search || has(i.name, search) || has(i.sku, search)) && (!params.item_group_id || i.item_group_id === params.item_group_id)));
    case '/parties':
      return page(byName((await db.parties.where(own).toArray()).filter((p: Party) =>
        (!params.type || p.type === params.type || p.type === 'both') && (!search || has(p.name, search) || has(p.gstin, search)))));
    case '/godowns':
      return page(byName(await db.godowns.where(own).toArray()));
    case '/item-groups':
      return page(byName(await db.itemGroups.where(own).toArray()));
    case '/units':
      return page(await db.units.where(own).toArray());
    case '/ledgers': {
      const groups = new Map((await db.accountingGroups.toArray()).map((g) => [g.id, g]));
      const keys = params.group_system_key?.split(',');
      return page(byName((await db.ledgers.where(own).toArray())
        .map((l: Ledger) => ({ ...l, group: groups.get(l.group_id) }))
        .filter((l) => (!params.group_id || l.group_id === params.group_id) && (!search || has(l.name, search) || has(l.alias, search)) &&
          (!keys || keys.includes((l.group as { system_key?: string } | undefined)?.system_key ?? '')))));
    }
    case '/stock-summary': {
      const [all, godowns, balances] = await Promise.all([items(companyId), db.godowns.toArray(), db.stockBalances.where(own).toArray()]);
      const item = new Map(all.map((i) => [i.id, i]));
      const godown = new Map<string, Godown>(godowns.map((g) => [g.id, g]));
      return page([...sumStock(balances, (s) => `${s.item_id}:${s.godown_id}`)].map(([key, current_stock]) => {
        const [item_id, godown_id] = key.split(':');
        return { item_id, godown_id, current_stock, item: item.get(item_id), godown: godown.get(godown_id) };
      }).filter((r) => (!params.godown_id || r.godown_id === params.godown_id) && (!search || has(r.item?.name, search) || has(r.item?.sku, search))));
    }
  }

  const itemId = /^\/items\/([^/]+)\/batches$/.exec(url)?.[1];
  if (itemId) {
    const stock = sumStock(await db.stockBalances.where({ item_id: itemId }).toArray(), (s) => s.batch_id ?? '');
    const batches: Batch[] = await db.batches.where({ item_id: itemId }).toArray();
    return { data: batches.sort((a, b) => (a.expiry_date ?? '').localeCompare(b.expiry_date ?? '')).map((b) => ({ ...b, current_stock: stock.get(b.id) ?? 0 })) };
  }
  return undefined;
}

function answerKey(config: AxiosRequestConfig, userId: string): string {
  const params = Object.entries((config.params ?? {}) as Params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  return `${userId}|${config.url}|${JSON.stringify(params)}`;
}

const isKept = (config: AxiosRequestConfig) =>
  !!desktop && config.method === 'get' && config.url !== '/sync/pull' && (!config.responseType || config.responseType === 'json');

/** Keeps an answer for later. Failing to keep it must not fail the request. */
export async function keepAnswer(config: AxiosRequestConfig, data: unknown): Promise<void> {
  const user = currentUser();
  if (user && isKept(config)) await db.responses.put({ key: answerKey(config, user.id), data, saved_at: Date.now() }).catch(() => undefined);
}

export async function savedAnswer(config: AxiosRequestConfig): Promise<unknown> {
  const user = currentUser();
  if (!user || config.method !== 'get' || !config.url) return undefined;
  const master = await masterAnswer(config.url, (config.params ?? {}) as Params, user.company_id);
  if (master !== undefined) return master;
  return isKept(config) ? (await db.responses.get(answerKey(config, user.id)))?.data : undefined;
}

export const dropOldAnswers = () => db.responses.where('saved_at').below(Date.now() - KEEP_DAYS * 86_400_000).delete();
