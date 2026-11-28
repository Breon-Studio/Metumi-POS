import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { BRAND } from "@brand/brand";

/**
 * Safaricom Daraja: STK push (Lipa na M-Pesa Online) and callbacks.
 *
 * Env:
 *  MPESA_ENV               sandbox | production | test  ("test" simulates payments locally — never use live)
 *  MPESA_CONSUMER_KEY / MPESA_CONSUMER_SECRET
 *  MPESA_SHORTCODE         paybill or store number used to sign the request
 *  MPESA_PASSKEY
 *  MPESA_TRANSACTION_TYPE  CustomerBuyGoodsOnline (till) | CustomerPayBillOnline (paybill)
 *  MPESA_TILL              till number (PartyB) for Buy Goods; defaults to the shortcode
 *  MPESA_CALLBACK_BASE_URL public https URL of this app
 *  MPESA_CALLBACK_SECRET   random string; callbacks are only accepted on /api/mpesa/callback/<secret>
 */

const env = () => ({
  mode: (process.env.MPESA_ENV ?? "sandbox") as "sandbox" | "production" | "test",
  key: process.env.MPESA_CONSUMER_KEY ?? "",
  secret: process.env.MPESA_CONSUMER_SECRET ?? "",
  shortcode: process.env.MPESA_SHORTCODE ?? "",
  passkey: process.env.MPESA_PASSKEY ?? "",
  type: process.env.MPESA_TRANSACTION_TYPE ?? "CustomerBuyGoodsOnline",
  till: process.env.MPESA_TILL || process.env.MPESA_SHORTCODE || "",
  callbackBase: (process.env.MPESA_CALLBACK_BASE_URL ?? "").replace(/\/$/, ""),
  callbackSecret: process.env.MPESA_CALLBACK_SECRET ?? "",
});

export function mpesaMode(): "off" | "test" | "sandbox" | "production" {
  const e = env();
  // Simulated payments are refused in a production build unless explicitly allowed (staging only).
  if (e.mode === "test") return process.env.NODE_ENV !== "production" || process.env.MPESA_TEST_IN_PRODUCTION === "yes" ? "test" : "off";
  return e.key && e.secret && e.passkey && e.shortcode ? e.mode : "off";
}

