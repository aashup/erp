import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { dashboardApi, type DashboardStats } from '@/api/dashboard';
import { Button, Card, KeyValue, Loading, Txt, toNumber } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';

export interface Range { date_from: string; date_to: string }
const money = (v: unknown) => formatCurrency(toNumber(v as number));

/** One headline figure with its breakdown, or why it could not be loaded. */
export function Figure({ title, value, note, tone, query, children }: {
  title: string; value: string; note?: string; tone?: string; children?: ReactNode;
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
}) {
  return (
    <Card title={title}>
      {query.isPending ? <Loading /> : query.isError ? (
        <><Txt muted>{errorMessage(query.error)}</Txt><Button small variant="secondary" title="Try again" style={{ marginTop: 8 }} onPress={() => query.refetch()} /></>
      ) : <><Txt bold size={26} color={tone}>{value}</Txt>{note ? <Txt muted size={13}>{note}</Txt> : null}<View style={{ marginTop: 6 }}>{children}</View></>}
    </Card>
  );
}

/** Tax by type, as on the web: IGST if there is any, and CGST with SGST if there is any. */
function Taxes({ s, of }: { s?: DashboardStats; of: 'sales' | 'purchase' }) {
  const [cgst, sgst, igst] = [s?.[`${of}_cgst`], s?.[`${of}_sgst`], s?.[`${of}_igst`]].map(toNumber);
  return (
    <>
      {igst > 0 ? <KeyValue label="IGST" value={money(igst)} /> : null}
      {cgst || sgst || !igst ? <><KeyValue label="CGST" value={money(cgst)} /><KeyValue label="SGST" value={money(sgst)} /></> : null}
      <KeyValue bold label={of === 'sales' ? 'Total GST' : 'Total input credit'} value={money(cgst + sgst + igst)} />
    </>
  );
}

export function StatsFigures({ range, sales, purchase, accounts }: { range: Range; sales: boolean; purchase: boolean; accounts: boolean }) {
  const colors = useColors();
  const query = useQuery({ queryKey: ['dashboard', 'stats', range], queryFn: async () => (await dashboardApi.stats(range)).data.data });
  const s = query.data;
  const payable = toNumber(s?.payable_tax);
  return (
    <>
      {sales ? (
        <Figure title="Sales" value={money(s?.total_sales)} query={query}>
          <KeyValue label="Taxable" value={money(s?.sales_taxable)} />
          <Taxes s={s} of="sales" />
          <KeyValue bold label="Net revenue (without GST)" value={money(s?.net_revenue)} />
        </Figure>
      ) : null}
      {purchase ? (
        <Figure title="Purchase" value={money(s?.total_purchase)} query={query}>
          <KeyValue label="Taxable" value={money(s?.purchase_taxable)} />
          <Taxes s={s} of="purchase" />
        </Figure>
      ) : null}
      {accounts ? (
        <Figure title="GST payable" value={money(Math.abs(payable))} query={query} tone={payable < 0 ? colors.success : undefined}
          note={payable < 0 ? 'Input credit is more than output tax. Carry it forward.' : undefined}>
          <KeyValue label="Output tax" value={money(s?.gst_output)} />
          <KeyValue label="Input credit" value={money(s?.gst_input_credit)} />
          {(['cgst', 'sgst', 'igst'] as const).map((t) => (
            <KeyValue key={t} label={`${t.toUpperCase()} (output less input)`} value={money(toNumber(s?.[`gst_output_${t}`]) - toNumber(s?.[`gst_input_${t}`]))} />
          ))}
        </Figure>
      ) : null}
    </>
  );
}

/** Profit and stock value, from the profit and loss report as on the web. */
export function ProfitFigure({ range }: { range: Range }) {
  const colors = useColors();
  const query = useQuery({ queryKey: ['dashboard', 'profit', range], queryFn: async () => (await reportsApi.profitAndLoss({ ...range })).data.summary ?? null });
  const s = query.data;
  return (
    <Figure title={s && !s.is_profit ? 'Net loss' : 'Net profit'} value={money(Math.abs(toNumber(s?.net_profit_loss)))} query={query} tone={s && !s.is_profit ? colors.danger : colors.success}>
      <KeyValue label="Income" value={money(s?.total_income)} />
      <KeyValue label="Closing stock" value={money(s?.closing_stock)} />
      <KeyValue label="Expenses" value={`− ${money(s?.total_expense)}`} />
      <KeyValue label="Opening stock" value={`− ${money(s?.opening_stock)}`} />
    </Figure>
  );
}

export function CollectionFigure({ range }: { range: Range }) {
  const query = useQuery({ queryKey: ['dashboard', 'collection', range], queryFn: async () => (await dashboardApi.collection(range)).data.data });
  const c = query.data;
  return (
    <Figure title="Collected" value={money(c?.total)} query={query}>
      <KeyValue label="In account" value={money(c?.account)} />
      <KeyValue label="In cash" value={money(c?.cash)} />
      <KeyValue label="Still to collect" value={money(c?.need_to_collect)} />
      <KeyValue bold label="Total sale" value={money(toNumber(c?.cash) + toNumber(c?.account) + toNumber(c?.need_to_collect))} />
    </Figure>
  );
}
