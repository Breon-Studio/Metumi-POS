import "server-only";
import ExcelJS from "exceljs";
import { LOGO_PNG_BASE64 } from "@brand/logo-data";
import { BRAND } from "@brand/brand";
import type { Check } from "./ledger";

/** Mix an ARGB colour with white (f = how much white, 0–1). */
const lighten = (argb: string, f: number) =>
  "FF" + [2, 4, 6].map((i) => Math.round(parseInt(argb.slice(i, i + 2), 16) + (255 - parseInt(argb.slice(i, i + 2), 16)) * f).toString(16).padStart(2, "0")).join("").toUpperCase();

/* Brand palette (brand/brand.ts). "red", "gold" and "blue" are the brand's primary, accent and secondary
   colours; error states use a fixed red so they stay red whatever the brand. */
export const C = {
  red: BRAND.colors.primary as string,
  redDark: BRAND.colors.primaryDark as string,
  red50: BRAND.colors.primaryTint as string,
  gold: BRAND.colors.accent as string,
  gold50: BRAND.colors.accentTint as string,
  blue: BRAND.colors.secondary as string,
  blue50: BRAND.colors.secondaryTint as string,
  cream: "FFF8F8F6",
  line: "FFE8E9EA",
  charcoal: "FF1A1A1A",
  grey: "FF6B6D70",
  green: "FF2E7D32",
  green50: "FFE8F5E9",
  white: "FFFFFFFF",
  amber50: "FFFFF4D6",
  error: "FFC62828",
  error50: "FFFDECEA",
};
/* The site's DM Sans / DM Serif Display fall back to Arial / Georgia, which every PC has. */
export const SANS = "Arial";
export const SERIF = "Georgia";
export const KES = '"KES" #,##0;[Red]-"KES" #,##0;"–"';
export const KES0 = '"KES" #,##0;[Red]-"KES" #,##0;"KES" 0';
/** plain amounts for wide tables (the sheet subtitle says they are KES) */
export const AMT = '#,##0;[Red]-#,##0;"–"';
export const KES2 = '#,##0.00;[Red]-#,##0.00;"–"';
export const NUM = '#,##0.##;[Red]-#,##0.##;"–"';
export const INT = '#,##0;[Red]-#,##0;"–"';
export const PCT = '0.0%;[Red]-0.0%;"–"';
export const DELTA = '+0%;[Red]-0%;"±0%"';

export type WS = ExcelJS.Worksheet;
export type Fmt = string | null;
export const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
export const thin = (argb = C.line): Partial<ExcelJS.Border> => ({ style: "thin", color: { argb } });
export const font = (o: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: SANS, size: 9.5, color: { argb: C.charcoal }, ...o });

export const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00+03:00`).toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" });
export const shortDate = (iso: string) => new Date(`${iso}T12:00:00+03:00`).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });
export const time = (d: Date) => d.toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Nairobi" });
export const stamp = (d: Date) => d.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

export const colLetter = (n: number) => {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
export const ref = (row: number, col: number, abs = false) => (abs ? `$${colLetter(col)}$${row}` : `${colLetter(col)}${row}`);
/** quoted sheet name for formulas */
export const sheetRef = (name: string) => `'${name.replace(/'/g, "''")}'`;

export function workbook(title: string, generatedAt: Date) {
  const wb = new ExcelJS.Workbook();
  wb.creator = BRAND.appName;
  wb.company = BRAND.name;
  wb.created = generatedAt;
  wb.modified = generatedAt;
  wb.title = title;
  wb.calcProperties.fullCalcOnLoad = true;
  const logo = wb.addImage({ base64: LOGO_PNG_BASE64, extension: "png" });
  return { wb, logo };
}

