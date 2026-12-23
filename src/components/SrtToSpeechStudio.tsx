import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Languages,
  Loader2,
  Play,
  Square,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react';
import { TTS_ENGINES } from '../lib/engines.ts';
import {
  analyzeCueTimingFit,
  base64ToUint8,
  concatenateWavClipsWithGap,
  mergeTimedWavClips,
  parseWavHeader,
  uint8ToBase64,
} from '../lib/audio-utils.ts';
import {
  extractUniqueSpeakers,
  formatSrtTime,
  parseSrtText,
  reindexCues,
  SAMPLE_SRT_SCRIPT,
} from '../lib/subtitle-utils.ts';
import { buildCueCacheKey } from '../lib/rate-limit-utils.ts';
import type {
  CustomEndpointConfig,
  SrtSpeechTextSource,
  SrtSpeechTimingMode,
  SrtToSpeechResult,
  SubtitleCue,
  TtsEngineId,
  VoiceProfile,
} from '../lib/types.ts';
import FileDropZone from './FileDropZone.tsx';
import WaveformPlayer from './WaveformPlayer.tsx';

interface SrtToSpeechStudioProps {
  cues: SubtitleCue[];
  onChangeCues: (next: SubtitleCue[]) => void;
  voices: VoiceProfile[];
  selectedEngineId: TtsEngineId;
  onSelectEngineId: (id: TtsEngineId) => void;
  selectedVoiceId: string;
  onSelectVoiceId: (id: string) => void;
  customEndpoints: Record<string, CustomEndpointConfig>;
  srtSpeechResult: SrtToSpeechResult | null;
  onSrtSpeechResult: (result: SrtToSpeechResult | null) => void;
  onGoToClone: () => void;
}

function resolveDefaultVoiceForSpeaker(
  speakerName: string,
  voices: VoiceProfile[],
  fallbackVoiceId: string
): string {
  const normalized = speakerName.trim().toLowerCase();
  if (normalized) {
    const matched = voices.find((v) =>
      v.name.toLowerCase().includes(normalized)
    );
    if (matched) return matched.id;
  }
  return voices.some((v) => v.id === fallbackVoiceId)
    ? fallbackVoiceId
    : (voices[0]?.id ?? '');
}

