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
  characterScene?: import('../src/types/pipeline.js').CharacterScenePlan;
  animPhase?: number;
}

export function sanitizeCharacterScene(
  raw: Partial<import('../src/types/pipeline.js').CharacterScenePlan> | undefined,
  accent: string,
  sceneIndex = 0
): import('../src/types/pipeline.js').CharacterScenePlan {
  const validStyles = new Set(['storybook-ink', 'watercolor-2d', 'cel-cartoon', 'chalk-sketch']);
  const validSettings = new Set(['harbor', 'forest', 'palace', 'workshop', 'cosmos', 'classroom', 'city', 'temple']);
  const validTimes = new Set(['dawn', 'day', 'golden-hour', 'night']);
  const validArchetypes = new Set(['narrator', 'explorer', 'scholar', 'artisan', 'monarch', 'scientist', 'astronaut', 'guide']);
  const validActions = new Set(['speaking', 'walking', 'pointing', 'thinking', 'celebrating', 'rowing', 'observing']);
  const validHeadwear = new Set(['short', 'long', 'turban', 'crown', 'helmet', 'hat', 'bun']);
  const validProps = new Set(['none', 'scroll', 'lantern', 'book', 'telescope', 'staff', 'tools', 'ship-wheel']);

  const defaultSettings = ['harbor', 'palace', 'forest', 'workshop'] as const;
  const defaultTimes = ['golden-hour', 'day', 'dawn', 'night'] as const;
  const defaultOutfits = ['#2563EB', '#D97706', '#059669', '#DC2626', '#7C3AED'];

  const drawingStyle = (raw?.drawingStyle && validStyles.has(raw.drawingStyle)
    ? raw.drawingStyle
    : 'storybook-ink') as import('../src/types/pipeline.js').DrawingStyle;
  const setting = (raw?.setting && validSettings.has(raw.setting)
    ? raw.setting
    : defaultSettings[sceneIndex % defaultSettings.length]) as import('../src/types/pipeline.js').CharacterSetting;
  const timeOfDay = (raw?.timeOfDay && validTimes.has(raw.timeOfDay)
    ? raw.timeOfDay
    : defaultTimes[sceneIndex % defaultTimes.length]) as import('../src/types/pipeline.js').CharacterScenePlan['timeOfDay'];

  const rawChars = Array.isArray(raw?.characters) ? raw.characters.slice(0, 2) : [];
  const characters: import('../src/types/pipeline.js').CharacterActorSpec[] = rawChars.map((c, idx) => ({
    name: typeof c?.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 32) : `Character ${idx + 1}`,
    archetype: (c?.archetype && validArchetypes.has(c.archetype)
      ? c.archetype
      : idx === 0
        ? 'narrator'
        : 'explorer') as import('../src/types/pipeline.js').CharacterArchetype,
    action: (c?.action && validActions.has(c.action)
      ? c.action
      : idx === 0
        ? 'speaking'
        : 'pointing') as import('../src/types/pipeline.js').CharacterAction,
    facing: c?.facing === 'left' ? 'left' : idx === 1 ? 'left' : 'right',
    poseX:
      typeof c?.poseX === 'number' && Number.isFinite(c.poseX)
        ? Math.max(0.2, Math.min(0.8, c.poseX))
        : rawChars.length === 1
          ? 0.36
          : idx === 0
            ? 0.32
            : 0.68,
    skinTone: sanitizeHexColor(c?.skinTone || '', idx % 2 === 0 ? '#E0AC69' : '#C68642'),
    outfitColor: sanitizeHexColor(c?.outfitColor || '', idx === 0 ? accent : defaultOutfits[(sceneIndex + idx) % defaultOutfits.length]),
    hairColor: sanitizeHexColor(c?.hairColor || '', '#1E1B18'),
    headwear: (c?.headwear && validHeadwear.has(c.headwear)
      ? c.headwear
      : 'short') as import('../src/types/pipeline.js').CharacterHeadwear,
    prop: (c?.prop && validProps.has(c.prop)
      ? c.prop
      : idx === 0
        ? 'scroll'
        : 'none') as import('../src/types/pipeline.js').CharacterProp,
    speechCue: typeof c?.speechCue === 'string' && c.speechCue.trim() ? c.speechCue.trim().slice(0, 30) : undefined,
  }));

  if (characters.length === 0) {
    characters.push({
      name: 'Storyteller',
      archetype: 'narrator',
      action: 'speaking',
      facing: 'right',
      poseX: 0.36,
      skinTone: '#E0AC69',
      outfitColor: sanitizeHexColor(accent, '#2563EB'),
      hairColor: '#1E1B18',
      headwear: 'short',
      prop: 'scroll',
    });
  }

  return { drawingStyle, setting, timeOfDay, characters };
}

