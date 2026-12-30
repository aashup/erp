import { Select, Txt } from '@/components/ui';
import { ErrorText } from '@/components/settings/form';
import { useCashBankLedgers } from './shared';
import { useT } from '@/hooks/useT';

/** The first account is preselected, as on the web. `chosen` is '' until the user picks one. */
export function usePayFrom(chosen: string) {
  const { ledgers } = useCashBankLedgers();
  return chosen || ledgers[0]?.id || '';
}

export function PayFrom({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const tr = useT();
  const { allowed, ledgers, error } = useCashBankLedgers();
  if (!allowed) return <Txt muted style={{ marginBottom: 12 }}>{tr('You need permission to view accounting to choose the account to pay from.')}</Txt>;
  return (
    <>
      <Select label={tr('Pay from')} required options={ledgers.map((l) => ({ value: l.id, label: l.name, subtitle: l.group?.name }))} value={value} onChange={onChange} />
      <ErrorText error={error} />
    </>
  );
}
