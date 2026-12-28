<?php

namespace App\Policies;

use App\Models\User;

class UserPolicy
{
    public function viewAny(User $user): bool
    {
        return $user->hasPermissionTo('user.view');
    }

    public function view(User $user, User $model): bool
    {
        return $user->company_id === $model->company_id && $user->hasPermissionTo('user.view');
    }

    public function create(User $user): bool
    {
        // Whoever creates a user also learns or sets the password, so this is for admins only
        return $user->role === 'admin';
    }

    public function update(User $user, User $model): bool
    {
        return $user->company_id === $model->company_id && $user->hasPermissionTo('user.edit');
    }

    public function delete(User $user, User $model): bool
    {
        return $user->company_id === $model->company_id && $user->hasPermissionTo('user.delete');
    }
}
