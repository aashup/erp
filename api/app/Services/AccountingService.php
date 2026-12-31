<?php

namespace App\Services;

use App\Models\AccountingGroup;
use App\Models\CompanySetting;
use App\Models\Employee;
use App\Models\FinancialYear;
use App\Models\Ledger;
use App\Models\Party;
use App\Models\PayrollRun;
use App\Models\PurchaseInvoice;
use App\Models\SalesInvoice;
use App\Models\Voucher;
use Illuminate\Support\Facades\DB;

class AccountingService
{
    /**
     * Create a journal entry for a confirmed Sales Invoice.
     *
     * Dr: Party Debtor Ledger (grand_total)
     *   Cr: Sales Ledger (taxable_amount)
     *   Cr: Output CGST/SGST/IGST Ledgers
     *   Cr or Dr: Round Off Ledger (what is left)
     */
    public function postSalesInvoice(SalesInvoice $invoice, string $userId): ?Voucher
    {
        $companyId = $invoice->company_id;
        $party = Party::find($invoice->party_id);

        // A vendor buying from us has no debtor ledger; its creditor ledger takes the entry
        $partyLedgerId = $party?->debtor_ledger_id ?? $party?->creditor_ledger_id;
        if (! $partyLedgerId) {
            return null;
        }

        $salesLedger = Ledger::findBySystemKey($companyId, 'sales_account');
        if (! $salesLedger) {
            return null;
        }

        $fy = $invoice->financialYear;
        if (! $fy) {
            return null;
        }

        return DB::transaction(function () use ($invoice, $party, $partyLedgerId, $salesLedger, $companyId, $userId, $fy) {
            $voucherNumber = $this->generateVoucherNumber($companyId, 'sales');

            $entry = Voucher::create([
                'company_id' => $companyId,
                'financial_year_id' => $fy->id,
                'voucher_number' => $voucherNumber,
                'voucher_date' => $invoice->invoice_date,
                'voucher_type' => 'sales',
                'narration' => "Sales Invoice #{$invoice->invoice_number} to {$party->name}",
                'source' => 'auto',
                'reference_type' => SalesInvoice::class,
                'reference_id' => $invoice->id,
                'is_posted' => true,
                'created_by' => $userId,
            ]);

            // Dr: Party Debtor Ledger (grand_total)
            $entry->lines()->create([
                'ledger_id' => $partyLedgerId,
                'debit' => $invoice->grand_total,
                'credit' => 0,
                'narration' => "Sale to {$party->name}",
            ]);

            // Cr: Sales Ledger (taxable_amount)
            $entry->lines()->create([
                'ledger_id' => $salesLedger->id,
                'debit' => 0,
                'credit' => $invoice->taxable_amount,
                'narration' => 'Sales revenue',
            ]);

            // Cr: GST output ledgers
            $this->addGstCreditLines($entry, $companyId, $invoice->cgst_total, $invoice->sgst_total, $invoice->igst_total, 'output');

            // Round-off balancing line: the bill's own round off, and the paisa by which CGST and SGST,
            // rounded one by one, can differ from the total
            $roundOff = round($invoice->grand_total - $invoice->taxable_amount - $invoice->cgst_total - $invoice->sgst_total - $invoice->igst_total, 2);
            if (abs($roundOff) > 0.001) {
                $roundOffLedger = Ledger::findBySystemKey($companyId, 'round_off');
                if (! $roundOffLedger) {
                    $indirectIncomeGroup = AccountingGroup::where('company_id', $companyId)
                        ->where('name', 'Indirect Income')->first();
                    if ($indirectIncomeGroup) {
                        $roundOffLedger = Ledger::firstOrCreate(
                            ['company_id' => $companyId, 'system_key' => 'round_off'],
                            ['name' => 'Round Off', 'group_id' => $indirectIncomeGroup->id, 'is_system' => true, 'created_by' => $userId]
                        );
                    }
                }
                if ($roundOffLedger) {
                    if ($roundOff > 0) {
                        // Rounded up → customer paid more → Cr round_off (income)
                        $entry->lines()->create(['ledger_id' => $roundOffLedger->id, 'debit' => 0, 'credit' => $roundOff, 'narration' => 'Round Off']);
                    } else {
                        // Rounded down → customer paid less → Dr round_off (expense)
                        $entry->lines()->create(['ledger_id' => $roundOffLedger->id, 'debit' => abs($roundOff), 'credit' => 0, 'narration' => 'Round Off']);
                    }
                }
            }

            return $entry;
        });
    }

