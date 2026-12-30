<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/** Records each run of the server's cron, so the console can show whether it is working. */
class SchedulerHeartbeat
{
    private const KEY = 'scheduler:last_run';

    public static function record(): void
    {
        // schedule:run started from the console's button says nothing about cron
        if (app()->runningInConsole()) {
            Cache::forever(self::KEY, now()->timestamp);
        }
    }

    public static function lastRun(): ?Carbon
    {
        $timestamp = Cache::get(self::KEY);

        return $timestamp ? Carbon::createFromTimestampUTC($timestamp) : null;
    }

    /** Cron runs every minute; allow for one missed or slow run. */
    public static function isRunning(): bool
    {
        return self::lastRun()?->gte(now()->subMinutes(3)) ?? false;
    }
}
