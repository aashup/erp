# mobile

The Android/iOS client for ERP X: Expo SDK 55, React Native, expo-router. It uses the same API, permissions and menu as the web app in [`fe/`](../fe).

## Running

```bash
npm install
EXPO_PUBLIC_API_URL=https://your-api.example.com npm start
```

Without `EXPO_PUBLIC_API_URL` the app calls port 8000 on the computer running Expo. Release builds must set it, and should use `https`: Android blocks plain `http` in release builds.

```bash
npm run typecheck
npm test
```

Reading medicine names needs a build of the app that includes `modules/text-reader`: `npx expo run:android` or `npx expo run:ios`. In Expo Go that one button is hidden and everything else works.

## Layout

| Path | Purpose |
|---|---|
| `app/(auth)` | Login and company registration |
| `app/(app)/(tabs)` | Dashboard, POS and Menu tabs |
| `app/(app)/…` | Every other screen. Paths match `href` in `config/menuConfig.ts` and the web app's URLs |
| `api/` | One module per API area, copied from `fe/src/api` |
| `components/ui` | UI kit. Import from `@/components/ui` |
| `components/LineItemsEditor.tsx` | Item lines and totals for invoices and orders |
| `hooks/useMasters.ts` | Items, parties, godowns and batches from the phone's copy, for pickers |
| `lib/scan.ts` | Reads barcodes, GS1 codes and medicine QR codes, and finds the item |
| `components/scan/ItemScanner.tsx` | The camera scanner every item screen uses, with linking of unknown codes |
| `modules/text-reader` | Native module that reads printed names in a photo, on the phone |
| `lib/db.ts` | SQLite storage |
| `lib/outbox.ts` | Documents saved without a connection |
| `lib/sync.ts` | Sends the outbox, then downloads master data |
| `lib/axios.ts` | API client: token, financial year, saved copies, errors |
| `lib/crashReport.ts` | Sends crashes to the API. `components/CrashBoundary.tsx` wraps the app and each screen |
| `i18n/` | English to Hindi texts. `store/languageStore.ts` holds the choice |
| `lib/invoice.ts` | Line and tax arithmetic |
| `lib/print.ts` | Thermal and A4 printing and sharing |
| `testing/server.ts` | Fake API and role permissions for tests |

## Working offline

- **Reading:** the last answer to every GET is saved, so any page opened before opens again offline. Master data is downloaded by sync.
- **Saving:** only new POS bills, sales invoices, purchase invoices, payments and receipts can be saved offline, with `saveDocument()`. Everything else needs a connection.
- **No duplicates:** each of those documents has an id made on the phone, once per form. The API saves an id only once, so resending is safe.
- **Refused documents** stay on the Sync page with the server's reason until the user retries or deletes them.
- **Signing out** removes downloaded data but keeps unsent documents. They are sent when the same user signs in again.

## Conventions

- Dates in forms are local `YYYY-MM-DD`. Send document dates with `dateToUtcIso()` and read them with `apiDateToLocalDate()`, as the web app does.
- Keep typed numbers as text and convert with `toNumber()` when saving.
- Put `selectedFY?.id` in the query key of anything filtered by financial year. `ListScreen` already does.
- The API client shows a message for every failed action. Pass `{ silent: true }` if the screen shows its own.
- Hide actions the user may not perform with `<CanAccess permission="module.action">`.
- Show text with `tr('Delete {name}?', { name })`, taken from `useT()` in components, and add the Hindi to `i18n/hi.ts`; a test lists what is missing. Mark texts in constants with `msg()` and call `tr()` where they are shown. Never translate what is saved, or what a customer receives.
- Use `confirm()` before anything that cannot be undone.
