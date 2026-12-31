import type { Batch } from '@/types';
import { batchWarning } from '@/lib/batches';
import { formatDate } from '@/lib/utils';
import { tr } from '@/i18n';

interface BatchSelectProps {
  line: { itemId: string; name: string; batchId?: string | null };
  batches: Batch[];
  /** Unit the batch's stock is counted in */
  unit?: string;
  saleDate: string;
  onChange: (batchId: string) => void;
}

/** Batch of a sales line, with a warning when none is chosen or it has expired. */
export function BatchSelect({ line, batches, unit, saleDate, onChange }: BatchSelectProps) {
  const warning = batchWarning(line, batches, saleDate);
  return (
    <div>
      <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
        {tr('Batch:')}
        <select
          value={line.batchId ?? ''}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${line.name}: ${tr('Select batch')}`}
          className="min-w-0 flex-1 max-w-md rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900 focus:border-primary-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        >
          <option value="">{batches.length ? tr('Select batch') : tr('No batches yet')}</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {[
                b.batch_number,
                b.expiry_date ? tr('Exp: {expiry_date}', { expiry_date: formatDate(b.expiry_date) }) : tr('No expiry'),
                `${Number(b.current_stock ?? 0)} ${unit ?? ''}`.trim(),
              ].join(' · ')}
            </option>
          ))}
        </select>
      </label>
      {warning && <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">{warning}</p>}
    </div>
  );
}
