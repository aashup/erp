import axios, { AxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios';
import { apiBaseUrl } from './config';
import { getDb, write } from './db';
import { session } from './session';
import { toast } from './toast';
import { currentLanguage, tr } from '@/i18n';

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** Don't show an error message; the caller handles the failure. */
    silent?: boolean;
    /** Don't keep this response for offline use. */
    noCache?: boolean;
    sentToken?: string | null;
  }
}

const api = axios.create({
  baseURL: `${apiBaseUrl()}/api/v1`,
  timeout: 20000,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
});

/** True when the server could not be reached, so it may or may not have seen the request. */
export function isOffline(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response && error.code !== AxiosError.ERR_CANCELED;
}

export function errorMessage(error: unknown): string {
  if (axios.isAxiosError<{ message?: string; errors?: Record<string, string[]> }>(error)) {
    const data = error.response?.data;
    if (data?.errors) return Object.values(data.errors).flat().join('\n');
    if (data?.message) return data.message;
    if (isOffline(error)) return tr('Cannot reach the server. You may be offline.');
  }
  return tr('Something went wrong. Please try again.');
}

function cacheKey(config: AxiosRequestConfig): string {
  const params = Object.entries((config.params ?? {}) as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  return `${session.userId}|${config.url}|${JSON.stringify(params)}`;
}

const cacheable = (c: AxiosRequestConfig) =>
  c.method === 'get' && !c.noCache && !!session.userId && (!c.responseType || c.responseType === 'json');

api.interceptors.request.use((config) => {
  config.sentToken = session.token;
  if (session.token) config.headers.Authorization = `Bearer ${session.token}`;

  // The API answers in this language. Its own header, so that the English web app is not affected
  config.headers['X-Language'] = currentLanguage();

  // Let the platform set the multipart boundary
  if (config.data instanceof FormData) config.headers['Content-Type'] = 'multipart/form-data';

  // As on the web: every GET is for the selected financial year unless it names one
  if (config.method === 'get' && session.financialYearId && !config.params?.financial_year_id) {
    config.params = { ...config.params, financial_year_id: session.financialYearId };
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const { config } = response;
    // The token check keeps a slow answer for the previous user out of the next user's data
    if (cacheable(config) && config.sentToken === session.token) {
      const key = cacheKey(config);
      write(async (db) => {
        if (config.sentToken !== session.token) return;
        await db.runAsync('INSERT OR REPLACE INTO responses (key, data, saved_at) VALUES (?, ?, ?)', [
          key, JSON.stringify(response.data), new Date().toISOString(),
        ]);
      }).catch(() => undefined);
    }
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config;

    if (error.response?.status === 401 && config?.sentToken && config.sentToken === session.token) {
      session.onExpired();
      return Promise.reject(error);
    }

    if (config && isOffline(error) && cacheable(config)) {
      const db = await getDb();
      const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM responses WHERE key = ?', [cacheKey(config)]);
      if (row) {
        return { data: JSON.parse(row.data), status: 200, statusText: 'Saved copy', headers: {}, config } as AxiosResponse;
      }
    }

    // Screens show their own message for a failed GET, so only announce failed actions
    if (!config?.silent && config?.method !== 'get') toast.error(errorMessage(error));
    return Promise.reject(error);
  },
);

export default api;
