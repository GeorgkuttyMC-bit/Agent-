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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load scene keyframe image'));
    img.src = src;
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

async function loadStockVideo(url: string | undefined, timeoutMs = 6000): Promise<HTMLVideoElement | null> {
  if (!url) return null;
  return new Promise((resolve) => {
    const video = document.createElement('video');
    if (!url.startsWith('blob:') && !url.startsWith('data:')) {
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

    video.src = url;
    video.load();
  });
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

    drawAnimatedMotifs(ctx, width, height, progress, animPlan.animatedMotifs);
    drawEnvironmentEffect(
      ctx,
      width,
      height,
      progress,
      animPlan.environmentEffect,
      accentColor,
      scene.sceneNumber,
      0.65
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

    drawAnimatedMotifs(ctx, width, height, progress, animPlan.animatedMotifs);
    drawEnvironmentEffect(
      ctx,
      width,
      height,
      progress,
      animPlan.environmentEffect,
      accentColor,
      scene.sceneNumber,
      1.0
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

type CompositeSegmentKind = '3d' | 'ai-video' | 'video' | 'still' | 'still2' | 'ai-plate';

function drawCompositeSceneFrame(params: {
  ctx: CanvasRenderingContext2D;
  blendCanvas: HTMLCanvasElement;
  width: number;
  height: number;
  progress: number;
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  scene3dController: Scene3dController | null;
  keyframeImg: HTMLImageElement;
  aiArtworkImg: HTMLImageElement | null;
  stillImg: HTMLImageElement | null;
  secondaryStillImg: HTMLImageElement | null;
  videoEl: HTMLVideoElement | null;
  aiVideoEl?: HTMLVideoElement | null;
  presenterImg?: HTMLImageElement | null;
  caption?: string;
  speechAmplitude?: number;
}) {
  const {
    ctx,
    blendCanvas,
    width,
    height,
    progress,
    scene,
    asset,
    scene3dController,
    keyframeImg,
    aiArtworkImg,
    stillImg,
    secondaryStillImg,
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
  const isRealistic3d = Boolean(!asset.characterScene && asset.realisticScene && scene3dController);
  const hasStockVideo = Boolean(
    videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0
  );
  const hasAiVideo = Boolean(
    aiVideoEl && aiVideoEl.readyState >= 2 && aiVideoEl.videoWidth > 0 && aiVideoEl.videoHeight > 0
  );
  const primaryStill = stillImg && stillImg.naturalWidth > 0 ? stillImg : null;
  const secondaryStill = secondaryStillImg && secondaryStillImg.naturalWidth > 0 ? secondaryStillImg : null;
  const aiPlate = aiArtworkImg && aiArtworkImg.naturalWidth > 0 ? aiArtworkImg : keyframeImg;

  // 2D Illustrated Presenter Explainer keeps the animated character on-screen continuously alongside live topic visuals
  if (is2dPresenter && presenterProfile) {
    const visualSource: HTMLImageElement | HTMLVideoElement | null = hasStockVideo
      ? videoEl
      : primaryStill || aiPlate;
    drawAnimatedPresenterExplainerStage({
      ctx,
      width,
      height,
      progress: p,
      scene,
      asset,
      presenter: presenterProfile,
      presenterPhotoImg: presenterImg,
      visualSource,
      speechAmplitude,
      caption,
    });
    let fadeAlpha = 0;
    if (p < 0.06) fadeAlpha = 1 - p / 0.06;
    else if (p > 0.94) fadeAlpha = (p - 0.94) / 0.06;
    if (fadeAlpha > 0) {
      ctx.fillStyle = `rgba(9, 11, 16, ${Math.min(0.85, fadeAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }
    return;
  }

  const segments: Array<{ kind: CompositeSegmentKind; start: number; end: number }> = [];
  if (isChar3d && presenterProfile?.enabled) {
    // 3D Presenter keeps the animated person on stage with the in-scene 3D topic monitor
    if (hasStockVideo) {
      segments.push(
        { kind: '3d', start: 0, end: 0.68 },
        { kind: 'video', start: 0.68, end: 1.0 }
      );
    } else {
      segments.push({ kind: '3d', start: 0, end: 1.0 });
    }
  } else if (isChar3d) {
    if (hasStockVideo && primaryStill) {
      segments.push(
        { kind: '3d', start: 0, end: 0.42 },
        { kind: 'video', start: 0.42, end: 0.74 },
        { kind: 'still', start: 0.74, end: 1.0 }
      );
    } else if (hasStockVideo) {
      segments.push(
        { kind: '3d', start: 0, end: 0.54 },
        { kind: 'video', start: 0.54, end: 1.0 }
      );
    } else if (primaryStill) {
      segments.push(
        { kind: '3d', start: 0, end: 0.56 },
        { kind: 'still', start: 0.56, end: 1.0 }
      );
    } else {
      segments.push({ kind: '3d', start: 0, end: 1.0 });
    }
  } else if (hasAiVideo) {
    // Prioritize Higgsfield-style free AI diffusion video blended with verified stills / footage / 3D PBR
    if (hasStockVideo && primaryStill) {
      segments.push(
        { kind: 'ai-video', start: 0, end: 0.40 },
        { kind: 'still', start: 0.40, end: 0.70 },
        { kind: 'video', start: 0.70, end: 1.0 }
      );
    } else if (primaryStill && secondaryStill) {
      segments.push(
        { kind: 'ai-video', start: 0, end: 0.44 },
        { kind: 'still', start: 0.44, end: 0.72 },
        { kind: 'still2', start: 0.72, end: 1.0 }
      );
    } else if (primaryStill) {
      segments.push(
        { kind: 'ai-video', start: 0, end: 0.54 },
        { kind: 'still', start: 0.54, end: 1.0 }
      );
    } else if (hasStockVideo) {
      segments.push(
        { kind: 'ai-video', start: 0, end: 0.56 },
        { kind: 'video', start: 0.56, end: 1.0 }
      );
    } else if (isRealistic3d) {
      segments.push(
        { kind: 'ai-video', start: 0, end: 0.64 },
        { kind: '3d', start: 0.64, end: 1.0 }
      );
    } else {
      segments.push({ kind: 'ai-video', start: 0, end: 1.0 });
    }
  } else {
    // AI Generated Realistic Video Mode (without external diffusion clip)
    if (hasStockVideo && primaryStill && secondaryStill) {
      segments.push(
        { kind: 'video', start: 0, end: 0.38 },
        { kind: 'still', start: 0.38, end: 0.70 },
        { kind: 'still2', start: 0.70, end: 1.0 }
      );
    } else if (hasStockVideo && primaryStill) {
      segments.push(
        { kind: 'video', start: 0, end: 0.46 },
        { kind: 'still', start: 0.46, end: 0.78 },
        ...(isRealistic3d ? [{ kind: '3d' as const, start: 0.78, end: 1.0 }] : [{ kind: 'ai-plate' as const, start: 0.78, end: 1.0 }])
      );
    } else if (hasStockVideo) {
      segments.push(
        { kind: 'video', start: 0, end: 0.62 },
        ...(isRealistic3d ? [{ kind: '3d' as const, start: 0.62, end: 1.0 }] : [{ kind: 'ai-plate' as const, start: 0.62, end: 1.0 }])
      );
    } else if (primaryStill && secondaryStill) {
      segments.push(
        { kind: 'still', start: 0, end: 0.44 },
        ...(isRealistic3d
          ? [
              { kind: '3d' as const, start: 0.44, end: 0.72 },
              { kind: 'still2' as const, start: 0.72, end: 1.0 },
            ]
          : [{ kind: 'still2' as const, start: 0.44, end: 1.0 }])
      );
    } else if (primaryStill) {
      segments.push(
        { kind: 'still', start: 0, end: 0.60 },
        ...(isRealistic3d ? [{ kind: '3d' as const, start: 0.60, end: 1.0 }] : [{ kind: 'ai-plate' as const, start: 0.60, end: 1.0 }])
      );
    } else if (isRealistic3d) {
      segments.push(
        { kind: '3d', start: 0, end: 0.58 },
        { kind: 'ai-plate', start: 0.58, end: 1.0 }
      );
    } else {
      segments.push({ kind: 'ai-plate', start: 0, end: 1.0 });
    }
  }

  const renderSegment = (
    targetCtx: CanvasRenderingContext2D,
    seg: { kind: CompositeSegmentKind; start: number; end: number }
  ) => {
    const segSpan = Math.max(0.05, seg.end - seg.start);
    const localP = Math.max(0, Math.min(1, (p - seg.start) / segSpan));
    if (seg.kind === '3d' && scene3dController) {
      scene3dController.renderToCanvas(targetCtx, p, caption, true, speechAmplitude);
    } else if (seg.kind === 'ai-video' && aiVideoEl) {
      drawAnimatedSceneFrame({
        ctx: targetCtx,
        width,
        height,
        progress: p,
        scene,
        asset,
        keyframeImg: primaryStill || aiPlate,
        videoEl: aiVideoEl,
        mode: 'video',
        caption,
        disableEdgeFade: true,
      });
    } else if (seg.kind === 'video') {
      drawAnimatedSceneFrame({
        ctx: targetCtx,
        width,
        height,
        progress: p,
        scene,
        asset,
        keyframeImg: primaryStill || aiPlate,
        videoEl,
        mode: 'video',
        caption,
        disableEdgeFade: true,
      });
    } else if (seg.kind === 'still2' && secondaryStill) {
      drawAnimatedSceneFrame({
        ctx: targetCtx,
        width,
        height,
        progress: localP,
        scene,
        asset,
        keyframeImg: secondaryStill,
        videoEl: null,
        mode: 'still',
        caption,
        disableEdgeFade: true,
      });
    } else if (seg.kind === 'still' && primaryStill) {
      drawAnimatedSceneFrame({
        ctx: targetCtx,
        width,
        height,
        progress: localP,
        scene,
        asset,
        keyframeImg: primaryStill,
        videoEl: null,
        mode: 'still',
        caption,
        disableEdgeFade: true,
      });
    } else {
      drawAnimatedSceneFrame({
        ctx: targetCtx,
        width,
        height,
        progress: localP,
        scene,
        asset,
        keyframeImg: aiPlate,
        videoEl: null,
        mode: 'still',
        caption,
        disableEdgeFade: true,
      });
    }
  };

  let activeIdx = segments.findIndex((s) => p >= s.start && p <= s.end);
  if (activeIdx < 0) activeIdx = segments.length - 1;
  const activeSeg = segments[activeIdx];
  const nextSeg = segments[activeIdx + 1];
  const xfadeHalf = 0.045;

  renderSegment(ctx, activeSeg);

  if (nextSeg && p >= activeSeg.end - xfadeHalf) {
    const t = Math.max(0, Math.min(1, (p - (activeSeg.end - xfadeHalf)) / (xfadeHalf * 2)));
    const bCtx = blendCanvas.getContext('2d');
    if (bCtx) {
      bCtx.clearRect(0, 0, width, height);
      renderSegment(bCtx, nextSeg);
      ctx.save();
      ctx.globalAlpha = easeInOutSine(t);
      ctx.drawImage(blendCanvas, 0, 0);
      ctx.restore();
    }
  } else if (activeIdx > 0 && p <= activeSeg.start + xfadeHalf) {
    const prevSeg = segments[activeIdx - 1];
    const t = Math.max(0, Math.min(1, (p - (activeSeg.start - xfadeHalf)) / (xfadeHalf * 2)));
    const bCtx = blendCanvas.getContext('2d');
    if (bCtx) {
      renderSegment(ctx, prevSeg);
      bCtx.clearRect(0, 0, width, height);
      renderSegment(bCtx, activeSeg);
      ctx.save();
      ctx.globalAlpha = easeInOutSine(t);
      ctx.drawImage(blendCanvas, 0, 0);
      ctx.restore();
    }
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

  const [keyframeImg, aiArtworkImg, stillImg, secondaryStillImg, presenterImg, videoEl, aiVideoEl] =
    await Promise.all([
      loadImage(asset.keyframeUrl),
      loadImageSafe(asset.aiArtworkUrl),
      loadImageSafe(asset.stockImageUrl),
      loadImageSafe(asset.secondaryStockImageUrl),
      loadImageSafe(resolvedPresenterSrc),
      loadStockVideo(asset.stockVideoUrl, 6000),
      loadStockVideo(asset.aiGeneratedVideoUrl, 9000),
    ]);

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
  const has3d = Boolean(!is2dPresenter && (asset.characterScene || asset.realisticScene));
  const hasVideo = Boolean(videoEl || aiVideoEl);
  const hasStill = Boolean(stillImg || secondaryStillImg || (!asset.characterScene && asset.stockSourceTitle));
  const mediaLayersCount = [has3d || is2dPresenter, hasVideo, hasStill].filter(Boolean).length;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const blendCanvas = document.createElement('canvas');
  blendCanvas.width = width;
  blendCanvas.height = height;

  let scene3dController: Scene3dController | null = null;
  if (has3d) {
    scene3dController = createScene3dController({
      scene,
      asset,
      width,
      height,
      aspectRatio,
      topicStillImg: stillImg,
      presenterPortraitImg: presenterImg,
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
          blendCanvas,
          width,
          height,
          progress,
          scene,
          asset,
          scene3dController,
          keyframeImg,
          aiArtworkImg,
          stillImg,
          secondaryStillImg,
          videoEl,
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
      provider: aiVideoEl ? 'higgsfield' : has3d ? 'character-3d' : 'ai-generated',
      sourceType:
        mediaLayersCount >= 2
          ? 'mixed-media'
          : hasVideo
            ? aiVideoEl
              ? 'ai-animation'
              : 'stock-video'
            : has3d
              ? '3d-character'
              : 'ai-animation',
      sourceTool: aiVideoEl ? 'higgsfield' : has3d ? 'character-3d' : 'ai-generated',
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
    cleanupStockVideo(videoEl);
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

  const blendCanvas = document.createElement('canvas');
  blendCanvas.width = width;
  blendCanvas.height = height;

  const audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }
  const dest = audioCtx.createMediaStreamDestination();

  // Preload lightweight keyframe plates, presenter portrait photo, still images, and decoded narration audio buffers
  const presenterPortraitSrc =
    masterPlan?.presenterProfile?.sourceImageDataUrl ||
    assets[0]?.characterScene?.presenterProfile?.sourceImageDataUrl;
  const [presenterImg, prepared] = await Promise.all([
    loadImageSafe(presenterPortraitSrc),
    Promise.all(
      storyboard.map(async (scene) => {
        const asset = assets.find((a) => a.sceneNumber === scene.sceneNumber) || assets[0];
        const vo = voiceovers.find((v) => v.sceneNumber === scene.sceneNumber);
        const [keyframeImg, aiArtworkImg, stillImg, secondaryStillImg, audioBuf] = await Promise.all([
          loadImage(asset.keyframeUrl),
          loadImageSafe(asset.aiArtworkUrl),
          loadImageSafe(asset.stockImageUrl),
          loadImageSafe(asset.secondaryStockImageUrl),
          vo ? decodeWavToBuffer(audioCtx, vo.audioUrl) : Promise.resolve(null),
        ]);
        const dur = Math.max(2.5, audioBuf ? audioBuf.duration + 0.35 : vo?.durationSec || scene.targetDurationSec);
        return { scene, asset, keyframeImg, aiArtworkImg, stillImg, secondaryStillImg, audioBuf, dur };
      })
    ),
  ]);

  // Render crisp still poster thumbnail (at peak clarity before fade) for <video poster=...>
  const firstAsset = prepared[0]?.asset;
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
    backdropImg: prepared[0]?.stillImg || prepared[0]?.keyframeImg,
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
  let stockSceneCount = 0;
  let stillSceneCount = 0;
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
        backdropImg: prepared[0]?.stillImg || prepared[0]?.keyframeImg,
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
    // Sequentially load stock/AI diffusion video and build 3D scene rig per scene to minimize memory usage
    const [videoEl, aiVideoEl] = await Promise.all([
      loadStockVideo(item.asset.stockVideoUrl, 6000),
      loadStockVideo(item.asset.aiGeneratedVideoUrl, 9000),
    ]);
    let scene3dController: Scene3dController | null = null;
    const itemIs2dPresenter = Boolean(
      item.asset.characterScene?.presenterProfile?.enabled &&
        item.asset.characterScene.presenterProfile.animationStyle === '2d-illustrated'
    );
    if (!itemIs2dPresenter && (item.asset.characterScene || item.asset.realisticScene)) character3dCount++;
    if (videoEl || aiVideoEl) stockSceneCount++;
    if (item.stillImg || item.secondaryStillImg || !item.asset.characterScene) stillSceneCount++;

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
      if (!itemIs2dPresenter && (item.asset.characterScene || item.asset.realisticScene)) {
        scene3dController = createScene3dController({
          scene: item.scene,
          asset: item.asset,
          width,
          height,
          aspectRatio,
          topicStillImg: item.stillImg,
          presenterPortraitImg: presenterImg,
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
            blendCanvas,
            width,
            height,
            progress,
            scene: item.scene,
            asset: item.asset,
            scene3dController,
            keyframeImg: item.keyframeImg,
            aiArtworkImg: item.aiArtworkImg,
            stillImg: item.stillImg,
            secondaryStillImg: item.secondaryStillImg,
            videoEl,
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
      cleanupStockVideo(videoEl);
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
      'Prepended 1.0s cinematic title poster intro (00:00–00:01) with fade transition.',
      character3dCount > 0
        ? `Composited ${character3dCount} 3D animation(s), ${stockSceneCount} video clip(s), and ${stillSceneCount} still image(s) (${width}x${height} @ 30fps).`
        : `Composited ${prepared.length} AI generated cinema scenes (${stockSceneCount} live footage blend(s), ${stillSceneCount} AI visual plate(s) @ ${width}x${height} 30fps).`,
      'Mixed Gemini TTS WAV narration tracks with Web Audio API synchronization.',
      burnSubtitles
        ? 'Composited time-aligned scene captions and encoded final video stream.'
        : 'Composited synchronized video stream for playback and download.',
    ],
    chapters,
  };
}
