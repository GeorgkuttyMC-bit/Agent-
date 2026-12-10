export type AspectRatio = '16:9' | '9:16';

export type VideoLanguage = 'en' | 'ml' | 'de';

export const VIDEO_LANGUAGES: Record<
  VideoLanguage,
  { label: string; nativeLabel: string; promptName: string; ttsDirective: string }
> = {
  en: {
    label: 'English',
    nativeLabel: 'English',
    promptName: 'English',
    ttsDirective: 'Speak in natural, clear English.',
  },
  ml: {
    label: 'Malayalam',
    nativeLabel: 'മലയാളം (Malayalam)',
    promptName: 'Malayalam (written in natural Malayalam script / മലയാളം)',
    ttsDirective: 'Speak in natural, fluent Malayalam.',
  },
  de: {
    label: 'German',
    nativeLabel: 'Deutsch (German)',
    promptName: 'German (Deutsch)',
    ttsDirective: 'Speak in natural, fluent German.',
  },
};

export type VoicePersona = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type VideoProvider =
  | 'higgsfield'
  | 'ai-generated'
  | 'haiper'
  | 'pixverse'
  | 'ltx'
  | 'pika'
  | 'hailuo'
  | 'kling'
  | 'motion-synthesis'
  | 'character-3d'
  | 'blender'
  | 'blockbench'
  | 'spline'
  | 'mixamo'
  | 'threejs';

export type CameraMotion =
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'drift'
  | 'dolly-zoom'
  | 'orbit-360'
  | 'crane-up'
  | 'crash-zoom'
  | 'bullet-time'
  | 'handheld-cinema';

export type LayoutVariant =
  | 'editorial-split'
  | 'metric-spotlight'
  | 'timeline-frame'
  | 'quote-card'
  | 'diagram-grid';

export type AgentStageId =
  | 'input'
  | 'orchestrator'
  | 'research'
  | 'script'
  | 'asset'
  | 'voiceover'
  | 'video'
  | 'editing'
  | 'final';

export type AgentStatus = 'idle' | 'running' | 'completed' | 'error';

export interface AgentStageState {
  id: AgentStageId;
  label: string;
  subtitle: string;
  status: AgentStatus;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  summary?: string;
  error?: string;
}

export type PresenterAnimationStyle = '3d-stylized' | '2d-illustrated';

export type PresenterCostumePreset =
  | 'exact-photo'
  | 'executive-suit'
  | 'casual-shirt'
  | 'hoodie-creator'
  | 'lab-coat'
  | 'traditional-kasavu'
  | 'academic-robe'
  | 'explorer-jacket';

export const PRESENTER_COSTUME_OPTIONS: Array<{
  id: PresenterCostumePreset;
  label: string;
  outfitStyle: CharacterOutfitStyle;
  outfitColor: string;
  accentColor: string;
}> = [
  {
    id: 'exact-photo',
    label: 'Exact Costume from Photo (Auto)',
    outfitStyle: 'suit',
    outfitColor: '#1E293B',
    accentColor: '#F59E0B',
  },
  {
    id: 'executive-suit',
    label: 'Executive Suit & Silk Tie',
    outfitStyle: 'suit',
    outfitColor: '#1E293B',
    accentColor: '#3B82F6',
  },
  {
    id: 'casual-shirt',
    label: 'Smart Casual Linen Shirt',
    outfitStyle: 'tunic',
    outfitColor: '#2563EB',
    accentColor: '#F59E0B',
  },
  {
    id: 'hoodie-creator',
    label: 'Modern Studio Hoodie',
    outfitStyle: 'tunic',
    outfitColor: '#374151',
    accentColor: '#10B981',
  },
  {
    id: 'lab-coat',
    label: 'Medical / Research Lab Coat',
    outfitStyle: 'suit',
    outfitColor: '#F1F5F9',
    accentColor: '#0284C7',
  },
  {
    id: 'traditional-kasavu',
    label: 'Traditional Silk Kasavu & Gold',
    outfitStyle: 'drape',
    outfitColor: '#FAF5E8',
    accentColor: '#D97706',
  },
  {
    id: 'academic-robe',
    label: 'Scholarly Academic Robe',
    outfitStyle: 'robe',
    outfitColor: '#312E81',
    accentColor: '#F59E0B',
  },
  {
    id: 'explorer-jacket',
    label: 'Documentary Field Jacket',
    outfitStyle: 'tunic',
    outfitColor: '#785A3C',
    accentColor: '#D97706',
  },
];

