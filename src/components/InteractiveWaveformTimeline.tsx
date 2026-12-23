import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  Loader2,
  Pause,
  Play,
} from 'lucide-react';
import {
  base64ToUint8,
  extractWaveformPeaks,
  extractWaveformPeaksFromSamples,
  parseWavHeader,
  positionToMs,
} from '../lib/audio-utils.ts';
import {
  estimateTimelineDurationMs,
  findActiveCueAtMs,
  formatSrtTime,
  mapCuesToTimelineRegions,
  renderCueText,
} from '../lib/subtitle-utils.ts';
import type { SubtitleCue, SubtitleLanguageMode } from '../lib/types.ts';

interface InteractiveWaveformTimelineProps {
  audioFile?: File | null;
  audioBase64?: string | null;
  cues: SubtitleCue[];
  languageMode: SubtitleLanguageMode;
  currentTimeMs: number;
  durationMs: number;
  isPlaying: boolean;
  hasAudio: boolean;
  onTogglePlay: () => void;
  onSeekMs: (ms: number, autoPlay?: boolean) => void;
  onSelectCue?: (cue: SubtitleCue) => void;
  onUpdateCueTime?: (
    cueId: string,
    patch: { startMs?: number; endMs?: number }
  ) => void;
  selectedCueId?: string | null;
}

const WAVEFORM_BARS = 112;

