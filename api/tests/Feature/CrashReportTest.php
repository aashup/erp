<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

class CrashReportTest extends OfflineTestCase
{
    private string $folder;

    protected function setUp(): void
    {
        parent::setUp();

        $this->folder = sys_get_temp_dir().'/crash-'.Str::random(8);
        config(['logging.channels.crashes.path' => $this->folder.'/crashes.log']);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->folder);

        parent::tearDown();
    }

    private function report(array $changes = []): array
    {
        return $changes + ['id' => (string) Str::uuid(), 'app' => 'web', 'kind' => 'render', 'message' => "x is not a function\nline two",
            'stack' => 'at Items (index.js:1:2)', 'page' => '/inventory/items', 'device' => 'Chrome', 'occurred_at' => now()->toIso8601String()];
    }

    private function logged(): array
    {
        return collect(File::glob($this->folder.'/crashes-*.log'))->flatMap(fn ($f) => file($f, FILE_IGNORE_NEW_LINES))
            ->map(fn ($line) => json_decode($line, true, flags: JSON_THROW_ON_ERROR)['context'])->all();
    }

    public function test_a_crash_is_logged_on_one_line_with_the_signed_in_user(): void
    {
        $report = $this->report();
        $this->postJson('/api/v1/crash-reports', $report + ['user_id' => $this->otherUser->id, 'password' => 'x'])->assertCreated();

        $this->assertEquals([$report + ['user_id' => $this->user->id, 'company_id' => $this->company->id]], $this->logged());
    }

    public function test_the_login_page_can_report_without_signing_in(): void
    {
        Auth::forgetGuards();
        $this->postJson('/api/v1/crash-reports', $this->report())->assertCreated();

        $this->assertNull($this->logged()[0]['user_id']);
    }

    public function test_oversized_or_unknown_reports_are_refused(): void
    {
        foreach ([['message' => str_repeat('a', 1001)], ['stack' => str_repeat('a', 8001)], ['app' => 'other'], ['id' => 'x']] as $bad) {
            $this->postJson('/api/v1/crash-reports', $this->report($bad))->assertUnprocessable();
        }

        $this->assertSame([], $this->logged());
    }

    public function test_a_flood_of_reports_is_limited(): void
    {
        for ($i = 0; $i < 30; $i++) {
            $this->postJson('/api/v1/crash-reports', $this->report())->assertCreated();
        }

        $this->postJson('/api/v1/crash-reports', $this->report())->assertTooManyRequests();
    }
}
