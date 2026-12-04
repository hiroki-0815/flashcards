---
paths:
  - "mobile/src/**/*.tsx"
  - "mobile/tailwind.config.js"
---

# Styling

- Style with NativeWind `className` only.
- Do not use `StyleSheet.create`, inline `style` objects, or other styling libraries.
- Exception: values Tailwind cannot express (e.g. Reanimated animated styles). Add a comment explaining why.
- Put shared design tokens (colors, fonts, spacing) in `tailwind.config.js` under `theme.extend`. Do not hard-code values.
- Scrollable screens under a native header (`ScrollView`, `FlatList`) set `contentInsetAdjustmentBehavior="automatic"`: the iOS header is translucent and otherwise covers the top of the content. Exception: a drag-to-reorder list that starts right under the header (e.g. a folder's subfolders) uses `"never"` plus top padding of `useHeaderHeight()` (`src/lib/headerHeight.ts`): picking a row up scrolls it to offset 0 and ignores the inset.
- For pop-up screens, use an Expo Router route with `presentation: 'modal'` (declared in `src/app/_layout.tsx`), not React Native's `Modal`: a `Modal` opened over another modal screen is laid out wrongly on iOS (its top hidden). To return a choice to the opening screen, use a small request/answer helper like `features/library/folderPick.ts`.
- Don't use `automaticallyAdjustKeyboardInsets` on scroll views under a native header: when a field gets focus it scrolls the first rows under the translucent header. Wrap the scroll view in `KeyboardAvoidingView` (`behavior="padding"` on iOS) instead.
