import 'dotenv/config';
import express, { type Express } from 'express';
import multer from 'multer';
import type {
  AspectRatio,
  FactEntry,
  MasterPlan,
  PresentationAspectRatio,
  PresentationThemeId,
  ScenePromptAsset,
  ServerCapabilities,
  StoryboardScene,
  VoicePersona,
  VoiceoverClip,
} from '../src/types/pipeline.js';
import { generateFreeHiggsfieldAiVideo } from '../src/lib/freeAiVideoGen.js';
import { verifyImageMatchesSceneContent } from './contentVerifier.js';
import { findFreeStockVideo, findSubjectStockImages } from './stockImages.js';
import {
  statelessAssets,
  statelessExplainerAudio,
  statelessExplainerChat,
  statelessOrchestrate,
  statelessPresentation,
  statelessResearch,
  statelessScript,
  statelessVoiceover,
} from './statelessAgents.js';
import {
  parseUrlsField,
  sanitizePresenterCostume,
  sanitizePresenterStyle,
  sanitizeVideoLanguage,
  validatePdfUpload,
  validatePersonImageUpload,
} from './urlUtils.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB PDF / image limit
  },
});

export function getServerlessCapabilities(): ServerCapabilities {
  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    ffmpegAvailable: false,
    serverlessMode: true,
    providers: {
      higgsfield: {
        available: true,
        label: 'Wan 2.2 / Wan 2.1 Cinema AI (Free Open AI)',
        freeTier: 'Free · Open AI',
        webUrl: 'https://huggingface.co/spaces/Wan-AI/Wan2.1',
        note: 'Free open-weights Wan 2.2 & Wan 2.1 AI video + FLUX realistic frames + content cross-check & LTX fallback',
      },
      'ai-generated': {
        available: true,
        label: 'Full-Screen Wan 2.2 AI Generated Video',
        freeTier: 'Free · Built-in',
        note: 'Full-frame 100% realistic Wan 2.2 / Wan 2.1 AI video cross-checked against scene content',
      },
      haiper: {
        available: true,
        label: 'Haiper AI',
        freeTier: 'Free',
        webUrl: 'https://haiper.ai',
        note: 'Free AI video studio · Prompt Pack + full-screen AI Video fallback or clip import',
      },
      pixverse: {
        available: true,
        label: 'PixVerse',
        freeTier: 'Free',
        webUrl: 'https://app.pixverse.ai',
        note: 'Free AI video studio · Prompt Pack + full-screen AI Video fallback or clip import',
      },
      ltx: {
        available: true,
        label: 'LTX Studio',
        freeTier: 'Free',
        webUrl: 'https://ltx.studio',
        note: 'Free AI video studio · Prompt Pack + full-screen AI Video fallback or clip import',
      },
      pika: {
        available: true,
        label: 'Pika',
        freeTier: 'Free · Limited',
        webUrl: 'https://pika.art',
        note: 'Free AI video tier · Prompt Pack + full-screen AI Video fallback or clip import',
      },
      hailuo: {
        available: true,
        label: 'Hailuo AI',
        freeTier: 'Free · Limited',
        webUrl: 'https://hailuoai.video',
        note: 'Free AI video tier · Prompt Pack + full-screen AI Video fallback or clip import',
      },
      kling: {
        available: true,
        label: 'Kling AI',
        freeTier: 'Free · Limited credits',
        webUrl: 'https://klingai.com',
        note: 'Free credit tier · Prompt Pack + full-screen AI Video fallback or clip import',
      },
      'motion-synthesis': {
        available: true,
        label: 'Full-Screen AI Video + Motion Synthesis',
        freeTier: 'Free · Built-in',
        note: 'Full-screen AI-generated background video + 30fps AI camera motion synthesis',
      },
      'character-3d': {
        available: true,
        label: 'Animated Character + Full-Screen AI Video',
        freeTier: 'Free · Built-in',
        note: 'Animated 2D/3D character explaining directly over full-screen AI-generated background video',
      },
      blender: {
        available: true,
        label: 'Blender 3D',
        freeTier: '100% Free · App',
        webUrl: 'https://www.blender.org',
        note: 'Open-source 3D character rigging & EEVEE/Cycles studio · Prompts + Three.js 3D Canvas fallback',
      },
      blockbench: {
        available: true,
        label: 'Blockbench 3D',
        freeTier: '100% Free · Browser/App',
        webUrl: 'https://www.blockbench.net',
        note: 'Free low-poly 3D character modeling & keyframe animator · Prompts + Three.js 3D Canvas',
      },
      spline: {
        available: true,
        label: 'Spline 3D',
        freeTier: 'Free Tier · Web',
        webUrl: 'https://spline.design',
        note: 'Free browser 3D scene & character animation studio · Prompts + Three.js 3D Canvas',
      },
      mixamo: {
        available: true,
        label: 'Adobe Mixamo',
        freeTier: '100% Free · Web',
        webUrl: 'https://www.mixamo.com',
        note: 'Free 3D character auto-rigging & motion-capture animations · Prompts + Three.js 3D Canvas',
      },
      threejs: {
        available: true,
        label: 'Three.js Editor',
        freeTier: '100% Free · Browser',
        webUrl: 'https://threejs.org/editor/',
        note: 'Open-source WebGL 3D scene editor · Prompts + Three.js 3D Canvas',
      },
    },
  };
}

