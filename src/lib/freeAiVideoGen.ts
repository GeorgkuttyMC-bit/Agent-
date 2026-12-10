import type { AspectRatio, CameraMotion } from '../types/pipeline';

interface LtxSpaceConfig {
  url: string;
  endpoint: 'text_to_video' | 'run' | 'generate_video' | 'infer';
  modelLabel: string;
}

const HF_LTX_SPACES: LtxSpaceConfig[] = [
  {
    url: 'https://lightricks-ltx-video-distilled.hf.space',
    endpoint: 'text_to_video',
    modelLabel: 'LTX-Video Distilled (Free Open AI)',
  },
  {
    url: 'https://lightricks-ltx-2-5.hf.space',
    endpoint: 'run',
    modelLabel: 'LTX-2.5 (Free Open AI)',
  },
  {
    url: 'https://upsampler-ltx-2-5.hf.space',
    endpoint: 'generate_video',
    modelLabel: 'LTX-2.5 Upsampled (Free Open AI)',
  },
  {
    url: 'https://chopperblu-ltx-2-5-demo.hf.space',
    endpoint: 'generate_video',
    modelLabel: 'LTX-2.5 Cinema (Free Open AI)',
  },
];

const FLUX_SCHNELL_SPACE_URL = 'https://black-forest-labs-flux-1-schnell.hf.space';

const CAMERA_PROMPT_CUES: Record<CameraMotion, string> = {
  'dolly-zoom': 'smooth cinematic dolly push-in with optical depth perspective',
  'orbit-360': 'smooth orbital arc camera circling the central real-world subject',
  'crane-up': 'sweeping aerial crane-up reveal rising smoothly over the real environment',
  'crash-zoom': 'dynamic fast lens zoom pushing toward the central subject',
  'bullet-time': 'fluid camera sweep across frozen real-world motion',
  'handheld-cinema': '35mm live-action documentary camera with subtle natural breathing',
  'zoom-in': 'slow cinematic dolly push-in toward the focal subject',
  'zoom-out': 'slow sweeping pull-out revealing the full real-world environment',
  'pan-left': 'smooth horizontal pan left across the real scene',
  'pan-right': 'smooth horizontal pan right across the real scene',
  drift: 'smooth floating gimbal drift through real atmospheric lighting',
};

const STRICT_NEGATIVE_TERMS =
  '2d drawing, cartoon, anime, vector art, svg, sketch, illustration, painting, CGI toon, flat art, off-topic, unrelated scenery, picture frame, monitor border, tv screen, collage, split screen, black bars, letterbox, border, worst quality, blurry, jittery, distorted, watermark, text, subtitle, caption';

const WAN_NEGATIVE_TERMS =
  '2d drawing, cartoon, anime, illustration, vector, sketch, painting, static freeze, flickering, blurry, watermark, text overlay, subtitles, distorted anatomy, frame border, collage, unrelated subject, low resolution';

function getOptionalHfHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof process !== 'undefined' && process.env?.HF_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${process.env.HF_TOKEN.trim()}`;
  }
  return headers;
}

export function formatHiggsfieldCameraCue(motion: CameraMotion): string {
  return CAMERA_PROMPT_CUES[motion] || CAMERA_PROMPT_CUES['zoom-in'];
}

export function buildHiggsfieldDiffusionPrompt(params: {
  masterPrompt: string;
  cameraMotion: CameraMotion;
  lightingMood?: string;
  focalSubject?: string;
  projectTitle?: string;
  subjectKeywords?: string[];
  sceneTitle?: string;
  narration?: string;
}): string {
  const camCue = formatHiggsfieldCameraCue(params.cameraMotion);
  const subjectAnchor = [
    params.projectTitle?.trim(),
    ...(params.subjectKeywords || []).slice(0, 3).map((k) => k.trim()),
  ]
    .filter(Boolean)
    .join(', ');

  const sceneFocus = [
    params.sceneTitle?.trim(),
    params.focalSubject?.trim(),
    params.narration ? params.narration.replace(/\s+/g, ' ').trim().slice(0, 140) : '',
  ]
    .filter(Boolean)
    .join(' — ');

  // Place concrete subject & live-action realism terms first so diffusion locks onto real photography
  const parts = [
    'Live-action real-world 35mm documentary footage, photorealistic real camera video.',
    subjectAnchor ? `Subject: ${subjectAnchor}.` : '',
    sceneFocus ? `Scene action: ${sceneFocus}.` : '',
    params.masterPrompt,
    `Camera: ${camCue}.`,
    params.lightingMood ? `Lighting: ${params.lightingMood}.` : '',
    'Full-frame edge-to-edge live-action photography, natural real textures, authentic shadows and reflections, zero borders, no 2D drawing, no cartoon, no text overlay.',
  ].filter(Boolean);

  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 520);
}

interface GradioMediaItem {
  video?: {
    url?: string;
    path?: string;
  };
  image?: {
    url?: string;
    path?: string;
  };
  url?: string;
  path?: string;
}

function resolveGradioOutputUrl(raw: unknown, spaceBaseUrl: string): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    if (/^https:\/\/[a-z0-9.-]+\.hf\.space\//i.test(raw)) return raw;
    if (raw.startsWith('/gradio_api/')) return `${spaceBaseUrl}${raw}`;
    return null;
  }
  if (typeof raw === 'object') {
    const item = raw as GradioMediaItem;
    const direct = item.video?.url || item.image?.url || item.url;
    if (direct && /^https:\/\/[a-z0-9.-]+\.hf\.space\//i.test(direct)) return direct;
    if (direct && direct.startsWith('/gradio_api/')) return `${spaceBaseUrl}${direct}`;
    const relPath = item.video?.path || item.image?.path || item.path;
    if (relPath && /^https:\/\//i.test(relPath)) return relPath;
  }
  return null;
}

function parseGradioCompletedEvent(
  sseText: string,
  spaceBaseUrl: string
): {
  mediaUrl: string | null;
  quotaExceeded: boolean;
} {
  const lines = sseText.split('\n');
  let quotaExceeded = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === 'event: complete') {
      const dataLine = lines[i + 1]?.trim();
      if (dataLine && dataLine.startsWith('data:')) {
        try {
          const payload = JSON.parse(dataLine.slice(5).trim()) as unknown[];
          if (Array.isArray(payload)) {
            for (const entry of payload) {
              const resolved = resolveGradioOutputUrl(entry, spaceBaseUrl);
              if (resolved) {
                return { mediaUrl: resolved, quotaExceeded: false };
              }
            }
          }
        } catch {
          return { mediaUrl: null, quotaExceeded: false };
        }
      }
    }
    if (line === 'event: error') {
      const dataLine = lines[i + 1]?.trim() || '';
      if (/exceeded your.*gpu quota|zerogpu quota|too many requests|429/i.test(dataLine)) {
        quotaExceeded = true;
      }
      return { mediaUrl: null, quotaExceeded };
    }
  }
  return { mediaUrl: null, quotaExceeded };
}

async function callGradioEndpoint(params: {
  spaceUrl: string;
  endpoint: string;
  data: unknown[];
  timeoutMs: number;
}): Promise<{ mediaUrl: string | null; quotaExceeded: boolean }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), params.timeoutMs);
  try {
    const apiBase = `${params.spaceUrl}/gradio_api/call/${params.endpoint}`;
    const postRes = await fetch(apiBase, {
      method: 'POST',
      headers: getOptionalHfHeaders(),
      signal: ac.signal,
      body: JSON.stringify({ data: params.data }),
    });
    if (!postRes.ok) {
      return { mediaUrl: null, quotaExceeded: postRes.status === 429 };
    }
    const postJson = (await postRes.json()) as { event_id?: string };
    if (!postJson.event_id) return { mediaUrl: null, quotaExceeded: false };

    const authHeader = getOptionalHfHeaders().Authorization;
    const sseRes = await fetch(`${apiBase}/${encodeURIComponent(postJson.event_id)}`, {
      headers: authHeader ? { Authorization: authHeader } : undefined,
      signal: ac.signal,
    });
    if (!sseRes.ok) return { mediaUrl: null, quotaExceeded: sseRes.status === 429 };
    const sseText = await sseRes.text();
    return parseGradioCompletedEvent(sseText, params.spaceUrl);
  } catch {
    return { mediaUrl: null, quotaExceeded: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateFreeFluxSeedImage(params: {
  prompt: string;
  aspectRatio: AspectRatio;
  seed?: number;
  timeoutMs?: number;
}): Promise<string | null> {
  const width = params.aspectRatio === '16:9' ? 768 : 432;
  const height = params.aspectRatio === '16:9' ? 432 : 768;
  const seed = Math.abs(params.seed ?? 42) || 42;
  const res = await callGradioEndpoint({
    spaceUrl: FLUX_SCHNELL_SPACE_URL,
    endpoint: 'infer',
    data: [params.prompt, seed, true, width, height, 4],
    timeoutMs: params.timeoutMs ?? 28_000,
  });
  return res.mediaUrl;
}

function makeGradioFileData(imageUrl: string, origName = 'seed.webp') {
  return {
    path: imageUrl,
    url: imageUrl,
    orig_name: origName,
    is_stream: false,
    meta: { _type: 'gradio.FileData' },
  };
}

async function fetchUrlAsBase64DataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/webp';
    const arrBuf = await res.arrayBuffer();
    if (arrBuf.byteLength < 1000) return null;
    if (typeof Buffer !== 'undefined') {
      return `data:${contentType};base64,${Buffer.from(arrBuf).toString('base64')}`;
    }
    const bytes = new Uint8Array(arrBuf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return `data:${contentType};base64,${btoa(bin)}`;
  } catch {
    return null;
  }
}

export interface FreeAiVideoResult {
  videoUrl: string;
  modelName: string;
  seedImageUrl?: string;
}

/**
 * Generates native continuous live-action video purely from text using Wan 2.2 14B T2V (no seed image needed).
 */
export async function generateFreeWanT2vVideo(params: {
  prompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  durationSec?: number;
  seed?: number;
  timeoutMs?: number;
}): Promise<{ videoUrl: string; modelName: string; quotaExceeded: boolean }> {
  const neg = [params.negativePrompt?.trim(), WAN_NEGATIVE_TERMS]
    .filter(Boolean)
    .join(', ')
    .slice(0, 340);
  const seed = Math.abs(params.seed ?? 42) || 42;
  const dur = Math.max(2.0, Math.min(4.5, params.durationSec ?? 4.0));
  const aspectLabel =
    params.aspectRatio === '9:16' ? '9:16 (480x832)' : '16:9 (832x480)';
  const res = await callGradioEndpoint({
    spaceUrl: 'https://upsampler-wan-2-2-14b-text-to-video.hf.space',
    endpoint: 'generate_video',
    data: [params.prompt, aspectLabel, 4, neg, dur, 1, 1, seed, true],
    timeoutMs: params.timeoutMs ?? 72_000,
  });
  return {
    videoUrl: res.mediaUrl || '',
    modelName: 'Wan 2.2 14B T2V (Free Open AI)',
    quotaExceeded: res.quotaExceeded,
  };
}

/**
 * Animates a photorealistic scene frame across free Hugging Face ZeroGPU Wan 2.2 / Wan 2.1 Spaces.
 */
export async function generateFreeWanVideoFromImage(params: {
  imageUrl: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  durationSec?: number;
  seed?: number;
  timeoutMs?: number;
}): Promise<{ videoUrl: string; modelName: string } | null> {
  const neg = [params.negativePrompt?.trim(), WAN_NEGATIVE_TERMS]
    .filter(Boolean)
    .join(', ')
    .slice(0, 340);
  const seed = Math.abs(params.seed ?? 42) || 42;
  const dur = Math.max(2.5, Math.min(4.5, params.durationSec ?? 4.0));
  const width = params.aspectRatio === '16:9' ? 896 : 512;
  const height = params.aspectRatio === '16:9' ? 512 : 896;
  const timeoutMs = params.timeoutMs ?? 65_000;
  const fileData = makeGradioFileData(params.imageUrl);

  const wanI2vAttempts: Array<{
    spaceUrl: string;
    endpoint: string;
    modelLabel: string;
    buildData: () => Promise<unknown[] | null>;
  }> = [
    {
      spaceUrl: 'https://zerogpu-aoti-wan2-2-fp8da-aoti-faster.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.2 FP8 Fast (Free Open AI)',
      buildData: async () => [fileData, params.prompt, 4, neg, dur, 1, 1, seed, true],
    },
    {
      spaceUrl: 'https://upsampler-wan-2-2-14b-image-to-video.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.2 14B I2V (Free Open AI)',
      buildData: async () => [fileData, params.prompt, 6, neg, dur, 1, 1, seed, true, null],
    },
    {
      spaceUrl: 'https://linoyts-wan2-2-i2v-rcm.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.2 rCM (Free Open AI)',
      buildData: async () => [fileData, params.prompt, 6, neg, dur, 1, 1, seed, true],
    },
    {
      spaceUrl: 'https://kingnish-wan2-2-fast.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.2 Lightning Fast (Free Open AI)',
      buildData: async () => [fileData, params.prompt, height, width, neg, Math.min(4, dur), 0, 4, seed, true],
    },
    {
      spaceUrl: 'https://saravutw-wan2-2-i2v-lightning-4-8step-custom.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.2 Lightning (Free Open AI)',
      buildData: async () => [
        fileData,
        null,
        params.prompt,
        4,
        neg,
        dur,
        1,
        1,
        seed,
        true,
        6,
        'UniPCMultistep',
        3,
        16,
        false,
        true,
      ],
    },
    {
      spaceUrl: 'https://r3gm-wan2-2-fp8da-aoti-preview.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.2 Preview (Free Open AI)',
      buildData: async () => [
        fileData,
        null,
        params.prompt,
        6,
        neg,
        dur,
        1,
        1,
        seed,
        true,
        6,
        'UniPCMultistep',
        3,
        16,
        true,
        true,
        true,
      ],
    },
    {
      spaceUrl: 'https://multimodalart-wan2-1-fast.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.1 Fast (Free Open AI)',
      buildData: async () => [fileData, params.prompt, height, width, neg, Math.min(4, dur), 1, 4, seed, true],
    },
    {
      spaceUrl: 'https://prithivmlmods-wan2-2-fast.hf.space',
      endpoint: 'generate_video',
      modelLabel: 'Wan 2.2 Fast (Free Open AI)',
      buildData: async () => {
        const b64 = await fetchUrlAsBase64DataUrl(params.imageUrl);
        if (!b64) return null;
        return [b64, params.prompt, 4, neg, dur, 1, 1, seed, true];
      },
    },
  ];

  for (const attempt of wanI2vAttempts) {
    const data = await attempt.buildData();
    if (!data) continue;
    const res = await callGradioEndpoint({
      spaceUrl: attempt.spaceUrl,
      endpoint: attempt.endpoint,
      data,
      timeoutMs,
    });
    if (res.mediaUrl) {
      return {
        videoUrl: res.mediaUrl,
        modelName: attempt.modelLabel,
      };
    }
    if (res.quotaExceeded) {
      break;
    }
  }

  return null;
}

function buildLtxSpacePayload(params: {
  space: LtxSpaceConfig;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  durationSec: number;
}): unknown[] {
  const neg = [params.negativePrompt?.trim(), STRICT_NEGATIVE_TERMS]
    .filter(Boolean)
    .join(', ')
    .slice(0, 340);

  if (params.space.endpoint === 'text_to_video') {
    return [
      params.prompt,
      neg,
      null,
      null,
      params.height,
      params.width,
      'text-to-video',
      params.durationSec,
      9,
      42,
      true,
      1,
      true,
    ];
  }

  if (params.space.url.includes('chopperblu-ltx-2-5-demo')) {
    return [
      params.prompt,
      null,
      params.height,
      params.width,
      params.durationSec,
      42,
      false,
      true,
      false,
    ];
  }

  return [
    params.prompt,
    null,
    params.height,
    params.width,
    params.durationSec,
    42,
    'conv',
    false,
    true,
    false,
  ];
}

export function buildPollinationsAiBackdropUrl(params: {
  prompt: string;
  aspectRatio: AspectRatio;
  seed: number;
}): string {
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const height = params.aspectRatio === '16:9' ? 720 : 1280;
  const cleanPrompt = `live action 35mm photography film still of ${params.prompt}, ultra realistic real world photo, natural lighting, authentic textures, zero borders, zero text, not a drawing, not cartoon`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 380);
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${width}&height=${height}&nologo=true&seed=${Math.abs(params.seed) || 1}`;
}

