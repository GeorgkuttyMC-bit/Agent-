import { AlertCircle, ArrowDown, Check, Circle, Loader2 } from 'lucide-react';
import type { AgentStageId, AgentStageState, AgentStatus } from '../types/pipeline';

interface WorkflowTopologyProps {
  stages?: Record<AgentStageId, AgentStageState>;
  activeStage?: AgentStageId;
  onSelectStage?: (stageId: AgentStageId) => void;
}

const DEFAULT_STAGES: Record<AgentStageId, AgentStageState> = {
  input: { id: 'input', label: 'User Input', subtitle: 'Topic / PDF / URL', status: 'idle' },
  orchestrator: {
    id: 'orchestrator',
    label: 'Gemini Master Orchestrator',
    subtitle: 'Brief & Parallel Dispatch',
    status: 'idle',
  },
  research: { id: 'research', label: 'Research Agent', subtitle: 'Fact DB', status: 'idle' },
  script: { id: 'script', label: 'Script Agent', subtitle: 'Storyboard', status: 'idle' },
  asset: { id: 'asset', label: 'Asset Agent', subtitle: 'Prompt Builder', status: 'idle' },
  voiceover: { id: 'voiceover', label: 'Voiceover Agent', subtitle: 'Gemini + TTS', status: 'idle' },
  video: {
    id: 'video',
    label: 'Video Agent',
    subtitle: 'Haiper · PixVerse · LTX · Pika · Hailuo · Kling',
    status: 'idle',
  },
  editing: { id: 'editing', label: 'Editing Agent', subtitle: 'FFmpeg', status: 'idle' },
  final: { id: 'final', label: 'Final MP4 Video', subtitle: 'Output Assembly', status: 'idle' },
};

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function StatusIndicator({ status }: { status: AgentStatus }) {
  if (status === 'running') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        Running
      </span>
    );
  }
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
        <Check className="w-3.5 h-3.5" />
        Done
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap shrink-0">
        <AlertCircle className="w-3.5 h-3.5" />
        Error
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
      <Circle className="w-3 h-3" />
      Ready
    </span>
  );
}

function StageNode({
  stage,
  selected,
  onClick,
  compact = false,
}: {
  stage: AgentStageState;
  selected: boolean;
  onClick?: () => void;
  compact?: boolean;
}) {
  const borderClass =
    stage.status === 'running'
      ? 'border-amber-500/60 bg-amber-500/5'
      : stage.status === 'completed'
        ? 'border-emerald-500/40 bg-[#151A24]'
        : stage.status === 'error'
          ? 'border-red-500/60 bg-red-500/5'
          : selected
            ? 'border-blue-500/60 bg-[#161B26]'
            : 'border-[#232836] bg-[#13161D] hover:border-[#32394D]';

  const durationText = formatDuration(stage.durationMs);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left rounded-lg border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        compact ? 'p-3' : 'px-4 py-3'
      } ${borderClass}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-100 truncate">{stage.label}</div>
          <div className="text-xs text-slate-400 mt-0.5 truncate">{stage.subtitle}</div>
        </div>
        <div className="flex flex-col items-end gap-0.5 shrink-0">
          <StatusIndicator status={stage.status} />
          {durationText && (
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">{durationText}</span>
          )}
        </div>
      </div>
      {stage.summary && (
        <p className="text-xs text-slate-400 mt-2 line-clamp-2 leading-relaxed">{stage.summary}</p>
      )}
      {stage.error && (
        <p className="text-xs text-red-400 mt-2 line-clamp-2 leading-relaxed">{stage.error}</p>
      )}
    </button>
  );
}

function VerticalConnector({ active }: { active?: boolean }) {
  return (
    <div className="flex justify-center py-1" aria-hidden="true">
      <div className="flex flex-col items-center">
        <div className={`w-px h-3 ${active ? 'bg-blue-500/70' : 'bg-[#2A3040]'}`} />
        <ArrowDown className={`w-3.5 h-3.5 -mt-1 ${active ? 'text-blue-400' : 'text-slate-600'}`} />
      </div>
    </div>
  );
}

