import express, { Router, type Request, type Response } from "express";
import { Types } from "mongoose";
import { SarvamAIError } from "sarvamai";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { consumeQuota, isRateLimitExemptUser } from "../middleware/rateLimit";
import { User } from "../models/User";
import {
  SPEND_CATEGORIES,
  SpendLog,
  toPublicSpendLog,
  type SpendCategory,
} from "../models/SpendLog";
import { isSarvamConfigured, sarvam } from "../lib/sarvam";

export const receiptsRouter = Router();

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
]);
const DOC_AI_POLL_INTERVAL_MS = 1_500;
const DOC_AI_MAX_WAIT_MS = 35_000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;
export const MIN_RECEIPT_AMOUNT_INR = 1;
export const MAX_RECEIPT_AMOUNT_INR = 1_000_000;
const TERMINAL_STATUSES = new Set([
  "completed",
  "partially_completed",
  "failed",
  "rejected",
]);

const rawReceiptParser = express.raw({
  type: ["image/png", "image/jpeg", "image/webp", "application/pdf"],
  limit: "6mb",
});

const RECEIPT_EXTRACT_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    merchant: {
      type: "string",
      description:
        "Store, vendor, restaurant, app, or UPI recipient name paid on this receipt or screenshot.",
    },
    amount: {
      type: "number",
      description:
        "Total final amount paid in INR (Indian Rupees), as a positive number without currency symbols or commas.",
    },
    category: {
      type: "string",
      enum: [...SPEND_CATEGORIES],
      description:
        "Best spending category from food_dining, shopping, groceries, transport, entertainment, bills_utilities, health, or other.",
    },
    date: {
      type: "string",
      description: "Transaction date in ISO YYYY-MM-DD format if visible.",
    },
    summary: {
      type: "string",
      description: "Short 1-sentence factual description of what was paid.",
    },
  },
});

const extractedFieldsSchema = z
  .object({
    merchant: z.unknown().optional(),
    amount: z.unknown().optional(),
    category: z.unknown().optional(),
    date: z.unknown().optional(),
    summary: z.unknown().optional(),
  })
  .passthrough();

export function parsePositiveInrAmount(value: unknown): number | null {
  let num: number | null = null;
  if (typeof value === "number" && Number.isFinite(value)) {
    num = value;
  } else if (typeof value === "string") {
    const cleaned = value
      .replace(/[₹,\s]|INR|Rs\.?/gi, "")
      .replace(/\/-$/, "")
      .trim();
    if (cleaned.length > 0) {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) {
        num = parsed;
      }
    }
  }
  if (
    num === null ||
    num < MIN_RECEIPT_AMOUNT_INR ||
    num > MAX_RECEIPT_AMOUNT_INR
  ) {
    return null;
  }
  return Math.round(num * 100) / 100;
}

export function normalizeCategory(value: unknown): SpendCategory {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if ((SPEND_CATEGORIES as readonly string[]).includes(normalized)) {
      return normalized as SpendCategory;
    }
  }
  return "other";
}

function expandTwoDigitYear(rawYear: string): number {
  const num = Number(rawYear);
  if (rawYear.length === 2) {
    return num <= 69 ? 2000 + num : 1900 + num;
  }
  return num;
}

function parseTzOffsetMinutes(tzToken: string | undefined): number | null {
  if (!tzToken) {
    return 0;
  }
  const upper = tzToken.toUpperCase();
  if (upper === "Z" || upper === "UTC" || upper === "GMT") {
    return 0;
  }
  if (upper === "IST") {
    return 330;
  }
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(upper);
  if (!match) {
    return null;
  }
  const sign = match[1] === "-" ? -1 : 1;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return sign * (hours * 60 + minutes);
}

function makeValidatedUtcDateTime(
  year: number,
  month: number,
  day: number,
  hourRaw?: string,
  minuteRaw?: string,
  secondRaw?: string,
  meridiemRaw?: string,
  tzToken?: string
): Date | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  let hour = hourRaw !== undefined ? Number(hourRaw) : 0;
  const minute = minuteRaw !== undefined ? Number(minuteRaw) : 0;
  const second = secondRaw !== undefined ? Number(secondRaw) : 0;

  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second) ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  if (meridiemRaw) {
    const meridiem = meridiemRaw.toUpperCase();
    if (hour < 1 || hour > 12) {
      return null;
    }
    if (meridiem === "AM") {
      hour = hour === 12 ? 0 : hour;
    } else if (meridiem === "PM") {
      hour = hour === 12 ? 12 : hour + 12;
    } else {
      return null;
    }
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  const tzOffsetMinutes = parseTzOffsetMinutes(tzToken);
  if (tzOffsetMinutes === null) {
    return null;
  }

  const localAsUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    localAsUtc.getUTCFullYear() !== year ||
    localAsUtc.getUTCMonth() !== month - 1 ||
    localAsUtc.getUTCDate() !== day ||
    localAsUtc.getUTCHours() !== hour ||
    localAsUtc.getUTCMinutes() !== minute ||
    localAsUtc.getUTCSeconds() !== second
  ) {
    return null;
  }

  return new Date(localAsUtc.getTime() - tzOffsetMinutes * 60_000);
}

