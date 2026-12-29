import express, { Router, type Request, type Response } from "express";
import { Types } from "mongoose";
import { SarvamAIError, type SarvamAI } from "sarvamai";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { consumeQuota, isRateLimitExemptUser } from "../middleware/rateLimit";
import { Goal, toPublicGoal } from "../models/Goal";
import { DebateSession, toPublicSession } from "../models/DebateSession";
import { User, toPublicUser } from "../models/User";
import { MINDFUL_UNLOCK_THRESHOLD, STRICTNESS_THRESHOLDS } from "../lib/prism";
import { isSarvamConfigured, sarvam } from "../lib/sarvam";
import { validateWavBuffer } from "../lib/wav";

export const goalsRouter = Router();
export const sessionsRouter = Router();

const DICTATE_LANGUAGE_CODES = [
  "auto",
  "hi-IN",
  "bn-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "or-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
  "en-IN",
  "gu-IN",
  "as-IN",
  "ur-IN",
  "ne-IN",
  "kok-IN",
  "ks-IN",
  "sd-IN",
  "sa-IN",
  "sat-IN",
  "mni-IN",
  "brx-IN",
  "mai-IN",
  "doi-IN",
] as const;

const dictateLangSchema = z.enum(DICTATE_LANGUAGE_CODES);

const rawGoalWavParser = express.raw({
  type: "audio/wav",
  limit: "4mb",
});

const suggestedGoalStrictSchema = z.object({
  name: z.string().trim().min(1).max(120),
  targetAmount: z.number().finite().int().min(1).max(100_000_000),
});

const llmGoalFallbackSchema = z.object({
  name: z.string().trim().min(1).max(120).nullable().optional(),
  targetAmount: z.number().finite().min(1).max(100_000_000).nullable().optional(),
});

const chatCompletionJsonSchema = z
  .object({
    choices: z
      .array(
        z.object({
          message: z
            .object({
              content: z.string().nullable().optional(),
            })
            .optional(),
        })
      )
      .optional(),
  })
  .passthrough();

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function parseGoalJson(
  raw: string | null | undefined
): { name: string; targetAmount: number } | null {
  if (!raw) {
    return null;
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripCodeFences(raw));
  } catch {
    return null;
  }
  const loose = llmGoalFallbackSchema.safeParse(parsedJson);
  if (
    !loose.success ||
    !loose.data.name ||
    typeof loose.data.targetAmount !== "number"
  ) {
    return null;
  }
  const strict = suggestedGoalStrictSchema.safeParse({
    name: loose.data.name,
    targetAmount: Math.round(loose.data.targetAmount),
  });
  return strict.success ? strict.data : null;
}

async function extractGoalFallbackWithChat(
  cleanText: string
): Promise<{ name: string; targetAmount: number } | null> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey || cleanText.trim().length === 0) {
    return null;
  }

  try {
    const response = await fetch("https://api.sarvam.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: "sarvam-105b-conversations",
        messages: [
          {
            role: "system",
            content:
              'Extract a savings goal from the user text. Reply with ONLY valid JSON: {"name": string | null, "targetAmount": number | null}. targetAmount must be an integer INR amount (convert lakh=100000, thousand/k=1000). Use null if missing.',
          },
          {
            role: "user",
            content: cleanText.slice(0, 600),
          },
        ],
        stream: false,
        max_tokens: 120,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return null;
    }

    const rawJson: unknown = await response.json();
    const parsed = chatCompletionJsonSchema.safeParse(rawJson);
    const content = parsed.success
      ? parsed.data.choices?.[0]?.message?.content
      : undefined;
    return parseGoalJson(content);
  } catch {
    return null;
  }
}

const SUPPORTED_VOICE_LANGS = [
  "en-IN",
  "hi-IN",
  "kn-IN",
  "ta-IN",
  "te-IN",
  "bn-IN",
  "mr-IN",
  "gu-IN",
  "ml-IN",
  "pa-IN",
  "od-IN",
  "as-IN",
] as const;

const createGoalSchema = z.object({
  name: z.string().trim().min(1, "Goal name is required").max(120),
  targetAmount: z.number().finite().min(1, "Target must be at least ₹1").max(100_000_000),
  savedAmount: z.number().finite().min(0).max(100_000_000).optional(),
  isActive: z.boolean().optional(),
});

const updateGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    targetAmount: z.number().finite().min(1).max(100_000_000).optional(),
    savedAmount: z.number().finite().min(0).max(100_000_000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update",
  });

const strictnessSchema = z.object({
  strictnessLevel: z.number().int().min(1).max(5),
  defaultLang: z.enum(SUPPORTED_VOICE_LANGS).optional(),
});

goalsRouter.use(requireAuth);
sessionsRouter.use(requireAuth);

