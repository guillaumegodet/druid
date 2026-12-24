// File downloads triggered from the browser: the generic blob download and the CSV exports (text built by lib/csv.ts).

import { csvText, type CsvOptions, type CsvValue } from './csv';

/** Triggers the download of a blob under the given file name. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Downloads a CSV file: the rows (header first) through csvText. `bom` prefixes a UTF-8 byte order mark, so that Excel
 * reads the accents.
 */
export function saveCsv(fileName: string, rows: readonly (readonly CsvValue[])[], { bom = false, ...options }: CsvOptions & { bom?: boolean } = {}): void {
  const text = csvText(rows, options);
  downloadBlob(new Blob(bom ? ['\ufeff', text] : [text], { type: 'text/csv;charset=utf-8' }), fileName);
}

/** Downloads a file the server gives at an address of the application (an archived PDF). */
export function downloadUrl(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.click();
}
