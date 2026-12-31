<?php

use App\Http\Controllers\Api\V1\AccountingGroupController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\ImpersonationController;
use App\Http\Controllers\Api\V1\BatchController;
use App\Http\Controllers\Api\V1\DocumentCounterController;
use App\Http\Controllers\Api\V1\BranchController;
use App\Http\Controllers\Api\V1\CompanyController;
use App\Http\Controllers\Api\V1\CompanySettingController;
use App\Http\Controllers\Api\V1\CrashReportController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\DepartmentController;
use App\Http\Controllers\Api\V1\DesignationController;
use App\Http\Controllers\Api\V1\EmployeeController;
use App\Http\Controllers\Api\V1\FinancialYearController;
use App\Http\Controllers\Api\V1\GodownController;
use App\Http\Controllers\Api\V1\InvoiceTemplateController;
use App\Http\Controllers\Api\V1\ItemController;
use App\Http\Controllers\Api\V1\ItemGroupController;
use App\Http\Controllers\Api\V1\LedgerController;
use App\Http\Controllers\Api\V1\OcrInvoiceController;
use App\Http\Controllers\Api\V1\PartyController;
use App\Http\Controllers\Api\V1\PaymentReceiptController;
use App\Http\Controllers\Api\V1\PayrollController;
use App\Http\Controllers\Api\V1\POSController;
use App\Http\Controllers\Api\V1\PublicInvoiceController;
use App\Http\Controllers\Api\V1\PurchaseInvoiceController;
use App\Http\Controllers\Api\V1\PurchaseOrderController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\RoleController;
use App\Http\Controllers\Api\V1\SalaryComponentDefinitionController;
use App\Http\Controllers\Api\V1\SalaryStructureController;
use App\Http\Controllers\Api\V1\SalesInvoiceController;
use App\Http\Controllers\Api\V1\SalesOrderController;
use App\Http\Controllers\Api\V1\StockLedgerController;
use App\Http\Controllers\Api\V1\SyncController;
use App\Http\Controllers\Api\V1\TallyImportController;
use App\Http\Controllers\Api\V1\ThermalTemplateController;
use App\Http\Controllers\Api\V1\UnitController;
use App\Http\Controllers\Api\V1\UserController;
use App\Http\Controllers\Api\V1\VoucherController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Public Routes
|--------------------------------------------------------------------------
*/
Route::post('/register', [AuthController::class, 'register']);
Route::post('/login', [AuthController::class, 'login']);

// Crashes in the web and mobile apps (no auth — the login page can crash too)
Route::post('/crash-reports', [CrashReportController::class, 'store'])->middleware('throttle:30,1');

// Public invoice share (no auth — WhatsApp/social preview)
Route::get('/public/invoices/{token}', [PublicInvoiceController::class, 'show']);

