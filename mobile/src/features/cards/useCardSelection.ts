// Choosing several cards in a list (3.4). Only ids still in the list count as chosen, so a
// card deleted or moved elsewhere meanwhile drops out by itself.
import { useCallback, useMemo, useState } from 'react';

export function useCardSelection(listIds: readonly string[]) {
  const [selecting, setSelecting] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());

  const selected = useMemo(() => listIds.filter((id) => chosen.has(id)), [listIds, chosen]);
  const allSelected = listIds.length > 0 && selected.length === listIds.length;

  const start = useCallback((firstId?: string) => {
    setSelecting(true);
    setChosen(new Set(firstId ? [firstId] : []));
  }, []);

  const finish = useCallback(() => {
    setSelecting(false);
    setChosen(new Set());
  }, []);

  const toggle = useCallback((id: string) => {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setChosen(allSelected ? new Set() : new Set(listIds));
  }, [allSelected, listIds]);

  return {
    selecting,
    selected,
    allSelected,
    isSelected: (id: string) => chosen.has(id),
    start,
    finish,
    toggle,
    toggleAll,
  };
}
