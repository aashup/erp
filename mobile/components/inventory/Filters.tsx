import { useState, type ReactNode } from 'react';
import { Button, Sheet } from '@/components/ui';
import { useT } from '@/hooks/useT';

/** A button that opens filters in a sheet. Filters apply as they change. */
export function Filters({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button small icon="filter" variant="secondary" title={count ? tr('Filters ({count})', { count }) : tr('Filters')} onPress={() => setOpen(true)} style={{ marginBottom: 12 }} />
      <Sheet visible={open} title={tr('Filters')} onClose={() => setOpen(false)} footer={<Button title={tr('Show results')} onPress={() => setOpen(false)} />}>
        {children}
        {count ? <Button title={tr('Clear filters')} variant="secondary" onPress={onClear} /> : null}
      </Sheet>
    </>
  );
}

export const activeFilters = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v));
