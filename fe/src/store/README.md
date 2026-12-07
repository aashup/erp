# store

Zustand stores for client state. Each store reads its initial value from `localStorage` and writes back on change.

| File | Hook | State and actions | localStorage keys |
|---|---|---|---|
| [`authStore.ts`](authStore.ts) | `useAuthStore` | `user`, `token`, `isAuthenticated`, `isImpersonating`; `setAuth(user, token)`, `updateUser(user)`, `logout()`, `beginImpersonation(user, token)`, `endImpersonation()` | `user`, `token`, `impersonation_original_user`, `impersonation_original_token` |
| [`fyStore.ts`](fyStore.ts) | `useFYStore` | `selectedFY`, `allFYs`; `setSelectedFY`, `setAllFYs`, `clearFY` | `selectedFY` (JSON; axios reads it to inject `financial_year_id`) |
| [`dateStore.ts`](dateStore.ts) | `useDateStore` | `selectedDate` (YYYY-MM-DD "working date" picked in the Header); `setSelectedDate`, `resetToToday` | `selectedDate` |
| [`themeStore.ts`](themeStore.ts) | `useThemeStore` | `theme` (`light`/`dark`/`system`), `accent`, `surfaceLight`, `surfaceDark`, `fontFamily`, `fontSizeScale` (%), `showSidebar`; a setter for each plus `toggleTheme` (light → dark → system). Also exports the `AccentColor`, `SurfaceColor` and `FontFamily` types. | `theme`, `accent`, `surfaceLight`, `surfaceDark`, `fontFamily`, `fontSizeScale`, `showSidebar` |

Notes:
- `logout()` calls `clearLocalData()` (which wipes Dexie) without awaiting it, and removes the auth, FY, date and impersonation keys.
- Impersonation saves the admin's session under the `impersonation_original_*` keys, swaps in the target user's token, and restores the admin session on `endImpersonation()`.
- [`hooks/usePageTitle.ts`](../hooks/usePageTitle.ts) defines one more small store, `usePageTitleStore`.
