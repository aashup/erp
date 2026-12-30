import { useState } from 'react';
import { PartyFormSheet } from '@/components/parties/PartyFormSheet';
import { Button, CanAccess, Select } from '@/components/ui';
import { useParties } from '@/hooks/useMasters';
import type { Party } from '@/types';
import { useT } from '@/hooks/useT';

export function VendorSelect({ label, value, onChange, error }: {
  label?: string; value: string; onChange: (id: string, vendor?: Party) => void; error?: string;
}) {
  const tr = useT();
  const { data: vendors = [] } = useParties('vendor');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Select label={label ?? tr('Vendor')} required error={error} value={value} placeholder={tr('Select vendor')}
        onChange={(id) => onChange(id, vendors.find((v) => v.id === id))}
        options={vendors.map((v) => ({ value: v.id, label: v.name, subtitle: v.gstin ?? v.phone ?? '' }))} />
      <CanAccess permission="party.create">
        <Button small variant="secondary" icon="plus" title={tr('Add vendor')} onPress={() => setAdding(true)} style={{ marginBottom: 12 }} />
      </CanAccess>
      <PartyFormSheet visible={adding} type="vendor" onClose={() => setAdding(false)} onCreated={(party) => onChange(party.id, party)} />
    </>
  );
}
