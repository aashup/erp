import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import api from '@/lib/axios';

export interface Call { method: string; url: string; params: Record<string, string>; body: any; token?: string }
type Handler = (call: Call) => unknown;

/**
 * Stands in for the API. Routes are "METHOD /path" or "METHOD /path/*". A handler returns the
 * response body, or throws reply(status, body). Unknown GETs return an empty page.
 */
export function fakeServer(routes: Record<string, Handler> = {}) {
  const server = { online: true, calls: [] as Call[], routes };
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    if (!server.online) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
    const call: Call = {
      method: (config.method ?? 'get').toUpperCase(), url: config.url ?? '', params: config.params ?? {},
      body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      token: String(config.headers.Authorization ?? ''),
    };
    server.calls.push(call);
    const key = Object.keys(server.routes).sort((a, b) => b.length - a.length).find((r) => {
      const [method, path] = r.split(' ');
      return method === call.method && (path.endsWith('*') ? call.url.startsWith(path.slice(0, -1)) : path === call.url);
    });
    const send = (status: number, data: unknown) => {
      const response = { data, status, statusText: '', headers: {}, config };
      if (status >= 400) throw new AxiosError(`HTTP ${status}`, undefined, config, null, response as never);
      return response;
    };
    try {
      const data = key ? await server.routes[key](call)
        : call.method === 'GET' ? { data: [], current_page: 1, last_page: 1, total: 0 } : { data: { id: 'x' } };
      return send(200, data);
    } catch (e) {
      if (e && typeof e === 'object' && 'replyStatus' in e) return send((e as any).replyStatus, (e as any).body);
      throw e;
    }
  };
  return server;
}

export const reply = (replyStatus: number, body: unknown = {}) => ({ replyStatus, body });
/** Throw from a handler: the server did the work but its answer never arrived. */
export const lostAnswer = () => new AxiosError('timeout', AxiosError.ECONNABORTED);

const ACTIONS = ['view', 'create', 'edit', 'delete'];
const MODULES = ['inventory', 'purchase', 'sales', 'pos', 'accounting', 'party', 'branch', 'user', 'role', 'payroll', 'audit'];
const ALL = MODULES.flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));
/** Same rules as api/database/seeders/RolePermissionSeeder.php */
export const ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: ALL,
  manager: ALL.filter((p) => !p.endsWith('.delete')),
  accountant: ALL.filter((p) => p.startsWith('accounting.') || (p.endsWith('.view') && !p.startsWith('audit.'))),
  salesman: ALL.filter((p) => p.startsWith('sales.') || p.startsWith('pos.') || p === 'inventory.view' || p === 'party.view'),
};

export const testUser = (role = 'admin', id = `user-${role}`) => ({
  id, company_id: 'company-1', name: `${role} user`, email: `${role}@demo.com`, role, is_active: true, branch_id: null,
  permissions: ROLE_PERMISSIONS[role], company: { id: 'company-1', name: 'Demo Traders', state_code: '27' },
}) as any;
