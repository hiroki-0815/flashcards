// Native modules that can't run in Node get a real Node equivalent (not a dummy).
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID(),
}));

// Speech, haptics and the audio session are device hardware: record calls instead.
jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(() => Promise.resolve()),
  getAvailableVoicesAsync: jest.fn(() => Promise.resolve([])),
}));
jest.mock('expo-audio', () => ({ setAudioModeAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

// Drag-to-reorder (3.6): the drag gesture is native (Reanimated + gesture-handler) and can't run
// in Node. The list renders as a plain FlatList; rows, their Move up/down actions and the saves
// stay real.
jest.mock('react-native-reorderable-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { FlatList } = jest.requireActual<typeof import('react-native')>('react-native');
  let onReorder: ((drop: { from: number; to: number }) => void) | undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stands in for any list props
  function ReorderableList(props: any) {
    onReorder = props.onReorder;
    return React.createElement(FlatList, props);
  }
  return {
    __esModule: true,
    default: ReorderableList,
    useReorderableDrag: () => () => {},
    /** Tests: drop the item at `from` onto `to`, as a finished drag reports it. */
    __simulateDrop: (drop: { from: number; to: number }) => onReorder?.(drop),
  };
});

// Local notifications (Phase 7B P8): an in-memory notification system (src/lib/testNotifications.ts).
jest.mock('expo-notifications', () => jest.requireActual('@/lib/testNotifications').expoNotificationsMock);
// Each test file gets a fresh fake; tests that use it call fakeNotifications.reset() themselves.
