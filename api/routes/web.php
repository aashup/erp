<?php

use App\Http\Controllers\ServerConsoleController;
use App\Http\Controllers\WebAuthController;
use App\Http\Middleware\EnsureServerAdmin;
use Illuminate\Support\Facades\Route;

Route::prefix('api')->group(function () {
    Route::get('/', [WebAuthController::class, 'showLogin']);
    Route::post('/login', [WebAuthController::class, 'login'])->middleware('throttle:10,1');
    Route::post('/logout', [WebAuthController::class, 'logout']);

    Route::middleware(EnsureServerAdmin::class)->group(function () {
        Route::get('/home', [ServerConsoleController::class, 'home']);
        Route::get('/commands', [ServerConsoleController::class, 'commands']);
        Route::post('/commands', [ServerConsoleController::class, 'runCommand']);
        Route::get('/test-email', [ServerConsoleController::class, 'testEmail']);
        Route::post('/test-email', [ServerConsoleController::class, 'sendTestEmail'])->middleware('throttle:5,1');
        Route::get('/health', [ServerConsoleController::class, 'health']);
    });
});
