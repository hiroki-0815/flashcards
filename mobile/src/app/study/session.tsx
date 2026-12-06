import { useLocalSearchParams } from 'expo-router';

import { StudySession } from '@/features/study/components/StudySession';
import { parseStudyParams } from '@/features/study/studyLinks';

export default function StudySessionScreen() {
  const params = useLocalSearchParams<{
    folder?: string;
    resume?: string;
    check?: string;
    extra?: string;
  }>();
  const { scope, resumeId, checkPlanId, extra } = parseStudyParams(params);
  return <StudySession scope={scope} resumeId={resumeId} checkPlanId={checkPlanId} extra={extra} />;
}
