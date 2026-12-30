<?php

namespace Tests\Feature;

use App\Models\AccountingGroup;
use App\Models\Employee;
use App\Models\Ledger;
use App\Models\PayrollEntry;
use App\Models\PayrollRun;
use App\Models\SalaryStructure;
use App\Models\Voucher;
use Laravel\Sanctum\Sanctum;

class PayrollTest extends OfflineTestCase
{
    private function employee(string $name = 'Asha', array $salary = ['basic' => 20000]): Employee
    {
        $id = $this->postJson('/api/v1/employees', [
            'name' => $name, 'joining_date' => '2026-01-01', 'is_pf_applicable' => true, 'is_esi_applicable' => true,
        ])->assertCreated()->json('data.id');

        $this->salary($id, '2026-04-01', $salary)->assertCreated();

        return Employee::findOrFail($id);
    }

    private function salary(string $employeeId, string $from, array $amounts)
    {
        return $this->postJson("/api/v1/employees/{$employeeId}/salary-structure", ['effective_from' => $from, ...$amounts]);
    }

    private function deduction(float $amount): array
    {
        return [['definition_id' => 'canteen', 'name' => 'Canteen', 'type' => 'deduction', 'amount' => $amount]];
    }

    private function generate(int $month = 5)
    {
        return $this->postJson('/api/v1/payroll-runs/generate', ['month' => $month, 'year' => 2026, 'working_days' => 26]);
    }

    private function assertBalanced(?Voucher $voucher): void
    {
        $this->assertNotNull($voucher);
        $this->assertGreaterThan(0, (float) $voucher->lines()->sum('debit'));
        $this->assertEqualsWithDelta((float) $voucher->lines()->sum('debit'), (float) $voucher->lines()->sum('credit'), 0.001);
    }

    public function test_the_salary_saved_last_counts_whatever_its_start_date(): void
    {
        // Ids are random, so the same date is tried more than once
        foreach (['2026-03-01', '2026-04-01', '2026-04-01', '2026-04-01', '2026-04-01', '2026-05-01'] as $i => $from) {
            $employee = $this->employee("Employee {$i}");
            $this->salary($employee->id, $from, ['basic' => 30000 + $i])->assertCreated();

            $this->getJson("/api/v1/employees/{$employee->id}/salary-structure")
                ->assertJsonPath('data.basic', number_format(30000 + $i, 2, '.', ''));
            $this->assertEquals(30000 + $i, Employee::with('salaryStructure')->find($employee->id)->salaryStructure?->basic);
        }

        $this->assertCount(6, $this->generate()->assertCreated()->json('data.entries'));
    }

    public function test_empty_amounts_count_as_zero_and_a_failed_save_keeps_the_old_salary(): void
    {
        $employee = $this->employee();
        $this->salary($employee->id, '2026-05-01', ['basic' => 25000, 'hra' => null, 'tds_amount' => null])
            ->assertCreated()->assertJsonPath('data.hra', '0.00');

        SalaryStructure::saved(fn () => throw new \RuntimeException('stopped halfway'));
        $this->salary($employee->id, '2026-06-01', ['basic' => 99000])->assertStatus(500);
        $this->assertEquals(25000, $employee->fresh()->salaryStructure?->basic);
    }

    public function test_an_empty_employment_type_is_no_error(): void
    {
        $id = $this->postJson('/api/v1/employees', ['name' => 'Ravi', 'joining_date' => '2026-01-01', 'employment_type' => null])
            ->assertCreated()->json('data.id');
        $this->assertSame('permanent', Employee::find($id)->employment_type);

        $this->putJson("/api/v1/employees/{$id}", ['employment_type' => 'contract'])->assertOk();
        $this->putJson("/api/v1/employees/{$id}", ['name' => 'Ravi K', 'employment_type' => null])->assertOk();
        $this->assertSame('contract', Employee::find($id)->employment_type);
    }

