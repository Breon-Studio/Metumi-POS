"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { EtimsSignature } from "@/db/schema";
import { taxBreakdown, type TaxType } from "@/lib/tax";
import { BRAND } from "@brand/brand";

/**
 * KRA eTIMS tax invoice laid out for an 80 mm thermal printer (72 mm print width).
 * Shared by the till and the back-office reprint so every copy looks the same.
 */

export type ReceiptBusinessInfo = { name: string; address: string; phone: string; pin: string; vatRegistered: boolean; etimsMode: "off" | "test" | "live" };

export type ReceiptData = {
  business: ReceiptBusinessInfo;
  number: string;
  soldAt: string | Date;
  cashier?: string | null;
  customer?: { name?: string | null; phone?: string | null; kraPin?: string | null } | null;
  lines: { description: string; colour?: string | null; qty: number; unitPrice: number; total: number; taxType: TaxType; /** deal or bulk price, with the shelf price it replaced */ priceNote?: string | null; listPrice?: number | null }[];
  subtotal: number;
  discount: number;
  total: number;
  payments: { label: string; amount: number }[];
  change?: number;
  accountBalance?: number | null;
  etimsStatus: string;
  etims?: EtimsSignature | null;
  /** credit note for a voided sale */
  refund?: EtimsSignature | null;
  copy?: boolean;
};

const money = (n: number) => n.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const group = (s: string, n = 4) => s.match(new RegExp(`.{1,${n}}`, "g"))?.join("-") ?? s;
const fmtDate = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi" });
const fmtTime = (d: string | Date) => new Date(d).toLocaleTimeString("en-GB", { timeZone: "Africa/Nairobi" });

function Qr({ url }: { url: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).then((s) => live && setSvg(s));
    return () => {
      live = false;
    };
  }, [url]);
  return svg ? <div className="mx-auto h-28 w-28" aria-label="KRA verification QR code" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="mx-auto h-28 w-28" />;
}

const Rule = () => <div className="my-1.5 border-t border-dashed border-black" />;
const Row = ({ l, r, bold }: { l: React.ReactNode; r: React.ReactNode; bold?: boolean }) => (
  <div className={`flex justify-between gap-2 ${bold ? "font-bold" : ""}`}>
    <span>{l}</span>
    <span className="whitespace-nowrap text-right">{r}</span>
  </div>
);

function ScuBlock({ title, sig, pin }: { title: string; sig: EtimsSignature; pin: string }) {
  return (
    <>
      <div className="text-center font-bold">{title}</div>
      <Row l="Date" r={fmtDate(sig.signedAt)} />
      <Row l="Time" r={fmtTime(sig.signedAt)} />
      <Row l="SCU ID" r={sig.cuId} />
      <Row l="CU invoice no." r={`${sig.cuId}/${sig.receiptNo}`} />
      <Row l="Invoice no." r={sig.invoiceNo} />
      <div className="mt-1">Internal data:</div>
      <div className="break-all text-center">{group(sig.internalData)}</div>
      <div>Receipt signature:</div>
      <div className="break-all text-center">{group(sig.signature)}</div>
      <div className="mt-2">
        <Qr url={sig.qrUrl} />
      </div>
      <div className="mt-1 text-center text-[9px]">Scan to verify with KRA · PIN {pin}</div>
    </>
  );
}

