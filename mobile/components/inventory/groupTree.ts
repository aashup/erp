import type { ItemGroup } from '@/types';

export interface GroupNode { group: ItemGroup; children: GroupNode[] }

/** Groups under their parents. A group whose parent was deleted is shown at the top. */
export function buildGroupTree(groups: ItemGroup[]): GroupNode[] {
  const ids = new Set(groups.map((g) => g.id));
  const childrenOf = new Map<string | null, ItemGroup[]>();
  for (const g of groups) {
    const parent = g.parent_id && ids.has(g.parent_id) ? g.parent_id : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), g]);
  }
  const under = (parent: string | null): GroupNode[] => (childrenOf.get(parent) ?? []).map((group) => ({ group, children: under(group.id) }));
  return under(null);
}

export const matches = (node: GroupNode, term: string): boolean =>
  node.group.name.toLowerCase().includes(term) || node.children.some((c) => matches(c, term));

/** The group and everything under it: none of these can be its parent. */
export function withDescendants(groups: ItemGroup[], id: string): Set<string> {
  const found = new Set([id]);
  for (let size = 0; size !== found.size;) {
    size = found.size;
    for (const g of groups) if (g.parent_id && found.has(g.parent_id)) found.add(g.id);
  }
  return found;
}
