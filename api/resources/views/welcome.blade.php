@extends('server.layout')

@section('title', 'Sign in')
@section('width', '400px')
@section('guest', 'yes')

@section('content')
    <h1>Sign in</h1>
    <p class="lead">For server administrators only.</p>

    @if ($errors->any())
        <div class="notice" role="alert">{{ $errors->first() }}</div>
    @endif

    <form method="POST" action="/api/login">
        @csrf
        <div class="field">
            <label for="email">Email</label>
            <input type="email" id="email" name="email" value="{{ old('email') }}" autocomplete="username" autofocus required>
        </div>
        <div class="field">
            <label for="password">Password</label>
            <input type="password" id="password" name="password" autocomplete="current-password" required>
        </div>
        <button type="submit">Sign in</button>
    </form>
@endsection
