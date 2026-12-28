import { View } from 'react-native';
import { Badge, Card, KeyValue, Row, Txt } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { VoucherLine } from '@/types';
import { paise, sum } from './logic';

/** Debit and credit lines of a posted voucher. */
export function VoucherLines({ lines, title }: { lines: VoucherLine[]; title: string }) {
  const debit = sum(lines, (l) => l.debit);
  const credit = sum(lines, (l) => l.credit);
  const difference = paise(debit) - paise(credit);
  return (
    <Card title={title}>
      {lines.map((l) => (
        <Row key={l.id} style={{ paddingVertical: 6, alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Txt>{l.ledger?.name ?? 'Deleted ledger'}</Txt>
            {l.narration ? <Txt muted size={13}>{l.narration}</Txt> : null}
          </View>
          <Txt bold>{Number(l.debit) ? `${formatCurrency(Number(l.debit))} Dr` : `${formatCurrency(Number(l.credit))} Cr`}</Txt>
        </Row>
      ))}
      <KeyValue bold label="Total debit" value={formatCurrency(debit)} />
      <KeyValue bold label="Total credit" value={formatCurrency(credit)} />
      <Badge label={difference ? `Difference ${formatCurrency(Math.abs(difference) / 100)}` : 'Balanced'} tone={difference ? 'danger' : 'success'} />
    </Card>
  );
}
