import { router } from 'expo-router';

import { DragHandle, useReorderActions } from '@/components/ui/DragHandle';

import type { FolderNode } from '../folderTree';
import { FolderRow } from './FolderRow';

type Props = {
  folder: FolderNode;
  /** Its place among the folders of its level, and how many there are. */
  index: number;
  count: number;
  onMove: (id: string, toIndex: number) => void;
  onOpenMenu: () => void;
};

/**
 * A folder row inside a ReorderableList: tap opens it, long-press opens its menu, and with two
 * or more folders a ≡ handle drags it (VoiceOver: Move up / Move down).
 */
export function DraggableFolderRow({ folder, index, count, onMove, onOpenMenu }: Props) {
  const reorderActions = useReorderActions(index, count, (to) => onMove(folder.id, to));
  const canReorder = count > 1;
  return (
    <FolderRow
      icon="folder-outline"
      name={folder.name}
      count={folder.cardCount}
      onPress={() => router.push({ pathname: '/folder/[id]', params: { id: folder.id } })}
      onLongPress={onOpenMenu}
      handle={canReorder ? <DragHandle /> : undefined}
      {...(canReorder ? reorderActions : {})}
    />
  );
}
