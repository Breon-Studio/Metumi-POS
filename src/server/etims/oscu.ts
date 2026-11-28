import "server-only";
import { randomBytes } from "node:crypto";
import type { EtimsSignature } from "@/db/schema";
import { etimsConfig } from "./config";
import { BRAND } from "@brand/brand";

/**
 * KRA eTIMS OSCU message formats (TIS for OSCU/VSCU technical specification).
 * Most certified integrators accept these same payloads, so one adapter serves both
 * a direct OSCU connection and an integrator: only ETIMS_BASE_URL and the auth header change.
 */

export type OscuItem = {
  itemSeq: number;
  itemCd: string;
  itemClsCd: string;
  itemNm: string;
  bcd: string | null;
  pkgUnitCd: string;
  pkg: number;
  qtyUnitCd: string;
  qty: number;
  prc: number;
  splyAmt: number;
  dcRt: number;
  dcAmt: number;
  isrccCd: null;
  isrccNm: null;
  isrcRt: null;
  isrcAmt: null;
  taxTyCd: string;
  taxblAmt: number;
  taxAmt: number;
  totAmt: number;
};

export type OscuSale = {
  tin: string;
  bhfId: string;
  invcNo: number;
  orgInvcNo: number;
  custTin: string | null;
  custNm: string | null;
  salesTyCd: "N";
  rcptTyCd: "S" | "R";
  pmtTyCd: string;
  salesSttsCd: "02";
  cfmDt: string;
  salesDt: string;
  stockRlsDt: string | null;
  cnclReqDt: null;
  cnclDt: null;
  rfdDt: string | null;
  rfdRsnCd: string | null;
  totItemCnt: number;
  taxblAmtA: number;
  taxblAmtB: number;
  taxblAmtC: number;
  taxblAmtD: number;
  taxblAmtE: number;
  taxRtA: number;
  taxRtB: number;
  taxRtC: number;
  taxRtD: number;
  taxRtE: number;
  taxAmtA: number;
  taxAmtB: number;
  taxAmtC: number;
  taxAmtD: number;
  taxAmtE: number;
  totTaxblAmt: number;
  totTaxAmt: number;
  totAmt: number;
  prchrAcptcYn: "N";
  remark: string | null;
  regrId: string;
  regrNm: string;
  modrId: string;
  modrNm: string;
  receipt: {
    custTin: string | null;
    custMblNo: string | null;
    rptNo: number;
    rcptPbctDt: string;
    trdeNm: string;
    adrs: string;
    topMsg: string;
    btmMsg: string;
    prchrAcptcYn: "N";
  };
  itemList: OscuItem[];
};

/** KRA payment type codes */
export function paymentTypeCode(methods: string[]): string {
  const set = new Set(methods.map((m) => (m.startsWith("mpesa") ? "mpesa" : m)));
  if (set.size > 1) return set.has("credit") ? "03" : "07"; // cash/credit mix, or other mix
  const only = [...set][0];
  return only === "cash" ? "01" : only === "credit" ? "02" : only === "card" ? "05" : only === "mpesa" ? "06" : "07";
}

/** yyyyMMddHHmmss / yyyyMMdd in Nairobi time */
export function kraDateTime(d: Date) {
  const eat = new Date(d.getTime() + 3 * 3600_000).toISOString();
  return eat.slice(0, 19).replace(/[-:T]/g, "");
}
export const kraDate = (d: Date) => kraDateTime(d).slice(0, 8);

export class EtimsError extends Error {
  constructor(
    message: string,
    public retryable: boolean,
  ) {
    super(message);
  }
}

type SignResult = Omit<EtimsSignature, "qrUrl" | "mode" | "invoiceNo">;

export interface EtimsProvider {
  registerItems(items: { itemCd: string; itemClsCd: string; itemNm: string; pkgUnitCd: string; qtyUnitCd: string; taxTyCd: string; dftPrc: number }[]): Promise<void>;
  signSale(sale: OscuSale): Promise<SignResult>;
}

/* ------------------------------------------------------------------ */
/* Test provider: signs locally so the whole flow can be tried         */
/* ------------------------------------------------------------------ */
const base32 = (n: number) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  return Array.from(randomBytes(n), (b) => alphabet[b % 32]).join("");
};

