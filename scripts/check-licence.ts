import assert from "node:assert/strict";
// Run: npx tsx scripts/check-licence.ts
import { licenceState, soldAfterLock } from "../src/lib/licence";
const at = (iso: string) => new Date(iso);
assert.equal(licenceState(undefined), null);
assert.equal(licenceState("2027-01-05", 7, at("2026-12-29T23:59:00+03:00"))!.status, "ok");
assert.equal(licenceState("2027-01-05", 7, at("2026-12-30T00:01:00+03:00"))!.status, "due");
assert.equal(licenceState("2027-01-05", 7, at("2027-01-05T23:59:00+03:00"))!.status, "due");
assert.equal(licenceState("2027-01-05", 7, at("2027-01-06T00:01:00+03:00"))!.status, "overdue");
assert.equal(licenceState("2027-01-05", 7, at("2027-01-12T23:59:00+03:00"))!.status, "overdue");
const l = licenceState("2027-01-05", 7, at("2027-01-13T00:01:00+03:00"))!;
assert.equal(l.status, "locked"); assert.equal(l.lockOn, "2027-01-13");
// 22:00 UTC on the 12th is 01:00 on the 13th in Nairobi
assert.equal(soldAfterLock(l, "2027-01-12T22:00:00Z"), true);
assert.equal(soldAfterLock(l, "2027-01-12T20:00:00Z"), false);
assert.throws(() => licenceState("05/01/2027"));
console.log("licence ok");
