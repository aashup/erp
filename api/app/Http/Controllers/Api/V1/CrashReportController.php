<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/**
 * Receives crashes from the web and mobile apps and writes one JSON line per crash to the crash log.
 *
 * Open to visitors, because the login page can crash too. The route is rate limited.
 */
class CrashReportController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $report = $request->validate([
            'id' => 'required|uuid',
            'app' => 'required|in:web,mobile',
            'kind' => 'required|in:render,error,promise,fatal',
            'message' => 'required|string|max:1000',
            'stack' => 'nullable|string|max:8000',
            'component_stack' => 'nullable|string|max:8000',
            'page' => 'nullable|string|max:300',
            'device' => 'nullable|string|max:300',
            'occurred_at' => 'required|date',
        ]);

        // Who sent it, taken from the token and never from the report itself
        $user = auth('sanctum')->user();

        Log::channel(config('logging.crash_channel'))->error('App crash', $report + [
            'user_id' => $user?->id,
            'company_id' => $user?->company_id,
        ]);

        return response()->json(['message' => 'Reported'], 201);
    }
}
