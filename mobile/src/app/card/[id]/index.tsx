import { useLocalSearchParams } from 'expo-router';

import { CardDetail } from '@/features/flashcards/components/CardDetail';

export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CardDetail id={id} />;
}
