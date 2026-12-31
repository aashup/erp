import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { itemsApi } from '@/api/inventory';
import { useKeepItem } from '@/components/inventory/masters';
import { useItemForm } from '@/components/inventory/useItemForm';
import { Button, CanAccess, Card, KeyValue, Row, Select, Sheet, Toggle, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/hooks/useT';
import { errorMessage } from '@/lib/axios';
import { closestItems, type Scan } from '@/lib/scan';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { Item } from '@/types';

/** For a pack no item is known by: the user chooses the item, and the code is remembered for next time. */
export function UnknownCode({ scan, items, onPick, onCancel }: {
  scan: Scan; items: Item[]; onPick: (item: Item, unit: string | null) => void; onCancel: () => void;
}) {
  const tr = useT();
  const colors = useColors();
  const online = useOnlineStatus();
  const { hasPermission } = usePermissions();
  const keep = useKeepItem();
  const [chosen, setChosen] = useState<Item | null>(null);
  const [unit, setUnit] = useState('');
  const [remember, setRemember] = useState(true);
  const [creating, setCreating] = useState(false);
  const near = useMemo(() => closestItems(items, scan.names), [items, scan]);
  const fromPhoto = !scan.raw;
  const canRemember = !!scan.code && online && hasPermission('inventory.edit');

  const save = useMutation({
    mutationFn: async (item: Item) => {
      const { data } = (await itemsApi.addBarcode(item.id, { barcode: scan.code!, unit: unit || null })).data;
      await keep({ ...item, barcodes: [data] });
    },
    onSuccess: (_, item) => onPick(item, unit || null),
  });
  const choose = (item: Item) => { save.reset(); setUnit(''); if (canRemember) setChosen(item); else onPick(item, null); };

  if (chosen) {
    const units = [chosen.unit, ...(chosen.alternate_units ?? []).map((u) => u.unit)].filter((u, i, all) => all.indexOf(u) === i);
    return (
      <>
        <Card title={chosen.name}>
          <KeyValue label={tr('Code')} value={scan.code} />
          <Toggle label={tr('Remember this code')} hint={tr('Next time, scanning it finds {name} at once.', { name: chosen.name })} value={remember} onChange={setRemember} />
          {remember && units.length > 1 ? (
            <Select label={tr('Pack with this barcode')} value={unit} onChange={setUnit} allowClear placeholder={tr('Default unit')} options={units.map((u) => ({ value: u, label: u }))} />
          ) : null}
        </Card>
        {save.error ? <Txt color={colors.danger} style={{ marginBottom: 12 }}>{errorMessage(save.error)}</Txt> : null}
        <Row>
          <Button style={{ flex: 1 }} variant="secondary" title={tr('Back')} disabled={save.isPending} onPress={() => setChosen(null)} />
          <Button style={{ flex: 1 }} title={tr('Use this item')} loading={save.isPending} onPress={() => (remember ? save.mutate(chosen) : onPick(chosen, null))} />
        </Row>
      </>
    );
  }

  return (
    <>
      <Card title={fromPhoto ? tr('Is it one of these?') : tr('No item has this code yet')}>
        {fromPhoto ? null : (
          <>
            {scan.names[0] ? <KeyValue label={tr('Name')} value={scan.names.slice(0, 2).join(', ')} /> : null}
            <KeyValue label={tr('Code')} value={scan.code ?? (scan.raw.length > 60 ? `${scan.raw.slice(0, 60)}…` : scan.raw)} />
            {scan.batch ? <KeyValue label={tr('Batch')} value={scan.batch} /> : null}
            {scan.expiry ? <KeyValue label={tr('Expiry date')} value={formatDate(`${scan.expiry}T00:00:00`)} /> : null}
          </>
        )}
        {fromPhoto && near.length ? <Txt muted size={13}>{tr('Check the strength before you choose.')}</Txt> : null}
        {fromPhoto && !near.length ? <Txt muted>{tr('No item has a name like the words on this pack.')}</Txt> : null}
      </Card>
      {near.map((item) => (
        <Card key={item.id} onPress={() => choose(item)}>
          <Row>
            <Txt bold style={{ flex: 1 }}>{item.name}</Txt>
            <Txt muted size={13}>{item.mrp != null ? tr('MRP {mrp}', { mrp: formatCurrency(Number(item.mrp)) }) : item.sku ?? ''}</Txt>
          </Row>
        </Card>
      ))}
      <Select label={near.length ? tr('Another item') : tr('Which item is it?')} value="" placeholder={tr('Choose an item')}
        onChange={(id) => { const item = items.find((i) => i.id === id); if (item) choose(item); }}
        options={items.map((i) => ({ value: i.id, label: i.name, subtitle: i.sku ?? i.hsn_code ?? '' }))} />
      {!fromPhoto && !canRemember ? (
        <Txt muted size={13} style={{ marginBottom: 12 }}>
          {!scan.code ? tr('This code may differ between packs, so it cannot be saved')
            : !online ? tr('You\'re offline, so the code cannot be saved to the item now.') : tr('Your role cannot save codes to items.')}
        </Txt>
      ) : null}
      {online ? (
        <CanAccess permission="inventory.create">
          <Button style={{ marginBottom: 12 }} variant="secondary" icon="plus" title={tr('Create a new item')} onPress={() => setCreating(true)} />
        </CanAccess>
      ) : null}
      <Button variant="secondary" icon="camera" title={tr('Scan again')} onPress={onCancel} />
      {creating ? <NewItemSheet scan={scan} onClose={() => setCreating(false)} onCreated={async (item) => { await keep(item); setCreating(false); onPick(item, null); }} /> : null}
    </>
  );
}

function NewItemSheet({ scan, onClose, onCreated }: { scan: Scan; onClose: () => void; onCreated: (item: Item) => void }) {
  const tr = useT();
  // The words of a photo are in no particular order, so only a code that names the medicine fills in the name
  const { fields, submit, saving } = useItemForm(undefined, onCreated, { name: scan.raw ? scan.names[0] : '', barcode: scan.code, is_batch_tracked: !!(scan.batch || scan.expiry) });
  return <Sheet visible title={tr('New item')} onClose={onClose} footer={<Button title={tr('Save item')} loading={saving} onPress={submit} />}>{fields}</Sheet>;
}
