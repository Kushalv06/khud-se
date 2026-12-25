import { SarvamAIClient } from "sarvamai";

export const sarvam = new SarvamAIClient({
  apiSubscriptionKey: process.env.SARVAM_API_KEY,
});

export function isSarvamConfigured(): boolean {
  const key = process.env.SARVAM_API_KEY;
  return Boolean(key && key.trim().length > 0 && key !== "your_sarvam_api_key");
}

