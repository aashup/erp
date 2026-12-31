import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { salesInvoicesApi } from '@/api/sales';
import { useRefreshMasters } from '@/components/inventory/masters';
import { LineItemsEditor } from '@/components/LineItemsEditor';
import { Button, DateField, Input, Screen, Toggle, Txt, confirm } from '@/components/ui';
import { useFYBounds } from '@/hooks/useFinancialYear';
import { useBatches, useGodowns, useItems } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { batchWarnings, emptyLine, invoiceTotals, isInterState, linesError, linesPayload, type DraftLine } from '@/lib/invoice';
import { newId, saveDocument } from '@/lib/outbox';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { apiDateToLocalDate, calcRoundOff, dateToUtcIso, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import type { Party, SalesInvoice, SalesInvoiceLine } from '@/types';
import { CustomerPicker, StockOnHand, plainDay } from './shared';
import { useT } from '@/hooks/useT';

const toDraft = (l: SalesInvoiceLine & { godown_id?: string | null }): DraftLine => ({
  ...emptyLine(l.godown_id ?? ''), item_id: l.item_id, batch_id: l.batch_id ?? '', quantity: String(Number(l.quantity)), unit: l.unit ?? '',
  conversion_factor: Number(l.conversion_factor ?? 1), rate: String(Number(l.rate)), discount_percent: String(Number(l.discount_percent)), gst_rate: String(Number(l.gst_rate)),
});

/** New invoice, or a draft when `invoice` is given. */
export function InvoiceForm({ invoice }: { invoice?: SalesInvoice }) {
  const tr = useT();
  const colors = useColors();
  const queryClient = useQueryClient();
  const refreshMasters = useRefreshMasters();
  const company = useAuthStore((s) => s.user?.company);
  const fy = useFYBounds();
  const { data: items = [] } = useItems();
  const { data: godowns = [] } = useGodowns();
  const { data: batches = [] } = useBatches();
  const [id] = useState(newId);
  const [number, setNumber] = useState(invoice?.invoice_number ?? '');
  const [party, setParty] = useState<Party | null>(invoice?.party ?? null);
  const [date, setDate] = useState(invoice ? apiDateToLocalDate(invoice.invoice_date) : todayLocalDate());
  const [dueDate, setDueDate] = useState(invoice ? plainDay(invoice.due_date) : todayLocalDate());
  const [interState, setInterState] = useState(!!invoice?.is_inter_state);
  const [notes, setNotes] = useState(invoice?.notes ?? '');
  const [lines, setLines] = useState<DraftLine[]>(() => invoice?.lines?.map(toDraft) ?? []);
  const [errors, setErrors] = useState<{ party?: string; date?: string; lines?: string | null }>({});

  const save = useMutation({
    mutationFn: async (ready: DraftLine[]) => {
      const payload = {
        party_id: party!.id, invoice_number: number.trim() || invoice?.invoice_number || null,
        invoice_date: dateToUtcIso(date), due_date: dueDate || null, is_inter_state: interState,
        notes: notes.trim() || null, lines: linesPayload(ready),
      };
      if (invoice) {
        // The API clears these two when they are left out
        await salesInvoicesApi.update(invoice.id, { ...payload, branch_id: invoice.branch_id, sales_order_id: invoice.sales_order_id });
        return { queued: false, id: invoice.id };
      }
      const { queued } = await saveDocument<SalesInvoice>('sales-invoice', id, payload, { title: party!.name, amount: calcRoundOff(invoiceTotals(ready, interState).grand).netPayable, date });
      return { queued, id };
    },
    onSuccess: (saved) => {
      if (saved.queued) toast.info(tr('Saved on this phone. It will be sent when you\'re back online.'));
      else toast.success(invoice ? tr('Invoice updated') : tr('Invoice created'));
      queryClient.invalidateQueries(); refreshMasters();
      if (saved.queued) router.dismissTo('/sales/invoices');
      else if (invoice) router.dismissTo(`/sales/invoices/${saved.id}`);
      else router.replace(`/sales/invoices/${saved.id}`);
    },
  });

  const submit = () => {
    const defaultGodown = (godowns.find((g) => g.is_default) ?? godowns[0])?.id ?? '';
    const ready = lines.map((l) => (l.godown_id ? l : { ...l, godown_id: defaultGodown }));
    const found = {
      party: party ? undefined : tr('Customer is required'),
      date: fy && (date < fy.start || date > fy.end) ? tr('Date must be within FY {year}', { year: fy.label }) : undefined,
      lines: linesError(ready, items),
    };
    setErrors(found);
    if (found.party || found.date || found.lines) return;
    const warnings = batchWarnings(ready, items, batches, date);
    if (warnings.length) confirm(tr('Check the batches'), warnings.join('\n'), tr('Sell anyway'), () => save.mutate(ready));
    else save.mutate(ready);
  };

  return (
    <Screen title={invoice ? tr('Edit {invoice_number}', { invoice_number: invoice.invoice_number }) : tr('New invoice')}
      footer={<>
        {save.error ? <Txt color={colors.danger} style={{ marginBottom: 8 }}>{errorMessage(save.error)}</Txt> : null}
        <Button title={invoice ? tr('Update invoice') : tr('Save invoice')} loading={save.isPending} onPress={submit} />
      </>}>
      {/* Lines already entered keep their GST rate when the state changes; only the CGST/SGST/IGST split moves, as on the web */}
      <CustomerPicker party={party} error={errors.party} onChange={(p) => { setParty(p); setInterState(isInterState(company, p)); }} />
      <Input label={tr('Invoice number')} value={number} onChangeText={setNumber} placeholder={tr('Automatic')} autoCapitalize="characters" autoCorrect={false} />
      <DateField label={tr('Invoice date')} required value={date} onChange={setDate} error={errors.date} />
      <DateField label={tr('Due date')} value={dueDate} onChange={setDueDate} allowClear />
      <Toggle label={tr('Inter-state sale')} hint={tr('IGST instead of CGST and SGST')} value={interState} onChange={setInterState} />
      <LineItemsEditor lines={lines} onChange={setLines} side="sale" interState={interState} roundOff error={errors.lines} />
      <StockOnHand lines={lines} byGodown />
      <Input label={tr('Notes')} value={notes} onChangeText={setNotes} multiline />
    </Screen>
  );
}
