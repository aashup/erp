import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/api/dashboard';
import { Button, Card, KeyValue, Loading, Row, Segmented, Txt, toNumber } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import { useFYStore } from '@/store/fyStore';

const SERIES = { sales: { label: 'Sales', color: 'chartSales' }, purchase: { label: 'Purchase', color: 'chartPurchase' } } as const;
type Series = keyof typeof SERIES;
const HEIGHT = 150;

/** 1,20,000 becomes 1.2L: Hermes cannot write short Indian amounts itself. */
export function shortRupees(n: number): string {
  const [size, unit] = n >= 1e7 ? [1e7, 'Cr'] : n >= 1e5 ? [1e5, 'L'] : n >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `₹${+(n / size).toFixed(1)}${unit}`;
}
/** The top of the scale: the next 1, 2, 2.5, 5 or 10 above the largest value. */
export function scaleTop(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((t) => t >= max)!;
}

export function SalesChart({ showPurchase }: { showPurchase: boolean }) {
  const colors = useColors();
  const [months, setMonths] = useState<'6' | '12'>('6');
  const [picked, setPicked] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const fyId = useFYStore((s) => s.selectedFY?.id);
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['dashboard', 'chart', months, fyId], queryFn: async () => (await dashboardApi.chart(Number(months))).data.data,
  });
  const shown: Series[] = showPurchase ? ['sales', 'purchase'] : ['sales'];
  const labels = data?.labels ?? [];
  const at = (s: Series | 'revenue', i: number) => toNumber(data?.[s]?.[i]);
  const top = scaleTop(Math.max(0, ...labels.flatMap((_, i) => shown.map((s) => at(s, i)))));
  const selected = picked !== null && picked < labels.length ? picked : labels.length - 1;
  const figures = (i: number) => <>
    {shown.map((s) => <KeyValue key={s} label={SERIES[s].label} value={formatCurrency(at(s, i))} />)}
    <KeyValue label="Revenue (without GST)" value={formatCurrency(at('revenue', i))} />
  </>;

  return (
    <Card title={showPurchase ? 'Sales and purchase by month' : 'Sales by month'}>
      <Segmented value={months} onChange={(m) => { setMonths(m); setPicked(null); }} options={[{ value: '6', label: '6 months' }, { value: '12', label: '12 months' }]} />
      {isPending ? <Loading /> : isError
        ? <><Txt muted>{errorMessage(error)}</Txt><Button small variant="secondary" title="Try again" style={{ marginTop: 8 }} onPress={() => refetch()} /></>
        : !labels.length ? <Txt muted>No figures for these months.</Txt> : <>
          {table ? labels.map((l, i) => <View key={l} style={{ marginBottom: 10 }}><Txt bold size={14}>{l}</Txt>{figures(i)}</View>) : <>
            {shown.length > 1 ? (
              <View style={{ flexDirection: 'row', gap: 16, marginBottom: 8 }}>
                {shown.map((s) => (
                  <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: colors[SERIES[s].color] }} /><Txt size={13}>{SERIES[s].label}</Txt>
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
                      accessibilityLabel={`${label}: ${shown.map((s) => `${SERIES[s].label} ${formatCurrency(at(s, i))}`).join(', ')}`}
                      style={{ flex: 1, borderRadius: 4, backgroundColor: i === selected ? `${colors.primary}14` : undefined }}>
                      <View style={{ height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 2 }}>
                        {shown.map((s) => (
                          <View key={s} testID={`bar-${s}-${i}`} style={{ flex: 1, maxWidth: 14, height: Math.max(0, at(s, i) / top) * HEIGHT, backgroundColor: colors[SERIES[s].color], borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                        ))}
                      </View>
                      <Txt muted size={11} numberOfLines={1} style={{ textAlign: 'center', paddingVertical: 6 }}>{label.slice(0, months === '12' ? 1 : 3)}</Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
            <Row style={{ marginTop: 8 }}><Txt bold size={14}>{labels[selected]}</Txt><Txt muted size={13}>Tap a month to see it</Txt></Row>
            {figures(selected)}
          </>}
          <Button small variant="secondary" title={table ? 'Show chart' : 'Show all figures'} style={{ marginTop: 10 }} onPress={() => setTable(!table)} />
        </>}
    </Card>
  );
}
