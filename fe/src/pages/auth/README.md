# auth

Public authentication screens, rendered inside [`AuthLayout`](../../components/layout/README.md). `AuthLayout` redirects to `/` once the user is authenticated.

| Page | Route | What it does | API | Notes |
|---|---|---|---|---|
| [`Login.tsx`](Login.tsx) | `/login` | Email/password form (zod). On success, merges `permissions` from the response into the user, calls `authStore.setAuth(user, token)`, then runs `bootstrapAllData()` to pull all company data into Dexie, then navigates to `/`. | `authApi.login` (sends `device_name: navigator.userAgent`), `GET /sync/pull` | Bootstrap errors are swallowed so that an offline first login still works. Because `setAuth` flips `isAuthenticated`, `AuthLayout` may redirect before the bootstrap finishes; the pull still runs in the background. |
| [`Register.tsx`](Register.tsx) | `/register` | Company and admin sign-up: company name, GSTIN, state (SlideSelect over `INDIAN_STATES`, which sets `state` and `state_code`), name, email, phone, password + confirmation. Logs in on success and navigates to `/`. | `authApi.register` | Does not call `bootstrapAllData()`. |
