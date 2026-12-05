import 'dotenv/config';
import express, { type Express } from 'express';
import multer from 'multer';
import type {
  AspectRatio,
  MasterPlan,
  ServerCapabilities,
  StoryboardScene,
  VoicePersona,
} from '../src/types/pipeline.js';
import {
  statelessAssets,
  statelessOrchestrate,
  statelessResearch,
  statelessScript,
  statelessVoiceover,
} from './statelessAgents.js';
import { parseUrlsField, sanitizeVideoLanguage, validatePdfUpload } from './urlUtils.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB PDF limit
  },
});

export function getServerlessCapabilities(): ServerCapabilities {
  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    ffmpegAvailable: false,
    serverlessMode: true,
    providers: {
      'character-2d': {
        available: true,
        label: '2D Drawn Character Animation',
        freeTier: 'Free · Built-in',
        note: 'Automatic hand-drawn 2D character animation + 1s cinematic poster intro',
      },
      'motion-synthesis': {
        available: true,
        label: 'Free Stock Video + AI Canvas Animation',
        freeTier: 'Free · Built-in',
        note: 'Automatic free Wikimedia/NASA stock video + 30fps AI Canvas animation',
      },
      wick: {
        available: true,
        label: 'Wick Editor',
        freeTier: '100% Free · Browser',
        webUrl: 'https://www.wickeditor.com/editor/',
        note: 'Open-source browser 2D animation studio · SVG export + instant 2D Canvas fallback',
      },
      animaker: {
        available: true,
        label: 'Animaker',
        freeTier: 'Free Tier · Web',
        webUrl: 'https://www.animaker.com',
        note: 'Free online 2D character animation studio · Prompts + 2D Canvas fallback',
      },
      pencil2d: {
        available: true,
        label: 'Pencil2D',
        freeTier: '100% Free · App',
        webUrl: 'https://www.pencil2d.org',
        note: 'Free open-source desktop 2D hand-drawn app · Prompts + 2D Canvas fallback',
      },
      opentoonz: {
        available: true,
        label: 'OpenToonz',
        freeTier: '100% Free · App',
        webUrl: 'https://opentoonz.github.io/e/',
        note: 'Free open-source 2D cel animation studio · Prompts + 2D Canvas fallback',
      },
      canva: {
        available: true,
        label: 'Canva Video',
        freeTier: 'Free Tier · Web/App',
        webUrl: 'https://www.canva.com',
        note: 'Free online 2D character & illustrated video studio · Prompts + 2D Canvas fallback',
      },
      haiper: {
        available: true,
        label: 'Haiper AI',
        freeTier: 'Free',
        webUrl: 'https://haiper.ai',
        note: 'Free web tool · Prompt Pack + instant 2D Canvas fallback or clip import',
      },
      pixverse: {
        available: true,
        label: 'PixVerse',
        freeTier: 'Free',
        webUrl: 'https://app.pixverse.ai',
        note: 'Free web tool · Prompt Pack + instant 2D Canvas fallback or clip import',
      },
      ltx: {
        available: true,
        label: 'LTX Studio',
        freeTier: 'Free',
        webUrl: 'https://ltx.studio',
        note: 'Free web tool · Prompt Pack + instant 2D Canvas fallback or clip import',
      },
      pika: {
        available: true,
        label: 'Pika',
        freeTier: 'Free · Limited',
        webUrl: 'https://pika.art',
        note: 'Free web tier · Prompt Pack + instant 2D Canvas fallback or clip import',
      },
      hailuo: {
        available: true,
        label: 'Hailuo AI',
        freeTier: 'Free · Limited',
        webUrl: 'https://hailuoai.video',
        note: 'Free web tier · Prompt Pack + instant 2D Canvas fallback or clip import',
      },
      kling: {
        available: true,
        label: 'Kling AI',
        freeTier: 'Free · Limited credits',
        webUrl: 'https://klingai.com',
        note: 'Free credit tier · Prompt Pack + instant 2D Canvas fallback or clip import',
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
  app.post('/api/agents/orchestrate', upload.single('pdf'), async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured in server environment variables.',
        });
        return;
      }
      const topic = typeof req.body.topic === 'string' ? req.body.topic.trim() : '';
      const rawUrls = parseUrlsField(req.body.urls);
      const { pdfBuffer, pdfName } = validatePdfUpload(req.file);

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

      const result = await statelessOrchestrate({
        topic,
        urls: rawUrls,
        pdfBuffer,
        pdfName,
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
  });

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
      const { masterPlan, topic, urls, pdfBase64, sceneCount, language } = req.body as {
        masterPlan: MasterPlan;
        topic: string;
        urls: string[];
        pdfBase64?: string;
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
      const { masterPlan, storyboard, aspectRatio, videoProvider } = req.body as {
        masterPlan: MasterPlan;
        storyboard: StoryboardScene[];
        aspectRatio: AspectRatio;
        videoProvider?: unknown;
      };
      if (!masterPlan || !Array.isArray(storyboard) || storyboard.length === 0) {
        res.status(400).json({ error: 'masterPlan and storyboard are required' });
        return;
      }
      const result = await statelessAssets({
        masterPlan,
        storyboard,
        aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
        videoProvider: typeof videoProvider === 'string' ? videoProvider : 'character-2d',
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
}

export function createServerlessApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/capabilities', (_req, res) => {
    res.json(getServerlessCapabilities());
  });

  mountStatelessAgentRoutes(app);

  return app;
}
