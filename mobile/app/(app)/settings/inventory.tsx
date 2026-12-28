import { useRouter } from 'expo-router';
import { CanAccess, Card, Screen, Txt } from '@/components/ui';

export default function InventorySettings() {
  const router = useRouter();
  return (
    <Screen title="Inventory settings">
      <CanAccess permission="inventory.view">
        <Card onPress={() => router.push('/inventory/stock-transfer' as never)}><Txt bold>Stock transfer</Txt><Txt muted size={13}>Move stock between godowns</Txt></Card>
      </CanAccess>
      <CanAccess permission="inventory.create">
        <Card onPress={() => router.push('/inventory/opening-stock' as never)}><Txt bold>Opening stock</Txt><Txt muted size={13}>Set the stock you start with in each godown</Txt></Card>
      </CanAccess>
    </Screen>
  );
}
