<?php

namespace App\Http\Controllers;

use App\Http\Middleware\EnsureServerAdmin;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class WebAuthController extends Controller
{
    public function showLogin()
    {
        if (EnsureServerAdmin::allows(Auth::guard('web')->user())) {
            return redirect('/api/home');
        }

        return view('welcome');
    }

    public function login(Request $request)
    {
        $credentials = $request->validate([
            'email' => 'required|email',
            'password' => 'required|string',
        ]);

        if (! in_array($credentials['email'], config('server_console.allowed_emails'), true)) {
            return back()->withErrors(['email' => 'Access denied.'])->withInput();
        }

        if (! Auth::guard('web')->attempt([...$credentials, 'is_active' => true], true)) {
            return back()->withErrors(['email' => 'Invalid credentials.'])->withInput();
        }

        $request->session()->regenerate();

        return redirect('/api/home');
    }

    public function logout(Request $request)
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect('/api');
    }
}
