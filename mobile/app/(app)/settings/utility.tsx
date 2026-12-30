import { useMemo, useState } from 'react';
import { FORMATS, buildCodes, encodeBarcode, labelsHtml, type BarcodeFormat } from '@/components/settings/barcodes';
import { ErrorText } from '@/components/settings/form';
import { LabelPreview } from '@/components/settings/LabelPreview';
import { Button, Card, FieldShell, Input, NumberInput, Screen, Segmented, Select, Toggle, Txt, toNumber } from '@/components/ui';
import { printHtml } from '@/lib/print';
import { toast } from '@/lib/toast';
import { useT } from '@/hooks/useT';
import { trOptions } from '@/i18n';

const clamp = (text: string, min: number, max: number) => Math.min(max, Math.max(min, Math.floor(toNumber(text))));

/** QR code and barcode labels. The web has a page for each; the choices are the same. */
export default function Utility() {
  const tr = useT();
  const [format, setFormat] = useState<BarcodeFormat>('QR');
  const [prefix, setPrefix] = useState('');
  const [postfix, setPostfix] = useState('');
  const [start, setStart] = useState('1');
  const [quantity, setQuantity] = useState('10');
  const [columns, setColumns] = useState<'2' | '3' | '4' | '6'>('4');
  const [size, setSize] = useState('100');
  const [height, setHeight] = useState('60');
  const [showText, setShowText] = useState(true);
  const [printing, setPrinting] = useState(false);
  const isQr = format === 'QR';

  const { codes, problem } = useMemo(() => {
    const list = buildCodes(prefix, clamp(start, 0, 1e12), postfix, clamp(quantity, 1, 500));
    try {
      if (format !== 'QR') list.forEach((c) => encodeBarcode(format, c));
      return { codes: list, problem: '' };
    } catch (e) {
      return { codes: list, problem: (e as Error).message };
    }
  }, [prefix, start, postfix, quantity, format]);

  const chooseFormat = (value: string) => {
    setFormat(value as BarcodeFormat);
    setSize(value === 'QR' ? '100' : '160'); // the web's starting sizes
  };
  const print = async () => {
    setPrinting(true);
    try {
      await printHtml(labelsHtml({ format, codes, columns: Number(columns), size: isQr ? clamp(size, 40, 200) : clamp(size, 80, 300), height: clamp(height, 20, 150), showText }));
    } catch { toast.error(tr('Could not print the labels')); } finally { setPrinting(false); }
  };

  return (
    <Screen title={tr('Print labels')} footer={<Button title={tr('Print {count} label{s}', { count: codes.length, s: codes.length === 1 ? '' : 's' })} icon="printer" loading={printing} disabled={!!problem} onPress={print} />}>
      <Select label={tr('Type')} options={trOptions(FORMATS)} value={format} onChange={chooseFormat} />
      <Txt muted size={13} style={{ marginBottom: 12 }}>{tr(FORMATS.find((f) => f.value === format)?.subtitle ?? '')}</Txt>
      <Input label={tr('Text before the number')} value={prefix} onChangeText={setPrefix} placeholder={tr('ITEM-')} autoCapitalize="characters" autoCorrect={false} />
      <NumberInput label={tr('First number')} value={start} onChangeText={setStart} keyboardType="number-pad" />
      <Input label={tr('Text after the number')} value={postfix} onChangeText={setPostfix} placeholder="-A" autoCapitalize="characters" autoCorrect={false} />
      <NumberInput label={tr('How many (1 to 500)')} value={quantity} onChangeText={setQuantity} keyboardType="number-pad" />
      <NumberInput label={isQr ? tr('Size in pixels (40 to 200)') : tr('Width in pixels (80 to 300)')} value={size} onChangeText={setSize} keyboardType="number-pad" />
      {isQr ? null : <NumberInput label={tr('Height in pixels (20 to 150)')} value={height} onChangeText={setHeight} keyboardType="number-pad" />}
      <FieldShell label={tr('Labels in a row')}><Segmented value={columns} onChange={setColumns} options={(['2', '3', '4', '6'] as const).map((v) => ({ value: v, label: v }))} /></FieldShell>
      <Toggle label={tr('Print the code as text')} value={showText} onChange={setShowText} />
      <ErrorText error={problem} />
      {problem ? null : <Card title={tr('First label')}><LabelPreview format={format} code={codes[0]} showText={showText} />
        {codes.length > 1 ? <Txt muted size={13} style={{ textAlign: 'center', marginTop: 8 }}>{tr('{from} to {to}', { from: codes[0], to: codes[codes.length - 1] })}</Txt> : null}</Card>}
    </Screen>
  );
}