export const testProvider: EtimsProvider = {
  async registerItems() {},
  async signSale(sale) {
    await new Promise((r) => setTimeout(r, 150));
    return {
      receiptNo: sale.invcNo,
      totalReceiptNo: sale.invcNo,
      internalData: base32(26),
      signature: base32(16),
      cuId: "TESTCU0100000001",
      mrcNo: "TEST-MRC",
      signedAt: new Date().toISOString(),
    };
  },
};

/* ------------------------------------------------------------------ */
/* OSCU over HTTP (KRA directly, or a certified integrator)            */
/* ------------------------------------------------------------------ */
async function call(path: string, body: unknown) {
  const c = etimsConfig();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    tin: c.pin,
    bhfId: c.branchId,
    cmcKey: c.cmcKey,
  };
  if (c.apiKey) headers[c.apiKeyHeader] = c.apiKey;
  let res: Response;
  try {
    res = await fetch(`${c.baseUrl}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000), cache: "no-store" });
  } catch (e) {
    throw new EtimsError(`Could not reach eTIMS: ${e instanceof Error ? e.message : e}`, true);
  }
  const text = await res.text();
  let j: { resultCd?: string; resultMsg?: string; data?: Record<string, unknown> } = {};
  try {
    j = JSON.parse(text);
  } catch {
    throw new EtimsError(`eTIMS replied ${res.status}: ${text.slice(0, 200)}`, res.status >= 500);
  }
  // 000 = success; 001 = no data (fine for lookups)
  if (!res.ok || (j.resultCd && j.resultCd !== "000" && j.resultCd !== "001")) {
    throw new EtimsError(`eTIMS ${j.resultCd ?? res.status}: ${j.resultMsg ?? "request failed"}`, res.status >= 500 || j.resultCd === "999");
  }
  return j.data ?? {};
}

export const oscuProvider: EtimsProvider = {
  async registerItems(items) {
    const c = etimsConfig();
    for (const it of items) {
      await call("/items/saveItems", {
        tin: c.pin,
        bhfId: c.branchId,
        itemCd: it.itemCd,
        itemClsCd: it.itemClsCd,
        itemTyCd: "2", // finished product
        itemNm: it.itemNm,
        itemStdNm: null,
        orgnNatCd: "KE",
        pkgUnitCd: it.pkgUnitCd,
        qtyUnitCd: it.qtyUnitCd,
        taxTyCd: it.taxTyCd,
        btchNo: null,
        bcd: null,
        dftPrc: it.dftPrc,
        grpPrcL1: null,
        grpPrcL2: null,
        grpPrcL3: null,
        grpPrcL4: null,
        grpPrcL5: null,
        addInfo: null,
        sftyQty: null,
        isrcAplcbYn: "N",
        useYn: "Y",
        regrId: `${BRAND.storageKey}-pos`,
        regrNm: BRAND.tillAppName,
        modrId: `${BRAND.storageKey}-pos`,
        modrNm: BRAND.tillAppName,
      });
    }
  },
  async signSale(sale) {
    const d = await call("/trnsSales/saveSales", sale);
    const signature = String(d.rcptSign ?? "");
    if (!signature) throw new EtimsError("eTIMS accepted the sale but returned no receipt signature", true);
    const when = String(d.vsdcRcptPbctDate ?? d.sdcDateTime ?? "");
    return {
      receiptNo: Number(d.rcptNo ?? d.curRcptNo ?? 0),
      totalReceiptNo: Number(d.totRcptNo ?? 0),
      internalData: String(d.intrlData ?? ""),
      signature,
      cuId: String(d.sdcId ?? etimsConfig().deviceSerial ?? ""),
      mrcNo: d.mrcNo ? String(d.mrcNo) : undefined,
      signedAt: /^\d{14}$/.test(when)
        ? new Date(`${when.slice(0, 4)}-${when.slice(4, 6)}-${when.slice(6, 8)}T${when.slice(8, 10)}:${when.slice(10, 12)}:${when.slice(12, 14)}+03:00`).toISOString()
        : new Date().toISOString(),
    };
  },
};

export function provider(): EtimsProvider | null {
  const mode = etimsConfig().mode;
  return mode === "test" ? testProvider : mode === "live" ? oscuProvider : null;
}
