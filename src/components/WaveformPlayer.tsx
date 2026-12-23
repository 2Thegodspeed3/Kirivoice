import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play } from 'lucide-react';
import {
  base64ToUint8,
  clampTimelineFraction,
  extractWaveformPeaks,
} from '../lib/audio-utils.ts';
import {
  findActiveCueAtMs,
  formatSrtTime,
  mapCuesToTimelineRegions,
} from '../lib/subtitle-utils.ts';
import type { SubtitleCue, SubtitleLanguageMode } from '../lib/types.ts';

interface WaveformPlayerProps {
  audioBase64: string;
  mimeType: string;
  title: string;
  subtitle?: string;
  downloadFileName: string;
  cues?: SubtitleCue[];
  languageMode?: SubtitleLanguageMode;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export default function WaveformPlayer({
  audioBase64,
  mimeType,
  title,
  subtitle,
  downloadFileName,
  cues,
  languageMode = 'bilingual',
}: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [hoverSec, setHoverSec] = useState<number | null>(null);

  const audioUrl = useMemo(() => {
    const bytes = base64ToUint8(audioBase64);
    const arrayCopy = new Uint8Array(bytes.length);
    arrayCopy.set(bytes);
    const blob = new Blob([arrayCopy.buffer], { type: mimeType || 'audio/wav' });
    return URL.createObjectURL(blob);
  }, [audioBase64, mimeType]);

  const peaks = useMemo(() => {
    const bytes = base64ToUint8(audioBase64);
    return extractWaveformPeaks(bytes, 72);
  }, [audioBase64]);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
  }, [audioUrl]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.playbackRate = playbackRate;
      await el.play();
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const seekToSeconds = (sec: number, autoPlay = false) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const clamped = Math.max(0, Math.min(duration, sec));
    el.currentTime = clamped;
    setCurrentTime(clamped);
    if (autoPlay && el.paused) {
      el.playbackRate = playbackRate;
      el.play()
        .then(() => setIsPlaying(true))
        .catch(() => {});
    }
  };

  const clientXToSec = (clientX: number): number => {
    const track = scrubTrackRef.current;
    if (!track || !duration) return 0;
    const rect = track.getBoundingClientRect();
    const frac = clampTimelineFraction((clientX - rect.left) / Math.max(1, rect.width));
    return frac * duration;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    isScrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const sec = clientXToSec(e.clientX);
    setHoverSec(sec);
    seekToSeconds(sec);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    const sec = clientXToSec(e.clientX);
    setHoverSec(sec);
    if (isScrubbingRef.current) {
      seekToSeconds(sec);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const cycleRate = () => {
    const rates = [0.85, 1, 1.15, 1.25];
    const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length;
    const next = rates[nextIdx];
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const progress = duration > 0 ? currentTime / duration : 0;
  const durationMs = Math.round(duration * 1000);
  const currentMs = Math.round(currentTime * 1000);
  const regions = useMemo(() => {
    if (!cues || cues.length === 0 || durationMs <= 0) return [];
    return mapCuesToTimelineRegions(cues, durationMs, languageMode);
  }, [cues, durationMs, languageMode]);

  const activeCue = useMemo(
    () => (cues ? findActiveCueAtMs(cues, currentMs) : undefined),
    [cues, currentMs]
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
      <audio
        ref={audioRef}
        src={audioUrl}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => setIsPlaying(false)}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={cycleRate}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-slate-700 hover:bg-slate-100 tabular-nums whitespace-nowrap shrink-0"
            aria-label={`Change playback speed, currently ${playbackRate}x`}
          >
            {playbackRate}x
          </button>
          <a
            href={audioUrl}
            download={downloadFileName}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download WAV</span>
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 sm:flex-nowrap sm:gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white transition-colors hover:bg-[#115E59] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
        >
          {isPlaying ? (
            <Pause className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5" aria-hidden="true" />
          )}
        </button>

        <div
          ref={scrubTrackRef}
          role="slider"
          tabIndex={0}
          aria-label={`Waveform scrubber for ${title}`}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration * 1000)}
          aria-valuenow={currentMs}
          aria-valuetext={formatClock(currentTime)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => setHoverSec(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              seekToSeconds(currentTime - 1);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              seekToSeconds(currentTime + 1);
            } else if (e.key === ' ') {
              e.preventDefault();
              togglePlay();
            }
          }}
          className="relative flex min-w-0 flex-1 items-center gap-[1px] sm:gap-[2px] h-11 overflow-hidden cursor-crosshair rounded-lg border border-slate-200 bg-white px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
        >
          {peaks.map((amp, i) => {
            const barFraction = (i + 0.5) / peaks.length;
            const active = barFraction <= progress;
            return (
              <span
                key={i}
                className={`min-w-0 flex-1 rounded-xs transition-colors ${
                  active ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
                style={{ height: `${Math.max(14, Math.round(amp * 82))}%` }}
              />
            );
          })}

          {hoverSec !== null && duration > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-slate-400"
              style={{ left: `${(hoverSec / duration) * 100}%` }}
            />
          )}

          {duration > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-slate-900"
              style={{ left: `${progress * 100}%` }}
            />
          )}
        </div>

        <span className="w-full text-right font-mono text-xs text-slate-600 tabular-nums sm:w-auto sm:shrink-0">
          {hoverSec !== null ? formatClock(hoverSec) : formatClock(currentTime)} /{' '}
          {formatClock(duration)}
        </span>
      </div>

      {regions.length > 0 && (
        <div className="space-y-1">
          <div
            className="relative h-7 w-full overflow-hidden rounded-md border border-slate-200 bg-white"
            role="group"
            aria-label="Dubbed track subtitle alignment"
          >
            {regions.map((region) => {
              const isCurrent = activeCue?.id === region.id;
              return (
                <button
                  key={region.id}
                  type="button"
                  onClick={() => seekToSeconds(region.startMs / 1000, true)}
                  style={{
                    left: `${region.leftPct}%`,
                    width: `${region.widthPct}%`,
                  }}
                  aria-label={`Play dubbed cue ${region.index} at ${formatSrtTime(region.startMs)}`}
                  className={`absolute top-0.5 bottom-0.5 flex items-center gap-1 overflow-hidden rounded border px-1 text-[10px] ${
                    isCurrent
                      ? 'border-[#0F766E] bg-[#0F766E] text-white'
                      : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span className="font-mono font-semibold shrink-0">
                    #{region.index}
                  </span>
                  <span className="khmer-text truncate">{region.label}</span>
                </button>
              );
            })}
          </div>
          {activeCue && (
            <p className="khmer-text truncate text-xs text-slate-600">
              Active #{activeCue.index}: {activeCue.translatedText || activeCue.sourceText}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

