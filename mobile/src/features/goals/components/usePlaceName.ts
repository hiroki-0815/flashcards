import { useTranslation } from 'react-i18next';

import type { GoalProgress } from '../goalService';

/** The goal's places as one line ("駅 · 仕事"), leaving out deleted folders. */
export function usePlaceName(progress: GoalProgress | null): string {
  const { t } = useTranslation();
  if (!progress) return '';
  return progress.places
    .filter((p) => !p.missing)
    .map((p) =>
      p.scope.kind === 'library'
        ? t('goals.allCards')
        : p.scope.folderId === null
          ? t('library.inboxTitle')
          : p.folderName!,
    )
    .join(' · ');
}
