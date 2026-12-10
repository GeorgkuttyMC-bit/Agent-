import {
  PRESENTER_COSTUME_OPTIONS,
  type AnimatedVectorMotif,
  type AnimationEffectType,
  type ArtStyle,
  type AspectRatio,
  type LayoutVariant,
  type MotifMotionType,
  type PresenterAnimationStyle,
  type PresenterCostumePreset,
  type PresenterProfile,
  type RealisticColorGrade,
  type RealisticEnvironmentType,
  type RealisticLightingStyle,
  type RealisticSceneBlueprint,
  type SceneAnimationPlan,
  type StoryboardScene,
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
  while ((match = tagRegex.exec(cleaned)) !== null && safeElements.length < 64) {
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
  const spotX = Math.round(width * (sceneNumber % 2 === 0 ? 0.65 : 0.35));
  const spotY = Math.round(height * 0.36);

  return `
    <circle cx="${spotX}" cy="${spotY}" r="${Math.round(Math.min(width, height) * 0.45)}" fill="${accent}" fill-opacity="0.1" />
    <ellipse cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.85)}" rx="${Math.round(width * 0.6)}" ry="${Math.round(height * 0.25)}" fill="${bgSecondary}" fill-opacity="0.45" />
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
  animationPlan?: SceneAnimationPlan;
  animPhase?: number;
  cleanPlateOnly?: boolean;
  transparentBg?: boolean;
  presenterPhotoDataUrl?: string;
  presenterPhotoWidth?: number;
  presenterPhotoHeight?: number;
  presenterFaceLandmarks?: PresenterProfile['faceLandmarks'];
}

export function sanitizeRealisticScene(
  raw: Partial<RealisticSceneBlueprint> | undefined,
  accent: string,
  sceneIndex = 0
): RealisticSceneBlueprint {
  const validEnvs = new Set<RealisticEnvironmentType>([
    'architecture',
    'heritage',
    'cosmos',
    'interior',
    'landscape',
    'laboratory',
    'maritime',
    'technology',
  ]);
  const validSettings = new Set([
    'harbor',
    'forest',
    'palace',
    'workshop',
    'cosmos',
    'classroom',
    'city',
    'temple',
    'church',
    'village',
    'mountain',
    'laboratory',
  ]);
  const validTimes = new Set(['dawn', 'day', 'golden-hour', 'night']);
  const validLights = new Set<RealisticLightingStyle>([
    'golden-sunbeams',
    'candlelit-warm',
    'moonlit-mist',
    'studio-rim',
    'cosmic-nebula',
    'overcast-rain',
  ]);
  const validGrades = new Set<RealisticColorGrade>([
    'kodak-warm',
    'teal-amber',
    'silver-noir',
    'emerald-mist',
  ]);
  const validObjects = new Set([
    'oil-lamp',
    'church-altar',
    'temple-gopuram',
    'magic-aura',
    'spirit-wisp',
    'coconut-palm',
    'houseboat',
    'campfire',
    'mountain-peak',
    'rocket',
    'planet-ringed',
    'dna-helix',
    'microscope',
    'gear-machine',
    'bookshelf',
    'royal-throne',
    'bridge-arch',
    'banyan-tree',
    'lightning-storm',
    'spice-vessel',
  ]);

  const rawEnv = raw?.environmentType as RealisticEnvironmentType;
  const environmentType: RealisticEnvironmentType = validEnvs.has(rawEnv)
    ? rawEnv
    : (['heritage', 'landscape', 'architecture', 'cosmos'][sceneIndex % 4] as RealisticEnvironmentType);

  const rawSetting = raw?.setting as import('../src/types/pipeline.js').CharacterSetting;
  const setting = validSettings.has(rawSetting || '')
    ? rawSetting
    : (environmentType === 'cosmos'
        ? 'cosmos'
        : environmentType === 'laboratory' || environmentType === 'technology'
          ? 'laboratory'
          : environmentType === 'maritime'
            ? 'harbor'
            : environmentType === 'architecture'
              ? 'palace'
              : 'forest');

  const timeOfDay = (validTimes.has(raw?.timeOfDay || '') ? raw!.timeOfDay : 'golden-hour') as
    | 'dawn'
    | 'day'
    | 'golden-hour'
    | 'night';

  const rawLight = raw?.lightingStyle as RealisticLightingStyle;
  const lightingStyle: RealisticLightingStyle = validLights.has(rawLight)
    ? rawLight
    : timeOfDay === 'night'
      ? setting === 'cosmos'
        ? 'cosmic-nebula'
        : 'moonlit-mist'
      : 'golden-sunbeams';

  const rawGrade = raw?.colorGrade as RealisticColorGrade;
  const colorGrade: RealisticColorGrade = validGrades.has(rawGrade) ? rawGrade : 'teal-amber';

  const storyObjects: import('../src/types/pipeline.js').SceneStoryObject[] = Array.isArray(raw?.storyObjects)
    ? raw!.storyObjects
        .slice(0, 4)
        .filter((o) => o && typeof o === 'object' && validObjects.has(String(o.kind)))
        .map((o, idx) => ({
          kind: o.kind,
          xNorm:
            typeof o.xNorm === 'number' && Number.isFinite(o.xNorm)
              ? Math.max(0.12, Math.min(0.88, o.xNorm))
              : 0.28 + idx * 0.24,
          yNorm:
            typeof o.yNorm === 'number' && Number.isFinite(o.yNorm)
              ? Math.max(0.24, Math.min(0.78, o.yNorm))
              : 0.6,
          scale:
            typeof o.scale === 'number' && Number.isFinite(o.scale)
              ? Math.max(0.75, Math.min(1.4, o.scale))
              : 1.0,
          color: accent,
        }))
    : [];

  return {
    environmentType,
    setting,
    timeOfDay,
    lightingStyle,
    colorGrade,
    storyObjects,
    focalSubject: typeof raw?.focalSubject === 'string' ? raw.focalSubject.slice(0, 140) : '',
  };
}

export function sanitizePresenterProfile(
  raw: Partial<PresenterProfile> | undefined,
  opts?: {
    overrideName?: string;
    animationStyle?: PresenterAnimationStyle;
    costumePreset?: PresenterCostumePreset;
    accentFallback?: string;
  }
): PresenterProfile {
  const validArchetypes = new Set([
    'narrator',
    'explorer',
    'scholar',
    'artisan',
    'monarch',
    'scientist',
    'astronaut',
    'guide',
    'priest',
    'mystic',
    'warrior',
  ]);
  const validHeadwear = new Set([
    'short',
    'long',
    'turban',
    'crown',
    'helmet',
    'hat',
    'bun',
    'hood',
    'mitre',
    'veil',
  ]);
  const validOutfitStyles = new Set(['tunic', 'robe', 'suit', 'armor', 'drape']);
  const validFacialHair = new Set(['none', 'beard', 'mustache']);

  const name =
    opts?.overrideName?.trim() ||
    (typeof raw?.name === 'string' && raw.name.trim()) ||
    'Host';
  const animationStyle: PresenterAnimationStyle =
    opts?.animationStyle || (raw?.animationStyle === '2d-illustrated' ? '2d-illustrated' : '3d-stylized');

  const clampNorm = (val: unknown, fallback: number, min = 0.05, max = 0.95) =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(min, Math.min(max, Number(val.toFixed(4))))
      : fallback;

  const rawLm = raw?.faceLandmarks;
  const fcx = clampNorm(rawLm?.faceCenterX, 0.5, 0.15, 0.85);
  const fcy = clampNorm(rawLm?.faceCenterY, 0.42, 0.12, 0.82);
  const fw = clampNorm(rawLm?.faceWidth, 0.36, 0.12, 0.85);
  const fh = clampNorm(rawLm?.faceHeight, 0.44, 0.15, 0.88);
  const faceLandmarks = {
    faceCenterX: fcx,
    faceCenterY: fcy,
    faceWidth: fw,
    faceHeight: fh,
    leftEyeX: clampNorm(rawLm?.leftEyeX, Math.max(0.08, fcx - fw * 0.2), 0.06, 0.94),
    leftEyeY: clampNorm(rawLm?.leftEyeY, Math.max(0.08, fcy - fh * 0.12), 0.06, 0.94),
    rightEyeX: clampNorm(rawLm?.rightEyeX, Math.min(0.92, fcx + fw * 0.2), 0.06, 0.94),
    rightEyeY: clampNorm(rawLm?.rightEyeY, Math.max(0.08, fcy - fh * 0.12), 0.06, 0.94),
    mouthCenterX: clampNorm(rawLm?.mouthCenterX, fcx, 0.08, 0.92),
    mouthCenterY: clampNorm(rawLm?.mouthCenterY, Math.min(0.92, fcy + fh * 0.24), 0.1, 0.94),
    mouthWidth: clampNorm(rawLm?.mouthWidth, Math.min(0.32, fw * 0.4), 0.05, 0.45),
  };

  const validCostumes = new Set<PresenterCostumePreset>(PRESENTER_COSTUME_OPTIONS.map((o) => o.id));
  const rawCostume = opts?.costumePreset || raw?.costumePreset;
  const costumePreset: PresenterCostumePreset =
    rawCostume && validCostumes.has(rawCostume) ? rawCostume : 'exact-photo';
  const presetMeta = PRESENTER_COSTUME_OPTIONS.find((o) => o.id === costumePreset);
  const usePresetOutfit = costumePreset !== 'exact-photo' && Boolean(presetMeta);

  return {
    enabled: true,
    name: name.slice(0, 32),
    animationStyle,
    costumePreset,
    appearanceSummary:
      typeof raw?.appearanceSummary === 'string' && raw.appearanceSummary.trim()
        ? raw.appearanceSummary.trim().slice(0, 220)
        : 'Expressive animated explainer host styled from the attached person photo.',
    skinTone: sanitizeHexColor(raw?.skinTone || '', '#D99B72'),
    hairColor: sanitizeHexColor(raw?.hairColor || '', '#1E1B18'),
    outfitColor: usePresetOutfit && presetMeta ? presetMeta.outfitColor : sanitizeHexColor(raw?.outfitColor || '', '#2563EB'),
    accentColor: usePresetOutfit && presetMeta ? presetMeta.accentColor : sanitizeHexColor(raw?.accentColor || '', opts?.accentFallback || '#F59E0B'),
    outfitStyle: (usePresetOutfit && presetMeta
      ? presetMeta.outfitStyle
      : raw?.outfitStyle && validOutfitStyles.has(raw.outfitStyle)
        ? raw.outfitStyle
        : 'suit') as PresenterProfile['outfitStyle'],
    headwear: (raw?.headwear && validHeadwear.has(raw.headwear)
      ? raw.headwear
      : 'short') as PresenterProfile['headwear'],
    facialHair: (raw?.facialHair && validFacialHair.has(raw.facialHair)
      ? raw.facialHair
      : 'none') as PresenterProfile['facialHair'],
    hasGlasses: Boolean(raw?.hasGlasses),
    archetype: (raw?.archetype && validArchetypes.has(raw.archetype)
      ? raw.archetype
      : 'narrator') as PresenterProfile['archetype'],
    faceLandmarks,
  };
}

export function sanitizeCharacterScene(
  raw: Partial<import('../src/types/pipeline.js').CharacterScenePlan> | undefined,
  accent: string,
  sceneIndex = 0,
  presenterProfile?: PresenterProfile,
  defaultCostumePreset?: PresenterCostumePreset
): import('../src/types/pipeline.js').CharacterScenePlan {
  const validStyles = new Set(['stylized-pbr', 'clay-3d', 'cel-3d', 'cinematic-cgi']);
  const validSettings = new Set([
    'harbor',
    'forest',
    'palace',
    'workshop',
    'cosmos',
    'classroom',
    'city',
    'temple',
    'church',
    'village',
    'mountain',
    'laboratory',
  ]);
  const validTimes = new Set(['dawn', 'day', 'golden-hour', 'night']);
  const validArchetypes = new Set([
    'narrator',
    'explorer',
    'scholar',
    'artisan',
    'monarch',
    'scientist',
    'astronaut',
    'guide',
    'priest',
    'mystic',
    'warrior',
  ]);
  const validActions = new Set([
    'speaking',
    'walking',
    'pointing',
    'thinking',
    'celebrating',
    'rowing',
    'observing',
    'blessing',
    'casting',
    'working',
  ]);
  const validHeadwear = new Set([
    'short',
    'long',
    'turban',
    'crown',
    'helmet',
    'hat',
    'bun',
    'hood',
    'mitre',
    'veil',
  ]);
  const validProps = new Set([
    'none',
    'scroll',
    'lantern',
    'book',
    'telescope',
    'staff',
    'tools',
    'ship-wheel',
    'cross',
    'lamp-oil',
    'wand',
    'flask',
    'sword',
    'document',
  ]);
  const validOutfitStyles = new Set(['tunic', 'robe', 'suit', 'armor', 'drape']);
  const validFacialHair = new Set(['none', 'beard', 'mustache']);
  const validStoryObjects = new Set([
    'oil-lamp',
    'church-altar',
    'temple-gopuram',
    'magic-aura',
    'spirit-wisp',
    'coconut-palm',
    'houseboat',
    'campfire',
    'mountain-peak',
    'rocket',
    'planet-ringed',
    'dna-helix',
    'microscope',
    'gear-machine',
    'bookshelf',
    'royal-throne',
    'bridge-arch',
    'banyan-tree',
    'lightning-storm',
    'spice-vessel',
  ]);

  const defaultSettings = ['harbor', 'palace', 'forest', 'workshop'] as const;
  const defaultTimes = ['golden-hour', 'day', 'dawn', 'night'] as const;
  const defaultOutfits = ['#2563EB', '#D97706', '#059669', '#DC2626', '#7C3AED'];

  const legacyStyleMap: Record<string, string> = {
    'storybook-ink': 'stylized-pbr',
    'watercolor-2d': 'clay-3d',
    'cel-cartoon': 'cel-3d',
    'chalk-sketch': 'cinematic-cgi',
  };
  const mappedStyle = raw?.drawingStyle ? legacyStyleMap[raw.drawingStyle] || raw.drawingStyle : undefined;
  const drawingStyle = (mappedStyle && validStyles.has(mappedStyle)
    ? mappedStyle
    : 'stylized-pbr') as import('../src/types/pipeline.js').DrawingStyle;
  const setting = (raw?.setting && validSettings.has(raw.setting)
    ? raw.setting
    : presenterProfile?.enabled
      ? 'classroom'
      : defaultSettings[sceneIndex % defaultSettings.length]) as import('../src/types/pipeline.js').CharacterSetting;
  const timeOfDay = (raw?.timeOfDay && validTimes.has(raw.timeOfDay)
    ? raw.timeOfDay
    : defaultTimes[sceneIndex % defaultTimes.length]) as import('../src/types/pipeline.js').CharacterScenePlan['timeOfDay'];

  const rawObjects = Array.isArray(raw?.storyObjects) ? raw.storyObjects.slice(0, 4) : [];
  const storyObjects: import('../src/types/pipeline.js').SceneStoryObject[] = rawObjects
    .filter((o): o is import('../src/types/pipeline.js').SceneStoryObject => Boolean(o && typeof o === 'object' && validStoryObjects.has(o.kind)))
    .map((o, idx) => ({
      kind: o.kind,
      xNorm: typeof o.xNorm === 'number' && Number.isFinite(o.xNorm) ? Math.max(0.08, Math.min(0.92, o.xNorm)) : idx === 0 ? 0.5 : idx === 1 ? 0.8 : 0.2,
      yNorm: typeof o.yNorm === 'number' && Number.isFinite(o.yNorm) ? Math.max(0.18, Math.min(0.84, o.yNorm)) : 0.62,
      scale: typeof o.scale === 'number' && Number.isFinite(o.scale) ? Math.max(0.6, Math.min(1.45, o.scale)) : 1.0,
      color: typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color.trim()) ? o.color.trim() : undefined,
      label: typeof o.label === 'string' && o.label.trim() ? o.label.trim().slice(0, 24) : undefined,
    }));

  const rawChars = Array.isArray(raw?.characters) ? raw.characters.slice(0, 2) : [];
  const characters: import('../src/types/pipeline.js').CharacterActorSpec[] = rawChars.map((c, idx) => {
    const archetype = (c?.archetype && validArchetypes.has(c.archetype)
      ? c.archetype
      : idx === 0
        ? 'narrator'
        : 'explorer') as import('../src/types/pipeline.js').CharacterArchetype;

    const defaultStyleForRole =
      archetype === 'priest' || archetype === 'mystic' || archetype === 'monarch'
        ? 'robe'
        : archetype === 'scientist'
          ? 'suit'
          : archetype === 'warrior'
            ? 'armor'
            : 'tunic';

    return {
      name: typeof c?.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 32) : `Character ${idx + 1}`,
      archetype,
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
      outfitStyle: (c?.outfitStyle && validOutfitStyles.has(c.outfitStyle)
        ? c.outfitStyle
        : defaultStyleForRole) as import('../src/types/pipeline.js').CharacterOutfitStyle,
      hairColor: sanitizeHexColor(c?.hairColor || '', '#1E1B18'),
      facialHair: (c?.facialHair && validFacialHair.has(c.facialHair)
        ? c.facialHair
        : archetype === 'priest'
          ? 'beard'
          : 'none') as import('../src/types/pipeline.js').CharacterFacialHair,
      headwear: (c?.headwear && validHeadwear.has(c.headwear)
        ? c.headwear
        : 'short') as import('../src/types/pipeline.js').CharacterHeadwear,
      prop: (c?.prop && validProps.has(c.prop)
        ? c.prop
        : idx === 0
          ? 'scroll'
          : 'none') as import('../src/types/pipeline.js').CharacterProp,
      hasGlasses: Boolean(c?.hasGlasses),
      isPresenter: Boolean(c?.isPresenter),
      speechCue: typeof c?.speechCue === 'string' && c.speechCue.trim() ? c.speechCue.trim().slice(0, 30) : undefined,
    };
  });

  const validCostumeIds = new Set<PresenterCostumePreset>(PRESENTER_COSTUME_OPTIONS.map((o) => o.id));
  const resolvedDefaultCostume: PresenterCostumePreset | undefined =
    presenterProfile?.costumePreset && validCostumeIds.has(presenterProfile.costumePreset)
      ? presenterProfile.costumePreset
      : defaultCostumePreset && validCostumeIds.has(defaultCostumePreset)
        ? defaultCostumePreset
        : undefined;

  if (characters.length === 0) {
    characters.push({
      name: presenterProfile?.name || 'Storyteller',
      archetype: presenterProfile?.archetype || 'narrator',
      action: 'walking',
      facing: 'right',
      poseX: 0.34,
      skinTone: presenterProfile?.skinTone || '#E0AC69',
      outfitColor: sanitizeHexColor(presenterProfile?.outfitColor || accent, '#2563EB'),
      outfitStyle: presenterProfile?.outfitStyle || 'tunic',
      costumePreset: resolvedDefaultCostume,
      hairColor: presenterProfile?.hairColor || '#1E1B18',
      facialHair: presenterProfile?.facialHair || 'none',
      headwear: presenterProfile?.headwear || 'short',
      prop: 'scroll',
      hasGlasses: Boolean(presenterProfile?.hasGlasses),
      isPresenter: Boolean(presenterProfile?.enabled),
    });
  }

  // Enforce consistent animated presenter appearance + costume on characters[0] across every scene
  if (presenterProfile?.enabled && characters[0]) {
    const explainerActions: import('../src/types/pipeline.js').CharacterAction[] = [
      'walking',
      'pointing',
      'speaking',
      'walking',
      'observing',
    ];
    const leadAction =
      characters[0].action && ['speaking', 'walking', 'pointing', 'thinking', 'observing', 'celebrating'].includes(characters[0].action)
        ? characters[0].action
        : explainerActions[sceneIndex % explainerActions.length];

    characters[0] = {
      ...characters[0],
      name: presenterProfile.name,
      archetype: presenterProfile.archetype,
      action: leadAction,
      facing: 'right',
      poseX: 0.32,
      skinTone: presenterProfile.skinTone,
      outfitColor: presenterProfile.outfitColor,
      outfitStyle: presenterProfile.outfitStyle,
      costumePreset: resolvedDefaultCostume || 'exact-photo',
      hairColor: presenterProfile.hairColor,
      facialHair: presenterProfile.facialHair,
      headwear: presenterProfile.headwear,
      hasGlasses: presenterProfile.hasGlasses,
      isPresenter: true,
    };
  } else if (characters[0] && resolvedDefaultCostume && resolvedDefaultCostume !== 'exact-photo') {
    const presetMeta = PRESENTER_COSTUME_OPTIONS.find((o) => o.id === resolvedDefaultCostume);
    characters[0] = {
      ...characters[0],
      costumePreset: resolvedDefaultCostume,
      outfitColor: presetMeta?.outfitColor || characters[0].outfitColor,
      outfitStyle: presetMeta?.outfitStyle || characters[0].outfitStyle,
    };
  }

  return {
    drawingStyle,
    setting,
    timeOfDay,
    presenterStyle: presenterProfile?.enabled ? presenterProfile.animationStyle : raw?.presenterStyle,
    presenterProfile: presenterProfile?.enabled
      ? {
          ...presenterProfile,
          costumePreset: resolvedDefaultCostume || presenterProfile.costumePreset || 'exact-photo',
          sourceImageDataUrl: undefined,
        }
      : undefined,
    storyObjects,
    characters,
  };
}

function shadeHex(hex: string, factor: number): string {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#1E293B';
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clampByte(parseInt(clean.slice(0, 2), 16) * factor);
  const g = clampByte(parseInt(clean.slice(2, 4), 16) * factor);
  const b = clampByte(parseInt(clean.slice(4, 6), 16) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

interface PresenterPhotoRenderOpts {
  dataUrl: string;
  width: number;
  height: number;
  landmarks?: PresenterProfile['faceLandmarks'];
}

function renderCharacterSvgActor(
  actor: import('../src/types/pipeline.js').CharacterActorSpec,
  x: number,
  groundY: number,
  scale: number,
  animPhase: number,
  inkColor: string,
  accent: string,
  actorIndex: number,
  presenterPhoto?: PresenterPhotoRenderOpts
): string {
  const dir = actor.facing === 'left' ? -1 : 1;
  // Use integer harmonics of 2π * animPhase so cel loops stitch seamlessly
  const theta = animPhase * Math.PI * 2;
  const cycle = theta * 2 + actorIndex * 0.9;
  const wave = theta + actorIndex * 1.3;

  const isWalking = actor.action === 'walking';
  const isSpeaking = actor.action === 'speaking' || actor.archetype === 'narrator' || actor.archetype === 'guide';
  const isPointing = actor.action === 'pointing';
  const isThinking = actor.action === 'thinking';
  const isCelebrating = actor.action === 'celebrating';
  const isRowing = actor.action === 'rowing';
  const isObserving = actor.action === 'observing';
  const isBlessing = actor.action === 'blessing';
  const isCasting = actor.action === 'casting';
  const isWorking = actor.action === 'working';

  const walkDx = isWalking ? Math.sin(theta) * 20 * dir * scale : 0;
  const bobY = isWalking
    ? Math.abs(Math.sin(cycle)) * -9
    : isCelebrating
      ? Math.abs(Math.sin(cycle)) * -12
      : isRowing || isWorking
        ? Math.sin(cycle) * 4
        : Math.sin(wave) * -3;

  const torsoLeanDeg = isWalking
    ? 4.5
    : isPointing || isBlessing
      ? 5.2
      : isRowing || isWorking
        ? Math.sin(cycle) * 10
        : isThinking
          ? -2.5
          : Math.sin(wave) * 1.8;
  const breathScaleY = 1 + Math.sin(wave) * 0.018;
  const headTiltDeg = isSpeaking
    ? Math.sin(theta * 2 + actorIndex) * 4.2
    : isThinking
      ? -5.5
      : isObserving || isCasting
        ? -3.5
        : Math.sin(wave) * 2.2;

  const stridePhase = isWalking ? Math.sin(cycle) : Math.sin(wave) * 0.08;
  const legLiftA = isWalking ? Math.max(0, Math.cos(cycle)) * 11 : 0;
  const legLiftB = isWalking ? Math.max(0, -Math.cos(cycle)) * 11 : 0;

  let leftUpperDeg = 12 + Math.sin(wave) * 6;
  let leftElbowDeg = -20;
  let rightUpperDeg = -10 + Math.sin(wave) * 5;
  let rightElbowDeg = -26;

  if (isWalking) {
    leftUpperDeg = Math.sin(cycle) * 30;
    leftElbowDeg = -25 - Math.max(0, -Math.sin(cycle)) * 20;
    rightUpperDeg = -Math.sin(cycle) * 30;
    rightElbowDeg = -25 - Math.max(0, Math.sin(cycle)) * 20;
  } else if (isPointing) {
    leftUpperDeg = 14;
    leftElbowDeg = -22;
    rightUpperDeg = -76 + Math.sin(wave) * 5;
    rightElbowDeg = -7;
  } else if (isBlessing) {
    leftUpperDeg = 14;
    leftElbowDeg = -32;
    rightUpperDeg = -84 + Math.sin(wave) * 8;
    rightElbowDeg = -56 + Math.cos(wave) * 6;
  } else if (isCasting) {
    leftUpperDeg = -58 + Math.sin(cycle) * 14;
    leftElbowDeg = -36;
    rightUpperDeg = -66 - Math.sin(cycle) * 14;
    rightElbowDeg = -28;
  } else if (isWorking) {
    leftUpperDeg = -26 + Math.sin(cycle) * 18;
    leftElbowDeg = -48;
    rightUpperDeg = -42 + Math.cos(cycle) * 22;
    rightElbowDeg = -60 + Math.sin(cycle) * 12;
  } else if (isThinking) {
    leftUpperDeg = 16;
    leftElbowDeg = -36;
    rightUpperDeg = -32;
    rightElbowDeg = -98 + Math.sin(wave) * 5;
  } else if (isCelebrating) {
    leftUpperDeg = -124 + Math.sin(cycle) * 12;
    leftElbowDeg = -32;
    rightUpperDeg = -128 - Math.sin(cycle) * 12;
    rightElbowDeg = -32;
  } else if (isRowing) {
    leftUpperDeg = -32 + Math.sin(cycle) * 26;
    leftElbowDeg = -45 + Math.cos(cycle) * 14;
    rightUpperDeg = -32 + Math.sin(cycle) * 26;
    rightElbowDeg = -45 + Math.cos(cycle) * 14;
  } else if (isObserving) {
    leftUpperDeg = 11;
    leftElbowDeg = -18;
    rightUpperDeg = -60;
    rightElbowDeg = -76 + Math.sin(wave) * 4;
  } else if (isSpeaking) {
    leftUpperDeg = 10 + Math.sin(wave) * 9;
    leftElbowDeg = -30 - Math.abs(Math.sin(wave)) * 14;
    rightUpperDeg = -38 + Math.sin(cycle) * 15;
    rightElbowDeg = -54 + Math.cos(cycle) * 18;
  }

  // Periodic natural blink & multi-harmonic lip-sync
  const blinkPhase = (animPhase + actorIndex * 0.37) % 1;
  const isBlinking = blinkPhase > 0.91;
  const mouthOpenVal = isSpeaking
    ? Math.max(0.1, Math.min(1, 0.48 + 0.32 * Math.sin(theta * 4 + actorIndex) + 0.22 * Math.cos(theta * 6)))
    : 0.1;
  const gazeShift = Math.sin(theta + actorIndex) * 1.1;

  const skin = sanitizeHexColor(actor.skinTone, '#E0AC69');
  const skinShadow = shadeHex(skin, 0.84);
  const outfit = sanitizeHexColor(actor.outfitColor, accent);
  const outfitShadow = shadeHex(outfit, 0.76);
  const outfitHighlight = shadeHex(outfit, 1.16);
  const hair = sanitizeHexColor(actor.hairColor, '#1E1B18');

  const outfitStyle = actor.outfitStyle || (
    actor.archetype === 'priest' || actor.archetype === 'mystic' || actor.archetype === 'monarch'
      ? 'robe'
      : actor.archetype === 'scientist'
        ? 'suit'
        : actor.archetype === 'warrior'
          ? 'armor'
          : 'tunic'
  );
  const isRobeOrDrape = outfitStyle === 'robe' || outfitStyle === 'drape';

  const useExactPhotoFace = Boolean(
    actorIndex === 0 && presenterPhoto?.dataUrl && presenterPhoto.dataUrl.startsWith('data:image/')
  );
  const softStrokeWidth = useExactPhotoFace ? '1.3' : '2.6';
  const softStrokeOpacity = useExactPhotoFace ? '0.24' : '1';
  const legOuterWidth = useExactPhotoFace ? '11.2' : '15';
  const legInnerWidth = useExactPhotoFace ? '9.6' : '9.5';

  const hipY = -74;
  const buildArticulatedLegSvg = (hipX: number, strideX: number, liftY: number, isBackLeg: boolean): string => {
    const footX = hipX + strideX * 22;
    const footY = -liftY;
    const kneeX = hipX + (footX - hipX) * 0.48 + Math.max(2, Math.abs(strideX) * 7);
    const kneeY = hipY + 37 - liftY * 0.45;
    const trouserColor = isBackLeg ? '#1E293B' : '#334155';
    const shoeTilt = isWalking ? strideX * -10 : 0;

    return `
      <polyline points="${hipX},${hipY} ${kneeX.toFixed(1)},${kneeY.toFixed(1)} ${footX.toFixed(1)},${footY.toFixed(1)}" fill="none" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="${legOuterWidth}" stroke-linecap="round" stroke-linejoin="round" />
      <polyline points="${hipX},${hipY} ${kneeX.toFixed(1)},${kneeY.toFixed(1)} ${footX.toFixed(1)},${footY.toFixed(1)}" fill="none" stroke="${trouserColor}" stroke-width="${legInnerWidth}" stroke-linecap="round" stroke-linejoin="round" />
      <g transform="translate(${(footX + 5).toFixed(1)}, ${footY.toFixed(1)}) rotate(${shoeTilt.toFixed(1)})">
        <path d="M -10 -4 Q 6 -7 16 0 L 16 4 L -10 4 Z" fill="#1E1B18" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.6" stroke-linejoin="round" />
      </g>
    `;
  };

  let propSvg = '';
  const foreLen = 24;
  if (actor.prop === 'scroll' || actor.prop === 'document') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 6})">
        <rect x="-5" y="-24" width="14" height="34" rx="2" fill="#FEF3C7" stroke="${inkColor}" stroke-width="2.2" />
        <rect x="-7" y="-26" width="18" height="4" rx="1" fill="#B45309" stroke="${inkColor}" stroke-width="1.5" />
        <rect x="-7" y="8" width="18" height="4" rx="1" fill="#B45309" stroke="${inkColor}" stroke-width="1.5" />
      </g>`;
  } else if (actor.prop === 'book') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 6})">
        <rect x="-10" y="-14" width="24" height="18" rx="2" fill="#991B1B" stroke="${inkColor}" stroke-width="2.2" />
        <rect x="-8" y="-12" width="20" height="4" fill="#FEF3C7" />
      </g>`;
  } else if (actor.prop === 'lantern' || actor.prop === 'lamp-oil') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 6})">
        <line x1="0" y1="0" x2="0" y2="12" stroke="${inkColor}" stroke-width="2" />
        <circle cx="0" cy="24" r="24" fill="#FDE047" fill-opacity="0.34" />
        <rect x="-8" y="12" width="16" height="22" rx="2" fill="#FBBF24" stroke="${inkColor}" stroke-width="2.2" />
      </g>`;
  } else if (actor.prop === 'cross') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 4})">
        <circle cx="0" cy="-16" r="18" fill="#FDE047" fill-opacity="0.22" />
        <line x1="0" y1="-34" x2="0" y2="16" stroke="#FBBF24" stroke-width="5.5" stroke-linecap="round" />
        <line x1="-12" y1="-20" x2="12" y2="-20" stroke="#FBBF24" stroke-width="5.5" stroke-linecap="round" />
      </g>`;
  } else if (actor.prop === 'wand') {
    const sparkle = (0.55 + 0.45 * Math.sin(theta * 4)).toFixed(2);
    propSvg = `
      <g transform="translate(2, ${foreLen + 4})">
        <line x1="0" y1="6" x2="22" y2="-32" stroke="#78350F" stroke-width="4" stroke-linecap="round" />
        <circle cx="23" cy="-34" r="14" fill="${accent}" fill-opacity="${sparkle}" />
        <circle cx="23" cy="-34" r="5" fill="#FEF9C3" />
      </g>`;
  } else if (actor.prop === 'flask') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 4})">
        <path d="M -3 -16 L 3 -16 L 12 8 L -12 8 Z" fill="#38BDF8" fill-opacity="0.78" stroke="${inkColor}" stroke-width="2.2" stroke-linejoin="round" />
        <circle cx="0" cy="-2" r="3" fill="#E0F2FE" />
      </g>`;
  } else if (actor.prop === 'sword') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 4})">
        <line x1="0" y1="6" x2="4" y2="-44" stroke="#E2E8F0" stroke-width="5.5" stroke-linecap="round" />
        <line x1="-9" y1="-4" x2="9" y2="-4" stroke="#FBBF24" stroke-width="4" stroke-linecap="round" />
      </g>`;
  } else if (actor.prop === 'telescope') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 6})">
        <rect x="-4" y="-8" width="36" height="9" rx="2" fill="#D97706" stroke="${inkColor}" stroke-width="2.2" />
        <rect x="30" y="-9" width="5" height="11" rx="1" fill="#38BDF8" stroke="${inkColor}" stroke-width="1.6" />
      </g>`;
  } else if (actor.prop === 'staff' || actor.prop === 'tools') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 6})">
        <line x1="0" y1="-48" x2="0" y2="52" stroke="#78350F" stroke-width="5" stroke-linecap="round" />
        ${actor.prop === 'tools' ? `<rect x="-9" y="-52" width="18" height="9" rx="2" fill="#94A3B8" stroke="${inkColor}" stroke-width="2" />` : ''}
      </g>`;
  } else if (actor.prop === 'ship-wheel') {
    propSvg = `
      <g transform="translate(2, ${foreLen + 6})">
        <circle cx="10" cy="0" r="18" fill="none" stroke="#78350F" stroke-width="3.5" />
      </g>`;
  }

  const buildArticulatedArmSvg = (
    sx: number,
    sy: number,
    upperDeg: number,
    elbowDeg: number,
    isBackArm: boolean,
    withProp: boolean
  ): string => {
    const upperLen = 25;
    const upperFill = isBackArm ? outfitShadow : outfit;
    const foreFill = isBackArm ? outfitShadow : outfitHighlight;
    const handFill = isBackArm ? skinShadow : skin;
    const magicFx =
      withProp && (isCasting || isBlessing)
        ? `<circle cx="4" cy="${foreLen + 5}" r="${(18 + Math.sin(theta * 4) * 4).toFixed(1)}" fill="${isBlessing ? '#FDE047' : accent}" fill-opacity="0.35" />`
        : '';

    const upperOutlineW = useExactPhotoFace ? '9.8' : '13.5';
    const foreOutlineW = useExactPhotoFace ? '8.4' : '11.5';
    return `
      <g transform="translate(${sx}, ${sy}) rotate(${upperDeg.toFixed(1)})">
        <line x1="0" y1="0" x2="0" y2="${upperLen}" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="${upperOutlineW}" stroke-linecap="round" />
        <line x1="0" y1="0" x2="0" y2="${upperLen}" stroke="${upperFill}" stroke-width="8.2" stroke-linecap="round" />
        <g transform="translate(0, ${upperLen}) rotate(${elbowDeg.toFixed(1)})">
          <line x1="0" y1="0" x2="0" y2="${foreLen}" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="${foreOutlineW}" stroke-linecap="round" />
          <line x1="0" y1="0" x2="0" y2="${foreLen}" stroke="${foreFill}" stroke-width="6.8" stroke-linecap="round" />
          <rect x="-4.5" y="${foreLen - 5}" width="9" height="4" fill="#F8FAFC" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.2" />
          <ellipse cx="0" cy="${foreLen + 5}" rx="5.6" ry="7" fill="${handFill}" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.3" />
          <ellipse cx="4.8" cy="${foreLen + 3}" rx="2.4" ry="4" transform="rotate(28 4.8 ${foreLen + 3})" fill="${handFill}" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.2" />
          ${magicFx}
          ${withProp ? propSvg : ''}
        </g>
      </g>
    `;
  };

  const shoulderLocalY = -72;
  const clothFlutter = Math.sin(theta * 2 + actorIndex - 0.8) * (isWalking ? 11 : 5);
  const hasCape =
    actor.archetype === 'monarch' ||
    actor.archetype === 'narrator' ||
    actor.archetype === 'scholar' ||
    actor.archetype === 'guide' ||
    actor.archetype === 'mystic';
  const capeColor = actor.archetype === 'monarch' ? '#991B1B' : accent;
  const capeSvg = hasCape
    ? `<path d="M -18 ${shoulderLocalY} Q ${(-34 - clothFlutter * 0.5).toFixed(1)} ${shoulderLocalY + 42} ${(-38 - clothFlutter).toFixed(1)} 12 L -10 10 Z" fill="${capeColor}" stroke="${inkColor}" stroke-width="2.4" stroke-linejoin="round" />`
    : '';

  const headCenterY = -42;
  const eyeY = headCenterY - 6;
  const browLift = isSpeaking ? Math.abs(Math.sin(wave * 2)) * 2.4 : isThinking ? -1.5 : 0;
  const hairBounce = Math.sin(theta * 2 + actorIndex) * 2.2;

  const renderSvgEye = (ex: number, rx: number) =>
    isBlinking
      ? `<path d="M ${ex - rx} ${eyeY} Q ${ex} ${eyeY + 3} ${ex + rx} ${eyeY}" fill="none" stroke="${inkColor}" stroke-width="2.5" stroke-linecap="round" />`
      : `<ellipse cx="${ex}" cy="${eyeY}" rx="${rx}" ry="5.2" fill="#FFFFFF" stroke="${inkColor}" stroke-width="1.8" />
         <circle cx="${(ex + 0.8 + gazeShift).toFixed(1)}" cy="${eyeY}" r="2.9" fill="#3B2F2F" />
         <circle cx="${(ex + 0.9 + gazeShift).toFixed(1)}" cy="${eyeY}" r="1.5" fill="#0F172A" />
         <circle cx="${(ex + 1.8 + gazeShift).toFixed(1)}" cy="${eyeY - 1.4}" r="1.0" fill="#FFFFFF" />`;

  const eyeMarkup = `${renderSvgEye(6, 5.0)}${renderSvgEye(20, 4.4)}${
    actor.hasGlasses
      ? `<rect x="0" y="${eyeY - 6}" width="12" height="11" rx="3" fill="#BAE6FD" fill-opacity="0.18" stroke="#1E293B" stroke-width="2" />
         <rect x="14.5" y="${eyeY - 6}" width="11" height="11" rx="3" fill="#BAE6FD" fill-opacity="0.18" stroke="#1E293B" stroke-width="2" />
         <line x1="12" y1="${eyeY - 1}" x2="14.5" y2="${eyeY - 1}" stroke="#1E293B" stroke-width="2" />`
      : ''
  }`;
  const browMarkup = `
    <path d="M 1 ${(eyeY - 8 - browLift).toFixed(1)} Q 6 ${(eyeY - 11 - browLift).toFixed(1)} 11 ${(eyeY - 8.5 - browLift).toFixed(1)}" fill="none" stroke="${hair}" stroke-width="2.6" stroke-linecap="round" />
    <path d="M 16 ${(eyeY - 8.5 - browLift).toFixed(1)} Q 20 ${(eyeY - 11 - browLift).toFixed(1)} 24 ${(eyeY - 8 - browLift).toFixed(1)}" fill="none" stroke="${hair}" stroke-width="2.6" stroke-linecap="round" />
  `;

  const mouthMarkup =
    mouthOpenVal > 0.38
      ? `<ellipse cx="13" cy="${headCenterY + 14}" rx="6.2" ry="${(2.4 + mouthOpenVal * 4.8).toFixed(1)}" fill="#7F1D1D" stroke="${inkColor}" stroke-width="2.1" />` +
        (mouthOpenVal > 0.65 ? `<rect x="9.5" y="${headCenterY + 10.5}" width="7" height="2.2" fill="#FFFBEB" />` : '')
      : `<path d="M 7 ${headCenterY + 13} Q 13 ${headCenterY + 18} 19 ${headCenterY + 13}" fill="none" stroke="${inkColor}" stroke-width="2.2" stroke-linecap="round" />`;

  const facialHairSvg =
    actor.facialHair === 'beard'
      ? `<path d="M -8 ${headCenterY + 10} Q 10 ${headCenterY + 42} 25 ${headCenterY + 12} Q 13 ${headCenterY + 22} -8 ${headCenterY + 10} Z" fill="${hair}" stroke="${inkColor}" stroke-width="2.2" stroke-linejoin="round" />`
      : actor.facialHair === 'mustache'
        ? `<path d="M 3 ${headCenterY + 10} Q 13 ${headCenterY + 5} 23 ${headCenterY + 11}" fill="none" stroke="${hair}" stroke-width="4" stroke-linecap="round" />`
        : '';

  let headwearSvg = '';
  if (actor.headwear === 'turban') {
    headwearSvg = `
      <ellipse cx="-2" cy="${headCenterY - 22}" rx="32" ry="16" transform="rotate(-6 -2 ${headCenterY - 22})" fill="${accent}" stroke="${inkColor}" stroke-width="2.6" />
      <path d="M -22 ${headCenterY - 22} Q 0 ${headCenterY - 14} 22 ${headCenterY - 26}" fill="none" stroke="${inkColor}" stroke-opacity="0.45" stroke-width="2.2" />
    `;
  } else if (actor.headwear === 'mitre') {
    headwearSvg = `
      <path d="M -24 ${headCenterY - 16} L -18 ${headCenterY - 46} Q 0 ${headCenterY - 58} 18 ${headCenterY - 46} L 24 ${headCenterY - 16} Z" fill="${outfit}" stroke="${inkColor}" stroke-width="2.6" stroke-linejoin="round" />
      <line x1="0" y1="${headCenterY - 42}" x2="0" y2="${headCenterY - 24}" stroke="#FBBF24" stroke-width="3" />
      <line x1="-8" y1="${headCenterY - 34}" x2="8" y2="${headCenterY - 34}" stroke="#FBBF24" stroke-width="3" />
    `;
  } else if (actor.headwear === 'hood') {
    headwearSvg = `<path d="M -32 ${headCenterY + 18} C -36 ${headCenterY - 42} 22 ${headCenterY - 44} 30 ${headCenterY - 14} Q 6 ${headCenterY - 28} -22 ${headCenterY - 4} L -20 ${headCenterY + 22} Z" fill="${outfitShadow}" stroke="${inkColor}" stroke-width="2.6" stroke-linejoin="round" />`;
  } else if (actor.headwear === 'veil') {
    headwearSvg = `<path d="M -30 ${headCenterY + 28} C -32 ${headCenterY - 36} 24 ${headCenterY - 38} 26 ${headCenterY - 14} Q 0 ${headCenterY - 24} -18 ${headCenterY - 6} L -16 ${headCenterY + 32} Z" fill="${accent}" fill-opacity="0.88" stroke="${inkColor}" stroke-width="2.4" stroke-linejoin="round" />`;
  } else if (actor.headwear === 'crown') {
    headwearSvg = `<polygon points="-22,${headCenterY - 20} -24,${headCenterY - 40} -10,${headCenterY - 28} 0,${headCenterY - 44} 10,${headCenterY - 28} 22,${headCenterY - 40} 20,${headCenterY - 20}" fill="#FBBF24" stroke="${inkColor}" stroke-width="2.6" stroke-linejoin="round" />`;
  } else if (actor.headwear === 'hat') {
    headwearSvg = `<ellipse cx="0" cy="${headCenterY - 22}" rx="38" ry="7" fill="#78350F" stroke="${inkColor}" stroke-width="2.6" /><rect x="-18" y="${headCenterY - 42}" width="36" height="20" fill="#78350F" stroke="${inkColor}" stroke-width="2.6" />`;
  } else if (actor.headwear === 'helmet') {
    headwearSvg = `<circle cx="0" cy="${headCenterY - 2}" r="36" fill="#E2E8F0" fill-opacity="0.42" stroke="${inkColor}" stroke-width="2.6" />`;
  } else {
    headwearSvg = `<path d="M -30 ${headCenterY - 10} A 29 29 0 0 1 28 ${headCenterY - 14} Q 10 ${headCenterY - 24} -18 ${headCenterY - 12} Z" fill="${hair}" stroke="${inkColor}" stroke-width="2.6" stroke-linejoin="round" />`;
    if (actor.headwear === 'long') {
      headwearSvg += `<ellipse cx="${(-25 - hairBounce * 0.4).toFixed(1)}" cy="${headCenterY + 8}" rx="9" ry="25" transform="rotate(9 ${(-25 - hairBounce * 0.4).toFixed(1)} ${headCenterY + 8})" fill="${hair}" stroke="${inkColor}" stroke-width="2.4" />`;
    } else if (actor.headwear === 'bun') {
      headwearSvg += `<circle cx="-26" cy="${headCenterY - 22}" r="11" fill="${hair}" stroke="${inkColor}" stroke-width="2.4" />`;
    }
  }

  let photoHeadMarkup = '';
  let photoTorsoOverlay = '';
  if (useExactPhotoFace && presenterPhoto) {
    const srcW = Math.max(32, presenterPhoto.width || 512);
    const srcH = Math.max(32, presenterPhoto.height || 512);
    const lm = presenterPhoto.landmarks || {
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
    const faceWpx = Math.max(0.18, Math.min(0.85, lm.faceWidth)) * srcW;
    const faceHpx = Math.max(0.22, Math.min(0.9, lm.faceHeight)) * srcH;
    const headRx = 33;
    const headRy = 41;
    // Size image so full face + hair crown + chin fills the feathered portrait smoothly without distortion
    const faceFitScale = Math.max((headRx * 2 * 0.64) / Math.max(16, faceWpx), (headRy * 2 * 0.62) / Math.max(16, faceHpx));
    const coverScale = Math.max(faceFitScale, (headRx * 2.08) / srcW, (headRy * 2.08) / srcH);
    const imgW = srcW * coverScale;
    const imgH = srcH * coverScale;
    const imgX = -(Math.max(0.15, Math.min(0.85, lm.faceCenterX)) * imgW);
    const imgY = headCenterY - Math.max(0.15, Math.min(0.82, lm.faceCenterY - 0.04)) * imgH;
    const mouthRelX = Math.max(0.15, Math.min(0.85, lm.mouthCenterX)) * imgW + imgX;
    const mouthRelY = Math.max(0.2, Math.min(0.88, lm.mouthCenterY)) * imgH + imgY;
    const clipId = `presenterHeadClip_${actorIndex}`;
    const featherGradId = `presenterHeadFeatherGrad_${actorIndex}`;
    const featherMaskId = `presenterHeadFeatherMask_${actorIndex}`;
    const photoHeadWear =
      actor.headwear === 'crown' ||
      actor.headwear === 'hat' ||
      actor.headwear === 'helmet' ||
      actor.headwear === 'turban' ||
      actor.headwear === 'mitre'
        ? headwearSvg
        : '';

    photoHeadMarkup = `
      <g transform="scale(${dir}, 1)">
        <defs>
          <radialGradient id="${featherGradId}" cx="50%" cy="50%" r="50%">
            <stop offset="68%" stop-color="#FFFFFF" stop-opacity="1" />
            <stop offset="88%" stop-color="#FFFFFF" stop-opacity="0.92" />
            <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
          </radialGradient>
          <mask id="${featherMaskId}">
            <ellipse cx="0" cy="${headCenterY}" rx="${headRx}" ry="${headRy}" fill="url(#${featherGradId})" />
          </mask>
          <clipPath id="${clipId}">
            <ellipse cx="0" cy="${headCenterY}" rx="${headRx}" ry="${headRy}" />
          </clipPath>
        </defs>
        <ellipse cx="0" cy="${headCenterY + 3}" rx="${headRx - 1}" ry="${headRy - 1}" fill="#000000" fill-opacity="0.22" />
        <g clip-path="url(#${clipId})" mask="url(#${featherMaskId})">
          <image href="${presenterPhoto.dataUrl}" x="${imgX.toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="none" />
          ${
            mouthOpenVal > 0.45
              ? `<ellipse cx="${mouthRelX.toFixed(1)}" cy="${mouthRelY.toFixed(1)}" rx="5.0" ry="${(1.4 + (mouthOpenVal - 0.35) * 3.4).toFixed(1)}" fill="#4A0E14" fill-opacity="0.72" />`
              : ''
          }
        </g>
        ${photoHeadWear}
      </g>
    `;

    if (actor.costumePreset === 'exact-photo') {
      const chinPy = Math.min(srcH * 0.9, Math.max(faceHpx * 0.3, lm.faceCenterY * srcH + faceHpx * 0.48));
      const belowChin = srcH - chinPy;
      if (belowChin >= Math.max(24, faceHpx * 0.22)) {
        const torsoHeightLocal = 74;
        const torsoScale = Math.max(54 / Math.max(24, faceWpx * 1.85), torsoHeightLocal / belowChin);
        const tImgW = srcW * torsoScale;
        const tImgH = srcH * torsoScale;
        const tImgX = -(Math.max(0.15, Math.min(0.85, lm.faceCenterX)) * tImgW);
        const tImgY = shoulderLocalY - (chinPy / srcH) * tImgH;
        const torsoClipId = `presenterTorsoClip_${actorIndex}`;
        photoTorsoOverlay = `
          <g transform="scale(${dir}, 1)">
            <defs>
              <clipPath id="${torsoClipId}">
                <path d="M -22 ${shoulderLocalY + 2} Q 0 ${shoulderLocalY - 5} 22 ${shoulderLocalY + 2} L 25 4 Q 0 10 -25 4 Z" />
              </clipPath>
            </defs>
            <g clip-path="url(#${torsoClipId})">
              <image href="${presenterPhoto.dataUrl}" x="${tImgX.toFixed(1)}" y="${tImgY.toFixed(1)}" width="${tImgW.toFixed(1)}" height="${tImgH.toFixed(1)}" preserveAspectRatio="none" />
            </g>
          </g>
        `;
      }
    }
  }

  const torsoGradId = `torsoGrad_${actorIndex}`;
  const skinGradId = `skinGrad_${actorIndex}`;
  const torsoGradDefs = `
    <defs>
      <linearGradient id="${torsoGradId}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${outfitHighlight}" />
        <stop offset="50%" stop-color="${outfit}" />
        <stop offset="100%" stop-color="${outfitShadow}" />
      </linearGradient>
      <linearGradient id="${skinGradId}" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${skinShadow}" />
        <stop offset="55%" stop-color="${skin}" />
        <stop offset="100%" stop-color="${skinShadow}" />
      </linearGradient>
    </defs>
  `;

  const torsoGarmentSvg = isRobeOrDrape
    ? `
      ${torsoGradDefs}
      <path d="M -22 ${shoulderLocalY + 2} Q 0 ${shoulderLocalY - 5} 22 ${shoulderLocalY + 2} L ${(32 + clothFlutter * 0.35).toFixed(1)} 64 Q 0 72 ${(-32 - clothFlutter * 0.35).toFixed(1)} 64 Z" fill="url(#${torsoGradId})" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="${softStrokeWidth}" stroke-linejoin="round" />
      <polygon points="-22,${shoulderLocalY + 2} -6,${shoulderLocalY} -14,66 -31,64" fill="${outfitShadow}" fill-opacity="0.45" />
      ${actor.archetype === 'priest'
        ? `<rect x="-6" y="${shoulderLocalY + 4}" width="12" height="58" fill="#FBBF24" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.4" />
           <line x1="0" y1="${shoulderLocalY + 14}" x2="0" y2="${shoulderLocalY + 26}" stroke="#78350F" stroke-width="2.4" />
           <line x1="-4" y1="${shoulderLocalY + 18}" x2="4" y2="${shoulderLocalY + 18}" stroke="#78350F" stroke-width="2.4" />`
        : `<path d="M -18 ${shoulderLocalY + 4} L 20 56" stroke="${accent}" stroke-width="6" stroke-linecap="round" opacity="0.88" />`
      }
      <rect x="-25" y="-10" width="50" height="8" fill="${outfitStyle === 'drape' ? accent : '#78350F'}" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.5" />
    `
    : `
      ${torsoGradDefs}
      <path d="M -22 ${shoulderLocalY + 2} Q 0 ${shoulderLocalY - 5} 22 ${shoulderLocalY + 2} L 24 4 Q 0 10 -24 4 Z" fill="url(#${torsoGradId})" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="${softStrokeWidth}" stroke-linejoin="round" />
      <polygon points="-22,${shoulderLocalY + 2} -6,${shoulderLocalY} -9,6 -23,4" fill="${outfitShadow}" fill-opacity="0.38" />
      ${photoTorsoOverlay || (
        outfitStyle === 'suit'
          ? `<polygon points="-11,${shoulderLocalY} 0,${shoulderLocalY + 22} 11,${shoulderLocalY}" fill="#F8FAFC" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.3" />
             <polygon points="0,${shoulderLocalY + 8} -3,${shoulderLocalY + 34} 0,${shoulderLocalY + 40} 3,${shoulderLocalY + 34}" fill="${accent}" />`
          : outfitStyle === 'armor'
            ? `<rect x="-26" y="${shoulderLocalY - 2}" width="14" height="12" rx="4" fill="#94A3B8" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.6" />
               <rect x="12" y="${shoulderLocalY - 2}" width="14" height="12" rx="4" fill="#94A3B8" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.6" />`
            : `<path d="M -12 ${shoulderLocalY - 1} Q 0 ${shoulderLocalY + 12} 12 ${shoulderLocalY - 1} L 8 ${shoulderLocalY + 8} L -8 ${shoulderLocalY + 8} Z" fill="${accent}" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.4" stroke-linejoin="round" />`
      )}
      <rect x="-24" y="-10" width="48" height="7.5" fill="#1F2937" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.4" />
      <rect x="0" y="-10.5" width="8" height="8.5" fill="#D97706" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.2" />
    `;

  const bubbleSvg = actor.speechCue
    ? `<g transform="translate(${(x + walkDx).toFixed(1)}, ${(groundY - 246 * scale + bobY).toFixed(1)})">
        <rect x="-80" y="-16" width="160" height="31" rx="14" fill="#FFFDF7" stroke="${inkColor}" stroke-opacity="0.65" stroke-width="1.8" />
        <text x="0" y="4" text-anchor="middle" fill="#1E1A17" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="13" font-weight="700">${escapeXml(actor.speechCue.slice(0, 26))}</text>
      </g>`
    : '';

  return `
    <g transform="translate(${(x + walkDx).toFixed(1)}, ${groundY.toFixed(1)}) scale(${scale.toFixed(3)})">
      <ellipse cx="0" cy="4" rx="${(44 - Math.abs(bobY) * 0.5).toFixed(1)}" ry="11" fill="#000000" fill-opacity="0.25" />
      <g transform="translate(0, ${bobY.toFixed(1)}) scale(${dir}, 1)">
        ${isRobeOrDrape ? '' : `${buildArticulatedLegSvg(-9, -stridePhase, legLiftB, true)}${buildArticulatedLegSvg(9, stridePhase, legLiftA, false)}`}

        <g transform="translate(0, ${hipY}) rotate(${torsoLeanDeg.toFixed(2)}) scale(1, ${breathScaleY.toFixed(4)})">
          ${capeSvg}
          ${buildArticulatedArmSvg(-17, shoulderLocalY + 6, leftUpperDeg, leftElbowDeg, true, false)}

          ${torsoGarmentSvg}

          <g transform="translate(0, ${shoulderLocalY - 2}) rotate(${headTiltDeg.toFixed(2)})">
            <path d="M -7.5 -16 L 7.5 -16 C 8.5 -8 10 0 11 4 Q 0 8 -11 4 C -10 0 -8.5 -8 -7.5 -16 Z" fill="url(#${skinGradId})" stroke="${inkColor}" stroke-opacity="${softStrokeOpacity}" stroke-width="1.2" />
            ${
              useExactPhotoFace
                ? photoHeadMarkup
                : `<path d="M -26 ${headCenterY - 4} C -28 ${headCenterY - 34} 24 ${headCenterY - 36} 26 ${headCenterY - 6} C 28 ${headCenterY + 12} 20 ${headCenterY + 26} 6 ${headCenterY + 27} C -12 ${headCenterY + 28} -24 ${headCenterY + 16} -26 ${headCenterY - 4} Z" fill="${skin}" stroke="${inkColor}" stroke-width="2.8" stroke-linejoin="round" />
            <ellipse cx="-25" cy="${headCenterY + 2}" rx="5.5" ry="8.5" transform="rotate(-6 -25 ${headCenterY + 2})" fill="${skinShadow}" stroke="${inkColor}" stroke-width="2.2" />
            <ellipse cx="12" cy="${headCenterY + 6}" rx="6.5" ry="3.6" fill="#F472B6" fill-opacity="0.28" />
            <path d="M 15 ${headCenterY - 6} Q 22 ${headCenterY + 2} 16 ${headCenterY + 5}" fill="none" stroke="${inkColor}" stroke-opacity="0.65" stroke-width="2" stroke-linecap="round" />
            ${eyeMarkup}
            ${browMarkup}
            ${mouthMarkup}
            ${facialHairSvg}
            ${headwearSvg}`
            }
          </g>

          ${buildArticulatedArmSvg(15, shoulderLocalY + 7, rightUpperDeg, rightElbowDeg, false, true)}
        </g>
      </g>
    </g>
    ${bubbleSvg}
  `;
}

function renderStoryObjectSvg(
  obj: import('../src/types/pipeline.js').SceneStoryObject,
  width: number,
  height: number,
  animPhase: number,
  ink: string,
  accent: string
): string {
  const x = Math.round(Math.max(0.08, Math.min(0.92, obj.xNorm ?? 0.5)) * width);
  const y = Math.round(Math.max(0.18, Math.min(0.84, obj.yNorm ?? 0.6)) * height);
  const s = Math.max(0.6, Math.min(1.45, obj.scale ?? 1));
  const col = sanitizeHexColor(obj.color || '', accent);
  const theta = animPhase * Math.PI * 2;
  let inner = '';

  switch (obj.kind) {
    case 'oil-lamp': {
      const flk = (Math.sin(theta * 5) * 2.5).toFixed(1);
      inner = `
        <circle cx="0" cy="-48" r="46" fill="#FDE047" fill-opacity="0.34" />
        <ellipse cx="0" cy="26" rx="22" ry="6" fill="#D97706" stroke="${ink}" stroke-width="2.4" />
        <rect x="-4" y="-36" width="8" height="62" fill="#D97706" stroke="${ink}" stroke-width="2.4" />
        <ellipse cx="0" cy="-36" rx="20" ry="7" fill="#D97706" stroke="${ink}" stroke-width="2.4" />
        <ellipse cx="-16" cy="${(-46 + Number(flk) * 0.4).toFixed(1)}" rx="4" ry="8" fill="#FEF08A" />
        <ellipse cx="16" cy="${(-46 - Number(flk) * 0.4).toFixed(1)}" rx="4" ry="8" fill="#FEF08A" />
      `;
      break;
    }
    case 'church-altar':
      inner = `
        <rect x="-42" y="-10" width="84" height="38" fill="#E7E5E4" stroke="${ink}" stroke-width="2.4" />
        <rect x="-46" y="-16" width="92" height="10" fill="#FFFBEB" stroke="${ink}" stroke-width="2.4" />
        <line x1="0" y1="-58" x2="0" y2="-20" stroke="#FBBF24" stroke-width="4.5" stroke-linecap="round" />
        <line x1="-12" y1="-46" x2="12" y2="-46" stroke="#FBBF24" stroke-width="4.5" stroke-linecap="round" />
      `;
      break;
    case 'temple-gopuram':
      inner = `
        <rect x="-32" y="-22" width="64" height="22" fill="#9A3412" stroke="${ink}" stroke-width="2.2" />
        <rect x="-25" y="-44" width="50" height="22" fill="#9A3412" stroke="${ink}" stroke-width="2.2" />
        <rect x="-18" y="-66" width="36" height="22" fill="#9A3412" stroke="${ink}" stroke-width="2.2" />
        <circle cx="0" cy="-72" r="5" fill="#FBBF24" />
      `;
      break;
    case 'magic-aura': {
      const rot = (animPhase * 360).toFixed(1);
      const spokes = [0, 1, 2, 3, 4, 5]
        .map((k) => {
          const a = (k * Math.PI) / 3;
          return `<line x1="${(Math.cos(a) * 28).toFixed(1)}" y1="${(Math.sin(a) * 28).toFixed(1)}" x2="${(Math.cos(a) * 44).toFixed(1)}" y2="${(Math.sin(a) * 44).toFixed(1)}" stroke="${col}" stroke-width="2.6" />`;
        })
        .join('');
      inner = `
        <g transform="rotate(${rot})">
          <circle cx="0" cy="0" r="44" fill="none" stroke="${col}" stroke-width="2.6" />
          <circle cx="0" cy="0" r="28" fill="none" stroke="${col}" stroke-width="2.6" />
          ${spokes}
        </g>
      `;
      break;
    }
    case 'spirit-wisp': {
      const dx = (Math.cos(theta) * 12).toFixed(1);
      const dy = (Math.sin(theta * 2) * 10).toFixed(1);
      inner = `
        <g transform="translate(${dx}, ${dy})">
          <circle cx="0" cy="-10" r="48" fill="#A78BFA" fill-opacity="0.28" />
          <path d="M 0 -34 C 14 -34 18 -14 12 4 Q 6 20 0 32 Q -6 20 -12 4 C -18 -14 -14 -34 0 -34 Z" fill="#F5F3FF" fill-opacity="0.86" />
        </g>
      `;
      break;
    }
    case 'coconut-palm': {
      const sway = Math.sin(theta) * 7;
      const fronds = [-2, -1, 0, 1, 2]
        .map((f) => `<path d="M ${sway.toFixed(1)} -58 Q ${(sway + f * 20).toFixed(1)} -76 ${(sway + f * 32).toFixed(1)} ${-44 + Math.abs(f) * 6}" fill="none" stroke="#16A34A" stroke-width="4.5" stroke-linecap="round" />`)
        .join('');
      inner = `<path d="M 0 52 Q -12 0 ${sway.toFixed(1)} -58" fill="none" stroke="#78350F" stroke-width="8" stroke-linecap="round" />${fronds}`;
      break;
    }
    case 'houseboat': {
      const hx = (Math.sin(theta) * 18).toFixed(1);
      const hy = (Math.sin(theta * 2) * 4).toFixed(1);
      inner = `
        <g transform="translate(${hx}, ${hy})">
          <polygon points="-58,0 58,0 42,18 -42,18" fill="#78350F" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round" />
          <path d="M -34 -2 A 34 22 0 0 1 34 -2 Z" fill="#D97706" stroke="${ink}" stroke-width="2.4" />
        </g>
      `;
      break;
    }
    case 'campfire': {
      const flk = (Math.sin(theta * 4) * 4).toFixed(1);
      inner = `
        <circle cx="0" cy="-14" r="46" fill="#FB923C" fill-opacity="0.34" />
        <rect x="-24" y="4" width="48" height="8" fill="#78350F" stroke="${ink}" stroke-width="2" />
        <path d="M -16 4 Q -8 ${(-32 - Number(flk)).toFixed(1)} 0 ${(-40 + Number(flk)).toFixed(1)} Q 10 -28 16 4 Z" fill="#F97316" />
        <path d="M -8 4 Q 0 ${(-24 + Number(flk)).toFixed(1)} 8 4 Z" fill="#FEF08A" />
      `;
      break;
    }
    case 'rocket': {
      const lift = (Math.sin(theta) * 8).toFixed(1);
      inner = `
        <g transform="translate(0, ${lift})">
          <polygon points="-10,24 0,${(52 + Math.sin(theta * 5) * 7).toFixed(1)} 10,24" fill="#F97316" />
          <path d="M 0 -46 Q 18 -14 14 24 L -14 24 Q -18 -14 0 -46 Z" fill="#F8FAFC" stroke="${ink}" stroke-width="2.4" />
          <circle cx="0" cy="-8" r="6" fill="#DC2626" />
        </g>
      `;
      break;
    }
    case 'planet-ringed':
      inner = `
        <circle cx="0" cy="0" r="32" fill="${col}" stroke="${ink}" stroke-width="2.4" />
        <ellipse cx="0" cy="2" rx="56" ry="13" transform="rotate(-14 0 2)" fill="none" stroke="#FDE68A" stroke-width="4" />
      `;
      break;
    case 'dna-helix':
      inner = [-3, -2, -1, 0, 1, 2, 3]
        .map((i) => {
          const dy = i * 12;
          const off = (Math.sin(theta * 2 + i * 0.9) * 18).toFixed(1);
          const c2 = i % 2 === 0 ? '#38BDF8' : col;
          return `<line x1="${-Number(off)}" y1="${dy}" x2="${off}" y2="${dy}" stroke="#94A3B8" stroke-width="2" /><circle cx="${-Number(off)}" cy="${dy}" r="4.5" fill="${c2}" /><circle cx="${off}" cy="${dy}" r="4.5" fill="${c2}" />`;
        })
        .join('');
      break;
    case 'microscope':
      inner = `
        <rect x="-20" y="20" width="40" height="8" fill="#475569" stroke="${ink}" stroke-width="2" />
        <path d="M 0 20 Q 22 0 4 -26" fill="none" stroke="#CBD5E1" stroke-width="7" stroke-linecap="round" />
        <line x1="4" y1="-26" x2="-10" y2="-4" stroke="#38BDF8" stroke-width="5" stroke-linecap="round" />
      `;
      break;
    case 'gear-machine': {
      const rot = (animPhase * 360).toFixed(1);
      const spokes = [0, 1, 2, 3, 4, 5, 6, 7]
        .map((g) => {
          const a = (g * Math.PI) / 4;
          return `<line x1="${(Math.cos(a) * 22).toFixed(1)}" y1="${(Math.sin(a) * 22).toFixed(1)}" x2="${(Math.cos(a) * 32).toFixed(1)}" y2="${(Math.sin(a) * 32).toFixed(1)}" stroke="${col}" stroke-width="4" />`;
        })
        .join('');
      inner = `<g transform="rotate(${rot})"><circle cx="0" cy="0" r="24" fill="none" stroke="${col}" stroke-width="4" />${spokes}</g>`;
      break;
    }
    case 'bookshelf': {
      const cols = ['#DC2626', '#2563EB', '#059669', '#D97706', '#7C3AED'];
      const books = [0, 1]
        .flatMap((row) =>
          [0, 1, 2, 3, 4].map(
            (b) => `<rect x="${-30 + b * 12}" y="${-34 + row * 40}" width="10" height="30" fill="${cols[(b + row * 2) % cols.length]}" stroke="${ink}" stroke-width="1.5" />`
          )
        )
        .join('');
      inner = `<rect x="-38" y="-42" width="76" height="84" fill="#78350F" stroke="${ink}" stroke-width="2.4" />${books}`;
      break;
    }
    case 'royal-throne':
      inner = `
        <rect x="-24" y="-46" width="48" height="66" fill="#991B1B" stroke="#FBBF24" stroke-width="3.5" />
        <rect x="-28" y="4" width="56" height="16" fill="#FBBF24" stroke="${ink}" stroke-width="2" />
      `;
      break;
    case 'banyan-tree':
      inner = `
        <rect x="-10" y="-18" width="20" height="62" fill="#5C3A21" stroke="${ink}" stroke-width="2.2" />
        ${[-28, -18, 18, 28].map((rx) => `<line x1="${rx}" y1="-18" x2="${rx}" y2="42" stroke="#78350F" stroke-width="2.4" />`).join('')}
        <circle cx="-22" cy="-26" r="26" fill="#15803D" stroke="${ink}" stroke-width="2.2" />
        <circle cx="22" cy="-26" r="26" fill="#15803D" stroke="${ink}" stroke-width="2.2" />
        <circle cx="0" cy="-44" r="32" fill="#15803D" stroke="${ink}" stroke-width="2.2" />
      `;
      break;
    case 'lightning-storm':
      inner = `
        <circle cx="-16" cy="-24" r="20" fill="#475569" />
        <circle cx="12" cy="-26" r="24" fill="#475569" />
        <circle cx="32" cy="-20" r="16" fill="#475569" />
        ${Math.sin(theta * 4) > 0 ? `<polyline points="4,-10 -8,12 6,12 -6,36" fill="none" stroke="#FDE047" stroke-width="4" stroke-linejoin="round" />` : ''}
      `;
      break;
    case 'bridge-arch':
      inner = `<path d="M -64 24 L -64 -10 L 64 -10 L 64 24 L 36 24 A 36 36 0 0 0 -36 24 Z" fill="#94A3B8" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round" />`;
      break;
    case 'mountain-peak':
      inner = `
        <polygon points="-48,32 0,-44 48,32" fill="#64748B" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round" />
        <polygon points="-15,-20 0,-44 15,-20" fill="#F8FAFC" />
      `;
      break;
    case 'spice-vessel':
    default:
      inner = `
        <ellipse cx="0" cy="12" rx="24" ry="18" fill="#B45309" stroke="${ink}" stroke-width="2.4" />
        <circle cx="-6" cy="-4" r="9" fill="#F59E0B" />
        <circle cx="6" cy="-3" r="8" fill="#F59E0B" />
      `;
      break;
  }

  return `<g transform="translate(${x}, ${y}) scale(${s.toFixed(2)})">${inner}</g>`;
}

