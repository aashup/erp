<?php

namespace App\Models;

use App\Traits\HasSyncColumns;
use App\Traits\HasUuid;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\HasApiTokens;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;
use Spatie\Permission\Contracts\Role as RoleContract;
use Spatie\Permission\Exceptions\RoleDoesNotExist;
use Spatie\Permission\PermissionRegistrar;
use Spatie\Permission\Traits\HasRoles;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, HasSyncColumns, HasUuid, LogsActivity, Notifiable, SoftDeletes;
    use HasRoles {
        getStoredRole as private findStoredRole;
    }

    protected $fillable = [
        'company_id',
        'branch_id',
        'name',
        'email',
        'phone',
        'password',
        'role',
        'is_active',
        'profile_image_path',
    ];

    protected $appends = ['profile_image_url'];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
        ];
    }

    public function getProfileImageUrlAttribute(): ?string
    {
        return $this->profile_image_path
            ? Storage::disk('public')->url($this->profile_image_path)
            : null;
    }

    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()->logOnly(['name', 'email', 'role', 'is_active']);
    }

    /**
     * Role names mean the user's own company's role, and another company's role is never accepted.
     */
    protected function getStoredRole($role): RoleContract
    {
        $guard = $this->getDefaultGuardName();

        $found = is_string($role) && ! PermissionRegistrar::isUid($role)
            ? Role::firstWhere(['company_id' => $this->company_id, 'name' => $role, 'guard_name' => $guard])
            : $this->findStoredRole($role);

        if ($found?->company_id !== $this->company_id) {
            throw RoleDoesNotExist::named($found->name ?? $role, $guard);
        }

        return $found;
    }

    public function company()
    {
        return $this->belongsTo(Company::class);
    }

    public function branch()
    {
        return $this->belongsTo(Branch::class);
    }
}
