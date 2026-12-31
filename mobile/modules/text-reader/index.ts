import { requireOptionalNativeModule } from 'expo';
import { File } from 'expo-file-system';

const native = requireOptionalNativeModule<{ read: (uri: string) => Promise<string[]> }>('TextReader');

/** False in Expo Go and in builds made before this module was added. */
export const canReadText = !!native;

/** The lines of text in a photo, read on the phone. Deletes the photo. */
export async function readText(uri: string): Promise<string[]> {
  try {
    return native ? await native.read(uri) : [];
  } finally {
    try { new File(uri).delete(); } catch { /* the system clears its cache folder */ }
  }
}
