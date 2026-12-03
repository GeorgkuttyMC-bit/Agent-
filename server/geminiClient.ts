import {
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

// Tracks per-model 429 cooldown windows across requests so agents automatically
// skip a saturated free model and route directly to the healthy alternate free model.
const modelCooldownUntil = new Map<string, number>();

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelCooldown(model: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GenerateRequestsPerDay') || msg.includes('per day')) {
    modelCooldownUntil.set(model, Date.now() + 3600_000);
    return;
  }
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('timed out')
  ) {
    const delayMs = extractRetryDelayMs(err) ?? 20000;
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
  if (raw.includes('GenerateRequestsPerDay') || raw.includes('per day')) {
    return 'Free-tier daily request limit reached (429) for this Gemini model on the current API key. Try again after quota reset or switch API keys.';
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
      return Math.min(24000, Math.max(4000, Math.ceil((secs + 1) * 1000)));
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
      const rawDelay = hintedDelay ?? (isRateLimit ? 8000 * (attempt + 1) : 1200 * Math.pow(2, attempt));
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
  const timeoutMs = options?.timeoutMs ?? (isServerlessRuntime ? 24000 : 28000);
  const maxRounds = options?.maxRounds ?? (isServerlessRuntime ? 1 : 2);
  const defaultThinking = options?.thinkingLevel ?? ThinkingLevel.LOW;

  let lastErr: unknown;
  for (let round = 0; round < maxRounds; round++) {
    const roundStartMs = Date.now();
    // Try non-cooling models first so we don't hit an already rate-limited/daily-capped model
    const orderedModels = [
      ...preferredOrder.filter((m) => !isModelCoolingDown(m)),
      ...preferredOrder.filter((m) => isModelCoolingDown(m)),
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
        lastErr = err;
        const errMsg = err instanceof Error ? err.message : String(err);
        console.warn(`[geminiClient] ${model} (round ${round + 1}) failed:`, errMsg.slice(0, 220));
        markModelCooldown(model, err);
        if (!isTransientCapacityError(err)) {
          throw err;
        }
      }
    }

    if (round + 1 < maxRounds && Date.now() - roundStartMs < 15000) {
      const waitMs = extractRetryDelayMs(lastErr) ?? 9000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } else {
      break;
    }
  }
  throw lastErr;
}

export async function generateContentWithFreeFallback(
  params: Omit<GenerateContentParameters, 'model'>,
  options?: { maxFallbackRetries?: number }
): Promise<GenerateContentResponse> {
  const maxRounds =
    options?.maxFallbackRetries === 0 ? 1 : isServerlessRuntime ? 1 : 2;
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
    maxRounds: isServerlessRuntime ? 1 : 2,
    timeoutMs: isServerlessRuntime ? 25000 : 28000,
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

  let lastErr: unknown;
  for (let round = 0; round < maxRounds; round++) {
    const orderedModels = [
      ...models.filter((m) => !isModelCoolingDown(m)),
      ...models.filter((m) => isModelCoolingDown(m)),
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
        lastErr = err;
        markModelCooldown(model, err);
        if (!isTransientCapacityError(err)) {
          throw err;
        }
      }
    }
    if (round + 1 < maxRounds) {
      const waitMs = extractRetryDelayMs(lastErr) ?? 12000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastErr;
}
