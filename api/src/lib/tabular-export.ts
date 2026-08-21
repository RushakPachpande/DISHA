import type { Response } from 'express';
import ExcelJS from 'exceljs';
import { stringify } from 'csv-stringify/sync';

function safeFilename(name: string) {
  return name.replace(/["\r\n]/g, '').trim() || 'export';
}

function safeSheetName(name: string) {
  return name.replace(/[:\\/?*[\]]/g, '-').slice(0, 31) || 'export';
}

function addSheet(workbook: ExcelJS.Workbook, name: string, rows: Record<string, unknown>[]) {
  const sheet = workbook.addWorksheet(safeSheetName(name));
  if (rows.length === 0) return;
  const keys = Object.keys(rows[0]!);
  sheet.columns = keys.map((k) => ({ header: k, key: k, width: 22 }));
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
}

export async function sendWorkbookExport(
  res: Response,
  sheets: { name: string; rows: Record<string, unknown>[] }[],
  filenameBase: string,
  format: string,
) {
  const base = safeFilename(filenameBase);
  if (format === 'csv') {
    const csv = sheets
      .map((sheet) => {
        const body = stringify(sheet.rows, { header: true });
        return sheets.length > 1 ? `${sheet.name}\n${body}` : body;
      })
      .join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`);
    return res.send(`\uFEFF${csv}`);
  }

  const workbook = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    addSheet(workbook, sheet.name, sheet.rows);
  }
  if (workbook.worksheets.length === 0) {
    workbook.addWorksheet(safeSheetName(base));
  }
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  await workbook.xlsx.write(res);
  res.end();
}

export async function sendTabularExport(
  res: Response,
  rows: Record<string, unknown>[],
  filenameBase: string,
  format: string,
) {
  return sendWorkbookExport(res, [{ name: filenameBase, rows }], filenameBase, format);
}
