<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Company;
use App\Models\Godown;
use App\Models\Item;
use App\Models\Party;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A company with a godown, an item, a customer and a vendor, signed in as admin.
 */
abstract class OfflineTestCase extends TestCase
{
    use RefreshDatabase;

    protected Company $company;

    protected User $user;

    protected User $otherUser; // admin of a different company

    protected Godown $godown;

    protected Item $item;

    protected Party $customer;

    protected Party $vendor;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(RolePermissionSeeder::class);

        $this->company = Company::factory()->create();
        $this->user = $this->makeUser($this->company, 'admin');
        $this->godown = Godown::factory()->create([
            'company_id' => $this->company->id, 'branch_id' => null, 'is_default' => true,
        ]);
        $this->item = Item::factory()->create(['company_id' => $this->company->id]);
        $this->customer = Party::factory()->create(['company_id' => $this->company->id, 'type' => 'customer']);
        $this->vendor = Party::factory()->create(['company_id' => $this->company->id, 'type' => 'vendor']);

        // Created before signing in: the company scope would hide the new company's own rows
        $this->otherUser = $this->makeUser(Company::factory()->create(), 'admin');

        Sanctum::actingAs($this->user);
    }

    protected function makeUser(Company $company, string $role): User
    {
        $user = User::factory()->create([
            'company_id' => $company->id,
            'branch_id' => Branch::factory()->create(['company_id' => $company->id])->id,
            'role' => $role,
            'is_active' => true,
        ]);
        $user->assignRole($role);

        return $user;
    }

    protected function line(array $overrides = []): array
    {
        return [
            'item_id' => $this->item->id,
            'godown_id' => $this->godown->id,
            'quantity' => 2,
            'rate' => 100,
            'gst_rate' => 18,
            ...$overrides,
        ];
    }
}