    /**
     * Create a journal entry for a Purchase Invoice.
     *
     * Dr: Purchase Ledger (taxable_amount)
     * Dr: Input CGST/SGST/IGST Ledgers
     *   Cr: Party Creditor Ledger (grand_total)
     */
    public function postPurchaseInvoice(PurchaseInvoice $invoice, string $userId): ?Voucher
    {
        $companyId = $invoice->company_id;
        $party = Party::find($invoice->party_id);

        if (! $party || ! $party->creditor_ledger_id) {
            return null;
        }

        $purchaseLedger = Ledger::findBySystemKey($companyId, 'purchase_account');
        if (! $purchaseLedger) {
            return null;
        }

        $fy = $invoice->financialYear;
        if (! $fy) {
            return null;
        }

        return DB::transaction(function () use ($invoice, $party, $purchaseLedger, $companyId, $userId, $fy) {
            $voucherNumber = $this->generateVoucherNumber($companyId, 'purchase');

            $entry = Voucher::create([
                'company_id' => $companyId,
                'financial_year_id' => $fy->id,
                'voucher_number' => $voucherNumber,
                'voucher_date' => $invoice->invoice_date,
                'voucher_type' => 'purchase',
                'narration' => "Purchase Invoice #{$invoice->invoice_number} from {$party->name}",
                'source' => 'auto',
                'reference_type' => PurchaseInvoice::class,
                'reference_id' => $invoice->id,
                'is_posted' => true,
                'created_by' => $userId,
            ]);

            // Dr: Purchase Ledger (taxable_amount)
            $entry->lines()->create([
                'ledger_id' => $purchaseLedger->id,
                'debit' => $invoice->taxable_amount,
                'credit' => 0,
                'narration' => 'Purchase expense',
            ]);

            // Dr: GST input ledgers
            $this->addGstDebitLines($entry, $companyId, $invoice->cgst_total, $invoice->sgst_total, $invoice->igst_total, 'input');

            // Cr: Party Creditor Ledger (grand_total)
            $entry->lines()->create([
                'ledger_id' => $party->creditor_ledger_id,
                'debit' => 0,
                'credit' => $invoice->grand_total,
                'narration' => "Purchase from {$party->name}",
            ]);

            return $entry;
        });
    }

    /**
     * Remove the auto-posted voucher(s) of a document that was cancelled, edited or deleted.
     */
    public function removeVouchers(string $referenceType, string $referenceId): void
    {
        Voucher::where('reference_type', $referenceType)
            ->where('reference_id', $referenceId)
            ->each(function ($voucher) {
                $voucher->lines()->delete();
                $voucher->delete();
            });
    }

    /**
     * Create a journal entry for a Payment (paying a vendor).
     *
     * Dr: Party Creditor Ledger (amount)
     *   Cr: Cash/Bank Ledger (amount)
     */
    public function postPayment(string $companyId, Party $party, float $amount, string $paymentMode, string $receiptDate, string $narration, string $userId, ?string $referenceType = null, ?string $referenceId = null): ?Voucher
    {
        // Refunding a customer: a party without a creditor ledger is posted to its debtor ledger
        $partyLedgerId = $party->creditor_ledger_id ?? $party->debtor_ledger_id;
        if (! $partyLedgerId) {
            return null;
        }

        $cashOrBank = $this->getCashOrBankLedger($companyId, $paymentMode);
        if (! $cashOrBank) {
            return null;
        }

        $fy = $this->getCurrentFY($companyId, $receiptDate);
        if (! $fy) {
            return null;
        }

        return DB::transaction(function () use ($companyId, $party, $partyLedgerId, $amount, $cashOrBank, $receiptDate, $narration, $userId, $fy, $referenceType, $referenceId) {
            $voucherNumber = $this->generateVoucherNumber($companyId, 'payment');

            $entry = Voucher::create([
                'company_id' => $companyId,
                'financial_year_id' => $fy->id,
                'voucher_number' => $voucherNumber,
                'voucher_date' => $receiptDate,
                'voucher_type' => 'payment',
                'narration' => $narration,
                'source' => 'auto',
                'reference_type' => $referenceType,
                'reference_id' => $referenceId,
                'is_posted' => true,
                'created_by' => $userId,
            ]);

            // Dr: Party Creditor Ledger (reduces creditor balance)
            $entry->lines()->create([
                'ledger_id' => $partyLedgerId,
                'debit' => $amount,
                'credit' => 0,
                'narration' => "Payment to {$party->name}",
            ]);

            // Cr: Cash/Bank Ledger
            $entry->lines()->create([
                'ledger_id' => $cashOrBank->id,
                'debit' => 0,
                'credit' => $amount,
                'narration' => "Payment via {$cashOrBank->name}",
            ]);

            return $entry;
        });
    }

