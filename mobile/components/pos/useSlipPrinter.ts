import { useState } from 'react';
import { Linking } from 'react-native';
import { useItems } from '@/hooks/useMasters';
import { errorMessage } from '@/lib/axios';
import { apiBaseUrl } from '@/lib/config';
import { provisionalSlipHtml, whatsAppUrl, type CheckoutPayload } from '@/lib/pos';
import { printHtml, printThermal } from '@/lib/print';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/store/authStore';
import type { SalesInvoice } from '@/types';
import { useSlipWidth } from './usePosData';
import { useT } from '@/hooks/useT';

/** Print and share actions. `busy` is the id of the bill being printed. */
export function useSlipPrinter() {
  const tr = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const company = useAuthStore((s) => s.user?.company);
  const { data: items = [] } = useItems();
  const widthMm = useSlipWidth();

  const run = async (id: string, job: () => Promise<void>) => {
    setBusy(id);
    try { await job(); } catch (e) { toast.error(tr('Could not print. {error}', { error: errorMessage(e) })); } finally { setBusy(null); }
  };
  return {
    busy,
    print: (id: string) => run(id, () => printThermal(id)),
    printProvisional: (id: string, bill: CheckoutPayload, customer: string | null) => run(id, () => printHtml(
      provisionalSlipHtml(bill, { company, customer, widthMm, itemName: (itemId) => items.find((i) => i.id === itemId)?.name ?? 'Item' }), widthMm)),
    share: (bill: SalesInvoice) => {
      Linking.openURL(whatsAppUrl(bill, apiBaseUrl())).catch(() => toast.error(tr('Could not open WhatsApp.')));
    },
  };
}
