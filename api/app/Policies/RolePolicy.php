<?php

namespace App\Policies;

use App\Models\Role;
use App\Models\User;

class RolePolicy
{
    public function viewAny(User $user): bool
    {
        return $user->hasPermissionTo('role.view');
    }

    public function view(User $user, Role $role): bool
    {
        return $user->company_id === $role->company_id && $user->hasPermissionTo('role.view');
    }

    public function create(User $user): bool
    {
        return $this->mayChange($user, 'role.create');
    }

    public function update(User $user, Role $role): bool
    {
        return $user->company_id === $role->company_id && $this->mayChange($user, 'role.edit');
    }

    public function delete(User $user, Role $role): bool
    {
        return $user->company_id === $role->company_id && $this->mayChange($user, 'role.delete');
    }

    /** Whoever changes roles could give themselves every permission, so this is for admins only. */
    private function mayChange(User $user, string $permission): bool
    {
        return $user->role === 'admin' && $user->hasPermissionTo($permission);
    }
}
