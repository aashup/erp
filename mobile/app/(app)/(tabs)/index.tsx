import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { itemsApi, stockLedgerApi } from '@/api/inventory';
import { partiesApi } from '@/api/parties';
import { purchaseOrdersApi } from '@/api/purchase';
import { salesInvoicesApi } from '@/api/sales';
import { CollectionFigure, ProfitFigure, StatsFigures } from '@/components/dashboard/figures';
import { SalesChart } from '@/components/dashboard/SalesChart';
import { Badge, Button, CanAccess, Card, Refresher, Row, Segmented, Txt, toNumber } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useSync } from '@/hooks/useSync';
import { useColors } from '@/hooks/useColors';
import { formatCurrency, formatTime, periodToDateRange, todayLocalDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';
import { useFYStore } from '@/store/fyStore';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

type Period = Parameters<typeof periodToDateRange>[0];
const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: msg('Today') }, { value: 'this_week', label: msg('Week') }, { value: 'this_month', label: msg('Month') }, { value: 'this_year', label: msg('Year') },
];
const COUNTS = [
  { label: msg('Items'), permission: 'inventory.view', href: '/inventory/items', list: itemsApi.list },
  { label: msg('Parties'), permission: 'party.view', href: '/parties', list: partiesApi.list },
  { label: msg('Purchase orders'), permission: 'purchase.view', href: '/purchase/orders', list: purchaseOrdersApi.list },
  { label: msg('Sales invoices'), permission: 'sales.view', href: '/sales/invoices', list: salesInvoicesApi.list },
];
const ACTIONS = [
  { title: msg('New sales invoice'), icon: 'file-text', permission: 'sales.create', href: '/sales/invoices/new' },
  { title: msg('New purchase order'), icon: 'shopping-bag', permission: 'purchase.create', href: '/purchase/orders/new' },
  { title: msg('Add item'), icon: 'package', permission: 'inventory.create', href: '/inventory/items/new' },
  { title: msg('Add party'), icon: 'user-plus', permission: 'party.create', href: '/parties/new' },
] as const;

export default function Dashboard() {
  const tr = useT();
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const user = useAuthStore((s) => s.user);
  const fy = useFYStore((s) => s.selectedFY);
  const { lastSyncedAt, pending, rejected } = useSync();
  const [period, setPeriod] = useState<Period>('this_month');
  const refreshing = useIsFetching({ queryKey: ['dashboard'] }) > 0;
  const today = todayLocalDate();
  const range = useMemo(() => periodToDateRange(period, today, fy), [period, today, fy]);
  // The API answers a salesman with every figure. Show each person only the areas they may open.
  const [sales, purchase, accounts, stock] = ['sales.view', 'purchase.view', 'accounting.view', 'inventory.view'].map(hasPermission);
  const go = (href: string) => router.push(href as never);

  const recent = useQuery({
    queryKey: ['dashboard', 'recent', fy?.id], enabled: sales,
    queryFn: async () => (await salesInvoicesApi.list({ per_page: '5' })).data.data,
  });
  const low = useQuery({ queryKey: ['dashboard', 'low-stock'], enabled: stock, queryFn: async () => (await stockLedgerApi.reorderAlerts()).data.data });

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }}
      refreshControl={<Refresher refreshing={refreshing} onRefresh={() => queryClient.invalidateQueries({ queryKey: ['dashboard'] })} />}>
      <Txt bold size={20}>{user?.company?.name}</Txt>
      <Txt muted size={13} style={{ marginBottom: 12 }}>
        {rejected ? tr('{rejected} not accepted by the server', { rejected }) : pending ? tr('{pending} waiting to be sent', { pending }) : lastSyncedAt ? tr('Up to date at {lastSyncedAt}', { lastSyncedAt: formatTime(lastSyncedAt) }) : tr('Not synced yet')}
      </Txt>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {ACTIONS.map((a) => (
          <CanAccess key={a.href} permission={a.permission}>
            <Button small variant="secondary" title={tr(a.title)} icon={a.icon} style={{ flexGrow: 1, flexBasis: '47%' }} onPress={() => go(a.href)} />
          </CanAccess>
        ))}
      </View>

      {sales || purchase || accounts ? <Segmented value={period} onChange={setPeriod} options={PERIODS} /> : null}
      {sales || purchase || accounts ? <StatsFigures range={range} sales={sales} purchase={purchase} accounts={accounts} /> : null}
      {sales ? <CollectionFigure range={range} /> : null}
      {accounts ? <ProfitFigure range={range} /> : null}
      {sales ? <SalesChart showPurchase={purchase} /> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 }}>
        {COUNTS.filter((c) => hasPermission(c.permission)).map((c) => <Count key={c.href} {...c} fyId={fy?.id} onPress={() => go(c.href)} />)}
      </View>

      {low.data?.length ? (
        <Card title={tr('Low stock')} onPress={() => go('/inventory/stock-summary')}>
          {low.data.slice(0, 5).map((a) => (
            <Row key={a.item_id} style={{ paddingVertical: 4 }}>
              <Txt style={{ flex: 1 }} numberOfLines={1}>{a.item_name}</Txt>
              <Txt size={13} color={colors.danger}>{tr('{current_stock} of {reorder_level} {unit}', { current_stock: toNumber(a.current_stock), reorder_level: toNumber(a.reorder_level), unit: a.unit })}</Txt>
            </Row>
          ))}
          {low.data.length > 5 ? <Txt muted size={13}>{tr('and {more} more', { more: low.data.length - 5 })}</Txt> : null}
        </Card>
      ) : null}

      {recent.data?.length ? <Txt bold style={{ marginBottom: 8 }}>{tr('Recent sales')}</Txt> : null}
      {recent.data?.map((i) => (
        <Card key={i.id} onPress={() => go(`/sales/invoices/${i.id}`)}>
          <Row><Txt bold>{i.invoice_number}</Txt><Txt bold>{formatCurrency(toNumber(i.grand_total))}</Txt></Row>
          <Row>
            <Txt muted size={13} style={{ flex: 1 }} numberOfLines={1}>{i.party?.name}</Txt>
            {toNumber(i.balance_due) > 0 ? <Txt size={13} color={colors.warning}>{tr('Due {amount}', { amount: formatCurrency(toNumber(i.balance_due)) })}</Txt> : null}
            <Badge label={i.status} />
          </Row>
        </Card>
      ))}
    </ScrollView>
  );
}

function Count({ label, list, fyId, onPress }: { label: string; list: (params: Record<string, string>) => Promise<{ data: unknown }>; fyId?: string; onPress: () => void }) {
  const tr = useT();
  const { data } = useQuery({
    queryKey: ['dashboard', 'count', label, fyId],
    queryFn: async () => {
      const page = (await list({ per_page: '1' })).data as { total?: number; meta?: { total: number } };
      return page.total ?? page.meta?.total ?? 0;
    },
  });
  return <View style={{ flexGrow: 1, flexBasis: '46%' }}><Card onPress={onPress}><Txt muted size={13}>{tr(label)}</Txt><Txt bold size={22}>{data ?? '–'}</Txt></Card></View>;
}