export function newSheet(wb: ExcelJS.Workbook, name: string, widths: number[], o: { landscape?: boolean; tab?: string; footer?: string } = {}): WS {
  const ws = wb.addWorksheet(name, {
    properties: { tabColor: { argb: o.tab ?? C.red }, defaultRowHeight: 18 },
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: o.landscape ? "landscape" : "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.25 },
    },
    headerFooter: { oddFooter: `&L&7${BRAND.name}${o.footer ? ` · ${o.footer}` : ""}&C&7&A&R&7Page &P of &N` },
  });
  ws.columns = widths.map((w) => ({ width: w }));
  return ws;
}

/** Logo, red eyebrow, serif title and the red/gold/blue stripe from the logo. Returns the next free row. */
export function header(ws: WS, logo: number, eyebrow: string, title: string, sub: string, span: number): number {
  ws.getRow(1).height = 22;
  ws.getRow(2).height = 30;
  ws.getRow(3).height = 18;
  ws.addImage(logo, { tl: { col: 0.15, row: 0.25 }, ext: { width: 132, height: 55 } });
  // first column clear of the logo (~20 characters wide)
  let titleCol = 1;
  for (let acc = 0; acc < 20 && titleCol < span; titleCol++) acc += ws.getColumn(titleCol).width ?? 9;
  const last = Math.max(span, titleCol + 2);
  for (const r of [1, 2, 3]) ws.mergeCells(r, titleCol, r, last);
  const e = ws.getCell(1, titleCol);
  e.value = `—  ${eyebrow.toUpperCase()}`;
  e.font = font({ size: 8, bold: true, color: { argb: C.red } });
  e.alignment = { vertical: "bottom" };
  const t = ws.getCell(2, titleCol);
  t.value = title;
  t.font = { name: SERIF, size: 20, color: { argb: C.charcoal } };
  t.alignment = { vertical: "middle" };
  const s = ws.getCell(3, titleCol);
  s.value = sub;
  s.font = font({ size: 9, color: { argb: C.grey } });
  ws.getRow(4).height = 5;
  const stripe = BRAND.stripe;
  for (let c = 1; c <= last; c++) ws.getCell(4, c).fill = fill(stripe[Math.min(stripe.length - 1, Math.floor(((c - 1) * stripe.length) / last))]);
  return 6;
}

export function sectionTitle(ws: WS, row: number, text: string, span: number, aside?: string) {
  ws.mergeCells(row, 1, row, aside ? span - 2 : span);
  const c = ws.getCell(row, 1);
  c.value = text;
  c.font = { name: SERIF, size: 13, color: { argb: C.charcoal } };
  if (aside) {
    ws.mergeCells(row, span - 1, row, span);
    const a = ws.getCell(row, span - 1);
    a.value = aside;
    a.font = font({ size: 8, color: { argb: C.grey } });
    a.alignment = { horizontal: "right", vertical: "bottom" };
  }
  for (let col = 1; col <= span; col++) ws.getCell(row, col).border = { bottom: thin(C.red) };
  ws.getRow(row).height = 24;
}

export function tableHeader(ws: WS, row: number, labels: string[], numericFrom = 99, startCol = 1) {
  const r = ws.getRow(row);
  r.height = 24;
  labels.forEach((l, i) => {
    const c = r.getCell(startCol + i);
    c.value = l.toUpperCase();
    c.font = font({ size: 7.5, bold: true, color: { argb: C.white } });
    c.fill = fill(C.red);
    c.alignment = { vertical: "middle", horizontal: startCol + i >= numericFrom ? "right" : "left", wrapText: true, indent: i === 0 ? 1 : 0 };
    c.border = { right: thin(C.redDark) };
  });
}

export function bodyRow(ws: WS, row: number, values: ExcelJS.CellValue[], formats: Fmt[], zebra: boolean, startCol = 1) {
  const r = ws.getRow(row);
  r.height = 17;
  values.forEach((v, i) => {
    const c = r.getCell(startCol + i);
    c.value = v;
    c.font = font();
    if (formats[i]) c.numFmt = formats[i]!;
    c.alignment = { vertical: "middle", horizontal: formats[i] ? "right" : "left", indent: i === 0 ? 1 : 0 };
    c.border = { bottom: thin() };
    if (zebra) c.fill = fill(C.cream);
  });
}

