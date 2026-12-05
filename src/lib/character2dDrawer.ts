import type {
  AnimatedVectorMotif,
  AnimationEffectType,
  AspectRatio,
  CameraMotion,
  CharacterActorSpec,
  CharacterScenePlan,
  MasterPlan,
  SceneAnimationPlan,
  ScenePromptAsset,
  SceneStoryObject,
  StoryboardScene,
  VideoLanguage,
} from '../types/pipeline';
import { VIDEO_LANGUAGES } from '../types/pipeline';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(2)})`;
}

function shadeHex(hex: string, factor: number): string {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#1E293B';
  const r = clamp(Math.round(parseInt(clean.slice(0, 2), 16) * factor), 0, 255);
  const g = clamp(Math.round(parseInt(clean.slice(2, 4), 16) * factor), 0, 255);
  const b = clamp(Math.round(parseInt(clean.slice(4, 6), 16) * factor), 0, 255);
  return `rgb(${r}, ${g}, ${b})`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : last;
  }
  return lines;
}

export function drawCinematicPosterCanvas(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  aspectRatio: AspectRatio;
  masterPlan?: MasterPlan;
  fallbackTitle: string;
  sceneCount: number;
  language?: VideoLanguage;
  colorPalette?: [string, string, string];
  backdropImg?: HTMLImageElement | null;
}) {
  const {
    ctx,
    width,
    height,
    progress,
    aspectRatio,
    masterPlan,
    fallbackTitle,
    sceneCount,
    language = 'en',
    colorPalette,
    backdropImg,
  } = params;

  const p = clamp(progress, 0, 1);
  const bgDeep = colorPalette?.[0] || '#090C14';
  const bgMid = colorPalette?.[1] || '#161D2E';
  const accent = colorPalette?.[2] || '#F59E0B';
  const projectTitle = (masterPlan?.projectTitle || fallbackTitle || 'SceneFlow Production').trim();
  const thesis = (masterPlan?.thesis || '').trim();
  const visualTone = (masterPlan?.visualTone || '2D Animated Documentary').trim();
  const langLabel = VIDEO_LANGUAGES[language]?.label || 'English';

  ctx.save();
  ctx.fillStyle = bgDeep;
  ctx.fillRect(0, 0, width, height);

  // Smooth cinematic poster push-in (1.0 -> 1.055)
  const zoom = 1.0 + 0.055 * easeInOutSine(p);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-width / 2, -height / 2);

  if (backdropImg && backdropImg.naturalWidth > 0) {
    try {
      ctx.save();
      if ('filter' in ctx) {
        ctx.filter = 'blur(8px) brightness(0.38) saturate(1.25)';
      }
      const coverScale = Math.max(
        width / backdropImg.naturalWidth,
        height / backdropImg.naturalHeight
      );
      const dw = backdropImg.naturalWidth * coverScale;
      const dh = backdropImg.naturalHeight * coverScale;
      ctx.drawImage(backdropImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
      ctx.restore();
    } catch {
      // Fallback gradient below
    }
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, bgDeep);
    bgGrad.addColorStop(0.5, bgMid);
    bgGrad.addColorStop(1, '#05070B');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);
  }

  // Deep dramatic theatrical radial spotlight
  const spot = ctx.createRadialGradient(
    width * 0.5,
    height * 0.44,
    Math.min(width, height) * 0.04,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  spot.addColorStop(0, hexToRgba(accent, 0.24));
  spot.addColorStop(0.45, hexToRgba(bgMid, 0.72));
  spot.addColorStop(1, 'rgba(5, 7, 12, 0.94)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, width, height);

  // Subtle anamorphic light sweep across poster
  const sweepX = lerp(-width * 0.3, width * 1.3, p);
  const sweepGrad = ctx.createLinearGradient(sweepX - 180, 0, sweepX + 180, height);
  sweepGrad.addColorStop(0, 'rgba(255,255,255,0)');
  sweepGrad.addColorStop(0.5, hexToRgba(accent, 0.1));
  sweepGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sweepGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle floating dust / film sparkle particles
  ctx.save();
  for (let i = 0; i < 24; i++) {
    const px = (i * 157 + p * 46) % width;
    const py = (i * 109 + Math.sin(p * Math.PI * 2 + i) * 16) % height;
    const alpha = 0.16 + 0.34 * Math.abs(Math.sin(p * Math.PI * 2 + i * 1.1));
    ctx.beginPath();
    ctx.arc(px, py, 1 + (i % 3) * 0.85, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? hexToRgba(accent, alpha) : `rgba(248,250,252,${alpha.toFixed(2)})`;
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();

  // Theatrical letterbox bars
  const barH = aspectRatio === '16:9' ? Math.round(height * 0.065) : Math.round(height * 0.055);
  ctx.fillStyle = '#040508';
  ctx.fillRect(0, 0, width, barH);
  ctx.fillRect(0, height - barH, width, barH);

  // Museum poster double border inside letterbox frame
  const padX = aspectRatio === '16:9' ? 42 : 28;
  const padY = barH + 18;
  ctx.strokeStyle = hexToRgba(accent, 0.42);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padX, padY, width - padX * 2, height - padY * 2);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(padX + 8, padY + 8, width - (padX + 8) * 2, height - (padY + 8) * 2);

  // Top studio eyebrow
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accent;
  ctx.font = `700 ${aspectRatio === '16:9' ? 14 : 13}px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif`;
  const eyebrow = `SCENEFLOW STUDIO PRESENTS  ·  ${langLabel.toUpperCase()}`;
  ctx.fillText(eyebrow, width / 2, padY + 42, width - padX * 3);

  // Center Theatrical Title
  const titleFontSize = aspectRatio === '16:9' ? 54 : 42;
  ctx.font = `800 ${titleFontSize}px "Space Grotesk", "Noto Sans Malayalam", "Plus Jakarta Sans", sans-serif`;
  const titleMaxW = width - padX * 3.4;
  const titleLines = wrapCanvasText(ctx, projectTitle, titleMaxW, 3);
  const lineH = titleFontSize * 1.18;
  const blockH = titleLines.length * lineH;
  const titleCenterY = height * 0.44 - blockH / 2 + lineH / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#F8FAFC';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, titleCenterY + idx * lineH, titleMaxW);
  });
  ctx.restore();

  // Ornamental divider with glowing center diamond
  const divY = titleCenterY + (titleLines.length - 0.5) * lineH + 24;
  const divHalfW = Math.min(180, width * 0.2);
  ctx.strokeStyle = hexToRgba(accent, 0.68);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(width / 2 - divHalfW, divY);
  ctx.lineTo(width / 2 - 14, divY);
  ctx.moveTo(width / 2 + 14, divY);
  ctx.lineTo(width / 2 + divHalfW, divY);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(width / 2, divY - 6);
  ctx.lineTo(width / 2 + 6, divY);
  ctx.lineTo(width / 2, divY + 6);
  ctx.lineTo(width / 2 - 6, divY);
  ctx.closePath();
  ctx.fill();

  // Thesis / Logline
  if (thesis) {
    ctx.font = `400 ${aspectRatio === '16:9' ? 20 : 17}px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
    const thesisLines = wrapCanvasText(ctx, thesis, width - padX * 4, 2);
    thesisLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, divY + 34 + idx * 27, width - padX * 3.6);
    });
  }

  // Bottom billing block
  ctx.font = `600 12px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
  const billing = `${sceneCount} SCENES  ·  ${visualTone.slice(0, 36).toUpperCase()}  ·  FREE 2D AI PRODUCTION`;
  ctx.fillText(billing, width / 2, height - padY - 30, width - padX * 3);

  // Smooth fade-in (0..0.18) and fade-out (0.82..1.0)
  let fadeAlpha = 0;
  if (p < 0.18) fadeAlpha = 1 - p / 0.18;
  else if (p > 0.82) fadeAlpha = (p - 0.82) / 0.18;
  if (fadeAlpha > 0) {
    ctx.fillStyle = `rgba(4, 5, 8, ${Math.min(0.96, fadeAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.restore();
}

function getCameraOffset(
  cameraMotion: CameraMotion | undefined,
  progress: number,
  width: number,
  height: number
): { panX: number; panY: number; zoom: number } {
  const e = easeInOutSine(progress);
  switch (cameraMotion) {
    case 'zoom-out':
      return { panX: 0, panY: 0, zoom: lerp(1.09, 1.0, e) };
    case 'pan-right':
      return { panX: lerp(width * 0.032, -width * 0.032, e), panY: 0, zoom: 1.06 };
    case 'pan-left':
      return { panX: lerp(-width * 0.032, width * 0.032, e), panY: 0, zoom: 1.06 };
    case 'drift':
      return {
        panX: Math.sin(progress * Math.PI * 2) * width * 0.018,
        panY: Math.cos(progress * Math.PI * 2) * height * 0.01,
        zoom: 1.045 + 0.015 * Math.sin(progress * Math.PI),
      };
    case 'zoom-in':
    default:
      return { panX: 0, panY: lerp(height * 0.008, -height * 0.006, e), zoom: lerp(1.0, 1.08, e) };
  }
}

function drawLayered2dBackdrop(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  plan: CharacterScenePlan;
  palette: [string, string, string];
  cam: { panX: number; panY: number; zoom: number };
}) {
  const { ctx, width, height, progress, plan, palette, cam } = params;
  const isChalk = plan.drawingStyle === 'chalk-sketch';
  const isWatercolor = plan.drawingStyle === 'watercolor-2d';
  const isNight = plan.timeOfDay === 'night';
  const isDawn = plan.timeOfDay === 'dawn';
  const isGolden = plan.timeOfDay === 'golden-hour';

  const ink = isChalk ? '#E2E8F0' : '#1E1815';
  const accent = palette[2] || '#F59E0B';

  const skyTop = isChalk
    ? '#16202C'
    : isNight
      ? '#090F24'
      : isGolden
        ? '#F97316'
        : isDawn
          ? '#6366F1'
          : '#38BDF8';
  const skyMid = isChalk
    ? '#212E3E'
    : isNight
      ? '#162241'
      : isGolden
        ? '#FDBA74'
        : isDawn
          ? '#F9A8D4'
          : '#BAE6FD';
  const skyBottom = isChalk
    ? '#2A394D'
    : isNight
      ? '#253558'
      : isGolden
        ? '#FEF08A'
        : isDawn
          ? '#FDE68A'
          : '#FEF9C3';

  // Sky base fill
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.78);
  skyGrad.addColorStop(0, skyTop);
  skyGrad.addColorStop(0.55, skyMid);
  skyGrad.addColorStop(1, skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Far parallax layer (0.3x camera)
  ctx.save();
  ctx.translate(width / 2 + cam.panX * 0.28, height / 2 + cam.panY * 0.25);
  const farZoom = 1 + (cam.zoom - 1) * 0.35;
  ctx.scale(farZoom, farZoom);
  ctx.translate(-width / 2, -height / 2);

  // Sun / Moon with multi-ring atmospheric halo + subtle god rays
  const orbX = width * (0.76 - progress * 0.035);
  const orbY = height * (isGolden ? 0.42 : 0.24);
  const orbR = Math.min(width, height) * (isGolden ? 0.11 : 0.075);

  const halo = ctx.createRadialGradient(orbX, orbY, orbR * 0.4, orbX, orbY, orbR * 4.2);
  halo.addColorStop(0, isNight ? 'rgba(254, 249, 195, 0.42)' : hexToRgba(accent, 0.42));
  halo.addColorStop(0.5, isNight ? 'rgba(148, 163, 184, 0.12)' : hexToRgba(accent, 0.12));
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(orbX, orbY, orbR * 4.2, 0, Math.PI * 2);
  ctx.fill();

  // Slanted volumetric sun/moon beams
  ctx.save();
  for (let b = 0; b < 4; b++) {
    const beamShift = Math.sin(progress * Math.PI * 2 + b * 1.4) * 26;
    ctx.fillStyle = isNight
      ? 'rgba(226, 232, 240, 0.04)'
      : 'rgba(255, 251, 235, 0.08)';
    ctx.beginPath();
    ctx.moveTo(orbX - 18 + b * 14, orbY);
    ctx.lineTo(orbX + 26 + b * 14, orbY);
    ctx.lineTo(orbX - width * 0.42 + b * 145 + beamShift, height * 0.85);
    ctx.lineTo(orbX - width * 0.56 + b * 145 + beamShift, height * 0.85);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(orbX, orbY, orbR, 0, Math.PI * 2);
  ctx.fillStyle = isNight ? '#FEF9C3' : isGolden ? '#FDE047' : '#FFFBEB';
  ctx.fill();
  if (!isWatercolor) {
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = hexToRgba(ink, 0.65);
    ctx.stroke();
  }
  ctx.restore();

  // Twinkling stars or sculpted painterly clouds + distant birds
  if (isNight || plan.setting === 'cosmos') {
    for (let i = 0; i < 36; i++) {
      const sx = (i * 173 + progress * 18) % width;
      const sy = (i * 97) % (height * 0.6);
      const r = 1.2 + (i % 3) * 1.1;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(progress * Math.PI * 3.5 + i));
      ctx.fillStyle = `rgba(254, 249, 195, ${tw.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (plan.setting === 'cosmos') {
      // Ringed planet + nebula sweep
      const px = width * 0.24;
      const py = height * 0.28;
      ctx.save();
      ctx.fillStyle = hexToRgba(accent, 0.85);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(px, py + 4, 86, 18, -0.22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  } else {
    for (let c = 0; c < 4; c++) {
      const cx = ((width * (0.12 + c * 0.28) + progress * (42 + c * 14)) % (width + 220)) - 110;
      const cy = height * (0.14 + (c % 2) * 0.085);
      ctx.save();
      ctx.fillStyle = isChalk
        ? 'rgba(226, 232, 240, 0.2)'
        : isGolden
          ? 'rgba(255, 247, 237, 0.78)'
          : 'rgba(255, 255, 255, 0.88)';
      ctx.beginPath();
      ctx.ellipse(cx + 28, cy + 8, 52, 18, 0, 0, Math.PI * 2);
      ctx.arc(cx + 6, cy, 22, 0, Math.PI * 2);
      ctx.arc(cx + 30, cy - 8, 28, 0, Math.PI * 2);
      ctx.arc(cx + 54, cy + 1, 21, 0, Math.PI * 2);
      ctx.fill();
      if (!isWatercolor) {
        ctx.strokeStyle = hexToRgba(ink, 0.45);
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Flapping distant birds gliding across sky
    for (let b = 0; b < 3; b++) {
      const bx = width * (0.28 + b * 0.07) + progress * 95;
      const by = height * (0.22 + (b % 2) * 0.05) + Math.sin(progress * Math.PI * 4 + b) * 6;
      const wing = Math.sin(progress * Math.PI * 14 + b * 1.3) * 6;
      ctx.strokeStyle = hexToRgba(ink, 0.7);
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx - 10, by - wing);
      ctx.quadraticCurveTo(bx - 4, by - 4, bx, by);
      ctx.quadraticCurveTo(bx + 4, by - 4, bx + 10, by - wing);
      ctx.stroke();
    }
  }

  // Distant mountain ridge (atmospheric haze)
  const horizonY = height * 0.65;
  ctx.fillStyle = isChalk
    ? '#283649'
    : isNight
      ? '#1E2B48'
      : isGolden
        ? '#B45309'
        : '#64748B';
  ctx.beginPath();
  ctx.moveTo(-60, horizonY);
  ctx.quadraticCurveTo(width * 0.18, horizonY - 120, width * 0.44, horizonY - 40);
  ctx.quadraticCurveTo(width * 0.72, horizonY - 130, width + 60, horizonY - 50);
  ctx.lineTo(width + 60, height);
  ctx.lineTo(-60, height);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Midground Parallax Layer (0.62x camera)
  ctx.save();
  ctx.translate(width / 2 + cam.panX * 0.62, height / 2 + cam.panY * 0.55);
  const midZoom = 1 + (cam.zoom - 1) * 0.65;
  ctx.scale(midZoom, midZoom);
  ctx.translate(-width / 2, -height / 2);

  // Midground rolling hill
  const midHillGrad = ctx.createLinearGradient(0, horizonY - 60, 0, height);
  midHillGrad.addColorStop(0, isChalk ? '#33455C' : isNight ? '#1D2942' : '#4D7C0F');
  midHillGrad.addColorStop(1, isChalk ? '#1E293B' : isNight ? '#0F172A' : '#365314');
  ctx.fillStyle = midHillGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-50, horizonY + 8);
  ctx.quadraticCurveTo(width * 0.28, horizonY - 68, width * 0.54, horizonY - 12);
  ctx.quadraticCurveTo(width * 0.8, horizonY + 26, width + 50, horizonY - 46);
  ctx.lineTo(width + 50, height);
  ctx.lineTo(-50, height);
  ctx.closePath();
  ctx.fill();
  if (!isWatercolor) ctx.stroke();

  // Setting-specific richly detailed landmarks
  if (plan.setting === 'harbor') {
    // Coastal coconut palms swaying gently on distant shore
    for (let pIdx = 0; pIdx < 2; pIdx++) {
      const px = width * (0.14 + pIdx * 0.08);
      const py = horizonY - 2;
      const sway = Math.sin(progress * Math.PI * 3 + pIdx) * 6;
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px - 10, py - 48, px + sway, py - 88);
      ctx.stroke();

      ctx.strokeStyle = isNight ? '#14532D' : '#16A34A';
      ctx.lineWidth = 4;
      for (let f = -2; f <= 2; f++) {
        ctx.beginPath();
        ctx.moveTo(px + sway, py - 88);
        ctx.quadraticCurveTo(px + sway + f * 18, py - 102, px + sway + f * 28, py - 74 + Math.abs(f) * 6);
        ctx.stroke();
      }
    }

    // Animated sailing vessel with shaded hull, rigging, flags & water reflection
    const boatX = width * (0.76 - progress * 0.11);
    const boatY = horizonY + 4 + Math.sin(progress * Math.PI * 4) * 5;
    const boatTilt = Math.cos(progress * Math.PI * 4) * 0.035;
    ctx.save();
    ctx.translate(boatX, boatY);
    ctx.rotate(boatTilt);

    // Mast & rigging
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, -108);
    ctx.lineTo(0, 6);
    ctx.stroke();

    // Main billowing curved sail + secondary jib
    const sailBulge = 14 + Math.sin(progress * Math.PI * 6) * 4;
    ctx.fillStyle = isNight ? '#CBD5E1' : '#FFFBEB';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(2, -100);
    ctx.quadraticCurveTo(38 + sailBulge, -54, 48, -8);
    ctx.lineTo(2, -12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hexToRgba(accent, 0.9);
    ctx.beginPath();
    ctx.moveTo(-2, -88);
    ctx.quadraticCurveTo(-28 - sailBulge * 0.4, -48, -36, -12);
    ctx.lineTo(-2, -12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pennant fluttering at masthead
    const flagWave = Math.sin(progress * Math.PI * 10) * 5;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -108);
    ctx.quadraticCurveTo(14, -112 + flagWave, 28, -105 - flagWave * 0.6);
    ctx.lineTo(0, -100);
    ctx.closePath();
    ctx.fill();

    // Wooden hull with shadow band
    ctx.fillStyle = '#78350F';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-64, -2);
    ctx.lineTo(66, -2);
    ctx.lineTo(44, 24);
    ctx.lineTo(-42, 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#451A03';
    ctx.fillRect(-44, 12, 88, 9);
    ctx.restore();
  } else if (plan.setting === 'palace' || plan.setting === 'temple' || plan.setting === 'city') {
    const bx = width * 0.61;
    const by = horizonY + 2;
    const bw = width * 0.31;
    ctx.save();
    // Main pavilion / facade
    ctx.fillStyle = isChalk ? '#334155' : '#EDE0C8';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.fillRect(bx, by - 108, bw, 114);
    ctx.strokeRect(bx, by - 108, bw, 114);

    // Traditional tiered gabled timber/stone roof
    ctx.fillStyle = plan.setting === 'city' ? '#475569' : '#9A3412';
    ctx.beginPath();
    ctx.moveTo(bx - 22, by - 108);
    ctx.lineTo(bx + bw * 0.5, by - 166);
    ctx.lineTo(bx + bw + 22, by - 108);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Upper dormer gable
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(bx + bw * 0.28, by - 134);
    ctx.lineTo(bx + bw * 0.5, by - 178);
    ctx.lineTo(bx + bw * 0.72, by - 134);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Carved colonnade arches + glowing oil lamps/windows
    for (let w = 0; w < 3; w++) {
      const wx = bx + 22 + w * (bw * 0.3);
      const wy = by - 74;
      ctx.fillStyle = isNight || isGolden ? '#FDE047' : '#334155';
      ctx.beginPath();
      ctx.roundRect(wx, wy, 26, 46, [13, 13, 2, 2]);
      ctx.fill();
      ctx.stroke();

      if (isNight || isGolden) {
        const flicker = 0.22 + 0.12 * Math.sin(progress * Math.PI * 12 + w);
        const lampGlow = ctx.createRadialGradient(wx + 13, wy + 24, 2, wx + 13, wy + 24, 34);
        lampGlow.addColorStop(0, `rgba(253, 224, 71, ${flicker.toFixed(2)})`);
        lampGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = lampGlow;
        ctx.beginPath();
        ctx.arc(wx + 13, wy + 24, 34, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  } else if (plan.setting === 'forest') {
    for (let t = 0; t < 5; t++) {
      const tx = width * (0.08 + t * 0.22);
      const sway = Math.sin(progress * Math.PI * 2.5 + t * 1.1) * 7;
      ctx.fillStyle = '#5C3A21';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(tx - 9, horizonY + 8);
      ctx.lineTo(tx - 5, horizonY - 82);
      ctx.lineTo(tx + 5, horizonY - 82);
      ctx.lineTo(tx + 9, horizonY + 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Layered multi-cluster foliage canopy
      const leafMain = isChalk ? '#059669' : isNight ? '#14532D' : '#16A34A';
      const leafLight = isChalk ? '#34D399' : isNight ? '#166534' : '#4ADE80';
      ctx.fillStyle = leafMain;
      ctx.beginPath();
      ctx.arc(tx + sway - 16, horizonY - 82, 26, 0, Math.PI * 2);
      ctx.arc(tx + sway + 18, horizonY - 80, 24, 0, Math.PI * 2);
      ctx.arc(tx + sway, horizonY - 102, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = leafLight;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(tx + sway + 4, horizonY - 108, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  } else if (plan.setting === 'workshop' || plan.setting === 'classroom') {
    const boardX = width * 0.54;
    const boardY = height * 0.22;
    const boardW = width * 0.36;
    const boardH = height * 0.3;
    ctx.save();
    // Chalkboard / blueprint with warm hanging lamp above
    const swing = Math.sin(progress * Math.PI * 2) * 0.06;
    ctx.save();
    ctx.translate(boardX + boardW * 0.5, 0);
    ctx.rotate(swing);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, boardY - 24);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-22, boardY - 6);
    ctx.lineTo(22, boardY - 6);
    ctx.lineTo(10, boardY - 24);
    ctx.lineTo(-10, boardY - 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const cone = ctx.createRadialGradient(0, boardY, 8, 0, boardY + 90, 180);
    cone.addColorStop(0, 'rgba(253, 224, 71, 0.26)');
    cone.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.arc(0, boardY + 40, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 6;
    ctx.fillRect(boardX, boardY, boardW, boardH);
    ctx.strokeRect(boardX, boardY, boardW, boardH);

    // Rotating gear / diagram inside board
    ctx.save();
    ctx.translate(boardX + boardW * 0.28, boardY + boardH * 0.5);
    ctx.rotate(progress * Math.PI * 2);
    ctx.strokeStyle = 'rgba(248,250,252,0.65)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    for (let g = 0; g < 6; g++) {
      const a = (g * Math.PI) / 3;
      ctx.moveTo(Math.cos(a) * 20, Math.sin(a) * 20);
      ctx.lineTo(Math.cos(a) * 32, Math.sin(a) * 32);
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = 'rgba(248,250,252,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(boardX + boardW * 0.52, boardY + boardH * 0.34);
    ctx.lineTo(boardX + boardW * 0.86, boardY + boardH * 0.34);
    ctx.moveTo(boardX + boardW * 0.52, boardY + boardH * 0.54);
    ctx.lineTo(boardX + boardW * 0.8, boardY + boardH * 0.54);
    ctx.moveTo(boardX + boardW * 0.52, boardY + boardH * 0.72);
    ctx.lineTo(boardX + boardW * 0.74, boardY + boardH * 0.72);
    ctx.stroke();
    ctx.restore();
  } else if (plan.setting === 'church') {
    const cx = width * 0.58;
    const cy = horizonY + 4;
    const cw = width * 0.3;
    ctx.save();
    // Whitewashed Kerala/Syrian stone church facade + bell tower
    ctx.fillStyle = isChalk ? '#334155' : '#F5F0E6';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.fillRect(cx, cy - 118, cw, 122);
    ctx.strokeRect(cx, cy - 118, cw, 122);

    // Terracotta pitched gable roof
    ctx.fillStyle = '#9A3412';
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy - 118);
    ctx.lineTo(cx + cw * 0.5, cy - 178);
    ctx.lineTo(cx + cw + 18, cy - 118);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bell belfry & cross spire
    ctx.fillStyle = isChalk ? '#475569' : '#EDE4D3';
    ctx.fillRect(cx + cw * 0.38, cy - 208, cw * 0.24, 38);
    ctx.strokeRect(cx + cw * 0.38, cy - 208, cw * 0.24, 38);
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + cw * 0.5, cy - 236);
    ctx.lineTo(cx + cw * 0.5, cy - 208);
    ctx.moveTo(cx + cw * 0.5 - 11, cy - 226);
    ctx.lineTo(cx + cw * 0.5 + 11, cy - 226);
    ctx.stroke();

    // Glowing arched portal & lancet windows
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    for (let w = 0; w < 3; w++) {
      const wx = cx + 20 + w * (cw * 0.31);
      const isCenter = w === 1;
      const wy = isCenter ? cy - 68 : cy - 86;
      const wh = isCenter ? 68 : 48;
      ctx.fillStyle = isNight || isGolden ? '#FDE047' : '#334155';
      ctx.beginPath();
      ctx.roundRect(wx, wy, 26, wh, [13, 13, 2, 2]);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  } else if (plan.setting === 'village') {
    // Traditional pitched thatched/tiled huts with warm glowing doorways
    for (let hIdx = 0; hIdx < 2; hIdx++) {
      const hx = width * (0.12 + hIdx * 0.56);
      const hy = horizonY + 4;
      const hw = width * 0.2;
      ctx.save();
      ctx.fillStyle = isChalk ? '#334155' : '#E7D7BE';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.6;
      ctx.fillRect(hx, hy - 68, hw, 72);
      ctx.strokeRect(hx, hy - 68, hw, 72);

      ctx.fillStyle = '#92400E';
      ctx.beginPath();
      ctx.moveTo(hx - 16, hy - 68);
      ctx.lineTo(hx + hw * 0.5, hy - 116);
      ctx.lineTo(hx + hw + 16, hy - 68);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isNight || isGolden ? '#FBBF24' : '#451A03';
      ctx.fillRect(hx + hw * 0.4, hy - 44, hw * 0.2, 44);
      ctx.strokeRect(hx + hw * 0.4, hy - 44, hw * 0.2, 44);
      ctx.restore();
    }
  } else if (plan.setting === 'mountain') {
    // Tall snow-capped peak + shimmering animated waterfall
    const mx = width * 0.66;
    ctx.save();
    ctx.fillStyle = isNight ? '#334155' : '#64748B';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(mx - 150, horizonY + 10);
    ctx.lineTo(mx, horizonY - 210);
    ctx.lineTo(mx + 160, horizonY + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(mx - 42, horizonY - 150);
    ctx.lineTo(mx, horizonY - 210);
    ctx.lineTo(mx + 46, horizonY - 146);
    ctx.lineTo(mx + 14, horizonY - 134);
    ctx.lineTo(mx - 10, horizonY - 152);
    ctx.closePath();
    ctx.fill();

    // Animated cascade ribbons
    ctx.strokeStyle = '#7DD3FC';
    ctx.lineWidth = 5;
    for (let f = 0; f < 3; f++) {
      const fx = mx - 12 + f * 12;
      const offset = ((progress * 60 + f * 16) % 24);
      ctx.beginPath();
      ctx.moveTo(fx, horizonY - 95 + offset * 0.2);
      ctx.lineTo(fx - 8, horizonY + 8);
      ctx.stroke();
    }
    ctx.restore();
  } else if (plan.setting === 'laboratory') {
    // Arched lab alcove + glowing flasks shelf
    const lx = width * 0.56;
    const ly = height * 0.24;
    const lw = width * 0.34;
    ctx.save();
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.fillRect(lx, ly, lw, height * 0.34);
    ctx.strokeRect(lx, ly, lw, height * 0.34);

    // Glowing glass flasks on shelf
    const shelfY = ly + height * 0.19;
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(lx + 18, shelfY);
    ctx.lineTo(lx + lw - 18, shelfY);
    ctx.stroke();

    const flaskColors = ['#38BDF8', '#22C55E', '#F59E0B', '#A855F7'];
    for (let fl = 0; fl < 4; fl++) {
      const fx = lx + 44 + fl * (lw * 0.22);
      const bob = Math.sin(progress * Math.PI * 8 + fl) * 2.5;
      ctx.fillStyle = flaskColors[fl];
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(fx, shelfY - 16, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(fx - 4, shelfY - 36, 8, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.arc(fx + (fl % 2 ? 3 : -3), shelfY - 42 + bob, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();

  // Foreground Terrain Layer (1.0x camera)
  ctx.save();
  ctx.translate(width / 2 + cam.panX, height / 2 + cam.panY);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-width / 2, -height / 2);

  const groundGrad = ctx.createLinearGradient(0, height * 0.7, 0, height);
  if (plan.setting === 'harbor') {
    groundGrad.addColorStop(0, isNight ? '#0C4A6E' : isGolden ? '#0369A1' : '#0284C7');
    groundGrad.addColorStop(1, isNight ? '#082F49' : '#0369A1');
  } else if (plan.setting === 'cosmos') {
    groundGrad.addColorStop(0, '#1E293B');
    groundGrad.addColorStop(1, '#0B1020');
  } else if (isChalk) {
    groundGrad.addColorStop(0, '#243247');
    groundGrad.addColorStop(1, '#161F2E');
  } else {
    groundGrad.addColorStop(0, isNight ? '#1E293B' : '#D6C7A3');
    groundGrad.addColorStop(1, isNight ? '#0F172A' : '#B8A67D');
  }

  ctx.fillStyle = groundGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-60, height * 0.71);
  ctx.quadraticCurveTo(width * 0.5, height * 0.68, width + 60, height * 0.72);
  ctx.lineTo(width + 60, height + 60);
  ctx.lineTo(-60, height + 60);
  ctx.closePath();
  ctx.fill();
  if (!isWatercolor) ctx.stroke();

  if (plan.setting === 'harbor') {
    // Shimmering water specular bands + animated rolling wave crests
    for (let s = 0; s < 5; s++) {
      const sy = height * (0.74 + s * 0.045);
      const sw = 80 - s * 8 + Math.sin(progress * Math.PI * 6 + s) * 14;
      ctx.fillStyle = isNight
        ? 'rgba(254, 249, 195, 0.22)'
        : 'rgba(253, 224, 71, 0.34)';
      ctx.beginPath();
      ctx.ellipse(orbX, sy, sw, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
    ctx.lineWidth = 2.2;
    for (let w = 0; w < 8; w++) {
      const wx = ((w * 195 + progress * 115) % (width + 140)) - 70;
      const wy = height * (0.77 + (w % 3) * 0.055);
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + 24, wy - 7, wx + 52, wy);
      ctx.stroke();
    }
  } else {
    // Swaying grass blades & organic pebbles
    for (let g = 0; g < 12; g++) {
      const gx = width * (0.05 + g * 0.085);
      const gy = height * (0.78 + (g % 3) * 0.055);
      const gSway = Math.sin(progress * Math.PI * 4 + g) * 4;
      ctx.strokeStyle = hexToRgba(ink, 0.55);
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(gx - 3 + gSway, gy - 8, gx - 5 + gSway, gy - 16);
      ctx.moveTo(gx + 5, gy);
      ctx.quadraticCurveTo(gx + 7 + gSway, gy - 7, gx + 10 + gSway, gy - 14);
      ctx.stroke();
    }
  }

  // Floating atmospheric motes / fireflies / embers in scene space
  for (let m = 0; m < 14; m++) {
    const mx = ((m * 163 + progress * (35 + (m % 3) * 14)) % (width + 40)) - 20;
    const my = height * (0.35 + ((m * 0.13) % 0.52)) + Math.sin(progress * Math.PI * 4 + m) * 18;
    const ma = 0.25 + 0.55 * Math.abs(Math.sin(progress * Math.PI * 3 + m * 1.7));
    ctx.fillStyle = isNight || isGolden ? `rgba(253, 224, 71, ${ma.toFixed(2)})` : `rgba(255, 255, 255, ${(ma * 0.6).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(mx, my, 1.8 + (m % 2) * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function draw2dCharacterActor(params: {
  ctx: CanvasRenderingContext2D;
  actor: CharacterActorSpec;
  x: number;
  groundY: number;
  scale: number;
  progress: number;
  inkColor: string;
  accentColor: string;
  actorIndex: number;
}) {
  const { ctx, actor, x, groundY, scale, progress, inkColor, accentColor, actorIndex } = params;
  const dir = actor.facing === 'left' ? -1 : 1;

  // Natural rhythmic kinematics
  const cycle = progress * Math.PI * 6 + actorIndex * 0.9;
  const wave = progress * Math.PI * 4 + actorIndex * 1.3;

  const isWalking = actor.action === 'walking';
  const isSpeaking =
    actor.action === 'speaking' ||
    actor.action === 'blessing' ||
    actor.archetype === 'narrator' ||
    actor.archetype === 'guide';
  const isPointing = actor.action === 'pointing';
  const isThinking = actor.action === 'thinking';
  const isCelebrating = actor.action === 'celebrating';
  const isRowing = actor.action === 'rowing';
  const isObserving = actor.action === 'observing';
  const isBlessing = actor.action === 'blessing';
  const isCasting = actor.action === 'casting';
  const isWorking = actor.action === 'working';

  const walkOffsetX = isWalking ? (progress - 0.5) * 115 * dir * scale : 0;
  const bobY = isWalking
    ? Math.abs(Math.sin(cycle)) * -10
    : isCelebrating
      ? Math.abs(Math.sin(cycle * 1.1)) * -14
      : isRowing || isWorking
        ? Math.sin(cycle) * 4.5
        : Math.sin(wave) * -2.8;

  // Torso lean & breathing
  const torsoLean = isWalking
    ? 0.08
    : isPointing
      ? 0.09
      : isRowing || isWorking
        ? Math.sin(cycle) * 0.18
        : isThinking
          ? -0.04
          : isCasting
            ? 0.06
            : Math.sin(wave * 0.5) * 0.03;
  const breathScaleY = 1 + Math.sin(wave) * 0.018;
  const headTilt = isSpeaking
    ? Math.sin(progress * Math.PI * 8 + actorIndex) * 0.075
    : isThinking || isBlessing
      ? -0.08
      : isObserving
        ? -0.06
        : Math.sin(wave * 0.5) * 0.04;

  // Two-bone leg kinematics (thigh + knee + shin + foot lift)
  const stridePhase = isWalking ? Math.sin(cycle) : Math.sin(wave * 0.5) * 0.08;
  const legLiftA = isWalking ? Math.max(0, Math.cos(cycle)) * 12 : 0;
  const legLiftB = isWalking ? Math.max(0, -Math.cos(cycle)) * 12 : 0;

  // Two-bone arm angles: [upperArmAngle, elbowBendAngle]
  let leftUpper = 0.22 + Math.sin(wave) * 0.1;
  let leftElbow = -0.35;
  let rightUpper = -0.18 + Math.sin(wave) * 0.08;
  let rightElbow = -0.45;

  if (isWalking) {
    leftUpper = Math.sin(cycle) * 0.52;
    leftElbow = -0.45 - Math.max(0, -Math.sin(cycle)) * 0.35;
    rightUpper = -Math.sin(cycle) * 0.52;
    rightElbow = -0.45 - Math.max(0, Math.sin(cycle)) * 0.35;
  } else if (isPointing) {
    leftUpper = 0.24;
    leftElbow = -0.38;
    rightUpper = -1.35 + Math.sin(wave) * 0.09;
    rightElbow = -0.12;
  } else if (isBlessing) {
    leftUpper = 0.15;
    leftElbow = -0.55;
    rightUpper = -1.45 + Math.sin(wave) * 0.12;
    rightElbow = -0.35 + Math.cos(wave) * 0.12;
  } else if (isCasting) {
    leftUpper = -1.15 + Math.sin(cycle) * 0.2;
    leftElbow = -0.3;
    rightUpper = -1.35 + Math.cos(cycle) * 0.22;
    rightElbow = -0.25;
  } else if (isWorking) {
    leftUpper = -0.45 + Math.sin(cycle) * 0.2;
    leftElbow = -0.85;
    rightUpper = -0.95 + Math.sin(cycle * 1.4) * 0.52;
    rightElbow = -0.65 + Math.cos(cycle * 1.4) * 0.35;
  } else if (isThinking) {
    leftUpper = 0.28;
    leftElbow = -0.65;
    rightUpper = -0.55;
    rightElbow = -1.75 + Math.sin(wave) * 0.08;
  } else if (isCelebrating) {
    leftUpper = -2.15 + Math.sin(cycle) * 0.22;
    leftElbow = -0.55;
    rightUpper = -2.25 - Math.sin(cycle) * 0.22;
    rightElbow = -0.55;
  } else if (isRowing) {
    leftUpper = -0.55 + Math.sin(cycle) * 0.48;
    leftElbow = -0.8 + Math.cos(cycle) * 0.25;
    rightUpper = -0.55 + Math.sin(cycle) * 0.48;
    rightElbow = -0.8 + Math.cos(cycle) * 0.25;
  } else if (isObserving) {
    leftUpper = 0.2;
    leftElbow = -0.3;
    rightUpper = -1.05;
    rightElbow = -1.35 + Math.sin(wave) * 0.05;
  } else if (isSpeaking) {
    leftUpper = 0.18 + Math.sin(wave * 1.2) * 0.16;
    leftElbow = -0.55 - Math.abs(Math.sin(wave)) * 0.25;
    rightUpper = -0.65 + Math.sin(cycle * 0.9) * 0.28;
    rightElbow = -0.95 + Math.cos(cycle * 0.9) * 0.32;
  }

  // Natural blinking & multi-harmonic lip sync
  const blinkPhase = (progress * 3.1 + actor.poseX + actorIndex * 0.37) % 1;
  const isBlinking = blinkPhase > 0.93;
  const mouthOpen = isSpeaking
    ? clamp(0.45 + 0.35 * Math.sin(progress * Math.PI * 16) + 0.25 * Math.cos(progress * Math.PI * 25), 0.1, 1)
    : 0.1;
  const gazeShift = Math.sin(progress * Math.PI * 2 + actorIndex) * 1.3;

  const skin = actor.skinTone || '#E0AC69';
  const skinShadow = shadeHex(skin, 0.84);
  const outfit = actor.outfitColor || accentColor || '#2563EB';
  const outfitShadow = shadeHex(outfit, 0.76);
  const outfitHighlight = shadeHex(outfit, 1.18);
  const hair = actor.hairColor || '#1E1B18';

  ctx.save();
  ctx.translate(x + walkOffsetX, groundY);
  ctx.scale(scale, scale);

  // Dynamic contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
  ctx.beginPath();
  ctx.ellipse(0, 4, 44 - Math.abs(bobY) * 0.5, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, bobY);
  ctx.scale(dir, 1);

  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // --- 2-BONE ARTICULATED LEGS ---
  const hipY = -74;
  const drawArticulatedLeg = (hipX: number, strideX: number, liftY: number, isBackLeg: boolean) => {
    const footX = hipX + strideX * 22;
    const footY = -liftY;
    const kneeX = lerp(hipX, footX, 0.48) + Math.max(2, Math.abs(strideX) * 7);
    const kneeY = hipY + 37 - liftY * 0.45;
    const trouserColor = isBackLeg ? '#1E293B' : '#334155';

    // Outer ink silhouette
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(footX, footY);
    ctx.stroke();

    // Inner filled trouser
    ctx.strokeStyle = trouserColor;
    ctx.lineWidth = 9.5;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(footX, footY);
    ctx.stroke();

    // Sculpted shoe with sole
    ctx.save();
    ctx.translate(footX + 5, footY);
    ctx.rotate(isWalking ? strideX * -0.18 : 0);
    ctx.fillStyle = '#1E1B18';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-10, -4);
    ctx.quadraticCurveTo(6, -7, 16, 0);
    ctx.lineTo(16, 4);
    ctx.lineTo(-10, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  drawArticulatedLeg(-9, -stridePhase, legLiftB, true);
  drawArticulatedLeg(9, stridePhase, legLiftA, false);

  // Helper for 2-bone articulated arm + sleeve + hand + optional prop
  const drawArticulatedArm = (
    sx: number,
    sy: number,
    upperAngle: number,
    elbowAngle: number,
    isBackArm: boolean,
    drawProp: boolean
  ) => {
    const upperLen = 25;
    const foreLen = 24;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(upperAngle);

    // Upper sleeve
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 13.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, upperLen);
    ctx.stroke();

    ctx.strokeStyle = isBackArm ? outfitShadow : outfit;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, upperLen);
    ctx.stroke();

    // Elbow joint -> Forearm
    ctx.translate(0, upperLen);
    ctx.rotate(elbowAngle);

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 11.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, foreLen);
    ctx.stroke();

    ctx.strokeStyle = isBackArm ? outfitShadow : outfitHighlight;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, foreLen);
    ctx.stroke();

    // Cuff accent
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 1.8;
    ctx.fillRect(-4.5, foreLen - 5, 9, 4);
    ctx.strokeRect(-4.5, foreLen - 5, 9, 4);

    // Expressive palm + thumb
    ctx.fillStyle = isBackArm ? skinShadow : skin;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, foreLen + 5, 6.2, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Thumb detail
    ctx.beginPath();
    ctx.ellipse(5, foreLen + 3, 2.8, 4.2, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (drawProp && actor.prop && actor.prop !== 'none') {
      ctx.save();
      ctx.translate(2, foreLen + 6);
      if (actor.prop === 'scroll' || actor.prop === 'document') {
        ctx.fillStyle = '#FEF3C7';
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 2.2;
        ctx.fillRect(-5, -24, 14, 34);
        ctx.strokeRect(-5, -24, 14, 34);
        ctx.fillStyle = '#B45309';
        ctx.fillRect(-7, -26, 18, 4);
        ctx.fillRect(-7, 8, 18, 4);
      } else if (actor.prop === 'book') {
        ctx.fillStyle = '#991B1B';
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 2.2;
        ctx.fillRect(-10, -14, 24, 18);
        ctx.strokeRect(-10, -14, 24, 18);
        ctx.fillStyle = '#FEF3C7';
        ctx.fillRect(-8, -12, 20, 4);
      } else if (actor.prop === 'lantern' || actor.prop === 'lamp-oil') {
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 12);
        ctx.stroke();
        const lGlow = ctx.createRadialGradient(0, 22, 3, 0, 22, 36);
        lGlow.addColorStop(0, 'rgba(253, 224, 71, 0.65)');
        lGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = lGlow;
        ctx.beginPath();
        ctx.arc(0, 22, 36, 0, Math.PI * 2);
        ctx.fill();
        if (actor.prop === 'lamp-oil') {
          ctx.fillStyle = '#D97706';
          ctx.beginPath();
          ctx.ellipse(0, 18, 12, 6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FEF08A';
          ctx.beginPath();
          ctx.ellipse(10, 10, 4, 7, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#FBBF24';
          ctx.fillRect(-8, 12, 16, 22);
          ctx.strokeRect(-8, 12, 16, 22);
        }
      } else if (actor.prop === 'cross') {
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(2, -32);
        ctx.lineTo(2, 18);
        ctx.moveTo(-10, -18);
        ctx.lineTo(14, -18);
        ctx.stroke();
      } else if (actor.prop === 'wand') {
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(0, 8);
        ctx.lineTo(24, -28);
        ctx.stroke();
        const orbGlow = ctx.createRadialGradient(24, -28, 2, 24, -28, 22);
        orbGlow.addColorStop(0, 'rgba(167, 139, 250, 0.85)');
        orbGlow.addColorStop(1, 'rgba(167, 139, 250, 0)');
        ctx.fillStyle = orbGlow;
        ctx.beginPath();
        ctx.arc(24, -28, 22, 0, Math.PI * 2);
        ctx.fill();
      } else if (actor.prop === 'flask') {
        ctx.fillStyle = '#38BDF8';
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-4, -14);
        ctx.lineTo(4, -14);
        ctx.lineTo(11, 8);
        ctx.lineTo(-11, 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (actor.prop === 'sword') {
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(2, 4);
        ctx.lineTo(2, -52);
        ctx.stroke();
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(12, 0);
        ctx.stroke();
      } else if (actor.prop === 'telescope') {
        ctx.fillStyle = '#D97706';
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 2.2;
        ctx.fillRect(-4, -8, 36, 9);
        ctx.strokeRect(-4, -8, 36, 9);
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(30, -9, 5, 11);
      } else if (actor.prop === 'staff' || actor.prop === 'tools') {
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(0, -48);
        ctx.lineTo(0, 52);
        ctx.stroke();
        if (actor.prop === 'tools') {
          ctx.fillStyle = '#94A3B8';
          ctx.strokeStyle = inkColor;
          ctx.lineWidth = 2;
          ctx.fillRect(-9, -52, 18, 9);
          ctx.strokeRect(-9, -52, 18, 9);
        }
      } else if (actor.prop === 'ship-wheel') {
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(10, 0, 18, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (drawProp && isCasting) {
      const castGlow = ctx.createRadialGradient(4, foreLen + 8, 2, 4, foreLen + 8, 30);
      castGlow.addColorStop(0, 'rgba(56, 189, 248, 0.85)');
      castGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = castGlow;
      ctx.beginPath();
      ctx.arc(4, foreLen + 8, 30, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  };

  // --- PIVOT TORSO AROUND HIPS FOR NATURAL POSTURE & BREATHING ---
  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(torsoLean);
  ctx.scale(1, breathScaleY);

  const shoulderLocalY = -72;
  const outfitStyle = actor.outfitStyle || (actor.archetype === 'priest' || actor.archetype === 'mystic' ? 'robe' : 'tunic');

  // Flowing secondary cape / shawl behind torso
  const clothFlutter = Math.sin(progress * Math.PI * 8 + actorIndex - 0.8) * (isWalking ? 11 : 5);
  if (
    actor.archetype === 'monarch' ||
    actor.archetype === 'narrator' ||
    actor.archetype === 'scholar' ||
    actor.archetype === 'guide' ||
    actor.archetype === 'mystic' ||
    actor.archetype === 'priest'
  ) {
    ctx.save();
    ctx.fillStyle = actor.archetype === 'monarch' ? '#991B1B' : outfitStyle === 'robe' ? outfitShadow : accentColor;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-18, shoulderLocalY);
    ctx.quadraticCurveTo(-34 - clothFlutter * 0.5, shoulderLocalY + 46, -40 - clothFlutter, outfitStyle === 'robe' ? 46 : 12);
    ctx.lineTo(-10, outfitStyle === 'robe' ? 44 : 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Back Arm
  drawArticulatedArm(-17, shoulderLocalY + 6, leftUpper, leftElbow, true, false);

  // Sculpted Torso / Full Robe / Traditional Drape / Suit / Armor
  ctx.fillStyle = outfit;
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (outfitStyle === 'robe') {
    ctx.moveTo(-22, shoulderLocalY + 2);
    ctx.quadraticCurveTo(0, shoulderLocalY - 5, 22, shoulderLocalY + 2);
    ctx.lineTo(34, 62);
    ctx.quadraticCurveTo(0, 68, -32, 62);
  } else {
    ctx.moveTo(-22, shoulderLocalY + 2);
    ctx.quadraticCurveTo(0, shoulderLocalY - 5, 22, shoulderLocalY + 2);
    ctx.lineTo(25, 4);
    ctx.quadraticCurveTo(0, 10, -25, 4);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (outfitStyle === 'drape') {
    // Traditional Kerala white/cream mundu lower wrap + golden kasavu border
    ctx.fillStyle = '#FFFBEB';
    ctx.fillRect(-25, -4, 50, 56);
    ctx.strokeRect(-25, -4, 50, 56);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(-25, 42, 50, 6);
  } else if (outfitStyle === 'armor') {
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(-19, shoulderLocalY + 6, 38, 42);
    ctx.strokeRect(-19, shoulderLocalY + 6, 38, 42);
  } else if (outfitStyle === 'suit') {
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(-8, shoulderLocalY);
    ctx.lineTo(8, shoulderLocalY);
    ctx.lineTo(0, shoulderLocalY + 34);
    ctx.closePath();
    ctx.fill();
  }

  // Cel shadow side
  ctx.fillStyle = outfitShadow;
  ctx.beginPath();
  ctx.moveTo(-22, shoulderLocalY + 2);
  ctx.lineTo(-6, shoulderLocalY);
  ctx.lineTo(-9, outfitStyle === 'robe' ? 60 : 6);
  ctx.lineTo(-28, outfitStyle === 'robe' ? 60 : 4);
  ctx.closePath();
  ctx.fill();

  // Collar / scarf / priest cross stole
  ctx.fillStyle = actor.archetype === 'priest' ? '#FFFBEB' : accentColor;
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-12, shoulderLocalY - 1);
  ctx.quadraticCurveTo(0, shoulderLocalY + 12, 12, shoulderLocalY - 1);
  ctx.lineTo(8, shoulderLocalY + 8);
  ctx.lineTo(-8, shoulderLocalY + 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (actor.archetype === 'priest') {
    ctx.fillStyle = '#FBBF24';
    ctx.fillRect(-2, shoulderLocalY + 14, 4, 16);
    ctx.fillRect(-6, shoulderLocalY + 19, 12, 4);
  }

  // Belt / waist sash + buckle
  ctx.fillStyle = actor.archetype === 'priest' ? '#7F1D1D' : '#78350F';
  ctx.fillRect(-24, -10, 48, 8);
  ctx.strokeRect(-24, -10, 48, 8);
  ctx.fillStyle = '#FBBF24';
  ctx.fillRect(0, -11, 9, 10);
  ctx.strokeRect(0, -11, 9, 10);

  // --- NECK & SCULPTED ARTICULATED HEAD ---
  ctx.save();
  ctx.translate(0, shoulderLocalY - 2);
  ctx.rotate(headTilt);

  // Neck with chin shadow
  ctx.fillStyle = skin;
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2.4;
  ctx.fillRect(-7.5, -16, 15, 18);
  ctx.strokeRect(-7.5, -16, 15, 18);
  ctx.fillStyle = skinShadow;
  ctx.fillRect(-7.5, -16, 15, 6);

  const headCenterY = -42;
  // Sculpted 3/4 head silhouette (cranium + gentle jaw curve)
  ctx.fillStyle = skin;
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(-26, headCenterY - 4);
  ctx.bezierCurveTo(-28, headCenterY - 34, 24, headCenterY - 36, 26, headCenterY - 6);
  ctx.bezierCurveTo(28, headCenterY + 12, 20, headCenterY + 26, 6, headCenterY + 27);
  ctx.bezierCurveTo(-12, headCenterY + 28, -24, headCenterY + 16, -26, headCenterY - 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Warm ear detail on back side
  ctx.fillStyle = skinShadow;
  ctx.beginPath();
  ctx.ellipse(-25, headCenterY + 2, 5.5, 8.5, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cheek warmth
  ctx.fillStyle = 'rgba(244, 114, 182, 0.28)';
  ctx.beginPath();
  ctx.ellipse(12, headCenterY + 6, 6.5, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle nose bridge + tip contour
  ctx.strokeStyle = hexToRgba(inkColor, 0.65);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(15, headCenterY - 6);
  ctx.quadraticCurveTo(22, headCenterY + 2, 16, headCenterY + 5);
  ctx.stroke();

  // Expressive Eyes (sclera + colored iris + pupil + highlight + blinking lid)
  const eyeY = headCenterY - 6;
  const drawEye = (ex: number, rx: number) => {
    if (isBlinking) {
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ex - rx, eyeY);
      ctx.quadraticCurveTo(ex, eyeY + 3, ex + rx, eyeY);
      ctx.stroke();
      return;
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, rx, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Iris + pupil
    ctx.fillStyle = '#3B2F2F';
    ctx.beginPath();
    ctx.arc(ex + 0.8 + gazeShift, eyeY, 2.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(ex + 0.9 + gazeShift, eyeY, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex + 1.8 + gazeShift, eyeY - 1.4, 1.0, 0, Math.PI * 2);
    ctx.fill();
  };
  drawEye(6, 5.0);
  drawEye(20, 4.4);

  // Expressive Eyebrows lifting subtly during speech
  const browLift = isSpeaking ? Math.abs(Math.sin(wave * 1.4)) * 2.5 : isThinking ? -1.5 : 0;
  ctx.strokeStyle = hair;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(1, eyeY - 8 - browLift);
  ctx.quadraticCurveTo(6, eyeY - 11 - browLift, 11, eyeY - 8.5 - browLift);
  ctx.moveTo(16, eyeY - 8.5 - browLift);
  ctx.quadraticCurveTo(20, eyeY - 11 - browLift, 24, eyeY - 8 - browLift);
  ctx.stroke();

  // Facial hair (beard or mustache)
  if (actor.facialHair === 'beard') {
    ctx.fillStyle = hair;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, headCenterY + 10);
    ctx.quadraticCurveTo(10, headCenterY + 38, 22, headCenterY + 12);
    ctx.quadraticCurveTo(8, headCenterY + 22, -14, headCenterY + 10);
    ctx.fill();
    ctx.stroke();
  } else if (actor.facialHair === 'mustache') {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.moveTo(2, headCenterY + 10);
    ctx.quadraticCurveTo(13, headCenterY + 4, 23, headCenterY + 11);
    ctx.quadraticCurveTo(13, headCenterY + 11, 2, headCenterY + 10);
    ctx.fill();
  }

  // Animated Lip-Sync Mouth
  ctx.fillStyle = '#7F1D1D';
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  if (mouthOpen > 0.38) {
    ctx.ellipse(13, headCenterY + 14, 6.2, 2.4 + mouthOpen * 4.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Upper teeth hint when wide open
    if (mouthOpen > 0.65) {
      ctx.fillStyle = '#FFFBEB';
      ctx.fillRect(9.5, headCenterY + 10.5, 7, 2.2);
    }
  } else {
    ctx.moveTo(7, headCenterY + 13);
    ctx.quadraticCurveTo(13, headCenterY + 18, 19, headCenterY + 13);
    ctx.stroke();
  }

  // Hair & Headwear with subtle breeze bounce
  const hairBounce = Math.sin(progress * Math.PI * 6 + actorIndex) * 2.2;
  ctx.fillStyle = hair;
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2.6;
  if (actor.headwear === 'turban') {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.ellipse(-2, headCenterY - 22, 32, 16, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = hexToRgba(inkColor, 0.45);
    ctx.beginPath();
    ctx.moveTo(-22, headCenterY - 22);
    ctx.quadraticCurveTo(0, headCenterY - 14, 22, headCenterY - 26);
    ctx.stroke();
  } else if (actor.headwear === 'mitre') {
    ctx.fillStyle = outfit;
    ctx.beginPath();
    ctx.moveTo(-24, headCenterY - 14);
    ctx.lineTo(0, headCenterY - 56);
    ctx.lineTo(24, headCenterY - 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, headCenterY - 42);
    ctx.lineTo(0, headCenterY - 22);
    ctx.moveTo(-8, headCenterY - 34);
    ctx.lineTo(8, headCenterY - 34);
    ctx.stroke();
  } else if (actor.headwear === 'hood') {
    ctx.fillStyle = outfitShadow;
    ctx.beginPath();
    ctx.arc(-4, headCenterY - 6, 35, Math.PI * 0.65, Math.PI * 2.05);
    ctx.lineTo(-26, headCenterY + 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (actor.headwear === 'veil') {
    ctx.fillStyle = hexToRgba(accentColor, 0.85);
    ctx.beginPath();
    ctx.arc(-4, headCenterY - 6, 33, Math.PI * 0.72, Math.PI * 2.04);
    ctx.lineTo(-28 - hairBounce * 0.5, headCenterY + 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (actor.headwear === 'crown') {
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath();
    ctx.moveTo(-22, headCenterY - 20);
    ctx.lineTo(-24, headCenterY - 40);
    ctx.lineTo(-10, headCenterY - 28);
    ctx.lineTo(0, headCenterY - 44);
    ctx.lineTo(10, headCenterY - 28);
    ctx.lineTo(22, headCenterY - 40);
    ctx.lineTo(20, headCenterY - 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (actor.headwear === 'hat') {
    ctx.fillStyle = '#78350F';
    ctx.beginPath();
    ctx.ellipse(0, headCenterY - 22, 38, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-18, headCenterY - 42, 36, 20);
    ctx.strokeRect(-18, headCenterY - 42, 36, 20);
  } else if (actor.headwear === 'helmet') {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.beginPath();
    ctx.arc(0, headCenterY - 2, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(-2, headCenterY - 8, 29, Math.PI * 0.88, Math.PI * 2.04);
    ctx.quadraticCurveTo(10, headCenterY - 24, -18, headCenterY - 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (actor.headwear === 'long') {
      ctx.beginPath();
      ctx.ellipse(-25 - hairBounce * 0.4, headCenterY + 8, 9, 25, 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (actor.headwear === 'bun') {
      ctx.beginPath();
      ctx.arc(-26, headCenterY - 22, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore(); // End head

  // Front Arm (draws prop)
  drawArticulatedArm(15, shoulderLocalY + 7, rightUpper, rightElbow, false, true);

  ctx.restore(); // End torso pivot
  ctx.restore(); // End actor transform

  // Optional speech cue comic bubble above speaking character
  if (actor.speechCue && progress > 0.1 && progress < 0.9) {
    ctx.save();
    ctx.font = `600 ${Math.round(14 * scale)}px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif`;
    const cueText = actor.speechCue.slice(0, 28);
    const bw = Math.max(88, ctx.measureText(cueText).width + 26);
    const bh = 32 * scale;
    const bx = clamp(x + walkOffsetX - bw / 2, 24, ctx.canvas.width - bw - 24);
    const by = groundY - 246 * scale + bobY;

    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1E1A17';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cueText, bx + bw / 2, by + bh / 2, bw - 16);
    ctx.restore();
  }
}

export function drawEnvironmentEffect(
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
        g.addColorStop(0, `rgba(226, 232, 240, ${(0.18 * alphaBoost).toFixed(2)})`);
        g.addColorStop(1, 'rgba(226, 232, 240, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      break;
    }

    case 'rain-streaks': {
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.34 * alphaBoost).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 46; i++) {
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
        const ry = (1 - ((progress * (0.65 + (i % 4) * 0.15) + i * 0.09) % 1)) * height;
        const radius = 1.6 + (i % 3) * 1.6;
        ctx.beginPath();
        ctx.arc(rx, ry, radius, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? hexToRgba(accentColor, 0.7) : `rgba(253, 186, 116, ${(0.75 * alphaBoost).toFixed(2)})`;
        ctx.fill();
      }
      break;
    }

    case 'starfield': {
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 48; i++) {
        const sx = (i * 193 + seed * 67 + progress * 24) % width;
        const sy = (i * 131 + seed * 29) % (height * 0.8);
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
      ctx.strokeStyle = `rgba(125, 211, 252, ${(0.3 * alphaBoost).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        const cycle = (progress * 1.6 + i * 0.18) % 1;
        const cx = width * (0.18 + ((i * 0.19) % 0.68));
        const cy = height * (0.68 + (i % 3) * 0.07);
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
        beamGrad.addColorStop(0, hexToRgba(accentColor, 0.16));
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
      ctx.strokeStyle = hexToRgba(accentColor, 0.22);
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
        ctx.fillStyle = hexToRgba(accentColor, 0.8);
        ctx.fill();
      }
      break;
    }

    case 'fireflies':
    default: {
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 18; i++) {
        const phase = i * 1.7 + seed * 2.1;
        const mx = ((Math.sin(phase + progress * 2.2) * 0.4 + 0.5) * width + i * 53) % width;
        const my = ((Math.cos(phase * 0.8 + progress * 1.7) * 0.35 + 0.5) * height) % height;
        const glow = 0.35 + 0.65 * Math.abs(Math.sin(progress * Math.PI * 3 + i));
        const r = 2.2 + (i % 3) * 1.8;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fillStyle =
          i % 2 === 0
            ? hexToRgba(accentColor, glow * 0.6)
            : `rgba(255,255,255,${(glow * 0.45 * alphaBoost).toFixed(2)})`;
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();
}

export function drawAnimatedMotifs(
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

function drawStoryObjectCanvas(
  ctx: CanvasRenderingContext2D,
  obj: SceneStoryObject,
  width: number,
  height: number,
  progress: number,
  inkColor: string,
  accent: string
) {
  const x = clamp(obj.xNorm ?? 0.5, 0.08, 0.92) * width;
  const y = clamp(obj.yNorm ?? 0.6, 0.18, 0.84) * height;
  const s = clamp(obj.scale ?? 1, 0.6, 1.45);
  const col = obj.color || accent;
  const t = progress * Math.PI * 2;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (obj.kind) {
    case 'oil-lamp': {
      // Brass Nilavilakku with glowing flame
      const glow = ctx.createRadialGradient(0, -48, 3, 0, -48, 48);
      glow.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
      glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -48, 48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#D97706';
      ctx.beginPath();
      ctx.ellipse(0, 26, 22, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-4, -36, 8, 62);
      ctx.strokeRect(-4, -36, 8, 62);
      ctx.beginPath();
      ctx.ellipse(0, -36, 20, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const flk = Math.sin(t * 5) * 2.5;
      ctx.fillStyle = '#FEF08A';
      for (const fx of [-16, 16]) {
        ctx.beginPath();
        ctx.ellipse(fx, -46 + flk * 0.4, 4, 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'church-altar': {
      ctx.fillStyle = '#E7E5E4';
      ctx.fillRect(-42, -10, 84, 38);
      ctx.strokeRect(-42, -10, 84, 38);
      ctx.fillStyle = '#FFFBEB';
      ctx.fillRect(-46, -16, 92, 10);
      ctx.strokeRect(-46, -16, 92, 10);
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(0, -58);
      ctx.lineTo(0, -20);
      ctx.moveTo(-12, -46);
      ctx.lineTo(12, -46);
      ctx.stroke();
      break;
    }
    case 'temple-gopuram': {
      ctx.fillStyle = '#9A3412';
      for (let tier = 0; tier < 3; tier++) {
        const tw = 64 - tier * 14;
        const ty = -tier * 22;
        ctx.fillRect(-tw / 2, ty - 22, tw, 22);
        ctx.strokeRect(-tw / 2, ty - 22, tw, 22);
      }
      ctx.fillStyle = '#FBBF24';
      ctx.beginPath();
      ctx.arc(0, -72, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'magic-aura': {
      ctx.rotate(t);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
        ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.stroke();
      }
      break;
    }
    case 'spirit-wisp': {
      const floatY = Math.sin(t * 2) * 10;
      const swayX = Math.cos(t * 1.5) * 12;
      ctx.translate(swayX, floatY);
      const wispGlow = ctx.createRadialGradient(0, -10, 4, 0, -10, 50);
      wispGlow.addColorStop(0, 'rgba(196, 181, 253, 0.72)');
      wispGlow.addColorStop(1, 'rgba(139, 92, 246, 0)');
      ctx.fillStyle = wispGlow;
      ctx.beginPath();
      ctx.arc(0, -10, 50, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(245, 243, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(0, -18, 16, 0, Math.PI * 2);
      ctx.quadraticCurveTo(18, 12, 0, 32);
      ctx.quadraticCurveTo(-18, 12, 0, -34);
      ctx.fill();
      break;
    }
    case 'coconut-palm': {
      const sway = Math.sin(t * 1.5) * 7;
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(0, 52);
      ctx.quadraticCurveTo(-12, 0, sway, -58);
      ctx.stroke();
      ctx.strokeStyle = '#16A34A';
      ctx.lineWidth = 4.5;
      for (let f = -2; f <= 2; f++) {
        ctx.beginPath();
        ctx.moveTo(sway, -58);
        ctx.quadraticCurveTo(sway + f * 20, -76, sway + f * 32, -44 + Math.abs(f) * 6);
        ctx.stroke();
      }
      break;
    }
    case 'houseboat': {
      const bob = Math.sin(t * 2) * 4;
      ctx.translate(Math.sin(t) * 18, bob);
      ctx.fillStyle = '#78350F';
      ctx.beginPath();
      ctx.moveTo(-58, 0);
      ctx.lineTo(58, 0);
      ctx.lineTo(42, 18);
      ctx.lineTo(-42, 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#D97706';
      ctx.beginPath();
      ctx.ellipse(0, -4, 34, 22, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'campfire': {
      const glow = ctx.createRadialGradient(0, -14, 3, 0, -14, 46);
      glow.addColorStop(0, 'rgba(251, 146, 60, 0.72)');
      glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -14, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#78350F';
      ctx.fillRect(-24, 4, 48, 8);
      ctx.strokeRect(-24, 4, 48, 8);
      const flk = Math.sin(t * 5) * 4;
      ctx.fillStyle = '#F97316';
      ctx.beginPath();
      ctx.moveTo(-16, 4);
      ctx.quadraticCurveTo(-8, -32 - flk, 0, -40 + flk);
      ctx.quadraticCurveTo(10, -28, 16, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.moveTo(-8, 4);
      ctx.quadraticCurveTo(0, -24 + flk, 8, 4);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'rocket': {
      const lift = Math.sin(t) * 8;
      ctx.translate(0, lift);
      ctx.fillStyle = '#F97316';
      ctx.beginPath();
      ctx.moveTo(-10, 24);
      ctx.lineTo(0, 52 + Math.sin(t * 6) * 8);
      ctx.lineTo(10, 24);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(0, -46);
      ctx.quadraticCurveTo(18, -14, 14, 24);
      ctx.lineTo(-14, 24);
      ctx.quadraticCurveTo(-18, -14, 0, -46);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(0, -8, 6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'planet-ringed': {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, 2, 56, 13, -0.25, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'dna-helix': {
      for (let i = -3; i <= 3; i++) {
        const dy = i * 12;
        const off = Math.sin(t * 2 + i * 0.9) * 18;
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-off, dy);
        ctx.lineTo(off, dy);
        ctx.stroke();
        ctx.fillStyle = i % 2 === 0 ? '#38BDF8' : col;
        ctx.beginPath();
        ctx.arc(-off, dy, 4.5, 0, Math.PI * 2);
        ctx.arc(off, dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'microscope': {
      ctx.fillStyle = '#475569';
      ctx.fillRect(-20, 20, 40, 8);
      ctx.strokeRect(-20, 20, 40, 8);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(0, 20);
      ctx.quadraticCurveTo(22, 0, 4, -26);
      ctx.stroke();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(4, -26);
      ctx.lineTo(-10, -4);
      ctx.stroke();
      break;
    }
    case 'gear-machine': {
      ctx.save();
      ctx.rotate(t);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.stroke();
      for (let g = 0; g < 8; g++) {
        const a = (g * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 22, Math.sin(a) * 22);
        ctx.lineTo(Math.cos(a) * 32, Math.sin(a) * 32);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'bookshelf': {
      ctx.fillStyle = '#78350F';
      ctx.fillRect(-38, -42, 76, 84);
      ctx.strokeRect(-38, -42, 76, 84);
      const bookCols = ['#DC2626', '#2563EB', '#059669', '#D97706', '#7C3AED'];
      for (let row = 0; row < 2; row++) {
        const sy = -34 + row * 40;
        for (let b = 0; b < 5; b++) {
          ctx.fillStyle = bookCols[(b + row * 2) % bookCols.length];
          ctx.fillRect(-30 + b * 12, sy, 10, 30);
          ctx.strokeRect(-30 + b * 12, sy, 10, 30);
        }
      }
      break;
    }
    case 'royal-throne': {
      ctx.fillStyle = '#991B1B';
      ctx.fillRect(-24, -46, 48, 66);
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(-24, -46, 48, 66);
      ctx.fillStyle = '#FBBF24';
      ctx.fillRect(-28, 4, 56, 16);
      break;
    }
    case 'banyan-tree': {
      ctx.fillStyle = '#5C3A21';
      ctx.fillRect(-10, -18, 20, 62);
      ctx.strokeRect(-10, -18, 20, 62);
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 2.4;
      for (const rx of [-28, -18, 18, 28]) {
        ctx.beginPath();
        ctx.moveTo(rx, -18);
        ctx.lineTo(rx + Math.sin(t) * 2, 42);
        ctx.stroke();
      }
      ctx.fillStyle = '#15803D';
      ctx.strokeStyle = inkColor;
      ctx.beginPath();
      ctx.arc(-22, -26, 26, 0, Math.PI * 2);
      ctx.arc(22, -26, 26, 0, Math.PI * 2);
      ctx.arc(0, -44, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'lightning-storm': {
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(-16, -24, 20, 0, Math.PI * 2);
      ctx.arc(12, -26, 24, 0, Math.PI * 2);
      ctx.arc(32, -20, 16, 0, Math.PI * 2);
      ctx.fill();
      if (Math.sin(t * 4) > 0) {
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(4, -10);
        ctx.lineTo(-8, 12);
        ctx.lineTo(6, 12);
        ctx.lineTo(-6, 36);
        ctx.stroke();
      }
      break;
    }
    case 'bridge-arch': {
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(-64, 24);
      ctx.lineTo(-64, -10);
      ctx.lineTo(64, -10);
      ctx.lineTo(64, 24);
      ctx.lineTo(36, 24);
      ctx.arc(0, 24, 36, 0, Math.PI, true);
      ctx.lineTo(-64, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'mountain-peak': {
      ctx.fillStyle = '#64748B';
      ctx.beginPath();
      ctx.moveTo(-48, 32);
      ctx.lineTo(0, -44);
      ctx.lineTo(48, 32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(-15, -20);
      ctx.lineTo(0, -44);
      ctx.lineTo(15, -20);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'spice-vessel':
    default: {
      ctx.fillStyle = '#B45309';
      ctx.beginPath();
      ctx.ellipse(0, 12, 24, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(-6, -4, 9, 0, Math.PI * 2);
      ctx.arc(6, -3, 8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function draw2dAnimatedCharacterScene(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  aspectRatio: AspectRatio;
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  caption?: string;
  disableEdgeFade?: boolean;
}) {
  const { ctx, width, height, progress, aspectRatio, scene, asset, caption, disableEdgeFade } = params;
  const p = clamp(progress, 0, 1);
  const palette: [string, string, string] = asset.colorPalette || ['#1E293B', '#334155', '#F59E0B'];
  const charScene: CharacterScenePlan = asset.characterScene || {
    drawingStyle: 'storybook-ink',
    setting: 'harbor',
    timeOfDay: 'golden-hour',
    characters: [
      {
        name: 'Narrator',
        archetype: 'narrator',
        action: 'speaking',
        facing: 'right',
        poseX: 0.36,
        skinTone: '#E0AC69',
        outfitColor: palette[2] || '#2563EB',
        hairColor: '#1E1B18',
        headwear: 'short',
        prop: 'scroll',
      },
    ],
  };

  const inkColor = charScene.drawingStyle === 'chalk-sketch' ? '#E2E8F0' : '#1E1A17';
  const cam = getCameraOffset(asset.cameraMotion, p, width, height);

  // 1. Multi-plane parallax 2D backdrop
  drawLayered2dBackdrop({
    ctx,
    width,
    height,
    progress: p,
    plan: charScene,
    palette,
    cam,
  });

  // 1b. Scene-specific animated story objects & AI motifs (midground parallax)
  ctx.save();
  ctx.translate(width / 2 + cam.panX * 0.72, height / 2 + cam.panY * 0.65);
  const objZoom = 1 + (cam.zoom - 1) * 0.75;
  ctx.scale(objZoom, objZoom);
  ctx.translate(-width / 2, -height / 2);

  if (Array.isArray(charScene.storyObjects)) {
    for (const obj of charScene.storyObjects.slice(0, 4)) {
      drawStoryObjectCanvas(ctx, obj, width, height, p, inkColor, palette[2] || '#F59E0B');
    }
  }
  if (asset.animationPlan?.animatedMotifs?.length) {
    drawAnimatedMotifs(ctx, width, height, p, asset.animationPlan.animatedMotifs);
  }
  ctx.restore();

  // 2. Animated 2D Drawn Characters inside foreground camera transform
  ctx.save();
  ctx.translate(width / 2 + cam.panX, height / 2 + cam.panY);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-width / 2, -height / 2);

  const groundY = height * (aspectRatio === '16:9' ? 0.84 : 0.78);
  const actorScale = aspectRatio === '16:9' ? 1.05 : 0.92;
  const actors = charScene.characters.slice(0, 2);

  actors.forEach((actor, idx) => {
    const px =
      typeof actor.poseX === 'number' && Number.isFinite(actor.poseX)
        ? clamp(actor.poseX, 0.18, 0.82)
        : idx === 0
          ? 0.34
          : 0.66;
    draw2dCharacterActor({
      ctx,
      actor,
      x: width * px,
      groundY,
      scale: actorScale,
      progress: p,
      inkColor,
      accentColor: palette[2] || '#F59E0B',
      actorIndex: idx,
    });
  });
  ctx.restore();

  // 2b. Scene-matched environment atmosphere FX (rain, embers, fireflies, mist, sunbeams, water ripples, starfield, circuit pulses)
  if (asset.animationPlan?.environmentEffect) {
    drawEnvironmentEffect(
      ctx,
      width,
      height,
      p,
      asset.animationPlan.environmentEffect,
      palette[2] || '#F59E0B',
      scene.sceneNumber,
      0.85
    );
  }

  // 3. Subtle cinematic vignette wash
  const vig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.35,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.78
  );
  vig.addColorStop(0, 'rgba(255, 255, 255, 0)');
  vig.addColorStop(1, 'rgba(15, 23, 42, 0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // 4. Sketchbook corner badge (Scene Title) + Key Stat sketch card
  ctx.save();
  const badgeText = `SCENE ${String(scene.sceneNumber).padStart(2, '0')} · ${scene.title}`;
  ctx.font = '700 15px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
  const badgeW = Math.min(width - 56, ctx.measureText(badgeText).width + 32);
  ctx.fillStyle = 'rgba(255, 251, 235, 0.92)';
  ctx.strokeStyle = '#1E1A17';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(24, 22, badgeW, 34, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1E1A17';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, 40, 39, badgeW - 24);

  if (scene.keyStatValue && scene.keyStatLabel && aspectRatio === '16:9') {
    const statLabel = scene.keyStatLabel.slice(0, 24).toUpperCase();
    const statVal = scene.keyStatValue.slice(0, 18);
    ctx.font = '800 20px "Space Grotesk", "Noto Sans Malayalam", sans-serif';
    const valW = ctx.measureText(statVal).width;
    ctx.font = '600 11px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const lblW = ctx.measureText(statLabel).width;
    const cardW = Math.max(130, Math.min(280, Math.max(valW, lblW) + 32));
    const cardX = width - cardW - 24;
    ctx.fillStyle = 'rgba(255, 251, 235, 0.92)';
    ctx.beginPath();
    ctx.roundRect(cardX, 22, cardW, 52, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = palette[2] || '#D97706';
    ctx.font = '800 19px "Space Grotesk", "Noto Sans Malayalam", sans-serif';
    ctx.fillText(statVal, cardX + 14, 41, cardW - 24);
    ctx.fillStyle = '#475569';
    ctx.font = '600 11px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    ctx.fillText(statLabel, cardX + 14, 60, cardW - 24);
  }
  ctx.restore();

  // 5. Hand-drawn outer storybook ink border
  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  ctx.restore();

  // 6. Optional bottom caption card
  if (caption) {
    ctx.save();
    ctx.font = '600 20px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const textW = Math.min(width - 96, ctx.measureText(caption).width + 40);
    const boxX = (width - textW) / 2;
    const boxY = height - 62;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, textW, 40, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, width / 2, boxY + 20, width - 124);
    ctx.restore();
  }

  // 7. Smooth edge dissolve (skipped when outer compositor handles scene fade + crossfades)
  if (!disableEdgeFade) {
    let fadeAlpha = 0;
    if (p < 0.06) fadeAlpha = 1 - p / 0.06;
    else if (p > 0.94) fadeAlpha = (p - 0.94) / 0.06;
    if (fadeAlpha > 0) {
      ctx.fillStyle = `rgba(9, 11, 16, ${Math.min(0.85, fadeAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }
  }
}
