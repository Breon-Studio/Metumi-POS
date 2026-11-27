import "server-only";
import ExcelJS from "exceljs";
import { LOGO_PNG_BASE64 } from "./logo-data";
import type { DailyReport } from "./daily-report";

/* Metumi / POS palette (same tokens as globals.css) */
const C = {
  red: "FFE30613",
  redDark: "FFB8050F",
  red50: "FFFDECED",
  gold: "FFFDB913",
  blue: "FF0072BC",
  cream: "FFF8F8F6",
  line: "FFE8E9EA",
  charcoal: "FF1A1A1A",
  grey: "FF6B6D70",
  green: "FF2E7D32",
  white: "FFFFFFFF",
  amber50: "FFFFF4D6",
};
/* The site uses DM Sans / DM Serif Display with Arial-style and Georgia fallbacks.
   Most PCs don't have the web fonts installed, so the report uses the fallbacks directly
   to look the same everywhere. */
const SANS = "Arial";
const SERIF = "Georgia";
const KES = '"KES" #,##0;[Red]-"KES" #,##0;"KES" 0';
const NUM = "#,##0.##";
const PCT = "0.0%;[Red]-0.0%";

type WS = ExcelJS.Worksheet;
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = (argb = C.line): Partial<ExcelJS.Border> => ({ style: "thin", color: { argb } });

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00+03:00`).toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" });
const time = (d: Date) => d.toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });

export async function buildDailyReportWorkbook(r: DailyReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Metumi Stock & POS";
  wb.created = r.generatedAt;
  wb.title = `Daily sales report ${r.date}`;
  const logo = wb.addImage({ base64: LOGO_PNG_BASE64, extension: "png" });

  summarySheet(wb, r, logo);
  salesSheet(wb, r, logo);
  productSheet(wb, r, logo);
  creditSheet(wb, r, logo);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                      */
/* ------------------------------------------------------------------ */

function newSheet(wb: ExcelJS.Workbook, name: string, widths: number[], landscape = false): WS {
  const ws = wb.addWorksheet(name, {
    properties: { tabColor: { argb: C.red }, defaultRowHeight: 18 },
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: landscape ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: `&L&8Metumi Paints Centre&C&8&A&R&8Page &P of &N` },
  });
  ws.columns = widths.map((w) => ({ width: w }));
  return ws;
}

/** Logo, red eyebrow, serif title and the red/gold/blue stripe from the logo. Returns the next free row. */
function header(ws: WS, logo: number, eyebrow: string, title: string, sub: string, span: number): number {
  ws.getRow(1).height = 22;
  ws.getRow(2).height = 30;
  ws.getRow(3).height = 18;
  ws.addImage(logo, { tl: { col: 0.15, row: 0.25 }, ext: { width: 132, height: 55 } });

  const titleCol = 3;
  const last = Math.max(span, titleCol + 2);
  ws.mergeCells(1, titleCol, 1, last);
  ws.mergeCells(2, titleCol, 2, last);
  ws.mergeCells(3, titleCol, 3, last);
  const e = ws.getCell(1, titleCol);
  e.value = `—  ${eyebrow.toUpperCase()}`;
  e.font = { name: SANS, size: 8, bold: true, color: { argb: C.red } };
  e.alignment = { vertical: "bottom" };
  const t = ws.getCell(2, titleCol);
  t.value = title;
  t.font = { name: SERIF, size: 20, color: { argb: C.charcoal } };
  t.alignment = { vertical: "middle" };
  const s = ws.getCell(3, titleCol);
  s.value = sub;
  s.font = { name: SANS, size: 9, color: { argb: C.grey } };

  // stripe
  ws.getRow(4).height = 5;
  for (let c = 1; c <= span; c++) {
    const third = c <= Math.ceil(span / 3) ? C.red : c <= Math.ceil((2 * span) / 3) ? C.gold : C.blue;
    ws.getCell(4, c).fill = fill(third);
  }
  return 6;
}

function sectionTitle(ws: WS, row: number, text: string, span: number) {
  ws.mergeCells(row, 1, row, span);
  const c = ws.getCell(row, 1);
  c.value = text;
  c.font = { name: SERIF, size: 13, color: { argb: C.charcoal } };
  c.border = { bottom: thin(C.red) };
  ws.getRow(row).height = 24;
}

function tableHeader(ws: WS, row: number, labels: string[], numericFrom = 99) {
  const r = ws.getRow(row);
  r.height = 22;
  labels.forEach((l, i) => {
    const c = r.getCell(i + 1);
    c.value = l.toUpperCase();
    c.font = { name: SANS, size: 8, bold: true, color: { argb: C.white } };
    c.fill = fill(C.red);
    c.alignment = { vertical: "middle", horizontal: i + 1 >= numericFrom ? "right" : "left", wrapText: true, indent: i === 0 ? 1 : 0 };
    c.border = { right: thin(C.redDark) };
  });
}

function bodyRow(ws: WS, row: number, values: ExcelJS.CellValue[], formats: (string | null)[], zebra: boolean) {
  const r = ws.getRow(row);
  r.height = 18;
  values.forEach((v, i) => {
    const c = r.getCell(i + 1);
    c.value = v;
    c.font = { name: SANS, size: 9.5, color: { argb: C.charcoal } };
    if (formats[i]) c.numFmt = formats[i]!;
    c.alignment = { vertical: "middle", horizontal: formats[i] ? "right" : "left", indent: i === 0 ? 1 : 0 };
    c.border = { bottom: thin() };
    if (zebra) c.fill = fill(C.cream);
  });
}

function totalRow(ws: WS, row: number, values: ExcelJS.CellValue[], formats: (string | null)[]) {
  const r = ws.getRow(row);
  r.height = 22;
  values.forEach((v, i) => {
    const c = r.getCell(i + 1);
    c.value = v;
    c.font = { name: SANS, size: 10, bold: true, color: { argb: C.charcoal } };
    if (formats[i]) c.numFmt = formats[i]!;
    c.alignment = { vertical: "middle", horizontal: formats[i] ? "right" : "left", indent: i === 0 ? 1 : 0 };
    c.border = { top: { style: "medium", color: { argb: C.charcoal } }, bottom: thin() };
  });
}

const colLetter = (n: number) => {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

/* ------------------------------------------------------------------ */
/* Summary                                                            */
/* ------------------------------------------------------------------ */

function summarySheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number) {
  const ws = newSheet(wb, "Summary", [30, 17, 17, 17, 17, 14]);
  const span = 6;
  let row = header(ws, logo, "Daily sales report", longDate(r.date), `${r.location} · generated ${r.generatedAt.toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}`, span);

  const margin = r.costedNet ? r.profit / r.costedNet : 0;
  const cards: [string, ExcelJS.CellValue, string, string][] = [
    ["Net sales", r.net, KES, `${r.receipts} receipts`],
    ["Gross profit", r.profit, KES, r.missingCostLines ? `excl. ${r.missingCostLines} line(s) with no buying price` : "after buying price"],
    ["Margin", margin, PCT, "profit ÷ net sales (costed lines)"],
    ["Cost of goods", r.cost, KES, "at buying price"],
    ["Discounts given", r.discounts, KES, `on ${r.lines.filter((l) => l.discount > 0).length} line(s)`],
    ["Items sold", r.itemsSold, NUM, `average sale ${r.receipts ? Math.round(r.net / r.receipts).toLocaleString("en-KE") : 0} KES`],
  ];
  // two rows of three cards, each card = 2 columns wide except the first column (wide)
  const placements = [
    [1, 1],
    [2, 3],
    [4, 5],
  ];
  for (let i = 0; i < cards.length; i++) {
    const [label, value, fmt, sub] = cards[i];
    const top = row + Math.floor(i / 3) * 4;
    const [c1, c2] = placements[i % 3];
    if (c2 > c1) {
      ws.mergeCells(top, c1, top, c2);
      ws.mergeCells(top + 1, c1, top + 1, c2);
      ws.mergeCells(top + 2, c1, top + 2, c2);
    }
    const l = ws.getCell(top, c1);
    l.value = label.toUpperCase();
    l.font = { name: SANS, size: 7.5, bold: true, color: { argb: C.grey } };
    const v = ws.getCell(top + 1, c1);
    v.value = value;
    v.numFmt = fmt;
    v.font = { name: SERIF, size: 18, color: { argb: label === "Gross profit" && r.profit < 0 ? C.red : C.charcoal } };
    v.alignment = { horizontal: "left" };
    const s = ws.getCell(top + 2, c1);
    s.value = sub;
    s.font = { name: SANS, size: 8, color: { argb: C.grey } };
    for (let rr = top; rr <= top + 2; rr++) {
      for (let cc = c1; cc <= c2; cc++) {
        const cell = ws.getCell(rr, cc);
        cell.fill = fill(C.cream);
        cell.alignment = { ...(cell.alignment ?? {}), indent: 1, vertical: "middle" };
        cell.border = {
          top: rr === top ? { style: "medium", color: { argb: C.red } } : undefined,
          bottom: rr === top + 2 ? thin() : undefined,
          left: cc === c1 ? thin() : undefined,
          right: cc === c2 ? thin() : undefined,
        };
      }
    }
    ws.getRow(top + 1).height = 28;
  }
  row += 8;

  // takings
  sectionTitle(ws, row, "Takings by payment method", span);
  row += 1;
  tableHeader(ws, row, ["Method", "Sales", "Amount", ""], 2);
  ws.mergeCells(row, 3, row, 4);
  row += 1;
  const first = row;
  r.takings.forEach((t, i) => {
    bodyRow(ws, row, [t.label, t.count, t.amount], [null, "0", KES], i % 2 === 1);
    ws.mergeCells(row, 3, row, 4);
    if (t.method === "credit") ws.getCell(row, 1).font = { name: SANS, size: 9.5, italic: true, color: { argb: C.grey } };
    row++;
  });
  const cashMethods = r.takings.filter((t) => t.method !== "credit");
  totalRow(ws, row, ["Paid at the till (excl. credit)", null, { formula: `SUM(${cashMethods.map((_, i) => `C${first + i}`).join(",") || "0"})`, result: cashMethods.reduce((a, t) => a + t.amount, 0) }], [null, null, KES]);
  ws.mergeCells(row, 3, row, 4);
  row++;
  const repaid = r.repayments.reduce((a, x) => a + x.amount, 0);
  bodyRow(ws, row, ["Credit repayments received", r.repayments.length, repaid], [null, "0", KES], false);
  ws.mergeCells(row, 3, row, 4);
  row++;
  totalRow(ws, row, ["Total money in today", null, { formula: `C${row - 2}+C${row - 1}`, result: cashMethods.reduce((a, t) => a + t.amount, 0) + repaid }], [null, null, KES]);
  ws.mergeCells(row, 3, row, 4);
  ws.getCell(row, 3).font = { name: SERIF, size: 13, color: { argb: C.red } };
  row += 2;

  // top products
  sectionTitle(ws, row, "Top products by profit", span);
  row += 1;
  tableHeader(ws, row, ["Product", "Size / base", "Qty", "Net sales", "Profit", "Margin"], 3);
  row++;
  r.products.slice(0, 10).forEach((p, i) => {
    bodyRow(
      ws,
      row,
      [p.product, [p.size, p.base].filter(Boolean).join(" · "), p.qty, p.net, p.missingCost ? null : p.profit, p.missingCost || !p.net ? null : p.profit / p.net],
      [null, null, NUM, KES, KES, PCT],
      i % 2 === 1,
    );
    if (p.missingCost) {
      const c = ws.getCell(row, 5);
      c.value = "no buying price";
      c.font = { name: SANS, size: 8.5, italic: true, color: { argb: C.red } };
    }
    row++;
  });
  if (!r.products.length) {
    bodyRow(ws, row, ["No sales recorded for this day."], [null], false);
    row++;
  }
  row++;

  // notes
  const notes: [string, string][] = [];
  if (r.missingCostLines)
    notes.push([C.red, `${r.missingCostLines} sale line(s) have no buying price, so profit leaves them out. Set buying prices in Back office → Products (Cost column) or when receiving stock.`]);
  if (r.lines.some((l) => l.costSource === "current")) notes.push([C.grey, "Some older sales use today's buying price, because no buying price was recorded when they were sold."]);
  if (r.voided.length) notes.push([C.grey, `${r.voided.length} sale(s) voided or cancelled (KES ${r.voided.reduce((a, v) => a + v.total, 0).toLocaleString("en-KE")}); not included above.`]);
  if (r.webOpen) notes.push([C.grey, `${r.webOpen} web order(s) still open (not yet confirmed); not included above.`]);
  for (const [color, text] of notes) {
    ws.mergeCells(row, 1, row, span);
    const c = ws.getCell(row, 1);
    c.value = text;
    c.font = { name: SANS, size: 8.5, color: { argb: color } };
    c.alignment = { wrapText: true, vertical: "top" };
    ws.getRow(row).height = 26;
    row++;
  }
}

/* ------------------------------------------------------------------ */
/* Sales lines                                                        */
/* ------------------------------------------------------------------ */

function salesSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number) {
  const heads = ["Time", "Receipt", "Channel", "Cashier", "Customer", "Brand", "Product", "Size", "Base", "Colour", "Qty", "Unit price", "Tinting", "Discount", "Net sales", "Buying price", "Cost", "Profit", "Margin", "Paid by"];
  const widths = [8, 13, 8, 12, 18, 11, 30, 8, 13, 28, 6, 12, 10, 11, 13, 13, 12, 12, 9, 16];
  const ws = newSheet(wb, "Sales lines", widths, true);
  let row = header(ws, logo, "Daily sales report · every item sold", longDate(r.date), `${r.lines.length} lines · ${r.receipts} receipts · ${r.location}`, heads.length);
  const fmts: (string | null)[] = [null, null, null, null, null, null, null, null, null, null, NUM, KES, KES, KES, KES, KES, KES, KES, PCT, null];
  tableHeader(ws, row, heads, 11);
  const headRow = row;
  ws.views = [{ state: "frozen", ySplit: headRow, xSplit: 2, showGridLines: false }];
  row++;
  const first = row;
  r.lines.forEach((l, i) => {
    bodyRow(
      ws,
      row,
      [
        time(l.soldAt),
        l.receipt,
        l.channel === "web" ? "Web" : "Till",
        l.cashier ?? "",
        l.customer ?? "Walk-in",
        l.brand ?? "",
        l.product,
        l.size,
        l.base ?? "",
        l.colour ?? "",
        l.qty,
        l.unitPrice,
        l.tintFee ? l.tintFee * l.qty : null,
        l.discount || null,
        l.net,
        l.unitCost,
        l.cost,
        l.profit == null ? null : { formula: `O${row}-Q${row}`, result: l.profit },
        l.profit == null || !l.net ? null : { formula: `IFERROR(R${row}/O${row},0)`, result: l.profit / l.net },
        l.paidBy,
      ],
      fmts,
      i % 2 === 1,
    );
    if (l.costSource === "missing") {
      for (const c of [16, 17, 18]) ws.getCell(row, c).fill = fill(C.red50);
      ws.getCell(row, 16).note = "No buying price set for this item";
    } else if (l.costSource === "current") {
      ws.getCell(row, 16).font = { name: SANS, size: 9.5, italic: true, color: { argb: C.grey } };
      ws.getCell(row, 16).note = "Today's buying price (none was recorded at the time of sale)";
    }
    if ((l.profit ?? 0) < 0) ws.getCell(row, 18).font = { name: SANS, size: 9.5, bold: true, color: { argb: C.red } };
    row++;
  });
  const last = row - 1;
  const sumOf = (f: (l: (typeof r.lines)[number]) => number | null) => r.lines.reduce((a, l) => a + (f(l) ?? 0), 0);
  const results: Record<number, number> = {
    11: sumOf((l) => l.qty),
    13: sumOf((l) => l.tintFee * l.qty),
    14: sumOf((l) => l.discount),
    15: sumOf((l) => l.net),
    17: sumOf((l) => l.cost),
    18: sumOf((l) => l.profit),
  };
  // cached results so phone previews show totals before Excel recalculates
  const sub = (col: number) => (r.lines.length ? { formula: `SUBTOTAL(109,${colLetter(col)}${first}:${colLetter(col)}${last})`, result: results[col] ?? 0 } : 0);
  totalRow(
    ws,
    row,
    ["Total", null, null, null, null, null, null, null, null, null, sub(11), null, sub(13), sub(14), sub(15), null, sub(17), sub(18), r.lines.length ? { formula: `IFERROR(R${row}/SUMIFS(O${first}:O${last},Q${first}:Q${last},"<>"),0)`, result: r.costedNet ? r.profit / r.costedNet : 0 } : 0, null],
    fmts,
  );
  if (r.lines.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: heads.length } };
}

/* ------------------------------------------------------------------ */
/* By product                                                         */
/* ------------------------------------------------------------------ */

function productSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number) {
  const heads = ["Brand", "Product", "Size", "Base", "Qty sold", "Net sales", "Cost", "Profit", "Margin"];
  const ws = newSheet(wb, "By product", [13, 34, 9, 15, 10, 14, 14, 14, 10]);
  let row = header(ws, logo, "Daily sales report · by product", longDate(r.date), "Each size and base on its own line, most profitable first", heads.length);
  const fmts: (string | null)[] = [null, null, null, null, NUM, KES, KES, KES, PCT];
  tableHeader(ws, row, heads, 5);
  const headRow = row;
  ws.views = [{ state: "frozen", ySplit: headRow, showGridLines: false }];
  row++;
  const first = row;
  r.products.forEach((p, i) => {
    bodyRow(
      ws,
      row,
      [p.brand ?? "", p.product, p.size, p.base ?? "", p.qty, p.net, p.missingCost ? null : p.cost, p.missingCost ? null : { formula: `F${row}-G${row}`, result: p.profit }, p.missingCost || !p.net ? null : { formula: `IFERROR(H${row}/F${row},0)`, result: p.profit / p.net }],
      fmts,
      i % 2 === 1,
    );
    if (p.missingCost) for (const c of [7, 8, 9]) ws.getCell(row, c).fill = fill(C.red50);
    row++;
  });
  const last = row - 1;
  const pres: Record<string, number> = {
    E: r.products.reduce((a, p) => a + p.qty, 0),
    F: r.products.reduce((a, p) => a + p.net, 0),
    G: r.products.reduce((a, p) => a + (p.missingCost ? 0 : p.cost), 0),
    H: r.products.reduce((a, p) => a + (p.missingCost ? 0 : p.profit), 0),
  };
  const sub = (col: string) => (r.products.length ? { formula: `SUBTOTAL(109,${col}${first}:${col}${last})`, result: pres[col] } : 0);
  totalRow(ws, row, ["Total", null, null, null, sub("E"), sub("F"), sub("G"), sub("H"), r.products.length ? { formula: `IFERROR(H${row}/SUMIFS(F${first}:F${last},G${first}:G${last},"<>"),0)`, result: r.costedNet ? r.profit / r.costedNet : 0 } : 0], fmts);
  if (r.products.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: heads.length } };
}

/* ------------------------------------------------------------------ */
/* Credit                                                             */
/* ------------------------------------------------------------------ */

function creditSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number) {
  const ws = newSheet(wb, "Credit", [30, 18, 18, 16, 20]);
  const span = 5;
  let row = header(ws, logo, "Daily sales report · credit", longDate(r.date), "Sales on account, repayments, and who owes what at the end of the day", span);

  sectionTitle(ws, row, "Sold on credit today", span);
  row++;
  tableHeader(ws, row, ["Customer", "Receipt", "Time", "", "Amount"], 5);
  row++;
  let first = row;
  r.creditGiven.forEach((c, i) => bodyRow(ws, row++, [c.customer, c.receipt, time(c.at), null, c.amount], [null, null, null, null, KES], i % 2 === 1));
  if (!r.creditGiven.length) bodyRow(ws, row++, ["None"], [null], false);
  totalRow(ws, row, ["Total put on account", null, null, null, r.creditGiven.length ? { formula: `SUM(E${first}:E${row - 1})`, result: r.creditGiven.reduce((a, c) => a + c.amount, 0) } : 0], [null, null, null, null, KES]);
  row += 2;

  sectionTitle(ws, row, "Payments received on account", span);
  row++;
  tableHeader(ws, row, ["Customer", "Method", "Reference", "Time", "Amount"], 5);
  row++;
  first = row;
  r.repayments.forEach((p, i) =>
    bodyRow(ws, row++, [p.customer, p.method === "mpesa" ? "M-Pesa" : p.method ? p.method[0].toUpperCase() + p.method.slice(1) : "", p.reference ?? "", time(p.at), p.amount], [null, null, null, null, KES], i % 2 === 1),
  );
  if (!r.repayments.length) bodyRow(ws, row++, ["None"], [null], false);
  totalRow(ws, row, ["Total received", null, null, null, r.repayments.length ? { formula: `SUM(E${first}:E${row - 1})`, result: r.repayments.reduce((a, c) => a + c.amount, 0) } : 0], [null, null, null, null, KES]);
  row += 2;

  sectionTitle(ws, row, "Outstanding balances at end of day", span);
  row++;
  tableHeader(ws, row, ["Customer", "Phone", "Credit limit", "", "Owes"], 3);
  row++;
  first = row;
  r.outstanding.forEach((o, i) => {
    bodyRow(ws, row, [o.customer, o.phone ? o.phone.replace(/^254(\d{3})(\d{3})(\d{3})$/, "0$1 $2 $3") : "", o.limit || null, null, o.balance], [null, null, KES, null, KES], i % 2 === 1);
    if (o.limit && o.balance > o.limit) {
      ws.getCell(row, 5).font = { name: SANS, size: 9.5, bold: true, color: { argb: C.red } };
      ws.getCell(row, 4).value = "over limit";
      ws.getCell(row, 4).font = { name: SANS, size: 8.5, italic: true, color: { argb: C.red } };
    }
    row++;
  });
  if (!r.outstanding.length) bodyRow(ws, row++, ["Nobody owes anything"], [null], false);
  totalRow(ws, row, ["Total owed to Metumi", null, null, null, r.outstanding.length ? { formula: `SUM(E${first}:E${row - 1})`, result: r.outstanding.reduce((a, c) => a + c.balance, 0) } : 0], [null, null, null, null, KES]);
  ws.getCell(row, 5).font = { name: SERIF, size: 12, color: { argb: C.red } };
}
