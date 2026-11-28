import "server-only";
import type ExcelJS from "exceljs";
import { TAX_TYPES, type TaxType } from "@/lib/tax";
import type { DailyReport } from "./daily-report";
import {
  C, INT, AMT, KES, KES0, KES2, NUM, PCT, SERIF,
  bodyRow, cards, checksTable, checksVerdict, dataBar, f, facts, fill, fingerprintText, font, header, longDate, newSheet, note,
  sectionTitle, stamp, sumF, tableHeader, thin, time, totalRow, workbook, type Fmt,
} from "./xlsx-kit";
import { BRAND } from "@brand/brand";

const pctChange = (now: number, before: number) => (before ? (now - before) / before : 0);
const methodName = (m: string | null) => (m === "mpesa" ? "M-Pesa" : m ? m[0].toUpperCase() + m.slice(1) : "—");

export async function buildDailyReportWorkbook(r: DailyReport): Promise<Buffer> {
  const { wb, logo } = workbook(`Daily sales report ${r.date}`, r.generatedAt);
  const footer = `Daily report ${r.date} · fingerprint ${fingerprintText(r.ledger.fingerprint).slice(0, 19)}`;
  dashboard(wb, r, logo, footer);
  receiptsSheet(wb, r, logo, footer);
  linesSheet(wb, r, logo, footer);
  productSheet(wb, r, logo, footer);
  groupsSheet(wb, r, logo, footer);
  vatSheet(wb, r, logo, footer);
  creditSheet(wb, r, logo, footer);
  checksSheet(wb, r, logo, footer);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                          */
/* ------------------------------------------------------------------ */

function dashboard(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const span = 8;
  const ws = newSheet(wb, "Dashboard", [34, 17, 14, 14, 14, 14, 14, 14], { footer });
  let row = header(ws, logo, "Daily sales report", longDate(r.date), `${r.location} · generated ${stamp(r.generatedAt)}`, span);
  const t = r.totals;
  const verdict = checksVerdict(r.checks);

  // status strip
  ws.mergeCells(row, 1, row, span);
  const v = ws.getCell(row, 1);
  v.value = {
    richText: [
      { text: verdict.tone === "green" ? "✓  " : "!  ", font: font({ bold: true, color: { argb: verdict.tone === "green" ? C.green : C.red } }) },
      { text: `${verdict.text}`, font: font({ bold: true }) },
      { text: `  ·  see the Checks sheet  ·  fingerprint ${fingerprintText(r.ledger.fingerprint)}`, font: font({ size: 8.5, color: { argb: C.grey } }) },
    ],
  };
  v.fill = fill(verdict.tone === "green" ? C.green50 : verdict.tone === "red" ? C.red50 : C.amber50);
  v.alignment = { vertical: "middle", indent: 1 };
  ws.getRow(row).height = 22;
  row += 2;

  const [yesterday, lastWeek] = r.compare;
  const vs = (now: number, c: DailyReport["compare"][number], key: "net" | "receipts" | "profit" = "net") => {
    const before = c[key];
    return before ? `${pctChange(now, before) >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(pctChange(now, before) * 100))}% vs ${c.label.toLowerCase()}` : `nothing ${c.label.toLowerCase()}`;
  };
  const margin = t.costedNet ? t.profit / t.costedNet : 0;
  row = cards(
    ws,
    row,
    [
      { label: "Net sales", value: t.net, fmt: KES0, sub: vs(t.net, lastWeek) },
      { label: "Gross profit", value: t.profit, fmt: KES0, sub: t.missingCost ? `excl. ${t.missingCost} line(s) without cost` : vs(t.profit, lastWeek, "profit"), tone: t.profit < 0 ? "red" : undefined },
      { label: "Margin", value: margin, fmt: PCT, sub: "profit ÷ costed sales" },
      { label: "Receipts", value: t.receipts, fmt: "#,##0", sub: vs(t.receipts, yesterday, "receipts") },
      { label: "Average sale", value: t.receipts ? Math.round(t.net / t.receipts) : 0, fmt: KES0, sub: `${t.items.toLocaleString("en-KE")} items sold` },
      { label: "Output VAT", value: t.vat, fmt: '"KES" #,##0.00', sub: `on taxable ${Math.round(t.taxable).toLocaleString("en-KE")}` },
      { label: "Customers saved", value: t.savings, fmt: KES0, sub: "deals & bulk prices" },
      { label: "Discounts given", value: t.discounts, fmt: KES0, sub: "by cashiers" },
    ],
    2,
    4,
  );
  row++;

  // cash-up
  sectionTitle(ws, row, "Cash-up: what should be in the drawer and the accounts", span, "Type counted amounts in the yellow cells");
  row++;
  tableHeader(ws, row, ["Method", "Sales", "Till sales", "Repayments", "Expected", "Counted", "Over / short", ""], 2);
  row++;
  const repay = (m: string) => r.repayments.filter((x) => (x.method ?? "") === m).reduce((a, x) => a + x.amount, 0);
  const methods: [string, string, number, number][] = [
    ["Cash", "cash", t.cash, repay("cash")],
    ["M-Pesa", "mpesa", t.mpesa, repay("mpesa")],
    ["Card", "card", t.card, repay("card")],
  ];
  const otherRepay = r.repayments.filter((x) => !["cash", "mpesa", "card"].includes(x.method ?? "")).reduce((a, x) => a + x.amount, 0);
  if (otherRepay) methods.push(["Bank / other", "other", 0, otherRepay]);
  const cashFirst = row;
  // opening float
  bodyRow(ws, row, ["Opening float (cash in the drawer this morning)", null, null, null, 0, null, null, null], [null, null, null, null, KES, null, null, null], false);
  styleInput(ws.getCell(row, 5));
  const floatRow = row;
  row++;
  for (const [label, key, sales, rep] of methods) {
    const count = r.receiptsList.filter((x) => (key === "mpesa" ? x.pay.mpesa : key === "cash" ? x.pay.cash : key === "card" ? x.pay.card : 0) > 0).length;
    const expected = key === "cash" ? f(`E${floatRow}+C${row}+D${row}`, sales + rep) : f(`C${row}+D${row}`, sales + rep);
    bodyRow(ws, row, [label, count, sales, rep, expected, null, f(`IF(F${row}="","",F${row}-E${row})`, ""), null], [null, INT, KES, KES, KES, KES, KES, null], false);
    styleInput(ws.getCell(row, 6));
    ws.getCell(row, 5).font = font({ bold: true });
    row++;
  }
  ws.addConditionalFormatting({
    ref: `G${cashFirst}:G${row - 1}`,
    rules: [
      { type: "cellIs", operator: "lessThan", formulae: ["0"], priority: 1, style: { font: { color: { argb: C.red }, bold: true }, fill: fill(C.red50) } },
      { type: "cellIs", operator: "greaterThan", formulae: ["0"], priority: 2, style: { font: { color: { argb: C.blue }, bold: true } } },
    ] as ExcelJS.ConditionalFormattingRule[],
  });
  bodyRow(ws, row, ["On account (credit, no money yet)", r.receiptsList.filter((x) => x.pay.credit > 0).length, t.credit, null, null, null, null, null], [null, INT, KES, null, null, null, null, null], false);
  ws.getCell(row, 1).font = font({ italic: true, color: { argb: C.grey } });
  row++;
  totalRow(ws, row, ["Total sales", null, f(`SUM(C${cashFirst + 1}:C${row - 1})`, t.net), f(`SUM(D${cashFirst + 1}:D${row - 1})`, r.repayments.reduce((a, x) => a + x.amount, 0)), null, null, null, null], [null, null, KES, KES, null, null, null, null]);
  row++;
  note(ws, row, `Cash expected = float + cash sales + cash repayments; change has already been taken off. M-Pesa expected should match the Safaricom statement for ${longDate(r.date)}. Totals tie to the Receipts sheet.`, span);
  row += 2;

  // hours
  sectionTitle(ws, row, "Hour by hour", span);
  row++;
  tableHeader(ws, row, ["Hour", "Receipts", "Net sales", "Share", "", "", "", ""], 2);
  ws.mergeCells(row, 4, row, span);
  row++;
  const hFirst = row;
  r.hours.forEach((h, i) => {
    bodyRow(ws, row, [`${String(h.hour).padStart(2, "0")}:00 – ${String(h.hour + 1).padStart(2, "0")}:00`, h.receipts, h.net, t.net ? h.net / t.net : 0], [null, INT, KES, PCT], i % 2 === 1);
    ws.mergeCells(row, 4, row, span);
    row++;
  });
  if (r.hours.length) dataBar(ws, `D${hFirst}:D${row - 1}`, C.red);
  row++;

  // top products
  sectionTitle(ws, row, "Top 10 products", span, "by net sales");
  row++;
  tableHeader(ws, row, ["Product", "Size / base", "Qty", "Net sales", "Cost", "Profit", "Margin", "Saved"], 3);
  row++;
  const pFirst = row;
  [...r.products]
    .sort((a, b) => b.net - a.net)
    .slice(0, 10)
    .forEach((p, i) => {
      bodyRow(ws, row, [p.product, [p.size, p.base].filter(Boolean).join(" · "), p.qty, p.net, p.missingCost ? null : p.cost, p.missingCost ? null : p.profit, p.missingCost || !p.net ? null : p.profit / p.net, p.savings], [null, null, NUM, KES, KES, KES, PCT, KES], i % 2 === 1);
      row++;
    });
  if (row > pFirst) dataBar(ws, `D${pFirst}:D${row - 1}`);
  else bodyRow(ws, row++, ["No sales recorded for this day."], [null], false);
  row++;

  // categories
  sectionTitle(ws, row, "By category", span);
  row++;
  tableHeader(ws, row, ["Category", "Receipts", "Qty", "Net sales", "Cost", "Profit", "Margin", "Share"], 2);
  row++;
  const cFirst = row;
  r.categories.forEach((g, i) => {
    bodyRow(ws, row, [g.name, g.receipts, g.qty, g.net, g.cost, g.profit, g.costedNet ? g.profit / g.costedNet : null, t.net ? g.net / t.net : 0], [null, INT, NUM, KES, KES, KES, PCT, PCT], i % 2 === 1);
    row++;
  });
  if (row > cFirst) dataBar(ws, `H${cFirst}:H${row - 1}`, C.blue);
  row++;

  // staff
  sectionTitle(ws, row, "Who sold what", span);
  row++;
  tableHeader(ws, row, ["Served by", "Receipts", "Items", "Net sales", "Average sale", "Profit", "Share", ""], 2);
  row++;
  r.cashiers.forEach((g, i) => {
    bodyRow(ws, row, [g.name, g.receipts, g.qty, g.net, g.avg, g.profit, t.net ? g.net / t.net : 0, null], [null, INT, NUM, KES, KES, KES, PCT, null], i % 2 === 1);
    row++;
  });
  row++;

  // deals
  if (r.deals.length) {
    sectionTitle(ws, row, "Deals and bulk prices used", span);
    row++;
    tableHeader(ws, row, ["Deal", "Offer", "", "Lines", "Qty", "Net sales", "Saved", ""], 4);
    row++;
    r.deals.forEach((d, i) => {
      bodyRow(ws, row, [d.name, d.rule, null, d.lines, d.qty, d.net, d.savings, null], [null, null, null, INT, NUM, KES, KES, null], i % 2 === 1);
      ws.mergeCells(row, 2, row, 3);
      row++;
    });
    row++;
  }

  const notes: [string, string][] = [];
  if (r.missingCostLines) notes.push([C.red, `${r.missingCostLines} line(s) have no buying price, so profit leaves them out. Set buying prices in Back office → Products, or when receiving stock.`]);
  if (r.voided.length) notes.push([C.grey, `${r.voided.length} sale(s) voided or cancelled (KES ${r.voided.reduce((a, x) => a + x.total, 0).toLocaleString("en-KE")}); listed on the Receipts sheet, not counted above.`]);
  if (r.voidedFromEarlier.length) notes.push([C.grey, `${r.voidedFromEarlier.length} sale(s) from earlier days were voided today: ${r.voidedFromEarlier.map((x) => `${x.number} (${x.day})`).join(", ")}. Their credit notes are on the VAT sheet.`]);
  if (r.webOpen) notes.push([C.grey, `${r.webOpen} web order(s) not yet collected or delivered; counted when fulfilled.`]);
  for (const [color, text] of notes) note(ws, row++, text, span, color);
}

function styleInput(c: ExcelJS.Cell) {
  c.fill = fill(C.gold50);
  c.border = { top: thin(C.gold), bottom: thin(C.gold), left: thin(C.gold), right: thin(C.gold) };
  c.protection = { locked: false };
}

/* ------------------------------------------------------------------ */
/* Receipts                                                           */
/* ------------------------------------------------------------------ */

function receiptsSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const heads = ["Time", "Receipt", "KRA invoice", "Channel", "Served by", "Customer", "Customer PIN", "Items", "Shelf value", "Deals saved", "Discount", "Total", "Taxable", "VAT", "Cash", "M-Pesa", "Card", "On account", "Change", "KRA status"];
  const widths = [7, 12, 16, 7, 12, 20, 12, 7, 12, 11, 10, 12, 12, 10, 11, 11, 10, 11, 9, 11];
  const ws = newSheet(wb, "Receipts", widths, { landscape: true, footer });
  let row = header(ws, logo, "Daily sales report · every receipt", longDate(r.date), `${r.receiptsList.length} receipts counted · amounts in KES · totals agree with the Dashboard`, heads.length);
  const fmts: Fmt[] = [null, null, null, null, null, null, null, NUM, AMT, AMT, AMT, AMT, KES2, KES2, AMT, AMT, AMT, AMT, AMT, null];
  tableHeader(ws, row, heads, 8);
  const headRow = row;
  ws.views = [{ state: "frozen", ySplit: headRow, xSplit: 2, showGridLines: false }];
  row++;
  const first = row;
  r.receiptsList.forEach((x, i) => {
    bodyRow(
      ws,
      row,
      [time(x.soldAt), x.number, x.cuInvoice ?? (x.etimsInvoiceNo ? String(x.etimsInvoiceNo) : ""), x.channel === "web" ? "Web" : "Till", x.cashier ?? "", x.customer ?? "Walk-in", x.customerPin ?? "", x.items, x.listTotal, x.savings, x.discount + x.lines.reduce((a, l) => a + l.lineDiscount, 0), x.total, x.taxable, x.vat, x.pay.cash, x.pay.mpesa, x.pay.card, x.pay.credit, x.change, x.etimsStatus === "signed" ? "Signed" : x.etimsStatus],
      fmts,
      i % 2 === 1,
    );
    if (x.etimsStatus !== "signed" && r.ledger.etimsMode !== "off") ws.getCell(row, 20).font = font({ bold: true, color: { argb: C.red } });
    if (x.createdAt.getTime() - x.soldAt.getTime() > 3600_000) ws.getCell(row, 1).note = `Made offline; reached the server ${stamp(x.createdAt)}`;
    row++;
  });
  const last = row - 1;
  const s = (col: number, v: number) => sumF(col, first, last, v, "SUBTOTAL");
  const sum = (fn: (x: DailyReport["receiptsList"][number]) => number) => r.receiptsList.reduce((a, x) => a + fn(x), 0);
  const t = r.totals;
  totalRow(ws, row, ["Total", f(`SUBTOTAL(103,B${first}:B${last})`, r.receiptsList.length), null, null, null, null, null, s(8, t.items), s(9, t.listTotal), s(10, t.savings), s(11, t.discounts), s(12, t.net), s(13, t.taxable), s(14, t.vat), s(15, t.cash), s(16, t.mpesa), s(17, t.card), s(18, t.credit), s(19, sum((x) => x.change)), null], [null, INT, ...fmts.slice(2)]);
  if (r.receiptsList.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: heads.length } };
  row += 2;

  if (r.voided.length) {
    sectionTitle(ws, row, "Voided and cancelled (not counted)", 12);
    row++;
    tableHeader(ws, row, ["Time", "Receipt", "KRA invoice", "Channel", "Served by", "Customer", "Credit note", "Items", "Voided at", "", "", "Total"], 8);
    row++;
    for (const x of r.voided) {
      bodyRow(ws, row, [time(x.soldAt), x.number, x.cuInvoice ?? "", x.channel === "web" ? "Web" : "Till", x.cashier ?? "", x.customer ?? "Walk-in", x.creditNote ?? "", x.items, x.voidedAt ? stamp(x.voidedAt) : "", x.voidNote ?? "", null, x.total], [null, null, null, null, null, null, null, NUM, null, null, null, AMT], false);
      ws.mergeCells(row, 10, row, 11);
      for (let c = 1; c <= 12; c++) ws.getCell(row, c).font = font({ color: { argb: C.grey }, strike: c === 12 });
      row++;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Lines                                                              */
/* ------------------------------------------------------------------ */

function linesSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const heads = ["Time", "Receipt", "Served by", "Customer", "Brand", "Category", "Product", "Size", "Base", "Colour", "Qty", "Shelf price", "Unit price", "Tint each", "Deal / bulk", "Discount", "Net sales", "Tax", "VAT", "Buying price", "Cost", "Profit", "Margin"];
  const widths = [7, 12, 12, 16, 11, 14, 26, 7, 12, 24, 6, 11, 11, 9, 22, 10, 12, 5, 10, 11, 11, 11, 8];
  const ws = newSheet(wb, "Sales lines", widths, { landscape: true, footer });
  let row = header(ws, logo, "Daily sales report · every item sold", longDate(r.date), `${r.lines.length} lines · amounts in KES, VAT inclusive · receipt discounts spread over their lines`, heads.length);
  const fmts: Fmt[] = [null, null, null, null, null, null, null, null, null, null, NUM, AMT, AMT, AMT, null, AMT, AMT, null, KES2, AMT, AMT, AMT, PCT];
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
        time(l.sale.soldAt),
        l.sale.number,
        l.sale.channel === "web" ? "Website" : (l.sale.cashier ?? ""),
        l.sale.customer ?? "Walk-in",
        l.brand ?? "",
        l.category ?? "",
        l.product,
        l.size,
        l.base ?? "",
        l.colour ?? "",
        l.qty,
        l.listPrice,
        l.unitPrice,
        l.tintFee || null,
        l.priceNote ?? "",
        l.lineDiscount + l.saleDiscountShare || null,
        l.net,
        l.taxType,
        l.vat,
        l.unitCost,
        l.cost,
        l.profit == null ? null : f(`Q${row}-U${row}`, l.profit),
        l.profit == null || !l.net ? null : f(`IFERROR(V${row}/Q${row},0)`, l.profit / l.net),
      ],
      fmts,
      i % 2 === 1,
    );
    if (l.priceRule) ws.getCell(row, 15).font = font({ size: 8.5, bold: true, color: { argb: l.priceRule === "deal" ? C.red : C.blue } });
    if (l.costSource === "missing") {
      for (const c of [20, 21, 22]) ws.getCell(row, c).fill = fill(C.red50);
      ws.getCell(row, 20).note = "No buying price set for this item";
    } else if (l.costSource === "current") {
      ws.getCell(row, 20).font = font({ italic: true, color: { argb: C.grey } });
      ws.getCell(row, 20).note = "Today's buying price (none was recorded at the time of sale)";
    }
    if ((l.profit ?? 0) < 0) ws.getCell(row, 22).font = font({ bold: true, color: { argb: C.red } });
    row++;
  });
  const last = row - 1;
  const sum = (fn: (l: DailyReport["lines"][number]) => number | null) => r.lines.reduce((a, l) => a + (fn(l) ?? 0), 0);
  const s = (col: number, v: number) => sumF(col, first, last, v, "SUBTOTAL");
  totalRow(
    ws,
    row,
    ["Total", null, null, null, null, null, null, null, null, null, s(11, sum((l) => l.qty)), null, null, null, null, s(16, sum((l) => l.lineDiscount + l.saleDiscountShare)), s(17, sum((l) => l.net)), null, s(19, r.totals.vat), null, s(21, sum((l) => l.cost)), s(22, sum((l) => l.profit)), r.lines.length ? f(`IFERROR(V${row}/SUMIFS(Q${first}:Q${last},U${first}:U${last},"<>"),0)`, r.costedNet ? r.profit / r.costedNet : 0) : 0],
    fmts,
  );
  if (r.lines.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: heads.length } };
}

