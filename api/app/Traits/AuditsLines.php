<?php

namespace App\Traits;

use Illuminate\Database\Eloquent\Model;
use Spatie\Activitylog\Contracts\Activity;

/**
 * Records the lines of an invoice or voucher in the audit trail, on the document's own entries.
 *
 * Editing a document replaces all its lines with new ones, so each line is recorded as readable
 * text under its item or ledger name, and only the lines that differ are kept.
 */
trait AuditsLines
{
    /** @var array<string, string> Lines removed together with this document */
    private array $removedLines = [];

    /**
     * The saved lines, such as ['Line: Cash' => 'Dr 500.00'].
     *
     * @return array<string, string>
     */
    public function auditLines(): array
    {
        $texts = [];

        foreach ($this->lines()->get() as $line) {
            $texts[$this->auditLineName($line)][] = $this->auditLineText($line);
        }

        $lines = [];

        foreach ($texts as $name => $sameName) {
            sort($sameName); // lines have no saved order
            foreach ($sameName as $i => $text) {
                $lines["Line: {$name}".($i ? ' ('.($i + 1).')' : '')] = $text;
            }
        }

        return $lines;
    }

    /**
     * Record how the lines differ from $before, an earlier auditLines().
     *
     * @param  array<string, string>  $before
     */
    public function logLineChanges(array $before): void
    {
        $after = $this->auditLines();
        $old = $new = [];

        foreach (array_keys($before + $after) as $line) {
            if (($before[$line] ?? null) !== ($after[$line] ?? null)) {
                $old[$line] = $before[$line] ?? null;
                $new[$line] = $after[$line] ?? null;
            }
        }

        if ($new === []) {
            return;
        }

        activity()->performedOn($this)->event('updated')
            ->withProperties(['attributes' => $new, 'old' => $old])
            ->log('updated');
    }

    /**
     * Delete the document and its lines, keeping the lines in the audit entry.
     */
    public function deleteWithLines(): void
    {
        $this->removedLines = $this->auditLines();
        $this->lines()->delete();
        $this->delete();
    }

    public function tapActivity(Activity $activity, string $eventName): void
    {
        if ($eventName === 'deleted' && $this->removedLines !== []) {
            $activity->properties = $activity->properties
                ->put('old', [...$activity->properties->get('old', []), ...$this->removedLines]);
        }
    }

    private function auditLineName(Model $line): string
    {
        $relation = $line->isRelation('ledger') ? 'ledger' : 'item';

        return $line->{$relation}()->withTrashed()->value('name') ?? (string) $line->{"{$relation}_id"};
    }

    private function auditLineText(Model $line): string
    {
        if ($line->isRelation('ledger')) {
            $text = (float) $line->debit > 0 ? "Dr {$line->debit}" : "Cr {$line->credit}";

            return $line->narration ? "{$text}, {$line->narration}" : $text;
        }

        $factor = (float) ($line->conversion_factor ?? 1);
        $parts = [
            trim((float) $line->quantity.' '.$line->unit).($factor === 1.0 ? '' : " (x {$factor})")." @ {$line->rate}",
            (float) $line->discount_percent > 0 ? 'discount '.(float) $line->discount_percent.'%' : null,
            'GST '.(float) $line->gst_rate.'%',
            $line->batch_id ? 'batch '.($line->batch?->batch_number ?? $line->batch_id) : null,
            $line->godown_id ? 'godown '.($line->godown()->withTrashed()->value('name') ?? $line->godown_id) : null,
        ];

        return implode(', ', array_filter($parts))." = {$line->line_total}";
    }
}
