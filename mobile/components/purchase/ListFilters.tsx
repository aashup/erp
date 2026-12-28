import { useState } from 'react';
import { Button, DateField, Row, Select, Sheet, type Option } from '@/components/ui';
import { localDateToUtcRange } from '@/lib/utils';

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
  const [open, setOpen] = useState(false);
  const count = Object.values(filters).filter(Boolean).length;
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  return (
    <>
      <Button small variant="secondary" icon="filter" title={count ? `Filters (${count})` : 'Filters'} onPress={() => setOpen(true)} style={{ marginBottom: 12 }} />
      <Sheet visible={open} title="Filters" onClose={() => setOpen(false)}
        footer={<Row>
          <Button title="Clear all" variant="secondary" style={{ flex: 1 }} disabled={!count} onPress={() => onChange(noFilters)} />
          <Button title="Show results" style={{ flex: 1 }} onPress={() => setOpen(false)} />
        </Row>}>
        <Select label="Status" placeholder="All" allowClear value={filters.status} onChange={(status) => set({ status })}
          options={Object.entries(statuses).map(([value, s]) => ({ value, label: s.label }))} />
        <DateField label="From date" allowClear value={filters.from} onChange={(from) => set({ from })} />
        <DateField label="To date" allowClear value={filters.to} onChange={(to) => set({ to })} />
        <Select label="Sort by" placeholder="Newest first" allowClear value={filters.sort} onChange={(sort) => set({ sort })} options={sorts} />
      </Sheet>
    </>
  );
}
