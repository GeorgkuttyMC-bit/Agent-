import { execFile } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { promisify } from 'util';
import type { CameraMotion, FinalVideoOutput, VideoChapter, VideoLanguage } from '../src/types/pipeline.js';

const execFileAsync = promisify(execFile);

export async function checkFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function probeMediaDuration(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 10000 }
    );
    const parsed = parseFloat(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 4.0;
  } catch {
    return 4.0;
  }
}

export async function extractVideoFrameBase64(
  videoPath: string,
  seekSec = 0.8
): Promise<{ base64: string; mimeType: 'image/jpeg' } | null> {
  const trySeek = async (sec: number) => {
    const { stdout } = await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        sec.toFixed(2),
        '-i',
        videoPath,
        '-vframes',
        '1',
        '-vf',
        'scale=640:-2',
        '-f',
        'image2',
        '-vcodec',
        'mjpeg',
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024, timeout: 10000 }
    );
    const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
    return buf.length > 512 ? { base64: buf.toString('base64'), mimeType: 'image/jpeg' as const } : null;
  };

  try {
    const primary = await trySeek(seekSec);
    if (primary) return primary;
  } catch {
    // Fallback to earlier frame if video is very short
  }
  try {
    return await trySeek(0.1);
  } catch {
    return null;
  }
}

export interface MotionClipParams {
  imagePath: string;
  outputPath: string;
  durationSec: number;
  width: number;
  height: number;
  cameraMotion: CameraMotion;
  skipFade?: boolean;
}

export async function renderMotionClip(params: MotionClipParams): Promise<void> {
  const { imagePath, outputPath, durationSec, width, height, cameraMotion, skipFade = false } = params;
  const clampedDur = Math.max(1.2, Math.min(20.0, durationSec));
  const fps = 30;
  const totalFrames = Math.max(fps, Math.round(clampedDur * fps));

  const upscaleW = Math.round(width * 1.25);
  let zoomExpr = '';
  switch (cameraMotion) {
    case 'dolly-zoom':
      zoomExpr = `zoompan=z='1.06+0.14*(on/${totalFrames})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)-ih*0.02*(on/${totalFrames})':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'orbit-360':
    case 'bullet-time':
      zoomExpr = `zoompan=z='1.12+0.04*sin(on*0.04)':x='(iw-iw/zoom)*(0.5+0.42*sin(on/${totalFrames}*PI*1.2))':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'crane-up':
      zoomExpr = `zoompan=z='1.14-0.08*(on/${totalFrames})':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-on/${totalFrames})':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'crash-zoom':
      zoomExpr = `zoompan=z='min(1.24,1.02+0.22*min(1,on/(${Math.max(8, Math.round(totalFrames * 0.28))})))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'handheld-cinema':
      zoomExpr = `zoompan=z='1.10':x='(iw-iw/zoom)*(0.5+0.18*sin(on*0.14))':y='(ih-ih/zoom)*(0.5+0.12*cos(on*0.19))':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'zoom-out':
      zoomExpr = `zoompan=z='if(lte(on,1),1.14,max(1.0,zoom-0.0008))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'pan-right':
      zoomExpr = `zoompan=z='1.10':x='(iw-iw/zoom)*on/${totalFrames}':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'pan-left':
      zoomExpr = `zoompan=z='1.10':x='(iw-iw/zoom)*(1-on/${totalFrames})':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'drift':
      zoomExpr = `zoompan=z='1.08':x='(iw-iw/zoom)*0.5*(1+sin(on*0.025))':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
    case 'zoom-in':
    default:
      zoomExpr = `zoompan=z='min(zoom+0.0008,1.14)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps}`;
      break;
  }

  const fadeOutStart = Math.max(0.25, clampedDur - 0.30).toFixed(2);
  const fadeFilter = skipFade ? '' : `,fade=t=in:st=0:d=0.30,fade=t=out:st=${fadeOutStart}:d=0.30`;
  const vf = `scale=${upscaleW}:-1,${zoomExpr},setsar=1,eq=contrast=1.04:saturation=1.10,vignette=PI/6${fadeFilter},format=yuv420p`;

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-loop',
      '1',
      '-i',
      imagePath,
      '-vf',
      vf,
      '-t',
      clampedDur.toFixed(3),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-an',
      outputPath,
    ],
    { timeout: 120000 }
  );
}

