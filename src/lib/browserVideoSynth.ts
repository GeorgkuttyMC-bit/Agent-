import type {
  AnimatedVectorMotif,
  AnimationEffectType,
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
import { draw2dAnimatedCharacterScene, drawCinematicPosterCanvas } from './character2dDrawer';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load scene keyframe image'));
    img.src = src;
  });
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

function drawEnvironmentEffect(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  effect: AnimationEffectType,
  accentColor: string,
  seed: number,
  intensity = 1
) {
  ctx.save();
  const alphaBoost = Math.max(0.25, Math.min(1, intensity));

  switch (effect) {
    case 'mist-drift': {
      for (let i = 0; i < 4; i++) {
        const x = ((progress * (0.28 + i * 0.08) + i * 0.27 + seed * 0.11) % 1.4 - 0.2) * width;
        const y = height * (0.52 + i * 0.11);
        const rad = Math.max(width, height) * (0.28 + (i % 2) * 0.1);
        const g = ctx.createRadialGradient(x, y, 8, x, y, rad);
        g.addColorStop(0, `rgba(226, 232, 240, ${(0.16 * alphaBoost).toFixed(2)})`);
        g.addColorStop(1, 'rgba(226, 232, 240, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      break;
    }

    case 'rain-streaks': {
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.28 * alphaBoost).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 42; i++) {
        const px = ((i * 97 + seed * 43 + progress * width * 0.35) % (width + 80)) - 40;
        const py = ((i * 73 + progress * height * 2.8) % (height + 80)) - 40;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 10, py + 26);
        ctx.stroke();
      }
      break;
    }

    case 'ember-sparks': {
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 24; i++) {
        const phase = i * 1.37 + seed * 1.9;
        const rx = ((Math.sin(phase + progress * 2.6) * 0.04 + ((i * 0.173) % 1)) * width) % width;
        const ry = ((1 - ((progress * (0.65 + (i % 4) * 0.15) + i * 0.09) % 1)) * height);
        const radius = 1.5 + (i % 3) * 1.6;
        ctx.beginPath();
        ctx.arc(rx, ry, radius, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? `${accentColor}AA` : `rgba(253, 186, 116, ${(0.75 * alphaBoost).toFixed(2)})`;
        ctx.fill();
      }
      break;
    }

    case 'starfield': {
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 48; i++) {
        const sx = ((i * 193 + seed * 67 + progress * 24) % width);
        const sy = ((i * 131 + seed * 29) % (height * 0.8));
        const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(progress * Math.PI * (2 + (i % 4)) + i));
        const r = 0.9 + (i % 3) * 0.7;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(248, 250, 252, ${(twinkle * 0.65 * alphaBoost).toFixed(2)})`;
        ctx.fill();
      }
      break;
    }

    case 'water-ripples': {
      ctx.strokeStyle = `rgba(125, 211, 252, ${(0.28 * alphaBoost).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 6; i++) {
        const cycle = (progress * 1.6 + i * 0.18) % 1;
        const cx = width * (0.18 + ((i * 0.19) % 0.68));
        const cy = height * (0.64 + (i % 3) * 0.08);
        const rx = 24 + cycle * 110;
        const ry = 7 + cycle * 28;
        ctx.globalAlpha = (1 - cycle) * 0.45 * alphaBoost;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }

    case 'sunbeams': {
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 4; i++) {
        const shift = Math.sin(progress * Math.PI * 2 + i) * 45;
        const x1 = width * (0.12 + i * 0.16) + shift;
        const x2 = x1 + width * 0.28;
        const beamGrad = ctx.createLinearGradient(x1, 0, x2, height);
        beamGrad.addColorStop(0, `${accentColor}2A`);
        beamGrad.addColorStop(0.65, 'rgba(255, 245, 220, 0.08)');
        beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(x1 - 35, 0);
        ctx.lineTo(x1 + 55, 0);
        ctx.lineTo(x2 + 120, height);
        ctx.lineTo(x2 - 80, height);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'circuit-pulses': {
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = `${accentColor}38`;
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const y = height * (0.18 + i * 0.16);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();

        const pulseX = ((progress * (0.8 + i * 0.15) + i * 0.23) % 1) * width;
        ctx.beginPath();
        ctx.arc(pulseX, y, 4, 0, Math.PI * 2);
        ctx.fillStyle = `${accentColor}CC`;
        ctx.fill();
      }
      break;
    }

    case 'fireflies':
    default: {
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 16; i++) {
        const phase = i * 1.7 + seed * 2.1;
        const mx = ((Math.sin(phase + progress * 2.2) * 0.4 + 0.5) * width + i * 53) % width;
        const my = ((Math.cos(phase * 0.8 + progress * 1.7) * 0.35 + 0.5) * height) % height;
        const glow = 0.35 + 0.65 * Math.abs(Math.sin(progress * Math.PI * 3 + i));
        const r = 2.2 + (i % 3) * 1.8;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? `${accentColor}${Math.round(glow * 140).toString(16).padStart(2, '0')}` : `rgba(255,255,255,${(glow * 0.45 * alphaBoost).toFixed(2)})`;
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();
}

function drawAnimatedMotifs(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  motifs: AnimatedVectorMotif[]
) {
  if (!motifs || motifs.length === 0) return;

  const sx = width / 1280;
  const sy = height / 720;
  const sMin = Math.min(sx, sy);

  for (let i = 0; i < motifs.length; i++) {
    const m = motifs[i];
    const speed = m.speed ?? 1;
    const amp = m.amplitude ?? 32;
    const t = progress * Math.PI * 2 * speed + i * 0.9;

    let dx = 0;
    let dy = 0;
    let scalePulse = 1;

    switch (m.motion) {
      case 'sway':
        dx = Math.sin(t) * amp * sx;
        dy = Math.cos(t * 0.5) * (amp * 0.25) * sy;
        break;
      case 'orbit':
        dx = Math.cos(t) * amp * sx;
        dy = Math.sin(t) * (amp * 0.65) * sy;
        break;
      case 'rise':
        dx = Math.sin(t) * (amp * 0.4) * sx;
        dy = -progress * amp * 2.2 * sy;
        break;
      case 'glide-x':
        dx = (progress - 0.5) * amp * 3.0 * sx;
        dy = Math.sin(t * 0.5) * (amp * 0.2) * sy;
        break;
      case 'pulse':
        scalePulse = 1 + 0.14 * Math.sin(t);
        break;
      case 'float':
      default:
        dx = Math.sin(t * 0.7) * (amp * 0.45) * sx;
        dy = Math.sin(t) * amp * 0.65 * sy;
        break;
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0.08, Math.min(0.85, m.opacity ?? 0.38));
    if (m.fill && m.fill !== 'none') {
      ctx.fillStyle = m.fill;
    }
    if (m.stroke && m.stroke !== 'none') {
      ctx.strokeStyle = m.stroke;
      ctx.lineWidth = 2 * sMin;
    }

    const cx = (m.cx ?? 640) * sx + dx;
    const cy = (m.cy ?? 320) * sy + dy;

    if (m.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(3, (m.r ?? 36) * sMin * scalePulse), 0, Math.PI * 2);
      if (m.fill !== 'none') ctx.fill();
      if (m.stroke) ctx.stroke();
    } else if (m.shape === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy,
        Math.max(4, (m.rx ?? 80) * sx * scalePulse),
        Math.max(4, (m.ry ?? 36) * sy * scalePulse),
        0,
        0,
        Math.PI * 2
      );
      if (m.fill !== 'none') ctx.fill();
      if (m.stroke) ctx.stroke();
    } else if (m.shape === 'path' && m.dOrPoints) {
      try {
        ctx.translate(dx, dy);
        ctx.scale(sx * scalePulse, sy * scalePulse);
        const path2d = new Path2D(m.dOrPoints);
        if (m.fill && m.fill !== 'none') ctx.fill(path2d);
        if (m.stroke) ctx.stroke(path2d);
      } catch {
        // Ignore invalid SVG path syntax cleanly
      }
    } else if (m.shape === 'polygon' && m.dOrPoints) {
      const nums = m.dOrPoints
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter((n) => Number.isFinite(n));
      if (nums.length >= 6) {
        ctx.beginPath();
        ctx.moveTo(nums[0] * sx + dx, nums[1] * sy + dy);
        for (let p = 2; p + 1 < nums.length; p += 2) {
          ctx.lineTo(nums[p] * sx + dx, nums[p + 1] * sy + dy);
        }
        ctx.closePath();
        if (m.fill !== 'none') ctx.fill();
        if (m.stroke) ctx.stroke();
      }
    }

    ctx.restore();
  }
}

function drawFrameOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  accentColor: string,
  sceneTitle?: string,
  sceneNumber?: number,
  isStockVideo = false,
  caption?: string
) {
  // Subtle editorial scene badge for stock video clips so they unify with keyframe plates
  if (isStockVideo && sceneTitle) {
    ctx.save();
    const label = `SCENE ${String(sceneNumber || 1).padStart(2, '0')} · ${sceneTitle}`;
    ctx.font = '600 15px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const boxW = Math.min(width - 64, ctx.measureText(label).width + 36);
    ctx.fillStyle = 'rgba(10, 13, 20, 0.72)';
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

  // Smooth dissolve at clip edges
  let fadeAlpha = 0;
  if (progress < 0.08) fadeAlpha = 1 - progress / 0.08;
  else if (progress > 0.92) fadeAlpha = (progress - 0.92) / 0.08;
  if (fadeAlpha > 0) {
    ctx.fillStyle = `rgba(9, 11, 16, ${Math.min(0.88, fadeAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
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
  caption?: string;
}) {
  const { ctx, width, height, progress, scene, asset, keyframeImg, videoEl, caption } = params;
  const accentColor = asset.colorPalette?.[2] || '#F59E0B';
  const eased = easeInOutSine(Math.max(0, Math.min(1, progress)));
  const animPlan: SceneAnimationPlan = asset.animationPlan || {
    environmentEffect: 'fireflies',
    animatedMotifs: [],
  };

  ctx.fillStyle = '#0B0D11';
  ctx.fillRect(0, 0, width, height);

  const hasLiveVideo =
    videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0;

  if (hasLiveVideo) {
    // Draw live stock video frame with gentle breathing push + subtle color grading wash
    const scale = 1.03 + 0.04 * eased;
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

    // Subtle painterly atmosphere tint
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
      0.55
    );
  } else {
    // Multi-layer AI animation: parallax keyframe + moving vector motifs + environment particles
    let scale = 1.04;
    let offsetX = 0;
    let offsetY = 0;
    const motion: CameraMotion = asset.cameraMotion || 'zoom-in';

    switch (motion) {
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

  drawFrameOverlays(
    ctx,
    width,
    height,
    progress,
    accentColor,
    scene.title,
    scene.sceneNumber,
    Boolean(hasLiveVideo),
    caption
  );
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

export async function synthesizeSceneClipInBrowser(params: {
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  durationSec: number;
  aspectRatio: AspectRatio;
}): Promise<VideoClipAsset> {
  const { scene, asset, durationSec, aspectRatio } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const clampedDur = Math.max(2.5, Math.min(12, durationSec));

  const [keyframeImg, videoEl] = await Promise.all([
    loadImage(asset.keyframeUrl),
    loadStockVideo(asset.stockVideoUrl, 6000),
  ]);

  const use2dCharacters = Boolean(asset.characterScene && !videoEl);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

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
        if (use2dCharacters) {
          draw2dAnimatedCharacterScene({
            ctx,
            width,
            height,
            progress,
            aspectRatio,
            scene,
            asset,
          });
        } else {
          drawAnimatedSceneFrame({
            ctx,
            width,
            height,
            progress,
            scene,
            asset,
            keyframeImg,
            videoEl,
          });
        }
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
      provider: use2dCharacters ? 'character-2d' : 'motion-synthesis',
      sourceType: videoEl ? 'stock-video' : use2dCharacters ? '2d-character' : 'ai-animation',
      sourceTool: use2dCharacters ? 'character-2d' : 'motion-synthesis',
      durationSec: Number(clampedDur.toFixed(2)),
      width,
      height,
      fps: 30,
      videoFile: `scene_${String(scene.sceneNumber).padStart(2, '0')}.${ext}`,
      videoUrl,
      status: 'completed',
    };
  } finally {
    cleanupStockVideo(videoEl);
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

  // Preload lightweight keyframe plates and decoded narration audio buffers
  const prepared = await Promise.all(
    storyboard.map(async (scene) => {
      const asset = assets.find((a) => a.sceneNumber === scene.sceneNumber) || assets[0];
      const vo = voiceovers.find((v) => v.sceneNumber === scene.sceneNumber);
      const keyframeImg = await loadImage(asset.keyframeUrl);
      const audioBuf = vo ? await decodeWavToBuffer(audioCtx, vo.audioUrl) : null;
      const dur = Math.max(2.5, audioBuf ? audioBuf.duration + 0.35 : vo?.durationSec || scene.targetDurationSec);
      return { scene, asset, keyframeImg, audioBuf, dur };
    })
  );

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
    backdropImg: prepared[0]?.keyframeImg,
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
  let character2dCount = 0;
  let aiAnimSceneCount = 0;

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
        backdropImg: prepared[0]?.keyframeImg,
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
    // Sequentially load stock/uploaded video per scene to avoid saturating mobile decoder memory
    const videoEl = await loadStockVideo(item.asset.stockVideoUrl, 6000);
    const use2dCharacters = Boolean(item.asset.characterScene && !videoEl);
    if (videoEl) stockSceneCount++;
    else if (use2dCharacters) character2dCount++;
    else aiAnimSceneCount++;

    const startSec = cursorSec;
    const endSec = cursorSec + item.dur;
    chapters.push({
      sceneNumber: item.scene.sceneNumber,
      title: item.scene.title,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
    });

    let srcNode: AudioBufferSourceNode | null = null;
    if (item.audioBuf) {
      srcNode = audioCtx.createBufferSource();
      srcNode.buffer = item.audioBuf;
      srcNode.connect(dest);
      srcNode.start();
    }

    const sceneStartMs = performance.now();
    const totalMs = item.dur * 1000;

    try {
      await new Promise<void>((resolve) => {
        const tick = () => {
          const elapsed = performance.now() - sceneStartMs;
          const progress = Math.min(1, elapsed / totalMs);
          if (use2dCharacters) {
            draw2dAnimatedCharacterScene({
              ctx,
              width,
              height,
              progress,
              aspectRatio,
              scene: item.scene,
              asset: item.asset,
              caption: burnSubtitles ? item.scene.onScreenCaption || item.scene.title : undefined,
            });
          } else {
            drawAnimatedSceneFrame({
              ctx,
              width,
              height,
              progress,
              scene: item.scene,
              asset: item.asset,
              keyframeImg: item.keyframeImg,
              videoEl,
              caption: burnSubtitles ? item.scene.onScreenCaption || item.scene.title : undefined,
            });
          }
          if (elapsed < totalMs) {
            setTimeout(tick, 28);
          } else {
            resolve();
          }
        };
        tick();
      });
    } finally {
      cleanupStockVideo(videoEl);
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
      `Composited ${character2dCount} 2D drawn character scene(s), ${stockSceneCount} video clip(s), and ${aiAnimSceneCount} layered scene(s) (${width}x${height} @ 30fps).`,
      'Mixed Gemini TTS WAV narration tracks with Web Audio API synchronization.',
      burnSubtitles
        ? 'Composited time-aligned scene captions and encoded final video stream.'
        : 'Composited synchronized video stream for playback and download.',
    ],
    chapters,
  };
}
