import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { Badge, IconButton, Input, Loading, Message, Row, Txt } from '@/components/ui';
import { useItems } from '@/hooks/useMasters';
import { usePermissions } from '@/hooks/usePermissions';
import { useSync } from '@/hooks/useSync';
import { searchItems } from '@/lib/pos';
import { matchScan, parseScan } from '@/lib/scan';
import { makeStyles, useColors } from '@/hooks/useColors';
import { formatCurrency } from '@/lib/utils';
import type { Item } from '@/types';
import { useItemGroups } from './usePosData';
import { useT } from '@/hooks/useT';

/** Items from the phone's copy, so it works the same with or without a connection. */
export function ItemPicker({ stock, onAdd, onScan }: { stock: Map<string, number>; onAdd: (item: Item, unit?: string | null) => void; onScan: () => void }) {
  const tr = useT();
  const colors = useColors();
  const styles = useStyles();
  const { data: items = [], isPending } = useItems();
  const { data: groups = [] } = useItemGroups();
  const { hasPermission } = usePermissions();
  const { sync, running } = useSync();
  const [text, setText] = useState('');
  const [group, setGroup] = useState('');
  const shown = useMemo(() => searchItems(items, text, group), [items, text, group]);

  // Enter adds the exact barcode or SKU, or the first match: Bluetooth scanners type the code and press Enter
  const submit = () => {
    const match = matchScan(items, parseScan(text));
    const item = match?.item ?? (text.trim() ? shown[0] : undefined);
    if (item) { onAdd(item, match?.unit); setText(''); }
  };

  return (
    <View style={{ flex: 1 }}>
      <Row style={{ paddingHorizontal: 12, gap: 0 }}>
        <Input accessibilityLabel={tr('Search items')} placeholder={tr('Name, SKU or HSN')} value={text} onChangeText={setText} onSubmitEditing={submit}
          submitBehavior="submit" autoCorrect={false} autoCapitalize="none" containerStyle={{ flex: 1, marginBottom: 8 }} />
        <IconButton icon="camera" label={tr('Scan barcode')} onPress={onScan} />
      </Row>
      {groups.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ paddingHorizontal: 12, gap: 8, paddingBottom: 8 }}>
          {[{ id: '', name: tr('All') }, ...groups].map((g) => (
            <Pressable key={g.id} accessibilityRole="button" accessibilityState={{ selected: g.id === group }} onPress={() => setGroup(g.id)}
              style={[styles.chip, g.id === group && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
              <Txt size={13} bold color={g.id === group ? colors.onFill : colors.text}>{g.name}</Txt>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {isPending ? <Loading /> : (
        <FlatList data={shown} keyExtractor={(i) => i.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}
          ListEmptyComponent={items.length ? <Message title={tr('No items found')} />
            : !hasPermission('inventory.view') ? <Message title={tr('Your role cannot see items')} detail={tr('Billing needs the “inventory view” permission. Ask your administrator.')} />
              : <Message title={tr('No items on this phone yet')} detail={tr('Sync once while online. After that, billing works without a connection.')}
                  action={running ? undefined : tr('Sync now')} onAction={sync} />}
          renderItem={({ item }) => {
            const left = stock.get(item.id) ?? 0;
            return (
              <Pressable accessibilityRole="button" accessibilityLabel={tr('Add {name}', { name: item.name })} onPress={() => onAdd(item)}
                style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.primaryLight }]}>
                <View style={{ flex: 1 }}>
                  <Txt bold numberOfLines={2}>{item.name}</Txt>
                  {item.sku ? <Txt muted size={13}>{item.sku}</Txt> : null}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Txt bold color={colors.primary}>{item.selling_price == null ? '—' : formatCurrency(Number(item.selling_price))}</Txt>
                  <Badge label={left > 0 ? `${Number(left.toFixed(3))} ${item.unit}` : tr('Out')} tone={left > 0 ? 'success' : 'danger'} />
                </View>
              </Pressable>
            );
          }} />
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, justifyContent: 'center' },
  item: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
}));
