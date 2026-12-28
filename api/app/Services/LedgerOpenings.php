<?php

namespace App\Services;

use App\Models\AccountingGroup;
use App\Models\FinancialYear;
use App\Models\Ledger;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Opening balance of every ledger on a report's first day, worked out from the entries themselves.
 *
 * - Assets, liabilities and equity carry on from year to year.
 * - Income and expenses start again each financial year.
 * - Earlier years' profit or loss opens in the "Profit & Loss A/c" ledger, until a journal moves it.
 * - Stock held when the year began opens in the "Stock-in-Hand" ledger. Opening stock with no matching
 *   capital shows as a difference in the reports, as in Tally.
 *
 * Balances are signed: debit is positive, credit is negative.
 */
class LedgerOpenings
{
    private ?FinancialYear $year;

    /** @var Collection<string, float>|null */
    private ?Collection $balances = null;

    /** Stock held at the start of the year, included in the Stock-in-Hand ledger's balance. */
    private float $stock = 0.0;

    private ?string $stockLedgerId = null;

    private float $earlierProfit = 0.0;

    /**
     * @param  string|null  $from  first moment of the report in UTC; null means all time
     */
    public function __construct(private string $companyId, private ?string $from)
    {
        $this->year = $from ? FinancialYear::forDate($companyId, $from) : null;
    }

    /** Start (UTC) of the financial year that contains the report's first day. */
    public function yearStart(): ?string
    {
        return $this->year?->startsAt()->toDateTimeString();
    }

    public function of(string $ledgerId): float
    {
        return $this->all()->get($ledgerId, 0.0);
    }

    /** Profit (negative) or loss (positive) of all years before this one. */
    public function earlierProfit(): float
    {
        $this->all();

        return $this->earlierProfit;
    }

    /** @return array{float, float} [debit, credit] */
    public function debitCredit(string $ledgerId, bool $withStock = true): array
    {
        $balance = $this->of($ledgerId);

        if (! $withStock && $ledgerId === $this->stockLedgerId) {
            $balance -= $this->stock;
        }

        return [max($balance, 0.0), max(-$balance, 0.0)];
    }

    /** @return Collection<string, float> keyed by ledger id */
    public function all(): Collection
    {
        return $this->balances ??= $this->calculate();
    }

    /** The part of an income or expense ledger's own opening balance that belongs to this year. */
    public function ownOpening(Ledger $ledger): float
    {
        return $this->isFromEarlierYear($ledger) ? 0.0 : $this->static($ledger);
    }

    private function calculate(): Collection
    {
        $yearStart = $this->yearStart();
        $before = $this->from ? $this->movementBefore($this->from) : collect();
        $beforeYear = $yearStart ? $this->movementBefore($yearStart) : collect();
        $earlierProfit = 0.0; // a credit, so negative for a profit

        $balances = Ledger::with('group')->where('company_id', $this->companyId)->get()
            ->mapWithKeys(function (Ledger $ledger) use ($before, $beforeYear, &$earlierProfit) {
                $moved = (float) $before->get($ledger->id, 0);

                if (! in_array($ledger->group?->type, ['income', 'expense'])) {
                    return [$ledger->id => $this->static($ledger) + $moved];
                }

                $earlier = (float) $beforeYear->get($ledger->id, 0);
                $own = $this->ownOpening($ledger);
                $earlierProfit += $earlier + $this->static($ledger) - $own;

                return [$ledger->id => $own + $moved - $earlier];
            });

        if (! $yearStart) {
            return $balances;
        }

        // Each earlier year's profit includes its growth in stock, as its own P&L report does
        $stockGrowth = FinancialYear::where('company_id', $this->companyId)
            ->where('start_date', '<', $this->year->start_date)->get()
            ->sum(fn (FinancialYear $year) => self::stockValue($this->companyId, null, $year->endsAt()->toDateTimeString())
                - self::stockValue($this->companyId, $year->startsAt()->toDateTimeString(), null));

        $this->earlierProfit = $earlierProfit - $stockGrowth;
        $this->add($balances, 'profit_and_loss', $this->earlierProfit);

        $this->stock = self::stockValue($this->companyId, $yearStart, null);
        $this->stockLedgerId = $this->add($balances, 'stock', $this->stock);

        return $balances;
    }

