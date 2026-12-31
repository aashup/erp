<?php

namespace App\Http\Controllers;

use App\Services\SchedulerHeartbeat;
use App\Services\ServerCommands;
use Closure;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\View\View;
use RuntimeException;
use Throwable;

class ServerConsoleController extends Controller
{
    public function home(Request $request): View
    {
        return view('home', [
            'user' => $request->user('web'),
            'lastRun' => SchedulerHeartbeat::lastRun(),
            'schedulerRunning' => SchedulerHeartbeat::isRunning(),
        ]);
    }

    public function commands(): View
    {
        return view('server.commands', ['groups' => ServerCommands::LIST, 'confirm' => ServerCommands::CONFIRM]);
    }

    public function runCommand(Request $request, ServerCommands $commands): RedirectResponse
    {
        $request->validate([
            'command' => ['required', 'string', Rule::in(ServerCommands::all())],
            'confirm' => in_array($request->input('command'), ServerCommands::CONFIRM, true) ? 'accepted' : 'nullable',
        ], [
            'command.*' => 'That command is not available here.',
            'confirm.*' => 'Tick "Yes, run it" to run this command.',
        ]);

        $command = $request->input('command');

        // Logged first, so a run that kills the request still leaves a trace
        $entry = activity('server')
            ->causedBy($request->user('web'))
            ->event('command')
            ->log("php artisan {$command}");

        $result = $commands->run($command);

        $entry?->update(['properties' => ['exit_code' => $result['exit_code'], 'seconds' => $result['seconds']]]);

        return redirect('/api/commands')->with('result', $result);
    }

    public function testEmail(Request $request): View
    {
        return view('server.test-email', [
            'user' => $request->user('web'),
            'mailer' => config('mail.default'),
            'from' => config('mail.from.address'),
            'delivers' => ! in_array(config('mail.default'), ['log', 'array'], true),
        ]);
    }

    public function sendTestEmail(Request $request): RedirectResponse
    {
        $email = $request->validate(['email' => 'required|email'])['email'];

        try {
            Mail::raw(
                'This is a test email from your ERP X server, sent '.now()->format('d M Y, H:i:s').' UTC. Mail delivery is working.',
                fn (Message $message) => $message->to($email)->subject('ERP X test email'),
            );
        } catch (Throwable $e) {
            report($e);

            return back()->withInput()->withErrors(['email' => 'The email was not sent: '.$e->getMessage()]);
        }

        activity('server')->causedBy($request->user('web'))->event('test_email')->log("Test email to {$email}");

        return redirect('/api/test-email')->with('sent', $email);
    }

    public function health(): View
    {
        return view('server.health', ['checks' => [
            'Database' => $this->check(function () {
                DB::select('select 1');

                return 'Connected ('.DB::connection()->getDriverName().')';
            }),
            'Cache' => $this->check(function () {
                $value = Str::random();
                Cache::put('server-console:health', $value, 10);

                return Cache::get('server-console:health') === $value
                    ? 'Reads and writes ('.config('cache.default').')'
                    : throw new RuntimeException('A value written to the cache could not be read back.');
            }),
            'Storage folder' => $this->check(fn () => is_writable(storage_path('framework')) && is_writable(storage_path('logs'))
                ? 'Writable'
                : throw new RuntimeException('The web server cannot write to storage/framework or storage/logs.')),
            'Uploaded files link' => $this->check(fn () => file_exists(public_path('storage'))
                ? 'public/storage is in place'
                : throw new RuntimeException('public/storage is missing or broken. Run storage:link in Server commands.')),
        ]]);
    }

    /** @return array{ok: bool, detail: string} */
    private function check(Closure $test): array
    {
        try {
            return ['ok' => true, 'detail' => $test()];
        } catch (Throwable $e) {
            return ['ok' => false, 'detail' => $e->getMessage()];
        }
    }
}
