<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Answers in the language the app asks for. This is not Accept-Language, which browsers send
 * by themselves: the web app is in English, so its messages stay in English.
 */
class SetLanguage
{
    public function handle(Request $request, Closure $next): Response
    {
        app()->setLocale($request->header('X-Language') === 'hi' ? 'hi' : config('app.fallback_locale'));

        return $next($request);
    }
}