export function TaxReceipt({ r }: { r: ReceiptData }) {
  const vat = taxBreakdown(r.lines.map((l) => ({ taxType: l.taxType, total: l.total })));
  // spread any sale discount over the tax types in proportion
  const factor = r.subtotal ? r.total / r.subtotal : 1;
  const scaled = taxBreakdown(r.lines.map((l) => ({ taxType: l.taxType, total: Math.round(l.total * factor * 100) / 100 })));
  const signed = r.etimsStatus === "signed" && r.etims;
  const isTest = r.business.etimsMode === "test" || r.etims?.mode === "test";
  const title = r.refund ? "CREDIT NOTE" : r.business.etimsMode === "off" ? "SALES RECEIPT" : "TAX INVOICE";

  return (
    <div className="font-mono text-[11px] leading-snug text-black">
      <div className="text-center">
        <div className="text-[13px] font-bold">{r.business.name}</div>
        <div>{r.business.address}</div>
        <div>Tel {r.business.phone}</div>
        {r.business.pin && <div>KRA PIN: {r.business.pin}</div>}
        {!r.business.vatRegistered && <div>(Not VAT registered)</div>}
      </div>
      <Rule />
      <div className="text-center text-[12px] font-bold tracking-wider">{title}</div>
      {r.copy && <div className="text-center font-bold">*** COPY ***</div>}
      {isTest && <div className="mt-1 border border-black p-1 text-center font-bold">TEST MODE: NOT A VALID TAX INVOICE</div>}
      <Rule />
      <Row l="Receipt" r={r.number} />
      <Row l="Date" r={`${fmtDate(r.soldAt)} ${fmtTime(r.soldAt)}`} />
      {r.cashier && <Row l="Served by" r={r.cashier} />}
      {r.customer?.name && <Row l="Customer" r={r.customer.name} />}
      {r.customer?.kraPin && <Row l="Customer PIN" r={r.customer.kraPin} />}
      <Rule />
      {r.lines.map((l, i) => (
        <div key={i} className="mb-1">
          <div>{l.description}</div>
          {l.colour && <div>Colour: {l.colour}</div>}
          {l.priceNote && (
            <div>
              * {l.priceNote}
              {l.listPrice ? ` (was ${money(l.listPrice)})` : ""}
            </div>
          )}
          <Row
            l={`${l.qty} x ${money(l.unitPrice)}`}
            r={
              <>
                {money(l.total)} <span className="inline-block w-3 text-left">{l.taxType}</span>
              </>
            }
          />
        </div>
      ))}
      <Rule />
      {savings(r) > 0 && <Row l="You saved (deals & bulk)" r={money(savings(r))} />}
      {r.discount > 0 && (
        <>
          <Row l="Subtotal" r={money(r.subtotal)} />
          <Row l="Discount" r={`-${money(r.discount)}`} />
        </>
      )}
      <Row l="TOTAL KES" r={money(r.total)} bold />
      {r.payments.map((p, i) => (
        <Row key={i} l={p.label} r={money(p.amount)} />
      ))}
      {!!r.change && r.change > 0 && <Row l="Change" r={money(r.change)} />}
      {r.accountBalance != null && r.accountBalance !== 0 && <Row l="Account balance" r={money(r.accountBalance)} bold />}
      <Rule />
      <div className="grid grid-cols-[1.2fr_1fr_1.4fr_1.2fr] gap-x-1">
        <span className="font-bold">Rate</span>
        <span className="text-right font-bold">%</span>
        <span className="text-right font-bold">Taxable</span>
        <span className="text-right font-bold">VAT</span>
        {scaled.byType.map((t) => (
          <div key={t.taxType} className="contents">
            <span>
              {t.taxType}-{t.label.replace("VAT ", "")}
            </span>
            <span className="text-right">{t.rate}</span>
            <span className="text-right">{money(t.taxable)}</span>
            <span className="text-right">{money(t.tax)}</span>
          </div>
        ))}
      </div>
      <Row l="TOTAL VAT" r={money(scaled.tax)} bold />
      {vat.byType.length === 0 && <div>No items</div>}
      <Rule />
      {signed ? (
        <ScuBlock title="SCU INFORMATION" sig={r.etims!} pin={r.business.pin} />
      ) : r.business.etimsMode !== "off" ? (
        <div className="text-center">
          <div className="font-bold">KRA eTIMS signature pending</div>
          <div>This copy is not yet a tax invoice. Reprint once signed.</div>
        </div>
      ) : null}
      {r.refund && (
        <>
          <Rule />
          <ScuBlock title="CREDIT NOTE (eTIMS)" sig={r.refund} pin={r.business.pin} />
        </>
      )}
      <Rule />
      {BRAND.receipt.footer && <div className="text-center">{BRAND.receipt.footer}</div>}
      <div className="text-center">Thank you for shopping with us</div>
    </div>
  );
}

/** what deals and bulk prices took off the shelf price */
function savings(r: ReceiptData) {
  return r.lines.reduce((a, l) => a + (l.listPrice && l.listPrice > l.unitPrice ? Math.round((l.listPrice - l.unitPrice) * l.qty) : 0), 0);
}
