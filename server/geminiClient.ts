import {
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

// Tracks per-model cooldown windows across requests so agents automatically
// skip a saturated or daily-capped free model and route to the healthy free model.
const modelCooldownUntil = new Map<string, number>();
const dailyExhaustedModels = new Set<string>();

function isDailyQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('GenerateRequestsPerDay') || /requests per day/i.test(msg);
}

function isModelCoolingDown(model: string): boolean {
  if (dailyExhaustedModels.has(model)) return true;
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelCooldown(model: string, err: unknown): void {
  if (isDailyQuotaError(err)) {
    dailyExhaustedModels.add(model);
    modelCooldownUntil.set(model, Date.now() + 3600_000);
    return;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('timed out')
  ) {
    const delayMs = extractRetryDelayMs(err) ?? 15000;
    modelCooldownUntil.set(model, Date.now() + delayMs);
  }
}

function requireGeminiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error('GEMINI_API_KEY is not configured in server environment variables.');
  }
  return key;
}

export function getAi(): GoogleGenAI {
  const apiKey = requireGeminiKey();
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

// Dedicated client for Gemini 3.8 TTS calls (requires v1beta for speechMetadata / speechConfig)
export function getTtsAi(): GoogleGenAI {
  const apiKey = requireGeminiKey();
  if (!cachedTtsAi) {
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

export function formatGeminiError(err: unknown): string {
  if (!err) return 'Unknown Gemini API error';
  const raw = err instanceof Error ? err.message : String(err);

  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return 'Gemini API key is missing or unauthorized. Check GEMINI_API_KEY in Settings > Secrets.';
  }
  if (isDailyQuotaError(err)) {
    return 'Free-tier daily request limit reached (429) across free Gemini models on this API key. Try again after quota reset or switch API keys.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Gemini API rate limit reached (429). Please wait a few seconds and try again.';
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('"code":503') || raw.includes('503')) {
    return 'Gemini free-tier model is temporarily experiencing high demand (503). Please retry in a few seconds.';
  }

  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // Raw message is already plain text
  }
  return raw;
}

const isServerlessRuntime = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

function extractRetryDelayMs(err: unknown): number | null {
  const raw = err instanceof Error ? err.message : String(err);
  const secMatch =
    raw.match(/retry in\s+(\d+(?:\.\d+)?)s/i) ||
    raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (secMatch) {
    const secs = parseFloat(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(20000, Math.max(3000, Math.ceil((secs + 1) * 1000)));
    }
  }
  return null;
}

function isTransientCapacityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('timed out') ||
    msg.includes('ECONNRESET') ||
    msg.includes('fetch failed')
  );
}

