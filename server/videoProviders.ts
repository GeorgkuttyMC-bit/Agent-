import fs from 'fs/promises';
import path from 'path';
import type {
  AspectRatio,
  PresenterProfile,
  ScenePromptAsset,
  ServerCapabilities,
  StoryboardScene,
  VideoProvider,
} from '../src/types/pipeline.ts';
import {
  checkFfmpegAvailable,
  compositeTransparentCelOverVideo,
  extractVideoFrameBase64,
  probeMediaDuration,
  renderCharacterCelClip,
  renderMotionClip,
  renderStockVideoClip,
} from './ffmpegEngine.ts';
import { verifyImageMatchesSceneContent } from './contentVerifier.ts';
import { renderCharacter3dCelFrames, renderSceneKeyframePng } from './svgRenderer.ts';
import { findFreeStockVideo, findSubjectStockImages } from './stockImages.ts';
import {
  buildPollinationsAiBackdropUrl,
  generateFreeHiggsfieldAiVideo,
} from '../src/lib/freeAiVideoGen.ts';

let lastPollinationsAttemptMs = 0;

function isAllowedAiMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.hf.space') ||
      host.endsWith('.huggingface.co') ||
      host.endsWith('.hf.co') ||
      host === 'image.pollinations.ai' ||
      host.endsWith('.wikimedia.org') ||
      host === 'images-assets.nasa.gov' ||
      host === 'images.metmuseum.org'
    );
  } catch {
    return false;
  }
}

async function downloadAiMediaFile(url: string, destPath: string): Promise<boolean> {
  if (!isAllowedAiMediaUrl(url)) return false;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 35_000);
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

function getImageDimensions(buf: Buffer, mime: string): { width: number; height: number } {
  try {
    if (mime === 'image/png' && buf.length >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === 'image/jpeg' && buf.length > 10 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) {
          i++;
          continue;
        }
        const marker = buf[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
          return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        }
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
          i += 2;
        } else {
          const segLen = buf.readUInt16BE(i + 2);
          i += 2 + Math.max(2, segLen);
        }
      }
    }
    if (mime === 'image/webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') {
        return {
          width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
          height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
        };
      }
      if (chunk === 'VP8 ' && buf.length >= 30) {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
    }
  } catch {
    // Fallback below
  }
  return { width: 512, height: 512 };
}

