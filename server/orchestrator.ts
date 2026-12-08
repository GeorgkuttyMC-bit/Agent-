import { Type } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  PRESENTER_COSTUME_OPTIONS,
  VIDEO_LANGUAGES,
  type AgentStageId,
  type AgentStageState,
  type AgentStatus,
  type ArtStyle,
  type CharacterScenePlan,
  type FactEntry,
  type MasterPlan,
  type PipelineInputConfig,
  type PipelineRun,
  type PresenterCostumePreset,
  type PresenterProfile,
  type RealisticSceneBlueprint,
  type SceneAnimationPlan,
  type ScenePromptAsset,
  type StoryboardScene,
  type VideoClipAsset,
  type VideoProvider,
  type VoiceoverClip,
} from '../src/types/pipeline.js';
import { assembleFinalVideo, normalizeUploadedClip, probeMediaDuration } from './ffmpegEngine.ts';
import {
  formatGeminiError,
  generateContentWithFreeFallback,
  generateLiteContentWithFreeFallback,
  generateVoiceoverAudioWithFreeFallback,
} from './geminiClient.js';
import { findFreeStockVideo, findSubjectStockImages } from './stockImages.js';
import {
  sanitizeAnimationPlan,
  sanitizeCharacterScene,
  sanitizePresenterProfile,
  sanitizeRealisticScene,
} from './svgBuilder.js';
import { renderCinematicPosterPng, renderSceneKeyframePng } from './svgRenderer.ts';
import { sanitizeExternalUrls } from './urlUtils.ts';
import { generateSceneVideoClip } from './videoProviders.ts';

export { sanitizeExternalUrls };

export const RUNS_BASE_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'sceneflow-runs')
  : path.resolve(process.cwd(), '.studio-runs');

type RunListener = (run: PipelineRun) => void;
const runListeners = new Map<string, Set<RunListener>>();
const activeRuns = new Map<string, PipelineRun>();

export function subscribeToRun(runId: string, listener: RunListener): () => void {
  if (!runListeners.has(runId)) {
    runListeners.set(runId, new Set());
  }
  runListeners.get(runId)!.add(listener);
  return () => {
    const set = runListeners.get(runId);
    if (set) {
      set.delete(listener);
      if (set.size === 0) runListeners.delete(runId);
    }
  };
}

function notifyListeners(run: PipelineRun) {
  const set = runListeners.get(run.runId);
  if (!set) return;
  for (const listener of set) {
    try {
      listener(run);
    } catch {
      // Ignore closed client listener errors
    }
  }
}

export function isValidRunId(runId: string): boolean {
  return /^[a-zA-Z0-9_-]{4,64}$/.test(runId);
}

export function getRunDir(runId: string): string {
  if (!isValidRunId(runId)) {
    throw new Error('Invalid run ID');
  }
  const resolved = path.resolve(RUNS_BASE_DIR, runId);
  if (!resolved.startsWith(RUNS_BASE_DIR + path.sep)) {
    throw new Error('Invalid run path');
  }
  return resolved;
}

const writeQueues = new Map<string, Promise<void>>();

export async function saveRunSnapshot(run: PipelineRun): Promise<void> {
  run.updatedAt = new Date().toISOString();
  activeRuns.set(run.runId, run);
  notifyListeners(run);

  const prev = writeQueues.get(run.runId) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const dir = getRunDir(run.runId);
      await fs.mkdir(dir, { recursive: true });
      const target = path.join(dir, 'run.json');
      const tmp = path.join(dir, `run.${crypto.randomBytes(6).toString('hex')}.tmp`);
      await fs.writeFile(tmp, JSON.stringify(run, null, 2), 'utf8');
      await fs.rename(tmp, target);
    });
  writeQueues.set(run.runId, next);
  await next;
}

export async function loadRun(runId: string): Promise<PipelineRun | null> {
  if (!isValidRunId(runId)) return null;
  if (activeRuns.has(runId)) {
    return activeRuns.get(runId)!;
  }
  try {
    const filePath = path.join(getRunDir(runId), 'run.json');
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as PipelineRun;
  } catch {
    return null;
  }
}