export function totalRow(ws: WS, row: number, values: ExcelJS.CellValue[], formats: Fmt[], startCol = 1) {
  const r = ws.getRow(row);
  r.height = 22;
  values.forEach((v, i) => {
    const c = r.getCell(startCol + i);
    c.value = v;
    c.font = font({ size: 10, bold: true });
    if (formats[i]) c.numFmt = formats[i]!;
    c.alignment = { vertical: "middle", horizontal: formats[i] ? "right" : "left", indent: i === 0 ? 1 : 0 };
    c.border = { top: { style: "medium", color: { argb: C.charcoal } }, bottom: { style: "double", color: { argb: C.charcoal } } };
    c.fill = fill(C.white);
  });
}

/** SUM formula with a cached result so phone previews (which don't calculate) still show the total. */
export const sumF = (col: number, first: number, last: number, result: number, fn: "SUM" | "SUBTOTAL" = "SUM"): ExcelJS.CellValue =>
  last < first ? 0 : { formula: fn === "SUM" ? `SUM(${ref(first, col)}:${ref(last, col)})` : `SUBTOTAL(109,${ref(first, col)}:${ref(last, col)})`, result };
export const f = (formula: string, result: number | string): ExcelJS.CellValue => ({ formula, result });

/** KPI cards: each card is `width` columns wide. Returns the row after the cards. */
export function cards(ws: WS, row: number, items: { label: string; value: ExcelJS.CellValue; fmt: string; sub?: string; tone?: "red" | "green" | "grey" }[], width: number, perRow: number, firstCol = 1): number {
  items.forEach((it, i) => {
    const top = row + Math.floor(i / perRow) * 4;
    const c1 = firstCol + (i % perRow) * width;
    const c2 = c1 + width - 1;
    if (c2 > c1) for (let r = top; r <= top + 2; r++) ws.mergeCells(r, c1, r, c2);
    const l = ws.getCell(top, c1);
    l.value = it.label.toUpperCase();
    l.font = font({ size: 7, bold: true, color: { argb: C.grey } });
    const v = ws.getCell(top + 1, c1);
    v.value = it.value;
    v.numFmt = it.fmt;
    v.font = { name: SERIF, size: 17, color: { argb: it.tone === "red" ? C.red : it.tone === "green" ? C.green : C.charcoal } };
    const s = ws.getCell(top + 2, c1);
    s.value = it.sub ?? "";
    s.font = font({ size: 7.5, color: { argb: C.grey } });
    for (let r = top; r <= top + 2; r++)
      for (let cc = c1; cc <= c2; cc++) {
        const cell = ws.getCell(r, cc);
        cell.fill = fill(C.cream);
        cell.alignment = { indent: 1, vertical: "middle", horizontal: "left", shrinkToFit: r === top + 1 };
        cell.border = {
          top: r === top ? { style: "medium", color: { argb: C.red } } : undefined,
          bottom: r === top + 2 ? thin() : undefined,
          left: cc === c1 ? thin() : undefined,
          right: cc === c2 ? thin() : undefined,
        };
      }
    ws.getRow(top + 1).height = 26;
  });
  return row + Math.ceil(items.length / perRow) * 4;
}

/** In-cell bar chart (Excel data bar), brand coloured. */
const BAR: Record<string, string> = { [C.red]: lighten(C.red, 0.68), [C.gold]: lighten(C.gold, 0.5), [C.blue]: lighten(C.blue, 0.62) };
export function dataBar(ws: WS, range: string, color = C.red) {
  color = BAR[color] ?? color; // light tints so the figures stay readable on top
  ws.addConditionalFormatting({
    ref: range,
    rules: [{ type: "dataBar", priority: 1, gradient: false, cfvo: [{ type: "num", value: 0 }, { type: "max" }], color: { argb: color } } as unknown as ExcelJS.ConditionalFormattingRule],
  });
}