    /**
     * Create a journal entry for a Receipt (receiving from customer).
     *
     * Dr: Cash/Bank Ledger (amount)
     *   Cr: Party Debtor Ledger (amount)
     */
    public function postReceipt(string $companyId, Party $party, float $amount, string $paymentMode, string $receiptDate, string $narration, string $userId, ?string $referenceType = null, ?string $referenceId = null): ?Voucher
    {
        // Refund from a vendor: a party without a debtor ledger is posted to its creditor ledger
        $partyLedgerId = $party->debtor_ledger_id ?? $party->creditor_ledger_id;
        if (! $partyLedgerId) {
            return null;
        }

        $cashOrBank = $this->getCashOrBankLedger($companyId, $paymentMode);
        if (! $cashOrBank) {
            return null;
        }

        $fy = $this->getCurrentFY($companyId, $receiptDate);
        if (! $fy) {
            return null;
        }

        return DB::transaction(function () use ($companyId, $party, $partyLedgerId, $amount, $cashOrBank, $receiptDate, $narration, $userId, $fy, $referenceType, $referenceId) {
            $voucherNumber = $this->generateVoucherNumber($companyId, 'receipt');

            $entry = Voucher::create([
                'company_id' => $companyId,
                'financial_year_id' => $fy->id,
                'voucher_number' => $voucherNumber,
                'voucher_date' => $receiptDate,
                'voucher_type' => 'receipt',
                'narration' => $narration,
                'source' => 'auto',
                'reference_type' => $referenceType,
                'reference_id' => $referenceId,
                'is_posted' => true,
                'created_by' => $userId,
            ]);

            // Dr: Cash/Bank Ledger
            $entry->lines()->create([
                'ledger_id' => $cashOrBank->id,
                'debit' => $amount,
                'credit' => 0,
                'narration' => "Receipt via {$cashOrBank->name}",
            ]);

            // Cr: Party Debtor Ledger (reduces debtor balance)
            $entry->lines()->create([
                'ledger_id' => $partyLedgerId,
                'debit' => 0,
                'credit' => $amount,
                'narration' => "Receipt from {$party->name}",
            ]);

            return $entry;
        });
    }