export async function renderPosterIntroClip(params: {
  posterImagePath: string;
  outputPath: string;
  width: number;
  height: number;
  durationSec?: number;
}): Promise<void> {
  const { posterImagePath, outputPath, width, height, durationSec = 1.0 } = params;
  const clampedDur = Math.max(0.8, Math.min(3.0, durationSec));
  const fps = 30;
  const totalFrames = Math.max(24, Math.round(clampedDur * fps));
  const upscaleW = Math.round(width * 1.12);
  const fadeOutStart = Math.max(0.4, clampedDur - 0.18).toFixed(2);
  const vf = `scale=${upscaleW}:-1,zoompan=z='min(zoom+0.0014,1.045)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1,fade=t=in:st=0:d=0.18,fade=t=out:st=${fadeOutStart}:d=0.18,format=yuv420p`;

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-loop',
      '1',
      '-i',
      posterImagePath,
      '-f',
      'lavfi',
      '-i',
      'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-vf',
      vf,
      '-af',
      'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo',
      '-t',
      clampedDur.toFixed(3),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      '-pix_fmt',
      'yuv420p',
      outputPath,
    ],
    { timeout: 120000 }
  );
}

export async function renderCharacterCelClip(params: {
  frameDir: string;
  outputPath: string;
  durationSec: number;
  width: number;
  height: number;
  cameraMotion?: CameraMotion;
  skipFade?: boolean;
}): Promise<void> {
  const { frameDir, outputPath, durationSec, width, height, cameraMotion = 'zoom-in', skipFade = false } = params;
  const clampedDur = Math.max(1.2, Math.min(20.0, durationSec));
  const durStr = clampedDur.toFixed(3);
  const fadeOutStart = Math.max(0.25, clampedDur - 0.25).toFixed(2);

  let motionFilter = '';
  switch (cameraMotion) {
    case 'zoom-out':
      motionFilter = `scale=w='trunc(${width}*(1.07-0.07*min(1,t/${durStr}))/2)*2':h='trunc(${height}*(1.07-0.07*min(1,t/${durStr}))/2)*2':eval=frame,crop=${width}:${height}:'(iw-${width})/2':'(ih-${height})/2'`;
      break;
    case 'pan-right':
      motionFilter = `scale=${Math.round(width * 1.07)}:${Math.round(height * 1.07)},crop=${width}:${height}:'(iw-${width})*min(1,t/${durStr})':'(ih-${height})/2'`;
      break;
    case 'pan-left':
      motionFilter = `scale=${Math.round(width * 1.07)}:${Math.round(height * 1.07)},crop=${width}:${height}:'(iw-${width})*(1-min(1,t/${durStr}))':'(ih-${height})/2'`;
      break;
    case 'drift':
      motionFilter = `scale=${Math.round(width * 1.06)}:${Math.round(height * 1.06)},crop=${width}:${height}:'(iw-${width})*0.5*(1+sin(t*1.2))':'(ih-${height})*0.5*(1+cos(t*0.9))'`;
      break;
    case 'zoom-in':
    default:
      motionFilter = `scale=w='trunc(${width}*(1+0.07*min(1,t/${durStr}))/2)*2':h='trunc(${height}*(1+0.07*min(1,t/${durStr}))/2)*2':eval=frame,crop=${width}:${height}:'(iw-${width})/2':'(ih-${height})/2'`;
      break;
  }

  const fadeFilter = skipFade ? '' : `,fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutStart}:d=0.25`;
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,${motionFilter}${fadeFilter},format=yuv420p`;

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-framerate',
      '10',
      '-stream_loop',
      '-1',
      '-i',
      path.join(frameDir, 'frame_%03d.png'),
      '-t',
      durStr,
      '-vf',
      vf,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-an',
      outputPath,
    ],
    { timeout: 120000 }
  );
}

export async function compositeTransparentCelOverVideo(params: {
  backgroundVideoPath: string;
  frameDir: string;
  outputPath: string;
  durationSec: number;
  width: number;
  height: number;
}): Promise<void> {
  const { backgroundVideoPath, frameDir, outputPath, durationSec, width, height } = params;
  const clampedDur = Math.max(1.2, Math.min(20.0, durationSec));
  const durStr = clampedDur.toFixed(3);
  const fadeOutStart = Math.max(0.25, clampedDur - 0.25).toFixed(2);
  const filterComplex = `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30[bg];[1:v]fps=30,scale=${width}:${height}[fg];[bg][fg]overlay=0:0:shortest=1,fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutStart}:d=0.25,format=yuv420p[vout]`;

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-stream_loop',
      '-1',
      '-i',
      backgroundVideoPath,
      '-framerate',
      '10',
      '-stream_loop',
      '-1',
      '-i',
      path.join(frameDir, 'frame_%03d.png'),
      '-t',
      durStr,
      '-filter_complex',
      filterComplex,
      '-map',
      '[vout]',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-an',
      outputPath,
    ],
    { timeout: 120000 }
  );
}

export async function renderStockVideoClip(params: {
  stockVideoPath: string;
  outputPath: string;
  durationSec: number;
  width: number;
  height: number;
  skipFade?: boolean;
}): Promise<void> {
  const { stockVideoPath, outputPath, durationSec, width, height, skipFade = false } = params;
  const clampedDur = Math.max(1.2, Math.min(20.0, durationSec));
  const fadeOutStart = Math.max(0.25, clampedDur - 0.30).toFixed(2);
  const fadeFilter = skipFade ? '' : `,fade=t=in:st=0:d=0.30,fade=t=out:st=${fadeOutStart}:d=0.30`;
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,eq=contrast=1.04:saturation=1.10,vignette=PI/6${fadeFilter},format=yuv420p`;

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-stream_loop',
      '-1',
      '-i',
      stockVideoPath,
      '-t',
      clampedDur.toFixed(3),
      '-vf',
      vf,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-an',
      outputPath,
    ],
    { timeout: 120000 }
  );
}

