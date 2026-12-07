<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AccountingGroup;
use App\Models\Batch;
use App\Models\Branch;
use App\Models\FinancialYear;
use App\Models\Godown;
use App\Models\Item;
use App\Models\ItemGroup;
use App\Models\Ledger;
use App\Models\Party;
use App\Models\PaymentReceipt;
use App\Models\PoLine;
use App\Models\PurchaseInvoice;
use App\Models\PurchaseInvoiceLine;
use App\Models\PurchaseOrder;
use App\Models\SalesInvoice;
use App\Models\SalesInvoiceLine;
use App\Models\SalesOrder;
use App\Models\SoLine;
use App\Models\Unit;
use App\Models\Voucher;
use App\Models\VoucherLine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SyncController extends Controller
{
    /**
     * Models that have a direct company_id column (BelongsToCompany trait).
     */
    private array $companyModels = [
        'items' => Item::class,
        'parties' => Party::class,
        'godowns' => Godown::class,
        'branches' => Branch::class,
        'item_groups' => ItemGroup::class,
        'units' => Unit::class,
        'financial_years' => FinancialYear::class,
        'accounting_groups' => AccountingGroup::class,
        'ledgers' => Ledger::class,
        'purchase_orders' => PurchaseOrder::class,
        'purchase_invoices' => PurchaseInvoice::class,
        'sales_orders' => SalesOrder::class,
        'sales_invoices' => SalesInvoice::class,
        'vouchers' => Voucher::class,
        // 'payment_receipts' => PaymentReceipt::class,
    ];

    /**
     * Models without a direct company_id — scoped through parent relationship.
     * Format: 'api_table' => [ModelClass, 'parentRelationName']
     */
    private array $lineModels = [
        'batches' => [Batch::class,              'item'],
        'po_lines' => [PoLine::class,             'purchaseOrder'],
        'so_lines' => [SoLine::class,             'salesOrder'],
        'purchase_invoice_lines' => [PurchaseInvoiceLine::class, 'purchaseInvoice'],
        'sales_invoice_lines' => [SalesInvoiceLine::class,   'salesInvoice'],
        'voucher_lines' => [VoucherLine::class,        'voucher'],
    ];

    /**
     * Permission module that guards each pushable table.
     * A new record needs "{module}.create", an existing one "{module}.edit".
     */
    private array $tableModules = [
        'items' => 'inventory',
        'godowns' => 'inventory',
        'item_groups' => 'inventory',
        'units' => 'inventory',
        'batches' => 'inventory',
        'parties' => 'party',
        'branches' => 'branch',
        'financial_years' => 'accounting',
        'accounting_groups' => 'accounting',
        'ledgers' => 'accounting',
        'vouchers' => 'accounting',
        'voucher_lines' => 'accounting',
        'purchase_orders' => 'purchase',
        'po_lines' => 'purchase',
        'purchase_invoices' => 'purchase',
        'purchase_invoice_lines' => 'purchase',
        'sales_orders' => 'sales',
        'so_lines' => 'sales',
        'sales_invoices' => 'sales',
        'sales_invoice_lines' => 'sales',
    ];

    public function push(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'changes' => 'required|array',
            'changes.*.table' => 'required|string',
            'changes.*.records' => 'required|array',
            'changes.*.records.*.id' => 'required|string|max:36',
        ]);

        $user = $request->user();
        $companyId = $user->company_id;

        $synced = 0;
        $failed = [];

        foreach ($validated['changes'] as $change) {
            $table = $change['table'];
            $isCompanyModel = isset($this->companyModels[$table]);

            if (! $isCompanyModel && ! isset($this->lineModels[$table])) {
                continue;
            }

            $modelClass = $isCompanyModel ? $this->companyModels[$table] : $this->lineModels[$table][0];

            foreach ($change['records'] as $record) {
                try {
                    $existing = $modelClass::withoutGlobalScopes()->find($record['id']);

                    // Every record must end up inside the caller's company
                    if ($isCompanyModel) {
                        if ($existing && $existing->company_id !== $companyId) {
                            throw new \RuntimeException('Record belongs to another company');
                        }
                        $record['company_id'] = $companyId;
                    } else {
                        $this->assertParentInCompany($modelClass, $this->lineModels[$table][1], $record, $existing, $companyId);
                    }

                    $permission = $this->tableModules[$table].'.'.($existing ? 'edit' : 'create');
                    if (! $user->hasPermissionTo($permission)) {
                        throw new \RuntimeException("Missing permission {$permission}");
                    }

                    DB::transaction(function () use ($modelClass, $record) {
                        $modelClass::withoutGlobalScopes()->updateOrCreate(
                            ['id' => $record['id']],
                            array_merge($record, [
                                'sync_status' => 'synced',
                                'synced_at'   => now(),
                            ])
                        );
                    });
                    $synced++;
                } catch (\Throwable $e) {
                    $failed[] = [
                        'table' => $table,
                        'id'    => $record['id'],
                        'error' => $e->getMessage(),
                    ];
                }
            }
        }

        return response()->json([
            'message'      => 'Sync complete',
            'synced_count' => $synced,
            'failed'       => $failed,
        ]);
    }

    /**
     * Line models have no company_id: verify both the incoming and the stored
     * parent record belong to the caller's company.
     */
    private function assertParentInCompany(string $modelClass, string $relation, array $record, $existing, string $companyId): void
    {
        $belongsTo = (new $modelClass)->{$relation}();
        $foreignKey = $belongsTo->getForeignKeyName();
        $parentClass = get_class($belongsTo->getRelated());

        $parentIds = array_filter(array_unique([
            $record[$foreignKey] ?? null,
            $existing?->{$foreignKey},
        ]));

        if ($parentIds === []) {
            throw new \RuntimeException("Missing {$foreignKey}");
        }

        foreach ($parentIds as $parentId) {
            $ok = $parentClass::withoutGlobalScopes()
                ->whereKey($parentId)
                ->where('company_id', $companyId)
                ->exists();

            if (! $ok) {
                throw new \RuntimeException('Parent record belongs to another company');
            }
        }
    }

    public function pull(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;
        $lastSyncAt = $request->input('last_synced_at');
        $changes = [];

        // Company-scoped models — filter directly by company_id
        foreach ($this->companyModels as $table => $modelClass) {
            $query = $modelClass::withoutGlobalScopes()
                ->where('company_id', $companyId);

            if ($lastSyncAt) {
                $query->where('updated_at', '>', $lastSyncAt);
            }

            $records = $query->limit(2000)->get();

            if ($records->isNotEmpty()) {
                $changes[$table] = $records;
            }
        }

        // Line-item models — scope through the parent relationship
        foreach ($this->lineModels as $table => [$modelClass, $relation]) {
            $query = $modelClass::withoutGlobalScopes()
                ->whereHas($relation, fn ($q) => $q->where('company_id', $companyId));

            if ($lastSyncAt) {
                $query->where('updated_at', '>', $lastSyncAt);
            }

            $records = $query->limit(2000)->get();

            if ($records->isNotEmpty()) {
                $changes[$table] = $records;
            }
        }

        return response()->json([
            'data' => $changes,
            'synced_at' => now()->toISOString(),
        ]);
    }
}