/* ------------------------------------------------------------------ */
/* By product                                                         */
/* ------------------------------------------------------------------ */

function productSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const heads = ["Brand", "Category", "Product", "Size", "Base", "Qty sold", "Net sales", "Cost", "Profit", "Margin", "Saved"];
  const ws = newSheet(wb, "By product", [12, 16, 30, 8, 13, 9, 13, 13, 13, 9, 11], { footer });
  let row = header(ws, logo, "Daily sales report · by product", longDate(r.date), "Each size and base on its own line, most profitable first", heads.length);
  const fmts: Fmt[] = [null, null, null, null, null, NUM, KES, KES, KES, PCT, KES];
  tableHeader(ws, row, heads, 6);
  const headRow = row;
  ws.views = [{ state: "frozen", ySplit: headRow, showGridLines: false }];
  row++;
  const first = row;
  r.products.forEach((p, i) => {
    bodyRow(ws, row, [p.brand ?? "", p.category ?? "", p.product, p.size, p.base ?? "", p.qty, p.net, p.missingCost ? null : p.cost, p.missingCost ? null : f(`G${row}-H${row}`, p.profit), p.missingCost || !p.net ? null : f(`IFERROR(I${row}/G${row},0)`, p.profit / p.net), p.savings || null], fmts, i % 2 === 1);
    if (p.missingCost) for (const c of [8, 9, 10]) ws.getCell(row, c).fill = fill(C.red50);
    row++;
  });
  const last = row - 1;
  if (r.products.length) dataBar(ws, `G${first}:G${last}`);
  const sum = (fn: (p: DailyReport["products"][number]) => number) => r.products.reduce((a, p) => a + fn(p), 0);
  const s = (col: number, v: number) => sumF(col, first, last, v, "SUBTOTAL");
  totalRow(ws, row, ["Total", null, null, null, null, s(6, sum((p) => p.qty)), s(7, sum((p) => p.net)), s(8, sum((p) => (p.missingCost ? 0 : p.cost))), s(9, sum((p) => (p.missingCost ? 0 : p.profit))), r.products.length ? f(`IFERROR(I${row}/SUMIFS(G${first}:G${last},H${first}:H${last},"<>"),0)`, r.costedNet ? r.profit / r.costedNet : 0) : 0, s(11, sum((p) => p.savings))], fmts);
  if (r.products.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: last, column: heads.length } };
}

function groupsSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const ws = newSheet(wb, "Categories & brands", [28, 10, 10, 14, 14, 14, 10, 10], { footer });
  let row = header(ws, logo, "Daily sales report · mix", longDate(r.date), "What sold, grouped two ways", 8);
  const fmts: Fmt[] = [null, INT, NUM, KES, KES, KES, PCT, PCT];
  for (const [title, groups] of [
    ["By category", r.categories],
    ["By brand", r.brands],
  ] as const) {
    sectionTitle(ws, row, title, 8);
    row++;
    tableHeader(ws, row, [title.replace("By ", ""), "Receipts", "Qty", "Net sales", "Cost", "Profit", "Margin", "Share"], 2);
    row++;
    const first = row;
    groups.forEach((g, i) => {
      bodyRow(ws, row, [g.name, g.receipts, g.qty, g.net, g.cost, f(`D${row}-E${row}`, g.net - g.cost), g.costedNet ? g.profit / g.costedNet : null, r.net ? g.net / r.net : 0], fmts, i % 2 === 1);
      row++;
    });
    if (row > first) dataBar(ws, `H${first}:H${row - 1}`, title === "By brand" ? C.blue : C.red);
    totalRow(ws, row, ["Total", null, sumF(3, first, row - 1, groups.reduce((a, g) => a + g.qty, 0)), sumF(4, first, row - 1, r.net), sumF(5, first, row - 1, groups.reduce((a, g) => a + g.cost, 0)), sumF(6, first, row - 1, groups.reduce((a, g) => a + g.net - g.cost, 0)), null, null], fmts);
    row += 3;
  }
  note(ws, row, "Profit here is net sales minus cost for lines that have a buying price; lines without one count their sales but no cost, so check the Sales lines sheet for red buying-price cells.", 8);
}

