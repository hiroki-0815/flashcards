// Study Coach: what a goal can cover, as the coach shows it and the server reads it (names and
// counts only, never card content), and the coach's place ids back to the goal's scopes.
import type { FolderNode } from '@/features/library/folderTree';
import type { StudyScope } from '@/features/study/studyScope';

/** The server's limits for place lists (docs/api/interpret-goal.md). */
const MAX_PLACES = 200;
const MAX_NAME = 100;

export const LIBRARY_PLACE = 'library';
export const INBOX_PLACE = 'inbox';

export type GoalPlaceInput = { id: string; name: string; cards: number };

/** A place the learner can pick, with how many of its words are still new. */
export type PlaceOption = GoalPlaceInput & { notStarted: number };
/**
 * What a goal can cover, as the server needs it: all cards, the Inbox, then every folder with
 * its path ("Travel / 駅") and card count (subfolders included). Names and counts only.
 */
export function goalPlaces(input: {
  allCardsName: string;
  inboxName: string;
  inboxCount: number;
  folders: readonly FolderNode[];
}): GoalPlaceInput[] {
  const folders: GoalPlaceInput[] = [];
  const walk = (nodes: readonly FolderNode[], path: string[]) => {
    for (const node of nodes) {
      const names = [...path, node.name];
      folders.push({
        id: node.id,
        name: names.join(' / ').slice(0, MAX_NAME),
        cards: node.cardCount,
      });
      walk(node.children, names);
    }
  };
  walk(input.folders, []);
  const total = input.inboxCount + input.folders.reduce((sum, f) => sum + f.cardCount, 0);
  return [
    { id: LIBRARY_PLACE, name: input.allCardsName, cards: total },
    { id: INBOX_PLACE, name: input.inboxName, cards: input.inboxCount },
    ...folders,
  ].slice(0, MAX_PLACES);
}

/** The draft's places as the form's scopes. */
export function draftScopes(placeIds: readonly string[]): StudyScope[] {
  if (placeIds.includes(LIBRARY_PLACE)) return [{ kind: 'library' }];
  return placeIds.map((id) => ({ kind: 'folder', folderId: id === INBOX_PLACE ? null : id }));
}
