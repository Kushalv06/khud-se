export const API_BASE = (
  import.meta.env.VITE_API_URL ?? "http://localhost:4000"
).replace(/\/+$/, "");
export const WS_BASE = API_BASE.replace(/^http/i, "ws");
export const TOKEN_STORAGE_KEY = "khudse_token";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  voiceId: string | null;
  defaultSpeaker?: string | null;
  isGuest?: boolean;
  defaultLang: string;
  strictnessLevel: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface CloneVoiceResponse {
  voiceId: string;
  referenceText: string | null;
}

export interface SpeakResponse {
  audioBase64: string;
  mimeType: string;
}

export interface BulbulVoiceItem {
  id: string;
  name: string;
  gender: "female" | "male";
  languageCode: string;
  languageLabel: string;
  style: string;
  tagline: string;
}

export interface VoiceScriptResponse {
  script: string;
  languageCode: string;
  source: "llm" | "fallback";
}

export interface LatencyPercentiles {
  p50: number | null;
  p95: number | null;
}

export interface MetricsSummaryResponse {
  sampleSize: number;
  latencyMs: {
    totalTtfa: LatencyPercentiles;
    sttFinal: LatencyPercentiles;
    prism: LatencyPercentiles;
    llmTtft: LatencyPercentiles;
    ttsTtfb: LatencyPercentiles;
    bargeInCut: LatencyPercentiles;
  };
  reliability: {
    turnCompletionRatePct: number | null;
    memoryRecallRatePct: number | null;
    languagesObserved: string[];
  };
  product: {
    totalCalls: number;
    totalSavedInr: number;
    vaultedCalls: number;
    unlockedCalls: number;
    pauseRatePct: number | null;
    avgTurnsPerCall: number | null;
    receiptsScanned: number;
  };
  generatedAt: string;
}

export interface GoalItem {
  id: string;
  userId: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GoalStats {
  totalSaved: number;
  totalCalls: number;
  vaultedCount: number;
  unlockedCount: number;
}

export interface GoalsResponse {
  goals: GoalItem[];
  activeGoal: GoalItem | null;
  stats: GoalStats;
  thresholds: Record<string, number>;
}

export interface DebateSessionItem {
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
  verdict: "in_progress" | "unlocked" | "vaulted" | "abandoned";
  vaultUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionsResponse {
  sessions: DebateSessionItem[];
  vaultItems: DebateSessionItem[];
}

export interface DictateGoalResponse {
  cleanText: string;
  suggestedGoal: {
    name: string;
    targetAmount: number;
  } | null;
  warning?: string;
}

export type SpendCategory =
  | "food_dining"
  | "shopping"
  | "groceries"
  | "transport"
  | "entertainment"
  | "bills_utilities"
  | "health"
  | "other";

export interface ReceiptItem {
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

export interface ReceiptsResponse {
  receipts: ReceiptItem[];
  last7DaysTotal: number;
  last7DaysCount: number;
  byCategory: Partial<Record<SpendCategory, number>>;
}

export interface ScanReceiptResponse {
  receipt: ReceiptItem;
  extractedTextPreview: string;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parseError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      error?: string;
      details?: Array<{ field?: string; message?: string }>;
    };
    if (data.details && data.details.length > 0) {
      const detailText = data.details
        .map((d) => (d.field ? `${d.field}: ${d.message}` : d.message))
        .filter(Boolean)
        .join(" | ");
      return data.error ? `${data.error} (${detailText})` : detailText;
    }
    if (data.error) {
      return data.error;
    }
  } catch {
    // Non-JSON response fallback below.
  }
  return `Request failed with status ${response.status}`;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    throw new ApiError(await parseError(response), response.status);
  }

  return (await response.json()) as T;
}

