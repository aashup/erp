import { useQueries } from '@tanstack/react-query';
import { batchesApi } from '@/api/inventory';
import { batchWarning, type BatchLine } from '@/lib/batches';

/** Batches for the batch-tracked lines of a sale, and what to ask about before saving it. */
export function useBatches(lines: BatchLine[], saleDate: string) {
  const itemIds = [...new Set(lines.map((l) => l.itemId))];
  const results = useQueries({
    queries: itemIds.map((id) => ({
      queryKey: ['item-batches', id],
      queryFn: () => batchesApi.list(id).then((res) => res.data.data),
      staleTime: 0, // stock changes with every sale
    })),
  });
  const batchesOf = (itemId: string) => results[itemIds.indexOf(itemId)]?.data ?? [];
  const warnings = [...new Set(lines.flatMap((l) => batchWarning(l, batchesOf(l.itemId), saleDate) ?? []))];
  return { batchesOf, warnings };
}
