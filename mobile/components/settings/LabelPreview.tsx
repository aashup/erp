import { View } from 'react-native';
import { toQR } from 'toqr';
import { Txt } from '@/components/ui';
import { encodeBarcode, type BarcodeFormat } from './barcodes';
import { useT } from '@/hooks/useT';

const CELL = 4;

/** Drawn with plain views: the app has no SVG package. Black on white in every theme, or scanners cannot read it. */
export function LabelPreview({ format, code, showText }: { format: BarcodeFormat; code: string; showText: boolean }) {
  const tr = useT();
  let text = code;
  let art;
  if (format === 'QR') {
    const cells = toQR(code);
    const n = Math.sqrt(cells.length);
    art = Array.from({ length: n }, (_, y) => (
      <View key={y} style={{ flexDirection: 'row' }}>
        {Array.from({ length: n }, (_, x) => <View key={x} style={{ width: CELL, height: CELL, backgroundColor: cells[y * n + x] ? '#000' : '#fff' }} />)}
      </View>
    ));
  } else {
    const encoded = encodeBarcode(format, code);
    text = encoded.text;
    art = <View style={{ flexDirection: 'row', height: 60, alignSelf: 'stretch' }}>{encoded.runs.map((w, i) => <View key={i} style={{ flex: w, backgroundColor: i % 2 ? '#fff' : '#000' }} />)}</View>;
  }
  return <View accessible accessibilityLabel={tr('Label {text}', { text })} style={{ alignItems: 'center', padding: 12, backgroundColor: '#fff' }}>{art}{showText ? <Txt size={13} color="#000" style={{ marginTop: 6 }}>{text}</Txt> : null}</View>;
}