export function note(ws: WS, row: number, text: string, span: number, color = C.grey, height = 26) {
  ws.mergeCells(row, 1, row, span);
  const c = ws.getCell(row, 1);
  c.value = text;
  c.font = font({ size: 8.5, color: { argb: color } });
  c.alignment = { wrapText: true, vertical: "top" };
  ws.getRow(row).height = height;
}

/** A row of "Label  value" pairs in a definition-list style; returns next row. */
export function facts(ws: WS, row: number, pairs: [string, ExcelJS.CellValue][], labelCols: [number, number], valueCols: [number, number]): number {
  for (const [label, value] of pairs) {
    if (labelCols[1] > labelCols[0]) ws.mergeCells(row, labelCols[0], row, labelCols[1]);
    if (valueCols[1] > valueCols[0]) ws.mergeCells(row, valueCols[0], row, valueCols[1]);
    const l = ws.getCell(row, labelCols[0]);
    l.value = label;
    l.font = font({ size: 8.5, bold: true, color: { argb: C.grey } });
    const v = ws.getCell(row, valueCols[0]);
    v.value = value;
    v.font = font({ size: 9.5 });
    v.alignment = { wrapText: true, vertical: "top" };
    for (let c = labelCols[0]; c <= valueCols[1]; c++) ws.getCell(row, c).border = { bottom: thin() };
    row++;
  }
  return row;
}

const RESULT_STYLE: Record<Check["result"], [string, string]> = {
  PASS: [C.green50, C.green],
  WARN: [C.amber50, "FF8A5A00"],
  FAIL: [C.error50, C.error],
  INFO: [C.blue50, C.blue],
};

/** Integrity checks sheet body. Columns: Result | Area | Check | Detail (detail spans to `span`). */
export function checksTable(ws: WS, row: number, checks: Check[], span: number): number {
  tableHeader(ws, row, ["Result", "Area", "What was checked", "Detail"], 99);
  ws.mergeCells(row, 4, row, span);
  row++;
  for (const c of checks) {
    const [bg, fg] = RESULT_STYLE[c.result];
    ws.mergeCells(row, 4, row, span);
    const r = ws.getRow(row);
    r.getCell(1).value = c.result;
    r.getCell(1).font = font({ bold: true, color: { argb: fg } });
    r.getCell(1).fill = fill(bg);
    r.getCell(1).alignment = { horizontal: "center", vertical: "top" };
    r.getCell(2).value = c.area;
    r.getCell(3).value = c.check;
    r.getCell(4).value = c.detail;
    for (const col of [2, 3, 4]) {
      r.getCell(col).font = font({ size: 9, bold: col === 3 });
      r.getCell(col).alignment = { wrapText: true, vertical: "top" };
    }
    for (let col = 1; col <= span; col++) r.getCell(col).border = { bottom: thin() };
    r.height = Math.max(20, Math.ceil(c.detail.length / 95) * 13 + 7);
    row++;
  }
  return row;
}

/** Summary sentence for checks, e.g. "All 12 checks passed" / "1 FAIL, 2 WARN". */
export function checksVerdict(checks: Check[]) {
  const fail = checks.filter((c) => c.result === "FAIL").length;
  const warn = checks.filter((c) => c.result === "WARN").length;
  if (!fail && !warn) return { text: `All ${checks.length} checks passed`, tone: "green" as const };
  return { text: [fail && `${fail} failed`, warn && `${warn} to review`].filter(Boolean).join(", ") + ` of ${checks.length} checks`, tone: fail ? ("red" as const) : ("grey" as const) };
}

/** 64-char hash shown in groups of 4 for reading out over the phone. */
export const fingerprintText = (h: string) => h.slice(0, 32).toUpperCase().match(/.{4}/g)!.join(" ");
