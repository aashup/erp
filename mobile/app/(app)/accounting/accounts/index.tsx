import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { accountingGroupsApi } from '@/api/accounting';
import { GroupSheet } from '@/components/accounting/GroupSheet';
import { buildTree, flatten, groupIds, TYPES, type FlatNode, type TreeNode, type TreeRow } from '@/components/accounting/logic';
import { useAllGroups } from '@/components/accounting/queries';
import { ExpandButtons, ReportList, SectionTitle, TreeItem, useExpanded } from '@/components/accounting/Report';
import { Badge, Button, CanAccess, confirm, IconButton, Input, Message, Row, Select, Toggle, Txt } from '@/components/ui';
import api from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { AccountingGroup, Ledger } from '@/types';
import { useT } from '@/hooks/useT';

interface AccountRow extends TreeRow { type: AccountingGroup['type']; group?: AccountingGroup; ledger?: Ledger }

function toRows(groups: AccountingGroup[]): AccountRow[] {
  return groups.flatMap((g) => [
    { account_id: g.id, name: g.name, parent_id: g.parent_id, is_group: true, type: g.type, group: g },
    ...(g.ledgers ?? []).map((l) => ({ account_id: l.id, name: l.name, parent_id: g.id, is_group: false, type: g.type, ledger: l })),
  ]);
}

/** Keep matches with the groups above them. A matching group keeps everything under it. */
function filterTree(nodes: TreeNode<AccountRow>[], keep: (row: AccountRow) => boolean, whole: boolean): TreeNode<AccountRow>[] {
  return nodes.flatMap((n) => {
    if (keep(n.row)) return whole ? [n] : [{ ...n, children: filterTree(n.children, keep, whole) }];
    const children = filterTree(n.children, keep, whole);
    // Leaving ledgers of an inactive group would show the group, so only a group below can keep it
    return children.some((c) => whole || c.row.is_group) ? [{ ...n, children }] : [];
  });
}

type Item = { section: string; count: number } | FlatNode<AccountRow>;

export default function ChartOfAccounts() {
  const tr = useT();
  const colors = useColors();
  const queryClient = useQueryClient();
  const query = useAllGroups();
  const groups = query.data;
  const { expanded, setExpanded, toggle } = useExpanded();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [hideInactive, setHideInactive] = useState(false);
  const [editing, setEditing] = useState<AccountingGroup | 'new' | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => accountingGroupsApi.delete(id),
    onSuccess: () => { queryClient.invalidateQueries(); toast.success(tr('Group deleted')); },
  });
  const loadDefaults = useMutation({
    mutationFn: () => api.post('/accounting-groups/load-defaults', {}),
    onSuccess: () => { queryClient.invalidateQueries(); toast.success(tr('Default groups loaded')); },
  });

  const text = search.trim().toLowerCase();
  const sections = useMemo(() => {
    const rows = toRows(groups ?? []);
    return TYPES.filter((t) => !type || t.type === type).map((t) => {
      let nodes = buildTree(rows.filter((r) => r.type === t.type), () => []);
      if (hideInactive) nodes = filterTree(nodes, (r) => !r.group || r.group.is_active, false);
      if (text) nodes = filterTree(nodes, (r) => `${r.name} ${r.group?.code ?? r.ledger?.alias ?? ''}`.toLowerCase().includes(text), true);
      return { section: tr(t.label), nodes };
    }).filter((s) => s.nodes.length);
  }, [groups, type, hideInactive, text]);

  const items: Item[] = sections.flatMap((s) => [
    { section: s.section, count: flatten(s.nodes, false).filter((f) => !f.node.row.is_group).length },
    ...flatten(s.nodes, false, text ? undefined : expanded), // a search opens everything it finds
  ]);

  return (
    <>
      <ReportList title={tr('Chart of accounts')} query={query} rows={items} keyOf={(i) => ('section' in i ? i.section : i.node.row.account_id)}
        bar={(
          <>
            <Input value={search} onChangeText={setSearch} placeholder={tr('Search name or code')} accessibilityLabel={tr('Search')} autoCorrect={false} autoCapitalize="none" />
            <Select value={type} onChange={setType} allowClear placeholder={tr('All types')} options={TYPES.map((t) => ({ value: t.type, label: tr(t.label) }))} />
            <Toggle label={tr('Hide inactive groups')} value={hideInactive} onChange={setHideInactive} />
            <CanAccess permission="accounting.create"><Button title={tr('New group')} icon="plus" style={{ marginVertical: 8 }} onPress={() => setEditing('new')} /></CanAccess>
          </>
        )}
        header={groups?.length ? (
          <>
            <Txt muted size={13} style={{ marginBottom: 8 }}>{tr('{count} groups, {ledgers} ledgers', { count: groups.length, ledgers: groups.reduce((n, g) => n + (g.ledgers?.length ?? 0), 0) })}</Txt>
            {text ? null : <ExpandButtons onExpand={() => setExpanded(new Set(sections.flatMap((s) => groupIds(s.nodes))))} onCollapse={() => setExpanded(new Set())} />}
          </>
        ) : null}
        empty={groups?.length ? <Message title={tr('Nothing found')} /> : (
          <View>
            <Message title={tr('No accounts yet')} detail={tr('Load the default Tally groups, or add your own.')} />
            <CanAccess permission="accounting.create">
              <Button title={tr('Load default groups')} variant="secondary" loading={loadDefaults.isPending} onPress={() => loadDefaults.mutate()} />
            </CanAccess>
          </View>
        )}
        renderRow={(item) => {
          if ('section' in item) return <SectionTitle title={item.section} amounts={[tr('{count} ledgers', { count: item.count })]} />;
          const { group, ledger, account_id: id } = item.node.row;
          return (
            <TreeItem item={item} expanded={!!text || expanded.has(id)} onPress={() => (ledger ? router.push(`/accounting/ledgers/${id}`) : toggle(id))}
              amounts={group ? [group.balance_type === 'cr' ? tr('Credit') : tr('Debit')] : undefined}
              badges={(group ?? ledger)?.is_system || group?.is_active === false ? (
                <Row style={{ justifyContent: 'flex-start' }}>
                  {(group ?? ledger)?.is_system ? <Badge label={tr('System')} /> : null}
                  {group?.is_active === false ? <Badge label={tr('Inactive')} tone="warning" /> : null}
                </Row>
              ) : null}
              actions={group ? (
                <>
                  <CanAccess permission="accounting.edit"><IconButton icon="edit-2" label={tr('Edit {name}', { name: group.name })} onPress={() => setEditing(group)} /></CanAccess>
                  {group.is_system ? null : (
                    <CanAccess permission="accounting.delete">
                      <IconButton icon="trash-2" label={tr('Delete {name}', { name: group.name })} color={colors.danger} disabled={remove.isPending}
                        onPress={() => confirm(tr('Delete {name}?', { name: group.name }), tr('Move its ledgers to another group first. Ledgers left in it lose their group in reports.'), tr('Delete'), () => remove.mutate(group.id))} />
                    </CanAccess>
                  )}
                </>
              ) : null} />
          );
        }} />
      {editing ? <GroupSheet group={editing === 'new' ? null : editing} groups={groups ?? []} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
