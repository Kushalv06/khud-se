import crypto from "crypto";
import { Router, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { User, toPublicUser } from "../models/User";
import { Goal } from "../models/Goal";
import { getJwtSecret, requireAuth } from "../middleware/auth";
import { consumeQuota, createRateLimiter } from "../middleware/rateLimit";
import { isValidBulbulSpeaker } from "../lib/bulbulVoices";

export const authRouter = Router();

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const GLOBAL_GUEST_MAX_PER_DAY = 500;

const guestIpLimiter = createRateLimiter({
  bucketName: "auth_guest_ip",
  windowMs: HOUR_MS,
  max: 30,
  message:
    "Too many guest demo sessions created from this network. Please try again later or create a free account.",
});

const registerIpLimiter = createRateLimiter({
  bucketName: "auth_register_ip",
  windowMs: HOUR_MS,
  max: 30,
  message: "Too many accounts created from this network. Please try again later.",
});

const loginIpLimiter = createRateLimiter({
  bucketName: "auth_login_ip",
  windowMs: 15 * 60 * 1000,
  max: 50,
  message: "Too many login attempts. Please wait a few minutes and try again.",
});

// In-process coordination between guest voice eviction (voice.ts) and /upgrade
// so eviction never deletes a voice for a user transitioning to isGuest: false.
const upgradingGuestCounts = new Map<string, number>();
const evictingGuestVoices = new Map<string, Promise<void>>();

export function getProtectedGuestIds(): string[] {
  const ids = new Set<string>();
  for (const id of upgradingGuestCounts.keys()) {
    ids.add(id);
  }
  for (const id of evictingGuestVoices.keys()) {
    ids.add(id);
  }
  return Array.from(ids);
}

export function beginGuestVoiceEviction(userId: string): (() => void) | null {
  if (upgradingGuestCounts.has(userId) || evictingGuestVoices.has(userId)) {
    return null;
  }
  let release!: () => void;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  evictingGuestVoices.set(userId, done);
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    if (evictingGuestVoices.get(userId) === done) {
      evictingGuestVoices.delete(userId);
    }
    release();
  };
}

const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().toLowerCase().pipe(z.email("Valid email is required")),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const SUPPORTED_PREFERENCE_LANGS = [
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

const preferencesSchema = z
  .object({
    strictnessLevel: z.number().int().min(1).max(5).optional(),
    defaultLang: z.enum(SUPPORTED_PREFERENCE_LANGS).optional(),
    defaultSpeaker: z
      .string()
      .nullable()
      .refine((val) => val === null || isValidBulbulSpeaker(val), {
        message: "Unsupported Bulbul speaker ID",
      })
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide strictnessLevel, defaultLang, or defaultSpeaker",
  });

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Valid email is required")),
  password: z.string().min(1, "Password is required"),
});

