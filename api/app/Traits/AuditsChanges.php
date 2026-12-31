<?php

namespace App\Traits;

use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;

/**
 * Records a model in the audit trail with only the fields that changed.
 */
trait AuditsChanges
{
    use LogsActivity;

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->logFillable()
            ->logExcept(['sync_status', 'device_id', 'synced_at', 'updated_at_local'])
            ->logOnlyDirty()
            ->dontSubmitEmptyLogs();
    }
}
