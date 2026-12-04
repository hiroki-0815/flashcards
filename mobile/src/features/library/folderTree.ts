// Folder tree logic (task 3.2): pure functions, no database.

/** `sortOrder`: the learner's order among siblings (equal values fall back to the name). */
export type FolderRow = { id: string; name: string; parentId: string | null; sortOrder: number };

export type FolderNode = {
  id: string;
  name: string;
  parentId: string | null;
  /** 0 = top level. */
  depth: number;
  /** Cards in this folder and every folder below it. */
  cardCount: number;
  children: FolderNode[];
};

/**
 * Sibling order: the learner's order (3.6), then by name ignoring upper/lower case (like SQL's
 * NOCASE), then by id so the order is stable. Folders never reordered all have 0, so they stay
 * A–Z.
 */
export function compareFolders(a: FolderRow, b: FolderRow) {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  const x = a.name.toLowerCase();
  const y = b.name.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Builds the tree from flat rows. `directCounts`: active cards directly in each folder.
 * A folder whose parent is missing is shown at the top level, so it can never be lost.
 */
export function buildFolderTree(
  rows: readonly FolderRow[],
  directCounts: ReadonlyMap<string, number>,
): FolderNode[] {
  const ids = new Set(rows.map((row) => row.id));
  const childrenOf = new Map<string | null, FolderRow[]>();
  for (const row of rows) {
    const parent = row.parentId !== null && ids.has(row.parentId) ? row.parentId : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), row]);
  }
  const seen = new Set<string>();
  const build = (parent: string | null, depth: number): FolderNode[] =>
    [...(childrenOf.get(parent) ?? [])]
      .sort(compareFolders)
      .filter((row) => !seen.has(row.id) && seen.add(row.id))
      .map((row) => {
        const children = build(row.id, depth + 1);
        return {
          id: row.id,
          name: row.name,
          parentId: parent,
          depth,
          children,
          cardCount:
            (directCounts.get(row.id) ?? 0) + children.reduce((sum, c) => sum + c.cardCount, 0),
        };
      });
  return build(null, 0);
}

/** Every folder in display order: each folder followed by its own subfolders. */
export function flattenTree(tree: readonly FolderNode[]): FolderNode[] {
  return tree.flatMap((node) => [node, ...flattenTree(node.children)]);
}

/** The folder with this id anywhere in the tree, or undefined. */
export function findNode(tree: readonly FolderNode[], id: string): FolderNode | undefined {
  return flattenTree(tree).find((node) => node.id === id);
}

/** From the top-level folder down to this one (inclusive); empty if unknown. */
export function pathTo(tree: readonly FolderNode[], id: string): FolderNode[] {
  for (const node of tree) {
    if (node.id === id) return [node];
    const below = pathTo(node.children, id);
    if (below.length > 0) return [node, ...below];
  }
  return [];
}