function signAuthToken(userId: string, isGuest = false): string {
  return jwt.sign({ userId }, getJwtSecret(), {
    expiresIn: isGuest ? "2h" : "7d",
  });
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

authRouter.post("/register", registerIpLimiter, async (req: Request, res: Response): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);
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

  const { name, email, password } = parsed.data;

  try {
    const existing = await User.findOne({ email }).lean();
    if (existing) {
      res.status(409).json({ error: "Email is already registered" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email,
      passwordHash,
    });

    const token = signAuthToken(user._id.toString(), false);
    res.status(201).json({
      token,
      user: toPublicUser(user),
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      res.status(409).json({ error: "Email is already registered" });
      return;
    }
    console.error("Register error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

authRouter.post("/login", loginIpLimiter, async (req: Request, res: Response): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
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

  const { email, password } = parsed.data;

  try {
    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const token = signAuthToken(user._id.toString(), false);
    res.status(200).json({
      token,
      user: toPublicUser(user),
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

authRouter.post("/guest", guestIpLimiter, async (_req: Request, res: Response): Promise<void> => {
  const globalQuota = consumeQuota(
    "global_guest",
    "all",
    GLOBAL_GUEST_MAX_PER_DAY,
    DAY_MS
  );
  if (!globalQuota.allowed) {
    res.setHeader("Retry-After", String(globalQuota.retryAfterSec));
    res.status(429).json({
      error: "Guest demo capacity is full for today. Please create a free account to continue.",
    });
    return;
  }

  try {
    const hex = crypto.randomBytes(6).toString("hex");
    const randomSecret = crypto.randomBytes(24).toString("hex");
    const passwordHash = await bcrypt.hash(randomSecret, 10);

    const user = await User.create({
      name: "Guest Explorer",
      email: `guest-${hex}@khudse.local`,
      passwordHash,
      isGuest: true,
      defaultLang: "en-IN",
      strictnessLevel: 3,
    });

    await Goal.create({
      userId: user._id,
      name: "Laptop Upgrade",
      targetAmount: 50000,
      savedAmount: 4200,
      isActive: true,
    });

    const token = signAuthToken(user._id.toString(), true);
    res.status(201).json({
      token,
      user: toPublicUser(user),
    });
  } catch (err) {
    console.error("Guest demo creation error:", err);
    res.status(500).json({ error: "Failed to create guest demo session" });
  }
});

authRouter.post("/upgrade", registerIpLimiter, requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);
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

  const { name, email, password } = parsed.data;

  try {
    const currentUser = await User.findById(req.userId);
    if (!currentUser) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (!currentUser.isGuest) {
      res.status(400).json({ error: "Only guest accounts can be upgraded" });
      return;
    }

    const emailTaken = await User.findOne({
      email,
      _id: { $ne: currentUser._id },
    }).lean();
    if (emailTaken) {
      res.status(409).json({ error: "Email is already registered" });
      return;
    }

    const userIdStr = currentUser._id.toString();
    upgradingGuestCounts.set(
      userIdStr,
      (upgradingGuestCounts.get(userIdStr) ?? 0) + 1
    );
    try {
      const activeEviction = evictingGuestVoices.get(userIdStr);
      if (activeEviction) {
        await activeEviction;
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const upgraded = await User.findOneAndUpdate(
        { _id: currentUser._id, isGuest: true },
        {
          $set: {
            name,
            email,
            passwordHash,
            isGuest: false,
          },
        },
        { new: true }
      );

      if (!upgraded) {
        res.status(400).json({ error: "Only guest accounts can be upgraded" });
        return;
      }

      const token = signAuthToken(upgraded._id.toString(), false);
      res.status(200).json({
        token,
        user: toPublicUser(upgraded),
      });
    } finally {
      const remaining = (upgradingGuestCounts.get(userIdStr) ?? 1) - 1;
      if (remaining <= 0) {
        upgradingGuestCounts.delete(userIdStr);
      } else {
        upgradingGuestCounts.set(userIdStr, remaining);
      }
    }
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      res.status(409).json({ error: "Email is already registered" });
      return;
    }
    console.error("Upgrade guest account error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

authRouter.get("/me", requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.status(200).json({ user: toPublicUser(user) });
  } catch (err) {
    console.error("Get me error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

authRouter.patch(
  "/preferences",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = preferencesSchema.safeParse(req.body);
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
      const update: {
        strictnessLevel?: number;
        defaultLang?: string;
        defaultSpeaker?: string | null;
      } = {};
      if (parsed.data.strictnessLevel !== undefined) {
        update.strictnessLevel = parsed.data.strictnessLevel;
      }
      if (parsed.data.defaultLang !== undefined) {
        update.defaultLang = parsed.data.defaultLang;
      }
      if (parsed.data.defaultSpeaker !== undefined) {
        update.defaultSpeaker = parsed.data.defaultSpeaker;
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

      res.status(200).json({ user: toPublicUser(user) });
    } catch (err) {
      console.error("Update preferences error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