function rejectClearlyFutureDate(candidate: Date, now: Date): Date | null {
  const candMs = candidate.getTime();
  if (Number.isNaN(candMs)) {
    return now;
  }
  if (candMs - now.getTime() > MAX_FUTURE_SKEW_MS) {
    return null;
  }
  return candidate;
}

export function parseSpendDate(value: unknown, now = new Date()): Date | null {
  if (typeof value !== "string") {
    return now;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return now;
  }

  // Prefer explicit YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD dates (optional time;
  // naive timestamps are always interpreted deterministically as UTC).
  const ymdMatch =
    /^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,3})?(?:\s*(AM|PM))?(?:\s*(Z|UTC|GMT|IST|[+-]\d{2}:?\d{2}))?)?$/i.exec(
      trimmed
    );
  if (ymdMatch) {
    const dt = makeValidatedUtcDateTime(
      Number(ymdMatch[1]),
      Number(ymdMatch[2]),
      Number(ymdMatch[3]),
      ymdMatch[4],
      ymdMatch[5],
      ymdMatch[6],
      ymdMatch[7],
      ymdMatch[8]
    );
    return dt ? rejectClearlyFutureDate(dt, now) : now;
  }

  // Handle Indian DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, and 2-digit years (optional time).
  const dmyMatch =
    /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,3})?(?:\s*(AM|PM))?(?:\s*(Z|UTC|GMT|IST|[+-]\d{2}:?\d{2}))?)?$/i.exec(
      trimmed
    );
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const year = expandTwoDigitYear(dmyMatch[3]);
    let dt = makeValidatedUtcDateTime(
      year,
      second,
      first,
      dmyMatch[4],
      dmyMatch[5],
      dmyMatch[6],
      dmyMatch[7],
      dmyMatch[8]
    );
    // If the second token exceeds 12 (unambiguous MM/DD/YYYY), swap once.
    if (!dt && second > 12 && first <= 12) {
      dt = makeValidatedUtcDateTime(
        year,
        first,
        second,
        dmyMatch[4],
        dmyMatch[5],
        dmyMatch[6],
        dmyMatch[7],
        dmyMatch[8]
      );
    }
    return dt ? rejectClearlyFutureDate(dt, now) : now;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return now;
  }
  return rejectClearlyFutureDate(parsed, now);
}

