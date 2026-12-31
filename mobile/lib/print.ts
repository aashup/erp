import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { salesInvoicesApi } from '@/api/sales';
import { companySettingsApi } from '@/api/settings';
import { apiBaseUrl } from './config';
import ErpPrint from '@/modules/erp-print';
import { session } from './session';

/** Thermal slip through the phone's print dialog, on the paper size from company settings. */
export async function printThermal(invoiceId: string): Promise<void> {
  const settings = (await companySettingsApi.get()).data.data as unknown as Record<string, unknown>;
  const size = settings.thermal_printer_paper_size === '3inch' ? '3inch' : '2inch';
  const html = (await salesInvoicesApi.getThermalHtml(invoiceId, size)).data;
  await printHtml(html, size === '3inch' ? 80 : 58);
}

/** Android only says the dialog was asked for, which takes a moment. If it never does, let the user press Print again. */
const START_LIMIT = 20_000;

async function orGiveUp(job: Promise<void>): Promise<void> {
  if (Platform.OS !== 'android') return job; // iOS answers when the dialog is closed
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The print dialog did not open')), START_LIMIT); });
  return Promise.race([job, limit]).finally(() => clearTimeout(timer));
}

/** @param widthMm roll paper width; leave out for A4 */
export async function printHtml(html: string, widthMm?: number): Promise<void> {
  try {
    await orGiveUp(ErpPrint ? ErpPrint.print(html, widthMm ?? 0)
      : Print.printAsync({ html, ...(widthMm ? { width: Math.round((widthMm / 25.4) * 72) } : {}) }));
  } catch (e) {
    // iOS reports closing the print dialog as an error
    if (!/did not complete|cancel/i.test(String(e))) throw e;
  }
}

/** Download a PDF that needs sign-in and open the share sheet (WhatsApp, email, printer…). */
export async function sharePdf(path: string, filename: string): Promise<void> {
  const target = new File(Paths.cache, `${filename.replace(/[^\w.-]+/g, '-')}.pdf`);
  const file = await File.downloadFileAsync(`${apiBaseUrl()}/api/v1${path}`, target, {
    headers: { Authorization: `Bearer ${session.token}`, Accept: 'application/pdf' }, idempotent: true,
  });
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
}

export const shareInvoicePdf = (id: string, number: string) => sharePdf(`/sales-invoices/${id}/pdf`, number);