    /**
     * Create a journal entry for an approved Payroll Run.
     *
     * Dr: Salary Expense (gross + employer PF + employer ESI)
     *   Cr: [Per-employee salary ledger] (net salary per employee)
     *       or Dr, when the deductions are more than the salary: the employee owes the difference
     *   Cr: Salary Payable shared (TDS, custom deductions — fallback for employees without individual ledger)
     *   Cr: PF Payable (employee PF + employer PF)
     *   Cr: ESI Payable (employee ESI + employer ESI)
     *   Cr: PT Payable (professional tax)
     */
    public function postPayroll(PayrollRun $run, string $userId): ?Voucher
    {
        $companyId = $run->company_id;
        $run->loadMissing('entries.employee');

        $totalGross = (float) $run->total_gross;
        $totalPfEmployer = (float) $run->total_pf_employer;
        $totalEsiEmployer = (float) $run->total_esi_employer;

        $totalPfEmployee = $run->entries->sum('pf_employee');
        $totalEsiEmployee = $run->entries->sum('esi_employee');
        $totalPt = $run->entries->sum('professional_tax');
        $totalTds = $run->entries->sum('tds');

        $totalCustom = $run->entries->sum(fn ($entry) => collect($entry->custom_components)
            ->where('type', 'deduction')->sum('amount'));

        $salaryExpenseLedger = $this->getOrCreatePayrollLedger($companyId, 'salary_expense');
        $salaryPayableLedger = $this->getOrCreatePayrollLedger($companyId, 'salary_payable');

        if (! $salaryExpenseLedger || ! $salaryPayableLedger) {
            return null;
        }

        $voucherDate = date('Y-m-d', mktime(0, 0, 0, $run->month, 1, $run->year));
        $fy = $this->getCurrentFY($companyId, $voucherDate);
        if (! $fy) {
            return null;
        }

        return DB::transaction(function () use (
            $run, $companyId, $userId, $fy, $voucherDate,
            $totalGross, $totalPfEmployer, $totalEsiEmployer,
            $totalPfEmployee, $totalEsiEmployee, $totalPt, $totalTds, $totalCustom,
            $salaryExpenseLedger, $salaryPayableLedger
        ) {
            $periodLabel = date('F Y', mktime(0, 0, 0, $run->month, 1, $run->year));
            $voucherNumber = $this->generateVoucherNumber($companyId, 'payroll');

            $entry = Voucher::create([
                'company_id' => $companyId,
                'financial_year_id' => $fy->id,
                'voucher_number' => $voucherNumber,
                'voucher_date' => $voucherDate,
                'voucher_type' => 'payroll',
                'narration' => "Payroll for {$periodLabel}",
                'source' => 'auto',
                'reference_type' => PayrollRun::class,
                'reference_id' => $run->id,
                'is_posted' => true,
                'created_by' => $userId,
            ]);

            // Dr: Salary Expense = gross + employer PF + employer ESI
            $totalExpense = $totalGross + $totalPfEmployer + $totalEsiEmployer;
            $entry->lines()->create([
                'ledger_id' => $salaryExpenseLedger->id,
                'debit' => $totalExpense,
                'credit' => 0,
                'narration' => "Salary expense for {$periodLabel}",
            ]);

            // Cr: Per-employee net salary (individual ledgers; fallback to shared salary_payable)
            foreach ($run->entries as $payrollEntry) {
                $empNet = round((float) $payrollEntry->net_salary, 2);
                if ($empNet == 0) {
                    continue;
                }
                $ledgerId = ($payrollEntry->employee && $payrollEntry->employee->salary_ledger_id)
                    ? $payrollEntry->employee->salary_ledger_id
                    : $salaryPayableLedger->id;

                $entry->lines()->create([
                    'ledger_id' => $ledgerId,
                    'debit' => max(-$empNet, 0),
                    'credit' => max($empNet, 0),
                    'narration' => 'Net salary — ' . ($payrollEntry->employee?->name ?? $payrollEntry->employee_id),
                ]);
            }

            // Cr: PF Payable
            $totalPf = round((float) $totalPfEmployee + $totalPfEmployer, 2);
            if ($totalPf > 0) {
                $pfLedger = $this->getOrCreatePayrollLedger($companyId, 'pf_payable') ?? $salaryPayableLedger;
                $entry->lines()->create([
                    'ledger_id' => $pfLedger->id,
                    'debit' => 0,
                    'credit' => $totalPf,
                    'narration' => 'PF payable (employee + employer)',
                ]);
            }

            // Cr: ESI Payable
            $totalEsi = round((float) $totalEsiEmployee + $totalEsiEmployer, 2);
            if ($totalEsi > 0) {
                $esiLedger = $this->getOrCreatePayrollLedger($companyId, 'esi_payable') ?? $salaryPayableLedger;
                $entry->lines()->create([
                    'ledger_id' => $esiLedger->id,
                    'debit' => 0,
                    'credit' => $totalEsi,
                    'narration' => 'ESI payable (employee + employer)',
                ]);
            }

            // Cr: PT Payable
            if ($totalPt > 0) {
                $ptLedger = $this->getOrCreatePayrollLedger($companyId, 'pt_payable') ?? $salaryPayableLedger;
                $entry->lines()->create([
                    'ledger_id' => $ptLedger->id,
                    'debit' => 0,
                    'credit' => round((float) $totalPt, 2),
                    'narration' => 'Professional tax payable',
                ]);
            }

            // Cr: TDS (added to shared salary_payable)
            if ($totalTds > 0) {
                $entry->lines()->create([
                    'ledger_id' => $salaryPayableLedger->id,
                    'debit' => 0,
                    'credit' => round((float) $totalTds, 2),
                    'narration' => 'TDS payable',
                ]);
            }

            // Cr: custom deductions (kept in shared salary_payable, like TDS)
            if ($totalCustom > 0) {
                $entry->lines()->create([
                    'ledger_id' => $salaryPayableLedger->id,
                    'debit' => 0,
                    'credit' => round((float) $totalCustom, 2),
                    'narration' => 'Other salary deductions',
                ]);
            }

            return $entry;
        });
    }

