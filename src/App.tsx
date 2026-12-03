import { AlertCircle, CheckCircle2, Film, Loader2, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentOutputsView } from './components/AgentOutputsView';
import { FinalVideoView } from './components/FinalVideoView';
import { TopicInputScreen, type TopicSubmissionPayload } from './components/TopicInputScreen';
import { VoiceoverVideoView } from './components/VoiceoverVideoView';
import { WorkflowTopology } from './components/WorkflowTopology';
import type {
  AgentStageId,
  CameraMotion,
  PipelineRun,
  ServerCapabilities,
  VideoProvider,
} from './types/pipeline';

type WorkspaceTab = 'input' | 'orchestrator' | 'media' | 'final';

async function parseApiJson<T>(res: Response): Promise<T> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as T;
  } catch {
    if (res.status === 404 || raw.toLowerCase().includes('page could not be found')) {
      throw new Error(
        'Backend API endpoint not found (404). This app requires the Express + FFmpeg Node server (run via AI Studio preview or "npm start", not static-only hosting).'
      );
    }
    throw new Error(raw.slice(0, 180) || `Server returned HTTP ${res.status}`);
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('input');
  const [agentSubTab, setAgentSubTab] = useState<'research' | 'script' | 'asset'>('research');
  const [selectedStage, setSelectedStage] = useState<AgentStageId>('input');

  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(null);
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [activeRun, setActiveRun] = useState<PipelineRun | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);

  const loadCapabilitiesAndRuns = useCallback(async () => {
    try {
      const [capRes, runsRes] = await Promise.all([fetch('/api/capabilities'), fetch('/api/runs')]);
      if (capRes.ok) {
        const capData = (await capRes.json()) as ServerCapabilities;
        setCapabilities(capData);
      }
      if (runsRes.ok) {
        const runsData = (await runsRes.json()) as { runs: PipelineRun[] };
        setRuns(runsData.runs || []);
      }
    } catch {
      // Initial load retry handled gracefully on next interaction
    }
  }, []);

  useEffect(() => {
    void loadCapabilitiesAndRuns();
  }, [loadCapabilitiesAndRuns]);

  const subscribeToRunStream = useCallback((runId: string) => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
    eventSourceRef.current = es;

    es.onmessage = (event) => {
      try {
        const updated = JSON.parse(event.data) as PipelineRun;
        setActiveRun(updated);
        setRuns((prev) => {
          const exists = prev.some((r) => r.runId === updated.runId);
          return exists
            ? prev.map((r) => (r.runId === updated.runId ? updated : r))
            : [updated, ...prev];
        });
        if (updated.status === 'completed' || updated.status === 'error') {
          es.close();
          eventSourceRef.current = null;
        }
      } catch {
        // Ignore malformed heartbeat frame
      }
    };

    es.onerror = () => {
      // EventSource handles transient reconnects; close cleanly if already finished
      setActiveRun((curr) => {
        if (curr && (curr.status === 'completed' || curr.status === 'error')) {
          es.close();
          eventSourceRef.current = null;
        }
        return curr;
      });
    };
  }, []);

  useEffect(() => {
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
  }, []);

  const handleStartPipeline = async (payload: TopicSubmissionPayload) => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const formData = new FormData();
      formData.append('topic', payload.topic);
      formData.append('urls', JSON.stringify(payload.urls));
      formData.append('aspectRatio', payload.aspectRatio);
      formData.append('sceneCount', String(payload.sceneCount));
      formData.append('voiceName', payload.voiceName);
      formData.append('voiceStyle', payload.voiceStyle);
      formData.append('videoProvider', payload.videoProvider);
      formData.append('burnSubtitles', String(payload.burnSubtitles));
      if (payload.pdfFile) {
        formData.append('pdf', payload.pdfFile);
      }

      const res = await fetch('/api/pipeline/start', {
        method: 'POST',
        body: formData,
      });

      const data = await parseApiJson<{ run?: PipelineRun; error?: string }>(res);
      if (!res.ok || !data.run) {
        throw new Error(data.error || `Failed to start pipeline (HTTP ${res.status})`);
      }

      setActiveRun(data.run);
      setRuns((prev) => [data.run!, ...prev]);
      setActiveTab('orchestrator');
      setSelectedStage('orchestrator');
      subscribeToRunStream(data.run.runId);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to start pipeline');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateScene = async (
    sceneNumber: number,
    updates: { narration?: string; onScreenCaption?: string; cameraMotion?: CameraMotion }
  ) => {
    if (!activeRun) return;
    const res = await fetch(
      `/api/runs/${encodeURIComponent(activeRun.runId)}/scenes/${sceneNumber}/update`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      }
    );
    const data = await parseApiJson<{ run?: PipelineRun; error?: string }>(res);
    if (!res.ok || !data.run) {
      throw new Error(data.error || `Failed to update scene (HTTP ${res.status})`);
    }
    setActiveRun(data.run);
    subscribeToRunStream(data.run.runId);
  };

  const handleUploadSceneClip = async (
    sceneNumber: number,
    file: File,
    sourceTool: VideoProvider
  ) => {
    if (!activeRun) return;
    const formData = new FormData();
    formData.append('clip', file);
    formData.append('sourceTool', sourceTool);
    const res = await fetch(
      `/api/runs/${encodeURIComponent(activeRun.runId)}/scenes/${sceneNumber}/upload-clip`,
      {
        method: 'POST',
        body: formData,
      }
    );
    const data = await parseApiJson<{ run?: PipelineRun; error?: string }>(res);
    if (!res.ok || !data.run) {
      throw new Error(data.error || `Failed to upload scene clip (HTTP ${res.status})`);
    }
    setActiveRun(data.run);
    subscribeToRunStream(data.run.runId);
  };

  const handleSelectStageNode = (stageId: AgentStageId) => {
    setSelectedStage(stageId);
    if (stageId === 'input') {
      setActiveTab('input');
    } else if (stageId === 'orchestrator' || stageId === 'research') {
      setAgentSubTab('research');
      setActiveTab('orchestrator');
    } else if (stageId === 'script') {
      setAgentSubTab('script');
      setActiveTab('orchestrator');
    } else if (stageId === 'asset') {
      setAgentSubTab('asset');
      setActiveTab('orchestrator');
    } else if (stageId === 'voiceover' || stageId === 'video') {
      setActiveTab('media');
    } else if (stageId === 'editing' || stageId === 'final') {
      setActiveTab('final');
    }
  };

  const handleSelectSavedRun = async (runId: string) => {
    if (!runId) return;
    try {
      const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { run: PipelineRun };
      setActiveRun(data.run);
      if (data.run.status === 'running') {
        subscribeToRunStream(data.run.runId);
      }
      if (data.run.finalVideo) {
        setActiveTab('final');
        setSelectedStage('final');
      } else {
        setActiveTab('orchestrator');
        setSelectedStage('orchestrator');
      }
    } catch {
      // Ignore transient fetch failure
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F4F5F7] flex flex-col">
      {/* Strict 3-Zone Top Navigation Contract */}
      <header className="border-b border-[#1E222E] bg-[#0D1016]">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('input');
              setSelectedStage('input');
            }}
            className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            SceneFlow Studio
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav aria-label="Pipeline stages" className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => {
                setActiveTab('input');
                setSelectedStage('input');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'input'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Topic Input
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('orchestrator');
                setSelectedStage('orchestrator');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'orchestrator'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Agents & Storyboard
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('media');
                setSelectedStage('voiceover');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'media'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Voice & Video
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('final');
                setSelectedStage('final');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'final'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Final MP4
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('input');
                setSelectedStage('input');
                setSubmitError(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Production</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Toolbar (Run selector + Status + Mobile Stage Switcher) */}
      <div className="border-b border-[#191D28] bg-[#0B0D11]">
        <div className="max-w-[1440px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 min-w-0">
            {runs.length > 0 ? (
              <div className="flex items-center gap-2.5">
                <label htmlFor="run-selector" className="text-xs text-slate-400 whitespace-nowrap">
                  Production Run
                </label>
                <select
                  id="run-selector"
                  value={activeRun?.runId || ''}
                  onChange={(e) => void handleSelectSavedRun(e.target.value)}
                  className="rounded-lg border border-[#232836] bg-[#13161D] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 max-w-[280px] truncate"
                >
                  <option value="" disabled>
                    Select a run...
                  </option>
                  {runs.map((r) => (
                    <option key={r.runId} value={r.runId}>
                      {r.masterPlan?.projectTitle || r.input.topic?.slice(0, 42) || r.runId} ({r.status})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <span className="text-xs text-slate-400">
                Screen 1: Topic Input · Ready for first production run
              </span>
            )}

            {activeRun && (
              <div className="flex items-center gap-2 text-xs">
                {activeRun.status === 'running' && (
                  <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Pipeline Executing
                  </span>
                )}
                {activeRun.status === 'completed' && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Completed
                  </span>
                )}
                {activeRun.status === 'error' && (
                  <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Error
                  </span>
                )}
                {activeRun.finalVideo && activeTab !== 'final' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('final');
                      setSelectedStage('final');
                    }}
                    className="inline-flex items-center gap-1.5 ml-2 px-3 py-1 rounded-md bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>Open Final MP4</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Mobile compact nav */}
          <div className="flex md:hidden items-center gap-1 p-1 rounded-lg bg-[#13161D] border border-[#222632]">
            {(
              [
                ['input', 'Input'],
                ['orchestrator', 'Agents'],
                ['media', 'Audio/Clip'],
                ['final', 'Final MP4'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  activeTab === id ? 'bg-blue-600 text-white' : 'text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Missing API Key / FFmpeg Notice */}
      {capabilities && (!capabilities.geminiConfigured || !capabilities.ffmpegAvailable) && (
        <div className="max-w-[1440px] w-full mx-auto px-6 pt-4">
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            {!capabilities.geminiConfigured && (
              <div>
                GEMINI_API_KEY is not configured. Open <strong>Settings &gt; Secrets</strong> and add
                GEMINI_API_KEY to enable orchestration, research, scriptwriting, and TTS.
              </div>
            )}
            {!capabilities.ffmpegAvailable && (
              <div>FFmpeg was not detected on the server PATH. Video assembly requires FFmpeg.</div>
            )}
          </div>
        </div>
      )}

      {/* Main 1440px Studio Grid */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Stage Viewport */}
          <div className="lg:col-span-8 min-w-0">
            {activeRun?.status === 'error' && activeTab !== 'input' && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3.5 text-sm text-red-300"
              >
                {activeRun.error || 'An error occurred during pipeline execution.'}
              </div>
            )}

            {activeTab === 'input' && (
              <TopicInputScreen
                capabilities={capabilities}
                isSubmitting={isSubmitting}
                errorMessage={submitError}
                onSubmit={handleStartPipeline}
              />
            )}

            {activeTab === 'orchestrator' &&
              (activeRun ? (
                <AgentOutputsView
                  key={`${activeRun.runId}-${agentSubTab}`}
                  run={activeRun}
                  initialTab={agentSubTab}
                  onUpdateScene={handleUpdateScene}
                />
              ) : (
                <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center space-y-3">
                  <h2 className="text-base font-semibold text-slate-100">No Active Production Run</h2>
                  <p className="text-sm text-slate-400">
                    Start a production from Topic Input to view the Master Orchestrator, Fact DB, Storyboard, and Prompt Builder.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('input')}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
                  >
                    Go to Topic Input
                  </button>
                </div>
              ))}

            {activeTab === 'media' &&
              (activeRun ? (
                <VoiceoverVideoView
                  run={activeRun}
                  onUploadSceneClip={handleUploadSceneClip}
                />
              ) : (
                <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center text-sm text-slate-400">
                  Start a pipeline run from Topic Input to inspect Gemini TTS voiceovers and scene clips.
                </div>
              ))}

            {activeTab === 'final' &&
              (activeRun ? (
                <FinalVideoView run={activeRun} />
              ) : (
                <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center text-sm text-slate-400">
                  Start a pipeline run from Topic Input to assemble and download the Final MP4 Video.
                </div>
              ))}
          </div>

          {/* Persistent Workflow Topology Sidebar */}
          <aside className="lg:col-span-4 lg:sticky lg:top-6">
            <WorkflowTopology
              stages={activeRun?.stages}
              activeStage={selectedStage}
              onSelectStage={handleSelectStageNode}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
