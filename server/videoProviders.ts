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
  stitchSceneSubclipsWithXfade,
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
        note: `Automatic hand-drawn 2D character animation + video + still images (${fallbackEngineLabel})`,
      },
      'motion-synthesis': {
        available: videoPipelineAvailable,
        label: ffmpegAvailable ? 'Free Stock Video + Stills + FFmpeg' : 'Free Stock Video + Stills + AI Canvas',
        freeTier: 'Free · Built-in',
        note: 'Automatic free Wikimedia/NASA stock video + still photos + animation',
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
  sourceType: 'ffmpeg-motion' | 'stock-video' | 'ai-animation' | '2d-character' | 'mixed-media' | 'uploaded-clip';
}

export async function generateSceneVideoClip(
  params: GenerateSceneVideoParams
): Promise<GeneratedSceneVideoResult> {
  const { asset, scene, projectTitle, runDir, durationSec, aspectRatio } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const nn = String(asset.sceneNumber).padStart(2, '0');
  const videoFile = `scene_${nn}.mp4`;
  const outputPath = path.join(runDir, videoFile);
  const imagePath = path.join(runDir, asset.keyframeFile);

  const has2d = Boolean(asset.characterScene && scene);
  let resolvedStillPath: string | null = null;
  if (asset.stillImageFile) {
    const candidate = path.join(runDir, asset.stillImageFile);
    try {
      await fs.access(candidate);
      resolvedStillPath = candidate;
    } catch {
      resolvedStillPath = null;
    }
  } else if (!has2d) {
    try {
      await fs.access(imagePath);
      resolvedStillPath = imagePath;
    } catch {
      resolvedStillPath = null;
    }
  }
  const hasStill = Boolean(resolvedStillPath);

  const tmpStockPath = path.join(runDir, `stock_${nn}.bin`);
  const frameDir = path.join(runDir, `frames_${nn}`);
  const part2dPath = path.join(runDir, `part_${nn}_2d.mp4`);
  const partVidPath = path.join(runDir, `part_${nn}_vid.mp4`);
  const partStillPath = path.join(runDir, `part_${nn}_still.mp4`);

  const xfade = 0.35;
  const renderedParts: Array<{ kind: '2d' | 'video' | 'still'; path: string; durationSec: number }> = [];

  try {
    let downloadedVideo = false;
    if (asset.stockVideoUrl) {
      downloadedVideo = await downloadStockVideoFile(asset.stockVideoUrl, tmpStockPath);
    }

    const plannedWithVideo = (has2d ? 1 : 0) + (downloadedVideo ? 1 : 0) + (hasStill ? 1 : 0);
    let vidPart: { kind: 'video'; path: string; durationSec: number } | null = null;

    if (downloadedVideo) {
      const targetVidDur =
        plannedWithVideo >= 3
          ? Math.max(1.2, (durationSec + xfade * 2) * 0.32)
          : plannedWithVideo === 2
            ? Math.max(1.2, (durationSec + xfade) * 0.46)
            : durationSec;
      try {
        await renderStockVideoClip({
          stockVideoPath: tmpStockPath,
          outputPath: partVidPath,
          durationSec: targetVidDur,
          width,
          height,
          skipFade: plannedWithVideo > 1,
        });
        vidPart = { kind: 'video', path: partVidPath, durationSec: targetVidDur };
      } catch {
        vidPart = null;
      }
    }

    const activeCount = (has2d ? 1 : 0) + (vidPart ? 1 : 0) + (hasStill ? 1 : 0);
    let char2dPart: { kind: '2d'; path: string; durationSec: number } | null = null;
    if (has2d && scene) {
      const target2dDur =
        activeCount >= 3
          ? Math.max(1.2, (durationSec + xfade * 2) * 0.42)
          : activeCount === 2
            ? Math.max(1.2, (durationSec + xfade) * 0.54)
            : durationSec;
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
          outputPath: part2dPath,
          durationSec: target2dDur,
          width,
          height,
          cameraMotion: asset.cameraMotion,
          skipFade: activeCount > 1,
        });
        char2dPart = { kind: '2d', path: part2dPath, durationSec: target2dDur };
      } catch {
        char2dPart = null;
      }
    }

    let stillPart: { kind: 'still'; path: string; durationSec: number } | null = null;
    if (hasStill && resolvedStillPath) {
      const preCount = (char2dPart ? 1 : 0) + (vidPart ? 1 : 0) + 1;
      let targetStillDur = durationSec;
      if (preCount >= 3 && char2dPart && vidPart) {
        targetStillDur = Math.max(1.2, durationSec + xfade * 2 - char2dPart.durationSec - vidPart.durationSec);
      } else if (preCount === 2 && char2dPart) {
        targetStillDur = Math.max(1.2, durationSec + xfade - char2dPart.durationSec);
      } else if (preCount === 2 && vidPart) {
        targetStillDur = Math.max(1.2, durationSec + xfade - vidPart.durationSec);
      }

      try {
        await renderMotionClip({
          imagePath: resolvedStillPath,
          outputPath: partStillPath,
          durationSec: targetStillDur,
          width,
          height,
          cameraMotion: asset.cameraMotion,
          skipFade: preCount > 1,
        });
        stillPart = { kind: 'still', path: partStillPath, durationSec: targetStillDur };
      } catch {
        stillPart = null;
      }
    }

    if (char2dPart) renderedParts.push(char2dPart);
    if (vidPart) renderedParts.push(vidPart);
    if (stillPart) renderedParts.push(stillPart);

    if (renderedParts.length >= 2) {
      await stitchSceneSubclipsWithXfade({
        clips: renderedParts.map((p) => ({ path: p.path, durationSec: p.durationSec })),
        outputPath,
        xfadeSec: xfade,
      });
    } else if (renderedParts.length === 1) {
      await fs.copyFile(renderedParts[0].path, outputPath);
    } else {
      await renderMotionClip({
        imagePath,
        outputPath,
        durationSec,
        width,
        height,
        cameraMotion: asset.cameraMotion,
      });
    }
  } finally {
    await fs.unlink(tmpStockPath).catch(() => {});
    await fs.rm(frameDir, { recursive: true, force: true }).catch(() => {});
    await fs.unlink(part2dPath).catch(() => {});
    await fs.unlink(partVidPath).catch(() => {});
    await fs.unlink(partStillPath).catch(() => {});
  }

  const actualDuration = await probeMediaDuration(outputPath);
  const sourceType: GeneratedSceneVideoResult['sourceType'] =
    renderedParts.length >= 2
      ? 'mixed-media'
      : renderedParts[0]?.kind === '2d'
        ? '2d-character'
        : renderedParts[0]?.kind === 'video'
          ? 'stock-video'
          : 'ffmpeg-motion';

  return {
    videoFile,
    durationSec: Number(actualDuration.toFixed(2)),
    width,
    height,
    fps: 30,
    sourceType,
  };
}
