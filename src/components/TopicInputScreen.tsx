import { ExternalLink, FileText, Globe, Play, Plus, Sparkles, Trash2, Upload, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  PRESENTER_COSTUME_OPTIONS,
  VIDEO_LANGUAGES,
  type AspectRatio,
  type PresenterAnimationStyle,
  type PresenterCostumePreset,
  type ServerCapabilities,
  type VideoLanguage,
  type VideoProvider,
  type VoicePersona,
} from '../types/pipeline';

export interface TopicSubmissionPayload {
  topic: string;
  urls: string[];
  pdfFile: File | null;
  personImageFile: File | null;
  personImagePreviewUrl: string | null;
  presenterName: string;
  presenterStyle: PresenterAnimationStyle;
  presenterCostume: PresenterCostumePreset;
  language: VideoLanguage;
  aspectRatio: AspectRatio;
  sceneCount: number;
  voiceName: VoicePersona;
  voiceStyle: string;
  videoProvider: VideoProvider;
  burnSubtitles: boolean;
}

interface TopicInputScreenProps {
  capabilities: ServerCapabilities | null;
  siteLanguage?: VideoLanguage;
  isSubmitting: boolean;
  errorMessage: string | null;
  onSubmit: (payload: TopicSubmissionPayload) => Promise<void>;
}

const TOPIC_PRESETS = [
  {
    label: 'Kerala History',
    topic:
      'Documentary journey through Kerala history: the ancient spice port of Muziris, the Chera dynasty maritime trade with Rome, and the timber architecture of Padmanabhapuram Palace.',
    urls: [] as string[],
  },
  {
    label: 'Solid-State Batteries',
    topic:
      'How solid-state lithium batteries eliminate thermal runaway, double volumetric energy density, and reshape electric aviation and automotive range by 2028.',
    urls: [] as string[],
  },
  {
    label: 'James Webb Optics',
    topic:
      'Inside the 18 gold-coated beryllium mirror segments of the James Webb Space Telescope and how L2 infrared spectroscopy reveals exoplanet atmospheres.',
    urls: [] as string[],
  },
];

const FREE_VIDEO_TOOLS: {
  id: VideoProvider;
  name: string;
  tier: string;
  url: string;
}[] = [
  { id: 'higgsfield', name: 'Wan 2.2 / Wan 2.1 Open AI (Realistic Video + Cinema Presets)', tier: '100% Free · Zero Key', url: 'https://huggingface.co/spaces/Wan-AI/Wan2.1' },
  { id: 'ltx', name: 'LTX-Video Open AI (Secondary Video Fallback)', tier: '100% Free · Zero Key', url: 'https://huggingface.co/spaces/Lightricks/ltx-video-distilled' },
  { id: 'haiper', name: 'Haiper AI (AI Video Studio)', tier: 'Free · Browser', url: 'https://haiper.ai' },
  { id: 'pixverse', name: 'PixVerse (AI Video Generator)', tier: 'Free · Browser', url: 'https://app.pixverse.ai' },
  { id: 'pika', name: 'Pika (AI Cinema Effects)', tier: 'Free · Limited', url: 'https://pika.art' },
  { id: 'hailuo', name: 'Hailuo AI (Minimax Video)', tier: 'Free · Limited', url: 'https://hailuoai.video' },
  { id: 'kling', name: 'Kling AI (Realistic AI Video)', tier: 'Free · Limited credits', url: 'https://klingai.com' },
  { id: 'blender', name: 'Blender 3D (Cycles / EEVEE App)', tier: '100% Free · Desktop', url: 'https://www.blender.org' },
  { id: 'blockbench', name: 'Blockbench 3D (3D Modeler & Animator)', tier: '100% Free · Browser/App', url: 'https://www.blockbench.net' },
  { id: 'spline', name: 'Spline 3D (Web 3D Scene Studio)', tier: 'Free Tier · Browser', url: 'https://spline.design' },
  { id: 'mixamo', name: 'Adobe Mixamo (3D Auto-Rig & Mocap)', tier: '100% Free · Web', url: 'https://www.mixamo.com' },
  { id: 'threejs', name: 'Three.js Editor (WebGL 3D Studio)', tier: '100% Free · Browser', url: 'https://threejs.org/editor/' },
];

