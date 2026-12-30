import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { purchaseInvoicesApi } from '@/api/purchase';
import { LineItemsEditor } from '@/components/LineItemsEditor';
import { Button, Card, DateField, Input, Screen, Toggle, Txt } from '@/components/ui';
import { useFYBounds } from '@/hooks/useFinancialYear';
import { useItems, useParties } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { invoiceTotals, isInterState, linesError, linesPayload } from '@/lib/invoice';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { apiDateToLocalDate, dateToUtcIso, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import type { Party, PurchaseInvoice } from '@/types';
import { BatchFields } from './BatchFields';
import { draftLines, useRefresh } from './shared';
import { useCreateInvoice } from './useCreateInvoice';
import { VendorSelect } from './VendorSelect';
import { useT } from '@/hooks/useT';

/** New invoice, or a draft being edited. */
export function InvoiceForm({ invoice }: { invoice?: PurchaseInvoice }) {
  const tr = useT();
  const colors = useColors();
  const company = useAuthStore((s) => s.user?.company);
  const { data: items = [] } = useItems();
  const { data: vendors = [] } = useParties('vendor');
  const fy = useFYBounds();
  const refresh = useRefresh();
  const [f, setF] = useState({
    party_id: invoice?.party_id ?? '',
    invoice_date: invoice ? apiDateToLocalDate(invoice.invoice_date) : todayLocalDate(),
    vendor_invoice_number: invoice?.vendor_invoice_number ?? '',
    due_date: invoice ? (invoice.due_date ? apiDateToLocalDate(invoice.due_date) : '') : todayLocalDate(),
    is_inter_state: !!invoice?.is_inter_state,
    notes: invoice?.notes ?? '',
  });
  const [vendor, setVendor] = useState<Party | undefined>(invoice?.party);
  const [lines, setLines] = useState(() => (invoice ? draftLines(invoice) : []));
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));

  const create = useCreateInvoice();
  const update = useMutation({
    mutationFn: (payload: Record<string, unknown>) => purchaseInvoicesApi.update(invoice!.id, payload),
    onSuccess: () => { refresh(); toast.success(tr('Purchase invoice updated')); router.dismissTo(`/purchase/invoices/${invoice!.id}`); },
  });
  const saveError = create.error ?? update.error;

  const errors = {
    party_id: f.party_id ? undefined : tr('Choose a vendor'),
    invoice_date: !f.invoice_date ? tr('Choose a date')
      : fy && (f.invoice_date < fy.start || f.invoice_date > fy.end) ? tr('Date must be within FY {year}', { year: fy.label }) : undefined,
    lines: linesError(lines, items, { batchRequired: true }),
  };
  const save = () => {
    setTried(true);
    if (errors.party_id || errors.invoice_date || errors.lines) return;
    const payload = {
      party_id: f.party_id, invoice_date: dateToUtcIso(f.invoice_date), due_date: f.due_date || null,
      vendor_invoice_number: f.vendor_invoice_number.trim() || null, is_inter_state: f.is_inter_state,
      notes: f.notes.trim() || null, lines: linesPayload(lines),
    };
    // The API clears these two when they are left out of an update
    if (invoice) return update.mutate({ ...payload, branch_id: invoice.branch_id, purchase_order_id: invoice.purchase_order_id });
    const name = (vendor ?? vendors.find((v) => v.id === f.party_id))?.name ?? tr('Vendor');
    create.mutate({ payload, summary: { title: name, amount: invoiceTotals(lines, f.is_inter_state).grand, date: f.invoice_date } });
  };

  return (
    <Screen title={invoice ? tr('Edit {invoice_number}', { invoice_number: invoice.invoice_number }) : tr('New purchase invoice')} footer={
      <>
        {saveError ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(saveError)}</Txt> : null}
        {tried && !saveError && errors.lines ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errors.lines}</Txt> : null}
        <Button title={invoice ? tr('Save changes') : tr('Save invoice')} loading={create.isPending || update.isPending} onPress={save} />
      </>
    }>
      <Card>
        <VendorSelect value={f.party_id} error={tried ? errors.party_id : undefined}
          onChange={(party_id, party) => { setVendor(party); set({ party_id, is_inter_state: isInterState(company, party) }); }} />
        <DateField label={tr('Invoice date')} required value={f.invoice_date} onChange={(invoice_date) => set({ invoice_date })} error={tried ? errors.invoice_date : undefined} />
        <Input label={tr('Vendor invoice number')} value={f.vendor_invoice_number} onChangeText={(vendor_invoice_number) => set({ vendor_invoice_number })} autoCorrect={false} />
        <DateField label={tr('Due date')} allowClear value={f.due_date} onChange={(due_date) => set({ due_date })} />
        <Toggle label={tr('Inter-state purchase')} hint={tr('IGST instead of CGST and SGST')} value={f.is_inter_state} onChange={(is_inter_state) => set({ is_inter_state })} />
      </Card>
      <LineItemsEditor side="purchase" lines={lines} onChange={setLines} interState={f.is_inter_state} />
      <BatchFields lines={lines} onChange={setLines} />
      <Input label={tr('Notes')} multiline value={f.notes} onChangeText={(notes) => set({ notes })} />
    </Screen>
  );
}
