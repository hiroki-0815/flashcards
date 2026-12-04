import { buildFolderTree, findNode, flattenTree, pathTo, type FolderRow } from './folderTree';

const row = (
  id: string,
  name: string,
  parentId: string | null = null,
  sortOrder = 0,
): FolderRow => ({ id, name, parentId, sortOrder });
const counts = (entries: Record<string, number> = {}) => new Map(Object.entries(entries));
const names = (nodes: { name: string }[]) => nodes.map((n) => n.name);

// 駅 > 乗り換え > 新幹線, 駅 > 改札, 食べ物
const ROWS = [
  row('food', '食べ物'),
  row('shinkansen', '新幹線', 'transfer'),
  row('station', '駅'),
  row('transfer', '乗り換え', 'station'),
  row('gate', '改札', 'station'),
];

test('folders nest under their parent, each level sorted by name', () => {
  const tree = buildFolderTree(ROWS, counts());
  expect(names(tree)).toEqual(['食べ物', '駅']);
  const station = tree[1];
  expect(names(station.children)).toEqual(['乗り換え', '改札']);
  expect(names(station.children[0].children)).toEqual(['新幹線']);
});

test('names sort ignoring upper and lower case', () => {
  const tree = buildFolderTree(
    [row('b', 'banana'), row('a', 'Apple'), row('c', 'cherry')],
    counts(),
  );
  expect(names(tree)).toEqual(['Apple', 'banana', 'cherry']);
});

test('depth counts from the top level', () => {
  const flat = flattenTree(buildFolderTree(ROWS, counts()));
  expect(flat.map((n) => [n.name, n.depth])).toEqual([
    ['食べ物', 0],
    ['駅', 0],
    ['乗り換え', 1],
    ['新幹線', 2],
    ['改札', 1],
  ]);
});

test('a folder counts its own cards plus every card below it', () => {
  const tree = buildFolderTree(
    ROWS,
    counts({ station: 1, transfer: 2, shinkansen: 4, gate: 8, food: 16 }),
  );
  expect(findNode(tree, 'station')!.cardCount).toBe(15);
  expect(findNode(tree, 'transfer')!.cardCount).toBe(6);
  expect(findNode(tree, 'shinkansen')!.cardCount).toBe(4);
  expect(findNode(tree, 'food')!.cardCount).toBe(16);
});

test('empty folders count 0', () => {
  expect(findNode(buildFolderTree(ROWS, counts()), 'station')!.cardCount).toBe(0);
});

test('a folder whose parent is missing still shows, at the top level', () => {
  const tree = buildFolderTree([row('orphan', '迷子', 'gone')], counts({ orphan: 3 }));
  expect(tree).toEqual([
    expect.objectContaining({ id: 'orphan', depth: 0, parentId: null, cardCount: 3 }),
  ]);
});

test('a loop of parents (impossible: folders cannot be moved yet) does not hang', () => {
  expect(() => buildFolderTree([row('a', 'A', 'b'), row('b', 'B', 'a')], counts())).not.toThrow();
});

test('no folders, empty tree', () => {
  expect(buildFolderTree([], counts())).toEqual([]);
});

test('the path runs from the top-level folder down to the folder', () => {
  const tree = buildFolderTree(ROWS, counts());
  expect(names(pathTo(tree, 'shinkansen'))).toEqual(['駅', '乗り換え', '新幹線']);
  expect(names(pathTo(tree, 'food'))).toEqual(['食べ物']);
  expect(pathTo(tree, 'unknown')).toEqual([]);
});

describe('the learner’s order (3.6)', () => {
  test('a saved order comes before the name', () => {
    const tree = buildFolderTree(
      [row('a', 'Apple', null, 2), row('b', 'banana', null, 0), row('c', 'cherry', null, 1)],
      counts(),
    );
    expect(names(tree)).toEqual(['banana', 'cherry', 'Apple']);
  });

  test('folders with the same order fall back to A–Z', () => {
    const tree = buildFolderTree([row('b', 'B', null, 1), row('a', 'A', null, 1)], counts());
    expect(names(tree)).toEqual(['A', 'B']);
  });

  test('each level has its own order', () => {
    const tree = buildFolderTree(
      [row('p', 'P'), row('x', 'X', 'p', 0), row('y', 'Y', 'p', 1), row('q', 'Q', null, -1)],
      counts(),
    );
    expect(names(tree)).toEqual(['Q', 'P']);
    expect(names(tree[1].children)).toEqual(['X', 'Y']);
  });
});
