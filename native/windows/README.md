# ERP X for Windows

Native app in C# with WinUI 3. No browser, HTML or JavaScript. What it does is in [`../SPEC.md`](../SPEC.md).

- `Erp.Core`: everything without a screen (server, database, sync, bills, purchase, inventory, accounting, payroll). Runs on any system.
- `Erp.Core.Tests`: its tests, including one that every text in the code has a Hindi text in `../shared/hi.json`.
- `Erp.App`: the screens and receipt printing. Written in C# without XAML files, so that the code can be compile-checked without Windows.
- `installer.iss`: Inno Setup script; installs for one user, without an administrator.
- `try-app.ps1`: used by the GitHub build. Installs the app, opens it, checks the sign-in page and saves a screenshot.
- `test-server.ps1`, `try-screens.ps1`: used by the GitHub build. A temporary server with the demo data, and a tour of every screen that checks its title and rows and saves pictures.

Data is in `%LOCALAPPDATA%\com.erp.native` (`erp.db`, and `errors.log` for unexpected errors). Uninstalling keeps it.

## Build

Run the GitHub workflow **Windows native app** and download `ERP-X-Setup.exe` from it. Or on Windows, with the .NET 10 SDK and Inno Setup 6, in this folder:

```
dotnet test Erp.Core.Tests
dotnet publish Erp.App -c Release -o dist/app
iscc installer.iss
```

## Test on a Mac or Linux

```
dotnet test Erp.Core.Tests
dotnet build Erp.App -p:WindowsAppSDKSelfContained=false -p:EnableMsixTooling=false -p:AppxGeneratePriEnabled=false
```

The second command only checks that the code compiles; the result does not run.
With `ERP_TEST_SERVER=http://…` the tests also sell, buy and cancel on that server. Use a test server with the demo data: real bills, purchase invoices, orders, vendors, batches, account groups, ledgers, vouchers, payments, employees and a payroll are made. Every run uses up one month of 2025 for the payroll, because approved runs cannot be deleted.

## Not tested yet

The GitHub build signs in and opens every screen, but uses none of them. Not checked: dialogs and forms, how fast long lists scroll and whether they keep their place after a sync, theme and accent changes, shortcuts, and printing on 58 and 80 mm paper. The installer is not signed, so Windows warns when it is opened.
