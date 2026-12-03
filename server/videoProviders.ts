import path from 'path';
import type {
  AspectRatio,
  ScenePromptAsset,
  ServerCapabilities,
  VideoProvider,
} from '../src/types/pipeline.ts';
import { checkFfmpegAvailable, probeMediaDuration, renderMotionClip } from './ffmpegEngine.ts';

export async function getServerCapabilities(): Promise<ServerCapabilities> {
  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  const ffmpegAvailable = isVercel ? false : await checkFfmpegAvailable();
  const serverlessMode = isVercel || !ffmpegAvailable;
  const videoPipelineAvailable = ffmpegAvailable || serverlessMode;
  const fallbackEngineLabel = ffmpegAvailable ? 'FFmpeg' : 'Browser Canvas';

  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    ffmpegAvailable,
    serverlessMode,
    providers: {
      'motion-synthesis': {
        available: videoPipelineAvailable,
        label: ffmpegAvailable ? 'FFmpeg Motion Synthesis' : 'Browser Motion Synthesis',
        freeTier: 'Free · Built-in',
        note: ffmpegAvailable
          ? 'Automatic zero-key video rendering from Asset Agent plates'
          : 'Automatic zero-key browser Canvas + WebAudio video rendering',
      },
      haiper: {
        available: videoPipelineAvailable,
        label: 'Haiper AI',
        freeTier: 'Free',
        webUrl: 'https://haiper.ai',
        note: `Free web tool · Prompt Pack + instant ${fallbackEngineLabel} fallback or clip import`,
      },
      pixverse: {
        available: videoPipelineAvailable,
        label: 'PixVerse',
        freeTier: 'Free',
        webUrl: 'https://app.pixverse.ai',
        note: `Free web tool · Prompt Pack + instant ${fallbackEngineLabel} fallback or clip import`,
      },
      ltx: {
        available: videoPipelineAvailable,
        label: 'LTX Studio',
        freeTier: 'Free',
        webUrl: 'https://ltx.studio',
        note: `Free web tool · Prompt Pack + instant ${fallbackEngineLabel} fallback or clip import`,
      },
      pika: {
        available: videoPipelineAvailable,
        label: 'Pika',
        freeTier: 'Free · Limited',
        webUrl: 'https://pika.art',
        note: `Free web tier · Prompt Pack + instant ${fallbackEngineLabel} fallback or clip import`,
      },
      hailuo: {
        available: videoPipelineAvailable,
        label: 'Hailuo AI',
        freeTier: 'Free · Limited',
        webUrl: 'https://hailuoai.video',
        note: `Free web tier · Prompt Pack + instant ${fallbackEngineLabel} fallback or clip import`,
      },
      kling: {
        available: videoPipelineAvailable,
        label: 'Kling AI',
        freeTier: 'Free · Limited credits',
        webUrl: 'https://klingai.com',
        note: `Free credit tier · Prompt Pack + instant ${fallbackEngineLabel} fallback or clip import`,
      },
    },
  };
}

export interface GenerateSceneVideoParams {
  provider: VideoProvider;
  asset: ScenePromptAsset;
  runDir: string;
  durationSec: number;
  aspectRatio: AspectRatio;
}

export interface GeneratedSceneVideoResult {
  videoFile: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  sourceType: 'ffmpeg-motion' | 'uploaded-clip';
}

export async function generateSceneVideoClip(
  params: GenerateSceneVideoParams
): Promise<GeneratedSceneVideoResult> {
  const { asset, runDir, durationSec, aspectRatio } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const videoFile = `scene_${String(asset.sceneNumber).padStart(2, '0')}.mp4`;
  const outputPath = path.join(runDir, videoFile);
  const imagePath = path.join(runDir, asset.keyframeFile);

  // Automatic zero-API-key rendering using built-in FFmpeg Motion Synthesis.
  // Users can also upload clips generated on Haiper/PixVerse/LTX/Pika/Hailuo/Kling to replace any scene.
  await renderMotionClip({
    imagePath,
    outputPath,
    durationSec,
    width,
    height,
    cameraMotion: asset.cameraMotion,
  });

  const actualDuration = await probeMediaDuration(outputPath);
  return {
    videoFile,
    durationSec: Number(actualDuration.toFixed(2)),
    width,
    height,
    fps: 30,
    sourceType: 'ffmpeg-motion',
  };
}
