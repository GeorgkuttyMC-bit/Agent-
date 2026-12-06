import type { AspectRatio, CameraMotion } from '../types/pipeline';

const HF_LTX_SPACES = [
  'https://lightricks-ltx-video-distilled.hf.space',
  'https://deeprat-ltx-video-zerogpu-optimized.hf.space',
];

const CAMERA_PROMPT_CUES: Record<CameraMotion, string> = {
  'dolly-zoom': 'cinematic Dolly Zoom Vertigo effect pushing camera forward while widening optical lens',
  'orbit-360': 'smooth 360-degree orbital arc camera circling the subject',
  'crane-up': 'sweeping cinematic crane-up aerial reveal tilting smoothly',
  'crash-zoom': 'dramatic fast Crash Zoom snapping toward the central subject',
  'bullet-time': 'bullet-time frozen-moment orbital camera sweep with ultra-smooth motion',
  'handheld-cinema': '35mm handheld documentary cinema camera with subtle organic breathing',
  'zoom-in': 'slow cinematic dolly push-in toward the focal subject',
  'zoom-out': 'slow sweeping dolly pull-out revealing the full environment',
  'pan-left': 'smooth horizontal dolly pan left across the scene',
  'pan-right': 'smooth horizontal dolly pan right across the scene',
  drift: 'floating gimbal Steadicam drift through the atmosphere',
};

export function formatHiggsfieldCameraCue(motion: CameraMotion): string {
  return CAMERA_PROMPT_CUES[motion] || CAMERA_PROMPT_CUES['zoom-in'];
}

export function buildHiggsfieldDiffusionPrompt(params: {
  masterPrompt: string;
  cameraMotion: CameraMotion;
  lightingMood?: string;
  focalSubject?: string;
}): string {
  const camCue = formatHiggsfieldCameraCue(params.cameraMotion);
  const parts = [
    params.focalSubject ? `${params.focalSubject}.` : '',
    params.masterPrompt,
    `Camera movement: ${camCue}.`,
    params.lightingMood ? `Lighting: ${params.lightingMood}.` : '',
    'Photorealistic live-action 35mm cinema film, natural physics, crisp detail, shallow depth of field.',
  ].filter(Boolean);
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 480);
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
          if (first?.video?.url && /^https:\/\/[a-z0-9-]+\.hf\.space\//i.test(first.video.url)) {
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
  spaceUrl: string;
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
    const postRes = await fetch(`${params.spaceUrl}/gradio_api/call/text_to_video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ac.signal,
      body: JSON.stringify({
        data: [
          params.prompt,
          params.negativePrompt || 'worst quality, inconsistent motion, blurry, jittery, distorted, cartoon, watermark, text',
          '',
          '',
          params.height,
          params.width,
          'text-to-video',
          params.durationSec,
          9,
          42,
          true,
          1,
          false,
        ],
      }),
    });
    if (!postRes.ok) return null;
    const postJson = (await postRes.json()) as { event_id?: string };
    if (!postJson.event_id) return null;

    const sseRes = await fetch(
      `${params.spaceUrl}/gradio_api/call/text_to_video/${encodeURIComponent(postJson.event_id)}`,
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

/**
 * Generates an actual AI diffusion video clip via free, unauthenticated, CORS-enabled
 * Hugging Face ZeroGPU LTX-Video Distilled Spaces (Higgsfield-style prompt + camera physics).
 * Silently returns null if free ZeroGPU quota is busy or times out so local 3D/cinema rendering seamlessly covers the scene.
 */
export async function generateFreeHiggsfieldAiVideo(params: {
  masterPrompt: string;
  negativePrompt?: string;
  cameraMotion: CameraMotion;
  lightingMood?: string;
  focalSubject?: string;
  aspectRatio: AspectRatio;
  timeoutMs?: number;
}): Promise<FreeAiVideoResult | null> {
  const width = params.aspectRatio === '16:9' ? 512 : 320;
  const height = params.aspectRatio === '16:9' ? 320 : 512;
  const prompt = buildHiggsfieldDiffusionPrompt({
    masterPrompt: params.masterPrompt,
    cameraMotion: params.cameraMotion,
    lightingMood: params.lightingMood,
    focalSubject: params.focalSubject,
  });

  const timeoutMs = params.timeoutMs ?? 24_000;

  for (const spaceUrl of HF_LTX_SPACES) {
    const videoUrl = await callLtxSpaceTextToVideo({
      spaceUrl,
      prompt,
      negativePrompt: params.negativePrompt || '',
      width,
      height,
      durationSec: 1.5,
      timeoutMs,
    });
    if (videoUrl) {
      return {
        videoUrl,
        modelName: 'LTX-Video Distilled (Free Open AI)',
      };
    }
  }

  return null;
}
