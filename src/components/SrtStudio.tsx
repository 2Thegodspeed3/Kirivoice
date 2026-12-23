import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Check,
  Copy,
  Download,
  FileAudio,
  GitMerge,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  Scissors,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  computeCueMetrics,
  cuesToSrt,
  exportSubtitles,
  findActiveCueAtMs,
  formatSrtTime,
  mergeCueWithNext,
  parseSrtText,
  parseTimecodeToMs,
  reindexCues,
  renderCueText,
  shiftCuesTiming,
  splitCueAtMidpoint,
} from '../lib/subtitle-utils.ts';
import {
  base64ToUint8,
  fileToBase64,
  mergeTimedWavClips,
  uint8ToBase64,
} from '../lib/audio-utils.ts';
import type {
  SubtitleCue,
  SubtitleExportFormat,
  SubtitleLanguageMode,
  TtsEngineId,
  VoiceProfile,
} from '../lib/types.ts';
import FileDropZone from './FileDropZone.tsx';
import InteractiveWaveformTimeline from './InteractiveWaveformTimeline.tsx';
import WaveformPlayer from './WaveformPlayer.tsx';

interface SrtStudioProps {
  cues: SubtitleCue[];
  onChangeCues: (next: SubtitleCue[]) => void;
  languageMode: SubtitleLanguageMode;
  onChangeLanguageMode: (mode: SubtitleLanguageMode) => void;
  activeVoice: VoiceProfile;
  activeEngineId: TtsEngineId;
  dubbedTrackBase64: string | null;
  onChangeDubbedTrackBase64: (b64: string | null) => void;
  incomingAudioFile: File | null;
  onConsumeIncomingAudio: () => void;
  onOpenSrtToSpeech?: () => void;
}

const SAMPLE_PRESET_CUES: SubtitleCue[] = [
  {
    id: 'preset-1',
    index: 1,
    startMs: 300,
    endMs: 3400,
    sourceText: 'Welcome to Phnom Penh, where heritage meets modern innovation.',
    translatedText: 'សូមស្វាគមន៍មកកាន់ទីក្រុងភ្នំពេញ ជាទីកន្លែងដែលបេតិកភណ្ឌជួបនឹងនវានុវត្តន៍ទំនើប។',
    speaker: 'Narrator',
    confidence: 0.98,
  },
  {
    id: 'preset-2',
    index: 2,
    startMs: 3600,
    endMs: 7400,
    sourceText: 'Today we explore how Khmer voice technology empowers creators.',
    translatedText: 'ថ្ងៃនេះយើងស្វែងយល់ពីរបៀបដែលបច្ចេកវិទ្យាសំឡេងខ្មែរផ្តល់ថាមពលដល់អ្នកបង្កើតមាតិកា។',
    speaker: 'Narrator',
    confidence: 0.96,
  },
];

