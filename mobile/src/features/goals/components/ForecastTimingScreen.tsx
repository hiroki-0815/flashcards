// Development only (never in a release build), so not translated: times the memorization
// forecast on this phone for 100, 1,000 and 5,000-card libraries (docs/development-plan.md, M5).
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { ALL_WORD_CASES, timeAllWords, type AllWordsTiming } from '../allWordsTiming';
import { TIMING_CASES, timeCase, type TimingResult } from '../forecastTiming';

/** The longest time between two UI frames while measuring. */
function useFrameGaps() {
  const state = useRef({ running: false, last: 0, longest: 0 });
  // Frame times come from requestAnimationFrame itself (its timestamp argument).
  const tick = (at: number) => {
    const s = state.current;
    if (!s.running) return;
    if (s.last > 0) s.longest = Math.max(s.longest, at - s.last);
    s.last = at;
    requestAnimationFrame(tick);
  };
  return {
    start: () => {
      state.current = { running: true, last: 0, longest: 0 };
      requestAnimationFrame(tick);
    },
    stop: () => {
      state.current.running = false;
      return Math.round(state.current.longest);
    },
  };
}

export function ForecastTimingScreen() {
  const [results, setResults] = useState<TimingResult[]>([]);
  const [running, setRunning] = useState(false);
  const [allWords, setAllWords] = useState<AllWordsTiming[]>([]);
  const frameGaps = useFrameGaps();

  const runAllWords = async (fsrs: 'library' | 'lean') => {
    setRunning(true);
    setAllWords([]);
    for (const c of ALL_WORD_CASES) {
      const result = await timeAllWords(c, frameGaps, undefined, fsrs);
      setAllWords((r) => [...r, result]);
    }
    setRunning(false);
  };

  const run = async () => {
    setRunning(true);
    setResults([]);
    for (const c of TIMING_CASES) {
      const result = await timeCase(c, frameGaps);
      setResults((r) => [...r, result]);
    }
    setRunning(false);
  };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" className="bg-background flex-1">
      <View className="gap-3 p-4">
        <Text className="text-base text-ink">
          DEV: Memorization forecast timing (32 runs × up to 160 words, a year, in pieces).
          &quot;Freeze&quot; is the longest the screen went without a frame.
        </Text>
        <Pressable
          onPress={() => void run()}
          disabled={running}
          accessibilityRole="button"
          className="rounded-xl border border-dashed border-line px-4 py-3.5 active:bg-surface"
        >
          <Text className="text-base text-ink">{running ? 'Running…' : 'Run timings'}</Text>
        </Pressable>
        {(['library', 'lean'] as const).map((fsrs) => (
          <Pressable
            key={fsrs}
            testID={`run-all-word-timings-${fsrs}`}
            onPress={() => void runAllWords(fsrs)}
            disabled={running}
            accessibilityRole="button"
            className="rounded-xl border border-dashed border-line px-4 py-3.5 active:bg-surface"
          >
            <Text className="text-base text-ink">
              {running
                ? 'Running…'
                : `Run all-word plan timings (P4b, ${fsrs === 'lean' ? 'lean FSRS' : 'FSRS library'})`}
            </Text>
          </Pressable>
        ))}
        {running ? <ActivityIndicator /> : null}
        {allWords.map((r) => (
          <Text key={r.label} className="font-mono text-sm text-ink">
            {`[${r.fsrs}] ${r.label}: recommend ${r.recommendMs} ms (freeze ${r.recommendFreezeMs} ms; ${r.forecasts} daily times, ${r.runs} runs, ${r.runDays} run-days) → ${r.minutes ?? 'none'} min, likely day ${r.likely ?? '—'}, late day ${r.late ?? '—'}; less time ${r.lessMs} ms; deadline ${r.deadlineMs} ms (${r.deadlineVerdict}); again ${r.repeatMs} ms`}
          </Text>
        ))}
        {results.map((r) => (
          <Text key={`${r.library}-${r.goal}`} className="font-mono text-sm text-ink">
            {`library ${r.library}, goal ${r.goal}: load ${r.loadMs} ms, forecast ${r.totalMs} ms, freeze ${r.longestFreezeMs} ms (90%: ${r.likely ?? 'none'}); deadline check ${r.checkMs} ms (${r.checkSimulations} simulations), freeze ${r.checkFreezeMs} ms; again ${r.repeatMs} ms; plan ${r.planMs} ms (${r.planSimulations} simulations, ${r.planMinutes} min), freeze ${r.planFreezeMs} ms; one choice less ${r.adjustMs} ms; its outlook ${r.outlookMs} ms; provisional record ${r.provisionalMs} ms; weak record plan ${r.weakPlanMs} ms, then its explanation ${r.weakExplainMs} ms`}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}
