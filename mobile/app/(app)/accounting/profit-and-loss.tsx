import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { useReportRange } from '@/components/accounting/Report';
import { TwoSided } from '@/components/accounting/TwoSided';
import { Card, KeyValue, Txt } from '@/components/ui';
import { signed } from '@/components/accounting/logic';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import { useT } from '@/hooks/useT';

export default function ProfitAndLoss() {
  const tr = useT();
  const colors = useColors();
  const range = useReportRange();
  const query = useQuery({ queryKey: ['accounting', 'profit-and-loss', ...range.key], queryFn: async () => (await reportsApi.profitAndLoss(range.params)).data });
  const rows = query.data?.data ?? [];
  const s = query.data?.summary;
  const income = Number(s?.total_income ?? 0);
  const expense = Number(s?.total_expense ?? 0);
  const opening = Number(s?.opening_stock ?? 0);
  const closing = Number(s?.closing_stock ?? 0);
  const net = Math.abs(Number(s?.net_profit_loss ?? 0));
  const netLabel = s?.is_profit === false ? tr('Net loss') : tr('Net profit');

  return (
    <TwoSided title={tr('Profit & loss')} query={query} range={range} empty={tr('No income or expense entries found')}
      sides={[
        { title: tr('Income'), rows: rows.filter((r) => r.type === 'income'), amounts: (r) => [r.amount], total: income + closing,
          after: closing ? [{ label: tr('Closing stock'), amount: closing }] : [] },
        { title: tr('Expenses'), rows: rows.filter((r) => r.type === 'expense'), amounts: (r) => [r.amount], total: expense + opening,
          before: opening ? [{ label: tr('Opening stock'), amount: opening }] : [] },
      ]}
      closing={{ label: netLabel, amount: net }}
      summary={(
        <Card>
          <Txt muted>{netLabel}</Txt>
          <Txt bold size={24} color={s?.is_profit === false ? colors.danger : colors.success}>{formatCurrency(net)}</Txt>
          <KeyValue label={tr('Income')} value={signed(income)} />
          {closing ? <KeyValue label={tr('Closing stock')} value={signed(closing)} /> : null}
          <KeyValue label={tr('Expenses')} value={signed(expense)} />
          {opening ? <KeyValue label={tr('Opening stock')} value={signed(opening)} /> : null}
        </Card>
      )} />
  );
}
