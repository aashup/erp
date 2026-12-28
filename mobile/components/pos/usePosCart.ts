import { create } from 'zustand';
import { newId } from '@/lib/outbox';
import type { Cart, CheckoutPayload } from '@/lib/pos';
import { useAuthStore } from '@/store/authStore';
import type { SalesInvoice } from '@/types';

/** The bill just taken. `invoice` is null when it was saved on this phone only. */
export interface SavedBill {
  id: string;
  payload: CheckoutPayload;
  customer: string | null;
  net: number;
  invoice: SalesInvoice | null;
}

interface PosState extends Cart {
  /**
   * Sent as the bill's id. Renewed only when a bill is finished or cleared, never between
   * attempts, so pressing Save again after a failure cannot make a second bill.
   */
  billId: string;
  saved: SavedBill | null;
  clear: () => void;
  load: (cart: Cart) => void;
  finish: (saved: SavedBill) => void;
}

const fresh = () => ({ billId: newId(), lines: [], customer: null, interState: false, notes: '', saved: null });

/** Kept outside the screen, so the bill survives changing tabs and opening held bills. */
export const usePosCart = create<PosState>((set) => ({
  ...fresh(),
  clear: () => set(fresh()),
  load: (cart) => set({ ...fresh(), ...cart }),
  finish: (saved) => set({ ...fresh(), saved }),
}));

// One user's bill must not wait in the cart for the next
useAuthStore.subscribe((now, before) => {
  if (now.user?.id !== before.user?.id) usePosCart.getState().clear();
});
