import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { purchaseOrdersApi } from '@/api/purchase';
import { LineItemsEditor } from '@/components/LineItemsEditor';
import { onceError, orderLinesError, orderLinesPayload, useRefresh } from '@/components/purchase/shared';
import { VendorSelect } from '@/components/purchase/VendorSelect';
import { Button, Card, DateField, Input, Screen, Txt } from '@/components/ui';
import { useFYBounds } from '@/hooks/useFinancialYear';
import { useItems } from '@/hooks/useMasters';
import { isInterState, type DraftLine } from '@/lib/invoice';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { dateToUtcIso, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/hooks/useT';

export default function NewPurchaseOrder() {
  const tr = useT();
  const colors = useColors();
  const company = useAuthStore((s) => s.user?.company);
  const { data: items = [] } = useItems();
  const fy = useFYBounds();
  const refresh = useRefresh();
  const [f, setF] = useState({ party_id: '', po_date: todayLocalDate(), expected_delivery_date: '', notes: '' });
  const [interState, setInterState] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));

  const save = useMutation({
    mutationFn: () => purchaseOrdersApi.create({
      party_id: f.party_id, po_date: dateToUtcIso(f.po_date), expected_delivery_date: f.expected_delivery_date || null,
      notes: f.notes.trim() || null, lines: orderLinesPayload(lines),
    }),
    onSuccess: (res) => {
      refresh();
      toast.success(tr('Purchase order {po_number} created', { po_number: res.data.data.po_number }));
      router.replace(`/purchase/orders/${res.data.data.id}`);
    },
    onError: (e) => setError(onceError(e)),
  });
  const submit = () => {
    const problem = !f.party_id ? tr('Choose a vendor')
      : fy && (f.po_date < fy.start || f.po_date > fy.end) ? tr('Date must be within FY {year}', { year: fy.label })
      : f.expected_delivery_date && f.expected_delivery_date < f.po_date ? tr('Expected delivery cannot be before the order date')
      : orderLinesError(lines, items) ?? '';
    setError(problem);
    if (!problem) save.mutate();
  };

  return (
    <Screen title={tr('New purchase order')} footer={<>
      {error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{error}</Txt> : null}
      <Button title={tr('Save order')} loading={save.isPending} onPress={submit} />
    </>}>
      <Card>
        <VendorSelect value={f.party_id} onChange={(party_id, vendor) => { set({ party_id }); setInterState(isInterState(company, vendor)); }} />
        <DateField label={tr('Order date')} required value={f.po_date} onChange={(po_date) => set({ po_date })} />
        <DateField label={tr('Expected delivery')} allowClear value={f.expected_delivery_date} onChange={(expected_delivery_date) => set({ expected_delivery_date })} />
      </Card>
      <LineItemsEditor side="purchase" lines={lines} onChange={setLines} interState={interState} batches={false} godown={false} />
      {lines.some((l) => l.conversion_factor !== 1) ? <Txt muted size={13} style={{ marginBottom: 12 }}>{tr('Orders are kept in base units, so a box of 10 is saved as 10.')}</Txt> : null}
      <Input label={tr('Notes')} multiline value={f.notes} onChangeText={(notes) => set({ notes })} />
    </Screen>
  );
}
