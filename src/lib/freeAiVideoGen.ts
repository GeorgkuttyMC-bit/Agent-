import type { AspectRatio, CameraMotion } from '../types/pipeline';

interface LtxSpaceConfig {
  url: string;
  extraArgs: unknown[];
}

const HF_LTX_SPACES: LtxSpaceConfig[] = [
  { url: 'https://lightricks-ltx-video-distilled.hf.space', extraArgs: [] },
  { url: 'https://deeprat-ltx-video-zerogpu-optimized.hf.space', extraArgs: [false] },
];

const CAMERA_PROMPT_CUES: Record<CameraMotion, string> = {
  'dolly-zoom': 'smooth cinematic dolly push-in with subtle optical depth perspective',
  'orbit-360': 'smooth orbital arc camera circling the central subject',
  'crane-up': 'sweeping crane-up reveal rising smoothly over the environment',
  'crash-zoom': 'dynamic fast zoom pushing toward the central subject',
  'bullet-time': 'fluid orbital camera sweep around frozen motion',
  'handheld-cinema': '35mm documentary camera with gentle organic breathing',
  'zoom-in': 'slow cinematic dolly push-in toward the focal subject',
  'zoom-out': 'slow sweeping pull-out revealing the full environment',
  'pan-left': 'smooth horizontal pan left across the scene',
  'pan-right': 'smooth horizontal pan right across the scene',
  drift: 'smooth floating gimbal drift across the atmosphere',
};

const STRICT_NEGATIVE_TERMS =
  'off-topic, unrelated scenery, generic city, random stock scene, picture frame, monitor border, tv screen, collage, split screen, black bars, letterbox, border, worst quality, inconsistent motion, blurry, jittery, distorted, cartoon, watermark, text, subtitle, caption';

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

  // Place concrete subject & scene action first so diffusion attention locks strictly to content
  const parts = [
    subjectAnchor ? `Subject: ${subjectAnchor}.` : '',
    sceneFocus ? `Scene action: ${sceneFocus}.` : '',
    params.masterPrompt,
    `Camera: ${camCue}.`,
    params.lightingMood ? `Lighting: ${params.lightingMood}.` : '',
    'Full-frame edge-to-edge live-action photorealistic 35mm cinema film, natural motion physics, zero borders, no text overlay.',
  ].filter(Boolean);

  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 520);
}

interface GradioVideoOutput {
  video?: {
    url?: string;
    path?: string;
  };
}

function parseGradioCompletedEvent(sseText: string): string | null {
  const lines = sseText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === 'event: complete') {
      const dataLine = lines[i + 1]?.trim();
      if (dataLine && dataLine.startsWith('data:')) {
        try {
          const payload = JSON.parse(dataLine.slice(5).trim()) as unknown[];
          const first = payload?.[0] as GradioVideoOutput | undefined;
          if (first?.video?.url && /^https:\/\/[a-z0-9.-]+\.hf\.space\//i.test(first.video.url)) {
            return first.video.url;
          }
        } catch {
          return null;
        }
      }
    }
    if (line === 'event: error') {
      return null;
    }
  }
  return null;
}

export interface FreeAiVideoResult {
  videoUrl: string;
  modelName: string;
}

async function callLtxSpaceTextToVideo(params: {
  space: LtxSpaceConfig;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  durationSec: number;
  timeoutMs: number;
}): Promise<string | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), params.timeoutMs);
  try {
    const neg = [params.negativePrompt?.trim(), STRICT_NEGATIVE_TERMS]
      .filter(Boolean)
      .join(', ')
      .slice(0, 320);

    const postRes = await fetch(`${params.space.url}/gradio_api/call/text_to_video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ac.signal,
      body: JSON.stringify({
        data: [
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
          ...params.space.extraArgs,
        ],
      }),
    });
    if (!postRes.ok) return null;
    const postJson = (await postRes.json()) as { event_id?: string };
    if (!postJson.event_id) return null;

    const sseRes = await fetch(
      `${params.space.url}/gradio_api/call/text_to_video/${encodeURIComponent(postJson.event_id)}`,
      { signal: ac.signal }
    );
    if (!sseRes.ok) return null;
    const sseText = await sseRes.text();
    return parseGradioCompletedEvent(sseText);
  } catch {
    return null;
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
  const cleanPrompt = `${params.prompt}, full frame edge to edge cinematic wide shot, photorealistic, zero borders, zero text`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 360);
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${width}&height=${height}&nologo=true&seed=${Math.abs(params.seed) || 1}`;
}

/**
 * Generates an actual AI diffusion video clip via free, unauthenticated
 * Hugging Face ZeroGPU LTX-Video Distilled Spaces anchored strictly to scene content.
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

  const timeoutMs = params.timeoutMs ?? 45_000;

  for (const space of HF_LTX_SPACES) {
    const videoUrl = await callLtxSpaceTextToVideo({
      space,
      prompt,
      negativePrompt: params.negativePrompt || '',
      width,
      height,
      durationSec: 2,
      timeoutMs,
    });
    if (videoUrl) {
      return {
        videoUrl,
        modelName: 'LTX-Video Distilled (Free Open AI)',
      };
    }
  }

  // In browser environments, fall back to the server relay if direct browser calls to HF Space were blocked
  if (typeof window !== 'undefined' && params.allowServerProxyFallback !== false) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), timeoutMs + 5000);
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
