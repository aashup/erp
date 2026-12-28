<?php

namespace Tests\Feature;

use App\Models\DocumentCounter;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

class UserAccessTest extends OfflineTestCase
{
    private function signInAs(User $user): void
    {
        $this->app['auth']->forgetGuards();
        Sanctum::actingAs($user);
    }

    private function add(array $data = []): TestResponse
    {
        return $this->postJson('/api/v1/users', ['name' => 'Meera', 'email' => 'meera@example.com', 'role' => 'accountant', ...$data]);
    }

    private function login(string $password): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/login', ['email' => 'meera@example.com', 'password' => $password, 'device_name' => 'test']);
    }

    public function test_a_new_user_can_sign_in_with_the_roles_permissions(): void
    {
        $password = $this->add()->assertCreated()->json('temporary_password');

        $permissions = $this->login($password)->assertOk()->json('data.permissions');
        $this->assertContains('accounting.create', $permissions);
        $this->assertNotContains('sales.create', $permissions);
    }

    public function test_the_admin_can_choose_the_password(): void
    {
        $this->add(['password' => 'chosen-pass-1'])->assertCreated()->assertJsonMissingPath('temporary_password');

        $this->login('chosen-pass-1')->assertOk();
    }

    public function test_saving_a_user_repairs_the_role_and_can_reset_the_password(): void
    {
        // As the API used to create them: a role name only, and a password nobody knows
        $user = User::factory()->create(['company_id' => $this->company->id, 'branch_id' => null, 'email' => 'meera@example.com', 'role' => 'accountant', 'is_active' => true]);
        $user->createToken('old phone');

        $this->putJson("/api/v1/users/{$user->id}", ['role' => 'salesman', 'password' => 'reset-pass-1'])->assertOk();

        $this->assertSame(0, $user->tokens()->count());
        $this->assertContains('sales.create', $this->login('reset-pass-1')->assertOk()->json('data.permissions'));
        $this->assertSame(['salesman'], $user->fresh()->getRoleNames()->all());
    }

    public function test_only_an_admin_can_create_users_set_passwords_or_give_the_admin_role(): void
    {
        $id = $this->add()->assertCreated()->json('data.id');
        $this->signInAs($this->makeUser($this->company, 'manager'));

        $this->add(['email' => 'other@example.com'])->assertForbidden();
        $this->putJson("/api/v1/users/{$id}", ['role' => 'admin'])->assertForbidden();
        $this->putJson("/api/v1/users/{$id}", ['password' => 'reset-pass-1'])->assertForbidden();
        $this->putJson("/api/v1/users/{$this->user->id}", ['role' => 'salesman'])->assertForbidden();
        $this->putJson("/api/v1/users/{$this->user->id}", ['role' => 'admin', 'phone' => '12345'])->assertOk();
    }

    public function test_only_permitted_roles_can_change_the_company_and_its_numbering(): void
    {
        Storage::fake('public');
        $counter = DocumentCounter::where('company_id', $this->company->id)->value('id');
        $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
        $logo = fn () => ['logo' => UploadedFile::fake()->createWithContent('logo.png', $png)];
        $try = fn () => [
            $this->putJson("/api/v1/companies/{$this->company->id}", ['name' => 'New name'])->status(),
            $this->postJson("/api/v1/companies/{$this->company->id}/logo", $logo())->status(),
            $this->putJson("/api/v1/document-counters/{$counter}", ['prefix' => 'X', 'next_number' => 9])->status(),
        ];

        foreach (['salesman' => [403, 403, 403], 'accountant' => [403, 403, 403], 'manager' => [200, 200, 403], 'admin' => [200, 200, 200]] as $role => $expected) {
            $this->signInAs($this->makeUser($this->company, $role));
            $this->assertSame($expected, $try(), $role);
        }

        $this->putJson("/api/v1/companies/{$this->otherUser->company_id}", ['name' => 'Theirs'])->assertForbidden();
    }
}
