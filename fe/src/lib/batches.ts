import type { Batch } from '@/types';
import { formatDate } from './utils';
import { tr } from '@/i18n';

/** A line of a sale whose item is tracked by batch. */
export interface BatchLine { itemId: string; name: string; batchId?: string | null }

/** What to ask about before selling this line: an expired batch or none chosen. `saleDate` is YYYY-MM-DD. */
export function batchWarning(line: BatchLine, batches: Batch[], saleDate: string): string | null {
  if (!line.batchId) return tr('{name}: no batch chosen.', { name: line.name });
  const batch = batches.find((b) => b.id === line.batchId);
  if (!batch?.expiry_date || batch.expiry_date.slice(0, 10) >= saleDate) return null; // good until the end of its last day
  return tr('{name}: batch {batch} expired on {date}.', { name: line.name, batch: batch.batch_number, date: formatDate(batch.expiry_date) });
}