/* ------------------------------------------------------------------ */
/* VAT                                                                */
/* ------------------------------------------------------------------ */

function vatSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const span = 6;
  const ws = newSheet(wb, "VAT", [30, 12, 16, 16, 16, 14], { footer });
  let row = header(ws, logo, "Daily sales report · output VAT", longDate(r.date), r.ledger.vatRegistered ? "VAT-inclusive sales split into taxable value and VAT, per KRA tax code" : "Business set as not VAT registered: all sales are non-VAT (code D)", span);
  sectionTitle(ws, row, "Sales by tax code", span);
  row++;
  tableHeader(ws, row, ["Tax code", "Rate", "Sales (VAT incl.)", "Taxable value", "VAT", "Lines"], 2);
  row++;
  const first = row;
  const t = r.totals;
  (Object.keys(TAX_TYPES) as TaxType[]).forEach((code, i) => {
    const b = t.byTax[code];
    const n = r.lines.filter((l) => l.taxType === code).length;
    if (!n && code !== "B") return;
    bodyRow(ws, row, [`${code} · ${TAX_TYPES[code].label}`, TAX_TYPES[code].rate / 100, b.total, b.taxable, b.vat, n], [null, PCT, KES2, KES2, KES2, INT], i % 2 === 1);
    row++;
  });
  totalRow(ws, row, ["Total", null, sumF(3, first, row - 1, t.net), sumF(4, first, row - 1, t.taxable), sumF(5, first, row - 1, t.vat), sumF(6, first, row - 1, r.lines.length)], [null, null, KES2, KES2, KES2, INT]);
  row += 2;

  if (r.voidedFromEarlier.length || r.voided.some((x) => x.creditNote)) {
    sectionTitle(ws, row, "Credit notes issued today", span);
    row++;
    tableHeader(ws, row, ["Receipt", "Sold on", "Credit note", "Total", "Taxable", "VAT"], 4);
    row++;
    for (const x of [...r.voided.filter((y) => y.creditNote), ...r.voidedFromEarlier]) {
      bodyRow(ws, row, [x.number, x.day, x.creditNote ?? "(not sent to KRA)", -x.total, -x.taxable, -x.vat], [null, null, null, KES2, KES2, KES2], false);
      row++;
    }
    note(ws, row, "Same-day voids reverse a sale that is already left out of today's totals above. Voids of earlier days' sales reduce today's output VAT in the KRA return.", span);
    row += 2;
  }

  const b2b = r.receiptsList.filter((x) => x.customerPin);
  sectionTitle(ws, row, "Sales to customers with a KRA PIN", span, "they can claim this VAT");
  row++;
  tableHeader(ws, row, ["Customer", "PIN", "Receipt", "Total", "Taxable", "VAT"], 4);
  row++;
  const bFirst = row;
  b2b.forEach((x, i) => {
    bodyRow(ws, row, [x.customer ?? "", x.customerPin ?? "", x.number, x.total, x.taxable, x.vat], [null, null, null, KES, KES2, KES2], i % 2 === 1);
    row++;
  });
  if (!b2b.length) bodyRow(ws, row++, ["None today"], [null], false);
  else totalRow(ws, row, ["Total", null, null, sumF(4, bFirst, row - 1, b2b.reduce((a, x) => a + x.total, 0)), sumF(5, bFirst, row - 1, b2b.reduce((a, x) => a + x.taxable, 0)), sumF(6, bFirst, row - 1, b2b.reduce((a, x) => a + x.vat, 0))], [null, null, null, KES, KES2, KES2]);
}

