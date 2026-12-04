import { useLocalSearchParams } from 'expo-router';

import { StudySession } from '@/features/study/components/StudySession';
import { parseStudyParams } from '@/features/study/studyLinks';

export default function StudySessionScreen() {
  const params = useLocalSearchParams<{ folder?: string; mode?: string; resume?: string }>();
  const { scope, mode, resumeId } = parseStudyParams(params);
  return <StudySession scope={scope} mode={mode} resumeId={resumeId} />;
}