function renderCharacterSvgActor(
  actor: import('../src/types/pipeline.js').CharacterActorSpec,
  x: number,
  groundY: number,
  scale: number,
  animPhase: number,
  inkColor: string,
  accent: string
): string {
  const dir = actor.facing === 'left' ? -1 : 1;
  const cycle = animPhase * Math.PI * 4;
  const isWalking = actor.action === 'walking';
  const isSpeaking = actor.action === 'speaking' || actor.archetype === 'narrator' || actor.archetype === 'guide';
  const isPointing = actor.action === 'pointing';
  const isCelebrating = actor.action === 'celebrating';

  const walkDx = isWalking ? Math.sin(animPhase * Math.PI * 2) * 28 * dir * scale : 0;
  const bobY = isWalking
    ? Math.abs(Math.sin(cycle)) * -8
    : Math.sin(animPhase * Math.PI * 2) * -4;
  const legStride = isWalking ? Math.sin(cycle) * 16 : 0;
  const armRightDeg = isPointing
    ? -68 + Math.sin(cycle) * 6
    : isCelebrating
      ? -132 + Math.sin(cycle) * 12
      : isSpeaking
        ? -42 + Math.sin(cycle) * 14
        : -18;
  const armLeftDeg = isCelebrating
    ? -132 - Math.sin(cycle) * 12
    : isWalking
      ? Math.sin(cycle) * 24
      : 10;

  const isBlinking = animPhase > 0.85;
  const mouthOpen = isSpeaking && Math.sin(animPhase * Math.PI * 8) > 0;
  const outfit = sanitizeHexColor(actor.outfitColor, accent);
  const skin = sanitizeHexColor(actor.skinTone, '#E0AC69');
  const hair = sanitizeHexColor(actor.hairColor, '#1E1B18');

  let propSvg = '';
  if (actor.prop === 'scroll') {
    propSvg = `<rect x="12" y="18" width="12" height="32" rx="2" fill="#FEF3C7" stroke="${inkColor}" stroke-width="2.4" />`;
  } else if (actor.prop === 'book') {
    propSvg = `<rect x="6" y="24" width="22" height="16" rx="2" fill="#991B1B" stroke="${inkColor}" stroke-width="2.4" />`;
  } else if (actor.prop === 'lantern') {
    propSvg = `<line x1="15" y1="36" x2="15" y2="48" stroke="${inkColor}" stroke-width="2.4" /><rect x="8" y="48" width="14" height="18" rx="2" fill="#FBBF24" stroke="${inkColor}" stroke-width="2.4" />`;
  } else if (actor.prop === 'telescope') {
    propSvg = `<rect x="10" y="30" width="32" height="9" rx="2" fill="#D97706" stroke="${inkColor}" stroke-width="2.4" />`;
  } else if (actor.prop === 'staff' || actor.prop === 'tools') {
    propSvg = `<line x1="16" y1="-8" x2="16" y2="78" stroke="#78350F" stroke-width="4.5" stroke-linecap="round" />`;
  }

  let headwearSvg = '';
  if (actor.headwear === 'turban') {
    headwearSvg = `<ellipse cx="-2" cy="-210" rx="31" ry="15" fill="${accent}" stroke="${inkColor}" stroke-width="2.8" />`;
  } else if (actor.headwear === 'crown') {
    headwearSvg = `<polygon points="-21,-208 -23,-228 -9,-216 0,-232 9,-216 22,-228 19,-208" fill="#FBBF24" stroke="${inkColor}" stroke-width="2.6" />`;
  } else if (actor.headwear === 'hat') {
    headwearSvg = `<ellipse cx="0" cy="-210" rx="36" ry="7" fill="#78350F" stroke="${inkColor}" stroke-width="2.6" /><rect x="-17" y="-230" width="34" height="20" fill="#78350F" stroke="${inkColor}" stroke-width="2.6" />`;
  } else if (actor.headwear === 'helmet') {
    headwearSvg = `<circle cx="0" cy="-190" r="36" fill="#E2E8F0" fill-opacity="0.4" stroke="${inkColor}" stroke-width="2.8" />`;
  } else {
    headwearSvg = `<path d="M -30 -192 A 30 30 0 0 1 28 -196 Q 6 -210 -18 -198 Z" fill="${hair}" stroke="${inkColor}" stroke-width="2.6" />`;
    if (actor.headwear === 'long') {
      headwearSvg += `<ellipse cx="-25" cy="-184" rx="8" ry="22" fill="${hair}" stroke="${inkColor}" stroke-width="2.4" />`;
    } else if (actor.headwear === 'bun') {
      headwearSvg += `<circle cx="-26" cy="-210" r="10" fill="${hair}" stroke="${inkColor}" stroke-width="2.4" />`;
    }
  }

  const eyeMarkup = isBlinking
    ? `<line x1="2" y1="-192" x2="10" y2="-192" stroke="${inkColor}" stroke-width="2.8" stroke-linecap="round" /><line x1="16" y1="-192" x2="24" y2="-192" stroke="${inkColor}" stroke-width="2.8" stroke-linecap="round" />`
    : `<circle cx="7" cy="-192" r="3.2" fill="#1E1A17" /><circle cx="20" cy="-192" r="3.2" fill="#1E1A17" /><circle cx="8" cy="-193" r="1" fill="#FFFFFF" /><circle cx="21" cy="-193" r="1" fill="#FFFFFF" />`;

  const mouthMarkup = mouthOpen
    ? `<ellipse cx="13" cy="-176" rx="6" ry="5.5" fill="#7F1D1D" stroke="${inkColor}" stroke-width="2.2" />`
    : `<path d="M 7 -177 Q 13 -172 19 -177" fill="none" stroke="${inkColor}" stroke-width="2.4" stroke-linecap="round" />`;

  const bubbleSvg = actor.speechCue
    ? `<g transform="translate(${(x + walkDx).toFixed(1)}, ${(groundY - 245 * scale + bobY).toFixed(1)})">
        <rect x="-78" y="-16" width="156" height="30" rx="14" fill="#FFFDF7" stroke="${inkColor}" stroke-width="2.4" />
        <text x="0" y="4" text-anchor="middle" fill="#1E1A17" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="13" font-weight="700">${escapeXml(actor.speechCue.slice(0, 24))}</text>
      </g>`
    : '';

  return `
    <g transform="translate(${(x + walkDx).toFixed(1)}, ${groundY.toFixed(1)}) scale(${(scale * dir).toFixed(3)}, ${scale.toFixed(3)})">
      <ellipse cx="0" cy="4" rx="40" ry="10" fill="#000000" fill-opacity="0.22" />
      <g transform="translate(0, ${bobY.toFixed(1)})">
        <line x1="-10" y1="-72" x2="${(-10 - legStride).toFixed(1)}" y2="0" stroke="${inkColor}" stroke-width="11" stroke-linecap="round" />
        <line x1="-10" y1="-72" x2="${(-10 - legStride).toFixed(1)}" y2="0" stroke="#334155" stroke-width="6" stroke-linecap="round" />
        <ellipse cx="${(-4 - legStride).toFixed(1)}" cy="0" rx="11" ry="5.5" fill="#1E1B18" stroke="${inkColor}" stroke-width="2.4" />

        <line x1="10" y1="-72" x2="${(10 + legStride).toFixed(1)}" y2="0" stroke="${inkColor}" stroke-width="11" stroke-linecap="round" />
        <line x1="10" y1="-72" x2="${(10 + legStride).toFixed(1)}" y2="0" stroke="#334155" stroke-width="6" stroke-linecap="round" />
        <ellipse cx="${(16 + legStride).toFixed(1)}" cy="0" rx="11" ry="5.5" fill="#1E1B18" stroke="${inkColor}" stroke-width="2.4" />

        <g transform="translate(-16, -142) rotate(${armLeftDeg.toFixed(1)})">
          <line x1="0" y1="0" x2="12" y2="36" stroke="${inkColor}" stroke-width="10" stroke-linecap="round" />
          <line x1="0" y1="0" x2="12" y2="36" stroke="${outfit}" stroke-width="5.5" stroke-linecap="round" />
          <circle cx="14" cy="40" r="7" fill="${skin}" stroke="${inkColor}" stroke-width="2.4" />
        </g>

        <polygon points="-22,-146 22,-146 26,-64 -26,-64" fill="${outfit}" stroke="${inkColor}" stroke-width="3" stroke-linejoin="round" />
        <rect x="-24" y="-82" width="48" height="8" fill="#78350F" stroke="${inkColor}" stroke-width="2.4" />
        <rect x="-8" y="-160" width="16" height="16" fill="${skin}" stroke="${inkColor}" stroke-width="2.4" />

        <circle cx="0" cy="-188" r="29" fill="${skin}" stroke="${inkColor}" stroke-width="3" />
        <ellipse cx="12" cy="-182" rx="6" ry="3.5" fill="#F472B6" fill-opacity="0.34" />
        ${eyeMarkup}
        ${mouthMarkup}
        ${headwearSvg}

        <g transform="translate(14, -140) rotate(${armRightDeg.toFixed(1)})">
          <line x1="0" y1="0" x2="12" y2="36" stroke="${inkColor}" stroke-width="10" stroke-linecap="round" />
          <line x1="0" y1="0" x2="12" y2="36" stroke="${outfit}" stroke-width="5.5" stroke-linecap="round" />
          <circle cx="14" cy="40" r="7" fill="${skin}" stroke="${inkColor}" stroke-width="2.4" />
          ${propSvg}
        </g>
      </g>
    </g>
    ${bubbleSvg}
  `;
}