export function WorkflowTopology({ stages, activeStage, onSelectStage }: WorkflowTopologyProps) {
  const s = stages || DEFAULT_STAGES;

  return (
    <div className="rounded-xl border border-[#222632] bg-[#101319] p-5">
      <div className="flex items-center justify-between gap-4 pb-4 mb-4 border-b border-[#1E222E]">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Pipeline Architecture</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Click any agent node to inspect its output or artifacts
          </p>
        </div>
        <span className="text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap shrink-0">
          9 Stages
        </span>
      </div>

      <div className="space-y-0.5">
        <StageNode
          stage={s.input}
          selected={activeStage === 'input'}
          onClick={() => onSelectStage?.('input')}
        />
        <VerticalConnector active={s.orchestrator.status !== 'idle'} />

        <StageNode
          stage={s.orchestrator}
          selected={activeStage === 'orchestrator'}
          onClick={() => onSelectStage?.('orchestrator')}
        />

        {/* Parallel Fan-out Connector */}
        <div className="py-1.5 px-6" aria-hidden="true">
          <div className="mx-auto w-px h-2.5 bg-[#2A3040]" />
          <div className="h-px bg-[#2A3040] w-full" />
          <div className="grid grid-cols-3">
            <div className="flex justify-center">
              <div className="w-px h-2.5 bg-[#2A3040]" />
            </div>
            <div className="flex justify-center">
              <div className="w-px h-2.5 bg-[#2A3040]" />
            </div>
            <div className="flex justify-center">
              <div className="w-px h-2.5 bg-[#2A3040]" />
            </div>
          </div>
        </div>

        {/* Parallel Agents Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <StageNode
            stage={s.research}
            selected={activeStage === 'research'}
            onClick={() => onSelectStage?.('research')}
            compact
          />
          <StageNode
            stage={s.script}
            selected={activeStage === 'script'}
            onClick={() => onSelectStage?.('script')}
            compact
          />
          <StageNode
            stage={s.asset}
            selected={activeStage === 'asset'}
            onClick={() => onSelectStage?.('asset')}
            compact
          />
        </div>

        {/* Merge Connector */}
        <div className="py-1.5 px-6" aria-hidden="true">
          <div className="grid grid-cols-3">
            <div className="flex justify-center">
              <div className="w-px h-2.5 bg-[#2A3040]" />
            </div>
            <div className="flex justify-center">
              <div className="w-px h-2.5 bg-[#2A3040]" />
            </div>
            <div className="flex justify-center">
              <div className="w-px h-2.5 bg-[#2A3040]" />
            </div>
          </div>
          <div className="h-px bg-[#2A3040] w-full" />
          <div className="flex flex-col items-center">
            <div className="w-px h-2.5 bg-[#2A3040]" />
            <ArrowDown className="w-3.5 h-3.5 -mt-1 text-slate-600" />
          </div>
        </div>

        <StageNode
          stage={s.voiceover}
          selected={activeStage === 'voiceover'}
          onClick={() => onSelectStage?.('voiceover')}
        />
        <VerticalConnector active={s.video.status !== 'idle'} />

        <StageNode
          stage={s.video}
          selected={activeStage === 'video'}
          onClick={() => onSelectStage?.('video')}
        />
        <VerticalConnector active={s.editing.status !== 'idle'} />

        <StageNode
          stage={s.editing}
          selected={activeStage === 'editing'}
          onClick={() => onSelectStage?.('editing')}
        />
        <VerticalConnector active={s.final.status !== 'idle'} />

        <StageNode
          stage={s.final}
          selected={activeStage === 'final'}
          onClick={() => onSelectStage?.('final')}
        />
      </div>
    </div>
  );
}
