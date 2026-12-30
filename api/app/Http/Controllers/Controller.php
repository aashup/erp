<?php

namespace App\Http\Controllers;

use Illuminate\Foundation\Auth\Access\AuthorizesRequests;
use Illuminate\Foundation\Validation\ValidatesRequests;
use Illuminate\Routing\Controller as BaseController;

abstract class Controller extends BaseController
{
    use AuthorizesRequests, ValidatesRequests;

    /**
     * Abort with 403 unless the authenticated user holds at least one of the given permissions.
     * Used for endpoints that have no model policy (POS, dashboard, settings, Tally import).
     */
    protected function requireAnyPermission(string ...$permissions): void
    {
        $user = request()->user();

        abort_unless($user && $user->hasAnyPermission($permissions), 403, __('This action is unauthorized.'));
    }
}
