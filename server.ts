import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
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
} from './server/orchestrator.ts';
import { getServerCapabilities } from './server/videoProviders.ts';
import type { AspectRatio, PipelineInputConfig, VideoProvider, VoicePersona } from './src/types/pipeline.ts';

const PORT = 3000;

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

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '4mb' }));

  // Capabilities endpoint (booleans only, never exposes secret values)
  app.get('/api/capabilities', async (_req, res) => {
    try {
      const caps = await getServerCapabilities();
      res.json(caps);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load capabilities' });
    }
  });

  // List persisted runs
  app.get('/api/runs', async (_req, res) => {
    try {
      const runs = await listRuns();
      res.json({ runs });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list runs' });
    }
  });

  // Get a single run snapshot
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

  // Live SSE stream for a pipeline run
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

  // Start a new pipeline run (supports Topic, optional PDF upload, and optional URLs)
  app.post('/api/pipeline/start', upload.single('pdf'), async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to run the agent pipeline.',
        });
        return;
      }

      const topic = typeof req.body.topic === 'string' ? req.body.topic.trim() : '';
      let rawUrls: string[] = [];
      if (typeof req.body.urls === 'string' && req.body.urls.trim()) {
        try {
          const parsed = JSON.parse(req.body.urls);
          rawUrls = Array.isArray(parsed) ? parsed.map(String) : req.body.urls.split(/[\n,]+/);
        } catch {
          rawUrls = req.body.urls.split(/[\n,]+/);
        }
      }

      const urls = sanitizeExternalUrls(rawUrls);

      let pdfBuffer: Buffer | undefined;
      let pdfName: string | undefined;
      if (req.file) {
        if (
          req.file.mimetype !== 'application/pdf' &&
          !req.file.originalname.toLowerCase().endsWith('.pdf')
        ) {
          res.status(400).json({ error: 'Only PDF documents are supported for file upload.' });
          return;
        }
        // Verify PDF magic header (%PDF-)
        if (req.file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
          res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
          return;
        }
        pdfBuffer = req.file.buffer;
        pdfName = path.basename(req.file.originalname).slice(0, 120);
      }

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

  // Update a scene's narration, caption, or camera motion and re-run Voiceover -> Video -> FFmpeg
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

  // Upload a free-tool generated clip (Haiper, PixVerse, LTX, Pika, Hailuo, Kling) for a scene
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

  // Export structured production bundle (Fact DB, Storyboard, Prompt Pack)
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

  // Safely serve generated media artifacts (PNG keyframes, WAV voiceovers, MP4 clips)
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

  // Vite dev middleware vs production dist static serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SceneFlow Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
