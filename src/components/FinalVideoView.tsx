import { Download, FileJson, Loader2, Play } from 'lucide-react';
import { useRef } from 'react';
import { VIDEO_LANGUAGES, type PipelineRun } from '../types/pipeline';

interface FinalVideoViewProps {
  run: PipelineRun;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function FinalVideoView({ run }: FinalVideoViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finalVideo = run.finalVideo;

  const jumpToChapter = (startSec: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = startSec;
    void el.play().catch(() => {});
  };

  if (!finalVideo) {
    return (
      <div className="rounded-xl border border-[#222632] bg-[#13161D] p-12 text-center space-y-3">
        {run.status === 'running' ? (
          <>
            <Loader2 className="w-7 h-7 text-blue-400 animate-spin mx-auto" />
            <h2 className="text-lg font-semibold text-slate-100">Assembling Final MP4 Video</h2>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              The Editing Agent is synchronizing voiceover tracks, normalizing scene resolutions, and encoding the final MP4 with FFmpeg.
            </p>
          </>
        ) : run.status === 'error' ? (
          <>
            <h2 className="text-lg font-semibold text-red-400">Pipeline Stopped Before Final Assembly</h2>
            <p className="text-sm text-slate-300 max-w-lg mx-auto">{run.error}</p>
          </>
        ) : (
          <p className="text-sm text-slate-400">No final video has been rendered for this run yet.</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Primary Video Player Card */}
      <section className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E222E] pb-4">
          <div>
            <div className="text-xs font-medium text-emerald-400">
              Final Video Ready · {VIDEO_LANGUAGES[run.input.language || 'en'].nativeLabel}
            </div>
            <h2 className="text-xl font-semibold text-slate-100 mt-0.5 text-balance">
              {run.masterPlan?.projectTitle || run.input.topic || 'Studio Production'}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (run.runId.startsWith('local_')) {
                  const blob = new Blob(
                    [
                      JSON.stringify(
                        {
                          runId: run.runId,
                          createdAt: run.createdAt,
                          input: run.input,
                          masterPlan: run.masterPlan,
                          factDb: run.factDb,
                          groundingSources: run.groundingSources,
                          storyboard: run.storyboard,
                          promptBuilderPack: run.assets,
                          finalVideo: run.finalVideo,
                        },
                        null,
                        2
                      ),
                    ],
                    { type: 'application/json' }
                  );
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${run.runId}-production-bundle.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                } else {
                  window.location.assign(`/api/runs/${encodeURIComponent(run.runId)}/export`);
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2A3040] bg-[#181C26] hover:border-slate-500 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <FileJson className="w-4 h-4" />
              <span>Export Bundle (JSON)</span>
            </button>
            <a
              href={
                finalVideo.videoUrl.startsWith('blob:') || finalVideo.videoUrl.startsWith('data:')
                  ? finalVideo.videoUrl
                  : `${finalVideo.videoUrl}?download=1`
              }
              download={finalVideo.videoFile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>Download Final Video</span>
            </a>
          </div>
        </div>

        {/* Dominant HTML5 MP4 Player */}
        <div className="overflow-hidden rounded-xl border border-[#252B3B] bg-black flex justify-center">
          <video
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            poster={finalVideo.posterUrl}
            src={finalVideo.videoUrl}
            className="w-full max-h-[540px] object-contain"
          />
        </div>

        {/* Technical Specs Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1 border-t border-[#1E222E]">
          <div>
            <div className="text-xs text-slate-400">Total Duration</div>
            <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5 tabular-nums">
              {finalVideo.durationSec.toFixed(2)}s
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Resolution</div>
            <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5 tabular-nums">
              {finalVideo.width} × {finalVideo.height}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Container & Codec</div>
            <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5">
              MP4 ({finalVideo.codec})
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">File Size</div>
            <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5 tabular-nums">
              {(finalVideo.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
            </div>
          </div>
        </div>
      </section>

      {/* Scene Chapters Timeline */}
      <section className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">Scene Chapters</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {finalVideo.posterDurationSec ? (
            <button
              type="button"
              onClick={() => jumpToChapter(0)}
              className="text-left rounded-lg border border-amber-500/35 bg-[#12141D] hover:border-amber-400/70 p-3 transition-colors group"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono text-amber-400 tabular-nums">
                <span>
                  {formatTime(0)} – {formatTime(finalVideo.posterDurationSec)}
                </span>
                <Play className="w-3 h-3 text-amber-400 group-hover:text-amber-300 transition-colors" />
              </div>
              <div className="text-xs font-semibold text-slate-200 mt-1.5 line-clamp-2">
                Intro · Cinematic Title Poster
              </div>
            </button>
          ) : null}
          {finalVideo.chapters.map((ch) => (
            <button
              key={ch.sceneNumber}
              type="button"
              onClick={() => jumpToChapter(ch.startSec)}
              className="text-left rounded-lg border border-[#242937] bg-[#0D1016] hover:border-blue-500/60 p-3 transition-colors group"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-400 tabular-nums">
                <span>
                  {formatTime(ch.startSec)} – {formatTime(ch.endSec)}
                </span>
                <Play className="w-3 h-3 text-slate-500 group-hover:text-blue-400 transition-colors" />
              </div>
              <div className="text-xs font-semibold text-slate-200 mt-1.5 line-clamp-2">
                {ch.sceneNumber}. {ch.title}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Editing Agent FFmpeg Log */}
      <section className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">Editing Agent · FFmpeg Execution Summary</h3>
        <ul className="space-y-2 border-t border-[#1E222E] pt-3">
          {finalVideo.ffmpegSteps.map((step, i) => (
            <li key={i} className="text-xs font-mono text-slate-300 leading-relaxed flex gap-3">
              <span className="text-slate-500 tabular-nums shrink-0">{String(i + 1).padStart(2, '0')}.</span>
              <span>{step}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
