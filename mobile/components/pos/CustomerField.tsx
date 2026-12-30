import { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { partiesApi } from '@/api/parties';
import { posApi } from '@/api/pos';
import { Button, CanAccess, Input, Row, Select, Txt } from '@/components/ui';
import { useParties } from '@/hooks/useMasters';
import { usePermissions } from '@/hooks/usePermissions';
import { useSync } from '@/hooks/useSync';
import { errorMessage } from '@/lib/axios';
import { isRegistered, WALK_IN } from '@/lib/pos';
import { useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import type { Party } from '@/types';

export function CustomerField({ customer, onChange }: { customer: Party | null; onChange: (party: Party | null) => void }) {
  const colors = useColors();
  const { data: parties = [] } = useParties('customer');
  const { hasPermission } = usePermissions();
  const { data: balance } = useQuery({
    queryKey: ['parties', 'balance', customer?.id],
    queryFn: async () => (await partiesApi.balance(customer!.id)).data.data,
    enabled: !!customer && hasPermission('party.view'),
  });
  // A customer added a moment ago is not in the phone's copy until the next sync
  const all = customer && !parties.some((p) => p.id === customer.id) ? [customer, ...parties] : parties;

  return (
    <View>
      <Select label="Customer" placeholder={WALK_IN} allowClear value={customer?.id} onChange={(id) => onChange(all.find((p) => p.id === id) ?? null)}
        options={all.filter(isRegistered).map((p) => ({ value: p.id, label: p.name, subtitle: p.phone ?? undefined }))}
        renderFooter={(close) => <CanAccess permission="pos.create"><QuickAdd onAdded={(p) => { onChange(p); close(); }} /></CanAccess>} />
      {balance ? (
        <Txt size={13} color={balance.type === 'dr' ? colors.danger : colors.success} style={{ marginTop: -6, marginBottom: 12 }}>
          Balance {formatCurrency(Number(balance.balance_abs))} {balance.type === 'dr' ? 'Dr (to receive)' : 'Cr (advance)'}
        </Txt>
      ) : null}
    </View>
  );
}

function QuickAdd({ onAdded }: { onAdded: (party: Party) => void }) {
  const { sync } = useSync();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    setSaving(true);
    setError(undefined);
    try {
      const { data } = await posApi.quickParty({ name: name.trim(), phone: phone.trim() || undefined });
      sync();
      onAdded(data.data);
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  if (!open) return <Button title="Add new customer" icon="user-plus" variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <View>
      <Input label="Customer name" required value={name} onChangeText={setName} maxLength={255} autoFocus error={error} />
      <Input label="Phone" value={phone} onChangeText={setPhone} maxLength={20} keyboardType="phone-pad" />
      <Row>
        <Button title="Cancel" variant="secondary" style={{ flex: 1 }} onPress={() => setOpen(false)} />
        <Button title="Add" style={{ flex: 1 }} loading={saving} disabled={!name.trim()} onPress={save} />
      </Row>
    </View>
  );
}
