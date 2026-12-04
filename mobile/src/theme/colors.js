// Design tokens: the single source of colors. Tailwind classes use them via tailwind.config.js
// (e.g. `text-ink`, `bg-surface`); APIs that need raw values (navigation options) import them.
// Plain CommonJS so tailwind.config.js can require it.
module.exports = {
  ink: '#0f172a', // primary text, primary buttons (slate-900)
  inkMuted: '#64748b', // secondary text (slate-500)
  subtle: '#94a3b8', // inactive icons, hints (slate-400)
  line: '#e2e8f0', // borders, dividers (slate-200)
  surface: '#ffffff', // backgrounds
  field: '#f1f5f9', // input backgrounds (slate-100)
  danger: '#dc2626', // error text, the "Again" answer (red-600)
  // The last answer given to a card (labels in card lists).
  gradeHard: '#d97706', // amber-600
  gradeGood: '#16a34a', // green-600
  gradeEasy: '#2563eb', // blue-600
};
