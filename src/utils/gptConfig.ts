// File: src/utils/gptConfig.ts
import axios, { AxiosInstance } from "axios";
import { logger } from "../config/logger";

/** ====== Config ENV (valeurs sûres par défaut → aucune régression) ====== */
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const OPENAI_API_BASE = (process.env.OPENAI_API_BASE || "https://api.openai.com/v1").replace(/\/+$/,"");

/** 90s timeout + 3 retries expo par défaut */
const GA_OPENAI_TIMEOUT_MS = parseInt(process.env.GA_OPENAI_TIMEOUT_MS || "90000", 10);
const GA_OPENAI_RETRIES = Math.max(0, parseInt(process.env.GA_OPENAI_RETRIES || "3", 10));

/** Mode coût: OFF par défaut (zéro régression). Mettre GA_COST_MODE=on pour économiser. */
const GA_COST_MODE = (process.env.GA_COST_MODE || "off").toLowerCase() === "on";

/** Overrides facultatifs par usage */
const GA_MODEL_DESC = process.env.GA_MODEL_DESC;   // texte libre
const GA_MODEL_JSON = process.env.GA_MODEL_JSON;   // JSON strict (coverage/rank/plan/additives)
const GA_MODEL_PLAN = process.env.GA_MODEL_PLAN;
const GA_MODEL_RANK = process.env.GA_MODEL_RANK;

/** Cache (désactivé par défaut) : TTL en ms */
const GA_CACHE_TTL_MS = Math.max(0, parseInt(process.env.GA_CACHE_TTL_MS || "0", 10));

/** ====== Client HTTP ====== */
const http: AxiosInstance = axios.create({
  baseURL: OPENAI_API_BASE,
  timeout: GA_OPENAI_TIMEOUT_MS,
  headers: {
    Authorization: `Bearer ${OPENAI_API_KEY}`,
    "Content-Type": "application/json",
  },
});

/** ====== Types ====== */
export type ChatPurpose = "desc" | "coverage" | "rank" | "plan" | "additives" | "generic";
export interface ChatOptions {
  purpose?: ChatPurpose;
  /** "json" applique response_format: json_object + température basse */
  format?: "json" | "text";
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

/** ====== Cache simple (clé = JSON stable) ====== */
type CacheEntry = { until: number; value: string };
const cache = new Map<string, CacheEntry>();
function cacheGet(key: string): string | null {
  if (!GA_CACHE_TTL_MS) return null;
  const e = cache.get(key);
  if (!e) return null;
  if (Date.now() > e.until) { cache.delete(key); return null; }
  return e.value;
}
function cacheSet(key: string, value: string) {
  if (!GA_CACHE_TTL_MS) return;
  cache.set(key, { until: Date.now() + GA_CACHE_TTL_MS, value });
}

/** ====== Sélection modèle (aucune régression en mode OFF) ====== */
function pickModel(purpose: ChatPurpose, format: "json" | "text"): string {
  // Overrides explicites
  if (purpose === "desc" && GA_MODEL_DESC) return GA_MODEL_DESC;
  if ((purpose === "coverage" || purpose === "additives") && GA_MODEL_JSON) return GA_MODEL_JSON;
  if (purpose === "rank" && GA_MODEL_RANK) return GA_MODEL_RANK;
  if (purpose === "plan" && GA_MODEL_PLAN) return GA_MODEL_PLAN;

  if (!GA_COST_MODE) {
    // Mode compat : même rendu qu’avant (gpt-4)
    return "gpt-4";
  }

  // Mode coût ON : privilégie 4o/4o-mini (JSON) ; 4o (texte)
  if (format === "json") return "gpt-4o-mini";
  return "gpt-4o";
}

/** ====== Retry expo + jitter ====== */
function sleep(ms: number) { return new Promise(res => setTimeout(res, ms)); }
function backoffDelay(attempt: number): number {
  // 1x / 2x / 4x secondes + jitter 0..300ms
  const base = [1000, 2000, 4000][attempt - 1] || 4000;
  const jitter = Math.floor(Math.random() * 300);
  return base + jitter;
}

/** ====== Appel GPT unifié ====== */
export async function callOpenAI(prompt: string, options?: ChatOptions): Promise<string> {
  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY non défini dans l'env");
  }

  const purpose: ChatPurpose = options?.purpose || "generic";
  const format: "json" | "text" = options?.format || "text";
  const model = pickModel(purpose, format);
  const temperature = typeof options?.temperature === "number"
    ? options!.temperature
    : (format === "json" ? 0 : 0.7);
  const max_tokens = options?.maxTokens ?? 2000;
  const timeoutMs = options?.timeoutMs ?? GA_OPENAI_TIMEOUT_MS;

  const body: any = {
    model,
    messages: [
      { role: "system", content: "Tu es GuideAssistPro, assistant expert UAT/pédagogie. Réponds clairement." },
      { role: "user", content: prompt }
    ],
    temperature,
    max_tokens,
  };
  if (format === "json") {
    body.response_format = { type: "json_object" };
  }

  const cacheKey = GA_CACHE_TTL_MS
    ? JSON.stringify({ model, purpose, format, temperature, max_tokens, prompt })
    : "";

  if (cacheKey) {
    const cached = cacheGet(cacheKey);
    if (cached !== null) return cached;
  }

  // Retries
  let lastErr: any;
  const tries = Math.max(1, GA_OPENAI_RETRIES);
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const resp = await http.post("/chat/completions", body, { timeout: timeoutMs });
      const text = (resp?.data?.choices?.[0]?.message?.content ?? "").toString().trim();
      if (cacheKey) cacheSet(cacheKey, text);
      return text;
    } catch (err: any) {
      lastErr = err;
      const status = err?.response?.status || 0;
      logger.warn(`[gptConfig] Appel OpenAI échec (tentative ${attempt}/${tries}) : ${err?.message || err} status=${status}`);
      if (attempt < tries) {
        await sleep(backoffDelay(attempt));
        continue;
      }
    }
  }

  throw new Error(`Erreur GPT: ${lastErr?.message || lastErr}`);
}
