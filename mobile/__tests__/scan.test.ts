import { closestItems, findBatch, matchScan, normalizeCode, parsePackDate, parseScan } from '@/lib/scan';

const GS = '\x1d';
const item = (id: string, name: string, over: object = {}) => ({ id, name, sku: null, unit: 'strip', ...over }) as any;

describe('reading a code', () => {
  test('a plain barcode is the code itself', () => {
    expect(parseScan(' 8901234567890 ')).toEqual({ raw: '8901234567890', code: '8901234567890', names: [], batch: null, made: null, expiry: null });
    expect(parseScan('AB-12').code).toBe('AB-12');
    expect(parseScan('x'.repeat(101)).code).toBeNull();
  });

  test('12, 13 and 14 digit forms of one number are the same', () => {
    for (const c of ['012345678905', '0012345678905', '00012345678905']) expect(normalizeCode(c)).toBe('012345678905');
    expect(normalizeCode('18901234567897')).toBe('18901234567897');
    expect(normalizeCode('00000096385074')).toBe('96385074');
    expect(normalizeCode('00ABC')).toBe('00ABC');
  });

  test.each([
    ['DataMatrix', `010890123456789017280228${'10'}AB12${GS}21SER1`],
    ['with a symbology prefix', `]d2010890123456789017280228${'10'}AB12`],
    ['batch before expiry', `${GS}010890123456789010AB12${GS}17280228`],
    ['printed form', '(01)08901234567890(17)280228(10)AB12'],
    ['web address', 'https://id.example.com/01/08901234567890/10/AB12?17=280228'],
  ])('GS1: %s', (_, raw) => {
    expect(parseScan(raw)).toMatchObject({ code: '8901234567890', batch: 'AB12', expiry: '2028-02-28' });
  });

  test('GS1 dates without a day mean the end of the month, and bad ones are ignored', () => {
    expect(parseScan('(01)08901234567890(11)260200(17)280200')).toMatchObject({ made: '2026-02-01', expiry: '2028-02-29' });
    expect(parseScan('(01)08901234567890(17)281345').expiry).toBeNull();
  });

  test('a long number that only looks like GS1 stays whole', () => {
    expect(parseScan('0112345678901234').code).toBe('0112345678901234');
  });

  test('labelled text from a medicine QR code', () => {
    const lines = 'Unique Product Identification Code: 8901234567890\nProper and Generic Name of the Drug: Paracetamol Tablets IP 650 mg\nBrand Name: Dolo 650\nName and Address of the Manufacturer: Micro Labs, Hosur Road, Bengaluru\nBatch No.: DOBS1234\nDate of Manufacturing: 01/2026\nDate of Expiry: 12/2028\nManufacturing Licence No.: KTK/28/2006';
    const want = { code: '8901234567890', names: ['Dolo 650', 'Paracetamol Tablets IP 650 mg'], batch: 'DOBS1234', made: '2026-01-01', expiry: '2028-12-31' };
    expect(parseScan(lines)).toMatchObject(want);
    expect(parseScan(lines.replace(/\n/g, ', '))).toMatchObject(want);
    expect(parseScan('UPIC=X9|BRAND=Azee 500|B.NO=Z1|MFG DATE=JAN-2026|EXP DATE=DEC-2027|MFG LIC NO=12/A')).toMatchObject({
      code: 'X9', names: ['Azee 500'], batch: 'Z1', made: '2026-01-01', expiry: '2027-12-31',
    });
  });

  test('links and unlabelled lists are not remembered', () => {
    expect(parseScan('https://verify.example.com/?s=123')).toMatchObject({ code: null, names: [] });
    expect(parseScan('X9|Dolo 650|Z1|12/2028')).toMatchObject({ code: null, names: ['X9', 'Dolo 650', 'Z1', '12/2028'] });
  });

  test.each([
    ['12/2026', '2026-12-31'], ['02-28', '2028-02-29'], ['DEC 26', '2026-12-31'], ['Dec.2026', '2026-12-31'], ['31/12/2026', '2026-12-31'],
    ['5 June 2027', '2027-06-05'], ['2027-06-05', '2027-06-05'], ['2027-06', '2027-06-30'], ['31/02/2027', null], ['13/2027', null], ['soon', null],
  ])('date %s', (text, date) => expect(parsePackDate(text, true)).toBe(date));
});

describe('finding the item', () => {
  const dolo = item('d', 'Dolo 650 Tablet', { barcodes: [{ barcode: '8901234567890', unit: 'BOX' }], sku: 'D650' });
  const other = item('o', 'Crocin', { sku: '8901234567890' });

  test('a barcode wins over a SKU, and brings its pack', () => {
    expect(matchScan([other, dolo], parseScan('(01)08901234567890(10)A'))).toEqual({ item: dolo, unit: 'BOX' });
    expect(matchScan([dolo], parseScan('d650'))).toEqual({ item: dolo, unit: null });
    expect(matchScan([dolo], parseScan('890'))).toBeUndefined();
    expect(matchScan([item('n', 'No codes')], parseScan(''))).toBeUndefined();
  });

  test('the whole text is tried too, for a SKU that is a link or a list', () => {
    const link = item('l', 'Link', { sku: 'https://a.example/1' });
    expect(matchScan([link], parseScan('https://a.example/1'))?.item).toBe(link);
  });

  test('batches belong to their item', () => {
    const batches = [{ id: '1', item_id: 'o', batch_number: 'AB1' }, { id: '2', item_id: 'd', batch_number: 'ab1 ' }] as any;
    expect(findBatch(batches, 'd', 'AB1')?.id).toBe('2');
    expect(findBatch(batches, 'd', null)).toBeUndefined();
  });

  test('names: the right strength comes first, one misread letter is forgiven', () => {
    const items = [item('5', 'Dolo 500'), item('6', 'DOLO-650mg Tab'), item('c', 'Crocin 650'), item('a', 'Augmentin 625 Duo'), item('t', 'Tablet Box 650')];
    expect(closestItems(items, ['Paracetamol Tablets IP', 'Dolo 650', 'MICRO LABS']).map((i) => i.id)).toEqual(['6', '5']);
    expect(closestItems(items, ['Augmentln 625', 'Duo'])[0].id).toBe('a');
    expect(closestItems(items, ['650', 'Tablets'])).toEqual([]);
    expect(closestItems(items, [])).toEqual([]);
  });
});
