import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { dashboardApi, type DashboardStats } from '@/api/dashboard';
import { Button, Card, KeyValue, Loading, Txt, toNumber } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import { useT } from '@/hooks/useT';

export interface Range { date_from: string; date_to: string }
const money = (v: unknown) => formatCurrency(toNumber(v as number));

/** One headline figure with its breakdown, or why it could not be loaded. */
export function Figure({ title, value, note, tone, query, children }: {
  title: string; value: string; note?: string; tone?: string; children?: ReactNode;
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
}) {
  const tr = useT();
  return (
    <Card title={title}>
      {query.isPending ? <Loading /> : query.isError ? (
        <><Txt muted>{errorMessage(query.error)}</Txt><Button small variant="secondary" title={tr('Try again')} style={{ marginTop: 8 }} onPress={() => query.refetch()} /></>
      ) : <><Txt bold size={26} color={tone}>{value}</Txt>{note ? <Txt muted size={13}>{note}</Txt> : null}<View style={{ marginTop: 6 }}>{children}</View></>}
    </Card>
  );
}

/** Tax by type, as on the web: IGST if there is any, and CGST with SGST if there is any. */
function Taxes({ s, of }: { s?: DashboardStats; of: 'sales' | 'purchase' }) {
  const tr = useT();
  const [cgst, sgst, igst] = [s?.[`${of}_cgst`], s?.[`${of}_sgst`], s?.[`${of}_igst`]].map(toNumber);
  return (
    <>
      {igst > 0 ? <KeyValue label={tr('IGST')} value={money(igst)} /> : null}
      {cgst || sgst || !igst ? <><KeyValue label={tr('CGST')} value={money(cgst)} /><KeyValue label={tr('SGST')} value={money(sgst)} /></> : null}
      <KeyValue bold label={of === 'sales' ? tr('Total GST') : tr('Total input credit')} value={money(cgst + sgst + igst)} />
    </>
  );
}

export function StatsFigures({ range, sales, purchase, accounts }: { range: Range; sales: boolean; purchase: boolean; accounts: boolean }) {
  const tr = useT();
  const colors = useColors();
  const query = useQuery({ queryKey: ['dashboard', 'stats', range], queryFn: async () => (await dashboardApi.stats(range)).data.data });
  const s = query.data;
  const payable = toNumber(s?.payable_tax);
  return (
    <>
      {sales ? (
        <Figure title={tr('Sales')} value={money(s?.total_sales)} query={query}>
          <KeyValue label={tr('Taxable')} value={money(s?.sales_taxable)} />
          <Taxes s={s} of="sales" />
          <KeyValue bold label={tr('Net revenue (without GST)')} value={money(s?.net_revenue)} />
        </Figure>
      ) : null}
      {purchase ? (
        <Figure title={tr('Purchase')} value={money(s?.total_purchase)} query={query}>
          <KeyValue label={tr('Taxable')} value={money(s?.purchase_taxable)} />
          <Taxes s={s} of="purchase" />
        </Figure>
      ) : null}
      {accounts ? (
        <Figure title={tr('GST payable')} value={money(Math.abs(payable))} query={query} tone={payable < 0 ? colors.success : undefined}
          note={payable < 0 ? tr('Input credit is more than output tax. Carry it forward.') : undefined}>
          <KeyValue label={tr('Output tax')} value={money(s?.gst_output)} />
          <KeyValue label={tr('Input credit')} value={money(s?.gst_input_credit)} />
          {(['cgst', 'sgst', 'igst'] as const).map((t) => (
            <KeyValue key={t} label={tr('{t} (output less input)', { t: t.toUpperCase() })} value={money(toNumber(s?.[`gst_output_${t}`]) - toNumber(s?.[`gst_input_${t}`]))} />
          ))}
        </Figure>
      ) : null}
    </>
  );
}

/** Profit and stock value, from the profit and loss report as on the web. */
export function ProfitFigure({ range }: { range: Range }) {
  const tr = useT();
  const colors = useColors();
  const query = useQuery({ queryKey: ['dashboard', 'profit', range], queryFn: async () => (await reportsApi.profitAndLoss({ ...range })).data.summary ?? null });
  const s = query.data;
  return (
    <Figure title={s && !s.is_profit ? tr('Net loss') : tr('Net profit')} value={money(Math.abs(toNumber(s?.net_profit_loss)))} query={query} tone={s && !s.is_profit ? colors.danger : colors.success}>
      <KeyValue label={tr('Income')} value={money(s?.total_income)} />
      <KeyValue label={tr('Closing stock')} value={money(s?.closing_stock)} />
      <KeyValue label={tr('Expenses')} value={`− ${money(s?.total_expense)}`} />
      <KeyValue label={tr('Opening stock')} value={`− ${money(s?.opening_stock)}`} />
    </Figure>
  );
}

export function CollectionFigure({ range }: { range: Range }) {
  const tr = useT();
  const query = useQuery({ queryKey: ['dashboard', 'collection', range], queryFn: async () => (await dashboardApi.collection(range)).data.data });
  const c = query.data;
  return (
    <Figure title={tr('Collected')} value={money(c?.total)} query={query}>
      <KeyValue label={tr('In account')} value={money(c?.account)} />
      <KeyValue label={tr('In cash')} value={money(c?.cash)} />
      <KeyValue label={tr('Still to collect')} value={money(c?.need_to_collect)} />
      <KeyValue bold label={tr('Total sale')} value={money(toNumber(c?.cash) + toNumber(c?.account) + toNumber(c?.need_to_collect))} />
    </Figure>
  );
}
