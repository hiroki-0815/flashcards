// Requirement (Task 2.0): the app follows the phone's language; unsupported → English.
import { resolveLanguage } from './resolveLanguage';

describe('resolveLanguage', () => {
  test('a phone set to Japanese shows the app in Japanese', () => {
    expect(resolveLanguage(['ja'])).toBe('ja');
  });

  test('regional variants count as their language (ja-JP, en-GB, en-US)', () => {
    expect(resolveLanguage(['ja-JP'])).toBe('ja');
    expect(resolveLanguage(['en-GB'])).toBe('en');
    expect(resolveLanguage(['en-US'])).toBe('en');
  });

  test("the phone's preference order wins when both languages are listed", () => {
    expect(resolveLanguage(['ja', 'en'])).toBe('ja');
    expect(resolveLanguage(['en', 'ja'])).toBe('en');
  });

  test('an unsupported first language is skipped for the next supported one', () => {
    // e.g. a French learner who also listed Japanese in iOS Settings
    expect(resolveLanguage(['fr', 'ja'])).toBe('ja');
  });

  test('only unsupported languages → English', () => {
    expect(resolveLanguage(['fr', 'de', 'zh-Hans'])).toBe('en');
  });

  test('no usable information (empty list, missing codes) → English', () => {
    expect(resolveLanguage([])).toBe('en');
    expect(resolveLanguage([null, undefined, '', '  '])).toBe('en');
  });

  test('a language that merely starts with "ja" (Javanese "jv"/"jav") is not Japanese', () => {
    expect(resolveLanguage(['jav'])).toBe('en');
    expect(resolveLanguage(['jv-ID'])).toBe('en');
  });

  test('codes are matched regardless of case and separator style', () => {
    expect(resolveLanguage(['JA'])).toBe('ja');
    expect(resolveLanguage(['ja_JP'])).toBe('ja');
  });
});