export async function stitchSceneSubclipsWithXfade(params: {
  clips: Array<{ path: string; durationSec?: number }>;
  outputPath: string;
  xfadeSec?: number;
}): Promise<void> {
  const { clips, outputPath, xfadeSec = 0.35 } = params;
  if (clips.length === 0) {
    throw new Error('No scene subclips provided for stitching.');
  }

  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  if (clips.length === 1) {
    await fs.copyFile(clips[0].path, outputPath);
    return;
  }

  const probedDurs = await Promise.all(clips.map((c) => probeMediaDuration(c.path)));
  const minDur = Math.min(...probedDurs);
  const fade = Math.max(0.15, Math.min(xfadeSec, minDur * 0.3));

  const filterParts: string[] = [];
  for (let i = 0; i < clips.length; i++) {
    filterParts.push(`[${i}:v]fps=30,setsar=1,format=yuv420p[v${i}]`);
  }

  let currentLabel = '[v0]';
  let runningDur = probedDurs[0];
  for (let i = 1; i < clips.length; i++) {
    const offset = Math.max(0.1, runningDur - fade);
    const outLabel = i === clips.length - 1 ? '[vxout]' : `[vx${i}]`;
    filterParts.push(
      `${currentLabel}[v${i}]xfade=transition=fade:duration=${fade.toFixed(3)}:offset=${offset.toFixed(3)}${outLabel}`
    );
    runningDur = offset + probedDurs[i];
    currentLabel = outLabel;
  }

  const endFadeStart = Math.max(0.3, runningDur - 0.25).toFixed(2);
  filterParts.push(
    `${currentLabel}fade=t=in:st=0:d=0.22,fade=t=out:st=${endFadeStart}:d=0.22,format=yuv420p[vout]`
  );

  const inputArgs = clips.flatMap((c) => ['-i', c.path]);
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      ...inputArgs,
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[vout]',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-an',
      outputPath,
    ],
    { timeout: 120000 }
  );
}

