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
import { renderCharacter3dCelFrames } from './svgRenderer.ts';

import { generateFreeHiggsfieldAiVideo } from '../src/lib/freeAiVideoGen.ts';

const ALLOWED_VIDEO_HOSTS = new Set(['upload.wikimedia.org', 'images-assets.nasa.gov']);

function isAllowedVideoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      ALLOWED_VIDEO_HOSTS.has(host) ||
      host.endsWith('.wikimedia.org') ||
      host.endsWith('.hf.space')
    );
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
  const fallbackEngineLabel = ffmpegAvailable ? 'FFmpeg AI Cinema' : 'AI Video Canvas';

  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    ffmpegAvailable,
    serverlessMode,
    providers: {
      higgsfield: {
        available: videoPipelineAvailable,
        label: 'Higgsfield-Style Cinema AI (Free LTX-Video)',
        freeTier: 'Free · Open AI',
        webUrl: 'https://higgsfield.ai',
        note: `Free open-weights LTX-Video AI diffusion + Higgsfield camera presets + 3D PBR fallback (${fallbackEngineLabel})`,
      },
      'ai-generated': {
        available: videoPipelineAvailable,
        label: 'AI Generated Video',
        freeTier: 'Free · Built-in',
        note: `Automatic LTX-Video AI diffusion + free Wikimedia/NASA stock footage + photographic stills (${fallbackEngineLabel})`,
      },
      haiper: {
        available: videoPipelineAvailable,
        label: 'Haiper AI',
        freeTier: 'Free',
        webUrl: 'https://haiper.ai',
        note: `Free AI video studio · Prompt Pack + instant ${fallbackEngineLabel} synthesis or clip import`,
      },
      pixverse: {
        available: videoPipelineAvailable,
        label: 'PixVerse',
        freeTier: 'Free',
        webUrl: 'https://app.pixverse.ai',
        note: `Free AI video studio · Prompt Pack + instant ${fallbackEngineLabel} synthesis or clip import`,
      },
      ltx: {
        available: videoPipelineAvailable,
        label: 'LTX Studio',
        freeTier: 'Free',
        webUrl: 'https://ltx.studio',
        note: `Free AI video studio · Prompt Pack + instant ${fallbackEngineLabel} synthesis or clip import`,
      },
      pika: {
        available: videoPipelineAvailable,
        label: 'Pika',
        freeTier: 'Free · Limited',
        webUrl: 'https://pika.art',
        note: `Free AI video tier · Prompt Pack + instant ${fallbackEngineLabel} synthesis or clip import`,
      },
      hailuo: {
        available: videoPipelineAvailable,
        label: 'Hailuo AI',
        freeTier: 'Free · Limited',
        webUrl: 'https://hailuoai.video',
        note: `Free AI video tier · Prompt Pack + instant ${fallbackEngineLabel} synthesis or clip import`,
      },
      kling: {
        available: videoPipelineAvailable,
        label: 'Kling AI',
        freeTier: 'Free · Limited credits',
        webUrl: 'https://klingai.com',
        note: `Free credit tier · Prompt Pack + instant ${fallbackEngineLabel} synthesis or clip import`,
      },
      'motion-synthesis': {
        available: videoPipelineAvailable,
        label: ffmpegAvailable ? 'Free Stock Video + Stills + FFmpeg' : 'Free Stock Video + Stills + AI Canvas',
        freeTier: 'Free · Built-in',
        note: 'Automatic free Wikimedia/NASA stock video + still photos + AI camera motion',
      },
      'character-3d': {
        available: videoPipelineAvailable,
        label: '3D Character & Scene Animation',
        freeTier: 'Free · Built-in',
        note: 'Automatic procedural 3D PBR character animation + video + still images',
      },
      blender: {
        available: videoPipelineAvailable,
        label: 'Blender 3D',
        freeTier: '100% Free · App',
        webUrl: 'https://www.blender.org',
        note: 'Open-source 3D character animation & Cycles/EEVEE studio · Prompts + 3D fallback',
      },
      blockbench: {
        available: videoPipelineAvailable,
        label: 'Blockbench 3D',
        freeTier: '100% Free · Browser/App',
        webUrl: 'https://www.blockbench.net',
        note: 'Free low-poly 3D modeler & animator in browser · Prompts + 3D fallback',
      },
      spline: {
        available: videoPipelineAvailable,
        label: 'Spline 3D',
        freeTier: 'Free Tier · Web',
        webUrl: 'https://spline.design',
        note: 'Browser 3D scene design & interactive animation · Prompts + 3D fallback',
      },
      mixamo: {
        available: videoPipelineAvailable,
        label: 'Adobe Mixamo',
        freeTier: '100% Free · Web',
        webUrl: 'https://www.mixamo.com',
        note: 'Free 3D character auto-rigging & motion-capture animations · Prompts + 3D fallback',
      },
      threejs: {
        available: videoPipelineAvailable,
        label: 'Three.js Editor',
        freeTier: '100% Free · Browser',
        webUrl: 'https://threejs.org/editor/',
        note: 'Open-source WebGL 3D scene editor · Prompts + 3D fallback',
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
  sourceType: 'ffmpeg-motion' | 'stock-video' | 'ai-animation' | '3d-character' | 'mixed-media' | 'uploaded-clip';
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

  const has3d = Boolean(asset.characterScene && scene);
  let resolvedStillPath: string | null = null;
  if (asset.stillImageFile) {
    const candidate = path.join(runDir, asset.stillImageFile);
    try {
      await fs.access(candidate);
      resolvedStillPath = candidate;
    } catch {
      resolvedStillPath = null;
    }
  } else if (!has3d) {
    try {
      await fs.access(imagePath);
      resolvedStillPath = imagePath;
    } catch {
      resolvedStillPath = null;
    }
  }
  let resolvedSecondaryStillPath: string | null = null;
  if (asset.secondaryStillImageFile) {
    const candidate2 = path.join(runDir, asset.secondaryStillImageFile);
    try {
      await fs.access(candidate2);
      resolvedSecondaryStillPath = candidate2;
    } catch {
      resolvedSecondaryStillPath = null;
    }
  }
  const hasStill = Boolean(resolvedStillPath);
  const hasSecondaryStill = Boolean(resolvedSecondaryStillPath);

  const tmpStockPath = path.join(runDir, `stock_${nn}.bin`);
  const tmpAiVideoPath = path.join(runDir, `aivid_${nn}.mp4`);
  const frameDir = path.join(runDir, `frames_${nn}`);
  const part3dPath = path.join(runDir, `part_${nn}_3d.mp4`);
  const partAiVidPath = path.join(runDir, `part_${nn}_aivid.mp4`);
  const partVidPath = path.join(runDir, `part_${nn}_vid.mp4`);
  const partStillPath = path.join(runDir, `part_${nn}_still.mp4`);
  const partStill2Path = path.join(runDir, `part_${nn}_still2.mp4`);

  const xfade = 0.35;
  const renderedParts: Array<{ kind: '3d' | 'ai-video' | 'video' | 'still'; path: string; durationSec: number }> = [];

  try {
    let aiVideoUrl = asset.aiGeneratedVideoUrl;
    const shouldGenerateFreeDiffusion =
      !aiVideoUrl &&
      !has3d &&
      (params.provider === 'higgsfield' || params.provider === 'ai-generated' || params.provider === 'ltx');
    if (shouldGenerateFreeDiffusion) {
      const freeAiRes = await generateFreeHiggsfieldAiVideo({
        masterPrompt: asset.masterPrompt,
        negativePrompt: asset.negativePrompt,
        cameraMotion: asset.cameraMotion,
        lightingMood: asset.lightingMood,
        focalSubject: asset.realisticScene?.focalSubject,
        aspectRatio,
        timeoutMs: 24_000,
      }).catch(() => null);
      if (freeAiRes?.videoUrl) {
        aiVideoUrl = freeAiRes.videoUrl;
        asset.aiGeneratedVideoUrl = freeAiRes.videoUrl;
        asset.aiVideoModel = freeAiRes.modelName;
      }
    }

    const [downloadedAiVideo, downloadedVideo] = await Promise.all([
      aiVideoUrl ? downloadStockVideoFile(aiVideoUrl, tmpAiVideoPath) : Promise.resolve(false),
      asset.stockVideoUrl ? downloadStockVideoFile(asset.stockVideoUrl, tmpStockPath) : Promise.resolve(false),
    ]);

    const plannedWithVideo =
      (has3d ? 1 : 0) +
      (downloadedAiVideo ? 1 : 0) +
      (downloadedVideo ? 1 : 0) +
      (hasStill ? 1 : 0) +
      (hasSecondaryStill ? 1 : 0);

    let aiVidPart: { kind: 'ai-video'; path: string; durationSec: number } | null = null;
    if (downloadedAiVideo) {
      const targetAiDur =
        plannedWithVideo >= 3
          ? Math.max(1.2, (durationSec + xfade * 2) * 0.38)
          : plannedWithVideo === 2
            ? Math.max(1.2, (durationSec + xfade) * 0.54)
            : durationSec;
      try {
        await renderStockVideoClip({
          stockVideoPath: tmpAiVideoPath,
          outputPath: partAiVidPath,
          durationSec: targetAiDur,
          width,
          height,
          skipFade: plannedWithVideo > 1,
        });
        aiVidPart = { kind: 'ai-video', path: partAiVidPath, durationSec: targetAiDur };
      } catch {
        aiVidPart = null;
      }
    }

    let vidPart: { kind: 'video'; path: string; durationSec: number } | null = null;
    if (downloadedVideo) {
      const targetVidDur =
        plannedWithVideo >= 3
          ? Math.max(1.2, (durationSec + xfade * 2) * 0.34)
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

    const activeCount =
      (has3d ? 1 : 0) +
      (aiVidPart ? 1 : 0) +
      (vidPart ? 1 : 0) +
      (hasStill ? 1 : 0) +
      (hasSecondaryStill ? 1 : 0);
    let char3dPart: { kind: '3d'; path: string; durationSec: number } | null = null;
    if (has3d && scene) {
      const target3dDur =
        activeCount >= 3
          ? Math.max(1.2, (durationSec + xfade * 2) * 0.42)
          : activeCount === 2
            ? Math.max(1.2, (durationSec + xfade) * 0.54)
            : durationSec;
      try {
        await renderCharacter3dCelFrames({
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
          outputPath: part3dPath,
          durationSec: target3dDur,
          width,
          height,
          cameraMotion: asset.cameraMotion,
          skipFade: activeCount > 1,
        });
        char3dPart = { kind: '3d', path: part3dPath, durationSec: target3dDur };
      } catch {
        char3dPart = null;
      }
    }

    let stillPart: { kind: 'still'; path: string; durationSec: number } | null = null;
    if (hasStill && resolvedStillPath) {
      const targetStillDur =
        activeCount >= 3
          ? Math.max(1.2, (durationSec + xfade * 2) / activeCount)
          : activeCount === 2
            ? Math.max(1.2, (durationSec + xfade) * 0.5)
            : durationSec;

      try {
        await renderMotionClip({
          imagePath: resolvedStillPath,
          outputPath: partStillPath,
          durationSec: targetStillDur,
          width,
          height,
          cameraMotion: asset.cameraMotion,
          skipFade: activeCount > 1,
        });
        stillPart = { kind: 'still', path: partStillPath, durationSec: targetStillDur };
      } catch {
        stillPart = null;
      }
    }

    let still2Part: { kind: 'still'; path: string; durationSec: number } | null = null;
    if (hasSecondaryStill && resolvedSecondaryStillPath) {
      const targetStill2Dur = Math.max(1.2, (durationSec + xfade) / Math.max(2, activeCount));
      try {
        await renderMotionClip({
          imagePath: resolvedSecondaryStillPath,
          outputPath: partStill2Path,
          durationSec: targetStill2Dur,
          width,
          height,
          cameraMotion: asset.cameraMotion === 'zoom-in' ? 'pan-right' : 'zoom-in',
          skipFade: activeCount > 1,
        });
        still2Part = { kind: 'still', path: partStill2Path, durationSec: targetStill2Dur };
      } catch {
        still2Part = null;
      }
    }

    if (char3dPart) renderedParts.push(char3dPart);
    if (aiVidPart) renderedParts.push(aiVidPart);
    if (vidPart) renderedParts.push(vidPart);
    if (stillPart) renderedParts.push(stillPart);
    if (still2Part) renderedParts.push(still2Part);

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
    await fs.unlink(tmpAiVideoPath).catch(() => {});
    await fs.rm(frameDir, { recursive: true, force: true }).catch(() => {});
    await fs.unlink(part3dPath).catch(() => {});
    await fs.unlink(partAiVidPath).catch(() => {});
    await fs.unlink(partVidPath).catch(() => {});
    await fs.unlink(partStillPath).catch(() => {});
    await fs.unlink(partStill2Path).catch(() => {});
  }

  const actualDuration = await probeMediaDuration(outputPath);
  const sourceType: GeneratedSceneVideoResult['sourceType'] =
    renderedParts.length >= 2
      ? 'mixed-media'
      : renderedParts[0]?.kind === '3d'
        ? '3d-character'
        : renderedParts[0]?.kind === 'video'
          ? 'stock-video'
          : renderedParts[0]?.kind === 'ai-video'
            ? 'ai-animation'
            : has3d
              ? 'ffmpeg-motion'
              : 'ai-animation';

  return {
    videoFile,
    durationSec: Number(actualDuration.toFixed(2)),
    width,
    height,
    fps: 30,
    sourceType,
  };
}
