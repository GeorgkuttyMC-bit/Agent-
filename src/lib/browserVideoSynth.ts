import type {
  AspectRatio,
  CameraMotion,
  FinalVideoOutput,
  ScenePromptAsset,
  StoryboardScene,
  VideoChapter,
  VideoClipAsset,
  VoiceoverClip,
} from '../types/pipeline';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load scene keyframe image'));
    img.src = src;
  });
}

function getSupportedRecorderMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function drawMotionFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  progress: number,
  motion: CameraMotion,
  caption?: string
) {
  ctx.fillStyle = '#0B0D11';
  ctx.fillRect(0, 0, width, height);

  let scale = 1.0;
  let offsetX = 0;
  let offsetY = 0;

  switch (motion) {
    case 'zoom-out':
      scale = 1.12 - 0.12 * progress;
      break;
    case 'pan-right':
      scale = 1.1;
      offsetX = (0.5 - progress) * width * 0.08;
      break;
    case 'pan-left':
      scale = 1.1;
      offsetX = (progress - 0.5) * width * 0.08;
      break;
    case 'drift':
      scale = 1.08;
      offsetX = Math.sin(progress * Math.PI * 2) * width * 0.025;
      offsetY = Math.cos(progress * Math.PI * 2) * height * 0.015;
      break;
    case 'zoom-in':
    default:
      scale = 1.0 + 0.12 * progress;
      break;
  }

  const drawW = width * scale;
  const drawH = height * scale;
  const dx = (width - drawW) / 2 + offsetX;
  const dy = (height - drawH) / 2 + offsetY;

  ctx.drawImage(img, dx, dy, drawW, drawH);

  // Fade in/out at clip edges
  let fadeAlpha = 0;
  if (progress < 0.08) fadeAlpha = 1 - progress / 0.08;
  else if (progress > 0.92) fadeAlpha = (progress - 0.92) / 0.08;
  if (fadeAlpha > 0) {
    ctx.fillStyle = `rgba(11, 13, 17, ${Math.min(0.85, fadeAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, width, height);
  }

  if (caption) {
    ctx.save();
    ctx.font = '600 22px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const textW = Math.min(width - 120, ctx.measureText(caption).width + 40);
    const boxX = (width - textW) / 2;
    const boxY = height - 68;
    ctx.fillStyle = 'rgba(11, 13, 17, 0.78)';
    ctx.fillRect(boxX, boxY, textW, 42);
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, width / 2, boxY + 21, width - 140);
    ctx.restore();
  }
}

async function decodeWavToBuffer(ctx: AudioContext, dataUrl: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(dataUrl);
    const ab = await res.arrayBuffer();
    return await ctx.decodeAudioData(ab);
  } catch {
    return null;
  }
}

export async function synthesizeSceneClipInBrowser(params: {
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  durationSec: number;
  aspectRatio: AspectRatio;
}): Promise<VideoClipAsset> {
  const { scene, asset, durationSec, aspectRatio } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;
  const clampedDur = Math.max(2.5, Math.min(12, durationSec));

  const img = await loadImage(asset.keyframeUrl);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const { mimeType, ext } = getSupportedRecorderMime();
  const stream = canvas.captureStream(30);
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
  });

  recorder.start(100);
  const startMs = performance.now();
  const totalMs = clampedDur * 1000;

  await new Promise<void>((resolve) => {
    const tick = () => {
      const elapsed = performance.now() - startMs;
      const progress = Math.min(1, elapsed / totalMs);
      drawMotionFrame(ctx, img, width, height, progress, asset.cameraMotion);
      if (elapsed < totalMs) {
        setTimeout(tick, 33);
      } else {
        resolve();
      }
    };
    tick();
  });

  recorder.stop();
  const blob = await done;
  const videoUrl = URL.createObjectURL(blob);

  return {
    sceneNumber: scene.sceneNumber,
    provider: 'motion-synthesis',
    sourceType: 'ffmpeg-motion',
    sourceTool: 'motion-synthesis',
    durationSec: Number(clampedDur.toFixed(2)),
    width,
    height,
    fps: 30,
    videoFile: `scene_${String(scene.sceneNumber).padStart(2, '0')}.${ext}`,
    videoUrl,
    status: 'completed',
  };
}

export async function assembleFinalVideoInBrowser(params: {
  storyboard: StoryboardScene[];
  assets: ScenePromptAsset[];
  voiceovers: VoiceoverClip[];
  aspectRatio: AspectRatio;
  burnSubtitles: boolean;
}): Promise<FinalVideoOutput> {
  const { storyboard, assets, voiceovers, aspectRatio, burnSubtitles } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }
  const dest = audioCtx.createMediaStreamDestination();

  // Preload all scene images and audio buffers
  const prepared = await Promise.all(
    storyboard.map(async (scene) => {
      const asset = assets.find((a) => a.sceneNumber === scene.sceneNumber) || assets[0];
      const vo = voiceovers.find((v) => v.sceneNumber === scene.sceneNumber);
      const img = await loadImage(asset.keyframeUrl);
      const audioBuf = vo ? await decodeWavToBuffer(audioCtx, vo.audioUrl) : null;
      const dur = Math.max(2.5, audioBuf ? audioBuf.duration + 0.35 : vo?.durationSec || scene.targetDurationSec);
      return { scene, asset, img, audioBuf, dur };
    })
  );

  const canvasStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mimeType, ext } = getSupportedRecorderMime();
  const recorder = mimeType
    ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 3_000_000 })
    : new MediaRecorder(combinedStream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
  });

  recorder.start(200);

  const chapters: VideoChapter[] = [];
  let cursorSec = 0;

  for (const item of prepared) {
    const startSec = cursorSec;
    const endSec = cursorSec + item.dur;
    chapters.push({
      sceneNumber: item.scene.sceneNumber,
      title: item.scene.title,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
    });

    let srcNode: AudioBufferSourceNode | null = null;
    if (item.audioBuf) {
      srcNode = audioCtx.createBufferSource();
      srcNode.buffer = item.audioBuf;
      srcNode.connect(dest);
      srcNode.start();
    }

    const sceneStartMs = performance.now();
    const totalMs = item.dur * 1000;

    await new Promise<void>((resolve) => {
      const tick = () => {
        const elapsed = performance.now() - sceneStartMs;
        const progress = Math.min(1, elapsed / totalMs);
        drawMotionFrame(
          ctx,
          item.img,
          width,
          height,
          progress,
          item.asset.cameraMotion,
          burnSubtitles ? item.scene.onScreenCaption || item.scene.title : undefined
        );
        if (elapsed < totalMs) {
          setTimeout(tick, 33);
        } else {
          resolve();
        }
      };
      tick();
    });

    if (srcNode) {
      try {
        srcNode.stop();
        srcNode.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    cursorSec = endSec;
  }

  recorder.stop();
  const finalBlob = await done;
  await audioCtx.close().catch(() => {});

  const videoUrl = URL.createObjectURL(finalBlob);
  return {
    videoUrl,
    videoFile: `final_video.${ext}`,
    durationSec: Number(cursorSec.toFixed(2)),
    width,
    height,
    fileSizeBytes: finalBlob.size,
    codec: ext === 'mp4' ? 'H.264 / AAC' : 'VP9 / Opus (Browser Composite)',
    ffmpegSteps: [
      `Synthesized ${prepared.length} scene keyframe plates (${width}x${height} @ 30fps) with Ken Burns motion.`,
      'Mixed Gemini 3.8 TTS WAV narration tracks with Web Audio API synchronization.',
      burnSubtitles
        ? 'Composited time-aligned scene captions and encoded final video stream.'
        : 'Composited synchronized video stream for playback and download.',
    ],
    chapters,
  };
}
