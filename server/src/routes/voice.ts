import express, { Router, type Request, type Response } from "express";
import { SarvamAIError, type SarvamAI } from "sarvamai";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { consumeQuota, isRateLimitExemptUser } from "../middleware/rateLimit";
import { User } from "../models/User";
import {
  beginGuestVoiceEviction,
  getProtectedGuestIds,
} from "./auth";
import { isSarvamConfigured, sarvam } from "../lib/sarvam";
import { validateWavBuffer } from "../lib/wav";
import {
  BULBUL_VOICE_CATALOG,
  isValidBulbulSpeaker,
  normalizeBulbulLanguage,
} from "../lib/bulbulVoices";
import { stripEmDashes } from "../ws/shared";

export const voiceRouter = Router();

const MAX_GUEST_CLONED_VOICES = 15;
const HOUR_MS = 60 * 60 * 1000;

let guestEvictionQueue: Promise<void> = Promise.resolve();

function withGuestEvictionLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = guestEvictionQueue.then(fn, fn);
  guestEvictionQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

const SUPPORTED_LANGUAGES = [
  "as-IN",
  "bn-IN",
  "en-IN",
  "gu-IN",
  "hi-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "od-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
] as const;

type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const languageSchema = z.enum(SUPPORTED_LANGUAGES);

const speakSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Text is required")
    .max(1000, "Text must be 1000 characters or fewer"),
  languageCode: languageSchema.optional(),
});

const previewBulbulSchema = z.object({
  speaker: z
    .string()
    .trim()
    .refine((val) => isValidBulbulSpeaker(val), {
      message: "Unsupported Bulbul speaker ID",
    }),
  languageCode: z.string().trim().min(2).max(10).optional(),
  text: z.string().trim().min(1).max(300).optional(),
});

const scriptQuerySchema = z.object({
  lang: z
    .string()
    .trim()
    .transform((v) => (v === "or-IN" ? "od-IN" : v))
    .pipe(languageSchema)
    .optional(),
  exclude: z.string().max(400).optional(),
});

const PREVIEW_SAMPLE_BY_LANG: Record<SarvamAI.TextToSpeechLanguage, string> = {
  "en-IN":
    "Hey, quick pause before you tap Buy Now. Do you really need this today, or can it wait till tomorrow?",
  "hi-IN":
    "अरे, बाय नाउ दबाने से पहले एक छोटा सा पॉज़ लो। क्या ये सच में आज ज़रूरी है, या कल तक रुक सकते हैं?",
  "kn-IN":
    "ಒಂದು ಕ್ಷಣ ನಿಲ್ಲು. ಬೈ ನೌ ಒತ್ತೋ ಮೊದಲು ಯೋಚಿಸು, ಇದು ನಿಜವಾಗ್ಲೂ ಇವತ್ತೇ ಬೇಕಾ?",
  "ta-IN":
    "ஒரு நிமிஷம் நிறுத்து. இதை வாங்கறதுக்கு முன்னாடி யோசி, இது உண்மையிலேயே இன்னைக்கு தேவையா?",
  "te-IN":
    "ఒక్క నిమిషం ఆగు. బై నౌ నొక్కే ముందు ఆలోచించు, ఇది నిజంగా ఈరోజే అవసరమా?",
  "bn-IN":
    "একটু থামো, বাই নাউ চাপার আগে ভাবো। এটা কি সত্যিই আজ দরকার, নাকি কাল অবধি অপেক্ষা করা যায়?",
  "mr-IN":
    "एक क्षण थांब. बाय नाऊ दाबायच्या आधी विचार कर, हे खरंच आज गरजेचं आहे का?",
  "gu-IN":
    "એક મિનિટ થોભો. બાય નાઉ દબાવતા પહેલા વિચારો, શું આ ખરેખર આજે જરૂરી છે?",
  "ml-IN":
    "ഒരു നിമിഷം നിർത്തൂ. ബൈ നൗ അമർത്തുന്നതിന് മുൻപ് ചിന്തിക്കൂ, ഇത് ഇന്ന് ശരിക്കും ആവശ്യമുണ്ടോ?",
  "pa-IN":
    "ਇੱਕ ਮਿੰਟ ਰੁਕੋ। ਬਾਏ ਨਾਊ ਦਬਾਉਣ ਤੋਂ ਪਹਿਲਾਂ ਸੋਚੋ, ਕੀ ਇਹ ਸੱਚਮੁੱਚ ਅੱਜ ਜ਼ਰੂਰੀ ਹੈ?",
  "od-IN":
    "ଟିକିଏ ଅଟକ। ବାଇ ନାଉ ଦବାଇବା ଆଗରୁ ଭାବ, ଏହା ସତରେ ଆଜି ଦରକାର କି?",
};

