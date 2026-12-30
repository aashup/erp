import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { newId, saveDocument, type OutboxSummary } from '@/lib/outbox';
import { toast } from '@/lib/toast';
import type { PurchaseInvoice } from '@/types';
import { useRefresh } from './shared';
import { useT } from '@/hooks/useT';

/** Saves a new purchase invoice, on this phone if there is no connection, and leaves the form. */
export function useCreateInvoice() {
  const tr = useT();
  const [id] = useState(newId);
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ payload, summary }: { payload: Record<string, unknown>; summary: OutboxSummary }) =>
      saveDocument<PurchaseInvoice>('purchase-invoice', id, payload, summary),
    onSuccess: (result) => {
      refresh();
      if (result.queued) {
        toast.info(tr('Saved on this phone. It will be sent when you\'re back online.'));
        router.dismissTo('/purchase/invoices');
      } else {
        toast.success(tr('Purchase invoice {invoice_number} created', { invoice_number: result.data.invoice_number }));
        router.replace(`/purchase/invoices/${result.data.id}`);
      }
    },
  });
}