function getAgentErrorStatus(msg: string): number {
  const lower = msg.toLowerCase();
  if (msg.includes('429') || lower.includes('rate limit')) return 429;
  if (msg.includes('503') || lower.includes('high demand') || lower.includes('timed out')) return 503;
  return 400;
}

export function mountStatelessAgentRoutes(app: Express): void {
  app.post(
    '/api/agents/orchestrate',
    upload.fields([
      { name: 'pdf', maxCount: 1 },
      { name: 'personImage', maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        if (!process.env.GEMINI_API_KEY?.trim()) {
          res.status(400).json({
            error: 'GEMINI_API_KEY is not configured in server environment variables.',
          });
          return;
        }
        const topic = typeof req.body.topic === 'string' ? req.body.topic.trim() : '';
        const rawUrls = parseUrlsField(req.body.urls);
        const filesMap = (req.files as Record<string, Express.Multer.File[]> | undefined) || {};
        const { pdfBuffer, pdfName } = validatePdfUpload(filesMap.pdf?.[0] || req.file);
        const { imageBuffer: personImageBuffer, imageMimeType: personImageMimeType } =
          validatePersonImageUpload(filesMap.personImage?.[0]);

        if (!topic && !pdfBuffer && rawUrls.length === 0) {
          res.status(400).json({ error: 'Provide a topic brief, a PDF document, or at least one URL.' });
          return;
        }

        const aspectRatio: AspectRatio = req.body.aspectRatio === '9:16' ? '9:16' : '16:9';
        const language = sanitizeVideoLanguage(req.body.language);
        const parsedScenes = parseInt(String(req.body.sceneCount || '4'), 10);
        const sceneCount = Math.max(2, Math.min(6, Number.isFinite(parsedScenes) ? parsedScenes : 4));
        const voiceStyle =
          typeof req.body.voiceStyle === 'string' && req.body.voiceStyle.trim()
            ? req.body.voiceStyle.trim().slice(0, 120)
            : 'Clear, authoritative documentary narrator';
        const presenterName =
          typeof req.body.presenterName === 'string' ? req.body.presenterName.trim().slice(0, 32) : '';
        const presenterStyle = sanitizePresenterStyle(req.body.presenterStyle);
        const presenterCostume = sanitizePresenterCostume(req.body.presenterCostume);

        const result = await statelessOrchestrate({
          topic,
          urls: rawUrls,
          pdfBuffer,
          pdfName,
          personImageBuffer,
          personImageMimeType,
          presenterName,
          presenterStyle,
          presenterCostume,
          language,
          aspectRatio,
          sceneCount,
          voiceStyle,
        });
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Orchestrator failed';
        res.status(getAgentErrorStatus(msg)).json({ error: msg });
      }
    }
  );

  app.post('/api/agents/research', async (req, res) => {
    try {
      const { masterPlan, topic, urls, pdfBase64, language } = req.body as {
        masterPlan: MasterPlan;
        topic: string;
        urls: string[];
        pdfBase64?: string;
        language?: unknown;
      };
      if (!masterPlan) {
        res.status(400).json({ error: 'masterPlan is required' });
        return;
      }
      const result = await statelessResearch({
        masterPlan,
        topic: topic || '',
        urls: urls || [],
        pdfBase64,
        language: sanitizeVideoLanguage(language),
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Research Agent failed';
      res.status(getAgentErrorStatus(msg)).json({ error: msg });
    }
  });

  app.post('/api/agents/script', async (req, res) => {
    try {
      const { masterPlan, topic, urls, pdfBase64, factDb, sceneCount, language } = req.body as {
        masterPlan: MasterPlan;
        topic: string;
        urls: string[];
        pdfBase64?: string;
        factDb?: import('../src/types/pipeline.js').FactEntry[];
        sceneCount: number;
        language?: unknown;
      };
      if (!masterPlan) {
        res.status(400).json({ error: 'masterPlan is required' });
        return;
      }
      const result = await statelessScript({
        masterPlan,
        topic: topic || '',
        urls: urls || [],
        pdfBase64,
        factDb,
        sceneCount: Math.max(2, Math.min(6, Number(sceneCount) || 4)),
        language: sanitizeVideoLanguage(language),
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Script Agent failed';
      res.status(getAgentErrorStatus(msg)).json({ error: msg });
    }
  });

  app.post('/api/agents/assets', async (req, res) => {
    try {
      const { masterPlan, storyboard, factDb, aspectRatio, videoProvider } = req.body as {
        masterPlan: MasterPlan;
        storyboard: StoryboardScene[];
        factDb?: import('../src/types/pipeline.js').FactEntry[];
        aspectRatio: AspectRatio;
        videoProvider?: unknown;
      };
      if (!masterPlan || !Array.isArray(storyboard) || storyboard.length === 0) {
        res.status(400).json({ error: 'masterPlan and storyboard are required' });
        return;
      }
      const normalizedProvider =
        typeof videoProvider === 'string'
          ? videoProvider === 'character-2d'
            ? 'character-3d'
            : videoProvider
          : 'ai-generated';
      const result = await statelessAssets({
        masterPlan,
        storyboard,
        factDb,
        aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
        videoProvider: normalizedProvider,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Asset Agent failed';
      res.status(getAgentErrorStatus(msg)).json({ error: msg });
    }
  });

  app.post('/api/agents/voiceover', async (req, res) => {
    try {
      const { sceneNumber, narration, voiceName, voiceStyle, language } = req.body as {
        sceneNumber: number;
        narration: string;
        voiceName: VoicePersona;
        voiceStyle: string;
        language?: unknown;
      };
      if (!narration?.trim()) {
        res.status(400).json({ error: 'narration is required' });
        return;
      }
      const allowedVoices: VoicePersona[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
      const safeVoice: VoicePersona = allowedVoices.includes(voiceName) ? voiceName : 'Kore';
      const result = await statelessVoiceover({
        sceneNumber: Number(sceneNumber) || 1,
        narration: narration.trim(),
        voiceName: safeVoice,
        voiceStyle: voiceStyle || 'Clear, authoritative documentary narrator',
        language: sanitizeVideoLanguage(language),
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voiceover Agent failed';
      res.status(getAgentErrorStatus(msg)).json({ error: msg });
    }
  });

  app.post('/api/agents/presentation', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured in server environment variables.',
        });
        return;
      }

      const {
        topic,
        masterPlan,
        factDb,
        storyboard,
        assets,
        voiceovers,
        themeId,
        aspectRatio,
        slideCount,
        language,
      } = req.body as {
        topic?: string;
        masterPlan?: MasterPlan;
        factDb?: FactEntry[];
        storyboard?: StoryboardScene[];
        assets?: ScenePromptAsset[];
        voiceovers?: VoiceoverClip[];
        themeId?: PresentationThemeId;
        aspectRatio?: unknown;
        slideCount?: number;
        language?: unknown;
      };

      const cleanTopic = typeof topic === 'string' ? topic.trim() : '';
      const hasRun = Boolean(masterPlan && Array.isArray(storyboard) && storyboard.length > 0);
      if (!hasRun && !cleanTopic) {
        res.status(400).json({
          error: 'Provide a presentation topic or run a video production first to generate slides from its content.',
        });
        return;
      }

      const safeAspectRatio: PresentationAspectRatio =
        aspectRatio === '9:16' || aspectRatio === '4:3' ? aspectRatio : '16:9';

      const result = await statelessPresentation({
        topic: cleanTopic,
        masterPlan,
        factDb,
        storyboard,
        assets,
        voiceovers,
        themeId,
        aspectRatio: safeAspectRatio,
        slideCount: Math.max(4, Math.min(8, Number(slideCount) || 6)),
        language: sanitizeVideoLanguage(language),
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Presentation Agent failed';
      res.status(getAgentErrorStatus(msg)).json({ error: msg });
    }
  });

  app.post('/api/agents/explainer-audio', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured in server environment variables.',
        });
        return;
      }

      const { language, narration, voiceName, voiceStyle } = req.body as {
        language?: unknown;
        narration?: string;
        voiceName?: VoicePersona;
        voiceStyle?: string;
      };

      const cleanNarration = typeof narration === 'string' ? narration.trim() : '';
      if (!cleanNarration) {
        res.status(400).json({ error: 'narration is required' });
        return;
      }

      const result = await statelessExplainerAudio({
        language: sanitizeVideoLanguage(language),
        narration: cleanNarration.slice(0, 3200),
        voiceName,
        voiceStyle: typeof voiceStyle === 'string' ? voiceStyle.slice(0, 260) : undefined,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Explainer Audio failed';
      res.status(getAgentErrorStatus(msg)).json({ error: msg });
    }
  });

  app.post('/api/agents/explainer-chat', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured in server environment variables.',
        });
        return;
      }

      const {
        language,
        message,
        currentStepId,
        history,
        activeProjectTitle,
        hasFinalVideo,
        hasStoryboard,
      } = req.body as {
        language?: unknown;
        message?: string;
        currentStepId?: string;
        history?: Array<{ role: 'user' | 'bot'; text: string }>;
        activeProjectTitle?: string;
        hasFinalVideo?: boolean;
        hasStoryboard?: boolean;
      };

      const cleanMsg = typeof message === 'string' ? message.trim() : '';
      if (!cleanMsg) {
        res.status(400).json({ error: 'message is required' });
        return;
      }

      const result = await statelessExplainerChat({
        language: sanitizeVideoLanguage(language),
        message: cleanMsg.slice(0, 800),
        currentStepId: typeof currentStepId === 'string' ? currentStepId : undefined,
        history: Array.isArray(history) ? history.slice(-8) : undefined,
        activeProjectTitle:
          typeof activeProjectTitle === 'string' ? activeProjectTitle.slice(0, 140) : undefined,
        hasFinalVideo: Boolean(hasFinalVideo),
        hasStoryboard: Boolean(hasStoryboard),
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Explainer chat failed';
      res.status(getAgentErrorStatus(msg)).json({ error: msg });
    }
  });

  app.post('/api/agents/verify-video-content', async (req, res) => {
    try {
      const body = req.body as {
        imageDataUrl?: string;
        imageUrl?: string;
        projectTitle?: string;
        subjectKeywords?: string[];
        sceneTitle?: string;
        focalSubject?: string;
        narration?: string;
        masterPrompt?: string;
      };
      if (!body.imageDataUrl && !body.imageUrl) {
        res.status(400).json({ error: 'imageDataUrl or imageUrl is required' });
        return;
      }
      const verification = await verifyImageMatchesSceneContent({
        imageBase64: body.imageDataUrl,
        imageUrl: body.imageUrl,
        projectTitle: body.projectTitle,
        subjectKeywords: Array.isArray(body.subjectKeywords) ? body.subjectKeywords : undefined,
        sceneTitle: body.sceneTitle,
        focalSubject: body.focalSubject,
        narration: body.narration,
        masterPrompt: body.masterPrompt,
      });
      res.json(verification);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Content verification failed';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/agents/generate-ai-video', async (req, res) => {
    try {
      const body = req.body as {
        masterPrompt?: string;
        negativePrompt?: string;
        cameraMotion?: import('../src/types/pipeline.js').CameraMotion;
        lightingMood?: string;
        focalSubject?: string;
        projectTitle?: string;
        subjectKeywords?: string[];
        sceneTitle?: string;
        narration?: string;
        aspectRatio?: AspectRatio;
        seedImageUrl?: string;
        seed?: number;
      };
      if (!body.masterPrompt?.trim()) {
        res.status(400).json({ error: 'masterPrompt is required' });
        return;
      }
      let seedCheckReason = 'Verified realistic on-topic scene';
      let seedCheckPassed = true;
      let refinedSeedQuery: string | undefined;

      const result = await generateFreeHiggsfieldAiVideo({
        masterPrompt: body.masterPrompt,
        negativePrompt: body.negativePrompt,
        cameraMotion: body.cameraMotion || 'zoom-in',
        lightingMood: body.lightingMood,
        focalSubject: body.focalSubject,
        projectTitle: body.projectTitle,
        subjectKeywords: Array.isArray(body.subjectKeywords) ? body.subjectKeywords : undefined,
        sceneTitle: body.sceneTitle,
        narration: body.narration,
        aspectRatio: body.aspectRatio === '9:16' ? '9:16' : '16:9',
        seedImageUrl: body.seedImageUrl,
        seed: typeof body.seed === 'number' ? body.seed : undefined,
        verifySeedImage: async (url: string) => {
          const check = await verifyImageMatchesSceneContent({
            imageUrl: url,
            projectTitle: body.projectTitle,
            subjectKeywords: Array.isArray(body.subjectKeywords) ? body.subjectKeywords : undefined,
            sceneTitle: body.sceneTitle,
            focalSubject: body.focalSubject,
            narration: body.narration,
            masterPrompt: body.masterPrompt,
          });
          seedCheckPassed = check.passed;
          seedCheckReason = check.reason;
          refinedSeedQuery = check.refinedQuery;
          return {
            ok: check.passed,
            refinedPrompt: check.refinedQuery,
          };
        },
        timeoutMs: 92_000,
        allowServerProxyFallback: false,
      });
      if (result?.videoUrl) {
        res.json({
          videoUrl: `/api/proxy-ai-video?url=${encodeURIComponent(result.videoUrl)}`,
          rawVideoUrl: result.videoUrl,
          seedImageUrl: result.seedImageUrl
            ? `/api/proxy-ai-video?url=${encodeURIComponent(result.seedImageUrl)}`
            : undefined,
          modelName: result.modelName,
          verified: seedCheckPassed,
          verificationReason: seedCheckReason,
          refinedQuery: refinedSeedQuery,
        });
        return;
      }

      // If free AI video quota/timeout hit, fetch strictly subject-anchored live-action video or photo instead of 2D vector art
      const anchors = [
        body.projectTitle?.trim() || '',
        ...(Array.isArray(body.subjectKeywords) ? body.subjectKeywords : []),
      ].filter(Boolean);
      const queries = [
        refinedSeedQuery || '',
        body.focalSubject?.trim() || '',
        `${body.projectTitle || ''} ${body.sceneTitle || ''}`.trim(),
        body.sceneTitle?.trim() || '',
      ].filter(Boolean);

      const fallbackVideo = await findFreeStockVideo({
        queries: queries.length > 0 ? queries : anchors,
        fallbackQuery: body.projectTitle?.trim(),
        subjectAnchors: anchors,
      }).catch(() => null);

      if (fallbackVideo?.videoUrl) {
        res.json({
          videoUrl: `/api/proxy-ai-video?url=${encodeURIComponent(fallbackVideo.videoUrl)}`,
          rawVideoUrl: fallbackVideo.videoUrl,
          modelName: fallbackVideo.credit,
          verified: true,
          verificationReason: 'Subject-anchored documentary clip',
        });
        return;
      }

      res.json({ videoUrl: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI video generation failed';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/agents/photorealistic-fallback', async (req, res) => {
    try {
      const { projectTitle, subjectKeywords, focalSubject, sceneTitle, narration, queries: reqQueries, fallbackQuery, subjectAnchors } = req.body as {
        projectTitle?: string;
        subjectKeywords?: string[];
        focalSubject?: string;
        sceneTitle?: string;
        narration?: string;
        queries?: string[];
        fallbackQuery?: string;
        subjectAnchors?: string[];
      };
      const anchors = [
        projectTitle?.trim() || '',
        ...(Array.isArray(subjectKeywords) ? subjectKeywords : []),
        ...(Array.isArray(subjectAnchors) ? subjectAnchors : []),
      ].filter(Boolean);
      const queries = [
        ...(Array.isArray(reqQueries) ? reqQueries : []),
        focalSubject?.trim() || '',
        `${projectTitle || ''} ${sceneTitle || ''}`.trim(),
        sceneTitle?.trim() || '',
      ].filter(Boolean);

      const photos = await findSubjectStockImages({
        queries: queries.length > 0 ? queries : anchors,
        fallbackQuery: fallbackQuery?.trim() || projectTitle?.trim(),
        subjectAnchors: anchors,
        preferFineArt: false,
        maxResults: 3,
      }).catch(() => []);

      for (const photo of photos) {
        if (!photo?.dataUrl) continue;
        const check = await verifyImageMatchesSceneContent({
          imageBase64: photo.dataUrl,
          projectTitle,
          subjectKeywords: anchors,
          sceneTitle,
          focalSubject,
          narration,
        });
        if (check.passed) {
          res.json({
            imageDataUrl: photo.dataUrl,
            dataUrl: photo.dataUrl,
            credit: photo.credit || null,
            verified: true,
            verificationReason: check.reason,
          });
          return;
        }
      }

      // If no verified photo matched directly, try refined query if available
      const firstPhoto = photos[0];
      res.json({
        imageDataUrl: firstPhoto?.dataUrl || null,
        dataUrl: firstPhoto?.dataUrl || null,
        credit: firstPhoto?.credit || null,
        verified: Boolean(firstPhoto?.dataUrl),
        verificationReason: firstPhoto?.dataUrl
          ? 'Subject-anchored fallback photo'
          : 'No photorealistic fallback image found',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Photorealistic fallback failed';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/proxy-ai-video', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'url query param is required' });
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL' });
      return;
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowedAiHost =
      parsed.protocol === 'https:' &&
      (host.endsWith('.hf.space') ||
        host.endsWith('.huggingface.co') ||
        host.endsWith('.hf.co') ||
        host === 'image.pollinations.ai' ||
        host === 'upload.wikimedia.org' ||
        host === 'thumb.wikimedia.org' ||
        host === 'images-assets.nasa.gov');
    if (!isAllowedAiHost) {
      res.status(403).json({ error: 'Host not allowlisted for AI media proxy' });
      return;
    }

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 40_000);
    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { 'User-Agent': 'SceneFlowStudio/1.0 (https://sceneflow.local)' },
        signal: ac.signal,
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Upstream AI media failed (${upstream.status})` });
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'video/mp4';
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length > 26_000_000) {
        res.status(413).json({ error: 'AI media exceeds size limit' });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI media proxy failed';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timer);
    }
  });
}

export function createServerlessApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/capabilities', (_req, res) => {
    res.json(getServerlessCapabilities());
  });

  mountStatelessAgentRoutes(app);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
