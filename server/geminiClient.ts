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

function splitTextForFreeTts(text: string, maxLen = 175): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const chunks: string[] = [];
  const sentences = cleaned.split(/(?<=[.!?।,;:—])\s+/);
  let current = '';

  const pushWords = (segment: string) => {
    const words = segment.split(' ').filter(Boolean);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length <= maxLen) {
        line = candidate;
      } else {
        if (line) chunks.push(line);
        line = word.slice(0, maxLen);
      }
    }
    if (line) chunks.push(line);
  };

  for (const sentence of sentences) {
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      if (sentence.length > maxLen) {
        pushWords(sentence);
        current = '';
      } else {
        current = sentence;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

function estimateMp3DurationSec(mp3Buffer: Buffer, textFallback: string): number {
  try {
    const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
    const RATES_V1 = [44100, 48000, 32000];
    const RATES_V2 = [22050, 24000, 16000];
    const RATES_V25 = [11025, 12000, 8000];

    let offset = 0;
    // Skip ID3v2 header if present
    if (mp3Buffer.length > 10 && mp3Buffer.subarray(0, 3).toString('ascii') === 'ID3') {
      const size =
        ((mp3Buffer[6] & 0x7f) << 21) |
        ((mp3Buffer[7] & 0x7f) << 14) |
        ((mp3Buffer[8] & 0x7f) << 7) |
        (mp3Buffer[9] & 0x7f);
      offset = 10 + size;
    }

    let totalSec = 0;
    let frames = 0;
    while (offset + 4 <= mp3Buffer.length) {
      if (mp3Buffer[offset] !== 0xff || (mp3Buffer[offset + 1] & 0xe0) !== 0xe0) {
        offset += 1;
        continue;
      }
      const b1 = mp3Buffer[offset + 1];
      const b2 = mp3Buffer[offset + 2];
      const versionBits = (b1 >> 3) & 0x03; // 3 = V1, 2 = V2, 0 = V2.5
      const layerBits = (b1 >> 1) & 0x03; // 1 = Layer III
      const bitrateIdx = (b2 >> 4) & 0x0f;
      const sampleRateIdx = (b2 >> 2) & 0x03;
      const padding = (b2 >> 1) & 0x01;

      if (versionBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
        offset += 1;
        continue;
      }

      const isV1 = versionBits === 3;
      const bitrate = (isV1 ? BITRATES_V1_L3[bitrateIdx] : BITRATES_V2_L3[bitrateIdx]) * 1000;
      const sampleRate = isV1
        ? RATES_V1[sampleRateIdx]
        : versionBits === 2
          ? RATES_V2[sampleRateIdx]
          : RATES_V25[sampleRateIdx];
      const samplesPerFrame = isV1 ? 1152 : 576;
      const frameLen = Math.floor(((samplesPerFrame / 8) * bitrate) / sampleRate) + padding;

      if (frameLen <= 0 || offset + frameLen > mp3Buffer.length) {
        break;
      }
      totalSec += samplesPerFrame / sampleRate;
      frames += 1;
      offset += frameLen;
    }

    if (frames > 0 && totalSec > 0.3) {
      return Number(Math.max(1.5, totalSec).toFixed(2));
    }
  } catch {
    // Fallback below
  }
  const words = textFallback.trim().split(/\s+/).filter(Boolean).length;
  return Number(Math.max(2.0, words / 2.3).toFixed(2));
}

function wrapPcmAsWavIfNeeded(rawBuffer: Buffer, mimeType?: string): Buffer {
  if (
    rawBuffer.length > 12 &&
    rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return rawBuffer;
  }
  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const chanMatch = mimeType?.match(/channels=(\d+)/i);
  const sampleRate = rateMatch ? Math.max(8000, parseInt(rateMatch[1], 10)) : 24000;
  const numChannels = chanMatch ? Math.max(1, parseInt(chanMatch[1], 10)) : 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = rawBuffer.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, rawBuffer]);
}

function getWavDurationEstimateSec(wavBuffer: Buffer): number {
  try {
    if (wavBuffer.length > 44 && wavBuffer.subarray(0, 4).toString('ascii') === 'RIFF') {
      const byteRate = wavBuffer.readUInt32LE(28);
      if (byteRate > 0) {
        return Math.max(1.5, Number(((wavBuffer.length - 44) / byteRate).toFixed(2)));
      }
    }
  } catch {
    // Ignore
  }
  return 4.0;
}

async function synthesizeFreeGoogleTtsMp3(
  text: string,
  language: string
): Promise<{ buffer: Buffer; durationSec: number }> {
  const tl = language === 'ml' ? 'ml' : language === 'de' ? 'de' : 'en';
  const chunks = splitTextForFreeTts(text, 175);
  if (chunks.length === 0) {
    throw new Error('Cannot synthesize empty narration.');
  }

  const parts: Buffer[] = [];
  for (const chunk of chunks) {
    let chunkBuf: Buffer | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0',
              Referer: 'https://translate.google.com/',
            },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (res.ok) {
          const arr = Buffer.from(await res.arrayBuffer());
          if (arr.length > 200) {
            chunkBuf = arr;
            break;
          }
        }
      } catch {
        // Retry once
      }
    }
    if (chunkBuf) {
      parts.push(chunkBuf);
    }
  }

  const combined = Buffer.concat(parts);
  if (combined.length < 200) {
    throw new Error('Free neural TTS fallback failed to return audio.');
  }
  return {
    buffer: combined,
    durationSec: estimateMp3DurationSec(combined, text),
  };
}

export async function generateVoiceoverAudioWithFreeFallback(params: {
  narration: string;
  voiceName: string;
  style: string;
  language: string;
  sceneIndex?: number;
}): Promise<{
  buffer: Buffer;
  mimeType: 'audio/wav' | 'audio/mpeg';
  ext: 'wav' | 'mp3';
  durationSec: number;
  providerLabel: string;
}> {
  const cleanText = params.narration.trim();
  const sceneIdx = params.sceneIndex ?? 1;

  // 1. Try free-tier Gemini Neural TTS models first
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const ttsResponse = await generateSpeechWithFreeFallback(
        {
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: params.style,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: params.voiceName || 'Kore' },
              },
            },
          },
        },
        sceneIdx
      );

      const inlineAudio = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (inlineAudio?.data) {
        const wavBuffer = wrapPcmAsWavIfNeeded(
          Buffer.from(inlineAudio.data, 'base64'),
          inlineAudio.mimeType
        );
        return {
          buffer: wavBuffer,
          mimeType: 'audio/wav',
          ext: 'wav',
          durationSec: getWavDurationEstimateSec(wavBuffer),
          providerLabel: 'Gemini Free TTS',
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[geminiClient] Gemini TTS exhausted/busy, switching to free neural TTS:', msg.slice(0, 180));
    }
  }

  // 2. Unlimited Zero-Key Free Neural TTS Fallback (prevents 429 RPD pipeline failures)
  const fallback = await synthesizeFreeGoogleTtsMp3(cleanText, params.language);
  return {
    buffer: fallback.buffer,
    mimeType: 'audio/mpeg',
    ext: 'mp3',
    durationSec: fallback.durationSec,
    providerLabel: 'Free Neural TTS',
  };
}
