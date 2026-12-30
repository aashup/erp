import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api/accounting';
import { Statement } from '@/components/accounting/Statement';
import { useReportRange } from '@/components/accounting/Report';
import { useT } from '@/hooks/useT';

export default function CashBook() {
  const tr = useT();
  const range = useReportRange();
  const query = useQuery({
    queryKey: ['accounting', 'cash-book', ...range.key],
    queryFn: async () => {
      const { data } = await reportsApi.cashBook(range.params);
      return { ledger: data.ledger, rows: data.data, closing: Number(data.closing_balance) };
    },
  });
  return <Statement title={tr('Cash book')} query={query} range={range} noLedger={tr('Cash ledger not found. Load the default accounts first.')} />;
}
