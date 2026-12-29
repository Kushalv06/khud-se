import express, { Router, type Request, type Response } from "express";
import { Types } from "mongoose";
import { SarvamAIError } from "sarvamai";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { isRateLimitExemptUser } from "../middleware/rateLimit";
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

function parsePositiveInrAmount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value * 100) / 100;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[₹,\s]|INR|Rs\.?/gi, "").trim();
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0) {
      return Math.round(num * 100) / 100;
    }
  }
  return null;
}

function normalizeCategory(value: unknown): SpendCategory {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if ((SPEND_CATEGORIES as readonly string[]).includes(normalized)) {
      return normalized as SpendCategory;
    }
  }
  return "other";
}

function parseSpendDate(value: unknown): Date {
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = new Date(value.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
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
  const safe = rawHeader
    .trim()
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
        const existingScanCount = isGuest
          ? await SpendLog.countDocuments({ userId })
          : await SpendLog.countDocuments({
              userId,
              createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
            });
        const maxScans = isGuest ? 25 : 50;
        if (existingScanCount >= maxScans) {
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
            "Could not read a valid ₹ amount from this receipt. Try a clearer screenshot or PDF.",
        });
        return;
      }

      const merchant =
        typeof fields.merchant === "string" && fields.merchant.trim().length > 0
          ? fields.merchant.trim().slice(0, 120)
          : "Merchant";
      const category = normalizeCategory(fields.category);
      const spendDate = parseSpendDate(fields.date);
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

