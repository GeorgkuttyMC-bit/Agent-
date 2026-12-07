import { ExternalLink, FileText, Globe, Play, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  VIDEO_LANGUAGES,
  type AspectRatio,
  type ServerCapabilities,
  type VideoLanguage,
  type VideoProvider,
  type VoicePersona,
} from '../types/pipeline';

export interface TopicSubmissionPayload {
  topic: string;
  urls: string[];
  pdfFile: File | null;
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
  { id: 'higgsfield', name: 'Higgsfield AI Cinema Studio (Camera Presets)', tier: 'Free · Daily Credits', url: 'https://higgsfield.ai' },
  { id: 'ltx', name: 'LTX-Video Open AI (Built-in Auto & Web)', tier: '100% Free · Zero Key', url: 'https://huggingface.co/spaces/Lightricks/ltx-video-distilled' },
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
  const [language, setLanguage] = useState<VideoLanguage>(siteLanguage || 'en');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [sceneCount, setSceneCount] = useState<number>(4);
  const [voiceName, setVoiceName] = useState<VoicePersona>('Kore');
  const [voiceStyle, setVoiceStyle] = useState<string>(VOICE_STYLES[0]);
  const [videoProvider, setVideoProvider] = useState<VideoProvider>('higgsfield');
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(true);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
              Creates a 1-second cinematic poster intro followed by photorealistic AI-generated video scenes blended with stock footage, motion FX, and still photography using free AI models and free AI video studios.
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
                Higgsfield-Style Cinema AI (Free LTX-Video + Camera Presets · Auto)
              </option>
              <option value="ai-generated">
                AI Generated Video + Stock Footage + 1s Poster (Auto · Free)
              </option>
              <option value="ltx">LTX-Video / Studio (Free Open AI Video + Auto Cinema)</option>
              <option value="haiper">Haiper AI (Free AI Video + Auto Cinema)</option>
              <option value="pixverse">PixVerse (Free AI Video + Auto Cinema)</option>
              <option value="pika">Pika (Free · Limited + Auto Cinema)</option>
              <option value="hailuo">Hailuo AI (Free · Limited + Auto Cinema)</option>
              <option value="kling">Kling AI (Free · Limited credits + Auto Cinema)</option>
              <option value="motion-synthesis">
                {capabilities?.serverlessMode
                  ? 'Free Stock Video + AI Motion Synthesis'
                  : 'Free Stock Video + FFmpeg Motion Synthesis'}
              </option>
              <option value="character-3d">3D Character Animation + Video + Stills</option>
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
