import { View } from 'react-native';
import { Badge, Card, KeyValue, Row, Txt } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { VoucherLine } from '@/types';
import { paise, sum } from './logic';
import { useT } from '@/hooks/useT';

/** Debit and credit lines of a posted voucher. */
export function VoucherLines({ lines, title }: { lines: VoucherLine[]; title: string }) {
  const tr = useT();
  const debit = sum(lines, (l) => l.debit);
  const credit = sum(lines, (l) => l.credit);
  const difference = paise(debit) - paise(credit);
  return (
    <Card title={title}>
      {lines.map((l) => (
        <Row key={l.id} style={{ paddingVertical: 6, alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Txt>{l.ledger?.name ?? tr('Deleted ledger')}</Txt>
            {l.narration ? <Txt muted size={13}>{l.narration}</Txt> : null}
          </View>
          <Txt bold>{Number(l.debit) ? tr('{amount} Dr', { amount: formatCurrency(Number(l.debit)) }) : tr('{amount} Cr', { amount: formatCurrency(Number(l.credit)) })}</Txt>
        </Row>
      ))}
      <KeyValue bold label={tr('Total debit')} value={formatCurrency(debit)} />
      <KeyValue bold label={tr('Total credit')} value={formatCurrency(credit)} />
      <Badge label={difference ? tr('Difference {amount}', { amount: formatCurrency(Math.abs(difference) / 100) }) : tr('Balanced')} tone={difference ? 'danger' : 'success'} />
    </Card>
  );
}
