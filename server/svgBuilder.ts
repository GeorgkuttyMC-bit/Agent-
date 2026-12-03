import type {
  AnimatedVectorMotif,
  AnimationEffectType,
  ArtStyle,
  AspectRatio,
  LayoutVariant,
  MotifMotionType,
  SceneAnimationPlan,
  StoryboardScene,
} from '../src/types/pipeline.js';

const VALID_EFFECTS = new Set<AnimationEffectType>([
  'mist-drift',
  'rain-streaks',
  'ember-sparks',
  'fireflies',
  'starfield',
  'water-ripples',
  'sunbeams',
  'circuit-pulses',
]);

const VALID_MOTIF_MOTIONS = new Set<MotifMotionType>([
  'float',
  'sway',
  'orbit',
  'rise',
  'glide-x',
  'pulse',
]);

export function sanitizeAnimationPlan(
  raw: Partial<SceneAnimationPlan> | undefined,
  accent: string,
  sceneIndex = 0
): SceneAnimationPlan {
  const defaultEffects: AnimationEffectType[] = [
    'fireflies',
    'mist-drift',
    'sunbeams',
    'ember-sparks',
  ];
  const environmentEffect =
    raw?.environmentEffect && VALID_EFFECTS.has(raw.environmentEffect)
      ? raw.environmentEffect
      : defaultEffects[sceneIndex % defaultEffects.length];

  const motifs: AnimatedVectorMotif[] = [];
  const rawList = Array.isArray(raw?.animatedMotifs) ? raw.animatedMotifs.slice(0, 6) : [];
  for (const m of rawList) {
    if (!m || typeof m !== 'object') continue;
    const shape =
      m.shape === 'circle' || m.shape === 'ellipse' || m.shape === 'path' || m.shape === 'polygon'
        ? m.shape
        : 'circle';
    const motion = m.motion && VALID_MOTIF_MOTIONS.has(m.motion) ? m.motion : 'float';
    const fill =
      typeof m.fill === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(m.fill.trim())
        ? m.fill.trim()
        : accent;
    const stroke =
      typeof m.stroke === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(m.stroke.trim())
        ? m.stroke.trim()
        : undefined;
    const dOrPoints =
      typeof m.dOrPoints === 'string' && /^[0-9eE.,\s+\-MmLlHhVvCcSsQqTtAaZz]{1,600}$/.test(m.dOrPoints)
        ? m.dOrPoints
        : undefined;

    motifs.push({
      shape,
      dOrPoints,
      cx: typeof m.cx === 'number' && Number.isFinite(m.cx) ? Math.max(0, Math.min(1280, m.cx)) : 640,
      cy: typeof m.cy === 'number' && Number.isFinite(m.cy) ? Math.max(0, Math.min(720, m.cy)) : 320,
      r: typeof m.r === 'number' && Number.isFinite(m.r) ? Math.max(4, Math.min(260, m.r)) : 40,
      rx: typeof m.rx === 'number' && Number.isFinite(m.rx) ? Math.max(6, Math.min(360, m.rx)) : 90,
      ry: typeof m.ry === 'number' && Number.isFinite(m.ry) ? Math.max(6, Math.min(260, m.ry)) : 40,
      fill,
      stroke,
      opacity: typeof m.opacity === 'number' && Number.isFinite(m.opacity) ? Math.max(0.08, Math.min(0.85, m.opacity)) : 0.35,
      motion,
      speed: typeof m.speed === 'number' && Number.isFinite(m.speed) ? Math.max(0.3, Math.min(2.5, m.speed)) : 1,
      amplitude: typeof m.amplitude === 'number' && Number.isFinite(m.amplitude) ? Math.max(6, Math.min(140, m.amplitude)) : 32,
    });
  }

  return { environmentEffect, animatedMotifs: motifs };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, last.length - 1)}…` : last;
  }
  return lines;
}

function sanitizeHexColor(color: string, fallback: string): string {
  const trimmed = (color || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

const SAFE_SVG_TAGS = new Set([
  'path',
  'circle',
  'ellipse',
  'rect',
  'polygon',
  'polyline',
  'line',
]);

const SAFE_ATTR_NAMES = new Set([
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'width',
  'height',
  'points',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'transform',
]);

function isSafeAttrValue(attr: string, val: string): boolean {
  const v = val.trim();
  if (!v || v.length > 1400) return false;
  if (/url\s*\(|javascript:|data:|expression\s*\(|<|>/i.test(v)) return false;

  if (attr === 'd') {
    return /^[0-9eE.,\s+\-MmLlHhVvCcSsQqTtAaZz]+$/.test(v);
  }
  if (attr === 'points') {
    return /^[0-9.,\s+\-]+$/.test(v);
  }
  if (attr === 'fill' || attr === 'stroke') {
    return (
      v === 'none' ||
      v === 'currentColor' ||
      /^#[0-9a-fA-F]{3,8}$/.test(v) ||
      /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*[0-9.]+)?\s*\)$/i.test(v)
    );
  }
  if (attr === 'transform') {
    return /^(?:(?:translate|scale|rotate)\(\s*[0-9eE.,\s+\-]+\)\s*)+$/.test(v);
  }
  if (attr === 'stroke-linecap' || attr === 'stroke-linejoin') {
    return /^(round|butt|square|miter|bevel)$/.test(v);
  }
  return /^[0-9eE.,\s+\-%]+$/.test(v);
}

/**
 * Strictly parses and rebuilds AI-generated SVG shape fragments into validated
 * self-closing primitives so no unsafe tags/attributes can ever enter the SVG.
 */
export function sanitizeArtisticSvgElements(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.slice(0, 12000);
  const tagRegex = /<\s*(path|circle|ellipse|rect|polygon|polyline|line)\b([^>]*?)\/?\s*>/gi;
  const attrRegex = /([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

  const safeElements: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(cleaned)) !== null && safeElements.length < 36) {
    const tag = match[1].toLowerCase();
    if (!SAFE_SVG_TAGS.has(tag)) continue;
    const rawAttrs = match[2] || '';
    const attrsOut: string[] = [];
    let attrMatch: RegExpExecArray | null;
    attrRegex.lastIndex = 0;
    while ((attrMatch = attrRegex.exec(rawAttrs)) !== null) {
      const name = attrMatch[1].toLowerCase();
      const val = attrMatch[2] ?? attrMatch[3] ?? '';
      if (SAFE_ATTR_NAMES.has(name) && isSafeAttrValue(name, val)) {
        attrsOut.push(`${name}="${val.trim()}"`);
      }
    }
    if (attrsOut.length > 0) {
      safeElements.push(`<${tag} ${attrsOut.join(' ')} />`);
    }
  }
  return safeElements.join('\n');
}

function buildFallbackArtisticBackdrop(
  width: number,
  height: number,
  accent: string,
  bgSecondary: string,
  sceneNumber: number
): string {
  const sunX = Math.round(width * (sceneNumber % 2 === 0 ? 0.72 : 0.3));
  const sunY = Math.round(height * 0.34);
  const h1 = Math.round(height * 0.62);
  const h2 = Math.round(height * 0.74);

  return `
    <circle cx="${sunX}" cy="${sunY}" r="${Math.round(Math.min(width, height) * 0.22)}" fill="${accent}" fill-opacity="0.16" />
    <circle cx="${sunX}" cy="${sunY}" r="${Math.round(Math.min(width, height) * 0.11)}" fill="${accent}" fill-opacity="0.28" />
    <path d="M 0 ${h1} Q ${Math.round(width * 0.25)} ${h1 - 75}, ${Math.round(width * 0.54)} ${h1 - 18} T ${width} ${h1 - 45} L ${width} ${height} L 0 ${height} Z" fill="${bgSecondary}" fill-opacity="0.72" />
    <path d="M 0 ${h2} Q ${Math.round(width * 0.35)} ${h2 - 55}, ${Math.round(width * 0.68)} ${h2 + 12} T ${width} ${h2 - 30} L ${width} ${height} L 0 ${height} Z" fill="#07090E" fill-opacity="0.78" />
    <path d="M ${Math.round(width * 0.08)} ${Math.round(height * 0.42)} Q ${Math.round(width * 0.48)} ${Math.round(height * 0.26)}, ${Math.round(width * 0.92)} ${Math.round(height * 0.46)}" fill="none" stroke="${accent}" stroke-opacity="0.32" stroke-width="2" stroke-dasharray="6 10" />
  `;
}

function buildPainterlyStyleOverlay(
  width: number,
  height: number,
  artStyle: ArtStyle,
  bgPrimary: string,
  bgSecondary: string,
  accent: string
): string {
  const w = width;
  const h = height;

  if (artStyle === 'watercolor-wash') {
    return `
      <ellipse cx="${Math.round(w * 0.18)}" cy="${Math.round(h * 0.24)}" rx="${Math.round(w * 0.34)}" ry="${Math.round(h * 0.32)}" fill="${accent}" fill-opacity="0.14" />
      <ellipse cx="${Math.round(w * 0.84)}" cy="${Math.round(h * 0.68)}" rx="${Math.round(w * 0.32)}" ry="${Math.round(h * 0.36)}" fill="${bgSecondary}" fill-opacity="0.24" />
      <path d="M -40 ${Math.round(h * 0.12)} Q ${Math.round(w * 0.35)} -20, ${Math.round(w * 0.65)} ${Math.round(h * 0.09)} T ${w + 40} ${Math.round(h * 0.04)}" fill="none" stroke="${accent}" stroke-opacity="0.22" stroke-width="18" stroke-linecap="round" />
    `;
  }

  if (artStyle === 'oil-painting') {
    return `
      <rect width="${w}" height="${h}" fill="${bgSecondary}" fill-opacity="0.22" />
      <path d="M -30 ${Math.round(h * 0.82)} C ${Math.round(w * 0.25)} ${Math.round(h * 0.65)}, ${Math.round(w * 0.6)} ${Math.round(h * 0.9)}, ${w + 30} ${Math.round(h * 0.68)}" fill="none" stroke="${accent}" stroke-opacity="0.18" stroke-width="28" stroke-linecap="round" />
      <path d="M ${Math.round(w * 0.65)} -20 Q ${Math.round(w * 0.88)} ${Math.round(h * 0.18)}, ${w + 20} ${Math.round(h * 0.35)}" fill="none" stroke="${accent}" stroke-opacity="0.2" stroke-width="16" stroke-linecap="round" />
    `;
  }

  if (artStyle === 'mythic-glow') {
    return `
      <rect width="${w}" height="${h}" fill="${bgPrimary}" fill-opacity="0.28" />
      <circle cx="${Math.round(w * 0.5)}" cy="${Math.round(h * 0.36)}" r="${Math.round(Math.min(w, h) * 0.34)}" fill="${accent}" fill-opacity="0.13" />
      <circle cx="${Math.round(w * 0.5)}" cy="${Math.round(h * 0.36)}" r="${Math.round(Math.min(w, h) * 0.2)}" fill="none" stroke="${accent}" stroke-opacity="0.28" stroke-width="1.5" stroke-dasharray="4 9" />
    `;
  }

  if (artStyle === 'editorial-duo' || artStyle === 'noir-etching') {
    return `
      <rect width="${w}" height="${h}" fill="${bgPrimary}" fill-opacity="${artStyle === 'noir-etching' ? '0.42' : '0.32'}" />
      <rect width="${w}" height="${h}" fill="${accent}" fill-opacity="${artStyle === 'noir-etching' ? '0.07' : '0.14'}" />
    `;
  }

  // cinematic-film default
  return `
    <rect width="${w}" height="${h}" fill="${bgPrimary}" fill-opacity="0.18" />
  `;
}

export interface KeyframeSvgParams {
  scene: StoryboardScene;
  projectTitle: string;
  aspectRatio: AspectRatio;
  colorPalette: [string, string, string];
  layoutVariant: LayoutVariant;
  artStyle?: ArtStyle;
  stockImageDataUrl?: string;
  stockCredit?: string;
  artisticSvgElements?: string;
}

export function buildSceneKeyframeSvg(params: KeyframeSvgParams): string {
  const {
    scene,
    projectTitle,
    aspectRatio,
    colorPalette,
    artStyle = 'cinematic-film',
    stockImageDataUrl,
    stockCredit,
    artisticSvgElements,
  } = params;

  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;

  const bgPrimary = sanitizeHexColor(colorPalette[0], '#0D111A');
  const bgSecondary = sanitizeHexColor(colorPalette[1], '#172033');
  const accent = sanitizeHexColor(colorPalette[2], '#F59E0B');

  const safeProject = escapeXml(projectTitle.slice(0, 44));
  const safeTitleLines = wrapLines(scene.title, aspectRatio === '16:9' ? 30 : 21, 2);
  const safeStatLabel = escapeXml((scene.keyStatLabel || '').slice(0, 30));
  const safeStatValue = escapeXml((scene.keyStatValue || '').slice(0, 22));
  const sceneNumStr = String(scene.sceneNumber).padStart(2, '0');
  const styleLabel = artStyle.replace('-', ' ').toUpperCase();
  const topLeftTag = escapeXml(`${sceneNumStr} · ${styleLabel}`);
  const creditText = escapeXml(stockCredit ? `${stockCredit} · ${safeProject}` : safeProject);

  const sanitizedAiArt = sanitizeArtisticSvgElements(artisticSvgElements);
  const scaleX = (width / 1280).toFixed(4);
  const scaleY = (height / 720).toFixed(4);

  const hasPhoto = Boolean(stockImageDataUrl && stockImageDataUrl.startsWith('data:image/'));
  const photoOpacity =
    artStyle === 'noir-etching' ? '0.78' : artStyle === 'editorial-duo' ? '0.84' : '0.92';

  const photoLayer = hasPhoto
    ? `<image href="${stockImageDataUrl}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" opacity="${photoOpacity}" />`
    : buildFallbackArtisticBackdrop(width, height, accent, bgSecondary, scene.sceneNumber);

  const aiVectorLayer = sanitizedAiArt
    ? `<g transform="scale(${scaleX}, ${scaleY})" opacity="${hasPhoto ? '0.45' : '0.9'}">${sanitizedAiArt}</g>`
    : '';

  const styleWashLayer = buildPainterlyStyleOverlay(
    width,
    height,
    artStyle,
    bgPrimary,
    bgSecondary,
    accent
  );

  // Clean lower-third typography
  const titleFontSize = aspectRatio === '16:9' ? 44 : 38;
  const titleBottomAnchor = height - 66;
  const titleStartY = titleBottomAnchor - (safeTitleLines.length - 1) * (titleFontSize + 10);
  const titleElements = safeTitleLines
    .map(
      (line, idx) =>
        `<text x="64" y="${titleStartY + idx * (titleFontSize + 10)}" fill="#F8FAFC" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="${titleFontSize}" font-weight="700">${escapeXml(line)}</text>`
    )
    .join('');

  const statMarkup =
    safeStatValue && safeStatLabel
      ? aspectRatio === '16:9'
        ? `
          <text x="${width - 64}" y="${height - 86}" text-anchor="end" fill="${accent}" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="30" font-weight="700">${safeStatValue}</text>
          <text x="${width - 64}" y="${height - 58}" text-anchor="end" fill="#CBD5E1" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="13" letter-spacing="1.4">${safeStatLabel.toUpperCase()}</text>
        `
        : `
          <text x="64" y="${titleStartY - 38}" fill="${accent}" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="24" font-weight="700">${safeStatValue} · ${safeStatLabel}</text>
        `
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="baseBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bgPrimary}" />
      <stop offset="100%" stop-color="${bgSecondary}" />
    </linearGradient>
    <radialGradient id="artGlow" cx="50%" cy="38%" r="68%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.22" />
      <stop offset="100%" stop-color="${bgPrimary}" stop-opacity="0.58" />
    </radialGradient>
    <linearGradient id="lowerScrim" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${bgPrimary}" stop-opacity="0" />
      <stop offset="48%" stop-color="${bgPrimary}" stop-opacity="0.38" />
      <stop offset="100%" stop-color="#07090E" stop-opacity="0.9" />
    </linearGradient>
    <linearGradient id="topScrim" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#07090E" stop-opacity="0.65" />
      <stop offset="100%" stop-color="#07090E" stop-opacity="0" />
    </linearGradient>
  </defs>

  <rect width="${width}" height="${height}" fill="url(#baseBg)" />
  ${photoLayer}
  ${styleWashLayer}
  <rect width="${width}" height="${height}" fill="url(#artGlow)" />
  ${aiVectorLayer}

  <!-- Top and bottom cinematic scrims keeping middle artwork unobstructed -->
  <rect x="0" y="0" width="${width}" height="120" fill="url(#topScrim)" />
  <rect x="0" y="${Math.round(height * 0.56)}" width="${width}" height="${Math.round(height * 0.44)}" fill="url(#lowerScrim)" />

  <!-- Subtle museum-frame hairlines -->
  <rect x="28" y="28" width="${width - 56}" height="${height - 56}" rx="12" fill="none" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="1" />

  <text x="64" y="68" fill="${accent}" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="2.4">${topLeftTag}</text>
  <text x="${width - 64}" y="68" text-anchor="end" fill="#E2E8F0" fill-opacity="0.72" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="13">${creditText}</text>

  <rect x="64" y="${titleStartY - 26}" width="56" height="3" rx="1.5" fill="${accent}" />
  ${titleElements}
  ${statMarkup}
</svg>`;
}