const LANGUAGE_SCRIPT_NAME: Record<SupportedLanguage, string> = {
  "as-IN": "Assamese (Assamese script)",
  "bn-IN": "Bengali (Bengali script)",
  "en-IN": "English (India)",
  "gu-IN": "Gujarati (Gujarati script)",
  "hi-IN": "Hindi (Devanagari script)",
  "kn-IN": "Kannada (Kannada script)",
  "ml-IN": "Malayalam (Malayalam script)",
  "mr-IN": "Marathi (Devanagari script)",
  "od-IN": "Odia (Odia script)",
  "pa-IN": "Punjabi (Gurmukhi script)",
  "ta-IN": "Tamil (Tamil script)",
  "te-IN": "Telugu (Telugu script)",
};

const FALLBACK_CLONE_SCRIPTS: Partial<Record<SupportedLanguage, string[]>> = {
  "en-IN": [
    "Hey, take a slow breath and listen to yourself for a second. Do you actually need this right now, or is it just a late-night urge you will forget by tomorrow morning?",
    "Hold on, pause before hitting checkout. Think about the goal you promised yourself last week. Will this order make you genuinely proud, or just give you ten minutes of hype?",
    "Quick reality check, friend. We both know how good a flash sale looks when you are tired. What happens if we sleep on this tonight and decide calmly tomorrow?",
    "Wait a minute, let us be honest with each other. If you pay full price for this today, will you still love using it a month from now, or will it sit on a shelf?",
  ],
  "hi-IN": [
    "रुको एक मिनट, और बस खुद की बात ध्यान से सुनो। क्या तुम्हें सच में ये चीज़ आज ही चाहिए, या फिर बस थकान में मन कर रहा है? कल सुबह आराम से सोचकर तय करना।",
    "अरे दोस्त, चेकआउट दबाने से पहले थोड़ा सा पॉज़ लो। याद है ना तुमने अपने गोल के लिए कितने पैसे बचाए थे? क्या ये ऑर्डर वाकई उतना ज़रूरी है कि उसे पीछे छोड़ दे?",
    "सुनो, सच बताना अपने आप से। डिस्काउंट देखकर जोश तो आ जाता है, लेकिन क्या अगले महीने भी तुम्हें ये उतना ही काम आएगा? अगर हाँ तो ठीक, वरना आज रहने देते हैं।",
    "बस एक छोटी सी सांस लो और सोचो। अभी खरीदकर दस मिनट की खुशी मिलेगी, या फिर इसे छोड़कर अपने असली सपने के एक कदम और करीब जाना ज़्यादा अच्छा लगेगा?",
  ],
  "kn-IN": [
    "ಒಂದು ನಿಮಿಷ ನಿಲ್ಲು, ನಿನ್ನ ಮನಸ್ಸಿನ ಮಾತನ್ನು ಸ್ವಲ್ಪ ಕೇಳು. ಈ ವಸ್ತು ನಿನಗೆ ನಿಜವಾಗ್ಲೂ ಇವತ್ತೇ ಬೇಕಾ, ಅಥವಾ ಸುಮ್ಮನೆ ಆಸೆಯಾಗುತ್ತಿದೆಯಾ? ನಾಳೆ ಬೆಳಗ್ಗೆ ಶಾಂತವಾಗಿ ಯೋಚಿಸಿ ನಿರ್ಧರಿಸೋಣ.",
    "ಚೆಕೌಟ್ ಒತ್ತೋ ಮೊದಲು ಒಂದು ಕ್ಷಣ ಯೋಚಿಸು. ನೀನು ನಿನ್ನ ಗುರಿಗಾಗಿ ಕಷ್ಟಪಟ್ಟು ಹಣ ಉಳಿಸಿದ್ದೀಯಾ. ಈ ಖರೀದಿ ನಿಜವಾಗ್ಲೂ ಅಷ್ಟು ಮುಖ್ಯನಾ, ಅಥವಾ ಸ್ವಲ್ಪ ದಿನ ಕಾಯಬಹುದಾ?",
    "ನಿಜ ಹೇಳು, ಈ ಡಿಸ್ಕೌಂಟ್ ನೋಡಿ ಅವಸರ ಪಡುತ್ತಿದ್ದೀಯಾ? ಒಂದು ತಿಂಗಳ ನಂತರವೂ ಇದನ್ನು ಖುಷಿಯಿಂದ ಬಳಸುತ್ತೀಯಾ, ಅಥವಾ ಹಾಗೇ ಮೂಲೆಯಲ್ಲಿ ಇಡುತ್ತೀಯಾ ಅಂತ ಒಮ್ಮೆ ಯೋಚಿಸು.",
    "ಸ್ವಲ್ಪ ಉಸಿರು ತೆಗೆದುಕೋ. ಇವತ್ತು ಈ ಹಣ ಉಳಿಸಿದರೆ, ನಿನ್ನ ದೊಡ್ಡ ಕನಸಿಗೆ ಇನ್ನಷ್ಟು ಹತ್ತಿರ ಆಗ್ತೀಯಾ. ಇವತ್ತು ಬೇಕಿದ್ರೆ ಬಿಟ್ಟುಬಿಡು, ನಾಳೆ ಮತ್ತೆ ನೋಡೋಣ.",
  ],
  "ta-IN": [
    "ஒரு நிமிஷம் நிறுத்தி உன் மனசு சொல்றதை கேளு. இந்த பொருள் உண்மையிலேயே உனக்கு இன்னைக்கே தேவையா, இல்லை சும்மா ஆசை மட்டும் தானா? நாளைக்கு காலையில பொறுமையா முடிவு பண்ணலாம்.",
    "செக்கவுட் பட்டனை அழுத்தறதுக்கு முன்னாடி கொஞ்சம் யோசி. உன் இலக்குக்காக நீ எவ்வளவு கஷ்டப்பட்டு சேமிச்சிருக்கே. இந்த செலவு அதை விட முக்கியமானதா என்ன?",
    "உண்மையைச் சொல்லு, தள்ளுபடி பார்த்து அவசரப்படறியா? ஒரு மாசம் கழிச்சும் இதை சந்தோஷமா பயன்படுத்துவியா, இல்லை அப்படியே ஓரமா வச்சிடுவியா? கொஞ்சம் யோசிச்சுப் பாரு.",
    "ஒரு ஆழமான மூச்சு எடுத்துக்கோ. இன்னைக்கு இதைத் தவிர்த்தா, உன் பெரிய கனவுக்கு இன்னும் ஒரு படி கிட்டப் போவே. அவசரம் வேண்டாம், நாளைக்கு மறுபடியும் பார்க்கலாம்.",
  ],
  "te-IN": [
    "ఒక్క నిమిషం ఆగి నీ మనసు మాటను జాగ్రత్తగా విను. ఈ వస్తువు నీకు నిజంగా ఈరోజే అవసరమా, లేక కేవలం ఆశ మాత్రమేనా? రేపు ఉదయం ప్రశాంతంగా ఆలోచించి నిర్ణయం తీసుకుందాం.",
    "చెక్అవుట్ నొక్కే ముందు ఒక్కసారి ఆలోచించు. నీ లక్ష్యం కోసం నువ్వు ఎంతో కష్టపడి డబ్బు దాచావు. ఈ ఖర్చు నిజంగా అంత ముఖ్యమా, లేక కొన్నాళ్లు ఆగవచ్చా?",
    "నిజం చెప్పు, డిస్కౌంట్ చూసి తొందరపడుతున్నావా? ఒక నెల తర్వాత కూడా దీన్ని ఇష్టంగా వాడుతావా, లేక పక్కన పడేస్తావా? ఒక్క క్షణం ఆలోచించు.",
    "కాస్త ఊపిరి పీల్చుకో. ఈరోజు ఈ డబ్బు ఆదా చేస్తే, నీ పెద్ద కలకు ఇంకొంచెం దగ్గరవుతావు. తొందర లేదు, రేపు మళ్లీ చూద్దాం.",
  ],
};

