import { useQuery } from '@tanstack/react-query';
import type { AxiosResponse } from 'axios';
import { accountingGroupsApi, ledgersApi } from '@/api/accounting';
import type { PaginatedResponse } from '@/types';

/** Every page. Each party has its own ledger, so one page of 500 is not always enough. */
async function fetchAll<T>(list: (params: Record<string, string>) => Promise<AxiosResponse<PaginatedResponse<T>>>): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const { data } = await list({ per_page: '500', page: String(page) });
    rows.push(...data.data);
    if (page >= data.last_page) return rows;
  }
}

export const useAllLedgers = () => useQuery({ queryKey: ['ledgers', 'all'], queryFn: () => fetchAll(ledgersApi.list) });
export const useAllGroups = () => useQuery({ queryKey: ['accounting-groups'], queryFn: () => fetchAll(accountingGroupsApi.list) });

export const useLedgerBalance = (id: string) => useQuery({
  queryKey: ['ledgers', 'balance', id], enabled: !!id,
  queryFn: async () => {
    const { balance, balance_type } = (await ledgersApi.balance(id)).data.data;
    return balance_type === 'dr' ? Number(balance) : -Number(balance);
  },
});
