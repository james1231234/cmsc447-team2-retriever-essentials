/** Quote a CSV cell and neutralize spreadsheet formulas (=, +, -, @). */
export function escapeCsv(value: unknown): string {
  let text = value == null ? "" : String(value);
  if (/^\s*[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
    text = "'" + text;
  }
  return '"' + text.replaceAll('"', '""') + '"';
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n");
}

/** UTF-8 BOM so Excel opens accented characters correctly. */
export const CSV_BOM = "﻿";
