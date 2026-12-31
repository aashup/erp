import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, StyleSheet, Vibration, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button, Loading, Message, Sheet, Txt } from '@/components/ui';
import { useT } from '@/hooks/useT';
import { canReadText, readText } from '@/modules/text-reader';

/**
 * The camera, reading one code after another. `message` is what to tell the user.
 * With `onText` there is also a button that reads the printed words. `children` covers the camera and stops it.
 */
export function CodeScanner({ title, message, onMessage, onCode, onText, onClose, children }: {
  title: string; message: string; onMessage: (message: string) => void; onCode: (code: string) => void; onText?: (lines: string[]) => void; onClose: () => void; children?: ReactNode;
}) {
  const tr = useT();
  const [permission, request] = useCameraPermissions();
  const [reading, setReading] = useState(false);
  const camera = useRef<CameraView>(null);
  const last = useRef({ code: '', at: 0 });
  const asked = useRef(false);
  const covered = !!children;

  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
    asked.current = true;
    request().catch(() => undefined);
  }, [permission, request]);

  // The same pack is often still in view when the camera comes back
  useEffect(() => { if (!covered) last.current.at = Date.now(); }, [covered]);

  const scanned = (code: string) => {
    if (reading || covered) return;
    // The camera reports a code many times a second. Count it again only after it left the picture
    const repeated = code === last.current.code && Date.now() - last.current.at < 1200;
    last.current = { code, at: Date.now() };
    if (repeated) return;
    Vibration.vibrate(60);
    onCode(code);
  };

  const read = async () => {
    setReading(true);
    try {
      const photo = await camera.current?.takePictureAsync({ quality: 0.8 });
      const lines = photo ? await readText(photo.uri) : [];
      if (lines.length) onText?.(lines);
      else onMessage(tr('No words could be read. Hold the pack flat in good light and try again.'));
    } catch {
      onMessage(tr('The photo could not be read. Try again.'));
    } finally {
      setReading(false);
    }
  };

  return (
    <Sheet visible title={title} onClose={onClose} scroll={covered} footer={permission?.granted && !covered ? (
      <>
        <Txt bold style={{ textAlign: 'center' }}>{message || tr('Point the camera at a barcode or QR code')}</Txt>
        {onText && canReadText ? <Button style={{ marginTop: 10 }} variant="secondary" icon="type" title={tr('Read the name instead')} loading={reading} onPress={read} /> : null}
      </>
    ) : undefined}>
      {covered ? children : !permission ? <Loading /> : permission.granted ? (
        <View style={{ flex: 1 }}>
          <CameraView ref={camera} style={StyleSheet.absoluteFill} onBarcodeScanned={({ data }) => scanned(data)}
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'codabar', 'qr', 'datamatrix'] }} />
        </View>
      ) : (
        <Message title={tr('Camera access is off')} detail={tr('Allow the camera to scan barcodes, or close this and search by name or SKU.')}
          action={permission.canAskAgain ? tr('Allow camera') : tr('Open settings')}
          onAction={() => { (permission.canAskAgain ? request() : Linking.openSettings()).catch(() => undefined); }} />
      )}
    </Sheet>
  );
}
