import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Mic,
  Play,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { TTS_ENGINES } from '../lib/engines.ts';
import { fileToBase64 } from '../lib/audio-utils.ts';
import type { TtsEngineId, TtsGenerationResult, VoiceProfile } from '../lib/types.ts';
import FileDropZone from './FileDropZone.tsx';
import WaveformPlayer from './WaveformPlayer.tsx';

interface VoiceCloneStudioProps {
  voices: VoiceProfile[];
  onAddClonedVoice: (profile: VoiceProfile) => void;
  onDeleteClonedVoice: (id: string) => void;
  onUseVoiceInTts: (voiceId: string, engineId?: TtsEngineId) => void;
}

export default function VoiceCloneStudio({
  voices,
  onAddClonedVoice,
  onDeleteClonedVoice,
  onUseVoiceInTts,
}: VoiceCloneStudioProps) {
  const [voiceName, setVoiceName] = useState('');
  const [khmerLabel, setKhmerLabel] = useState('');
  const [engineAffinity, setEngineAffinity] = useState<TtsEngineId>('kiri-tts');
  const [sampleFile, setSampleFile] = useState<File | null>(null);
  const [sampleDurationSec, setSampleDurationSec] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<TtsGenerationResult | null>(
    null
  );
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== 'inactive'
      ) {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setSampleFile(file);
    const url = URL.createObjectURL(file);
    const audio = new Audio(url);
    audio.onloadedmetadata = () => {
      setSampleDurationSec(Number.isFinite(audio.duration) ? audio.duration : 0);
      URL.revokeObjectURL(url);
    };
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
        const file = new File([blob], 'voice-clone-recording.webm', {
          type: 'audio/webm',
        });
        setSampleFile(file);
        setSampleDurationSec(recordingSec);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSec(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 0.5);
      }, 500);
    } catch {
      setError(
        'Microphone permission is unavailable. Please upload a WAV or MP3 voice sample instead.'
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleAnalyzeAndClone = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!voiceName.trim()) {
      setError('Please enter a name for your custom cloned voice.');
      return;
    }
    if (!sampleFile) {
      setError(
        'Please record or upload a reference audio sample (5–30 seconds recommended).'
      );
      return;
    }
    if (sampleFile.size > 15 * 1024 * 1024) {
      setError('Reference voice sample must be under 15 MB.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const audioBase64 = await fileToBase64(sampleFile);
      const response = await fetch('/api/voice-clone/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: sampleFile.type || 'audio/wav',
          voiceName: voiceName.trim(),
          khmerLabel: khmerLabel.trim(),
          engineAffinity,
          durationSec: sampleDurationSec,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Voice cloning analysis failed.');
      }

      const profile = data.profile as VoiceProfile;
      onAddClonedVoice(profile);
      setSuccessMsg(
        `Cloned voice "${profile.name}" saved to your Voice Library.`
      );
      setVoiceName('');
      setKhmerLabel('');
      setSampleFile(null);
      setSampleDurationSec(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to analyze voice sample.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handlePreviewVoice = async (voice: VoiceProfile) => {
    setError(null);
    setPreviewingVoiceId(voice.id);
    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: voice.sampleText,
          engineId: voice.engineAffinity || 'kiri-tts',
          voiceProfile: voice,
          speedRate: 1.0,
          includeRomanization: false,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to synthesize voice preview.');
      }
      setPreviewResult(data as TtsGenerationResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice preview failed.');
    } finally {
      setPreviewingVoiceId(null);
    }
  };

  const cloningEngines = TTS_ENGINES.filter((e) => e.supportsCloning);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      <section
        aria-label="Create Custom Cloned Voice"
        className="lg:col-span-7 min-w-0 rounded-2xl border border-slate-200 bg-white p-6"
      >
        <div className="border-b border-slate-200 pb-4">
          <h2 className="font-display text-lg font-bold text-slate-900">
            Custom Voice Cloning
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Record or upload a 5–30 second reference sample to extract pitch register, cadence, and timbre conditioning for Khmer TTS.
          </p>
        </div>

        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="clone-voice-name"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Voice Profile Name
              </label>
              <input
                id="clone-voice-name"
                type="text"
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                placeholder="e.g. Sokha Studio Narrator"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
              />
            </div>

            <div>
              <label
                htmlFor="clone-khmer-label"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Khmer Label (optional)
              </label>
              <input
                id="clone-khmer-label"
                type="text"
                value={khmerLabel}
                onChange={(e) => setKhmerLabel(e.target.value)}
                placeholder="ឧ. សុខា — អ្នកនិទាន"
                className="khmer-text w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="clone-engine-select"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Target Voice Cloning Model
            </label>
            <select
              id="clone-engine-select"
              value={engineAffinity}
              onChange={(e) => setEngineAffinity(e.target.value as TtsEngineId)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
            >
              {cloningEngines.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.name} ({eng.architecture})
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg bg-slate-50 px-4 py-3.5">
            <p className="text-xs font-semibold text-slate-600">
              Recommended Calibration Reading Script
            </p>
            <p className="khmer-text mt-1.5 text-sm text-slate-800">
              សួស្តី! ខ្ញុំកំពុងថតសំឡេងគំរូសម្រាប់ប្រព័ន្ធបញ្ញាសិប្បនិម្មិត KiriVoice Studio ដើម្បីបង្កើតសំឡេងនិយាយភាសាខ្មែរដ៏ច្បាស់លាស់ និងធម្មជាតិ។
            </p>
            <p className="mt-1 text-xs text-slate-500">
              &ldquo;Hello! I am recording a voice sample for KiriVoice Studio to synthesize clear, natural Khmer speech.&rdquo;
            </p>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 mb-2">
              Reference Voice Sample
            </span>
            <FileDropZone
              allowedKinds={['audio', 'video']}
              accept="audio/*"
              title="Drag & drop a 5–30s reference voice sample"
              subtitle="Supports WAV, MP3, M4A, or WebM under 15 MB"
              browseLabel="Browse Audio Sample"
              inputAriaLabel="Upload reference voice audio file"
              onFileAccepted={(file) => handleFileChange(file)}
              onRejected={(reason) => setError(reason)}
            >
              {!isRecording ? (
                <button
                  type="button"
                  onClick={startRecording}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Mic className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                  <span>Record Microphone</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                >
                  <span
                    className="h-2 w-2 rounded-full bg-white animate-pulse"
                    aria-hidden="true"
                  />
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="font-mono tabular-nums">
                    Stop ({recordingSec.toFixed(1)}s)
                  </span>
                </button>
              )}
            </FileDropZone>

            {sampleFile && (
              <p className="mt-2.5 text-xs text-slate-600 tabular-nums break-words">
                Selected sample:{' '}
                <span className="font-semibold text-slate-900 break-all">
                  {sampleFile.name}
                </span>
                {sampleDurationSec > 0
                  ? ` · ${sampleDurationSec.toFixed(1)}s`
                  : ''}
                {` · ${(sampleFile.size / 1024).toFixed(0)} KB`}
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            >
              <Check className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="border-t border-slate-200 pt-5 flex justify-end">
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={handleAnalyzeAndClone}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-70 whitespace-nowrap shrink-0"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Extracting Voice DNA...</span>
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Analyze &amp; Clone Voice</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      <aside
        aria-label="Saved Voice Profiles"
        className="lg:col-span-5 min-w-0 space-y-6"
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="font-display text-base font-bold text-slate-900">
              Voice Library
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {voices.length} profiles ({voices.filter((v) => v.isCloned).length}{' '}
              cloned)
            </span>
          </div>

          <div className="mt-3 divide-y divide-slate-200">
            {voices.map((voice) => {
              const isPreviewing = previewingVoiceId === voice.id;
              return (
                <div key={voice.id} className="py-3.5 first:pt-1 last:pb-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {voice.name}
                      </p>
                      <p className="khmer-text text-xs text-slate-600 truncate">
                        {voice.khmerLabel}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {voice.isCloned ? 'Custom Clone' : 'Built-in'} ·{' '}
                        {voice.gender} · {voice.pitchHint} · {voice.cadenceHint}
                      </p>
                    </div>

                    {voice.isCloned && (
                      <button
                        type="button"
                        onClick={() => onDeleteClonedVoice(voice.id)}
                        aria-label={`Delete cloned voice ${voice.name}`}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">
                    {voice.tone}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => handlePreviewVoice(voice)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                    >
                      {isPreviewing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Test Voice</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUseVoiceInTts(voice.id, voice.engineAffinity)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#0F766E]/10 px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/15 whitespace-nowrap shrink-0"
                    >
                      <span>Use in Speech Studio</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {previewResult && (
          <WaveformPlayer
            audioBase64={previewResult.audioBase64}
            mimeType={previewResult.mimeType}
            title={`Voice Preview — ${previewResult.voiceName}`}
            subtitle={`${previewResult.durationSec}s · 24kHz WAV`}
            downloadFileName={`preview-${previewResult.voiceName.toLowerCase().replace(/\s+/g, '-')}.wav`}
          />
        )}
      </aside>
    </div>
  );
}
