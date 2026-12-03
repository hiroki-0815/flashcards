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
- Scrollable screens under a native header (`ScrollView`, `FlatList`) set `contentInsetAdjustmentBehavior="automatic"`: the iOS header is translucent and otherwise covers the top of the content.
