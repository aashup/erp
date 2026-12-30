# ERP X for Mac

Native app in Swift with SwiftUI. No browser, HTML or JavaScript. What it does is in [`../SPEC.md`](../SPEC.md). Needs macOS 14 or later, Apple or Intel.

- `Sources/ERPCore`: everything without a screen (server, database, sync, bills, purchase, inventory, accounting, payroll).
- `Sources/ERPX`: the screens and receipt printing.
- `Tests/ERPCoreTests`: tests of the core, including one that every text in the code has a Hindi text in `../shared/hi.json`.

Data is in `~/Library/Application Support/com.erp.native/erp.sqlite`, readable only by the user. It also holds the sign-in token.

## Build

With Xcode 16 or later, in this folder:

```
swift test
./package.sh
```

This makes `dist/ERP X.app` and a `.dmg` for both kinds of Mac. Without a certificate they are not notarized: on another Mac, macOS blocks the first start until it is allowed under System Settings → Privacy & Security. Set `SIGN_ID` to sign with a Developer ID certificate.

`ERP_TEST_SERVER=http://… swift test` also sells and buys on that server. Use a test server with the demo data: real bills, invoices and stock entries are made.