export default function SrtToSpeechStudio({
  cues,
  onChangeCues,
  voices,
  selectedEngineId,
  onSelectEngineId,
  selectedVoiceId,
  onSelectVoiceId,
  customEndpoints,
  srtSpeechResult,
  onSrtSpeechResult,
  onGoToClone,
}: SrtToSpeechStudioProps) {
  const [rawSrtDraft, setRawSrtDraft] = useState('');
  const [showRawEditor, setShowRawEditor] = useState(false);
  const [textSource, setTextSource] = useState<SrtSpeechTextSource>('km');
  const [timingMode, setTimingMode] = useState<SrtSpeechTimingMode>('srt-timed');
  const [sequentialGapMs, setSequentialGapMs] = useState(250);
  const [speedRate, setSpeedRate] = useState(1.0);
  const [styleOverride, setStyleOverride] = useState('');
  const [speakerVoiceMap, setSpeakerVoiceMap] = useState<Record<string, string>>({});

  const [cueClips, setCueClips] = useState<
    Record<string, { base64: string; durationMs: number; cacheKey: string }>
  >({});
  const [synthesizingCueId, setSynthesizingCueId] = useState<string | null>(null);
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [isTranslating, setIsTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playingCueId, setPlayingCueId] = useState<string | null>(null);

  const cancelRef = useRef(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const uniqueSpeakers = useMemo(() => extractUniqueSpeakers(cues), [cues]);

  const activeEngine =
    TTS_ENGINES.find((e) => e.id === selectedEngineId) ?? TTS_ENGINES[0];

  const endpointCfg = customEndpoints[selectedEngineId] ?? {
    enabled: false,
    endpointUrl: '',
  };

  const getVoiceForSpeaker = (speakerName: string): VoiceProfile => {
    const key = speakerName.trim() || 'Speaker 1';
    const mappedId =
      speakerVoiceMap[key] ||
      resolveDefaultVoiceForSpeaker(key, voices, selectedVoiceId);
    return (
      voices.find((v) => v.id === mappedId) ??
      voices.find((v) => v.id === selectedVoiceId) ??
      voices[0]
    );
  };

  const synthesizedDurationsMs = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, clip] of Object.entries(cueClips)) {
      out[id] = clip.durationMs;
    }
    return out;
  }, [cueClips]);

  const timingFit = useMemo(
    () => analyzeCueTimingFit(cues, synthesizedDurationsMs),
    [cues, synthesizedDurationsMs]
  );

  const fitByCueId = useMemo(() => {
    const map = new Map<string, (typeof timingFit.items)[number]>();
    for (const item of timingFit.items) {
      map.set(item.cueId, item);
    }
    return map;
  }, [timingFit]);

  const getCueSpokenText = (cue: SubtitleCue): string => {
    if (textSource === 'en') {
      return (cue.sourceText || cue.translatedText).trim();
    }
    return (cue.translatedText || cue.sourceText).trim();
  };

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPlayingCueId(null);
  };

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const playBase64Audio = (base64: string, cueId: string) => {
    stopPreviewAudio();
    const bytes = base64ToUint8(base64);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    const audio = new Audio(url);
    previewAudioRef.current = audio;
    setPlayingCueId(cueId);
    audio.onended = () => {
      setPlayingCueId(null);
    };
    audio.play().catch(() => {
      setPlayingCueId(null);
    });
  };

  const synthesizeSingleCueApi = async (
    cue: SubtitleCue
  ): Promise<{ base64: string; bytes: Uint8Array; durationMs: number; cacheKey: string }> => {
    const text = getCueSpokenText(cue);
    if (!text) {
      throw new Error(`Cue #${cue.index} has no text to synthesize.`);
    }
    const voiceProfile = getVoiceForSpeaker(cue.speaker);
    const cacheKey = buildCueCacheKey({
      cueText: text,
      engineId: selectedEngineId,
      voiceId: voiceProfile.id,
      speedRate,
      styleOverride,
    });

    const cached = cueClips[cue.id];
    if (cached && cached.cacheKey === cacheKey) {
      return {
        base64: cached.base64,
        bytes: base64ToUint8(cached.base64),
        durationMs: cached.durationMs,
        cacheKey,
      };
    }

    const resp = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        engineId: selectedEngineId,
        voiceProfile,
        speedRate,
        styleOverride,
        includeRomanization: false,
        customEndpointUrl: endpointCfg.enabled ? endpointCfg.endpointUrl : '',
      }),
    });
    const data = await resp.json();

    if (!resp.ok) {
      throw new Error(data.error || `Failed to synthesize cue #${cue.index}.`);
    }

    const wavBytes = base64ToUint8(data.audioBase64);
    let durationMs = Math.round(Number(data.durationSec ?? 0) * 1000);
    if (durationMs <= 0) {
      try {
        durationMs = Math.round(parseWavHeader(wavBytes).durationSec * 1000);
      } catch {
        durationMs = 1000;
      }
    }
    return {
      base64: data.audioBase64 as string,
      bytes: wavBytes,
      durationMs,
      cacheKey,
    };
  };

  const handleLoadSampleSrt = () => {
    setError(null);
    stopPreviewAudio();
    const parsed = parseSrtText(SAMPLE_SRT_SCRIPT);
    onChangeCues(parsed);
    setRawSrtDraft(SAMPLE_SRT_SCRIPT);
    setCueClips({});
    onSrtSpeechResult(null);
  };

  const handleApplyRawSrt = () => {
    setError(null);
    const parsed = parseSrtText(rawSrtDraft);
    if (parsed.length === 0) {
      setError(
        'Could not parse valid SRT or WebVTT cues. Check that timestamps use --> format (e.g. 00:00:01,000 --> 00:00:04,000).'
      );
      return;
    }
    stopPreviewAudio();
    onChangeCues(parsed);
    setCueClips({});
    onSrtSpeechResult(null);
    setShowRawEditor(false);
  };

  const handleUploadSrtFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const raw = await file.text();
    const parsed = parseSrtText(raw);
    if (parsed.length === 0) {
      setError('The uploaded file did not contain valid SRT or VTT subtitle blocks.');
      return;
    }
    stopPreviewAudio();
    setRawSrtDraft(raw);
    onChangeCues(parsed);
    setCueClips({});
    onSrtSpeechResult(null);
  };

  const handleTranslateToKhmer = async () => {
    if (cues.length === 0) return;
    setError(null);
    setIsTranslating(true);
    try {
      const payload = cues.map((cue) => ({
        id: cue.id,
        text: (cue.sourceText || cue.translatedText).trim(),
      }));
      const resp = await fetch('/api/srt/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cues: payload,
          targetLanguage: 'km',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Unable to translate subtitle cues to Khmer.');
      }
      const map = new Map<string, string>();
      for (const item of data.translations ?? []) {
        map.set(item.id, item.translatedText);
      }
      onChangeCues(
        cues.map((cue) => ({
          ...cue,
          translatedText: map.get(cue.id) ?? cue.translatedText,
        }))
      );
      setTextSource('km');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setIsTranslating(false);
    }
  };

  const handleSynthesizeSingleCue = async (cue: SubtitleCue) => {
    if (playingCueId === cue.id) {
      stopPreviewAudio();
      return;
    }
    if (cueClips[cue.id]) {
      playBase64Audio(cueClips[cue.id].base64, cue.id);
      return;
    }
    setError(null);
    setSynthesizingCueId(cue.id);
    cancelRef.current = false;
    try {
      const result = await synthesizeSingleCueApi(cue);
      setCueClips((prev) => ({
        ...prev,
        [cue.id]: {
          base64: result.base64,
          durationMs: result.durationMs,
          cacheKey: result.cacheKey,
        },
      }));
      playBase64Audio(result.base64, cue.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cue synthesis failed.');
    } finally {
      setSynthesizingCueId(null);
    }
  };

  const handleGenerateAllSpeech = async () => {
    if (cues.length === 0) {
      setError('Upload, paste, or load an SRT subtitle script first.');
      return;
    }

    setError(null);
    stopPreviewAudio();
    cancelRef.current = false;
    setIsGeneratingAll(true);

    const ordered = reindexCues(cues);
    const nextClipsMap: Record<
      string,
      { base64: string; durationMs: number; cacheKey: string }
    > = {};
    const orderedClips: Array<{ cue: SubtitleCue; wavBytes: Uint8Array; durationMs: number }> = [];

    try {
      for (let i = 0; i < ordered.length; i++) {
        if (cancelRef.current) break;
        const cue = ordered[i];
        const spoken = getCueSpokenText(cue);
        if (!spoken) continue;

        const voiceProfile = getVoiceForSpeaker(cue.speaker);
        const expectedKey = buildCueCacheKey({
          cueText: spoken,
          engineId: selectedEngineId,
          voiceId: voiceProfile.id,
          speedRate,
          styleOverride,
        });
        const wasCached = cueClips[cue.id]?.cacheKey === expectedKey;

        setProgressText(
          wasCached
            ? `Reusing cached cue ${i + 1} of ${ordered.length}...`
            : `Synthesizing cue ${i + 1} of ${ordered.length}...`
        );

        const synthesized = await synthesizeSingleCueApi(cue);

        nextClipsMap[cue.id] = {
          base64: synthesized.base64,
          durationMs: synthesized.durationMs,
          cacheKey: synthesized.cacheKey,
        };
        orderedClips.push({
          cue,
          wavBytes: synthesized.bytes,
          durationMs: synthesized.durationMs,
        });
      }

      if (cancelRef.current) {
        setCueClips((prev) => ({ ...prev, ...nextClipsMap }));
        return;
      }

      if (orderedClips.length === 0) {
        throw new Error('No spoken text was found inside the loaded subtitle cues.');
      }

      setCueClips(nextClipsMap);
      setProgressText('Mixing WAV audio track...');

      let finalWavBytes: Uint8Array;
      let alignedCues: SubtitleCue[] = ordered;

      if (timingMode === 'sequential') {
        const seq = concatenateWavClipsWithGap(
          orderedClips.map((c) => c.wavBytes),
          sequentialGapMs
        );
        finalWavBytes = seq.wavBytes;
        alignedCues = orderedClips.map((item, idx) => ({
          ...item.cue,
          index: idx + 1,
          startMs: seq.cueOffsetsMs[idx]?.startMs ?? item.cue.startMs,
          endMs: seq.cueOffsetsMs[idx]?.endMs ?? item.cue.endMs,
        }));
      } else {
        finalWavBytes = mergeTimedWavClips(
          orderedClips.map((item) => ({
            startMs: item.cue.startMs,
            wavBytes: item.wavBytes,
          }))
        );
      }

      const durationsRecord: Record<string, number> = {};
      for (const item of orderedClips) {
        durationsRecord[item.cue.id] = item.durationMs;
      }
      const fit = analyzeCueTimingFit(ordered, durationsRecord);

      let durationSec = 0;
      try {
        durationSec = Number(parseWavHeader(finalWavBytes).durationSec.toFixed(2));
      } catch {
        durationSec = Number((fit.totalSpeechMs / 1000).toFixed(2));
      }

      onSrtSpeechResult({
        audioBase64: uint8ToBase64(finalWavBytes),
        mimeType: 'audio/wav',
        durationSec,
        timingMode,
        engineUsed: selectedEngineId,
        synthesizedCueCount: orderedClips.length,
        overflowCount: timingMode === 'srt-timed' ? fit.overflowCount : 0,
        alignedCues,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to generate speech from SRT.'
      );
    } finally {
      setIsGeneratingAll(false);
      setProgressText('');
    }
  };

  const updateCueText = (cueId: string, nextText: string) => {
    onChangeCues(
      cues.map((c) => {
        if (c.id !== cueId) return c;
        if (textSource === 'en') {
          return { ...c, sourceText: nextText };
        }
        return { ...c, translatedText: nextText };
      })
    );
    setCueClips((prev) => {
      if (!prev[cueId]) return prev;
      const copy = { ...prev };
      delete copy[cueId];
      return copy;
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      <section
        aria-label="SRT Script Input and Speech Track"
        className="lg:col-span-8 min-w-0 space-y-6"
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-slate-900">
                SRT to Speech Synthesizer
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Convert timed .SRT or .VTT subtitles into multi-speaker Khmer voiceovers.
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {cues.length} cues · {uniqueSpeakers.length}{' '}
              {uniqueSpeakers.length === 1 ? 'speaker' : 'speakers'}
            </span>
          </div>

          <FileDropZone
            allowedKinds={['subtitle', 'text']}
            accept=".srt,.vtt,.txt"
            title="Drag & drop an .SRT or .VTT subtitle file"
            subtitle="Supports speaker tags like [Sophea] or Vannak: and bilingual lines"
            browseLabel="Browse .SRT / .VTT"
            inputAriaLabel="Upload SRT or VTT subtitle file"
            onFileAccepted={(file) => handleUploadSrtFile(file)}
            onRejected={(reason) => setError(reason)}
          >
            <button
              type="button"
              aria-expanded={showRawEditor}
              onClick={() => {
                if (!showRawEditor && cues.length > 0 && !rawSrtDraft.trim()) {
                  setRawSrtDraft(
                    cues
                      .map(
                        (c) =>
                          `${c.index}\n${formatSrtTime(c.startMs)} --> ${formatSrtTime(c.endMs)}\n[${c.speaker}] ${getCueSpokenText(c)}`
                      )
                      .join('\n\n')
                  );
                }
                setShowRawEditor((v) => !v);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileText className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span>{showRawEditor ? 'Hide Raw SRT' : 'Paste / Edit Raw SRT'}</span>
            </button>

            <button
              type="button"
              onClick={handleLoadSampleSrt}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <span>Load Sample Khmer SRT</span>
            </button>

            <button
              type="button"
              disabled={cues.length === 0 || isTranslating}
              onClick={handleTranslateToKhmer}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isTranslating ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" aria-hidden="true" />
              ) : (
                <Languages className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              )}
              <span>{isTranslating ? 'Translating...' : 'Translate Cues to Khmer'}</span>
            </button>
          </FileDropZone>

          {showRawEditor && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="raw-srt-textarea"
                  className="text-xs font-semibold text-slate-700"
                >
                  Raw SRT or WebVTT Content (supports [Speaker] tags)
                </label>
                <button
                  type="button"
                  onClick={handleApplyRawSrt}
                  className="rounded-lg bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#115E59]"
                >
                  Parse &amp; Apply SRT
                </button>
              </div>
              <textarea
                id="raw-srt-textarea"
                rows={7}
                value={rawSrtDraft}
                onChange={(e) => setRawSrtDraft(e.target.value)}
                placeholder={`1\n00:00:00,200 --> 00:00:03,400\n[Sophea] សួស្តី! សូមស្វាគមន៍មកកាន់ KiriVoice Studio។`}
                className="khmer-text w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {srtSpeechResult && (
            <div className="space-y-3 border-t border-slate-200 pt-5">
              <WaveformPlayer
                audioBase64={srtSpeechResult.audioBase64}
                mimeType={srtSpeechResult.mimeType}
                title="Synthesized SRT Speech Track"
                subtitle={`${
                  TTS_ENGINES.find((e) => e.id === srtSpeechResult.engineUsed)?.name ??
                  srtSpeechResult.engineUsed
                } · ${
                  srtSpeechResult.timingMode === 'srt-timed'
                    ? 'Time-aligned to SRT'
                    : 'Sequential narration'
                } · ${srtSpeechResult.durationSec}s · ${srtSpeechResult.synthesizedCueCount} cues`}
                downloadFileName={`kirivoice-srt-speech-${srtSpeechResult.timingMode}.wav`}
                cues={srtSpeechResult.alignedCues ?? cues}
                languageMode={textSource === 'en' ? 'en' : 'km'}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                {srtSpeechResult.overflowCount > 0 ? (
                  <p className="inline-flex items-center gap-1.5 text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {srtSpeechResult.overflowCount} cue(s) exceed their subtitle gap. Increase speaking rate or use Sequential Narration to eliminate overlaps.
                    </span>
                  </p>
                ) : (
                  <p className="inline-flex items-center gap-1.5 text-[#0F766E]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>All synthesized cues fit cleanly inside the output timeline.</span>
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <h2 className="font-display text-base font-bold text-slate-900">
              Subtitle Cues for Speech ({cues.length})
            </h2>

            <div
              role="group"
              aria-label="Spoken text source"
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
            >
              <button
                type="button"
                onClick={() => setTextSource('km')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  textSource === 'km'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Khmer / Translated
              </button>
              <button
                type="button"
                onClick={() => setTextSource('en')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  textSource === 'en'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Original Text
              </button>
            </div>
          </div>

          {cues.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">
                No SRT cues loaded yet
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Upload an .SRT or .VTT file, paste subtitle text, load the sample Khmer SRT, or transcribe audio first in the Audio to SRT tab.
              </p>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-slate-200">
              {reindexCues(cues).map((cue) => {
                const spokenText = getCueSpokenText(cue);
                const fit = fitByCueId.get(cue.id);
                const slotSec = ((cue.endMs - cue.startMs) / 1000).toFixed(1);
                const synthSec =
                  fit && fit.synthesizedMs > 0
                    ? (fit.synthesizedMs / 1000).toFixed(1)
                    : null;
                const isThisBusy = synthesizingCueId === cue.id;
                const isThisPlaying = playingCueId === cue.id;
                const assignedVoice = getVoiceForSpeaker(cue.speaker);

                return (
                  <div key={cue.id} className="py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                          #{cue.index}
                        </span>
                        <span className="font-mono text-xs text-slate-600 tabular-nums">
                          {formatSrtTime(cue.startMs)} → {formatSrtTime(cue.endMs)}
                        </span>
                        <input
                          type="text"
                          value={cue.speaker}
                          aria-label={`Speaker name for cue ${cue.index}`}
                          onChange={(e) =>
                            onChangeCues(
                              cues.map((item) =>
                                item.id === cue.id
                                  ? { ...item, speaker: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="w-28 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                        />
                        <span className="text-xs text-slate-400 truncate">
                          Voice: {assignedVoice.name.split(' ')[0]}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            fit && !fit.fitsSlot
                              ? 'font-semibold text-amber-700'
                              : synthSec
                                ? 'text-[#0F766E]'
                                : 'text-slate-500'
                          }`}
                        >
                          {synthSec
                            ? fit && !fit.fitsSlot
                              ? `${synthSec}s / ${slotSec}s (+${(fit.overflowMs / 1000).toFixed(1)}s overrun)`
                              : `${synthSec}s / ${slotSec}s fit`
                            : `${slotSec}s window`}
                        </span>

                        <button
                          type="button"
                          disabled={isThisBusy || isGeneratingAll || !spokenText}
                          onClick={() => handleSynthesizeSingleCue(cue)}
                          aria-label={
                            isThisPlaying
                              ? `Stop cue ${cue.index} preview`
                              : `Synthesize and play cue ${cue.index}`
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {isThisBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : isThisPlaying ? (
                            <Square className="h-3 w-3 text-[#0F766E]" aria-hidden="true" />
                          ) : (
                            <Play className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                          )}
                          <span>
                            {isThisPlaying
                              ? 'Stop'
                              : cueClips[cue.id]
                                ? 'Play'
                                : 'Test Cue'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onChangeCues(
                              reindexCues(cues.filter((item) => item.id !== cue.id))
                            )
                          }
                          aria-label={`Remove cue ${cue.index}`}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor={`srt-tts-text-${cue.id}`} className="sr-only">
                        Spoken text for cue {cue.index}
                      </label>
                      <textarea
                        id={`srt-tts-text-${cue.id}`}
                        rows={2}
                        value={
                          textSource === 'en' ? cue.sourceText : cue.translatedText
                        }
                        onChange={(e) => updateCueText(cue.id, e.target.value)}
                        className="khmer-text w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <aside
        aria-label="SRT Speech Synthesis Settings"
        className="lg:col-span-4 min-w-0 space-y-6"
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="font-display text-base font-bold text-slate-900">
              Timing &amp; Speech Engine
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {activeEngine.name} · {activeEngine.architecture}
            </p>
          </div>

          <div>
            <label
              htmlFor="srt-tts-engine-select"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              TTS Model
            </label>
            <select
              id="srt-tts-engine-select"
              value={selectedEngineId}
              onChange={(e) => onSelectEngineId(e.target.value as TtsEngineId)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
            >
              {TTS_ENGINES.map((engine) => (
                <option key={engine.id} value={engine.id}>
                  {engine.name} ({engine.languageFocus})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-600">
              Output Timing Mode
            </span>
            <div className="space-y-1.5" role="radiogroup" aria-label="Output Timing Mode">
              <button
                type="button"
                role="radio"
                aria-checked={timingMode === 'srt-timed'}
                onClick={() => setTimingMode('srt-timed')}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  timingMode === 'srt-timed'
                    ? 'border-[#0F766E] bg-[#0F766E]/[0.05]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-semibold text-slate-900">
                  Preserve SRT Timestamps
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Places each cue at its exact SRT start millisecond for video dubbing.
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={timingMode === 'sequential'}
                onClick={() => setTimingMode('sequential')}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  timingMode === 'sequential'
                    ? 'border-[#0F766E] bg-[#0F766E]/[0.05]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-semibold text-slate-900">
                  Sequential Narration
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Joins cues back-to-back with uniform pauses so nothing ever overlaps.
                </p>
              </button>
            </div>
          </div>

          {timingMode === 'sequential' && (
            <div>
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                <label htmlFor="srt-gap-range">Pause Between Cues</label>
                <span className="font-mono tabular-nums">{sequentialGapMs} ms</span>
              </div>
              <input
                id="srt-gap-range"
                type="range"
                min={0}
                max={1000}
                step={50}
                value={sequentialGapMs}
                onChange={(e) => setSequentialGapMs(Number(e.target.value))}
                className="w-full accent-[#0F766E]"
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
              <label htmlFor="srt-speed-range">Speaking Rate</label>
              <span className="font-mono tabular-nums">{speedRate.toFixed(2)}x</span>
            </div>
            <input
              id="srt-speed-range"
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              value={speedRate}
              onChange={(e) => setSpeedRate(Number(e.target.value))}
              className="w-full accent-[#0F766E]"
            />
          </div>

          <div>
            <label
              htmlFor="srt-style-override"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Voiceover Direction (optional)
            </label>
            <input
              id="srt-style-override"
              type="text"
              value={styleOverride}
              onChange={(e) => setStyleOverride(e.target.value)}
              placeholder="e.g. Clear documentary voiceover"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
            />
          </div>

          <div className="pt-1 space-y-2">
            <button
              type="button"
              disabled={cues.length === 0 || isGeneratingAll}
              onClick={handleGenerateAllSpeech}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isGeneratingAll ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{progressText || 'Synthesizing SRT...'}</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  <span>Generate Speech from SRT</span>
                </>
              )}
            </button>

            {isGeneratingAll && (
              <button
                type="button"
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel Synthesis
              </button>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
              <Users className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>Speaker Voice Mapping</span>
            </h2>
            <button
              type="button"
              onClick={onGoToClone}
              className="text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
            >
              + Clone Voice
            </button>
          </div>

          <div>
            <label
              htmlFor="srt-default-voice"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Default Fallback Voice
            </label>
            <select
              id="srt-default-voice"
              value={selectedVoiceId}
              onChange={(e) => onSelectVoiceId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} {v.isCloned ? '(Cloned)' : `(${v.gender})`}
                </option>
              ))}
            </select>
          </div>

          {uniqueSpeakers.length > 0 && (
            <div className="space-y-3 border-t border-slate-200 pt-3">
              <p className="text-xs font-medium text-slate-600">
                Detected SRT Speakers ({uniqueSpeakers.length})
              </p>
              {uniqueSpeakers.map((speaker) => {
                const resolvedVoice = getVoiceForSpeaker(speaker);
                return (
                  <div key={speaker} className="space-y-1">
                    <label
                      htmlFor={`speaker-map-${speaker}`}
                      className="block text-xs font-semibold text-slate-800"
                    >
                      {speaker}
                    </label>
                    <select
                      id={`speaker-map-${speaker}`}
                      value={resolvedVoice.id}
                      onChange={(e) =>
                        setSpeakerVoiceMap((prev) => ({
                          ...prev,
                          [speaker]: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                    >
                      {voices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} {v.isCloned ? '(Cloned)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
