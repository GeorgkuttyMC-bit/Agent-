import type {
  AnimatedVectorMotif,
  AnimationEffectType,
  AspectRatio,
  CharacterAction,
  MasterPlan,
  PresenterCostumePreset,
  PresenterProfile,
  RealisticColorGrade,
  RealisticLightingStyle,
  SceneAnimationPlan,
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
  const hostSuffix = masterPlan?.presenterProfile?.enabled
    ? `  ·  HOSTED BY ${masterPlan.presenterProfile.name.toUpperCase()}`
    : '';
  const billing = `${sceneCount} SCENES${hostSuffix}  ·  ${projectTitle.slice(0, 34).toUpperCase()}`;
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

function shadeHexColor(hex: string, factor: number): string {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#1E293B';
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clampByte(parseInt(clean.slice(0, 2), 16) * factor);
  const g = clampByte(parseInt(clean.slice(2, 4), 16) * factor);
  const b = clampByte(parseInt(clean.slice(4, 6), 16) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export interface ExactFacePortraitRig {
  size: number;
  opaqueFaceCanvas: HTMLCanvasElement;
  headCanvas: HTMLCanvasElement;
  jawCanvas: HTMLCanvasElement;
  torsoCanvas: HTMLCanvasElement | null;
  jawWidth: number;
  jawHeight: number;
  leftEye: { x: number; y: number; rx: number };
  rightEye: { x: number; y: number; rx: number };
  mouth: { x: number; y: number; width: number };
  chinY: number;
  faceCenter: { x: number; y: number };
  sampledSkinHex: string;
  sampledOutfitHex: string;
  sampledSleeveHex: string;
}

const faceRigCache = new WeakMap<HTMLImageElement, ExactFacePortraitRig>();

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function sampleCanvasPatchHex(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  width: number,
  height: number,
  fallback: string
): string {
  try {
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    for (const pt of pts) {
      const px = clamp(Math.round(pt.x) - 2, 0, Math.max(0, width - 5));
      const py = clamp(Math.round(pt.y) - 2, 0, Math.max(0, height - 5));
      const pxData = ctx.getImageData(px, py, Math.min(5, width), Math.min(5, height)).data;
      for (let i = 0; i < pxData.length; i += 4) {
        if (pxData[i + 3] < 40) continue;
        rSum += pxData[i];
        gSum += pxData[i + 1];
        bSum += pxData[i + 2];
        count++;
      }
    }
    return count > 0 ? rgbToHex(rSum / count, gSum / count, bSum / count) : fallback;
  } catch {
    return fallback;
  }
}

export function buildExactFacePortraitRig(
  photoImg: HTMLImageElement | null | undefined,
  presenter: PresenterProfile
): ExactFacePortraitRig | null {
  if (!photoImg || !photoImg.complete || photoImg.naturalWidth < 16 || photoImg.naturalHeight < 16) {
    return null;
  }
  const cached = faceRigCache.get(photoImg);
  if (cached) return cached;

  try {
    const srcW = photoImg.naturalWidth;
    const srcH = photoImg.naturalHeight;
    const lm = presenter.faceLandmarks || {
      faceCenterX: 0.5,
      faceCenterY: 0.42,
      faceWidth: 0.44,
      faceHeight: 0.56,
      leftEyeX: 0.42,
      leftEyeY: 0.37,
      rightEyeX: 0.58,
      rightEyeY: 0.37,
      mouthCenterX: 0.5,
      mouthCenterY: 0.58,
      mouthWidth: 0.16,
    };

    const faceWpx = clamp(lm.faceWidth, 0.18, 0.85) * srcW;
    const faceHpx = clamp(lm.faceHeight, 0.22, 0.9) * srcH;
    const cropSize = clamp(
      Math.max(faceWpx * 1.48, faceHpx * 1.38),
      Math.min(srcW, srcH) * 0.34,
      Math.max(srcW, srcH) * 1.15
    );
    const cxPx = clamp(lm.faceCenterX, 0.15, 0.85) * srcW;
    const cyPx = clamp(lm.faceCenterY - 0.035, 0.15, 0.82) * srcH;
    const srcX0 = cxPx - cropSize / 2;
    const srcY0 = cyPx - cropSize / 2;
    const size = 320;

    const toRig = (nx: number, ny: number) => ({
      x: clamp(((nx * srcW - srcX0) / cropSize) * size, 24, size - 24),
      y: clamp(((ny * srcH - srcY0) / cropSize) * size, 24, size - 24),
    });

    const opaqueFaceCanvas = document.createElement('canvas');
    opaqueFaceCanvas.width = size;
    opaqueFaceCanvas.height = size;
    const oCtx = opaqueFaceCanvas.getContext('2d')!;

    // Softly blurred edge backdrop so slight frame overhang never leaves blank transparent edges
    oCtx.fillStyle = presenter.hairColor || '#1E293B';
    oCtx.fillRect(0, 0, size, size);
    oCtx.save();
    oCtx.filter = 'blur(14px)';
    const destX = (-srcX0 / cropSize) * size;
    const destY = (-srcY0 / cropSize) * size;
    const destW = (srcW / cropSize) * size;
    const destH = (srcH / cropSize) * size;
    oCtx.drawImage(photoImg, destX, destY, destW, destH);
    oCtx.restore();

    // Crisp exact-face photo pass mapped cleanly onto [0..320]
    oCtx.drawImage(photoImg, destX, destY, destW, destH);

    // Map detected landmarks into 320x320 rig coordinates
    let leftEye = toRig(lm.leftEyeX, lm.leftEyeY);
    let rightEye = toRig(lm.rightEyeX, lm.rightEyeY);
    if (leftEye.x > rightEye.x) {
      const tmp = leftEye;
      leftEye = rightEye;
      rightEye = tmp;
    }
    const interEye = Math.max(24, rightEye.x - leftEye.x);
    const eyeRx = clamp(interEye * 0.24, 9, 22);

    const mouthPt = toRig(lm.mouthCenterX, lm.mouthCenterY);
    const mouthW = clamp(((lm.mouthWidth * srcW) / cropSize) * size, interEye * 0.56, interEye * 1.15);
    const faceCenter = toRig(lm.faceCenterX, lm.faceCenterY);
    const faceRigH = clamp((faceHpx / cropSize) * size, 90, size * 0.86);
    const chinY = clamp(faceCenter.y + faceRigH * 0.48, mouthPt.y + 18, size - 8);

    // Sample authentic cheek + forehead skin tone directly from the photo
    const sampledSkinHex = sampleCanvasPatchHex(
      oCtx,
      [
        { x: lerp(leftEye.x, faceCenter.x, 0.35), y: lerp(leftEye.y, mouthPt.y, 0.42) },
        { x: lerp(rightEye.x, faceCenter.x, 0.35), y: lerp(rightEye.y, mouthPt.y, 0.42) },
        { x: (leftEye.x + rightEye.x) * 0.5, y: Math.max(16, (leftEye.y + rightEye.y) * 0.5 - interEye * 0.42) },
      ],
      size,
      size,
      presenter.skinTone || '#D99B72'
    );

    // Extract actual torso/outfit crop below the chin so "Exact Costume from Photo" displays real garment fabric
    let torsoCanvas: HTMLCanvasElement | null = null;
    let sampledOutfitHex = presenter.outfitColor || '#2563EB';
    let sampledSleeveHex = presenter.outfitColor || '#2563EB';
    const chinPx = clamp(lm.faceCenterY * srcH + faceHpx * 0.48, faceHpx * 0.3, srcH * 0.92);
    const belowChinPx = srcH - chinPx;
    if (belowChinPx >= Math.max(32, faceHpx * 0.24)) {
      const tw = 220;
      const th = 190;
      const torsoCropW = clamp(faceWpx * 2.1, srcW * 0.28, srcW * 0.96);
      const torsoCropH = clamp(faceHpx * 1.18, Math.max(36, belowChinPx * 0.65), belowChinPx * 1.05);
      const tSrcX = clamp(cxPx - torsoCropW / 2, 0, Math.max(0, srcW - torsoCropW));
      const tSrcY = clamp(chinPx - faceHpx * 0.04, 0, Math.max(0, srcH - torsoCropH));
      const availW = Math.max(12, Math.min(torsoCropW, srcW - tSrcX));
      const availH = Math.max(12, Math.min(torsoCropH, srcH - tSrcY));

      const tRaw = document.createElement('canvas');
      tRaw.width = tw;
      tRaw.height = th;
      const tRawCtx = tRaw.getContext('2d')!;
      tRawCtx.drawImage(photoImg, tSrcX, tSrcY, availW, availH, 0, 0, tw, th);

      sampledOutfitHex = sampleCanvasPatchHex(
        tRawCtx,
        [
          { x: tw * 0.36, y: th * 0.42 },
          { x: tw * 0.64, y: th * 0.42 },
          { x: tw * 0.5, y: th * 0.58 },
        ],
        tw,
        th,
        sampledOutfitHex
      );
      sampledSleeveHex = sampleCanvasPatchHex(
        tRawCtx,
        [
          { x: tw * 0.18, y: th * 0.48 },
          { x: tw * 0.82, y: th * 0.48 },
        ],
        tw,
        th,
        sampledOutfitHex
      );

      // Softly feather torso silhouette so photo outfit merges naturally with studio sleeves/trousers
      tRawCtx.save();
      tRawCtx.globalCompositeOperation = 'destination-in';
      tRawCtx.translate(tw / 2, th * 0.48);
      tRawCtx.scale(1, (th * 0.54) / Math.max(1, tw * 0.5));
      const torsoMask = tRawCtx.createRadialGradient(0, 0, tw * 0.28, 0, 0, tw * 0.5);
      torsoMask.addColorStop(0, 'rgba(255,255,255,1)');
      torsoMask.addColorStop(0.76, 'rgba(255,255,255,0.95)');
      torsoMask.addColorStop(1, 'rgba(255,255,255,0)');
      tRawCtx.fillStyle = torsoMask;
      tRawCtx.beginPath();
      tRawCtx.arc(0, 0, tw * 0.5, 0, Math.PI * 2);
      tRawCtx.fill();
      tRawCtx.restore();

      torsoCanvas = tRaw;
    }

    // Feathered full-head cutout (retains hair, ears, cheekbones, and chin smoothly)
    const headCanvas = document.createElement('canvas');
    headCanvas.width = size;
    headCanvas.height = size;
    const hCtx = headCanvas.getContext('2d')!;
    hCtx.drawImage(opaqueFaceCanvas, 0, 0);
    hCtx.save();
    hCtx.globalCompositeOperation = 'destination-in';
    const maskCenterX = faceCenter.x;
    const maskCenterY = clamp(faceCenter.y - faceRigH * 0.04, size * 0.25, size * 0.65);
    const rx = clamp(faceRigH * 0.52, size * 0.3, size * 0.47);
    const ry = clamp(faceRigH * 0.64, size * 0.34, size * 0.48);
    hCtx.translate(maskCenterX, maskCenterY);
    hCtx.scale(1, ry / Math.max(1, rx));
    const maskGrad = hCtx.createRadialGradient(0, 0, rx * 0.68, 0, 0, rx);
    maskGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    maskGrad.addColorStop(0.84, 'rgba(255, 255, 255, 0.96)');
    maskGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    hCtx.fillStyle = maskGrad;
    hCtx.beginPath();
    hCtx.arc(0, 0, rx, 0, Math.PI * 2);
    hCtx.fill();
    hCtx.restore();

    // Photographic lower-lip + chin patch for realistic audio-driven jaw motion
    const jawWidth = Math.round(clamp(mouthW * 2.15, 92, 168));
    const jawHeight = Math.round(clamp((chinY - mouthPt.y) * 1.48, 56, 112));
    const jawCanvas = document.createElement('canvas');
    jawCanvas.width = jawWidth;
    jawCanvas.height = jawHeight;
    const jCtx = jawCanvas.getContext('2d')!;
    const jSrcX = clamp(mouthPt.x - jawWidth / 2, 0, size - jawWidth);
    const jSrcY = clamp(mouthPt.y + 1, 0, size - jawHeight);
    jCtx.drawImage(opaqueFaceCanvas, jSrcX, jSrcY, jawWidth, jawHeight, 0, 0, jawWidth, jawHeight);
    jCtx.save();
    jCtx.globalCompositeOperation = 'destination-in';
    jCtx.translate(jawWidth / 2, jawHeight * 0.44);
    jCtx.scale(1, (jawHeight * 0.48) / Math.max(1, jawWidth * 0.48));
    const jawMask = jCtx.createRadialGradient(0, 0, jawWidth * 0.22, 0, 0, jawWidth * 0.48);
    jawMask.addColorStop(0, 'rgba(255,255,255,1)');
    jawMask.addColorStop(0.7, 'rgba(255,255,255,0.92)');
    jawMask.addColorStop(1, 'rgba(255,255,255,0)');
    jCtx.fillStyle = jawMask;
    jCtx.beginPath();
    jCtx.arc(0, 0, jawWidth * 0.48, 0, Math.PI * 2);
    jCtx.fill();
    jCtx.restore();

    const rig: ExactFacePortraitRig = {
      size,
      opaqueFaceCanvas,
      headCanvas,
      jawCanvas,
      torsoCanvas,
      jawWidth,
      jawHeight,
      leftEye: { x: leftEye.x, y: leftEye.y, rx: eyeRx },
      rightEye: { x: rightEye.x, y: rightEye.y, rx: eyeRx },
      mouth: { x: mouthPt.x, y: mouthPt.y, width: mouthW },
      chinY,
      faceCenter,
      sampledSkinHex,
      sampledOutfitHex,
      sampledSleeveHex,
    };
    faceRigCache.set(photoImg, rig);
    return rig;
  } catch {
    return null;
  }
}

export function drawAnimatedPresenter2dCharacter(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  baseY: number;
  scale: number;
  progress: number;
  presenter: PresenterProfile;
  presenterPhotoImg?: HTMLImageElement | null;
  costumePreset?: PresenterCostumePreset;
  action?: CharacterAction;
  walkPhase?: number;
  strideFactor?: number;
  facing?: 'left' | 'right';
  speechAmplitude?: number;
  speechCue?: string;
}) {
  const {
    ctx,
    x,
    baseY,
    scale,
    progress,
    presenter,
    presenterPhotoImg = null,
    costumePreset,
    action = 'walking',
    walkPhase,
    strideFactor,
    facing = 'right',
    speechAmplitude = 0,
    speechCue,
  } = params;

  const p = clamp(progress, 0, 1);
  const theta = p * Math.PI * 2;
  const amp =
    speechAmplitude > 0.02
      ? clamp(speechAmplitude, 0, 1)
      : clamp(0.32 + 0.3 * Math.sin(theta * 5) + 0.16 * Math.cos(theta * 8), 0.06, 0.9);

  const faceRig = buildExactFacePortraitRig(presenterPhotoImg, presenter);
  const activeCostume: PresenterCostumePreset =
    costumePreset || presenter.costumePreset || 'exact-photo';
  const usePhotoTorso = activeCostume === 'exact-photo' && Boolean(faceRig?.torsoCanvas);

  const costumeColors: Record<
    PresenterCostumePreset,
    { outfit: string; sleeve: string; accent: string; pants: string; shoe: string }
  > = {
    'exact-photo': {
      outfit: faceRig?.sampledOutfitHex || presenter.outfitColor || '#2563EB',
      sleeve: faceRig?.sampledSleeveHex || faceRig?.sampledOutfitHex || presenter.outfitColor || '#2563EB',
      accent: presenter.accentColor || '#F59E0B',
      pants: presenter.outfitStyle === 'drape' ? '#FAF5E8' : '#1E293B',
      shoe: '#18181B',
    },
    'executive-suit': {
      outfit: '#1E293B',
      sleeve: '#1E293B',
      accent: '#3B82F6',
      pants: '#0F172A',
      shoe: '#17120F',
    },
    'casual-shirt': {
      outfit: '#2563EB',
      sleeve: '#2563EB',
      accent: '#F59E0B',
      pants: '#334155',
      shoe: '#27272A',
    },
    'hoodie-creator': {
      outfit: '#374151',
      sleeve: '#374151',
      accent: '#10B981',
      pants: '#111827',
      shoe: '#E2E8F0',
    },
    'lab-coat': {
      outfit: '#F1F5F9',
      sleeve: '#F1F5F9',
      accent: '#0284C7',
      pants: '#1E293B',
      shoe: '#18181B',
    },
    'traditional-kasavu': {
      outfit: '#FAF5E8',
      sleeve: '#FAF5E8',
      accent: '#D97706',
      pants: '#F7F0DC',
      shoe: '#451A03',
    },
    'academic-robe': {
      outfit: '#312E81',
      sleeve: '#312E81',
      accent: '#F59E0B',
      pants: '#1E1B4B',
      shoe: '#111827',
    },
    'explorer-jacket': {
      outfit: '#785A3C',
      sleeve: '#785A3C',
      accent: '#D97706',
      pants: '#4B5340',
      shoe: '#3B2818',
    },
  };

  const palette = costumeColors[activeCostume] || costumeColors['exact-photo'];
  const skin = faceRig?.sampledSkinHex || presenter.skinTone || '#D99B72';
  const skinShade = shadeHexColor(skin, 0.82);
  const hair = presenter.hairColor || '#1E1B18';
  const outfit = palette.outfit;
  const outfitDark = shadeHexColor(outfit, 0.66);
  const outfitLight = shadeHexColor(outfit, 1.18);
  const sleeveBase = palette.sleeve;
  const sleeveDark = shadeHexColor(sleeveBase, 0.68);
  const sleeveLight = shadeHexColor(sleeveBase, 1.15);
  const accent = palette.accent;
  const subtleEdge = 'rgba(15, 23, 42, 0.42)';

  const stride = clamp(
    strideFactor !== undefined ? strideFactor : action === 'walking' ? 0.95 : 0.35,
    0,
    1.25
  );
  const walkTheta = walkPhase !== undefined ? walkPhase : theta * 5;
  const walkSin = Math.sin(walkTheta);
  const walkCos = Math.cos(walkTheta);

  const gaitBob = Math.abs(walkCos) * 6.5 * stride;
  const celebrationBob = action === 'celebrating' ? Math.abs(Math.sin(theta * 3)) * 10 : 0;
  const bodyTurnSkew = Math.sin(theta * 1.4) * 0.04;
  const leanRad =
    (facing === 'left' ? -1 : 1) *
    (action === 'walking'
      ? 0.045 * stride + walkSin * 0.018 * stride
      : action === 'pointing'
        ? 0.055
        : action === 'thinking'
          ? -0.025
          : Math.sin(theta * 1.5) * 0.02);
  const headNod = Math.sin(theta * 3) * (0.028 + amp * 0.032) + walkCos * 0.015 * stride;

  const blinkCycle = (p * 3.2 + 0.25) % 1;
  const isBlinking = blinkCycle > 0.93;
  const blinkAmount = isBlinking ? Math.sin(((blinkCycle - 0.93) / 0.07) * Math.PI) : 0;

  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(scale, scale);

  // Realistic grounded contact shadow that tracks stride spread
  const shadowWidth = 68 + Math.abs(walkSin) * 18 * stride;
  const floorShadow = ctx.createRadialGradient(0, 6, 8, 0, 6, shadowWidth);
  floorShadow.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  floorShadow.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
  floorShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = floorShadow;
  ctx.beginPath();
  ctx.ellipse(0, 6, shadowWidth, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Apply vertical walking bounce to whole rig above contact shadow
  ctx.translate(0, -(gaitBob + celebrationBob));
  ctx.rotate(leanRad);

  if (faceRig) {
    // Soft studio rim glow behind presenter shoulders & hair
    const rimGrad = ctx.createRadialGradient(0, -190, 26, 0, -190, 155);
    rimGrad.addColorStop(0, hexToRgba(accent, 0.24));
    rimGrad.addColorStop(0.6, hexToRgba(outfitLight, 0.1));
    rimGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.arc(0, -190, 155, 0, Math.PI * 2);
    ctx.fill();
  }

  // Articulated two-legged stride renderer (thigh -> knee -> shin -> realistic shoe)
  const drawArticulatedLeg = (side: 'left' | 'right', legAngle: number, kneeBend: number) => {
    const hipX = side === 'left' ? -18 : 18;
    const hipY = -98;
    const isBack = side === 'left' ? legAngle < 0 : legAngle < 0;
    const pantCol = isBack ? shadeHexColor(palette.pants, 0.78) : palette.pants;
    const pantDark = shadeHexColor(pantCol, 0.68);
    const pantLight = shadeHexColor(pantCol, 1.15);

    ctx.save();
    ctx.translate(hipX, hipY);
    ctx.rotate(legAngle);

    // Thigh
    const thighGrad = ctx.createLinearGradient(-15, 0, 15, 0);
    thighGrad.addColorStop(0, pantDark);
    thighGrad.addColorStop(0.45, pantLight);
    thighGrad.addColorStop(1, pantCol);
    ctx.fillStyle = thighGrad;
    ctx.strokeStyle = subtleEdge;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-14, -4, 28, 52, 13);
    ctx.fill();
    ctx.stroke();

    // Knee hinge -> Shin
    ctx.translate(0, 44);
    ctx.rotate(kneeBend);
    ctx.fillStyle = thighGrad;
    ctx.beginPath();
    ctx.roundRect(-12, -4, 24, 50, 11);
    ctx.fill();
    ctx.stroke();

    // Ankle cuff / kasavu lower border detail
    if (activeCostume === 'traditional-kasavu') {
      ctx.fillStyle = '#D97706';
      ctx.fillRect(-12, 34, 24, 5);
      ctx.fillStyle = '#FBBF24';
      ctx.fillRect(-12, 39, 24, 2.5);
    }

    // Realistic contoured shoe
    ctx.translate(2, 46);
    ctx.rotate(-legAngle * 0.45 - kneeBend * 0.45);
    const shoeGrad = ctx.createLinearGradient(-14, -4, 24, 10);
    shoeGrad.addColorStop(0, shadeHexColor(palette.shoe, 1.35));
    shoeGrad.addColorStop(1, shadeHexColor(palette.shoe, 0.72));
    ctx.fillStyle = shoeGrad;
    ctx.beginPath();
    ctx.moveTo(-13, -3);
    ctx.lineTo(14, -3);
    ctx.quadraticCurveTo(28, 0, 26, 9);
    ctx.lineTo(-14, 9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(-13, 6.5, 38, 2.5);

    ctx.restore();
  };

  const leftLegAngle = walkSin * 0.36 * stride + (facing === 'left' ? -0.04 : 0.04);
  const rightLegAngle = -walkSin * 0.36 * stride + (facing === 'left' ? -0.04 : 0.04);
  const leftKneeBend = Math.max(0, -walkSin) * 0.44 * stride + 0.06;
  const rightKneeBend = Math.max(0, walkSin) * 0.44 * stride + 0.06;

  // Draw rear leg first for true depth layering
  if (leftLegAngle <= rightLegAngle) {
    drawArticulatedLeg('left', leftLegAngle, leftKneeBend);
    drawArticulatedLeg('right', rightLegAngle, rightKneeBend);
  } else {
    drawArticulatedLeg('right', rightLegAngle, rightKneeBend);
    drawArticulatedLeg('left', leftLegAngle, leftKneeBend);
  }

  // Academic robe or Kasavu mundu lower flowing drape overlay across hips/upper legs
  if (activeCostume === 'traditional-kasavu') {
    const munduGrad = ctx.createLinearGradient(-44, -98, 44, -32);
    munduGrad.addColorStop(0, '#FFFDF7');
    munduGrad.addColorStop(0.55, '#F5ECD5');
    munduGrad.addColorStop(1, '#E6D9B8');
    ctx.fillStyle = munduGrad;
    ctx.strokeStyle = 'rgba(120, 90, 40, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-40, -96);
    ctx.lineTo(40, -96);
    ctx.lineTo(44, -36);
    ctx.quadraticCurveTo(0, -30, -44, -36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Woven Kasavu gold border along mundu wrap
    ctx.fillStyle = '#D97706';
    ctx.fillRect(-43, -44, 86, 5);
    ctx.fillStyle = '#FCD34D';
    ctx.fillRect(-43, -40, 86, 2);
  } else if (activeCostume === 'academic-robe') {
    const robeSkirt = ctx.createLinearGradient(-46, -98, 46, -24);
    robeSkirt.addColorStop(0, shadeHexColor(outfit, 1.1));
    robeSkirt.addColorStop(1, outfitDark);
    ctx.fillStyle = robeSkirt;
    ctx.beginPath();
    ctx.moveTo(-42, -96);
    ctx.lineTo(42, -96);
    ctx.lineTo(48, -26);
    ctx.lineTo(-48, -26);
    ctx.closePath();
    ctx.fill();
  }

  // Articulated Back (Left) Arm with natural walking counter-swing
  const leftShoulderSwing =
    -walkSin * 0.42 * stride + Math.sin(theta * 2) * 0.08 + (action === 'celebrating' ? -1.8 : 0.16);
  const leftElbowBend = -0.35 - Math.max(0, walkSin) * 0.25 * stride;
  ctx.save();
  ctx.translate(-52, -180);
  ctx.rotate(leftShoulderSwing);
  const lUpperGrad = ctx.createLinearGradient(-11, 0, 11, 52);
  lUpperGrad.addColorStop(0, sleeveBase);
  lUpperGrad.addColorStop(1, sleeveDark);
  ctx.fillStyle = lUpperGrad;
  ctx.strokeStyle = subtleEdge;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(-11, -3, 22, 50, 11);
  ctx.fill();
  ctx.stroke();

  ctx.translate(0, 44);
  ctx.rotate(leftElbowBend);
  const lForearmCol =
    activeCostume === 'casual-shirt' || activeCostume === 'traditional-kasavu' ? skin : sleeveDark;
  ctx.fillStyle = lForearmCol;
  ctx.beginPath();
  ctx.roundRect(-9.5, -2, 19, 44, 9.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = skinShade;
  ctx.beginPath();
  ctx.ellipse(0, 46, 9.5, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Sculpted Torso Silhouette with Soft Lighting & Custom Tailoring
  ctx.save();
  ctx.transform(1, bodyTurnSkew * 0.35, 0, 1, 0, 0);
  const torsoGrad = ctx.createLinearGradient(-56, -196, 56, -86);
  torsoGrad.addColorStop(0, outfitLight);
  torsoGrad.addColorStop(0.48, outfit);
  torsoGrad.addColorStop(1, outfitDark);
  ctx.fillStyle = torsoGrad;
  ctx.strokeStyle = subtleEdge;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-54, -184);
  ctx.quadraticCurveTo(0, -200, 54, -184);
  ctx.lineTo(44, -88);
  ctx.quadraticCurveTo(0, -82, -44, -88);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (usePhotoTorso && faceRig?.torsoCanvas) {
    // Draw exact extracted chest/garment photography from uploaded person image
    ctx.save();
    ctx.clip();
    ctx.drawImage(faceRig.torsoCanvas, -70, -196, 140, 118);
    // Subtle studio rim + chin neck shadow for photographic cohesion
    const neckShadow = ctx.createRadialGradient(0, -192, 6, 0, -184, 34);
    neckShadow.addColorStop(0, 'rgba(0, 0, 0, 0.38)');
    neckShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = neckShadow;
    ctx.fillRect(-56, -202, 112, 46);
    ctx.restore();
  } else if (activeCostume === 'executive-suit') {
    // White dress shirt triangle + structured lapels + silk tie
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(-18, -188);
    ctx.lineTo(18, -188);
    ctx.lineTo(0, -134);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = shadeHexColor(outfit, 0.78);
    ctx.beginPath();
    ctx.moveTo(-19, -188);
    ctx.lineTo(-33, -162);
    ctx.lineTo(-9, -134);
    ctx.lineTo(0, -134);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(19, -188);
    ctx.lineTo(33, -162);
    ctx.lineTo(9, -134);
    ctx.lineTo(0, -134);
    ctx.closePath();
    ctx.fill();

    // Silk tie + pocket square
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-5, -180);
    ctx.lineTo(5, -180);
    ctx.lineTo(7, -118);
    ctx.lineTo(0, -106);
    ctx.lineTo(-7, -118);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(18, -150);
    ctx.lineTo(31, -156);
    ctx.lineTo(34, -148);
    ctx.lineTo(18, -146);
    ctx.closePath();
    ctx.fill();
  } else if (activeCostume === 'lab-coat') {
    // Crisp dark shirt & tie beneath open white lab coat
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(-16, -188);
    ctx.lineTo(16, -188);
    ctx.lineTo(0, -116);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(-3.5, -176, 7, 46);
    // Stethoscope around collar
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, -164, 24, 0.15, Math.PI - 0.15);
    ctx.stroke();
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.arc(18, -142, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (activeCostume === 'casual-shirt') {
    // Open button-down collar + center placket + chest pocket
    ctx.fillStyle = shadeHexColor(skin, 0.92);
    ctx.beginPath();
    ctx.moveTo(-13, -188);
    ctx.lineTo(13, -188);
    ctx.lineTo(0, -162);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = outfitLight;
    ctx.beginPath();
    ctx.moveTo(-15, -188);
    ctx.lineTo(-26, -172);
    ctx.lineTo(-7, -166);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(15, -188);
    ctx.lineTo(26, -172);
    ctx.lineTo(7, -166);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = outfitDark;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -162);
    ctx.lineTo(0, -90);
    ctx.stroke();
    for (const by of [-152, -134, -116, -98]) {
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(0, by, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (activeCostume === 'hoodie-creator') {
    // Hood collar + drawstrings + kangaroo pocket
    ctx.fillStyle = shadeHexColor(outfit, 0.62);
    ctx.beginPath();
    ctx.ellipse(0, -184, 26, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-8, -176);
    ctx.lineTo(-10, -142);
    ctx.moveTo(8, -176);
    ctx.lineTo(10, -142);
    ctx.stroke();
    ctx.fillStyle = shadeHexColor(outfit, 0.85);
    ctx.beginPath();
    ctx.roundRect(-28, -124, 56, 28, 8);
    ctx.fill();
  } else if (activeCostume === 'traditional-kasavu') {
    // Ivory kurta placket + gold-bordered draped Kerala Kasavu angavastram
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -184);
    ctx.lineTo(0, -136);
    ctx.stroke();
    // Angavastram shawl over left shoulder diagonal
    ctx.fillStyle = '#FFFDF5';
    ctx.beginPath();
    ctx.moveTo(-36, -186);
    ctx.lineTo(-14, -188);
    ctx.lineTo(28, -90);
    ctx.lineTo(4, -90);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-34, -184);
    ctx.lineTo(6, -91);
    ctx.moveTo(-16, -186);
    ctx.lineTo(26, -91);
    ctx.stroke();
  } else if (activeCostume === 'academic-robe') {
    // Velvet stole over pleated academic gown
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-22, -186);
    ctx.lineTo(-9, -186);
    ctx.lineTo(-11, -92);
    ctx.lineTo(-24, -92);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(9, -186);
    ctx.lineTo(22, -186);
    ctx.lineTo(24, -92);
    ctx.lineTo(11, -92);
    ctx.closePath();
    ctx.fill();
  } else if (activeCostume === 'explorer-jacket') {
    // Field pockets + zippered storm flap + strap
    ctx.fillStyle = shadeHexColor(outfit, 0.82);
    ctx.fillRect(-32, -162, 22, 22);
    ctx.fillRect(10, -162, 22, 22);
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-28, -186);
    ctx.lineTo(30, -92);
    ctx.stroke();
  }
  ctx.restore();

  // Articulated Front (Right) Explaining & Walking Arm
  const rightWalkSwing = walkSin * 0.34 * stride;
  const rightUpperAngle =
    action === 'pointing'
      ? -1.08 - amp * 0.14 + rightWalkSwing * 0.25
      : action === 'celebrating'
        ? -2.2 + Math.sin(theta * 4) * 0.16
        : action === 'thinking'
          ? -1.58
          : action === 'walking'
            ? -0.45 + rightWalkSwing * 0.7 - amp * 0.18
            : -0.66 - Math.sin(theta * 3) * (0.14 + amp * 0.18);

  ctx.save();
  ctx.translate(48, -178);
  ctx.rotate(rightUpperAngle);
  const rArmGrad = ctx.createLinearGradient(-11, 0, 11, 52);
  rArmGrad.addColorStop(0, sleeveLight);
  rArmGrad.addColorStop(1, sleeveBase);
  ctx.fillStyle = rArmGrad;
  ctx.strokeStyle = subtleEdge;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(-11, -3, 22, 52, 11);
  ctx.fill();
  ctx.stroke();

  // Forearm pivot + sculpted hand
  ctx.translate(0, 46);
  const rightElbowAngle =
    action === 'pointing'
      ? -0.22
      : action === 'thinking'
        ? -0.95
        : action === 'walking'
          ? -0.48 - Math.abs(walkCos) * 0.18 * stride - amp * 0.18
          : -0.58 - amp * 0.24;
  ctx.rotate(rightElbowAngle);
  const rForearmCol =
    activeCostume === 'casual-shirt' || activeCostume === 'traditional-kasavu' ? skin : sleeveLight;
  ctx.fillStyle = rForearmCol;
  ctx.beginPath();
  ctx.roundRect(-9.5, -2, 19, 46, 9.5);
  ctx.fill();
  ctx.stroke();

  // Palm & fingers
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(0, 48, 9.5, 12.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (action === 'pointing') {
    ctx.beginPath();
    ctx.roundRect(-3, 52, 6, 15, 3);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Anatomical Neck & Head Group
  ctx.save();
  ctx.translate(0, -196);
  ctx.rotate(headNod);

  const neckGrad = ctx.createLinearGradient(0, -28, 0, 16);
  neckGrad.addColorStop(0, shadeHexColor(skin, 0.72));
  neckGrad.addColorStop(0.55, skin);
  neckGrad.addColorStop(1, skinShade);
  ctx.fillStyle = neckGrad;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.3)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(-15, -26, 30, 36, 10);
  ctx.fill();

  if (faceRig) {
    // Exact photographic portrait head scaled so chin aligns seamlessly with neck/collar
    const headDrawSize = 150;
    const chinRatio = faceRig.chinY / faceRig.size;
    const headLeft = -headDrawSize * (faceRig.faceCenter.x / faceRig.size);
    const headTop = -headDrawSize * chinRatio - 7;
    const rigToDraw = headDrawSize / faceRig.size;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.44)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    ctx.drawImage(faceRig.headCanvas, headLeft, headTop, headDrawSize, headDrawSize);
    ctx.restore();

    // Subtle rim light around edge of hair/face
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const faceGlow = ctx.createRadialGradient(
      headLeft + faceRig.faceCenter.x * rigToDraw,
      headTop + faceRig.faceCenter.y * rigToDraw,
      headDrawSize * 0.25,
      headLeft + faceRig.faceCenter.x * rigToDraw,
      headTop + faceRig.faceCenter.y * rigToDraw,
      headDrawSize * 0.48
    );
    faceGlow.addColorStop(0, 'rgba(255, 255, 255, 0)');
    faceGlow.addColorStop(0.85, hexToRgba(accent, 0.08));
    faceGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = faceGlow;
    ctx.fillRect(headLeft, headTop, headDrawSize, headDrawSize);
    ctx.restore();

    // Realistic skin-matched blinking eyelids over detected eyes
    if (blinkAmount > 0.06) {
      for (const eye of [faceRig.leftEye, faceRig.rightEye]) {
        const ex = headLeft + eye.x * rigToDraw;
        const ey = headTop + eye.y * rigToDraw;
        const erx = Math.max(4.5, eye.rx * rigToDraw * 1.08);
        const ery = Math.max(2.2, erx * 0.56 * blinkAmount);
        ctx.save();
        ctx.fillStyle = skinShade;
        ctx.beginPath();
        ctx.ellipse(ex, ey, erx, ery, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 10, 8, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ex - erx * 0.85, ey + ery * 0.35);
        ctx.quadraticCurveTo(ex, ey + ery * 0.65, ex + erx * 0.85, ey + ery * 0.35);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Audio-RMS photographic jaw & lip-sync articulation on exact mouth coordinates
    if (amp > 0.08) {
      const mx = headLeft + faceRig.mouth.x * rigToDraw;
      const my = headTop + faceRig.mouth.y * rigToDraw;
      const mw = Math.max(8, faceRig.mouth.width * rigToDraw * 0.48);
      const jawDrop = amp * 6.5;

      ctx.save();
      ctx.fillStyle = 'rgba(54, 12, 16, 0.86)';
      ctx.beginPath();
      ctx.ellipse(mx, my + jawDrop * 0.34, mw * 0.85, Math.max(1.8, jawDrop * 0.62), 0, 0, Math.PI * 2);
      ctx.fill();

      if (amp > 0.34) {
        ctx.fillStyle = 'rgba(255, 250, 238, 0.85)';
        ctx.beginPath();
        ctx.ellipse(mx, my + jawDrop * 0.14, mw * 0.62, Math.min(2.2, jawDrop * 0.22), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const drawJawW = faceRig.jawWidth * rigToDraw;
      const drawJawH = faceRig.jawHeight * rigToDraw;
      ctx.drawImage(
        faceRig.jawCanvas,
        mx - drawJawW / 2,
        my - 0.5 + jawDrop,
        drawJawW,
        drawJawH
      );
    }

    if (speechCue) {
      ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
      const tw = Math.min(210, ctx.measureText(speechCue).width + 24);
      ctx.fillStyle = 'rgba(10, 14, 23, 0.9)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-tw / 2, headTop - 32, tw, 28, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(speechCue, 0, headTop - 18, tw - 14);
    }
  } else {
    // Realistic gradient-shaded non-photo host head fallback
    const headGrad = ctx.createRadialGradient(-8, -68, 8, 2, -56, 48);
    headGrad.addColorStop(0, shadeHexColor(skin, 1.08));
    headGrad.addColorStop(0.7, skin);
    headGrad.addColorStop(1, skinShade);
    ctx.fillStyle = headGrad;
    ctx.strokeStyle = subtleEdge;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(2, -56, 40, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = skinShade;
    ctx.beginPath();
    ctx.ellipse(-38, -54, 7, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    if (presenter.facialHair === 'beard') {
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.moveTo(-34, -42);
      ctx.quadraticCurveTo(4, 3, 40, -40);
      ctx.quadraticCurveTo(10, -24, -34, -42);
      ctx.closePath();
      ctx.fill();
    }

    const browLift = amp * 5;
    ctx.strokeStyle = hair;
    ctx.lineWidth = 3.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-15, -73 - browLift);
    ctx.quadraticCurveTo(-5, -78 - browLift, 5, -73 - browLift);
    ctx.moveTo(14, -73 - browLift);
    ctx.quadraticCurveTo(24, -78 - browLift, 34, -73 - browLift);
    ctx.stroke();

    for (const ex of [-5, 24]) {
      if (isBlinking) {
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(ex - 7, -60);
        ctx.quadraticCurveTo(ex, -55, ex + 7, -60);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(ex, -60, 8, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(ex + 1.5, -60, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex + 3, -62, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (presenter.hasGlasses) {
      ctx.strokeStyle = '#1E293B';
      ctx.fillStyle = 'rgba(186, 230, 253, 0.2)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-16, -70, 22, 19, 5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(12, -70, 22, 19, 5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6, -61);
      ctx.lineTo(12, -61);
      ctx.stroke();
    }

    if (amp > 0.14) {
      const openH = 3.2 + amp * 9.5;
      ctx.fillStyle = '#7F1D1D';
      ctx.beginPath();
      ctx.ellipse(10, -27, 10, openH, 0, 0, Math.PI * 2);
      ctx.fill();
      if (amp > 0.36) {
        ctx.fillStyle = '#FFFBEB';
        ctx.fillRect(3, -27 - openH + 1.5, 14, 3);
      }
    } else {
      ctx.strokeStyle = '#451A03';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(1, -27);
      ctx.quadraticCurveTo(10, -22, 19, -27);
      ctx.stroke();
    }

    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(0, -68, 43, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(22, -92, -37, -70);
    ctx.closePath();
    ctx.fill();

    if (speechCue) {
      ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
      const tw = Math.min(200, ctx.measureText(speechCue).width + 24);
      ctx.fillStyle = 'rgba(10, 14, 23, 0.9)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-tw / 2 + 8, -158, tw, 28, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(speechCue, 8, -144, tw - 14);
    }
  }

  ctx.restore(); // end head
  ctx.restore(); // end character root
}

export function drawAnimatedPresenterExplainerStage(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  presenter: PresenterProfile;
  presenterPhotoImg?: HTMLImageElement | null;
  visualSource: HTMLImageElement | HTMLVideoElement | null;
  speechAmplitude?: number;
  caption?: string;
}) {
  const {
    ctx,
    width,
    height,
    progress,
    scene,
    asset,
    presenter,
    presenterPhotoImg = null,
    visualSource,
    speechAmplitude = 0,
    caption,
  } = params;

  const p = clamp(progress, 0, 1);
  const bgDeep = asset.colorPalette?.[0] || '#090D16';
  const bgMid = asset.colorPalette?.[1] || '#151E32';
  const accent = asset.colorPalette?.[2] || presenter.accentColor || '#F59E0B';
  const animPlan: SceneAnimationPlan = asset.animationPlan || {
    environmentEffect: 'sunbeams',
    animatedMotifs: [],
  };

  // 1. Studio Stage Gradient Background
  const stageGrad = ctx.createLinearGradient(0, 0, width, height);
  stageGrad.addColorStop(0, bgDeep);
  stageGrad.addColorStop(0.55, bgMid);
  stageGrad.addColorStop(1, '#060910');
  ctx.fillStyle = stageGrad;
  ctx.fillRect(0, 0, width, height);

  // Soft stage spotlight behind presenter & board
  const spot = ctx.createRadialGradient(
    width * 0.28,
    height * 0.56,
    20,
    width * 0.35,
    height * 0.55,
    Math.max(width, height) * 0.65
  );
  spot.addColorStop(0, hexToRgba(accent, 0.22));
  spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, width, height);

  drawAnimatedMotifs(ctx, width, height, p, animPlan.animatedMotifs);
  drawEnvironmentEffect(ctx, width, height, p, animPlan.environmentEffect, accent, scene.sceneNumber, 0.55);

  // Studio horizon floor line with soft perspective reflection
  const floorY = height * 0.83;
  const floorGrad = ctx.createLinearGradient(0, floorY, 0, height);
  floorGrad.addColorStop(0, 'rgba(12, 16, 26, 0.85)');
  floorGrad.addColorStop(1, 'rgba(5, 7, 12, 0.96)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorY, width, height - floorY);
  ctx.strokeStyle = hexToRgba(accent, 0.35);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, floorY);
  ctx.lineTo(width, floorY);
  ctx.stroke();

  // 2. Topic Explainer Visual Board (Right on 16:9, Top on 9:16)
  const isWide = width >= height;
  const boardX = isWide ? Math.round(width * 0.38) : Math.round(width * 0.07);
  const boardY = isWide ? Math.round(height * 0.14) : Math.round(height * 0.11);
  const boardW = isWide ? Math.round(width * 0.56) : Math.round(width * 0.86);
  const boardH = isWide ? Math.round(height * 0.64) : Math.round(height * 0.42);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = '#0D1320';
  ctx.strokeStyle = hexToRgba(accent, 0.6);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(boardX, boardY, boardW, boardH, 14);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Clipped Topic Visual Inside Explainer Board
  const pad = 12;
  const mediaX = boardX + pad;
  const mediaY = boardY + 46;
  const mediaW = boardW - pad * 2;
  const mediaH = boardH - 58;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mediaX, mediaY, mediaW, mediaH, 8);
  ctx.clip();

  if (visualSource) {
    const srcW =
      visualSource instanceof HTMLVideoElement ? visualSource.videoWidth : visualSource.naturalWidth;
    const srcH =
      visualSource instanceof HTMLVideoElement ? visualSource.videoHeight : visualSource.naturalHeight;
    if (srcW > 0 && srcH > 0) {
      const zoom = 1.03 + 0.06 * easeInOutSine(p);
      const scale = Math.max(mediaW / srcW, mediaH / srcH) * zoom;
      const dw = srcW * scale;
      const dh = srcH * scale;
      ctx.drawImage(visualSource, mediaX + (mediaW - dw) / 2, mediaY + (mediaH - dh) / 2, dw, dh);
    }
  } else {
    const g = ctx.createLinearGradient(mediaX, mediaY, mediaX + mediaW, mediaY + mediaH);
    g.addColorStop(0, bgMid);
    g.addColorStop(1, '#090D16');
    ctx.fillStyle = g;
    ctx.fillRect(mediaX, mediaY, mediaW, mediaH);
  }

  // Board Key Stat Callout Overlay
  if (scene.keyStatLabel || scene.keyStatValue) {
    const stripH = 62;
    const stripY = mediaY + mediaH - stripH;
    ctx.fillStyle = 'rgba(8, 11, 18, 0.88)';
    ctx.fillRect(mediaX, stripY, mediaW, stripH);
    ctx.fillStyle = accent;
    ctx.fillRect(mediaX, stripY, 4, stripH);
    ctx.font = '600 12px "JetBrains Mono", sans-serif';
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText((scene.keyStatLabel || 'KEY POINT').toUpperCase(), mediaX + 16, stripY + 20, mediaW - 32);
    ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(scene.keyStatValue || scene.title, mediaX + 16, stripY + 43, mediaW - 32);
  }
  ctx.restore();

  // Board Header Title
  ctx.save();
  ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(scene.title, boardX + 18, boardY + 25, boardW - 36);
  ctx.restore();

  // 3. Dynamic Stage Walking & Explaining Choreography for Presenter Foreground
  const charSpec = asset.characterScene?.characters?.[0];
  const minX = isWide ? width * 0.13 : width * 0.22;
  const maxX = isWide ? width * 0.285 : width * 0.72;
  const walkCurve = (t: number) => {
    const ph = t * Math.PI * 2 + scene.sceneNumber * 1.1;
    return lerp(minX, maxX, 0.5 + 0.44 * Math.sin(ph));
  };
  const charX = walkCurve(p);
  const velX = (walkCurve(Math.min(1, p + 0.012)) - walkCurve(Math.max(0, p - 0.012))) / Math.max(1, width);
  const strideFactor = clamp(Math.abs(velX) * 42 + 0.35, 0.28, 1.12);
  const dynamicAction: CharacterAction =
    Math.abs(velX) > 0.004 && p < 0.75 ? 'walking' : charSpec?.action || 'pointing';

  const depthWave = Math.sin(p * Math.PI * 2) * (isWide ? 10 : 12);
  const charBaseY = (isWide ? height * 0.87 : height * 0.91) + depthWave;
  const charScale =
    (isWide ? Math.min(1.28, height / 555) : Math.min(1.14, width / 595)) *
    (1 + (depthWave / height) * 0.55);

  drawAnimatedPresenter2dCharacter({
    ctx,
    x: charX,
    baseY: charBaseY,
    scale: charScale,
    progress: p,
    presenter,
    presenterPhotoImg,
    costumePreset: charSpec?.costumePreset || presenter.costumePreset,
    action: dynamicAction,
    walkPhase: p * Math.PI * 10,
    strideFactor,
    facing: velX < -0.002 && p < 0.5 ? 'left' : 'right',
    speechAmplitude,
    speechCue: charSpec?.speechCue,
  });

  // 4. Presenter + Scene Badge Top-Left
  ctx.save();
  const label = `HOST: ${presenter.name} · SCENE ${String(scene.sceneNumber).padStart(2, '0')} · ${scene.title}`;
  ctx.font = '600 14px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
  const boxW = Math.min(width - 64, ctx.measureText(label).width + 36);
  ctx.fillStyle = 'rgba(10, 13, 20, 0.82)';
  ctx.strokeStyle = hexToRgba(accent, 0.55);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(28, 22, boxW, 32, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(44, 38, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E2E8F0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 56, 38, boxW - 36);
  ctx.restore();

  // 5. Subtitle Caption
  if (caption) {
    ctx.save();
    ctx.font = '600 21px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const textW = Math.min(width - 90, ctx.measureText(caption).width + 44);
    const boxX = (width - textW) / 2;
    const boxY = height - 62;
    ctx.fillStyle = 'rgba(10, 13, 20, 0.88)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, textW, 40, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, width / 2, boxY + 20, width - 120);
    ctx.restore();
  }
}
