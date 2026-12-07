import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GUIDED_EXPLAINER_CONTENT, type GuidedTourStep } from '../data/explainerContent';
import type { VideoLanguage, VoicePersona } from '../types/pipeline';

interface GuidedExplainerOverlayProps {
  isOpen: boolean;
  language: VideoLanguage;
  currentStepIdx: number;
  autoStartNonce: number;
  activeProjectTitle?: string;
  hasStoryboard?: boolean;
  hasFinalVideo?: boolean;
  onSelectStep: (stepIdx: number, step: GuidedTourStep) => void;
  onOpen: () => void;
  onClose: () => void;
}

interface CachedClip {
  audioUrl: string;
  durationSec: number;
}

const EXPLAINER_VOICES: { id: VoicePersona; label: string }[] = [
  { id: 'Charon', label: 'Charon' },
  { id: 'Fenrir', label: 'Fenrir' },
  { id: 'Kore', label: 'Kore' },
];

async function safeParseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const raw = await res.text();
  const trimmed = raw.trim();
  if (
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<')
  ) {
    throw new Error(
      `Guide service returned an unexpected page (HTTP ${res.status}). Please refresh once or restart the server.`
    );
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(trimmed.slice(0, 140) || `Request failed (HTTP ${res.status})`);
  }
}

function BotAvatarSvg({
  isSpeaking,
  isThinking,
  sizeClass = 'w-12 h-12',
}: {
  isSpeaking: boolean;
  isThinking: boolean;
  sizeClass?: string;
}) {
  return (
    <svg viewBox="0 0 48 48" className={`${sizeClass} shrink-0`} aria-hidden="true">
      {/* Antenna */}
      <line x1="24" y1="3" x2="24" y2="9" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
      <circle cx="24" cy="3.2" r="2.2" fill={isThinking ? '#38BDF8' : '#F59E0B'} />

      {/* Head Shell */}
      <rect
        x="6"
        y="9"
        width="36"
        height="27"
        rx="10"
        fill="#141A28"
        stroke={isSpeaking ? '#F59E0B' : '#334155'}
        strokeWidth="1.75"
      />

      {/* Side Ear Pods */}
      <rect x="2.5" y="17" width="3.5" height="10" rx="1.75" fill="#F59E0B" opacity="0.85" />
      <rect x="42" y="17" width="3.5" height="10" rx="1.75" fill="#F59E0B" opacity="0.85" />

      {/* Visor Screen */}
      <rect x="11" y="14.5" width="26" height="14" rx="5.5" fill="#090D15" stroke="#253047" strokeWidth="1" />

      {/* Animated Equalizer Bars when speaking vs Eyes when idle/thinking */}
      {isSpeaking ? (
        <g fill="#F59E0B">
          <rect x="15" y="18.5" width="2.8" height="6" rx="1.4" />
          <rect x="20" y="16.5" width="2.8" height="10" rx="1.4" />
          <rect x="25" y="17.5" width="2.8" height="8" rx="1.4" />
          <rect x="30" y="18.5" width="2.8" height="6" rx="1.4" />
        </g>
      ) : (
        <g>
          <circle cx="18.5" cy="21.5" r="2.5" fill={isThinking ? '#38BDF8' : '#F59E0B'} />
          <circle cx="29.5" cy="21.5" r="2.5" fill={isThinking ? '#38BDF8' : '#F59E0B'} />
        </g>
      )}

      {/* Compact Shoulders Base */}
      <path
        d="M14 39 C14 36.5 18 35.5 24 35.5 C30 35.5 34 36.5 34 39 L35 43 H13 Z"
        fill="#1B2335"
        stroke="#2E3A54"
        strokeWidth="1.25"
      />
    </svg>
  );
}

