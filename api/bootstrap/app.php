<?php

use App\Http\Middleware\SetLanguage;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\Response;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        apiPrefix: 'api/v1',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->api(prepend: SetLanguage::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // The framework's own messages, such as "Unauthenticated.", are not translated by it
        $exceptions->respond(function (Response $response): Response {
            if ($response instanceof JsonResponse && ! app()->isLocale('en')) {
                $data = $response->getData(true);
                if (is_string($data['message'] ?? null)) {
                    $message = str_starts_with($data['message'], 'No query results for model') ? 'Record not found.' : $data['message'];
                    $response->setData(['message' => __($message)] + $data);
                }
            }

            return $response;
        });
    })->create();