const VOICE_OPTIONS: { value: VoicePersona; label: string; character: string }[] = [
  { value: 'Kore', label: 'Kore', character: 'Crisp & analytical' },
  { value: 'Charon', label: 'Charon', character: 'Deep & authoritative' },
  { value: 'Puck', label: 'Puck', character: 'Bright & engaging' },
  { value: 'Fenrir', label: 'Fenrir', character: 'Warm & cinematic' },
  { value: 'Zephyr', label: 'Zephyr', character: 'Measured & calm' },
];

const VOICE_STYLES = [
  'Clear, authoritative documentary narrator',
  'Crisp broadcast news anchor',
  'Warm editorial storyteller',
  'Concise technical briefing',
];

async function prepareCompressedPersonImage(
  file: File
): Promise<{ compressedFile: File; previewUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image file.'));
      el.src = objectUrl;
    });

    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(64, Math.round((img.naturalWidth || maxDim) * scale));
    const h = Math.max(64, Math.round((img.naturalHeight || maxDim) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas unavailable to process portrait image.');
    }
    ctx.drawImage(img, 0, 0, w, h);

    const previewUrl = canvas.toDataURL('image/jpeg', 0.86);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode compressed portrait.'))),
        'image/jpeg',
        0.86
      );
    });
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'presenter';
    const compressedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
    return { compressedFile, previewUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function TopicInputScreen({
  capabilities,
  siteLanguage,
  isSubmitting,
  errorMessage,
  onSubmit,
}: TopicInputScreenProps) {
  const [topic, setTopic] = useState(TOPIC_PRESETS[0].topic);
  const [urlInput, setUrlInput] = useState('');
  const [urls, setUrls] = useState<string[]>([]);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [personImageFile, setPersonImageFile] = useState<File | null>(null);
  const [personImagePreviewUrl, setPersonImagePreviewUrl] = useState<string | null>(null);
  const [presenterName, setPresenterName] = useState<string>('');
  const [presenterStyle, setPresenterStyle] = useState<PresenterAnimationStyle>('2d-illustrated');
  const [presenterCostume, setPresenterCostume] = useState<PresenterCostumePreset>('exact-photo');
  const [language, setLanguage] = useState<VideoLanguage>(siteLanguage || 'en');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [sceneCount, setSceneCount] = useState<number>(4);
  const [voiceName, setVoiceName] = useState<VoicePersona>('Kore');
  const [voiceStyle, setVoiceStyle] = useState<string>(VOICE_STYLES[0]);
  const [videoProvider, setVideoProvider] = useState<VideoProvider>('higgsfield');
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(true);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const personInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (siteLanguage) {
      setLanguage(siteLanguage);
    }
  }, [siteLanguage]);

  const handleAddUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setLocalError('URLs must start with http:// or https://');
        return;
      }
      if (!urls.includes(parsed.toString())) {
        setUrls((prev) => [...prev, parsed.toString()]);
      }
      setUrlInput('');
      setLocalError(null);
    } catch {
      setLocalError('Enter a valid URL starting with https://');
    }
  };

  const handlePdfSelect = (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setLocalError('Only PDF files are supported.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setLocalError('PDF must be 15 MB or smaller.');
      return;
    }
    setPdfFile(file);
    setLocalError(null);
  };

  const handlePersonImageSelect = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setLocalError('Person photo must be a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setLocalError('Person photo must be 15 MB or smaller.');
      return;
    }
    try {
      const { compressedFile, previewUrl } = await prepareCompressedPersonImage(file);
      setPersonImageFile(compressedFile);
      setPersonImagePreviewUrl(previewUrl);
      if (
        !['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(videoProvider)
      ) {
        setVideoProvider('character-3d');
      }
      setLocalError(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to process portrait image.');
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!topic.trim() && !pdfFile && urls.length === 0) {
      setLocalError('Enter a topic brief, attach a PDF, or add at least one URL.');
      return;
    }
    await onSubmit({
      topic: topic.trim(),
      urls,
      pdfFile,
      personImageFile,
      personImagePreviewUrl,
      presenterName: presenterName.trim(),
      presenterStyle,
      presenterCostume,
      language,
      aspectRatio,
      sceneCount,
      voiceName,
      voiceStyle,
      videoProvider,
      burnSubtitles,
    });
  };

  const displayError = localError || errorMessage;

  return (
    <form onSubmit={handleFormSubmit} className="space-y-6">
      <div className="rounded-xl border border-[#222632] bg-[#13161D] p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E222E] pb-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-100 text-balance">
              Topic Input & Source Ingestion
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Creates a 1-second full-bleed cinematic poster intro followed by 100% edge-to-edge AI-generated background videos strictly tailored to your content using free AI models.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {TOPIC_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setTopic(preset.topic);
                  setUrls(preset.urls);
                  setLocalError(null);
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#282E3D] bg-[#181C26] text-slate-300 hover:text-white hover:border-slate-500 transition-colors whitespace-nowrap shrink-0"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Topic Brief */}
        <div className="space-y-2">
          <label htmlFor="topic-input" className="block text-sm font-medium text-slate-200">
            Topic or Production Brief
          </label>
          <textarea
            id="topic-input"
            rows={4}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Describe the subject, documentary angle, or historical timeline you want turned into a narrated MP4 video..."
            className="w-full rounded-lg border border-[#262C3A] bg-[#0D1016] px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 transition-colors"
          />
        </div>

        {/* PDF + URL Dual Source Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* PDF Upload */}
          <div className="space-y-2">
            <span className="block text-sm font-medium text-slate-200">PDF Document (Optional)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => handlePdfSelect(e.target.files?.[0])}
            />
            {pdfFile ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-blue-500/40 bg-blue-500/5 px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-100 truncate">{pdfFile.name}</div>
                    <div className="text-xs text-slate-400 tabular-nums">
                      {(pdfFile.size / 1024).toFixed(0)} KB
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPdfFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Remove PDF"
                  className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2.5 rounded-lg border border-dashed border-[#2C3344] bg-[#0D1016] px-4 py-3.5 text-sm text-slate-400 hover:text-slate-200 hover:border-slate-500 transition-colors"
              >
                <Upload className="w-4 h-4" />
                <span>Attach PDF Report or Brief (max 15 MB)</span>
              </button>
            )}
          </div>

          {/* Reference URLs */}
          <div className="space-y-2">
            <label htmlFor="url-input" className="block text-sm font-medium text-slate-200">
              Reference URLs (Optional)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Globe className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="url-input"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddUrl();
                    }
                  }}
                  placeholder="https://example.com/article"
                  className="w-full rounded-lg border border-[#262C3A] bg-[#0D1016] pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="button"
                onClick={handleAddUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#2A3040] bg-[#181C26] text-xs font-medium text-slate-200 hover:bg-[#1F2431] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add URL
              </button>
            </div>
            {urls.length > 0 && (
              <ul className="space-y-1.5 pt-1">
                {urls.map((u) => (
                  <li
                    key={u}
                    className="flex items-center justify-between gap-2 rounded-md border border-[#222734] bg-[#0D1016] px-3 py-1.5 text-xs text-slate-300"
                  >
                    <span className="truncate font-mono">{u}</span>
                    <button
                      type="button"
                      onClick={() => setUrls((prev) => prev.filter((item) => item !== u))}
                      aria-label={`Remove ${u}`}
                      className="text-slate-500 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Person Image -> Animated Character Explainer Attachment */}
        <div className="rounded-lg border border-[#242A38] bg-[#0D1016] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-200">
                <User className="w-4 h-4 text-amber-400" />
                Animated Presenter Character — Person Photo (Optional)
              </span>
              <p className="text-xs text-slate-400 mt-0.5">
                Attach a photo of any person to turn the video into an interactive explainer hosted by that person as an animated, lip-synced character explaining each scene.
              </p>
            </div>
            {personImageFile && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
                <Sparkles className="w-3.5 h-3.5" />
                Animated Explainer Mode Active
              </span>
            )}
          </div>

          <input
            ref={personInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={(e) => void handlePersonImageSelect(e.target.files?.[0])}
          />

          {personImageFile && personImagePreviewUrl ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center pt-1">
              <div className="md:col-span-5 flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={personImagePreviewUrl}
                    alt="Attached presenter preview"
                    className="w-14 h-14 rounded-lg object-cover border border-amber-400/40 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {personImageFile.name}
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {(personImageFile.size / 1024).toFixed(0)} KB · Vision character traits enabled
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPersonImageFile(null);
                    setPersonImagePreviewUrl(null);
                    if (personInputRef.current) personInputRef.current.value = '';
                  }}
                  aria-label="Remove person photo"
                  className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="md:col-span-3 space-y-1">
                <label htmlFor="presenter-name-input" className="block text-xs font-medium text-slate-400">
                  Character Name (Optional)
                </label>
                <input
                  id="presenter-name-input"
                  type="text"
                  maxLength={32}
                  value={presenterName}
                  onChange={(e) => setPresenterName(e.target.value)}
                  placeholder="e.g. Alex or Host"
                  className="w-full rounded-lg border border-[#262C3A] bg-[#13161D] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="md:col-span-4 space-y-1">
                <span className="block text-xs font-medium text-slate-400">Animated Character Style</span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#13161D] border border-[#232836]">
                  {(
                    [
                      ['2d-illustrated', 'Studio Exact-Face Host'],
                      ['3d-stylized', '3D Exact-Face Stage'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPresenterStyle(id)}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        presenterStyle === id
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-12 flex flex-wrap items-center gap-3 pt-1 border-t border-[#1E2330]">
                <label
                  htmlFor="presenter-costume-select"
                  className="text-xs font-medium text-slate-300 shrink-0"
                >
                  Character Costume:
                </label>
                <select
                  id="presenter-costume-select"
                  value={presenterCostume}
                  onChange={(e) => setPresenterCostume(e.target.value as PresenterCostumePreset)}
                  className="flex-1 min-w-[220px] rounded-lg border border-[#262C3A] bg-[#13161D] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  {PRESENTER_COSTUME_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-400">
                  Matches photo outfit automatically or applies chosen wardrobe in 2D &amp; 3D scenes with live walking &amp; gestures.
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => personInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2.5 rounded-lg border border-dashed border-[#2C3344] bg-[#13161D] px-4 py-3 text-sm text-slate-400 hover:text-slate-200 hover:border-amber-500/60 transition-colors"
              >
                <Upload className="w-4 h-4 text-amber-400" />
                <span>Attach Person Photo (PNG / JPEG / WebP) to Create an Animated Explainer Character</span>
              </button>
              {['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(
                videoProvider
              ) && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label
                    htmlFor="presenter-costume-select-nophoto"
                    className="text-xs font-medium text-slate-400 shrink-0"
                  >
                    Lead Character Costume:
                  </label>
                  <select
                    id="presenter-costume-select-nophoto"
                    value={presenterCostume}
                    onChange={(e) => setPresenterCostume(e.target.value as PresenterCostumePreset)}
                    className="flex-1 min-w-[220px] rounded-lg border border-[#262C3A] bg-[#13161D] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    {PRESENTER_COSTUME_OPTIONS.filter((o) => o.id !== 'exact-photo').map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Production Configuration Grid */}
        <div className="pt-4 border-t border-[#1E222E] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="video-language" className="block text-xs font-medium text-slate-400">
              Video Language
            </label>
            <select
              id="video-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as VideoLanguage)}
              className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {(Object.keys(VIDEO_LANGUAGES) as VideoLanguage[]).map((code) => (
                <option key={code} value={code}>
                  {VIDEO_LANGUAGES[code].nativeLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-400">Aspect Ratio</span>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0D1016] border border-[#232836]">
              {(['16:9', '9:16'] as AspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspectRatio(ratio)}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    aspectRatio === ratio
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ratio === '16:9' ? '16:9 Wide' : '9:16 Short'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="scene-count" className="block text-xs font-medium text-slate-400">
              Storyboard Scenes
            </label>
            <select
              id="scene-count"
              value={sceneCount}
              onChange={(e) => setSceneCount(Number(e.target.value))}
              className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500 tabular-nums"
            >
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} Scenes (~{n * 7}s)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="voice-persona" className="block text-xs font-medium text-slate-400">
              TTS Voice Persona
            </label>
            <select
              id="voice-persona"
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value as VoicePersona)}
              className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label} — {v.character}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="video-provider" className="block text-xs font-medium text-slate-400">
              Video Style / Engine
            </label>
            <select
              id="video-provider"
              value={videoProvider}
              onChange={(e) => setVideoProvider(e.target.value as VideoProvider)}
              className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
            >
              <option value="higgsfield">
                Wan 2.2 / Wan 2.1 Realistic AI Video (Free Open AI + Cross-Checked · Auto)
              </option>
              <option value="ai-generated">
                Full-Screen Wan AI Generated Video + 1s Poster (Auto · Free)
              </option>
              <option value="ltx">LTX-Video / Wan Open AI Studio (Full-Screen Realistic AI)</option>
              <option value="haiper">Haiper AI (Free AI Video + Auto Cinema)</option>
              <option value="pixverse">PixVerse (Free AI Video + Auto Cinema)</option>
              <option value="pika">Pika (Free · Limited + Auto Cinema)</option>
              <option value="hailuo">Hailuo AI (Free · Limited + Auto Cinema)</option>
              <option value="kling">Kling AI (Free · Limited credits + Auto Cinema)</option>
              <option value="motion-synthesis">
                {capabilities?.serverlessMode
                  ? 'Full-Screen AI Video + Motion Synthesis'
                  : 'Full-Screen AI Video + FFmpeg Motion Synthesis'}
              </option>
              <option value="character-3d">3D Character Animation over Full-Screen AI Video</option>
              <option value="blender">Blender 3D (100% Free App + Auto 3D)</option>
              <option value="blockbench">Blockbench 3D (100% Free Web/App + Auto 3D)</option>
              <option value="spline">Spline 3D (Free Web 3D + Auto 3D)</option>
              <option value="mixamo">Adobe Mixamo (Free 3D Mocap + Auto 3D)</option>
              <option value="threejs">Three.js Editor (Free WebGL 3D + Auto 3D)</option>
            </select>
          </div>
        </div>

        {/* Voice Style + Subtitles Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div className="space-y-1.5">
            <label htmlFor="voice-style" className="block text-xs font-medium text-slate-400">
              Voiceover Direction Style
            </label>
            <select
              id="voice-style"
              value={voiceStyle}
              onChange={(e) => setVoiceStyle(e.target.value)}
              className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {VOICE_STYLES.map((style) => (
                <option key={style} value={style}>
                  {style}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-3 pt-5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={burnSubtitles}
              onChange={(e) => setBurnSubtitles(e.target.checked)}
              className="w-4 h-4 rounded border-[#2C3344] bg-[#0D1016] text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm text-slate-300">
              Burn time-aligned SRT scene captions into final MP4
            </span>
          </label>
        </div>

        {/* Connected Free Video Tools Reference */}
        <div className="pt-4 border-t border-[#1E222E] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              Free AI Video Studios & Animation Apps (Zero API Keys)
            </span>
            <span className="text-xs text-slate-500">
              Scene keyframe plates & tailored AI video prompts auto-built; upload clips into any scene
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E222E] text-slate-400">
                  <th className="py-2 pr-4 font-medium">Tool</th>
                  <th className="py-2 pr-4 font-medium">Free Tier</th>
                  <th className="py-2 text-right font-medium">Web Studio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#191D28]">
                {FREE_VIDEO_TOOLS.map((tool) => (
                  <tr key={tool.id} className="hover:bg-[#171B24] transition-colors">
                    <td className="py-2 pr-4 font-medium text-slate-200">{tool.name}</td>
                    <td className="py-2 pr-4 text-emerald-400">{tool.tier}</td>
                    <td className="py-2 text-right">
                      <a
                        href={tool.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {displayError && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300"
          >
            {displayError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#1E222E]">
          <div className="text-xs text-slate-400">
            <span>Gemini 4 Hydrogen (Free)</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>Gemini 3.8 Flash Lite TTS (Free)</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>
              {capabilities?.serverlessMode ? 'Browser Canvas + WebAudio Assembly' : 'FFmpeg H.264 Assembly'}
            </span>
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            <span>{isSubmitting ? 'Starting Pipeline...' : 'Run Agent Pipeline'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
