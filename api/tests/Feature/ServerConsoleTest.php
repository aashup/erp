<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Services\SchedulerHeartbeat;
use Illuminate\Support\Facades\Mail;
use RuntimeException;

class ServerConsoleTest extends OfflineTestCase
{
    private const PAGES = ['/api/home', '/api/commands', '/api/test-email', '/api/health'];

    protected function setUp(): void
    {
        parent::setUp();

        $this->app['auth']->forgetGuards();
        $this->app['auth']->shouldUse('web');
        $this->user->update(['password' => 'secret-pass-1']);
        config(['server_console.allowed_emails' => [$this->user->email]]);
    }

    public function test_only_an_active_user_on_the_list_can_sign_in(): void
    {
        $login = fn ($user, $password = 'secret-pass-1') => $this->post('/api/login', ['email' => $user->email, 'password' => $password]);

        $this->otherUser->update(['password' => 'secret-pass-1']);
        $login($this->otherUser)->assertSessionHasErrors('email');
        $login($this->user, 'wrong')->assertSessionHasErrors('email');

        $this->user->update(['is_active' => false]);
        $login($this->user)->assertSessionHasErrors('email');
        $this->assertGuest('web');

        $this->user->update(['is_active' => true]);
        $login($this->user)->assertRedirect('/api/home');
        $this->assertAuthenticatedAs($this->user, 'web');
    }

    public function test_the_pages_are_closed_to_everyone_else(): void
    {
        foreach (self::PAGES as $page) {
            $this->get($page)->assertRedirect('/api');
        }

        $this->actingAs($this->otherUser, 'web');
        foreach (self::PAGES as $page) {
            $this->get($page)->assertRedirect('/api');
        }
        $this->post('/api/commands', ['command' => 'migrate:status'])->assertRedirect('/api');
        $this->assertSame(0, Activity::withoutGlobalScopes()->where('log_name', 'server')->count());

        $this->actingAs($this->user, 'web');
        foreach (self::PAGES as $page) {
            $this->get($page)->assertOk();
        }

        // Taken off the list while signed in
        config(['server_console.allowed_emails' => []]);
        $this->get('/api/home')->assertRedirect('/api');
        $this->get('/api')->assertOk();
    }

    public function test_a_command_shows_its_output_and_is_logged(): void
    {
        $this->actingAs($this->user, 'web')->followingRedirects()
            ->post('/api/commands', ['command' => 'migrate:status'])
            ->assertOk()->assertSee('create_companies_table')->assertSee('Done in');

        $entry = Activity::where('log_name', 'server')->sole();
        $this->assertSame('php artisan migrate:status', $entry->description);
        $this->assertSame($this->user->id, $entry->causer_id);
        $this->assertSame(0, $entry->properties['exit_code']);
    }

    public function test_unlisted_and_unconfirmed_commands_do_not_run(): void
    {
        $this->actingAs($this->user, 'web');

        $this->post('/api/commands', ['command' => 'migrate:fresh --force', 'confirm' => 1])->assertSessionHasErrors('command');
        $this->post('/api/commands', ['command' => 'migrate:status --env=x'])->assertSessionHasErrors('command');
        $this->post('/api/commands', ['command' => 'migrate --force'])->assertSessionHasErrors('confirm');
        $this->assertSame(0, Activity::where('log_name', 'server')->count());

        $this->post('/api/commands', ['command' => 'migrate --force', 'confirm' => 1])->assertSessionHasNoErrors();
        $this->assertSame(1, Activity::where('log_name', 'server')->count());
    }

    public function test_home_shows_whether_cron_is_running(): void
    {
        $this->actingAs($this->user, 'web');
        $this->get('/api/home')->assertSee('Not running')->assertSee('No run recorded');

        $this->artisan('schedule:run')->assertSuccessful();
        $this->assertTrue(SchedulerHeartbeat::isRunning());
        $this->get('/api/home')->assertDontSee('Not running')->assertSee('Last run');

        $this->travel(10)->minutes();
        $this->get('/api/home')->assertSee('Not running')->assertSee('10 minutes ago');
    }

    public function test_test_email_is_sent_or_says_why_not(): void
    {
        $this->actingAs($this->user, 'web');

        $this->post('/api/test-email', ['email' => 'someone@example.com'])->assertSessionHas('sent', 'someone@example.com');
        $this->assertCount(1, Mail::getSymfonyTransport()->messages());

        Mail::shouldReceive('raw')->andThrow(new RuntimeException('Connection refused'));
        $this->post('/api/test-email', ['email' => 'someone@example.com'])
            ->assertSessionHasErrors(['email' => 'The email was not sent: Connection refused']);
    }
}
