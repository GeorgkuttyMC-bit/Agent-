import fs from 'fs/promises';
import path from 'path';
import type {
  AspectRatio,
  ScenePromptAsset,
  ServerCapabilities,
  StoryboardScene,
  VideoProvider,
} from '../src/types/pipeline.ts';
import {
  checkFfmpegAvailable,
  probeMediaDuration,
  renderCharacterCelClip,
  renderMotionClip,
  renderStockVideoClip,
} from './ffmpegEngine.ts';
import { renderCharacter2dCelFrames } from './svgRenderer.ts';

const ALLOWED_VIDEO_HOSTS = new Set(['upload.wikimedia.org', 'images-assets.nasa.gov']);

function isAllowedVideoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_VIDEO_HOSTS.has(host) || host.endsWith('.wikimedia.org');
  } catch {
    return false;
  }
}

async function downloadStockVideoFile(url: string, destPath: string): Promise<boolean> {
  if (!isAllowedVideoUrl(url)) return false;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SceneFlowStudio/1.0 (https://sceneflow.local)' },
      signal: ac.signal,
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 10_000 || buf.length > 26_000_000) return false;
    await fs.writeFile(destPath, buf);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function getServerCapabilities(): Promise<ServerCapabilities> {
  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  const ffmpegAvailable = isVercel ? false : await checkFfmpegAvailable();
  const serverlessMode = isVercel || !ffmpegAvailable;
  const videoPipelineAvailable = ffmpegAvailable || serverlessMode;
  const fallbackEngineLabel = ffmpegAvailable ? 'FFmpeg 2D' : 'Browser 2D Canvas';

  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    ffmpegAvailable,
    serverlessMode,
    providers: {
      'character-2d': {
        available: videoPipelineAvailable,
        label: '2D Drawn Character Animation',
        freeTier: 'Free · Built-in',
        note: `Automatic hand-drawn 2D character animation (${fallbackEngineLabel}) + 1s cinematic poster`,
      },
      'motion-synthesis': {
        available: videoPipelineAvailable,
        label: ffmpegAvailable ? 'Free Stock Video + FFmpeg Animation' : 'Free Stock Video + AI Canvas Animation',
        freeTier: 'Free · Built-in',
        note: 'Automatic free Wikimedia/NASA stock video + multi-layer animation',
      },
      wick: {
        available: videoPipelineAvailable,
        label: 'Wick Editor',
        freeTier: '100% Free · Browser',
        webUrl: 'https://www.wickeditor.com/editor/',
        note: `Open-source web 2D animation studio · SVG export + ${fallbackEngineLabel} fallback`,
      },
      animaker: {
        available: videoPipelineAvailable,
        label: 'Animaker',
        freeTier: 'Free Tier · Web',
        webUrl: 'https://www.animaker.com',
        note: `Free online 2D character video maker · Prompts + ${fallbackEngineLabel} fallback`,
      },
      pencil2d: {
        available: videoPipelineAvailable,
        label: 'Pencil2D',
        freeTier: '100% Free · App',
        webUrl: 'https://www.pencil2d.org',
        note: `Free open-source desktop 2D hand-drawn animation app · Prompts + ${fallbackEngineLabel}`,
      },
      opentoonz: {
        available: videoPipelineAvailable,
        label: 'OpenToonz',
        freeTier: '100% Free · App',
        webUrl: 'https://opentoonz.github.io/e/',
        note: `Free 2D cel animation studio software · Prompts + ${fallbackEngineLabel}`,
      },
      canva: {
        available: videoPipelineAvailable,
        label: 'Canva Video',
        freeTier: 'Free Tier · Web/App',
        webUrl: 'https://www.canva.com',
        note: `Free 2D illustrated video maker · Prompts + ${fallbackEngineLabel}`,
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
  scene?: StoryboardScene;
  projectTitle?: string;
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
  sourceType: 'ffmpeg-motion' | 'stock-video' | 'ai-animation' | '2d-character' | 'uploaded-clip';
}

export async function generateSceneVideoClip(
  params: GenerateSceneVideoParams
): Promise<GeneratedSceneVideoResult> {
  const { asset, scene, projectTitle, runDir, durationSec, aspectRatio } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const videoFile = `scene_${String(asset.sceneNumber).padStart(2, '0')}.mp4`;
  const outputPath = path.join(runDir, videoFile);
  const imagePath = path.join(runDir, asset.keyframeFile);

  let usedStockVideo = false;
  if (asset.stockVideoUrl) {
    const tmpStockPath = path.join(runDir, `stock_${String(asset.sceneNumber).padStart(2, '0')}.bin`);
    const ok = await downloadStockVideoFile(asset.stockVideoUrl, tmpStockPath);
    if (ok) {
      try {
        await renderStockVideoClip({
          stockVideoPath: tmpStockPath,
          outputPath,
          durationSec,
          width,
          height,
        });
        usedStockVideo = true;
      } catch {
        usedStockVideo = false;
      } finally {
        await fs.unlink(tmpStockPath).catch(() => {});
      }
    }
  }

  let usedCharacter2d = false;
  if (!usedStockVideo && asset.characterScene && scene) {
    const frameDir = path.join(runDir, `frames_${String(asset.sceneNumber).padStart(2, '0')}`);
    try {
      await renderCharacter2dCelFrames({
        frameDir,
        frameCount: 16,
        keyframeParams: {
          scene,
          projectTitle: projectTitle || 'SceneFlow Production',
          aspectRatio,
          colorPalette: asset.colorPalette,
          layoutVariant: asset.layoutVariant,
          artStyle: asset.artStyle,
          characterScene: asset.characterScene,
          animationPlan: asset.animationPlan,
        },
      });
      await renderCharacterCelClip({
        frameDir,
        outputPath,
        durationSec,
        width,
        height,
        cameraMotion: asset.cameraMotion,
      });
      usedCharacter2d = true;
    } catch {
      usedCharacter2d = false;
    } finally {
      await fs.rm(frameDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (!usedStockVideo && !usedCharacter2d) {
    await renderMotionClip({
      imagePath,
      outputPath,
      durationSec,
      width,
      height,
      cameraMotion: asset.cameraMotion,
    });
  }

  const actualDuration = await probeMediaDuration(outputPath);
  return {
    videoFile,
    durationSec: Number(actualDuration.toFixed(2)),
    width,
    height,
    fps: 30,
    sourceType: usedStockVideo ? 'stock-video' : usedCharacter2d ? '2d-character' : 'ffmpeg-motion',
  };
}
