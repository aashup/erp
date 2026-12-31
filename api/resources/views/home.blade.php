@extends('server.layout')

@section('title', 'Home')

@section('content')
    <h1>Welcome, {{ $user->name }}</h1>
    <p class="lead">You are signed in to the ERP X server.</p>

    <div class="box">
        <div class="row">
            <strong>Scheduler (cron)</strong>
            <span class="pill {{ $schedulerRunning ? 'good' : '' }}">{{ $schedulerRunning ? 'Running' : 'Not running' }}</span>
        </div>
        @if ($lastRun)
            <small>Last run {{ $lastRun->format('d M Y, H:i:s') }} UTC ({{ $lastRun->diffForHumans() }})</small>
        @else
            <small>No run recorded since the cache was last cleared. Cron should run this every minute:<br>
                <code>* * * * * cd {{ base_path() }} && php artisan schedule:run</code></small>
        @endif
    </div>

    <a class="box" href="/">Web app<small>{{ url('/') }}</small></a>
    <a class="box" href="/api/commands">Server commands<small>Migrate, clear caches, storage link and more, with output</small></a>
    <a class="box" href="/api/test-email">Test email<small>Send a test email to check mail delivery</small></a>
    <a class="box" href="/api/health">Server health<small>Check the database, cache and storage</small></a>
    @if (config('telescope.enabled'))
        <a class="box" href="/{{ config('telescope.path') }}">Telescope<small>Inspect requests, queries, jobs and exceptions</small></a>
    @endif
@endsection