    private function add(Collection $balances, string $systemKey, float $amount): ?string
    {
        if (abs($amount) < 0.005) {
            return null;
        }

        $ledger = Ledger::findBySystemKey($this->companyId, $systemKey)
            ?? ($systemKey === 'profit_and_loss' ? $this->createProfitAndLossLedger() : null);

        if ($ledger) {
            $balances[$ledger->id] = $balances->get($ledger->id, 0.0) + $amount;
        }

        return $ledger?->id;
    }

    /** Companies created before this ledger was one of the defaults get it when it is first needed. */
    private function createProfitAndLossLedger(): ?Ledger
    {
        $group = AccountingGroup::where('company_id', $this->companyId)->where('type', 'equity')
            ->orderByRaw("code = '3010' desc")->orderBy('code')->first();

        return $group ? Ledger::createOrFirst(
            ['company_id' => $this->companyId, 'system_key' => 'profit_and_loss'],
            ['name' => 'Profit & Loss A/c', 'group_id' => $group->id, 'is_system' => true, 'allow_manual_entry' => true],
        ) : null;
    }

    private function static(Ledger $ledger): float
    {
        return (float) $ledger->opening_balance * ($ledger->opening_type === 'cr' ? -1 : 1);
    }

    /** An opening balance belongs to the year of its date or, without one, of the first entry in the books. */
    private function isFromEarlierYear(Ledger $ledger): bool
    {
        if (! $this->year || ! (float) $ledger->opening_balance) {
            return false;
        }

        $date = $ledger->opening_date ?? $this->booksBegan();

        return $date !== null && Carbon::parse($date)->lt($this->year->startsAt());
    }

    private function booksBegan(): ?string
    {
        return once(fn () => DB::table('vouchers')->where('company_id', $this->companyId)->where('is_posted', true)->min('voucher_date'));
    }

    /** Net debit of each ledger's posted entries before a moment. */
    private function movementBefore(string $moment): Collection
    {
        return DB::table('voucher_lines')
            ->join('vouchers', 'voucher_lines.voucher_id', '=', 'vouchers.id')
            ->where('vouchers.company_id', $this->companyId)
            ->where('vouchers.is_posted', true)
            ->where('vouchers.voucher_date', '<', $moment)
            ->groupBy('voucher_lines.ledger_id')
            ->selectRaw('voucher_lines.ledger_id, SUM(voucher_lines.debit - voucher_lines.credit) as net')
            ->pluck('net', 'ledger_id');
    }

    /**
     * Value of stock before a moment, or up to and including one: quantity × purchase price.
     *
     * Opening stock was already held when its year began, whichever day it was typed in,
     * so it counts from the first moment of that year and never as growth in stock.
     *
     * The stock ledger's own value column holds selling prices for sales, so it cannot be added up.
     */
    public static function stockValue(string $companyId, ?string $before, ?string $upTo, bool $openingOnly = false): float
    {
        $moment = $before ?? $upTo;
        $yearEnd = $moment ? (FinancialYear::forDate($companyId, $moment)?->endsAt()->toDateTimeString() ?? $moment) : null;

        return (float) DB::query()->fromSub(
            DB::table('stock_ledger')->where('company_id', $companyId)
                ->when($openingOnly, fn ($q) => $q->where('type', 'opening'))
                ->when($moment, fn ($q) => $q->where(fn ($q) => $q
                    ->where(fn ($q) => $q->where('type', '!=', 'opening')->where('date', $before ? '<' : '<=', $moment))
                    ->orWhere(fn ($q) => $q->where('type', 'opening')->where('date', '<=', $yearEnd))))
                ->groupBy('item_id')
                ->havingRaw('SUM(quantity) > 0')
                ->selectRaw('item_id, SUM(quantity) as quantity'),
            'stock'
        )->join('items', 'items.id', '=', 'stock.item_id')->sum(DB::raw('stock.quantity * items.purchase_price'));
    }
}
