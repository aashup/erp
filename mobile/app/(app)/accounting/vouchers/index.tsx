import { useState } from 'react';
import { router } from 'expo-router';
import { vouchersApi } from '@/api/accounting';
import { sum, VOUCHER_LABEL } from '@/components/accounting/logic';
import { RangeBar, useReportRange } from '@/components/accounting/Report';
import { Badge, CanAccess, Card, IconButton, ListScreen, Row, Select, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { Voucher } from '@/types';
import { useT } from '@/hooks/useT';

const TYPE_OPTIONS = Object.entries(VOUCHER_LABEL).map(([value, label]) => ({ value, label }));

export default function Vouchers() {
  const tr = useT();
  const colors = useColors();
  const range = useReportRange();
  const [type, setType] = useState('');
  // This list, unlike the reports, takes plain dates
  const params = { ...(type ? { voucher_type: type } : {}), ...(range.dates ? { date_from: range.dates.from, date_to: range.dates.to } : {}) } as Record<string, string>;
  return (
    <ListScreen<Voucher> title={tr('Vouchers')} queryKey="vouchers" fetch={vouchersApi.list} params={params} searchPlaceholder={tr('Search voucher number')} emptyText={tr('No vouchers in this period')}
      headerRight={() => <CanAccess permission="accounting.create"><IconButton icon="plus" label={tr('New voucher')} color={colors.primary} onPress={() => router.push('/accounting/vouchers/new')} /></CanAccess>}
      header={<><Select value={type} onChange={setType} allowClear placeholder={tr('All types')} options={TYPE_OPTIONS} /><RangeBar range={range} /></>}
      renderItem={(v) => (
        <Card onPress={() => router.push(`/accounting/vouchers/${v.id}`)}>
          <Row><Txt bold style={{ flex: 1 }}>{v.voucher_number}</Txt><Txt bold>{formatCurrency(sum(v.lines ?? [], (l) => l.debit))}</Txt></Row>
          <Row><Txt muted size={13}>{formatDate(v.voucher_date)}</Txt>
            <Row>{v.is_posted ? null : <Badge label={tr('Draft')} tone="warning" />}<Badge label={VOUCHER_LABEL[v.voucher_type] ?? v.voucher_type} /></Row></Row>
          {v.narration ? <Txt size={13} numberOfLines={2} style={{ marginTop: 4 }}>{v.narration}</Txt> : null}
        </Card>
      )} />
  );
}
