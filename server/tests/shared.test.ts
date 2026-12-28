import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeTranscriptText,
  safeCloseCode,
  stripEmDashes,
} from "../src/ws/shared";
import { consumeQuota, isRateLimitExemptUser } from "../src/middleware/rateLimit";

test("stripEmDashes replaces em/en dashes cleanly without double commas", () => {
  assert.equal(stripEmDashes("Wait — really?"), "Wait, really?");
  assert.equal(stripEmDashes("Pause \u2013 think"), "Pause, think");
  assert.equal(stripEmDashes("Done —."), "Done.");
});

test("normalizeTranscriptText collapses whitespace and strips dashes", () => {
  assert.equal(
    normalizeTranscriptText("  Hello  —   world   today  "),
    "Hello, world today"
  );
  assert.equal(normalizeTranscriptText(undefined), "");
});

test("safeCloseCode allows 1000 and 3000..4999, normalizes others", () => {
  assert.equal(safeCloseCode(1000), 1000);
  assert.equal(safeCloseCode(4001), 4001);
  assert.equal(safeCloseCode(1006), 1000);
  assert.equal(safeCloseCode(1015), 1000);
});

test("consumeQuota enforces window max and returns retryAfterSec", () => {
  const bucket = `test_bucket_${Date.now()}`;
  assert.equal(consumeQuota(bucket, "u1", 2, 60_000).allowed, true);
  assert.equal(consumeQuota(bucket, "u1", 2, 60_000).allowed, true);
  const blocked = consumeQuota(bucket, "u1", 2, 60_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(consumeQuota(bucket, "u2", 2, 60_000).allowed, true);
});

test("isRateLimitExemptUser matches configured comma-separated IDs", () => {
  const prev = process.env.RATE_LIMIT_EXEMPT_USER_IDS;
  try {
    process.env.RATE_LIMIT_EXEMPT_USER_IDS = "user-a, user-b";
    assert.equal(isRateLimitExemptUser("user-a"), true);
    assert.equal(isRateLimitExemptUser("user-b"), true);
    assert.equal(isRateLimitExemptUser("user-c"), false);
    assert.equal(isRateLimitExemptUser(null), false);
  } finally {
    if (prev === undefined) {
      delete process.env.RATE_LIMIT_EXEMPT_USER_IDS;
    } else {
      process.env.RATE_LIMIT_EXEMPT_USER_IDS = prev;
    }
  }
});

