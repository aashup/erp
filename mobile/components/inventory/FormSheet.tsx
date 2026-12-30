import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, CanAccess, Sheet, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { useRefreshMasters } from './masters';
import { useT } from '@/hooks/useT';

/** A sheet that saves one master record. With onSaved it waits until pickers can see the record. */
export function FormSheet<T>({ title, permission, invalid, save, success, onSaved, onClose, children }: {
  title: string; permission: string; invalid?: boolean; save: () => Promise<T>; success: string;
  onSaved?: (saved: T) => void; onClose: () => void; children: ReactNode;
}) {
  const tr = useT();
  const colors = useColors();
  const refresh = useRefreshMasters();
  const mutation = useMutation({
    mutationFn: async () => {
      const saved = await save();
      toast.success(success);
      const refreshed = refresh();
      if (onSaved) { await refreshed; onSaved(saved); }
      onClose();
    },
  });
  return (
    <Sheet visible title={title} onClose={onClose}
      footer={<CanAccess permission={permission}><Button title={tr('Save')} disabled={invalid} loading={mutation.isPending} onPress={() => mutation.mutate()} /></CanAccess>}>
      {mutation.error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{errorMessage(mutation.error)}</Txt> : null}
      {children}
    </Sheet>
  );
}

/** A button for a Select's footer that opens a form over the list. */
export function AddInline({ title, permission, children }: { title: string; permission: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <CanAccess permission={permission}>
      <Button title={title} icon="plus" variant="secondary" onPress={() => setOpen(true)} />
      {open ? children(() => setOpen(false)) : null}
    </CanAccess>
  );
}
