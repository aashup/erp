import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/api/dashboard';
import { Button, Card, KeyValue, Loading, Row, Segmented, Txt, toNumber } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import { useFYStore } from '@/store/fyStore';
import { useT } from '@/hooks/useT';
import { currentLanguage, msg, tr } from '@/i18n';
import { MONTHS } from '@/components/payroll/shared';

const SERIES = { sales: { label: msg('Sales'), color: 'chartSales' }, purchase: { label: msg('Purchase'), color: 'chartPurchase' } } as const;
type Series = keyof typeof SERIES;
const HEIGHT = 150;

/** 1,20,000 becomes 1.2L: Hermes cannot write short Indian amounts itself. */
export function shortRupees(n: number): string {
  const [size, unit] = n >= 1e7 ? [1e7, tr('Cr')] : n >= 1e5 ? [1e5, 'L'] : n >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `₹${+(n / size).toFixed(1)}${unit}`;
}
/** The top of the scale: the next 1, 2, 2.5, 5 or 10 above the largest value. */
export function scaleTop(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((t) => t >= max)!;
}

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The server sends "Apr 2026". */
const monthLabel = (label: string) => {
  const month = SHORT.indexOf(label.slice(0, 3));
  return currentLanguage() === 'en' || month < 0 ? label : `${tr(MONTHS[month])} ${label.slice(4)}`;
};
/** Under the bars. Hindi letters cannot be cut anywhere, so twelve Hindi months show their numbers. */
const shortMonth = (label: string, narrow: boolean) => {
  if (currentLanguage() === 'en') return label.slice(0, narrow ? 1 : 3);
  const name = label.split(' ')[0];
  return narrow ? String(MONTHS.findIndex((m) => tr(m) === name) + 1) : name;
};

export function SalesChart({ showPurchase }: { showPurchase: boolean }) {
  const tr = useT();
  const colors = useColors();
  const [months, setMonths] = useState<'6' | '12'>('6');
  const [picked, setPicked] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const fyId = useFYStore((s) => s.selectedFY?.id);
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['dashboard', 'chart', months, fyId], queryFn: async () => (await dashboardApi.chart(Number(months))).data.data,
  });
  const shown: Series[] = showPurchase ? ['sales', 'purchase'] : ['sales'];
  const labels = (data?.labels ?? []).map(monthLabel);
  const at = (s: Series | 'revenue', i: number) => toNumber(data?.[s]?.[i]);
  const top = scaleTop(Math.max(0, ...labels.flatMap((_, i) => shown.map((s) => at(s, i)))));
  const selected = picked !== null && picked < labels.length ? picked : labels.length - 1;
  const figures = (i: number) => <>
    {shown.map((s) => <KeyValue key={s} label={tr(SERIES[s].label)} value={formatCurrency(at(s, i))} />)}
    <KeyValue label={tr('Revenue (without GST)')} value={formatCurrency(at('revenue', i))} />
  </>;

  return (
    <Card title={showPurchase ? tr('Sales and purchase by month') : tr('Sales by month')}>
      <Segmented value={months} onChange={(m) => { setMonths(m); setPicked(null); }} options={[{ value: '6', label: tr('6 months') }, { value: '12', label: tr('12 months') }]} />
      {isPending ? <Loading /> : isError
        ? <><Txt muted>{errorMessage(error)}</Txt><Button small variant="secondary" title={tr('Try again')} style={{ marginTop: 8 }} onPress={() => refetch()} /></>
        : !labels.length ? <Txt muted>{tr('No figures for these months.')}</Txt> : <>
          {table ? labels.map((l, i) => <View key={l} style={{ marginBottom: 10 }}><Txt bold size={14}>{l}</Txt>{figures(i)}</View>) : <>
            {shown.length > 1 ? (
              <View style={{ flexDirection: 'row', gap: 16, marginBottom: 8 }}>
                {shown.map((s) => (
                  <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: colors[SERIES[s].color] }} /><Txt size={13}>{tr(SERIES[s].label)}</Txt>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row' }}>
              <View style={{ width: 48, height: HEIGHT, justifyContent: 'space-between' }}>
                {[top, top / 2, 0].map((v) => <Txt key={v} muted size={11}>{shortRupees(v)}</Txt>)}
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ position: 'absolute', left: 0, right: 0, height: HEIGHT, justifyContent: 'space-between' }}>
                  {[0, 1, 2].map((v) => <View key={v} style={{ height: 1, backgroundColor: colors.border }} />)}
                </View>
                <View style={{ flexDirection: 'row' }}>
                  {labels.map((label, i) => (
                    <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: i === selected }} onPress={() => setPicked(i)}
                      accessibilityLabel={`${label}: ${shown.map((s) => `${tr(SERIES[s].label)} ${formatCurrency(at(s, i))}`).join(', ')}`}
                      style={{ flex: 1, borderRadius: 4, backgroundColor: i === selected ? `${colors.primary}14` : undefined }}>
                      <View style={{ height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 2 }}>
                        {shown.map((s) => (
                          <View key={s} testID={`bar-${s}-${i}`} style={{ flex: 1, maxWidth: 14, height: Math.max(0, at(s, i) / top) * HEIGHT, backgroundColor: colors[SERIES[s].color], borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                        ))}
                      </View>
                      <Txt muted size={11} numberOfLines={1} style={{ textAlign: 'center', paddingVertical: 6 }}>{shortMonth(label, months === '12')}</Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
            <Row style={{ marginTop: 8 }}><Txt bold size={14}>{labels[selected]}</Txt><Txt muted size={13}>{tr('Tap a month to see it')}</Txt></Row>
            {figures(selected)}
          </>}
          <Button small variant="secondary" title={table ? tr('Show chart') : tr('Show all figures')} style={{ marginTop: 10 }} onPress={() => setTable(!table)} />
        </>}
    </Card>
  );
}
