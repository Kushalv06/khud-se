import { Schema, model, type Document, type Types } from "mongoose";

export interface ITurnMetric extends Document {
  _id: Types.ObjectId;
  sessionId: Types.ObjectId;
  userId: Types.ObjectId;
  turnNumber: number;
  voiceMode: "clone" | "bulbul";
  languageCode: string;
  sttMs: number | null;
  prismMs: number | null;
  llmTtftMs: number | null;
  ttsTtfbMs: number | null;
  totalTtfaMs: number | null;
  bargeInCutMs: number | null;
  memoryRecalled: boolean;
  succeeded: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const turnMetricSchema = new Schema<ITurnMetric>(
  {
    sessionId: {
      type: Schema.Types.ObjectId,
      ref: "DebateSession",
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    turnNumber: {
      type: Number,
      required: true,
      min: 0,
    },
    voiceMode: {
      type: String,
      enum: ["clone", "bulbul"],
      required: true,
    },
    languageCode: {
      type: String,
      required: true,
      default: "en-IN",
    },
    sttMs: {
      type: Number,
      default: null,
    },
    prismMs: {
      type: Number,
      default: null,
    },
    llmTtftMs: {
      type: Number,
      default: null,
    },
    ttsTtfbMs: {
      type: Number,
      default: null,
    },
    totalTtfaMs: {
      type: Number,
      default: null,
    },
    bargeInCutMs: {
      type: Number,
      default: null,
    },
    memoryRecalled: {
      type: Boolean,
      default: false,
    },
    succeeded: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

turnMetricSchema.index({ createdAt: -1 });

export const TurnMetric = model<ITurnMetric>("TurnMetric", turnMetricSchema);

