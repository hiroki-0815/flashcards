import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { flattenTree } from '@/features/library/folderTree';
import { useLibraryOverview } from '@/features/library/useFolders';
import type { StudyScope } from '@/features/study/studyScope';
import { now } from '@/lib/clock';
import { isAppError, type AppErrorCode } from '@/lib/errors';
import { goBackOr } from '@/lib/navigation';
import { showToast } from '@/lib/toast';
import colors from '@/theme/colors';

import { addDays, daysBetween, toDayKey, type DayKey } from '../goalPlan';
import { useGoalActions, useGoalPreview, useSavedGoal } from '../useGoals';
import { useFormatDay } from './useFormatDay';

const PRESETS = [
  { days: 7, label: 'goals.oneWeek' },
  { days: 14, label: 'goals.twoWeeks' },
  { days: 30, label: 'goals.oneMonth' },
] as const;

const sameScope = (a: StudyScope, b: StudyScope) =>
  a.kind === b.kind && (a.kind === 'library' || a.folderId === (b as typeof a).folderId);

// Full class names so Tailwind keeps them; deeper levels share the last indent.
const INDENT = ['pl-4', 'pl-10', 'pl-16', 'pl-[88px]', 'pl-[112px]'];

/**
 * Sets or edits the study goal: which cards, and by when. Shows how many new cards a day that
 * means before saving. Works without AI or network.
 */
