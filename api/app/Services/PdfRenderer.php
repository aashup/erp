<?php

namespace App\Services;

use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Mpdf\Mpdf;
use Mpdf\Output\Destination;
use Symfony\Component\HttpFoundation\HeaderUtils;

/**
 * Turns a Blade view into an A4 PDF download. DomPDF does it, unless the page has Hindi in it, such as
 * an item or a party name: DomPDF cannot join Hindi letters, so mPDF makes those pages.
 */
class PdfRenderer
{
    public function download(string $view, array $data, string $filename): Response
    {
        $html = view($view, $data)->render();

        if (! self::hasHindi($html)) {
            return Pdf::loadHTML($html)->setPaper('a4', 'portrait')->download($filename);
        }

        $name = str_replace(['/', '\\'], '-', $filename);

        return new Response($this->withMpdf(view($view, $data + ['mpdf' => true])->render()), 200, [
            'Content-Type' => 'application/pdf',
            // With a plain name for clients that cannot read a Hindi one
            'Content-Disposition' => HeaderUtils::makeDisposition('attachment', $name, str_replace('%', '', Str::ascii($name))),
        ]);
    }

    public static function hasHindi(string $text): bool
    {
        return preg_match('/\p{Devanagari}/u', $text) === 1;
    }

    private function withMpdf(string $html): string
    {
        $temporary = storage_path('framework/cache/mpdf');
        File::ensureDirectoryExists($temporary);

        $pdf = new Mpdf([
            'format' => 'A4',
            'tempDir' => $temporary,
            'default_font' => 'dejavusans',
            // Hindi in the middle of English text gets a font that has it
            'autoScriptToLang' => true,
            'autoLangToFont' => true,
        ]);
        $pdf->shrink_tables_to_fit = 1;
        $pdf->WriteHTML($html);

        return $pdf->Output('', Destination::STRING_RETURN);
    }
}
