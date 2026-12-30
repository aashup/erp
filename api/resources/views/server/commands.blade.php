@extends('server.layout')

@section('title', 'Server commands')
@section('width', '860px')

@section('content')
    <a class="back" href="/api/home">Back</a>
    <h1>Server commands</h1>
    <p class="lead">Runs artisan commands on this server ({{ app()->environment() }}) and shows their output. Every run is written to the activity log.</p>

    @if ($errors->any())
        <div class="notice" role="alert">{{ $errors->first() }}</div>
    @endif

    @if ($result = session('result'))
        <div class="box" role="status">
            <div class="row">
                <code>php artisan {{ $result['command'] }}</code>
                <span class="pill {{ $result['exit_code'] === 0 ? 'good' : '' }}">{{ $result['exit_code'] === 0 ? 'Done' : 'Failed' }} in {{ $result['seconds'] }}s</span>
            </div>
            <pre tabindex="0">{{ $result['output'] !== '' ? $result['output'] : 'No output.' }}</pre>
        </div>
    @endif

    @foreach ($groups as $group => $commands)
        <h2>{{ $group }}</h2>
        <div class="grid">
            @foreach ($commands as $command)
                <form method="POST" action="/api/commands" @class(['confirm' => in_array($command, $confirm, true)])>
                    @csrf
                    <input type="hidden" name="command" value="{{ $command }}">
                    <button type="submit">php artisan @foreach (explode(' ', $command) as $word)<span>{{ $word }}</span> @endforeach</button>
                    @if (in_array($command, $confirm, true))
                        <label><input type="checkbox" name="confirm" value="1" required> Yes, run it</label>
                    @endif
                </form>
            @endforeach
        </div>
    @endforeach
@endsection
