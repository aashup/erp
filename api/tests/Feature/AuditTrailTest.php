<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\V1\ReportController;
use App\Models\Activity;
use App\Models\CompanySetting;
use App\Models\Employee;
use App\Models\FinancialYear;
use App\Models\Ledger;
use App\Models\Permission;
use App\Models\PoLine;
use App\Models\PurchaseInvoice;
use App\Models\PurchaseOrder;
use App\Models\Role;
use App\Models\SalesInvoice;
use App\Models\Voucher;
use Laravel\Sanctum\Sanctum;

class AuditTrailTest extends OfflineTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        FinancialYear::query()->where('company_id', $this->company->id)->delete();
        FinancialYear::factory()->create([
            'company_id' => $this->company->id, 'start_date' => '2026-04-01', 'end_date' => '2027-03-31', 'is_current' => true,
        ]);
    }

    private function entries(array $filters = []): array
    {
        return $this->getJson('/api/v1/reports/audit-trail?'.http_build_query($filters))->assertOk()->json('data');
    }

    /** The recorded changes of the entries that mention a line */
    private function lineEntries(string $type, string $event): array
    {
        return array_values(array_filter(
            $this->entries(['subject_type' => $type, 'event' => $event]),
            fn ($e) => str_contains(json_encode($e['properties']), 'Line: ')
        ));
    }

    private function csv(array $filters = []): array
    {
        $body = $this->get('/api/v1/reports/audit-trail/export?'.http_build_query($filters))
            ->assertOk()->assertHeader('Content-Type', 'text/csv; charset=UTF-8')->streamedContent();
        $this->assertStringStartsWith("\xEF\xBB\xBF", $body);
        $file = fopen('php://memory', 'w+');
        fwrite($file, substr($body, 3));
        rewind($file);
        for ($rows = []; $row = fgetcsv($file, escape: ''); $rows[] = $row);

        return $rows;
    }

    public function test_an_edited_bill_shows_which_line_changed(): void
    {
        foreach (['sales' => [$this->customer, SalesInvoice::class], 'purchase' => [$this->vendor, PurchaseInvoice::class]] as $kind => [$party, $model]) {
            $bill = ['party_id' => $party->id, 'invoice_date' => '2026-05-10', 'invoice_number' => "B-{$kind}"];
            $id = $this->postJson("/api/v1/{$kind}-invoices", [...$bill, 'lines' => [$this->line()]])->assertCreated()->json('data.id');

            $model::find($id)->update(['status' => 'draft']); // only drafts can be edited

            $this->putJson("/api/v1/{$kind}-invoices/{$id}", [...$bill, 'lines' => [$this->line()]])->assertOk();
            $this->assertCount(0, $this->lineEntries("{$kind}_invoice", 'updated'), 'Same lines are not a change');

            $this->putJson("/api/v1/{$kind}-invoices/{$id}", [...$bill, 'lines' => [$this->line(['quantity' => 3, 'rate' => 90])]])->assertOk();

            $changes = $this->lineEntries("{$kind}_invoice", 'updated');
            $this->assertCount(1, $changes);
            $name = "Line: {$this->item->name}";
            $this->assertStringStartsWith('2 @ 100.00', $changes[0]['properties']['old'][$name]);
            $this->assertStringStartsWith('3 @ 90.00', $changes[0]['properties']['attributes'][$name]);
            $this->assertStringEndsWith('= 318.60', $changes[0]['properties']['attributes'][$name]);
            $this->assertSame("B-{$kind}", $changes[0]['subject_label']);
            $this->assertSame($this->user->id, $changes[0]['causer']['id']);
        }
    }

    public function test_added_and_removed_lines_and_repeated_items(): void
    {
        $bill = ['party_id' => $this->customer->id, 'invoice_date' => '2026-05-10'];
        $id = $this->postJson('/api/v1/sales-invoices', [...$bill, 'lines' => [$this->line(), $this->line(['quantity' => 5])]])->assertCreated()->json('data.id');
        SalesInvoice::find($id)->update(['status' => 'draft']);
        $before = SalesInvoice::find($id)->auditLines();
        $this->assertSame(["Line: {$this->item->name}", "Line: {$this->item->name} (2)"], array_keys($before));

        $this->putJson("/api/v1/sales-invoices/{$id}", [...$bill, 'lines' => [$this->line()]])->assertOk();

        $change = $this->lineEntries('sales_invoice', 'updated')[0]['properties'];
        $this->assertSame(["Line: {$this->item->name} (2)" => null], $change['attributes']);
    }

    public function test_a_removed_voucher_keeps_its_lines(): void
    {
        $ledgers = Ledger::whereIn('system_key', ['cash', 'sales_account'])->get();
        $id = $this->postJson('/api/v1/vouchers', [
            'financial_year_id' => FinancialYear::where('company_id', $this->company->id)->value('id'),
            'voucher_date' => '2026-05-10', 'voucher_type' => 'journal',
            'lines' => [
                ['ledger_id' => $ledgers[0]->id, 'debit' => 500, 'credit' => 0],
                ['ledger_id' => $ledgers[1]->id, 'debit' => 0, 'credit' => 500],
            ],
        ])->assertCreated()->json('data.id');
        $voucher = Voucher::find($id);

        $voucher->deleteWithLines();

        $this->assertNull(Voucher::find($id));
        $entry = $this->lineEntries('voucher', 'deleted')[0];
        $this->assertSame('Dr 500.00', $entry['properties']['old']["Line: {$ledgers[0]->name}"]);
        $this->assertSame('Cr 500.00', $entry['properties']['old']["Line: {$ledgers[1]->name}"]);
        $this->assertSame($voucher->voucher_number, $entry['subject_label']);
    }

    public function test_an_order_line_changed_by_sync_is_recorded(): void
    {
        $id = $this->postJson('/api/v1/purchase-orders', [
            'party_id' => $this->vendor->id, 'po_date' => '2026-05-10', 'lines' => [$this->line()],
        ])->assertCreated()->json('data.id');
        $line = PoLine::where('purchase_order_id', $id)->first();

        $this->postJson('/api/v1/sync/push', ['changes' => [['table' => 'po_lines', 'records' => [['id' => $line->id, 'rate' => 80]]]]])
            ->assertOk()->assertJsonPath('synced_count', 1);

        $entries = $this->entries(['subject_type' => 'purchase_order_line']);
        $this->assertCount(1, $entries);
        $this->assertSame(['rate' => '80.00'], $entries[0]['properties']['attributes']);
        $this->assertSame(PurchaseOrder::find($id)->po_number, $entries[0]['subject_label']);
    }

    public function test_payroll_changes_are_recorded(): void
    {
        $id = $this->postJson('/api/v1/employees', ['name' => 'Asha', 'joining_date' => '2026-01-01'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/employees/{$id}/salary-structure", ['effective_from' => '2026-04-01', 'basic' => 20000])->assertCreated();
        $this->postJson("/api/v1/employees/{$id}/salary-structure", ['effective_from' => '2026-05-01', 'basic' => 25000])->assertCreated();
        $run = $this->postJson('/api/v1/payroll-runs/generate', ['month' => 5, 'year' => 2026, 'working_days' => 26])->assertCreated()->json('data');
        $this->patchJson("/api/v1/payroll-runs/{$run['id']}/entries/{$run['entries'][0]['id']}", ['present_days' => 20])->assertOk();
        Employee::find($id)->update(['bank_account_no' => '998877']);

        $this->assertSame(['bank_account_no' => '998877'], $this->entries(['subject_type' => 'employee', 'event' => 'updated'])[0]['properties']['attributes']);
        $this->assertSame(['Asha'], array_unique(array_column($this->entries(['subject_type' => 'salary_structure']), 'subject_label')));
        $this->assertSame(['is_active' => false], $this->entries(['subject_type' => 'salary_structure', 'event' => 'updated'])[0]['properties']['attributes']);
        $this->assertSame('May 2026', $this->entries(['subject_type' => 'payroll_run'])[0]['subject_label']);
        $this->assertContains(20, array_map(fn ($e) => $e['properties']['attributes']['present_days'] ?? null, $this->entries(['subject_type' => 'payroll_entry'])));
        $this->assertSame([], $this->entries(['subject_type' => 'company_setting', 'search' => 'employee_next_number']));
    }

    public function test_payroll_entries_need_payroll_access(): void
    {
        $this->postJson('/api/v1/employees', ['name' => 'Asha', 'joining_date' => '2026-01-01'])->assertCreated();
        $this->assertNotEmpty($this->entries(['subject_type' => 'employee']));

        $role = Role::create(['company_id' => $this->company->id, 'name' => 'auditor', 'guard_name' => 'web']);
        $role->syncPermissions(['audit.view']);
        $auditor = $this->makeUser($this->company, 'salesman');
        $auditor->syncRoles([$role]);
        Sanctum::actingAs($auditor);

        $this->assertSame([], $this->entries(['subject_type' => 'employee']));
        $this->assertNotContains(Employee::class, array_column($this->entries(), 'subject_type_class'));
        $this->assertNotContains('employee', array_column($this->getJson('/api/v1/reports/audit-trail/filters')->json('subject_types'), 'key'));
        $this->assertCount(1, $this->csv(['subject_type' => 'employee']), 'Only the heading');
    }

    public function test_role_permission_changes_are_recorded(): void
    {
        $permission = fn (string ...$names) => Permission::whereIn('name', $names)->pluck('uuid')->all();
        $id = $this->postJson('/api/v1/roles', ['name' => 'cashier', 'permissions' => $permission('pos.view')])->assertCreated()->json('data.uuid');
        $this->putJson("/api/v1/roles/{$id}", ['permissions' => $permission('sales.view')])->assertOk();
        $this->putJson("/api/v1/roles/{$id}", ['permissions' => $permission('sales.view')])->assertOk();
        $this->deleteJson("/api/v1/roles/{$id}")->assertOk();

        $entries = $this->entries(['subject_type' => 'role']);
        $this->assertSame(['deleted', 'updated', 'updated', 'created'], array_column($entries, 'event'));
        $this->assertEquals(['pos.view' => false, 'sales.view' => true], $entries[1]['properties']['attributes']);
        $this->assertEquals(['pos.view' => true, 'sales.view' => false], $entries[1]['properties']['old']);
        $this->assertSame('cashier', $entries[0]['subject_label'], 'A deleted role keeps its name');
    }

    public function test_setting_changes_are_recorded_without_secrets_or_counters(): void
    {
        $save = fn (array $settings) => $this->putJson('/api/v1/company-settings', ['settings' => $settings])->assertOk();
        $save(['thermal_printer_paper_size' => '2inch', 'ocr_api_key' => 'sk-secret-1111']);
        $save(['thermal_printer_paper_size' => '3inch', 'ocr_api_key' => 'sk-secret-2222']);
        $save(['thermal_printer_paper_size' => '3inch']);
        CompanySetting::getAndIncrementVoucherIndex($this->company->id, 'sales');

        $changed = array_count_values(array_column($this->entries(['subject_type' => 'company_setting']), 'subject_label'));
        $this->assertSame(2, $changed['thermal_printer_paper_size']);
        $this->assertSame(2, $changed['ocr_api_key']);
        $this->assertArrayNotHasKey(CompanySetting::VOUCHERS_INDEX_KEY, $changed);
        $this->assertStringNotContainsString('sk-secret', Activity::pluck('properties')->toJson());
        $size = $this->entries(['subject_type' => 'company_setting', 'search' => '3inch'])[0];
        $this->assertSame('thermal_printer_paper_size', $size['subject_label']);
        $this->assertSame(['thermal_printer_paper_size' => '2inch'], $size['properties']['old']);
    }

    public function test_the_export_has_every_matching_entry_and_no_formulas(): void
    {
        $this->travelTo('2026-05-10 20:00:00'); // 11 May, 01:30 in India
        $this->customer->update(['name' => '=HYPERLINK("x")']);
        $this->customer->update(['name' => 'राम स्टोर']);
        $rows = $this->csv(['subject_type' => 'party', 'event' => 'updated']);

        $this->assertSame(['Date / Time (IST)', 'User', 'Email', 'Module', 'Action', 'Record', 'Changes'], $rows[0]);
        $this->assertCount(3, $rows);
        $this->assertSame(['11-05-2026 01:30:00', $this->user->name, $this->user->email, 'Party', 'Updated', 'राम स्टोर'], array_slice($rows[1], 0, 6));
        $this->assertSame('name: =HYPERLINK("x") → राम स्टोर', $rows[1][6]);

        $this->customer->update(['name' => '=1+1']);
        $this->assertSame("'=1+1", $this->csv(['subject_type' => 'party', 'event' => 'updated'])[1][5]);
    }

    public function test_the_export_covers_more_than_one_chunk(): void
    {
        $row = ['description' => 'updated', 'event' => 'updated', 'company_id' => $this->company->id, 'properties' => '{}', 'log_name' => 'many', 'created_at' => now(), 'updated_at' => now()];
        Activity::insert(array_fill(0, 1100, $row));

        $this->assertCount(Activity::count() + 1, $this->csv());
    }

    public function test_only_auditors_can_export_and_only_their_company(): void
    {
        $this->customer->update(['name' => 'Renamed Customer']);
        Sanctum::actingAs($this->otherUser);
        $this->assertStringNotContainsString('Renamed Customer', json_encode($this->csv()));

        Sanctum::actingAs($this->makeUser($this->company, 'accountant'));
        $this->getJson('/api/v1/reports/audit-trail/export')->assertForbidden();
    }

    public function test_every_type_of_record_has_a_name_column(): void
    {
        $map = (new \ReflectionClass(ReportController::class))->getConstant('AUDIT_SUBJECT_MAP');
        $labels = new \ReflectionMethod(ReportController::class, 'subjectLabels');

        foreach ($map as $class) {
            $this->assertSame([], $labels->invoke(new ReportController, $class, ['none']), $class);
        }
    }

    public function test_a_deleted_user_is_still_named(): void
    {
        $manager = $this->makeUser($this->company, 'manager');
        Sanctum::actingAs($manager);
        $this->customer->update(['name' => 'Changed by manager']);
        Sanctum::actingAs($this->user);
        $manager->delete();

        $this->assertSame($manager->name, $this->entries(['search' => 'Changed by manager'])[0]['causer']['name']);
    }
}
