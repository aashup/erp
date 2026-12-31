import { requireOptionalNativeModule } from 'expo';

/** Android only. Null on iPhones and in Expo Go, where expo-print is used instead. */
export default requireOptionalNativeModule<{
  /** Resolves when the print dialog has been asked for, not when printing is done. A roll width of 0 means A4. */
  print(html: string, rollWidthMm: number): Promise<void>;
}>('ErpPrint');