function renderAnimatedMotifsSvg(
  motifs: AnimatedVectorMotif[] | undefined,
  width: number,
  height: number,
  animPhase: number
): string {
  if (!motifs || motifs.length === 0) return '';
  const sx = width / 1280;
  const sy = height / 720;
  const sMin = Math.min(sx, sy);

  return motifs
    .slice(0, 6)
    .map((m, i) => {
      const speed = m.speed ?? 1;
      const amp = m.amplitude ?? 32;
      const t = animPhase * Math.PI * 2 * speed + i * 0.9;
      let dx = 0;
      let dy = 0;
      let scalePulse = 1;

      switch (m.motion) {
        case 'sway':
          dx = Math.sin(t) * amp * sx;
          dy = Math.cos(t * 0.5) * amp * 0.25 * sy;
          break;
        case 'orbit':
          dx = Math.cos(t) * amp * sx;
          dy = Math.sin(t) * amp * 0.65 * sy;
          break;
        case 'rise':
          dx = Math.sin(t) * amp * 0.4 * sx;
          dy = -((animPhase * speed) % 1) * amp * 2.0 * sy;
          break;
        case 'glide-x':
          dx = Math.sin(t) * amp * 1.5 * sx;
          dy = Math.sin(t * 0.5) * amp * 0.2 * sy;
          break;
        case 'pulse':
          scalePulse = 1 + 0.14 * Math.sin(t);
          break;
        case 'float':
        default:
          dx = Math.sin(t * 0.7) * amp * 0.45 * sx;
          dy = Math.sin(t) * amp * 0.65 * sy;
          break;
      }

      const op = Math.max(0.08, Math.min(0.85, m.opacity ?? 0.38)).toFixed(2);
      const fill = m.fill && m.fill !== 'none' ? sanitizeHexColor(m.fill, '#F59E0B') : 'none';
      const strokeAttr = m.stroke ? `stroke="${sanitizeHexColor(m.stroke, '#F8FAFC')}" stroke-width="${(2 * sMin).toFixed(1)}"` : '';
      const cx = ((m.cx ?? 640) * sx + dx).toFixed(1);
      const cy = ((m.cy ?? 320) * sy + dy).toFixed(1);

      if (m.shape === 'circle') {
        const r = Math.max(3, (m.r ?? 36) * sMin * scalePulse).toFixed(1);
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${strokeAttr} opacity="${op}" />`;
      }
      if (m.shape === 'ellipse') {
        const rx = Math.max(4, (m.rx ?? 80) * sx * scalePulse).toFixed(1);
        const ry = Math.max(4, (m.ry ?? 36) * sy * scalePulse).toFixed(1);
        return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" ${strokeAttr} opacity="${op}" />`;
      }
      if (m.shape === 'path' && m.dOrPoints) {
        return `<path d="${m.dOrPoints}" fill="${fill}" ${strokeAttr} opacity="${op}" transform="translate(${dx.toFixed(1)}, ${dy.toFixed(1)}) scale(${(sx * scalePulse).toFixed(3)}, ${(sy * scalePulse).toFixed(3)})" />`;
      }
      if (m.shape === 'polygon' && m.dOrPoints) {
        return `<polygon points="${m.dOrPoints}" fill="${fill}" ${strokeAttr} opacity="${op}" transform="translate(${dx.toFixed(1)}, ${dy.toFixed(1)}) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})" />`;
      }
      return '';
    })
    .join('');
}

