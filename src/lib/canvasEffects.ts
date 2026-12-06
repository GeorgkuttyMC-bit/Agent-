import type {
  AnimatedVectorMotif,
  AnimationEffectType,
  AspectRatio,
  MasterPlan,
  RealisticColorGrade,
  RealisticLightingStyle,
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

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `rgba(245, 158, 11, ${clamp(alpha, 0, 1).toFixed(2)})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(2)})`;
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
  const visualTone = (masterPlan?.visualTone || '').trim();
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
  const eyebrow = visualTone
    ? `${langLabel.toUpperCase()}  ·  ${visualTone.slice(0, 38).toUpperCase()}`
    : `${langLabel.toUpperCase()}  ·  FEATURE`;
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
  const billing = `${sceneCount} SCENES  ·  ${projectTitle.slice(0, 42).toUpperCase()}`;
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

export function drawAiCinemaEffects(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  accentColor: string;
  seed: number;
}) {
  const { ctx, width, height, progress, accentColor, seed } = params;
  const p = clamp(progress, 0, 1);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  // Anamorphic light sweep across upper frame
  const sweepX = lerp(-width * 0.2, width * 1.2, easeInOutSine(p));
  const beam = ctx.createLinearGradient(sweepX - width * 0.22, 0, sweepX + width * 0.22, height);
  beam.addColorStop(0, 'rgba(255, 255, 255, 0)');
  beam.addColorStop(0.5, hexToRgba(accentColor, 0.12));
  beam.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 0, width, height);

  // Shallow depth-of-field bokeh orbs drifting with optical parallax
  for (let i = 0; i < 8; i++) {
    const bx = ((i * 199 + seed * 61 + p * (48 + (i % 3) * 26)) % (width + 120)) - 60;
    const by = ((i * 137 + Math.sin(p * Math.PI * 2 + i) * 24) % (height * 0.72)) + height * 0.08;
    const r = 18 + (i % 4) * 14;
    const alpha = 0.06 + 0.08 * Math.abs(Math.sin(p * Math.PI * 2 + i * 0.8));
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
    g.addColorStop(0, hexToRgba(accentColor, alpha));
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

let cachedGrainCanvas: HTMLCanvasElement | null = null;
function getFilmGrainTile(): HTMLCanvasElement {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const gCtx = tile.getContext('2d');
  if (gCtx) {
    const img = gCtx.createImageData(160, 160);
    const data = img.data;
    let s = 1337;
    for (let i = 0; i < data.length; i += 4) {
      s = (s * 16807) % 2147483647;
      const v = (s & 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = v > 128 ? 14 : 9;
    }
    gCtx.putImageData(img, 0, 0);
  }
  cachedGrainCanvas = tile;
  return tile;
}

export function drawRealisticCinemaPass(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  accentColor: string;
  lightingStyle?: RealisticLightingStyle;
  colorGrade?: RealisticColorGrade;
  seed: number;
}) {
  const {
    ctx,
    width,
    height,
    progress,
    accentColor,
    lightingStyle = 'golden-sunbeams',
    colorGrade = 'teal-amber',
    seed,
  } = params;
  const p = clamp(progress, 0, 1);

  ctx.save();

  // 1. Film color grading LUT wash
  ctx.globalCompositeOperation = 'soft-light';
  const gradeGrad = ctx.createLinearGradient(0, 0, width, height);
  if (colorGrade === 'kodak-warm') {
    gradeGrad.addColorStop(0, 'rgba(255, 198, 130, 0.14)');
    gradeGrad.addColorStop(1, 'rgba(28, 18, 14, 0.24)');
  } else if (colorGrade === 'silver-noir') {
    gradeGrad.addColorStop(0, 'rgba(203, 213, 225, 0.14)');
    gradeGrad.addColorStop(1, 'rgba(9, 13, 22, 0.30)');
  } else if (colorGrade === 'emerald-mist') {
    gradeGrad.addColorStop(0, 'rgba(52, 211, 153, 0.12)');
    gradeGrad.addColorStop(1, 'rgba(6, 28, 30, 0.26)');
  } else {
    gradeGrad.addColorStop(0, 'rgba(245, 158, 11, 0.13)');
    gradeGrad.addColorStop(1, 'rgba(13, 52, 74, 0.24)');
  }
  ctx.fillStyle = gradeGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Volumetric directional light shafts matching scene lightingStyle
  ctx.globalCompositeOperation = 'screen';
  if (lightingStyle === 'golden-sunbeams' || lightingStyle === 'candlelit-warm') {
    const sunX = width * (seed % 2 === 0 ? 0.78 : 0.22) + Math.sin(p * Math.PI * 2) * 28;
    const sunY = height * 0.14;
    const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, Math.max(width, height) * 0.65);
    const warm = lightingStyle === 'candlelit-warm' ? 'rgba(251, 146, 60, 0.22)' : 'rgba(253, 224, 132, 0.20)';
    glow.addColorStop(0, warm);
    glow.addColorStop(0.5, hexToRgba(accentColor, 0.08));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    for (let r = 0; r < 3; r++) {
      const spread = (r - 1) * 140 + Math.sin(p * Math.PI * 2 + r) * 30;
      const beam = ctx.createLinearGradient(sunX, sunY, sunX + spread, height);
      beam.addColorStop(0, 'rgba(255, 240, 200, 0.11)');
      beam.addColorStop(1, 'rgba(255, 240, 200, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(sunX - 24, 0);
      ctx.lineTo(sunX + 24, 0);
      ctx.lineTo(sunX + spread + 160, height);
      ctx.lineTo(sunX + spread - 90, height);
      ctx.closePath();
      ctx.fill();
    }
  } else if (lightingStyle === 'moonlit-mist' || lightingStyle === 'overcast-rain') {
    const moonX = width * 0.65;
    const moonGlow = ctx.createRadialGradient(moonX, height * 0.18, 12, moonX, height * 0.18, width * 0.55);
    moonGlow.addColorStop(0, 'rgba(186, 230, 253, 0.17)');
    moonGlow.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = moonGlow;
    ctx.fillRect(0, 0, width, height);
  } else if (lightingStyle === 'cosmic-nebula') {
    const neb = ctx.createRadialGradient(width * 0.45, height * 0.42, 20, width * 0.45, height * 0.42, width * 0.6);
    neb.addColorStop(0, hexToRgba(accentColor, 0.2));
    neb.addColorStop(0.55, 'rgba(56, 189, 248, 0.08)');
    neb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, width, height);
  } else {
    const rim = ctx.createLinearGradient(0, 0, width, 0);
    rim.addColorStop(0, hexToRgba(accentColor, 0.11));
    rim.addColorStop(0.5, 'rgba(255,255,255,0)');
    rim.addColorStop(1, hexToRgba(accentColor, 0.11));
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, width, height);
  }

  // 3. Organic 35mm film grain texture
  try {
    const tile = getFilmGrainTile();
    const ox = -Math.floor((p * 97 + seed * 31) % 160);
    const oy = -Math.floor((p * 61 + seed * 19) % 160);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.24;
    for (let x = ox; x < width; x += 160) {
      for (let y = oy; y < height; y += 160) {
        ctx.drawImage(tile, x, y);
      }
    }
  } catch {
    // Ignore grain error in constrained environments
  }

  ctx.restore();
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
        ctx.fillStyle =
          i % 2 === 0
            ? hexToRgba(accentColor, 0.7)
            : `rgba(253, 186, 116, ${(0.75 * alphaBoost).toFixed(2)})`;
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