export async function listRuns(): Promise<PipelineRun[]> {
  try {
    await fs.mkdir(RUNS_BASE_DIR, { recursive: true });
    const entries = await fs.readdir(RUNS_BASE_DIR, { withFileTypes: true });
    const runs: PipelineRun[] = [];
    for (const entry of entries) {
      if (entry.isDirectory() && isValidRunId(entry.name)) {
        const r = await loadRun(entry.name);
        if (r) runs.push(r);
      }
    }
    return runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

function createInitialStages(): Record<AgentStageId, AgentStageState> {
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
    editing: { id: 'editing', label: 'Editing Agent', subtitle: 'FFmpeg', status: 'idle' },
    final: { id: 'final', label: 'Final MP4 Video', subtitle: 'Output Assembly', status: 'idle' },
  };
}

async function setStageStatus(
  run: PipelineRun,
  stageId: AgentStageId,
  status: AgentStatus,
  summary?: string,
  error?: string
) {
  const stage = run.stages[stageId];
  const now = new Date().toISOString();
  stage.status = status;
  if (status === 'running') {
    stage.startedAt = now;
    stage.error = undefined;
  } else if (status === 'completed' || status === 'error') {
    stage.completedAt = now;
    if (stage.startedAt) {
      stage.durationMs = Math.max(0, new Date(now).getTime() - new Date(stage.startedAt).getTime());
    }
  }
  if (summary !== undefined) stage.summary = summary;
  if (error !== undefined) stage.error = error;
  await saveRunSnapshot(run);
}

function safeJsonParse<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

export interface StartPipelineParams {
  input: PipelineInputConfig;
  pdfBuffer?: Buffer;
  personImageBuffer?: Buffer;
  personImageMimeType?: string;
}

export async function createAndStartRun(params: StartPipelineParams): Promise<PipelineRun> {
  const runId = `run_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date().toISOString();
  const runDir = getRunDir(runId);
  await fs.mkdir(runDir, { recursive: true });

  if (params.pdfBuffer) {
    await fs.writeFile(path.join(runDir, 'source.pdf'), params.pdfBuffer);
  }
  if (params.personImageBuffer && params.personImageMimeType) {
    const ext =
      params.personImageMimeType === 'image/png'
        ? 'png'
        : params.personImageMimeType === 'image/webp'
          ? 'webp'
          : 'jpg';
    await fs.writeFile(path.join(runDir, `presenter_photo.${ext}`), params.personImageBuffer);
  }

  const run: PipelineRun = {
    runId,
    createdAt: now,
    updatedAt: now,
    status: 'running',
    input: params.input,
    stages: createInitialStages(),
    factDb: [],
    groundingSources: [],
    storyboard: [],
    assets: [],
    voiceovers: [],
    videoClips: [],
  };

  run.stages.input.startedAt = now;
  run.stages.input.completedAt = now;
  run.stages.input.durationMs = 1;
  run.stages.input.summary = [
    params.input.topic ? `Topic: ${params.input.topic.slice(0, 60)}` : null,
    params.input.hasPdf ? `PDF: ${params.input.pdfName}` : null,
    params.input.hasPresenterImage
      ? `Presenter: ${params.input.presenterName || 'Animated Host'}`
      : null,
    params.input.urls.length > 0 ? `${params.input.urls.length} URL(s)` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  await saveRunSnapshot(run);

  // Fire and forget background execution; live updates stream over SSE
  void executeFullPipeline(run, params.pdfBuffer, params.personImageBuffer, params.personImageMimeType);

  return run;
}

async function executeFullPipeline(
  run: PipelineRun,
  pdfBuffer?: Buffer,
  personImageBuffer?: Buffer,
  personImageMimeType?: string
): Promise<void> {
  const runDir = getRunDir(run.runId);
  const { input } = run;
  const hasPersonImage = Boolean(personImageBuffer && personImageMimeType);
  const presenterNameHint = input.presenterName?.trim() || '';
  const presenterStyle = input.presenterStyle || '3d-stylized';
  const presenterCostume: PresenterCostumePreset = input.presenterCostume || 'exact-photo';
  const costumeMeta = PRESENTER_COSTUME_OPTIONS.find((c) => c.id === presenterCostume);

  const pdfPart = pdfBuffer
    ? {
        inlineData: {
          mimeType: 'application/pdf',
          data: pdfBuffer.toString('base64'),
        },
      }
    : null;

  const personPart =
    personImageBuffer && personImageMimeType
      ? {
          inlineData: {
            mimeType: personImageMimeType,
            data: personImageBuffer.toString('base64'),
          },
        }
      : null;

  const baseSourceSummary = [
    input.topic ? `Topic Brief:\n${input.topic}` : '',
    input.urls.length > 0 ? `Reference URLs:\n${input.urls.join('\n')}` : '',
    input.hasPdf ? `Attached PDF Document: ${input.pdfName || 'document.pdf'}` : '',
    hasPersonImage
      ? `Attached Presenter Photo: Analyze the person in the attached image and design an animated presenter character modeled after them${presenterNameHint ? ` named "${presenterNameHint}"` : ''}.`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const language = input.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];

  try {
    // ------------------------------------------------------------------
    // 1. GEMINI MASTER ORCHESTRATOR
    // ------------------------------------------------------------------
    await setStageStatus(run, 'orchestrator', 'running', `Analyzing brief (${langInfo.label}) and dispatching parallel agents...`);

    const masterParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (pdfPart) masterParts.push(pdfPart);
    if (personPart) masterParts.push(personPart);
    masterParts.push({
      text: `You are the Gemini Master Orchestrator for a multi-agent video production pipeline.
Analyze the user's input sources and produce a cohesive production plan for ${input.sceneCount} scenes in ${input.aspectRatio} format.
TARGET VIDEO LANGUAGE: ${langInfo.promptName}.
Write projectTitle, thesis, targetAudience, narrativeArc, and agentDirectives strictly in ${langInfo.promptName}, even if the source brief or documents are in a different language.

${baseSourceSummary}

${
  hasPersonImage
    ? `ANIMATED PRESENTER EXPLAINER DIRECTIVE:
An image of a person is attached. Inspect the person's visual appearance carefully (skin tone, hair color & style, eyeglasses, beard/mustache, EXACT shirt/suit/dress primary outfitColor hex, secondary collar/tie/trim accentColor hex, garment outfitStyle, overall presenter aura) AND measure normalized [0..1] facial coordinates within the image (faceCenterX, faceCenterY, faceWidth, faceHeight, leftEyeX, leftEyeY, rightEyeX, rightEyeY, mouthCenterX, mouthCenterY, mouthWidth where 0,0 is top-left and 1,1 is bottom-right) so an exact-face animated host modeled after this person explains every scene.${
        presenterCostume !== 'exact-photo' && costumeMeta
          ? ` Requested wardrobe override: "${costumeMeta.label}" (${costumeMeta.outfitStyle}).`
          : ' Preserve the exact clothing/costume worn in the attached photo.'
      }`
    : ''
}

Keep projectTitle, thesis, narrativeArc, and every directive strictly anchored to the user's subject and provided sources. Do not introduce unrelated tangents or meta commentary about AI or video production.

Return JSON strictly matching the schema with clear, concrete directives for:
- subjectKeywords: 5 to 8 canonical English proper nouns, landmark names, people, artifacts, or technical terms strictly defining this exact subject (even if output language is Malayalam or German, keep subjectKeywords in English so visual searches match accurately)
- Research Agent (what facts, metrics, and verifiable claims directly about this subject to extract)
- Script Agent (narrative arc, pacing, voice tone for ${input.voiceStyle} in ${langInfo.promptName}${hasPersonImage ? ', framed as an engaging animated host explaining the topic' : ''})
- Asset Agent (subject-specific visual art direction, color system, and motion prompt cues).`,
    });

    const masterProperties: Record<string, unknown> = {
      projectTitle: { type: Type.STRING },
      thesis: { type: Type.STRING },
      targetAudience: { type: Type.STRING },
      visualTone: { type: Type.STRING },
      subjectKeywords: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      narrativeArc: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      agentDirectives: {
        type: Type.OBJECT,
        properties: {
          researchFocus: { type: Type.STRING },
          scriptTone: { type: Type.STRING },
          assetStyle: { type: Type.STRING },
        },
        required: ['researchFocus', 'scriptTone', 'assetStyle'],
      },
    };

    if (hasPersonImage) {
      masterProperties.presenterProfile = {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          appearanceSummary: { type: Type.STRING },
          skinTone: { type: Type.STRING },
          hairColor: { type: Type.STRING },
          outfitColor: { type: Type.STRING },
          accentColor: { type: Type.STRING },
          outfitStyle: { type: Type.STRING },
          headwear: { type: Type.STRING },
          facialHair: { type: Type.STRING },
          hasGlasses: { type: Type.BOOLEAN },
          archetype: { type: Type.STRING },
          faceLandmarks: {
            type: Type.OBJECT,
            properties: {
              faceCenterX: { type: Type.NUMBER },
              faceCenterY: { type: Type.NUMBER },
              faceWidth: { type: Type.NUMBER },
              faceHeight: { type: Type.NUMBER },
              leftEyeX: { type: Type.NUMBER },
              leftEyeY: { type: Type.NUMBER },
              rightEyeX: { type: Type.NUMBER },
              rightEyeY: { type: Type.NUMBER },
              mouthCenterX: { type: Type.NUMBER },
              mouthCenterY: { type: Type.NUMBER },
              mouthWidth: { type: Type.NUMBER },
            },
            required: [
              'faceCenterX',
              'faceCenterY',
              'faceWidth',
              'faceHeight',
              'leftEyeX',
              'leftEyeY',
              'rightEyeX',
              'rightEyeY',
              'mouthCenterX',
              'mouthCenterY',
              'mouthWidth',
            ],
          },
        },
        required: [
          'name',
          'appearanceSummary',
          'skinTone',
          'hairColor',
          'outfitColor',
          'accentColor',
          'outfitStyle',
          'headwear',
          'facialHair',
          'hasGlasses',
          'archetype',
          'faceLandmarks',
        ],
      };
    }

    const masterResp = await generateLiteContentWithFreeFallback({
      contents: { parts: masterParts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: masterProperties,
          required: [
            'projectTitle',
            'thesis',
            'targetAudience',
            'visualTone',
            'subjectKeywords',
            'narrativeArc',
            'agentDirectives',
            ...(hasPersonImage ? ['presenterProfile'] : []),
          ],
        },
      },
    });

    const parsedPlan = safeJsonParse<MasterPlan>(masterResp.text, {
      projectTitle: input.topic || input.pdfName || 'Untitled Production',
      thesis: input.topic || 'Visual documentary synthesis.',
      targetAudience: 'General curious audience',
      visualTone: hasPersonImage ? 'Animated Presenter Explainer' : 'Clean editorial documentary',
      subjectKeywords: input.topic ? [input.topic] : [],
      narrativeArc: Array.from({ length: input.sceneCount }, (_, i) => `Beat ${i + 1}`),
      agentDirectives: {
        researchFocus: 'Extract key verified facts and statistics.',
        scriptTone: input.voiceStyle,
        assetStyle: hasPersonImage
          ? 'Expressive animated character host presenting grounded topic visuals.'
          : 'Crisp high-contrast architectural motion graphics.',
      },
    });

    const presenterPhotoExt =
      personImageMimeType === 'image/png'
        ? 'png'
        : personImageMimeType === 'image/webp'
          ? 'webp'
          : 'jpg';
    const sanitizedPresenter = hasPersonImage
      ? sanitizePresenterProfile(parsedPlan.presenterProfile as Partial<PresenterProfile>, {
          overrideName: presenterNameHint || undefined,
          animationStyle: presenterStyle,
          costumePreset: presenterCostume,
        })
      : undefined;
    if (sanitizedPresenter) {
      sanitizedPresenter.sourceImageDataUrl = `/api/runs/${encodeURIComponent(run.runId)}/files/presenter_photo.${presenterPhotoExt}`;
    }

    const masterPlan: MasterPlan = {
      ...parsedPlan,
      characterCostume: presenterCostume !== 'exact-photo' ? presenterCostume : undefined,
      presenterProfile: sanitizedPresenter,
    };

    run.masterPlan = masterPlan;
    await setStageStatus(
      run,
      'orchestrator',
      'completed',
      `Dispatched "${masterPlan.projectTitle}" across Research, Script, and Asset agents.`
    );

    // ------------------------------------------------------------------
    // 2. PARALLEL FAN-OUT: RESEARCH AGENT + SCRIPT AGENT + ASSET AGENT
    // ------------------------------------------------------------------
    await Promise.all([
      setStageStatus(run, 'research', 'running', 'Querying search grounding, URLs, and documents...'),
      setStageStatus(run, 'script', 'running', `Drafting ${input.sceneCount}-scene storyboard...`),
      setStageStatus(run, 'asset', 'running', 'Building multi-engine visual prompts & keyframes...'),
    ]);

    const runResearchAgent = async (): Promise<void> => {
      try {
        const researchParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        if (pdfPart) researchParts.push(pdfPart);
        researchParts.push({
          text: `You are the Research Agent building a verified Fact DB.
Project: ${masterPlan.projectTitle}
Target Language: ${langInfo.promptName}
Research Focus: ${masterPlan.agentDirectives.researchFocus}

${baseSourceSummary}

Gather 6 to 10 concrete, factual, verifiable points with exact figures, dates, or technical details from the attached document, reference URLs, and web search.`,
        });

        const rawParts = [
          ...researchParts.slice(0, -1),
          {
            text: `You are the Research Agent building a verified Fact DB.
Project: ${masterPlan.projectTitle}
Target Language: ${langInfo.promptName}
Research Focus: ${masterPlan.agentDirectives.researchFocus}

${baseSourceSummary}

Gather 6 to 8 concrete, factual, verifiable points strictly about this subject with exact figures, dates, or technical details. Exclude unrelated background trivia.
Write category, claim, and metricOrDetail in ${langInfo.promptName}.
Return ONLY a valid JSON array (no markdown fences) where every item has keys:
"id" ("FACT-01"...), "category", "claim", "metricOrDetail", "confidence" ("Verified"|"Source-Backed"|"Contextual"), "sourceTitle", "sourceUrl".`,
          },
        ];

        const tools: Array<{ googleSearch?: Record<string, never>; urlContext?: Record<string, never> }> = [
          { googleSearch: {} },
        ];
        if (input.urls.length > 0) {
          tools.push({ urlContext: {} });
        }

        const extractFactArray = (text: string | undefined): FactEntry[] => {
          const parsed = safeJsonParse<FactEntry[]>(text, []);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
          if (!text) return [];
          const match = text.match(/\[[\s\S]*\]/);
          if (match) {
            const inner = safeJsonParse<FactEntry[]>(match[0], []);
            if (Array.isArray(inner) && inner.length > 0) return inner;
          }
          return [];
        };

        let rawFacts: FactEntry[] = [];
        let groundedText = baseSourceSummary;
        const sources: { title: string; uri: string }[] = [];

        try {
          const groundedResp = await generateContentWithFreeFallback(
            {
              contents: { parts: rawParts },
              config: { tools },
            },
            { maxFallbackRetries: 0 }
          );
          groundedText = groundedResp.text || baseSourceSummary;
          const chunks = groundedResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          for (const chunk of chunks) {
            if (chunk.web?.uri) {
              sources.push({
                title: chunk.web.title || chunk.web.uri,
                uri: chunk.web.uri,
              });
            }
          }
          rawFacts = extractFactArray(groundedText);
        } catch {
          // Search grounding failed or hit free-tier quota; fall through to direct JSON fallback
        }
        run.groundingSources = sources;

        if (rawFacts.length === 0) {
          const structureResp = await generateLiteContentWithFreeFallback({
            contents: {
              parts: [
                ...researchParts.slice(0, -1),
                {
                  text: `Compile a structured Fact DB JSON array of 6-8 verified factual entries for this project.
Write category, claim, and metricOrDetail in ${langInfo.promptName}.
Include sourceTitle and sourceUrl from the provided grounding sources when available (otherwise reference the PDF/Topic).

Project: ${masterPlan.projectTitle}
Research Notes:
${groundedText}

Grounding Sources:
${JSON.stringify(sources)}`,
                },
              ],
            },
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    category: { type: Type.STRING },
                    claim: { type: Type.STRING },
                    metricOrDetail: { type: Type.STRING },
                    confidence: { type: Type.STRING },
                    sourceTitle: { type: Type.STRING },
                    sourceUrl: { type: Type.STRING },
                  },
                  required: ['id', 'category', 'claim', 'metricOrDetail', 'confidence', 'sourceTitle', 'sourceUrl'],
                },
              },
            },
          });
          rawFacts = extractFactArray(structureResp.text);
        }

        run.factDb = rawFacts.map((f, idx) => {
          const fallbackSrc = sources[idx % Math.max(1, sources.length)];
          return {
            ...f,
            id: f.id || `FACT-${String(idx + 1).padStart(2, '0')}`,
            confidence:
              f.confidence === 'Verified' || f.confidence === 'Source-Backed' ? f.confidence : 'Contextual',
            sourceTitle: f.sourceTitle || fallbackSrc?.title || 'Topic Context',
            sourceUrl: f.sourceUrl || fallbackSrc?.uri || '',
          };
        });

        await setStageStatus(
          run,
          'research',
          'completed',
          `Compiled ${run.factDb.length} facts into Fact DB (${sources.length} web citations).`
        );
      } catch (err) {
        const msg = formatGeminiError(err);
        await setStageStatus(run, 'research', 'error', undefined, msg);
        throw new Error(`Research Agent failed: ${msg}`);
      }
    };

    const runScriptAgent = async (): Promise<StoryboardScene[]> => {
      try {
        const factsSummary =
          run.factDb.length > 0
            ? `\nVerified Subject Fact DB (anchor scenes directly to these facts):\n${run.factDb
                .slice(0, 8)
                .map((f) => `- [${f.id}] ${f.category}: ${f.claim} (${f.metricOrDetail})`)
                .join('\n')}`
            : '';
        const subjectAnchorList = (masterPlan.subjectKeywords || []).join(', ');
        const presenter = masterPlan.presenterProfile;
        const presenterScriptInstruction = presenter?.enabled
          ? `\n- ANIMATED PRESENTER HOST: An animated character named "${presenter.name}" (${presenter.appearanceSummary}) appears on screen explaining this topic to the audience. Write each scene's narration in a clear, direct, conversational explainer voice ("Here is why...", "Look closely at...", "What happens next...") as if the presenter is walking the viewer through the facts cleanly.`
          : '';
        const scriptParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        if (pdfPart) scriptParts.push(pdfPart);
        scriptParts.push({
          text: `You are the Script Agent producing a tight ${input.sceneCount}-scene video Storyboard.
TARGET OUTPUT LANGUAGE: ${langInfo.promptName}
Project Title: ${masterPlan.projectTitle}
Thesis: ${masterPlan.thesis}
Audience: ${masterPlan.targetAudience}
Canonical Subject Entities: ${subjectAnchorList || masterPlan.projectTitle}
Script Tone: ${masterPlan.agentDirectives.scriptTone}
Narrative Arc Beats: ${masterPlan.narrativeArc.join(' -> ')}

Source Context:
${baseSourceSummary}${factsSummary}

Rules for each scene:
- STRICT SUBJECT FOCUS: Every scene's title, narration, onScreenCaption, keyStatLabel, keyStatValue, and visualDescription must contain ONLY content directly about this exact subject and its verified Fact DB entries. Never add generic intros ("Welcome to this video", "Today we explore"), subscribe/outro filler, or off-topic analogies.${presenterScriptInstruction}
- Write title, narration, onScreenCaption (<= 65 chars), keyStatLabel, and keyStatValue strictly in ${langInfo.promptName}.
- Keep narration crisp, natural, and idiomatic for spoken voiceover in ${langInfo.promptName} (~18 to 32 words per scene, 6-11 seconds spoken).
- Write visualDescription and cameraDirection clearly in English naming exact places, people, mechanisms, or landmarks of this subject so realistic visual synthesis depicts the exact subject.`,
        });

        const scriptResp = await generateLiteContentWithFreeFallback({
          contents: { parts: scriptParts },
          config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    targetDurationSec: { type: Type.NUMBER },
                    narration: { type: Type.STRING },
                    visualDescription: { type: Type.STRING },
                    cameraDirection: { type: Type.STRING },
                    onScreenCaption: { type: Type.STRING },
                    keyStatLabel: { type: Type.STRING },
                    keyStatValue: { type: Type.STRING },
                  },
                  required: [
                    'sceneNumber',
                    'title',
                    'targetDurationSec',
                    'narration',
                    'visualDescription',
                    'cameraDirection',
                    'onScreenCaption',
                    'keyStatLabel',
                    'keyStatValue',
                  ],
                },
              },
            },
        });

        const scenes = safeJsonParse<StoryboardScene[]>(scriptResp.text, [])
          .slice(0, input.sceneCount)
          .map((s, idx) => ({
            ...s,
            sceneNumber: idx + 1,
            targetDurationSec: Math.max(4, Math.min(14, Number(s.targetDurationSec) || 7)),
          }));

        if (scenes.length === 0) {
          throw new Error('Script Agent returned an empty storyboard.');
        }

        run.storyboard = scenes;
        await setStageStatus(
          run,
          'script',
          'completed',
          `Generated ${scenes.length}-scene Storyboard ready for voiceover and visual prompting.`
        );
        return scenes;
      } catch (err) {
        const msg = formatGeminiError(err);
        await setStageStatus(run, 'script', 'error', undefined, msg);
        throw new Error(`Script Agent failed: ${msg}`);
      }
    };

    interface GeneratedOrchestratorArtSpec {
      sceneNumber: number;
      masterPrompt: string;
      negativePrompt: string;
      cameraMotion: ScenePromptAsset['cameraMotion'];
      lightingMood: string;
      colorPalette: string[];
      layoutVariant: ScenePromptAsset['layoutVariant'];
      artStyle?: ArtStyle;
      environmentEffect?: SceneAnimationPlan['environmentEffect'];
      animatedMotifs?: SceneAnimationPlan['animatedMotifs'];
      artisticSvgElements?: string;
      realisticScene?: Partial<RealisticSceneBlueprint>;
      videoQueries?: string[];
      stockQueries?: string[];
      characterScene?: Partial<CharacterScenePlan>;
    }

    const presenterProfile = masterPlan.presenterProfile?.enabled ? masterPlan.presenterProfile : undefined;
    const is3dCharacterMode =
      Boolean(presenterProfile) ||
      ['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(
        input.videoProvider
      );

    const runAssetPromptAgent = async (
      scenes: StoryboardScene[]
    ): Promise<GeneratedOrchestratorArtSpec[]> => {
      try {
        await setStageStatus(
          run,
          'asset',
          'running',
          is3dCharacterMode
            ? 'Matching animated presenter character, costumes, story objects, and PBR FX to each scene script...'
            : 'Designing AI generated video prompts, lens lighting, and stock cinema matches...'
        );
        const sceneListText = scenes
          .map(
            (s) =>
              `Scene ${s.sceneNumber} (${s.title}):
  Visual: ${s.visualDescription}
  Narration: ${s.narration}
  Camera: ${s.cameraDirection}`
          )
          .join('\n\n');

        const subjectKeywords = (masterPlan.subjectKeywords || []).filter(Boolean);
        const factSummary =
          run.factDb.length > 0
            ? `\nVerified Subject Facts:\n${run.factDb
                .slice(0, 8)
                .map((f) => `- ${f.category}: ${f.claim} (${f.metricOrDetail})`)
                .join('\n')}`
            : '';
        const costumeDirective = masterPlan.characterCostume
          ? PRESENTER_COSTUME_OPTIONS.find((c) => c.id === masterPlan.characterCostume)
          : undefined;
        const presenterAssetNotes = presenterProfile
          ? `\nANIMATED PRESENTER EXPLAINER CASTING (MANDATORY FOR ALL SCENES):
- Cast "${presenterProfile.name}" as characters[0] in EVERY scene so the same animated presenter walks across the stage and explains the content continuously.
- Visual spec for characters[0]: skinTone=${presenterProfile.skinTone}, hairColor=${presenterProfile.hairColor}, outfitColor=${presenterProfile.outfitColor}, outfitStyle=${presenterProfile.outfitStyle}, costumePreset=${presenterProfile.costumePreset || 'exact-photo'}, headwear=${presenterProfile.headwear}, facialHair=${presenterProfile.facialHair}, hasGlasses=${presenterProfile.hasGlasses}, archetype=${presenterProfile.archetype}, facing="right", poseX=0.32.
- Vary characters[0].action cleanly across scenes, prioritizing "walking", "pointing", and "speaking" (with occasional "thinking" or "observing") so the presenter actively walks around and gestures toward the explainer board & storyObjects!\n`
          : costumeDirective
            ? `\nLEAD CHARACTER COSTUME & MOVEMENT DIRECTIVE:
- Dress characters[0] in "${costumeDirective.label}" (outfitColor=${costumeDirective.outfitColor}, outfitStyle=${costumeDirective.outfitStyle}).
- Prioritize dynamic locomotion ("walking", "pointing", "speaking") across scenes so the character visibly walks around the scene while presenting.\n`
            : '';

        const assetResp = is3dCharacterMode
          ? await generateLiteContentWithFreeFallback({
              contents: `You are a 3D Animation Director & Character Rigger.
Design ${scenes.length} stylized 3D animated scenes that match the EXACT story, setting, characters, clothing, props, weather, and action of each scene below.
Do NOT repeat generic defaults — every scene must visually depict what happens in its Narration and Visual Description in 3D space!
${presenterAssetNotes}
Project: ${masterPlan.projectTitle}
Thesis: ${masterPlan.thesis}
Visual Tone: ${masterPlan.visualTone}
Asset Style: ${masterPlan.agentDirectives.assetStyle}
Aspect Ratio: ${input.aspectRatio}

Scenes:
${sceneListText}

For each scene (1..${scenes.length}), return JSON matching the schema:
- cameraMotion: "dolly-zoom" | "orbit-360" | "crane-up" | "crash-zoom" | "bullet-time" | "handheld-cinema" | "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "drift"
- layoutVariant: "editorial-split" | "metric-spotlight" | "timeline-frame" | "quote-card" | "diagram-grid"
- artStyle: "cinematic-film" | "oil-painting" | "watercolor-wash" | "mythic-glow" | "editorial-duo" | "noir-etching"
- environmentEffect: choose the exact atmosphere matching the scene ("mist-drift" | "rain-streaks" | "ember-sparks" | "fireflies" | "starfield" | "water-ripples" | "sunbeams" | "circuit-pulses")
- animatedMotifs: 2 to 4 simple animated accent elements in 1280x720 coordinates matching the scene (shape: "circle"|"ellipse", cx: 0..1280, cy: 0..720, r, rx, ry, fill hex, opacity 0.15..0.65, motion: "float"|"sway"|"orbit"|"rise"|"glide-x"|"pulse", amplitude: 12..60)
- colorPalette: exactly 3 hex colors [deepBackgroundHex, secondarySurfaceHex, vibrantAccentHex] fitting that scene's mood
- characterScene:
  - drawingStyle: "stylized-pbr" | "clay-3d" | "cel-3d" | "cinematic-cgi"
  - setting: exact scene place ("harbor" | "forest" | "palace" | "workshop" | "cosmos" | "classroom" | "city" | "temple" | "church" | "village" | "mountain" | "laboratory")
  - timeOfDay: "dawn" | "day" | "golden-hour" | "night"
  - storyObjects: 2 to 3 key background/foreground props matching the exact scene content from ["oil-lamp","church-altar","temple-gopuram","magic-aura","spirit-wisp","coconut-palm","houseboat","campfire","mountain-peak","rocket","planet-ringed","dna-helix","microscope","gear-machine","bookshelf","royal-throne","bridge-arch","banyan-tree","lightning-storm","spice-vessel"] with xNorm (0.12..0.88), yNorm (0.25..0.78), scale (0.75..1.35)
  - characters: 1-2 specific story characters with:
    - name, archetype ("narrator"|"explorer"|"scholar"|"artisan"|"monarch"|"scientist"|"astronaut"|"guide"|"priest"|"mystic"|"warrior")
    - action ("speaking"|"walking"|"pointing"|"thinking"|"celebrating"|"rowing"|"observing"|"blessing"|"casting"|"working")
    - facing ("left"|"right"), poseX (0.22..0.78)
    - outfitColor (hex), outfitStyle ("tunic"|"robe"|"suit"|"armor"|"drape"), facialHair ("none"|"beard"|"mustache"), hasGlasses (boolean)
    - headwear ("short"|"long"|"turban"|"crown"|"helmet"|"hat"|"bun"|"hood"|"mitre"|"veil")
    - prop ("none"|"scroll"|"lantern"|"book"|"telescope"|"staff"|"tools"|"ship-wheel"|"cross"|"lamp-oil"|"wand"|"flask"|"sword"|"document")
    - speechCue (2-4 word crisp phrase reflecting this scene's narration)
- videoQueries: 3 specific English Wikimedia Commons / NASA video search phrases explicitly naming the subject entity, place, or mechanism (never generic words like "nature", "city", "abstract", or "science")
- stockQueries: 3 specific English Wikimedia Commons / Wikipedia image search phrases explicitly naming the subject place, person, or artifact
- masterPrompt, negativePrompt, lightingMood`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.INTEGER },
                      masterPrompt: { type: Type.STRING },
                      negativePrompt: { type: Type.STRING },
                      cameraMotion: { type: Type.STRING },
                      lightingMood: { type: Type.STRING },
                      colorPalette: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      layoutVariant: { type: Type.STRING },
                      artStyle: { type: Type.STRING },
                      environmentEffect: { type: Type.STRING },
                      animatedMotifs: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            shape: { type: Type.STRING },
                            cx: { type: Type.NUMBER },
                            cy: { type: Type.NUMBER },
                            r: { type: Type.NUMBER },
                            rx: { type: Type.NUMBER },
                            ry: { type: Type.NUMBER },
                            fill: { type: Type.STRING },
                            opacity: { type: Type.NUMBER },
                            motion: { type: Type.STRING },
                            amplitude: { type: Type.NUMBER },
                          },
                          required: ['shape', 'cx', 'cy', 'motion'],
                        },
                      },
                      characterScene: {
                        type: Type.OBJECT,
                        properties: {
                          drawingStyle: { type: Type.STRING },
                          setting: { type: Type.STRING },
                          timeOfDay: { type: Type.STRING },
                          storyObjects: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                kind: { type: Type.STRING },
                                xNorm: { type: Type.NUMBER },
                                yNorm: { type: Type.NUMBER },
                                scale: { type: Type.NUMBER },
                              },
                              required: ['kind', 'xNorm', 'yNorm'],
                            },
                          },
                          characters: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                name: { type: Type.STRING },
                                archetype: { type: Type.STRING },
                                action: { type: Type.STRING },
                                facing: { type: Type.STRING },
                                poseX: { type: Type.NUMBER },
                                outfitColor: { type: Type.STRING },
                                outfitStyle: { type: Type.STRING },
                                facialHair: { type: Type.STRING },
                                hasGlasses: { type: Type.BOOLEAN },
                                headwear: { type: Type.STRING },
                                prop: { type: Type.STRING },
                                speechCue: { type: Type.STRING },
                              },
                              required: ['name', 'archetype', 'action'],
                            },
                          },
                        },
                        required: ['drawingStyle', 'setting', 'timeOfDay', 'storyObjects', 'characters'],
                      },
                      videoQueries: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      stockQueries: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: [
                      'sceneNumber',
                      'masterPrompt',
                      'negativePrompt',
                      'cameraMotion',
                      'lightingMood',
                      'colorPalette',
                      'layoutVariant',
                      'artStyle',
                      'environmentEffect',
                      'characterScene',
                    ],
                  },
                },
              },
            })
          : await generateLiteContentWithFreeFallback({
              contents: `You are an AI Film Director, Matte Painter & Generative Realistic Video Cinematographer.
Design ${scenes.length} photorealistic, strictly on-subject AI-generated cinema shots matching the EXACT content, subject entities, era, location, lighting, and physical details of each scene below.
Do NOT invent cartoon characters or unrelated B-roll — craft live-action realistic AI cinema direction, bespoke realistic layered SVG scene artwork, 3D PBR realistic environmental direction, and exact subject search queries!

Project: ${masterPlan.projectTitle}
Thesis: ${masterPlan.thesis}
Canonical Subject Entities: ${subjectKeywords.join(', ') || masterPlan.projectTitle}
Visual Tone: ${masterPlan.visualTone}
Asset Style: ${masterPlan.agentDirectives.assetStyle}
Aspect Ratio: ${input.aspectRatio}${factSummary}

Scenes:
${sceneListText}

For each scene (1..${scenes.length}), return JSON matching the schema:
- masterPrompt: hyper-detailed photorealistic live-action AI video generation prompt naming exact subject landmarks/objects, optical lens mm, volumetric lighting, physical motion, and natural textures
- negativePrompt: clean AI video negative prompt ("cartoon, anime, blurry, watermark, low-res, distorted, jitter, off-topic")
- cameraMotion: "dolly-zoom" | "orbit-360" | "crane-up" | "crash-zoom" | "bullet-time" | "handheld-cinema" | "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "drift" (choose the best cinematic camera preset for this scene's action)
- lightingMood: concise realistic cinematic lighting description
- colorPalette: exactly 3 hex colors [deepBackgroundHex, secondarySurfaceHex, vibrantAccentHex] matching this scene's realistic film grade
- layoutVariant: "editorial-split" | "metric-spotlight" | "timeline-frame" | "quote-card" | "diagram-grid"
- artStyle: "cinematic-film" (prefer "cinematic-film" for realistic video)
- environmentEffect: choose exact atmospheric physics ("mist-drift" | "rain-streaks" | "ember-sparks" | "fireflies" | "starfield" | "water-ripples" | "sunbeams" | "circuit-pulses")
- animatedMotifs: 2 to 3 subtle atmospheric depth-of-field bokeh/light glow circles in 1280x720 coordinates (shape: "circle"|"ellipse", cx: 0..1280, cy: 0..720, r, rx, ry, fill hex, opacity 0.12..0.38, motion: "float"|"sway"|"orbit"|"rise"|"glide-x"|"pulse", amplitude: 10..40)
- artisticSvgElements: A string of 14 to 22 clean SVG primitives (<path>, <polygon>, <rect>, <ellipse>, <circle>, <line>) in 1280x720 coordinates (ONLY attributes d, points, cx, cy, r, rx, ry, x, y, width, height, x1, y1, x2, y2, fill, stroke, stroke-width, opacity, fill-opacity, stroke-opacity; NO <defs> or url()) forming a detailed, realistic architectural/landscape/object illustration of THIS EXACT SCENE'S SUBJECT with depth shadows and highlights!
- realisticScene:
  - environmentType: "architecture" | "heritage" | "cosmos" | "interior" | "landscape" | "laboratory" | "maritime" | "technology"
  - setting: "harbor" | "forest" | "palace" | "workshop" | "cosmos" | "classroom" | "city" | "temple" | "church" | "village" | "mountain" | "laboratory"
  - timeOfDay: "dawn" | "day" | "golden-hour" | "night"
  - lightingStyle: "golden-sunbeams" | "candlelit-warm" | "moonlit-mist" | "studio-rim" | "cosmic-nebula" | "overcast-rain"
  - colorGrade: "kodak-warm" | "teal-amber" | "silver-noir" | "emerald-mist"
  - storyObjects: 2 to 4 realistic physical props/landmarks strictly matching this scene from ["oil-lamp","church-altar","temple-gopuram","magic-aura","spirit-wisp","coconut-palm","houseboat","campfire","mountain-peak","rocket","planet-ringed","dna-helix","microscope","gear-machine","bookshelf","royal-throne","bridge-arch","banyan-tree","lightning-storm","spice-vessel"] with xNorm (0.12..0.88), yNorm (0.25..0.78), scale (0.8..1.35)
  - focalSubject: concise English description of the exact physical focal subject in this shot
- videoQueries: 3 specific English Wikimedia Commons / NASA video search phrases explicitly naming the subject, landmark, or mechanism in this scene (NEVER generic terms like "ocean", "forest", "city", "light", or "abstract")
- stockQueries: 3 specific English Wikimedia Commons / Wikipedia photography phrases explicitly naming the exact subject entity, monument, person, or artifact of this scene`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.INTEGER },
                      masterPrompt: { type: Type.STRING },
                      negativePrompt: { type: Type.STRING },
                      cameraMotion: { type: Type.STRING },
                      lightingMood: { type: Type.STRING },
                      colorPalette: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      layoutVariant: { type: Type.STRING },
                      artStyle: { type: Type.STRING },
                      environmentEffect: { type: Type.STRING },
                      artisticSvgElements: { type: Type.STRING },
                      animatedMotifs: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            shape: { type: Type.STRING },
                            cx: { type: Type.NUMBER },
                            cy: { type: Type.NUMBER },
                            r: { type: Type.NUMBER },
                            rx: { type: Type.NUMBER },
                            ry: { type: Type.NUMBER },
                            fill: { type: Type.STRING },
                            opacity: { type: Type.NUMBER },
                            motion: { type: Type.STRING },
                            amplitude: { type: Type.NUMBER },
                          },
                          required: ['shape', 'cx', 'cy', 'motion'],
                        },
                      },
                      realisticScene: {
                        type: Type.OBJECT,
                        properties: {
                          environmentType: { type: Type.STRING },
                          setting: { type: Type.STRING },
                          timeOfDay: { type: Type.STRING },
                          lightingStyle: { type: Type.STRING },
                          colorGrade: { type: Type.STRING },
                          focalSubject: { type: Type.STRING },
                          storyObjects: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                kind: { type: Type.STRING },
                                xNorm: { type: Type.NUMBER },
                                yNorm: { type: Type.NUMBER },
                                scale: { type: Type.NUMBER },
                              },
                              required: ['kind', 'xNorm', 'yNorm'],
                            },
                          },
                        },
                        required: [
                          'environmentType',
                          'setting',
                          'timeOfDay',
                          'lightingStyle',
                          'colorGrade',
                          'storyObjects',
                        ],
                      },
                      videoQueries: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      stockQueries: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: [
                      'sceneNumber',
                      'masterPrompt',
                      'negativePrompt',
                      'cameraMotion',
                      'lightingMood',
                      'colorPalette',
                      'layoutVariant',
                      'artStyle',
                      'environmentEffect',
                      'artisticSvgElements',
                      'realisticScene',
                      'videoQueries',
                      'stockQueries',
                    ],
                  },
                },
              },
            });

        const specs = safeJsonParse<GeneratedOrchestratorArtSpec[]>(
          assetResp.text,
          []
        );
        return specs;
      } catch (err) {
        const msg = formatGeminiError(err);
        await setStageStatus(run, 'asset', 'error', undefined, msg);
        throw new Error(`Asset Agent failed: ${msg}`);
      }
    };

    const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    await runResearchAgent();
    const scenes = await pause(900).then(() => runScriptAgent());
    const promptSpecs = await pause(800).then(() => runAssetPromptAgent(scenes));

    // Render high-res artistic / 3D character PNG plates + resolve stock video clips & still images
    const validMotions = new Set([
      'zoom-in',
      'zoom-out',
      'pan-left',
      'pan-right',
      'drift',
      'dolly-zoom',
      'orbit-360',
      'crane-up',
      'crash-zoom',
      'bullet-time',
      'handheld-cinema',
    ]);
    const validVariants = new Set([
      'editorial-split',
      'metric-spotlight',
      'timeline-frame',
      'quote-card',
      'diagram-grid',
    ]);
    const validArtStyles = new Set<ArtStyle>([
      'cinematic-film',
      'oil-painting',
      'watercolor-wash',
      'mythic-glow',
      'editorial-duo',
      'noir-etching',
    ]);

    const usedImageUrls = new Set<string>();
    const usedVideoUrls = new Set<string>();
    const assets: ScenePromptAsset[] = await Promise.all(
      scenes.map(async (scene, i) => {
        const spec = promptSpecs[i] || promptSpecs[0];
        const keyframeFile = `keyframe_${String(scene.sceneNumber).padStart(2, '0')}.png`;
        const palette: [string, string, string] = [
          spec?.colorPalette?.[0] || '#0D111A',
          spec?.colorPalette?.[1] || '#172033',
          spec?.colorPalette?.[2] || '#F59E0B',
        ];
        const fallbackMotions: ScenePromptAsset['cameraMotion'][] = is3dCharacterMode
          ? ['zoom-in', 'pan-right', 'orbit-360', 'crane-up', 'drift']
          : ['dolly-zoom', 'orbit-360', 'crane-up', 'handheld-cinema', 'zoom-in'];
        const cameraMotion =
          spec && validMotions.has(spec.cameraMotion)
            ? spec.cameraMotion
            : fallbackMotions[i % fallbackMotions.length];
        const layoutVariant =
          spec && validVariants.has(spec.layoutVariant)
            ? spec.layoutVariant
            : (['editorial-split', 'metric-spotlight', 'timeline-frame', 'diagram-grid'][
                i % 4
              ] as ScenePromptAsset['layoutVariant']);
        const artStyle: ArtStyle =
          spec?.artStyle && validArtStyles.has(spec.artStyle)
            ? spec.artStyle
            : (is3dCharacterMode
                ? (['cinematic-film', 'oil-painting', 'mythic-glow', 'watercolor-wash'][i % 4] as ArtStyle)
                : 'cinematic-film');

        const preferFineArt =
          artStyle === 'oil-painting' || artStyle === 'watercolor-wash' || artStyle === 'noir-etching';
        const sceneDescKeywords =
          scene.visualDescription
            .replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .split(/\s+/)
            .filter((w) => w.length > 3)
            .slice(0, 4)
            .join(' ') || masterPlan.projectTitle;

        const animationPlan = sanitizeAnimationPlan(
          { environmentEffect: spec?.environmentEffect, animatedMotifs: spec?.animatedMotifs },
          palette[2],
          i
        );
        const characterScene = is3dCharacterMode
          ? sanitizeCharacterScene(
              spec?.characterScene,
              palette[2],
              i,
              presenterProfile,
              masterPlan.characterCostume
            )
          : undefined;
        const realisticScene = !is3dCharacterMode
          ? sanitizeRealisticScene(spec?.realisticScene, palette[2], i)
          : undefined;

        const settingMediaHints: Record<string, string> = {
          church: 'church candle interior',
          temple: 'ancient temple architecture',
          harbor: 'sailing boat ocean',
          forest: 'forest mist trees',
          palace: 'historic palace architecture',
          workshop: 'artisan craft workshop',
          cosmos: 'galaxy nebula stars',
          classroom: 'historic library books',
          city: 'historic city street',
          village: 'rural village palms',
          mountain: 'mountain mist clouds',
          laboratory: 'science laboratory',
        };
        const settingFallback = is3dCharacterMode
          ? (characterScene?.setting && settingMediaHints[characterScene.setting]) || masterPlan.projectTitle
          : undefined;
        const subjectKeywords = (masterPlan.subjectKeywords || []).filter(Boolean);
        const subjectAnchors = [
          masterPlan.projectTitle,
          input.topic || '',
          ...subjectKeywords,
          scene.title,
          sceneDescKeywords,
        ].filter(Boolean);

        const [stockVideo, stockMatches] = await Promise.all([
          findFreeStockVideo({
            queries: [
              ...(Array.isArray(spec?.videoQueries) ? spec.videoQueries : []),
              ...(Array.isArray(spec?.stockQueries) ? spec.stockQueries : []),
              ...subjectKeywords.slice(0, 2),
              sceneDescKeywords,
            ],
            fallbackQuery: settingFallback,
            subjectAnchors,
            usedVideoUrls,
          }),
          findSubjectStockImages({
            queries: [
              ...(Array.isArray(spec?.stockQueries) ? spec.stockQueries : []),
              ...subjectKeywords.slice(0, 2),
              sceneDescKeywords,
            ],
            fallbackQuery: settingFallback,
            subjectAnchors,
            preferFineArt,
            usedUrls: usedImageUrls,
            maxResults: is3dCharacterMode ? 1 : 2,
          }),
        ]);

        const stockMatch = stockMatches[0] ?? null;
        const secondaryMatch = stockMatches[1] ?? null;

        await renderSceneKeyframePng({
          scene,
          projectTitle: masterPlan.projectTitle,
          aspectRatio: input.aspectRatio,
          colorPalette: palette,
          layoutVariant,
          artStyle,
          stockImageDataUrl: is3dCharacterMode ? undefined : stockMatch?.dataUrl,
          artisticSvgElements: spec?.artisticSvgElements,
          characterScene,
          animationPlan,
          outputPath: path.join(runDir, keyframeFile),
        });

        let stillImageFile: string | undefined;
        let secondaryStillImageFile: string | undefined;
        let stockImageUrl: string | undefined;
        let secondaryStockImageUrl: string | undefined;
        if (stockMatch?.dataUrl) {
          stillImageFile = `still_${String(scene.sceneNumber).padStart(2, '0')}.png`;
          await renderSceneKeyframePng({
            scene,
            projectTitle: masterPlan.projectTitle,
            aspectRatio: input.aspectRatio,
            colorPalette: palette,
            layoutVariant,
            artStyle,
            stockImageDataUrl: stockMatch.dataUrl,
            artisticSvgElements: spec?.artisticSvgElements,
            animationPlan,
            cleanPlateOnly: !is3dCharacterMode,
            outputPath: path.join(runDir, stillImageFile),
          });
          stockImageUrl = `/api/runs/${encodeURIComponent(run.runId)}/files/${stillImageFile}`;
        }
        if (!is3dCharacterMode && secondaryMatch?.dataUrl) {
          secondaryStillImageFile = `still2_${String(scene.sceneNumber).padStart(2, '0')}.png`;
          await renderSceneKeyframePng({
            scene,
            projectTitle: masterPlan.projectTitle,
            aspectRatio: input.aspectRatio,
            colorPalette: palette,
            layoutVariant,
            artStyle,
            stockImageDataUrl: secondaryMatch.dataUrl,
            artisticSvgElements: spec?.artisticSvgElements,
            animationPlan,
            cleanPlateOnly: true,
            outputPath: path.join(runDir, secondaryStillImageFile),
          });
          secondaryStockImageUrl = `/api/runs/${encodeURIComponent(run.runId)}/files/${secondaryStillImageFile}`;
        }

        const castNames =
          characterScene?.characters.map((c) => `${c.name} (${c.action})`).join(', ') || 'narrator character';
        const corePrompt = spec?.masterPrompt || scene.visualDescription;
        const styleLabel = characterScene?.drawingStyle || 'stylized-pbr';
        const settingLabel = characterScene?.setting || 'cinematic';
        const lighting = spec?.lightingMood || 'Cinematic anamorphic golden-hour lighting';

        const providerPrompts = is3dCharacterMode
          ? {
              higgsfield: `Higgsfield Cinema Studio [Camera: ${cameraMotion}] 3D CGI scene, ${corePrompt}, cast: ${castNames}, ${lighting}, 35mm anamorphic lens`,
              blender: `Blender 3D animation (${scene.targetDurationSec}s): rig & animate ${castNames} inside a ${settingLabel} 3D environment (${styleLabel}, EEVEE/Cycles PBR lighting, ${cameraMotion} camera). Scene cue: ${corePrompt}`,
              blockbench: `Blockbench 3D low-poly scene: model stylized ${castNames} with 3D props in ${settingLabel}, keyframe bone rigs for ${scene.cameraDirection} (${styleLabel}).`,
              spline: `Spline 3D interactive scene: compose 3D characters (${castNames}) and glowing volumetric landmarks in ${settingLabel} backdrop with smooth ${cameraMotion} camera orbit.`,
              mixamo: `Adobe Mixamo 3D auto-rig: apply stylized humanoid animations matching ${castNames} onto your 3D character mesh and import FBX into Blender/Three.js (${settingLabel}).`,
              threejs: `Three.js WebGL 3D Editor: stage articulated 3D character meshes (${castNames}) with ACES Filmic lighting and procedural materials in ${settingLabel} for "${scene.title}".`,
              haiper: `Stylized 3D CGI animation, Pixar-grade PBR materials, ${corePrompt}, expressive 3D animated characters (${castNames}), ${lighting}`,
              pixverse: `3D CGI animated film shot, ${corePrompt}, soft subsurface scattering, dynamic 3D character motion`,
              ltx: `3D animated diorama scene, ${corePrompt}, smooth 3D camera dolly (${cameraMotion})`,
              pika: `Stylized 3D clay/CGI character animation, ${corePrompt} -camera ${cameraMotion}`,
              hailuo: `Cinematic 3D animated short film, ${corePrompt}, expressive 3D character performance`,
              kling: `3D animated documentary film shot, ${corePrompt}, ${scene.cameraDirection}`,
            }
          : {
              higgsfield: `Higgsfield Cinema Studio [Camera Preset: ${cameraMotion}] (${scene.targetDurationSec}s, ${input.aspectRatio}): ${corePrompt}. Optics: 35mm anamorphic f/1.4, Kodak film grain, ${lighting}. Motion: ${scene.cameraDirection}.`,
              ltx: `LTX Studio / Open LTX-Video (${scene.targetDurationSec}s, ${input.aspectRatio}): ${corePrompt}. Camera: ${cameraMotion} (${scene.cameraDirection}). Lighting: ${lighting}. Ultra-clean 24fps film motion, shallow depth of field.`,
              haiper: `Cinematic photorealistic AI video, 35mm anamorphic lens, ${corePrompt}, natural physical motion, ${lighting}, smooth ${cameraMotion} camera`,
              pixverse: `High-realism AI film sequence, ${corePrompt}, rich atmospheric depth, ${lighting}, fluid camera movement (${scene.cameraDirection})`,
              pika: `Photorealistic cinematic AI video shot, ${corePrompt}, ${lighting} -camera ${cameraMotion}`,
              hailuo: `Cinematic AI documentary film shot (${scene.targetDurationSec}s), ${corePrompt}, realistic textures, ${lighting}, ${scene.cameraDirection}`,
              kling: `Realistic live-action AI video generation, ${corePrompt}, natural motion physics, 50mm f/1.4 shallow depth of field, ${lighting}, ${scene.cameraDirection}`,
              blender: `Blender photorealistic Cycles film shot (${scene.targetDurationSec}s): ${corePrompt}, ${lighting}, ${cameraMotion}`,
              blockbench: `Low-poly cinematic scene: ${corePrompt}`,
              spline: `Interactive 3D backdrop: ${corePrompt}`,
              mixamo: `Character motion reference: ${corePrompt}`,
              threejs: `WebGL cinematic scene: ${corePrompt}`,
            };

        return {
          sceneNumber: scene.sceneNumber,
          masterPrompt: corePrompt,
          negativePrompt: spec?.negativePrompt || 'blurry, distorted anatomy, jitter, text artifacts, watermark',
          cameraMotion,
          lightingMood: lighting,
          colorPalette: palette,
          providerPrompts,
          layoutVariant,
          artStyle,
          characterScene,
          realisticScene,
          stockQuery: stockMatch?.queryUsed || spec?.stockQueries?.[0],
          stockCredit: is3dCharacterMode
            ? stockMatch?.credit
              ? `3D Characters + ${stockMatch.credit}`
              : '3D Animated Character Scene'
            : stockMatch?.credit || 'AI Generated Realistic Cinema',
          stockSourceTitle: stockMatch?.title,
          stockSourceUrl: stockMatch?.sourceUrl,
          stockImageUrl,
          secondaryStockImageUrl,
          stillImageFile,
          secondaryStillImageFile,
          stockVideoUrl: stockVideo?.videoUrl,
          stockVideoTitle: stockVideo?.title,
          stockVideoPageUrl: stockVideo?.pageUrl,
          stockVideoCredit: stockVideo?.credit,
          animationPlan,
          keyframeFile,
          keyframeUrl: `/api/runs/${encodeURIComponent(run.runId)}/files/${keyframeFile}`,
        };
      })
    );

    run.assets = assets;
    const stockVideoCount = assets.filter((a) => Boolean(a.stockVideoUrl)).length;
    const stillCount = assets.filter((a) => Boolean(a.stockImageUrl || !a.characterScene)).length;
    const char3dCount = assets.filter((a) => Boolean(a.characterScene)).length;
    await setStageStatus(
      run,
      'asset',
      'completed',
      char3dCount > 0
        ? `Prepared ${assets.length} scenes (${char3dCount} 3D character · ${stockVideoCount} video · ${stillCount} still images) + Prompt Pack.`
        : `Prepared ${assets.length} AI video scenes (${stockVideoCount} footage · ${stillCount} cinema plates) + Prompt Pack.`
    );

    // ------------------------------------------------------------------
    // 3. VOICEOVER AGENT (GEMINI + TTS) -> VIDEO AGENT -> EDITING AGENT
    // ------------------------------------------------------------------
    await runDownstreamProductionStages(run);
  } catch (err) {
    const message = formatGeminiError(err);
    const runningStage = (Object.keys(run.stages) as AgentStageId[]).find(
      (id) => run.stages[id].status === 'running'
    );
    if (runningStage) {
      await setStageStatus(run, runningStage, 'error', undefined, message);
    }
    run.status = 'error';
    run.error = message;
    await saveRunSnapshot(run);
  }
}

