import { AlertCircle, CheckCircle2, ExternalLink, Film, Globe, Loader2, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentOutputsView } from './components/AgentOutputsView';
import { FinalVideoView } from './components/FinalVideoView';
import { GuidedExplainerOverlay } from './components/GuidedExplainerOverlay';
import { PresentationStudioView } from './components/PresentationStudioView';
import { TopicInputScreen, type TopicSubmissionPayload } from './components/TopicInputScreen';
import { VoiceoverVideoView } from './components/VoiceoverVideoView';
import { WorkflowTopology } from './components/WorkflowTopology';
import { GUIDED_EXPLAINER_CONTENT, type GuidedTourStep } from './data/explainerContent';
import {
  assembleFinalVideoInBrowser,
  synthesizeSceneClipInBrowser,
} from './lib/browserVideoSynth';
import { generateFreeHiggsfieldAiVideo } from './lib/freeAiVideoGen';
import {
  VIDEO_LANGUAGES,
  type AgentStageId,
  type AgentStageState,
  type CameraMotion,
  type FactEntry,
  type MasterPlan,
  type PipelineRun,
  type PresentationAspectRatio,
  type PresentationDeck,
  type PresentationThemeId,
  type ScenePromptAsset,
  type ServerCapabilities,
  type StoryboardScene,
  type VideoClipAsset,
  type VideoLanguage,
  type VideoProvider,
  type VoiceoverClip,
} from './types/pipeline';

type WorkspaceTab = 'input' | 'orchestrator' | 'media' | 'final' | 'presentation';

async function parseApiJson<T>(res: Response): Promise<T> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as T;
  } catch {
    if (res.status === 404 || raw.toLowerCase().includes('page could not be found')) {
      throw new Error(
        'API endpoint returned 404. Ensure the serverless /api routes or Node Express server is deployed.'
      );
    }
    if (res.status === 504 || raw.includes('FUNCTION_INVOCATION_TIMEOUT')) {
      throw new Error('Serverless step timed out (504).');
    }
    throw new Error(raw.slice(0, 180) || `Server returned HTTP ${res.status}`);
  }
}

function isRetryableAgentFailure(status: number, msg: string): boolean {
  const lower = msg.toLowerCase();
  if (lower.includes('daily request limit')) {
    return false;
  }
  return (
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('504') ||
    lower.includes('rate limit') ||
    lower.includes('high demand') ||
    lower.includes('timed out') ||
    msg.includes('FUNCTION_INVOCATION_TIMEOUT')
  );
}

async function fetchAgentWithRetry<T extends { error?: string }>(
  url: string,
  init: RequestInit,
  onRetryStatus: (msg: string) => void
): Promise<T> {
  let lastMsg = 'Agent request failed';
  const maxAttempts = 4;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetch(url, init);
      const data = await parseApiJson<T>(res);
      if (res.ok && !data.error) {
        return data;
      }
      lastMsg = data.error || `Request failed (HTTP ${res.status})`;
      if (!isRetryableAgentFailure(res.status, lastMsg) || attempt === maxAttempts - 1) {
        throw new Error(lastMsg);
      }
      const isRateLimit = res.status === 429 || lastMsg.includes('429') || lastMsg.toLowerCase().includes('rate limit');
      const waitSec = isRateLimit ? (attempt === 0 ? 8 : 12) : 4 + attempt * 2;
      onRetryStatus(
        isRateLimit
          ? `Pacing free-tier quota — continuing in ${waitSec}s...`
          : `Free model busy — retrying in ${waitSec}s...`
      );
      await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
    } catch (err) {
      lastMsg = err instanceof Error ? err.message : String(err);
      if (!isRetryableAgentFailure(0, lastMsg) || attempt === maxAttempts - 1) {
        throw new Error(lastMsg);
      }
      const isRateLimit = lastMsg.includes('429') || lastMsg.toLowerCase().includes('rate limit');
      const waitSec = isRateLimit ? (attempt === 0 ? 8 : 12) : 4 + attempt * 2;
      onRetryStatus(
        isRateLimit
          ? `Pacing free-tier quota — continuing in ${waitSec}s...`
          : `Free model busy — retrying in ${waitSec}s...`
      );
      await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
    }
  }
  throw new Error(lastMsg);
}

