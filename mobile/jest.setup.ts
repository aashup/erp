/* Device features that do not exist under Jest. SQLite is real, in memory. */
jest.mock('expo-sqlite', () => {
  const Database = require('better-sqlite3');
  return {
    openDatabaseAsync: async () => {
      const db = new Database(':memory:');
      const api = {
        execAsync: async (sql: string) => { db.exec(sql); },
        runAsync: async (sql: string, p: unknown[] = []) => db.prepare(sql).run(...p),
        getAllAsync: async (sql: string, p: unknown[] = []) => db.prepare(sql).all(...p),
        getFirstAsync: async (sql: string, p: unknown[] = []) => db.prepare(sql).get(...p) ?? null,
        withTransactionAsync: async (fn: () => Promise<void>) => {
          db.exec('BEGIN');
          try { await fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
        },
      };
      return api;
    },
  };
});
jest.mock('expo-sqlite/kv-store', () => {
  const store = new Map<string, string>();
  return { __esModule: true, default: {
    getItemSync: (k: string) => store.get(k) ?? null,
    setItemSync: (k: string, v: string) => { store.set(k, v); },
  } };
});
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: async (k: string) => store.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { store.set(k, v); },
    deleteItemAsync: async (k: string) => { store.delete(k); },
  };
});
jest.mock('@react-native-community/netinfo', () => ({ useNetInfo: () => ({ isConnected: true }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => require('crypto').randomUUID() }));
