import { Schema, model, type Document, type Types } from "mongoose";

export type DebateVerdict = "in_progress" | "unlocked" | "vaulted" | "abandoned";

export interface SessionTurn {
  role: "user" | "assistant";
  text: string;
  languageCode?: string;
  timestamp: Date;
}

export interface IDebateSession extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  goalId: Types.ObjectId | null;
  item: string;
  price: number;
  strictnessLevel: number;
  languageCode: string;
  voiceMode: "clone" | "bulbul";
  turns: SessionTurn[];
  convictionScore: number;
  excuseCategory: string;
  verdict: DebateVerdict;
  vaultUntil: Date | null;
  memorySummary: string;
  embedding?: number[];
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicDebateSession {
  id: string;
  goalId: string | null;
  item: string;
  price: number;
  strictnessLevel: number;
  languageCode: string;
  voiceMode: "clone" | "bulbul";
  turns: Array<{
    role: "user" | "assistant";
    text: string;
    languageCode?: string;
    timestamp: string;
  }>;
  convictionScore: number;
  excuseCategory: string;
  verdict: DebateVerdict;
  vaultUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

const sessionTurnSchema = new Schema<SessionTurn>(
  {
    role: {
      type: String,
      enum: ["user", "assistant"],
      required: true,
    },
    text: {
      type: String,
      required: true,
    },
    languageCode: {
      type: String,
      required: false,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const debateSessionSchema = new Schema<IDebateSession>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    goalId: {
      type: Schema.Types.ObjectId,
      ref: "Goal",
      default: null,
    },
    item: {
      type: String,
      required: true,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    strictnessLevel: {
      type: Number,
      min: 1,
      max: 5,
      required: true,
      default: 3,
    },
    languageCode: {
      type: String,
      default: "en-IN",
    },
    voiceMode: {
      type: String,
      enum: ["clone", "bulbul"],
      default: "bulbul",
    },
    turns: {
      type: [sessionTurnSchema],
      default: [],
    },
    convictionScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    excuseCategory: {
      type: String,
      default: "vague_excuse",
    },
    verdict: {
      type: String,
      enum: ["in_progress", "unlocked", "vaulted", "abandoned"],
      default: "in_progress",
      index: true,
    },
    vaultUntil: {
      type: Date,
      default: null,
    },
    memorySummary: {
      type: String,
      default: "",
    },
    embedding: {
      type: [Number],
      default: undefined,
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

debateSessionSchema.index({ userId: 1, createdAt: -1 });
debateSessionSchema.index({ userId: 1, verdict: 1, vaultUntil: 1 });

export function toPublicSession(session: {
  _id: Types.ObjectId;
  goalId: Types.ObjectId | null;
  item: string;
  price: number;
  strictnessLevel: number;
  languageCode: string;
  voiceMode: "clone" | "bulbul";
  turns: SessionTurn[];
  convictionScore: number;
  excuseCategory: string;
  verdict: DebateVerdict;
  vaultUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): PublicDebateSession {
  return {
    id: session._id.toString(),
    goalId: session.goalId ? session.goalId.toString() : null,
    item: session.item,
    price: session.price,
    strictnessLevel: session.strictnessLevel,
    languageCode: session.languageCode,
    voiceMode: session.voiceMode,
    turns: session.turns.map((turn) => ({
      role: turn.role,
      text: turn.text,
      ...(turn.languageCode ? { languageCode: turn.languageCode } : {}),
      timestamp:
        turn.timestamp instanceof Date
          ? turn.timestamp.toISOString()
          : new Date(turn.timestamp).toISOString(),
    })),
    convictionScore: session.convictionScore,
    excuseCategory: session.excuseCategory,
    verdict: session.verdict,
    vaultUntil: session.vaultUntil ? session.vaultUntil.toISOString() : null,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

export const DebateSession = model<IDebateSession>(
  "DebateSession",
  debateSessionSchema
);

