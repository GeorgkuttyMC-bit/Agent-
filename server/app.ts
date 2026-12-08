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
  subscribeToRun,
  updateSceneAndRerender,
} from './orchestrator.js';
import { mountStatelessAgentRoutes } from './serverlessApp.js';
import {
  parseUrlsField,
  sanitizeExternalUrls,
  sanitizePresenterCostume,
  sanitizePresenterStyle,
  sanitizeVideoLanguage,
  validatePdfUpload,
  validatePersonImageUpload,
} from './urlUtils.js';
import { getServerCapabilities } from './videoProviders.js';
import type {
  AspectRatio,
  PipelineInputConfig,
  VideoProvider,
  VoicePersona,
} from '../src/types/pipeline.js';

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

  mountStatelessAgentRoutes(app);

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

  app.post(
    '/api/pipeline/start',
    upload.fields([
      { name: 'pdf', maxCount: 1 },
      { name: 'personImage', maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        if (!process.env.GEMINI_API_KEY?.trim()) {
          res.status(400).json({
            error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to run the agent pipeline.',
          });
          return;
        }

        const topic = typeof req.body.topic === 'string' ? req.body.topic.trim() : '';
        const urls = sanitizeExternalUrls(parseUrlsField(req.body.urls));
        const filesMap = (req.files as Record<string, Express.Multer.File[]> | undefined) || {};
        const { pdfBuffer, pdfName } = validatePdfUpload(filesMap.pdf?.[0] || req.file);
        const { imageBuffer: personImageBuffer, imageMimeType: personImageMimeType } =
          validatePersonImageUpload(filesMap.personImage?.[0]);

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
          'higgsfield',
          'ai-generated',
          'haiper',
          'pixverse',
          'ltx',
          'pika',
          'hailuo',
          'kling',
          'motion-synthesis',
          'character-3d',
          'blender',
          'blockbench',
          'spline',
          'mixamo',
          'threejs',
        ];
        const requestedProvider = req.body.videoProvider === 'character-2d' ? 'character-3d' : req.body.videoProvider;
        let videoProvider: VideoProvider = allowedProviders.includes(requestedProvider)
          ? requestedProvider
          : 'ai-generated';

        if (
          personImageBuffer &&
          !['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(videoProvider)
        ) {
          videoProvider = 'character-3d';
        }

        const burnSubtitles = req.body.burnSubtitles !== 'false' && req.body.burnSubtitles !== false;
        const language = sanitizeVideoLanguage(req.body.language);
        const presenterName =
          typeof req.body.presenterName === 'string' ? req.body.presenterName.trim().slice(0, 32) : '';
        const presenterStyle = sanitizePresenterStyle(req.body.presenterStyle);
        const presenterCostume = sanitizePresenterCostume(req.body.presenterCostume);

        const input: PipelineInputConfig = {
          topic,
          urls,
          hasPdf: Boolean(pdfBuffer),
          pdfName,
          hasPresenterImage: Boolean(personImageBuffer),
          presenterName: presenterName || undefined,
          presenterStyle: personImageBuffer ? presenterStyle : undefined,
          presenterCostume,
          language,
          aspectRatio,
          sceneCount,
          voiceName,
          voiceStyle,
          videoProvider,
          burnSubtitles,
        };

        const run = await createAndStartRun({
          input,
          pdfBuffer,
          personImageBuffer,
          personImageMimeType,
        });
        res.status(202).json({ run });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start pipeline' });
      }
    }
  );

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
        'higgsfield',
        'ai-generated',
        'ltx',
        'haiper',
        'pixverse',
        'pika',
        'hailuo',
        'kling',
        'motion-synthesis',
        'character-3d',
        'blender',
        'blockbench',
        'spline',
        'mixamo',
        'threejs',
      ];
      const requestedTool = req.body?.sourceTool === 'character-2d' ? 'character-3d' : req.body?.sourceTool;
      const sourceTool: VideoProvider = allowedTools.includes(requestedTool)
        ? requestedTool
        : 'ltx';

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

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
