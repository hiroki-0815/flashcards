import { useLocalSearchParams } from 'expo-router';

import { StudySession } from '@/features/study/components/StudySession';
import { INBOX_PARAM } from '@/features/study/studyLinks';

export default function StudySessionScreen() {
  const { folder } = useLocalSearchParams<{ folder?: string }>();
  return (
    <StudySession
      scope={
        folder === undefined
          ? { kind: 'library' }
          : { kind: 'folder', folderId: folder === INBOX_PARAM ? null : folder }
      }
    />
  );
}