export function GoalFormScreen() {
  const { t } = useTranslation();
  const formatDay = useFormatDay();
  const saved = useSavedGoal();
  const { save, remove } = useGoalActions();
  const { inboxCount, folders } = useLibraryOverview();
  const today = toDayKey(now());

  const [scope, setScope] = useState<StudyScope>(() => saved?.scope ?? { kind: 'library' });
  const [deadline, setDeadline] = useState<DayKey>(() =>
    saved && saved.deadline >= today ? saved.deadline : addDays(today, 13),
  );
  const [error, setError] = useState<AppErrorCode | null>(null);
  const preview = useGoalPreview(scope, deadline);
  const days = daysBetween(today, deadline) + 1;

  const places: { scope: StudyScope; name: string; count: number; depth: number; icon: 'albums-outline' | 'file-tray-outline' | 'folder-outline' }[] = [
    {
      scope: { kind: 'library' },
      name: t('goals.allCards'),
      count: inboxCount + folders.reduce((sum, f) => sum + f.cardCount, 0),
      depth: 0,
      icon: 'albums-outline',
    },
    {
      scope: { kind: 'folder', folderId: null },
      name: t('library.inboxTitle'),
      count: inboxCount,
      depth: 0,
      icon: 'file-tray-outline',
    },
    ...flattenTree(folders).map((f) => ({
      scope: { kind: 'folder', folderId: f.id } as StudyScope,
      name: f.name,
      count: f.cardCount,
      depth: f.depth,
      icon: 'folder-outline' as const,
    })),
  ];

  const submit = () => {
    try {
      save(scope, deadline);
      showToast(t('goals.saved'));
      goBackOr('/');
    } catch (e) {
      if (!isAppError(e)) throw e;
      setError(e.code);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: saved ? t('goals.editTitle') : t('goals.newTitle'),
          headerLeft: () => (
            <Pressable onPress={() => goBackOr('/')} hitSlop={12} accessibilityRole="button">
              <Text className="text-base text-ink">{t('common.close')}</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={submit} hitSlop={12} accessibilityRole="button">
              <Text className="text-base font-semibold text-ink">{t('goals.save')}</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        className="flex-1 bg-field"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4 pb-16"
      >
        {error ? (
          <Text accessibilityRole="alert" className="text-base text-danger">
            {t(`errors.${error}`)}
          </Text>
        ) : null}

        <View className="gap-2">
          <Text accessibilityRole="header" className="px-1 text-sm font-semibold uppercase text-inkMuted">
            {t('goals.whatLabel')}
          </Text>
          <View className="overflow-hidden rounded-xl bg-surface">
            {places.map((place, i) => {
              const selected = sameScope(place.scope, scope);
              return (
                <View key={place.scope.kind === 'library' ? 'all' : (place.scope.folderId ?? 'inbox')}>
                  {i > 0 ? <View className="ml-12 h-px bg-line" /> : null}
                  <Pressable
                    testID="goal-place"
                    onPress={() => {
                      setScope(place.scope);
                      setError(null);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={place.name}
                    accessibilityHint={t('library.cardCount', { count: place.count })}
                    className={`flex-row items-center gap-3 py-3.5 pr-4 active:bg-field ${INDENT[Math.min(place.depth, INDENT.length - 1)]}`}
                  >
                    <Ionicons name={place.icon} size={22} color={colors.inkMuted} />
                    <Text className="flex-1 text-lg text-ink" numberOfLines={1}>
                      {place.name}
                    </Text>
                    <Text className="text-base text-inkMuted">{place.count}</Text>
                    <Ionicons
                      name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      size={24}
                      color={selected ? colors.ink : colors.subtle}
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>

        <View className="gap-3">
          <Text accessibilityRole="header" className="px-1 text-sm font-semibold uppercase text-inkMuted">
            {t('goals.byWhenLabel')}
          </Text>
          <View className="flex-row gap-2">
            {PRESETS.map((preset) => {
              const key = addDays(today, preset.days - 1);
              const selected = key === deadline;
              return (
                <Pressable
                  key={preset.days}
                  onPress={() => {
                    setDeadline(key);
                    setError(null);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  className={`flex-1 items-center rounded-full py-2.5 active:opacity-70 ${selected ? 'bg-ink' : 'bg-surface'}`}
                >
                  <Text className={`text-base ${selected ? 'font-semibold text-surface' : 'text-ink'}`}>
                    {t(preset.label)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View className="flex-row items-center gap-3 rounded-xl bg-surface px-3 py-3">
            <Pressable
              onPress={() => setDeadline(addDays(deadline, -1))}
              disabled={deadline <= today}
              accessibilityRole="button"
              accessibilityLabel={t('goals.earlier')}
              accessibilityState={{ disabled: deadline <= today }}
              hitSlop={8}
              className={deadline <= today ? 'opacity-30' : 'active:opacity-50'}
            >
              <Ionicons name="remove-circle-outline" size={30} color={colors.ink} />
            </Pressable>
            <View className="flex-1 items-center">
              <Text testID="goal-deadline" className="text-lg font-semibold text-ink">
                {t('goals.deadline', { date: formatDay(deadline) })}
              </Text>
              <Text className="text-sm text-inkMuted">{t('goals.daysLeft', { count: days })}</Text>
            </View>
            <Pressable
              onPress={() => setDeadline(addDays(deadline, 1))}
              accessibilityRole="button"
              accessibilityLabel={t('goals.later')}
              hitSlop={8}
              className="active:opacity-50"
            >
              <Ionicons name="add-circle-outline" size={30} color={colors.ink} />
            </Pressable>
          </View>
        </View>

        {preview.total > 0 ? (
          <View className="gap-1 px-1">
            <Text testID="goal-preview" className="text-base text-ink">
              {preview.dailyNew > 0
                ? t('goals.preview', { count: preview.dailyNew, total: preview.total })
                : t('goals.previewDone')}
            </Text>
            {preview.dailyNew > 0 && days >= 5 ? (
              <Text className="text-sm text-inkMuted">{t('goals.previewHint')}</Text>
            ) : null}
          </View>
        ) : null}

        {saved ? (
          <Pressable
            onPress={() => {
              remove();
              showToast(t('goals.removed'));
              goBackOr('/');
            }}
            accessibilityRole="button"
            className="items-center rounded-xl bg-surface py-3.5 active:opacity-70"
          >
            <Text className="text-base text-danger">{t('goals.remove')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </>
  );
}
