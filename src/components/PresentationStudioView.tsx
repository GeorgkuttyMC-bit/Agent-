import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Presentation,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  exportPresentationToPptx,
  PRESENTATION_THEMES,
  type PresentationThemeTokens,
} from '../lib/pptxExporter';
import {
  VIDEO_LANGUAGES,
  type PipelineRun,
  type PresentationAspectRatio,
  type PresentationDeck,
  type PresentationSlide,
  type PresentationThemeId,
  type SlideElementAnimKind,
  type SlideTransitionKind,
  type VideoLanguage,
} from '../types/pipeline';

interface PresentationStudioViewProps {
  activeRun: PipelineRun | null;
  siteLanguage?: VideoLanguage;
  deck: PresentationDeck | null;
  isGenerating: boolean;
  errorMessage: string | null;
  onGenerateDeck: (params: {
    sourceMode: 'from-run' | 'standalone';
    topic: string;
    themeId: PresentationThemeId;
    aspectRatio: PresentationAspectRatio;
    slideCount: number;
    language: VideoLanguage;
  }) => Promise<void>;
  onChangeTheme: (themeId: PresentationThemeId) => void;
  onChangeOrientation: (aspectRatio: PresentationAspectRatio) => void;
}

const ORIENTATION_OPTIONS: {
  id: PresentationAspectRatio;
  label: string;
  sublabel: string;
}[] = [
  { id: '16:9', label: '16:9', sublabel: 'Widescreen' },
  { id: '9:16', label: '9:16', sublabel: 'Portrait' },
  { id: '4:3', label: '4:3', sublabel: 'Classic' },
];

const SLIDE_EASE = [0.22, 1, 0.36, 1] as const;

function getTransitionVariants(transition: SlideTransitionKind) {
  switch (transition) {
    case 'kinetic-push':
      return {
        initial: { opacity: 0, x: 56 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -56 },
      };
    case 'curtain-wipe':
      return {
        initial: { opacity: 0, clipPath: 'inset(0 100% 0 0)' },
        animate: { opacity: 1, clipPath: 'inset(0 0% 0 0)' },
        exit: { opacity: 0, clipPath: 'inset(0 0 0 100%)' },
      };
    case 'zoom-reveal':
      return {
        initial: { opacity: 0, scale: 0.94 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 1.04 },
      };
    case 'split-unveil':
      return {
        initial: { opacity: 0, clipPath: 'inset(50% 0 50% 0)' },
        animate: { opacity: 1, clipPath: 'inset(0% 0 0% 0)' },
        exit: { opacity: 0, clipPath: 'inset(50% 0 50% 0)' },
      };
    case 'morph-fade':
    default:
      return {
        initial: { opacity: 0, y: 12 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -10 },
      };
  }
}

function getElementAnimationProps(anim: SlideElementAnimKind, index: number) {
  const delay = 0.08 + index * 0.09;
  switch (anim) {
    case 'slide-cascade':
      return {
        initial: { opacity: 0, x: -22 },
        animate: { opacity: 1, x: 0 },
        transition: { duration: 0.45, delay, ease: SLIDE_EASE },
      };
    case 'scale-pop':
      return {
        initial: { opacity: 0, scale: 0.9 },
        animate: { opacity: 1, scale: 1 },
        transition: { duration: 0.42, delay, ease: SLIDE_EASE },
      };
    case 'parallax-drift':
      return {
        initial: { opacity: 0, y: 26, scale: 0.98 },
        animate: { opacity: 1, y: 0, scale: 1 },
        transition: { duration: 0.52, delay, ease: SLIDE_EASE },
      };
    case 'stagger-rise':
    default:
      return {
        initial: { opacity: 0, y: 16 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.44, delay, ease: SLIDE_EASE },
      };
  }
}

