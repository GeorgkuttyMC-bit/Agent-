import type {
  AspectRatio,
  CameraMotion,
  CharacterActorSpec,
  CharacterScenePlan,
  MasterPlan,
  ScenePromptAsset,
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
    actor.action === 'speaking' || actor.archetype === 'narrator' || actor.archetype === 'guide';
  const isPointing = actor.action === 'pointing';
  const isThinking = actor.action === 'thinking';
  const isCelebrating = actor.action === 'celebrating';
  const isRowing = actor.action === 'rowing';
  const isObserving = actor.action === 'observing';

  const walkOffsetX = isWalking ? (progress - 0.5) * 115 * dir * scale : 0;
  const bobY = isWalking
    ? Math.abs(Math.sin(cycle)) * -10
    : isCelebrating
      ? Math.abs(Math.sin(cycle * 1.1)) * -14
      : isRowing
        ? Math.sin(cycle) * 4
        : Math.sin(wave) * -2.8;

  // Torso lean & breathing
  const torsoLean = isWalking
    ? 0.08
    : isPointing
      ? 0.09
      : isRowing
        ? Math.sin(cycle) * 0.2
        : isThinking
          ? -0.04
          : Math.sin(wave * 0.5) * 0.03;
  const breathScaleY = 1 + Math.sin(wave) * 0.018;
  const headTilt = isSpeaking
    ? Math.sin(progress * Math.PI * 8 + actorIndex) * 0.075
    : isThinking
      ? -0.1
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
      if (actor.prop === 'scroll') {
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
      } else if (actor.prop === 'lantern') {
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 12);
        ctx.stroke();
        const lGlow = ctx.createRadialGradient(0, 24, 3, 0, 24, 34);
        lGlow.addColorStop(0, 'rgba(253, 224, 71, 0.6)');
        lGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = lGlow;
        ctx.beginPath();
        ctx.arc(0, 24, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FBBF24';
        ctx.fillRect(-8, 12, 16, 22);
        ctx.strokeRect(-8, 12, 16, 22);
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

    ctx.restore();
  };

  // --- PIVOT TORSO AROUND HIPS FOR NATURAL POSTURE & BREATHING ---
  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(torsoLean);
  ctx.scale(1, breathScaleY);

  const shoulderLocalY = -72;

  // Flowing secondary cape / shawl behind torso
  const clothFlutter = Math.sin(progress * Math.PI * 8 + actorIndex - 0.8) * (isWalking ? 11 : 5);
  if (
    actor.archetype === 'monarch' ||
    actor.archetype === 'narrator' ||
    actor.archetype === 'scholar' ||
    actor.archetype === 'guide'
  ) {
    ctx.save();
    ctx.fillStyle = actor.archetype === 'monarch' ? '#991B1B' : accentColor;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-18, shoulderLocalY);
    ctx.quadraticCurveTo(-34 - clothFlutter * 0.5, shoulderLocalY + 42, -38 - clothFlutter, 12);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Back Arm
  drawArticulatedArm(-17, shoulderLocalY + 6, leftUpper, leftElbow, true, false);

  // Sculpted Torso with shoulders & cel shading
  ctx.fillStyle = outfit;
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-22, shoulderLocalY + 2);
  ctx.quadraticCurveTo(0, shoulderLocalY - 5, 22, shoulderLocalY + 2);
  ctx.lineTo(25, 4);
  ctx.quadraticCurveTo(0, 10, -25, 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cel shadow side & rim highlight
  ctx.fillStyle = outfitShadow;
  ctx.beginPath();
  ctx.moveTo(-22, shoulderLocalY + 2);
  ctx.lineTo(-6, shoulderLocalY);
  ctx.lineTo(-9, 6);
  ctx.lineTo(-24, 4);
  ctx.closePath();
  ctx.fill();

  // Collar / scarf fold
  ctx.fillStyle = accentColor;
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

  // Belt + buckle
  ctx.fillStyle = '#78350F';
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

export function draw2dAnimatedCharacterScene(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  aspectRatio: AspectRatio;
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  caption?: string;
}) {
  const { ctx, width, height, progress, aspectRatio, scene, asset, caption } = params;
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

  // 7. Smooth edge dissolve
  let fadeAlpha = 0;
  if (p < 0.06) fadeAlpha = 1 - p / 0.06;
  else if (p > 0.94) fadeAlpha = (p - 0.94) / 0.06;
  if (fadeAlpha > 0) {
    ctx.fillStyle = `rgba(9, 11, 16, ${Math.min(0.85, fadeAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
  }
}
