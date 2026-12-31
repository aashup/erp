<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="robots" content="noindex">
    <title>@yield('title') · ERP X server</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <style>
        :root { color-scheme: dark; --bg: #0f141c; --card: #171e29; --line: #2b3442; --text: #edf1f7; --muted: #98a3b5; --accent: #60a5fa; --good: #86dfa0; --good-bg: #1b3022; --bad: #f4a99f; --bad-bg: #3a2020; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font: 15px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; padding: 24px 16px; }
        .card { max-width: @yield('width', '640px'); margin: 0 auto; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 28px; }
        .top { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 40px; }
        .brand { display: flex; align-items: center; gap: 12px; font-size: 18px; font-weight: 700; color: inherit; text-decoration: none; }
        .brand img { width: 34px; height: 34px; }
        h1 { font-size: 24px; line-height: 1.3; letter-spacing: -.01em; }
        h2 { font-size: 13px; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); margin: 28px 0 10px; }
        .lead { color: var(--muted); margin: 4px 0 24px; }
        .back { display: inline-block; color: var(--muted); margin-bottom: 12px; }
        .box { display: block; border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; margin-bottom: 10px; color: inherit; text-decoration: none; }
        a.box:hover, button:hover { border-color: var(--accent); }
        .box small { display: block; font-size: 13px; color: var(--muted); overflow-wrap: anywhere; }
        .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .pill { font-size: 13px; font-weight: 600; border-radius: 99px; padding: 2px 10px; white-space: nowrap; background: var(--bad-bg); color: var(--bad); }
        .pill.good { background: var(--good-bg); color: var(--good); }
        .notice { border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; background: var(--bad-bg); color: var(--bad); overflow-wrap: anywhere; }
        .notice.good { background: var(--good-bg); color: var(--good); }
        button { font: inherit; font-weight: 600; color: var(--text); background: transparent; border: 1px solid var(--line); border-radius: 8px; padding: 9px 16px; cursor: pointer; }
        button:disabled { opacity: .5; cursor: wait; }
        a:focus-visible, button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .field { margin-bottom: 16px; }
        .field label { display: block; font-size: 13px; font-weight: 600; color: var(--muted); margin-bottom: 6px; }
        .field input { width: 100%; font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 9px 12px; }
        .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; align-items: start; }
        .grid button { width: 100%; text-align: left; font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; padding: 12px 14px; }
        .grid button span { white-space: nowrap; }
        .grid .confirm button { border-color: var(--bad); }
        .grid label { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); padding: 6px 4px 0; }
        pre { font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--bg); border-radius: 6px; padding: 12px; margin-top: 10px; overflow: auto; max-height: 420px; }
    </style>
</head>
<body>
    <main class="card">
        <div class="top">
            <a class="brand" href="/api"><img src="/favicon.svg" alt="">ERP X server</a>
            @hasSection('guest')
            @else
                <form method="POST" action="/api/logout">
                    @csrf
                    <button type="submit">Sign out</button>
                </form>
            @endif
        </div>
        @yield('content')
    </main>
    <script>
        // One click, one run
        document.addEventListener('submit', (e) => e.target.querySelectorAll('button').forEach((b) => { b.disabled = true; }));
        // The back button can restore the page with its buttons still disabled
        addEventListener('pageshow', () => document.querySelectorAll('button').forEach((b) => { b.disabled = false; }));
    </script>
</body>
</html>
