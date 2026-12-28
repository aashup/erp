/**
 * Offline storage (SQLite).
 *
 * records    a copy of server rows, one JSON document per row, filled by /sync/pull
 * responses  the last answer to each GET request, so any screen opened before works offline
 * outbox     documents saved on this phone that the server has not confirmed yet
 * kv         sync position and owner of the data
 */
import * as SQLite from 'expo-sqlite';

let opening: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  opening ??= (async () => {
    const db = await SQLite.openDatabaseAsync('erp.db');
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS records (tbl TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tbl, id)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS responses (key TEXT PRIMARY KEY, data TEXT NOT NULL, saved_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
        summary TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', error TEXT
      );
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    return db;
  })().catch((e) => {
    opening = null; // let the next call try again
    throw e;
  });
  return opening;
}

let lastWrite: Promise<unknown> = Promise.resolve();

/**
 * Run writes one at a time, each in its own transaction. SQLite shares one connection here, so
 * without this a failed sync could roll back a bill that was being saved at the same moment.
 */
export function write<T>(fn: (db: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  const run = lastWrite.then(async () => {
    const db = await getDb();
    let result!: T;
    await db.withTransactionAsync(async () => {
      result = await fn(db);
    });
    return result;
  });
  lastWrite = run.catch(() => undefined);
  return run;
}

export async function getAll<T>(table: string): Promise<T[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM records WHERE tbl = ?', [table]);
  return rows.map((r) => JSON.parse(r.data) as T);
}

export async function getOne<T>(table: string, id: string): Promise<T | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM records WHERE tbl = ? AND id = ?', [table, id]);
  return row ? (JSON.parse(row.data) as T) : null;
}

export async function getKv(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setKvIn(db: SQLite.SQLiteDatabase, key: string, value: string) {
  await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', [key, value]);
}

/** Remove downloaded company data. The outbox stays: those documents exist nowhere else. */
export function clearDownloadedData(): Promise<void> {
  return write(async (db) => {
    await db.execAsync('DELETE FROM records; DELETE FROM responses; DELETE FROM kv;');
  });
}