    /**
     * Create a payment voucher when selected payroll employees are marked as paid.
     *
     * Dr: [Per-employee salary ledger] (clears the liability posted at approval)
     *   Cr: Cash / Bank (total disbursed)
     */
    public function postPayrollPayment(PayrollRun $run, array $entries, Ledger $paymentLedger, string $userId): ?Voucher
    {
        $companyId = $run->company_id;

        $salaryPayableLedger = $this->getOrCreatePayrollLedger($companyId, 'salary_payable');

        $voucherDate = now()->format('Y-m-d');
        $fy = $this->getCurrentFY($companyId, $voucherDate);
        if (! $fy || ! $salaryPayableLedger) {
            return null;
        }

        // Nothing is paid out to an employee whose deductions are more than the salary
        $totalAmount = collect($entries)->sum(fn ($e) => max((float) $e->net_salary, 0));
        $periodLabel = date('F Y', mktime(0, 0, 0, $run->month, 1, $run->year));
        $count = count($entries);

        return DB::transaction(function () use (
            $companyId, $userId, $fy, $voucherDate, $run,
            $entries, $paymentLedger, $salaryPayableLedger,
            $totalAmount, $periodLabel, $count
        ) {
            $voucherNumber = $this->generateVoucherNumber($companyId, 'payment');

            $voucher = Voucher::create([
                'company_id'         => $companyId,
                'financial_year_id'  => $fy->id,
                'voucher_number'     => $voucherNumber,
                'voucher_date'       => $voucherDate,
                'voucher_type'       => 'payment',
                'narration'          => "Salary payment — {$periodLabel} ({$count} employee" . ($count > 1 ? 's' : '') . ')',
                'source'             => 'auto',
                'reference_type'     => PayrollRun::class,
                'reference_id'       => $run->id,
                'is_posted'          => true,
                'created_by'         => $userId,
            ]);

            // Dr: per-employee salary ledger (clears the liability)
            foreach ($entries as $payrollEntry) {
                $empNet = round((float) $payrollEntry->net_salary, 2);
                if ($empNet <= 0) {
                    continue;
                }
                $ledgerId = ($payrollEntry->employee && $payrollEntry->employee->salary_ledger_id)
                    ? $payrollEntry->employee->salary_ledger_id
                    : $salaryPayableLedger->id;

                $voucher->lines()->create([
                    'ledger_id' => $ledgerId,
                    'debit'     => $empNet,
                    'credit'    => 0,
                    'narration' => 'Salary paid — ' . ($payrollEntry->employee?->name ?? $payrollEntry->employee_id),
                ]);
            }

            // Cr: Cash / Bank — single total line
            $voucher->lines()->create([
                'ledger_id' => $paymentLedger->id,
                'debit'     => 0,
                'credit'    => round($totalAmount, 2),
                'narration' => 'Salary disbursed via ' . $paymentLedger->name,
            ]);

            return $voucher;
        });
    }

