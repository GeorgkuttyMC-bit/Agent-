import { Check, Copy, Download, ExternalLink, Film, Upload, Volume2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { VIDEO_LANGUAGES, type PipelineRun, type VideoProvider } from '../types/pipeline';

interface VoiceoverVideoViewProps {
  run: PipelineRun;
  onUploadSceneClip: (
    sceneNumber: number,
    file: File,
    sourceTool: VideoProvider
  ) => Promise<void>;
}

const FREE_TOOL_LINKS: { id: VideoProvider; label: string; url: string }[] = [
  { id: 'higgsfield', label: 'Higgsfield AI', url: 'https://higgsfield.ai' },
  { id: 'ltx', label: 'LTX-Video Open AI', url: 'https://huggingface.co/spaces/Lightricks/ltx-video-distilled' },
  { id: 'haiper', label: 'Haiper AI', url: 'https://haiper.ai' },
  { id: 'pixverse', label: 'PixVerse', url: 'https://app.pixverse.ai' },
  { id: 'pika', label: 'Pika', url: 'https://pika.art' },
  { id: 'hailuo', label: 'Hailuo AI', url: 'https://hailuoai.video' },
  { id: 'kling', label: 'Kling AI', url: 'https://klingai.com' },
  { id: 'blender', label: 'Blender 3D (Free App)', url: 'https://www.blender.org' },
  { id: 'blockbench', label: 'Blockbench 3D (Free Web)', url: 'https://www.blockbench.net' },
  { id: 'spline', label: 'Spline 3D (Free Web)', url: 'https://spline.design' },
  { id: 'mixamo', label: 'Adobe Mixamo (Free 3D Mocap)', url: 'https://www.mixamo.com' },
  { id: 'threejs', label: 'Three.js Editor (Free WebGL)', url: 'https://threejs.org/editor/' },
];

export function VoiceoverVideoView({ run, onUploadSceneClip }: VoiceoverVideoViewProps) {
  const scenes = run.storyboard;
  const is3dRun = ['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(
    run.input.videoProvider
  );
  const initialTool: VideoProvider =
    run.input.videoProvider === 'character-3d'
      ? 'blender'
      : run.input.videoProvider === 'ai-generated' || run.input.videoProvider === 'motion-synthesis'
        ? 'higgsfield'
        : run.input.videoProvider;
  const [selectedTool, setSelectedTool] = useState<VideoProvider>(initialTool);
  const [uploadingScene, setUploadingScene] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [copiedScene, setCopiedScene] = useState<number | null>(null);
  const fileInputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  if (scenes.length === 0) {
    return (
      <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center text-sm text-slate-400">
        Voiceover WAV tracks and scene MP4 clips will appear here once the Script and Asset agents finish.
      </div>
    );
  }

  const activeToolInfo =
    FREE_TOOL_LINKS.find((t) => t.id === selectedTool) || FREE_TOOL_LINKS[0];

  const handleCopyPrompt = async (sceneNumber: number) => {
    const asset = run.assets.find((a) => a.sceneNumber === sceneNumber);
    if (!asset) return;
    const toolKey =
      selectedTool === 'character-3d'
        ? 'blender'
        : selectedTool === 'ai-generated' || selectedTool === 'motion-synthesis'
          ? 'higgsfield'
          : selectedTool;
    const text = asset.providerPrompts[toolKey] || asset.masterPrompt;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedScene(sceneNumber);
      setTimeout(() => setCopiedScene(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleFileChange = async (sceneNumber: number, file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setUploadingScene(sceneNumber);
    try {
      await onUploadSceneClip(sceneNumber, file, selectedTool);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to import scene clip');
    } finally {
      setUploadingScene(null);
      const inputEl = fileInputRefs.current[sceneNumber];
      if (inputEl) inputEl.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              {is3dRun ? 'Voiceover & Free 3D Animation Engine' : 'Voiceover & AI Generated Video Engine'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {is3dRun
                ? 'Scenes automatically animate procedural 3D characters woven with stock videos and still images (with a 1s cinematic poster intro). Optionally open free 3D animation apps/sites below to customize and import clips into any scene.'
                : 'Scenes automatically render AI generated cinema plates woven with stock videos, still photography, and optical motion FX (with a 1s cinematic poster intro). Optionally open free AI video studios below to render and import custom clips.'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-400 font-mono tabular-nums">
            <span>Lang: {VIDEO_LANGUAGES[run.input.language || 'en'].label}</span>
            <span aria-hidden="true">·</span>
            <span>Voice: {run.input.voiceName}</span>
            <span aria-hidden="true">·</span>
            <span>Target: {activeToolInfo.label}</span>
          </div>
        </div>

        {/* Free Video Tool Selector + Direct Web Launch */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1E222E]">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0D1016] border border-[#232836]">
            {FREE_TOOL_LINKS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => setSelectedTool(tool.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedTool === tool.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tool.label}
              </button>
            ))}
          </div>
          <a
            href={activeToolInfo.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2A3040] bg-[#181C26] hover:border-slate-500 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open {activeToolInfo.label} (Free)</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {uploadError && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {uploadError}
        </div>
      )}

      <div className="space-y-4">
        {scenes.map((scene) => {
          const vo = run.voiceovers.find((v) => v.sceneNumber === scene.sceneNumber);
          const clip = run.videoClips.find((c) => c.sceneNumber === scene.sceneNumber);
          const asset = run.assets.find((a) => a.sceneNumber === scene.sceneNumber);
          const isUploading = uploadingScene === scene.sceneNumber;

          return (
            <article
              key={scene.sceneNumber}
              className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E222E] pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-400 tabular-nums">
                    SCENE {String(scene.sceneNumber).padStart(2, '0')}
                  </span>
                  <h3 className="text-base font-semibold text-slate-100">{scene.title}</h3>
                </div>
                <div className="text-xs text-slate-400 font-mono tabular-nums">
                  {vo ? `${vo.durationSec.toFixed(2)}s audio` : 'Pending TTS'}
                  {clip ? ` · ${clip.width}x${clip.height} @ ${clip.fps}fps` : ''}
                  {clip?.sourceType === 'uploaded-clip' ? ` · Imported (${clip.sourceTool})` : ''}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                {/* Voiceover Agent Track */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-300">
                      <Volume2 className="w-4 h-4 text-blue-400" />
                      <span>Voiceover Agent (Gemini + TTS)</span>
                    </div>
                    {vo && (
                      <a
                        href={
                          vo.audioUrl.startsWith('data:') || vo.audioUrl.startsWith('blob:')
                            ? vo.audioUrl
                            : `${vo.audioUrl}?download=1`
                        }
                        download={vo.audioFile}
                        className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>WAV</span>
                      </a>
                    )}
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">{scene.narration}</p>

                  {vo ? (
                    <div className="space-y-1.5">
                      <audio controls preload="metadata" src={vo.audioUrl} className="w-full h-10" />
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {vo.voiceName} · {vo.durationSec.toFixed(2)}s · {(vo.fileSizeBytes / 1024).toFixed(0)} KB WAV
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-[#222734] bg-[#0D1016] px-4 py-3 text-xs text-slate-500">
                      {run.stages.voiceover.status === 'running'
                        ? 'Synthesizing WAV narration...'
                        : 'Waiting for Voiceover Agent'}
                    </div>
                  )}
                </div>

                {/* Video Agent Clip + Free Tool Import */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-300">
                      <Film className="w-4 h-4 text-blue-400" />
                      <span>
                        Video Agent (
                        {clip?.sourceType === 'uploaded-clip'
                          ? `${clip.sourceTool} Import`
                          : clip?.sourceType === 'mixed-media'
                            ? asset?.characterScene
                              ? '3D Animation + Video + Still'
                              : 'AI Video + Footage Mix'
                            : clip?.sourceType === '3d-character'
                              ? '3D Character Animation'
                              : clip?.sourceType === 'stock-video'
                                ? 'Free Stock Video'
                                : clip?.sourceType === 'ai-animation'
                                  ? 'AI Generated Video'
                                  : 'FFmpeg Motion'}
                        )
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {asset && (
                        <button
                          type="button"
                          onClick={() => void handleCopyPrompt(scene.sceneNumber)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#2A3040] bg-[#181C26] text-[11px] font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                        >
                          {copiedScene === scene.sceneNumber ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span>Prompt Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy {activeToolInfo.label} Prompt</span>
                            </>
                          )}
                        </button>
                      )}
                      {clip && (
                        <a
                          href={
                            clip.videoUrl.startsWith('data:') || clip.videoUrl.startsWith('blob:')
                              ? clip.videoUrl
                              : `${clip.videoUrl}?download=1`
                          }
                          download={clip.videoFile}
                          className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Video</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {clip ? (
                    <div className="space-y-1.5">
                      <div className="overflow-hidden rounded-lg border border-[#262C3A] bg-black">
                        <video
                          controls
                          preload="metadata"
                          src={clip.videoUrl}
                          className="w-full max-h-64 object-contain"
                        />
                      </div>
                      {(clip.sourceType === 'stock-video' || clip.sourceType === 'mixed-media') && asset?.stockVideoTitle && (
                        <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                          <span>{asset.stockVideoCredit || 'Free Stock Video'}:</span>
                          {asset.stockVideoPageUrl && asset.stockVideoPageUrl.startsWith('http') ? (
                            <a
                              href={asset.stockVideoPageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300"
                            >
                              <span className="max-w-[240px] truncate">{asset.stockVideoTitle}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="truncate max-w-[240px]">{asset.stockVideoTitle}</span>
                          )}
                        </div>
                      )}
                      {asset?.stockSourceTitle && (!asset?.characterScene || asset?.stockImageUrl || asset?.stillImageFile) && (
                        <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                          <span>{asset.stockCredit || 'Still Image'}:</span>
                          {asset.stockSourceUrl && asset.stockSourceUrl.startsWith('http') ? (
                            <a
                              href={asset.stockSourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300"
                            >
                              <span className="max-w-[240px] truncate">{asset.stockSourceTitle}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="truncate max-w-[240px]">{asset.stockSourceTitle}</span>
                          )}
                        </div>
                      )}
                      {(clip.sourceType === '3d-character' || clip.sourceType === 'mixed-media') && asset?.characterScene && (
                        <div className="text-[11px] text-slate-400">
                          3D Animated Scene ({asset.characterScene.drawingStyle}, {asset.characterScene.setting}) · Cast:{' '}
                          {asset.characterScene.characters.map((c) => `${c.name} (${c.action})`).join(', ')}
                        </div>
                      )}
                      {asset?.aiVideoModel && (
                        <div className="text-[11px] text-emerald-400/90">
                          AI Diffusion Clip: {asset.aiVideoModel} · Camera: {asset.cameraMotion}
                        </div>
                      )}
                      {(clip.sourceType === 'ai-animation' || clip.sourceType === 'mixed-media') && asset?.animationPlan && (
                        <div className="text-[11px] text-slate-400">
                          Motion FX: {asset.animationPlan.environmentEffect} · Camera: {asset.cameraMotion}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-[#222734] bg-[#0D1016] px-4 py-8 text-center text-xs text-slate-500">
                      {run.stages.video.status === 'running'
                        ? 'Rendering animated scene clip...'
                        : 'Waiting for Video Agent'}
                    </div>
                  )}

                  {run.status !== 'running' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500">
                        Replace with clip from {activeToolInfo.label}:
                      </span>
                      <div>
                        <input
                          ref={(el) => {
                            fileInputRefs.current[scene.sceneNumber] = el;
                          }}
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                          className="hidden"
                          onChange={(e) =>
                            void handleFileChange(scene.sceneNumber, e.target.files?.[0])
                          }
                        />
                        <button
                          type="button"
                          disabled={isUploading}
                          onClick={() => fileInputRefs.current[scene.sceneNumber]?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2A3040] bg-[#181C26] hover:border-blue-500/60 disabled:opacity-50 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {isUploading ? 'Normalizing & Re-assembling...' : 'Import Clip & Re-assemble'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