goalsRouter.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = new Types.ObjectId(req.userId);
    const [goals, sessionStats] = await Promise.all([
      Goal.find({ userId }).sort({ isActive: -1, updatedAt: -1 }).lean(),
      DebateSession.aggregate<{
        _id: string;
        count: number;
        totalPrice: number;
      }>([
        { $match: { userId } },
        {
          $group: {
            _id: "$verdict",
            count: { $sum: 1 },
            totalPrice: { $sum: "$price" },
          },
        },
      ]),
    ]);

    let totalCalls = 0;
    let vaultedCount = 0;
    let unlockedCount = 0;
    let totalSaved = 0;

    for (const row of sessionStats) {
      totalCalls += row.count;
      if (row._id === "vaulted") {
        vaultedCount = row.count;
        totalSaved = Math.round(row.totalPrice);
      } else if (row._id === "unlocked") {
        unlockedCount = row.count;
      }
    }

    const publicGoals = goals.map(toPublicGoal);
    const activeGoal = publicGoals.find((g) => g.isActive) ?? publicGoals[0] ?? null;

    res.status(200).json({
      goals: publicGoals,
      activeGoal,
      stats: {
        totalSaved,
        totalCalls,
        vaultedCount,
        unlockedCount,
      },
      thresholds: STRICTNESS_THRESHOLDS,
    });
  } catch (err) {
    console.error("Get goals error:", err);
    res.status(500).json({ error: "Failed to load goals" });
  }
});

goalsRouter.post("/", async (req: Request, res: Response): Promise<void> => {
  const parsed = createGoalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  try {
    const userId = new Types.ObjectId(req.userId);
    const existingCount = await Goal.countDocuments({ userId });
    const shouldActivate =
      existingCount === 0 ? true : parsed.data.isActive ?? true;

    if (shouldActivate) {
      await Goal.updateMany({ userId }, { $set: { isActive: false } });
    }

    const goal = await Goal.create({
      userId,
      name: parsed.data.name,
      targetAmount: parsed.data.targetAmount,
      savedAmount: parsed.data.savedAmount ?? 0,
      isActive: shouldActivate,
    });

    res.status(201).json({ goal: toPublicGoal(goal) });
  } catch (err) {
    console.error("Create goal error:", err);
    res.status(500).json({ error: "Failed to create goal" });
  }
});

goalsRouter.post(
  "/dictate",
  rawGoalWavParser,
  async (req: Request, res: Response): Promise<void> => {
    if (!isSarvamConfigured()) {
      res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
      return;
    }

    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({
        error: "Request body must be a non-empty audio/wav buffer",
      });
      return;
    }

    const wavCheck = validateWavBuffer(req.body, {
      minSeconds: 1,
      maxSeconds: 30,
    });
    if (!wavCheck.ok) {
      res.status(400).json({ error: wavCheck.error });
      return;
    }

    const rawLang = req.headers["x-voice-language"];
    const normalizedLang =
      typeof rawLang === "string" && rawLang.trim().length > 0
        ? rawLang.trim() === "od-IN"
          ? "or-IN"
          : rawLang.trim()
        : "auto";
    const langParsed = dictateLangSchema.safeParse(normalizedLang);
    if (!langParsed.success) {
      res.status(400).json({
        error: `Unsupported dictation language: ${normalizedLang}`,
      });
      return;
    }
    const languageCode: SarvamAI.DictateLanguageCode = langParsed.data;

    try {
      const userDoc = await User.findById(req.userId).select("isGuest").lean();
      if (!userDoc) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const isGuest = Boolean(userDoc.isGuest);
      if (!isRateLimitExemptUser(req.userId)) {
        const dictateQuota = consumeQuota(
          "goal_dictate",
          String(req.userId),
          isGuest ? 40 : 50,
          isGuest ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000
        );
        if (!dictateQuota.allowed) {
          res.setHeader("Retry-After", String(dictateQuota.retryAfterSec));
          res.status(429).json({
            error: isGuest
              ? "Demo dictation limit reached (40/hour). Create a free account to continue."
              : "Daily dictation limit reached (50/24h). Please try again later.",
          });
          return;
        }
      }

      const result = await sarvam.dictate.transcribe({
        file: {
          data: req.body,
          filename: "goal-dictate.wav",
          contentType: "audio/wav",
          contentLength: req.body.length,
        },
        language_code: languageCode,
        output_rules:
          'Extract a savings goal from the speaker\'s casual Indian speech (remove filler words). Return ONLY valid JSON: {"name": string | null (concise savings goal title, max 80 chars), "targetAmount": integer | null (INR amount; convert lakh=100000, thousand/k=1000)}. Write null for any field not clearly stated.',
      });

      const cleanText = (result.text ?? result.transcript ?? "").trim();
      let suggestedGoal = parseGoalJson(result.output?.text);

      if (!suggestedGoal && cleanText.length > 0) {
        suggestedGoal = await extractGoalFallbackWithChat(cleanText);
      }

      if (!suggestedGoal) {
        res.status(200).json({
          cleanText,
          suggestedGoal: null,
          warning:
            cleanText.length === 0
              ? "No clear speech was detected. Try speaking closer to the mic."
              : "Could not detect both a goal name and a ₹ target amount. Say something like 'Save 50000 for a laptop' or fill the fields manually.",
        });
        return;
      }

      res.status(200).json({
        cleanText,
        suggestedGoal,
        ...(result.degraded
          ? { warning: `Dictation cleanup degraded (${result.degraded}); used fallback parsing.` }
          : {}),
      });
    } catch (err) {
      if (err instanceof SarvamAIError) {
        console.error("Sarvam Dictate API error:", err.statusCode);
        res.status(200).json({
          cleanText: "",
          suggestedGoal: null,
          warning:
            "Voice dictation service returned an error. Please try again or type your goal.",
        });
        return;
      }
      console.error("Goal dictate error:", err);
      res.status(200).json({
        cleanText: "",
        suggestedGoal: null,
        warning: "Could not process voice dictation right now. Please try again.",
      });
    }
  }
);

