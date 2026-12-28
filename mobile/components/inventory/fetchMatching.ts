import type { AxiosResponse } from 'axios';
import type { PaginatedResponse } from '@/types';

/**
 * Drops rows the API should have filtered out. Its search is combined with other filters as
 * "name matches OR (sku matches AND filters)", so extra rows come back. Skips pages left empty,
 * so that an endless list does not stop early.
 */
export async function fetchMatching<T>(
  fetch: (params: Record<string, string>) => Promise<AxiosResponse<PaginatedResponse<T>>>,
  params: Record<string, string>, keep: (row: T) => boolean,
): Promise<AxiosResponse<PaginatedResponse<T>>> {
  for (let page = Number(params.page ?? 1); ; page++) {
    const res = await fetch({ ...params, page: String(page) });
    const data = res.data.data.filter(keep);
    if (data.length || page >= (res.data.last_page ?? 1)) return { ...res, data: { ...res.data, data } };
  }
}
