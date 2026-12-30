import { useRouter } from 'expo-router';
import { CanAccess, Card, Screen, Txt } from '@/components/ui';
import { useT } from '@/hooks/useT';

export default function InventorySettings() {
  const tr = useT();
  const router = useRouter();
  return (
    <Screen title={tr('Inventory settings')}>
      <CanAccess permission="inventory.view">
        <Card onPress={() => router.push('/inventory/stock-transfer' as never)}><Txt bold>{tr('Stock transfer')}</Txt><Txt muted size={13}>{tr('Move stock between godowns')}</Txt></Card>
      </CanAccess>
      <CanAccess permission="inventory.create">
        <Card onPress={() => router.push('/inventory/opening-stock' as never)}><Txt bold>{tr('Opening stock')}</Txt><Txt muted size={13}>{tr('Set the stock you start with in each godown')}</Txt></Card>
      </CanAccess>
    </Screen>
  );
}
