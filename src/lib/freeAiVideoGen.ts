import type { AspectRatio, CameraMotion } from '../types/pipeline';

interface LtxSpaceConfig {
  url: string;
  endpoint: 'text_to_video' | 'run' | 'generate_video';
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

interface GradioVideoOutput {
  video?: {
    url?: string;
    path?: string;
  };
  url?: string;
}

function parseGradioCompletedEvent(sseText: string): {
  videoUrl: string | null;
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
          const first = payload?.[0] as GradioVideoOutput | string | undefined;
          const candidateUrl =
            typeof first === 'string'
              ? first
              : first?.video?.url || first?.url;
          if (candidateUrl && /^https:\/\/[a-z0-9.-]+\.hf\.space\//i.test(candidateUrl)) {
            return { videoUrl: candidateUrl, quotaExceeded: false };
          }
        } catch {
          return { videoUrl: null, quotaExceeded: false };
        }
      }
    }
    if (line === 'event: error') {
      const dataLine = lines[i + 1]?.trim() || '';
      if (/zerogpu|quota|exceeded|limit/i.test(dataLine)) {
        quotaExceeded = true;
      }
      return { videoUrl: null, quotaExceeded };
    }
  }
  return { videoUrl: null, quotaExceeded };
}

export interface FreeAiVideoResult {
  videoUrl: string;
  modelName: string;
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

  // lightricks-ltx-2-5 (/run) & upsampler-ltx-2-5 (/generate_video) expect 10 args; chopperblu expects 9 args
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

async function callLtxSpaceTextToVideo(params: {
  space: LtxSpaceConfig;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  durationSec: number;
  timeoutMs: number;
}): Promise<{ videoUrl: string | null; quotaExceeded: boolean }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), params.timeoutMs);
  try {
    const apiBase = `${params.space.url}/gradio_api/call/${params.space.endpoint}`;
    const postRes = await fetch(apiBase, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ac.signal,
      body: JSON.stringify({
        data: buildLtxSpacePayload(params),
      }),
    });
    if (!postRes.ok) {
      return { videoUrl: null, quotaExceeded: postRes.status === 429 };
    }
    const postJson = (await postRes.json()) as { event_id?: string };
    if (!postJson.event_id) return { videoUrl: null, quotaExceeded: false };

    const sseRes = await fetch(`${apiBase}/${encodeURIComponent(postJson.event_id)}`, {
      signal: ac.signal,
    });
    if (!sseRes.ok) return { videoUrl: null, quotaExceeded: false };
    const sseText = await sseRes.text();
    return parseGradioCompletedEvent(sseText);
  } catch {
    return { videoUrl: null, quotaExceeded: false };
  } finally {
    clearTimeout(timer);
  }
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
 * Generates an actual photorealistic AI diffusion video clip via free, unauthenticated
 * Hugging Face ZeroGPU LTX-Video Distilled / LTX-2.5 Spaces anchored strictly to scene content.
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
  timeoutMs?: number;
  allowServerProxyFallback?: boolean;
}): Promise<FreeAiVideoResult | null> {
  // Exact 16:9 / 9:16 dimensions aligned to multiples of 32 for LTX-Video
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

  const timeoutMs = params.timeoutMs ?? 85_000;

  for (const space of HF_LTX_SPACES) {
    const res = await callLtxSpaceTextToVideo({
      space,
      prompt,
      negativePrompt: params.negativePrompt || '',
      width,
      height,
      durationSec: 2,
      timeoutMs,
    });
    if (res.videoUrl) {
      return {
        videoUrl: res.videoUrl,
        modelName: space.modelLabel,
      };
    }
    if (res.quotaExceeded) {
      // ZeroGPU quota applies per egress IP; break immediately so browser or fallback takes over without stalls
      break;
    }
  }

  // In browser environments, fall back to the server relay if direct browser calls to HF Space hit CORS/quota
  if (typeof window !== 'undefined' && params.allowServerProxyFallback !== false) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), timeoutMs + 8000);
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
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { videoUrl?: string; modelName?: string };
          if (data.videoUrl) {
            return {
              videoUrl: data.videoUrl,
              modelName: data.modelName || 'LTX-Video Distilled (Free Open AI)',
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
