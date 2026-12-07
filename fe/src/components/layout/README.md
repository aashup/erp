# layout

The application shell rendered around routed pages (see the routes in [`App.tsx`](../../App.tsx)).

| Component | Props | Purpose |
|---|---|---|
| [`AppLayout`](AppLayout.tsx) | none (route element, renders `<Outlet/>`) | Shell for every protected route. Redirects to `/login` when unauthenticated. Calls `useFinancialYear()` once to load and auto-select the FY. If the stored user has no `permissions`, re-fetches them via `authApi.me()`. Shows an amber **impersonation banner** with "Exit Impersonation" (`usersApi.revokeImpersonation` → `endImpersonation()` → `/users`). Renders `Sidebar`, `Header`, `<main>` and `Footer`; the sidebar can be hidden via `themeStore.showSidebar`. |
| [`AuthLayout`](AuthLayout.tsx) | none (route element) | Centred card layout for `/login` and `/register` with a light/dark toggle. Redirects to `/` when already authenticated. |
| [`Header`](Header.tsx) | `onMobileMenuToggle?()` | Top bar containing: **working-date picker** (`dateStore`; prev/next day and calendar, clamped to the selected FY's start/end, plus "today"); **FY selector** (switching calls `setSelectedFY`, resets the working date to FY start and invalidates every React Query cache except `financial-years`); sidebar show/hide; **Open POS** button; fullscreen toggle; theme cycle (light → dark → system); **sync button** showing online/offline, pending count and spinner (`useSync().doSync`); user menu (Settings → `/settings/base`, Logout → `authApi.logout()` + `authStore.logout()`). |
| [`Sidebar`](Sidebar.tsx) | `mobileOpen?`, `onClose?`, `sidebarVisible?` | Renders [`MENU_CONFIG`](../../config/README.md) filtered by `usePermissions().getVisibleMenuItems`. Maps string icon names to lucide icons, has collapsible groups, highlights the active route, shows company initial and name, and works as a mobile overlay. |
| [`Footer`](Footer.tsx) | none | Fixed footer with a copyright line ("XTROX") and a live clock that ticks every second. |
