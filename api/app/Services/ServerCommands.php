<?php

namespace App\Services;

use Illuminate\Container\Container;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Facade;
use Symfony\Component\Console\Output\BufferedOutput;
use Throwable;

/**
 * The artisan commands the server console may run, for hosts without a shell.
 * Nothing outside LIST can be run, and no input from the browser reaches the command line.
 */
class ServerCommands
{
    public const LIST = [
        'Database' => ['migrate --force', 'migrate:status'],
        'Cache' => [
            'optimize', 'optimize:clear', 'cache:clear',
            'config:cache', 'config:clear', 'route:cache',
            'route:clear', 'view:cache', 'view:clear',
            'event:cache', 'event:clear',
        ],
        'Files' => ['storage:link', 'storage:link --force'],
        'Queue and scheduler' => ['queue:restart', 'queue:failed', 'queue:retry all', 'schedule:list', 'schedule:run'],
        'Information' => ['about', 'route:list --except-vendor'],
    ];

    /** Commands that need the "Yes, run it" box ticked. */
    public const CONFIRM = ['migrate --force', 'queue:retry all'];

    public function __construct(private Application $app, private Kernel $artisan) {}

    /** @return list<string> */
    public static function all(): array
    {
        return array_merge(...array_values(self::LIST));
    }

    /** @return array{command: string, exit_code: int, output: string, seconds: float} */
    public function run(string $command): array
    {
        // A migration must not stop half way because the browser gave up waiting
        ignore_user_abort(true);
        set_time_limit(300);
        putenv('COLUMNS=100'); // what fits in the output box

        $output = new BufferedOutput;
        $started = microtime(true);

        try {
            $exitCode = $this->artisan->call($command.' --no-interaction', [], $output);
            $text = $output->fetch();
        } catch (Throwable $e) {
            $exitCode = 1;
            $text = $output->fetch()."\n".$e->getMessage();
            report($e);
        } finally {
            $this->restoreApplication();
        }

        return [
            'command' => $command,
            'exit_code' => $exitCode,
            'output' => trim($text, "\r\n"),
            'seconds' => round(microtime(true) - $started, 1),
        ];
    }

    /**
     * config:cache and route:cache boot a second application and leave it as the global one.
     * Without this, the rest of the request would lose its session and signed-in user.
     */
    private function restoreApplication(): void
    {
        Container::setInstance($this->app);
        Facade::clearResolvedInstances();
        Facade::setFacadeApplication($this->app);
        Model::setConnectionResolver($this->app['db']);
        Model::setEventDispatcher($this->app['events']);
    }
}