export async function runDownstreamProductionStages(run: PipelineRun): Promise<void> {
  const runDir = getRunDir(run.runId);
  const { input, storyboard, assets } = run;

  try {
    // ------------------------------------------------------------------
    // VOICEOVER AGENT (Gemini + TTS v1beta)
    // ------------------------------------------------------------------
    await setStageStatus(
      run,
      'voiceover',
      'running',
      `Synthesizing ${storyboard.length} narration tracks via Gemini TTS (${input.voiceName})...`
    );

    const langInfo = VIDEO_LANGUAGES[input.language || 'en'];
    const combinedVoiceStyle = `${langInfo.ttsDirective} ${input.voiceStyle || 'Clear, authoritative documentary narrator'}`.trim();

    const voiceovers: VoiceoverClip[] = [];
    for (let idx = 0; idx < storyboard.length; idx++) {
      const scene = storyboard[idx];
      if (idx > 0) {
        await new Promise((resolve) => setTimeout(resolve, 750));
      }

      const audio = await generateVoiceoverAudioWithFreeFallback({
        narration: scene.narration,
        voiceName: input.voiceName || 'Kore',
        style: combinedVoiceStyle,
        language: input.language || 'en',
        sceneIndex: scene.sceneNumber,
      });

      const audioFile = `voice_${String(scene.sceneNumber).padStart(2, '0')}.${audio.ext}`;
      const audioPath = path.join(runDir, audioFile);
      await fs.writeFile(audioPath, audio.buffer);
      const actualDur = await probeMediaDuration(audioPath).catch(() => audio.durationSec);

      voiceovers.push({
        sceneNumber: scene.sceneNumber,
        voiceName: input.voiceName,
        styleUsed: input.voiceStyle,
        durationSec: Number((actualDur || audio.durationSec).toFixed(2)),
        fileSizeBytes: audio.buffer.length,
        audioFile,
        audioUrl: `/api/runs/${encodeURIComponent(run.runId)}/files/${audioFile}`,
        status: 'completed',
      });

      run.voiceovers = [...voiceovers];
      await saveRunSnapshot(run);
    }

    const totalVoSec = voiceovers.reduce((acc, v) => acc + v.durationSec, 0);
    await setStageStatus(
      run,
      'voiceover',
      'completed',
      `Generated ${voiceovers.length} audio tracks (${totalVoSec.toFixed(1)}s total) using ${input.voiceName}.`
    );

    // ------------------------------------------------------------------
    // VIDEO AGENT (Motion Synthesis / Kling / Pika / LTX / Haiper)
    // ------------------------------------------------------------------
    await setStageStatus(
      run,
      'video',
      'running',
      `Rendering ${assets.length} scene clips via ${input.videoProvider}...`
    );

    const videoClips: VideoClipAsset[] = [];
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i];
      const vo = voiceovers.find((v) => v.sceneNumber === asset.sceneNumber);
      const sceneDur = vo ? Math.max(2.5, vo.durationSec + 0.35) : storyboard[i]?.targetDurationSec || 5;

      const generated = await generateSceneVideoClip({
        provider: input.videoProvider,
        asset,
        scene: storyboard[i],
        projectTitle: run.masterPlan?.projectTitle || input.topic || 'SceneFlow Production',
        runDir,
        durationSec: sceneDur,
        aspectRatio: input.aspectRatio,
      });

      videoClips.push({
        sceneNumber: asset.sceneNumber,
        provider: input.videoProvider,
        sourceType: generated.sourceType,
        sourceTool: input.videoProvider,
        durationSec: generated.durationSec,
        width: generated.width,
        height: generated.height,
        fps: generated.fps,
        videoFile: generated.videoFile,
        videoUrl: `/api/runs/${encodeURIComponent(run.runId)}/files/${generated.videoFile}?t=${Date.now()}`,
        status: 'completed',
      });

      run.videoClips = [...videoClips];
      await saveRunSnapshot(run);
    }

    const mixedClipCount = videoClips.filter((c) => c.sourceType === 'mixed-media').length;
    const stockClipCount = videoClips.filter((c) => c.sourceType === 'stock-video').length;
    const char3dClipCount = videoClips.filter((c) => c.sourceType === '3d-character').length;
    const aiAnimClipCount = videoClips.filter((c) => c.sourceType === 'ai-animation').length;
    const uses3dCharacter = ['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(
      input.videoProvider
    );
    await setStageStatus(
      run,
      'video',
      'completed',
      char3dClipCount > 0 || uses3dCharacter
        ? `Rendered ${videoClips.length} scene MP4 clips (${mixedClipCount} 3D+video+still mix, ${char3dClipCount} 3D animated character, ${stockClipCount} free stock video · ${videoClips[0]?.width}x${videoClips[0]?.height}).`
        : `Rendered ${videoClips.length} AI video MP4 clips (${mixedClipCount} AI cinema+footage mix, ${stockClipCount} stock video, ${aiAnimClipCount} AI cinema · ${videoClips[0]?.width}x${videoClips[0]?.height}).`
    );

    // ------------------------------------------------------------------
    // EDITING AGENT (FFMPEG ASSEMBLY + 1s CINEMATIC POSTER INTRO)
    // ------------------------------------------------------------------
    await setStageStatus(
      run,
      'editing',
      'running',
      'Rendering 1s cinematic poster intro & running FFmpeg audio-video sync...'
    );

    const width = input.aspectRatio === '16:9' ? 1280 : 720;
    const height = input.aspectRatio === '16:9' ? 720 : 1280;

    const posterFile = 'poster.png';
    const posterImagePath = path.join(runDir, posterFile);
    await renderCinematicPosterPng({
      projectTitle: run.masterPlan?.projectTitle || input.topic || 'SceneFlow Production',
      thesis: run.masterPlan?.thesis || '',
      visualTone: run.masterPlan?.visualTone || (uses3dCharacter ? 'Stylized 3D Animation' : 'AI Generated Video'),
      sceneCount: storyboard.length,
      languageLabel: langInfo.label,
      aspectRatio: input.aspectRatio,
      colorPalette: assets[0]?.colorPalette || ['#090C14', '#161D2E', '#F59E0B'],
      outputPath: posterImagePath,
    });

    const finalOutput = await assembleFinalVideo({
      runDir,
      runId: run.runId,
      width,
      height,
      burnSubtitles: input.burnSubtitles,
      language: input.language || 'en',
      posterImagePath,
      posterFile,
      scenes: storyboard.map((scene) => {
        const clip = videoClips.find((c) => c.sceneNumber === scene.sceneNumber);
        const vo = voiceovers.find((v) => v.sceneNumber === scene.sceneNumber);
        return {
          sceneNumber: scene.sceneNumber,
          title: scene.title,
          caption: scene.onScreenCaption || scene.title,
          videoFile: clip?.videoFile || `scene_${String(scene.sceneNumber).padStart(2, '0')}.mp4`,
          audioFile: vo?.audioFile,
        };
      }),
    });

    run.finalVideo = finalOutput;
    await setStageStatus(
      run,
      'editing',
      'completed',
      `FFmpeg assembled ${finalOutput.chapters.length} synced scenes into MP4.`
    );

    // ------------------------------------------------------------------
    // FINAL MP4 VIDEO
    // ------------------------------------------------------------------
    await setStageStatus(
      run,
      'final',
      'completed',
      `Final MP4 ready (${finalOutput.durationSec}s · ${(finalOutput.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB).`
    );

    run.status = 'completed';
    run.error = undefined;
    await saveRunSnapshot(run);
  } catch (err) {
    const message = formatGeminiError(err);
    const runningStage = (Object.keys(run.stages) as AgentStageId[]).find(
      (id) => run.stages[id].status === 'running'
    );
    if (runningStage) {
      await setStageStatus(run, runningStage, 'error', undefined, message);
    }
    run.status = 'error';
    run.error = message;
    await saveRunSnapshot(run);
  }
}

