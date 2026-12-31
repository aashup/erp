<?php

namespace App\Services;

use App\Models\SalesInvoice;
use Illuminate\Support\Collection;

/**
 * The amounts of an invoice, in whole paise.
 *
 * CGST and SGST are rounded separately, so a line's total has to be the sum of its rounded parts.
 * Rounding the total on its own leaves the voucher 1 paisa out.
 */
class InvoiceAmounts
{
    public static function line(float $taxable, float $gstRate, bool $isInterState): array
    {
        $gst = $taxable * $gstRate / 100;
        $half = $isInterState ? 0.0 : round($gst / 2, 2);
        $igst = $isInterState ? round($gst, 2) : 0.0;
        $taxable = round($taxable, 2);

        return [
            'taxable_amount' => $taxable,
            'cgst' => $half,
            'sgst' => $half,
            'igst' => $igst,
            'line_total' => round($taxable + $half + $half + $igst, 2),
        ];
    }

    /** What an invoice comes to, exactly as its lines add up. */
    public static function totals(Collection $lines): array
    {
        $total = round($lines->sum('line_total'), 2);

        return [
            'total_amount' => $lines->sum('taxable_amount'),
            'taxable_amount' => $lines->sum('taxable_amount'),
            'cgst_total' => $lines->sum('cgst'),
            'sgst_total' => $lines->sum('sgst'),
            'igst_total' => $lines->sum('igst'),
            'grand_total' => $total,
            'balance_due' => $total,
        ];
    }

    /** The same for a sale, which is rounded to whole rupees. */
    public static function saleTotals(Collection $lines): array
    {
        $totals = self::totals($lines);
        $roundOff = self::roundOff($totals['grand_total']);
        $net = round($totals['grand_total'] + $roundOff, 2);

        return [...$totals, 'round_off' => $roundOff, 'grand_total' => $net, 'balance_due' => $net];
    }

    /** What takes a total to whole rupees: up when the paise are over 60, otherwise down. */
    public static function roundOff(float $total): float
    {
        $total = round($total, 2);
        $paise = round($total - floor($total), 2);

        return round(($paise > 0.6 ? ceil($total) : floor($total)) - $total, 2);
    }

    /**
     * The round-off of a POS bill whose customer has already paid what the screen showed.
     * A few paise between that screen's total and ours go into the round-off, so the bill stays at the amount paid.
     */
    public static function posRoundOff(float $total, float $sent, int $lineCount): float
    {
        $net = $total + $sent;

        return abs($net - round($net)) <= 0.02 * $lineCount + 0.001 ? round(round($net) - $total, 2) : round($sent, 2);
    }

    /** What a printed bill shows: the saved amounts, so it always agrees with the accounts. */
    public static function printed(SalesInvoice $invoice): array
    {
        $net = (float) $invoice->grand_total;
        $roundOff = (float) $invoice->round_off;

        return ['netPayable' => $net, 'roundOff' => $roundOff, 'totalBeforeRoundOff' => round($net - $roundOff, 2)];
    }
}