export interface PresenterFaceLandmarks {
  faceCenterX: number;
  faceCenterY: number;
  faceWidth: number;
  faceHeight: number;
  leftEyeX: number;
  leftEyeY: number;
  rightEyeX: number;
  rightEyeY: number;
  mouthCenterX: number;
  mouthCenterY: number;
  mouthWidth: number;
}

export interface PresenterProfile {
  enabled: boolean;
  name: string;
  animationStyle: PresenterAnimationStyle;
  costumePreset?: PresenterCostumePreset;
  appearanceSummary: string;
  skinTone: string;
  hairColor: string;
  outfitColor: string;
  accentColor: string;
  outfitStyle: CharacterOutfitStyle;
  headwear: CharacterHeadwear;
  facialHair: CharacterFacialHair;
  hasGlasses: boolean;
  archetype: CharacterArchetype;
  faceLandmarks?: PresenterFaceLandmarks;
  sourceImageDataUrl?: string;
}

export interface PipelineInputConfig {
  topic: string;
  urls: string[];
  hasPdf: boolean;
  pdfName?: string;
  hasPresenterImage?: boolean;
  presenterName?: string;
  presenterStyle?: PresenterAnimationStyle;
  presenterCostume?: PresenterCostumePreset;
  language?: VideoLanguage;
  aspectRatio: AspectRatio;
  sceneCount: number;
  voiceName: VoicePersona;
  voiceStyle: string;
  videoProvider: VideoProvider;
  burnSubtitles: boolean;
}

export interface MasterPlan {
  projectTitle: string;
  thesis: string;
  targetAudience: string;
  visualTone: string;
  subjectKeywords?: string[];
  narrativeArc: string[];
  agentDirectives: {
    researchFocus: string;
    scriptTone: string;
    assetStyle: string;
  };
  presenterProfile?: PresenterProfile;
  characterCostume?: PresenterCostumePreset;
}

export interface FactEntry {
  id: string;
  category: string;
  claim: string;
  metricOrDetail: string;
  confidence: 'Verified' | 'Contextual' | 'Source-Backed';
  sourceTitle: string;
  sourceUrl: string;
}

export interface StoryboardScene {
  sceneNumber: number;
  title: string;
  targetDurationSec: number;
  narration: string;
  visualDescription: string;
  cameraDirection: string;
  onScreenCaption: string;
  keyStatLabel: string;
  keyStatValue: string;
}

export type ArtStyle =
  | 'cinematic-film'
  | 'oil-painting'
  | 'watercolor-wash'
  | 'mythic-glow'
  | 'editorial-duo'
  | 'noir-etching';

export type DrawingStyle = 'stylized-pbr' | 'clay-3d' | 'cel-3d' | 'cinematic-cgi';

export type CharacterSetting =
  | 'harbor'
  | 'forest'
  | 'palace'
  | 'workshop'
  | 'cosmos'
  | 'classroom'
  | 'city'
  | 'temple'
  | 'church'
  | 'village'
  | 'mountain'
  | 'laboratory';

export type CharacterArchetype =
  | 'narrator'
  | 'explorer'
  | 'scholar'
  | 'artisan'
  | 'monarch'
  | 'scientist'
  | 'astronaut'
  | 'guide'
  | 'priest'
  | 'mystic'
  | 'warrior';

export type CharacterAction =
  | 'speaking'
  | 'walking'
  | 'pointing'
  | 'thinking'
  | 'celebrating'
  | 'rowing'
  | 'observing'
  | 'blessing'
  | 'casting'
  | 'working';

export type CharacterHeadwear =
  | 'short'
  | 'long'
  | 'turban'
  | 'crown'
  | 'helmet'
  | 'hat'
  | 'bun'
  | 'hood'
  | 'mitre'
  | 'veil';

export type CharacterProp =
  | 'none'
  | 'scroll'
  | 'lantern'
  | 'book'
  | 'telescope'
  | 'staff'
  | 'tools'
  | 'ship-wheel'
  | 'cross'
  | 'lamp-oil'
  | 'wand'
  | 'flask'
  | 'sword'
  | 'document';

export type CharacterOutfitStyle = 'tunic' | 'robe' | 'suit' | 'armor' | 'drape';
export type CharacterFacialHair = 'none' | 'beard' | 'mustache';

