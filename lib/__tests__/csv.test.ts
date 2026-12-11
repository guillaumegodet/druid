import { afterEach, describe, expect, it, vi } from 'vitest';
import { csvCell, csvText, EXCEL_FR, objectRows } from '../csv';
import { saveCsv } from '../download';

describe('csvCell', () => {
  it('leaves plain values as they are', () => {
    expect(csvCell('Nantes')).toBe('Nantes');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(0)).toBe('0');
  });

  it('turns null and undefined into an empty cell', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('quotes cells holding a comma, a double quote or a line break', () => {
    expect(csvCell('Dupont, Martin')).toBe('"Dupont, Martin"');
    expect(csvCell('the "best" journal')).toBe('"the ""best"" journal"');
    expect(csvCell('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(csvCell('a\rb')).toBe('"a\rb"');
  });

  it('quotes the separator of the file, not the other one', () => {
    expect(csvCell('a;b')).toBe('a;b');
    expect(csvCell('a;b', { separator: ';' })).toBe('"a;b"');
    expect(csvCell('a,b', { separator: ';' })).toBe('a,b');
  });

  it('quotes every text cell with quoteText, never numbers nor empty cells', () => {
    expect(csvCell('Nantes', { quoteText: true })).toBe('"Nantes"');
    expect(csvCell('', { quoteText: true })).toBe('""');
    expect(csvCell(12, { quoteText: true })).toBe('12');
    expect(csvCell(null, { quoteText: true })).toBe('');
    expect(csvCell(true, { quoteText: true })).toBe('true');
  });

  it('writes a decimal comma on request', () => {
    expect(csvCell(12.5, { decimalComma: true })).toBe('12,5');
    expect(csvCell(12.5)).toBe('12.5');
  });

  it('neutralises a formula on request', () => {
    expect(csvCell('=HYPERLINK()', { formulaGuard: true })).toBe("'=HYPERLINK()");
    expect(csvCell('+33', { formulaGuard: true })).toBe("'+33");
    expect(csvCell('a=b', { formulaGuard: true })).toBe('a=b');
    expect(csvCell('=1')).toBe('=1');
  });
});

describe('csvText', () => {
  it('joins rows with \\n, without a final line ending by default', () => {
    expect(csvText([['a', 'b'], [1, 'x, y']])).toBe('a,b\n1,"x, y"');
  });

  it('writes an empty row as an empty line', () => {
    expect(csvText([['a'], [], ['b']])).toBe('a\n\nb');
  });

  it('ends the last line on request', () => {
    expect(csvText([['a'], ['b']], { eol: '\r\n', finalEol: true })).toBe('a\r\nb\r\n');
    expect(csvText([], { finalEol: true })).toBe('');
  });

  it('writes the French spreadsheet dialect (chart and pair exports)', () => {
    const csv = csvText([['Name', 'Value'], ['Ré "x"', 12.5], ['=HYPERLINK()', null]], EXCEL_FR);
    expect(csv).toBe('"Name";"Value"\r\n"Ré ""x""";12,5\r\n"\'=HYPERLINK()";');
  });
});

describe('objectRows', () => {
  it('puts the keys of the first object as the header', () => {
    expect(objectRows([{ a: 'x', b: 1 }, { a: 'y', b: null }])).toEqual([['a', 'b'], ['x', 1], ['y', null]]);
  });

  it('writes arrays as text, and nothing for no data', () => {
    expect(objectRows([{ a: ['p', 'q'] }])).toEqual([['a'], ['p,q']]);
    expect(objectRows([])).toEqual([]);
  });
});

describe('saveCsv', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Captures the blob and the file name of the download, without a DOM. */
  const capture = () => {
    const out: { blob?: Blob; fileName?: string; clicked: boolean } = { clicked: false };
    const anchor = { href: '', download: '', click: () => { out.clicked = true; out.fileName = anchor.download; }, remove: () => {} };
    vi.stubGlobal('document', { createElement: () => anchor, body: { appendChild: () => {} } });
    vi.stubGlobal('URL', { createObjectURL: (b: Blob) => { out.blob = b; return 'blob:x'; }, revokeObjectURL: () => {} });
    vi.stubGlobal('window', { setTimeout: () => 0 });
    return out;
  };

  it('writes the rows, separated by \\n, without a BOM by default', async () => {
    const out = capture();
    saveCsv('list.csv', [['a', 'b'], [1, 2], [3, 'x, y']]);
    expect(out.clicked).toBe(true);
    expect(out.fileName).toBe('list.csv');
    expect(out.blob!.type).toBe('text/csv;charset=utf-8');
    expect(await out.blob!.text()).toBe('a,b\n1,2\n3,"x, y"');
  });

  it('prefixes a UTF-8 BOM on request', async () => {
    const out = capture();
    saveCsv('list.csv', [['a'], ['é']], { bom: true });
    const bytes = new Uint8Array(await out.blob!.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it('passes the dialect on', async () => {
    const out = capture();
    saveCsv('list.csv', [['a', 'b'], ['x', 1.5]], EXCEL_FR);
    const bytes = new Uint8Array(await out.blob!.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(await out.blob!.text()).toBe('"a";"b"\r\n"x";1,5'); // text() drops the BOM
  });
});
