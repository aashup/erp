import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useSync } from '@/hooks/useSync';
import { db } from '@/lib/db';
import {
  discardDocument, discardRecord, retryDocument, retryRecord, unsentRecords, waitingDocuments, type WaitingDocument,
} from '@/lib/sync';
import { formatCurrency, formatDate, formatTime } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { tr } from '@/i18n';

const KIND_LABELS: Record<WaitingDocument['kind'], string> = {
  pos: tr('POS bill'),
  sales: tr('Sales invoice'),
  purchase: tr('Purchase invoice'),
  receipt: tr('Payment or receipt'),
};

async function loadUnsent() {
  const [documents, records] = await Promise.all([waitingDocuments(), unsentRecords()]);
  const rows = await Promise.all(documents.map(async (doc) => {
    const saved = await db.table(doc.kind === 'receipt' ? 'paymentReceipts' : doc.kind === 'purchase' ? 'purchaseInvoices' : 'salesInvoices').get(doc.id);
    const partyId = (doc.payload as { party_id?: string | null }).party_id;
    return {
      doc,
      party: partyId ? (await db.parties.get(partyId))?.name : undefined,
      amount: Number(saved?.grand_total ?? saved?.amount ?? 0),
    };
  }));
  return { rows, records };
}

/** What was saved on this computer and is not on the server yet, with the server's reason if it refused. */
export default function Unsent() {
  usePageTitle(tr('Unsent documents'));
  const { isOnline, isSyncing, doSync } = useSync();
  const data = useLiveQuery(loadUnsent);

  const retry = async (change: PromiseLike<unknown>) => { await change; await doSync(); };
  const discard = async (change: () => Promise<void>) => {
    if (!confirm(tr('Delete this from this computer? It is not on the server, so it cannot be recovered.'))) return;
    await change();
  };

  const rows = data?.rows ?? [];
  const records = data?.records ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{tr('Unsent documents')}</h1>
        <Button onClick={doSync} disabled={!isOnline} loading={isSyncing}>
          <RefreshCw className="mr-2 h-4 w-4" /> {tr('Send now')}
        </Button>
      </div>
      <Card>
        <CardContent className="divide-y divide-gray-100 dark:divide-gray-700">
          {data && rows.length + records.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">{tr('Everything is on the server.')}</p>
          )}
          {rows.map(({ doc, party, amount }) => (
            <Row
              key={doc.id}
              title={KIND_LABELS[doc.kind]}
              detail={[party, formatCurrency(amount), `${formatDate(doc.created_at)} ${formatTime(doc.created_at)}`].filter(Boolean).join(' · ')}
              refused={!!doc.error}
              error={doc.error}
              onRetry={isOnline ? () => retry(retryDocument(doc)) : undefined}
              onDiscard={() => discard(() => discardDocument(doc))}
            />
          ))}
          {records.map((r) => (
            <Row
              key={r.id}
              title={r.name}
              detail={r.error || r.waiting ? '' : tr('Also changed on the server')}
              refused={!r.waiting}
              error={r.error}
              onRetry={isOnline ? () => retry(retryRecord(r)) : undefined}
              onDiscard={r.waiting ? undefined : () => discard(() => discardRecord(r))}
            />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ title, detail, refused, error, onRetry, onDiscard }: {
  title: string; detail: string; refused: boolean; error?: string; onRetry?: () => void; onDiscard?: () => void;
}) {
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-gray-100">
          {title}
          <Badge variant={refused ? 'danger' : 'warning'}>{refused ? tr('Not accepted') : tr('Waiting')}</Badge>
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{detail}</p>
        {error && <p className="mt-1 whitespace-pre-line text-xs text-red-600 dark:text-red-400">{error}</p>}
      </div>
      {refused && onRetry && (
        <Button variant="secondary" onClick={onRetry}><RotateCcw className="mr-2 h-4 w-4" /> {tr('Try again')}</Button>
      )}
      {onDiscard && <button onClick={onDiscard} title={tr('Delete')} className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700">
        <Trash2 className="h-4 w-4 text-red-500" />
      </button>}
    </div>
  );
}
