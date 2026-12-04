import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Stack, router } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { PlaceholderScreen } from '@/components/ui/PlaceholderScreen';
import { usePickFolder } from '@/features/library/usePickFolder';
import { SpeakButton } from '@/components/ui/SpeakButton';
import { CardProgressLine } from '@/features/study/components/CardProgressLine';
import { spokenForm } from '@/lib/speech';
import { useFolder, useFolderActions } from '@/features/library/useFolders';
import { isAppError } from '@/lib/errors';
import { showToast } from '@/lib/toast';
import { goBackOr } from '@/lib/navigation';
import colors from '@/theme/colors';

import type { Card } from '../cardRepository';
import { useCard } from '../useCard';
import { useDeleteCard, useMoveCard } from '../useCardActions';
import { RomajiLine } from './RomajiLine';

type Props = { id: string };

/** Everything on one card, with Edit (header) and Delete (bottom, confirmed first). */
export function CardDetail({ id }: Props) {
  const { t } = useTranslation();
  const state = useCard(id);
  const deleteCard = useDeleteCard();
  const moveCard = useMoveCard();
  const pickFolder = usePickFolder();
  const cardFolderId = state.status === 'found' ? state.card.folderId : null;
  const folder = useFolder(cardFolderId ?? '');
  const folders = useFolderActions();

  if (state.status === 'loading') return null;
  if (state.status === 'missing') return <PlaceholderScreen message={t('errors.card/not-found')} />;
  const { card } = state;

  const placeName = folder ? folder.name : t('library.inboxTitle');

  const placeNameOf = (folderId: string | null) =>
    folderId === null ? t('library.inboxTitle') : (folders.get(folderId)?.name ?? '');

  const move = (target: string | null) => {
    try {
      const moved = moveCard(card.id, target);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('cardDetail.movedTo', { term: moved.term, place: placeNameOf(target) }));
    } catch (e) {
      // e.g. the folder was deleted meanwhile: say so, the card stays where it was.
      showToast(isAppError(e) ? t(`errors.${e.code}`) : t('common.unexpectedError'));
    }
  };

  /** Pick a place, then confirm before moving. */
  const chooseNewPlace = async () => {
    const target = await pickFolder(t('cardDetail.moveTo'), card.folderId);
    if (target === undefined || target === card.folderId) return;
    Alert.alert(
      t('cardDetail.moveConfirmTitle', { term: card.term, place: placeNameOf(target) }),
      undefined,
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('cardDetail.move'), onPress: () => move(target) },
      ],
    );
  };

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
        <Pressable
          onPress={() => void chooseNewPlace()}
          accessibilityRole="button"
          accessibilityLabel={t('cardDetail.location', { place: placeName })}
          accessibilityHint={t('cardDetail.moveHint')}
          className="flex-row items-center gap-2 self-start rounded-full bg-field px-4 py-2 active:opacity-60"
        >
          <Ionicons
            name={folder ? 'folder-outline' : 'file-tray-outline'}
            size={18}
            color={colors.ink}
          />
          <Text className="text-base text-ink">{placeName}</Text>
          <Ionicons name="chevron-down" size={16} color={colors.inkMuted} />
        </Pressable>

        <View className="gap-1">
          <View className="flex-row items-center gap-3">
            <Text selectable className="shrink text-4xl font-bold text-ink">
              {card.term}
            </Text>
            <SpeakButton
              text={spokenForm(card.term, card.reading, card.language)}
              language={card.language}
            />
          </View>
          {card.reading ? (
            <Text selectable className="text-lg text-inkMuted">
              {card.reading}
            </Text>
          ) : null}
          <RomajiLine
            text={card.term}
            reading={card.reading}
            language={card.language}
            className="text-lg"
          />
        </View>

        <CardProgressLine cardId={card.id} />

        {card.meaning ? (
          <Section title={t('cardForm.meaningLabel')}>
            <Text selectable className="text-lg text-ink">
              {card.meaning}
            </Text>
          </Section>
        ) : null}

        {card.examples.length > 0 ? (
          <Examples title={t('cardForm.examplesLabel')} card={card} />
        ) : null}

        {card.nuance ? (
          <Section title={t('cardForm.nuanceLabel')}>
            <Text selectable className="text-base leading-6 text-ink">
              {card.nuance}
            </Text>
          </Section>
        ) : null}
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
              {example.sentence}
            </Text>
            <RomajiLine
              text={example.sentence}
              reading={example.reading ?? null}
              language={card.language}
              className="text-sm"
            />
            {example.translation ? (
              <Text selectable className="text-base text-inkMuted">
                {example.translation}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </Section>
  );
}
