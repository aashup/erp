import { useState } from 'react';
import { Image, Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMutation } from '@tanstack/react-query';
import { ocrApi, type OcrScanResponse } from '@/api/ocr';
import { OcrReview } from '@/components/purchase/OcrReview';
import { Button, Card, Message, Row, Screen, Txt } from '@/components/ui';
import { useItems, useParties } from '@/hooks/useMasters';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { errorMessage, isOffline } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { useT } from '@/hooks/useT';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'], quality: 0.8,
  // iPhone photos are HEIC, which the server does not read
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

export default function ScanPurchaseInvoice() {
  const tr = useT();
  const colors = useColors();
  const online = useOnlineStatus();
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [problem, setProblem] = useState('');
  const [cameraRefused, setCameraRefused] = useState(false);
  const [result, setResult] = useState<OcrScanResponse | null>(null);
  const mastersLoading = [useItems().isPending, useParties('vendor').isPending].some(Boolean);

  const scan = useMutation({
    mutationFn: async (p: ImagePicker.ImagePickerAsset) => (await ocrApi.scan(p)).data,
    onSuccess: setResult,
    onError: (e) => setProblem(isOffline(e) ? tr('Cannot reach the server. Reading a photo needs a connection.') : errorMessage(e)),
  });

  const use = (res: ImagePicker.ImagePickerResult) => {
    if (res.canceled) return;
    const asset = res.assets[0];
    if (asset.mimeType && !TYPES.includes(asset.mimeType)) return setProblem(tr('Choose a JPG, PNG or WEBP photo'));
    if ((asset.fileSize ?? 0) > 10 * 1024 * 1024) return setProblem(tr('The photo must be under 10 MB'));
    setPhoto(asset);
  };
  const open = async (launch: () => Promise<ImagePicker.ImagePickerResult>) => {
    setProblem('');
    try { use(await launch()); } catch { setProblem(tr('Could not open the camera or photos on this phone.')); }
  };
  const takePhoto = () => open(async () => {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    setCameraRefused(!granted);
    return granted ? ImagePicker.launchCameraAsync(OPTIONS) : { canceled: true, assets: null };
  });
  const choose = () => open(() => ImagePicker.launchImageLibraryAsync(OPTIONS));
  const restart = () => { setResult(null); setPhoto(null); setProblem(''); };

  if (result && !mastersLoading) {
    return result.extracted_data
      ? <OcrReview key={result.log_id} result={result} onRestart={restart} />
      : <Screen title={tr('Scan invoice')}><Message title={tr('Nothing could be read from this photo')} detail={tr('Try again with a sharper photo in good light.')} action={tr('Try another photo')} onAction={restart} /></Screen>;
  }

  return (
    <Screen title={tr('Scan invoice')} footer={photo ? <Button title={tr('Read invoice')} loading={scan.isPending} disabled={!online} onPress={() => { setProblem(''); scan.mutate(photo); }} /> : undefined}>
      <Txt muted style={{ marginBottom: 12 }}>{tr('Take a photo of the vendor\'s invoice. You check everything before it is saved.')}</Txt>
      {!online ? <Card><Txt color={colors.warning}>{tr('You\'re offline. Reading a photo needs a connection. You can still enter the invoice by hand.')}</Txt></Card> : null}
      {photo ? <Image source={{ uri: photo.uri }} accessibilityLabel={tr('Invoice photo')} resizeMode="contain" style={{ width: '100%', height: 320, marginBottom: 12, backgroundColor: colors.border, borderRadius: 8 }} /> : null}
      <Row>
        <Button style={{ flex: 1 }} variant={photo ? 'secondary' : 'primary'} icon="camera" title={photo ? tr('Retake') : tr('Take photo')} disabled={scan.isPending} onPress={takePhoto} />
        <Button style={{ flex: 1 }} variant="secondary" icon="image" title={tr('Choose photo')} disabled={scan.isPending} onPress={choose} />
      </Row>
      {cameraRefused ? (
        <Card style={{ marginTop: 12 }}>
          <Txt style={{ marginBottom: 10 }}>{tr('The app may not use the camera. Allow it in Settings, or choose an existing photo.')}</Txt>
          <Button small variant="secondary" title={tr('Open Settings')} onPress={() => Linking.openSettings()} />
        </Card>
      ) : null}
      {scan.isPending ? <Txt muted style={{ marginTop: 12 }}>{tr('Reading the invoice. This can take up to a minute.')}</Txt> : null}
      {problem ? <Txt color={colors.danger} style={{ marginTop: 12 }}>{problem}</Txt> : null}
    </Screen>
  );
}
