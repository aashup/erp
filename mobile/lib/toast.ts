import { create } from 'zustand';

export type ToastKind = 'success' | 'error' | 'info';
interface ToastState {
  current: { id: number; kind: ToastKind; message: string } | null;
  show: (kind: ToastKind, message: string) => void;
  hide: () => void;
}

let nextId = 1;
export const useToastStore = create<ToastState>((set) => ({
  current: null,
  show: (kind, message) => set({ current: { id: nextId++, kind, message } }),
  hide: () => set({ current: null }),
}));

export const toast = {
  success: (m: string) => useToastStore.getState().show('success', m),
  error: (m: string) => useToastStore.getState().show('error', m),
  info: (m: string) => useToastStore.getState().show('info', m),
};