export function GuidedExplainerOverlay({
  isOpen,
  language,
  currentStepIdx,
  autoStartNonce,
  activeProjectTitle,
  hasStoryboard,
  hasFinalVideo,
  onSelectStep,
  onOpen,
  onClose,
}: GuidedExplainerOverlayProps) {
  const locale = GUIDED_EXPLAINER_CONTENT[language] || GUIDED_EXPLAINER_CONTENT.en;
  const steps = locale.steps;
  const safeIdx = Math.max(0, Math.min(steps.length - 1, currentStepIdx));
  const currentStep = steps[safeIdx];

  const [voiceName, setVoiceName] = useState<VoicePersona>('Charon');
  const [voiceAutoSpeak, setVoiceAutoSpeak] = useState(true);
  const [autoTour, setAutoTour] = useState(true);
  const [showAskInput, setShowAskInput] = useState(false);

  const [chatInput, setChatInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [lastBotAnswer, setLastBotAnswer] = useState<string | null>(null);
  const [botError, setBotError] = useState<string | null>(null);

  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const [audioCache, setAudioCache] = useState<Record<string, CachedClip>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cacheRef = useRef<Record<string, CachedClip>>({});
  const inFlightRef = useRef<Record<string, Promise<CachedClip>>>({});
  const playRequestIdRef = useRef(0);
  const autoTourRef = useRef(autoTour);
  const voiceAutoSpeakRef = useRef(voiceAutoSpeak);
  const lastSyncedStepIdxRef = useRef(safeIdx);
  const historyRef = useRef<Array<{ role: 'user' | 'bot'; text: string }>>([]);

  useEffect(() => {
    cacheRef.current = audioCache;
  }, [audioCache]);

  useEffect(() => {
    autoTourRef.current = autoTour;
  }, [autoTour]);

  useEffect(() => {
    voiceAutoSpeakRef.current = voiceAutoSpeak;
  }, [voiceAutoSpeak]);

  const stopAudio = useCallback(() => {
    playRequestIdRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speechSynthesis cancel failure
      }
    }
    setIsPlaying(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopAudio();
      setShowAskInput(false);
      setLastBotAnswer(null);
      setBotError(null);
    }
  }, [isOpen, stopAudio]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  const synthesizeVoice = useCallback(
    async (
      cacheKey: string,
      spokenText: string,
      lang: VideoLanguage,
      voice: VoicePersona
    ): Promise<CachedClip> => {
      if (cacheRef.current[cacheKey]) {
        return cacheRef.current[cacheKey];
      }
      if (cacheKey in inFlightRef.current) {
        return inFlightRef.current[cacheKey];
      }

      const promise = (async () => {
        const maxAttempts = 3;
        let lastError: Error | null = null;

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          try {
            const res = await fetch('/api/agents/explainer-audio', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                language: lang,
                narration: spokenText,
                voiceName: voice,
              }),
            });
            const data = await safeParseJsonResponse<{
              audioUrl?: string;
              durationSec?: number;
              error?: string;
            }>(res);

            if (res.ok && data.audioUrl) {
              let playableUrl = data.audioUrl;
              if (playableUrl.startsWith('data:')) {
                const commaIdx = playableUrl.indexOf(',');
                if (commaIdx > 0) {
                  const meta = playableUrl.slice(5, commaIdx);
                  const mime = meta.split(';')[0] || 'audio/wav';
                  const b64 = playableUrl.slice(commaIdx + 1);
                  const binary = atob(b64);
                  const bytes = new Uint8Array(binary.length);
                  for (let i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                  }
                  const blob = new Blob([bytes], { type: mime });
                  playableUrl = URL.createObjectURL(blob);
                }
              }
              const clip: CachedClip = {
                audioUrl: playableUrl,
                durationSec: data.durationSec || 12,
              };
              setAudioCache((prev) => ({ ...prev, [cacheKey]: clip }));
              return clip;
            }

            const errMsg = data.error || `Audio synthesis failed (HTTP ${res.status})`;
            lastError = new Error(errMsg);
            const isTransient =
              res.status === 429 ||
              res.status === 502 ||
              res.status === 503 ||
              res.status === 504 ||
              errMsg.includes('503') ||
              errMsg.includes('429') ||
              errMsg.toLowerCase().includes('high demand');
            if (!isTransient || attempt === maxAttempts - 1) {
              throw lastError;
            }
          } catch (err) {
            lastError = err instanceof Error ? err : new Error(String(err));
            const msgLower = lastError.message.toLowerCase();
            const isTransient =
              msgLower.includes('503') ||
              msgLower.includes('429') ||
              msgLower.includes('high demand') ||
              msgLower.includes('timed out') ||
              msgLower.includes('failed to fetch');
            if (!isTransient || attempt === maxAttempts - 1) {
              throw lastError;
            }
          }
          await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 700 : 1300));
        }

        throw lastError || new Error('Audio synthesis failed');
      })();

      inFlightRef.current[cacheKey] = promise;
      try {
        return await promise;
      } finally {
        delete inFlightRef.current[cacheKey];
      }
    },
    []
  );

  const speakWithBrowserFallback = useCallback(
    (
      spokenText: string,
      lang: VideoLanguage,
      requestId: number,
      stepIdxForAdvance?: number,
      onAutoAdvanceNext?: (nextIdx: number) => void
    ): boolean => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return false;
      }
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(spokenText);
        const langTag = lang === 'ml' ? 'ml-IN' : lang === 'de' ? 'de-DE' : 'en-US';
        utterance.lang = langTag;
        utterance.rate = 1.02;
        utterance.pitch = 0.94;
        const voices = window.speechSynthesis.getVoices();
        const matchedVoice =
          voices.find((v) => v.lang.toLowerCase().startsWith(lang)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('en'));
        if (matchedVoice) {
          utterance.voice = matchedVoice;
        }
        utterance.onstart = () => {
          if (requestId === playRequestIdRef.current) {
            setIsPlaying(true);
            setIsLoadingAudio(false);
          }
        };
        utterance.onend = () => {
          if (requestId !== playRequestIdRef.current) return;
          setIsPlaying(false);
          if (
            autoTourRef.current &&
            typeof stepIdxForAdvance === 'number' &&
            stepIdxForAdvance + 1 < steps.length &&
            onAutoAdvanceNext
          ) {
            const nextIdx = stepIdxForAdvance + 1;
            window.setTimeout(() => {
              if (autoTourRef.current) {
                onAutoAdvanceNext(nextIdx);
              }
            }, 60);
          }
        };
        utterance.onerror = () => {
          if (requestId === playRequestIdRef.current) {
            setIsPlaying(false);
            setIsLoadingAudio(false);
          }
        };
        setIsPlaying(true);
        setIsLoadingAudio(false);
        window.speechSynthesis.speak(utterance);
        return true;
      } catch {
        return false;
      }
    },
    [steps.length]
  );

  const prefetchAhead = useCallback(
    (baseIdx: number, lang: VideoLanguage, voice: VoicePersona) => {
      const localeSteps = (GUIDED_EXPLAINER_CONTENT[lang] || GUIDED_EXPLAINER_CONTENT.en).steps;
      for (const offset of [1, 2]) {
        const idx = baseIdx + offset;
        if (idx >= localeSteps.length) continue;
        const s = localeSteps[idx];
        const key = `${lang}:${voice}:step:${s.id}`;
        if (!cacheRef.current[key] && !(key in inFlightRef.current)) {
          const runPrefetch = () => {
            void synthesizeVoice(key, s.spokenScript, lang, voice).catch(() => undefined);
          };
          if (offset === 1) {
            runPrefetch();
          } else {
            window.setTimeout(runPrefetch, 350);
          }
        }
      }
    },
    [synthesizeVoice]
  );

  const playVoice = useCallback(
    async (params: {
      cacheKey: string;
      spokenText: string;
      lang: VideoLanguage;
      voice: VoicePersona;
      stepIdxForAdvance?: number;
      onAutoAdvanceNext?: (nextIdx: number) => void;
    }) => {
      stopAudio();
      const requestId = ++playRequestIdRef.current;
      setBotError(null);

      // Start prefetching upcoming sections immediately in parallel so handoffs have near-zero lag
      if (typeof params.stepIdxForAdvance === 'number') {
        prefetchAhead(params.stepIdxForAdvance, params.lang, params.voice);
      }

      const cached = cacheRef.current[params.cacheKey];
      setIsLoadingAudio(!cached);

      try {
        const clip =
          cached ||
          (await synthesizeVoice(params.cacheKey, params.spokenText, params.lang, params.voice));
        if (requestId !== playRequestIdRef.current) return;

        const audio = new Audio(clip.audioUrl);
        audio.preload = 'auto';
        audioRef.current = audio;

        audio.onended = () => {
          setIsPlaying(false);
          if (
            autoTourRef.current &&
            typeof params.stepIdxForAdvance === 'number' &&
            params.stepIdxForAdvance + 1 < steps.length &&
            params.onAutoAdvanceNext
          ) {
            const nextIdx = params.stepIdxForAdvance + 1;
            window.setTimeout(() => {
              if (autoTourRef.current) {
                params.onAutoAdvanceNext?.(nextIdx);
              }
            }, 60);
          }
        };
        audio.onerror = () => {
          setIsPlaying(false);
          const spoke = speakWithBrowserFallback(
            params.spokenText,
            params.lang,
            requestId,
            params.stepIdxForAdvance,
            params.onAutoAdvanceNext
          );
          if (!spoke) {
            setBotError('Unable to play generated voice in this browser.');
          }
        };

        await audio.play();
        if (requestId === playRequestIdRef.current) {
          setIsPlaying(true);
        }
      } catch (err) {
        if (requestId === playRequestIdRef.current) {
          const msg = err instanceof Error ? err.message : 'Unable to generate voice.';
          if (msg.toLowerCase().includes('play()') || msg.toLowerCase().includes('notallowed')) {
            setIsPlaying(false);
          } else {
            // Seamless fallback to device neural speech synthesis so 503/429 demand spikes never break the tour
            const spoke = speakWithBrowserFallback(
              params.spokenText,
              params.lang,
              requestId,
              params.stepIdxForAdvance,
              params.onAutoAdvanceNext
            );
            if (!spoke) {
              setBotError(msg);
            }
          }
        }
      } finally {
        if (requestId === playRequestIdRef.current) {
          setIsLoadingAudio(false);
        }
      }
    },
    [prefetchAhead, speakWithBrowserFallback, steps.length, stopAudio, synthesizeVoice]
  );

  const goToAndSpeakStep = useCallback(
    (
      stepIdx: number,
      options?: { keepAutoTour?: boolean; langOverride?: VideoLanguage; voiceOverride?: VoicePersona }
    ) => {
      const targetLang = options?.langOverride || language;
      const targetVoice = options?.voiceOverride || voiceName;
      const targetLocale = GUIDED_EXPLAINER_CONTENT[targetLang] || GUIDED_EXPLAINER_CONTENT.en;
      const clamped = Math.max(0, Math.min(targetLocale.steps.length - 1, stepIdx));
      const step = targetLocale.steps[clamped];
      if (!step) return;

      if (options?.keepAutoTour === false) {
        setAutoTour(false);
        autoTourRef.current = false;
      }
      setLastBotAnswer(null);
      setBotError(null);
      lastSyncedStepIdxRef.current = clamped;
      onSelectStep(clamped, step);

      if (voiceAutoSpeakRef.current) {
        const cacheKey = `${targetLang}:${targetVoice}:step:${step.id}`;
        void playVoice({
          cacheKey,
          spokenText: step.spokenScript,
          lang: targetLang,
          voice: targetVoice,
          stepIdxForAdvance: clamped,
          onAutoAdvanceNext: (nextIdx) =>
            goToAndSpeakStep(nextIdx, {
              keepAutoTour: true,
              langOverride: targetLang,
              voiceOverride: targetVoice,
            }),
        });
      }
    },
    [language, onSelectStep, playVoice, voiceName]
  );

  // Launch guided tour when user activates Explainer
  useEffect(() => {
    if (!isOpen || autoStartNonce === 0) return;
    setAutoTour(true);
    autoTourRef.current = true;
    goToAndSpeakStep(0, { keepAutoTour: true });
  }, [autoStartNonce, isOpen]);

  // Re-speak active section when top Language dropdown or Voice changes
  const prevLangVoiceRef = useRef(`${language}:${voiceName}`);
  useEffect(() => {
    const nextPair = `${language}:${voiceName}`;
    if (prevLangVoiceRef.current === nextPair) return;
    prevLangVoiceRef.current = nextPair;
    if (!isOpen) return;
    goToAndSpeakStep(safeIdx, {
      keepAutoTour: autoTourRef.current,
      langOverride: language,
      voiceOverride: voiceName,
    });
  }, [goToAndSpeakStep, isOpen, language, safeIdx, voiceName]);

  // Sync if user clicks Prev / Next in the top spotlight bar outside the bot
  useEffect(() => {
    if (!isOpen) return;
    if (safeIdx !== lastSyncedStepIdxRef.current) {
      lastSyncedStepIdxRef.current = safeIdx;
      goToAndSpeakStep(safeIdx, { keepAutoTour: false });
    }
  }, [goToAndSpeakStep, isOpen, safeIdx]);

  const handleAskBot = async (rawPrompt: string) => {
    const cleanText = rawPrompt.trim();
    if (!cleanText || isThinking) return;

    setAutoTour(false);
    autoTourRef.current = false;
    setBotError(null);
    setChatInput('');
    stopAudio();
    setIsThinking(true);

    try {
      const res = await fetch('/api/agents/explainer-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language,
          message: cleanText,
          currentStepId: currentStep.id,
          history: historyRef.current.slice(-6),
          activeProjectTitle,
          hasStoryboard,
          hasFinalVideo,
        }),
      });
      const data = await safeParseJsonResponse<{
        reply?: string;
        targetStepId?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.reply) {
        throw new Error(data.error || `Guide Bot error (HTTP ${res.status})`);
      }

      const targetIdx = steps.findIndex((s) => s.id === data.targetStepId);
      const resolvedIdx = targetIdx >= 0 ? targetIdx : safeIdx;
      const targetStep = steps[resolvedIdx];
      lastSyncedStepIdxRef.current = resolvedIdx;
      onSelectStep(resolvedIdx, targetStep);

      historyRef.current = [
        ...historyRef.current.slice(-4),
        { role: 'user', text: cleanText },
        { role: 'bot', text: data.reply },
      ];
      setLastBotAnswer(data.reply);

      if (voiceAutoSpeakRef.current) {
        const cacheKey = `${language}:${voiceName}:chat:${Date.now()}`;
        void playVoice({
          cacheKey,
          spokenText: data.reply,
          lang: language,
          voice: voiceName,
        });
      }
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'Unable to reach Guide Bot.');
    } finally {
      setIsThinking(false);
    }
  };

  // Closed state: compact floating Bot button only
  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={locale.botName}
        title={locale.botName}
        className="fixed bottom-4 right-4 z-30 p-2 rounded-2xl border border-amber-500/50 bg-[#10141E]/95 backdrop-blur-md shadow-xl hover:border-amber-400 hover:scale-105 transition-transform inline-flex items-center gap-2"
      >
        <BotAvatarSvg isSpeaking={false} isThinking={false} sizeClass="w-10 h-10" />
        <span
          className="hidden sm:inline pr-1.5 text-xs font-bold text-slate-100 whitespace-nowrap"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {locale.botName}
        </span>
      </button>
    );
  }

  const handleTogglePlayPause = () => {
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
      return;
    }
    if (!isPlaying && audioRef.current && !audioRef.current.error) {
      void audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          goToAndSpeakStep(safeIdx, { keepAutoTour: autoTour });
        });
      return;
    }
    goToAndSpeakStep(safeIdx, { keepAutoTour: autoTour });
  };

  return (
    <aside
      aria-label={locale.botName}
      className="fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-40 w-auto max-w-[calc(100vw-24px)] sm:max-w-[340px] flex flex-col items-end gap-2"
    >
      {/* Compact dismissible 1-2 line error or direct Q&A reply caption ONLY when needed */}
      {botError && (
        <div
          role="alert"
          className="w-full rounded-xl border border-red-500/45 bg-[#191116]/95 backdrop-blur-md px-3 py-2 text-xs text-red-200 flex items-start justify-between gap-2 shadow-xl"
        >
          <span className="leading-snug">{botError}</span>
          <button
            type="button"
            onClick={() => setBotError(null)}
            aria-label="Dismiss error"
            className="text-red-300 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {lastBotAnswer && !botError && (
        <div className="w-full rounded-xl border border-amber-500/40 bg-[#121723]/95 backdrop-blur-md px-3 py-2 text-xs text-slate-200 flex items-start justify-between gap-2 shadow-xl">
          <p className="leading-relaxed line-clamp-3">{lastBotAnswer}</p>
          <button
            type="button"
            onClick={() => setLastBotAnswer(null)}
            aria-label="Dismiss reply"
            className="text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Bot-Only Pod */}
      <div className="rounded-2xl border border-[#2B354C] bg-[#0F131C]/95 backdrop-blur-md shadow-2xl p-2.5 sm:p-3 space-y-2">
        <div className="flex items-center gap-2.5">
          {/* Interactive Bot Avatar */}
          <button
            type="button"
            onClick={handleTogglePlayPause}
            title={isPlaying ? locale.pauseLabel : locale.playLabel}
            className="rounded-xl p-0.5 hover:bg-[#192031] transition-colors shrink-0"
          >
            <BotAvatarSvg
              isSpeaking={isPlaying}
              isThinking={isThinking || isLoadingAudio}
              sizeClass="w-12 h-12"
            />
          </button>

          {/* Compact Bot Info + Controls */}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 text-xs truncate">
                <span
                  className="font-bold tabular-nums text-amber-400 mr-1"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {currentStep.indexLabel}/0{steps.length}
                </span>
                <span className="font-semibold text-slate-100">{currentStep.shortTitle}</span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <select
                  aria-label="Voice"
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value as VoicePersona)}
                  className="h-6 rounded border border-[#252E42] bg-[#161C29] px-1 text-[10px] text-slate-300 focus:outline-none focus:border-amber-500"
                >
                  {EXPLAINER_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    stopAudio();
                    onClose();
                  }}
                  aria-label={locale.closeLabel}
                  className="h-6 w-6 inline-flex items-center justify-center rounded border border-[#252E42] bg-[#161C29] text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safeIdx === 0 || isThinking}
                onClick={() => goToAndSpeakStep(safeIdx - 1, { keepAutoTour: false })}
                aria-label={locale.prevLabel}
                className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-[#252E42] bg-[#161C29] text-slate-300 hover:text-white disabled:opacity-40 shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={isLoadingAudio || isThinking}
                onClick={handleTogglePlayPause}
                aria-label={isPlaying ? locale.pauseLabel : locale.playLabel}
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-amber-500 hover:bg-amber-400 text-[11px] font-bold text-slate-950 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isLoadingAudio || isThinking ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{isPlaying ? locale.pauseLabel : locale.playLabel}</span>
              </button>

              <button
                type="button"
                disabled={safeIdx >= steps.length - 1 || isThinking}
                onClick={() => goToAndSpeakStep(safeIdx + 1, { keepAutoTour: false })}
                aria-label={locale.nextLabel}
                className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-[#252E42] bg-[#161C29] text-slate-300 hover:text-white disabled:opacity-40 shrink-0"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !voiceAutoSpeak;
                  setVoiceAutoSpeak(next);
                  voiceAutoSpeakRef.current = next;
                  if (!next) stopAudio();
                }}
                aria-label={locale.autoSpeakLabel}
                title={locale.autoSpeakLabel}
                className={`h-7 w-7 inline-flex items-center justify-center rounded-md border shrink-0 ${
                  voiceAutoSpeak
                    ? 'border-amber-500/45 bg-amber-500/10 text-amber-300'
                    : 'border-[#252E42] bg-[#161C29] text-slate-500'
                }`}
              >
                {voiceAutoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => setShowAskInput((s) => !s)}
                aria-label="Ask Guide Bot"
                title="Ask Guide Bot"
                className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${
                  showAskInput
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-[#252E42] bg-[#161C29] text-slate-300 hover:text-white'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                <span>Ask</span>
              </button>
            </div>
          </div>
        </div>

        {/* Slim Single-Line Interactive Ask Input (only visible when user taps Ask) */}
        {showAskInput && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskBot(chatInput);
            }}
            className="flex items-center gap-1.5 pt-1 border-t border-[#1E2535]"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={locale.inputPlaceholder}
              disabled={isThinking}
              className="flex-1 min-w-0 h-8 rounded-lg border border-[#262F42] bg-[#0A0E16] px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              disabled={isThinking || !chatInput.trim()}
              aria-label={locale.sendLabel}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 shrink-0"
            >
              {isThinking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            </button>
          </form>
        )}
      </div>
    </aside>
  );
}