export default function SrtStudio({
  cues,
  onChangeCues,
  languageMode,
  onChangeLanguageMode,
  activeVoice,
  activeEngineId,
  dubbedTrackBase64,
  onChangeDubbedTrackBase64,
  incomingAudioFile,
  onConsumeIncomingAudio,
  onOpenSrtToSpeech,
}: SrtStudioProps) {
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioDurationSec, setAudioDurationSec] = useState(0);
  const [sourceLanguage, setSourceLanguage] = useState('auto');
  const [targetLanguage, setTargetLanguage] = useState<'km' | 'en'>('km');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [isDubbing, setIsDubbing] = useState(false);
  const [dubProgress, setDubProgress] = useState('');
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  const srtInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (incomingAudioFile) {
      setAudioFile(incomingAudioFile);
      setCurrentTimeMs(0);
      setIsPlaying(false);
      onConsumeIncomingAudio();
    }
  }, [incomingAudioFile, onConsumeIncomingAudio]);

  const audioObjectUrl = useMemo(() => {
    if (!audioFile) return null;
    return URL.createObjectURL(audioFile);
  }, [audioFile]);

  useEffect(() => {
    return () => {
      if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    };
  }, [audioObjectUrl]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const activeCue = useMemo(
    () => findActiveCueAtMs(cues, currentTimeMs),
    [cues, currentTimeMs]
  );

  const handleLoadSampleAudio = async () => {
    setError(null);
    setIsLoadingDemo(true);
    try {
      const resp = await fetch('/api/demo-audio', { method: 'POST' });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Could not generate sample audio.');
      }
      const bytes = base64ToUint8(data.audioBase64);
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      const file = new File([copy.buffer], data.fileName || 'sample-speech.wav', {
        type: 'audio/wav',
      });
      setAudioFile(file);
      setAudioDurationSec(data.durationSec || 0);
      setCurrentTimeMs(0);
      setIsPlaying(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load sample audio.');
    } finally {
      setIsLoadingDemo(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], 'mic-recording.webm', { type: 'audio/webm' });
        setAudioFile(file);
        setAudioDurationSec(recordingSec);
        setCurrentTimeMs(0);
        setIsPlaying(false);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingSec(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 0.5);
      }, 500);
    } catch {
      setError(
        'Microphone access is unavailable. Please upload an audio or video file instead.'
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleTranscribe = async () => {
    setError(null);
    if (!audioFile) {
      setError('Upload, record, or load a sample audio clip before transcribing.');
      return;
    }
    if (audioFile.size > 18 * 1024 * 1024) {
      setError('Audio file exceeds 18 MB limit. Please trim or compress the clip first.');
      return;
    }

    setIsTranscribing(true);
    try {
      const audioBase64 = await fileToBase64(audioFile);
      const resp = await fetch('/api/srt/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: audioFile.type || 'audio/wav',
          sourceLanguage,
          targetLanguage,
          durationSec: audioDurationSec,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Subtitle transcription failed.');
      }

      onChangeCues(data.cues as SubtitleCue[]);
      setDetectedLanguage(data.detectedLanguage || null);
      if (targetLanguage === 'km') {
        onChangeLanguageMode('bilingual');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transcription error.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleImportSrtFile = async (file: File | undefined) => {
    if (!file) return;
    const raw = await file.text();
    const parsed = parseSrtText(raw);
    if (parsed.length === 0) {
      setError('The selected file did not contain valid SRT timecodes.');
      return;
    }
    setError(null);
    onChangeCues(parsed);
  };

  const seekToMs = async (ms: number, autoPlay = false) => {
    const safeMs = Math.max(0, Math.round(ms));
    setCurrentTimeMs(safeMs);
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = safeMs / 1000;
    if (autoPlay && el.paused) {
      await el.play().catch(() => {});
      setIsPlaying(!el.paused);
    }
  };

  const seekAndPlay = async (ms: number, cueId?: string) => {
    if (cueId) setSelectedCueId(cueId);
    await seekToMs(ms, Boolean(audioObjectUrl));
  };

  const toggleAudioPlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      await el.play();
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const updateCueField = (id: string, patch: Partial<SubtitleCue>) => {
    onChangeCues(
      reindexCues(cues.map((c) => (c.id === id ? { ...c, ...patch } : c)))
    );
  };

  const handleAddCue = () => {
    const last = cues[cues.length - 1];
    const startMs = last ? last.endMs + 200 : 0;
    const newCue: SubtitleCue = {
      id: `cue-${Date.now()}`,
      index: cues.length + 1,
      startMs,
      endMs: startMs + 2500,
      sourceText: 'New subtitle line',
      translatedText: 'អក្សររត់ថ្មី',
      speaker: last?.speaker || 'Speaker 1',
      confidence: 1,
    };
    onChangeCues(reindexCues([...cues, newCue]));
  };

  const handleDubSubtitles = async () => {
    if (cues.length === 0) return;
    setError(null);
    setIsDubbing(true);
    const ordered = reindexCues(cues).slice(0, 12);
    try {
      const clips: Array<{ startMs: number; wavBytes: Uint8Array }> = [];
      for (let i = 0; i < ordered.length; i++) {
        const cue = ordered[i];
        const text = (cue.translatedText || cue.sourceText).trim();
        if (!text) continue;

        setDubProgress(`Synthesizing cue ${i + 1} of ${ordered.length}...`);

        const resp = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            engineId: activeEngineId,
            voiceProfile: activeVoice,
            speedRate: 1.0,
            includeRomanization: false,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || `Failed to synthesize cue ${i + 1}.`);
        }

        if (data.audioBase64) {
          clips.push({
            startMs: cue.startMs,
            wavBytes: base64ToUint8(data.audioBase64 as string),
          });
        }
      }
      if (clips.length > 0) {
        const merged = mergeTimedWavClips(clips);
        onChangeDubbedTrackBase64(uint8ToBase64(merged));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Subtitle dubbing failed.');
    } finally {
      setIsDubbing(false);
      setDubProgress('');
    }
  };

  const handleDownloadFormat = (format: SubtitleExportFormat) => {
    const out = exportSubtitles(cues, format, languageMode);
    const blob = new Blob([out.content], { type: out.mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `kirivoice-subtitles.${out.extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopySrt = async () => {
    const text = cuesToSrt(cues, languageMode);
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <section
        aria-label="Audio Source and Subtitle Transcription"
        className="rounded-2xl border border-slate-200 bg-white p-6"
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Audio to Khmer Subtitle Translator
                </h2>
                <p className="text-sm text-slate-500">
                  Transcribe speech into millisecond-accurate Khmer and bilingual SRT cues.
                </p>
              </div>
              {detectedLanguage && (
                <span className="text-xs font-medium text-[#0F766E]">
                  Detected: {detectedLanguage}
                </span>
              )}
            </div>

            <FileDropZone
              allowedKinds={['audio', 'video', 'subtitle']}
              accept="audio/*,video/*,.srt,.vtt"
              title="Drag & drop audio, video, or .SRT / .VTT file"
              subtitle="Supports WAV, MP3, M4A, MP4, WebM up to 18 MB, or existing subtitle files"
              browseLabel="Browse Media"
              inputAriaLabel="Upload audio, video, or subtitle file for SRT studio"
              onFileAccepted={(file, kind) => {
                if (kind === 'subtitle') {
                  handleImportSrtFile(file);
                } else {
                  setError(null);
                  setAudioFile(file);
                  setAudioDurationSec(0);
                  setCurrentTimeMs(0);
                  setIsPlaying(false);
                }
              }}
              onRejected={(reason) => setError(reason)}
            >
              {!isRecording ? (
                <button
                  type="button"
                  onClick={startRecording}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Mic className="h-4 w-4 text-slate-600" aria-hidden="true" />
                  <span>Record Mic</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="font-mono tabular-nums">
                    Stop ({recordingSec.toFixed(1)}s)
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={isLoadingDemo}
                onClick={handleLoadSampleAudio}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isLoadingDemo ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileAudio className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                )}
                <span>Load Sample Audio</span>
              </button>
            </FileDropZone>

            {audioFile && (
              <p className="text-xs text-slate-600 tabular-nums break-words">
                Active media:{' '}
                <span className="font-semibold text-slate-900 break-all">{audioFile.name}</span>
                {` · ${(audioFile.size / 1024).toFixed(0)} KB`}
                {audioDurationSec > 0 ? ` · ${audioDurationSec.toFixed(1)}s` : ''}
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="srt-source-lang"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Spoken Source Language
                </label>
                <select
                  id="srt-source-lang"
                  value={sourceLanguage}
                  onChange={(e) => setSourceLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  <option value="auto">Auto-Detect Spoken Language</option>
                  <option value="English">English</option>
                  <option value="Khmer">Khmer (ភាសាខ្មែរ)</option>
                  <option value="French">French</option>
                  <option value="Thai">Thai</option>
                  <option value="Chinese">Chinese</option>
                  <option value="Japanese">Japanese</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="srt-target-lang"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Target Subtitle Translation
                </label>
                <select
                  id="srt-target-lang"
                  value={targetLanguage}
                  onChange={(e) => setTargetLanguage(e.target.value as 'km' | 'en')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  <option value="km">Khmer (ភាសាខ្មែរ)</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isTranscribing}
                onClick={handleTranscribe}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-70 whitespace-nowrap shrink-0"
              >
                {isTranscribing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Transcribing &amp; Translating...</span>
                  </>
                ) : (
                  <>
                    <Captions className="h-4 w-4" aria-hidden="true" />
                    <span>Transcribe &amp; Translate to SRT</span>
                  </>
                )}
              </button>

              {cues.length === 0 && (
                <button
                  type="button"
                  onClick={() => onChangeCues(SAMPLE_PRESET_CUES)}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-4"
                >
                  Or load sample bilingual cues to edit
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 min-w-0 space-y-3">
            <div className="flex flex-col justify-between rounded-xl bg-slate-900 p-5 text-white min-h-[200px]">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Live Subtitle Monitor</span>
                <span className="font-mono tabular-nums">
                  {formatSrtTime(currentTimeMs)}
                </span>
              </div>

              <div className="my-4 text-center space-y-1.5">
                {activeCue ? (
                  <p className="khmer-text text-base font-medium leading-relaxed text-white">
                    {renderCueText(activeCue, languageMode)
                      .split('\n')
                      .map((line, idx) => (
                        <span key={idx} className="block">
                          {line}
                        </span>
                      ))}
                  </p>
                ) : (
                  <p className="text-sm text-slate-400">
                    {cues.length > 0
                      ? 'Press play or click a subtitle cue below to preview timing.'
                      : 'Subtitle preview will appear here after transcription.'}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-800 pt-3">
                {audioObjectUrl ? (
                  <>
                    <audio
                      ref={audioRef}
                      src={audioObjectUrl}
                      onLoadedMetadata={(e) =>
                        setAudioDurationSec(e.currentTarget.duration || 0)
                      }
                      onTimeUpdate={(e) =>
                        setCurrentTimeMs(Math.round(e.currentTarget.currentTime * 1000))
                      }
                      onEnded={() => setIsPlaying(false)}
                    />
                    <button
                      type="button"
                      onClick={toggleAudioPlay}
                      className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                    >
                      {isPlaying ? (
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{isPlaying ? 'Pause Media' : 'Play Media'}</span>
                    </button>
                    <span className="font-mono text-xs text-slate-300 tabular-nums">
                      {audioDurationSec.toFixed(1)}s
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-slate-400">
                    No audio loaded in player
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 border-t border-slate-200 pt-5">
          <InteractiveWaveformTimeline
            audioFile={audioFile}
            cues={cues}
            languageMode={languageMode}
            currentTimeMs={currentTimeMs}
            durationMs={Math.round(audioDurationSec * 1000)}
            isPlaying={isPlaying}
            hasAudio={Boolean(audioObjectUrl)}
            onTogglePlay={toggleAudioPlay}
            onSeekMs={seekToMs}
            onSelectCue={(cue) => setSelectedCueId(cue.id)}
            onUpdateCueTime={(cueId, patch) => updateCueField(cueId, patch)}
            selectedCueId={selectedCueId}
          />
        </div>
      </section>

      <section
        aria-label="Subtitle Cue Editor and Exports"
        className="rounded-2xl border border-slate-200 bg-white p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-base font-bold text-slate-900">
              Subtitle Cues ({cues.length})
            </h2>

            <div
              role="group"
              aria-label="Subtitle text display mode"
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
            >
              {(
                [
                  { id: 'km', label: 'Khmer' },
                  { id: 'bilingual', label: 'Bilingual' },
                  { id: 'en', label: 'Original' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeLanguageMode(m.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    languageMode === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={srtInputRef}
              type="file"
              accept=".srt,.vtt,.txt"
              onChange={(e) => handleImportSrtFile(e.target.files?.[0])}
              className="sr-only"
              aria-label="Import existing SRT subtitle file"
            />
            <button
              type="button"
              onClick={() => srtInputRef.current?.click()}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Import .SRT
            </button>

            <button
              type="button"
              disabled={cues.length === 0}
              onClick={() => onChangeCues(shiftCuesTiming(cues, -250))}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50 tabular-nums"
              title="Shift all cues earlier by 250ms"
            >
              -250ms
            </button>
            <button
              type="button"
              disabled={cues.length === 0}
              onClick={() => onChangeCues(shiftCuesTiming(cues, 250))}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50 tabular-nums"
              title="Shift all cues later by 250ms"
            >
              +250ms
            </button>

            <button
              type="button"
              onClick={handleAddCue}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Cue</span>
            </button>

            <button
              type="button"
              disabled={cues.length === 0 || isDubbing}
              onClick={handleDubSubtitles}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isDubbing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>{dubProgress || 'Dubbing...'}</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dub Cues to Khmer Audio</span>
                </>
              )}
            </button>

            {onOpenSrtToSpeech && cues.length > 0 && (
              <button
                type="button"
                onClick={onOpenSrtToSpeech}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#0F766E] hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Open in SRT to Speech
              </button>
            )}
          </div>
        </div>

        {dubbedTrackBase64 && (
          <div className="mt-4">
            <WaveformPlayer
              audioBase64={dubbedTrackBase64}
              mimeType="audio/wav"
              title={`Synchronized Khmer Dubbing Track (${activeVoice.name})`}
              subtitle="Merged at exact SRT millisecond timestamps · 24kHz WAV"
              downloadFileName="kirivoice-dubbed-track.wav"
              cues={cues}
              languageMode={languageMode}
            />
          </div>
        )}

        {cues.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              No subtitle cues generated yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Upload or record audio above and click &ldquo;Transcribe &amp; Translate to SRT&rdquo;, or import an existing .srt file.
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-200">
            {cues.map((cue, idx) => {
              const metrics = computeCueMetrics(cue, languageMode);
              const isActive = activeCue?.id === cue.id || selectedCueId === cue.id;
              return (
                <div
                  key={cue.id}
                  onClick={() => setSelectedCueId(cue.id)}
                  className={`py-4 px-3 rounded-lg transition-colors ${
                    isActive ? 'bg-[#0F766E]/[0.05]' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 items-start">
                    <div className="lg:col-span-3 min-w-0 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                          #{cue.index}
                        </span>
                        <input
                          type="text"
                          value={cue.speaker}
                          aria-label={`Speaker for cue ${cue.index}`}
                          onChange={(e) =>
                            updateCueField(cue.id, { speaker: e.target.value })
                          }
                          className="w-28 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-[#0F766E] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            seekAndPlay(cue.startMs, cue.id);
                          }}
                          aria-label={`Play cue ${cue.index}`}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-[#0F766E]"
                        >
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          key={`${cue.id}-start-${cue.startMs}`}
                          type="text"
                          aria-label={`Start time for cue ${cue.index}`}
                          defaultValue={formatSrtTime(cue.startMs)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          onBlur={(e) =>
                            updateCueField(cue.id, {
                              startMs: parseTimecodeToMs(e.target.value),
                            })
                          }
                          className="w-[106px] rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-700 tabular-nums focus:border-[#0F766E] focus:outline-none"
                        />
                        <span className="text-xs text-slate-400">→</span>
                        <input
                          key={`${cue.id}-end-${cue.endMs}`}
                          type="text"
                          aria-label={`End time for cue ${cue.index}`}
                          defaultValue={formatSrtTime(cue.endMs)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          onBlur={(e) =>
                            updateCueField(cue.id, {
                              endMs: parseTimecodeToMs(e.target.value),
                            })
                          }
                          className="w-[106px] rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-700 tabular-nums focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {metrics.durationSec}s · {metrics.cps} CPS
                        {metrics.isFastReading ? ' · Fast reading' : ''}
                      </p>
                    </div>

                    <div className="lg:col-span-7 min-w-0 space-y-2">
                      <div>
                        <label htmlFor={`cue-km-${cue.id}`} className="sr-only">
                          Khmer subtitle text for cue {cue.index}
                        </label>
                        <textarea
                          id={`cue-km-${cue.id}`}
                          rows={2}
                          value={cue.translatedText}
                          onChange={(e) =>
                            updateCueField(cue.id, {
                              translatedText: e.target.value,
                            })
                          }
                          className="khmer-text w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor={`cue-src-${cue.id}`} className="sr-only">
                          Source text for cue {cue.index}
                        </label>
                        <input
                          id={`cue-src-${cue.id}`}
                          type="text"
                          value={cue.sourceText}
                          onChange={(e) =>
                            updateCueField(cue.id, {
                              sourceText: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs text-slate-700 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="lg:col-span-2 min-w-0 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeCues(splitCueAtMidpoint(cues, cue.id))
                        }
                        aria-label={`Split cue ${cue.index} in half`}
                        title="Split cue"
                        className="rounded-md p-2 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                      >
                        <Scissors className="h-4 w-4" aria-hidden="true" />
                      </button>

                      {idx < cues.length - 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeCues(mergeCueWithNext(cues, cue.id))
                          }
                          aria-label={`Merge cue ${cue.index} with next cue`}
                          title="Merge with next"
                          className="rounded-md p-2 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                        >
                          <GitMerge className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          onChangeCues(
                            reindexCues(cues.filter((item) => item.id !== cue.id))
                          )
                        }
                        aria-label={`Delete cue ${cue.index}`}
                        title="Delete cue"
                        className="rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {cues.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <span className="text-xs font-medium text-slate-500">
              Export Subtitles (
              {languageMode === 'km'
                ? 'Khmer Only'
                : languageMode === 'bilingual'
                  ? 'Khmer + Original'
                  : 'Original Only'}
              )
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopySrt}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copied ? 'Copied SRT' : 'Copy SRT'}</span>
              </button>

              {(['srt', 'vtt', 'ass', 'txt', 'json'] as SubtitleExportFormat[]).map(
                (fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => handleDownloadFormat(fmt)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-medium text-slate-800 hover:bg-slate-100"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    <span>.{fmt}</span>
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
