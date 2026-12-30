import { useState } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { reportsApi, type AuditTrailEntry } from '@/api/accounting';
import { RangeBar, useReportRange } from '@/components/accounting/Report';
import { Badge, Card, KeyValue, ListScreen, Message, Row, Screen, Select, Sheet, Txt, type Tone } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useColors } from '@/hooks/useColors';
import { formatDate, formatTime } from '@/lib/utils';
import { useT } from '@/hooks/useT';
import { currentLanguage, tr } from '@/i18n';

type Entry = Omit<AuditTrailEntry, 'id'> & { id: string };
const TONE: Record<string, Tone> = { created: 'success', updated: 'primary', deleted: 'danger' };

/** "sales_invoice" as Sales Invoice, in the app's language if it is known */
const words = (key: string | null) => tr((key ?? '—').split('_').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' '));
const text = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
// PHP sends an empty object as []
const values = (v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {});

const fetchEntries = async (params: Record<string, string>) => {
  const res = await reportsApi.auditTrail(params);
  // ListScreen reads the page numbers from `meta`
  return { ...res, data: { ...res.data, data: res.data.data.map((e) => ({ ...e, id: String(e.id) })) } } as never;
};

export default function AuditTrail() {
  const tr = useT();
  const colors = useColors();
  const allowed = usePermissions().hasPermission('audit.view');
  const range = useReportRange();
  const [filter, setFilter] = useState({ causer_id: '', subject_type: '', event: '' });
  const [open, setOpen] = useState<Entry | null>(null);
  const { data: options } = useQuery({ queryKey: ['audit-trail', 'filters'], enabled: allowed, queryFn: async () => (await reportsApi.auditTrailFilters()).data });
  if (!allowed) return <Screen title={tr('Audit trail')}><Message title={tr('You do not have access to the audit trail')} /></Screen>;

  const set = (patch: Partial<typeof filter>) => setFilter((f) => ({ ...f, ...patch }));
  const params = { ...range.params, ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)) };
  const chosen = [options?.users.find((u) => u.id === filter.causer_id)?.name, filter.subject_type && words(filter.subject_type), filter.event && words(filter.event)].filter(Boolean);

  return (
    <>
      <ListScreen<Entry> title={tr('Audit trail')} queryKey="audit-trail" fetch={fetchEntries} params={params} searchPlaceholder={tr('Search description or values')} emptyText={tr('No audit entries match your filters')}
        header={(
          <>
            <RangeBar range={range} filters={(
              <>
                <Select label={tr('User')} value={filter.causer_id} allowClear placeholder={tr('All users')} onChange={(causer_id) => set({ causer_id })}
                  options={(options?.users ?? []).map((u) => ({ value: u.id, label: u.name, subtitle: u.email }))} />
                <Select label={tr('Module')} value={filter.subject_type} allowClear placeholder={tr('All modules')} onChange={(subject_type) => set({ subject_type })}
                  options={(options?.subject_types ?? []).map((t) => ({ value: t.key, label: tr(t.label) }))} />
                <Select label={tr('Action')} value={filter.event} allowClear placeholder={tr('All actions')} onChange={(event) => set({ event })}
                  options={(options?.events ?? ['created', 'updated', 'deleted']).map((e) => ({ value: e, label: words(e) }))} />
              </>
            )} />
            {chosen.length ? <Txt size={13} bold color={colors.primary} style={{ marginBottom: 8 }}>{chosen.join(' · ')}</Txt> : null}
          </>
        )}
        renderItem={(e) => (
          <Card onPress={() => setOpen(e)}>
            <Row><Txt bold style={{ flex: 1 }}>{e.subject_label ?? e.subject_id ?? '—'}</Txt><Badge label={words(e.event)} tone={TONE[e.event ?? '']} /></Row>
            <Txt size={13}>{words(e.subject_type)}{currentLanguage() === 'en' ? ` · ${e.description}` : ''}</Txt>
            <Txt muted size={13}>{e.causer?.name ?? tr('System')} · {formatDate(e.created_at)}, {formatTime(e.created_at)}</Txt>
          </Card>
        )} />
      {open ? <Changes entry={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function Changes({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const tr = useT();
  const colors = useColors();
  const after = values(entry.properties?.attributes);
  const before = values(entry.properties?.old);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return (
    <Sheet visible title={entry.subject_label ?? words(entry.subject_type)} onClose={onClose}>
      <Card>
        <KeyValue label={tr('Action')} value={`${words(entry.subject_type)} ${currentLanguage() === 'en' ? entry.event ?? '' : words(entry.event)}`} />
        <KeyValue label={tr('User')} value={entry.causer?.name ?? tr('System')} />
        <KeyValue label={tr('Time')} value={`${formatDate(entry.created_at)}, ${formatTime(entry.created_at)}`} />
      </Card>
      {keys.length ? null : <Message title={tr('No values were recorded')} />}
      {keys.map((k) => (
        <View key={k} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Txt bold size={13}>{words(k)}</Txt>
          {entry.event !== 'created' && k in before ? <Txt size={13} color={entry.event === 'updated' && text(before[k]) !== text(after[k]) ? colors.danger : undefined}>{tr('Before: {value}', { value: text(before[k]) })}</Txt> : null}
          {entry.event !== 'deleted' && k in after ? <Txt size={13} color={entry.event === 'updated' && text(before[k]) !== text(after[k]) ? colors.success : undefined}>{tr('After: {value}', { value: text(after[k]) })}</Txt> : null}
        </View>
      ))}
    </Sheet>
  );
}
