import { useState } from 'react';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { newId, saveDocument, type OutboxSummary } from '@/lib/outbox';
import { toast } from '@/lib/toast';
import type { PurchaseInvoice } from '@/types';
import { useRefresh } from './shared';

/** Saves a new purchase invoice, on this phone if there is no connection, and leaves the form. */
export function useCreateInvoice() {
  const [id] = useState(newId);
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ payload, summary }: { payload: Record<string, unknown>; summary: OutboxSummary }) =>
      saveDocument<PurchaseInvoice>('purchase-invoice', id, payload, summary),
    onSuccess: (result) => {
      refresh();
      if (result.queued) {
        toast.info("Saved on this phone. It will be sent when you're back online.");
        router.dismissTo('/purchase/invoices');
      } else {
        toast.success(`Purchase invoice ${result.data.invoice_number} created`);
        router.replace(`/purchase/invoices/${result.data.id}`);
      }
    },
  });
}