const DEFAULT_FALLBACK_SCRIPTS: string[] = [
  "Hey, take a calm breath and listen to yourself for a moment. Do you truly need this today, or can it wait until tomorrow morning when your head is clear?",
  "Pause before you tap checkout. Remember the savings goal you care about. Will this buy make you genuinely happy next month, or is it just a passing urge?",
  "Let us be completely honest right now. Sales feel urgent in the moment, right? Take a quick pause and decide calmly if this is really worth your money.",
  "Just one quiet moment before spending. If we skip this today, you stay closer to what actually matters most to you. What do you honestly think?",
];

const chatScriptResponseSchema = z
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

function pickFallbackScript(lang: SupportedLanguage, exclude?: string): string {
  const pool = FALLBACK_CLONE_SCRIPTS[lang] ?? DEFAULT_FALLBACK_SCRIPTS;
  const trimmedExclude = exclude?.trim();
  if (trimmedExclude) {
    const filtered = pool.filter((item) => item.trim() !== trimmedExclude);
    if (filtered.length > 0) {
      return filtered[Math.floor(Math.random() * filtered.length)];
    }
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

function cleanGeneratedScript(raw: string): string {
  return stripEmDashes(raw)
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/[*_#>`~[\]]+/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

const rawWavParser = express.raw({
  type: "audio/wav",
  limit: "12mb",
});

function extractSarvamErrorMessage(err: SarvamAIError, fallback: string): string {
  const body = err.body;
  if (typeof body === "string" && body.trim().length > 0) {
    return body;
  }
  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    if (Array.isArray(record.failure_reasons) && record.failure_reasons.length > 0) {
      return record.failure_reasons.map(String).join("; ");
    }
    if (typeof record.message === "string" && record.message.trim().length > 0) {
      return record.message;
    }
    if (typeof record.detail === "string" && record.detail.trim().length > 0) {
      return record.detail;
    }
    if (typeof record.error === "string" && record.error.trim().length > 0) {
      return record.error;
    }
    if (typeof record.error === "object" && record.error !== null) {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === "string" && nested.message.trim().length > 0) {
        return nested.message;
      }
    }
  }
  return err.message || fallback;
}

function sendSarvamError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof SarvamAIError) {
    const status = err.statusCode;
    const mappedStatus =
      status && [400, 401, 403, 404, 422, 429].includes(status) ? status : 502;
    res.status(mappedStatus).json({
      error: extractSarvamErrorMessage(err, fallback),
    });
    return;
  }

  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

async function deleteSarvamVoiceIgnoringNotFound(voiceId: string): Promise<void> {
  try {
    await sarvam.voiceCloning.deleteVoice(voiceId);
  } catch (err) {
    if (err instanceof SarvamAIError && err.statusCode === 404) {
      return;
    }
    throw err;
  }
}

// Public voice catalog (no auth required so landing/settings UI can preview list).
voiceRouter.get("/catalog", (_req: Request, res: Response): void => {
  res.status(200).json({ voices: BULBUL_VOICE_CATALOG });
});

voiceRouter.use(requireAuth);

voiceRouter.post(
  "/preview-bulbul",
  async (req: Request, res: Response): Promise<void> => {
    if (!isSarvamConfigured()) {
      res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
      return;
    }

    const parsed = previewBulbulSchema.safeParse(req.body);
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

    const userId = String(req.userId ?? "");
    if (!isRateLimitExemptUser(userId)) {
      const previewQuota = consumeQuota("voice_preview_bulbul", userId, 40, HOUR_MS);
      if (!previewQuota.allowed) {
        res.setHeader("Retry-After", String(previewQuota.retryAfterSec));
        res.status(429).json({
          error: "Voice preview limit reached (40/hour). Please try again later.",
        });
        return;
      }
    }

    const speaker = parsed.data.speaker as SarvamAI.TextToSpeechSpeaker;
    const languageCode = normalizeBulbulLanguage(parsed.data.languageCode);
    const sampleText =
      parsed.data.text && parsed.data.text.length > 0
        ? parsed.data.text
        : PREVIEW_SAMPLE_BY_LANG[languageCode];

    try {
      const response = await sarvam.textToSpeech.convert({
        model: "bulbul:v4-flash",
        speaker,
        language_code: languageCode,
        text: sampleText,
        pace: 1.0,
        enable_preprocessing: true,
      });

      const audioBase64 = response.audios?.[0];
      if (!audioBase64) {
        res.status(502).json({ error: "Voice preview returned empty audio" });
        return;
      }

      res.status(200).json({
        audioBase64,
        mimeType: "audio/wav",
      });
    } catch (err) {
      sendSarvamError(res, err, "Failed to generate voice preview");
    }
  }
);

voiceRouter.get("/script", async (req: Request, res: Response): Promise<void> => {
  const parsed = scriptQuerySchema.safeParse({
    lang: typeof req.query.lang === "string" ? req.query.lang : undefined,
    exclude: typeof req.query.exclude === "string" ? req.query.exclude : undefined,
  });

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

  const lang: SupportedLanguage = parsed.data.lang ?? "en-IN";
  const exclude = parsed.data.exclude;

  const userId = String(req.userId ?? "");
  if (!isRateLimitExemptUser(userId)) {
    const scriptQuota = consumeQuota("voice_script", userId, 40, HOUR_MS);
    if (!scriptQuota.allowed) {
      res.setHeader("Retry-After", String(scriptQuota.retryAfterSec));
      res.status(429).json({
        error: "Script refresh limit reached (40/hour). Please try again later.",
      });
      return;
    }
  }

  if (!isSarvamConfigured()) {
    res.status(200).json({
      script: pickFallbackScript(lang, exclude),
      languageCode: lang,
      source: "fallback",
    });
    return;
  }

  const apiKey = process.env.SARVAM_API_KEY as string;
  const langLabel = LANGUAGE_SCRIPT_NAME[lang];

  try {
    const response = await fetch("https://api.sarvam.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: "sarvam-105b-conversations",
        temperature: 0.95,
        max_tokens: 110,
        messages: [
          {
            role: "system",
            content: `Write ONE fresh, natural, 25-35 word spoken script (about 10-12 seconds read aloud) in everyday spoken ${langLabel} designed specifically for high-quality voice cloning. Include one short question, one natural pause, and warm emphasis. Output plain text only: no quotes, no markdown, no emojis, no em dashes, no preamble.`,
          },
          {
            role: "user",
            content: exclude?.trim()
              ? `Generate a brand-new script different from: ${exclude.trim().slice(0, 200)}`
              : "Generate one expressive, natural voice-cloning script about pausing to think before making an impulse purchase.",
          },
        ],
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (!response.ok) {
      res.status(200).json({
        script: pickFallbackScript(lang, exclude),
        languageCode: lang,
        source: "fallback",
      });
      return;
    }

    const rawJson: unknown = await response.json();
    const llmParsed = chatScriptResponseSchema.safeParse(rawJson);
    const content = llmParsed.success
      ? llmParsed.data.choices?.[0]?.message?.content
      : undefined;

    if (content) {
      const cleaned = cleanGeneratedScript(content);
      const wordCount = cleaned.length > 0 ? cleaned.split(/\s+/).length : 0;
      if (wordCount >= 12 && wordCount <= 60) {
        res.status(200).json({
          script: cleaned,
          languageCode: lang,
          source: "llm",
        });
        return;
      }
    }
  } catch {
    // Fall through to curated fallback pool so the UI never breaks.
  }

  res.status(200).json({
    script: pickFallbackScript(lang, exclude),
    languageCode: lang,
    source: "fallback",
  });
});

voiceRouter.post(
  "/clone",
  rawWavParser,
  async (req: Request, res: Response): Promise<void> => {
    if (!isSarvamConfigured()) {
      res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
      return;
    }

    const consentHeader = req.headers["x-voice-consent"];
    if (consentHeader !== "true") {
      res.status(400).json({
        error: "Voice cloning consent header (x-voice-consent: true) is required",
      });
      return;
    }

    const rawLanguage = req.headers["x-voice-language"];
    const languageTrimmed =
      typeof rawLanguage === "string" && rawLanguage.trim().length > 0
        ? rawLanguage.trim()
        : "en-IN";
    const languageCandidate =
      languageTrimmed === "or-IN" ? "od-IN" : languageTrimmed;
    const languageParsed = languageSchema.safeParse(languageCandidate);
    if (!languageParsed.success) {
      res.status(400).json({
        error: `Unsupported language: ${languageTrimmed}`,
      });
      return;
    }
    const language: SupportedLanguage = languageParsed.data;

    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({
        error: "Request body must be a non-empty audio/wav buffer",
      });
      return;
    }

    const wavCheck = validateWavBuffer(req.body);
    if (!wavCheck.ok) {
      res.status(400).json({ error: wavCheck.error });
      return;
    }

    try {
      const user = await User.findById(req.userId);
      if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      if (!isRateLimitExemptUser(user._id.toString())) {
        const cloneQuota = consumeQuota(
          "voice_clone",
          user._id.toString(),
          user.isGuest ? 10 : 20,
          HOUR_MS
        );
        if (!cloneQuota.allowed) {
          res.setHeader("Retry-After", String(cloneQuota.retryAfterSec));
          res.status(429).json({
            error: user.isGuest
              ? "Demo voice clone limit reached (10/hour). Create a free account to continue."
              : "Hourly voice clone limit reached (20/hour). Please try again later.",
          });
          return;
        }
      }

      const previousVoiceId = user.voiceId;
      const audioBuffer = req.body;

      const createAndSaveVoice = async () => {
        // Create the new voice before deleting the old one so a failed upload
        // never destroys the user's existing working voice.
        const created = await sarvam.voiceCloning.createVoice({
          file: {
            data: audioBuffer,
            filename: `voice-${user._id.toString()}.wav`,
            contentType: "audio/wav",
            contentLength: audioBuffer.length,
          },
          name: `khudse-${user._id.toString()}`,
          language,
        });

        const voiceId = created.data.voice_id;
        const referenceText = created.data.reference_text ?? null;

        user.voiceId = voiceId;
        user.voiceClonedAt = new Date();
        await user.save();

        return { voiceId, referenceText };
      };

      let voiceId: string;
      let referenceText: string | null;

      // Rolling quota protection: serialize guest slot eviction + creation so
      // concurrent guest clones cannot exceed MAX_GUEST_CLONED_VOICES.
      if (user.isGuest && !previousVoiceId) {
        const result = await withGuestEvictionLock(async () => {
          let guestVoiceCount = await User.countDocuments({
            isGuest: true,
            voiceId: { $ne: null },
          });
          const failedEvictIds: string[] = [];

          while (guestVoiceCount >= MAX_GUEST_CLONED_VOICES) {
            const skipIds = Array.from(
              new Set([...failedEvictIds, ...getProtectedGuestIds()])
            );
            const oldest = await User.findOne({
              isGuest: true,
              voiceId: { $ne: null },
              ...(skipIds.length > 0 ? { _id: { $nin: skipIds } } : {}),
            }).sort({ voiceClonedAt: 1, updatedAt: 1 });
            if (!oldest || !oldest.voiceId) {
              break;
            }
            const oldestId = oldest._id.toString();
            const releaseEviction = beginGuestVoiceEviction(oldestId);
            if (!releaseEviction) {
              failedEvictIds.push(oldestId);
              continue;
            }
            try {
              const claimed = await User.findOne({
                _id: oldest._id,
                isGuest: true,
                voiceId: oldest.voiceId,
              })
                .select("voiceId")
                .lean();
              if (!claimed || !claimed.voiceId) {
                failedEvictIds.push(oldestId);
                continue;
              }
              // Swallows 404; throws on real deletion failures so we never orphan a slot.
              await deleteSarvamVoiceIgnoringNotFound(claimed.voiceId);
              const cleared = await User.findOneAndUpdate(
                {
                  _id: oldest._id,
                  isGuest: true,
                  voiceId: claimed.voiceId,
                },
                {
                  $set: {
                    voiceId: null,
                    voiceClonedAt: null,
                  },
                }
              );
              if (cleared) {
                guestVoiceCount -= 1;
              } else {
                failedEvictIds.push(oldestId);
              }
            } catch (evictErr) {
              console.error("Failed to evict oldest guest voice:", evictErr);
              failedEvictIds.push(oldestId);
            } finally {
              releaseEviction();
            }
          }

          if (guestVoiceCount >= MAX_GUEST_CLONED_VOICES) {
            return null;
          }

          return createAndSaveVoice();
        });

        if (!result) {
          res.status(503).json({
            error:
              "Guest voice slots are busy right now. Please try again in a moment.",
          });
          return;
        }

        voiceId = result.voiceId;
        referenceText = result.referenceText;
      } else {
        const result = await createAndSaveVoice();
        voiceId = result.voiceId;
        referenceText = result.referenceText;
      }

      if (previousVoiceId && previousVoiceId !== voiceId) {
        try {
          await deleteSarvamVoiceIgnoringNotFound(previousVoiceId);
        } catch (cleanupErr) {
          console.error("Failed to delete previous cloned voice:", cleanupErr);
        }
      }

      res.status(201).json({
        voiceId,
        referenceText,
        durationSeconds: Number(wavCheck.durationSeconds.toFixed(1)),
      });
    } catch (err) {
      if (err instanceof SarvamAIError && err.statusCode === 403) {
        res.status(403).json({
          error: "Sarvam voice limit reached. Delete an existing cloned voice and try again.",
        });
        return;
      }
      sendSarvamError(res, err, "Failed to clone voice");
    }
  }
);

voiceRouter.post("/speak", async (req: Request, res: Response): Promise<void> => {
  if (!isSarvamConfigured()) {
    res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
    return;
  }

  const parsed = speakSchema.safeParse(req.body);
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

  const { text, languageCode } = parsed.data;

  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (!user.voiceId) {
      res.status(400).json({
        error: "No cloned voice found. Record and clone your voice first.",
      });
      return;
    }

    if (!isRateLimitExemptUser(user._id.toString())) {
      const speakQuota = consumeQuota(
        "voice_speak",
        user._id.toString(),
        user.isGuest ? 40 : 50,
        HOUR_MS
      );
      if (!speakQuota.allowed) {
        res.setHeader("Retry-After", String(speakQuota.retryAfterSec));
        res.status(429).json({
          error: user.isGuest
            ? "Demo TTS limit reached (40/hour). Create a free account to continue."
            : "Hourly TTS limit reached (50/hour). Please try again later.",
        });
        return;
      }
    }

    const requestPayload: SarvamAI.VoiceCloningRequest = {
      voice_id: user.voiceId,
      text,
      ...(languageCode ? { language_code: languageCode } : {}),
    };

    const response = await sarvam.voiceCloning.convert(requestPayload);
    const audioBase64 = response.audio_b64 || response.audio;

    res.status(200).json({
      audioBase64,
      mimeType: "audio/wav",
    });
  } catch (err) {
    sendSarvamError(res, err, "Failed to synthesize speech");
  }
});

voiceRouter.delete("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (user.voiceId) {
      if (!isSarvamConfigured()) {
        res.status(500).json({ error: "SARVAM_API_KEY is not configured" });
        return;
      }
      await deleteSarvamVoiceIgnoringNotFound(user.voiceId);
      user.voiceId = null;
      user.voiceClonedAt = null;
      await user.save();
    }

    res.status(200).json({ deleted: true });
  } catch (err) {
    sendSarvamError(res, err, "Failed to delete cloned voice");
  }
});

