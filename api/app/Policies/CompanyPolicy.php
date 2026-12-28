<?php

namespace App\Policies;

use App\Models\Company;
use App\Models\User;

class CompanyPolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function view(User $user, Company $company): bool
    {
        return $user->company_id === $company->id;
    }

    // Same permission as saving company settings, which is the same screen
    public function update(User $user, Company $company): bool
    {
        return $user->company_id === $company->id && $user->hasPermissionTo('branch.edit');
    }

    public function delete(User $user, Company $company): bool
    {
        return $user->company_id === $company->id && $user->role === 'admin';
    }
}
