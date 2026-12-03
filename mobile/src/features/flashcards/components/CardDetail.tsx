import { Stack, router } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { showToast } from '@/components/ui/toast';
import { goBackOr } from '@/lib/navigation';

import type { Card } from '../cardRepository';
import { useCard } from '../useCard';
import { useDeleteCard } from '../useCardActions';

type Props = { id: string };

/** Everything on one card, with Edit (header) and Delete (bottom, confirmed first). */
export function CardDetail({ id }: Props) {
  const { t } = useTranslation();
  const state = useCard(id);
  const deleteCard = useDeleteCard();

  if (state.status === 'loading') return null;
  if (state.status === 'missing') return <PlaceholderScreen message={t('errors.card/not-found')} />;
  const { card } = state;

  const confirmDelete = () => {
    Alert.alert(t('cardDetail.deleteTitle', { term: card.term }), t('cardDetail.deleteMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          deleteCard(card.id);
          showToast(t('cardDetail.deleted', { term: card.term }));
          goBackOr('/library');
        },
      },
    ]);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Pressable
              onPress={() => router.push({ pathname: '/card/[id]/edit', params: { id: card.id } })}
              hitSlop={12}
              accessibilityRole="button"
            >
              <Text className="text-base font-semibold text-ink">{t('cardDetail.edit')}</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        className="flex-1 bg-surface"
        contentContainerClassName="gap-6 p-5 pb-16"
        // The iOS header is translucent; let it push the content below it.
        contentInsetAdjustmentBehavior="automatic"
      >
        <View className="gap-1">
          <Text selectable className="text-4xl font-bold text-ink">
            {card.term}
          </Text>
          {card.reading ? (
            <Text selectable className="text-lg text-inkMuted">
              {card.reading}
            </Text>
          ) : null}
        </View>

        {card.meaning ? (
          <Section title={t('cardForm.meaningLabel')}>
            <Text selectable className="text-lg text-ink">
              {card.meaning}
            </Text>
          </Section>
        ) : null}

        {card.examples.length > 0 ? <Examples title={t('cardForm.examplesLabel')} card={card} /> : null}

        {card.notes ? (
          <Section title={t('cardForm.notesLabel')}>
            <Text selectable className="text-base text-ink">
              {card.notes}
            </Text>
          </Section>
        ) : null}

        <Pressable
          onPress={confirmDelete}
          accessibilityRole="button"
          className="mt-6 items-center rounded-xl bg-field py-3 active:opacity-60"
        >
          <Text className="text-base font-semibold text-danger">{t('cardDetail.delete')}</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-1.5">
      <Text className="text-sm font-medium text-inkMuted">{title}</Text>
      {children}
    </View>
  );
}

function Examples({ title, card }: { title: string; card: Card }) {
  return (
    <Section title={title}>
      <View className="gap-3">
        {card.examples.map((example, index) => (
          <View key={index} className="gap-0.5 border-l-2 border-line pl-3">
            <Text selectable className="text-base text-ink">
              {example.ja}
            </Text>
            {example.en ? (
              <Text selectable className="text-base text-inkMuted">
                {example.en}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </Section>
  );
}
