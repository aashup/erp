import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Vibration, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Loading, Message, Sheet, Txt } from '@/components/ui';
import { useT } from '@/hooks/useT';

/** Scans one code after another. `onCode` adds the item and returns what to tell the user. */
export function Scanner({ onCode, onClose }: { onCode: (code: string) => string; onClose: () => void }) {
  const tr = useT();
  const [permission, request] = useCameraPermissions();
  const [message, setMessage] = useState(tr('Point the camera at a barcode'));
  const last = useRef({ code: '', at: 0 });
  const asked = useRef(false);

  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
    asked.current = true;
    request().catch(() => undefined);
  }, [permission, request]);

  const scanned = (code: string) => {
    // The camera reports a code many times a second. Count it again only after it left the picture
    const repeated = code === last.current.code && Date.now() - last.current.at < 1200;
    last.current = { code, at: Date.now() };
    if (repeated) return;
    Vibration.vibrate(60);
    setMessage(onCode(code));
  };

  return (
    <Sheet visible title={tr('Scan items')} onClose={onClose} scroll={false}
      footer={permission?.granted ? <Txt bold style={{ textAlign: 'center' }}>{message}</Txt> : undefined}>
      {!permission ? <Loading /> : permission.granted ? (
        <View style={{ flex: 1 }}>
          <CameraView style={StyleSheet.absoluteFill} onBarcodeScanned={({ data }) => scanned(data)}
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'codabar', 'qr'] }} />
        </View>
      ) : (
        <Message title={tr('Camera access is off')} detail={tr('Allow the camera to scan barcodes, or close this and search by name or SKU.')}
          action={permission.canAskAgain ? tr('Allow camera') : tr('Open settings')}
          onAction={() => { (permission.canAskAgain ? request() : Linking.openSettings()).catch(() => undefined); }} />
      )}
    </Sheet>
  );
}