export type StoryObjectKind =
  | 'oil-lamp'
  | 'church-altar'
  | 'temple-gopuram'
  | 'magic-aura'
  | 'spirit-wisp'
  | 'coconut-palm'
  | 'houseboat'
  | 'campfire'
  | 'mountain-peak'
  | 'rocket'
  | 'planet-ringed'
  | 'dna-helix'
  | 'microscope'
  | 'gear-machine'
  | 'bookshelf'
  | 'royal-throne'
  | 'bridge-arch'
  | 'banyan-tree'
  | 'lightning-storm'
  | 'spice-vessel';

export interface SceneStoryObject {
  kind: StoryObjectKind;
  xNorm: number;
  yNorm: number;
  scale?: number;
  color?: string;
  label?: string;
}

export interface CharacterActorSpec {
  name: string;
  archetype: CharacterArchetype;
  action: CharacterAction;
  facing: 'left' | 'right';
  poseX: number;
  skinTone: string;
  outfitColor: string;
  outfitStyle?: CharacterOutfitStyle;
  costumePreset?: PresenterCostumePreset;
  hairColor: string;
  facialHair?: CharacterFacialHair;
  headwear: CharacterHeadwear;
  prop: CharacterProp;
  hasGlasses?: boolean;
  isPresenter?: boolean;
  speechCue?: string;
}

export interface CharacterScenePlan {
  drawingStyle: DrawingStyle;
  setting: CharacterSetting;
  timeOfDay: 'dawn' | 'day' | 'golden-hour' | 'night';
  presenterStyle?: PresenterAnimationStyle;
  presenterProfile?: PresenterProfile;
  storyObjects?: SceneStoryObject[];
  characters: CharacterActorSpec[];
}

export type AnimationEffectType =
  | 'mist-drift'
  | 'rain-streaks'
  | 'ember-sparks'
  | 'fireflies'
  | 'starfield'
  | 'water-ripples'
  | 'sunbeams'
  | 'circuit-pulses';

export type MotifMotionType = 'float' | 'sway' | 'orbit' | 'rise' | 'glide-x' | 'pulse';

export interface AnimatedVectorMotif {
  shape: 'circle' | 'ellipse' | 'path' | 'polygon';
  dOrPoints?: string;
  cx?: number;
  cy?: number;
  r?: number;
  rx?: number;
  ry?: number;
  fill?: string;
  stroke?: string;
  opacity?: number;
  motion: MotifMotionType;
  speed?: number;
  amplitude?: number;
}

export interface SceneAnimationPlan {
  environmentEffect: AnimationEffectType;
  animatedMotifs: AnimatedVectorMotif[];
}

export type RealisticEnvironmentType =
  | 'architecture'
  | 'heritage'
  | 'cosmos'
  | 'interior'
  | 'landscape'
  | 'laboratory'
  | 'maritime'
  | 'technology';

export type RealisticLightingStyle =
  | 'golden-sunbeams'
  | 'candlelit-warm'
  | 'moonlit-mist'
  | 'studio-rim'
  | 'cosmic-nebula'
  | 'overcast-rain';

export type RealisticColorGrade = 'kodak-warm' | 'teal-amber' | 'silver-noir' | 'emerald-mist';

export interface RealisticSceneBlueprint {
  environmentType: RealisticEnvironmentType;
  setting: CharacterSetting;
  timeOfDay: 'dawn' | 'day' | 'golden-hour' | 'night';
  lightingStyle: RealisticLightingStyle;
  colorGrade: RealisticColorGrade;
  storyObjects: SceneStoryObject[];
  focalSubject: string;
}

export interface ScenePromptAsset {
  sceneNumber: number;
  masterPrompt: string;
  negativePrompt: string;
  cameraMotion: CameraMotion;
  lightingMood: string;
  colorPalette: [string, string, string];
  providerPrompts: {
    higgsfield?: string;
    haiper: string;
    pixverse: string;
    ltx: string;
    pika: string;
    hailuo: string;
    kling: string;
    blender?: string;
    blockbench?: string;
    spline?: string;
    mixamo?: string;
    threejs?: string;
  };
  layoutVariant: LayoutVariant;
  artStyle?: ArtStyle;
  characterScene?: CharacterScenePlan;
  realisticScene?: RealisticSceneBlueprint;
  focalSubject?: string;
  stockQuery?: string;
  stockCredit?: string;
  stockSourceTitle?: string;
  stockSourceUrl?: string;
  stockImageUrl?: string;
  secondaryStockImageUrl?: string;
  stillImageFile?: string;
  secondaryStillImageFile?: string;
  stockVideoUrl?: string;
  stockVideoTitle?: string;
  stockVideoPageUrl?: string;
  stockVideoCredit?: string;
  aiGeneratedVideoUrl?: string;
  aiVideoModel?: string;
  contentVerified?: boolean;
  verificationNote?: string;
  animationPlan?: SceneAnimationPlan;
  aiArtworkUrl?: string;
  keyframeUrl: string;
  keyframeFile: string;
}

