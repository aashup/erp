<?php

namespace Tests\Feature;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Exceptions\RoleDoesNotExist;

/**
 * A company sees and changes only its own roles.
 */
class RolePerCompanyTest extends OfflineTestCase
{
    private function permissions(string ...$names): array
    {
        return Permission::whereIn('name', $names)->pluck('uuid')->all();
    }

    private function roleId(string $name): string
    {
        return collect($this->getJson('/api/v1/roles?per_page=100')->assertOk()->json('data'))->firstWhere('name', $name)['uuid'];
    }

    public function test_changing_manager_leaves_other_companies_alone(): void
    {
        $ours = $this->makeUser($this->company, 'manager');
        $theirs = $this->makeUser($this->otherUser->company, 'manager');
        $before = $theirs->getAllPermissions()->pluck('name')->sort()->values()->all();

        $this->putJson('/api/v1/roles/'.$this->roleId('manager'), ['permissions' => $this->permissions('sales.view')])->assertOk();

        $this->assertSame(['sales.view'], $ours->fresh()->getAllPermissions()->pluck('name')->all());
        $this->assertSame($before, $theirs->fresh()->getAllPermissions()->pluck('name')->sort()->values()->all());
    }

    public function test_another_companys_role_cannot_be_seen_changed_or_deleted(): void
    {
        $id = $this->postJson('/api/v1/roles', ['name' => 'cashier', 'permissions' => $this->permissions('pos.view')])->assertCreated()->json('data.uuid');

        Sanctum::actingAs($this->otherUser);

        $this->assertNotContains('cashier', array_column($this->getJson('/api/v1/roles?per_page=100')->json('data'), 'name'));
        $statuses = [
            'show' => $this->getJson("/api/v1/roles/{$id}")->status(),
            'update' => $this->putJson("/api/v1/roles/{$id}", ['name' => 'taken over'])->status(),
            'delete' => $this->deleteJson("/api/v1/roles/{$id}")->status(),
        ];
        foreach ($statuses as $action => $status) {
            $this->assertContains($status, [403, 404], "{$action} answered {$status}");
        }
        $this->assertDatabaseHas('roles', ['uuid' => $id, 'name' => 'cashier']);
    }

    public function test_role_names_are_unique_within_a_company_only(): void
    {
        $cashier = ['name' => 'cashier', 'permissions' => $this->permissions('pos.view')];
        $this->postJson('/api/v1/roles', $cashier)->assertCreated();
        $this->postJson('/api/v1/roles', $cashier)->assertUnprocessable();

        Sanctum::actingAs($this->otherUser);
        $this->postJson('/api/v1/roles', $cashier)->assertCreated();
    }

    public function test_standard_roles_can_be_edited_but_not_renamed_or_deleted(): void
    {
        $id = $this->roleId('manager');

        $this->putJson("/api/v1/roles/{$id}", ['name' => 'boss'])->assertForbidden();
        $this->deleteJson("/api/v1/roles/{$id}")->assertForbidden();
        $this->putJson("/api/v1/roles/{$id}", ['name' => 'manager', 'permissions' => $this->permissions('sales.view')])->assertOk();
    }

    public function test_only_an_admin_can_change_roles(): void
    {
        $ids = [$this->roleId('manager'), $this->roleId('admin')];
        $role = ['name' => 'cashier', 'permissions' => $this->permissions('pos.view')];
        $custom = $this->postJson('/api/v1/roles', $role)->assertCreated()->json('data.uuid');

        $manager = $this->makeUser($this->company, 'manager');
        $manager->roles->first()->givePermissionTo('role.delete');
        Sanctum::actingAs($manager->fresh());

        $this->getJson('/api/v1/roles')->assertOk();
        $this->postJson('/api/v1/roles', ['name' => 'helper'] + $role)->assertForbidden();
        foreach ($ids as $id) {
            $this->putJson("/api/v1/roles/{$id}", ['permissions' => $this->permissions('role.delete')])->assertForbidden();
        }
        $this->deleteJson("/api/v1/roles/{$custom}")->assertForbidden();
    }

    public function test_users_get_their_own_companys_role(): void
    {
        $id = $this->postJson('/api/v1/users', ['name' => 'Asha', 'email' => 'asha@example.com', 'role' => 'salesman'])->assertCreated()->json('data.id');
        $user = User::find($id);
        $this->assertSame([$this->company->id], $user->roles->pluck('company_id')->all());

        $this->putJson("/api/v1/users/{$id}", ['role' => 'accountant'])->assertOk();
        $this->assertSame([[$this->company->id, 'accountant']], $user->fresh()->roles->map(fn ($r) => [$r->company_id, $r->name])->all());

        $this->expectException(RoleDoesNotExist::class);
        $user->assignRole(Role::firstWhere(['company_id' => $this->otherUser->company_id, 'name' => 'admin']));
    }

    public function test_a_new_company_starts_with_the_standard_roles(): void
    {
        $this->putJson('/api/v1/roles/'.$this->roleId('salesman'), ['permissions' => $this->permissions('sales.view')])->assertOk();
        $this->app['auth']->forgetGuards();

        $new = $this->postJson('/api/v1/register', [
            'company_name' => 'New Traders', 'name' => 'Ravi', 'email' => 'ravi@example.com', 'phone' => '9876543210',
            'state' => 'Delhi', 'state_code' => '07', 'password' => 'Secret@123', 'password_confirmation' => 'Secret@123',
        ])->assertCreated()->json('data');

        $this->assertCount(Permission::count(), $new['permissions']);
        $roles = Role::where('company_id', $new['company']['id'])->withCount('permissions')->pluck('permissions_count', 'name')->all();
        $this->assertEquals(['admin' => 44, 'manager' => 33, 'accountant' => 13, 'salesman' => 10], $roles);
    }

    public function test_seeding_again_keeps_a_companys_changes(): void
    {
        $manager = Role::firstWhere(['company_id' => $this->company->id, 'name' => 'manager']);
        $manager->syncPermissions(['sales.view']);
        Permission::whereIn('name', ['audit.view', 'audit.delete'])->delete(); // as if the audit module were new

        $this->seed(RolePermissionSeeder::class);

        $this->assertEqualsCanonicalizing(['sales.view', 'audit.view'], $manager->fresh()->permissions->pluck('name')->all());
        $this->assertSame(8, Role::count());
    }
}
