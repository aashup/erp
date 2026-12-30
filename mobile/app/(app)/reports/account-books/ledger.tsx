import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { useAllLedgers } from '@/components/accounting/queries';
import { Statement } from '@/components/accounting/Statement';
import { useReportRange } from '@/components/accounting/Report';
import { Select } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function LedgerBook() {
  const tr = useT();
  const params = useLocalSearchParams<{ ledgerId?: string; from?: string; to?: string }>();
  const range = useReportRange(params);
  const [ledgerId, setLedgerId] = useState(params.ledgerId ?? '');
  const { data: ledgers = [], isPending } = useAllLedgers();
  const query = useQuery({
    queryKey: ['accounting', 'ledger-transactions', ledgerId, ...range.key],
    enabled: !!ledgerId,
    queryFn: async () => {
      const { data } = await reportsApi.ledgerTransactions({ ...range.params, ledger_id: ledgerId });
      // This endpoint alone sends the newest entry first
      return { ledger: data.ledger, rows: [...data.data].reverse(), closing: Number(data.closing_balance) };
    },
  });
  return (
    <Statement title={tr('Ledger')} query={query} range={range} noLedger={tr('Select a ledger to see its account statement')}
      picker={<Select label={tr('Ledger')} value={ledgerId} onChange={setLedgerId} placeholder={isPending ? tr('Loading ledgers…') : tr('Select ledger')}
        options={ledgers.map((l) => ({ value: l.id, label: l.name, subtitle: l.group?.name }))} />} />
  );
}
