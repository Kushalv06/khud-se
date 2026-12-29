import { z } from "zod";
import { isSarvamConfigured } from "./sarvam";

const SARVAM_EMBEDDINGS_URL = "https://api.sarvam.ai/v2/embeddings";
const EMBEDDING_MODEL = "embeddinggemma-2";
const DOCUMENT_PREFIX = "title: none | text: ";
const QUERY_PREFIX = "task: search result | query: ";

export const MEMORY_SIMILARITY_THRESHOLD = 0.65;

const embeddingsResponseSchema = z.object({
  data: z
    .array(
      z.object({
        embedding: z.array(z.number().finite()).min(1),
      })
    )
    .min(1),
});

async function createEmbedding(prefixedInput: string): Promise<number[] | null> {
  if (!isSarvamConfigured()) {
    return null;
  }

  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    return null;
  }

  try {
    const response = await fetch(SARVAM_EMBEDDINGS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: EMBEDDING_MODEL,
        input: [prefixedInput],
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      console.error(
        `Sarvam embeddings failed (${response.status}):`,
        errorText.slice(0, 200)
      );
      return null;
    }

    const rawJson: unknown = await response.json();
    const parsed = embeddingsResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      console.error("Sarvam embeddings returned unexpected shape");
      return null;
    }

    return parsed.data.data[0].embedding;
  } catch (err) {
    console.error("Sarvam embeddings request error:", err);
    return null;
  }
}

export async function embedDocument(text: string): Promise<number[] | null> {
  const cleaned = text.trim();
  if (cleaned.length === 0) {
    return null;
  }
  return createEmbedding(`${DOCUMENT_PREFIX}${cleaned}`);
}

export async function embedQuery(text: string): Promise<number[] | null> {
  const cleaned = text.trim();
  if (cleaned.length === 0) {
    return null;
  }
  return createEmbedding(`${QUERY_PREFIX}${cleaned}`);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    const ai = a[i];
    const bi = b[i];
    dot += ai * bi;
    normA += ai * ai;
    normB += bi * bi;
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

