import "server-only";
import type ExcelJS from "exceljs";
import { TAX_TYPES } from "@/lib/tax";
import type { AnnualReport, MonthBlock } from "./annual-report";
import {
  C, INT, AMT, KES0, KES2, NUM, PCT,
  bodyRow, cards, checksTable, checksVerdict, colLetter, dataBar, f, facts, fill, fingerprintText, font, header, newSheet, note,
  sectionTitle, sheetRef, shortDate, stamp, sumF, tableHeader, thin, totalRow, workbook, type Fmt, type WS,
} from "./xlsx-kit";
import { BRAND } from "@brand/brand";

const REGISTER = "Invoice register";
const r2 = (n: number) => Math.round(n * 100) / 100;
const margin = (profit: number, costedNet: number) => (costedNet ? profit / costedNet : 0);

export async function buildAnnualReportWorkbook(r: AnnualReport): Promise<Buffer> {
  const { wb, logo } = workbook(`Annual sales & VAT report ${r.year}`, r.ledger.generatedAt);
  const footer = `Annual report ${r.year} · fingerprint ${fingerprintText(r.ledger.fingerprint).slice(0, 19)}`;
  // register rows are laid out first so every other sheet can cross-check against them with formulas
  const reg = registerLayout(r);
  cover(wb, r, logo, footer);
  summary(wb, r, logo, footer, reg);
  vat(wb, r, logo, footer);
  for (const m of r.months) month(wb, r, m, logo, footer);
  register(wb, r, logo, footer, reg);
  voids(wb, r, logo, footer);
  payments(wb, r, logo, footer);
  products(wb, r, logo, footer);
  checks(wb, r, logo, footer);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ */
/* Month sheet layout (fixed, so the summary can point at its totals)  */
/* ------------------------------------------------------------------ */

const M = {
  cols: ["Date", "Day", "Receipts", "First till receipt", "Last till receipt", "Shelf value", "Deals saved", "Discounts", "Net sales", "Taxable value", "VAT", "Zero / exempt", "Cash", "M-Pesa", "Card", "On account", "Cost", "Gross profit", "Margin", "KRA signed", "Voids", "Voided value"],
  widths: [12, 6, 8, 12, 12, 12, 11, 10, 13, 13, 12, 11, 12, 12, 11, 11, 12, 12, 8, 8, 6, 11],
  head: 11,
};
const COL = Object.fromEntries(M.cols.map((c, i) => [c, i + 1])) as Record<(typeof M.cols)[number], number>;
const monthRows = (m: MonthBlock) => ({ first: M.head + 1, last: M.head + m.days.length, total: M.head + m.days.length + 1 });
const monthCell = (m: MonthBlock, col: string) => `${sheetRef(m.sheet)}!${colLetter(COL[col as keyof typeof COL])}${monthRows(m).total}`;

/* ------------------------------------------------------------------ */
/* Cover                                                               */
/* ------------------------------------------------------------------ */

function cover(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string) {
  const span = 8;
  const ws = newSheet(wb, "Cover", [22, 14, 14, 14, 14, 14, 14, 14], { footer, tab: C.charcoal });
  let row = header(ws, logo, "Annual sales & VAT report", `${r.year}${r.partial ? " (year to date)" : ""}`, `${r.business.name} · ${r.location}`, span);
  const verdict = checksVerdict(r.checks);
  row = facts(
    ws,
    row,
    [
      ["Business", r.business.name],
      ["KRA PIN", r.business.pin || "(set ETIMS_PIN)"],
      ["VAT", r.business.vatRegistered ? "Registered: prices include VAT at 16% unless the item's tax code says otherwise" : "Not registered for VAT"],
      ["Period", `${shortDate(r.from)} to ${shortDate(r.to)}${r.partial ? " (year to date)" : ""}, Nairobi time`],
      ["Prepared", `${stamp(r.ledger.generatedAt)} by ${BRAND.appName}`],
      ["KRA eTIMS", r.ledger.etimsMode === "live" ? "Live: every sale is a KRA-signed tax invoice" : r.ledger.etimsMode === "test" ? "TEST MODE: signatures are simulated, not valid tax invoices" : "Off"],
      ["Integrity checks", verdict.text],
      ["Fingerprint", fingerprintText(r.ledger.fingerprint)],
    ],
    [1, 1],
    [2, span],
  );
  ws.getCell(row - 2, 2).font = font({ bold: true, color: { argb: verdict.tone === "green" ? C.green : verdict.tone === "red" ? C.red : C.charcoal } });
  ws.getCell(row - 1, 2).font = { name: "Courier New", size: 10, bold: true };
  row++;

  const t = r.year_;
  row = cards(
    ws,
    row,
    [
      { label: "Net sales (VAT incl.)", value: t.net, fmt: KES0, sub: `${t.receipts.toLocaleString("en-KE")} receipts` },
      { label: "Output VAT", value: r2(t.vat - r.months.reduce((a, m) => a + m.creditNotesVat, 0)), fmt: '"KES" #,##0.00', sub: "after credit notes" },
      { label: "Gross profit", value: t.profit, fmt: KES0, sub: `${(margin(t.profit, t.costedNet) * 100).toFixed(1)}% margin` },
      { label: "Customers saved", value: t.savings, fmt: KES0, sub: "deals & bulk prices" },
    ],
    2,
    4,
  );
  row++;

  sectionTitle(ws, row, "Contents", span);
  row++;
  const sheets: [string, string][] = [
    ["Year summary", "Each month's totals, re-added with formulas and checked against the invoice register"],
    ["VAT by month", "Output VAT per tax code, less credit notes, as for the KRA VAT return"],
    ...r.months.map((m) => [m.sheet, `${m.label}: every day's sales, VAT and takings`] as [string, string]),
    [REGISTER, "Every receipt and credit note in the year, with its KRA invoice number"],
    ["Voids & credit notes", "Every voided sale, when, why, and how it is treated"],
    ["Payments", "Cash, M-Pesa, card and account sales, plus repayments received, per month"],
    ["Products", "What sold over the year, with cost and profit"],
    ["Checks", "Integrity checks and how this report was prepared"],
  ];
  for (const [name, what] of sheets) {
    const c = ws.getCell(row, 1);
    c.value = { text: name, hyperlink: `#${sheetRef(name)}!A1` };
    c.font = font({ bold: true, color: { argb: C.blue }, underline: true });
    ws.mergeCells(row, 2, row, span);
    ws.getCell(row, 2).value = what;
    ws.getCell(row, 2).font = font({ size: 9, color: { argb: C.grey } });
    for (let col = 1; col <= span; col++) ws.getCell(row, col).border = { bottom: thin() };
    row++;
  }
  row++;

  sectionTitle(ws, row, "Basis of preparation", span);
  row++;
  const basis = [
    "Days are calendar days in Nairobi time (EAT). A sale made on a till while offline is reported on the day and time it was made, not when it reached the server.",
    "Counted sales are till sales completed and website orders fulfilled (collected or delivered, which is when they are paid and the KRA invoice is issued). Web orders not yet fulfilled are orders, not sales, and are left out.",
    "All amounts are in Kenya shillings and include VAT. Taxable value and VAT are split per item from the VAT-inclusive price (taxable = price ÷ 1.16 for 16% items), to the cent, the same way each eTIMS invoice is built. Each item keeps the tax code it had on the day it was sold.",
    "A discount on a whole receipt is spread over its items in proportion to their value, so items always add up to the receipt.",
    "Months are shown as filed. A sale voided in the same month is left out of that month. A sale voided in a later month stays in the month it was sold, and its credit note reduces sales and VAT in the month of the void.",
    "Cost is the buying price recorded on each item when it was sold. Profit leaves out items without a buying price; VAT and sales are not affected by this.",
    "The fingerprint is a SHA-256 hash of every receipt, item, payment and tax code in the period. Producing this report again gives the same fingerprint as long as nothing in the period has changed.",
  ];
  for (const b of basis) note(ws, row++, `•  ${b}`, span, C.charcoal, 30);
}

/* ------------------------------------------------------------------ */
/* Year summary                                                        */
/* ------------------------------------------------------------------ */

type RegLayout = { first: number; last: number; month: number; status: number; total: number };

function summary(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string, reg: RegLayout) {
  const heads = ["Month", "Receipts", "Shelf value", "Deals saved", "Discounts", "Net sales", "Taxable value", "VAT", "Credit notes", "Credit note VAT", "Net output VAT", "Cash", "M-Pesa", "Card", "On account", "Cost", "Gross profit", "Margin", "Register check"];
  const ws = newSheet(wb, "Year summary", [16, 9, 13, 12, 11, 14, 14, 13, 12, 12, 13, 13, 13, 12, 13, 13, 13, 8, 11], { landscape: true, footer });
  let row = header(ws, logo, `Annual report ${r.year} · summary`, `${r.year} month by month`, "Amounts in KES. Every figure links to its month sheet; the last column re-adds each month from the invoice register and should read 0", heads.length);
  tableHeader(ws, row, heads, 2);
  const headRow = row;
  ws.views = [{ state: "frozen", ySplit: headRow, xSplit: 1, showGridLines: false }];
  row++;
  const first = row;
  const fmts: Fmt[] = [null, INT, AMT, AMT, AMT, AMT, KES2, KES2, AMT, KES2, KES2, AMT, AMT, AMT, AMT, AMT, AMT, PCT, AMT];
  r.months.forEach((m, i) => {
    const t = m.totals;
    const link = (col: string, v: number) => f(monthCell(m, col), v);
    const regSum = `SUMIFS(${sheetRef(REGISTER)}!$${colLetter(reg.total)}$${reg.first}:$${colLetter(reg.total)}$${reg.last},${sheetRef(REGISTER)}!$${colLetter(reg.month)}$${reg.first}:$${colLetter(reg.month)}$${reg.last},"${m.key}",${sheetRef(REGISTER)}!$${colLetter(reg.status)}$${reg.first}:$${colLetter(reg.status)}$${reg.last},"Sale")`;
    bodyRow(
      ws,
      row,
      [
        { text: m.label, hyperlink: `#${sheetRef(m.sheet)}!A1` },
        link("Receipts", t.receipts),
        link("Shelf value", t.listTotal),
        link("Deals saved", t.savings),
        link("Discounts", t.discounts),
        link("Net sales", t.net),
        link("Taxable value", t.taxable),
        link("VAT", t.vat),
        -m.creditNotesValue || null,
        -m.creditNotesVat || null,
        f(`H${row}+J${row}`, r2(t.vat - m.creditNotesVat)),
        link("Cash", t.cash),
        link("M-Pesa", t.mpesa),
        link("Card", t.card),
        link("On account", t.credit),
        link("Cost", t.cost),
        link("Gross profit", t.profit),
        margin(t.profit, t.costedNet),
        f(`ROUND(${regSum}-F${row},2)`, 0),
      ],
      fmts,
      i % 2 === 1,
    );
    ws.getCell(row, 1).font = font({ bold: true, color: { argb: C.blue }, underline: true });
    row++;
  });
  const last = row - 1;
  const y = r.year_;
  const cn = r.months.reduce((a, m) => a + m.creditNotesValue, 0);
  const cnv = r2(r.months.reduce((a, m) => a + m.creditNotesVat, 0));
  totalRow(
    ws,
    row,
    [
      `Total ${r.year}`,
      sumF(2, first, last, y.receipts),
      sumF(3, first, last, y.listTotal),
      sumF(4, first, last, y.savings),
      sumF(5, first, last, y.discounts),
      sumF(6, first, last, y.net),
      sumF(7, first, last, y.taxable),
      sumF(8, first, last, y.vat),
      sumF(9, first, last, -cn),
      sumF(10, first, last, -cnv),
      sumF(11, first, last, r2(y.vat - cnv)),
      sumF(12, first, last, y.cash),
      sumF(13, first, last, y.mpesa),
      sumF(14, first, last, y.card),
      sumF(15, first, last, y.credit),
      sumF(16, first, last, y.cost),
      sumF(17, first, last, y.profit),
      margin(y.profit, y.costedNet),
      sumF(19, first, last, 0),
    ],
    fmts,
  );
  ws.getCell(row, 6).font = font({ size: 10, bold: true, color: { argb: C.red } });
  dataBar(ws, `F${first}:F${last}`);
  dataBar(ws, `Q${first}:Q${last}`, C.gold);
  ws.addConditionalFormatting({
    ref: `S${first}:S${row}`,
    rules: [
      { type: "cellIs", operator: "equal", formulae: ["0"], priority: 1, style: { font: { color: { argb: C.green }, bold: true }, fill: fill(C.green50) } },
      { type: "cellIs", operator: "notEqual", formulae: ["0"], priority: 2, style: { font: { color: { argb: C.red }, bold: true }, fill: fill(C.red50) } },
    ] as ExcelJS.ConditionalFormattingRule[],
  });
  row += 2;
  note(ws, row++, "Net sales include VAT. Credit notes are voids, in that month, of sales made in an earlier month. Net output VAT = VAT − credit note VAT. Register check = this month's sales re-added from the invoice register, minus Net sales: it should be 0.", heads.length);
  const best = [...r.months].sort((a, b) => b.totals.net - a.totals.net)[0];
  if (best) note(ws, row++, `Best month: ${best.label}, KES ${best.totals.net.toLocaleString("en-KE")}. Trading days with sales: ${r.months.reduce((a, m) => a + m.days.filter((d) => d.totals.receipts).length, 0)}.`, heads.length);
}

/* ------------------------------------------------------------------ */
/* VAT                                                                 */
/* ------------------------------------------------------------------ */

function vat(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string) {
  const heads = ["Month", "Std 16%: taxable", "Std 16%: VAT", "8%: taxable", "8%: VAT", "Zero-rated", "Exempt", "Non-VAT", "Credit notes: taxable", "Credit notes: VAT", "Net taxable sales", "Net output VAT", "Sales incl. VAT"];
  const ws = newSheet(wb, "VAT by month", [16, 15, 14, 13, 12, 12, 12, 12, 14, 13, 15, 14, 15], { landscape: true, footer });
  let row = header(ws, logo, `Annual report ${r.year} · VAT`, "Output VAT by month", "Laid out like the sales section of the KRA VAT return (VAT3). Credit notes are voids of earlier months' sales.", heads.length);
  tableHeader(ws, row, heads, 2);
  row++;
  const first = row;
  const fmts: Fmt[] = [null, ...Array(12).fill(KES2)];
  r.months.forEach((m, i) => {
    const b = m.totals.byTax;
    bodyRow(
      ws,
      row,
      [
        m.label,
        b.B.taxable,
        b.B.vat,
        b.E.taxable || null,
        b.E.vat || null,
        b.C.total || null,
        b.A.total || null,
        b.D.total || null,
        -m.creditNotesTaxable || null,
        -m.creditNotesVat || null,
        f(`B${row}+D${row}+F${row}+G${row}+H${row}+I${row}`, r2(b.B.taxable + b.E.taxable + b.C.total + b.A.total + b.D.total - m.creditNotesTaxable)),
        f(`C${row}+E${row}+J${row}`, r2(b.B.vat + b.E.vat - m.creditNotesVat)),
        m.totals.net - m.creditNotesValue,
      ],
      fmts,
      i % 2 === 1,
    );
    row++;
  });
  const last = row - 1;
  const sum = (fn: (m: MonthBlock) => number) => r2(r.months.reduce((a, m) => a + fn(m), 0));
  totalRow(
    ws,
    row,
    [
      `Total ${r.year}`,
      sumF(2, first, last, sum((m) => m.totals.byTax.B.taxable)),
      sumF(3, first, last, sum((m) => m.totals.byTax.B.vat)),
      sumF(4, first, last, sum((m) => m.totals.byTax.E.taxable)),
      sumF(5, first, last, sum((m) => m.totals.byTax.E.vat)),
      sumF(6, first, last, sum((m) => m.totals.byTax.C.total)),
      sumF(7, first, last, sum((m) => m.totals.byTax.A.total)),
      sumF(8, first, last, sum((m) => m.totals.byTax.D.total)),
      sumF(9, first, last, -sum((m) => m.creditNotesTaxable)),
      sumF(10, first, last, -sum((m) => m.creditNotesVat)),
      sumF(11, first, last, 0),
      sumF(12, first, last, sum((m) => m.totals.vat - m.creditNotesVat)),
      sumF(13, first, last, sum((m) => m.totals.net - m.creditNotesValue)),
    ],
    fmts,
  );
  ws.getCell(row, 12).font = font({ size: 10, bold: true, color: { argb: C.red } });
  row += 2;
  note(ws, row++, `Tax codes: ${Object.entries(TAX_TYPES).map(([k, v]) => `${k} = ${v.label}`).join(" · ")}. Paint and hardware are standard rated (B) unless a product is set otherwise in Back office → Products.`, heads.length);
  note(ws, row++, "Input VAT (on purchases from suppliers) is not part of this report; take it from supplier invoices.", heads.length);
}

/* ------------------------------------------------------------------ */
/* Month                                                               */
/* ------------------------------------------------------------------ */

function month(wb: ExcelJS.Workbook, r: AnnualReport, m: MonthBlock, logo: number, footer: string) {
  const ws = newSheet(wb, m.sheet, M.widths, { landscape: true, footer, tab: C.gold });
  const span = M.cols.length;
  header(ws, logo, `Annual report ${r.year} · month`, m.label, `${shortDate(m.start)} to ${shortDate(m.end)} · amounts in KES · every day listed, including days with no sales`, span);
  const t = m.totals;
  const trading = m.days.filter((d) => d.totals.receipts);
  const best = [...m.days].sort((a, b) => b.totals.net - a.totals.net)[0];
  cards(
    ws,
    6,
    [
      { label: "Net sales", value: t.net, fmt: KES0, sub: `${t.receipts.toLocaleString("en-KE")} receipts` },
      { label: "Output VAT", value: t.vat, fmt: '"KES" #,##0.00', sub: m.creditNotesVat ? `less ${m.creditNotesVat.toLocaleString("en-KE")} credit notes` : "no credit notes" },
      { label: "Gross profit", value: t.profit, fmt: KES0, sub: `${(margin(t.profit, t.costedNet) * 100).toFixed(1)}% margin` },
      { label: "Average day", value: trading.length ? Math.round(t.net / trading.length) : 0, fmt: KES0, sub: `${trading.length} trading days` },
      { label: "Best day", value: best?.totals.net ?? 0, fmt: KES0, sub: best?.totals.net ? shortDate(best.date) : "—" },
      { label: "Customers saved", value: t.savings, fmt: KES0, sub: "deals & bulk prices" },
    ],
    3,
    6,
    2,
  );
  ws.getCell(6, 1).value = { text: "← Year summary", hyperlink: `#${sheetRef("Year summary")}!A1` };
  ws.getCell(6, 1).font = font({ size: 8.5, color: { argb: C.blue }, underline: true });

  const { first, last, total } = monthRows(m);
  tableHeader(ws, M.head, M.cols, 3);
  ws.views = [{ state: "frozen", ySplit: M.head, xSplit: 2, showGridLines: false }];
  const fmts: Fmt[] = [null, null, INT, null, null, AMT, AMT, AMT, AMT, KES2, KES2, AMT, AMT, AMT, AMT, AMT, AMT, AMT, PCT, INT, INT, AMT];
  m.days.forEach((d, i) => {
    const row = first + i;
    const x = d.totals;
    const dt = new Date(`${d.date}T12:00:00+03:00`);
    bodyRow(
      ws,
      row,
      [
        shortDate(d.date),
        dt.toLocaleDateString("en-KE", { weekday: "short", timeZone: "Africa/Nairobi" }),
        x.receipts,
        d.first ?? "",
        d.last ?? "",
        x.listTotal,
        x.savings,
        x.discounts,
        x.net,
        x.taxable,
        x.vat,
        x.byTax.A.total + x.byTax.C.total + x.byTax.D.total || null,
        x.cash,
        x.mpesa,
        x.card,
        x.credit,
        x.cost,
        x.profit,
        x.receipts ? margin(x.profit, x.costedNet) : null,
        d.signed,
        d.voids,
        d.voidsValue,
      ],
      fmts,
      dt.getUTCDay() === 0,
    );
    if (!x.receipts) for (let c = 1; c <= span; c++) ws.getCell(row, c).font = font({ color: { argb: "FFA0A2A5" } });
    if (r.ledger.etimsMode !== "off" && d.signed < x.receipts) ws.getCell(row, COL["KRA signed"]).font = font({ bold: true, color: { argb: C.red } });
  });
  const sumCol = (name: string, v: number) => sumF(COL[name as keyof typeof COL], first, last, v);
  totalRow(
    ws,
    total,
    [
      `Total ${m.label.split(" ")[0]}`,
      null,
      sumCol("Receipts", t.receipts),
      m.days.find((d) => d.first)?.first ?? "",
      [...m.days].reverse().find((d) => d.last)?.last ?? "",
      sumCol("Shelf value", t.listTotal),
      sumCol("Deals saved", t.savings),
      sumCol("Discounts", t.discounts),
      sumCol("Net sales", t.net),
      sumCol("Taxable value", t.taxable),
      sumCol("VAT", t.vat),
      sumCol("Zero / exempt", t.byTax.A.total + t.byTax.C.total + t.byTax.D.total),
      sumCol("Cash", t.cash),
      sumCol("M-Pesa", t.mpesa),
      sumCol("Card", t.card),
      sumCol("On account", t.credit),
      sumCol("Cost", t.cost),
      sumCol("Gross profit", t.profit),
      margin(t.profit, t.costedNet),
      sumCol("KRA signed", m.days.reduce((a, d) => a + d.signed, 0)),
      sumCol("Voids", m.days.reduce((a, d) => a + d.voids, 0)),
      sumCol("Voided value", m.days.reduce((a, d) => a + d.voidsValue, 0)),
    ],
    fmts,
  );
  ws.getCell(total, COL["Net sales"]).font = font({ size: 10, bold: true, color: { argb: C.red } });
  dataBar(ws, `I${first}:I${last}`);

  let row = total + 1;
  if (m.creditNotes.length) {
    for (const x of m.creditNotes) {
      bodyRow(ws, row, [x.voidDay ? shortDate(x.voidDay) : "", "", null, x.number, x.creditNote ?? "", null, null, null, -x.total, -x.taxable, -x.vat], [null, null, null, null, null, null, null, null, AMT, KES2, KES2], false);
      ws.getCell(row, 2).value = "CN";
      ws.mergeCells(row, 12, row, 16);
      ws.getCell(row, 12).value = `Credit note: void of ${x.number} sold ${shortDate(x.day)}${x.voidNote ? ` (${x.voidNote})` : ""}`;
      for (let c = 1; c <= 16; c++) ws.getCell(row, c).font = font({ italic: true, color: { argb: C.red } });
      row++;
    }
    totalRow(ws, row, ["Net after credit notes", null, null, null, null, null, null, null, f(`I${total}+SUM(I${total + 1}:I${row - 1})`, t.net - m.creditNotesValue), f(`J${total}+SUM(J${total + 1}:J${row - 1})`, r2(t.taxable - m.creditNotesTaxable)), f(`K${total}+SUM(K${total + 1}:K${row - 1})`, r2(t.vat - m.creditNotesVat))], [null, null, null, null, null, null, null, null, AMT, KES2, KES2]);
    row++;
  }
  row++;
  const repaid = Object.entries(m.repaymentsByMethod)
    .map(([k, v]) => `${k === "mpesa" ? "M-Pesa" : k[0].toUpperCase() + k.slice(1)} ${v.toLocaleString("en-KE")}`)
    .join(", ");
  note(ws, row++, `Money received on customer accounts this month (not sales, already counted when sold on credit): KES ${m.repayments.toLocaleString("en-KE")}${repaid ? ` (${repaid})` : ""}.`, span);
  note(ws, row++, "Sundays are shaded. Grey rows had no sales. Voids are sales voided in this same month, so they are left out of the totals; voids of earlier months show as credit notes under the total.", span);
}

/* ------------------------------------------------------------------ */
/* Register                                                            */
/* ------------------------------------------------------------------ */

const REG_COLS = ["Date", "Time", "Month", "Receipt", "KRA invoice", "CU invoice no.", "Channel", "Served by", "Customer", "Customer PIN", "Status", "Total", "Taxable", "VAT", "Paid by", "KRA", "Credit note", "Note"];
const REG_HEAD = 6;

function registerRows(r: AnnualReport) {
  const monthEnd = (day: string) => r.months.find((m) => day >= m.start && day <= m.end);
  const out: { x: AnnualReport["register"][number]; kind: "Sale" | "Voided same month" | "Cancelled" | "Credit note"; date: string; at: Date }[] = [];
  for (const x of r.register) {
    const m = monthEnd(x.day);
    const lastOfMonth = m ? `${m.key}-${String(new Date(Date.UTC(r.year, Number(m.key.slice(5)), 0)).getUTCDate()).padStart(2, "0")}` : x.day;
    const filed = x.counted || (x.voidDay != null && x.voidDay > lastOfMonth && (x.channel === "pos" || x.etimsInvoiceNo != null));
    out.push({ x, kind: filed ? "Sale" : x.channel === "web" && x.etimsInvoiceNo == null ? "Cancelled" : "Voided same month", date: x.day, at: x.soldAt });
  }
  for (const m of r.months) for (const x of m.creditNotes) out.push({ x, kind: "Credit note", date: x.voidDay!, at: x.voidedAt! });
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

function registerLayout(r: AnnualReport): RegLayout {
  const n = registerRows(r).length;
  return { first: REG_HEAD + 1, last: Math.max(REG_HEAD + 1, REG_HEAD + n), month: 3, status: 11, total: 12 };
}

function register(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string, reg: RegLayout) {
  const ws = newSheet(wb, REGISTER, [11, 6, 8, 13, 9, 22, 6, 12, 20, 12, 15, 12, 12, 11, 16, 8, 22, 26], { landscape: true, footer, tab: C.blue });
  header(ws, logo, `Annual report ${r.year} · register`, "Invoice register", "Amounts in KES. Every receipt and credit note in date order. Filter by Month and Status; Sale rows add up to the Year summary.", REG_COLS.length);
  tableHeader(ws, REG_HEAD, REG_COLS, 12);
  ws.views = [{ state: "frozen", ySplit: REG_HEAD, xSplit: 4, showGridLines: false }];
  const rows = registerRows(r);
  const fmts: Fmt[] = [null, null, null, null, null, null, null, null, null, null, null, AMT, KES2, KES2, null, null, null, null];
  const fam = (m: string) => (m.startsWith("mpesa") ? "M-Pesa" : m === "credit" ? "Account" : m[0].toUpperCase() + m.slice(1));
  rows.forEach(({ x, kind, date, at }, i) => {
    const row = REG_HEAD + 1 + i;
    const sign = kind === "Credit note" ? -1 : 1;
    const zero = kind === "Voided same month" || kind === "Cancelled";
    bodyRow(
      ws,
      row,
      [
        shortDate(date),
        at.toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Nairobi" }),
        date.slice(0, 7),
        x.number,
        x.etimsInvoiceNo ?? "",
        (kind === "Credit note" ? x.creditNote : x.cuInvoice) ?? "",
        x.channel === "web" ? "Web" : "Till",
        x.cashier ?? "",
        x.customer ?? "Walk-in",
        x.customerPin ?? "",
        kind,
        sign * x.total,
        sign * x.taxable,
        sign * x.vat,
        [...new Set(x.payments.filter((p) => p.status !== "failed" && p.status !== "cancelled").map((p) => fam(p.method)))].join(" + "),
        x.etimsStatus === "signed" ? "Signed" : x.etimsStatus,
        kind === "Credit note" ? `void of sale on ${shortDate(x.day)}` : (x.creditNote ?? ""),
        kind === "Sale" ? (x.voidDay ? `Voided ${shortDate(x.voidDay)}: credit note that month` : "") : (x.voidNote ?? ""),
      ],
      fmts,
      i % 2 === 1,
    );
    if (zero || kind === "Credit note") for (let c = 1; c <= REG_COLS.length; c++) ws.getCell(row, c).font = font({ color: { argb: kind === "Credit note" ? C.red : "FF9A9C9F" }, italic: true, strike: zero && c >= 12 && c <= 14 });
  });
  const last = REG_HEAD + rows.length;
  if (rows.length) ws.autoFilter = { from: { row: REG_HEAD, column: 1 }, to: { row: last, column: REG_COLS.length } };
  const sales = rows.filter((x) => x.kind === "Sale");
  const t = last + 1;
  totalRow(
    ws,
    t,
    ["Sales", null, null, f(`COUNTIF(K${reg.first}:K${last},"Sale")`, sales.length), null, null, null, null, null, null, null, f(`SUMIFS(L${reg.first}:L${last},K${reg.first}:K${last},"Sale")`, sales.reduce((a, s) => a + s.x.total, 0)), f(`SUMIFS(M${reg.first}:M${last},K${reg.first}:K${last},"Sale")`, r2(sales.reduce((a, s) => a + s.x.taxable, 0))), f(`SUMIFS(N${reg.first}:N${last},K${reg.first}:K${last},"Sale")`, r2(sales.reduce((a, s) => a + s.x.vat, 0)))],
    [null, null, null, INT, null, null, null, null, null, null, null, AMT, KES2, KES2],
  );
  const cns = rows.filter((x) => x.kind === "Credit note");
  bodyRow(
    ws,
    t + 1,
    ["Credit notes", null, null, f(`COUNTIF(K${reg.first}:K${last},"Credit note")`, cns.length), null, null, null, null, null, null, null, f(`SUMIFS(L${reg.first}:L${last},K${reg.first}:K${last},"Credit note")`, -cns.reduce((a, s) => a + s.x.total, 0)), f(`SUMIFS(M${reg.first}:M${last},K${reg.first}:K${last},"Credit note")`, -r2(cns.reduce((a, s) => a + s.x.taxable, 0))), f(`SUMIFS(N${reg.first}:N${last},K${reg.first}:K${last},"Credit note")`, -r2(cns.reduce((a, s) => a + s.x.vat, 0)))],
    [null, null, null, INT, null, null, null, null, null, null, null, AMT, KES2, KES2],
    false,
  );
}

/* ------------------------------------------------------------------ */
/* Voids                                                               */
/* ------------------------------------------------------------------ */

function voids(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string) {
  const heads = ["Receipt", "Sold on", "Voided on", "Channel", "Served by", "Customer", "Reason", "KRA invoice", "Credit note", "Total", "VAT", "How it is treated"];
  const ws = newSheet(wb, "Voids & credit notes", [13, 11, 16, 7, 12, 18, 26, 22, 22, 12, 11, 34], { landscape: true, footer });
  let row = header(ws, logo, `Annual report ${r.year} · voids`, "Voids & credit notes", "Every sale voided or cancelled in the year, and every credit note sent to KRA", heads.length);
  tableHeader(ws, row, heads, 10);
  row++;
  const all = [...r.register.filter((x) => x.voidedAt), ...r.ledger.voidedFromEarlier].sort((a, b) => a.voidedAt!.getTime() - b.voidedAt!.getTime());
  all.forEach((x, i) => {
    const same = x.voidDay?.slice(0, 7) === x.day.slice(0, 7);
    const treat = x.day < r.from ? `Sold last year; credit note reduces ${x.voidDay?.slice(0, 7)}` : same ? "Same month: left out of the month's sales" : `Stays in ${x.day.slice(0, 7)}; credit note reduces ${x.voidDay?.slice(0, 7)}`;
    bodyRow(ws, row, [x.number, shortDate(x.day), x.voidedAt ? stamp(x.voidedAt) : "", x.channel === "web" ? "Web" : "Till", x.cashier ?? "", x.customer ?? "Walk-in", x.voidNote ?? "", x.cuInvoice ?? "", x.creditNote ?? (x.etimsStatus === "signed" ? "MISSING" : "not signed"), x.total, x.vat, treat], [null, null, null, null, null, null, null, null, null, AMT, KES2, null], i % 2 === 1);
    if (x.etimsStatus === "signed" && !x.creditNote) ws.getCell(row, 9).font = font({ bold: true, color: { argb: C.red } });
    row++;
  });
  if (!all.length) bodyRow(ws, row++, ["No voids this year."], [null], false);
  row++;
  note(ws, row, "A void puts the stock back and, for a KRA-signed sale, sends KRA a credit note that points at the original invoice. Only managers can void.", heads.length);
}

/* ------------------------------------------------------------------ */
/* Payments                                                            */
/* ------------------------------------------------------------------ */

function payments(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string) {
  const heads = ["Month", "Cash sales", "M-Pesa sales", "Card sales", "On account", "Total sales", "Repaid: cash", "Repaid: M-Pesa", "Repaid: other", "Money in"];
  const ws = newSheet(wb, "Payments", [16, 13, 13, 12, 12, 14, 12, 13, 12, 14], { landscape: true, footer });
  let row = header(ws, logo, `Annual report ${r.year} · payments`, "How customers paid", "Amounts in KES. Sales by payment method, and money received against customer accounts. Money in = sales paid now + repayments.", heads.length);
  tableHeader(ws, row, heads, 2);
  row++;
  const first = row;
  r.months.forEach((m, i) => {
    const t = m.totals;
    const rp = m.repaymentsByMethod;
    const other = Object.entries(rp).filter(([k]) => k !== "cash" && k !== "mpesa").reduce((a, [, v]) => a + v, 0);
    bodyRow(ws, row, [m.label, t.cash, t.mpesa, t.card, t.credit, f(`SUM(B${row}:E${row})`, t.cash + t.mpesa + t.card + t.credit), rp.cash ?? 0, rp.mpesa ?? 0, other, f(`B${row}+C${row}+D${row}+G${row}+H${row}+I${row}`, t.cash + t.mpesa + t.card + m.repayments)], [null, AMT, AMT, AMT, AMT, AMT, AMT, AMT, AMT, AMT], i % 2 === 1);
    row++;
  });
  const last = row - 1;
  const s = (c: number, fn: (m: MonthBlock) => number) => sumF(c, first, last, r.months.reduce((a, m) => a + fn(m), 0));
  totalRow(ws, row, [`Total ${r.year}`, s(2, (m) => m.totals.cash), s(3, (m) => m.totals.mpesa), s(4, (m) => m.totals.card), s(5, (m) => m.totals.credit), s(6, (m) => m.totals.net), s(7, (m) => m.repaymentsByMethod.cash ?? 0), s(8, (m) => m.repaymentsByMethod.mpesa ?? 0), s(9, (m) => m.repayments - (m.repaymentsByMethod.cash ?? 0) - (m.repaymentsByMethod.mpesa ?? 0)), s(10, (m) => m.totals.cash + m.totals.mpesa + m.totals.card + m.repayments)], [null, ...Array(9).fill(AMT)]);
  dataBar(ws, `J${first}:J${last}`, C.blue);
  row += 2;
  note(ws, row, "Total sales here equals Net sales on the Year summary (every receipt is fully covered by its payments; see the Checks sheet).", heads.length);
}

/* ------------------------------------------------------------------ */
/* Products                                                            */
/* ------------------------------------------------------------------ */

function products(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string) {
  const heads = ["Brand", "Category", "Product", "Size", "Base", "Qty sold", "Net sales", "Cost", "Gross profit", "Margin", "Share"];
  const ws = newSheet(wb, "Products", [12, 18, 30, 8, 13, 10, 14, 14, 14, 9, 9], { footer });
  let row = header(ws, logo, `Annual report ${r.year} · products`, "What sold this year", "Amounts in KES. Each size and base on its own line, best selling first", heads.length);
  tableHeader(ws, row, heads, 6);
  const headRow = row;
  ws.views = [{ state: "frozen", ySplit: headRow, showGridLines: false }];
  row++;
  const first = row;
  r.products.forEach((p, i) => {
    bodyRow(ws, row, [p.brand ?? "", p.category ?? "", p.product, p.size, p.base ?? "", p.qty, p.net, p.missingCost ? null : p.cost, p.missingCost ? null : p.profit, p.missingCost || !p.net ? null : p.profit / p.net, r.year_.net ? p.net / r.year_.net : 0], [null, null, null, null, null, NUM, AMT, AMT, AMT, PCT, PCT], i % 2 === 1);
    if (p.missingCost) for (const c of [8, 9]) ws.getCell(row, c).fill = fill(C.red50);
    row++;
  });
  const last = row - 1;
  if (r.products.length) {
    dataBar(ws, `G${first}:G${last}`);
    ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: heads.length } };
  }
  totalRow(ws, row, ["Total", null, null, null, null, sumF(6, first, last, r.products.reduce((a, p) => a + p.qty, 0), "SUBTOTAL"), sumF(7, first, last, r.year_.net, "SUBTOTAL"), sumF(8, first, last, r.products.reduce((a, p) => a + (p.missingCost ? 0 : p.cost), 0), "SUBTOTAL"), sumF(9, first, last, r.products.reduce((a, p) => a + (p.missingCost ? 0 : p.profit), 0), "SUBTOTAL"), null, null], [null, null, null, null, null, NUM, AMT, AMT, AMT, null, null]);
}

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

