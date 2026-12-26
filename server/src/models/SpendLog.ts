import { Schema, model, type Document, type Types } from "mongoose";

export const SPEND_CATEGORIES = [
  "food_dining",
  "shopping",
  "groceries",
  "transport",
  "entertainment",
  "bills_utilities",
  "health",
  "other",
] as const;

export type SpendCategory = (typeof SPEND_CATEGORIES)[number];

export interface ISpendLog extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  merchant: string;
  amount: number;
  category: SpendCategory;
  spendDate: Date;
  rawSummary: string;
  source: "document_ai";
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicSpendLog {
  id: string;
  merchant: string;
  amount: number;
  category: SpendCategory;
  spendDate: string;
  rawSummary: string;
  source: "document_ai";
  createdAt: string;
  updatedAt: string;
}

const spendLogSchema = new Schema<ISpendLog>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    merchant: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    category: {
      type: String,
      enum: SPEND_CATEGORIES,
      default: "other",
    },
    spendDate: {
      type: Date,
      default: Date.now,
    },
    rawSummary: {
      type: String,
      default: "",
      maxlength: 500,
    },
    source: {
      type: String,
      enum: ["document_ai"],
      default: "document_ai",
    },
  },
  {
    timestamps: true,
  }
);

spendLogSchema.index({ userId: 1, spendDate: -1 });
spendLogSchema.index({ userId: 1, createdAt: -1 });

export function toPublicSpendLog(doc: {
  _id: Types.ObjectId;
  merchant: string;
  amount: number;
  category: SpendCategory;
  spendDate: Date;
  rawSummary: string;
  source: "document_ai";
  createdAt: Date;
  updatedAt: Date;
}): PublicSpendLog {
  return {
    id: doc._id.toString(),
    merchant: doc.merchant,
    amount: doc.amount,
    category: doc.category,
    spendDate:
      doc.spendDate instanceof Date
        ? doc.spendDate.toISOString()
        : new Date(doc.spendDate).toISOString(),
    rawSummary: doc.rawSummary,
    source: doc.source,
    createdAt:
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : new Date(doc.createdAt).toISOString(),
    updatedAt:
      doc.updatedAt instanceof Date
        ? doc.updatedAt.toISOString()
        : new Date(doc.updatedAt).toISOString(),
  };
}

export const SpendLog = model<ISpendLog>("SpendLog", spendLogSchema);