function SlideStageCanvas({
  slide,
  deckTitle,
  totalSlides,
  tokens,
  aspectRatio,
  replayNonce,
}: {
  slide: PresentationSlide;
  deckTitle: string;
  totalSlides: number;
  tokens: PresentationThemeTokens;
  aspectRatio: PresentationAspectRatio;
  replayNonce: number;
}) {
  const bg = `#${tokens.bgHex}`;
  const surface = `#${tokens.surfaceHex}`;
  const accent = `#${tokens.accentHex}`;
  const titleColor = `#${tokens.titleHex}`;
  const bodyColor = `#${tokens.bodyHex}`;
  const mutedColor = `#${tokens.mutedHex}`;
  const borderColor = `#${tokens.borderHex}`;
  const visualSrc = slide.stockImageUrl || slide.aiArtworkUrl;

  const anim = slide.elementAnimation;
  const isPortrait = aspectRatio === '9:16';
  const isClassic43 = aspectRatio === '4:3';

  return (
    <div
      key={`${slide.slideNumber}-${replayNonce}-${aspectRatio}`}
      className={`relative w-full h-full flex flex-col justify-between overflow-hidden select-none ${
        isPortrait ? 'p-5 sm:p-6' : isClassic43 ? 'p-6 md:p-8' : 'p-7 md:p-10'
      }`}
      style={{ backgroundColor: bg, color: titleColor }}
    >
      {/* Ambient background artwork wash */}
      {slide.aiArtworkUrl && (
        <motion.img
          src={slide.aiArtworkUrl}
          alt=""
          aria-hidden="true"
          initial={{ opacity: 0, scale: 1.05 }}
          animate={{ opacity: tokens.isLight ? 0.12 : 0.22, scale: 1 }}
          transition={{ duration: 0.9, ease: SLIDE_EASE }}
          className="pointer-events-none absolute inset-0 w-full h-full object-cover"
        />
      )}

      {/* Subtle directional gradient scrim ensuring WCAG legibility */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: tokens.isLight
            ? `linear-gradient(125deg, ${bg}f2 0%, ${bg}d9 58%, ${bg}b8 100%)`
            : `linear-gradient(125deg, ${bg}f5 0%, ${bg}e0 55%, ${bg}b8 100%)`,
        }}
      />

      {/* Top Kicker Row */}
      <motion.div
        {...getElementAnimationProps(anim, 0)}
        className="relative z-10 flex items-center justify-between gap-3 shrink-0"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-block w-6 sm:w-8 h-[3px] shrink-0" style={{ backgroundColor: accent }} />
          <span
            className="text-[10px] sm:text-[11px] font-bold tracking-[0.18em] uppercase truncate"
            style={{ color: accent, fontFamily: 'var(--font-mono)' }}
          >
            {slide.kicker}
          </span>
        </div>
        <span
          className="text-[10px] font-medium uppercase tracking-widest shrink-0"
          style={{ color: mutedColor, fontFamily: 'var(--font-mono)' }}
        >
          {slide.layout.replace('-', ' ')}
        </span>
      </motion.div>

      {/* Main Layout Body */}
      <div className={`relative z-10 flex-1 flex items-center min-h-0 ${isPortrait ? 'py-3' : 'py-4'}`}>
        {slide.layout === 'cover-hero' &&
          (isPortrait ? (
            <div className="flex flex-col justify-between gap-3.5 w-full h-full">
              <div className="space-y-2.5">
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className="text-xl sm:text-2xl font-bold leading-[1.12] tracking-tight"
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-xs sm:text-sm leading-relaxed line-clamp-3"
                  style={{ color: bodyColor }}
                >
                  {slide.subtitle}
                </motion.p>
              </div>
              {visualSrc && (
                <motion.div
                  {...getElementAnimationProps(anim, 2)}
                  className="w-full flex-1 min-h-[150px] max-h-[260px] rounded-xl overflow-hidden border shadow-xl"
                  style={{ borderColor: accent }}
                >
                  <img src={visualSrc} alt={slide.title} className="w-full h-full object-cover" />
                </motion.div>
              )}
              <motion.div
                {...getElementAnimationProps(anim, 3)}
                className="rounded-lg border px-3.5 py-2.5 text-xs font-medium shrink-0"
                style={{ backgroundColor: surface, borderColor, color: accent }}
              >
                {slide.takeaway}
              </motion.div>
            </div>
          ) : (
            <div className="grid grid-cols-12 gap-6 lg:gap-8 items-center w-full h-full">
              <div className={`${visualSrc ? 'col-span-7' : 'col-span-12'} space-y-4`}>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className={`${
                    isClassic43 ? 'text-2xl sm:text-3xl' : 'text-2xl sm:text-3xl lg:text-4xl xl:text-[42px]'
                  } font-bold leading-[1.08] tracking-tight`}
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-xs sm:text-sm lg:text-base leading-relaxed max-w-2xl"
                  style={{ color: bodyColor }}
                >
                  {slide.subtitle}
                </motion.p>
                <motion.div
                  {...getElementAnimationProps(anim, 3)}
                  className="rounded-lg border px-4 py-3 text-xs sm:text-sm font-medium"
                  style={{ backgroundColor: surface, borderColor, color: accent }}
                >
                  {slide.takeaway}
                </motion.div>
              </div>
              {visualSrc && (
                <motion.div
                  {...getElementAnimationProps(anim, 2)}
                  className="col-span-5 h-full max-h-[380px] rounded-xl overflow-hidden border shadow-2xl"
                  style={{ borderColor: accent }}
                >
                  <img
                    src={visualSrc}
                    alt={slide.title}
                    className="w-full h-full object-cover"
                  />
                </motion.div>
              )}
            </div>
          ))}

        {slide.layout === 'split-visual' &&
          (isPortrait ? (
            <div className="flex flex-col justify-between gap-3 w-full h-full">
              <div className="space-y-1.5">
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className="text-lg sm:text-xl font-bold leading-tight tracking-tight"
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                {slide.subtitle && (
                  <motion.p
                    {...getElementAnimationProps(anim, 2)}
                    className="text-[11px] sm:text-xs leading-snug line-clamp-2"
                    style={{ color: mutedColor }}
                  >
                    {slide.subtitle}
                  </motion.p>
                )}
              </div>
              <ul className="space-y-1.5">
                {slide.bullets.slice(0, 3).map((b, bIdx) => (
                  <motion.li
                    key={bIdx}
                    {...getElementAnimationProps(anim, 2 + bIdx)}
                    className="flex items-start gap-2.5 text-[11px] sm:text-xs leading-snug"
                    style={{ color: bodyColor }}
                  >
                    <span
                      className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: accent }}
                    />
                    <span>{b}</span>
                  </motion.li>
                ))}
              </ul>
              {visualSrc && (
                <motion.div
                  {...getElementAnimationProps(anim, 3)}
                  className="w-full flex-1 min-h-[120px] max-h-[210px] rounded-xl overflow-hidden border"
                  style={{ borderColor }}
                >
                  <img src={visualSrc} alt={slide.title} className="w-full h-full object-cover" />
                </motion.div>
              )}
              <motion.div
                {...getElementAnimationProps(anim, 6)}
                className="rounded-lg border px-3 py-2 text-[11px] font-semibold shrink-0"
                style={{ backgroundColor: surface, borderColor, color: accent }}
              >
                {slide.takeaway}
              </motion.div>
            </div>
          ) : (
            <div className="grid grid-cols-12 gap-6 lg:gap-8 items-center w-full h-full">
              <div className={`${visualSrc ? 'col-span-7' : 'col-span-12'} space-y-3.5`}>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className={`${
                    isClassic43 ? 'text-xl lg:text-2xl' : 'text-2xl lg:text-3xl'
                  } font-bold leading-tight tracking-tight`}
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                {slide.subtitle && (
                  <motion.p
                    {...getElementAnimationProps(anim, 2)}
                    className="text-xs sm:text-sm leading-relaxed"
                    style={{ color: mutedColor }}
                  >
                    {slide.subtitle}
                  </motion.p>
                )}
                <ul className="space-y-2 pt-0.5">
                  {slide.bullets.slice(0, 4).map((b, bIdx) => (
                    <motion.li
                      key={bIdx}
                      {...getElementAnimationProps(anim, 2 + bIdx)}
                      className="flex items-start gap-3 text-xs sm:text-sm leading-relaxed"
                      style={{ color: bodyColor }}
                    >
                      <span
                        className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: accent }}
                      />
                      <span>{b}</span>
                    </motion.li>
                  ))}
                </ul>
                <motion.div
                  {...getElementAnimationProps(anim, 6)}
                  className="rounded-lg border px-3.5 py-2.5 text-xs font-semibold"
                  style={{ backgroundColor: surface, borderColor, color: accent }}
                >
                  {slide.takeaway}
                </motion.div>
              </div>
              {visualSrc && (
                <motion.div
                  {...getElementAnimationProps(anim, 3)}
                  className="col-span-5 h-full max-h-[380px] rounded-xl overflow-hidden border"
                  style={{ borderColor }}
                >
                  <img
                    src={visualSrc}
                    alt={slide.title}
                    className="w-full h-full object-cover"
                  />
                </motion.div>
              )}
            </div>
          ))}

        {slide.layout === 'metric-spotlight' &&
          (isPortrait ? (
            <div className="w-full h-full flex flex-col justify-between gap-3">
              <motion.h2
                {...getElementAnimationProps(anim, 1)}
                className="text-lg sm:text-xl font-bold tracking-tight"
                style={{ fontFamily: 'var(--font-display)', color: titleColor }}
              >
                {slide.title}
              </motion.h2>
              <motion.div
                {...getElementAnimationProps(anim, 2)}
                className="rounded-xl border p-4 flex flex-col justify-between"
                style={{ backgroundColor: surface, borderColor: accent }}
              >
                <div className="space-y-1">
                  <div
                    className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums"
                    style={{ fontFamily: 'var(--font-display)', color: accent }}
                  >
                    {slide.keyMetricValue || '100%'}
                  </div>
                  <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: titleColor }}>
                    {slide.keyMetricLabel || slide.subtitle}
                  </div>
                </div>
                {slide.secondaryMetricValue && (
                  <div
                    className="pt-2.5 mt-2.5 border-t flex items-baseline justify-between gap-2 text-[11px]"
                    style={{ borderColor, color: mutedColor, fontFamily: 'var(--font-mono)' }}
                  >
                    <span>{slide.secondaryMetricLabel || 'Reference'}</span>
                    <span className="font-bold tabular-nums" style={{ color: titleColor }}>
                      {slide.secondaryMetricValue}
                    </span>
                  </div>
                )}
              </motion.div>
              <div className="flex flex-col space-y-2 flex-1 justify-center">
                {slide.bullets.slice(0, 3).map((b, bIdx) => (
                  <motion.div
                    key={bIdx}
                    {...getElementAnimationProps(anim, 3 + bIdx)}
                    className="rounded-lg border px-3 py-2 text-[11px] sm:text-xs"
                    style={{ backgroundColor: surface, borderColor, color: bodyColor }}
                  >
                    {b}
                  </motion.div>
                ))}
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 6)}
                className="text-[11px] font-medium shrink-0"
                style={{ color: accent }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ) : (
            <div className="w-full space-y-4">
              <motion.h2
                {...getElementAnimationProps(anim, 1)}
                className={`${isClassic43 ? 'text-xl lg:text-2xl' : 'text-2xl lg:text-3xl'} font-bold tracking-tight`}
                style={{ fontFamily: 'var(--font-display)', color: titleColor }}
              >
                {slide.title}
              </motion.h2>
              <div className="grid grid-cols-12 gap-5 items-stretch">
                <motion.div
                  {...getElementAnimationProps(anim, 2)}
                  className="col-span-6 rounded-xl border p-5 flex flex-col justify-between"
                  style={{ backgroundColor: surface, borderColor: accent }}
                >
                  <div className="space-y-2">
                    <div
                      className="text-3xl sm:text-5xl font-bold tracking-tight tabular-nums"
                      style={{ fontFamily: 'var(--font-display)', color: accent }}
                    >
                      {slide.keyMetricValue || '100%'}
                    </div>
                    <div className="text-xs sm:text-sm font-semibold uppercase tracking-wide" style={{ color: titleColor }}>
                      {slide.keyMetricLabel || slide.subtitle}
                    </div>
                  </div>
                  {slide.secondaryMetricValue && (
                    <div
                      className="pt-4 mt-4 border-t flex items-baseline justify-between gap-2 text-xs"
                      style={{ borderColor, color: mutedColor, fontFamily: 'var(--font-mono)' }}
                    >
                      <span>{slide.secondaryMetricLabel || 'Reference Metric'}</span>
                      <span className="font-bold tabular-nums" style={{ color: titleColor }}>
                        {slide.secondaryMetricValue}
                      </span>
                    </div>
                  )}
                </motion.div>
                <div className="col-span-6 flex flex-col justify-center space-y-2.5">
                  {slide.bullets.slice(0, 4).map((b, bIdx) => (
                    <motion.div
                      key={bIdx}
                      {...getElementAnimationProps(anim, 3 + bIdx)}
                      className="rounded-lg border px-3.5 py-2 text-xs sm:text-sm"
                      style={{ backgroundColor: surface, borderColor, color: bodyColor }}
                    >
                      {b}
                    </motion.div>
                  ))}
                </div>
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 6)}
                className="text-xs sm:text-sm font-medium"
                style={{ color: accent }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ))}

        {slide.layout === 'timeline-arc' &&
          (isPortrait ? (
            <div className="w-full h-full flex flex-col justify-between gap-2.5">
              <div>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className="text-lg sm:text-xl font-bold tracking-tight"
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-[11px] mt-0.5 line-clamp-2"
                  style={{ color: mutedColor }}
                >
                  {slide.subtitle}
                </motion.p>
              </div>
              <div className="flex-1 flex flex-col justify-center gap-2.5">
                {(slide.timelineSteps || []).slice(0, 4).map((step, sIdx) => (
                  <motion.div
                    key={sIdx}
                    {...getElementAnimationProps(anim, 2 + sIdx)}
                    className="rounded-xl border p-3 flex items-start gap-3"
                    style={{ backgroundColor: surface, borderColor }}
                  >
                    <div
                      className="px-2 py-0.5 rounded text-[10px] font-bold tabular-nums shrink-0 mt-0.5"
                      style={{
                        backgroundColor: accent,
                        color: bg,
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      {step.stepLabel}
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <h3
                        className="text-xs font-bold leading-snug"
                        style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                      >
                        {step.title}
                      </h3>
                      <p className="text-[11px] leading-snug line-clamp-2" style={{ color: bodyColor }}>
                        {step.detail}
                      </p>
                    </div>
                  </motion.div>
                ))}
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 6)}
                className="text-[11px] font-semibold shrink-0"
                style={{ color: accent }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ) : (
            <div className="w-full space-y-5">
              <div>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className={`${isClassic43 ? 'text-xl lg:text-2xl' : 'text-2xl lg:text-3xl'} font-bold tracking-tight`}
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-xs sm:text-sm mt-1"
                  style={{ color: mutedColor }}
                >
                  {slide.subtitle}
                </motion.p>
              </div>
              <div className="relative">
                <div
                  className="hidden sm:block absolute top-4 left-4 right-4 h-[2px]"
                  style={{ backgroundColor: accent }}
                />
                <div
                  className="grid gap-3.5"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, Math.min(4, (slide.timelineSteps || []).length))}, minmax(0, 1fr))`,
                  }}
                >
                  {(slide.timelineSteps || []).slice(0, 4).map((step, sIdx) => (
                    <motion.div
                      key={sIdx}
                      {...getElementAnimationProps(anim, 2 + sIdx)}
                      className="relative space-y-2.5"
                    >
                      <div
                        className="inline-flex items-center justify-center px-2.5 py-1 rounded text-xs font-bold tabular-nums"
                        style={{
                          backgroundColor: accent,
                          color: bg,
                          fontFamily: 'var(--font-mono)',
                        }}
                      >
                        {step.stepLabel}
                      </div>
                      <div
                        className="rounded-xl border p-3.5 space-y-1.5 min-h-[130px]"
                        style={{ backgroundColor: surface, borderColor }}
                      >
                        <h3
                          className="text-xs sm:text-sm font-bold leading-snug"
                          style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                        >
                          {step.title}
                        </h3>
                        <p className="text-[11px] sm:text-xs leading-relaxed" style={{ color: bodyColor }}>
                          {step.detail}
                        </p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 6)}
                className="text-xs sm:text-sm font-semibold"
                style={{ color: accent }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ))}

        {slide.layout === 'comparison-grid' &&
          (isPortrait ? (
            <div className="w-full h-full flex flex-col justify-between gap-2.5">
              <div>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className="text-lg sm:text-xl font-bold tracking-tight"
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-[11px] mt-0.5 line-clamp-1"
                  style={{ color: mutedColor }}
                >
                  {slide.subtitle}
                </motion.p>
              </div>
              <div className="flex-1 flex flex-col justify-center gap-2.5">
                {(slide.pillarCards || []).slice(0, 3).map((card, cIdx) => (
                  <motion.div
                    key={cIdx}
                    {...getElementAnimationProps(anim, 2 + cIdx)}
                    className="rounded-xl border p-3 space-y-1"
                    style={{ backgroundColor: surface, borderColor, borderTopWidth: '3px', borderTopColor: accent }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: accent, fontFamily: 'var(--font-mono)' }}
                      >
                        {card.label}
                      </span>
                      {card.metric && (
                        <span
                          className="text-[10px] font-bold tabular-nums"
                          style={{ color: accent, fontFamily: 'var(--font-mono)' }}
                        >
                          {card.metric}
                        </span>
                      )}
                    </div>
                    <h3
                      className="text-xs sm:text-sm font-bold leading-snug"
                      style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                    >
                      {card.headline}
                    </h3>
                    <p className="text-[11px] leading-snug line-clamp-2" style={{ color: bodyColor }}>
                      {card.detail}
                    </p>
                  </motion.div>
                ))}
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 6)}
                className="text-[11px] font-medium shrink-0"
                style={{ color: mutedColor }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ) : (
            <div className="w-full space-y-4">
              <div>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className={`${isClassic43 ? 'text-xl lg:text-2xl' : 'text-2xl lg:text-3xl'} font-bold tracking-tight`}
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-xs sm:text-sm mt-1"
                  style={{ color: mutedColor }}
                >
                  {slide.subtitle}
                </motion.p>
              </div>
              <div
                className="grid gap-3.5"
                style={{
                  gridTemplateColumns: `repeat(${Math.max(1, Math.min(3, (slide.pillarCards || []).length))}, minmax(0, 1fr))`,
                }}
              >
                {(slide.pillarCards || []).slice(0, 3).map((card, cIdx) => (
                  <motion.div
                    key={cIdx}
                    {...getElementAnimationProps(anim, 2 + cIdx)}
                    className="rounded-xl border overflow-hidden flex flex-col justify-between p-4 min-h-[190px]"
                    style={{ backgroundColor: surface, borderColor, borderTopWidth: '3px', borderTopColor: accent }}
                  >
                    <div className="space-y-1.5">
                      <div
                        className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: accent, fontFamily: 'var(--font-mono)' }}
                      >
                        {card.label}
                      </div>
                      <h3
                        className="text-sm sm:text-base font-bold leading-snug"
                        style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                      >
                        {card.headline}
                      </h3>
                      <p className="text-[11px] sm:text-xs leading-relaxed" style={{ color: bodyColor }}>
                        {card.detail}
                      </p>
                    </div>
                    {card.metric && (
                      <div
                        className="pt-2.5 mt-2.5 border-t text-xs font-bold tabular-nums"
                        style={{ borderColor, color: accent, fontFamily: 'var(--font-mono)' }}
                      >
                        {card.metric}
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 6)}
                className="text-xs font-medium"
                style={{ color: mutedColor }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ))}

        {slide.layout === 'quote-impact' &&
          (isPortrait ? (
            <div className="flex flex-col justify-between gap-4 w-full h-full">
              {visualSrc && (
                <motion.div
                  {...getElementAnimationProps(anim, 1)}
                  className="w-full h-[210px] rounded-xl overflow-hidden border shrink-0"
                  style={{ borderColor }}
                >
                  <img src={visualSrc} alt={slide.title} className="w-full h-full object-cover" />
                </motion.div>
              )}
              <div className="flex-1 flex flex-col justify-center space-y-3">
                <motion.blockquote
                  {...getElementAnimationProps(anim, 2)}
                  className="text-lg sm:text-xl font-bold leading-snug"
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  “{slide.quoteText || slide.subtitle || slide.title}”
                </motion.blockquote>
                <motion.div
                  {...getElementAnimationProps(anim, 3)}
                  className="text-xs font-semibold"
                  style={{ color: accent }}
                >
                  — {slide.quoteAttribution || slide.title}
                </motion.div>
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 4)}
                className="text-xs leading-relaxed shrink-0"
                style={{ color: bodyColor }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ) : (
            <div className="grid grid-cols-12 gap-6 lg:gap-8 items-center w-full h-full">
              {visualSrc && (
                <motion.div
                  {...getElementAnimationProps(anim, 1)}
                  className="col-span-4 h-full max-h-[360px] rounded-xl overflow-hidden border"
                  style={{ borderColor }}
                >
                  <img src={visualSrc} alt={slide.title} className="w-full h-full object-cover" />
                </motion.div>
              )}
              <div className={`${visualSrc ? 'col-span-8' : 'col-span-12'} space-y-4`}>
                <motion.blockquote
                  {...getElementAnimationProps(anim, 2)}
                  className={`${isClassic43 ? 'text-xl sm:text-2xl' : 'text-xl sm:text-2xl lg:text-3xl'} font-bold leading-snug`}
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  “{slide.quoteText || slide.subtitle || slide.title}”
                </motion.blockquote>
                <motion.div
                  {...getElementAnimationProps(anim, 3)}
                  className="text-sm font-semibold"
                  style={{ color: accent }}
                >
                  — {slide.quoteAttribution || slide.title}
                </motion.div>
                <motion.p
                  {...getElementAnimationProps(anim, 4)}
                  className="text-xs sm:text-sm leading-relaxed"
                  style={{ color: bodyColor }}
                >
                  {slide.takeaway}
                </motion.p>
              </div>
            </div>
          ))}

        {slide.layout === 'closing-synthesis' &&
          (isPortrait ? (
            <div className="w-full h-full flex flex-col justify-between gap-3">
              <div>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className="text-lg sm:text-xl font-bold tracking-tight"
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-[11px] mt-0.5 line-clamp-2"
                  style={{ color: mutedColor }}
                >
                  {slide.subtitle}
                </motion.p>
              </div>
              <div className="space-y-2">
                {slide.bullets.slice(0, 3).map((b, bIdx) => (
                  <motion.div
                    key={bIdx}
                    {...getElementAnimationProps(anim, 2 + bIdx)}
                    className="rounded-lg border px-3 py-2 flex items-start gap-2.5"
                    style={{ backgroundColor: surface, borderColor }}
                  >
                    <span
                      className="text-[11px] font-bold tabular-nums shrink-0 mt-0.5"
                      style={{ color: accent, fontFamily: 'var(--font-mono)' }}
                    >
                      0{bIdx + 1}
                    </span>
                    <span className="text-[11px] sm:text-xs leading-snug" style={{ color: bodyColor }}>
                      {b}
                    </span>
                  </motion.div>
                ))}
              </div>
              {visualSrc && (
                <motion.div
                  {...getElementAnimationProps(anim, 4)}
                  className="w-full flex-1 min-h-[100px] max-h-[175px] rounded-xl overflow-hidden border"
                  style={{ borderColor }}
                >
                  <img src={visualSrc} alt={slide.title} className="w-full h-full object-cover" />
                </motion.div>
              )}
              <motion.p
                {...getElementAnimationProps(anim, 5)}
                className="text-xs font-semibold shrink-0"
                style={{ color: accent }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ) : (
            <div className="w-full space-y-4">
              <div>
                <motion.h2
                  {...getElementAnimationProps(anim, 1)}
                  className={`${isClassic43 ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'} font-bold tracking-tight`}
                  style={{ fontFamily: 'var(--font-display)', color: titleColor }}
                >
                  {slide.title}
                </motion.h2>
                <motion.p
                  {...getElementAnimationProps(anim, 2)}
                  className="text-xs sm:text-sm mt-1"
                  style={{ color: mutedColor }}
                >
                  {slide.subtitle}
                </motion.p>
              </div>
              <div className="grid grid-cols-12 gap-5 items-center">
                <div className={`${visualSrc ? 'col-span-8' : 'col-span-12'} space-y-2.5`}>
                  {slide.bullets.slice(0, 3).map((b, bIdx) => (
                    <motion.div
                      key={bIdx}
                      {...getElementAnimationProps(anim, 2 + bIdx)}
                      className="rounded-lg border px-4 py-2.5 flex items-center gap-3"
                      style={{ backgroundColor: surface, borderColor }}
                    >
                      <span
                        className="text-xs font-bold tabular-nums shrink-0"
                        style={{ color: accent, fontFamily: 'var(--font-mono)' }}
                      >
                        0{bIdx + 1}
                      </span>
                      <span className="text-xs sm:text-sm" style={{ color: bodyColor }}>
                        {b}
                      </span>
                    </motion.div>
                  ))}
                </div>
                {visualSrc && (
                  <motion.div
                    {...getElementAnimationProps(anim, 4)}
                    className="col-span-4 h-[180px] rounded-xl overflow-hidden border"
                    style={{ borderColor }}
                  >
                    <img src={visualSrc} alt={slide.title} className="w-full h-full object-cover" />
                  </motion.div>
                )}
              </div>
              <motion.p
                {...getElementAnimationProps(anim, 5)}
                className="text-xs sm:text-sm font-semibold"
                style={{ color: accent }}
              >
                {slide.takeaway}
              </motion.p>
            </div>
          ))}
      </div>

      {/* Footer Chrome */}
      <div
        className="relative z-10 pt-2.5 border-t flex items-center justify-between gap-4 text-[10px] sm:text-[11px] shrink-0"
        style={{ borderColor, color: mutedColor }}
      >
        <span className="uppercase tracking-[0.16em] font-semibold truncate">{deckTitle}</span>
        <span
          className="font-bold tabular-nums shrink-0"
          style={{ color: accent, fontFamily: 'var(--font-mono)' }}
        >
          {String(slide.slideNumber).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}
        </span>
      </div>
    </div>
  );
}