export async function updateSceneAndRerender(
  runId: string,
  sceneNumber: number,
  updates: { narration?: string; onScreenCaption?: string; cameraMotion?: ScenePromptAsset['cameraMotion'] }
): Promise<PipelineRun> {
  const run = await loadRun(runId);
  if (!run) throw new Error('Run not found');
  if (run.status === 'running') throw new Error('Pipeline is currently running');

  const scene = run.storyboard.find((s) => s.sceneNumber === sceneNumber);
  const asset = run.assets.find((a) => a.sceneNumber === sceneNumber);
  if (!scene || !asset) throw new Error(`Scene ${sceneNumber} not found`);

  if (typeof updates.narration === 'string' && updates.narration.trim()) {
    scene.narration = updates.narration.trim();
  }
  if (typeof updates.onScreenCaption === 'string' && updates.onScreenCaption.trim()) {
    scene.onScreenCaption = updates.onScreenCaption.trim();
  }
  if (updates.cameraMotion) {
    asset.cameraMotion = updates.cameraMotion;
  }

  const runDir = getRunDir(runId);
  const keyframePath = path.join(runDir, asset.keyframeFile);
  let hasExistingPlate = false;
  try {
    await fs.access(keyframePath);
    hasExistingPlate = true;
  } catch {
    hasExistingPlate = false;
  }
  if (!hasExistingPlate) {
    await renderSceneKeyframePng({
      scene,
      projectTitle: run.masterPlan?.projectTitle || run.input.topic || 'Studio Production',
      aspectRatio: run.input.aspectRatio,
      colorPalette: asset.colorPalette,
      layoutVariant: asset.layoutVariant,
      artStyle: asset.artStyle,
      stockCredit: asset.stockCredit,
      characterScene: asset.characterScene,
      animationPlan: asset.animationPlan,
      outputPath: keyframePath,
    });
  }

  run.status = 'running';
  run.error = undefined;
  run.stages.voiceover.status = 'idle';
  run.stages.video.status = 'idle';
  run.stages.editing.status = 'idle';
  run.stages.final.status = 'idle';
  await saveRunSnapshot(run);

  void runDownstreamProductionStages(run);
  return run;
}

