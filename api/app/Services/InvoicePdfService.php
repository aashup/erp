<?php

namespace App\Services;

use App\Helpers\NumberToWords;
use App\Models\Company;
use App\Models\CompanySetting;
use App\Models\SalesInvoice;
use Illuminate\Http\Response;

class InvoicePdfService
{
    /**
     * The given sales invoice as a PDF download.
     */
    public function download(SalesInvoice $invoice, ?string $templateSlug = null): Response
    {
        // Load relationships
        $invoice->loadMissing([
            'lines.item',
            'lines.batch',
            'lines.godown',
            'party',
            'branch',
            'godown',
        ]);

        // Get company
        $company = Company::find($invoice->company_id);

        // Resolve template
        if (! $templateSlug) {
            $templateSlug = CompanySetting::getValue(
                $invoice->company_id,
                'default_invoice_template',
                'pharma-distributor'
            );
        }

        $viewName = InvoiceTemplateRegistry::getViewName($templateSlug);

        $amounts = InvoiceAmounts::printed($invoice);

        // Prepare view data
        $data = [
            'invoice' => $invoice,
            'company' => $company,
            'party' => $invoice->party,
            'lines' => $invoice->lines,
            'amountInWords' => NumberToWords::convert($amounts['netPayable']),
            ...$amounts,
        ];

        return app(PdfRenderer::class)->download($viewName, $data, "Invoice-{$invoice->invoice_number}.pdf");
    }

    /**
     * Generate rendered HTML string for the given sales invoice.
     */
    public function generateHtml(SalesInvoice $invoice, ?string $templateSlug = null, ?string $paperSize = null): string
    {
        // Load relationships
        $invoice->loadMissing([
            'lines.item',
            'lines.batch',
            'lines.godown',
            'party',
            'branch',
            'godown',
        ]);

        // Get company
        $company = Company::find($invoice->company_id);

        // Resolve template
        if (! $templateSlug) {
            $templateSlug = CompanySetting::getValue(
                $invoice->company_id,
                'default_invoice_template',
                'pharma-distributor'
            );
        }

        $viewName = InvoiceTemplateRegistry::getViewName($templateSlug);

        $amounts = InvoiceAmounts::printed($invoice);

        // Prepare view data
        $data = [
            'invoice' => $invoice,
            'company' => $company,
            'party' => $invoice->party,
            'lines' => $invoice->lines,
            'amountInWords' => NumberToWords::convert($amounts['netPayable']),
            ...$amounts,
            'paperSize' => $paperSize ?? '2inch',
        ];

        return view($viewName, $data)->render();
    }
}
