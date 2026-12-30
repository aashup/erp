<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Keeps the server console to active users on the allowed list. Checked on every request, so
 * taking someone off the list or deactivating them also ends a session they already have.
 */
class EnsureServerAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! self::allows(Auth::guard('web')->user())) {
            return redirect('/api');
        }

        return $next($request);
    }

    public static function allows(?User $user): bool
    {
        return $user !== null
            && $user->is_active
            && in_array($user->email, config('server_console.allowed_emails'), true);
    }
}
