@extends('server.layout')

@section('title', 'Server health')

@section('content')
    <a class="back" href="/api/home">Back</a>
    <h1>Server health</h1>
    <p class="lead">Laravel {{ app()->version() }}, PHP {{ PHP_VERSION }}, {{ app()->environment() }}</p>

    @foreach ($checks as $name => $check)
        <div class="box">
            <div class="row">
                <span>{{ $name }}</span>
                <span class="pill {{ $check['ok'] ? 'good' : '' }}">{{ $check['ok'] ? 'OK' : 'Problem' }}</span>
            </div>
            <small>{{ $check['detail'] }}</small>
        </div>
    @endforeach
@endsection