goalsRouter.patch("/strictness", async (req: Request, res: Response): Promise<void> => {
  const parsed = strictnessSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  try {
    const update: { strictnessLevel: number; defaultLang?: string } = {
      strictnessLevel: parsed.data.strictnessLevel,
    };
    if (parsed.data.defaultLang) {
      update.defaultLang = parsed.data.defaultLang;
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: update },
      { new: true }
    );
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.status(200).json({
      user: toPublicUser(user),
      threshold: STRICTNESS_THRESHOLDS[user.strictnessLevel] ?? MINDFUL_UNLOCK_THRESHOLD,
    });
  } catch (err) {
    console.error("Update strictness error:", err);
    res.status(500).json({ error: "Failed to update strictness" });
  }
});

goalsRouter.patch("/:id", async (req: Request, res: Response): Promise<void> => {
  const goalId = String(req.params.id ?? "");
  if (!Types.ObjectId.isValid(goalId)) {
    res.status(400).json({ error: "Invalid goal ID" });
    return;
  }

  const parsed = updateGoalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  try {
    const userId = new Types.ObjectId(req.userId);
    const existing = await Goal.findOne({ _id: goalId, userId });
    if (!existing) {
      res.status(404).json({ error: "Goal not found" });
      return;
    }

    if (parsed.data.isActive === true) {
      await Goal.updateMany(
        { userId, _id: { $ne: existing._id } },
        { $set: { isActive: false } }
      );
    }

    if (parsed.data.name !== undefined) {
      existing.name = parsed.data.name;
    }
    if (parsed.data.targetAmount !== undefined) {
      existing.targetAmount = parsed.data.targetAmount;
    }
    if (parsed.data.savedAmount !== undefined) {
      existing.savedAmount = parsed.data.savedAmount;
    }
    if (parsed.data.isActive !== undefined) {
      existing.isActive = parsed.data.isActive;
    }

    await existing.save();
    res.status(200).json({ goal: toPublicGoal(existing) });
  } catch (err) {
    console.error("Update goal error:", err);
    res.status(500).json({ error: "Failed to update goal" });
  }
});

goalsRouter.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  const goalId = String(req.params.id ?? "");
  if (!Types.ObjectId.isValid(goalId)) {
    res.status(400).json({ error: "Invalid goal ID" });
    return;
  }

  try {
    const userId = new Types.ObjectId(req.userId);
    const deleted = await Goal.findOneAndDelete({ _id: goalId, userId });
    if (!deleted) {
      res.status(404).json({ error: "Goal not found" });
      return;
    }

    if (deleted.isActive) {
      const nextGoal = await Goal.findOne({ userId }).sort({ updatedAt: -1 });
      if (nextGoal) {
        nextGoal.isActive = true;
        await nextGoal.save();
      }
    }

    res.status(200).json({ deleted: true });
  } catch (err) {
    console.error("Delete goal error:", err);
    res.status(500).json({ error: "Failed to delete goal" });
  }
});

sessionsRouter.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = new Types.ObjectId(req.userId);
    const now = new Date();
    const [recentSessions, vaultSessions] = await Promise.all([
      DebateSession.find({ userId })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      DebateSession.find({
        userId,
        verdict: "vaulted",
        vaultUntil: { $gt: now },
      })
        .sort({ vaultUntil: 1 })
        .limit(20)
        .lean(),
    ]);

    res.status(200).json({
      sessions: recentSessions.map(toPublicSession),
      vaultItems: vaultSessions.map(toPublicSession),
    });
  } catch (err) {
    console.error("Get sessions error:", err);
    res.status(500).json({ error: "Failed to load sessions" });
  }
});

