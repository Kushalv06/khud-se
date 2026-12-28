import { Schema, model, type Document, type Types } from "mongoose";

export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  voiceId: string | null;
  defaultSpeaker: string | null;
  voiceClonedAt: Date | null;
  isGuest: boolean;
  defaultLang: string;
  strictnessLevel: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  voiceId: string | null;
  defaultSpeaker: string | null;
  isGuest: boolean;
  defaultLang: string;
  strictnessLevel: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    voiceId: {
      type: String,
      default: null,
    },
    defaultSpeaker: {
      type: String,
      default: null,
    },
    voiceClonedAt: {
      type: Date,
      default: null,
    },
    isGuest: {
      type: Boolean,
      default: false,
      index: true,
    },
    defaultLang: {
      type: String,
      default: "en-IN",
    },
    strictnessLevel: {
      type: Number,
      min: 1,
      max: 5,
      default: 3,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        delete ret.passwordHash;
        return ret;
      },
    },
  }
);

export function toPublicUser(user: IUser): PublicUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    voiceId: user.voiceId,
    defaultSpeaker: user.defaultSpeaker ?? null,
    isGuest: Boolean(user.isGuest),
    defaultLang: user.defaultLang,
    strictnessLevel: user.strictnessLevel,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export const User = model<IUser>("User", userSchema);

