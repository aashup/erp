import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { Statement } from '@/components/accounting/Statement';
import { useReportRange } from '@/components/accounting/Report';
import { Select } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function BankBook() {
  const tr = useT();
  const range = useReportRange();
  const [bankId, setBankId] = useState('');
  const query = useQuery({
    queryKey: ['accounting', 'bank-book', bankId, ...range.key],
    queryFn: async () => {
      const { data } = await reportsApi.bankBook({ ...range.params, ...(bankId ? { ledger_id: bankId } : {}) });
      return { banks: data.banks, ledger: data.selected_ledger, rows: data.data, closing: Number(data.closing_balance) };
    },
    placeholderData: (old) => old, // keeps the bank list while another bank loads
  });
  const banks = query.data?.banks ?? [];
  return (
    <Statement title={tr('Bank book')} query={query} range={range} noLedger={tr('No bank accounts found. Add bank ledgers under the Bank Accounts group.')}
      picker={banks.length > 1 ? (
        <Select label={tr('Bank account')} value={bankId || query.data?.ledger?.id} onChange={setBankId} options={banks.map((b) => ({ value: b.id, label: b.name }))} />
      ) : null} />
  );
}