    public function test_the_vouchers_balance_with_custom_deductions_and_a_salary_below_zero(): void
    {
        $this->employee('Asha', ['basic' => 20000, 'professional_tax' => 200, 'tds_amount' => 300, 'custom_components' => $this->deduction(500)]);
        $owing = $this->employee('Bala', ['basic' => 1000, 'custom_components' => $this->deduction(5000)]);

        $run = PayrollRun::findOrFail($this->generate()->json('data.id'));
        $this->patchJson("/api/v1/payroll-runs/{$run->id}/approve")->assertOk();

        $voucher = $run->fresh()->voucher;
        $this->assertBalanced($voucher);
        $payable = Ledger::findBySystemKey($this->company->id, 'salary_payable');
        $this->assertEquals(5800, $voucher->lines()->where('ledger_id', $payable->id)->sum('credit')); // TDS 300, deductions 5500

        $net = (float) $run->entries()->where('employee_id', $owing->id)->value('net_salary');
        $this->assertLessThan(0, $net);
        $this->assertEquals(-$net, (float) $voucher->lines()->where('ledger_id', $owing->salary_ledger_id)->sum('debit'));

        // Paying takes only what is really paid out
        $cash = Ledger::findBySystemKey($this->company->id, 'cash');
        $this->patchJson("/api/v1/payroll-runs/{$run->id}/mark-paid", [
            'entry_ids' => $run->entries()->pluck('id')->all(), 'payment_ledger_id' => $cash->id,
        ])->assertOk()->assertJsonPath('data.status', 'paid');
        $this->assertBalanced(Voucher::where('voucher_type', 'payment')->sole());
    }

    public function test_a_deleted_draft_can_be_generated_again(): void
    {
        $this->employee();
        $first = $this->generate()->json('data.id');
        $this->generate()->assertStatus(422);
        $this->deleteJson("/api/v1/payroll-runs/{$first}")->assertOk();

        // Another month keeps its deleted draft
        $june = $this->generate(6)->json('data.id');
        $this->deleteJson("/api/v1/payroll-runs/{$june}")->assertOk();

        $second = $this->generate()->assertCreated()->json('data.id');
        $this->assertNotSame($first, $second);
        $this->assertSame(1, PayrollEntry::where('payroll_run_id', $second)->count());
        $this->assertSame(0, PayrollEntry::where('payroll_run_id', $first)->count());
        $this->assertTrue(PayrollRun::onlyTrashed()->whereKey($june)->exists());
    }

    public function test_missing_payroll_ledgers_are_created_on_approval(): void
    {
        $this->employee('Asha', ['basic' => 20000, 'professional_tax' => 200]);
        $keys = ['salary_expense', 'salary_payable', 'pf_payable', 'esi_payable', 'pt_payable'];
        Ledger::whereIn('system_key', $keys)->forceDelete();

        $id = $this->generate()->json('data.id');
        $this->patchJson("/api/v1/payroll-runs/{$id}/approve")->assertOk();

        $this->assertBalanced(PayrollRun::find($id)->voucher);
        $this->assertSame(5, Ledger::whereIn('system_key', $keys)->count());
    }

    public function test_approval_without_a_voucher_is_refused(): void
    {
        $this->employee();
        $id = $this->generate()->json('data.id');
        Ledger::where('system_key', 'salary_expense')->forceDelete();
        AccountingGroup::where('code', '5100')->update(['code' => 'x1']);
        AccountingGroup::where('code', '5200')->update(['code' => 'x2']);

        $this->patchJson("/api/v1/payroll-runs/{$id}/approve")->assertStatus(422);
        $this->assertSame('draft', PayrollRun::find($id)->status);
        $this->assertSame(0, Voucher::count());
    }

    public function test_old_payroll_keeps_a_deleted_employee(): void
    {
        $employee = $this->employee();
        $run = PayrollRun::findOrFail($this->generate()->json('data.id'));
        $this->deleteJson("/api/v1/employees/{$employee->id}")->assertOk();

        $this->getJson("/api/v1/payroll-runs/{$run->id}")->assertJsonPath('data.entries.0.employee.name', 'Asha');
        $this->get("/api/v1/payroll-runs/{$run->id}/payslip/{$employee->id}")
            ->assertOk()->assertHeader('content-type', 'application/pdf');

        $entry = $run->entries()->sole();
        $this->patchJson("/api/v1/payroll-runs/{$run->id}/entries/{$entry->id}", ['present_days' => 13])->assertOk();
        $this->assertEquals(10000, $entry->fresh()->gross_salary);

        $this->patchJson("/api/v1/payroll-runs/{$run->id}/approve")->assertOk();
        $this->assertGreaterThan(0, $run->fresh()->voucher->lines()->where('ledger_id', $employee->salary_ledger_id)->sum('credit'));

        // The employee stays deleted everywhere else
        $this->assertSame([], $this->getJson('/api/v1/employees')->json('data'));
        $this->assertSame([], $this->generate(6)->json('data.entries'));
    }

    public function test_an_entry_of_another_run_cannot_be_changed(): void
    {
        $this->employee();
        $entry = $this->generate()->json('data.entries.0.id');

        Sanctum::actingAs($this->otherUser);
        $own = $this->generate()->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/payroll-runs/{$own}/entries/{$entry}", ['present_days' => 0])->assertNotFound();
        $this->assertSame(26, PayrollEntry::find($entry)->present_days);
    }
}