/**
 * Generates an actual photorealistic AI motion video clip anchored strictly to scene content.
 * Primary path: Pure Wan 2.2 14B Text-to-Video (native realistic video straight from text, no still image input).
 * Secondary path: FLUX.1-schnell photorealistic frame (+ optional vision cross-check) -> Wan 2.2 / Wan 2.1 I2V pool.
 * Tertiary fallback: LTX-2.5 / LTX-Video Distilled T2V -> Server relay.
 */
export async function generateFreeHiggsfieldAiVideo(params: {
  masterPrompt: string;
  negativePrompt?: string;
  cameraMotion: CameraMotion;
  lightingMood?: string;
  focalSubject?: string;
  projectTitle?: string;
  subjectKeywords?: string[];
  sceneTitle?: string;
  narration?: string;
  aspectRatio: AspectRatio;
  seedImageUrl?: string;
  seed?: number;
  preferTextToVideo?: boolean;
  verifySeedImage?: (url: string) => Promise<{ ok: boolean; refinedPrompt?: string }>;
  timeoutMs?: number;
  allowServerProxyFallback?: boolean;
}): Promise<FreeAiVideoResult | null> {
  const width = params.aspectRatio === '16:9' ? 512 : 288;
  const height = params.aspectRatio === '16:9' ? 288 : 512;
  const prompt = buildHiggsfieldDiffusionPrompt({
    masterPrompt: params.masterPrompt,
    cameraMotion: params.cameraMotion,
    lightingMood: params.lightingMood,
    focalSubject: params.focalSubject,
    projectTitle: params.projectTitle,
    subjectKeywords: params.subjectKeywords,
    sceneTitle: params.sceneTitle,
    narration: params.narration,
  });

  const timeoutMs = params.timeoutMs ?? 92_000;
  const seed = Math.abs(params.seed ?? 42) || 42;
  let wanQuotaHit = false;

  // Step A: Primary — Pure Wan 2.2 14B Text-to-Video (generates genuine continuous video motion with zero still image needed)
  if (params.preferTextToVideo !== false && !params.seedImageUrl) {
    const t2vPrompt = `${prompt} Continuous real-world live motion, natural physical movement of subjects, wind, water, light, and smooth ${formatHiggsfieldCameraCue(params.cameraMotion)}.`;
    const wanT2v = await generateFreeWanT2vVideo({
      prompt: t2vPrompt.slice(0, 520),
      negativePrompt: params.negativePrompt,
      aspectRatio: params.aspectRatio,
      durationSec: 4.0,
      seed,
      timeoutMs: Math.min(72_000, timeoutMs),
    });
    if (wanT2v.videoUrl) {
      return {
        videoUrl: wanT2v.videoUrl,
        modelName: wanT2v.modelName,
      };
    }
    wanQuotaHit = wanT2v.quotaExceeded;
  }

  // Step B: Secondary — Photorealistic seed + Wan 2.2 / Wan 2.1 I2V multi-space rotation
  let seedImageUrl = params.seedImageUrl || null;
  if (!wanQuotaHit) {
    if (!seedImageUrl) {
      seedImageUrl = await generateFreeFluxSeedImage({
        prompt,
        aspectRatio: params.aspectRatio,
        seed: seed + 59,
        timeoutMs: Math.min(28_000, timeoutMs),
      });

      if (seedImageUrl && params.verifySeedImage) {
        const check: { ok: boolean; refinedPrompt?: string } = await params
          .verifySeedImage(seedImageUrl)
          .catch(() => ({ ok: true }));
        if (!check.ok) {
          const retryPrompt = check.refinedPrompt
            ? `${check.refinedPrompt}. ${prompt}`.slice(0, 520)
            : `Authentic real-world 35mm documentary photograph strictly depicting ${params.focalSubject || params.sceneTitle || params.projectTitle || 'the topic'}, no illustration, no cartoon. ${prompt}`.slice(0, 520);
          const retriedUrl = await generateFreeFluxSeedImage({
            prompt: retryPrompt,
            aspectRatio: params.aspectRatio,
            seed: seed + 733,
            timeoutMs: Math.min(28_000, timeoutMs),
          });
          if (retriedUrl) {
            seedImageUrl = retriedUrl;
          }
        }
      }
    }

    if (seedImageUrl) {
      const wanI2vPrompt = `Dynamic live-action continuous motion: ${formatHiggsfieldCameraCue(params.cameraMotion)}. ${params.focalSubject || params.sceneTitle || ''}. Real-world physical motion, natural wind, moving figures or environment, lifelike 35mm film realism.`;
      const wanResult = await generateFreeWanVideoFromImage({
        imageUrl: seedImageUrl,
        prompt: wanI2vPrompt.slice(0, 440),
        negativePrompt: params.negativePrompt,
        aspectRatio: params.aspectRatio,
        durationSec: 4.0,
        seed,
        timeoutMs: Math.min(68_000, timeoutMs),
      });
      if (wanResult?.videoUrl) {
        return {
          videoUrl: wanResult.videoUrl,
          modelName: wanResult.modelName,
        };
      }
    }

    // Step C: Fallback to open LTX-2.5 / LTX-Video T2V Spaces if Wan Spaces failed
    for (const space of HF_LTX_SPACES) {
      const res = await callGradioEndpoint({
        spaceUrl: space.url,
        endpoint: space.endpoint,
        data: buildLtxSpacePayload({
          space,
          prompt,
          negativePrompt: params.negativePrompt || '',
          width,
          height,
          durationSec: 3,
        }),
        timeoutMs: Math.min(55_000, timeoutMs),
      });
      if (res.mediaUrl) {
        return {
          videoUrl: res.mediaUrl,
          modelName: space.modelLabel,
        };
      }
      if (res.quotaExceeded) {
        break;
      }
    }
  }

  // Step D: Browser fallback through server relay
  if (typeof window !== 'undefined' && params.allowServerProxyFallback !== false) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), timeoutMs + 15_000);
      try {
        const res = await fetch('/api/agents/generate-ai-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ac.signal,
          body: JSON.stringify({
            masterPrompt: params.masterPrompt,
            negativePrompt: params.negativePrompt,
            cameraMotion: params.cameraMotion,
            lightingMood: params.lightingMood,
            focalSubject: params.focalSubject,
            projectTitle: params.projectTitle,
            subjectKeywords: params.subjectKeywords,
            sceneTitle: params.sceneTitle,
            narration: params.narration,
            aspectRatio: params.aspectRatio,
            seed,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            videoUrl?: string;
            modelName?: string;
          };
          if (data.videoUrl) {
            return {
              videoUrl: data.videoUrl,
              modelName: data.modelName || 'Wan 2.2 (Free Open AI)',
            };
          }
        }
      } finally {
        clearTimeout(t);
      }
    } catch {
      // Fall through cleanly
    }
  }

  return null;
}

export const generateFreeWanAiVideo = generateFreeHiggsfieldAiVideo;
