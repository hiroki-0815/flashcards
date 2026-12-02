// Behaviour of our i18next configuration (not of i18next itself).
import type { TFunction } from 'i18next';

import { createI18n } from './createI18n';

/** Test-only keys outside the typed dictionaries. */
const untyped = (t: TFunction) => t as unknown as (key: string, options?: object) => string;

describe('createI18n', () => {
  test('English and Japanese instances show text in their language', () => {
    expect(createI18n('en').t('home.greeting')).toBe('Hello!');
    expect(createI18n('ja').t('home.greeting')).toBe('こんにちは！');
  });

  test('text is ready immediately after creation (no blank first screen)', () => {
    const i18n = createI18n('ja');
    expect(i18n.isInitialized).toBe(true);
    expect(i18n.t('home.tagline')).not.toBe('home.tagline');
  });

  test('a language without translations falls back to English, not to raw keys', () => {
    const i18n = createI18n('ja');
    expect(i18n.t('home.greeting', { lng: 'fr' })).toBe('Hello!');
  });

  test('a text missing in Japanese falls back to the English text', () => {
    const i18n = createI18n('ja');
    i18n.addResource('en', 'translation', 'test.onlyEnglish', 'Only in English');
    expect(untyped(i18n.t)('test.onlyEnglish')).toBe('Only in English');
  });

  test('inserted vocabulary is shown as-is, not HTML-escaped (e.g. "R&B", "<3")', () => {
    const i18n = createI18n('en');
    i18n.addResource('en', 'translation', 'test.saved', 'Saved {{term}}');
    expect(untyped(i18n.t)('test.saved', { term: 'R&B <3' })).toBe('Saved R&B <3');
  });

  test('English uses singular/plural forms; Japanese uses one form for any count', () => {
    const enI18n = createI18n('en');
    enI18n.addResource('en', 'translation', 'test.cards_one', '{{count}} card');
    enI18n.addResource('en', 'translation', 'test.cards_other', '{{count}} cards');
    expect(untyped(enI18n.t)('test.cards', { count: 1 })).toBe('1 card');
    expect(untyped(enI18n.t)('test.cards', { count: 0 })).toBe('0 cards');
    expect(untyped(enI18n.t)('test.cards', { count: 12 })).toBe('12 cards');

    const jaI18n = createI18n('ja');
    jaI18n.addResource('ja', 'translation', 'test.cards_other', '{{count}}枚');
    expect(untyped(jaI18n.t)('test.cards', { count: 1 })).toBe('1枚');
    expect(untyped(jaI18n.t)('test.cards', { count: 12 })).toBe('12枚');
  });
});
