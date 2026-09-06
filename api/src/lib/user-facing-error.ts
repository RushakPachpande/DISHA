/** Build clear, actionable messages for spreadsheet import and upload failures. */

export type ImportIssueParts = {
  sheetRow: number;
  column?: string;
  value?: string;
  problem: string;
  expected?: string;
  example?: string;
};

function quoteValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '(empty)';
  const clipped = trimmed.length > 80 ? `${trimmed.slice(0, 77)}…` : trimmed;
  return `"${clipped}"`;
}

export function formatImportIssue(parts: ImportIssueParts): string {
  const where = parts.column
    ? `Sheet row ${parts.sheetRow}, column “${parts.column}”`
    : `Sheet row ${parts.sheetRow}`;
  const valueBit =
    parts.value !== undefined
      ? `: ${quoteValue(parts.value)} — ${parts.problem}`
      : `: ${parts.problem}`;
  const expectedBit = parts.expected ? ` Expected: ${parts.expected}.` : '';
  const exampleBit = parts.example ? ` Example: ${parts.example}.` : '';
  return `${where}${valueBit}.${expectedBit}${exampleBit}`
    .replace(/\.\.+/g, '.')
    .replace(/\. \./g, '.');
}

export function summarizeImportFailure(issueCount: number, noun = 'issue'): string {
  const n = Math.max(0, issueCount);
  const label = n === 1 ? noun : `${noun}s`;
  return `Import blocked: ${n} ${label} found. Fix the rows listed below, then upload again. Download Sample Excel if you need the correct column layout.`;
}

export function excelOrCsvRejectedMessage(originalName?: string): string {
  const name = originalName?.trim();
  const fileBit = name ? ` “${name}”` : '';
  return `File${fileBit} is not a supported spreadsheet. Upload an Excel (.xlsx) or CSV (.csv) file. Download Sample Excel for the correct template.`;
}

export function imageUploadRejectedMessage(originalName?: string): string {
  const name = originalName?.trim();
  const fileBit = name ? ` “${name}”` : '';
  return `File${fileBit} is not a supported image. Upload a JPEG, PNG, GIF, or WebP image.`;
}

export function videoUploadRejectedMessage(originalName?: string): string {
  const name = originalName?.trim();
  const fileBit = name ? ` “${name}”` : '';
  return `File${fileBit} is not a supported video. Upload an MP4, WebM, or MOV file.`;
}

export function pdfUploadRejectedMessage(originalName?: string): string {
  const name = originalName?.trim();
  const fileBit = name ? ` “${name}”` : '';
  return `File${fileBit} is not a PDF. Upload a .pdf file only.`;
}

export function missingImportColumnsMessage(expected: string[]): string {
  return `The spreadsheet is missing required columns. Expected headers: ${expected.join(', ')}. Download Sample Excel and keep the header row exactly as shown.`;
}

export function emptyImportMessage(what: string): string {
  return `No ${what} found in the file. Add at least one data row under the header, or download Sample Excel for the correct layout.`;
}

export function noWorksheetMessage(): string {
  return 'The file has no worksheet. Open it in Excel, ensure there is at least one sheet with a header row, save as .xlsx or .csv, and try again.';
}

export function fileRequiredMessage(kind: string): string {
  return `Upload a ${kind} file to continue. Choose an Excel (.xlsx) or CSV (.csv) file from your device.`;
}