export function registerUser(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function upgradeGuestAccount(
  token: string,
  payload: {
    name: string;
    email: string;
    password: string;
  }
): Promise<AuthResponse> {
  return requestJson<AuthResponse>(
    "/api/auth/upgrade",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function loginUser(payload: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function loginAsGuest(): Promise<AuthResponse> {
  return requestJson<AuthResponse>("/api/auth/guest", {
    method: "POST",
  });
}

export function fetchMe(token: string): Promise<{ user: UserProfile }> {
  return requestJson<{ user: UserProfile }>(
    "/api/auth/me",
    { method: "GET" },
    token
  );
}

export function updatePreferences(
  token: string,
  payload: {
    strictnessLevel?: number;
    defaultLang?: string;
    defaultSpeaker?: string | null;
  }
): Promise<{ user: UserProfile }> {
  return requestJson<{ user: UserProfile }>(
    "/api/auth/preferences",
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function fetchVoiceCatalog(): Promise<{ voices: BulbulVoiceItem[] }> {
  return requestJson<{ voices: BulbulVoiceItem[] }>("/api/voice/catalog", {
    method: "GET",
  });
}

export function previewBulbulVoice(
  token: string,
  payload: { speaker: string; languageCode?: string; text?: string }
): Promise<SpeakResponse> {
  return requestJson<SpeakResponse>(
    "/api/voice/preview-bulbul",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function fetchVoiceScript(
  token: string,
  lang: string,
  exclude?: string
): Promise<VoiceScriptResponse> {
  const qs = new URLSearchParams({ lang });
  if (exclude && exclude.trim().length > 0) {
    qs.set("exclude", exclude.trim().slice(0, 380));
  }
  return requestJson<VoiceScriptResponse>(
    `/api/voice/script?${qs.toString()}`,
    { method: "GET" },
    token
  );
}

export function fetchMetricsSummary(): Promise<MetricsSummaryResponse> {
  return requestJson<MetricsSummaryResponse>("/api/metrics/summary", {
    method: "GET",
  });
}

export async function cloneVoice(
  token: string,
  wavBlob: Blob,
  language: string = "en-IN"
): Promise<CloneVoiceResponse> {
  const response = await fetch(`${API_BASE}/api/voice/clone`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "audio/wav",
      "x-voice-consent": "true",
      "x-voice-language": language,
    },
    body: wavBlob,
  });

  if (!response.ok) {
    throw new ApiError(await parseError(response), response.status);
  }

  return (await response.json()) as CloneVoiceResponse;
}

export function speakInVoice(
  token: string,
  payload: { text: string; languageCode: string }
): Promise<SpeakResponse> {
  return requestJson<SpeakResponse>(
    "/api/voice/speak",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function deleteClonedVoice(token: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(
    "/api/voice",
    { method: "DELETE" },
    token
  );
}

export function fetchGoals(token: string): Promise<GoalsResponse> {
  return requestJson<GoalsResponse>("/api/goals", { method: "GET" }, token);
}

export function createGoal(
  token: string,
  payload: { name: string; targetAmount: number; isActive?: boolean }
): Promise<{ goal: GoalItem }> {
  return requestJson<{ goal: GoalItem }>(
    "/api/goals",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function updateGoal(
  token: string,
  id: string,
  payload: {
    name?: string;
    targetAmount?: number;
    savedAmount?: number;
    isActive?: boolean;
  }
): Promise<{ goal: GoalItem }> {
  return requestJson<{ goal: GoalItem }>(
    `/api/goals/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function deleteGoal(
  token: string,
  id: string
): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(
    `/api/goals/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    token
  );
}

export function fetchSessions(token: string): Promise<SessionsResponse> {
  return requestJson<SessionsResponse>("/api/sessions", { method: "GET" }, token);
}

export async function dictateGoal(
  token: string,
  wavBlob: Blob,
  language?: string
): Promise<DictateGoalResponse> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "audio/wav",
  };
  if (language && language.trim().length > 0) {
    headers["x-voice-language"] = language.trim();
  }

  const response = await fetch(`${API_BASE}/api/goals/dictate`, {
    method: "POST",
    headers,
    body: wavBlob,
  });

  if (!response.ok) {
    throw new ApiError(await parseError(response), response.status);
  }

  return (await response.json()) as DictateGoalResponse;
}

export function fetchReceipts(token: string): Promise<ReceiptsResponse> {
  return requestJson<ReceiptsResponse>("/api/receipts", { method: "GET" }, token);
}

export async function scanReceipt(
  token: string,
  file: File
): Promise<ScanReceiptResponse> {
  const response = await fetch(`${API_BASE}/api/receipts/scan`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": file.type || "application/octet-stream",
      "x-file-name": encodeURIComponent(file.name),
    },
    body: file,
  });

  if (!response.ok) {
    throw new ApiError(await parseError(response), response.status);
  }

  return (await response.json()) as ScanReceiptResponse;
}

export function deleteReceipt(
  token: string,
  id: string
): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(
    `/api/receipts/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    token
  );
}
