<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AccountingGroup;
use App\Models\Batch;
use App\Models\Branch;
use App\Models\FinancialYear;
use App\Models\Godown;
use App\Models\Item;
use App\Models\ItemAlternateUnit;
use App\Models\ItemBarcode;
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
use App\Models\StockLedger;
use App\Models\Unit;
use App\Models\Voucher;
use App\Models\VoucherLine;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SyncController extends Controller
{
    /** Default number of records in one pull page. */
    private const PAGE_SIZE = 1000;

    /**
     * Seconds re-sent before last_synced_at. Covers second-precision timestamps and
     * records whose transaction was still open during the previous pull.
     */
    private const OVERLAP_SECONDS = 30;

    /**
     * Tables that push refuses. Saving these as raw rows would skip numbering, stock
     * and accounting entries, so clients must create them through the endpoint named here.
     */
    private const POSTED_DOCUMENTS = [
        'sales_invoices' => '/sales-invoices or /pos/checkout',
        'sales_invoice_lines' => '/sales-invoices or /pos/checkout',
        'purchase_invoices' => '/purchase-invoices',
        'purchase_invoice_lines' => '/purchase-invoices',
        'vouchers' => '/vouchers',
        'voucher_lines' => '/vouchers',
        'payment_receipts' => '/payment-receipts',
    ];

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
        'item_alternate_units' => [ItemAlternateUnit::class, 'item'],
        'item_barcodes' => [ItemBarcode::class, 'item'],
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
        'item_alternate_units' => 'inventory',
        'item_barcodes' => 'inventory',
        'parties' => 'party',
        'branches' => 'branch',
        'financial_years' => 'accounting',
        'accounting_groups' => 'accounting',
        'ledgers' => 'accounting',
        'purchase_orders' => 'purchase',
        'po_lines' => 'purchase',
        'sales_orders' => 'sales',
        'so_lines' => 'sales',
    ];

    public function push(Request $request): JsonResponse
    {
        $request->validate([
            'changes' => 'required|array',
            'changes.*.table' => 'required|string',
            'changes.*.records' => 'required|array',
            'changes.*.records.*.id' => 'required|string|max:36',
        ]);

        $user = $request->user();
        $companyId = $user->company_id;

        $synced = 0;
        $failed = [];

        // Read the raw input: validate() returns only each record's `id`, the one field with a rule
        foreach ($request->input('changes') as $change) {
            $table = $change['table'];
            $isCompanyModel = isset($this->companyModels[$table]);

            $refusal = match (true) {
                isset(self::POSTED_DOCUMENTS[$table]) => "{$table} cannot be pushed. Send it to POST ".self::POSTED_DOCUMENTS[$table].'.',
                ! $isCompanyModel && ! isset($this->lineModels[$table]) => "Unknown table {$table}",
                default => null,
            };

            if ($refusal) {
                foreach ($change['records'] as $record) {
                    $failed[] = ['table' => $table, 'id' => $record['id'], 'error' => $refusal];
                }

                continue;
            }

            $modelClass = $isCompanyModel ? $this->companyModels[$table] : $this->lineModels[$table][0];

            foreach ($change['records'] as $record) {
                try {
                    $existing = $modelClass::withoutGlobalScopes()->find($record['id']);

                    // Every record must end up inside the caller's company
                    if ($isCompanyModel) {
                        if ($existing && $existing->company_id !== $companyId) {
                            throw new \RuntimeException(__('Record belongs to another company'));
                        }
                        $record['company_id'] = $companyId;
                    } else {
                        $this->assertParentInCompany($modelClass, $this->lineModels[$table][1], $record, $existing, $companyId);
                    }

                    $permission = $this->tableModules[$table].'.'.($existing ? 'edit' : 'create');
                    if (! $user->hasPermissionTo($permission)) {
                        throw new \RuntimeException(__('Missing permission :permission', ['permission' => $permission]));
                    }

                    DB::transaction(function () use ($modelClass, $existing, $record) {
                        $model = $existing ?? new $modelClass;
                        $model->fill([
                            ...$record,
                            'sync_status' => 'synced',
                            'synced_at' => now(),
                        ]);
                        // `id` is not fillable: without this the server would generate a new one
                        // and every retry would create another copy
                        $model->id = $record['id'];
                        $model->save();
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
            'message'      => __('Sync complete'),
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
                throw new \RuntimeException(__('Parent record belongs to another company'));
            }
        }
    }

    /**
     * Returns changes since `last_synced_at` (everything when omitted), one page at a time.
     *
     * While `has_more` is true, call again with `cursor` = `next_cursor`. Store `synced_at`
     * as the next `last_synced_at` only after the last page: it is the time the first page
     * was requested, so changes made while paging are picked up by the next pull.
     */
    public function pull(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'last_synced_at' => 'nullable|date',
            'cursor' => 'nullable|string|max:1000',
            'limit' => 'nullable|integer|min:1|max:2000',
        ]);

        $companyId = $request->user()->company_id;
        $remaining = (int) ($validated['limit'] ?? self::PAGE_SIZE);

        $cursor = isset($validated['cursor'])
            ? $this->decodeCursor($validated['cursor'])
            : [
                'table' => 0,
                'id' => null,
                'since' => isset($validated['last_synced_at'])
                    ? Carbon::parse($validated['last_synced_at'])->utc()->subSeconds(self::OVERLAP_SECONDS)->toDateTimeString()
                    : null,
                'synced_at' => now()->toISOString(),
            ];

        $tables = [...array_keys($this->companyModels), ...array_keys($this->lineModels), 'stock_balances'];
        $changes = [];
        $hasMore = false;

        for (; $cursor['table'] < count($tables); $cursor['table']++, $cursor['id'] = null) {
            $table = $tables[$cursor['table']];

            // Ask for one extra id to learn whether this table has another page
            $ids = $this->changedIds($table, $companyId, $cursor['since'], $cursor['id'], $remaining + 1);
            $hasMore = $ids->count() > $remaining;
            $ids = $ids->take($remaining);

            if ($ids->isNotEmpty()) {
                $changes[$table] = $table === 'stock_balances'
                    ? $this->stockBalances($companyId, $ids)
                    : $this->modelFor($table)::withoutGlobalScopes()->whereKey($ids)->orderBy('id')->get();
                $cursor['id'] = $ids->last();
                $remaining -= $ids->count();
            }

            if ($hasMore) {
                break;
            }
        }

        return response()->json([
            'data' => $changes,
            'synced_at' => $cursor['synced_at'],
            'has_more' => $hasMore,
            'next_cursor' => $hasMore ? base64_encode(json_encode($cursor)) : null,
        ]);
    }

    /**
     * Ids changed since the given time, after $afterId. Stock balances page by item id.
     */
    private function changedIds(string $table, string $companyId, ?string $since, ?string $afterId, int $limit): Collection
    {
        if ($table === 'stock_balances') {
            $key = 'item_id';
            $query = StockLedger::withoutGlobalScopes()->where('company_id', $companyId)->distinct();
        } elseif (isset($this->companyModels[$table])) {
            $key = 'id';
            $query = $this->companyModels[$table]::withoutGlobalScopes()->where('company_id', $companyId);
        } else {
            $key = 'id';
            [$modelClass, $relation] = $this->lineModels[$table];
            $query = $modelClass::withoutGlobalScopes()
                ->whereHas($relation, fn ($q) => $q->where('company_id', $companyId));
        }

        return $query
            ->when($since, fn ($q) => $q->where('updated_at', '>=', $since))
            ->when($afterId, fn ($q) => $q->where($key, '>', $afterId))
            ->orderBy($key)
            ->limit($limit)
            ->pluck($key);
    }

    private function modelFor(string $table): string
    {
        return $this->companyModels[$table] ?? $this->lineModels[$table][0];
    }

    /**
     * Current stock (base units) per item, godown and batch. Rows are absolute values
     * with a stable id, so the client overwrites its copy.
     */
    private function stockBalances(string $companyId, Collection $itemIds): Collection
    {
        return StockLedger::withoutGlobalScopes()
            ->where('company_id', $companyId)
            ->whereIn('item_id', $itemIds)
            ->groupBy('item_id', 'godown_id', 'batch_id')
            ->selectRaw('item_id, godown_id, batch_id, SUM(quantity) as balance')
            ->toBase()
            ->get()
            ->map(fn ($row) => [
                'id' => implode(':', [$row->item_id, $row->godown_id, $row->batch_id ?? 'none']),
                'company_id' => $companyId,
                'item_id' => $row->item_id,
                'godown_id' => $row->godown_id,
                'batch_id' => $row->batch_id,
                'quantity' => (float) $row->balance,
            ]);
    }

    private function decodeCursor(string $encoded): array
    {
        $cursor = json_decode((string) base64_decode($encoded, true), true);

        if (! is_array($cursor)
            || ! is_int($cursor['table'] ?? null) || $cursor['table'] < 0
            || ! is_string($cursor['id'] ?? '')
            || ! is_string($cursor['since'] ?? '')
            || ! is_string($cursor['synced_at'] ?? null)) {
            throw ValidationException::withMessages(['cursor' => __('Invalid sync cursor. Start the pull again.')]);
        }

        return $cursor + ['id' => null, 'since' => null];
    }
}