function checks(wb: ExcelJS.Workbook, r: AnnualReport, logo: number, footer: string) {
  const span = 8;
  const ws: WS = newSheet(wb, "Checks", [9, 12, 30, 14, 14, 14, 14, 14], { footer, tab: C.charcoal });
  let row = header(ws, logo, `Annual report ${r.year} · checks`, "Integrity checks", "Each figure in this workbook was cross-checked before it was written; formulas re-check it when opened", span);
  const verdict = checksVerdict(r.checks);
  row = facts(ws, row, [["Result", verdict.text], ["Fingerprint", fingerprintText(r.ledger.fingerprint)], ["Generated", stamp(r.ledger.generatedAt)]], [1, 2], [3, span]);
  ws.getCell(row - 3, 3).font = font({ bold: true, color: { argb: verdict.tone === "green" ? C.green : verdict.tone === "red" ? C.red : C.charcoal } });
  ws.getCell(row - 2, 3).font = { name: "Courier New", size: 10, bold: true };
  row++;
  row = checksTable(ws, row, r.checks, span);
  row++;
  note(ws, row++, "PASS: the figures agree. WARN: worth reviewing, the figures are still right (e.g. a receipt number skipped by a refused sale). FAIL: do not rely on the report until fixed. INFO: for the record.", span, C.grey, 30);
}
