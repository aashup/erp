import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { File } from 'expo-file-system';
import { companySettingsApi } from '@/api/settings';
import { tallyImportApi, type ImportResult, type TallyGroupPreview } from '@/api/tallyImport';
import { ErrorText, useSave } from '@/components/settings/form';
import { readTallyXml } from '@/components/settings/tallyFile';
import { Button, Card, DateField, FieldShell, Input, KeyValue, Message, Screen, Segmented, Txt, confirm, toNumber } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import api from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, todayLocalDate } from '@/lib/utils';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

type What = 'groups' | 'ledgers' | 'stock-items' | 'vouchers';
type Method = 'xml' | 'odbc' | 'file';
const NOUN: Record<What, string> = { groups: msg('groups'), ledgers: msg('ledgers'), 'stock-items': msg('stock items'), vouchers: msg('vouchers') };
const IMPORT_TIMEOUT = 10 * 60_000; // a full company takes minutes, far more than the usual limit

export default function TallyImport() {
  const tr = useT();
  const { hasPermission } = usePermissions();
  const [what, setWhat] = useState<What>('ledgers');
  const [method, setMethod] = useState<Method>('xml');
  if (!hasPermission('accounting.create')) return <Screen title={tr('Import from Tally')}><Message title={tr('You do not have permission to import from Tally')} /></Screen>;
  const parts: { value: What; label: string }[] = [
    { value: 'ledgers', label: tr('Ledgers') }, ...(hasPermission('inventory.create') ? [{ value: 'stock-items' as const, label: tr('Items') }] : []),
    { value: 'vouchers', label: tr('Vouchers') }, { value: 'groups', label: tr('Groups') },
  ];
  return (
    <Screen title={tr('Import from Tally')}>
      <Connection />
      <FieldShell label={tr('What to import')}><Segmented value={what} onChange={setWhat} options={parts} /></FieldShell>
      {what === 'groups' ? <Groups /> : <>
        <FieldShell label={tr('How')}><Segmented value={method} onChange={setMethod} options={[{ value: 'xml', label: tr('Tally server') }, { value: 'odbc', label: tr('ODBC') }, { value: 'file', label: tr('XML file') }]} /></FieldShell>
        <Importer key={`${what}-${method}`} what={what} method={method} />
      </>}
    </Screen>
  );
}

function Connection() {
  const tr = useT();
  const colors = useColors();
  const canSave = usePermissions().hasPermission('branch.edit');
  const settings = useQuery({ queryKey: ['company-settings'], queryFn: async () => (await companySettingsApi.get()).data.data });
  const [typed, setTyped] = useState<string | null>(null);
  const saved = (settings.data?.tally_server_url as string) ?? '';
  const url = typed ?? saved;
  const save = useSave(() => companySettingsApi.update({ tally_server_url: url.trim() }), { keys: ['company-settings'], message: tr('Tally address saved'), onDone: () => setTyped(null) });
  const test = useMutation({ mutationFn: async (odbc: boolean) => (await (odbc ? tallyImportApi.testOdbcConnection() : tallyImportApi.testConnection())).data });
  return (
    <Card title={tr('Tally server')}>
      <Input label={tr('Address')} value={url} onChangeText={setTyped} editable={canSave} placeholder="http://192.168.1.10:9000" keyboardType="url" autoCapitalize="none" autoCorrect={false} />
      <Txt muted size={13} style={{ marginBottom: 10 }}>{tr('The ERP server connects to this address, not the phone. If it cannot reach Tally, use an XML file.')}</Txt>
      <ErrorText error={save.error ?? test.error ?? settings.error} />
      {canSave && url.trim() !== saved ? <Button small title={tr('Save address')} style={{ marginBottom: 8 }} loading={save.isPending} disabled={!/^https?:\/\/\S+$/.test(url.trim())} onPress={() => save.mutate()} /> : null}
      <Button small variant="secondary" title={tr('Test Tally server')} style={{ marginBottom: 8 }} loading={test.isPending && !test.variables} disabled={test.isPending} onPress={() => test.mutate(false)} />
      <Button small variant="secondary" title={tr('Test ODBC')} loading={test.isPending && !!test.variables} disabled={test.isPending} onPress={() => test.mutate(true)} />
      {test.data ? <Txt style={{ marginTop: 8 }} color={test.data.connected ? colors.success : colors.danger}>{test.data.message}{test.data.company ? ` (${test.data.company})` : ''}</Txt> : null}
    </Card>
  );
}

