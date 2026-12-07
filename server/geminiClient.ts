import {
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

// Tracks per-model cooldown windows across requests so agents automatically
// skip a saturated or daily-capped free model and route to healthy free models.
const modelCooldownUntil = new Map<string, number>();
const dailyExhaustedModels = new Set<string>();
let searchGroundingCooldownUntil = 0;

function isDailyQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('GenerateRequestsPerDay') ||
    /requests per day/i.test(msg) ||
    (/exceeded your current quota/i.test(msg) && /limit:\s*0/i.test(msg))
  );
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
  if (/exceeded your current quota/i.test(msg) && !extractRetryDelayMs(err)) {
    modelCooldownUntil.set(model, Date.now() + 1800_000);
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

// Dedicated client for Gemini TTS calls (requires v1beta for speechMetadata / speechConfig)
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

function isModelUnavailableOrUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('no longer available') ||
    msg.includes('INVALID_ARGUMENT') ||
    msg.includes('not supported')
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

// Valid non-deprecated free-tier Gemini text/multimodal models available on standard API keys.
// Ordered from highest free-tier availability & speed to additional fallback pools.
const FREE_LITE_TEXT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
] as const;

const FREE_GROUNDED_TEXT_MODELS = [
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

const FREE_TTS_MODELS = [
  'gemini-3.1-flash-tts-preview',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
  'gemini-2.5-flash-preview-tts',
] as const;

async function callFreeModelPool(
  params: Omit<GenerateContentParameters, 'model'>,
  preferredOrder: readonly string[],
  options?: { maxRounds?: number; timeoutMs?: number; thinkingLevel?: ThinkingLevel; isToolCall?: boolean }
): Promise<GenerateContentResponse> {
  const timeoutMs = options?.timeoutMs ?? (isServerlessRuntime ? 11000 : 16000);
  const maxRounds = options?.maxRounds ?? 2;
  const defaultThinking = options?.thinkingLevel ?? ThinkingLevel.LOW;
  const isToolCall = Boolean(options?.isToolCall || (params.config && 'tools' in params.config && params.config.tools));

  if (isToolCall && Date.now() < searchGroundingCooldownUntil) {
    throw new Error('Search grounding quota cooling down (429)');
  }

  let transientErr: unknown = null;
  let dailyErr: unknown = null;

  for (let round = 0; round < maxRounds; round++) {
    const roundStartMs = Date.now();
    // Skip daily-exhausted models completely if a non-daily-exhausted model exists
    const nonDaily = isToolCall
      ? [...preferredOrder]
      : preferredOrder.filter((m) => !dailyExhaustedModels.has(m));
    const candidateBase = nonDaily.length > 0 ? nonDaily : [...preferredOrder];
    const healthy = candidateBase.filter((m) => !isModelCoolingDown(m));
    const orderedModels = isToolCall
      ? candidateBase
      : healthy.length > 0
        ? healthy
        : candidateBase;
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
        if (isToolCall) {
          transientErr = err;
          if (isDailyQuotaError(err) || String(err).includes('429')) {
            searchGroundingCooldownUntil = Date.now() + 60_000;
            throw err;
          }
          continue;
        }

        if (isDailyQuotaError(err)) {
          dailyErr = err;
        } else {
          transientErr = err;
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        console.warn(`[geminiClient] ${model} (round ${round + 1}) failed:`, errMsg.slice(0, 200));
        markModelCooldown(model, err);
        if (!isTransientCapacityError(err) && !isModelUnavailableOrUnsupportedError(err)) {
          throw err;
        }
      }
    }

    // If all candidates hit daily quota, fail fast instead of sleeping
    if (!transientErr && dailyErr) {
      throw dailyErr;
    }

    if (round + 1 < maxRounds && Date.now() - roundStartMs < (isServerlessRuntime ? 14000 : 20000)) {
      const waitMs = isServerlessRuntime ? 1800 : (extractRetryDelayMs(transientErr) ?? 3500);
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
  const isToolCall = Boolean(params.config && 'tools' in params.config && params.config.tools);
  return callFreeModelPool(params, FREE_GROUNDED_TEXT_MODELS, {
    maxRounds: isToolCall ? 1 : maxRounds,
    timeoutMs: isToolCall ? 7500 : (isServerlessRuntime ? 11000 : 15000),
    thinkingLevel: ThinkingLevel.LOW,
    isToolCall,
  });
}

// Routes structured JSON, orchestration, scripting & asset generation across
// healthy free-tier Gemini models so 503 demand spikes or 20-RPD caps never block runs.
export async function generateLiteContentWithFreeFallback(
  params: Omit<GenerateContentParameters, 'model'>
): Promise<GenerateContentResponse> {
  return callFreeModelPool(params, FREE_LITE_TEXT_MODELS, {
    maxRounds: isServerlessRuntime ? 1 : 2,
    timeoutMs: isServerlessRuntime ? 10500 : 16000,
    thinkingLevel: ThinkingLevel.LOW,
  });
}

function stripSpeechMetadataForCompat(
  params: Omit<GenerateContentParameters, 'model'>
): Omit<GenerateContentParameters, 'model'> {
  if (!Array.isArray(params.contents)) return params;
  const contents = params.contents.map((item) => {
    if (!item || typeof item !== 'object' || !('parts' in item) || !Array.isArray(item.parts)) {
      return item;
    }
    return {
      ...item,
      parts: item.parts.map((part) => {
        if (part && typeof part === 'object' && 'speechMetadata' in part) {
          const { speechMetadata: _ignored, ...rest } = part as Record<string, unknown>;
          return rest;
        }
        return part;
      }),
    };
  });
  return { ...params, contents } as Omit<GenerateContentParameters, 'model'>;
}

// Alternates and falls back across all free Gemini TTS models
// (gemini-3.1-flash-tts-preview, gemini-3.8-flash-lite-tts, gemini-3.8-flash-tts, gemini-2.5-flash-preview-tts)
export async function generateSpeechWithFreeFallback(
  params: Omit<GenerateContentParameters, 'model'>,
  sceneIndex = 1
): Promise<GenerateContentResponse> {
  const orderedPool =
    sceneIndex % 2 === 0
      ? [FREE_TTS_MODELS[0], FREE_TTS_MODELS[2], FREE_TTS_MODELS[1], FREE_TTS_MODELS[3]]
      : [...FREE_TTS_MODELS];

  const maxRounds = 2;
  const startTime = Date.now();

  let transientErr: unknown = null;
  let dailyErr: unknown = null;

  for (let round = 0; round < maxRounds; round++) {
    const nonDaily = orderedPool.filter((m) => !dailyExhaustedModels.has(m));
    const candidateBase = nonDaily.length > 0 ? nonDaily : orderedPool;
    const healthy = candidateBase.filter((m) => !isModelCoolingDown(m));
    const modelsToTry = healthy.length > 0 ? healthy : candidateBase;

    for (const model of modelsToTry) {
      const requestParams = model.startsWith('gemini-3.8-')
        ? params
        : stripSpeechMetadataForCompat(params);
      const modelTimeoutMs =
        model === 'gemini-2.5-flash-preview-tts'
          ? isServerlessRuntime
            ? 32000
            : 48000
          : isServerlessRuntime
            ? 9000
            : 14000;
      try {
        return await withTimeout(
          getTtsAi().models.generateContent({
            ...requestParams,
            model,
          }),
          modelTimeoutMs,
          model
        );
      } catch (err) {
        if (isDailyQuotaError(err)) {
          dailyErr = err;
        } else {
          transientErr = err;
        }
        markModelCooldown(model, err);
        if (!isTransientCapacityError(err) && !isModelUnavailableOrUnsupportedError(err)) {
          throw err;
        }
      }
    }
    if (!transientErr && dailyErr) {
      throw dailyErr;
    }
    const elapsed = Date.now() - startTime;
    if (round + 1 < maxRounds && elapsed < (isServerlessRuntime ? 22000 : 35000)) {
      const waitMs = isServerlessRuntime ? 900 : Math.min(2500, extractRetryDelayMs(transientErr) ?? 1500);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } else {
      break;
    }
  }
  throw transientErr ?? dailyErr;
}
