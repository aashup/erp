<?php

namespace App\Models;

use App\Traits\BelongsToCompany;
use App\Traits\HasSyncColumns;
use App\Traits\HasUuid;
use Carbon\Carbon;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

class FinancialYear extends Model
{
    use BelongsToCompany, HasFactory, HasSyncColumns, HasUuid, LogsActivity;

    /** Financial years run on Indian calendar days; documents are stored as UTC times. */
    public const TIMEZONE = 'Asia/Kolkata';

    protected $fillable = [
        'company_id',
        'label',
        'start_date',
        'end_date',
        'is_locked',
        'is_current',
    ];

    protected function casts(): array
    {
        return [
            'start_date' => 'date',
            'end_date' => 'date',
            'is_locked' => 'boolean',
            'is_current' => 'boolean',
        ];
    }

    /**
     * The year whose Indian calendar days include this moment.
     *
     * 1 April 00:00 in India is 31 March 18:30 UTC, so the date must be converted
     * before it is compared. A date without a time counts as that Indian day.
     */
    public function scopeCovering(Builder $query, DateTimeInterface|string $date): void
    {
        $day = Carbon::parse($date)->setTimezone(self::TIMEZONE)->startOfDay();

        $query->where('start_date', '<', $day->copy()->addDay()->utc())
            ->where('end_date', '>=', $day->copy()->utc());
    }

    public static function forDate(string $companyId, DateTimeInterface|string $date): ?self
    {
        return static::where('company_id', $companyId)->covering($date)->first();
    }

    /** First moment of the year, in UTC. */
    public function startsAt(): Carbon
    {
        return Carbon::parse($this->start_date)->setTimezone(self::TIMEZONE)->startOfDay()->utc();
    }

    /** Last moment of the year, in UTC. */
    public function endsAt(): Carbon
    {
        return Carbon::parse($this->end_date)->setTimezone(self::TIMEZONE)->endOfDay()->utc();
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()->logFillable();
    }

    public function vouchers()
    {
        return $this->hasMany(Voucher::class);
    }
}
