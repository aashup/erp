import api from '@/lib/axios';

export interface OcrExtractedItem {
  item_name: string;
  hsn_code: string | null;
  quantity: number;
  rate: number;
  discount_percent: number;
  gst_rate: number;
}

export interface OcrExtractedData {
  vendor_name: string | null;
  vendor_gstin: string | null;
  vendor_invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  is_inter_state: boolean;
  items: OcrExtractedItem[];
  total_amount: number | null;
  grand_total: number | null;
  notes: string | null;
  warnings: string[];
}

export interface OcrScanResponse {
  log_id: string;
  extracted_data: OcrExtractedData;
  status: 'success' | 'partial' | 'failed';
}

export const ocrApi = {
  /** @param photo from expo-image-picker or expo-camera */
  scan: (photo: { uri: string; fileName?: string | null; mimeType?: string }) => {
    const formData = new FormData();
    // React Native sends a file as { uri, name, type }
    formData.append('image', { uri: photo.uri, name: photo.fileName ?? 'invoice.jpg', type: photo.mimeType ?? 'image/jpeg' } as unknown as Blob);
    return api.post<OcrScanResponse>('/ocr/scan-invoice', formData, { timeout: 120000 });
  },
};