function renderEnvironmentEffectSvg(
  effect: AnimationEffectType | undefined,
  width: number,
  height: number,
  animPhase: number,
  accent: string,
  seed: number
): string {
  if (!effect) return '';
  const theta = animPhase * Math.PI * 2;
  switch (effect) {
    case 'rain-streaks':
      return Array.from({ length: 34 }, (_, i) => {
        const px = Math.round(((i * 97 + seed * 43 + animPhase * width * 0.35) % (width + 80)) - 40);
        const py = Math.round(((i * 73 + animPhase * height * 2.4) % (height + 80)) - 40);
        return `<line x1="${px}" y1="${py}" x2="${px - 10}" y2="${py + 26}" stroke="#BAE6FD" stroke-opacity="0.34" stroke-width="1.5" />`;
      }).join('');
    case 'ember-sparks':
      return Array.from({ length: 22 }, (_, i) => {
        const rx = Math.round(((Math.sin(i * 1.3 + theta) * 0.04 + ((i * 0.173) % 1)) * width) % width);
        const ry = Math.round((1 - ((animPhase + i * 0.09) % 1)) * height);
        const r = (1.6 + (i % 3) * 1.4).toFixed(1);
        return `<circle cx="${rx}" cy="${ry}" r="${r}" fill="${i % 2 === 0 ? accent : '#FDBA74'}" fill-opacity="0.72" />`;
      }).join('');
    case 'mist-drift':
      return Array.from({ length: 4 }, (_, i) => {
        const x = Math.round((((animPhase + i * 0.25) % 1.2) - 0.1) * width);
        const y = Math.round(height * (0.56 + i * 0.1));
        return `<ellipse cx="${x}" cy="${y}" rx="${Math.round(width * 0.28)}" ry="${Math.round(height * 0.09)}" fill="#E2E8F0" fill-opacity="0.14" />`;
      }).join('');
    case 'water-ripples':
      return Array.from({ length: 6 }, (_, i) => {
        const cyc = (animPhase + i * 0.17) % 1;
        const cx = Math.round(width * (0.18 + ((i * 0.19) % 0.68)));
        const cy = Math.round(height * (0.69 + (i % 3) * 0.07));
        return `<ellipse cx="${cx}" cy="${cy}" rx="${Math.round(20 + cyc * 95)}" ry="${Math.round(6 + cyc * 22)}" fill="none" stroke="#7DD3FC" stroke-opacity="${((1 - cyc) * 0.42).toFixed(2)}" stroke-width="1.6" />`;
      }).join('');
    case 'circuit-pulses':
      return Array.from({ length: 5 }, (_, i) => {
        const y = Math.round(height * (0.18 + i * 0.16));
        const px = Math.round(((animPhase + i * 0.23) % 1) * width);
        return `<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="${accent}" stroke-opacity="0.22" stroke-width="1.2" /><circle cx="${px}" cy="${y}" r="4.5" fill="${accent}" fill-opacity="0.82" />`;
      }).join('');
    case 'sunbeams':
    case 'starfield':
    case 'fireflies':
    default:
      return Array.from({ length: 16 }, (_, i) => {
        const mx = Math.round((((i + animPhase) / 16) * (width + 40)) % (width + 40)) - 20;
        const my = Math.round(height * (0.28 + ((i * 0.13) % 0.56)) + Math.sin(theta * 2 + i) * 16);
        const ma = (0.3 + 0.55 * Math.abs(Math.sin(theta * 2 + i * 1.4))).toFixed(2);
        return `<circle cx="${mx}" cy="${my}" r="${(2 + (i % 3) * 1.2).toFixed(1)}" fill="${i % 2 === 0 ? accent : '#FEF9C3'}" fill-opacity="${ma}" />`;
      }).join('');
  }
}