    /**
     * Add GST credit lines (for sales — output GST).
     */
    private function addGstCreditLines(Voucher $entry, string $companyId, float $cgst, float $sgst, float $igst, string $prefix): void
    {
        if ($cgst > 0) {
            $ledger = Ledger::findBySystemKey($companyId, "{$prefix}_cgst");
            if ($ledger) {
                $entry->lines()->create([
                    'ledger_id' => $ledger->id,
                    'debit' => 0,
                    'credit' => $cgst,
                    'narration' => strtoupper($prefix).' CGST',
                ]);
            }
        }

        if ($sgst > 0) {
            $ledger = Ledger::findBySystemKey($companyId, "{$prefix}_sgst");
            if ($ledger) {
                $entry->lines()->create([
                    'ledger_id' => $ledger->id,
                    'debit' => 0,
                    'credit' => $sgst,
                    'narration' => strtoupper($prefix).' SGST',
                ]);
            }
        }

        if ($igst > 0) {
            $ledger = Ledger::findBySystemKey($companyId, "{$prefix}_igst");
            if ($ledger) {
                $entry->lines()->create([
                    'ledger_id' => $ledger->id,
                    'debit' => 0,
                    'credit' => $igst,
                    'narration' => strtoupper($prefix).' IGST',
                ]);
            }
        }
    }

    /**
     * Add GST debit lines (for purchases — input GST).
     */
    private function addGstDebitLines(Voucher $entry, string $companyId, float $cgst, float $sgst, float $igst, string $prefix): void
    {
        if ($cgst > 0) {
            $ledger = Ledger::findBySystemKey($companyId, "{$prefix}_cgst");
            if ($ledger) {
                $entry->lines()->create([
                    'ledger_id' => $ledger->id,
                    'debit' => $cgst,
                    'credit' => 0,
                    'narration' => strtoupper($prefix).' CGST',
                ]);
            }
        }

        if ($sgst > 0) {
            $ledger = Ledger::findBySystemKey($companyId, "{$prefix}_sgst");
            if ($ledger) {
                $entry->lines()->create([
                    'ledger_id' => $ledger->id,
                    'debit' => $sgst,
                    'credit' => 0,
                    'narration' => strtoupper($prefix).' SGST',
                ]);
            }
        }

        if ($igst > 0) {
            $ledger = Ledger::findBySystemKey($companyId, "{$prefix}_igst");
            if ($ledger) {
                $entry->lines()->create([
                    'ledger_id' => $ledger->id,
                    'debit' => $igst,
                    'credit' => 0,
                    'narration' => strtoupper($prefix).' IGST',
                ]);
            }
        }
    }

    /**
     * Pay an advance to an employee.
     *
     * Dr: Employee Advances Account (receivable from employee)
     *   Cr: Cash / Bank Ledger (money going out)
     */
    public function postAdvancePayment(Employee $employee, Ledger $paymentLedger, float $amount, string $advanceDate, ?string $description, string $userId): ?Voucher
    {
        $companyId = $employee->company_id;

        $advanceLedger = $this->getOrCreateAdvanceLedger($companyId);
        if (! $advanceLedger) {
            return null;
        }

        $fy = $this->getCurrentFY($companyId, $advanceDate);
        if (! $fy) {
            return null;
        }

        return DB::transaction(function () use (
            $companyId, $userId, $fy, $advanceDate,
            $employee, $paymentLedger, $advanceLedger, $amount, $description
        ) {
            $voucherNumber = $this->generateVoucherNumber($companyId, 'payment');
            $narration = $description
                ? "Advance to {$employee->name} — {$description}"
                : "Advance paid to {$employee->name}";

            $voucher = Voucher::create([
                'company_id'        => $companyId,
                'financial_year_id' => $fy->id,
                'voucher_number'    => $voucherNumber,
                'voucher_date'      => $advanceDate,
                'voucher_type'      => 'payment',
                'narration'         => $narration,
                'source'            => 'advance',
                'reference_type'    => Employee::class,
                'reference_id'      => $employee->id,
                'is_posted'         => true,
                'created_by'        => $userId,
            ]);

            // Dr: Employee Advances (receivable increases)
            $voucher->lines()->create([
                'ledger_id' => $advanceLedger->id,
                'debit'     => round($amount, 2),
                'credit'    => 0,
                'narration' => "Advance to {$employee->name}",
            ]);

            // Cr: Cash / Bank (cash goes out)
            $voucher->lines()->create([
                'ledger_id' => $paymentLedger->id,
                'debit'     => 0,
                'credit'    => round($amount, 2),
                'narration' => "Paid via {$paymentLedger->name}",
            ]);

            return $voucher;
        });
    }

