<?php

namespace App\Models;

use App\Traits\HasUuid;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;
use Spatie\Permission\Models\Role as SpatieRole;

class Role extends SpatieRole
{
    use HasFactory;
    use HasUuid;
    use LogsActivity;

    /** Every company has its own copy of these. They can be edited, but not renamed or deleted. */
    public const STANDARD = ['admin', 'manager', 'accountant', 'salesman'];

    protected $primaryKey = 'uuid';

    /**
     * Spatie's version refuses a name that any company uses. Here a name is unique per company (see the index).
     *
     * There is no company global scope on purpose: Spatie caches the roles of every permission for
     * all companies at once, so a scope would leave the other companies' users without permissions.
     */
    public static function create(array $attributes = []): static
    {
        return static::query()->create($attributes);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function isStandard(): bool
    {
        return in_array($this->name, self::STANDARD, true);
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()->logOnly(['name'])->logOnlyDirty()->dontSubmitEmptyLogs();
    }

    /**
     * Replace the role's permissions and record which ones were given or taken away.
     */
    public function syncPermissionsWithAudit(iterable $permissions): void
    {
        $before = $this->permissions()->pluck('name');
        $this->syncPermissions($permissions);
        $after = $this->permissions()->pluck('name');

        $given = $after->diff($before);
        $changed = $given->merge($before->diff($after))->sort()->values();

        if ($changed->isEmpty()) {
            return;
        }

        activity()->performedOn($this)->event('updated')
            ->withProperties([
                'attributes' => $changed->mapWithKeys(fn ($name) => [$name => $given->contains($name)]),
                'old' => $changed->mapWithKeys(fn ($name) => [$name => ! $given->contains($name)]),
            ])
            ->log('updated');
    }
}
