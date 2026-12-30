import { useState } from 'react';
import { Button, DateField, Row, Select, Sheet, type Option } from '@/components/ui';
import { localDateToUtcRange } from '@/lib/utils';
import { useT } from '@/hooks/useT';
import { trOptions } from '@/i18n';

export interface Filters { status: string; from: string; to: string; sort: string }
export const noFilters: Filters = { status: '', from: '', to: '', sort: '' };

export function filterParams({ status, from, to, sort }: Filters): Record<string, string> {
  const params: Record<string, string> = {};
  if (status) params.status = status;
  if (from) params.date_from = localDateToUtcRange(from, from).date_from;
  if (to) params.date_to = localDateToUtcRange(to, to).date_to;
  if (sort) [params.sort_by, params.sort_order] = sort.split(':');
  return params;
}

export function ListFilters({ filters, onChange, statuses, sorts }: {
  filters: Filters; onChange: (f: Filters) => void; statuses: Record<string, { label: string }>; sorts: Option[];
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const count = Object.values(filters).filter(Boolean).length;
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  return (
    <>
      <Button small variant="secondary" icon="filter" title={count ? tr('Filters ({count})', { count }) : tr('Filters')} onPress={() => setOpen(true)} style={{ marginBottom: 12 }} />
      <Sheet visible={open} title={tr('Filters')} onClose={() => setOpen(false)}
        footer={<Row>
          <Button title={tr('Clear all')} variant="secondary" style={{ flex: 1 }} disabled={!count} onPress={() => onChange(noFilters)} />
          <Button title={tr('Show results')} style={{ flex: 1 }} onPress={() => setOpen(false)} />
        </Row>}>
        <Select label={tr('Status')} placeholder={tr('All')} allowClear value={filters.status} onChange={(status) => set({ status })}
          options={Object.entries(statuses).map(([value, s]) => ({ value, label: tr(s.label) }))} />
        <DateField label={tr('From date')} allowClear value={filters.from} onChange={(from) => set({ from })} />
        <DateField label={tr('To date')} allowClear value={filters.to} onChange={(to) => set({ to })} />
        <Select label={tr('Sort by')} placeholder={tr('Newest first')} allowClear value={filters.sort} onChange={(sort) => set({ sort })} options={trOptions(sorts)} />
      </Sheet>
    </>
  );
}
