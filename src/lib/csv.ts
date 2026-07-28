// Minimal RFC-4180-ish CSV parsing/serialization for admin bulk uploads.
// Handles quoted cells (embedded commas, quotes, newlines) and CRLF.

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, ""); // strip BOM

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // Drop rows that are entirely empty (trailing newlines, blank lines)
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// Parses a CSV with a header row into records keyed by normalized header
// (lowercased, spaces → underscores). Returns the normalized headers too so
// callers can detect unknown/dynamic columns.
export function parseCsvRecords(text: string): {
  headers: string[];
  records: { line: number; values: Record<string, string> }[];
} {
  const rows = parseCsv(text);
  if (rows.length === 0) return { headers: [], records: [] };
  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const records = rows.slice(1).map((cells, index) => {
    const values: Record<string, string> = {};
    headers.forEach((header, col) => {
      values[header] = (cells[col] ?? "").trim();
    });
    return { line: index + 2, values };
  });
  return { headers, records };
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = cell === null || cell === undefined ? "" : String(cell);
          return /[",\n\r]/.test(value)
            ? `"${value.replace(/"/g, '""')}"`
            : value;
        })
        .join(","),
    )
    .join("\r\n");
}
