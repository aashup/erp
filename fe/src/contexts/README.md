# contexts

React context providers.

| File | Exports | What it does |
|---|---|---|
| [`ThemeContext.tsx`](ThemeContext.tsx) | `ThemeProvider`, `useTheme()` | Wraps the whole app in [`main.tsx`](../main.tsx). It reads the persisted settings from [`themeStore`](../store/README.md) and applies them to `document.documentElement`: (1) resolves `theme` (`light`/`dark`/`system`, following `prefers-color-scheme` live) into `resolvedTheme` and toggles the `dark` class; (2) overrides `--color-primary-50…900` from the chosen **accent** palette (blue, emerald, violet, rose, amber, teal, indigo, pink); (3) overrides `--color-gray-*` from the chosen **surface** palette, which is separate for light (gray/cream/sky/sage/lavender) and dark (gray/slate/zinc/neutral/stone); (4) sets `--font-family` and `--font-size-scale`. `useTheme()` returns those values plus the store setters and `toggleTheme`, and throws outside the provider. Used by `AuthLayout`, `Header` and `settings/Theme`. |
