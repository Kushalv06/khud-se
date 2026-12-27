import "dotenv/config";
import fs from "fs";
import path from "path";
import { TRANSLATIONS, type Translations } from "../../web/src/i18n/translations";

const TARGET_LANGS = ["hi-IN", "kn-IN", "ta-IN", "te-IN"] as const;
const SARVAM_TRANSLATE_URL = "https://api.sarvam.ai/translate";

interface TranslateResponse {
  translated_text?: string;
}

async function translateText(
  apiKey: string,
  input: string,
  targetLang: (typeof TARGET_LANGS)[number]
): Promise<string> {
  const res = await fetch(SARVAM_TRANSLATE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify({
      input,
      source_language_code: "en-IN",
      target_language_code: targetLang,
      model: "mayura:v1",
      mode: "modern-colloquial",
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Sarvam Translate ${targetLang} failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as TranslateResponse;
  return data.translated_text?.trim() || input;
}

async function translateSection(
  apiKey: string,
  section: Record<string, string>,
  targetLang: (typeof TARGET_LANGS)[number]
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    Object.entries(section).map(async ([k, value]) => [
      k,
      await translateText(apiKey, value, targetLang),
    ])
  );
  return Object.fromEntries(entries);
}

async function main(): Promise<void> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    console.error("Missing SARVAM_API_KEY environment variable.");
    process.exit(1);
  }

  const english = TRANSLATIONS["en-IN"];
  const output: Partial<Record<(typeof TARGET_LANGS)[number], Translations>> = {};

  for (const lang of TARGET_LANGS) {
    console.log(`Translating UI dictionary to ${lang}...`);
    const sections = await Promise.all(
      Object.entries(english).map(async ([sectionKey, sectionVal]) => [
        sectionKey,
        await translateSection(
          apiKey,
          sectionVal as Record<string, string>,
          lang
        ),
      ])
    );
    output[lang] = Object.fromEntries(sections) as Translations;
  }

  const outPath = path.resolve(process.cwd(), "scripts", "translated-ui.json");
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), "utf8");
  console.log(`Wrote translated UI strings to ${outPath}`);
}

void main();

