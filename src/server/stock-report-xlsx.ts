import "server-only";
import type ExcelJS from "exceljs";
import type { StockReport } from "./stock-report";
import type { TakeLine } from "./stock-take";
import {
  AMT, C, KES0, NUM, PCT,
  bodyRow, cards, checksTable, checksVerdict, dataBar, f, facts, fill, font, header, newSheet, note, sectionTitle, shortDate, stamp, sumF, tableHeader, totalRow, workbook, type Fmt,
} from "./xlsx-kit";

/** unrounded, so every value view of the stock adds up exactly (rounded only for display) */
const val = (q: number, c: number | null) => q * (c ?? 0);

export async function buildStockReportWorkbook(r: StockReport): Promise<Buffer> {
  const { wb, logo } = workbook(`Monthly stock report ${r.month}`, r.generatedAt);
  const footer = `Stock report ${r.label}`;
  summary(wb, r, logo, footer);
  items(wb, r, logo, footer);
  for (const t of r.takes) takeSheet(wb, `Count ${t.id}`, `${t.name} (${t.status})`, t.lines, logo, footer);
  expiry(wb, r, logo, footer);
  reorder(wb, r, logo, footer);
  checks(wb, r, logo, footer);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A stock take on its own (download from the stock take page). */
export async function buildStockTakeWorkbook(name: string, status: string, lines: TakeLine[]): Promise<Buffer> {
  const { wb, logo } = workbook(name, new Date());
  takeSheet(wb, "Stock take", `${name} (${status})`, lines, logo, name);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ */

function summary(wb: ExcelJS.Workbook, r: StockReport, logo: number, footer: string) {
  const span = 6;
  const ws = newSheet(wb, "Summary", [34, 13, 15, 15, 15, 15], { footer });
  let row = header(ws, logo, "Monthly stock report", r.label, `${r.location} · ${shortDate(r.from)} to ${shortDate(r.to)}${r.partial ? " (month to date)" : ""} · at buying price`, span);
  const sum = (fn: (x: StockReport["rows"][number]) => number) => r.rows.reduce((a, x) => a + fn(x), 0);
  const opening = sum((x) => val(x.opening, x.unitCost));
  const closing = sum((x) => val(x.closing, x.unitCost));
  const received = sum((x) => val(x.received, x.unitCost));
  const soldCost = sum((x) => val(x.sold, x.unitCost));
  const returned = sum((x) => val(x.returned, x.unitCost));
  const expired = sum((x) => val(x.expired, x.unitCost));
  const damaged = sum((x) => val(x.damaged, x.unitCost));
  const counted = sum((x) => val(x.counted, x.unitCost));
  const corr = sum((x) => val(x.corrections, x.unitCost));
  const salesValue = sum((x) => x.salesValue);

  row = cards(
    ws,
    row,
    [
      { label: "Stock at start", value: opening, fmt: KES0, sub: `${Math.round(sum((x) => x.opening)).toLocaleString("en-KE")} units` },
      { label: "Received", value: received, fmt: KES0, sub: `${Math.round(sum((x) => x.received)).toLocaleString("en-KE")} units` },
      { label: "Sold (at cost)", value: soldCost, fmt: KES0, sub: `sold for ${salesValue.toLocaleString("en-KE")}` },
      { label: "Expired & damaged", value: expired + damaged, fmt: KES0, sub: `${Math.round(sum((x) => x.expired + x.damaged))} units written off`, tone: expired + damaged ? "red" : undefined },
      { label: "Stock-take difference", value: counted, fmt: KES0, sub: counted < 0 ? "missing at the count" : "found at the count", tone: counted < 0 ? "red" : undefined },
      { label: "Stock at end", value: closing, fmt: KES0, sub: `${Math.round(sum((x) => x.closing)).toLocaleString("en-KE")} units` },
    ],
    2,
    3,
  );
  row++;

  sectionTitle(ws, row, "How the stock value moved", span, "units and KES at buying price");
  row++;
  tableHeader(ws, row, ["", "Units", "Value", "", "", ""], 2);
  row++;
  const first = row;
  const bridge: [string, number, number][] = [
    ["Stock at the start of the month", sum((x) => x.opening), opening],
    ["+ Received from suppliers", sum((x) => x.received), received],
    ["− Sold (till and website)", -sum((x) => x.sold), -soldCost],
    ["+ Back from voids, cancellations and returns", sum((x) => x.returned), returned],
    ["− Expired, written off", -sum((x) => x.expired), -expired],
    ["− Damaged, written off", -sum((x) => x.damaged), -damaged],
    ["± Stock take differences", sum((x) => x.counted), counted],
    ["± Corrections and transfers", sum((x) => x.corrections), corr],
  ];
  bridge.forEach(([label, q, v], i) => {
    bodyRow(ws, row, [label, q, v], [null, NUM, AMT], i % 2 === 1);
    row++;
  });
  totalRow(ws, row, ["Stock at the end of the month", sumF(2, first, row - 1, sum((x) => x.closing)), sumF(3, first, row - 1, closing)], [null, NUM, AMT]);
  row++;
  bodyRow(ws, row, ["Check: end stock from item list − above", null, f(`ROUND('Stock by item'!O${itemsTotalRow(r)}-C${row - 1},0)`, 0)], [null, null, AMT], false);
  ws.getCell(row, 1).font = font({ italic: true, color: { argb: C.grey } });
  ws.addConditionalFormatting({ ref: `C${row}`, rules: [{ type: "cellIs", operator: "equal", formulae: ["0"], priority: 1, style: { font: { color: { argb: C.green }, bold: true } } }] as ExcelJS.ConditionalFormattingRule[] });
  row += 2;

  // by category
  sectionTitle(ws, row, "By category", span);
  row++;
  tableHeader(ws, row, ["Category", "Units sold", "Sold at cost", "Stock at end", "Days of stock", "Lost (−) / found (+)"], 2);
  row++;
  const cFirst = row;
  const cats = [...new Set(r.rows.map((x) => x.category))];
  const daysInPeriod = Number(r.to.slice(8, 10));
  cats.forEach((c, i) => {
    const rs = r.rows.filter((x) => x.category === c);
    const s = (fn: (x: StockReport["rows"][number]) => number) => rs.reduce((a, x) => a + fn(x), 0);
    const soldC = s((x) => val(x.sold, x.unitCost));
    const close = s((x) => val(x.closing, x.unitCost));
    bodyRow(ws, row, [c, s((x) => x.sold), soldC, close, soldC ? Math.round((close / soldC) * daysInPeriod) : null, s((x) => val(x.counted + Math.min(0, x.corrections) - x.expired - x.damaged, x.unitCost)) || null], [null, NUM, AMT, AMT, "0", AMT], i % 2 === 1);
    row++;
  });
  dataBar(ws, `D${cFirst}:D${row - 1}`, C.blue);
  row++;

  // shrinkage
  const shrink = r.rows
    .map((x) => ({ x, v: val(x.counted - x.expired - x.damaged, x.unitCost) }))
    .filter((y) => y.v < 0)
    .sort((a, b) => a.v - b.v)
    .slice(0, 10);
  sectionTitle(ws, row, "Biggest losses this month", span, "missing at the count, expired or damaged");
  row++;
  tableHeader(ws, row, ["Item", "Missing", "Expired", "Damaged", "Units lost", "Value"], 2);
  row++;
  shrink.forEach(({ x, v }, i) => {
    bodyRow(ws, row, [x.item, -Math.min(0, x.counted) || null, x.expired || null, x.damaged || null, -(Math.min(0, x.counted) - x.expired - x.damaged), v], [null, NUM, NUM, NUM, NUM, AMT], i % 2 === 1);
    ws.getCell(row, 6).font = font({ bold: true, color: { argb: C.red } });
    row++;
  });
  if (!shrink.length) bodyRow(ws, row++, ["No losses recorded this month."], [null], false);
  row++;
  note(ws, row++, "Values use today's buying price for every item, so start and end stock are directly comparable. Sold at cost here is units × buying price; the sales reports use the buying price recorded on each sale.", span);
  note(ws, row++, "Days of stock = end stock ÷ the month's cost of sales × days in the month: how long the stock would last at this month's selling rate.", span);
}

const ITEM_HEAD = 6;
const itemsTotalRow = (r: StockReport) => ITEM_HEAD + r.rows.length + 1;

function items(wb: ExcelJS.Workbook, r: StockReport, logo: number, footer: string) {
  const heads = ["Category", "Item", "Code", "Buying price", "Start", "Received", "Sold", "Returned", "Expired", "Damaged", "Stock take", "Corrections", "End", "Check", "End value", "Sales value", "Days of stock", "Last sold", "Status"];
  const ws = newSheet(wb, "Stock by item", [16, 34, 16, 10, 8, 9, 8, 8, 8, 8, 9, 10, 8, 7, 12, 12, 8, 11, 12], { landscape: true, footer });
  header(ws, logo, "Monthly stock report · by item", r.label, "Quantities in units, values in KES at buying price. Check = start + movements − end; it should be 0 on every row.", heads.length);
  tableHeader(ws, ITEM_HEAD, heads, 4);
  ws.views = [{ state: "frozen", ySplit: ITEM_HEAD, xSplit: 2, showGridLines: false }];
  const fmts: Fmt[] = [null, null, null, AMT, NUM, NUM, NUM, NUM, NUM, NUM, NUM, NUM, NUM, NUM, AMT, AMT, "0", null, null];
  const today = r.to;
  r.rows.forEach((x, i) => {
    const row = ITEM_HEAD + 1 + i;
    const cover = x.rate ? Math.round(x.closing / x.rate) : null;
    const dead = x.closing > 0 && (!x.lastSale || (new Date(today).getTime() - new Date(x.lastSale).getTime()) / 86400_000 > 60);
    const status = x.closing <= 0 ? (x.sold ? "Out of stock" : "None") : x.reorderLevel && x.closing <= x.reorderLevel ? "Reorder" : dead ? "Not selling" : "OK";
    bodyRow(
      ws,
      row,
      [x.category, x.item, x.code, x.unitCost, x.opening, x.received || null, x.sold || null, x.returned || null, x.expired || null, x.damaged || null, x.counted || null, x.corrections || null, x.closing, f(`ROUND(E${row}+F${row}-G${row}+H${row}-I${row}-J${row}+K${row}+L${row}-M${row},4)`, 0), f(`M${row}*D${row}`, val(x.closing, x.unitCost)), x.salesValue || null, cover, x.lastSale ? shortDate(x.lastSale) : "", status],
      fmts,
      i % 2 === 1,
    );
    const st = ws.getCell(row, 19);
    st.font = font({ bold: status !== "OK", color: { argb: status === "Reorder" || status === "Out of stock" ? C.red : status === "Not selling" ? "FF8A5A00" : C.grey } });
    if (x.unitCost == null && x.closing) ws.getCell(row, 4).fill = fill(C.red50);
    if (x.closing < 0) ws.getCell(row, 13).font = font({ bold: true, color: { argb: C.red } });
  });
  const first = ITEM_HEAD + 1;
  const last = ITEM_HEAD + r.rows.length;
  const s = (col: number, v: number) => sumF(col, first, last, v, "SUBTOTAL");
  const sum = (fn: (x: StockReport["rows"][number]) => number) => r.rows.reduce((a, x) => a + fn(x), 0);
  totalRow(
    ws,
    last + 1,
    ["Total", null, null, null, s(5, sum((x) => x.opening)), s(6, sum((x) => x.received)), s(7, sum((x) => x.sold)), s(8, sum((x) => x.returned)), s(9, sum((x) => x.expired)), s(10, sum((x) => x.damaged)), s(11, sum((x) => x.counted)), s(12, sum((x) => x.corrections)), s(13, sum((x) => x.closing)), s(14, 0), s(15, sum((x) => val(x.closing, x.unitCost))), s(16, sum((x) => x.salesValue)), null, null, null],
    fmts,
  );
  ws.addConditionalFormatting({
    ref: `N${first}:N${last + 1}`,
    rules: [{ type: "cellIs", operator: "notEqual", formulae: ["0"], priority: 1, style: { font: { color: { argb: C.red }, bold: true }, fill: fill(C.red50) } }] as unknown as ExcelJS.ConditionalFormattingRule[],
  });
  dataBar(ws, `O${first}:O${last}`, C.blue);
  if (r.rows.length) ws.autoFilter = { from: { row: ITEM_HEAD, column: 1 }, to: { row: last, column: heads.length } };
}

function takeSheet(wb: ExcelJS.Workbook, sheetName: string, title: string, lines: TakeLine[], logo: number, footer: string) {
  const heads = ["Category", "Item", "Code", "Expected", "Counted", "Difference", "Buying price", "Difference value", "Counted by", "Counted at"];
  const ws = newSheet(wb, sheetName.slice(0, 31), [16, 36, 16, 10, 10, 11, 11, 13, 14, 16], { landscape: true, footer });
  const counted = lines.filter((l) => l.countedQty != null);
  let row = header(ws, logo, "Stock take", title, `${counted.length} of ${lines.length} items counted · expected = what the system showed at the moment each item was counted`, heads.length);
  const short = counted.filter((l) => (l.varianceQty ?? 0) < 0).reduce((a, l) => a + (l.varianceValue ?? 0), 0);
  const over = counted.filter((l) => (l.varianceQty ?? 0) > 0).reduce((a, l) => a + (l.varianceValue ?? 0), 0);
  row = cards(
    ws,
    row,
    [
      { label: "Items counted", value: counted.length, fmt: "#,##0", sub: `of ${lines.length}` },
      { label: "Matched exactly", value: counted.length ? counted.filter((l) => !l.varianceQty).length / counted.length : 0, fmt: PCT, sub: "of counted items" },
      { label: "Short", value: short, fmt: KES0, sub: "fewer than expected", tone: short ? "red" : undefined },
      { label: "Over", value: over, fmt: KES0, sub: "more than expected" },
      { label: "Net", value: short + over, fmt: KES0, sub: "at buying price", tone: short + over < 0 ? "red" : undefined },
    ],
    2,
    5,
  );
  row++;
  tableHeader(ws, row, heads, 4);
  const headRow = row;
  ws.views = [{ state: "frozen", ySplit: headRow, xSplit: 2, showGridLines: false }];
  row++;
  const first = row;
  const sorted = [...lines].sort((a, b) => (a.varianceValue ?? 0) - (b.varianceValue ?? 0));
  sorted.forEach((l, i) => {
    bodyRow(
      ws,
      row,
      [l.category, l.item, l.code, l.expectedQty, l.countedQty, l.countedQty == null ? "not counted" : f(`E${row}-D${row}`, l.varianceQty ?? 0), l.unitCost, l.countedQty == null ? null : f(`ROUND(F${row}*G${row},0)`, l.varianceValue ?? 0), l.countedBy ?? "", l.countedAt ? stamp(l.countedAt) : ""],
      [null, null, null, NUM, NUM, NUM, AMT, AMT, null, null],
      i % 2 === 1,
    );
    if ((l.varianceQty ?? 0) < 0) for (const c of [6, 8]) ws.getCell(row, c).font = font({ bold: true, color: { argb: C.red } });
    if (l.countedQty == null) ws.getCell(row, 6).font = font({ italic: true, color: { argb: C.grey } });
    row++;
  });
  totalRow(ws, row, ["Total", null, null, null, null, null, null, sumF(8, first, row - 1, short + over, "SUBTOTAL"), null, null], [null, null, null, null, null, null, null, AMT, null, null]);
  if (lines.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: row - 1, column: heads.length } };
}

function expiry(wb: ExcelJS.Workbook, r: StockReport, logo: number, footer: string) {
  const heads = ["Item", "Batch", "Expiry", "Days left", "Left", "Value", "Sells / month", "Won't sell in time"];
  const ws = newSheet(wb, "Shelf life", [36, 16, 12, 9, 8, 12, 11, 13], { footer });
  let row = header(ws, logo, "Monthly stock report · shelf life", "Expired and expiring stock", "Batches expired or expiring within 90 days, and what was written off this month", heads.length);
  sectionTitle(ws, row, "On the shelf now", heads.length);
  row++;
  tableHeader(ws, row, heads, 4);
  row++;
  const first = row;
  r.batches.forEach((b, i) => {
    bodyRow(ws, row, [b.item, b.batchNo ?? `#${b.id}`, b.expiresOn ? shortDate(b.expiresOn) : "", b.daysLeft, b.qtyLeft, b.value, Math.round(b.ratePerDay * 30 * 10) / 10 || null, b.atRisk || null], [null, null, null, "0;[Red]-0", NUM, AMT, NUM, NUM], i % 2 === 1);
    if ((b.daysLeft ?? 0) < 0) for (let c = 1; c <= heads.length; c++) ws.getCell(row, c).font = font({ bold: c === 4, color: { argb: C.red } });
    row++;
  });
  if (!r.batches.length) bodyRow(ws, row++, ["Nothing expired or expiring within 90 days."], [null], false);
  else totalRow(ws, row++, ["Total", null, null, null, sumF(5, first, row - 2, r.batches.reduce((a, b) => a + b.qtyLeft, 0)), sumF(6, first, row - 2, r.batches.reduce((a, b) => a + b.value, 0)), null, null], [null, null, null, null, NUM, AMT, null, null]);
  row++;
  sectionTitle(ws, row, "Written off this month", heads.length);
  row++;
  tableHeader(ws, row, ["Item", "Why", "When", "By", "Units", "Value", "Note", ""], 5);
  ws.mergeCells(row, 7, row, 8);
  row++;
  const wFirst = row;
  r.writeOffs.forEach((w, i) => {
    bodyRow(ws, row, [w.item, w.reason === "expired" ? "Expired" : "Damaged", stamp(w.at), w.by ?? "", w.qty, w.value, w.note ?? ""], [null, null, null, null, NUM, AMT, null], i % 2 === 1);
    ws.mergeCells(row, 7, row, 8);
    row++;
  });
  if (!r.writeOffs.length) bodyRow(ws, row++, ["Nothing written off."], [null], false);
  else totalRow(ws, row, ["Total", null, null, null, sumF(5, wFirst, row - 1, r.writeOffs.reduce((a, w) => a + w.qty, 0)), sumF(6, wFirst, row - 1, r.writeOffs.reduce((a, w) => a + w.value, 0)), null], [null, null, null, null, NUM, AMT, null]);
}

function reorder(wb: ExcelJS.Workbook, r: StockReport, logo: number, footer: string) {
  const heads = ["Category", "Item", "Code", "In stock", "Reorder at", "Sold this month", "Suggested order", "Est. cost"];
  const ws = newSheet(wb, "Reorder", [16, 36, 16, 9, 9, 11, 11, 12], { footer });
  let row = header(ws, logo, "Monthly stock report · reorder", "What to order", "Items at or below their reorder level. Suggested order = a month's sales at this month's rate, less what's on the shelf (at least back to the reorder level).", heads.length);
  tableHeader(ws, row, heads, 4);
  row++;
  const first = row;
  const days = Number(r.to.slice(8, 10)) || 1;
  const list = r.rows.filter((x) => x.closing <= x.reorderLevel && (x.reorderLevel > 0 || x.sold > 0));
  list.forEach((x, i) => {
    const monthNeed = Math.ceil((x.sold / days) * 30);
    const suggest = Math.max(0, Math.ceil(Math.max(monthNeed, x.reorderLevel * 2) - Math.max(0, x.closing)));
    bodyRow(ws, row, [x.category, x.item, x.code, x.closing, x.reorderLevel, x.sold, suggest, f(`ROUND(G${row}*${x.unitCost ?? 0},0)`, val(suggest, x.unitCost))], [null, null, null, NUM, NUM, NUM, NUM, AMT], i % 2 === 1);
    row++;
  });
  if (!list.length) bodyRow(ws, row++, ["Nothing at or below its reorder level."], [null], false);
  else totalRow(ws, row, ["Total", null, null, null, null, null, sumF(7, first, row - 1, 0), sumF(8, first, row - 1, list.reduce((a, x) => a + val(Math.max(0, Math.ceil(Math.max(Math.ceil((x.sold / days) * 30), x.reorderLevel * 2) - Math.max(0, x.closing))), x.unitCost), 0))], [null, null, null, null, null, null, NUM, AMT]);
}

function checks(wb: ExcelJS.Workbook, r: StockReport, logo: number, footer: string) {
  const span = 8;
  const ws = newSheet(wb, "Checks", [9, 12, 30, 14, 14, 14, 14, 14], { footer, tab: C.charcoal });
  let row = header(ws, logo, "Monthly stock report · checks", "Integrity checks", "How the figures were checked before this workbook was written", span);
  const v = checksVerdict(r.checks);
  row = facts(ws, row, [["Result", v.text], ["Generated", stamp(r.generatedAt)], ["Period", `${shortDate(r.from)} to ${shortDate(r.to)}, Nairobi time`]], [1, 2], [3, span]);
  checksTable(ws, row + 1, r.checks, span);
}