/* ------------------------------------------------------------------ */
/* Credit                                                             */
/* ------------------------------------------------------------------ */

function creditSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const ws = newSheet(wb, "Credit", [30, 18, 18, 16, 20], { footer });
  const span = 5;
  let row = header(ws, logo, "Daily sales report · credit", longDate(r.date), "Sales on account, repayments, and who owes what at the end of the day", span);

  sectionTitle(ws, row, "Sold on credit today", span);
  row++;
  tableHeader(ws, row, ["Customer", "Receipt", "Time", "", "Amount"], 5);
  row++;
  let first = row;
  r.creditGiven.forEach((c, i) => bodyRow(ws, row++, [c.customer, c.receipt, time(c.at), null, c.amount], [null, null, null, null, KES], i % 2 === 1));
  if (!r.creditGiven.length) bodyRow(ws, row++, ["None"], [null], false);
  totalRow(ws, row, ["Total put on account", null, null, null, r.creditGiven.length ? sumF(5, first, row - 1, r.creditGiven.reduce((a, c) => a + c.amount, 0)) : 0], [null, null, null, null, KES0]);
  row += 2;

  sectionTitle(ws, row, "Payments received on account", span);
  row++;
  tableHeader(ws, row, ["Customer", "Method", "Reference", "Time", "Amount"], 5);
  row++;
  first = row;
  r.repayments.forEach((p, i) => bodyRow(ws, row++, [p.customer, methodName(p.method), p.reference ?? "", time(p.at), p.amount], [null, null, null, null, KES], i % 2 === 1));
  if (!r.repayments.length) bodyRow(ws, row++, ["None"], [null], false);
  totalRow(ws, row, ["Total received", null, null, null, r.repayments.length ? sumF(5, first, row - 1, r.repayments.reduce((a, c) => a + c.amount, 0)) : 0], [null, null, null, null, KES0]);
  row += 2;

  sectionTitle(ws, row, "Outstanding balances at end of day", span);
  row++;
  tableHeader(ws, row, ["Customer", "Phone", "Credit limit", "", "Owes"], 3);
  row++;
  first = row;
  r.outstanding.forEach((o, i) => {
    bodyRow(ws, row, [o.customer, o.phone ? o.phone.replace(/^254(\d{3})(\d{3})(\d{3})$/, "0$1 $2 $3") : "", o.limit || null, null, o.balance], [null, null, KES, null, KES], i % 2 === 1);
    if (o.limit && o.balance > o.limit) {
      ws.getCell(row, 5).font = font({ bold: true, color: { argb: C.red } });
      ws.getCell(row, 4).value = "over limit";
      ws.getCell(row, 4).font = font({ size: 8.5, italic: true, color: { argb: C.red } });
    }
    row++;
  });
  if (r.outstanding.length) dataBar(ws, `E${first}:E${row - 1}`, C.gold);
  if (!r.outstanding.length) bodyRow(ws, row++, ["Nobody owes anything"], [null], false);
  totalRow(ws, row, [`Total owed to ${BRAND.shortName}`, null, null, null, r.outstanding.length ? sumF(5, first, row - 1, r.outstanding.reduce((a, c) => a + c.balance, 0)) : 0], [null, null, null, null, KES0]);
  ws.getCell(row, 5).font = { name: SERIF, size: 12, color: { argb: C.red } };
}