export function buildCharacter2dSceneSvg(params: KeyframeSvgParams): string {
  const {
    scene,
    aspectRatio,
    colorPalette,
    characterScene,
    animPhase = 0.25,
  } = params;

  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const plan = sanitizeCharacterScene(characterScene, colorPalette[2] || '#F59E0B', scene.sceneNumber);

  const isChalk = plan.drawingStyle === 'chalk-sketch';
  const isNight = plan.timeOfDay === 'night';
  const isGolden = plan.timeOfDay === 'golden-hour' || plan.timeOfDay === 'dawn';

  const skyTop = isChalk ? '#18212D' : isNight ? '#0D1326' : isGolden ? '#FDE68A' : '#DBEAFE';
  const skyBottom = isChalk ? '#253142' : isNight ? '#1E293B' : isGolden ? '#FDBA74' : '#FEF3C7';
  const ink = isChalk ? '#E2E8F0' : '#1E1A17';
  const accent = sanitizeHexColor(colorPalette[2], '#F59E0B');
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

  const horizonY = Math.round(height * 0.66);
  const orbX = Math.round(width * (0.76 - animPhase * 0.04));
  const orbY = Math.round(height * 0.22);
  const cloudShift = Math.round(animPhase * 45);
  const groundY = height * (aspectRatio === '16:9' ? 0.84 : 0.78);
  const actorScale = aspectRatio === '16:9' ? 1.05 : 0.92;

  const actorsMarkup = plan.characters
    .slice(0, 2)
    .map((actor, idx) => {
      const x = width * (actor.poseX || (idx === 0 ? 0.34 : 0.66));
      return renderCharacterSvgActor(actor, x, groundY, actorScale, animPhase, ink, accent);
    })
    .join('\n');

  const safeBadge = escapeXml(`SCENE ${String(scene.sceneNumber).padStart(2, '0')} · ${scene.title.slice(0, 40)}`);
  const safeStatVal = escapeXml((scene.keyStatValue || '').slice(0, 18));
  const safeStatLbl = escapeXml((scene.keyStatLabel || '').slice(0, 24).toUpperCase());

  const landmarkSvg =
    plan.setting === 'harbor'
      ? `<g transform="translate(${Math.round(width * 0.72 - animPhase * 32)}, ${horizonY - 8 + Math.round(Math.sin(animPhase * Math.PI * 2) * 4)})">
           <polygon points="-54,0 54,0 36,24 -36,24" fill="#92400E" stroke="${ink}" stroke-width="2.8" />
           <polygon points="0,-84 46,-8 0,-8" fill="#FEF3C7" stroke="${ink}" stroke-width="2.8" />
         </g>`
      : plan.setting === 'palace' || plan.setting === 'temple' || plan.setting === 'city'
        ? `<g transform="translate(${Math.round(width * 0.66)}, ${horizonY - 26})">
             <rect x="0" y="-95" width="${Math.round(width * 0.24)}" height="110" fill="${isChalk ? '#334155' : '#E2D4B7'}" stroke="${ink}" stroke-width="2.8" />
             <polygon points="-14,-95 ${Math.round(width * 0.12)},-145 ${Math.round(width * 0.24) + 14},-95" fill="${accent}" stroke="${ink}" stroke-width="2.8" />
           </g>`
        : '';

  const statCardSvg =
    safeStatVal && safeStatLbl && aspectRatio === '16:9'
      ? `<rect x="${width - 270}" y="22" width="246" height="52" rx="8" fill="#FFFBEB" fill-opacity="0.92" stroke="${ink}" stroke-width="2.4" />
         <text x="${width - 254}" y="44" fill="${accent}" font-family="Liberation Sans, sans-serif" font-size="19" font-weight="800">${safeStatVal}</text>
         <text x="${width - 254}" y="62" fill="#475569" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="11" font-weight="700">${safeStatLbl}</text>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="skyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${skyTop}" />
      <stop offset="100%" stop-color="${skyBottom}" />
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#skyGrad)" />
  <circle cx="${orbX}" cy="${orbY}" r="${Math.round(Math.min(width, height) * 0.085)}" fill="${isNight ? '#FEF9C3' : accent}" fill-opacity="${isChalk ? '0.45' : '0.85'}" stroke="${ink}" stroke-width="3" />
  <g transform="translate(${cloudShift}, 0)" opacity="${isNight ? '0.2' : '0.88'}">
    <circle cx="${Math.round(width * 0.22)}" cy="${Math.round(height * 0.17)}" r="24" fill="#FFFFFF" stroke="${ink}" stroke-width="2.2" />
    <circle cx="${Math.round(width * 0.22) + 26}" cy="${Math.round(height * 0.17) - 6}" r="28" fill="#FFFFFF" stroke="${ink}" stroke-width="2.2" />
    <circle cx="${Math.round(width * 0.22) + 52}" cy="${Math.round(height * 0.17)}" r="22" fill="#FFFFFF" stroke="${ink}" stroke-width="2.2" />
  </g>
  <path d="M 0 ${horizonY} Q ${Math.round(width * 0.25)} ${horizonY - 82} ${Math.round(width * 0.52)} ${horizonY - 22} Q ${Math.round(width * 0.78)} ${horizonY + 26} ${width} ${horizonY - 60} L ${width} ${height} L 0 ${height} Z" fill="${hillBack}" stroke="${ink}" stroke-width="3" />
  ${landmarkSvg}
  <path d="M 0 ${Math.round(height * 0.72)} Q ${Math.round(width * 0.5)} ${Math.round(height * 0.69)} ${width} ${Math.round(height * 0.73)} L ${width} ${height} L 0 ${height} Z" fill="${groundFill}" stroke="${ink}" stroke-width="3" />
  ${actorsMarkup}
  <rect x="24" y="22" width="${Math.min(width - 310, Math.max(220, safeBadge.length * 9 + 40))}" height="34" rx="8" fill="#FFFBEB" fill-opacity="0.92" stroke="${ink}" stroke-width="2.4" />
  <text x="40" y="44" fill="#1E1A17" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="14" font-weight="700">${safeBadge}</text>
  ${statCardSvg}
  <rect x="10" y="10" width="${width - 20}" height="${height - 20}" fill="none" stroke="${ink}" stroke-opacity="0.38" stroke-width="3" />
</svg>`;
}

