import type {
  AspectRatio,
  CameraMotion,
  FinalVideoOutput,
  MasterPlan,
  SceneAnimationPlan,
  ScenePromptAsset,
  StoryboardScene,
  VideoChapter,
  VideoClipAsset,
  VideoLanguage,
  VoiceoverClip,
} from '../types/pipeline';
import {
  drawAiCinemaEffects,
  drawAnimatedMotifs,
  drawAnimatedPresenterExplainerStage,
  drawCinematicPosterCanvas,
  drawEnvironmentEffect,
  drawRealisticCinemaPass,
} from './canvasEffects';
import { createScene3dController, type Scene3dController } from './scene3dRenderer';

import { buildPollinationsAiBackdropUrl } from './freeAiVideoGen';

function resolveCorsSafeMediaUrl(url: string): string {
  if (typeof window === 'undefined') return url;
  if (/^https:\/\/([a-z0-9.-]+\.(hf\.space|huggingface\.co|hf\.co)|image\.pollinations\.ai)\//i.test(url)) {
    return `/api/proxy-ai-video?url=${encodeURIComponent(url)}`;
  }
  return url;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load scene keyframe image'));
    img.src = resolveCorsSafeMediaUrl(src);
  });
}

async function loadImageSafe(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null;
  try {
    return await loadImage(src);
  } catch {
    return null;
  }
}

function cleanupStockVideo(video: HTMLVideoElement | null) {
  if (!video) return;
  try {
    video.pause();
    video.removeAttribute('src');
    video.load();
  } catch {
    // Ignore cleanup errors
  }
}

async function loadSingleVideoAttempt(srcUrl: string, timeoutMs: number): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    if (!srcUrl.startsWith('blob:') && !srcUrl.startsWith('data:')) {
      video.crossOrigin = 'anonymous';
    }
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';

    let settled = false;
    const finish = (result: HTMLVideoElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadeddata = null;
      video.oncanplay = null;
      video.onerror = null;
      if (!result) cleanupStockVideo(video);
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    const tryReady = async () => {
      if (settled) return;
      try {
        await video.play();
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          finish(video);
        }
      } catch {
        finish(null);
      }
    };

    video.oncanplay = () => {
      void tryReady();
    };
    video.onloadeddata = () => {
      void tryReady();
    };
    video.onerror = () => finish(null);

    video.src = srcUrl;
    video.load();
  });
}

async function loadAiMediaVideo(url: string | undefined, timeoutMs = 10000): Promise<HTMLVideoElement | null> {
  if (!url) return null;
  const proxied = resolveCorsSafeMediaUrl(url);
  const first = await loadSingleVideoAttempt(proxied, timeoutMs);
  if (first || proxied === url) return first;
  return loadSingleVideoAttempt(url, Math.min(6000, timeoutMs));
}

function getSupportedRecorderMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  width: number,
  height: number,
  scale: number,
  offsetX: number,
  offsetY: number
) {
  const coverScale = Math.max(width / Math.max(1, srcW), height / Math.max(1, srcH)) * scale;
  const drawW = srcW * coverScale;
  const drawH = srcH * coverScale;
  const dx = (width - drawW) / 2 + offsetX;
  const dy = (height - drawH) / 2 + offsetY;
  ctx.drawImage(source, dx, dy, drawW, drawH);
}

function drawFrameOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  accentColor: string,
  sceneTitle?: string,
  sceneNumber?: number,
  badgeTag?: string,
  caption?: string,
  disableEdgeFade = false
) {
  // Subtle subject scene label so video & still segments stay unified without meta tags
  if (sceneTitle) {
    ctx.save();
    const label = `SCENE ${String(sceneNumber || 1).padStart(2, '0')} · ${sceneTitle}`;
    ctx.font = '600 14px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const boxW = Math.min(width - 64, ctx.measureText(label).width + 36);
    ctx.fillStyle = 'rgba(10, 13, 20, 0.76)';
    ctx.strokeStyle = `${accentColor}66`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(28, 24, boxW, 32, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(44, 40, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#E2E8F0';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 56, 40, boxW - 36);
    ctx.restore();
  }

  // Filmic vignette
  const vig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.34,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.74
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(5,7,12,0.48)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  if (!disableEdgeFade) {
    let fadeAlpha = 0;
    if (progress < 0.08) fadeAlpha = 1 - progress / 0.08;
    else if (progress > 0.92) fadeAlpha = (progress - 0.92) / 0.08;
    if (fadeAlpha > 0) {
      ctx.fillStyle = `rgba(9, 11, 16, ${Math.min(0.88, fadeAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  if (caption) {
    ctx.save();
    ctx.font = '600 21px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const textW = Math.min(width - 110, ctx.measureText(caption).width + 44);
    const boxX = (width - textW) / 2;
    const boxY = height - 66;
    ctx.fillStyle = 'rgba(10, 13, 20, 0.84)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, textW, 42, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, width / 2, boxY + 21, width - 140);
    ctx.restore();
  }
}

function drawAnimatedSceneFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  keyframeImg: HTMLImageElement;
  videoEl: HTMLVideoElement | null;
  mode?: 'video' | 'still';
  caption?: string;
  disableEdgeFade?: boolean;
  hideOverlays?: boolean;
}) {
  const {
    ctx,
    width,
    height,
    progress,
    scene,
    asset,
    keyframeImg,
    videoEl,
    mode,
    caption,
    disableEdgeFade = false,
    hideOverlays = false,
  } = params;
  const accentColor = asset.colorPalette?.[2] || '#F59E0B';
  const eased = easeInOutSine(Math.max(0, Math.min(1, progress)));
  const animPlan: SceneAnimationPlan = asset.animationPlan || {
    environmentEffect: 'fireflies',
    animatedMotifs: [],
  };

  ctx.fillStyle = '#0B0D11';
  ctx.fillRect(0, 0, width, height);

  const hasLiveVideo =
    mode !== 'still' &&
    videoEl &&
    videoEl.readyState >= 2 &&
    videoEl.videoWidth > 0 &&
    videoEl.videoHeight > 0;

  if (hasLiveVideo) {
    const scale = 1.03 + 0.05 * eased;
    const driftX = Math.sin(progress * Math.PI * 2) * width * 0.012;
    drawCoverImage(
      ctx,
      videoEl,
      videoEl.videoWidth,
      videoEl.videoHeight,
      width,
      height,
      scale,
      driftX,
      0
    );

    ctx.save();
    const wash = ctx.createRadialGradient(
      width * 0.28,
      height * 0.3,
      10,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    wash.addColorStop(0, `${accentColor}1E`);
    wash.addColorStop(1, 'rgba(6, 9, 14, 0.28)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    drawEnvironmentEffect(
      ctx,
      width,
      height,
      progress,
      animPlan.environmentEffect,
      accentColor,
      scene.sceneNumber,
      0.5
    );
  } else {
    let scale = 1.04;
    let offsetX = 0;
    let offsetY = 0;
    const motion: CameraMotion = asset.cameraMotion || 'zoom-in';

    switch (motion) {
      case 'dolly-zoom':
        scale = 1.04 + 0.16 * eased;
        offsetY = -eased * height * 0.018;
        break;
      case 'orbit-360':
      case 'bullet-time':
        scale = 1.13 + 0.03 * Math.sin(progress * Math.PI);
        offsetX = Math.sin(progress * Math.PI * 1.4) * width * 0.045;
        offsetY = Math.cos(progress * Math.PI) * height * 0.015;
        break;
      case 'crane-up':
        scale = 1.15 - 0.08 * eased;
        offsetY = (0.5 - eased) * height * 0.06;
        break;
      case 'crash-zoom': {
        const snap = progress < 0.28 ? Math.pow(progress / 0.28, 2.2) : 1.0;
        scale = 1.02 + 0.22 * snap;
        break;
      }
      case 'handheld-cinema':
        scale = 1.11;
        offsetX = Math.sin(progress * Math.PI * 5) * width * 0.014;
        offsetY = Math.cos(progress * Math.PI * 7) * height * 0.012;
        break;
      case 'zoom-out':
        scale = 1.15 - 0.13 * eased;
        break;
      case 'pan-right':
        scale = 1.12;
        offsetX = (0.5 - eased) * width * 0.08;
        break;
      case 'pan-left':
        scale = 1.12;
        offsetX = (eased - 0.5) * width * 0.08;
        break;
      case 'drift':
        scale = 1.1 + 0.03 * Math.sin(progress * Math.PI);
        offsetX = Math.sin(progress * Math.PI * 2) * width * 0.024;
        offsetY = Math.cos(progress * Math.PI * 2) * height * 0.016;
        break;
      case 'zoom-in':
      default:
        scale = 1.02 + 0.13 * eased;
        break;
    }

    drawCoverImage(
      ctx,
      keyframeImg,
      keyframeImg.naturalWidth || width,
      keyframeImg.naturalHeight || height,
      width,
      height,
      scale,
      offsetX,
      offsetY
    );

    drawEnvironmentEffect(
      ctx,
      width,
      height,
      progress,
      animPlan.environmentEffect,
      accentColor,
      scene.sceneNumber,
      0.75
    );
  }

  if (!asset.characterScene) {
    drawAiCinemaEffects({
      ctx,
      width,
      height,
      progress,
      accentColor,
      seed: scene.sceneNumber,
    });
    drawRealisticCinemaPass({
      ctx,
      width,
      height,
      progress,
      accentColor,
      lightingStyle: asset.realisticScene?.lightingStyle,
      colorGrade: asset.realisticScene?.colorGrade,
      seed: scene.sceneNumber,
    });
  }

  if (!hideOverlays) {
    drawFrameOverlays(
      ctx,
      width,
      height,
      progress,
      accentColor,
      scene.title,
      scene.sceneNumber,
      undefined,
      caption,
      disableEdgeFade
    );
  }
}

function drawCompositeSceneFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  scene3dController: Scene3dController | null;
  keyframeImg: HTMLImageElement;
  aiArtworkImg: HTMLImageElement | null;
  pollinationsImg?: HTMLImageElement | null;
  videoEl: HTMLVideoElement | null;
  aiVideoEl?: HTMLVideoElement | null;
  presenterImg?: HTMLImageElement | null;
  caption?: string;
  speechAmplitude?: number;
}) {
  const {
    ctx,
    width,
    height,
    progress,
    scene,
    asset,
    scene3dController,
    keyframeImg,
    aiArtworkImg,
    pollinationsImg = null,
    videoEl,
    aiVideoEl = null,
    presenterImg = null,
    caption,
    speechAmplitude = 0,
  } = params;

  const p = Math.max(0, Math.min(1, progress));
  const presenterProfile = asset.characterScene?.presenterProfile;
  const is2dPresenter = Boolean(
    presenterProfile?.enabled && presenterProfile.animationStyle === '2d-illustrated'
  );
  const isChar3d = Boolean(asset.characterScene && scene3dController);

  // Use only user-uploaded imported clip or AI-generated diffusion video (never automatic stock footage)
  const hasUserClip = Boolean(
    videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0
  );
  const hasAiVideo = Boolean(
    aiVideoEl && aiVideoEl.readyState >= 2 && aiVideoEl.videoWidth > 0 && aiVideoEl.videoHeight > 0
  );
  const activeBackgroundVideo = hasUserClip ? videoEl : hasAiVideo ? aiVideoEl : null;

  // Pure AI-generated content-strict image plate fallback (if LTX ZeroGPU video queued/timed out)
  const aiBackdropImg =
    (pollinationsImg && pollinationsImg.naturalWidth > 0 ? pollinationsImg : null) ||
    (aiArtworkImg && aiArtworkImg.naturalWidth > 0 ? aiArtworkImg : null) ||
    keyframeImg;

  // 1. 2D Animated Presenter walking/explaining directly in front of full-screen 100% AI-generated video
  if (is2dPresenter && presenterProfile) {
    drawAnimatedPresenterExplainerStage({
      ctx,
      width,
      height,
      progress: p,
      scene,
      asset,
      presenter: presenterProfile,
      presenterPhotoImg: presenterImg,
      visualSource: activeBackgroundVideo || aiBackdropImg,
      speechAmplitude,
      caption,
    });
  } else if (isChar3d && scene3dController) {
    // 2. Full-screen 100% AI-generated background video across ENTIRE scene + 3D character(s) walking & explaining on top
    drawAnimatedSceneFrame({
      ctx,
      width,
      height,
      progress: p,
      scene,
      asset,
      keyframeImg: aiBackdropImg,
      videoEl: activeBackgroundVideo,
      mode: activeBackgroundVideo ? 'video' : 'still',
      disableEdgeFade: true,
      hideOverlays: true,
    });
    scene3dController.renderToCanvas(ctx, p, caption, true, speechAmplitude);
  } else {
    // 3. Full-screen 100% edge-to-edge AI-generated cinema video / strictly content-matched AI motion
    drawAnimatedSceneFrame({
      ctx,
      width,
      height,
      progress: p,
      scene,
      asset,
      keyframeImg: aiBackdropImg,
      videoEl: activeBackgroundVideo,
      mode: activeBackgroundVideo ? 'video' : 'still',
      caption,
      disableEdgeFade: true,
    });
  }

  // Unified outer scene fade in / fade out
  let fadeAlpha = 0;
  if (p < 0.06) fadeAlpha = 1 - p / 0.06;
  else if (p > 0.94) fadeAlpha = (p - 0.94) / 0.06;
  if (fadeAlpha > 0) {
    ctx.fillStyle = `rgba(9, 11, 16, ${Math.min(0.85, fadeAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
  }
}

async function decodeWavToBuffer(ctx: AudioContext, dataUrl: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(dataUrl);
    const ab = await res.arrayBuffer();
    return await ctx.decodeAudioData(ab);
  } catch {
    return null;
  }
}

function computeAudioAmplitudeEnvelope(audioBuf: AudioBuffer | null, fps = 30): Float32Array | null {
  if (!audioBuf || audioBuf.length === 0 || audioBuf.sampleRate <= 0) return null;
  const channel = audioBuf.getChannelData(0);
  const samplesPerFrame = Math.max(128, Math.floor(audioBuf.sampleRate / fps));
  const frameCount = Math.max(1, Math.ceil(channel.length / samplesPerFrame));
  const envelope = new Float32Array(frameCount);

  let peakRms = 0.001;
  for (let f = 0; f < frameCount; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(channel.length, start + samplesPerFrame);
    let sumSq = 0;
    for (let s = start; s < end; s++) {
      const sample = channel[s];
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    envelope[f] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  // Normalize & smooth across adjacent frames for natural jaw motion
  let prev = 0;
  const normScale = peakRms > 0.01 ? peakRms * 0.72 : 0.1;
  for (let f = 0; f < frameCount; f++) {
    const normalized = Math.min(1, envelope[f] / normScale);
    const smoothed = prev * 0.35 + normalized * 0.65;
    envelope[f] = smoothed;
    prev = smoothed;
  }
  return envelope;
}

export async function synthesizeSceneClipInBrowser(params: {
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  durationSec: number;
  aspectRatio: AspectRatio;
  presenterImageUrl?: string;
  voiceoverAudioUrl?: string;
}): Promise<VideoClipAsset> {
  const {
    scene,
    asset,
    durationSec,
    aspectRatio,
    presenterImageUrl,
    voiceoverAudioUrl,
  } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const clampedDur = Math.max(2.5, Math.min(12, durationSec));

  const resolvedPresenterSrc =
    presenterImageUrl || asset.characterScene?.presenterProfile?.sourceImageDataUrl;
  const hasManualImportedClip = Boolean(
    asset.stockVideoUrl &&
      (asset.stockVideoCredit?.toLowerCase().includes('import') ||
        asset.stockVideoUrl.startsWith('blob:') ||
        asset.stockVideoUrl.startsWith('/api/runs/'))
  );

  const [keyframeImg, aiArtworkImg, presenterImg, importedVideoEl, aiVideoEl] = await Promise.all([
    loadImage(asset.keyframeUrl),
    loadImageSafe(asset.aiArtworkUrl),
    loadImageSafe(resolvedPresenterSrc),
    hasManualImportedClip ? loadAiMediaVideo(asset.stockVideoUrl, 8000) : Promise.resolve(null),
    loadAiMediaVideo(asset.aiGeneratedVideoUrl, 30000),
  ]);

  let pollinationsImg: HTMLImageElement | null = null;
  if (!aiVideoEl && !importedVideoEl) {
    try {
      const fbRes = await fetch('/api/agents/photorealistic-fallback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: [asset.focalSubject || scene.title, scene.title],
          fallbackQuery: scene.title,
          subjectAnchors: [asset.focalSubject || scene.title],
          sceneTitle: scene.title,
          focalSubject: asset.focalSubject,
          narration: scene.narration,
        }),
      });
      if (fbRes.ok) {
        const fbJson = (await fbRes.json()) as { dataUrl?: string; imageDataUrl?: string };
        const imgUrl = fbJson.dataUrl || fbJson.imageDataUrl;
        if (imgUrl) {
          pollinationsImg = await loadImageSafe(imgUrl);
        }
      }
    } catch {
      // Fallback safely to pre-attached aiArtworkImg or Pollinations
    }
    if (!pollinationsImg && (!aiArtworkImg || (asset.aiArtworkUrl || '').startsWith('data:image/svg+xml'))) {
      const aiPromptSeed = [asset.focalSubject, scene.title, asset.masterPrompt].filter(Boolean).join('. ');
      pollinationsImg = await loadImageSafe(
        buildPollinationsAiBackdropUrl({
          prompt: aiPromptSeed,
          aspectRatio,
          seed: scene.sceneNumber * 137 + 19,
        })
      );
    }
  }

  let ampEnvelope: Float32Array | null = null;
  if (voiceoverAudioUrl) {
    const tmpAudioCtx = new AudioContext();
    try {
      const audioBuf = await decodeWavToBuffer(tmpAudioCtx, voiceoverAudioUrl);
      ampEnvelope = computeAudioAmplitudeEnvelope(audioBuf, 30);
    } finally {
      await tmpAudioCtx.close().catch(() => {});
    }
  }

  const is2dPresenter = Boolean(
    asset.characterScene?.presenterProfile?.enabled &&
      asset.characterScene.presenterProfile.animationStyle === '2d-illustrated'
  );
  const has3dChar = Boolean(!is2dPresenter && asset.characterScene);
  const hasVideo = Boolean(importedVideoEl || aiVideoEl);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  let scene3dController: Scene3dController | null = null;
  if (has3dChar) {
    scene3dController = createScene3dController({
      scene,
      asset,
      width,
      height,
      aspectRatio,
      presenterPortraitImg: presenterImg,
      transparentBackdrop: true,
    });
  }

  const { mimeType, ext } = getSupportedRecorderMime();
  const stream = canvas.captureStream(30);
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
  });

  try {
    recorder.start(100);
    const startMs = performance.now();
    const totalMs = clampedDur * 1000;

    await new Promise<void>((resolve) => {
      const tick = () => {
        const elapsed = performance.now() - startMs;
        const progress = Math.min(1, elapsed / totalMs);
        let speechAmplitude = 0;
        if (ampEnvelope && ampEnvelope.length > 0) {
          const frameIdx = Math.min(
            ampEnvelope.length - 1,
            Math.max(0, Math.floor((elapsed / 1000) * 30))
          );
          speechAmplitude = ampEnvelope[frameIdx];
        }
        drawCompositeSceneFrame({
          ctx,
          width,
          height,
          progress,
          scene,
          asset,
          scene3dController,
          keyframeImg,
          aiArtworkImg,
          pollinationsImg,
          videoEl: importedVideoEl,
          aiVideoEl,
          presenterImg,
          speechAmplitude,
        });
        if (elapsed < totalMs) {
          setTimeout(tick, 28);
        } else {
          resolve();
        }
      };
      tick();
    });

    recorder.stop();
    const blob = await done;
    const videoUrl = URL.createObjectURL(blob);

    return {
      sceneNumber: scene.sceneNumber,
      provider: aiVideoEl ? 'higgsfield' : has3dChar ? 'character-3d' : 'ai-generated',
      sourceType:
        has3dChar && hasVideo
          ? 'mixed-media'
          : has3dChar
            ? '3d-character'
            : hasVideo
              ? 'ai-animation'
              : 'ai-animation',
      sourceTool: aiVideoEl ? 'higgsfield' : has3dChar ? 'character-3d' : 'ai-generated',
      durationSec: Number(clampedDur.toFixed(2)),
      width,
      height,
      fps: 30,
      videoFile: `scene_${String(scene.sceneNumber).padStart(2, '0')}.${ext}`,
      videoUrl,
      status: 'completed',
    };
  } finally {
    scene3dController?.dispose();
    cleanupStockVideo(importedVideoEl);
    cleanupStockVideo(aiVideoEl);
  }
}

export async function assembleFinalVideoInBrowser(params: {
  storyboard: StoryboardScene[];
  assets: ScenePromptAsset[];
  voiceovers: VoiceoverClip[];
  aspectRatio: AspectRatio;
  burnSubtitles: boolean;
  masterPlan?: MasterPlan;
  language?: VideoLanguage;
}): Promise<FinalVideoOutput> {
  const {
    storyboard,
    assets,
    voiceovers,
    aspectRatio,
    burnSubtitles,
    masterPlan,
    language = 'en',
  } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }
  const dest = audioCtx.createMediaStreamDestination();

  // Preload clean AI keyframe plates, presenter portrait photo, and decoded narration audio buffers
  const presenterPortraitSrc =
    masterPlan?.presenterProfile?.sourceImageDataUrl ||
    assets[0]?.characterScene?.presenterProfile?.sourceImageDataUrl;
  const [presenterImg, prepared] = await Promise.all([
    loadImageSafe(presenterPortraitSrc),
    Promise.all(
      storyboard.map(async (scene) => {
        const asset = assets.find((a) => a.sceneNumber === scene.sceneNumber) || assets[0];
        const vo = voiceovers.find((v) => v.sceneNumber === scene.sceneNumber);
        const [keyframeImg, aiArtworkImg, audioBuf] = await Promise.all([
          loadImage(asset.keyframeUrl),
          loadImageSafe(asset.aiArtworkUrl),
          vo ? decodeWavToBuffer(audioCtx, vo.audioUrl) : Promise.resolve(null),
        ]);
        const dur = Math.max(2.5, audioBuf ? audioBuf.duration + 0.35 : vo?.durationSec || scene.targetDurationSec);
        return {
          scene,
          asset,
          keyframeImg,
          aiArtworkImg,
          pollinationsImg: null as HTMLImageElement | null,
          audioBuf,
          dur,
        };
      })
    ),
  ]);

  // Render crisp full-bleed poster thumbnail from AI plate (never stock images)
  const firstAsset = prepared[0]?.asset;
  const posterBackdrop = prepared[0]?.pollinationsImg || prepared[0]?.aiArtworkImg || prepared[0]?.keyframeImg;
  drawCinematicPosterCanvas({
    ctx,
    width,
    height,
    progress: 0.5,
    aspectRatio,
    masterPlan,
    fallbackTitle: storyboard[0]?.title || 'SceneFlow Production',
    sceneCount: storyboard.length,
    language,
    colorPalette: firstAsset?.colorPalette,
    backdropImg: posterBackdrop,
  });
  const posterUrl = canvas.toDataURL('image/jpeg', 0.9);

  const canvasStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mimeType, ext } = getSupportedRecorderMime();
  const recorder = mimeType
    ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 3_000_000 })
    : new MediaRecorder(combinedStream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
  });

  recorder.start(200);

  const posterDurationSec = 1.0;
  const chapters: VideoChapter[] = [];
  let cursorSec = 0;
  let aiVideoSceneCount = 0;
  let character3dCount = 0;

  // 0. 1-second Cinematic Title Poster Intro (00:00 - 00:01)
  await new Promise<void>((resolve) => {
    const posterStartMs = performance.now();
    const posterTotalMs = posterDurationSec * 1000;
    const tickPoster = () => {
      const elapsed = performance.now() - posterStartMs;
      const progress = Math.min(1, elapsed / posterTotalMs);
      drawCinematicPosterCanvas({
        ctx,
        width,
        height,
        progress,
        aspectRatio,
        masterPlan,
        fallbackTitle: storyboard[0]?.title || 'SceneFlow Production',
        sceneCount: storyboard.length,
        language,
        colorPalette: firstAsset?.colorPalette,
        backdropImg: posterBackdrop,
      });
      if (elapsed < posterTotalMs) {
        setTimeout(tickPoster, 28);
      } else {
        resolve();
      }
    };
    tickPoster();
  });
  cursorSec = posterDurationSec;

  for (const item of prepared) {
    const hasManualImportedClip = Boolean(
      item.asset.stockVideoUrl &&
        (item.asset.stockVideoCredit?.toLowerCase().includes('import') ||
          item.asset.stockVideoUrl.startsWith('blob:') ||
          item.asset.stockVideoUrl.startsWith('/api/runs/'))
    );
    const [importedVideoEl, aiVideoEl] = await Promise.all([
      hasManualImportedClip ? loadAiMediaVideo(item.asset.stockVideoUrl, 8000) : Promise.resolve(null),
      loadAiMediaVideo(item.asset.aiGeneratedVideoUrl, 30000),
    ]);
    let pollinationsFallbackImg = item.pollinationsImg;
    const artworkIsRasterPhoto = Boolean(
      item.aiArtworkImg &&
        item.aiArtworkImg.naturalWidth > 0 &&
        !(item.asset.aiArtworkUrl || '').startsWith('data:image/svg+xml')
    );
    if (!aiVideoEl && !importedVideoEl && !pollinationsFallbackImg && !artworkIsRasterPhoto) {
      try {
        const fbRes = await fetch('/api/agents/photorealistic-fallback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            queries: [item.asset.focalSubject || item.scene.title, item.scene.title],
            fallbackQuery: masterPlan?.projectTitle || item.scene.title,
            subjectAnchors: masterPlan?.subjectKeywords?.length
              ? masterPlan.subjectKeywords
              : [masterPlan?.projectTitle || item.scene.title],
            projectTitle: masterPlan?.projectTitle,
            subjectKeywords: masterPlan?.subjectKeywords,
            sceneTitle: item.scene.title,
            focalSubject: item.asset.focalSubject,
            narration: item.scene.narration,
          }),
        });
        if (fbRes.ok) {
          const fbJson = (await fbRes.json()) as { dataUrl?: string; imageDataUrl?: string };
          const imgUrl = fbJson.dataUrl || fbJson.imageDataUrl;
          if (imgUrl) {
            pollinationsFallbackImg = await loadImageSafe(imgUrl);
          }
        }
      } catch {
        // Continue to Pollinations single fallback
      }
      if (!pollinationsFallbackImg) {
        const seedPrompt = [masterPlan?.projectTitle, item.asset.focalSubject, item.scene.title, item.asset.masterPrompt]
          .filter(Boolean)
          .join('. ');
        pollinationsFallbackImg = await loadImageSafe(
          buildPollinationsAiBackdropUrl({
            prompt: seedPrompt,
            aspectRatio,
            seed: item.scene.sceneNumber * 137 + 19,
          })
        );
      }
    }

    let scene3dController: Scene3dController | null = null;
    const itemIs2dPresenter = Boolean(
      item.asset.characterScene?.presenterProfile?.enabled &&
        item.asset.characterScene.presenterProfile.animationStyle === '2d-illustrated'
    );
    const hasChar3d = Boolean(!itemIs2dPresenter && item.asset.characterScene);
    if (hasChar3d) character3dCount++;
    if (importedVideoEl || aiVideoEl) aiVideoSceneCount++;

    const startSec = cursorSec;
    const endSec = cursorSec + item.dur;
    chapters.push({
      sceneNumber: item.scene.sceneNumber,
      title: item.scene.title,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
    });

    let srcNode: AudioBufferSourceNode | null = null;
    const totalMs = item.dur * 1000;
    const ampEnvelope = computeAudioAmplitudeEnvelope(item.audioBuf, 30);

    try {
      if (hasChar3d) {
        scene3dController = createScene3dController({
          scene: item.scene,
          asset: item.asset,
          width,
          height,
          aspectRatio,
          presenterPortraitImg: presenterImg,
          transparentBackdrop: true,
        });
      }

      if (item.audioBuf) {
        srcNode = audioCtx.createBufferSource();
        srcNode.buffer = item.audioBuf;
        srcNode.connect(dest);
        srcNode.start();
      }

      const sceneStartMs = performance.now();
      await new Promise<void>((resolve) => {
        const tick = () => {
          const elapsed = performance.now() - sceneStartMs;
          const progress = Math.min(1, elapsed / totalMs);
          let speechAmplitude = 0;
          if (ampEnvelope && ampEnvelope.length > 0) {
            const frameIdx = Math.min(
              ampEnvelope.length - 1,
              Math.max(0, Math.floor((elapsed / 1000) * 30))
            );
            speechAmplitude = ampEnvelope[frameIdx];
          }
          drawCompositeSceneFrame({
            ctx,
            width,
            height,
            progress,
            scene: item.scene,
            asset: item.asset,
            scene3dController,
            keyframeImg: item.keyframeImg,
            aiArtworkImg: item.aiArtworkImg,
            pollinationsImg: pollinationsFallbackImg,
            videoEl: importedVideoEl,
            aiVideoEl,
            presenterImg,
            caption: burnSubtitles ? item.scene.onScreenCaption || item.scene.title : undefined,
            speechAmplitude,
          });
          if (elapsed < totalMs) {
            setTimeout(tick, 28);
          } else {
            resolve();
          }
        };
        tick();
      });
    } finally {
      scene3dController?.dispose();
      cleanupStockVideo(importedVideoEl);
      cleanupStockVideo(aiVideoEl);
      if (srcNode) {
        try {
          srcNode.stop();
          srcNode.disconnect();
        } catch {
          // Ignore already stopped source
        }
      }
    }

    cursorSec = endSec;
  }

  recorder.stop();
  const finalBlob = await done;
  await audioCtx.close().catch(() => {});

  const videoUrl = URL.createObjectURL(finalBlob);
  return {
    videoUrl,
    videoFile: `final_video.${ext}`,
    posterUrl,
    posterDurationSec,
    durationSec: Number(cursorSec.toFixed(2)),
    width,
    height,
    fileSizeBytes: finalBlob.size,
    codec: ext === 'mp4' ? 'H.264 / AAC' : 'VP9 / Opus (Browser Composite)',
    ffmpegSteps: [
      'Prepended 1.0s full-bleed cinematic title poster intro (00:00–00:01) with fade transition.',
      character3dCount > 0
        ? `Composited ${character3dCount} animated presenter/character scene(s) over ${aiVideoSceneCount}/${prepared.length} full-screen AI generated background video(s) (${width}x${height} @ 30fps).`
        : `Composited ${prepared.length} full-screen 100% edge-to-edge AI generated background video scene(s) (${aiVideoSceneCount} LTX diffusion clip(s) @ ${width}x${height} 30fps).`,
      'Mixed Gemini TTS WAV narration tracks with Web Audio API synchronization.',
      burnSubtitles
        ? 'Composited time-aligned scene captions and encoded final video stream.'
        : 'Composited synchronized video stream for playback and download.',
    ],
    chapters,
  };
}
