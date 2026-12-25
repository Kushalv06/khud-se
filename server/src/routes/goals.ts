import { Router, type Request, type Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { Goal, toPublicGoal } from "../models/Goal";
import { DebateSession, toPublicSession } from "../models/DebateSession";
import { User, toPublicUser } from "../models/User";
import { MINDFUL_UNLOCK_THRESHOLD, STRICTNESS_THRESHOLDS } from "../lib/prism";

export const goalsRouter = Router();
export const sessionsRouter = Router();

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
        totalSaved = row.totalPrice;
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

