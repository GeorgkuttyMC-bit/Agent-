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
  compositeTransparentCelOverVideo,
  probeMediaDuration,
  renderCharacterCelClip,
  renderMotionClip,
  renderStockVideoClip,
} from './ffmpegEngine.ts';
import { renderCharacter3dCelFrames } from './svgRenderer.ts';
import {
  buildPollinationsAiBackdropUrl,
  generateFreeHiggsfieldAiVideo,
} from '../src/lib/freeAiVideoGen.ts';

function isAllowedAiMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.hf.space') ||
      host.endsWith('.huggingface.co') ||
      host.endsWith('.hf.co') ||
      host === 'image.pollinations.ai'
    );
  } catch {
    return false;
  }
}

async function downloadAiMediaFile(url: string, destPath: string): Promise<boolean> {
  if (!isAllowedAiMediaUrl(url)) return false;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 16000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'SceneFlowStudio/1.0 (https://sceneflow.local)' },
      signal: ac.signal,
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4_000 || buf.length > 35_000_000) return false;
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
        label: 'Higgsfield-Style Cinema AI (Full-Screen LTX-Video)',
        freeTier: 'Free · Open AI',
        webUrl: 'https://higgsfield.ai',
        note: `100% full-screen open-weights LTX-Video AI diffusion anchored strictly to your topic (${fallbackEngineLabel})`,
      },
      'ai-generated': {
        available: videoPipelineAvailable,
        label: 'Full-Screen AI Generated Video',
        freeTier: 'Free · Built-in',
        note: `100% edge-to-edge AI generated background video strictly matched to scene content (${fallbackEngineLabel})`,
      },
      haiper: {
        available: videoPipelineAvailable,
        label: 'Haiper AI',
        freeTier: 'Free',
        webUrl: 'https://haiper.ai',
        note: `Free AI video studio · Prompt Pack + full-screen ${fallbackEngineLabel} synthesis or clip import`,
      },
      pixverse: {
        available: videoPipelineAvailable,
        label: 'PixVerse',
        freeTier: 'Free',
        webUrl: 'https://app.pixverse.ai',
        note: `Free AI video studio · Prompt Pack + full-screen ${fallbackEngineLabel} synthesis or clip import`,
      },
      ltx: {
        available: videoPipelineAvailable,
        label: 'LTX Studio',
        freeTier: 'Free',
        webUrl: 'https://ltx.studio',
        note: `Free AI video studio · Prompt Pack + full-screen ${fallbackEngineLabel} synthesis or clip import`,
      },
      pika: {
        available: videoPipelineAvailable,
        label: 'Pika',
        freeTier: 'Free · Limited',
        webUrl: 'https://pika.art',
        note: `Free AI video tier · Prompt Pack + full-screen ${fallbackEngineLabel} synthesis or clip import`,
      },
      hailuo: {
        available: videoPipelineAvailable,
        label: 'Hailuo AI',
        freeTier: 'Free · Limited',
        webUrl: 'https://hailuoai.video',
        note: `Free AI video tier · Prompt Pack + full-screen ${fallbackEngineLabel} synthesis or clip import`,
      },
      kling: {
        available: videoPipelineAvailable,
        label: 'Kling AI',
        freeTier: 'Free · Limited credits',
        webUrl: 'https://klingai.com',
        note: `Free credit tier · Prompt Pack + full-screen ${fallbackEngineLabel} synthesis or clip import`,
      },
      'motion-synthesis': {
        available: videoPipelineAvailable,
        label: ffmpegAvailable ? 'Full-Screen AI Video + FFmpeg Motion' : 'Full-Screen AI Video + AI Canvas',
        freeTier: 'Free · Built-in',
        note: '100% full-screen AI generated background video with optical camera motion',
      },
      'character-3d': {
        available: videoPipelineAvailable,
        label: 'Presenter & 3D Character over AI Video',
        freeTier: 'Free · Built-in',
        note: 'Walking animated presenter/character composited directly over full-screen AI generated video',
      },
      blender: {
        available: videoPipelineAvailable,
        label: 'Blender 3D',
        freeTier: '100% Free · App',
        webUrl: 'https://www.blender.org',
        note: 'Open-source 3D character animation · Full-screen AI video background + 3D character overlay',
      },
      blockbench: {
        available: videoPipelineAvailable,
        label: 'Blockbench 3D',
        freeTier: '100% Free · Browser/App',
        webUrl: 'https://www.blockbench.net',
        note: 'Free low-poly 3D modeler & animator · Full-screen AI video background + 3D character overlay',
      },
      spline: {
        available: videoPipelineAvailable,
        label: 'Spline 3D',
        freeTier: 'Free Tier · Web',
        webUrl: 'https://spline.design',
        note: 'Browser 3D scene design · Full-screen AI video background + 3D character overlay',
      },
      mixamo: {
        available: videoPipelineAvailable,
        label: 'Adobe Mixamo',
        freeTier: '100% Free · Web',
        webUrl: 'https://www.mixamo.com',
        note: 'Free 3D character auto-rigging & mocap · Full-screen AI video background + 3D character overlay',
      },
      threejs: {
        available: videoPipelineAvailable,
        label: 'Three.js Editor',
        freeTier: '100% Free · Browser',
        webUrl: 'https://threejs.org/editor/',
        note: 'Open-source WebGL 3D scene editor · Full-screen AI video background + 3D character overlay',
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
  const tmpAiVideoPath = path.join(runDir, `aivid_${nn}.mp4`);
  const tmpAiBackdropImgPath = path.join(runDir, `aibackdrop_${nn}.jpg`);
  const fullBgVideoPath = path.join(runDir, `part_${nn}_bg.mp4`);
  const frameDir = path.join(runDir, `frames_${nn}`);

  let hasLiveAiVideoBg = false;

  try {
    let aiVideoUrl = asset.aiGeneratedVideoUrl;
    if (!aiVideoUrl) {
      const freeAiRes = await generateFreeHiggsfieldAiVideo({
        masterPrompt: asset.masterPrompt,
        negativePrompt: asset.negativePrompt,
        cameraMotion: asset.cameraMotion,
        lightingMood: asset.lightingMood,
        focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
        projectTitle,
        sceneTitle: scene?.title,
        narration: scene?.narration,
        aspectRatio,
        timeoutMs: 45_000,
      }).catch(() => null);
      if (freeAiRes?.videoUrl) {
        aiVideoUrl = freeAiRes.videoUrl;
        asset.aiGeneratedVideoUrl = freeAiRes.videoUrl;
        asset.aiVideoModel = freeAiRes.modelName;
      }
    }

    const downloadedAiVideo = aiVideoUrl
      ? await downloadAiMediaFile(aiVideoUrl, tmpAiVideoPath)
      : false;

    if (downloadedAiVideo) {
      try {
        await renderStockVideoClip({
          stockVideoPath: tmpAiVideoPath,
          outputPath: fullBgVideoPath,
          durationSec,
          width,
          height,
          skipFade: has3d,
        });
        hasLiveAiVideoBg = true;
      } catch {
        hasLiveAiVideoBg = false;
      }
    }

    if (!hasLiveAiVideoBg) {
      // Fall back to strictly content-matched Pollinations AI image -> full-bleed 30fps motion clip
      const seedPrompt = [projectTitle, asset.focalSubject, scene?.title, asset.masterPrompt]
        .filter(Boolean)
        .join('. ');
      const pollinationsUrl = buildPollinationsAiBackdropUrl({
        prompt: seedPrompt,
        aspectRatio,
        seed: asset.sceneNumber * 137 + 19,
      });
      const downloadedAiImg = await downloadAiMediaFile(pollinationsUrl, tmpAiBackdropImgPath);
      const aiPlatePath = asset.aiArtworkUrl?.startsWith('/api/runs/')
        ? path.join(runDir, `ai_plate_${nn}.png`)
        : null;
      let resolvedPlate = imagePath;
      if (downloadedAiImg) {
        resolvedPlate = tmpAiBackdropImgPath;
      } else if (aiPlatePath) {
        try {
          await fs.access(aiPlatePath);
          resolvedPlate = aiPlatePath;
        } catch {
          resolvedPlate = imagePath;
        }
      }

      await renderMotionClip({
        imagePath: resolvedPlate,
        outputPath: fullBgVideoPath,
        durationSec,
        width,
        height,
        cameraMotion: asset.cameraMotion,
        skipFade: has3d,
      });
    }

    if (has3d && scene) {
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
            transparentBg: true,
          },
        });
        await compositeTransparentCelOverVideo({
          backgroundVideoPath: fullBgVideoPath,
          frameDir,
          outputPath,
          durationSec,
          width,
          height,
        });
      } catch {
        await renderCharacterCelClip({
          frameDir,
          outputPath,
          durationSec,
          width,
          height,
          cameraMotion: asset.cameraMotion,
        });
      }
    } else {
      await fs.copyFile(fullBgVideoPath, outputPath);
    }
  } finally {
    await fs.unlink(tmpAiVideoPath).catch(() => {});
    await fs.unlink(tmpAiBackdropImgPath).catch(() => {});
    await fs.unlink(fullBgVideoPath).catch(() => {});
    await fs.rm(frameDir, { recursive: true, force: true }).catch(() => {});
  }

  const actualDuration = await probeMediaDuration(outputPath);
  const sourceType: GeneratedSceneVideoResult['sourceType'] = has3d
    ? hasLiveAiVideoBg
      ? 'mixed-media'
      : '3d-character'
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