    /**
     * Find or lazy-create the company's Employee Advances ledger.
     * Creates it under group code 1240 (Loans & Advances Asset) or falls back to 1200 (Current Assets).
     */
    private function getOrCreateAdvanceLedger(string $companyId): ?Ledger
    {
        $existing = Ledger::where('company_id', $companyId)
            ->where('system_key', 'employee_advances_account')
            ->first();

        if ($existing) {
            return $existing;
        }

        $group = AccountingGroup::where('company_id', $companyId)->where('code', '1240')->first()
            ?? AccountingGroup::where('company_id', $companyId)->where('code', '1200')->first();

        if (! $group) {
            return null;
        }

        return Ledger::create([
            'company_id'          => $companyId,
            'name'                => 'Employee Advances',
            'group_id'            => $group->id,
            'system_key'          => 'employee_advances_account',
            'opening_balance'     => 0,
            'opening_type'        => 'dr',
            'opening_date'        => null,
            'is_bill_wise'        => false,
            'is_cost_center_applicable' => false,
            'allow_manual_entry'  => false,
            'is_system'           => true,
        ]);
    }

    /**
     * Find a payroll system ledger, or create it for a company whose accounts were
     * loaded before it was one of the defaults. Null when its group is missing too.
     */
    private function getOrCreatePayrollLedger(string $companyId, string $systemKey): ?Ledger
    {
        if ($existing = Ledger::findBySystemKey($companyId, $systemKey)) {
            return $existing;
        }

        // Name and group codes as in DefaultGroupsService, with the parent group as fallback
        [$name, $codes] = match ($systemKey) {
            'salary_expense' => ['Salary Expense', ['5100', '5200']],
            'salary_payable' => ['Salary Payable', ['2022', '2020', '2000']],
            'pf_payable' => ['PF Payable', ['2010', '2000']],
            'esi_payable' => ['ESI Payable', ['2010', '2000']],
            'pt_payable' => ['Professional Tax Payable', ['2010', '2000']],
        };

        $groups = AccountingGroup::where('company_id', $companyId)->whereIn('code', $codes)->get()->keyBy('code');
        $code = collect($codes)->first(fn ($code) => $groups->has($code));

        return $code ? Ledger::createOrFirst(
            ['company_id' => $companyId, 'system_key' => $systemKey],
            ['name' => $name, 'group_id' => $groups[$code]->id, 'is_system' => true, 'allow_manual_entry' => true],
        ) : null;
    }

    /**
     * Get Cash or Bank ledger based on payment mode.
     */
    private function getCashOrBankLedger(string $companyId, string $paymentMode): ?Ledger
    {
        if ($paymentMode === 'cash') {
            return Ledger::findBySystemKey($companyId, 'cash');
        }

        // bank, cheque, upi, other → all go to bank ledger
        // Look for any ledger under the bank_account group
        $bankGroup = AccountingGroup::findBySystemKey($companyId, 'bank_account');
        if ($bankGroup) {
            $bankLedger = Ledger::where('company_id', $companyId)
                ->where('group_id', $bankGroup->id)
                ->first();
            if ($bankLedger) {
                return $bankLedger;
            }
        }

        return Ledger::findBySystemKey($companyId, 'cash');
    }

    /**
     * Find the financial year for a given date.
     */
    private function getCurrentFY(string $companyId, string $date): ?FinancialYear
    {
        return FinancialYear::forDate($companyId, $date)
            ?? FinancialYear::where('company_id', $companyId)
                ->where('is_current', true)
                ->first();
    }

    /**
     * Generate a unique voucher number using company-specific sequential counter.
     *
     * @param  string  $type  (sales, purchase, payment, receipt, journal, contra)
     * @return string Formatted voucher number (e.g., "PUR-00001")
     */
    private function generateVoucherNumber(string $companyId, string $type): string
    {
        $nextNumber = CompanySetting::getAndIncrementVoucherIndex($companyId, $type);
        $prefix = Voucher::getTypePrefix($type);

        return $prefix.'-'.str_pad($nextNumber, 5, '0', STR_PAD_LEFT);
    }
}
