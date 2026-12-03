// Requirement (Task 2.1): five tabs; the center "+" opens the new-card screen from any tab
// instead of becoming a tab of its own. Renders the real tab layout with Expo Router.
import { fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Stack } from 'expo-router';
import { Text } from 'react-native';

import TabsLayout from '@/app/(tabs)/_layout';
import '@/lib/i18n';

const page = (label: string) =>
  function Page() {
    return <Text>{label}</Text>;
  };

async function renderApp(initialUrl = '/') {
  await renderRouter(
    {
      _layout: () => <Stack />,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': page('today screen'),
      '(tabs)/library': page('library screen'),
      '(tabs)/add': page('add tab must never show'),
      '(tabs)/search': page('search screen'),
      '(tabs)/settings': page('settings screen'),
      'card/new': page('new card screen'),
    },
    { initialUrl },
  );
}

describe('tab navigation', () => {
  test('the app opens on the Today tab', async () => {
    await renderApp();
    expect(screen).toHavePathname('/');
    expect(screen.getByText('today screen')).toBeTruthy();
  });

  test('tapping a tab shows that tab', async () => {
    await renderApp();
    await fireEvent.press(screen.getByRole('button', { name: /Library/ }));
    expect(screen).toHavePathname('/library');
  });

  test('"+" opens the new-card screen, never an empty "add" tab', async () => {
    await renderApp('/library');
    await fireEvent.press(screen.getByLabelText('Add card'));
    expect(screen).toHavePathname('/card/new');
    expect(screen.queryByText('add tab must never show')).toBeNull();
  });
});
