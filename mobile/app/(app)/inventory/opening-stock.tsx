import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { stockLedgerApi } from '@/api/inventory';
import { useRefreshMasters } from '@/components/inventory/masters';
import { ItemAndBatch, stockError } from '@/components/inventory/stockEntry';
import { Button, CanAccess, Card, IconButton, Input, NumberInput, Row, Screen, Select, Txt, toNumber } from '@/components/ui';
import { useGodowns } from '@/hooks/useMasters';
import { isOffline } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';

interface Line { key: number; item_id: string; batch_id: string; godown_id: string; quantity: string; rate: string; narration: string; failed?: string }

let nextKey = 1;
const emptyLine = (godown_id = ''): Line => ({ key: nextKey++, item_id: '', batch_id: '', godown_id, quantity: '', rate: '', narration: '' });
const problem = (l: Line) => (!l.item_id ? 'Choose an item' : !l.godown_id ? 'Choose a godown'
  : !(toNumber(l.quantity) > 0) ? 'Enter a quantity above 0' : !l.rate.trim() ? 'Enter a rate, or 0' : null);

export default function OpeningStock() {
  const colors = useColors();
  const [lines, setLines] = useState<Line[]>(() => [emptyLine()]);
  const [tried, setTried] = useState(false);
  const { data: godowns = [] } = useGodowns();
  const refresh = useRefreshMasters();
  const change = (key: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch, failed: undefined } : l)));

  const save = useMutation({
    mutationFn: async () => {
      let left = lines;
      // One request per line. Saved lines leave the list at once, so trying again cannot repeat them.
      for (const line of lines) {
        try {
          await stockLedgerApi.createOpening({
            item_id: line.item_id, godown_id: line.godown_id, ...(line.batch_id ? { batch_id: line.batch_id } : {}),
            quantity: toNumber(line.quantity), rate: toNumber(line.rate), ...(line.narration.trim() ? { narration: line.narration.trim() } : {}),
          });
          left = left.filter((l) => l.key !== line.key);
          setLines(left);
        } catch (e) {
          left = left.map((l) => (l.key === line.key ? { ...l, failed: stockError(e) } : l));
          setLines(left);
          if (isOffline(e)) break;
        }
      }
      const saved = lines.length - left.length;
      if (saved) { toast.success(`${saved} opening stock ${saved === 1 ? 'entry' : 'entries'} saved`); refresh(); }
      if (!left.length) { setLines([emptyLine()]); setTried(false); }
    },
  });
  const submit = () => {
    setTried(true);
    if (!lines.some(problem)) save.mutate();
  };

  return (
    <Screen title="Opening stock" footer={<CanAccess permission="inventory.create"><Button title="Save opening stock" loading={save.isPending} onPress={submit} /></CanAccess>}>
      <CanAccess permission="inventory.create">
        {lines.map((l, i) => {
          const message = l.failed ?? (tried ? problem(l) : null);
          return (
            <Card key={l.key}>
              <Row>
                <Txt bold>Entry {i + 1}</Txt>
                {lines.length > 1 ? <IconButton icon="trash-2" label={`Remove entry ${i + 1}`} disabled={save.isPending} onPress={() => setLines(lines.filter((x) => x.key !== l.key))} /> : null}
              </Row>
              {message ? <Txt size={13} color={colors.danger} style={{ marginBottom: 8 }}>{message}</Txt> : null}
              <ItemAndBatch itemId={l.item_id} batchId={l.batch_id} onChange={(v) => change(l.key, v)} />
              <Select label="Godown" required value={l.godown_id} onChange={(godown_id) => change(l.key, { godown_id })} options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
              <Row style={{ alignItems: 'flex-start' }}>
                <NumberInput label="Quantity" required value={l.quantity} onChangeText={(quantity) => change(l.key, { quantity })} containerStyle={{ flex: 1 }} />
                <NumberInput label="Rate (₹)" required value={l.rate} onChangeText={(rate) => change(l.key, { rate })} containerStyle={{ flex: 1 }} />
              </Row>
              <Input label="Narration" value={l.narration} onChangeText={(narration) => change(l.key, { narration })} maxLength={500} />
            </Card>
          );
        })}
        <Button title="Add another" icon="plus" variant="secondary" disabled={save.isPending} onPress={() => setLines([...lines, emptyLine(lines[lines.length - 1]?.godown_id)])} />
      </CanAccess>
    </Screen>
  );
}
