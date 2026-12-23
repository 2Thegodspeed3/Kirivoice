import { useEffect } from 'react';
import { Download, FileAudio, FileText, X } from 'lucide-react';
import { exportSubtitles } from '../lib/subtitle-utils.ts';
import { base64ToUint8 } from '../lib/audio-utils.ts';
import type {
  SrtToSpeechResult,
  SubtitleCue,
  SubtitleExportFormat,
  SubtitleLanguageMode,
  TtsGenerationResult,
} from '../lib/types.ts';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  ttsResult: TtsGenerationResult | null;
  dubbedTrackBase64: string | null;
  srtSpeechResult?: SrtToSpeechResult | null;
  cues: SubtitleCue[];
  subtitleLanguageMode: SubtitleLanguageMode;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function ExportModal({
  isOpen,
  onClose,
  ttsResult,
  dubbedTrackBase64,
  srtSpeechResult,
  cues,
  subtitleLanguageMode,
}: ExportModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const formats: Array<{
    id: SubtitleExportFormat;
    label: string;
    detail: string;
  }> = [
    { id: 'srt', label: 'SubRip (.srt)', detail: 'Standard YouTube, Premiere, VLC subtitles' },
    { id: 'vtt', label: 'WebVTT (.vtt)', detail: 'HTML5 web video players & streaming' },
    { id: 'ass', label: 'SubStation Alpha (.ass)', detail: 'Styled Noto Sans Khmer typography' },
    { id: 'txt', label: 'Plain Transcript (.txt)', detail: 'Speaker-labeled text script' },
    { id: 'json', label: 'Structured JSON (.json)', detail: 'Millisecond cues & metadata' },
  ];

  const handleSubtitleDownload = (format: SubtitleExportFormat) => {
    const out = exportSubtitles(cues, format, subtitleLanguageMode);
    const blob = new Blob([out.content], { type: out.mimeType });
    triggerDownload(blob, `kirivoice-subtitles.${out.extension}`);
  };

  const handleWavDownload = (base64: string, filename: string) => {
    const bytes = base64ToUint8(base64);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    triggerDownload(new Blob([copy.buffer], { type: 'audio/wav' }), filename);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-dialog-title"
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2
              id="export-dialog-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              Export Center
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Download synthesized Khmer speech tracks and time-coded subtitle files.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Export Center"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-6">
          <div>
            <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500">
              <FileAudio className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>Audio Exports</span>
            </h3>
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">
                    Speech Studio Synthesis (.wav)
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {ttsResult
                      ? `${ttsResult.voiceName} · ${ttsResult.durationSec}s · 24kHz PCM`
                      : 'Generate speech in Speech Studio first'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!ttsResult}
                  onClick={() =>
                    ttsResult &&
                    handleWavDownload(
                      ttsResult.audioBase64,
                      `kirivoice-${ttsResult.engineUsed}.wav`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">
                    Synced Subtitle Dubbing Track (.wav)
                  </p>
                  <p className="text-xs text-slate-500">
                    {dubbedTrackBase64
                      ? 'Time-aligned Khmer voiceover track ready'
                      : 'Use "Dub Cues to Khmer Audio" in Audio to SRT'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!dubbedTrackBase64}
                  onClick={() =>
                    dubbedTrackBase64 &&
                    handleWavDownload(dubbedTrackBase64, 'kirivoice-dubbed-track.wav')
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">
                    SRT to Speech Track (.wav)
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {srtSpeechResult
                      ? `${srtSpeechResult.synthesizedCueCount} cues · ${srtSpeechResult.durationSec}s · ${srtSpeechResult.timingMode === 'srt-timed' ? 'SRT-timed' : 'Sequential'}`
                      : 'Generate speech from subtitles in SRT to Speech'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!srtSpeechResult}
                  onClick={() =>
                    srtSpeechResult &&
                    handleWavDownload(
                      srtSpeechResult.audioBase64,
                      `kirivoice-srt-speech-${srtSpeechResult.timingMode}.wav`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </button>
              </div>
            </div>
          </div>

          <div>
            <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500">
              <FileText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>Subtitle Formats ({cues.length} cues)</span>
            </h3>
            <div className="mt-2.5 divide-y divide-slate-200 rounded-xl border border-slate-200">
              {formats.map((fmt) => (
                <div
                  key={fmt.id}
                  className="flex items-center justify-between gap-4 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{fmt.label}</p>
                    <p className="text-xs text-slate-500">{fmt.detail}</p>
                  </div>
                  <button
                    type="button"
                    disabled={cues.length === 0}
                    onClick={() => handleSubtitleDownload(fmt.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Export</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
