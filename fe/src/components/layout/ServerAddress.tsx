import { useState } from 'react';
import { desktop } from '@/lib/desktop';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { tr } from '@/i18n';

/** Desktop app only: which ERP server this computer uses. */
export function ServerAddress() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(desktop?.serverUrl ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!desktop) return null;

  const save = async () => {
    setSaving(true);
    setError('');
    const result = await desktop!.setServerUrl(url).catch(() => 'unreachable' as const);
    setSaving(false);
    if (result === 'saved') window.location.reload();
    else setError(result === 'invalid'
      ? tr('Enter an address that starts with https://. Plain http:// works only inside your own network.')
      : tr('No ERP server answered at this address.'));
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="truncate text-xs text-gray-500 hover:underline dark:text-gray-400">
        {tr('Server:')} {new URL(desktop.serverUrl).host}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={tr('Server address')}>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-4">
          <Input id="server-url" label={tr('Server address')} value={url} onChange={(e) => setUrl(e.target.value)} error={error} autoFocus />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>{tr('Cancel')}</Button>
            <Button type="submit" loading={saving}>{tr('Save')}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
