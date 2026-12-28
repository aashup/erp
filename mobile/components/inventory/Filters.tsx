import { useState, type ReactNode } from 'react';
import { Button, Sheet } from '@/components/ui';

/** A button that opens filters in a sheet. Filters apply as they change. */
export function Filters({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button small icon="filter" variant="secondary" title={count ? `Filters (${count})` : 'Filters'} onPress={() => setOpen(true)} style={{ marginBottom: 12 }} />
      <Sheet visible={open} title="Filters" onClose={() => setOpen(false)} footer={<Button title="Show results" onPress={() => setOpen(false)} />}>
        {children}
        {count ? <Button title="Clear filters" variant="secondary" onPress={onClear} /> : null}
      </Sheet>
    </>
  );
}

export const activeFilters = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v));
