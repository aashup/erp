<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\SalaryStructure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SalaryStructureController extends Controller
{
    public function storeForEmployee(Request $request, Employee $employee): JsonResponse
    {
        $this->authorize('update', $employee);

        $validated = $request->validate([
            'effective_from' => 'required|date',
            'basic' => 'required|numeric|min:0',
            'hra' => 'nullable|numeric|min:0',
            'da' => 'nullable|numeric|min:0',
            'conveyance' => 'nullable|numeric|min:0',
            'medical' => 'nullable|numeric|min:0',
            'special_allowance' => 'nullable|numeric|min:0',
            'professional_tax'  => 'nullable|numeric|min:0',
            'tds_amount'        => 'nullable|numeric|min:0',
            'custom_components' => 'nullable|array',
            'custom_components.*.definition_id' => 'required|string',
            'custom_components.*.name'          => 'required|string',
            'custom_components.*.type'          => 'required|in:earning,deduction',
            'custom_components.*.amount'        => 'required|numeric|min:0',
        ]);

        $structure = DB::transaction(function () use ($validated, $employee) {
            // Deactivate previous structure
            // One by one, so the audit trail records each
            SalaryStructure::where('employee_id', $employee->id)->where('is_active', true)->get()
                ->each(fn (SalaryStructure $old) => $old->update(['is_active' => false]));

            return SalaryStructure::create(array_merge($this->emptyAsZero($validated), [
                'company_id' => $employee->company_id,
                'employee_id' => $employee->id,
                'is_active' => true,
            ]));
        });

        return response()->json(['data' => $structure], 201);
    }

    public function show(SalaryStructure $salaryStructure): JsonResponse
    {
        $this->requireAnyPermission('payroll.view');

        return response()->json(['data' => $salaryStructure]);
    }

    public function update(Request $request, SalaryStructure $salaryStructure): JsonResponse
    {
        $this->requireAnyPermission('payroll.edit');

        $validated = $request->validate([
            'effective_from' => 'sometimes|date',
            'basic' => 'sometimes|numeric|min:0',
            'hra' => 'nullable|numeric|min:0',
            'da' => 'nullable|numeric|min:0',
            'conveyance' => 'nullable|numeric|min:0',
            'medical' => 'nullable|numeric|min:0',
            'special_allowance' => 'nullable|numeric|min:0',
            'professional_tax' => 'nullable|numeric|min:0',
            'tds_amount' => 'nullable|numeric|min:0',
        ]);

        $salaryStructure->update($this->emptyAsZero($validated));

        return response()->json(['data' => $salaryStructure]);
    }

    public function destroy(SalaryStructure $salaryStructure): JsonResponse
    {
        $this->requireAnyPermission('payroll.delete');

        $salaryStructure->delete();

        return response()->json(['message' => __('Salary structure deleted')]);
    }

    /** An amount left empty arrives as null, which its column does not take. */
    private function emptyAsZero(array $validated): array
    {
        $amounts = ['hra', 'da', 'conveyance', 'medical', 'special_allowance', 'professional_tax', 'tds_amount'];

        foreach ($amounts as $amount) {
            if (array_key_exists($amount, $validated)) {
                $validated[$amount] ??= 0;
            }
        }

        return $validated;
    }
}
