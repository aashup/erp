import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { AxiosResponse } from 'axios';
import { useDebounce } from '@/hooks/useDebounce';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { useFYStore } from '@/store/fyStore';
import type { PaginatedResponse } from '@/types';
import { KeyboardArea, useBottomSpace } from './KeyboardArea';
import { FieldErrors } from './FieldErrors';
import { Refresher } from './Refresher';
import { FormFooter, Input, Loading, Message } from './primitives';
import { useT } from '@/hooks/useT';

/** A scrolling page. `footer` stays visible above the keyboard: use it for Save buttons. */
export function Screen({ title, children, footer, headerRight, loading, error, onRefresh, refreshing }: {
  title: string; children?: ReactNode; footer?: ReactNode; headerRight?: () => ReactNode;
  loading?: boolean; error?: unknown; onRefresh?: () => void; refreshing?: boolean;
}) {
  const tr = useT();
  const colors = useColors();
  const bottomSpace = useBottomSpace();
  return (
    <FieldErrors>
      <KeyboardArea backgroundColor={colors.bg}>
        <Stack.Screen options={{ title, headerRight }} />
        {loading ? <Loading /> : error
          ? <Message title={tr('Could not load')} detail={errorMessage(error)} action={onRefresh ? tr('Try again') : undefined} onAction={onRefresh} />
          : <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled"
              refreshControl={onRefresh ? <Refresher refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>{children}</ScrollView>}
        {footer && !loading && !error ? <FormFooter style={{ paddingBottom: 12 + bottomSpace }}>{footer}</FormFooter> : null}
      </KeyboardArea>
    </FieldErrors>
  );
}

/**
 * A searchable, endlessly scrolling list over a paginated endpoint. Search text is sent as
 * `search`; `params` are extra filters. The financial year is part of the query key.
 */
export function ListScreen<T extends { id: string }>({ title, queryKey, fetch, params, renderItem, header, headerRight, searchable = true, searchPlaceholder, emptyText }: {
  title: string; queryKey: string; fetch: (params: Record<string, string>) => Promise<AxiosResponse<PaginatedResponse<T>>>;
  params?: Record<string, string>; renderItem: (item: T) => ReactElement; header?: ReactElement;
  headerRight?: () => ReactNode; searchable?: boolean; searchPlaceholder?: string; emptyText?: string;
}) {
  const tr = useT();
  const colors = useColors();
  const fyId = useFYStore((s) => s.selectedFY?.id);
  const [text, setText] = useState('');
  const search = useDebounce(text.trim(), 300);

  const query = useInfiniteQuery({
    queryKey: [queryKey, 'list', params, search, fyId],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const all: Record<string, string> = { ...params, page: String(pageParam), per_page: '25' };
      if (search) all.search = search;
      return (await fetch(all)).data;
    },
    getNextPageParam: (last) => {
      const { current_page, last_page } = pageInfo(last);
      return current_page < last_page ? current_page + 1 : undefined;
    },
  });
  // A row can move to the next page between two requests; keep keys unique
  const rows = useMemo(() => [...new Map((query.data?.pages ?? []).flatMap((p) => p.data).map((r) => [r.id, r])).values()], [query.data]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title, headerRight }} />
      {searchable || header ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          {searchable ? <Input value={text} onChangeText={setText} placeholder={searchPlaceholder ?? tr('Search')} accessibilityLabel={tr('Search')} autoCorrect={false} autoCapitalize="none" /> : null}
          {header}
        </View>
      ) : null}
      {query.isPending ? <Loading /> : query.isError && !rows.length
        ? <Message title={tr('Could not load')} detail={errorMessage(query.error)} action={tr('Try again')} onAction={() => query.refetch()} />
        : <FlatList data={rows} keyExtractor={(r) => r.id} renderItem={({ item }) => renderItem(item)}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, flexGrow: 1 }} keyboardShouldPersistTaps="handled"
            refreshControl={<Refresher refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => query.refetch()} />}
            onEndReachedThreshold={0.4} onEndReached={() => { if (query.hasNextPage && !query.isFetching) query.fetchNextPage(); }}
            ListEmptyComponent={<Message title={search ? tr('No results for “{search}”', { search }) : emptyText ?? tr('Nothing here yet')} />}
            ListFooterComponent={query.isFetchingNextPage ? <Loading /> : null} />}
    </View>
  );
}

/** Laravel sends page numbers at the top level, or under `meta` for API resources. */
function pageInfo(page: unknown): { current_page: number; last_page: number } {
  const p = page as { current_page?: number; last_page?: number; meta?: { current_page: number; last_page: number } };
  return { current_page: p.current_page ?? p.meta?.current_page ?? 1, last_page: p.last_page ?? p.meta?.last_page ?? 1 };
}
