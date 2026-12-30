import { useQueryClient } from '@tanstack/react-query';
import { keepLocally, useRefreshMasters } from '@/components/inventory/masters';
import { Button, CanAccess, Sheet } from '@/components/ui';
import { getOne } from '@/lib/db';
import type { Party } from '@/types';
import { usePartyForm } from './usePartyForm';
import { useT } from '@/hooks/useT';

/** Create a party from another form. The party is in useParties() before onCreated is called. */
export function PartyFormSheet({ visible, type, onClose, onCreated }: {
  visible: boolean; type: 'customer' | 'vendor'; onClose: () => void; onCreated: (party: Party) => void;
}) {
  // Mounted only while open, so each opening starts blank and with the right type
  return visible ? <OpenSheet type={type} onClose={onClose} onCreated={onCreated} /> : null;
}

function OpenSheet({ type, onClose, onCreated }: { type: 'customer' | 'vendor'; onClose: () => void; onCreated: (party: Party) => void }) {
  const tr = useT();
  const refresh = useRefreshMasters();
  const queryClient = useQueryClient();
  const { fields, submit, saving } = usePartyForm({
    type,
    types: [type, 'both'],
    onSaved: async (saved) => {
      await refresh();
      if (!(await getOne('parties', saved.id))) {
        // The create response leaves out database defaults such as is_active
        await keepLocally('parties', { ...saved, is_active: true });
        await queryClient.invalidateQueries({ queryKey: ['local', 'parties'] });
      }
      onCreated(saved);
      onClose();
    },
  });
  return (
    <Sheet visible title={type === 'customer' ? tr('New customer') : tr('New vendor')} onClose={onClose}
      footer={<CanAccess permission="party.create"><Button title={tr('Save party')} loading={saving} onPress={submit} /></CanAccess>}>
      {fields}
    </Sheet>
  );
}