function sanitizeFilename(rawHeader: unknown, mimeType: string): string {
  const ext =
    mimeType === "application/pdf"
      ? "pdf"
      : mimeType === "image/png"
        ? "png"
        : "jpg";
  if (typeof rawHeader !== "string" || rawHeader.trim().length === 0) {
    return `receipt.${ext}`;
  }
  let decoded = rawHeader.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep trimmed header value if percent-encoding is malformed.
  }
  const safe = decoded
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);
  return safe.length > 0 ? safe : `receipt.${ext}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

receiptsRouter.use(requireAuth);

receiptsRouter.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = new Types.ObjectId(req.userId);
    const cutoff = new Date(Date.now() - SEVEN_DAYS_MS);

    const [recentDocs, weekDocs] = await Promise.all([
      SpendLog.find({ userId })
        .sort({ spendDate: -1, createdAt: -1 })
        .limit(20)
        .lean(),
      SpendLog.find({
        userId,
        $or: [
          { spendDate: { $gte: cutoff } },
          { spendDate: { $exists: false }, createdAt: { $gte: cutoff } },
        ],
      })
        .select("amount category spendDate createdAt")
        .lean(),
    ]);

    let last7DaysTotal = 0;
    const byCategory: Partial<Record<SpendCategory, number>> = {};

    for (const row of weekDocs) {
      last7DaysTotal += row.amount;
      byCategory[row.category] = Math.round(
        ((byCategory[row.category] ?? 0) + row.amount) * 100
      ) / 100;
    }

    res.status(200).json({
      receipts: recentDocs.map(toPublicSpendLog),
      last7DaysTotal: Math.round(last7DaysTotal * 100) / 100,
      last7DaysCount: weekDocs.length,
      byCategory,
    });
  } catch (err) {
    console.error("Get receipts error:", err);
    res.status(500).json({ error: "Failed to load receipts" });
  }
});

receiptsRouter.post(
  "/scan",
  rawReceiptParser,
  async (req: Request, res: Response): Promise<void> => {
    if (!isSarvamConfigured()) {
      res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
      return;
    }

    const contentType = (req.headers["content-type"] ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();

    if (!ALLOWED_MIME_TYPES.has(contentType)) {
      res.status(415).json({
        error: "Unsupported file type. Upload a PNG, JPEG, or PDF receipt.",
      });
      return;
    }

    // Verified against .agents/skills/doc-ai/SKILL.md: Document AI supports PDF, PNG, JPEG, TIFF, and .docx (not WebP).
    if (contentType === "image/webp") {
      res.status(415).json({
        error:
          "Sarvam Document AI does not support WebP directly. Please convert or upload as PNG, JPEG, or PDF.",
      });
      return;
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: "Uploaded receipt file is empty" });
      return;
    }

    const filename = sanitizeFilename(req.headers["x-file-name"], contentType);

    try {
      const userDoc = await User.findById(req.userId).select("isGuest").lean();
      if (!userDoc) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const userId = new Types.ObjectId(req.userId);
      const isGuest = Boolean(userDoc.isGuest);
      if (!isRateLimitExemptUser(req.userId)) {
        const scanQuota = consumeQuota(
          "receipt_scan",
          String(req.userId),
          isGuest ? 25 : 50,
          24 * 60 * 60 * 1000
        );
        if (!scanQuota.allowed) {
          res.setHeader("Retry-After", String(scanQuota.retryAfterSec));
          res.status(429).json({
            error: isGuest
              ? "Demo limit reached. Create a free account to continue."
              : "Daily limit reached. Please try again later.",
          });
          return;
        }
      }

      const startJob = await sarvam.docAi.extract({
        file: [
          {
            data: req.body,
            filename,
            contentType,
            contentLength: req.body.length,
          },
        ],
        schema: RECEIPT_EXTRACT_SCHEMA,
        language: "en-IN",
        output_format: "json",
        mode: "basic",
        auto_orient: true,
      });

      const jobId = startJob.job_id;
      const deadline = Date.now() + DOC_AI_MAX_WAIT_MS;
      let status = startJob.status.toLowerCase();

      while (!TERMINAL_STATUSES.has(status)) {
        if (Date.now() >= deadline) {
          res.status(504).json({
            error:
              "Document AI is still processing this receipt. Try a smaller or single-page file.",
          });
          return;
        }
        await sleep(DOC_AI_POLL_INTERVAL_MS);
        const statusResp = await sarvam.docAi.getStatus(jobId);
        status = statusResp.status.toLowerCase();
      }

      if (status !== "completed" && status !== "partially_completed") {
        res.status(502).json({
          error: `Document AI could not process this receipt (status: ${status}).`,
        });
        return;
      }

      const results = await sarvam.docAi.getResults(jobId);
      if (results.type !== "extract") {
        res.status(502).json({
          error: "Document AI returned an unexpected result type.",
        });
        return;
      }

      const parsedFields = extractedFieldsSchema.safeParse(results.result);
      if (!parsedFields.success) {
        res.status(422).json({
          error:
            "Could not read a valid ₹ amount from this receipt. Try a clearer screenshot or PDF.",
        });
        return;
      }

      const fields = parsedFields.data;
      const amount = parsePositiveInrAmount(fields.amount);
      if (amount === null) {
        res.status(422).json({
          error:
            "Could not read a valid amount between ₹1 and ₹10,00,000 from this receipt. Try a clearer screenshot or PDF.",
        });
        return;
      }

      const merchant =
        typeof fields.merchant === "string" && fields.merchant.trim().length > 0
          ? fields.merchant.trim().slice(0, 120)
          : "Merchant";
      const category = normalizeCategory(fields.category);
      const spendDate = parseSpendDate(fields.date);
      if (spendDate === null) {
        res.status(422).json({
          error:
            "Receipt date appears to be in the future. Upload a valid past or current receipt.",
        });
        return;
      }
      const rawSummary =
        typeof fields.summary === "string" && fields.summary.trim().length > 0
          ? fields.summary.trim().slice(0, 500)
          : `${merchant} - ₹${amount}`;

      const doc = await SpendLog.create({
        userId,
        merchant,
        amount,
        category,
        spendDate,
        rawSummary,
        source: "document_ai",
      });

      res.status(201).json({
        receipt: toPublicSpendLog(doc),
        extractedTextPreview: rawSummary,
      });
    } catch (err) {
      if (err instanceof SarvamAIError) {
        console.error("Sarvam Document AI error:", err.statusCode);
        const status =
          err.statusCode && [400, 401, 403, 413, 422, 429].includes(err.statusCode)
            ? err.statusCode
            : 502;
        res.status(status).json({
          error: "Sarvam Document AI failed to scan this receipt.",
        });
        return;
      }
      console.error("Scan receipt error:", err);
      res.status(500).json({ error: "Failed to scan receipt" });
    }
  }
);

receiptsRouter.delete(
  "/:id",
  async (req: Request, res: Response): Promise<void> => {
    const receiptId = String(req.params.id ?? "");
    if (!Types.ObjectId.isValid(receiptId)) {
      res.status(400).json({ error: "Invalid receipt ID" });
      return;
    }

    try {
      const userId = new Types.ObjectId(req.userId);
      const deleted = await SpendLog.findOneAndDelete({
        _id: receiptId,
        userId,
      });
      if (!deleted) {
        res.status(404).json({ error: "Receipt not found" });
        return;
      }
      res.status(200).json({ deleted: true });
    } catch (err) {
      console.error("Delete receipt error:", err);
      res.status(500).json({ error: "Failed to delete receipt" });
    }
  }
);

