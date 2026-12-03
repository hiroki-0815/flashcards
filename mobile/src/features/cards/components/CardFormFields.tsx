import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { TextField, type TextFieldRef } from '@/components/ui/TextField';
import colors from '@/theme/colors';

import type { CardForm } from '../useCardForm';

/** Where a new card will be saved; `onPress` lets the user choose another place. */
export type Destination = { name: string; isInbox: boolean; onPress?: () => void };

type Props = {
  form: CardForm;
  /** Shown as the first row when adding a card; omitted when editing. */
  destination?: Destination;
};

/** The fields of the card form. The screen owns the Save button (in the header). */
export function CardFormFields({ form, destination }: Props) {
  const { t } = useTranslation();
  const { values, error } = form;
  const readingRef = useRef<TextFieldRef>(null);
  const meaningRef = useRef<TextFieldRef>(null);

  return (
    // Shrinks the form above the keyboard. (Not ScrollView's automaticallyAdjustKeyboardInsets:
    // under the translucent iOS header it scrolls the first rows out of sight on focus.)
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      className="flex-1"
    >
      <ScrollView
        className="flex-1 bg-surface"
        contentContainerClassName="gap-5 p-5 pb-16"
        // iOS draws the header over the content (translucent bar); let it push the form below.
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        {destination ? (
          <Pressable
            onPress={destination.onPress}
            disabled={!destination.onPress}
            accessibilityRole="button"
            accessibilityLabel={t('cardForm.saveTo', { name: destination.name })}
            accessibilityHint={destination.onPress ? t('cardForm.saveToHint') : undefined}
            className="flex-row items-center gap-2 self-start rounded-full bg-field px-4 py-2 active:opacity-60"
          >
            <Ionicons
              name={destination.isInbox ? 'file-tray-outline' : 'folder-outline'}
              size={18}
              color={colors.ink}
            />
            <Text className="text-base text-ink">
              {t('cardForm.saveTo', { name: destination.name })}
            </Text>
            {destination.onPress ? (
              <Ionicons name="chevron-down" size={16} color={colors.inkMuted} />
            ) : null}
          </Pressable>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" className="text-base text-danger">
            {error === 'unexpected' ? t('common.unexpectedError') : t(`errors.${error}`)}
          </Text>
        ) : null}

        <TextField
          label={t('cardForm.termLabel')}
          placeholder={t('cardForm.termPlaceholder')}
          value={values.term}
          onChangeText={(v) => form.setField('term', v)}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => readingRef.current?.focus()}
          className="text-xl"
        />
        <TextField
          ref={readingRef}
          label={t('cardForm.readingLabel')}
          placeholder={t('cardForm.readingPlaceholder')}
          value={values.reading}
          onChangeText={(v) => form.setField('reading', v)}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => meaningRef.current?.focus()}
        />
        <TextField
          ref={meaningRef}
          label={t('cardForm.meaningLabel')}
          placeholder={t('cardForm.meaningPlaceholder')}
          value={values.meaning}
          onChangeText={(v) => form.setField('meaning', v)}
        />

        <View className="gap-3">
          <Text className="text-sm font-medium text-inkMuted">{t('cardForm.examplesLabel')}</Text>
          {values.examples.map((example, index) => (
            <View key={example.key} className="flex-row items-start gap-2">
              <View className="flex-1 gap-2">
                <TextField
                  accessibilityLabel={t('cardForm.exampleJaLabel', { number: index + 1 })}
                  placeholder={t('cardForm.exampleJaPlaceholder')}
                  value={example.sentence}
                  onChangeText={(v) => form.setExample(example.key, 'sentence', v)}
                  multiline
                  className="min-h-0"
                />
                <TextField
                  accessibilityLabel={t('cardForm.exampleEnLabel', { number: index + 1 })}
                  placeholder={t('cardForm.exampleEnPlaceholder')}
                  value={example.translation}
                  onChangeText={(v) => form.setExample(example.key, 'translation', v)}
                  multiline
                  className="min-h-0"
                />
              </View>
              <Pressable
                onPress={() => form.removeExample(example.key)}
                accessibilityRole="button"
                accessibilityLabel={t('cardForm.removeExample', { number: index + 1 })}
                hitSlop={8}
                className="mt-3 active:opacity-50"
              >
                <Ionicons name="close-circle" size={22} color={colors.subtle} />
              </Pressable>
            </View>
          ))}
          <Pressable
            onPress={form.addExample}
            accessibilityRole="button"
            className="flex-row items-center gap-1 self-start py-1 active:opacity-50"
          >
            <Ionicons name="add" size={18} color={colors.ink} />
            <Text className="text-base text-ink">{t('cardForm.addExample')}</Text>
          </Pressable>
        </View>

        <TextField
          label={t('cardForm.notesLabel')}
          placeholder={t('cardForm.notesPlaceholder')}
          value={values.notes}
          onChangeText={(v) => form.setField('notes', v)}
          multiline
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
