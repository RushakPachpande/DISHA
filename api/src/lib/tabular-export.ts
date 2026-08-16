import type { Response } from 'express';
import ExcelJS from 'exceljs';
import { stringify } from 'csv-stringify/sync';

function safeFilename(name: string) {
  return name.replace(/["\r\n]/g, '').trim() || 'export';
}

function safeSheetName(name: string) {
  return name.replace(/[:\\/?*[\]]/g, '-').slice(0, 31) || 'export';
}

export async function sendTabularExport(
  res: Response,
  rows: Record<string, unknown>[],
  filenameBase: string,
  format: string,
) {
  const base = safeFilename(filenameBase);
  if (format === 'csv') {
    const csv = stringify(rows, { header: true });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`);
    return res.send(`\uFEFF${csv}`);
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(safeSheetName(base));
  if (rows.length > 0) {
    const keys = Object.keys(rows[0]!);
    sheet.columns = keys.map((k) => ({ header: k, key: k, width: 22 }));
    sheet.addRows(rows);
    sheet.getRow(1).font = { bold: true };
  }
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  await workbook.xlsx.write(res);
  res.end();
}
