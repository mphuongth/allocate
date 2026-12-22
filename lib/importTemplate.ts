import type { ImportKind } from './parseExcelPaste'

// Plain digits, and dates with a day past the 12th: a spreadsheet shows these
// the same in every language, so what comes back out can be read.
const EXAMPLES: Record<ImportKind, string[]> = {
  fund: ['15/01/2026', '10000000', '25000', '400'],
  bank: ['15/01/2026', '50000000', '6', '15/07/2026', 'Vietcombank'],
  gold: ['15/01/2026', '30000000', '15000000', '2', 'PNJ'],
}

/** A header and one example row. */
export const templateText = (kind: ImportKind, header: string[]) =>
  [header, EXAMPLES[kind]].map((row) => row.join('\t')).join('\r\n') + '\r\n'

/**
 * The same, as a file Excel opens in columns. Tab-separated UTF-16 is the form
 * it reads alike everywhere: a comma file lands in a single column where the
 * comma is the decimal mark, as in Vietnamese.
 */
export function downloadTemplate(kind: ImportKind, header: string[]): void {
  const text = '\ufeff' + templateText(kind, header)
  const view = new DataView(new ArrayBuffer(text.length * 2))
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true)
  const url = URL.createObjectURL(new Blob([view.buffer], { type: 'text/csv;charset=utf-16le' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `cairn-${kind}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
