<?php

namespace Tests\Feature;

use App\Models\Employee;
use App\Models\PayrollEntry;
use App\Models\PayrollRun;
use App\Services\PdfRenderer;
use Illuminate\Testing\TestResponse;

/** The app in Hindi: messages in Hindi when it asks for them, and Hindi names on PDFs. */
class HindiTest extends OfflineTestCase
{
    private const HINDI = ['X-Language' => 'hi'];

    private function bill(): string
    {
        return $this->postJson('/api/v1/pos/checkout', [
            'godown_id' => $this->godown->id,
            'invoice_date' => '2026-06-01T06:00:00Z',
            'lines' => [$this->line(['quantity' => 3, 'rate' => 150])],
            'payments' => [['mode' => 'cash', 'amount' => 531]],
        ])->assertCreated()->json('data.id');
    }

    /** mPDF made it if the page had Hindi, DomPDF if not. */
    private function assertPdf(TestResponse $response, string $maker): void
    {
        $response->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $pdf = $response->getContent();
        $this->assertStringStartsWith('%PDF', $pdf);
        $this->assertStringContainsStringIgnoringCase($maker, mb_convert_encoding($pdf, 'UTF-8', 'ISO-8859-1').preg_replace('/\x00/', '', $pdf));
        if ($folder = getenv('PDF_FOLDER')) {
            file_put_contents("$folder/{$this->name()}.pdf", $pdf);
        }
    }

    public function test_messages_are_in_hindi_only_when_the_app_asks(): void
    {
        $id = $this->bill();

        $this->deleteJson("/api/v1/sales-invoices/$id", [], self::HINDI)->assertStatus(422)->assertJson(['message' => 'सिर्फ़ ड्राफ़्ट इनवॉइस हटाए जा सकते हैं']);
        // A browser in Hindi still gets the English web app's messages
        $this->deleteJson("/api/v1/sales-invoices/$id", [], ['Accept-Language' => 'hi-IN'])->assertStatus(422)->assertJson(['message' => 'Only draft invoices can be deleted']);
        $this->deleteJson("/api/v1/sales-invoices/$id", [], ['X-Language' => 'xx'])->assertStatus(422)->assertJson(['message' => 'Only draft invoices can be deleted']);
    }

    public function test_field_errors_name_the_field_in_hindi(): void
    {
        $errors = $this->postJson('/api/v1/sales-invoices', [], self::HINDI)->assertStatus(422)->json();

        $this->assertSame('यह ज़रूरी है: इनवॉइस की तारीख।', $errors['errors']['invoice_date'][0]);
        $this->assertDoesNotMatchRegularExpression('/[A-Za-z]{3}/', $errors['message']);
        $this->postJson('/api/v1/sales-invoices', [])->assertStatus(422)->assertJsonPath('errors.invoice_date.0', 'The invoice date field is required.');
    }

    public function test_messages_of_the_framework_are_in_hindi_too(): void
    {
        $this->getJson('/api/v1/sales-invoices/00000000-0000-4000-8000-000000000000', self::HINDI)->assertNotFound()
            ->assertJsonPath('message', 'यह रिकॉर्ड नहीं मिला। शायद इसे हटा दिया गया है।');
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/sales-invoices', self::HINDI + ['Authorization' => 'Bearer no'])->assertUnauthorized()
            ->assertJsonPath('message', 'आप साइन इन नहीं हैं। कृपया फिर से साइन इन करें।');
    }

    public function test_invoice_designs_are_described_in_hindi(): void
    {
        foreach ($this->getJson('/api/v1/invoice-templates', self::HINDI)->assertOk()->json('data') as $design) {
            $this->assertMatchesRegularExpression('/\p{Devanagari}/u', $design['description']);
        }
    }

    public function test_every_message_and_rule_used_has_hindi(): void
    {
        $hindi = json_decode(file_get_contents(lang_path('hi.json')), true);
        $string = "'(?:[^'\\\\]|\\\\.)*'";
        $used = [];
        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(app_path(), \FilesystemIterator::SKIP_DOTS)) as $file) {
            preg_match_all("/__\\(\\s*($string(?:\\s*\\.\\s*$string)*)/", file_get_contents($file), $found);
            foreach ($found[1] as $literal) {
                preg_match_all("/$string/", $literal, $parts);
                $used[] = implode('', array_map(fn ($p) => str_replace("\\'", "'", substr($p, 1, -1)), $parts[0]));
            }
        }

        $this->assertGreaterThan(100, count($used));
        $this->assertSame([], array_values(array_diff($used, array_keys($hindi))));
        foreach ($hindi as $english => $text) {
            preg_match_all('/:[a-z]+/', $english, $a);
            preg_match_all('/:[a-z]+/', $text, $b);
            $this->assertEqualsCanonicalizing($a[0], $b[0], $english);
        }
    }

    public function test_an_invoice_with_hindi_names_is_a_pdf_that_can_show_them(): void
    {
        $id = $this->bill();
        $this->item->update(['name' => 'शुद्ध देसी घी क्रीम 500 ग्राम']);
        $this->company->update(['name' => 'श्री कृष्णा किराना स्टोर', 'address' => 'मुख्य बाज़ार, ज्योति नगर', 'city' => 'इंदौर']);

        $this->assertPdf($this->get("/api/v1/sales-invoices/$id/pdf"), 'mpdf');
    }

    public function test_the_other_template_can_show_hindi_too(): void
    {
        $id = $this->bill();
        $this->item->update(['name' => 'शुद्ध देसी घी क्रीम 500 ग्राम']);

        $this->assertPdf($this->get("/api/v1/sales-invoices/$id/pdf?template=aidway-biotech"), 'mpdf');
    }

    public function test_an_invoice_in_english_is_made_as_before(): void
    {
        $this->assertPdf($this->get("/api/v1/sales-invoices/{$this->bill()}/pdf"), 'dompdf');
    }

    public function test_a_payslip_can_show_a_hindi_name(): void
    {
        $employee = Employee::create(['company_id' => $this->company->id, 'name' => 'प्रियंका शर्मा', 'employment_type' => 'permanent', 'joining_date' => '2026-04-01', 'is_active' => true]);
        $run = PayrollRun::create(['company_id' => $this->company->id, 'month' => 5, 'year' => 2026, 'working_days' => 26, 'status' => 'draft', 'created_by' => $this->user->id]);
        PayrollEntry::create(['payroll_run_id' => $run->id, 'employee_id' => $employee->id, 'present_days' => 26, 'basic' => 12000, 'gross_salary' => 12000, 'net_salary' => 12000, 'total_deductions' => 0]);

        $response = $this->get("/api/v1/payroll-runs/{$run->id}/payslip/{$employee->id}");
        $this->assertPdf($response, 'mpdf');
        $this->assertStringContainsString("filename*=utf-8''Payslip-", $response->headers->get('Content-Disposition'));
    }

    public function test_only_hindi_letters_need_the_other_maker(): void
    {
        $this->assertTrue(PdfRenderer::hasHindi('Total घी'));
        $this->assertFalse(PdfRenderer::hasHindi('Total ₹ 500 é'));
    }
}