function Importer({ what, method }: { what: Exclude<What, 'groups'>; method: Method }) {
  const tr = useT();
  const today = todayLocalDate();
  const [y, m] = today.split('-').map(Number);
  const [from, setFrom] = useState(`${m >= 4 ? y : y - 1}-04-01`);
  const [to, setTo] = useState(today);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const noun = tr(NOUN[what]);
  const live = method !== 'file';

  const pick = useMutation({
    mutationFn: async () => {
      let picked;
      try { picked = await File.pickFileAsync(); } catch (e) {
        if (/cancel/i.test(String(e))) return null;
        throw e;
      }
      const chosen = Array.isArray(picked) ? picked[0] : picked;
      return { name: chosen.name, text: readTallyXml(await chosen.bytes()) };
    },
    onSuccess: (f) => { if (f) setFile(f); },
  });
  const preview = useMutation({
    mutationFn: async (): Promise<{ count: number; rows: { name: string; detail: string }[] }> => {
      const params = { connection_method: method };
      if (what === 'ledgers') {
        const { data, count } = (await api.get<Awaited<ReturnType<typeof tallyImportApi.fetchLedgers>>['data']>('/tally/fetch-ledgers', { params, timeout: 60_000, noCache: true })).data;
        return { count, rows: data.slice(0, 100).map((l) => ({ name: l.name, detail: [l.parent, l.party_type, l.gstin, l.opening_balance ? `${formatCurrency(Math.abs(toNumber(l.opening_balance)))} ${l.balance_type}` : ''].filter(Boolean).join(' · ') })) };
      }
      const { data, count } = (await api.get<Awaited<ReturnType<typeof tallyImportApi.fetchStockItems>>['data']>('/tally/fetch-stock-items', { params, timeout: 60_000, noCache: true })).data;
      return { count, rows: data.slice(0, 100).map((i) => ({ name: i.name, detail: [i.parent, i.unit, i.hsn_code && tr('HSN {hsn_code}', { hsn_code: i.hsn_code }), tr('GST {igst}%', { igst: toNumber(i.igst) })].filter(Boolean).join(' · ') })) };
    },
  });
  const run = useSave(async () => (await api.post<ImportResult>(`/tally/import-${what}`, live
    ? { mode: 'live', connection_method: method, ...(what === 'vouchers' && { date_from: from, date_to: to }) }
    : { mode: 'file', xml_content: file!.text }, { timeout: IMPORT_TIMEOUT })).data,
  { keys: ['ledgers', 'accounting-groups', 'parties', 'items', 'vouchers', 'dashboard'], sync: true });
  const ready = live ? what !== 'vouchers' || (from && to && from <= to) : !!file;

  return (
    <>
      {what === 'vouchers' ? <Txt muted style={{ marginBottom: 12 }}>{tr('Import ledgers first: a voucher that names an unknown ledger fails. Import each voucher only once, because importing it again adds it again. All vouchers go into the current financial year, whatever their date.')}</Txt> : null}
      {live && what === 'vouchers' ? <><DateField label={tr('From')} required value={from} onChange={setFrom} /><DateField label={tr('To')} required value={to} onChange={setTo} error={from > to ? tr('This is before the first date') : undefined} /></> : null}
      {!live ? <Button variant="secondary" icon="file" title={file ? file.name : tr('Choose an XML file')} style={{ marginBottom: 12 }} loading={pick.isPending} onPress={() => pick.mutate()} /> : null}
      <ErrorText error={pick.error} />
      {live && what !== 'vouchers' ? <Button variant="secondary" title={tr('Preview {noun}', { noun })} style={{ marginBottom: 12 }} loading={preview.isPending} onPress={() => preview.mutate()} /> : null}
      <ErrorText error={preview.error} />
      {preview.data ? (
        <Card title={tr('{count} {noun} in Tally', { count: preview.data.count, noun })}>
          {preview.data.rows.map((r, i) => <Txt key={i} size={14} style={{ paddingVertical: 4 }}>{r.name}{r.detail ? <Txt muted size={13}>{`\n${r.detail}`}</Txt> : null}</Txt>)}
          {preview.data.count > 100 ? <Txt muted size={13}>{tr('Only the first 100 are shown.')}</Txt> : null}
        </Card>
      ) : null}
      <Button title={tr('Import {noun}', { noun })} loading={run.isPending} disabled={!ready} style={{ marginBottom: 12 }}
        onPress={() => confirm(tr('Import {noun}?', { noun }), tr('Copies {noun} from {name} into this company. {what} This can take several minutes; keep the app open.', { noun, name: live ? 'Tally' : file?.name, what: what === 'vouchers' ? tr('Vouchers imported before are added AGAIN, which doubles their amounts.') : tr('Ones that already exist are skipped.') }), tr('Import'), () => run.mutate())} />
      <ErrorText error={run.error} />
      {run.data ? <Result result={run.data} /> : null}
    </>
  );
}

function Result({ result: r }: { result: ImportResult }) {
  const tr = useT();
  const colors = useColors();
  return (
    <Card title={tr('Import finished')}>
      <KeyValue label={tr('Added')} value={r.created} /><KeyValue label={tr('Skipped (already there)')} value={r.skipped} /><KeyValue label={tr('Failed')} value={r.failed} />
      {r.errors?.slice(0, 100).map((e, i) => <Txt key={i} size={13} color={colors.danger} style={{ marginTop: 6 }}>{e.name || e.entity}: {e.reason}</Txt>)}
      {r.created_names?.length ? <Txt muted size={13} style={{ marginTop: 6 }}>{r.created_names.slice(0, 100).join(', ')}{r.created_names.length > 100 ? tr(' and {more} more', { more: r.created_names.length - 100 }) : ''}</Txt> : null}
    </Card>
  );
}

/** Tally's group tree, to look at only: the API has no import for groups. */
function Groups() {
  const tr = useT();
  const load = useMutation({ mutationFn: async () => (await tallyImportApi.fetchGroups()).data });
  const tree = (groups: TallyGroupPreview[], depth = 0) => groups.flatMap((g): React.ReactNode[] => [
    <Txt key={`${depth}-${g.name}`} size={14} bold={!depth} style={{ paddingVertical: 3, paddingLeft: depth * 16 }}>{g.name}</Txt>, ...tree(g.children ?? [], depth + 1),
  ]);
  return (
    <>
      <Txt muted style={{ marginBottom: 12 }}>{tr('Groups are not imported. A ledger is imported only if a group with its Tally parent\'s name exists here.')}</Txt>
      <Button variant="secondary" title={tr('Show Tally\'s groups')} style={{ marginBottom: 12 }} loading={load.isPending} onPress={() => load.mutate()} />
      <ErrorText error={load.error} />
      {load.data ? <Card title={tr('{count} groups in Tally', { count: load.data.count })}>{tree(load.data.data)}</Card> : null}
    </>
  );
}
