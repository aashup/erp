import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { signed } from '@/components/accounting/logic';
import { useReportRange } from '@/components/accounting/Report';
import { TwoSided } from '@/components/accounting/TwoSided';
import { Badge, Card, KeyValue } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { BalanceSheetRow } from '@/types';

const amounts = (sign: 1 | -1) => (r: BalanceSheetRow) => [
  sign * (Number(r.closing_debit) - Number(r.closing_credit)), r.opening_debit, r.opening_credit, r.txn_debit, r.txn_credit,
];

export default function BalanceSheet() {
  const range = useReportRange();
  const query = useQuery({ queryKey: ['accounting', 'balance-sheet', ...range.key], queryFn: async () => (await reportsApi.balanceSheet(range.params)).data });
  const rows = query.data?.data ?? [];
  const s = query.data?.summary;
  const stock = Number(s?.closing_stock ?? 0);
  // net_profit is sent without a sign
  const profit = Number(s?.net_profit ?? 0) * (s?.is_profit === false ? -1 : 1);
  const profitRow = { label: profit < 0 ? 'Net loss b/f' : 'Net profit b/f', amount: profit };
  const liabilities = Number(s?.total_liabilities_equity ?? 0) + profit;
  const assets = Number(s?.total_assets ?? 0) + stock;
  const difference = Number(s?.difference ?? 0);

  return (
    <TwoSided title="Balance sheet" query={query} range={range} empty="No accounts found"
      sides={[
        { title: 'Liabilities & equity', rows: rows.filter((r) => r.type !== 'asset'), amounts: amounts(-1), total: liabilities, after: profit ? [profitRow] : [] },
        { title: 'Assets', rows: rows.filter((r) => r.type === 'asset'), amounts: amounts(1), total: assets, after: stock ? [{ label: 'Closing stock', amount: stock }] : [] },
      ]}
      summary={(
        <Card>
          <KeyValue bold label="Liabilities & equity" value={signed(liabilities)} />
          <KeyValue bold label="Assets" value={signed(assets)} />
          {/* Up to a rupee is rounding, as on the web */}
          <Badge tone={Math.abs(difference) > 1 ? 'warning' : 'success'} label={Math.abs(difference) > 1 ? `Out of balance by ${formatCurrency(Math.abs(difference))}` : 'Balanced'} />
        </Card>
      )} />
  );
}
