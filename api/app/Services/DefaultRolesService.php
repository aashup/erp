<?php

namespace App\Services;

use App\Models\Permission;
use App\Models\Role;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Spatie\Permission\PermissionRegistrar;

/**
 * The permission list, and each company's own copy of the standard roles.
 */
class DefaultRolesService
{
    private const MODULES = [
        'inventory', 'purchase', 'sales', 'pos', 'accounting', 'party', 'branch', 'user', 'role', 'payroll', 'audit',
    ];

    private const ACTIONS = ['view', 'create', 'edit', 'delete'];

    /**
     * Create the permissions that do not exist yet.
     *
     * @return Collection<int, Permission> the ones created now
     */
    public function createPermissions(): Collection
    {
        $created = collect(self::MODULES)
            ->crossJoin(self::ACTIONS)
            ->map(fn ($pair) => Permission::firstOrCreate(['name' => implode('.', $pair), 'guard_name' => 'web']))
            ->filter->wasRecentlyCreated
            ->values();

        app(PermissionRegistrar::class)->forgetCachedPermissions();

        return $created;
    }

    /**
     * Give a company the standard roles it lacks. Roles it already has keep the company's own
     * changes, and only gain their share of $newPermissions.
     */
    public function load(string $companyId, ?Collection $newPermissions = null): void
    {
        if (Permission::doesntExist()) {
            $this->createPermissions();
        }

        $all = null;

        foreach (Role::STANDARD as $name) {
            $role = Role::firstOrCreate(['company_id' => $companyId, 'name' => $name, 'guard_name' => 'web']);
            $permissions = $role->wasRecentlyCreated ? $all ??= Permission::all() : $newPermissions;
            $permissions = $permissions?->filter(fn ($permission) => $this->isDefault($name, $permission->name));

            if ($permissions?->isNotEmpty()) {
                $role->givePermissionTo($permissions);
            }
        }
    }

    private function isDefault(string $role, string $permission): bool
    {
        return match ($role) {
            'admin' => true,
            'manager' => ! Str::is('*.delete', $permission),
            'accountant' => Str::is('accounting.*', $permission) || (Str::is('*.view', $permission) && ! Str::is('audit.*', $permission)),
            'salesman' => Str::is(['sales.*', 'pos.*', 'inventory.view', 'party.view'], $permission),
        };
    }
}
