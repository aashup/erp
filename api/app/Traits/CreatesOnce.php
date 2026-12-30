<?php

namespace App\Traits;

use Closure;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Makes "create" endpoints safe to retry.
 *
 * The client may send the record's own UUID as `id`. Repeating a request with the
 * same id returns the record saved the first time instead of creating a second one.
 */
trait CreatesOnce
{
    protected function clientId(Request $request): ?string
    {
        $id = $request->input('id');

        return Str::isUuid($id) ? $id : null;
    }

    /**
     * @param  class-string<Model>  $modelClass
     * @param  Closure(Model): bool  $isSame  whether the saved record matches this request
     * @param  Closure(): Model  $create  must save the record and its side effects in one transaction
     * @return array{0: Model, 1: int} the record and the HTTP status (201 created, 200 already saved)
     */
    protected function createOnce(string $modelClass, ?string $id, Closure $isSame, Closure $create): array
    {
        if ($id && $existing = $this->findSaved($modelClass, $id, $isSame)) {
            return [$existing, 200];
        }

        try {
            return [$create(), 201];
        } catch (UniqueConstraintViolationException $e) {
            // The same request may have been saved by a parallel retry
            if ($id && $existing = $this->findSaved($modelClass, $id, $isSame)) {
                return [$existing, 200];
            }

            throw $e;
        }
    }

    private function findSaved(string $modelClass, string $id, Closure $isSame): ?Model
    {
        $existing = $modelClass::withoutGlobalScopes()->find($id);

        if (! $existing) {
            return null;
        }

        abort_if($existing->company_id !== request()->user()->company_id, 409, __('This ID is already in use.'));

        $number = $existing->invoice_number ?? $existing->receipt_number;

        abort_if($existing->trashed(), 409, __('Already saved as :number and later deleted.', ['number' => $number]));
        abort_unless($isSame($existing), 409, __('Already saved as :number with different details. Check it before saving again.', ['number' => $number]));

        return $existing;
    }

    /**
     * Compare a saved invoice's lines with the lines in a request, ignoring order.
     */
    protected function hasSameLines(Model $invoice, array $lines): bool
    {
        $normalise = fn ($line) => implode('|', [
            $line['item_id'],
            $line['batch_id'] ?? '',
            number_format((float) $line['quantity'], 3, '.', ''),
            number_format((float) ($line['conversion_factor'] ?? 1), 4, '.', ''),
            number_format((float) $line['rate'], 2, '.', ''),
            number_format((float) ($line['discount_percent'] ?? 0), 2, '.', ''),
            number_format((float) $line['gst_rate'], 2, '.', ''),
        ]);

        return $invoice->lines->toBase()->map($normalise)->sort()->values()->all()
            === collect($lines)->map($normalise)->sort()->values()->all();
    }
}
