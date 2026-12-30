import { useQuery } from '@tanstack/react-query';
import { ledgersApi } from '@/api/accounting';
import { departmentsApi, designationsApi, salaryComponentDefinitionsApi } from '@/api/payroll';
import { companySettingsApi } from '@/api/settings';
import { usePermissions } from '@/hooks/usePermissions';
import { toNumber } from '@/lib/utils';
import type { PayrollRun, SalaryStructure } from '@/types';
import { msg, tr } from '@/i18n';

export const MONTHS = [msg('January'), msg('February'), msg('March'), msg('April'), msg('May'), msg('June'), msg('July'), msg('August'), msg('September'), msg('October'), msg('November'), msg('December')];
export const periodName = (run: { month: number; year: number }) => `${tr(MONTHS[run.month - 1])} ${run.year}`;
export const RUN_TONE = { draft: 'warning', approved: 'primary', paid: 'success' } as const satisfies Record<PayrollRun['status'], string>;
export const EMPLOYMENT = [{ value: 'permanent', label: msg('Permanent') }, { value: 'contract', label: msg('Contract') }, { value: 'part_time', label: msg('Part-time') }];

export const FIXED_EARNINGS = [
  { key: 'basic', label: msg('Basic') }, { key: 'hra', label: msg('HRA') }, { key: 'da', label: msg('DA') },
  { key: 'conveyance', label: msg('Conveyance') }, { key: 'medical', label: msg('Medical') }, { key: 'special_allowance', label: msg('Special allowance') },
] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Monthly pay before PF and ESI, which the server works out for each run. */
export function salaryTotals(s: Partial<Record<keyof SalaryStructure, unknown>>) {
  const custom = (s.custom_components ?? []) as { type: string; amount: number }[];
  const sum = (type: string) => custom.filter((c) => c.type === type).reduce((t, c) => t + toNumber(c.amount), 0);
  const gross = round2(FIXED_EARNINGS.reduce((t, { key }) => t + toNumber(s[key] as string), 0) + sum('earning'));
  const deductions = round2(toNumber(s.professional_tax as string) + toNumber(s.tds_amount as string) + sum('deduction'));
  return { gross, deductions, net: round2(gross - deductions) };
}

/** Split a total salary by the percentages from payroll settings. */
export const splitSalary = (total: number, keys: string[], percent: Record<string, number>) =>
  Object.fromEntries(keys.map((k) => [k, Math.round(total * (toNumber(percent[k]) / 100) * 100) / 100]));

/** Equal percentages that add up to exactly 100: the last one takes what is left over. */
export function evenPercentages(keys: string[]): Record<string, number> {
  const share = Math.floor(10000 / keys.length) / 100;
  return Object.fromEntries(keys.map((k, i) => [k, i === keys.length - 1 ? round2(100 - share * (keys.length - 1)) : share]));
}
export const percentTotal = (values: (string | number)[]) => round2(values.reduce<number>((t, v) => t + toNumber(v), 0));

export const useDepartments = () => useQuery({ queryKey: ['departments'], queryFn: async () => (await departmentsApi.list({ per_page: '200' })).data.data });
export const useDesignations = () => useQuery({ queryKey: ['designations'], queryFn: async () => (await designationsApi.list({ per_page: '200' })).data.data });
export const useSalaryHeads = () => useQuery({ queryKey: ['salary-component-definitions'], queryFn: async () => (await salaryComponentDefinitionsApi.list()).data.data ?? [] });

/** The saved split, or {} if none was set. */
export const useDistribution = () => useQuery({
  queryKey: ['company-settings', 'salary-distribution'],
  queryFn: async () => {
    const raw = (await companySettingsApi.get()).data.data.salary_distribution_percentages;
    try { return (typeof raw === 'string' ? JSON.parse(raw) : {}) as Record<string, number>; } catch { return {}; }
  },
});

/** Cash and bank ledgers that salaries and advances can be paid from. Listing them needs accounting.view. */
export function useCashBankLedgers() {
  const allowed = usePermissions().hasPermission('accounting.view');
  const query = useQuery({
    queryKey: ['ledgers', 'cash-bank'], enabled: allowed,
    queryFn: async () => (await ledgersApi.list({ group_system_key: 'cash_account,bank_account', per_page: '100' })).data.data,
  });
  return { allowed, ledgers: query.data ?? [], error: query.error };
}
