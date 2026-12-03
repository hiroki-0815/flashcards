import { useLocalSearchParams } from 'expo-router';

import { FolderScreen } from '@/features/library/components/FolderScreen';

export default function FolderRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FolderScreen id={id} />;
}
