import 'dotenv/config';
import express, { type Express } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  createAndStartRun,
  getRunDir,
  isValidRunId,
  listRuns,
  loadRun,
  replaceSceneClipAndReassemble,
  sanitizeExternalUrls,
  subscribeToRun,
  updateSceneAndRerender,
} from './orchestrator.ts';
import {
  statelessAssets,
  statelessOrchestrate,
  statelessResearch,
  statelessScript,
  statelessVoiceover,
} from './statelessAgents.ts';
import { getServerCapabilities } from './videoProviders.ts';
import type {
  AspectRatio,
  MasterPlan,
  PipelineInputConfig,
  StoryboardScene,
  VideoProvider,
  VoicePersona,
} from '../src/types/pipeline.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB PDF limit
  },
});

const clipUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB scene clip limit
  },
});

function parseUrlsField(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : raw.split(/[\n,]+/);
    } catch {
      return raw.split(/[\n,]+/);
    }
  }
  return [];
}

function validatePdfUpload(file: Express.Multer.File | undefined): {
  pdfBuffer?: Buffer;
  pdfName?: string;
} {
  if (!file) return {};
  if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf')) {
    throw new Error('Only PDF documents are supported for file upload.');
  }
  if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Uploaded file is not a valid PDF document.');
  }
  return {
    pdfBuffer: file.buffer,
    pdfName: path.basename(file.originalname).slice(0, 120),
  };
}

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/capabilities', async (_req, res) => {
    try {
      const caps = await getServerCapabilities();
      res.json(caps);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load capabilities' });
    }
  });

  // ------------------------------------------------------------------
  // STATELESS SERVERLESS AGENT ENDPOINTS (used automatically on Vercel)
  // ------------------------------------------------------------------
  app.post('/api/agents/orchestrate', upload.single('pdf'), async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured in server environment secrets.',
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
        aspectRatio,
        sceneCount,
        voiceStyle,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Orchestrator failed' });
    }
  });

  app.post('/api/agents/research', async (req, res) => {
    try {
      const { masterPlan, topic, urls, pdfBase64 } = req.body as {
        masterPlan: MasterPlan;
        topic: string;
        urls: string[];
        pdfBase64?: string;
      };
      if (!masterPlan) {
        res.status(400).json({ error: 'masterPlan is required' });
        return;
      }
      const result = await statelessResearch({ masterPlan, topic: topic || '', urls: urls || [], pdfBase64 });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Research Agent failed' });
    }
  });

  app.post('/api/agents/script', async (req, res) => {
    try {
      const { masterPlan, topic, urls, pdfBase64, sceneCount } = req.body as {
        masterPlan: MasterPlan;
        topic: string;
        urls: string[];
        pdfBase64?: string;
        sceneCount: number;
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
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Script Agent failed' });
    }
  });

  app.post('/api/agents/assets', async (req, res) => {
    try {
      const { masterPlan, storyboard, aspectRatio } = req.body as {
        masterPlan: MasterPlan;
        storyboard: StoryboardScene[];
        aspectRatio: AspectRatio;
      };
      if (!masterPlan || !Array.isArray(storyboard) || storyboard.length === 0) {
        res.status(400).json({ error: 'masterPlan and storyboard are required' });
        return;
      }
      const result = await statelessAssets({
        masterPlan,
        storyboard,
        aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Asset Agent failed' });
    }
  });

  app.post('/api/agents/voiceover', async (req, res) => {
    try {
      const { sceneNumber, narration, voiceName, voiceStyle } = req.body as {
        sceneNumber: number;
        narration: string;
        voiceName: VoicePersona;
        voiceStyle: string;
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
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Voiceover Agent failed' });
    }
  });

  // ------------------------------------------------------------------
  // STATEFUL FFMPEG PIPELINE ENDPOINTS (AI Studio / Full Node Server)
  // ------------------------------------------------------------------
  app.get('/api/runs', async (_req, res) => {
    try {
      const runs = await listRuns();
      res.json({ runs });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list runs' });
    }
  });

  app.get('/api/runs/:runId', async (req, res) => {
    const { runId } = req.params;
    if (!isValidRunId(runId)) {
      res.status(400).json({ error: 'Invalid runId' });
      return;
    }
    const run = await loadRun(runId);
    if (!run) {
      res.status(404).json({ error: 'Run not found' });
      return;
    }
    res.json({ run });
  });

  app.get('/api/runs/:runId/events', async (req, res) => {
    const { runId } = req.params;
    if (!isValidRunId(runId)) {
      res.status(400).json({ error: 'Invalid runId' });
      return;
    }
    const initialRun = await loadRun(runId);
    if (!initialRun) {
      res.status(404).json({ error: 'Run not found' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendSnapshot = (data: unknown) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    sendSnapshot(initialRun);

    const unsubscribe = subscribeToRun(runId, (updatedRun) => {
      sendSnapshot(updatedRun);
    });

    const keepalive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });

  app.post('/api/pipeline/start', upload.single('pdf'), async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to run the agent pipeline.',
        });
        return;
      }

      const topic = typeof req.body.topic === 'string' ? req.body.topic.trim() : '';
      const urls = sanitizeExternalUrls(parseUrlsField(req.body.urls));
      const { pdfBuffer, pdfName } = validatePdfUpload(req.file);

      if (!topic && !pdfBuffer && urls.length === 0) {
        res.status(400).json({ error: 'Provide a topic brief, a PDF document, or at least one URL.' });
        return;
      }

      const aspectRatio: AspectRatio = req.body.aspectRatio === '9:16' ? '9:16' : '16:9';
      const parsedScenes = parseInt(String(req.body.sceneCount || '4'), 10);
      const sceneCount = Math.max(2, Math.min(6, Number.isFinite(parsedScenes) ? parsedScenes : 4));

      const allowedVoices: VoicePersona[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
      const voiceName: VoicePersona = allowedVoices.includes(req.body.voiceName)
        ? req.body.voiceName
        : 'Kore';

      const voiceStyle =
        typeof req.body.voiceStyle === 'string' && req.body.voiceStyle.trim()
          ? req.body.voiceStyle.trim().slice(0, 120)
          : 'Clear, authoritative documentary narrator';

      const allowedProviders: VideoProvider[] = [
        'motion-synthesis',
        'haiper',
        'pixverse',
        'ltx',
        'pika',
        'hailuo',
        'kling',
      ];
      const videoProvider: VideoProvider = allowedProviders.includes(req.body.videoProvider)
        ? req.body.videoProvider
        : 'motion-synthesis';

      const burnSubtitles = req.body.burnSubtitles !== 'false' && req.body.burnSubtitles !== false;

      const input: PipelineInputConfig = {
        topic,
        urls,
        hasPdf: Boolean(pdfBuffer),
        pdfName,
        aspectRatio,
        sceneCount,
        voiceName,
        voiceStyle,
        videoProvider,
        burnSubtitles,
      };

      const run = await createAndStartRun({ input, pdfBuffer });
      res.status(202).json({ run });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start pipeline' });
    }
  });

  app.post('/api/runs/:runId/scenes/:sceneNumber/update', async (req, res) => {
    try {
      const { runId, sceneNumber } = req.params;
      if (!isValidRunId(runId)) {
        res.status(400).json({ error: 'Invalid runId' });
        return;
      }
      const num = parseInt(sceneNumber, 10);
      if (!Number.isFinite(num) || num < 1 || num > 12) {
        res.status(400).json({ error: 'Invalid scene number' });
        return;
      }
      const { narration, onScreenCaption, cameraMotion } = req.body || {};
      const run = await updateSceneAndRerender(runId, num, {
        narration,
        onScreenCaption,
        cameraMotion,
      });
      res.json({ run });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update scene' });
    }
  });

  app.post('/api/runs/:runId/scenes/:sceneNumber/upload-clip', clipUpload.single('clip'), async (req, res) => {
    try {
      const { runId, sceneNumber } = req.params;
      if (!isValidRunId(runId)) {
        res.status(400).json({ error: 'Invalid runId' });
        return;
      }
      const num = parseInt(sceneNumber, 10);
      if (!Number.isFinite(num) || num < 1 || num > 12) {
        res.status(400).json({ error: 'Invalid scene number' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No video file uploaded.' });
        return;
      }
      const allowedExt = /\.(mp4|webm|mov|m4v)$/i;
      const allowedMime = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];
      if (!allowedMime.includes(req.file.mimetype) && !allowedExt.test(req.file.originalname)) {
        res.status(400).json({ error: 'Only MP4, WebM, or MOV video clips are supported.' });
        return;
      }

      const allowedTools: VideoProvider[] = [
        'haiper',
        'pixverse',
        'ltx',
        'pika',
        'hailuo',
        'kling',
        'motion-synthesis',
      ];
      const sourceTool: VideoProvider = allowedTools.includes(req.body?.sourceTool)
        ? req.body.sourceTool
        : 'haiper';

      const run = await replaceSceneClipAndReassemble({
        runId,
        sceneNumber: num,
        clipBuffer: req.file.buffer,
        sourceTool,
      });

      res.json({ run });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to import video clip' });
    }
  });

  app.get('/api/runs/:runId/export', async (req, res) => {
    const { runId } = req.params;
    if (!isValidRunId(runId)) {
      res.status(400).json({ error: 'Invalid runId' });
      return;
    }
    const run = await loadRun(runId);
    if (!run) {
      res.status(404).json({ error: 'Run not found' });
      return;
    }
    res.setHeader('Content-Disposition', `attachment; filename="${runId}-production-bundle.json"`);
    res.json({
      runId: run.runId,
      createdAt: run.createdAt,
      input: run.input,
      masterPlan: run.masterPlan,
      factDb: run.factDb,
      groundingSources: run.groundingSources,
      storyboard: run.storyboard,
      promptBuilderPack: run.assets,
      finalVideo: run.finalVideo,
    });
  });

  app.get('/api/runs/:runId/files/:filename', (req, res) => {
    const { runId, filename } = req.params;
    if (!isValidRunId(runId)) {
      res.status(400).json({ error: 'Invalid runId' });
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(filename) || filename.includes('..')) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }

    const runDir = getRunDir(runId);
    const resolved = path.resolve(runDir, filename);
    if (!resolved.startsWith(runDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    if (req.query.download === '1') {
      res.download(resolved, filename);
      return;
    }
    res.sendFile(resolved);
  });

  return app;
}