/*
|--------------------------------------------------------------------------
| Protected Routes (Sanctum)
|--------------------------------------------------------------------------
*/
Route::middleware('auth:sanctum')->group(function () {

    // Dashboard
    Route::get('/dashboard/stats', [DashboardController::class, 'stats']);
    Route::get('/dashboard/chart', [DashboardController::class, 'chart']);
    Route::get('/dashboard/collection', [DashboardController::class, 'collection']);

    // Auth
    Route::get('/me', [AuthController::class, 'me']);
    Route::put('/auth/profile', [AuthController::class, 'updateProfile']);
    Route::post('/auth/profile/avatar', [AuthController::class, 'uploadAvatar']);
    Route::put('/auth/password', [AuthController::class, 'updatePassword']);
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::post('/logout-all', [AuthController::class, 'logoutAll']);

    // Sync
    Route::post('/sync/push', [SyncController::class, 'push']);
    Route::get('/sync/pull', [SyncController::class, 'pull']);

    // Inventory
    Route::apiResource('units', UnitController::class);
    Route::apiResource('item-groups', ItemGroupController::class);
    Route::apiResource('items', ItemController::class);
    Route::post('items/{item}/barcodes', [ItemController::class, 'addBarcode']);
    Route::apiResource('godowns', GodownController::class);

    // Stock Ledger & Inventory Operations
    Route::get('stock-ledger', [StockLedgerController::class, 'index']);
    Route::get('stock-summary', [StockLedgerController::class, 'summary']);
    Route::post('stock-ledger/opening', [StockLedgerController::class, 'opening']);
    Route::post('stock-ledger/adjustment', [StockLedgerController::class, 'adjustment']);
    Route::post('stock-ledger/transfer', [StockLedgerController::class, 'transfer']);
    Route::get('stock-ledger/reorder-alerts', [StockLedgerController::class, 'reorderAlerts']);
    Route::get('items/{item}/movements', [StockLedgerController::class, 'itemMovements']);

    // Batches
    Route::get('batches', [BatchController::class, 'allBatches']);
    Route::get('batches/expiring', [BatchController::class, 'expiring']);
    Route::get('items/{item}/batches', [BatchController::class, 'index']);
    Route::post('items/{item}/batches', [BatchController::class, 'store']);
    Route::put('batches/{batch}', [BatchController::class, 'update']);
    Route::delete('batches/{batch}', [BatchController::class, 'destroy']);

    // Parties
    Route::get('parties/{party}/balance', [PartyController::class, 'balance']);
    Route::apiResource('parties', PartyController::class);

    // Branches
    Route::apiResource('branches', BranchController::class);

    // Users & Roles
    Route::apiResource('users', UserController::class);
    Route::apiResource('roles', RoleController::class);
    Route::get('permissions', [RoleController::class, 'permissions']);

    // Xtrox super-admin impersonation
    Route::post('admin/impersonate/{user}', [ImpersonationController::class, 'impersonate']);
    Route::delete('admin/impersonate/{user}', [ImpersonationController::class, 'stopImpersonating']);

    // Purchase
    Route::patch('purchase-orders/{purchase_order}/status', [PurchaseOrderController::class, 'updateStatus']);
    Route::post('purchase-orders/{purchase_order}/receive', [PurchaseOrderController::class, 'receive']);
    Route::apiResource('purchase-orders', PurchaseOrderController::class);
    Route::post('purchase-invoices/bulk-cancel', [PurchaseInvoiceController::class, 'bulkCancel']);
    Route::apiResource('purchase-invoices', PurchaseInvoiceController::class);
    Route::post('ocr/scan-invoice', [OcrInvoiceController::class, 'scan']);

    // Sales
    Route::patch('sales-orders/{sales_order}/status', [SalesOrderController::class, 'updateStatus']);
    Route::apiResource('sales-orders', SalesOrderController::class);
    Route::get('sales-invoices/{sales_invoice}/pdf', [SalesInvoiceController::class, 'pdf']);
    Route::get('sales-invoices/{sales_invoice}/html', [SalesInvoiceController::class, 'html']);
    Route::patch('sales-invoices/{sales_invoice}/status', [SalesInvoiceController::class, 'updateStatus']);
    Route::post('sales-invoices/bulk-cancel', [SalesInvoiceController::class, 'bulkCancel']);
    Route::apiResource('sales-invoices', SalesInvoiceController::class);

    // Company
    Route::get('companies/{company}', [CompanyController::class, 'show']);
    Route::put('companies/{company}', [CompanyController::class, 'update']);
    Route::post('companies/{company}/logo', [CompanyController::class, 'uploadLogo']);

    // Invoice Templates & Company Settings
    Route::get('invoice-templates', [InvoiceTemplateController::class, 'index']);
    Route::post('thermal-templates/load-defaults', [ThermalTemplateController::class, 'loadDefaults']);
    Route::patch('thermal-templates/{thermal_template}/set-default', [ThermalTemplateController::class, 'setDefault']);
    Route::apiResource('thermal-templates', ThermalTemplateController::class);
    Route::get('company-settings', [CompanySettingController::class, 'index']);
    Route::put('company-settings', [CompanySettingController::class, 'update']);

    // Financial Years
    Route::patch('financial-years/{financial_year}/set-current', [FinancialYearController::class, 'setCurrent']);
    Route::apiResource('financial-years', FinancialYearController::class);

    // Document Counters
    Route::get('document-counters', [DocumentCounterController::class, 'index']);
    Route::put('document-counters/{documentCounter}', [DocumentCounterController::class, 'update']);

    // Accounting
    Route::post('accounting-groups/load-defaults', [AccountingGroupController::class, 'loadDefaults']);
    Route::apiResource('accounting-groups', AccountingGroupController::class);
    Route::get('ledgers/{ledger}/balance', [LedgerController::class, 'balance']);
    Route::apiResource('ledgers', LedgerController::class);
    Route::apiResource('vouchers', VoucherController::class)->except(['update']);
    Route::get('payment-receipts/{payment_receipt}/journal', [PaymentReceiptController::class, 'journal']);
    Route::apiResource('payment-receipts', PaymentReceiptController::class)->except(['update']);

    // POS
    Route::get('pos/items', [POSController::class, 'items']);
    Route::post('pos/checkout', [POSController::class, 'checkout']);
    Route::post('pos/hold', [POSController::class, 'hold']);
    Route::get('pos/held', [POSController::class, 'heldList']);
    Route::delete('pos/held/{salesInvoice}', [POSController::class, 'deleteHeld']);
    Route::post('pos/quick-party', [POSController::class, 'quickParty']);

    // Payroll
    Route::apiResource('departments', DepartmentController::class);
    Route::apiResource('designations', DesignationController::class);
    Route::get('employees/{employee}/salary-structure', [EmployeeController::class, 'salaryStructure']);
    Route::post('employees/{employee}/salary-structure', [SalaryStructureController::class, 'storeForEmployee']);
    Route::get('employees/{employee}/advance-balance', [EmployeeController::class, 'advanceBalance']);
    Route::post('employees/{employee}/advance', [EmployeeController::class, 'payAdvance']);
    Route::apiResource('salary-structures', SalaryStructureController::class)->only(['show', 'update', 'destroy']);
    Route::apiResource('salary-component-definitions', SalaryComponentDefinitionController::class)->only(['index', 'store', 'update', 'destroy']);
    Route::apiResource('employees', EmployeeController::class);
    Route::post('payroll-runs/generate', [PayrollController::class, 'generate']);
    Route::patch('payroll-runs/{payrollRun}/approve', [PayrollController::class, 'approve']);
    Route::patch('payroll-runs/{payrollRun}/mark-paid', [PayrollController::class, 'markPaid']);
    Route::patch('payroll-runs/{payrollRun}/entries/{entry}', [PayrollController::class, 'updateEntry']);
    Route::get('payroll-runs/{payrollRun}/payslip/{employee}', [PayrollController::class, 'payslip']);
    Route::get('payroll-runs', [PayrollController::class, 'index']);
    Route::get('payroll-runs/{payrollRun}', [PayrollController::class, 'show']);
    Route::delete('payroll-runs/{payrollRun}', [PayrollController::class, 'destroy']);

    // Tally Import
    Route::prefix('tally')->group(function () {
        Route::get('test-connection', [TallyImportController::class, 'testConnection']);
        Route::get('test-odbc-connection', [TallyImportController::class, 'testOdbcConnection']);
        Route::get('fetch-groups', [TallyImportController::class, 'fetchGroups']);
        Route::get('fetch-ledgers', [TallyImportController::class, 'fetchLedgers']);
        Route::post('import-ledgers', [TallyImportController::class, 'importLedgers']);
        Route::get('fetch-stock-items', [TallyImportController::class, 'fetchStockItems']);
        Route::post('import-stock-items', [TallyImportController::class, 'importStockItems']);
        Route::post('import-vouchers', [TallyImportController::class, 'importVouchers']);
    });

    // Reports
    Route::get('reports/trial-balance', [ReportController::class, 'trialBalance']);
    Route::get('reports/profit-and-loss', [ReportController::class, 'profitAndLoss']);
    Route::get('reports/balance-sheet', [ReportController::class, 'balanceSheet']);
    Route::get('reports/party-ledger', [ReportController::class, 'partyLedger']);
    Route::get('reports/ledger-transactions', [ReportController::class, 'ledgerTransactions']);
    Route::get('reports/cash-book', [ReportController::class, 'cashBook']);
    Route::get('reports/bank-book', [ReportController::class, 'bankBook']);
    Route::get('reports/day-book', [ReportController::class, 'dayBook']);
    Route::get('reports/audit-trail/filters', [ReportController::class, 'auditTrailFilters']);
    Route::get('reports/audit-trail/export', [ReportController::class, 'auditTrailExport']);
    Route::get('reports/audit-trail', [ReportController::class, 'auditTrail']);
});