export function buildCinematicPosterSvg(params: {
  projectTitle: string;
  thesis: string;
  visualTone: string;
  sceneCount: number;
  languageLabel: string;
  aspectRatio: AspectRatio;
  colorPalette: [string, string, string];
}): string {
  const {
    projectTitle,
    thesis,
    visualTone,
    sceneCount,
    languageLabel,
    aspectRatio,
    colorPalette,
  } = params;

  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const bgDeep = sanitizeHexColor(colorPalette[0], '#090C14');
  const bgMid = sanitizeHexColor(colorPalette[1], '#161D2E');
  const accent = sanitizeHexColor(colorPalette[2], '#F59E0B');

  const barH = aspectRatio === '16:9' ? Math.round(height * 0.065) : Math.round(height * 0.055);
  const padX = aspectRatio === '16:9' ? 42 : 28;
  const padY = barH + 18;
  const titleFontSize = aspectRatio === '16:9' ? 54 : 40;
  const titleLines = wrapLines(projectTitle || 'SceneFlow Production', aspectRatio === '16:9' ? 28 : 19, 3);
  const lineH = Math.round(titleFontSize * 1.18);
  const titleStartY = Math.round(height * 0.44 - (titleLines.length * lineH) / 2 + lineH * 0.4);
  const divY = Math.round(titleStartY + (titleLines.length - 0.5) * lineH + 26);

  const titleSvg = titleLines
    .map(
      (line, i) =>
        `<text x="${width / 2}" y="${titleStartY + i * lineH}" text-anchor="middle" fill="#F8FAFC" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="${titleFontSize}" font-weight="800">${escapeXml(line)}</text>`
    )
    .join('\n');

  const thesisLines = wrapLines(thesis || '', aspectRatio === '16:9' ? 66 : 42, 2);
  const thesisSvg = thesisLines
    .map(
      (line, i) =>
        `<text x="${width / 2}" y="${divY + 38 + i * 28}" text-anchor="middle" fill="#CBD5E1" fill-opacity="0.9" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="${aspectRatio === '16:9' ? 20 : 16}">${escapeXml(line)}</text>`
    )
    .join('\n');

  const eyebrow = escapeXml(`SCENEFLOW STUDIO PRESENTS  ·  ${languageLabel.toUpperCase()}`);
  const billing = escapeXml(`${sceneCount} SCENES  ·  ${visualTone.slice(0, 36).toUpperCase()}  ·  2D CHARACTER PRODUCTION`);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="posterBase" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bgDeep}" />
      <stop offset="55%" stop-color="${bgMid}" />
      <stop offset="100%" stop-color="#040508" />
    </linearGradient>
    <radialGradient id="posterSpot" cx="50%" cy="44%" r="62%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.28" />
      <stop offset="60%" stop-color="${bgMid}" stop-opacity="0.65" />
      <stop offset="100%" stop-color="#040508" stop-opacity="0.95" />
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#posterBase)" />
  <rect width="${width}" height="${height}" fill="url(#posterSpot)" />
  <rect x="0" y="0" width="${width}" height="${barH}" fill="#040508" />
  <rect x="0" y="${height - barH}" width="${width}" height="${barH}" fill="#040508" />
  <rect x="${padX}" y="${padY}" width="${width - padX * 2}" height="${height - padY * 2}" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5" />
  <rect x="${padX + 8}" y="${padY + 8}" width="${width - (padX + 8) * 2}" height="${height - (padY + 8) * 2}" fill="none" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="1" />
  <text x="${width / 2}" y="${padY + 46}" text-anchor="middle" fill="${accent}" font-family="Liberation Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="2.6">${eyebrow}</text>
  ${titleSvg}
  <line x1="${width / 2 - 150}" y1="${divY}" x2="${width / 2 - 14}" y2="${divY}" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.5" />
  <line x1="${width / 2 + 14}" y1="${divY}" x2="${width / 2 + 150}" y2="${divY}" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.5" />
  <polygon points="${width / 2},${divY - 6} ${width / 2 + 6},${divY} ${width / 2},${divY + 6} ${width / 2 - 6},${divY}" fill="${accent}" />
  ${thesisSvg}
  <text x="${width / 2}" y="${height - padY - 26}" text-anchor="middle" fill="#CBD5E1" fill-opacity="0.72" font-family="Liberation Sans, sans-serif" font-size="12" font-weight="600" letter-spacing="1.6">${billing}</text>
</svg>`;
}

export function buildSceneKeyframeSvg(params: KeyframeSvgParams): string {
  if (params.characterScene) {
    return buildCharacter2dSceneSvg(params);
  }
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
