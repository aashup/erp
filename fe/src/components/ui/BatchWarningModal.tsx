import { useEffect } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';
import { tr } from '@/i18n';

interface BatchWarningModalProps {
  open: boolean;
  warnings: string[];
  onCancel: () => void;
  onSell: () => void;
}

/** Asks before selling an expired batch, or a batch item with no batch chosen. */
export function BatchWarningModal({ open, warnings, onCancel, onSell }: BatchWarningModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  return (
    <Modal open={open} onClose={onCancel} title={tr('Check the batches')} size="sm">
      <ul className="space-y-1 text-sm">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      <div className="mt-5 flex justify-end gap-3">
        <Button type="button" variant="secondary" onClick={onCancel} autoFocus>{tr('Cancel')}</Button>
        <Button type="button" onClick={onSell}>{tr('Sell Anyway')}</Button>
      </div>
    </Modal>
  );
}