export async function normalizeUploadedClip(params: {
  inputPath: string;
  outputPath: string;
  width: number;
  height: number;
}): Promise<number> {
  const { inputPath, outputPath, width, height } = params;
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,format=yuv420p`;

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-vf',
      vf,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-an',
      outputPath,
    ],
    { timeout: 120000 }
  );

  return probeMediaDuration(outputPath);
}

function formatSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export interface AssemblySceneInput {
  sceneNumber: number;
  title: string;
  caption: string;
  videoFile: string;
  audioFile?: string;
}

export interface AssembleFinalParams {
  runDir: string;
  runId: string;
  scenes: AssemblySceneInput[];
  width: number;
  height: number;
  burnSubtitles: boolean;
  language?: VideoLanguage;
  posterImagePath?: string;
  posterFile?: string;
}

export async function assembleFinalVideo(params: AssembleFinalParams): Promise<FinalVideoOutput> {
  const {
    runDir,
    runId,
    scenes,
    width,
    height,
    burnSubtitles,
    language = 'en',
    posterImagePath,
    posterFile,
  } = params;
  const ffmpegSteps: string[] = [];
  const chapters: VideoChapter[] = [];
  const segmentFiles: string[] = [];
  const srtBlocks: string[] = [];

  let cursorSec = 0;
  let hasPosterIntro = false;

  if (posterImagePath) {
    try {
      await fs.access(posterImagePath);
      const posterSegFile = 'seg_00_poster.mp4';
      await renderPosterIntroClip({
        posterImagePath,
        outputPath: path.join(runDir, posterSegFile),
        width,
        height,
        durationSec: 1.0,
      });
      segmentFiles.push(posterSegFile);
      cursorSec = 1.0;
      hasPosterIntro = true;
      ffmpegSteps.push('Prepended 1.0s cinematic title poster intro (00:00–00:01) with fade transition.');
    } catch {
      hasPosterIntro = false;
    }
  }

  for (const scene of scenes) {
    const videoPath = path.join(runDir, scene.videoFile);
    const audioPath = scene.audioFile ? path.join(runDir, scene.audioFile) : null;
    const segFile = `seg_${String(scene.sceneNumber).padStart(2, '0')}.mp4`;
    const segPath = path.join(runDir, segFile);

    const videoDur = await probeMediaDuration(videoPath);
    let audioDur = 0;
    let hasAudio = false;
    if (audioPath) {
      try {
        await fs.access(audioPath);
        audioDur = await probeMediaDuration(audioPath);
        hasAudio = true;
      } catch {
        hasAudio = false;
      }
    }

    const targetDur = Math.max(2.5, hasAudio ? audioDur + 0.35 : videoDur);
    const padDur = Math.max(0, targetDur - videoDur + 0.5);

    const vf = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=${padDur.toFixed(2)},format=yuv420p`;

    const args: string[] = ['-y', '-i', videoPath];
    if (hasAudio && audioPath) {
      args.push('-i', audioPath);
    } else {
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
    }

    args.push(
      '-vf',
      vf,
      '-af',
      'apad,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo',
      '-t',
      targetDur.toFixed(3),
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      segPath
    );

    await execFileAsync('ffmpeg', args, { timeout: 120000 });
    segmentFiles.push(segFile);

    const startSec = cursorSec;
    const endSec = cursorSec + targetDur;
    chapters.push({
      sceneNumber: scene.sceneNumber,
      title: scene.title,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
    });

    const cleanCaption = (scene.caption || scene.title).replace(/[\r\n]+/g, ' ').trim();
    srtBlocks.push(
      `${scene.sceneNumber}\n${formatSrtTimestamp(startSec + 0.15)} --> ${formatSrtTimestamp(Math.max(startSec + 0.5, endSec - 0.15))}\n${cleanCaption}\n`
    );

    cursorSec = endSec;
  }

  ffmpegSteps.push(
    `Normalized ${segmentFiles.length} scene segments (${width}x${height} @ 30fps, H.264/AAC 48kHz stereo) synced to voiceover durations.`
  );

  const concatFilePath = path.join(runDir, 'concat.txt');
  const concatBody = segmentFiles.map((f) => `file '${f}'`).join('\n') + '\n';
  await fs.writeFile(concatFilePath, concatBody, 'utf8');

  const finalFile = 'final_video.mp4';
  const finalPath = path.join(runDir, finalFile);

  if (burnSubtitles && srtBlocks.length > 0) {
    const srtPath = path.join(runDir, 'subtitles.srt');
    await fs.writeFile(srtPath, srtBlocks.join('\n'), 'utf8');
    ffmpegSteps.push('Generated time-aligned SRT subtitle track for scene captions.');

    const subtitleFont = language === 'ml' ? 'Noto Sans Malayalam' : 'Liberation Sans';
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'concat.txt',
        '-vf',
        `subtitles=subtitles.srt:force_style='FontName=${subtitleFont},FontSize=17,PrimaryColour=&H00F8FAFC,OutlineColour=&H000B0D11,BackColour=&H900B0D11,BorderStyle=3,Outline=1,MarginV=26'`,
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '20',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        finalFile,
      ],
      { cwd: runDir, timeout: 180000 }
    );
    ffmpegSteps.push('Concatenated segments, burned captions, and wrote MP4 with faststart atom.');
  } else {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'concat.txt',
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '20',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        finalFile,
      ],
      { cwd: runDir, timeout: 180000 }
    );
    ffmpegSteps.push('Concatenated all scene segments into final H.264/AAC MP4 with faststart atom.');
  }

  const stat = await fs.stat(finalPath);
  const actualDuration = await probeMediaDuration(finalPath);

  return {
    videoUrl: `/api/runs/${encodeURIComponent(runId)}/files/${finalFile}`,
    videoFile: finalFile,
    posterUrl:
      hasPosterIntro && posterFile
        ? `/api/runs/${encodeURIComponent(runId)}/files/${posterFile}`
        : undefined,
    posterDurationSec: hasPosterIntro ? 1.0 : undefined,
    durationSec: Number(actualDuration.toFixed(2)),
    width,
    height,
    fileSizeBytes: stat.size,
    codec: 'H.264 / AAC',
    ffmpegSteps,
    chapters,
  };
}
