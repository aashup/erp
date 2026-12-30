@extends('server.layout')

@section('title', 'Test email')

@section('content')
    <a class="back" href="/api/home">Back</a>
    <h1>Test email</h1>
    <p class="lead">Sends from {{ $from }} using the "{{ $mailer }}" mailer.</p>

    @unless ($delivers)
        <div class="notice">The "{{ $mailer }}" mailer does not deliver email. Set MAIL_MAILER and the other MAIL_ values in .env to send real ones.</div>
    @endunless

    @if ($errors->any())
        <div class="notice" role="alert">{{ $errors->first() }}</div>
    @endif

    @if (session('sent') && $delivers)
        <div class="notice good" role="status">Sent to {{ session('sent') }}. Check the inbox and the spam folder.</div>
    @elseif (session('sent'))
        <div class="notice good" role="status">The "{{ $mailer }}" mailer accepted it, but nothing was delivered to {{ session('sent') }}.</div>
    @endif

    <form method="POST" action="/api/test-email">
        @csrf
        <div class="field">
            <label for="email">Send to</label>
            <input type="email" id="email" name="email" value="{{ old('email', $user->email) }}" required>
        </div>
        <button type="submit">Send test email</button>
    </form>
@endsection
