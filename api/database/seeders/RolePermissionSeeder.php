<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Services\DefaultRolesService;
use Illuminate\Database\Seeder;

class RolePermissionSeeder extends Seeder
{
    /**
     * Creates the permissions. New companies get their roles from CompanyObserver;
     * companies that already exist get what they lack here.
     */
    public function run(DefaultRolesService $roles): void
    {
        $newPermissions = $roles->createPermissions();

        Company::withTrashed()->pluck('id')->each(fn ($id) => $roles->load($id, $newPermissions));
    }
}