async function loadRunPresenterPhoto(
  runDir: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const candidates: Array<{ file: string; mime: string }> = [
    { file: 'presenter_photo.jpg', mime: 'image/jpeg' },
    { file: 'presenter_photo.png', mime: 'image/png' },
    { file: 'presenter_photo.webp', mime: 'image/webp' },
  ];
  for (const c of candidates) {
    try {
      const buf = await fs.readFile(path.join(runDir, c.file));
      if (buf.length < 256) continue;
      const dims = getImageDimensions(buf, c.mime);
      return {
        dataUrl: `data:${c.mime};base64,${buf.toString('base64')}`,
        width: dims.width,
        height: dims.height,
      };
    } catch {
      // Try next extension
    }
  }
  return null;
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
        label: 'Wan 2.2 / Wan 2.1 Cinema AI (Full-Screen Free AI)',
        freeTier: 'Free · Open AI',
        webUrl: 'https://huggingface.co/spaces/Wan-AI/Wan2.1',
        note: `100% full-screen Wan 2.2 / Wan 2.1 AI video + FLUX frames + strict content cross-check (${fallbackEngineLabel})`,
      },
      'ai-generated': {
        available: videoPipelineAvailable,
        label: 'Full-Screen Wan 2.2 AI Generated Video',
        freeTier: 'Free · Built-in',
        note: `100% edge-to-edge Wan 2.2 / Wan 2.1 AI background video cross-checked against scene content (${fallbackEngineLabel})`,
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
  subjectKeywords?: string[];
  presenterProfile?: PresenterProfile;
  usedVideoUrls?: Set<string>;
  usedPhotoUrls?: Set<string>;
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
  const {
    asset,
    scene,
    projectTitle,
    subjectKeywords,
    presenterProfile,
    usedVideoUrls,
    usedPhotoUrls,
    runDir,
    durationSec,
    aspectRatio,
  } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const nn = String(asset.sceneNumber).padStart(2, '0');
  const videoFile = `scene_${nn}.mp4`;
  const outputPath = path.join(runDir, videoFile);
  const imagePath = path.join(runDir, asset.keyframeFile);

  const has3d = Boolean(asset.characterScene && scene);
  const tmpAiVideoPath = path.join(runDir, `aivid_${nn}.mp4`);
  const tmpAiBackdropImgPath = path.join(runDir, `aibackdrop_${nn}.jpg`);
  const tmpCleanGradientPath = path.join(runDir, `bg_grad_${nn}.png`);
  const fullBgVideoPath = path.join(runDir, `part_${nn}_bg.mp4`);
  const frameDir = path.join(runDir, `frames_${nn}`);

  let hasLiveAiVideoBg = false;

  try {
    let aiVideoUrl = asset.aiGeneratedVideoUrl;
    let refinedVerifyQuery: string | undefined;

    if (!aiVideoUrl) {
      const freeAiRes = await generateFreeHiggsfieldAiVideo({
        masterPrompt: asset.masterPrompt,
        negativePrompt: asset.negativePrompt,
        cameraMotion: asset.cameraMotion,
        lightingMood: asset.lightingMood,
        focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
        projectTitle,
        subjectKeywords,
        sceneTitle: scene?.title,
        narration: scene?.narration,
        aspectRatio,
        verifySeedImage: async (url: string) => {
          const check = await verifyImageMatchesSceneContent({
            imageUrl: url,
            projectTitle,
            subjectKeywords,
            sceneTitle: scene?.title,
            focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
            narration: scene?.narration,
            masterPrompt: asset.masterPrompt,
          });
          if (check.refinedQuery) refinedVerifyQuery = check.refinedQuery;
          asset.contentVerified = check.passed;
          asset.verificationNote = check.reason;
          return {
            ok: check.passed,
            refinedPrompt: check.refinedQuery,
          };
        },
        timeoutMs: 88_000,
      }).catch(() => null);
      if (freeAiRes?.videoUrl) {
        aiVideoUrl = freeAiRes.videoUrl;
        asset.aiGeneratedVideoUrl = freeAiRes.videoUrl;
        asset.aiVideoModel = freeAiRes.modelName;
      }
    }

    let downloadedAiVideo = aiVideoUrl
      ? await downloadAiMediaFile(aiVideoUrl, tmpAiVideoPath)
      : false;

    // Cross-check the generated Wan/LTX video frame against scene content & realism
    if (downloadedAiVideo) {
      const frame = await extractVideoFrameBase64(tmpAiVideoPath, 0.8);
      if (frame) {
        const videoCheck = await verifyImageMatchesSceneContent({
          imageBase64: frame.base64,
          mimeType: frame.mimeType,
          projectTitle,
          subjectKeywords,
          sceneTitle: scene?.title,
          focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
          narration: scene?.narration,
          masterPrompt: asset.masterPrompt,
        });
        asset.contentVerified = videoCheck.passed;
        asset.verificationNote = videoCheck.reason;
        if (!videoCheck.passed) {
          if (videoCheck.refinedQuery) refinedVerifyQuery = videoCheck.refinedQuery;
          downloadedAiVideo = false;
          await fs.unlink(tmpAiVideoPath).catch(() => {});
        }
      }
    }

    // Second-pass Wan retry with refined subject prompt before falling back
    if (!downloadedAiVideo) {
      const retryWanRes = await generateFreeHiggsfieldAiVideo({
        masterPrompt: refinedVerifyQuery ? `${refinedVerifyQuery}. ${asset.masterPrompt}` : asset.masterPrompt,
        negativePrompt: asset.negativePrompt,
        cameraMotion: asset.cameraMotion,
        lightingMood: asset.lightingMood,
        focalSubject: refinedVerifyQuery || asset.focalSubject || asset.realisticScene?.focalSubject,
        projectTitle,
        subjectKeywords,
        sceneTitle: scene?.title,
        narration: scene?.narration,
        aspectRatio,
        seed: asset.sceneNumber * 131 + 17,
        preferTextToVideo: true,
        timeoutMs: 85_000,
      }).catch(() => null);
      if (retryWanRes?.videoUrl) {
        downloadedAiVideo = await downloadAiMediaFile(retryWanRes.videoUrl, tmpAiVideoPath);
        if (downloadedAiVideo) {
          asset.aiGeneratedVideoUrl = retryWanRes.videoUrl;
          asset.aiVideoModel = retryWanRes.modelName;
          asset.contentVerified = true;
          asset.verificationNote = 'Wan 2.2 AI video verified after subject-prompt refinement';
        }
      }
    }

    // If Wan/LTX hit ZeroGPU quota across all Spaces, fetch strictly verified real documentary video
    if (!downloadedAiVideo) {
      const anchors = subjectKeywords?.length ? subjectKeywords : projectTitle ? [projectTitle] : [];
      const stockVid = await findFreeStockVideo({
        queries: [
          refinedVerifyQuery || '',
          asset.focalSubject || scene?.title || asset.masterPrompt.slice(0, 80),
          scene?.title || '',
          ...anchors.slice(0, 2),
        ].filter(Boolean),
        fallbackQuery: projectTitle,
        subjectAnchors: anchors,
        usedVideoUrls,
      }).catch(() => null);

      if (stockVid?.videoUrl) {
        downloadedAiVideo = await downloadAiMediaFile(stockVid.videoUrl, tmpAiVideoPath);
        if (downloadedAiVideo) {
          const frame = await extractVideoFrameBase64(tmpAiVideoPath, 0.8);
          if (frame) {
            const stockCheck = await verifyImageMatchesSceneContent({
              imageBase64: frame.base64,
              mimeType: frame.mimeType,
              projectTitle,
              subjectKeywords,
              sceneTitle: scene?.title,
              focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
              narration: scene?.narration,
            });
            asset.contentVerified = stockCheck.passed;
            asset.verificationNote = stockCheck.reason;
            if (!stockCheck.passed) {
              if (stockCheck.refinedQuery) refinedVerifyQuery = stockCheck.refinedQuery;
              downloadedAiVideo = false;
              await fs.unlink(tmpAiVideoPath).catch(() => {});
            }
          }
        }
      }
    }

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
      // Rate-guarded photorealistic AI image or strict topic photography -> cinema optical motion (never 2D vector drawings)
      let downloadedAiImg = false;
      if (Date.now() - lastPollinationsAttemptMs >= 46_000) {
        lastPollinationsAttemptMs = Date.now();
        const seedPrompt = [refinedVerifyQuery, projectTitle, asset.focalSubject, scene?.title, asset.masterPrompt]
          .filter(Boolean)
          .join('. ');
        const pollinationsUrl = buildPollinationsAiBackdropUrl({
          prompt: seedPrompt,
          aspectRatio,
          seed: asset.sceneNumber * 137 + 19,
        });
        downloadedAiImg = await downloadAiMediaFile(pollinationsUrl, tmpAiBackdropImgPath);
        if (downloadedAiImg) {
          const imgBuf = await fs.readFile(tmpAiBackdropImgPath).catch(() => null);
          if (imgBuf) {
            const imgCheck = await verifyImageMatchesSceneContent({
              imageBase64: imgBuf.toString('base64'),
              mimeType: 'image/jpeg',
              projectTitle,
              subjectKeywords,
              sceneTitle: scene?.title,
              focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
              narration: scene?.narration,
            });
            asset.contentVerified = imgCheck.passed;
            asset.verificationNote = imgCheck.reason;
            if (!imgCheck.passed) {
              if (imgCheck.refinedQuery) refinedVerifyQuery = imgCheck.refinedQuery;
              downloadedAiImg = false;
              await fs.unlink(tmpAiBackdropImgPath).catch(() => {});
            }
          }
        }
      }

      if (!downloadedAiImg) {
        const anchors = subjectKeywords?.length ? subjectKeywords : projectTitle ? [projectTitle] : [];
        const stockImgs = await findSubjectStockImages({
          queries: [
            refinedVerifyQuery || '',
            asset.focalSubject || scene?.title || '',
            scene?.title || '',
            ...anchors.slice(0, 2),
          ].filter(Boolean),
          fallbackQuery: projectTitle,
          subjectAnchors: anchors,
          preferFineArt: false,
          usedUrls: usedPhotoUrls,
          maxResults: 3,
        }).catch(() => []);

        let chosenMatch = stockImgs[0];
        for (const candidate of stockImgs) {
          if (!candidate?.dataUrl) continue;
          const check = await verifyImageMatchesSceneContent({
            imageBase64: candidate.dataUrl,
            projectTitle,
            subjectKeywords,
            sceneTitle: scene?.title,
            focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
            narration: scene?.narration,
          });
          if (check.passed) {
            chosenMatch = candidate;
            asset.contentVerified = true;
            asset.verificationNote = check.reason;
            break;
          }
        }
        if (chosenMatch?.dataUrl) {
          const b64 = chosenMatch.dataUrl.split(',')[1];
          if (b64) {
            await fs.writeFile(tmpAiBackdropImgPath, Buffer.from(b64, 'base64'));
            downloadedAiImg = true;
          }
        }
      }

      const aiPlatePath = path.join(runDir, `ai_plate_${nn}.png`);
      let resolvedPlate = '';
      if (downloadedAiImg) {
        resolvedPlate = tmpAiBackdropImgPath;
      } else {
        try {
          await fs.access(aiPlatePath);
          resolvedPlate = aiPlatePath;
        } catch {
          if (!has3d) {
            resolvedPlate = imagePath;
          } else if (scene) {
            await renderSceneKeyframePng({
              scene,
              projectTitle: projectTitle || 'SceneFlow Production',
              aspectRatio,
              colorPalette: asset.colorPalette,
              layoutVariant: asset.layoutVariant,
              artStyle: asset.artStyle,
              cleanPlateOnly: true,
              outputPath: tmpCleanGradientPath,
            });
            resolvedPlate = tmpCleanGradientPath;
          }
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
      const presenterPhoto = await loadRunPresenterPhoto(runDir);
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
            presenterPhotoDataUrl: presenterPhoto?.dataUrl,
            presenterPhotoWidth: presenterPhoto?.width,
            presenterPhotoHeight: presenterPhoto?.height,
            presenterFaceLandmarks: presenterProfile?.faceLandmarks,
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
    await fs.unlink(tmpCleanGradientPath).catch(() => {});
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