export function buildCharacter3dSceneSvg(params: KeyframeSvgParams): string {
  const {
    scene,
    aspectRatio,
    colorPalette,
    characterScene,
    animPhase = 0.25,
    transparentBg = false,
  } = params;

  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const plan = sanitizeCharacterScene(characterScene, colorPalette[2] || '#F59E0B', scene.sceneNumber);

  const isCgiDramatic = plan.drawingStyle === 'cinematic-cgi';
  const isClay = plan.drawingStyle === 'clay-3d';
  const isNight = plan.timeOfDay === 'night';
  const isDawn = plan.timeOfDay === 'dawn';
  const isGolden = plan.timeOfDay === 'golden-hour';

  const skyTop = isCgiDramatic ? '#121B29' : isNight ? '#090F24' : isGolden ? '#F97316' : isDawn ? '#6366F1' : '#38BDF8';
  const skyMid = isCgiDramatic ? '#1D293B' : isNight ? '#162241' : isGolden ? '#FDBA74' : isDawn ? '#F9A8D4' : '#BAE6FD';
  const skyBottom = isCgiDramatic ? '#27354A' : isNight ? '#253558' : isGolden ? '#FEF08A' : isDawn ? '#FDE68A' : '#FEF9C3';
  const ink = isCgiDramatic ? '#CBD5E1' : '#1E1815';
  const accent = sanitizeHexColor(colorPalette[2], '#F59E0B');

  const theta = animPhase * Math.PI * 2;
  const horizonY = Math.round(height * 0.65);
  const orbX = Math.round(width * 0.75 + Math.sin(theta) * 14);
  const orbY = Math.round(height * (isGolden ? 0.42 : 0.24));
  const orbR = Math.round(Math.min(width, height) * (isGolden ? 0.11 : 0.075));

  const groundTop =
    plan.setting === 'harbor'
      ? isNight ? '#0C4A6E' : isGolden ? '#0369A1' : '#0284C7'
      : plan.setting === 'cosmos'
        ? '#1E293B'
        : isCgiDramatic
          ? '#243247'
          : isNight
            ? '#1E293B'
            : '#D6C7A3';
  const groundBot =
    plan.setting === 'harbor'
      ? isNight ? '#082F49' : '#0369A1'
      : plan.setting === 'cosmos'
        ? '#0B1020'
        : isCgiDramatic
          ? '#161F2E'
          : isNight
            ? '#0F172A'
            : '#B8A67D';

  const hillFar = isCgiDramatic ? '#283649' : isNight ? '#1E2B48' : isGolden ? '#B45309' : '#64748B';
  const hillMidTop = isCgiDramatic ? '#33455C' : isNight ? '#1D2942' : '#4D7C0F';
  const hillMidBot = isCgiDramatic ? '#1E293B' : isNight ? '#0F172A' : '#365314';

  const groundY = height * (aspectRatio === '16:9' ? 0.84 : 0.78);
  const actorScale = aspectRatio === '16:9' ? 1.05 : 0.92;

  // Volumetric sun/moon beams (periodic sway)
  const beamsSvg = Array.from({ length: 4 }, (_, b) => {
    const beamShift = Math.round(Math.sin(theta + b * 1.4) * 24);
    const bx1 = orbX - 18 + b * 14;
    const bx2 = orbX + 26 + b * 14;
    const bx3 = Math.round(orbX - width * 0.42 + b * 145 + beamShift);
    const bx4 = Math.round(orbX - width * 0.56 + b * 145 + beamShift);
    const beamFill = isNight ? '#E2E8F0' : '#FFFBEB';
    const beamOp = isNight ? '0.04' : '0.09';
    return `<polygon points="${bx1},${orbY} ${bx2},${orbY} ${bx3},${Math.round(height * 0.85)} ${bx4},${Math.round(height * 0.85)}" fill="${beamFill}" fill-opacity="${beamOp}" />`;
  }).join('');

  // Seamless periodic sky details (stars/planet or evenly tiled drifting clouds + birds)
  let skyDetailsSvg = '';
  if (isNight || plan.setting === 'cosmos') {
    const starSpacing = Math.ceil((width + 60) / 36);
    const stars = Array.from({ length: 36 }, (_, i) => {
      const sx = Math.round((i * 173 + animPhase * starSpacing) % width);
      const sy = Math.round((i * 97) % (height * 0.6));
      const r = (1.2 + (i % 3) * 1.0).toFixed(1);
      const tw = (0.35 + 0.65 * Math.abs(Math.sin(theta * 2 + i))).toFixed(2);
      return `<circle cx="${sx}" cy="${sy}" r="${r}" fill="#FEF9C3" fill-opacity="${tw}" />`;
    }).join('');
    const planet =
      plan.setting === 'cosmos'
        ? `<circle cx="${Math.round(width * 0.24)}" cy="${Math.round(height * 0.28)}" r="46" fill="${accent}" fill-opacity="0.88" stroke="${ink}" stroke-width="2.5" />
           <ellipse cx="${Math.round(width * 0.24)}" cy="${Math.round(height * 0.28) + 4}" rx="86" ry="18" transform="rotate(-12 ${Math.round(width * 0.24)} ${Math.round(height * 0.28) + 4})" fill="none" stroke="#FDE68A" stroke-width="5" />`
        : '';
    skyDetailsSvg = stars + planet;
  } else {
    const cloudFill = isCgiDramatic ? '#E2E8F0' : isGolden ? '#FFF7ED' : '#FFFFFF';
    const cloudOp = isCgiDramatic ? '0.2' : isGolden ? '0.78' : '0.88';
    const cloudStroke = isClay ? '' : `stroke="${ink}" stroke-opacity="0.32" stroke-width="1.4"`;
    const cloudSpacing = (width + 260) / 4;
    const clouds = Array.from({ length: 4 }, (_, c) => {
      const cx = Math.round(((c + animPhase) * cloudSpacing) % (width + 260)) - 130;
      const cy = Math.round(height * (0.14 + (c % 2) * 0.085));
      return `<g opacity="${cloudOp}">
        <ellipse cx="${cx + 28}" cy="${cy + 8}" rx="52" ry="18" fill="${cloudFill}" ${cloudStroke} />
        <circle cx="${cx + 6}" cy="${cy}" r="22" fill="${cloudFill}" ${cloudStroke} />
        <circle cx="${cx + 30}" cy="${cy - 8}" r="28" fill="${cloudFill}" ${cloudStroke} />
        <circle cx="${cx + 54}" cy="${cy + 1}" r="21" fill="${cloudFill}" ${cloudStroke} />
      </g>`;
    }).join('');

    const birds = Array.from({ length: 3 }, (_, b) => {
      const bx = Math.round(width * (0.28 + b * 0.07) + Math.sin(theta) * 28);
      const by = Math.round(height * (0.22 + (b % 2) * 0.05) + Math.sin(theta * 2 + b) * 6);
      const wing = Math.sin(theta * 5 + b * 1.3) * 6;
      return `<path d="M ${bx - 10} ${(by - wing).toFixed(1)} Q ${bx - 4} ${by - 4} ${bx} ${by} Q ${bx + 4} ${by - 4} ${bx + 10} ${(by - wing).toFixed(1)}" fill="none" stroke="${ink}" stroke-opacity="0.68" stroke-width="2" stroke-linecap="round" />`;
    }).join('');
    skyDetailsSvg = clouds + birds;
  }

  // Setting-specific richly detailed landmarks
  let landmarkSvg = '';
  if (plan.setting === 'harbor') {
    const palms = [0, 1]
      .map((pIdx) => {
        const px = Math.round(width * (0.14 + pIdx * 0.08));
        const py = horizonY - 2;
        const sway = Math.sin(theta + pIdx) * 6;
        const leafColor = isNight ? '#14532D' : '#16A34A';
        const fronds = [-2, -1, 0, 1, 2]
          .map(
            (f) =>
              `<path d="M ${(px + sway).toFixed(1)} ${py - 88} Q ${(px + sway + f * 18).toFixed(1)} ${py - 102} ${(px + sway + f * 28).toFixed(1)} ${py - 74 + Math.abs(f) * 6}" fill="none" stroke="${leafColor}" stroke-width="4" stroke-linecap="round" />`
          )
          .join('');
        return `<path d="M ${px} ${py} Q ${px - 10} ${py - 48} ${(px + sway).toFixed(1)} ${py - 88}" fill="none" stroke="#78350F" stroke-width="7" stroke-linecap="round" />${fronds}`;
      })
      .join('');

    const boatX = Math.round(width * 0.72 + Math.sin(theta) * 24);
    const boatY = Math.round(horizonY + 4 + Math.sin(theta * 2) * 5);
    const boatTilt = (Math.cos(theta * 2) * 2.1).toFixed(2);
    const sailBulge = 14 + Math.sin(theta * 3) * 4;
    const flagWave = Math.sin(theta * 4) * 5;

    landmarkSvg = `
      ${palms}
      <g transform="translate(${boatX}, ${boatY}) rotate(${boatTilt})">
        <line x1="0" y1="-108" x2="0" y2="6" stroke="${ink}" stroke-width="3.5" stroke-linecap="round" />
        <path d="M 2 -100 Q ${(38 + sailBulge).toFixed(1)} -54 48 -8 L 2 -12 Z" fill="${isNight ? '#CBD5E1' : '#FFFBEB'}" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round" />
        <path d="M -2 -88 Q ${(-28 - sailBulge * 0.4).toFixed(1)} -48 -36 -12 L -2 -12 Z" fill="${accent}" fill-opacity="0.9" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round" />
        <path d="M 0 -108 Q 14 ${(-112 + flagWave).toFixed(1)} 28 ${(-105 - flagWave * 0.6).toFixed(1)} L 0 -100 Z" fill="${accent}" />
        <polygon points="-64,-2 66,-2 44,24 -42,24" fill="#78350F" stroke="${ink}" stroke-width="2.8" stroke-linejoin="round" />
        <rect x="-44" y="12" width="88" height="9" fill="#451A03" />
      </g>
    `;
  } else if (plan.setting === 'palace' || plan.setting === 'temple' || plan.setting === 'city') {
    const bx = Math.round(width * 0.61);
    const by = horizonY + 2;
    const bw = Math.round(width * 0.31);
    const wallFill = isCgiDramatic ? '#334155' : '#EDE0C8';
    const roofFill = plan.setting === 'city' ? '#475569' : '#9A3412';
    const winFill = isNight || isGolden ? '#FDE047' : '#334155';
    const windows = [0, 1, 2]
      .map((w) => {
        const wx = Math.round(bx + 22 + w * (bw * 0.3));
        const wy = by - 74;
        const flicker = isNight || isGolden ? (0.24 + 0.14 * Math.sin(theta * 4 + w)).toFixed(2) : '0';
        const glow =
          isNight || isGolden
            ? `<circle cx="${wx + 13}" cy="${wy + 24}" r="34" fill="#FDE047" fill-opacity="${flicker}" />`
            : '';
        return `${glow}<rect x="${wx}" y="${wy}" width="26" height="46" rx="13" fill="${winFill}" stroke="${ink}" stroke-width="2.4" />`;
      })
      .join('');

    landmarkSvg = `
      <rect x="${bx}" y="${by - 108}" width="${bw}" height="114" fill="${wallFill}" stroke="${ink}" stroke-width="2.8" />
      <polygon points="${bx - 22},${by - 108} ${Math.round(bx + bw * 0.5)},${by - 166} ${bx + bw + 22},${by - 108}" fill="${roofFill}" stroke="${ink}" stroke-width="2.8" stroke-linejoin="round" />
      <polygon points="${Math.round(bx + bw * 0.28)},${by - 134} ${Math.round(bx + bw * 0.5)},${by - 178} ${Math.round(bx + bw * 0.72)},${by - 134}" fill="${accent}" stroke="${ink}" stroke-width="2.8" stroke-linejoin="round" />
      ${windows}
    `;
  } else if (plan.setting === 'forest') {
    const leafMain = isCgiDramatic ? '#059669' : isNight ? '#14532D' : '#16A34A';
    const leafLight = isCgiDramatic ? '#34D399' : isNight ? '#166534' : '#4ADE80';
    landmarkSvg = Array.from({ length: 5 }, (_, t) => {
      const tx = Math.round(width * (0.08 + t * 0.22));
      const sway = Math.sin(theta + t * 1.1) * 7;
      return `
        <polygon points="${tx - 9},${horizonY + 8} ${tx - 5},${horizonY - 82} ${tx + 5},${horizonY - 82} ${tx + 9},${horizonY + 8}" fill="#5C3A21" stroke="${ink}" stroke-width="2.4" />
        <circle cx="${(tx + sway - 16).toFixed(1)}" cy="${horizonY - 82}" r="26" fill="${leafMain}" stroke="${ink}" stroke-width="2.4" />
        <circle cx="${(tx + sway + 18).toFixed(1)}" cy="${horizonY - 80}" r="24" fill="${leafMain}" stroke="${ink}" stroke-width="2.4" />
        <circle cx="${(tx + sway).toFixed(1)}" cy="${horizonY - 102}" r="30" fill="${leafMain}" stroke="${ink}" stroke-width="2.4" />
        <circle cx="${(tx + sway + 4).toFixed(1)}" cy="${horizonY - 108}" r="17" fill="${leafLight}" fill-opacity="0.45" />
      `;
    }).join('');
  } else if (plan.setting === 'workshop' || plan.setting === 'classroom') {
    const boardX = Math.round(width * 0.54);
    const boardY = Math.round(height * 0.22);
    const boardW = Math.round(width * 0.36);
    const boardH = Math.round(height * 0.3);
    const swingDeg = (Math.sin(theta) * 3.5).toFixed(2);
    const gearX = Math.round(boardX + boardW * 0.28);
    const gearY = Math.round(boardY + boardH * 0.5);
    const gearRot = (animPhase * 360).toFixed(1);
    const teeth = Array.from({ length: 6 }, (_, g) => {
      const a = (g * Math.PI) / 3;
      return `<line x1="${(Math.cos(a) * 20).toFixed(1)}" y1="${(Math.sin(a) * 20).toFixed(1)}" x2="${(Math.cos(a) * 32).toFixed(1)}" y2="${(Math.sin(a) * 32).toFixed(1)}" stroke="#F8FAFC" stroke-opacity="0.65" stroke-width="2.4" />`;
    }).join('');

    landmarkSvg = `
      <g transform="translate(${Math.round(boardX + boardW * 0.5)}, 0) rotate(${swingDeg})">
        <line x1="0" y1="0" x2="0" y2="${boardY - 24}" stroke="${ink}" stroke-width="3" />
        <polygon points="-22,${boardY - 6} 22,${boardY - 6} 10,${boardY - 24} -10,${boardY - 24}" fill="${accent}" stroke="${ink}" stroke-width="2.6" />
        <circle cx="0" cy="${boardY + 40}" r="160" fill="#FDE047" fill-opacity="0.14" />
      </g>
      <rect x="${boardX}" y="${boardY}" width="${boardW}" height="${boardH}" fill="#1E293B" stroke="#78350F" stroke-width="6" />
      <g transform="translate(${gearX}, ${gearY}) rotate(${gearRot})">
        <circle cx="0" cy="0" r="26" fill="none" stroke="#F8FAFC" stroke-opacity="0.65" stroke-width="2.4" />
        ${teeth}
      </g>
      <line x1="${Math.round(boardX + boardW * 0.52)}" y1="${Math.round(boardY + boardH * 0.34)}" x2="${Math.round(boardX + boardW * 0.86)}" y2="${Math.round(boardY + boardH * 0.34)}" stroke="#F8FAFC" stroke-opacity="0.5" stroke-width="2.2" />
      <line x1="${Math.round(boardX + boardW * 0.52)}" y1="${Math.round(boardY + boardH * 0.54)}" x2="${Math.round(boardX + boardW * 0.8)}" y2="${Math.round(boardY + boardH * 0.54)}" stroke="#F8FAFC" stroke-opacity="0.5" stroke-width="2.2" />
      <line x1="${Math.round(boardX + boardW * 0.52)}" y1="${Math.round(boardY + boardH * 0.72)}" x2="${Math.round(boardX + boardW * 0.74)}" y2="${Math.round(boardY + boardH * 0.72)}" stroke="#F8FAFC" stroke-opacity="0.5" stroke-width="2.2" />
    `;
  } else if (plan.setting === 'church') {
    const cx = Math.round(width * 0.62);
    const cy = horizonY + 4;
    const cw = Math.round(width * 0.28);
    const bellSway = (Math.sin(theta * 2) * 8).toFixed(1);
    landmarkSvg = `
      <rect x="${cx}" y="${cy - 122}" width="${cw}" height="126" fill="${isCgiDramatic ? '#334155' : '#FAF5EB'}" stroke="${ink}" stroke-width="2.8" />
      <polygon points="${cx - 12},${cy - 122} ${Math.round(cx + cw / 2)},${cy - 188} ${cx + cw + 12},${cy - 122}" fill="#7C2D12" stroke="${ink}" stroke-width="2.8" stroke-linejoin="round" />
      <line x1="${Math.round(cx + cw / 2)}" y1="${cy - 216}" x2="${Math.round(cx + cw / 2)}" y2="${cy - 184}" stroke="#FBBF24" stroke-width="5" stroke-linecap="round" />
      <line x1="${Math.round(cx + cw / 2) - 10}" y1="${cy - 204}" x2="${Math.round(cx + cw / 2) + 10}" y2="${cy - 204}" stroke="#FBBF24" stroke-width="5" stroke-linecap="round" />
      <circle cx="${Math.round(cx + cw / 2)}" cy="${cy - 134}" r="12" fill="#FDE047" fill-opacity="0.4" />
      <g transform="translate(${Math.round(cx + cw / 2)}, ${cy - 136}) rotate(${bellSway})">
        <path d="M -8 0 L 8 0 L 11 14 L -11 14 Z" fill="#D97706" stroke="${ink}" stroke-width="2" />
      </g>
      <path d="M ${Math.round(cx + cw / 2) - 22} ${cy} L ${Math.round(cx + cw / 2) - 22} ${cy - 64} A 22 22 0 0 1 ${Math.round(cx + cw / 2) + 22} ${cy - 64} L ${Math.round(cx + cw / 2) + 22} ${cy} Z" fill="#78350F" stroke="${ink}" stroke-width="2.6" />
    `;
  } else if (plan.setting === 'village') {
    const huts = [0, 1]
      .map((h) => {
        const hx = Math.round(width * (0.58 + h * 0.2));
        const hy = horizonY + 4;
        return `
          <rect x="${hx}" y="${hy - 62}" width="96" height="62" fill="#F5E6CA" stroke="${ink}" stroke-width="2.6" />
          <polygon points="${hx - 14},${hy - 62} ${hx + 48},${hy - 110} ${hx + 110},${hy - 62}" fill="#B45309" stroke="${ink}" stroke-width="2.6" stroke-linejoin="round" />
          <rect x="${hx + 34}" y="${hy - 40}" width="24" height="40" fill="#78350F" stroke="${ink}" stroke-width="2.2" />
        `;
      })
      .join('');
    landmarkSvg = huts;
  } else if (plan.setting === 'mountain') {
    landmarkSvg = [0, 1, 2]
      .map((m) => {
        const mx = Math.round(width * (0.18 + m * 0.3));
        const mh = 170 + (m % 2) * 55;
        return `
          <polygon points="${mx - 140},${horizonY + 12} ${mx},${horizonY - mh} ${mx + 140},${horizonY + 12}" fill="${isNight ? '#334155' : '#64748B'}" stroke="${ink}" stroke-width="2.6" stroke-linejoin="round" />
          <polygon points="${mx - 42},${horizonY - Math.round(mh * 0.68)} ${mx},${horizonY - mh} ${mx + 42},${horizonY - Math.round(mh * 0.68)}" fill="#F8FAFC" />
        `;
      })
      .join('');
  } else if (plan.setting === 'laboratory') {
    const lx = Math.round(width * 0.56);
    const ly = horizonY - 2;
    const lw = Math.round(width * 0.34);
    const bubbleY = (-12 - (animPhase * 22)).toFixed(1);
    landmarkSvg = `
      <rect x="${lx}" y="${ly - 52}" width="${lw}" height="56" fill="#475569" stroke="${ink}" stroke-width="2.6" />
      <rect x="${lx + 24}" y="${ly - 122}" width="110" height="66" rx="6" fill="#0F172A" stroke="#94A3B8" stroke-width="3" />
      <polyline points="${lx + 36},${ly - 88} ${lx + 56},${ly - 102} ${lx + 76},${ly - 78} ${lx + 96},${ly - 96} ${lx + 118},${ly - 88}" fill="none" stroke="#38BDF8" stroke-width="2.8" />
      <g transform="translate(${lx + lw - 62}, ${ly - 54})">
        <path d="M -6 -32 L 6 -32 L 18 0 L -18 0 Z" fill="#38BDF8" fill-opacity="0.72" stroke="${ink}" stroke-width="2.2" />
        <circle cx="0" cy="${bubbleY}" r="3.5" fill="#E0F2FE" />
      </g>
    `;
  }

  // Terrain details: water specular + seamless rolling wave crests OR swaying grass tufts + atmospheric motes
  let terrainDetailSvg = '';
  if (plan.setting === 'harbor') {
    const specColor = isNight ? '#FEF9C3' : '#FDE047';
    const specs = Array.from({ length: 5 }, (_, s) => {
      const sy = Math.round(height * (0.74 + s * 0.045));
      const sw = Math.round(80 - s * 8 + Math.sin(theta * 3 + s) * 14);
      return `<ellipse cx="${orbX}" cy="${sy}" rx="${sw}" ry="3.5" fill="${specColor}" fill-opacity="${isNight ? '0.22' : '0.34'}" />`;
    }).join('');
    const waveSpacing = (width + 140) / 8;
    const waves = Array.from({ length: 8 }, (_, w) => {
      const wx = Math.round(((w + animPhase) * waveSpacing) % (width + 140)) - 70;
      const wy = Math.round(height * (0.77 + (w % 3) * 0.055));
      return `<path d="M ${wx} ${wy} Q ${wx + 24} ${wy - 7} ${wx + 52} ${wy}" fill="none" stroke="#E0F2FE" stroke-opacity="0.55" stroke-width="2.2" stroke-linecap="round" />`;
    }).join('');
    terrainDetailSvg = specs + waves;
  } else {
    const perspLines = Array.from({ length: 7 }, (_, pIdx) => {
      const topX = Math.round(width * (0.2 + pIdx * 0.1));
      const botX = Math.round(width * (-0.1 + pIdx * 0.2));
      return `<line x1="${topX}" y1="${Math.round(height * 0.7)}" x2="${botX}" y2="${height}" stroke="${ink}" stroke-opacity="0.14" stroke-width="1.4" />`;
    }).join('');
    const tufts = Array.from({ length: 12 }, (_, g) => {
      const gx = Math.round(width * (0.05 + g * 0.085));
      const gy = Math.round(height * (0.78 + (g % 3) * 0.055));
      const gSway = Math.sin(theta * 2 + g) * 4;
      return `<path d="M ${gx} ${gy} Q ${(gx - 3 + gSway).toFixed(1)} ${gy - 8} ${(gx - 5 + gSway).toFixed(1)} ${gy - 16} M ${gx + 5} ${gy} Q ${(gx + 7 + gSway).toFixed(1)} ${gy - 7} ${(gx + 10 + gSway).toFixed(1)} ${gy - 14}" fill="none" stroke="${ink}" stroke-opacity="0.55" stroke-width="2" stroke-linecap="round" />`;
    }).join('');
    terrainDetailSvg = perspLines + tufts;
  }

  const storyObjectsSvg = Array.isArray(plan.storyObjects)
    ? plan.storyObjects
        .slice(0, 4)
        .map((obj) => renderStoryObjectSvg(obj, width, height, animPhase, ink, accent))
        .join('')
    : '';

  const motifsSvg = renderAnimatedMotifsSvg(params.animationPlan?.animatedMotifs, width, height, animPhase);

  const motesSvg = params.animationPlan?.environmentEffect
    ? renderEnvironmentEffectSvg(params.animationPlan.environmentEffect, width, height, animPhase, accent, scene.sceneNumber)
    : Array.from({ length: 14 }, (_, m) => {
        const moteSpacing = (width + 40) / 14;
        const mx = Math.round(((m + animPhase) * moteSpacing) % (width + 40)) - 20;
        const my = Math.round(height * (0.35 + ((m * 0.13) % 0.52)) + Math.sin(theta * 2 + m) * 16);
        const ma = (0.25 + 0.5 * Math.abs(Math.sin(theta + m * 1.7))).toFixed(2);
        const mColor = isNight || isGolden ? '#FDE047' : '#FFFFFF';
        return `<circle cx="${mx}" cy="${my}" r="${(1.8 + (m % 2) * 1.3).toFixed(1)}" fill="${mColor}" fill-opacity="${ma}" />`;
      }).join('');

  const presenterPhotoOpts: PresenterPhotoRenderOpts | undefined =
    params.presenterPhotoDataUrl && params.presenterPhotoDataUrl.startsWith('data:image/')
      ? {
          dataUrl: params.presenterPhotoDataUrl,
          width: params.presenterPhotoWidth || 512,
          height: params.presenterPhotoHeight || 512,
          landmarks: params.presenterFaceLandmarks,
        }
      : undefined;

  const actorsMarkup = plan.characters
    .slice(0, 2)
    .map((actor, idx) => {
      const x = width * (actor.poseX || (idx === 0 ? 0.34 : 0.66));
      return renderCharacterSvgActor(
        actor,
        x,
        groundY,
        actorScale,
        animPhase,
        ink,
        accent,
        idx,
        idx === 0 ? presenterPhotoOpts : undefined
      );
    })
    .join('\n');

  const safeBadge = escapeXml(`SCENE ${String(scene.sceneNumber).padStart(2, '0')} · ${scene.title.slice(0, 40)}`);
  const safeStatVal = escapeXml((scene.keyStatValue || '').slice(0, 18));
  const safeStatLbl = escapeXml((scene.keyStatLabel || '').slice(0, 24).toUpperCase());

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
      <stop offset="55%" stop-color="${skyMid}" />
      <stop offset="100%" stop-color="${skyBottom}" />
    </linearGradient>
    <linearGradient id="midHillGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${hillMidTop}" />
      <stop offset="100%" stop-color="${hillMidBot}" />
    </linearGradient>
    <linearGradient id="groundGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${groundTop}" />
      <stop offset="100%" stop-color="${groundBot}" />
    </linearGradient>
    <radialGradient id="orbHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${isNight ? '#FEF9C3' : accent}" stop-opacity="0.45" />
      <stop offset="50%" stop-color="${isNight ? '#94A3B8' : accent}" stop-opacity="0.12" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="sceneVig" cx="50%" cy="50%" r="72%">
      <stop offset="45%" stop-color="#0F172A" stop-opacity="0" />
      <stop offset="100%" stop-color="#0F172A" stop-opacity="0.32" />
    </radialGradient>
  </defs>
  ${
    transparentBg
      ? ''
      : `<rect width="${width}" height="${height}" fill="url(#skyGrad)" />
  <circle cx="${orbX}" cy="${orbY}" r="${Math.round(orbR * 4)}" fill="url(#orbHalo)" />
  ${beamsSvg}
  <circle cx="${orbX}" cy="${orbY}" r="${orbR}" fill="${isNight ? '#FEF9C3' : isGolden ? '#FDE047' : '#FFFBEB'}" ${isClay ? '' : `stroke="${ink}" stroke-opacity="0.45" stroke-width="2"`} />
  ${skyDetailsSvg}
  <path d="M 0 ${horizonY} Q ${Math.round(width * 0.18)} ${horizonY - 120} ${Math.round(width * 0.44)} ${horizonY - 40} Q ${Math.round(width * 0.72)} ${horizonY - 130} ${width} ${horizonY - 50} L ${width} ${height} L 0 ${height} Z" fill="${hillFar}" />
  <path d="M 0 ${horizonY + 8} Q ${Math.round(width * 0.28)} ${horizonY - 68} ${Math.round(width * 0.54)} ${horizonY - 12} Q ${Math.round(width * 0.8)} ${horizonY + 26} ${width} ${horizonY - 46} L ${width} ${height} L 0 ${height} Z" fill="url(#midHillGrad)" ${isClay ? '' : `stroke="${ink}" stroke-opacity="0.5" stroke-width="2.2"`} />
  ${landmarkSvg}
  <path d="M 0 ${Math.round(height * 0.71)} Q ${Math.round(width * 0.5)} ${Math.round(height * 0.68)} ${width} ${Math.round(height * 0.72)} L ${width} ${height} L 0 ${height} Z" fill="url(#groundGrad)" ${isClay ? '' : `stroke="${ink}" stroke-opacity="0.6" stroke-width="2.5"`} />
  ${terrainDetailSvg}`
  }
  ${transparentBg ? '' : storyObjectsSvg}
  ${transparentBg ? '' : motifsSvg}
  ${actorsMarkup}
  ${motesSvg}
  ${transparentBg ? '' : `<rect width="${width}" height="${height}" fill="url(#sceneVig)" />`}
  <rect x="24" y="22" width="${Math.min(width - 310, Math.max(220, safeBadge.length * 9 + 40))}" height="34" rx="8" fill="#0A0D14" fill-opacity="0.82" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.2" />
  <text x="40" y="44" fill="#F8FAFC" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="14" font-weight="700">${safeBadge}</text>
  ${statCardSvg}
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

  const padX = aspectRatio === '16:9' ? 54 : 36;
  const padY = aspectRatio === '16:9' ? 44 : 36;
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

  const eyebrow = escapeXml(
    visualTone
      ? `${languageLabel.toUpperCase()}  ·  ${visualTone.slice(0, 38).toUpperCase()}`
      : `${languageLabel.toUpperCase()}  ·  FEATURE`
  );
  const billing = escapeXml(
    `${sceneCount} SCENES  ·  ${(projectTitle || 'Production').slice(0, 42).toUpperCase()}`
  );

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
  <text x="${width / 2}" y="${padY + 34}" text-anchor="middle" fill="${accent}" font-family="Liberation Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="2.6">${eyebrow}</text>
  ${titleSvg}
  <line x1="${width / 2 - 150}" y1="${divY}" x2="${width / 2 - 14}" y2="${divY}" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.5" />
  <line x1="${width / 2 + 14}" y1="${divY}" x2="${width / 2 + 150}" y2="${divY}" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.5" />
  <polygon points="${width / 2},${divY - 6} ${width / 2 + 6},${divY} ${width / 2},${divY + 6} ${width / 2 - 6},${divY}" fill="${accent}" />
  ${thesisSvg}
  <text x="${width / 2}" y="${height - padY - 22}" text-anchor="middle" fill="#CBD5E1" fill-opacity="0.72" font-family="Liberation Sans, sans-serif" font-size="12" font-weight="600" letter-spacing="1.6">${billing}</text>
</svg>`;
}

export function buildSceneKeyframeSvg(params: KeyframeSvgParams): string {
  if (params.characterScene) {
    return buildCharacter3dSceneSvg(params);
  }
  const {
    scene,
    projectTitle,
    aspectRatio,
    colorPalette,
    artStyle = 'cinematic-film',
    stockImageDataUrl,
    artisticSvgElements,
    cleanPlateOnly = false,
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
  const topLeftTag = escapeXml(
    safeStatLabel ? `${sceneNumStr} · ${safeStatLabel.toUpperCase()}` : `SCENE ${sceneNumStr}`
  );
  const creditText = safeProject;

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
    ? `<g transform="scale(${scaleX}, ${scaleY})" opacity="${hasPhoto ? '0.68' : '0.96'}">${sanitizedAiArt}</g>`
    : '';

  const styleWashLayer = buildPainterlyStyleOverlay(
    width,
    height,
    artStyle,
    bgPrimary,
    bgSecondary,
    accent
  );

  if (cleanPlateOnly) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="baseBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bgPrimary}" />
      <stop offset="100%" stop-color="${bgSecondary}" />
    </linearGradient>
    <radialGradient id="artGlow" cx="50%" cy="38%" r="68%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.16" />
      <stop offset="100%" stop-color="${bgPrimary}" stop-opacity="0.4" />
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#baseBg)" />
  ${photoLayer}
  ${styleWashLayer}
  <rect width="${width}" height="${height}" fill="url(#artGlow)" />
</svg>`;
  }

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

  <text x="64" y="68" fill="${accent}" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="2.4">${topLeftTag}</text>
  <text x="${width - 64}" y="68" text-anchor="end" fill="#E2E8F0" fill-opacity="0.72" font-family="Noto Sans Malayalam, Liberation Sans, sans-serif" font-size="13">${creditText}</text>

  <rect x="64" y="${titleStartY - 26}" width="56" height="3" rx="1.5" fill="${accent}" />
  ${titleElements}
  ${statMarkup}
</svg>`;
}