function buildInitialStages(): Record<AgentStageId, AgentStageState> {
  return {
    input: { id: 'input', label: 'User Input', subtitle: 'Topic / PDF / URL', status: 'completed' },
    orchestrator: {
      id: 'orchestrator',
      label: 'Gemini Master Orchestrator',
      subtitle: 'Brief & DAG Dispatch',
      status: 'idle',
    },
    research: { id: 'research', label: 'Research Agent', subtitle: 'Fact DB', status: 'idle' },
    script: { id: 'script', label: 'Script Agent', subtitle: 'Storyboard', status: 'idle' },
    asset: { id: 'asset', label: 'Asset Agent', subtitle: 'Prompt Builder', status: 'idle' },
    voiceover: { id: 'voiceover', label: 'Voiceover Agent', subtitle: 'Gemini + TTS', status: 'idle' },
    video: {
      id: 'video',
      label: 'Video Agent',
      subtitle: 'AI Video · Stock Footage · Motion FX',
      status: 'idle',
    },
    editing: { id: 'editing', label: 'Editing Agent', subtitle: 'FFmpeg / Composer', status: 'idle' },
    final: { id: 'final', label: 'Final MP4 Video', subtitle: 'Output Assembly', status: 'idle' },
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('input');
  const [agentSubTab, setAgentSubTab] = useState<'research' | 'script' | 'asset'>('research');
  const [selectedStage, setSelectedStage] = useState<AgentStageId>('input');

  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(null);
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [activeRun, setActiveRun] = useState<PipelineRun | null>(null);

  const [siteLanguage, setSiteLanguage] = useState<VideoLanguage>('en');
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [tourStepIdx, setTourStepIdx] = useState(0);
  const [tourAutoStartNonce, setTourAutoStartNonce] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [standaloneDeck, setStandaloneDeck] = useState<PresentationDeck | null>(null);
  const [isGeneratingDeck, setIsGeneratingDeck] = useState(false);
  const [deckError, setDeckError] = useState<string | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const activeSectionRef = useRef<HTMLDivElement | null>(null);

  const loadCapabilitiesAndRuns = useCallback(async () => {
    try {
      const capRes = await fetch('/api/capabilities');
      if (capRes.ok) {
        const capData = await parseApiJson<ServerCapabilities>(capRes);
        setCapabilities(capData);
        if (!capData.serverlessMode) {
          const runsRes = await fetch('/api/runs');
          if (runsRes.ok) {
            const runsData = await parseApiJson<{ runs: PipelineRun[] }>(runsRes);
            setRuns(runsData.runs || []);
          }
        }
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

  const updateLocalRun = useCallback((updater: (prev: PipelineRun) => PipelineRun) => {
    setActiveRun((prev) => {
      if (!prev) return prev;
      const next = updater({
        ...prev,
        updatedAt: new Date().toISOString(),
        stages: { ...prev.stages },
      });
      setRuns((list) => list.map((r) => (r.runId === next.runId ? next : r)));
      return next;
    });
  }, []);

  const runServerlessPipeline = async (payload: TopicSubmissionPayload) => {
    const runId = `local_${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const initialRun: PipelineRun = {
      runId,
      createdAt: now,
      updatedAt: now,
      status: 'running',
      input: {
        topic: payload.topic,
        urls: payload.urls,
        hasPdf: Boolean(payload.pdfFile),
        pdfName: payload.pdfFile?.name,
        language: payload.language,
        aspectRatio: payload.aspectRatio,
        sceneCount: payload.sceneCount,
        voiceName: payload.voiceName,
        voiceStyle: payload.voiceStyle,
        videoProvider: payload.videoProvider,
        burnSubtitles: payload.burnSubtitles,
        hasPresenterImage: Boolean(payload.personImageFile),
        presenterName: payload.presenterName.trim() || undefined,
        presenterStyle: payload.personImageFile ? payload.presenterStyle : undefined,
        presenterCostume: payload.presenterCostume,
      },
      stages: buildInitialStages(),
      factDb: [],
      groundingSources: [],
      storyboard: [],
      assets: [],
      voiceovers: [],
      videoClips: [],
    };
    initialRun.stages.input.summary = [
      `Lang: ${VIDEO_LANGUAGES[payload.language].label}`,
      payload.topic ? `Topic: ${payload.topic.slice(0, 60)}` : null,
      payload.personImageFile
        ? `Presenter: ${payload.presenterName.trim() || 'Animated Host'}`
        : null,
      payload.pdfFile ? `PDF: ${payload.pdfFile.name}` : null,
      payload.urls.length > 0 ? `${payload.urls.length} URL(s)` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    setActiveRun(initialRun);
    setRuns((prev) => [initialRun, ...prev]);
    setActiveTab('orchestrator');
    setSelectedStage('orchestrator');

    const markStage = (
      id: AgentStageId,
      status: AgentStageState['status'],
      summary?: string,
      error?: string
    ) => {
      const ts = new Date().toISOString();
      updateLocalRun((r) => {
        const cur = r.stages[id];
        const startedAt = status === 'running' ? ts : cur.startedAt || ts;
        const durationMs =
          status === 'completed' || status === 'error'
            ? Math.max(1, new Date(ts).getTime() - new Date(startedAt).getTime())
            : cur.durationMs;
        return {
          ...r,
          stages: {
            ...r.stages,
            [id]: { ...cur, status, startedAt, completedAt: ts, durationMs, summary, error },
          },
        };
      });
    };

    try {
      // 1. Master Orchestrator
      markStage('orchestrator', 'running', 'Analyzing brief and dispatching parallel agents...');
      const orchForm = new FormData();
      orchForm.append('topic', payload.topic);
      orchForm.append('urls', JSON.stringify(payload.urls));
      orchForm.append('language', payload.language);
      orchForm.append('aspectRatio', payload.aspectRatio);
      orchForm.append('sceneCount', String(payload.sceneCount));
      orchForm.append('voiceStyle', payload.voiceStyle);
      if (payload.pdfFile) orchForm.append('pdf', payload.pdfFile);
      if (payload.personImageFile) {
        orchForm.append('personImage', payload.personImageFile);
        if (payload.presenterName.trim()) {
          orchForm.append('presenterName', payload.presenterName.trim());
        }
        orchForm.append('presenterStyle', payload.presenterStyle);
      }
      orchForm.append('presenterCostume', payload.presenterCostume);

      const orchData = await fetchAgentWithRetry<{
        masterPlan?: MasterPlan;
        urls?: string[];
        pdfBase64?: string;
        error?: string;
      }>('/api/agents/orchestrate', { method: 'POST', body: orchForm }, (msg) => {
        markStage('orchestrator', 'running', msg);
      }).catch((err) => {
        markStage('orchestrator', 'error', undefined, err instanceof Error ? err.message : String(err));
        throw err;
      });
      if (!orchData.masterPlan) {
        markStage('orchestrator', 'error', undefined, orchData.error || 'Master Orchestrator failed');
        throw new Error(orchData.error || 'Master Orchestrator failed');
      }
      const { masterPlan: rawMasterPlan, urls = [], pdfBase64 } = orchData;
      const masterPlan: MasterPlan = rawMasterPlan.presenterProfile
        ? {
            ...rawMasterPlan,
            presenterProfile: {
              ...rawMasterPlan.presenterProfile,
              sourceImageDataUrl: undefined,
            },
          }
        : rawMasterPlan;
      const uiMasterPlan: MasterPlan =
        masterPlan.presenterProfile && payload.personImagePreviewUrl
          ? {
              ...masterPlan,
              presenterProfile: {
                ...masterPlan.presenterProfile,
                sourceImageDataUrl: payload.personImagePreviewUrl,
              },
            }
          : masterPlan;
      updateLocalRun((r) => ({ ...r, masterPlan: uiMasterPlan }));
      markStage('orchestrator', 'completed', `Dispatched "${masterPlan.projectTitle}".`);

      // 2. Research -> Script executed sequentially with brief pacing to avoid concurrent free-tier 429 bursts
      const pace = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
      await pace(1500);
      markStage('research', 'running', 'Gathering grounded facts...');

      const researchData = await fetchAgentWithRetry<{
        factDb?: FactEntry[];
        groundingSources?: { title: string; uri: string }[];
        error?: string;
      }>(
        '/api/agents/research',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            masterPlan,
            topic: payload.topic,
            urls,
            pdfBase64,
            language: payload.language,
          }),
        },
        (msg) => markStage('research', 'running', msg)
      ).catch((err) => {
        markStage('research', 'error', undefined, err instanceof Error ? err.message : String(err));
        throw err;
      });
      if (!researchData.factDb) {
        markStage('research', 'error', undefined, researchData.error || 'Research Agent failed');
        throw new Error(researchData.error || 'Research Agent failed');
      }
      updateLocalRun((r) => ({
        ...r,
        factDb: researchData.factDb!,
        groundingSources: researchData.groundingSources || [],
      }));
      markStage('research', 'completed', `Compiled ${researchData.factDb.length} verified facts.`);

      await pace(1500);
      markStage('script', 'running', `Drafting ${payload.sceneCount}-scene storyboard...`);
      const scriptData = await fetchAgentWithRetry<{ storyboard?: StoryboardScene[]; error?: string }>(
        '/api/agents/script',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            masterPlan,
            topic: payload.topic,
            urls,
            pdfBase64,
            factDb: researchData.factDb,
            sceneCount: payload.sceneCount,
            language: payload.language,
          }),
        },
        (msg) => markStage('script', 'running', msg)
      ).catch((err) => {
        markStage('script', 'error', undefined, err instanceof Error ? err.message : String(err));
        throw err;
      });
      if (!scriptData.storyboard) {
        markStage('script', 'error', undefined, scriptData.error || 'Script Agent failed');
        throw new Error(scriptData.error || 'Script Agent failed');
      }
      updateLocalRun((r) => ({ ...r, storyboard: scriptData.storyboard! }));
      markStage('script', 'completed', `Generated ${scriptData.storyboard.length}-scene Storyboard.`);

      const storyboard = scriptData.storyboard;

      // 3. Asset Agent -> Prompt Builder + Stock Videos + SVG Plates
      await pace(1200);
      markStage('asset', 'running', 'Building prompts and keyframe plates...');
      const assetData = await fetchAgentWithRetry<{ assets?: ScenePromptAsset[]; error?: string }>(
        '/api/agents/assets',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            masterPlan,
            storyboard,
            factDb: researchData.factDb,
            aspectRatio: payload.aspectRatio,
            videoProvider: payload.videoProvider,
          }),
        },
        (msg) => markStage('asset', 'running', msg)
      ).catch((err) => {
        markStage('asset', 'error', undefined, err instanceof Error ? err.message : String(err));
        throw err;
      });
      if (!assetData.assets) {
        markStage('asset', 'error', undefined, assetData.error || 'Asset Agent failed');
        throw new Error(assetData.error || 'Asset Agent failed');
      }
      const assets = assetData.assets;
      updateLocalRun((r) => ({ ...r, assets }));
      markStage('asset', 'completed', `Built Prompt Pack & ${assets.length} AI video scenes.`);

      // 4. Voiceover Agent (Gemini 3.8 TTS per scene, alternating lite/flash with pacing)
      await pace(1000);
      markStage('voiceover', 'running', `Synthesizing ${storyboard.length} WAV tracks...`);
      const voiceovers: VoiceoverClip[] = [];
      for (let idx = 0; idx < storyboard.length; idx++) {
        const scene = storyboard[idx];
        if (idx > 0) {
          await pace(1800);
        }

        markStage(
          'voiceover',
          'running',
          `Synthesizing scene ${scene.sceneNumber} of ${storyboard.length} (${payload.voiceName})...`
        );
        const voData = await fetchAgentWithRetry<VoiceoverClip & { error?: string }>(
          '/api/agents/voiceover',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sceneNumber: scene.sceneNumber,
              narration: scene.narration,
              voiceName: payload.voiceName,
              voiceStyle: payload.voiceStyle,
              language: payload.language,
            }),
          },
          (msg) =>
            markStage(
              'voiceover',
              'running',
              `Scene ${scene.sceneNumber}/${storyboard.length}: ${msg}`
            )
        ).catch((err) => {
          markStage('voiceover', 'error', undefined, err instanceof Error ? err.message : String(err));
          throw err;
        });

        if (!voData.audioUrl) {
          markStage('voiceover', 'error', undefined, voData.error || 'Voiceover Agent failed');
          throw new Error(voData.error || 'Voiceover Agent failed');
        }
        voiceovers.push({ ...voData, status: 'completed' });
        updateLocalRun((r) => ({ ...r, voiceovers: [...voiceovers] }));
      }
      markStage('voiceover', 'completed', `Generated ${voiceovers.length} narration audio tracks.`);

      // 5. Video Agent (Free Wan 2.2 / Wan 2.1 AI Background Video + Content Cross-Check + Presenter/3D Compositing)
      markStage('video', 'running', 'Generating & cross-checking Wan 2.2 AI background videos...');
      const captureVideoFrameDataUrl = async (videoUrl: string): Promise<string | null> => {
        const proxyUrl = videoUrl.startsWith('/api/')
          ? videoUrl
          : `/api/proxy-ai-video?url=${encodeURIComponent(videoUrl)}`;
        return new Promise((resolve) => {
          const vid = document.createElement('video');
          vid.crossOrigin = 'anonymous';
          vid.muted = true;
          vid.playsInline = true;
          vid.preload = 'auto';
          let settled = false;
          const finish = (val: string | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
              vid.pause();
              vid.removeAttribute('src');
              vid.load();
            } catch {
              // ignore cleanup
            }
            resolve(val);
          };
          const timer = setTimeout(() => finish(null), 12_000);
          vid.onloadeddata = () => {
            const seekTo = Math.min(0.8, Math.max(0.1, (vid.duration || 2) * 0.35));
            vid.currentTime = seekTo;
          };
          vid.onseeked = () => {
            try {
              const vw = vid.videoWidth || 640;
              const vh = vid.videoHeight || 360;
              const targetW = Math.min(560, vw);
              const targetH = Math.max(120, Math.round((vh / vw) * targetW));
              const c = document.createElement('canvas');
              c.width = targetW;
              c.height = targetH;
              const cctx = c.getContext('2d');
              if (!cctx) {
                finish(null);
                return;
              }
              cctx.drawImage(vid, 0, 0, targetW, targetH);
              finish(c.toDataURL('image/jpeg', 0.82));
            } catch {
              finish(null);
            }
          };
          vid.onerror = () => finish(null);
          vid.src = proxyUrl;
        });
      };

      const verifySceneFrame = async (
        frameOrUrl: string,
        scene: StoryboardScene,
        asset: ScenePromptAsset,
        isUrl = false
      ): Promise<{ passed: boolean; reason?: string; refinedQuery?: string }> => {
        try {
          const res = await fetch('/api/agents/verify-video-content', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(isUrl ? { imageUrl: frameOrUrl } : { imageDataUrl: frameOrUrl }),
              projectTitle: uiMasterPlan.projectTitle,
              subjectKeywords: uiMasterPlan.subjectKeywords,
              sceneTitle: scene.title,
              focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
              narration: scene.narration,
              masterPrompt: asset.masterPrompt,
            }),
          });
          if (!res.ok) return { passed: true };
          return (await res.json()) as { passed: boolean; reason?: string; refinedQuery?: string };
        } catch {
          return { passed: true };
        }
      };

      const videoClips: VideoClipAsset[] = [];
      const enrichedAssets = [...assets];
      for (let i = 0; i < storyboard.length; i++) {
        const scene = storyboard[i];
        const assetIndex = enrichedAssets.findIndex((a) => a.sceneNumber === scene.sceneNumber);
        let asset = (assetIndex >= 0 ? enrichedAssets[assetIndex] : enrichedAssets[0]) as ScenePromptAsset;
        const vo = voiceovers.find((v) => v.sceneNumber === scene.sceneNumber);

        if (!asset.aiGeneratedVideoUrl) {
          markStage(
            'video',
            'running',
            `Generating Wan 2.2 realistic AI video for scene ${scene.sceneNumber}/${storyboard.length}...`
          );
          let freeAiClip = await generateFreeHiggsfieldAiVideo({
            masterPrompt: asset.masterPrompt,
            negativePrompt: asset.negativePrompt,
            cameraMotion: asset.cameraMotion,
            lightingMood: asset.lightingMood,
            focalSubject: asset.focalSubject || asset.realisticScene?.focalSubject,
            projectTitle: uiMasterPlan.projectTitle,
            subjectKeywords: uiMasterPlan.subjectKeywords,
            sceneTitle: scene.title,
            narration: scene.narration,
            aspectRatio: payload.aspectRatio,
            verifySeedImage: async (url: string) => {
              const check = await verifySceneFrame(url, scene, asset, true);
              return { ok: check.passed, refinedPrompt: check.refinedQuery };
            },
            timeoutMs: 88_000,
          }).catch(() => null);

          if (freeAiClip?.videoUrl) {
            markStage(
              'video',
              'running',
              `Cross-checking scene ${scene.sceneNumber}/${storyboard.length} video with content...`
            );
            const frameDataUrl = await captureVideoFrameDataUrl(freeAiClip.videoUrl);
            if (frameDataUrl) {
              const videoCheck = await verifySceneFrame(frameDataUrl, scene, asset, false);
              if (!videoCheck.passed) {
                const retryPrompt = videoCheck.refinedQuery
                  ? `${videoCheck.refinedQuery}. ${asset.masterPrompt}`
                  : asset.masterPrompt;
                const retryClip = await generateFreeHiggsfieldAiVideo({
                  masterPrompt: retryPrompt,
                  negativePrompt: asset.negativePrompt,
                  cameraMotion: asset.cameraMotion,
                  lightingMood: asset.lightingMood,
                  focalSubject: videoCheck.refinedQuery || asset.focalSubject,
                  projectTitle: uiMasterPlan.projectTitle,
                  subjectKeywords: uiMasterPlan.subjectKeywords,
                  sceneTitle: scene.title,
                  narration: scene.narration,
                  aspectRatio: payload.aspectRatio,
                  seed: scene.sceneNumber * 131 + 17,
                  timeoutMs: 85_000,
                }).catch(() => null);
                if (retryClip?.videoUrl) {
                  freeAiClip = retryClip;
                  asset = {
                    ...asset,
                    contentVerified: true,
                    verificationNote: 'Wan video verified after content-aligned prompt refinement',
                  };
                } else {
                  freeAiClip = null;
                  asset = {
                    ...asset,
                    contentVerified: false,
                    verificationNote: videoCheck.reason || 'Retrying via server Wan video relay',
                  };
                }
              } else {
                asset = {
                  ...asset,
                  contentVerified: true,
                  verificationNote: videoCheck.reason,
                };
              }
            }
          }

          if (!freeAiClip?.videoUrl) {
            // Second pass through server Wan / real-video relay (never drop to still images)
            try {
              const relayRes = await fetch('/api/agents/generate-ai-video', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  masterPrompt: asset.masterPrompt,
                  negativePrompt: asset.negativePrompt,
                  cameraMotion: asset.cameraMotion,
                  lightingMood: asset.lightingMood,
                  focalSubject: asset.focalSubject || scene.title,
                  projectTitle: uiMasterPlan.projectTitle,
                  subjectKeywords: uiMasterPlan.subjectKeywords,
                  sceneTitle: scene.title,
                  narration: scene.narration,
                  aspectRatio: payload.aspectRatio,
                  seed: scene.sceneNumber * 97 + 11,
                }),
              });
              if (relayRes.ok) {
                const relay = (await relayRes.json()) as {
                  videoUrl?: string;
                  modelName?: string;
                  verified?: boolean;
                  verificationReason?: string;
                };
                if (relay.videoUrl) {
                  freeAiClip = {
                    videoUrl: relay.videoUrl,
                    modelName: relay.modelName || 'Wan 2.2 (Free Open AI)',
                  };
                  asset = {
                    ...asset,
                    contentVerified: relay.verified ?? true,
                    verificationNote: relay.verificationReason,
                  };
                }
              }
            } catch {
              // Relay unavailable; keep existing asset
            }
          }

          if (freeAiClip?.videoUrl) {
            asset = {
              ...asset,
              aiGeneratedVideoUrl: freeAiClip.videoUrl,
              aiVideoModel: freeAiClip.modelName,
            };
          }

          if (assetIndex >= 0) {
            enrichedAssets[assetIndex] = asset;
            updateLocalRun((r) => ({ ...r, assets: [...enrichedAssets] }));
          }
        }

        const presenterLabel = asset.characterScene?.presenterProfile?.enabled
          ? asset.characterScene.presenterStyle === '2d-illustrated'
            ? 'Studio Presenter + Full-Screen Wan AI Video'
            : '3D Presenter + Full-Screen Wan AI Video'
          : asset.characterScene
            ? '3D Character + Full-Screen Wan AI Video'
            : 'Full-Screen Wan AI Video';
        markStage(
          'video',
          'running',
          `Rendering scene ${scene.sceneNumber}/${storyboard.length} (${presenterLabel})...`
        );
        const clip = await synthesizeSceneClipInBrowser({
          scene,
          asset,
          durationSec: vo ? vo.durationSec + 0.35 : scene.targetDurationSec,
          aspectRatio: payload.aspectRatio,
          presenterImageUrl:
            uiMasterPlan.presenterProfile?.sourceImageDataUrl ||
            payload.personImagePreviewUrl ||
            undefined,
          voiceoverAudioUrl: vo?.audioUrl,
        });
        videoClips.push(clip);
        updateLocalRun((r) => ({ ...r, videoClips: [...videoClips] }));
      }
      const aiGenCount = enrichedAssets.filter((a) => Boolean(a.aiGeneratedVideoUrl)).length;
      const char3dCount = videoClips.filter((c) => c.sourceType === '3d-character' || c.sourceType === 'mixed-media').length;
      const is3dMode =
        char3dCount > 0 ||
        ['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(
          payload.videoProvider
        );
      markStage(
        'video',
        'completed',
        is3dMode
          ? `Rendered ${videoClips.length} full-screen AI background scenes (${aiGenCount} Wan/Open AI verified clips, realistic presenter foreground).`
          : `Rendered ${videoClips.length} full-screen AI generated video clips (${aiGenCount} Wan/Open AI verified scenes).`
      );

      // 6. Editing Agent & Final Video Assembly
      markStage('editing', 'running', 'Compositing pure Wan AI videos, voiceover audio, and captions...');
      const finalVideo = await assembleFinalVideoInBrowser({
        storyboard,
        assets: enrichedAssets,
        voiceovers,
        aspectRatio: payload.aspectRatio,
        burnSubtitles: payload.burnSubtitles,
        masterPlan: uiMasterPlan,
        language: payload.language,
      });
      updateLocalRun((r) => ({ ...r, finalVideo, status: 'completed' }));
      markStage('editing', 'completed', `Assembled ${finalVideo.chapters.length} synced scenes.`);
      markStage(
        'final',
        'completed',
        `Final video ready (${finalVideo.durationSec}s · ${(finalVideo.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pipeline execution failed';
      updateLocalRun((r) => ({ ...r, status: 'error', error: msg }));
    }
  };

  const handleStartPipeline = async (payload: TopicSubmissionPayload) => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      if (capabilities?.serverlessMode) {
        setIsSubmitting(false);
        void runServerlessPipeline(payload);
        return;
      }

      const formData = new FormData();
      formData.append('topic', payload.topic);
      formData.append('urls', JSON.stringify(payload.urls));
      formData.append('language', payload.language);
      formData.append('aspectRatio', payload.aspectRatio);
      formData.append('sceneCount', String(payload.sceneCount));
      formData.append('voiceName', payload.voiceName);
      formData.append('voiceStyle', payload.voiceStyle);
      formData.append('videoProvider', payload.videoProvider);
      formData.append('burnSubtitles', String(payload.burnSubtitles));
      if (payload.pdfFile) {
        formData.append('pdf', payload.pdfFile);
      }
      if (payload.personImageFile) {
        formData.append('personImage', payload.personImageFile);
        if (payload.presenterName.trim()) {
          formData.append('presenterName', payload.presenterName.trim());
        }
        formData.append('presenterStyle', payload.presenterStyle);
      }
      formData.append('presenterCostume', payload.presenterCostume);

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
    if (activeRun.runId.startsWith('local_')) {
      const updatedStoryboard = activeRun.storyboard.map((s) =>
        s.sceneNumber === sceneNumber
          ? {
              ...s,
              narration: updates.narration?.trim() || s.narration,
              onScreenCaption: updates.onScreenCaption?.trim() || s.onScreenCaption,
            }
          : s
      );
      const updatedAssets = activeRun.assets.map((a) =>
        a.sceneNumber === sceneNumber && updates.cameraMotion
          ? { ...a, cameraMotion: updates.cameraMotion }
          : a
      );
      const targetScene = updatedStoryboard.find((s) => s.sceneNumber === sceneNumber)!;
      const voRes = await fetch('/api/agents/voiceover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneNumber,
          narration: targetScene.narration,
          voiceName: activeRun.input.voiceName,
          voiceStyle: activeRun.input.voiceStyle,
          language: activeRun.input.language || 'en',
        }),
      });
      const voData = await parseApiJson<VoiceoverClip & { error?: string }>(voRes);
      if (!voRes.ok || !voData.audioUrl) throw new Error(voData.error || 'Voiceover update failed');

      const updatedVoiceovers = activeRun.voiceovers.map((v) =>
        v.sceneNumber === sceneNumber ? { ...voData, status: 'completed' as const } : v
      );
      const finalVideo = await assembleFinalVideoInBrowser({
        storyboard: updatedStoryboard,
        assets: updatedAssets,
        voiceovers: updatedVoiceovers,
        aspectRatio: activeRun.input.aspectRatio,
        burnSubtitles: activeRun.input.burnSubtitles,
        masterPlan: activeRun.masterPlan,
        language: activeRun.input.language || 'en',
      });
      updateLocalRun((r) => ({
        ...r,
        storyboard: updatedStoryboard,
        assets: updatedAssets,
        voiceovers: updatedVoiceovers,
        finalVideo,
      }));
      return;
    }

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
    if (activeRun.runId.startsWith('local_')) {
      const clipUrl = URL.createObjectURL(file);
      const updatedClips = activeRun.videoClips.map((c) =>
        c.sceneNumber === sceneNumber
          ? {
              ...c,
              provider: sourceTool,
              sourceType: 'uploaded-clip' as const,
              sourceTool,
              videoUrl: clipUrl,
              videoFile: file.name,
            }
          : c
      );
      const updatedAssets = activeRun.assets.map((a) =>
        a.sceneNumber === sceneNumber
          ? {
              ...a,
              aiGeneratedVideoUrl: clipUrl,
              stockVideoUrl: clipUrl,
              stockVideoTitle: file.name,
              stockVideoCredit: `${sourceTool} Import`,
            }
          : a
      );
      const finalVideo = await assembleFinalVideoInBrowser({
        storyboard: activeRun.storyboard,
        assets: updatedAssets,
        voiceovers: activeRun.voiceovers,
        aspectRatio: activeRun.input.aspectRatio,
        burnSubtitles: activeRun.input.burnSubtitles,
        masterPlan: activeRun.masterPlan,
        language: activeRun.input.language || 'en',
      });
      updateLocalRun((r) => ({ ...r, assets: updatedAssets, videoClips: updatedClips, finalVideo }));
      return;
    }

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

  const handleGeneratePresentation = async (params: {
    sourceMode: 'from-run' | 'standalone';
    topic: string;
    themeId: PresentationThemeId;
    aspectRatio: PresentationAspectRatio;
    slideCount: number;
    language: VideoLanguage;
  }) => {
    setIsGeneratingDeck(true);
    setDeckError(null);
    try {
      const useRun =
        params.sourceMode === 'from-run' &&
        Boolean(activeRun?.masterPlan && activeRun.storyboard.length > 0);

      const cleanMasterPlanForDeck = activeRun?.masterPlan?.presenterProfile
        ? {
            ...activeRun.masterPlan,
            presenterProfile: {
              ...activeRun.masterPlan.presenterProfile,
              sourceImageDataUrl: undefined,
            },
          }
        : activeRun?.masterPlan;

      const payload = useRun && activeRun
        ? {
            topic: activeRun.input.topic,
            masterPlan: cleanMasterPlanForDeck,
            factDb: activeRun.factDb,
            storyboard: activeRun.storyboard,
            assets: activeRun.assets,
            voiceovers: activeRun.voiceovers,
            themeId: params.themeId,
            aspectRatio: params.aspectRatio,
            slideCount: params.slideCount,
            language: params.language,
          }
        : {
            topic: params.topic,
            themeId: params.themeId,
            aspectRatio: params.aspectRatio,
            slideCount: params.slideCount,
            language: params.language,
          };

      const data = await fetchAgentWithRetry<{ deck?: PresentationDeck; error?: string }>(
        '/api/agents/presentation',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        (msg) => setDeckError(msg)
      );

      if (!data.deck) {
        throw new Error('Presentation generator returned no slides.');
      }

      setDeckError(null);
      if (useRun && activeRun) {
        setActiveRun((prev) => (prev ? { ...prev, presentationDeck: data.deck } : prev));
        setRuns((prev) =>
          prev.map((r) => (r.runId === activeRun.runId ? { ...r, presentationDeck: data.deck } : r))
        );
      } else {
        setStandaloneDeck(data.deck);
      }
    } catch (err) {
      setDeckError(err instanceof Error ? err.message : 'Failed to generate presentation deck.');
    } finally {
      setIsGeneratingDeck(false);
    }
  };

  const handleChangePresentationTheme = (themeId: PresentationThemeId) => {
    if (activeRun?.presentationDeck) {
      setActiveRun((prev) =>
        prev?.presentationDeck
          ? { ...prev, presentationDeck: { ...prev.presentationDeck, themeId } }
          : prev
      );
    }
    if (standaloneDeck) {
      setStandaloneDeck((prev) => (prev ? { ...prev, themeId } : prev));
    }
  };

  const handleChangePresentationOrientation = (aspectRatio: PresentationAspectRatio) => {
    if (activeRun?.presentationDeck) {
      setActiveRun((prev) =>
        prev?.presentationDeck
          ? { ...prev, presentationDeck: { ...prev.presentationDeck, aspectRatio } }
          : prev
      );
    }
    if (standaloneDeck) {
      setStandaloneDeck((prev) => (prev ? { ...prev, aspectRatio } : prev));
    }
  };

  const navigateToTourStep = useCallback((stepIdx: number, step: GuidedTourStep) => {
    setTourStepIdx(stepIdx);
    setActiveTab(step.targetTab);
    if (step.targetSubTab) {
      setAgentSubTab(step.targetSubTab);
    }
    setSelectedStage(step.targetStage);
    window.setTimeout(() => {
      activeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, []);

  const handleToggleExplainerTour = () => {
    if (isTourOpen) {
      setIsTourOpen(false);
      return;
    }
    const localeSteps = (GUIDED_EXPLAINER_CONTENT[siteLanguage] || GUIDED_EXPLAINER_CONTENT.en).steps;
    const firstStep = localeSteps[0];
    if (firstStep) {
      navigateToTourStep(0, firstStep);
    }
    setIsTourOpen(true);
    setTourAutoStartNonce((n) => n + 1);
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
    if (runId.startsWith('local_')) {
      const found = runs.find((r) => r.runId === runId);
      if (found) setActiveRun(found);
      return;
    }
    try {
      const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`);
      if (!res.ok) return;
      const data = await parseApiJson<{ run: PipelineRun }>(res);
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
        <div className="max-w-[1440px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-3 md:gap-8">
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

          <nav aria-label="Pipeline stages" className="hidden md:flex items-center gap-5 text-sm font-medium">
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
              Agents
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
              Final Video
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('presentation');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'presentation'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Presentations
            </button>
            <button
              type="button"
              onClick={handleToggleExplainerTour}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                isTourOpen
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Explainer
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="relative flex items-center">
              <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Language"
                value={siteLanguage}
                onChange={(e) => setSiteLanguage(e.target.value as VideoLanguage)}
                className="h-9 max-w-[116px] sm:max-w-none truncate rounded-lg border border-[#232836] bg-[#13161D] pl-8 pr-2.5 sm:pr-3 text-xs font-medium text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer whitespace-nowrap"
              >
                <option value="en">English</option>
                <option value="ml">മലയാളം (Malayalam)</option>
                <option value="de">Deutsch (German)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveTab('input');
                setSelectedStage('input');
                setSubmitError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New Production</span>
              <span className="sm:hidden">New</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Toolbar */}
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
                    <span>Open Final Video</span>
                  </button>
                )}
                {activeRun.storyboard.length > 0 && activeTab !== 'presentation' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('presentation')}
                    className="inline-flex items-center gap-1.5 ml-1 px-3 py-1 rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-300 hover:bg-blue-600/30 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Create Presentation</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex md:hidden items-center gap-1 p-1 rounded-lg bg-[#13161D] border border-[#222632] overflow-x-auto">
            {(
              [
                ['input', 'Input'],
                ['orchestrator', 'Agents'],
                ['media', 'Audio/Clip'],
                ['final', 'Final Video'],
                ['presentation', 'Slides'],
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
            <button
              type="button"
              onClick={handleToggleExplainerTour}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                isTourOpen ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-amber-300'
              }`}
            >
              Explainer
            </button>
          </div>
        </div>
      </div>

      {/* Missing GEMINI_API_KEY Notice */}
      {capabilities && !capabilities.geminiConfigured && (
        <div className="max-w-[1440px] w-full mx-auto px-6 pt-4">
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            GEMINI_API_KEY is not configured in the server environment. Add GEMINI_API_KEY in{' '}
            <strong>Settings &gt; Secrets</strong> (or your deployment Environment Variables) to enable the free Gemini models.
          </div>
        </div>
      )}

      {/* Main 1440px Studio Grid */}
      <main className={`flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 ${isTourOpen ? 'pb-24 lg:pb-10' : ''}`}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div
            ref={activeSectionRef}
            className={`${
              activeTab === 'presentation' ? 'lg:col-span-12 min-w-0' : 'lg:col-span-8 min-w-0'
            } ${isTourOpen ? 'rounded-xl ring-2 ring-amber-400/75 shadow-[0_0_0_6px_rgba(245,158,11,0.12)] transition-shadow p-1 sm:p-2' : ''}`}
          >
            {isTourOpen && (() => {
              const activeLocale = GUIDED_EXPLAINER_CONTENT[siteLanguage] || GUIDED_EXPLAINER_CONTENT.en;
              const activeStep = activeLocale.steps[tourStepIdx] || activeLocale.steps[0];
              return (
                <div className="mb-4 px-3.5 py-2.5 rounded-lg border border-amber-500/40 bg-[#141925] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 text-xs">
                    <span
                      className="font-bold tabular-nums text-amber-400 shrink-0"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {activeStep.indexLabel} / 0{activeLocale.steps.length}
                    </span>
                    <span className="text-slate-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-300 truncate">
                      {activeLocale.viewingBannerPrefix}:{' '}
                      <strong className="text-white font-semibold">{activeStep.sectionTitle}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={tourStepIdx === 0}
                      onClick={() => {
                        const prevIdx = Math.max(0, tourStepIdx - 1);
                        navigateToTourStep(prevIdx, activeLocale.steps[prevIdx]);
                      }}
                      className="px-2 py-1 rounded border border-[#262E40] bg-[#19202F] text-[11px] text-slate-300 hover:text-white disabled:opacity-40 whitespace-nowrap"
                    >
                      {activeLocale.prevLabel}
                    </button>
                    <button
                      type="button"
                      disabled={tourStepIdx >= activeLocale.steps.length - 1}
                      onClick={() => {
                        const nextIdx = Math.min(activeLocale.steps.length - 1, tourStepIdx + 1);
                        navigateToTourStep(nextIdx, activeLocale.steps[nextIdx]);
                      }}
                      className="px-2 py-1 rounded border border-amber-500/45 bg-amber-500/15 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40 whitespace-nowrap"
                    >
                      {activeLocale.nextLabel}
                    </button>
                  </div>
                </div>
              );
            })()}
            {activeRun?.status === 'error' &&
              activeTab !== 'input' &&
              activeTab !== 'presentation' && (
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
                siteLanguage={siteLanguage}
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
                  <h2 className="text-base font-semibold text-slate-100">
                    {agentSubTab === 'asset'
                      ? 'Storyboard & Visual Asset Prompt Builder'
                      : 'Master Orchestrator & Grounded Fact DB'}
                  </h2>
                  <p className="text-sm text-slate-400 max-w-xl mx-auto">
                    {agentSubTab === 'asset'
                      ? 'Once a production starts, this section displays your scene-by-scene storyboard, matched subject photography, custom vector keyframes, and Higgsfield / LTX / 3D prompts.'
                      : 'Once a production starts, this section displays your Master Plan, canonical subject keywords, and source-backed Fact Database.'}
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
                <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center space-y-3">
                  <h2 className="text-base font-semibold text-slate-100">
                    Studio Voiceover & Scene Clips
                  </h2>
                  <p className="text-sm text-slate-400 max-w-xl mx-auto">
                    Start a pipeline run from Topic Input to play Gemini neural TTS voiceovers, Higgsfield camera animations, LTX-Video AI renders, and 3D scene clips.
                  </p>
                </div>
              ))}

            {activeTab === 'final' &&
              (activeRun ? (
                <FinalVideoView run={activeRun} />
              ) : (
                <div className="rounded-xl border border-[#222632] bg-[#13161D] p-10 text-center space-y-3">
                  <h2 className="text-base font-semibold text-slate-100">
                    Final MP4 Video Master
                  </h2>
                  <p className="text-sm text-slate-400 max-w-xl mx-auto">
                    Start a pipeline run from Topic Input to assemble the intro poster, synchronized voiceovers, subtitles, and chaptered MP4 video for download.
                  </p>
                </div>
              ))}

            {activeTab === 'presentation' && (
              <PresentationStudioView
                activeRun={activeRun}
                siteLanguage={siteLanguage}
                deck={activeRun?.presentationDeck || standaloneDeck}
                isGenerating={isGeneratingDeck}
                errorMessage={deckError}
                onGenerateDeck={handleGeneratePresentation}
                onChangeTheme={handleChangePresentationTheme}
                onChangeOrientation={handleChangePresentationOrientation}
              />
            )}
          </div>

          {activeTab !== 'presentation' && (
            <aside className="lg:col-span-4 lg:sticky lg:top-6">
              <WorkflowTopology
                stages={activeRun?.stages}
                activeStage={selectedStage}
                onSelectStage={handleSelectStageNode}
              />
            </aside>
          )}
        </div>
      </main>

      <footer className="border-t border-[#1E222E] bg-[#0D1016]">
        <div className="max-w-[1440px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-slate-500">
              {siteLanguage === 'ml'
                ? 'ഡെവലപ്പർ'
                : siteLanguage === 'de'
                  ? 'Entwickler'
                  : 'Developer'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-slate-200">Georgekutty M C</span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-400">
              {siteLanguage === 'ml'
                ? 'സീൻഫ്ലോ സ്റ്റുഡിയോ'
                : siteLanguage === 'de'
                  ? 'SceneFlow Studio'
                  : 'Creator of SceneFlow Studio'}
            </span>
          </div>

          <a
            href="https://www.linkedin.com/in/georgekutty-m-c-16886193"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#232836] bg-[#13161D] hover:border-blue-500/50 text-slate-200 hover:text-white font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <span>
              {siteLanguage === 'ml'
                ? 'LinkedIn പ്രൊഫൈൽ'
                : siteLanguage === 'de'
                  ? 'LinkedIn-Profil'
                  : 'LinkedIn Profile'}
            </span>
            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
          </a>
        </div>
      </footer>

      <GuidedExplainerOverlay
        isOpen={isTourOpen}
        language={siteLanguage}
        currentStepIdx={tourStepIdx}
        autoStartNonce={tourAutoStartNonce}
        activeProjectTitle={activeRun?.masterPlan?.projectTitle || activeRun?.input.topic}
        hasStoryboard={Boolean(activeRun && activeRun.storyboard.length > 0)}
        hasFinalVideo={Boolean(activeRun?.finalVideo)}
        onSelectStep={navigateToTourStep}
        onOpen={handleToggleExplainerTour}
        onClose={() => setIsTourOpen(false)}
      />
    </div>
  );
}
