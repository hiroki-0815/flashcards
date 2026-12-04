// Task 4.6: reading words aloud. The phone's voices are mocked (jest.setup.ts); what is
// said, in which voice and how is checked through the calls to them.
import { setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';

import { pickVoice, speak, spokenForm } from './speech';

const voice = (identifier: string, language: string, quality = 'Default') => ({
  identifier,
  language,
  quality,
});

describe('pickVoice', () => {
  test('the exact language and region wins', () => {
    const voices = [voice('gb', 'en-GB'), voice('us', 'en-US'), voice('jp', 'ja-JP')];
    expect(pickVoice(voices, 'en-US')).toBe('us');
    expect(pickVoice(voices, 'ja-JP')).toBe('jp');
  });

  test('an Enhanced (downloaded) voice is preferred over the default one', () => {
    const voices = [voice('kyoko', 'ja-JP'), voice('kyoko-hq', 'ja-JP', 'Enhanced')];
    expect(pickVoice(voices, 'ja-JP')).toBe('kyoko-hq');
  });

  test('the right region beats a better voice of another region', () => {
    const voices = [voice('gb-hq', 'en-GB', 'Enhanced'), voice('us', 'en-US')];
    expect(pickVoice(voices, 'en-US')).toBe('us');
  });

  test('another region of the same language is used when the exact one is missing', () => {
    expect(pickVoice([voice('jp', 'ja-JP'), voice('au', 'en-AU')], 'en-US')).toBe('au');
  });

  test('a voice of another language is never picked (the system chooses instead)', () => {
    expect(pickVoice([voice('jp', 'ja-JP')], 'en-US')).toBeUndefined();
    expect(pickVoice([], 'ja-JP')).toBeUndefined();
  });

  test('language codes written differently (ja_JP, JA-jp) still match', () => {
    expect(pickVoice([voice('a', 'ja_JP')], 'ja-JP')).toBe('a');
    expect(pickVoice([voice('b', 'JA-jp')], 'ja-JP')).toBe('b');
  });

  test('"english" voices do not match "en" by prefix accident (en vs enx)', () => {
    expect(pickVoice([voice('x', 'enx-US')], 'en-US')).toBeUndefined();
  });
});

describe('spokenForm', () => {
  test('a Japanese word is said by its reading, so kanji are never read wrong', () => {
    expect(spokenForm('改札', 'かいさつ', 'ja')).toBe('かいさつ');
  });

  test('without a reading, the word itself is said', () => {
    expect(spokenForm('カメラ', null, 'ja')).toBe('カメラ');
    expect(spokenForm('改札', '   ', 'ja')).toBe('改札');
  });

  test('English has no reading field: the word itself is said', () => {
    expect(spokenForm('ticket gate', 'tikit geit', 'en')).toBe('ticket gate');
  });
});

describe('speak', () => {
  beforeEach(() => jest.clearAllMocks());

  test('says the text in the learning language and cuts off anything still playing', async () => {
    await speak('かいさつ', 'ja');
    expect(Speech.stop).toHaveBeenCalled();
    expect(jest.mocked(Speech.speak).mock.calls).toEqual([
      ['かいさつ', expect.objectContaining({ language: 'ja-JP' })],
    ]);
    // Stopped before speaking, so taps never pile up.
    expect(jest.mocked(Speech.stop).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(Speech.speak).mock.invocationCallOrder[0],
    );
  });

  test('English words use an English voice', async () => {
    await speak('ticket gate', 'en');
    expect(jest.mocked(Speech.speak).mock.calls[0][1]).toMatchObject({ language: 'en-US' });
  });

  test('plays even with the silent switch on (the learner tapped on purpose)', async () => {
    await speak('かいさつ', 'ja');
    expect(jest.mocked(Speech.speak).mock.calls[0][1]).toMatchObject({
      useApplicationAudioSession: true,
    });
    // Set once for the app (call may have happened in an earlier test of this file).
    expect(setAudioModeAsync).not.toHaveBeenCalledWith(
      expect.objectContaining({ playsInSilentMode: false }),
    );
  });

  test('empty text says nothing', async () => {
    await speak('  ', 'ja');
    expect(Speech.speak).not.toHaveBeenCalled();
  });

  test('a speech failure never breaks studying', async () => {
    jest.mocked(Speech.stop).mockRejectedValueOnce(new Error('no audio'));
    await expect(speak('かいさつ', 'ja')).resolves.toBeUndefined();
  });
});

describe('audio setup', () => {
  test('the app asks iOS to play in silent mode before the first word is said', async () => {
    jest.resetModules();
    const audio = jest.requireMock<typeof import('expo-audio')>('expo-audio');
    jest.mocked(audio.setAudioModeAsync).mockClear();
    const fresh = jest.requireActual<typeof import('./speech')>('./speech');
    await fresh.speak('かいさつ', 'ja');
    await fresh.speak('えき', 'ja');
    expect(jest.mocked(audio.setAudioModeAsync).mock.calls).toEqual([
      [{ playsInSilentMode: true }],
    ]);
  });
});
