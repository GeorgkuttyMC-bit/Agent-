import type {
  AspectRatio,
  CharacterActorSpec,
  CharacterScenePlan,
  MasterPlan,
  ScenePromptAsset,
  StoryboardScene,
  VideoLanguage,
} from '../types/pipeline';
import { VIDEO_LANGUAGES } from '../types/pipeline';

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

  const p = Math.max(0, Math.min(1, progress));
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

  // Slow cinematic poster push-in (1.0 -> 1.045)
  const zoom = 1.0 + 0.045 * p;
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-width / 2, -height / 2);

  if (backdropImg && backdropImg.naturalWidth > 0) {
    try {
      ctx.save();
      if ('filter' in ctx) {
        ctx.filter = 'blur(8px) brightness(0.36) saturate(1.25)';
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
  spot.addColorStop(0, `${accent}36`);
  spot.addColorStop(0.45, `${bgMid}B8`);
  spot.addColorStop(1, 'rgba(5, 7, 12, 0.94)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, width, height);

  // Subtle floating dust / film sparkle particles
  ctx.save();
  for (let i = 0; i < 22; i++) {
    const px = ((i * 157 + p * 38) % width);
    const py = ((i * 109 + Math.sin(p * Math.PI * 2 + i) * 14) % height);
    const alpha = 0.16 + 0.32 * Math.abs(Math.sin(p * Math.PI * 2 + i * 1.1));
    ctx.beginPath();
    ctx.arc(px, py, 1 + (i % 3) * 0.8, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? `${accent}${Math.round(alpha * 255).toString(16).padStart(2, '0')}` : `rgba(248,250,252,${alpha.toFixed(2)})`;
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
  ctx.strokeStyle = `${accent}66`;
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
  ctx.strokeStyle = `${accent}AA`;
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

function drawSketchLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  inkColor: string,
  lineWidth = 3
) {
  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Secondary slight hand-drawn ink echo
  ctx.globalAlpha *= 0.32;
  ctx.lineWidth = Math.max(1.2, lineWidth * 0.55);
  ctx.beginPath();
  ctx.moveTo(x1 + 1.2, y1 - 0.8);
  ctx.lineTo(x2 - 1.0, y2 + 1.0);
  ctx.stroke();
  ctx.restore();
}

function draw2dSettingBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  plan: CharacterScenePlan,
  palette: [string, string, string]
) {
  const isChalk = plan.drawingStyle === 'chalk-sketch';
  const isNight = plan.timeOfDay === 'night';
  const isGolden = plan.timeOfDay === 'golden-hour' || plan.timeOfDay === 'dawn';

  const skyTop = isChalk
    ? '#18212D'
    : isNight
      ? '#0D1326'
      : isGolden
        ? '#FDE68A'
        : '#DBEAFE';
  const skyBottom = isChalk
    ? '#253142'
    : isNight
      ? '#1E293B'
      : isGolden
        ? '#FDBA74'
        : '#FEF3C7';

  const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.78);
  skyGrad.addColorStop(0, skyTop);
  skyGrad.addColorStop(1, skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  const ink = isChalk ? '#E2E8F0' : '#1E1A17';
  const groundFill = isChalk
    ? '#1E293B'
    : isNight
      ? '#1A2436'
      : plan.setting === 'harbor'
        ? '#BAE6FD'
        : plan.setting === 'cosmos'
          ? '#0B1020'
          : '#E7DEC8';
  const hillBack = isChalk ? '#2D3B4E' : isNight ? '#24324B' : '#94A3B8';
  const hillFront = isChalk ? '#36475E' : isNight ? '#1E293B' : '#65A30D';
  const accent = palette[2] || '#F59E0B';

  // Sun / Moon / Planet
  const orbX = width * (0.76 - progress * 0.04);
  const orbY = height * 0.22;
  ctx.save();
  ctx.beginPath();
  ctx.arc(orbX, orbY, Math.min(width, height) * 0.085, 0, Math.PI * 2);
  ctx.fillStyle = isNight ? '#FEF9C3' : accent;
  ctx.globalAlpha = isChalk ? 0.45 : 0.85;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.restore();

  // Animated hand-drawn clouds or twinkling stars
  ctx.save();
  if (isNight || plan.setting === 'cosmos') {
    for (let i = 0; i < 24; i++) {
      const sx = ((i * 173 + progress * 20) % width);
      const sy = ((i * 97) % (height * 0.56));
      const r = 1.6 + (i % 3) * 1.1;
      ctx.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(progress * Math.PI * 3 + i));
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    for (let c = 0; c < 3; c++) {
      const cx = ((width * (0.18 + c * 0.34) + progress * (40 + c * 15)) % (width + 160)) - 80;
      const cy = height * (0.16 + (c % 2) * 0.09);
      ctx.fillStyle = isChalk ? 'rgba(226,232,240,0.22)' : 'rgba(255,255,255,0.86)';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.arc(cx + 24, cy - 8, 28, 0, Math.PI * 2);
      ctx.arc(cx + 52, cy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();

  // Rolling painted background hills / architecture silhouette
  const horizonY = height * 0.66;
  ctx.save();
  ctx.fillStyle = hillBack;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.quadraticCurveTo(width * 0.25, horizonY - 85, width * 0.52, horizonY - 22);
  ctx.quadraticCurveTo(width * 0.78, horizonY + 28, width, horizonY - 62);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Setting-specific 2D illustrated landmarks
  if (plan.setting === 'palace' || plan.setting === 'temple' || plan.setting === 'city') {
    const baseW = width * 0.26;
    const bx = width * 0.66;
    const by = horizonY - 26;
    ctx.fillStyle = isChalk ? '#334155' : '#E2D4B7';
    ctx.fillRect(bx, by - 95, baseW, 110);
    ctx.strokeRect(bx, by - 95, baseW, 110);
    // Roof / dome
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(bx - 16, by - 95);
    ctx.lineTo(bx + baseW / 2, by - 148);
    ctx.lineTo(bx + baseW + 16, by - 95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Arch windows
    ctx.fillStyle = isNight ? '#FDE047' : '#334155';
    for (let w = 0; w < 3; w++) {
      ctx.fillRect(bx + 24 + w * (baseW * 0.28), by - 64, 24, 38);
      ctx.strokeRect(bx + 24 + w * (baseW * 0.28), by - 64, 24, 38);
    }
  } else if (plan.setting === 'harbor') {
    // Animated 2D sailboat gliding gently on harbor horizon
    const boatX = width * (0.72 - progress * 0.08);
    const boatY = horizonY - 8 + Math.sin(progress * Math.PI * 4) * 4;
    ctx.fillStyle = '#92400E';
    ctx.beginPath();
    ctx.moveTo(boatX - 54, boatY);
    ctx.lineTo(boatX + 54, boatY);
    ctx.lineTo(boatX + 36, boatY + 24);
    ctx.lineTo(boatX - 36, boatY + 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Sail
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.moveTo(boatX, boatY - 84);
    ctx.lineTo(boatX + 46, boatY - 8);
    ctx.lineTo(boatX, boatY - 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (plan.setting === 'forest') {
    for (let t = 0; t < 4; t++) {
      const tx = width * (0.1 + t * 0.26);
      const sway = Math.sin(progress * Math.PI * 2 + t) * 5;
      ctx.fillStyle = '#78350F';
      ctx.fillRect(tx - 7, horizonY - 68, 14, 72);
      ctx.strokeRect(tx - 7, horizonY - 68, 14, 72);
      ctx.fillStyle = isChalk ? '#10B981' : '#22C55E';
      ctx.beginPath();
      ctx.arc(tx + sway, horizonY - 82, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (plan.setting === 'workshop' || plan.setting === 'classroom') {
    // Wall chalkboard / blueprint chart behind characters
    const boardX = width * 0.56;
    const boardY = height * 0.24;
    const boardW = width * 0.34;
    const boardH = height * 0.28;
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(boardX, boardY, boardW, boardH);
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = 6;
    ctx.strokeRect(boardX, boardY, boardW, boardH);
    ctx.strokeStyle = 'rgba(248,250,252,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(boardX + boardW * 0.3, boardY + boardH * 0.5, 28, 0, Math.PI * 2);
    ctx.moveTo(boardX + boardW * 0.55, boardY + boardH * 0.35);
    ctx.lineTo(boardX + boardW * 0.86, boardY + boardH * 0.35);
    ctx.moveTo(boardX + boardW * 0.55, boardY + boardH * 0.6);
    ctx.lineTo(boardX + boardW * 0.82, boardY + boardH * 0.6);
    ctx.stroke();
  }

  // Foreground animated ground plane
  ctx.fillStyle = plan.setting === 'forest' ? hillFront : groundFill;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.72);
  ctx.quadraticCurveTo(width * 0.5, height * 0.69, width, height * 0.73);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Animated water ripples on harbor ground or sketchy grass blades
  if (plan.setting === 'harbor') {
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 2.4;
    for (let w = 0; w < 6; w++) {
      const wx = ((w * 210 + progress * 90) % (width + 100)) - 50;
      const wy = height * (0.78 + (w % 3) * 0.05);
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + 24, wy - 6, wx + 48, wy);
      ctx.stroke();
    }
  } else {
    for (let g = 0; g < 8; g++) {
      const gx = width * (0.08 + g * 0.12);
      const gy = height * (0.78 + (g % 2) * 0.06);
      drawSketchLine(ctx, gx, gy, gx - 5, gy - 14, ink, 2);
      drawSketchLine(ctx, gx + 4, gy, gx + 9, gy - 12, ink, 2);
    }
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
}) {
  const { ctx, actor, x, groundY, scale, progress, inkColor, accentColor } = params;
  const dir = actor.facing === 'left' ? -1 : 1;

  // Walk cycle or speaking animation phase
  const cycle = progress * Math.PI * 6;
  const isWalking = actor.action === 'walking';
  const isSpeaking = actor.action === 'speaking' || actor.archetype === 'narrator' || actor.archetype === 'guide';
  const isPointing = actor.action === 'pointing';
  const isCelebrating = actor.action === 'celebrating';
  const isRowing = actor.action === 'rowing';

  const walkOffsetX = isWalking ? (progress - 0.5) * 90 * dir * scale : 0;
  const bobY = isWalking
    ? Math.abs(Math.sin(cycle)) * -10
    : isCelebrating
      ? Math.abs(Math.sin(cycle * 1.1)) * -14
      : Math.sin(progress * Math.PI * 4) * -3;

  const legStride = isWalking ? Math.sin(cycle) * 20 : 0;
  const leftArmAngle = isCelebrating
    ? -2.3 + Math.sin(cycle) * 0.25
    : isWalking
      ? Math.sin(cycle) * 0.45
      : isRowing
        ? -0.6 + Math.sin(cycle) * 0.45
        : Math.sin(progress * Math.PI * 4) * 0.12;
  const rightArmAngle = isPointing
    ? -1.25 + Math.sin(progress * Math.PI * 4) * 0.1
    : isCelebrating
      ? -2.3 - Math.sin(cycle) * 0.25
      : isSpeaking
        ? -0.75 + Math.sin(cycle * 1.2) * 0.28
        : isWalking
          ? -Math.sin(cycle) * 0.45
          : -0.35 + Math.sin(progress * Math.PI * 4) * 0.08;

  // Blink window every ~0.35 progress cycle
  const blinkPhase = (progress * 3.1 + actor.poseX) % 1;
  const isBlinking = blinkPhase > 0.92;
  const mouthOpen = isSpeaking ? Math.abs(Math.sin(progress * Math.PI * 14)) : 0.15;

  ctx.save();
  ctx.translate(x + walkOffsetX, groundY);
  ctx.scale(scale, scale);

  // Soft ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 4, 42, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, bobY);
  ctx.scale(dir, 1);

  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // --- LEGS ---
  const hipY = -72;
  const drawLeg = (hipX: number, stride: number) => {
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(hipX + stride * 0.5, hipY + 34);
    ctx.lineTo(hipX + stride, 0);
    ctx.stroke();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(hipX + stride * 0.5, hipY + 34);
    ctx.lineTo(hipX + stride, 0);
    ctx.stroke();

    // Shoe
    ctx.fillStyle = '#1E1B18';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(hipX + stride + 6, 0, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  drawLeg(-10, -legStride);
  drawLeg(10, legStride);

  // --- BACK ARM ---
  const shoulderY = -142;
  const drawArm = (sx: number, sy: number, angle: number, drawProp?: boolean) => {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(angle);

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(14, 38);
    ctx.stroke();

    ctx.strokeStyle = actor.outfitColor || accentColor;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(14, 38);
    ctx.stroke();

    // Hand
    ctx.fillStyle = actor.skinTone || '#F1C27D';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(16, 42, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Handheld Props
    if (drawProp && actor.prop && actor.prop !== 'none') {
      ctx.save();
      ctx.translate(18, 42);
      if (actor.prop === 'scroll') {
        ctx.fillStyle = '#FEF3C7';
        ctx.fillRect(-5, -24, 14, 36);
        ctx.strokeRect(-5, -24, 14, 36);
      } else if (actor.prop === 'book') {
        ctx.fillStyle = '#991B1B';
        ctx.fillRect(-10, -14, 24, 18);
        ctx.strokeRect(-10, -14, 24, 18);
      } else if (actor.prop === 'lantern') {
        ctx.strokeStyle = inkColor;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 14);
        ctx.stroke();
        ctx.fillStyle = '#FBBF24';
        ctx.fillRect(-8, 14, 16, 22);
        ctx.strokeRect(-8, 14, 16, 22);
      } else if (actor.prop === 'telescope') {
        ctx.fillStyle = '#D97706';
        ctx.fillRect(-4, -8, 34, 10);
        ctx.strokeRect(-4, -8, 34, 10);
      } else if (actor.prop === 'staff' || actor.prop === 'tools') {
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(0, -45);
        ctx.lineTo(0, 50);
        ctx.stroke();
        if (actor.prop === 'tools') {
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(-8, -48, 16, 8);
        }
      }
      ctx.restore();
    }

    ctx.restore();
  };

  drawArm(-16, shoulderY, leftArmAngle, false);

  // --- TORSO / OUTFIT ---
  ctx.fillStyle = actor.outfitColor || '#2563EB';
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-22, shoulderY - 4);
  ctx.lineTo(22, shoulderY - 4);
  ctx.lineTo(26, hipY + 8);
  ctx.lineTo(-26, hipY + 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tunic sash / cel-shadow stripe
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  ctx.beginPath();
  ctx.moveTo(6, shoulderY - 3);
  ctx.lineTo(22, shoulderY - 3);
  ctx.lineTo(25, hipY + 7);
  ctx.lineTo(10, hipY + 7);
  ctx.closePath();
  ctx.fill();

  // Belt
  ctx.fillStyle = '#78350F';
  ctx.fillRect(-24, hipY - 12, 48, 8);
  ctx.strokeRect(-24, hipY - 12, 48, 8);

  // Neck
  ctx.fillStyle = actor.skinTone || '#F1C27D';
  ctx.fillRect(-8, shoulderY - 18, 16, 16);
  ctx.strokeRect(-8, shoulderY - 18, 16, 16);

  // --- HEAD ---
  const headY = shoulderY - 46;
  ctx.fillStyle = actor.skinTone || '#F1C27D';
  ctx.beginPath();
  ctx.arc(0, headY, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Rosy cheek blush
  ctx.fillStyle = 'rgba(244, 114, 182, 0.34)';
  ctx.beginPath();
  ctx.ellipse(12, headY + 6, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes (with periodic blink)
  const eyeY = headY - 4;
  ctx.fillStyle = '#1E1A17';
  if (isBlinking) {
    ctx.beginPath();
    ctx.moveTo(2, eyeY);
    ctx.lineTo(10, eyeY);
    ctx.moveTo(16, eyeY);
    ctx.lineTo(24, eyeY);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(7, eyeY, 3.3, 0, Math.PI * 2);
    ctx.arc(20, eyeY, 3.3, 0, Math.PI * 2);
    ctx.fill();
    // Eye highlights
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(8, eyeY - 1, 1.1, 0, Math.PI * 2);
    ctx.arc(21, eyeY - 1, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Eyebrows
  ctx.strokeStyle = actor.hairColor || '#1E1A17';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(2, eyeY - 8);
  ctx.lineTo(11, eyeY - 9);
  ctx.moveTo(16, eyeY - 9);
  ctx.lineTo(24, eyeY - 8);
  ctx.stroke();

  // Animated Talking Mouth
  ctx.fillStyle = '#7F1D1D';
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  if (mouthOpen > 0.45) {
    ctx.ellipse(13, headY + 13, 6.5, 3 + mouthOpen * 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.arc(13, headY + 10, 6.5, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  // Hair & Headwear
  ctx.fillStyle = actor.hairColor || '#1E1A17';
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = 2.8;
  if (actor.headwear === 'turban') {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.ellipse(-2, headY - 22, 32, 16, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (actor.headwear === 'crown') {
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath();
    ctx.moveTo(-22, headY - 20);
    ctx.lineTo(-24, headY - 40);
    ctx.lineTo(-10, headY - 28);
    ctx.lineTo(0, headY - 44);
    ctx.lineTo(10, headY - 28);
    ctx.lineTo(22, headY - 40);
    ctx.lineTo(20, headY - 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (actor.headwear === 'hat') {
    ctx.fillStyle = '#78350F';
    ctx.beginPath();
    ctx.ellipse(0, headY - 22, 38, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-18, headY - 42, 36, 20);
    ctx.strokeRect(-18, headY - 42, 36, 20);
  } else if (actor.headwear === 'helmet') {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.beginPath();
    ctx.arc(0, headY - 2, 37, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Classic 2D drawn hair swoop
    ctx.beginPath();
    ctx.arc(-2, headY - 8, 30, Math.PI * 0.9, Math.PI * 2.05);
    ctx.quadraticCurveTo(8, headY - 24, -18, headY - 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (actor.headwear === 'long') {
      ctx.beginPath();
      ctx.ellipse(-26, headY + 4, 9, 24, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (actor.headwear === 'bun') {
      ctx.beginPath();
      ctx.arc(-26, headY - 22, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Front arm (draws prop if any)
  drawArm(14, shoulderY + 2, rightArmAngle, true);

  ctx.restore();

  // Optional speech cue comic bubble above speaking character
  if (actor.speechCue && progress > 0.12 && progress < 0.88) {
    ctx.save();
    ctx.font = `600 ${Math.round(14 * scale)}px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif`;
    const cueText = actor.speechCue.slice(0, 28);
    const bw = Math.max(84, ctx.measureText(cueText).width + 26);
    const bh = 32 * scale;
    const bx = Math.max(24, Math.min(x - bw / 2, ctx.canvas.width - bw - 24));
    const by = groundY - 245 * scale + bobY;

    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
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
  const p = Math.max(0, Math.min(1, progress));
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

  // 1. Hand-drawn 2D illustrated setting backdrop
  draw2dSettingBackdrop(ctx, width, height, p, charScene, palette);

  // 2. Subtle paper-grain vignette wash
  const vig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.35,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.78
  );
  vig.addColorStop(0, 'rgba(255, 255, 255, 0)');
  vig.addColorStop(1, 'rgba(15, 23, 42, 0.32)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // 3. Animated 2D Drawn Characters
  const groundY = height * (aspectRatio === '16:9' ? 0.84 : 0.78);
  const actorScale = aspectRatio === '16:9' ? 1.05 : 0.92;
  const actors = charScene.characters.slice(0, 2);

  actors.forEach((actor, idx) => {
    const px =
      typeof actor.poseX === 'number' && Number.isFinite(actor.poseX)
        ? Math.max(0.18, Math.min(0.82, actor.poseX))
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
    });
  });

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
  ctx.globalAlpha = 0.4;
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
