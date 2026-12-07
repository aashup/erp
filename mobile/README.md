# mobile

The React Native (Expo) Android/iOS client for the ERP. **Status: early scaffold.** The app entry point still shows the Expo starter screen. The only ERP code here is a permission-filtered menu ported from the web app, and it is not wired into the app yet.

The planned mobile stack (WatermelonDB offline storage, expo-router, NetInfo auto-sync) is described in the root [claude.md](../claude.md). None of it is installed yet.

## Running

```bash
cd mobile
npm install
npm start          # expo start (scan the QR code with Expo Go)
npm run android    # expo start --android
npm run ios        # expo start --ios
npm run web        # expo start --web
```

Versions: Expo SDK ~55, React Native 0.83, React 19.2, TypeScript ~5.9.

## Layout

| Path | Purpose |
|---|---|
| [index.ts](index.ts) | Registers `App` as the root component (`registerRootComponent`). |
| [App.tsx](App.tsx) | The Expo starter screen ("Open up App.tsx…"), not replaced yet. |
| [app.json](app.json) | Expo config: app name/slug `mobile`, portrait, icons, splash, Android adaptive icon. |
| [tsconfig.json](tsconfig.json) | Extends `expo/tsconfig.base`, `strict: true`. |
| `assets/` | App icon, splash, favicon and Android adaptive-icon layers. |
| [config/menuConfig.ts](config/menuConfig.ts) | `MenuItem` type and `MENU_CONFIG`, the module menu tree (Dashboard, Inventory, Parties, Users & Groups, Purchase, Sales, Accounting, Reports, Settings). Each item has an optional `requiredPermission` in `module.action` form (e.g. `inventory.view`). Mirrors `fe/src/config/menuConfig.ts`. |
| [hooks/usePermissions.ts](hooks/usePermissions.ts) | `hasPermission(perm)` checks `user.permissions` from the auth store. `getVisibleMenuItems(items)` recursively drops items the user can't see, and drops groups whose children all disappeared. |
| [store/authStore.ts](store/authStore.ts) | Zustand store with `user`, `token` and `isAuthenticated`, persisted to AsyncStorage (`setAuth`, `logout`, `updateUser`, `loadAuth`). |
| [components/PermissionBasedNavigation.tsx](components/PermissionBasedNavigation.tsx) | A reference component that renders the filtered menu as an indented list. The comments at the bottom show how to plug it into an expo-router Drawer or Tabs layout. |

## Known gaps before this compiles as an ERP client

- **Missing dependencies:** `zustand` and `@react-native-async-storage/async-storage` are imported but not listed in `package.json`.
- **Missing type module:** `@/types` (the `User` type) is imported, but there is no `types/` folder.
- **Missing path alias:** the `@/…` alias is used, but `tsconfig.json` doesn't define `paths`, so those imports won't resolve.
- **Not wired in:** `App.tsx` doesn't use any of the files above. There is no navigation, no login screen, no API client and no offline DB yet.
