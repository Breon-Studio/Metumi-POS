import "server-only";
import { BRAND } from "@brand/brand";

/**
 * eTIMS + receipt settings (environment variables).
 *
 *  ETIMS_MODE            off | test | live
 *                         test = signatures are simulated locally; receipts say "TEST: NOT A VALID TAX INVOICE"
 *                         live = sales are sent to KRA through ETIMS_BASE_URL (a certified integrator or KRA's OSCU API)
 *  ETIMS_BASE_URL        OSCU-compatible API base URL from the integrator (or KRA sandbox/production)
 *  ETIMS_PIN             the business's KRA PIN (e.g. P051234567X)
 *  ETIMS_BRANCH_ID       KRA branch id, "00" for the head office
 *  ETIMS_CMC_KEY         communication key issued when the device was initialised (secret)
 *  ETIMS_DEVICE_SERIAL   device serial registered with KRA
 *  ETIMS_API_KEY         integrator API key, if the integrator uses one (secret)
 *  ETIMS_API_KEY_HEADER  header the key goes in (default "x-api-key")
 *  ETIMS_QR_BASE         KRA receipt verification link (default below)
 *  VAT_REGISTERED        true | false (default true)
 *  BUSINESS_NAME / BUSINESS_ADDRESS / BUSINESS_PHONE   printed at the top of receipts
 */
export function etimsConfig() {
  const raw = (process.env.ETIMS_MODE ?? "off").toLowerCase();
  const mode: "off" | "test" | "live" = raw === "live" || raw === "test" ? raw : "off";
  return {
    mode,
    baseUrl: (process.env.ETIMS_BASE_URL ?? "").replace(/\/$/, ""),
    pin: process.env.ETIMS_PIN || (mode === "test" ? "P000000000T" : ""),
    branchId: process.env.ETIMS_BRANCH_ID || "00",
    cmcKey: process.env.ETIMS_CMC_KEY ?? "",
    deviceSerial: process.env.ETIMS_DEVICE_SERIAL ?? "",
    apiKey: process.env.ETIMS_API_KEY ?? "",
    apiKeyHeader: process.env.ETIMS_API_KEY_HEADER || "x-api-key",
    qrBase: process.env.ETIMS_QR_BASE || "https://etims.kra.go.ke/common/link/etims/receipt/indexEtimsReceiptData?Data=",
    vatRegistered: (process.env.VAT_REGISTERED ?? "true").toLowerCase() !== "false",
  };
}

/** Problems that stop live signing; shown on the eTIMS page. */
export function etimsConfigProblems(): string[] {
  const c = etimsConfig();
  if (c.mode !== "live") return [];
  const missing: string[] = [];
  if (!c.baseUrl) missing.push("ETIMS_BASE_URL");
  if (!/^[AP]\d{9}[A-Z]$/.test(c.pin)) missing.push("ETIMS_PIN (a valid KRA PIN)");
  if (!c.cmcKey) missing.push("ETIMS_CMC_KEY");
  return missing;
}

/** Header printed on every receipt; also sent to the till so it can print offline. */
export function receiptBusiness() {
  const c = etimsConfig();
  return {
    name: process.env.BUSINESS_NAME || BRAND.receipt.name,
    address: process.env.BUSINESS_ADDRESS || BRAND.receipt.address,
    phone: process.env.BUSINESS_PHONE || BRAND.receipt.phone,
    pin: c.pin,
    vatRegistered: c.vatRegistered,
    etimsMode: c.mode,
  };
}
export type ReceiptBusiness = ReturnType<typeof receiptBusiness>;