export function PresentationStudioView({
  activeRun,
  siteLanguage,
  deck,
  isGenerating,
  errorMessage,
  onGenerateDeck,
  onChangeTheme,
  onChangeOrientation,
}: PresentationStudioViewProps) {
  const hasRunContent = Boolean(
    activeRun?.masterPlan && Array.isArray(activeRun.storyboard) && activeRun.storyboard.length > 0
  );

  const [sourceMode, setSourceMode] = useState<'from-run' | 'standalone'>(
    hasRunContent ? 'from-run' : 'standalone'
  );
  const [topicInput, setTopicInput] = useState(
    activeRun?.masterPlan?.projectTitle || activeRun?.input.topic || ''
  );
  const [themeId, setThemeId] = useState<PresentationThemeId>(
    deck?.themeId || 'obsidian-gold'
  );
  const [aspectRatio, setAspectRatio] = useState<PresentationAspectRatio>(
    deck?.aspectRatio || '16:9'
  );
  const [slideCount, setSlideCount] = useState<number>(6);
  const [language, setLanguage] = useState<VideoLanguage>(
    siteLanguage || activeRun?.input.language || 'en'
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playAudio, setPlayAudio] = useState(true);
  const [showNotes, setShowNotes] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (siteLanguage) {
      setLanguage(siteLanguage);
    }
  }, [siteLanguage]);

  useEffect(() => {
    if (hasRunContent) {
      setSourceMode('from-run');
      if (!topicInput && activeRun?.masterPlan?.projectTitle) {
        setTopicInput(activeRun.masterPlan.projectTitle);
      }
      if (activeRun?.input.language) {
        setLanguage(activeRun.input.language);
      }
    }
  }, [hasRunContent, activeRun?.runId]);

  useEffect(() => {
    setCurrentIndex(0);
    setIsPlaying(false);
  }, [deck?.deckId]);

  useEffect(() => {
    if (deck?.themeId) {
      setThemeId(deck.themeId);
    }
  }, [deck?.themeId]);

  useEffect(() => {
    if (deck?.aspectRatio) {
      setAspectRatio(deck.aspectRatio);
    }
  }, [deck?.aspectRatio]);

  const totalSlides = deck?.slides.length || 0;
  const currentSlide = deck?.slides[currentIndex] || null;
  const activeTokens = useMemo(
    () => PRESENTATION_THEMES[themeId] || PRESENTATION_THEMES['obsidian-gold'],
    [themeId]
  );

  const goNext = useCallback(() => {
    if (!totalSlides) return;
    setCurrentIndex((prev) => (prev + 1 < totalSlides ? prev + 1 : 0));
  }, [totalSlides]);

  const goPrev = useCallback(() => {
    if (!totalSlides) return;
    setCurrentIndex((prev) => (prev - 1 >= 0 ? prev - 1 : totalSlides - 1));
  }, [totalSlides]);

  // Synchronized slide playback + optional voiceover narration
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }

    if (!isPlaying || !currentSlide || !totalSlides) {
      return;
    }

    let timer: number | undefined;
    if (playAudio && currentSlide.audioUrl) {
      const audio = new Audio(currentSlide.audioUrl);
      audioRef.current = audio;
      audio.onended = () => {
        if (currentIndex + 1 < totalSlides) {
          setCurrentIndex((i) => i + 1);
        } else {
          setIsPlaying(false);
        }
      };
      audio.onerror = () => {
        timer = window.setTimeout(() => {
          if (currentIndex + 1 < totalSlides) {
            setCurrentIndex((i) => i + 1);
          } else {
            setIsPlaying(false);
          }
        }, (currentSlide.durationSec || 5) * 1000);
      };
      void audio.play().catch(() => {
        timer = window.setTimeout(() => {
          if (currentIndex + 1 < totalSlides) {
            setCurrentIndex((i) => i + 1);
          } else {
            setIsPlaying(false);
          }
        }, (currentSlide.durationSec || 5) * 1000);
      });
    } else {
      timer = window.setTimeout(() => {
        if (currentIndex + 1 < totalSlides) {
          setCurrentIndex((i) => i + 1);
        } else {
          setIsPlaying(false);
        }
      }, Math.max(4, currentSlide.durationSec || 6) * 1000);
    }

    return () => {
      if (timer) window.clearTimeout(timer);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [isPlaying, currentIndex, currentSlide, playAudio, totalSlides]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!totalSlides) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [totalSlides, goNext, goPrev]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    if (!stageRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial inside restricted iframes
    }
  };

  const handleDownloadPptx = async () => {
    if (!deck) return;
    setIsExporting(true);
    setExportError(null);
    try {
      const deckToExport: PresentationDeck = { ...deck, themeId, aspectRatio };
      const { blob, fileName } = await exportPresentationToPptx(deckToExport);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export .pptx presentation');
    } finally {
      setIsExporting(false);
    }
  };

  const transitionVariants = currentSlide
    ? getTransitionVariants(currentSlide.transition)
    : getTransitionVariants('morph-fade');

  const stageAspectClass = isFullscreen
    ? aspectRatio === '9:16'
      ? 'h-full aspect-[9/16] mx-auto'
      : aspectRatio === '4:3'
        ? 'h-full aspect-[4/3] mx-auto'
        : 'flex-1 w-full'
    : aspectRatio === '9:16'
      ? 'aspect-[9/16] w-full max-w-[430px] mx-auto rounded-lg overflow-hidden border border-[#222632] shadow-2xl'
      : aspectRatio === '4:3'
        ? 'aspect-[4/3] w-full max-w-[920px] mx-auto rounded-lg overflow-hidden border border-[#222632] shadow-2xl'
        : 'aspect-video w-full';

  return (
    <div className="space-y-5">
      {/* Top Studio Control Panel */}
      <section className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1
              className="text-xl font-bold tracking-tight text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Animated Presentation Studio
            </h1>
            <p className="text-xs text-slate-400">
              Builds multi-layout animated PowerPoint decks with free Gemini models in 16:9, 9:16, or 4:3 orientation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPptx}
              disabled={!deck || isExporting}
              title={deck ? `Download ${aspectRatio} PowerPoint (.pptx)` : 'Generate a presentation first to download'}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-xs font-semibold text-emerald-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{isExporting ? 'Packaging .pptx...' : 'Download Presentation (.pptx)'}</span>
            </button>

            <button
              type="button"
              disabled={isGenerating || (sourceMode === 'standalone' && !topicInput.trim())}
              onClick={() =>
                void onGenerateDeck({
                  sourceMode,
                  topic: topicInput.trim(),
                  themeId,
                  aspectRatio,
                  slideCount,
                  language,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {isGenerating
                  ? 'Designing Deck...'
                  : deck
                    ? 'Regenerate Deck (Free AI)'
                    : 'Create Presentation (Free AI)'}
              </span>
            </button>
          </div>
        </div>

        {/* Source, Theme, Orientation, Slide Count & Language Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-[#1E2330]">
          {/* Source Selector */}
          <div className="lg:col-span-4 space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Content Source
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!hasRunContent}
                onClick={() => setSourceMode('from-run')}
                className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                  sourceMode === 'from-run' && hasRunContent
                    ? 'border-blue-500 bg-blue-600/15 text-blue-200'
                    : 'border-[#232836] bg-[#0D1016] text-slate-400 hover:text-slate-200 disabled:opacity-40'
                }`}
              >
                Same as Video Content
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('standalone')}
                className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                  sourceMode === 'standalone'
                    ? 'border-blue-500 bg-blue-600/15 text-blue-200'
                    : 'border-[#232836] bg-[#0D1016] text-slate-400 hover:text-slate-200'
                }`}
              >
                Custom Topic Brief
              </button>
            </div>
            {sourceMode === 'standalone' ? (
              <input
                type="text"
                value={topicInput}
                onChange={(e) => setTopicInput(e.target.value)}
                placeholder="Enter a presentation subject or pitch brief..."
                className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            ) : (
              <p className="text-xs text-slate-400 truncate pt-1">
                Anchored to: <span className="text-slate-200 font-medium">{activeRun?.masterPlan?.projectTitle}</span>
              </p>
            )}
          </div>

          {/* Creative Theme Swatches */}
          <div className="lg:col-span-3 space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Visual Theme
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {Object.values(PRESENTATION_THEMES).map((t) => {
                const selected = themeId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setThemeId(t.id);
                      onChangeTheme(t.id);
                    }}
                    title={t.name}
                    className={`rounded-lg border p-1.5 flex flex-col items-center gap-1 transition-colors ${
                      selected
                        ? 'border-blue-500 bg-blue-600/10'
                        : 'border-[#232836] bg-[#0D1016] hover:border-slate-500'
                    }`}
                  >
                    <span
                      className="w-full h-3.5 rounded flex overflow-hidden border border-white/10"
                      style={{ backgroundColor: `#${t.bgHex}` }}
                    >
                      <span
                        className="w-2 h-full"
                        style={{ backgroundColor: `#${t.accentHex}` }}
                      />
                    </span>
                    <span className="text-[10px] font-medium text-slate-300 truncate w-full text-center">
                      {t.name.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Orientation Selector (16:9 / 9:16 / 4:3) */}
          <div className="lg:col-span-3 space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Orientation
            </label>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Presentation orientation">
              {ORIENTATION_OPTIONS.map((opt) => {
                const selected = aspectRatio === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setAspectRatio(opt.id);
                      onChangeOrientation(opt.id);
                    }}
                    className={`rounded-lg border px-2 py-2 flex flex-col items-center justify-center gap-1 transition-colors ${
                      selected
                        ? 'border-blue-500 bg-blue-600/15 text-blue-200'
                        : 'border-[#232836] bg-[#0D1016] text-slate-400 hover:text-slate-200 hover:border-slate-500'
                    }`}
                  >
                    <span className="flex items-center justify-center h-4">
                      {opt.id === '16:9' && (
                        <span className="w-6 h-3.5 rounded-[2px] border border-current" />
                      )}
                      {opt.id === '9:16' && (
                        <span className="w-2.5 h-4 rounded-[2px] border border-current" />
                      )}
                      {opt.id === '4:3' && (
                        <span className="w-4.5 h-3.5 rounded-[2px] border border-current" />
                      )}
                    </span>
                    <span className="text-[11px] font-bold tabular-nums leading-none" style={{ fontFamily: 'var(--font-mono)' }}>
                      {opt.label}
                    </span>
                    <span className="text-[10px] opacity-80 leading-none">{opt.sublabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slide Count & Language */}
          <div className="lg:col-span-2 grid grid-cols-2 lg:grid-cols-1 gap-2">
            <div className="space-y-1">
              <label
                htmlFor="pres-slide-count"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Slides
              </label>
              <select
                id="pres-slide-count"
                value={slideCount}
                onChange={(e) => setSlideCount(Number(e.target.value))}
                className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              >
                {[4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} Slides
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="pres-language"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Language
              </label>
              <select
                id="pres-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as VideoLanguage)}
                className="w-full rounded-lg border border-[#232836] bg-[#0D1016] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              >
                {(Object.keys(VIDEO_LANGUAGES) as VideoLanguage[]).map((code) => (
                  <option key={code} value={code}>
                    {VIDEO_LANGUAGES[code].label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {(errorMessage || exportError) && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300"
          >
            {errorMessage || exportError}
          </div>
        )}
      </section>

      {/* Interactive Animated Slide Stage OR Empty/Loading State */}
      {isGenerating && !deck ? (
        <section className="rounded-xl border border-[#222632] bg-[#13161D] p-14 text-center space-y-4">
          <Loader2 className="w-8 h-8 animate-spin text-blue-400 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              Composing Ultra-Creative Slide Architecture
            </h2>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Synthesizing varied editorial layouts, staggered OOXML entrance choreography, bespoke vector visuals, and verified subject imagery on free Gemini models.
            </p>
          </div>
        </section>
      ) : deck && currentSlide ? (
        <div className="space-y-4">
          {/* Multi-Orientation Stage Theater (16:9 / 9:16 / 4:3) */}
          <section
            ref={stageRef}
            className={`rounded-xl border border-[#222632] bg-[#0B0D11] overflow-hidden flex flex-col ${
              isFullscreen ? 'fixed inset-0 z-50 rounded-none border-0' : ''
            }`}
          >
            <div
              className={`w-full overflow-hidden ${
                isFullscreen
                  ? 'flex-1 flex items-center justify-center p-4'
                  : aspectRatio === '16:9'
                    ? ''
                    : 'bg-[#080A0E] py-5 px-4'
              }`}
            >
              <div className={`relative overflow-hidden ${stageAspectClass}`}>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${deck.deckId}-${currentSlide.slideNumber}-${aspectRatio}`}
                    initial={transitionVariants.initial}
                    animate={transitionVariants.animate}
                    exit={transitionVariants.exit}
                    transition={{ duration: 0.42, ease: SLIDE_EASE }}
                    className="w-full h-full"
                  >
                    <SlideStageCanvas
                      slide={currentSlide}
                      deckTitle={deck.title}
                      totalSlides={totalSlides}
                      tokens={activeTokens}
                      aspectRatio={aspectRatio}
                      replayNonce={replayNonce}
                    />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Stage Playback Toolbar */}
            <div className="border-t border-[#222632] bg-[#13161D] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    goPrev();
                  }}
                  aria-label="Previous slide"
                  className="p-2 rounded-lg border border-[#232836] bg-[#0D1016] text-slate-300 hover:text-white hover:border-slate-500"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? 'Pause' : 'Play Deck'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    goNext();
                  }}
                  aria-label="Next slide"
                  className="p-2 rounded-lg border border-[#232836] bg-[#0D1016] text-slate-300 hover:text-white hover:border-slate-500"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setReplayNonce((n) => n + 1)}
                  title="Replay slide animation"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#232836] bg-[#0D1016] text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Replay FX</span>
                </button>
              </div>

              <div className="flex items-center gap-4 text-xs text-slate-400">
                <span className="tabular-nums font-semibold text-slate-200" style={{ fontFamily: 'var(--font-mono)' }}>
                  {String(currentIndex + 1).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')} · {aspectRatio}
                </span>
                <span className="hidden lg:inline text-slate-500">
                  Transition: {currentSlide.transition} · Motion: {currentSlide.elementAnimation}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {deck.slides.some((s) => s.audioUrl) && (
                  <button
                    type="button"
                    onClick={() => setPlayAudio((v) => !v)}
                    title={playAudio ? 'Mute voiceover' : 'Enable voiceover'}
                    className={`p-2 rounded-lg border text-xs ${
                      playAudio
                        ? 'border-blue-500/40 bg-blue-600/15 text-blue-300'
                        : 'border-[#232836] bg-[#0D1016] text-slate-400'
                    }`}
                  >
                    {playAudio ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNotes((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
                    showNotes
                      ? 'border-blue-500/40 bg-blue-600/15 text-blue-200'
                      : 'border-[#232836] bg-[#0D1016] text-slate-300'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Notes</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPptx}
                  disabled={isExporting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-xs font-semibold text-emerald-200 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isExporting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{isExporting ? 'Exporting...' : 'Download .pptx'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleFullscreen()}
                  aria-label="Toggle fullscreen"
                  className="p-2 rounded-lg border border-[#232836] bg-[#0D1016] text-slate-300 hover:text-white"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </section>

          {/* Slide Navigator Thumbnail Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {deck.slides.map((s, idx) => {
              const active = idx === currentIndex;
              return (
                <button
                  key={s.slideNumber}
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setCurrentIndex(idx);
                  }}
                  className={`rounded-xl border p-3 text-left transition-colors flex flex-col justify-between min-h-[104px] ${
                    active
                      ? 'border-blue-500 bg-[#171E2E]'
                      : 'border-[#222632] bg-[#13161D] hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
                    <span
                      className="tabular-nums"
                      style={{
                        color: active ? '#60A5FA' : '#94A3B8',
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      {String(s.slideNumber).padStart(2, '0')}
                    </span>
                    <span className="uppercase tracking-wider text-slate-500 truncate">
                      {s.layout.split('-')[0]}
                    </span>
                  </div>
                  <div className="space-y-1 pt-2">
                    <div className="text-xs font-semibold text-slate-100 line-clamp-2 leading-snug">
                      {s.title}
                    </div>
                  </div>
                </button>
              );
            })}
          </section>

          {/* Speaker Notes Drawer */}
          {showNotes && (
            <section className="rounded-xl border border-[#222632] bg-[#13161D] p-5 space-y-2">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Speaker Notes · Slide {String(currentSlide.slideNumber).padStart(2, '0')}
                </h3>
                <span className="text-[11px] text-slate-500" style={{ fontFamily: 'var(--font-mono)' }}>
                  Model: {deck.generatedWithModel}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-slate-200">{currentSlide.speakerNotes}</p>
            </section>
          )}
        </div>
      ) : (
        <section className="rounded-xl border border-[#222632] bg-[#13161D] p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center mx-auto">
            <Presentation className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2
              className="text-lg font-bold text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {hasRunContent
                ? `Ready to Turn “${activeRun?.masterPlan?.projectTitle}” into a Presentation`
                : 'Generate an Ultra-Creative Animated PowerPoint'}
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {hasRunContent
                ? 'Click Create Presentation above to transform your verified Fact DB, storyboard scenes, photography, and voiceover pacing into an animated slide theater and downloadable .pptx file.'
                : 'Enter a topic above or produce a video first — then generate a multi-layout animated presentation with free AI models and export it as a real PowerPoint (.pptx) deck.'}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
