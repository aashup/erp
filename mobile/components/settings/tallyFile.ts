import { tr } from '@/i18n';
/** Read a Tally export. Tally usually writes UTF-16, which File.text() would turn into nonsense. */
export function readTallyXml(bytes: Uint8Array): string {
  const [a, b] = bytes;
  const little = (a === 0xff && b === 0xfe) || (a === 0x3c && b === 0); // byte-order mark, or "<" in UTF-16
  const big = (a === 0xfe && b === 0xff) || (a === 0 && b === 0x3c);
  let text = '';
  if (little || big) {
    const units = new Uint16Array(bytes.length >> 1);
    for (let i = 0; i < units.length; i++) units[i] = little ? bytes[2 * i] | (bytes[2 * i + 1] << 8) : (bytes[2 * i] << 8) | bytes[2 * i + 1];
    for (let i = 0; i < units.length; i += 8192) text += String.fromCharCode(...units.subarray(i, i + 8192));
  } else text = new TextDecoder().decode(bytes);
  text = text.replace(/^\uFEFF/, '');
  // The text is now a string, so an encoding written inside it would be wrong
  if (little || big) text = text.replace(/^(<\?xml[^>]*?)\s+encoding=(["'])[^"']*\2/i, '$1');
  if (!text.trimStart().startsWith('<')) throw new Error(tr('This is not an XML file. Export from Tally as XML and choose that file.'));
  return text;
}
