import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import toast from 'react-hot-toast';
import { currentLanguage, tr } from '@/i18n';
import { isOnline, isUnreachable, reportReached } from './connection';
import { desktop } from './desktop';
import { keepAnswer, savedAnswer } from './offlineAnswers';

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** Don't show an error message; the caller handles the failure. */
    silent?: boolean;
  }
}

const answered = (config: InternalAxiosRequestConfig, data: unknown): AxiosResponse =>
  ({ data, status: 200, statusText: 'Saved copy', headers: {}, config });

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL
    ? `${import.meta.env.VITE_API_URL}/api/v1`
    : '/api/v1',
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

api.interceptors.request.use(async (config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // The API answers in this language
  if (currentLanguage() !== 'en') config.headers['X-Language'] = currentLanguage();

  // When sending FormData (file upload), remove the hardcoded Content-Type so
  // axios can set it automatically with the correct multipart/form-data boundary.
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }

  // Auto-attach financial_year_id to all GET requests, but don't override an
  // explicitly passed financial_year_id (e.g. document counters for a specific FY)
  if (config.method === 'get' || !config.method) {
    if (!config.params?.financial_year_id) {
      const storedFY = localStorage.getItem('selectedFY');
      if (storedFY) {
        try {
          const fy = JSON.parse(storedFY);
          if (fy?.id) {
            config.params = { ...config.params, financial_year_id: fy.id };
          }
        } catch {
          // ignore parse errors
        }
      }
    }
  }

  if (config.method === 'get') {
    // A server that stops answering must not keep a page waiting that we have a copy of
    if (desktop && !config.timeout && (!config.responseType || config.responseType === 'json')) config.timeout = 30_000;

    if (!isOnline()) {
      const saved = await savedAnswer(config);
      if (saved !== undefined) config.adapter = async () => answered(config, saved);
      // In a browser the service worker may still have it
      else if (desktop) config.adapter = async () => { throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config); };
    }
  }

  return config;
});

interface ApiValidationError {
  message: string;
  errors?: Record<string, string[]>;
}

api.interceptors.response.use(
  (response) => {
    if (response.statusText !== 'Saved copy') {
      reportReached(true);
      void keepAnswer(response.config, response.data);
    }
    return response;
  },
  async (error: AxiosError<ApiValidationError>) => {
    const { config } = error;
    if (isUnreachable(error)) {
      reportReached(false);
      const saved = config && (await savedAnswer(config));
      if (saved !== undefined) return answered(config!, saved);
    } else if (error.response) {
      reportReached(true);
    }

    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      localStorage.removeItem('selectedFY');
      localStorage.removeItem('selectedDate');
      window.location.href = '/login';
      return Promise.reject(error);
    }

    // Pages show for themselves that they could not load while offline
    if (config?.silent || axios.isCancel(error) || (config?.method === 'get' && isUnreachable(error))) return Promise.reject(error);

    const data = error.response?.data;

    if (data?.errors) {
      // 422 validation — collect all field errors into one toast
      const messages = Object.values(data.errors).flat();
      toast.error(messages.join('\n'), { duration: 5000 });
    } else if (data?.message) {
      // Other server errors with a message (403, 404, 409, 500, etc.)
      toast.error(data.message, { duration: 4000 });
    } else if (isUnreachable(error)) {
      // Offline / unreachable
      toast.error(tr('Cannot reach the server. You may be offline.'), { id: 'offline', duration: 4000 });
    } else {
      toast.error(tr('Something went wrong. Please try again.'), { duration: 4000 });
    }

    return Promise.reject(error);
  }
);

/** The server's reason for refusing a request, for the user. */
export function errorMessage(error: unknown): string {
  const data = axios.isAxiosError<ApiValidationError>(error) ? error.response?.data : undefined;
  if (data?.errors) return Object.values(data.errors).flat().join('\n');
  return data?.message ?? tr('Something went wrong. Please try again.');
}

export default api;