export async function replaceSceneClipAndReassemble(params: {
  runId: string;
  sceneNumber: number;
  clipBuffer: Buffer;
  sourceTool: VideoProvider;
}): Promise<PipelineRun> {
  const { runId, sceneNumber, clipBuffer, sourceTool } = params;
  const run = await loadRun(runId);
  if (!run) throw new Error('Run not found');
  if (run.status === 'running') throw new Error('Pipeline is currently running');

  const scene = run.storyboard.find((s) => s.sceneNumber === sceneNumber);
  if (!scene) throw new Error(`Scene ${sceneNumber} not found`);

  const runDir = getRunDir(runId);
  const width = run.input.aspectRatio === '16:9' ? 1280 : 720;
  const height = run.input.aspectRatio === '16:9' ? 720 : 1280;

  const tempUploadPath = path.join(runDir, `upload_tmp_${String(sceneNumber).padStart(2, '0')}.bin`);
  const videoFile = `scene_${String(sceneNumber).padStart(2, '0')}.mp4`;
  const targetPath = path.join(runDir, videoFile);

  run.status = 'running';
  run.error = undefined;
  await setStageStatus(run, 'video', 'running', `Normalizing uploaded ${sourceTool} clip for scene ${sceneNumber}...`);

  try {
    await fs.writeFile(tempUploadPath, clipBuffer);
    const clipDuration = await normalizeUploadedClip({
      inputPath: tempUploadPath,
      outputPath: targetPath,
      width,
      height,
    });
    await fs.unlink(tempUploadPath).catch(() => {});

    const updatedClip: VideoClipAsset = {
      sceneNumber,
      provider: sourceTool,
      sourceType: 'uploaded-clip',
      sourceTool,
      durationSec: Number(clipDuration.toFixed(2)),
      width,
      height,
      fps: 30,
      videoFile,
      videoUrl: `/api/runs/${encodeURIComponent(run.runId)}/files/${videoFile}?t=${Date.now()}`,
      status: 'completed',
    };

    const existingIdx = run.videoClips.findIndex((c) => c.sceneNumber === sceneNumber);
    if (existingIdx >= 0) {
      run.videoClips[existingIdx] = updatedClip;
    } else {
      run.videoClips.push(updatedClip);
      run.videoClips.sort((a, b) => a.sceneNumber - b.sceneNumber);
    }

    await setStageStatus(
      run,
      'video',
      'completed',
      `Imported ${sourceTool} clip for scene ${sceneNumber} (${clipDuration.toFixed(1)}s).`
    );

    await setStageStatus(run, 'editing', 'running', 'Re-assembling final MP4 with 1s poster intro & imported clip...');
    const posterFile = 'poster.png';
    const posterImagePath = path.join(runDir, posterFile);
    const langInfo = VIDEO_LANGUAGES[run.input.language || 'en'];
    await renderCinematicPosterPng({
      projectTitle: run.masterPlan?.projectTitle || run.input.topic || 'SceneFlow Production',
      thesis: run.masterPlan?.thesis || '',
      visualTone:
        run.masterPlan?.visualTone ||
        (['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(run.input.videoProvider)
          ? 'Stylized 3D Animation'
          : 'AI Generated Video'),
      sceneCount: run.storyboard.length,
      languageLabel: langInfo.label,
      aspectRatio: run.input.aspectRatio,
      colorPalette: run.assets[0]?.colorPalette || ['#090C14', '#161D2E', '#F59E0B'],
      outputPath: posterImagePath,
    });

    const finalOutput = await assembleFinalVideo({
      runDir,
      runId: run.runId,
      width,
      height,
      burnSubtitles: run.input.burnSubtitles,
      language: run.input.language || 'en',
      posterImagePath,
      posterFile,
      scenes: run.storyboard.map((sc) => {
        const clip = run.videoClips.find((c) => c.sceneNumber === sc.sceneNumber);
        const vo = run.voiceovers.find((v) => v.sceneNumber === sc.sceneNumber);
        return {
          sceneNumber: sc.sceneNumber,
          title: sc.title,
          caption: sc.onScreenCaption || sc.title,
          videoFile: clip?.videoFile || `scene_${String(sc.sceneNumber).padStart(2, '0')}.mp4`,
          audioFile: vo?.audioFile,
        };
      }),
    });

    finalOutput.videoUrl = `${finalOutput.videoUrl}?t=${Date.now()}`;
    run.finalVideo = finalOutput;

    await setStageStatus(
      run,
      'editing',
      'completed',
      `FFmpeg re-assembled ${finalOutput.chapters.length} synced scenes.`
    );
    await setStageStatus(
      run,
      'final',
      'completed',
      `Final MP4 updated (${finalOutput.durationSec}s · ${(finalOutput.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB).`
    );
    run.status = 'completed';
    await saveRunSnapshot(run);
  } catch (err) {
    await fs.unlink(tempUploadPath).catch(() => {});
    const message = formatGeminiError(err);
    await setStageStatus(run, 'editing', 'error', undefined, message);
    run.status = 'error';
    run.error = message;
    await saveRunSnapshot(run);
    throw err;
  }

  return run;
}