function formatRulerClock(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export default function InteractiveWaveformTimeline({
  audioFile,
  audioBase64,
  cues,
  languageMode,
  currentTimeMs,
  durationMs,
  isPlaying,
  hasAudio,
  onTogglePlay,
  onSeekMs,
  onSelectCue,
  onUpdateCueTime,
  selectedCueId,
}: InteractiveWaveformTimelineProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);

  const [peaks, setPeaks] = useState<number[]>(() => Array(WAVEFORM_BARS).fill(0.1));
  const [decodedDurationMs, setDecodedDurationMs] = useState(0);
  const [isDecoding, setIsDecoding] = useState(false);
  const [hoverMs, setHoverMs] = useState<number | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(800);

  // Extract waveform peaks from audioBase64 or uploaded/recorded audioFile
  useEffect(() => {
    let cancelled = false;
    let audioCtx: AudioContext | null = null;

    if (audioBase64) {
      const bytes = base64ToUint8(audioBase64);
      setPeaks(extractWaveformPeaks(bytes, WAVEFORM_BARS));
      try {
        const meta = parseWavHeader(bytes);
        setDecodedDurationMs(Math.round(meta.durationSec * 1000));
      } catch {
        setDecodedDurationMs(0);
      }
      return;
    }

    if (!audioFile) {
      setPeaks(Array(WAVEFORM_BARS).fill(0.08));
      setDecodedDurationMs(0);
      setIsDecoding(false);
      return;
    }

    const extractFromFile = async () => {
      setIsDecoding(true);
      try {
        const arrayBuf = await audioFile.arrayBuffer();
        if (cancelled) return;
        const bytes = new Uint8Array(arrayBuf);

        const isWav =
          audioFile.type === 'audio/wav' ||
          audioFile.name.toLowerCase().endsWith('.wav') ||
          (bytes.length >= 12 &&
            String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF');

        if (isWav) {
          const meta = parseWavHeader(bytes);
          if (!cancelled) {
            setPeaks(extractWaveformPeaks(bytes, WAVEFORM_BARS));
            setDecodedDurationMs(Math.round(meta.durationSec * 1000));
          }
          return;
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
          if (!cancelled) {
            const channel = decoded.getChannelData(0);
            setPeaks(extractWaveformPeaksFromSamples(channel, WAVEFORM_BARS));
            setDecodedDurationMs(Math.round(decoded.duration * 1000));
          }
        }
      } catch {
        if (!cancelled) {
          setPeaks(
            Array.from({ length: WAVEFORM_BARS }, (_, i) =>
              0.14 + Math.abs(Math.sin(i * 0.42)) * 0.45
            )
          );
        }
      } finally {
        if (!cancelled) setIsDecoding(false);
        if (audioCtx && audioCtx.state !== 'closed') {
          audioCtx.close().catch(() => {});
        }
      }
    };

    extractFromFile();

    return () => {
      cancelled = true;
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    };
  }, [audioFile, audioBase64]);

  // Observe container resize so canvas remains sharp at any viewport width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) setCanvasWidth(Math.round(rect.width));
    };
    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const totalMs = useMemo(
    () => estimateTimelineDurationMs(cues, Math.max(durationMs, decodedDurationMs)),
    [cues, durationMs, decodedDurationMs]
  );

  const regions = useMemo(
    () => mapCuesToTimelineRegions(cues, totalMs, languageMode),
    [cues, totalMs, languageMode]
  );

  const activeCue = useMemo(
    () => findActiveCueAtMs(cues, currentTimeMs),
    [cues, currentTimeMs]
  );

  const hoveredCue = useMemo(
    () => (hoverMs !== null ? findActiveCueAtMs(cues, hoverMs) : undefined),
    [cues, hoverMs]
  );

  const targetCue = useMemo(() => {
    if (activeCue) return activeCue;
    if (selectedCueId) {
      const found = cues.find((c) => c.id === selectedCueId);
      if (found) return found;
    }
    return cues[0];
  }, [activeCue, selectedCueId, cues]);

  const progressFraction = totalMs > 0 ? Math.min(1, Math.max(0, currentTimeMs / totalMs)) : 0;
  const overlapCount = regions.filter((r) => r.isOverlapping).length;

  // Render waveform bars + cue alignment spans + playhead on high-DPI canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const height = 84;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(canvasWidth * dpr));
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, canvasWidth, height);

    // Subtle cue alignment windows behind waveform bars
    for (const region of regions) {
      const x = (region.leftPct / 100) * canvasWidth;
      const w = Math.max(2, (region.widthPct / 100) * canvasWidth);
      const isCurrent = activeCue?.id === region.id || selectedCueId === region.id;
      ctx.fillStyle = region.isOverlapping
        ? 'rgba(217, 119, 6, 0.14)'
        : isCurrent
          ? 'rgba(15, 118, 110, 0.14)'
          : 'rgba(148, 163, 184, 0.10)';
      ctx.fillRect(x, 6, w, height - 12);

      // Subtle boundary hairline at cue start
      ctx.fillStyle = isCurrent
        ? 'rgba(15, 118, 110, 0.55)'
        : 'rgba(148, 163, 184, 0.35)';
      ctx.fillRect(x, 6, 1, height - 12);
    }

    // Center baseline
    ctx.fillStyle = 'rgba(203, 213, 225, 0.7)';
    ctx.fillRect(0, height / 2 - 0.5, canvasWidth, 1);

    // Waveform amplitude bars
    const count = peaks.length;
    const slotWidth = canvasWidth / count;
    const barWidth = Math.max(2, slotWidth * 0.64);
    const maxBarHalf = (height - 18) / 2;

    for (let i = 0; i < count; i++) {
      const amp = peaks[i] ?? 0.08;
      const barCenterFrac = (i + 0.5) / count;
      const elapsed = hasAudio && barCenterFrac <= progressFraction;
      const x = i * slotWidth + (slotWidth - barWidth) / 2;
      const halfH = Math.max(2, amp * maxBarHalf);

      ctx.fillStyle = elapsed
        ? '#0F766E'
        : hasAudio
          ? '#94A3B8'
          : '#CBD5E1';
      ctx.fillRect(x, height / 2 - halfH, barWidth, halfH * 2);
    }

    // Hover preview hairline
    if (hoverMs !== null && totalMs > 0) {
      const hx = Math.max(0, Math.min(canvasWidth - 1, (hoverMs / totalMs) * canvasWidth));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(hx, 0, 1, height);
    }

    // Playhead cursor
    if (hasAudio || currentTimeMs > 0) {
      const px = Math.max(
        1,
        Math.min(canvasWidth - 2, progressFraction * canvasWidth)
      );
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(px - 1, 0, 2, height);
      ctx.fillStyle = '#0F766E';
      ctx.beginPath();
      ctx.arc(px, 5, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }, [
    peaks,
    regions,
    activeCue?.id,
    selectedCueId,
    canvasWidth,
    progressFraction,
    hoverMs,
    totalMs,
    hasAudio,
    currentTimeMs,
  ]);

  const clientXToMs = (clientX: number): number => {
    const el = containerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const frac = (clientX - rect.left) / Math.max(1, rect.width);
    return positionToMs(frac, totalMs);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasAudio && cues.length === 0) return;
    isScrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ms = clientXToMs(e.clientX);
    setHoverMs(ms);
    onSeekMs(ms, false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasAudio && cues.length === 0) return;
    const ms = clientXToMs(e.clientX);
    setHoverMs(ms);
    if (isScrubbingRef.current) {
      onSeekMs(ms, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!hasAudio && cues.length === 0) return;
    const step = e.shiftKey ? 250 : 1000;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeekMs(Math.max(0, currentTimeMs - step), false);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeekMs(Math.min(totalMs, currentTimeMs + step), false);
    } else if (e.key === ' ') {
      e.preventDefault();
      if (hasAudio) onTogglePlay();
    }
  };

  const rulerTicks = useMemo(
    () => [0, 0.25, 0.5, 0.75, 1].map((frac) => Math.round(frac * totalMs)),
    [totalMs]
  );

  const previewCue = hoveredCue || activeCue;

  return (
    <div
      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
      aria-label="Waveform and subtitle timestamp alignment preview"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            disabled={!hasAudio}
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause timeline playback' : 'Play timeline playback'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 translate-x-0.5" aria-hidden="true" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Waveform &amp; Subtitle Alignment
              </span>
              {isDecoding && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Decoding peaks
                </span>
              )}
              {overlapCount > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  {overlapCount} overlapping cue{overlapCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 sm:truncate">
              {hasAudio
                ? 'Click or drag anywhere on the waveform to seek, or click a cue block below.'
                : cues.length > 0
                  ? 'Load or upload audio to inspect waveform peaks against subtitle timestamps.'
                  : 'Load audio and generate cues to preview millisecond timestamp alignment.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          {targetCue && onUpdateCueTime && (hasAudio || cues.length > 0) && (
            <>
              <button
                type="button"
                onClick={() =>
                  onUpdateCueTime(targetCue.id, {
                    startMs: Math.min(currentTimeMs, Math.max(0, targetCue.endMs - 250)),
                  })
                }
                aria-label={`Snap cue ${targetCue.index} start to ${formatSrtTime(currentTimeMs)}`}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Crosshair className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Set #{targetCue.index} Start</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateCueTime(targetCue.id, {
                    endMs: Math.max(currentTimeMs, targetCue.startMs + 250),
                  })
                }
                aria-label={`Snap cue ${targetCue.index} end to ${formatSrtTime(currentTimeMs)}`}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Crosshair className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Set #{targetCue.index} End</span>
              </button>
            </>
          )}

          <span
            data-testid="timeline-clock"
            className="font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap"
          >
            {formatSrtTime(currentTimeMs)} / {formatSrtTime(totalMs)}
          </span>
        </div>
      </div>

      <div ref={containerRef} className="min-w-0 space-y-1.5">
        <canvas
          ref={canvasRef}
          data-testid="waveform-canvas"
          role="slider"
          tabIndex={0}
          aria-label="Interactive audio waveform timeline"
          aria-valuemin={0}
          aria-valuemax={totalMs}
          aria-valuenow={Math.round(currentTimeMs)}
          aria-valuetext={formatSrtTime(currentTimeMs)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => setHoverMs(null)}
          onKeyDown={handleKeyDown}
          className={`block h-[84px] w-full rounded-lg border border-slate-200 bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
            hasAudio || cues.length > 0 ? 'cursor-crosshair' : 'cursor-default'
          }`}
        />

        {/* Time Ruler */}
        <div
          className="flex items-center justify-between px-0.5 font-mono text-[11px] text-slate-400 tabular-nums"
          aria-hidden="true"
        >
          {rulerTicks.map((ms, idx) => (
            <span key={idx}>{formatRulerClock(ms)}</span>
          ))}
        </div>

        {/* Subtitle Timestamp Alignment Track */}
        <div
          className="relative h-10 w-full overflow-hidden rounded-lg border border-slate-200 bg-white"
          role="group"
          aria-label="Subtitle cue alignment track"
        >
          {regions.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-slate-400">
              No subtitle cues mapped on timeline yet
            </div>
          ) : (
            regions.map((region) => {
              const isCurrent =
                activeCue?.id === region.id || selectedCueId === region.id;
              return (
                <button
                  key={region.id}
                  type="button"
                  onClick={() => {
                    const matched = cues.find((c) => c.id === region.id);
                    if (matched && onSelectCue) onSelectCue(matched);
                    onSeekMs(region.startMs, hasAudio);
                  }}
                  style={{
                    left: `${region.leftPct}%`,
                    width: `${region.widthPct}%`,
                  }}
                  title={`#${region.index} · ${formatSrtTime(region.startMs)} → ${formatSrtTime(region.endMs)} · ${region.label}`}
                  aria-label={`Jump to cue ${region.index}: ${formatSrtTime(region.startMs)} to ${formatSrtTime(region.endMs)}`}
                  className={`absolute top-1 bottom-1 flex items-center gap-1 overflow-hidden rounded-md border px-1.5 text-left text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                    isCurrent
                      ? 'z-10 border-[#0F766E] bg-[#0F766E] text-white'
                      : region.isOverlapping
                        ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                        : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  <span className="font-mono font-semibold shrink-0 tabular-nums">
                    #{region.index}
                  </span>
                  <span className="khmer-text truncate">{region.label}</span>
                </button>
              );
            })
          )}

          {/* Synchronized playhead line across subtitle track */}
          {(hasAudio || currentTimeMs > 0) && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-[2px] bg-slate-900"
              style={{ left: `${progressFraction * 100}%` }}
            />
          )}
        </div>
      </div>

      {/* Hover or active alignment readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="w-full sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate">
          {hoverMs !== null ? (
            <span>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {formatSrtTime(hoverMs)}
              </span>
              {hoveredCue ? (
                <span className="khmer-text text-slate-700">
                  {' '}
                  · Cue #{hoveredCue.index}: {renderCueText(hoveredCue, languageMode).replace(/\n/g, ' / ')}
                </span>
              ) : (
                <span className="text-slate-400"> · Outside subtitle cue bounds</span>
              )}
            </span>
          ) : previewCue ? (
            <span>
              <span className="font-mono font-medium text-[#0F766E] tabular-nums">
                Cue #{previewCue.index} ({formatSrtTime(previewCue.startMs)} →{' '}
                {formatSrtTime(previewCue.endMs)})
              </span>
              <span className="khmer-text text-slate-700">
                {' '}
                · {renderCueText(previewCue, languageMode).replace(/\n/g, ' / ')}
              </span>
            </span>
          ) : (
            <span className="text-slate-400">
              Hover or scrub waveform to inspect subtitle boundary alignment.
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
          {cues.length} cue{cues.length === 1 ? '' : 's'}
        </span>
      </div>
    </div>
  );
}