export async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  const effectiveRetries = isServerlessRuntime ? Math.min(maxRetries, 1) : maxRetries;
  let lastError: unknown;
  for (let attempt = 0; attempt <= effectiveRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isTransientCapacityError(err) || attempt === effectiveRetries) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
      const hintedDelay = isRateLimit ? extractRetryDelayMs(err) : null;
      const rawDelay = hintedDelay ?? (isRateLimit ? 6000 * (attempt + 1) : 1200 * Math.pow(2, attempt));
      const delay = isServerlessRuntime ? Math.min(2500, rawDelay) : rawDelay;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms (503)`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function callFreeModelPair(
  params: Omit<GenerateContentParameters, 'model'>,
  preferredOrder: ['gemini-4-hydrogen' | 'gemini-3.1-flash-lite', 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'],
  options?: { maxRounds?: number; timeoutMs?: number; thinkingLevel?: ThinkingLevel }
): Promise<GenerateContentResponse> {
  const timeoutMs = options?.timeoutMs ?? (isServerlessRuntime ? 22000 : 26000);
  const maxRounds = options?.maxRounds ?? 2;
  const defaultThinking = options?.thinkingLevel ?? ThinkingLevel.LOW;

  let transientErr: unknown = null;
  let dailyErr: unknown = null;

  for (let round = 0; round < maxRounds; round++) {
    const roundStartMs = Date.now();
    // Skip daily-exhausted models completely if a non-daily-exhausted model exists
    const nonDaily = preferredOrder.filter((m) => !dailyExhaustedModels.has(m));
    const candidateBase = nonDaily.length > 0 ? nonDaily : preferredOrder;
    const orderedModels = [
      ...candidateBase.filter((m) => !isModelCoolingDown(m)),
      ...candidateBase.filter((m) => isModelCoolingDown(m)),
    ];
    const uniqueModels = Array.from(new Set(orderedModels));

    for (const model of uniqueModels) {
      try {
        const config =
          model === 'gemini-4-hydrogen'
            ? {
                ...params.config,
                thinkingConfig: params.config?.thinkingConfig ?? {
                  thinkingLevel: defaultThinking,
                },
              }
            : params.config;

        return await withTimeout(
          getAi().models.generateContent({
            ...params,
            model,
            config,
          }),
          timeoutMs,
          model
        );
      } catch (err) {
        if (isDailyQuotaError(err)) {
          dailyErr = err;
        } else {
          transientErr = err;
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        console.warn(`[geminiClient] ${model} (round ${round + 1}) failed:`, errMsg.slice(0, 200));
        markModelCooldown(model, err);
        if (!isTransientCapacityError(err)) {
          throw err;
        }
      }
    }

    // If all candidates hit daily quota, fail fast instead of sleeping
    if (!transientErr && dailyErr) {
      throw dailyErr;
    }

    if (round + 1 < maxRounds && Date.now() - roundStartMs < (isServerlessRuntime ? 18000 : 22000)) {
      const waitMs = isServerlessRuntime ? 2800 : (extractRetryDelayMs(transientErr) ?? 4500);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } else {
      break;
    }
  }

  // Prefer reporting transient 503/429-RPM so the client retries healthy models,
  // rather than letting a capped fallback's daily error abort the pipeline.
  throw transientErr ?? dailyErr;
}

export async function generateContentWithFreeFallback(
  params: Omit<GenerateContentParameters, 'model'>,
  options?: { maxFallbackRetries?: number }
): Promise<GenerateContentResponse> {
  const maxRounds = options?.maxFallbackRetries === 0 ? 1 : 2;
  return callFreeModelPair(params, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'], {
    maxRounds,
    timeoutMs: isServerlessRuntime ? 14000 : 18000,
    thinkingLevel: ThinkingLevel.LOW,
  });
}

// Routes lightweight JSON structuring, scripting & assets to gemini-3.1-flash-lite primary
// (preserving gemini-4-hydrogen's stricter 20 RPD free-tier quota for search grounding).
export async function generateLiteContentWithFreeFallback(
  params: Omit<GenerateContentParameters, 'model'>
): Promise<GenerateContentResponse> {
  return callFreeModelPair(params, ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'], {
    maxRounds: 2,
    timeoutMs: isServerlessRuntime ? 22000 : 26000,
    thinkingLevel: ThinkingLevel.LOW,
  });
}

// Alternates and falls back across both free Gemini 3.8 TTS models
// (gemini-3.8-flash-lite-tts & gemini-3.8-flash-tts) to double free-tier RPM headroom.
export async function generateSpeechWithFreeFallback(
  params: Omit<GenerateContentParameters, 'model'>,
  sceneIndex = 1
): Promise<GenerateContentResponse> {
  const models =
    sceneIndex % 2 === 0
      ? ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
      : ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];

  const maxRounds = isServerlessRuntime ? 1 : 2;
  const perCallTimeoutMs = isServerlessRuntime ? 18000 : 25000;

  let transientErr: unknown = null;
  let dailyErr: unknown = null;

  for (let round = 0; round < maxRounds; round++) {
    const nonDaily = models.filter((m) => !dailyExhaustedModels.has(m));
    const candidateBase = nonDaily.length > 0 ? nonDaily : models;
    const orderedModels = [
      ...candidateBase.filter((m) => !isModelCoolingDown(m)),
      ...candidateBase.filter((m) => isModelCoolingDown(m)),
    ];
    for (const model of orderedModels) {
      try {
        return await withTimeout(
          getTtsAi().models.generateContent({
            ...params,
            model,
          }),
          perCallTimeoutMs,
          model
        );
      } catch (err) {
        if (isDailyQuotaError(err)) {
          dailyErr = err;
        } else {
          transientErr = err;
        }
        markModelCooldown(model, err);
        if (!isTransientCapacityError(err)) {
          throw err;
        }
      }
    }
    if (!transientErr && dailyErr) {
      throw dailyErr;
    }
    if (round + 1 < maxRounds) {
      const waitMs = extractRetryDelayMs(transientErr) ?? 10000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw transientErr ?? dailyErr;
}
