import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { financialYearsApi } from '@/api/financialYears';
import { getAll } from '@/lib/db';
import { fyDateBounds } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import type { FinancialYear } from '@/types';

/** Loads the financial years and picks one. Called once, in the signed-in layout. */
export function useLoadFinancialYears() {
  const user = useAuthStore((s) => s.user);
  const canList = !!user?.permissions?.includes('accounting.view');

  const { data } = useQuery({
    queryKey: ['financial-years', 'selector', user?.id],
    // The list endpoint needs accounting.view. Other roles use the copy downloaded by sync.
    queryFn: async () => {
      const years = canList
        ? (await financialYearsApi.list({ per_page: '50' })).data.data
        : await getAll<FinancialYear>('financial_years');
      return [...years].sort((a, b) => b.start_date.localeCompare(a.start_date));
    },
    enabled: !!user,
  });

  useEffect(() => {
    if (!data?.length) return;
    const { selectedFY, setSelectedFY, setAllFYs } = useFYStore.getState();
    setAllFYs(data);
    setSelectedFY(data.find((fy) => fy.id === selectedFY?.id) ?? data.find((fy) => fy.is_current) ?? data[0]);
  }, [data]);
}

export function useFYBounds() {
  const fy = useFYStore((s) => s.selectedFY);
  return fy ? { ...fyDateBounds(fy), label: fy.label } : undefined;
}
