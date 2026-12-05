// Study Coach places: what the coach offers and the server reads (names and counts only).
import type { FolderNode } from '@/features/library/folderTree';

import { draftScopes, goalPlaces } from './coachPlaces';

const folder = (
  id: string,
  name: string,
  cardCount: number,
  children: FolderNode[] = [],
  depth = 0,
): FolderNode => ({
  id,
  name,
  parentId: null,
  depth,
  cardCount,
  children,
});

describe('goalPlaces', () => {
  test('all cards, the Inbox, then every folder with its path and its count (subfolders included)', () => {
    const tree = [
      folder('t', 'Travel', 70, [folder('s', '駅', 30, [], 1), folder('f', '食べ物', 40, [], 1)]),
      folder('w', '仕事', 5),
    ];
    expect(
      goalPlaces({ allCardsName: 'All cards', inboxName: 'Inbox', inboxCount: 12, folders: tree }),
    ).toEqual([
      { id: 'library', name: 'All cards', cards: 87 },
      { id: 'inbox', name: 'Inbox', cards: 12 },
      { id: 't', name: 'Travel', cards: 70 },
      { id: 's', name: 'Travel / 駅', cards: 30 },
      { id: 'f', name: 'Travel / 食べ物', cards: 40 },
      { id: 'w', name: '仕事', cards: 5 },
    ]);
  });

  test('no folders: still all cards and the Inbox', () => {
    expect(
      goalPlaces({ allCardsName: 'A', inboxName: 'I', inboxCount: 0, folders: [] }).map(
        (p) => p.id,
      ),
    ).toEqual(['library', 'inbox']);
  });

  test("within the server's limits: names up to 100 characters, at most 200 places", () => {
    const long = 'あ'.repeat(60);
    const deep = [folder('a', long, 1, [folder('b', long, 1, [], 1)])];
    const places = goalPlaces({ allCardsName: 'A', inboxName: 'I', inboxCount: 0, folders: deep });
    expect(places[3].name).toHaveLength(100);
    const many = Array.from({ length: 250 }, (_, i) => folder(`f${i}`, `F${i}`, 1));
    expect(
      goalPlaces({ allCardsName: 'A', inboxName: 'I', inboxCount: 0, folders: many }),
    ).toHaveLength(200);
  });
});

test('draftScopes: all cards alone; the Inbox and folders as folder places', () => {
  expect(draftScopes(['library'])).toEqual([{ kind: 'library' }]);
  expect(draftScopes(['inbox', 'f1'])).toEqual([
    { kind: 'folder', folderId: null },
    { kind: 'folder', folderId: 'f1' },
  ]);
  expect(draftScopes([])).toEqual([]);
});
