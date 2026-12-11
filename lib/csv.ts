// CSV text shared by every export of the front end (lib/download.ts saves it). Pure: no DOM, usable in tests and on
// the server. Cells are quoted only when they must be (RFC 4180); what differs from one export to another (separator,
// line ending, BOM, French decimal comma, guard against formulas) is an option of the call, see EXCEL_FR.

export type CsvValue = string | number | boolean | null | undefined;

export interface CsvOptions {
  /** Cell separator; `;` is what a French Excel splits on. Default `,`. */
  separator?: ',' | ';';
  /** Line ending. Default `\n`. */
  eol?: '\n' | '\r\n';
  /** Ends the last line with `eol` too. Default false. */
  finalEol?: boolean;
  /** Writes numbers with a decimal comma (12,5): a French Excel reads 12.5 as a date. */
  decimalComma?: boolean;
  /** Quotes every text cell, not only those that need it (numbers and empty cells stay bare). */
  quoteText?: boolean;
  /**
   * Prefixes with `'` a text starting with `=`, `+`, `@`, a tab or a carriage return, so that a spreadsheet does not
   * run it as a formula (CSV injection).
   */
  formulaGuard?: boolean;
}

/** The dialect of the chart and pair exports: opened by a French Excel with its accents, numbers and columns. */
export const EXCEL_FR: CsvOptions & { bom: true } = {
  separator: ';', eol: '\r\n', decimalComma: true, quoteText: true, formulaGuard: true, bom: true,
};

const FORMULA_START = /^[=+@\t\r]/;

/**
 * One cell: empty for null / undefined, quoted when it holds the separator, a double quote or a line break (every
 * text cell with `quoteText`).
 */
export function csvCell(v: CsvValue, options: CsvOptions = {}): string {
  const { separator = ',', decimalComma = false, quoteText = false, formulaGuard = false } = options;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return decimalComma ? String(v).replace('.', ',') : String(v);
  let s = String(v);
  if (formulaGuard && FORMULA_START.test(s)) s = `'${s}`;
  const quote = (quoteText && typeof v === 'string') || s.includes(separator) || /["\r\n]/.test(s);
  return quote ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The whole file: one line per row (the header is the first row), cells through csvCell. */
export function csvText(rows: readonly (readonly CsvValue[])[], options: CsvOptions = {}): string {
  const eol = options.eol ?? '\n';
  const text = rows.map((r) => r.map((v) => csvCell(v, options)).join(options.separator ?? ',')).join(eol);
  return options.finalEol && rows.length ? text + eol : text;
}

/** Rows of a list of flat objects, under the keys of the first one (header first). */
export function objectRows(data: readonly Record<string, unknown>[]): CsvValue[][] {
  if (!data.length) return [];
  const keys = Object.keys(data[0]);
  return [keys, ...data.map((item) => keys.map((k) => toValue(item[k])))];
}

/** A value of a flat object: arrays and objects as their text (`a,b`), as the former export did. */
const toValue = (v: unknown): CsvValue =>
  v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : String(v);
