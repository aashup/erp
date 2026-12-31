import { useEffect, useRef, useState } from 'react';
import { Loading, confirm } from '@/components/ui';
import { useBatches, useItems } from '@/hooks/useMasters';
import { useT } from '@/hooks/useT';
import { findBatch, matchScan, parseScan, type Scan } from '@/lib/scan';
import { toast } from '@/lib/toast';
import { formatDate, todayLocalDate } from '@/lib/utils';
import type { Batch, Item } from '@/types';
import { CodeScanner } from './CodeScanner';
import { UnknownCode } from './UnknownCode';

export interface Found { item: Item; unit: string | null; batch?: Batch; scan: Scan }

/**
 * Finds items by the codes on their packs, or by the printed name. Works from the phone's copy, so also offline.
 * `onFound` returns what to tell the user. `once` closes after the first item.
 */
export function ItemScanner({ title, onFound, onClose, once, selling, batches: useBatch = true }: {
  title?: string; onFound: (found: Found) => string | void; onClose: () => void; once?: boolean;
  /** Ask before adding a pack that has expired. */
  selling?: boolean;
  /** Set false where the batch does not matter. */
  batches?: boolean;
}) {
  const tr = useT();
  const { data: items = [], isPending } = useItems();
  const { data: batches = [] } = useBatches();
  const [unknown, setUnknown] = useState<Scan | null>(null);
  const [message, setMessage] = useState('');
  // Scanning goes on behind the question below, so the answer must reach the page as it is by then
  const latest = useRef(onFound);
  useEffect(() => { latest.current = onFound; });

  const found = (item: Item, unit: string | null, scan: Scan) => {
    const batch = useBatch && item.is_batch_tracked ? findBatch(batches, item.id, scan.batch) : undefined;
    const expiry = useBatch ? scan.expiry ?? batch?.expiry_date?.slice(0, 10) : undefined;
    const expired = expiry && expiry < todayLocalDate() ? tr('Expired on {date}', { date: formatDate(`${expiry}T00:00:00`) }) : '';
    const deliver = () => {
      const notes = [expired, useBatch && item.is_batch_tracked && scan.batch && !batch ? tr('Batch {batch} is not saved for this item yet', { batch: scan.batch }) : ''].filter(Boolean);
      const answer = latest.current({ item, unit, batch, scan });
      if (!once) return setMessage([answer, ...notes].filter(Boolean).join('. '));
      if (notes.length) toast.info(notes.join('. '));
      onClose();
    };
    if (!selling || !expired) return deliver();
    confirm(expired, tr('{name} should not be sold.', { name: item.name }), tr('Add anyway'), deliver);
    setMessage(`${item.name}: ${expired}`);
  };

  const scanned = (text: string) => {
    const scan = parseScan(text);
    const match = matchScan(items, scan);
    if (match) return found(match.item, match.unit, scan);
    setMessage('');
    setUnknown(scan);
  };

  return (
    <CodeScanner title={title ?? tr('Scan items')} message={message} onMessage={setMessage} onCode={scanned} onClose={onClose}
      onText={(lines) => setUnknown({ raw: '', code: null, names: lines, batch: null, made: null, expiry: null })}>
      {isPending ? <Loading /> : unknown ? (
        <UnknownCode scan={unknown} items={items} onCancel={() => setUnknown(null)} onPick={(item, unit) => { setUnknown(null); found(item, unit, unknown); }} />
      ) : null}
    </CodeScanner>
  );
}
