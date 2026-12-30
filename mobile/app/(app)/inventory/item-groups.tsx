import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { itemGroupsApi } from '@/api/inventory';
import { AddButton } from '@/components/inventory/AddButton';
import { buildGroupTree, matches, type GroupNode } from '@/components/inventory/groupTree';
import { ItemGroupFormSheet } from '@/components/inventory/ItemGroupFormSheet';
import { useRefreshMasters } from '@/components/inventory/masters';
import { Badge, Button, CanAccess, Card, IconButton, Input, Message, Row, Screen, Txt, confirm } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import type { ItemGroup } from '@/types';
import { useT } from '@/hooks/useT';

export default function ItemGroups() {
  const tr = useT();
  const colors = useColors();
  const refresh = useRefreshMasters();
  const { data: groups, isPending, error, refetch, isRefetching } = useQuery({
    queryKey: ['item-groups', 'all'], queryFn: async () => (await itemGroupsApi.list({ per_page: '1000' })).data.data,
  });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<ItemGroup | 'new' | null>(null);
  const tree = useMemo(() => buildGroupTree(groups ?? []), [groups]);
  const parents = useMemo(() => new Set((groups ?? []).map((g) => g.parent_id).filter((id): id is string => !!id)), [groups]);
  const remove = useMutation({
    mutationFn: (id: string) => itemGroupsApi.delete(id),
    onSuccess: () => { toast.success(tr('Item group deleted')); refresh(); },
  });
  const term = search.trim().toLowerCase();
  const toggle = (id: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const renderNode = (node: GroupNode, depth: number) => {
    if (term && !matches(node, term)) return null;
    const { group, children } = node;
    const isOpen = !!term || open.has(group.id);
    return (
      <View key={group.id}>
        <Row style={{ minHeight: 48, paddingLeft: depth * 20, borderTopWidth: 1, borderTopColor: colors.border, gap: 0 }}>
          <Pressable accessibilityRole="button" accessibilityState={children.length ? { expanded: isOpen } : undefined} disabled={!children.length} onPress={() => toggle(group.id)}
            style={{ flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Feather name={!children.length ? 'folder' : isOpen ? 'chevron-down' : 'chevron-right'} size={18} color={colors.muted} />
            <Txt bold={!!children.length} style={{ flexShrink: 1 }}>{group.name}</Txt>
            {group.is_active ? null : <Badge label={tr('Inactive')} />}
          </Pressable>
          <CanAccess permission="inventory.edit"><IconButton icon="edit-2" label={tr('Edit {name}', { name: group.name })} onPress={() => setEditing(group)} /></CanAccess>
          <CanAccess permission="inventory.delete">
            <IconButton icon="trash-2" label={tr('Delete {name}', { name: group.name })} color={colors.danger} disabled={remove.isPending}
              onPress={() => confirm(tr('Delete {name}?', { name: group.name }), tr('Items in this group are kept, without a group name.'), tr('Delete'), () => remove.mutate(group.id))} />
          </CanAccess>
        </Row>
        {isOpen ? children.map((c) => renderNode(c, depth + 1)) : null}
      </View>
    );
  };
  const allOpen = parents.size > 0 && [...parents].every((id) => open.has(id));

  return (
    <Screen title={tr('Item groups')} loading={isPending} error={groups ? null : error} refreshing={isRefetching} onRefresh={refetch}
      headerRight={() => <AddButton label={tr('Add item group')} permission="inventory.create" onPress={() => setEditing('new')} />}>
      <Input value={search} onChangeText={setSearch} placeholder={tr('Search groups')} accessibilityLabel={tr('Search')} autoCorrect={false} autoCapitalize="none" />
      {parents.size && !term ? <Button small variant="secondary" title={allOpen ? tr('Collapse all') : tr('Expand all')} onPress={() => setOpen(allOpen ? new Set() : parents)} style={{ marginBottom: 12 }} /> : null}
      {!groups?.length ? <Message title={tr('No item groups yet')} />
        : term && !tree.some((n) => matches(n, term)) ? <Message title={tr('No results for “{search}”', { search: search.trim() })} />
          : <Card style={{ paddingVertical: 0 }}>{tree.map((n) => renderNode(n, 0))}</Card>}
      {editing ? <ItemGroupFormSheet group={editing === 'new' ? undefined : editing} groups={groups ?? []} onClose={() => setEditing(null)} /> : null}
    </Screen>
  );
}
