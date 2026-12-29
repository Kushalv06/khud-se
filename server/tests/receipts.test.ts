import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RECEIPT_AMOUNT_INR,
  MIN_RECEIPT_AMOUNT_INR,
  parsePositiveInrAmount,
  parseSpendDate,
} from "../src/routes/receipts";

const NOW = new Date("2026-12-29T12:00:00.000Z");

test("parsePositiveInrAmount accepts valid INR values including /- and rejects out-of-range", () => {
  assert.equal(MIN_RECEIPT_AMOUNT_INR, 1);
  assert.equal(MAX_RECEIPT_AMOUNT_INR, 1_000_000);
  assert.equal(parsePositiveInrAmount(480), 480);
  assert.equal(parsePositiveInrAmount("₹1,234.56"), 1234.56);
  assert.equal(parsePositiveInrAmount("Rs. 99.5"), 99.5);
  assert.equal(parsePositiveInrAmount("INR 250"), 250);
  assert.equal(parsePositiveInrAmount("Rs. 1,200/-"), 1200);
  assert.equal(parsePositiveInrAmount("₹500 /-"), 500);
  assert.equal(parsePositiveInrAmount(1), 1);
  assert.equal(parsePositiveInrAmount(1_000_000), 1_000_000);

  // Sub-₹1 rejected
  assert.equal(parsePositiveInrAmount(0.99), null);
  assert.equal(parsePositiveInrAmount(0.5), null);
  assert.equal(parsePositiveInrAmount("₹0.25"), null);
  assert.equal(parsePositiveInrAmount(0), null);
  assert.equal(parsePositiveInrAmount(-120), null);
  // Over max cap (e.g. OCR misreading a 12-digit UTR number) rejected
  assert.equal(parsePositiveInrAmount(1_000_001), null);
  assert.equal(parsePositiveInrAmount("412345678901"), null);
  assert.equal(parsePositiveInrAmount("₹98,76,54,321"), null);
  // Garbage / non-finite
  assert.equal(parsePositiveInrAmount(""), null);
  assert.equal(parsePositiveInrAmount("abc"), null);
  assert.equal(parsePositiveInrAmount(Number.NaN), null);
  assert.equal(parsePositiveInrAmount(Number.POSITIVE_INFINITY), null);
});

test("parseSpendDate handles ISO YYYY-MM-DD, slashes, and space-separated timestamps deterministically in UTC", () => {
  assert.equal(
    parseSpendDate("2026-12-25", NOW)?.toISOString(),
    "2026-12-25T00:00:00.000Z"
  );
  assert.equal(
    parseSpendDate("2026/12/20", NOW)?.toISOString(),
    "2026-12-20T00:00:00.000Z"
  );
  assert.equal(
    parseSpendDate("2026-12-28T10:30:00+05:30", NOW)?.toISOString(),
    "2026-12-28T05:00:00.000Z"
  );
  // Naive space-separated timestamp must be interpreted as UTC regardless of host TZ.
  assert.equal(
    parseSpendDate("2026-12-28 14:30:00", NOW)?.toISOString(),
    "2026-12-28T14:30:00.000Z"
  );
  assert.equal(
    parseSpendDate("2026-12-28 08:15", NOW)?.toISOString(),
    "2026-12-28T08:15:00.000Z"
  );
});

test("parseSpendDate parses Indian DD/MM/YYYY, preserves time-of-day, and handles 2-digit years", () => {
  // Ambiguous 05/04/2026 MUST be 5 April 2026 (Indian order), not 4 May 2026.
  assert.equal(
    parseSpendDate("05/04/2026", NOW)?.toISOString(),
    "2026-04-05T00:00:00.000Z"
  );
  assert.equal(
    parseSpendDate("05-04-2026", NOW)?.toISOString(),
    "2026-04-05T00:00:00.000Z"
  );
  // Time-of-day must be preserved instead of dropping to UTC midnight.
  assert.equal(
    parseSpendDate("27.12.2026 14:15", NOW)?.toISOString(),
    "2026-12-27T14:15:00.000Z"
  );
  assert.equal(
    parseSpendDate("27/12/2026 02:15 PM", NOW)?.toISOString(),
    "2026-12-27T14:15:00.000Z"
  );
  assert.equal(
    parseSpendDate("27/12/2026 14:15:30 IST", NOW)?.toISOString(),
    "2026-12-27T08:45:30.000Z"
  );
  // 2-digit year support.
  assert.equal(
    parseSpendDate("27/12/26", NOW)?.toISOString(),
    "2026-12-27T00:00:00.000Z"
  );
  assert.equal(
    parseSpendDate("27-12-26 09:05", NOW)?.toISOString(),
    "2026-12-27T09:05:00.000Z"
  );
  // Unambiguous MM/DD/YYYY (second token > 12) still parses safely.
  assert.equal(
    parseSpendDate("12/25/2026", NOW)?.toISOString(),
    "2026-12-25T00:00:00.000Z"
  );
});

test("parseSpendDate keeps >365d past dates intact, rejects future dates, and falls back on invalid/missing", () => {
  // Older than 365 days MUST stay as historical dates (never turned into today).
  assert.equal(
    parseSpendDate("2025-12-01", NOW)?.toISOString(),
    "2025-12-01T00:00:00.000Z"
  );
  assert.equal(
    parseSpendDate("01/01/2024", NOW)?.toISOString(),
    "2024-01-01T00:00:00.000Z"
  );
  // Clearly future dates (>1 day ahead) return null so route rejects with 422.
  assert.equal(parseSpendDate("2027-01-15", NOW), null);
  assert.equal(parseSpendDate("31/12/2026", NOW), null);
  // Minor clock skew within 1 day is allowed.
  assert.equal(
    parseSpendDate("2026-12-30", NOW)?.toISOString(),
    "2026-12-30T00:00:00.000Z"
  );
  // Invalid calendar dates (Feb 31 must not roll over to March 3)
  assert.equal(parseSpendDate("31/02/2026", NOW)?.getTime(), NOW.getTime());
  assert.equal(parseSpendDate("2026-02-31", NOW)?.getTime(), NOW.getTime());
  // Missing / non-string / garbage
  assert.equal(parseSpendDate("", NOW)?.getTime(), NOW.getTime());
  assert.equal(parseSpendDate(undefined, NOW)?.getTime(), NOW.getTime());
  assert.equal(parseSpendDate("not-a-date", NOW)?.getTime(), NOW.getTime());
});