/* ------------------------------------------------------------------ */
/* Checks                                                             */
/* ------------------------------------------------------------------ */

function checksSheet(wb: ExcelJS.Workbook, r: DailyReport, logo: number, footer: string) {
  const span = 8;
  const ws = newSheet(wb, "Checks", [9, 12, 30, 14, 14, 14, 14, 14], { footer, tab: C.charcoal });
  let row = header(ws, logo, "Daily sales report · integrity checks", longDate(r.date), "Each figure in this workbook was cross-checked before it was written", span);
  const verdict = checksVerdict(r.checks);
  row = facts(
    ws,
    row,
    [
      ["Result", verdict.text],
      ["Generated", stamp(r.generatedAt)],
      ["Period", `${longDate(r.date)} (00:00 to 23:59 Nairobi time)`],
      ["KRA eTIMS", r.ledger.etimsMode === "live" ? "Live" : r.ledger.etimsMode === "test" ? "Test mode (simulated signatures)" : "Off"],
      ["Fingerprint", fingerprintText(r.ledger.fingerprint)],
    ],
    [1, 2],
    [3, span],
  );
  ws.getCell(row - 5, 3).font = font({ bold: true, color: { argb: verdict.tone === "green" ? C.green : verdict.tone === "red" ? C.red : C.charcoal } });
  ws.getCell(row - 1, 3).font = { name: "Courier New", size: 10, bold: true };
  row++;
  row = checksTable(ws, row, r.checks, span);
  row++;
  note(ws, row, "The fingerprint is calculated from every receipt, line, payment and tax code in the period. Download the report again later: if the fingerprint is the same, nothing in this day's sales has changed since.", span, C.grey, 30);
}