export interface VoiceoverClip {
  sceneNumber: number;
  voiceName: VoicePersona;
  styleUsed: string;
  durationSec: number;
  fileSizeBytes: number;
  audioUrl: string;
  audioFile: string;
  status: AgentStatus;
}

export interface VideoClipAsset {
  sceneNumber: number;
  provider: VideoProvider;
  sourceType: 'ffmpeg-motion' | 'stock-video' | 'ai-animation' | '3d-character' | 'mixed-media' | 'uploaded-clip';
  sourceTool?: VideoProvider;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  videoUrl: string;
  videoFile: string;
  status: AgentStatus;
}

export interface VideoChapter {
  sceneNumber: number;
  title: string;
  startSec: number;
  endSec: number;
}

export interface FinalVideoOutput {
  videoUrl: string;
  videoFile: string;
  posterUrl?: string;
  posterDurationSec?: number;
  durationSec: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  codec: string;
  ffmpegSteps: string[];
  chapters: VideoChapter[];
}

export type PresentationThemeId =
  | 'obsidian-gold'
  | 'editorial-ivory'
  | 'cobalt-kinetic'
  | 'emerald-atlas'
  | 'crimson-editorial';

export type SlideLayoutKind =
  | 'cover-hero'
  | 'split-visual'
  | 'metric-spotlight'
  | 'timeline-arc'
  | 'comparison-grid'
  | 'quote-impact'
  | 'closing-synthesis';

export type SlideTransitionKind =
  | 'morph-fade'
  | 'kinetic-push'
  | 'curtain-wipe'
  | 'zoom-reveal'
  | 'split-unveil';

export type PresentationAspectRatio = '16:9' | '9:16' | '4:3';

export type SlideElementAnimKind =
  | 'stagger-rise'
  | 'slide-cascade'
  | 'scale-pop'
  | 'parallax-drift';

export interface PresentationTimelineItem {
  stepLabel: string;
  title: string;
  detail: string;
}

export interface PresentationPillarCard {
  label: string;
  headline: string;
  detail: string;
  metric?: string;
}

export interface PresentationSlide {
  slideNumber: number;
  sceneNumber?: number;
  layout: SlideLayoutKind;
  kicker: string;
  title: string;
  subtitle: string;
  bullets: string[];
  keyMetricValue?: string;
  keyMetricLabel?: string;
  secondaryMetricValue?: string;
  secondaryMetricLabel?: string;
  timelineSteps?: PresentationTimelineItem[];
  pillarCards?: PresentationPillarCard[];
  quoteText?: string;
  quoteAttribution?: string;
  takeaway: string;
  speakerNotes: string;
  transition: SlideTransitionKind;
  elementAnimation: SlideElementAnimKind;
  colorPalette: [string, string, string];
  stockImageUrl?: string;
  secondaryStockImageUrl?: string;
  stockCredit?: string;
  aiArtworkUrl?: string;
  audioUrl?: string;
  durationSec: number;
}

export interface PresentationDeck {
  deckId: string;
  title: string;
  subtitle: string;
  themeId: PresentationThemeId;
  aspectRatio?: PresentationAspectRatio;
  language: VideoLanguage;
  sourceMode: 'from-run' | 'standalone';
  subjectKeywords: string[];
  generatedWithModel: string;
  createdAt: string;
  slides: PresentationSlide[];
}

export interface PipelineRun {
  runId: string;
  createdAt: string;
  updatedAt: string;
  status: 'running' | 'completed' | 'error';
  error?: string;
  input: PipelineInputConfig;
  stages: Record<AgentStageId, AgentStageState>;
  masterPlan?: MasterPlan;
  factDb: FactEntry[];
  groundingSources: { title: string; uri: string }[];
  storyboard: StoryboardScene[];
  assets: ScenePromptAsset[];
  voiceovers: VoiceoverClip[];
  videoClips: VideoClipAsset[];
  finalVideo?: FinalVideoOutput;
  presentationDeck?: PresentationDeck;
}

export interface VideoToolCapability {
  available: boolean;
  label: string;
  freeTier: string;
  webUrl?: string;
  note: string;
}

export interface ServerCapabilities {
  geminiConfigured: boolean;
  ffmpegAvailable: boolean;
  serverlessMode: boolean;
  providers: Record<VideoProvider, VideoToolCapability>;
}

