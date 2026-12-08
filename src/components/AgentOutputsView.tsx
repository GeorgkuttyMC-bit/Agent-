import { Check, Copy, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { VIDEO_LANGUAGES, type CameraMotion, type PipelineRun } from '../types/pipeline';

interface AgentOutputsViewProps {
  run: PipelineRun;
  initialTab?: 'research' | 'script' | 'asset';
  onUpdateScene: (
    sceneNumber: number,
    updates: { narration?: string; onScreenCaption?: string; cameraMotion?: CameraMotion }
  ) => Promise<void>;
}

const PROMPT_ENGINES = [
  'master',
  'higgsfield',
  'ltx',
  'haiper',
  'pixverse',
  'pika',
  'hailuo',
  'kling',
  'blender',
  'blockbench',
  'spline',
  'mixamo',
  'threejs',
] as const;
type PromptEngine = (typeof PROMPT_ENGINES)[number];

const ENGINE_LABELS: Record<PromptEngine, string> = {
  master: 'Master',
  higgsfield: 'Higgsfield AI',
  blender: 'Blender 3D',
  blockbench: 'Blockbench 3D',
  spline: 'Spline 3D',
  mixamo: 'Mixamo Mocap',
  threejs: 'Three.js',
  haiper: 'Haiper AI',
  pixverse: 'PixVerse',
  ltx: 'LTX-Video',
  pika: 'Pika',
  hailuo: 'Hailuo AI',
  kling: 'Kling AI',
};

export function AgentOutputsView({ run, initialTab = 'research', onUpdateScene }: AgentOutputsViewProps) {
  const [subTab, setSubTab] = useState<'research' | 'script' | 'asset'>(initialTab);
  const [factFilter, setFactFilter] = useState('');
  const is3dRun = ['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(
    run.input.videoProvider
  );
  const [promptEngine, setPromptEngine] = useState<PromptEngine>(
    is3dRun ? 'blender' : run.input.videoProvider === 'higgsfield' ? 'higgsfield' : 'ltx'
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [editingScene, setEditingScene] = useState<number | null>(null);
  const [draftNarration, setDraftNarration] = useState('');
  const [draftCaption, setDraftCaption] = useState('');
  const [draftMotion, setDraftMotion] = useState<CameraMotion>('zoom-in');
  const [savingScene, setSavingScene] = useState(false);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const filteredFacts = run.factDb.filter((f) => {
    if (!factFilter.trim()) return true;
    const q = factFilter.toLowerCase();
    return (
      f.claim.toLowerCase().includes(q) ||
      f.category.toLowerCase().includes(q) ||
      f.metricOrDetail.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Master Orchestrator Brief */}
      {run.masterPlan ? (
        <section className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E222E] pb-4">
            <div>
              <div className="text-xs font-medium text-blue-400">Gemini Master Orchestrator</div>
              <h2 className="text-xl font-semibold text-slate-100 mt-0.5 text-balance">
                {run.masterPlan.projectTitle}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>{VIDEO_LANGUAGES[run.input.language || 'en'].label}</span>
              <span aria-hidden="true">·</span>
              <span>{run.input.aspectRatio}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{run.input.sceneCount} Scenes</span>
              <span aria-hidden="true">·</span>
              <span>{run.masterPlan.targetAudience}</span>
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed max-w-4xl">{run.masterPlan.thesis}</p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            <div className="border-t border-[#1E222E] pt-3">
              <div className="text-xs font-medium text-slate-400">Research Directive</div>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                {run.masterPlan.agentDirectives.researchFocus}
              </p>
            </div>
            <div className="border-t border-[#1E222E] pt-3">
              <div className="text-xs font-medium text-slate-400">Script Tone</div>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                {run.masterPlan.agentDirectives.scriptTone}
              </p>
            </div>
            <div className="border-t border-[#1E222E] pt-3">
              <div className="text-xs font-medium text-slate-400">Asset Art Direction</div>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                {run.masterPlan.agentDirectives.assetStyle}
              </p>
            </div>
          </div>

          {run.masterPlan.presenterProfile?.enabled && (
            <div className="border-t border-[#1E222E] pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                {run.masterPlan.presenterProfile.sourceImageDataUrl && (
                  <img
                    src={run.masterPlan.presenterProfile.sourceImageDataUrl}
                    alt={`${run.masterPlan.presenterProfile.name} reference`}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-lg object-cover border border-[#2A3040] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-blue-400">Animated Explainer Host</div>
                  <div className="text-sm font-semibold text-slate-100 mt-0.5 flex flex-wrap items-center gap-2">
                    <span>{run.masterPlan.presenterProfile.name}</span>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span className="text-xs font-normal text-slate-300">
                      {run.masterPlan.presenterProfile.animationStyle === '2d-illustrated'
                        ? '2D Illustrated Host'
                        : '3D Character Stage'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    {run.masterPlan.presenterProfile.appearanceSummary}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400 shrink-0">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-3 h-3 rounded-sm border border-white/20"
                    style={{ backgroundColor: run.masterPlan.presenterProfile.skinTone }}
                  />
                  Skin
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-3 h-3 rounded-sm border border-white/20"
                    style={{ backgroundColor: run.masterPlan.presenterProfile.hairColor }}
                  />
                  Hair
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-3 h-3 rounded-sm border border-white/20"
                    style={{ backgroundColor: run.masterPlan.presenterProfile.outfitColor }}
                  />
                  Outfit
                </span>
                <span>
                  Eyeglasses: <strong className="text-slate-200">{run.masterPlan.presenterProfile.hasGlasses ? 'Yes' : 'No'}</strong>
                </span>
                <span>
                  Style:{' '}
                  <strong className="text-slate-200">
                    {run.masterPlan.presenterProfile.outfitStyle} · {run.masterPlan.presenterProfile.headwear} · {run.masterPlan.presenterProfile.facialHair}
                  </strong>
                </span>
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-xl border border-[#222632] bg-[#13161D] p-6 text-sm text-slate-400">
          Master Orchestrator is preparing the production brief and parallel agent directives...
        </section>
      )}

      {/* Parallel Agent Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#13161D] border border-[#222632]">
          <button
            type="button"
            onClick={() => setSubTab('research')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'research' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Research Agent · Fact DB ({run.factDb.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('script')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'script' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Script Agent · Storyboard ({run.storyboard.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('asset')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'asset' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Asset Agent · Prompt Builder ({run.assets.length})
          </button>
        </div>
      </div>

      {/* TAB 1: RESEARCH AGENT -> FACT DB */}
      {subTab === 'research' && (
        <div className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-100">Grounded Fact Database</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Structured claims verified via Google Search grounding, URL context, and attached documents
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={factFilter}
                onChange={(e) => setFactFilter(e.target.value)}
                placeholder="Filter Fact DB..."
                className="w-full rounded-lg border border-[#262C3A] bg-[#0D1016] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {filteredFacts.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 border-t border-[#1E222E]">
              {run.stages.research.status === 'running'
                ? 'Research Agent is gathering grounded facts...'
                : 'No matching facts found.'}
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-[#1E222E]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1E222E] text-xs font-medium text-slate-400">
                    <th className="py-3 pr-4 whitespace-nowrap">ID</th>
                    <th className="py-3 pr-4 whitespace-nowrap">Category</th>
                    <th className="py-3 pr-4">Verified Claim</th>
                    <th className="py-3 pr-4">Metric / Detail</th>
                    <th className="py-3 text-right whitespace-nowrap">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1E29] text-xs">
                  {filteredFacts.map((fact) => (
                    <tr key={fact.id} className="hover:bg-[#171B24] transition-colors">
                      <td className="py-3 pr-4 font-mono text-slate-400 whitespace-nowrap tabular-nums">
                        {fact.id}
                      </td>
                      <td className="py-3 pr-4 text-slate-300 font-medium whitespace-nowrap">
                        {fact.category}
                      </td>
                      <td className="py-3 pr-4 text-slate-200 leading-relaxed max-w-md">{fact.claim}</td>
                      <td className="py-3 pr-4 text-slate-400 leading-relaxed">{fact.metricOrDetail}</td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {fact.sourceUrl && fact.sourceUrl.startsWith('http') ? (
                          <a
                            href={fact.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300"
                          >
                            <span className="max-w-[140px] truncate">{fact.sourceTitle || 'Source'}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-slate-500">{fact.sourceTitle || 'Brief Context'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {run.groundingSources.length > 0 && (
            <div className="pt-4 border-t border-[#1E222E] space-y-2">
              <div className="text-xs font-medium text-slate-400">Web Grounding Citations</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                {run.groundingSources.map((src, i) => (
                  <a
                    key={`${src.uri}-${i}`}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-blue-400 transition-colors"
                  >
                    <span className="truncate max-w-[260px]">{src.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SCRIPT AGENT -> STORYBOARD */}
      {subTab === 'script' && (
        <div className="space-y-4">
          {run.storyboard.length === 0 ? (
            <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center text-sm text-slate-500">
              {run.stages.script.status === 'running'
                ? 'Script Agent is drafting scene storyboard...'
                : 'Storyboard will appear once the Script Agent completes.'}
            </div>
          ) : (
            run.storyboard.map((scene) => {
              const asset = run.assets.find((a) => a.sceneNumber === scene.sceneNumber);
              const isEditing = editingScene === scene.sceneNumber;

              return (
                <article
                  key={scene.sceneNumber}
                  className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E222E] pb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs font-semibold text-blue-400 tabular-nums">
                        SCENE {String(scene.sceneNumber).padStart(2, '0')}
                      </span>
                      <h3 className="text-base font-semibold text-slate-100 truncate">{scene.title}</h3>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-400">
                      <span className="font-mono tabular-nums">{scene.targetDurationSec}s target</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {scene.keyStatLabel}: <strong className="text-slate-200">{scene.keyStatValue}</strong>
                      </span>
                      {!isEditing && run.status !== 'running' && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingScene(scene.sceneNumber);
                            setDraftNarration(scene.narration);
                            setDraftCaption(scene.onScreenCaption);
                            setDraftMotion(asset?.cameraMotion || 'zoom-in');
                          }}
                          className="ml-2 px-2.5 py-1 rounded-md border border-[#2A3040] bg-[#181C26] text-xs font-medium text-slate-200 hover:border-slate-500 transition-colors whitespace-nowrap shrink-0"
                        >
                          Edit Scene
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          Voiceover Narration Script
                        </label>
                        <textarea
                          rows={3}
                          value={draftNarration}
                          onChange={(e) => setDraftNarration(e.target.value)}
                          className="w-full rounded-lg border border-[#2C3344] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1">
                            On-Screen Caption
                          </label>
                          <input
                            type="text"
                            value={draftCaption}
                            onChange={(e) => setDraftCaption(e.target.value)}
                            className="w-full rounded-lg border border-[#2C3344] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-400 mb-1">
                            Camera Motion
                          </label>
                          <select
                            value={draftMotion}
                            onChange={(e) => setDraftMotion(e.target.value as CameraMotion)}
                            className="w-full rounded-lg border border-[#2C3344] bg-[#0D1016] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                          >
                            <option value="dolly-zoom">Dolly Zoom (Vertigo)</option>
                            <option value="orbit-360">Orbit 360° Arc</option>
                            <option value="crane-up">Crane Up Reveal</option>
                            <option value="crash-zoom">Crash Zoom</option>
                            <option value="bullet-time">Bullet Time</option>
                            <option value="handheld-cinema">Handheld 35mm Cinema</option>
                            <option value="zoom-in">Zoom In</option>
                            <option value="zoom-out">Zoom Out</option>
                            <option value="pan-right">Pan Right</option>
                            <option value="pan-left">Pan Left</option>
                            <option value="drift">Smooth Drift</option>
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingScene(null)}
                          className="px-3 py-1.5 rounded-lg border border-[#2A3040] text-xs font-medium text-slate-300 hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingScene}
                          onClick={async () => {
                            setSavingScene(true);
                            try {
                              await onUpdateScene(scene.sceneNumber, {
                                narration: draftNarration,
                                onScreenCaption: draftCaption,
                                cameraMotion: draftMotion,
                              });
                              setEditingScene(null);
                            } finally {
                              setSavingScene(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${savingScene ? 'animate-spin' : ''}`} />
                          <span>{savingScene ? 'Re-rendering...' : 'Save & Re-Assemble Video'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <div className="lg:col-span-2 space-y-2">
                        <div className="text-xs font-medium text-slate-400">Narration Script</div>
                        <p className="text-sm text-slate-100 leading-relaxed">{scene.narration}</p>
                        <div className="text-xs text-slate-400 pt-1">
                          Caption: <span className="text-slate-300">{scene.onScreenCaption}</span>
                        </div>
                      </div>
                      <div className="space-y-2 border-t lg:border-t-0 lg:border-l border-[#1E222E] pt-3 lg:pt-0 lg:pl-5">
                        <div className="text-xs font-medium text-slate-400">Visual & Camera Direction</div>
                        <p className="text-xs text-slate-300 leading-relaxed">{scene.visualDescription}</p>
                        <p className="text-xs font-mono text-slate-400">{scene.cameraDirection}</p>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: ASSET AGENT -> PROMPT BUILDER */}
      {subTab === 'asset' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222632] bg-[#13161D] px-5 py-3.5">
            <div className="text-xs text-slate-400">
              Select free Video Agent prompt dialect to copy or pair with keyframe PNG:
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0D1016] border border-[#232836]">
              {PROMPT_ENGINES.map((engine) => (
                <button
                  key={engine}
                  type="button"
                  onClick={() => setPromptEngine(engine)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    promptEngine === engine
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ENGINE_LABELS[engine]}
                </button>
              ))}
            </div>
          </div>

          {run.assets.length === 0 ? (
            <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center text-sm text-slate-500">
              {run.stages.asset.status === 'running'
                ? 'Asset Agent is composing prompts and rendering keyframe plates...'
                : 'Keyframe plates and prompts will appear once the Asset Agent completes.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {run.assets.map((asset) => {
                const activePrompt =
                  promptEngine === 'master'
                    ? asset.masterPrompt
                    : asset.providerPrompts[promptEngine] || asset.masterPrompt;
                const copyId = `${asset.sceneNumber}-${promptEngine}`;

                return (
                  <article
                    key={asset.sceneNumber}
                    className="rounded-xl border border-[#222632] bg-[#13161D] p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
                  >
                    <div className="lg:col-span-5">
                      <div className="overflow-hidden rounded-lg border border-[#252B3B] bg-[#0B0D11]">
                        <img
                          src={asset.keyframeUrl}
                          alt={`Scene ${asset.sceneNumber} generated keyframe plate`}
                          referrerPolicy="no-referrer"
                          className="w-full h-auto object-cover block"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-2.5 text-xs text-slate-400">
                        <span className="font-mono">
                          Scene {String(asset.sceneNumber).padStart(2, '0')} · {asset.cameraMotion}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {asset.colorPalette.map((hex, i) => (
                            <span
                              key={`${hex}-${i}`}
                              title={hex}
                              className="w-3.5 h-3.5 rounded-sm border border-white/20 inline-block"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-medium text-slate-300">
                          {ENGINE_LABELS[promptEngine]} Prompt Specification
                        </div>
                        <div className="flex items-center gap-2">
                          <a
                            href={
                              asset.keyframeUrl.startsWith('data:')
                                ? asset.keyframeUrl
                                : `${asset.keyframeUrl}?download=1`
                            }
                            download={asset.keyframeFile}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#2A3040] bg-[#181C26] text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
                          >
                            Download Keyframe
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopy(copyId, activePrompt)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#2A3040] bg-[#181C26] text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
                          >
                            {copiedKey === copyId ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy Prompt</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[#222734] bg-[#0D1016] p-3.5 text-xs font-mono text-slate-200 leading-relaxed">
                        {activePrompt}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-slate-400 font-medium mb-1">Negative Prompt</div>
                          <div className="text-slate-300 font-mono text-[11px] leading-relaxed">
                            {asset.negativePrompt}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 font-medium mb-1">Art Style & Source</div>
                          <div className="text-slate-300 text-[11px] leading-relaxed">
                            {asset.lightingMood} · {asset.artStyle || asset.layoutVariant}
                          </div>
                          {asset.stockCredit && (
                            <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
                              <span>Visual: {asset.stockCredit}</span>
                              {asset.stockSourceUrl && asset.stockSourceUrl.startsWith('http') && (
                                <a
                                  href={asset.stockSourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300"
                                >
                                  <span className="max-w-[180px] truncate">{asset.stockSourceTitle || 'View Source'}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              )}
                            </div>
                          )}
                          {asset.stockVideoTitle && (
                            <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
                              <span>Video: {asset.stockVideoCredit || 'Free Stock Video'}</span>
                              {asset.stockVideoPageUrl && asset.stockVideoPageUrl.startsWith('http') && (
                                <a
                                  href={asset.stockVideoPageUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300"
                                >
                                  <span className="max-w-[180px] truncate">{asset.stockVideoTitle}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              )}
                            </div>
                          )}
                          {asset.characterScene && (
                            <div className="text-[11px] text-slate-300 mt-1.5 space-y-1">
                              <div className="text-slate-400">
                                3D Style: <span className="text-slate-200">{asset.characterScene.drawingStyle}</span> · Setting:{' '}
                                <span className="text-slate-200">{asset.characterScene.setting}</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {asset.characterScene.characters.map((ch, idx) => (
                                  <span
                                    key={`${ch.name}-${idx}`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#2A3040] bg-[#181C26] text-[10px] text-slate-200"
                                  >
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: ch.outfitColor }}
                                    />
                                    {ch.name} ({ch.action})
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                          {asset.animationPlan && (
                            <div className="text-[11px] text-slate-400 mt-1">
                              Motion FX: {asset.animationPlan.environmentEffect} ({asset.animationPlan.animatedMotifs.length} AI motifs)
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
