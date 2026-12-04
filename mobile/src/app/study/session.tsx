import { useLocalSearchParams } from 'expo-router';

import { StudySession } from '@/features/study/components/StudySession';
import { parseStudyParams } from '@/features/study/studyLinks';

export default function StudySessionScreen() {
  const params = useLocalSearchParams<{ folder?: string; mode?: string }>();
  const { scope, mode } = parseStudyParams(params);
  return <StudySession scope={scope} mode={mode} />;
}