const host = (mode: string) => (mode === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke");

let tokenCache: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  const e = env();
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const res = await fetch(`${host(e.mode)}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: "Basic " + Buffer.from(`${e.key}:${e.secret}`).toString("base64") },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`M-Pesa auth failed (${res.status})`);
  const j = (await res.json()) as { access_token: string; expires_in: string };
  tokenCache = { token: j.access_token, exp: Date.now() + Number(j.expires_in) * 1000 };
  return j.access_token;
}

function timestamp(d = new Date()) {
  // Daraja wants East Africa Time, yyyyMMddHHmmss
  const eat = new Date(d.getTime() + 3 * 3600_000);
  return eat.toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
}

/** 07xx / +2547xx / 2547xx / 01xx → 2547xxxxxxxx */
export function normalisePhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  const m = d.match(/^(?:254|0)?([17]\d{8})$/);
  return m ? `254${m[1]}` : null;
}

export async function stkPush(opts: { phone: string; amount: number; reference: string; description?: string }) {
  const mode = mpesaMode();
  if (mode === "off") throw new Error("M-Pesa STK push is not configured");
  const phone = normalisePhone(opts.phone);
  if (!phone) throw new Error("Enter a Safaricom number like 0712 345 678");
  const amount = Math.ceil(opts.amount);

  let checkoutRequestId: string;
  let merchantRequestId: string;
  let response: unknown;

  if (mode === "test") {
    checkoutRequestId = `ws_TEST_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    merchantRequestId = `TEST-${Date.now()}`;
    response = { simulated: true };
  } else {
    const e = env();
    const ts = timestamp();
    const body = {
      BusinessShortCode: e.shortcode,
      Password: Buffer.from(`${e.shortcode}${e.passkey}${ts}`).toString("base64"),
      Timestamp: ts,
      TransactionType: e.type,
      Amount: amount,
      PartyA: phone,
      PartyB: e.type === "CustomerBuyGoodsOnline" ? e.till : e.shortcode,
      PhoneNumber: phone,
      CallBackURL: `${e.callbackBase}/api/mpesa/callback/${e.callbackSecret}`,
      AccountReference: opts.reference.slice(0, 12),
      TransactionDesc: (opts.description ?? BRAND.mpesaDescription).slice(0, 13),
    };
    const res = await fetch(`${host(e.mode)}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const j = (await res.json()) as { ResponseCode?: string; CheckoutRequestID?: string; MerchantRequestID?: string; errorMessage?: string; CustomerMessage?: string };
    if (!res.ok || j.ResponseCode !== "0" || !j.CheckoutRequestID) {
      throw new Error(j.errorMessage ?? j.CustomerMessage ?? `M-Pesa request failed (${res.status})`);
    }
    checkoutRequestId = j.CheckoutRequestID;
    merchantRequestId = j.MerchantRequestID ?? "";
    response = j;
  }

  await db.insert(s.mpesaEvents).values({
    kind: "stk_request",
    checkoutRequestId,
    amount,
    phone,
    payload: { merchantRequestId, reference: opts.reference, response } as object,
  });
  return { checkoutRequestId, mode };
}

export type StkStatus = { status: "pending" | "confirmed" | "failed"; receipt?: string; message?: string; amount?: number };

export async function stkStatus(checkoutRequestId: string): Promise<StkStatus> {
  const [cb] = await db
    .select()
    .from(s.mpesaEvents)
    .where(and(eq(s.mpesaEvents.kind, "stk_callback"), eq(s.mpesaEvents.checkoutRequestId, checkoutRequestId)))
    .orderBy(desc(s.mpesaEvents.id))
    .limit(1);
  if (cb) {
    const p = cb.payload as { ResultCode: number; ResultDesc: string };
    return p.ResultCode === 0
      ? { status: "confirmed", receipt: cb.transId ?? undefined, amount: cb.amount ?? undefined }
      : { status: "failed", message: p.ResultDesc };
  }

  const [req] = await db
    .select()
    .from(s.mpesaEvents)
    .where(and(eq(s.mpesaEvents.kind, "stk_request"), eq(s.mpesaEvents.checkoutRequestId, checkoutRequestId)))
    .limit(1);
  if (!req) return { status: "failed", message: "Unknown payment request" };

  // Test mode: the "customer" approves after 4 seconds; amount 1 simulates a cancel.
  if (checkoutRequestId.startsWith("ws_TEST_") && mpesaMode() === "test") {
    if (Date.now() - req.createdAt.getTime() < 4000) return { status: "pending" };
    const ok = req.amount !== 1;
    await recordStkCallback({
      Body: {
        stkCallback: {
          MerchantRequestID: "TEST",
          CheckoutRequestID: checkoutRequestId,
          ResultCode: ok ? 0 : 1032,
          ResultDesc: ok ? "The service request is processed successfully." : "Request cancelled by user",
          CallbackMetadata: ok
            ? { Item: [{ Name: "Amount", Value: req.amount ?? 0 }, { Name: "MpesaReceiptNumber", Value: "TST" + Date.now().toString(36).toUpperCase().slice(-7) }, { Name: "PhoneNumber", Value: Number(req.phone) }] }
            : undefined,
        },
      },
    });
    return stkStatus(checkoutRequestId);
  }

  // No callback after 90s: ask Daraja directly (callbacks can be lost)
  if (Date.now() - req.createdAt.getTime() > 90_000 && mpesaMode() !== "test") {
    try {
      const e = env();
      const ts = timestamp();
      const res = await fetch(`${host(e.mode)}/mpesa/stkpushquery/v1/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          BusinessShortCode: e.shortcode,
          Password: Buffer.from(`${e.shortcode}${e.passkey}${ts}`).toString("base64"),
          Timestamp: ts,
          CheckoutRequestID: checkoutRequestId,
        }),
        cache: "no-store",
      });
      const j = (await res.json()) as { ResultCode?: string; ResultDesc?: string };
      // The query does not return the receipt number, so only failures are final here.
      if (j.ResultCode && j.ResultCode !== "0") return { status: "failed", message: j.ResultDesc };
    } catch {
      /* keep waiting */
    }
  }
  return { status: "pending" };
}

type StkCallback = {
  Body: {
    stkCallback: {
      MerchantRequestID: string;
      CheckoutRequestID: string;
      ResultCode: number;
      ResultDesc: string;
      CallbackMetadata?: { Item: { Name: string; Value?: string | number }[] };
    };
  };
};

export async function recordStkCallback(body: StkCallback) {
  const cb = body?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) throw new Error("Not an STK callback");
  const item = (n: string) => cb.CallbackMetadata?.Item.find((i) => i.Name === n)?.Value;
  await db.insert(s.mpesaEvents).values({
    kind: "stk_callback",
    checkoutRequestId: cb.CheckoutRequestID,
    transId: (item("MpesaReceiptNumber") as string) ?? null,
    amount: item("Amount") != null ? Math.round(Number(item("Amount"))) : null,
    phone: item("PhoneNumber") != null ? String(item("PhoneNumber")) : null,
    payload: cb as unknown as object,
  });
}

/** C2B confirmation (customer paid the till directly). Used to verify manually-entered codes. */
export async function recordC2B(body: { TransID?: string; TransAmount?: string; MSISDN?: string }) {
  if (!body?.TransID) throw new Error("Not a C2B confirmation");
  await db.insert(s.mpesaEvents).values({
    kind: "c2b_confirmation",
    transId: body.TransID.toUpperCase(),
    amount: Math.round(Number(body.TransAmount ?? 0)),
    phone: body.MSISDN ?? null,
    payload: body as object,
  });
  // confirm any pending manual payment with that code
  await db
    .update(s.payments)
    .set({ status: "confirmed", confirmedAt: new Date() })
    .where(and(eq(s.payments.reference, body.TransID.toUpperCase()), eq(s.payments.status, "pending")));
}
