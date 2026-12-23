import { useRef, useState } from 'react';
import {
  ArrowRight,
  Captions,
  ChevronDown,
  ChevronUp,
  Loader2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import { KHMER_SAMPLE_SCRIPTS, TTS_ENGINES } from '../lib/engines.ts';
import { base64ToUint8 } from '../lib/audio-utils.ts';
import {
  classifyDroppedFile,
  extractTextForTtsFromFile,
} from '../lib/file-drop-utils.ts';
import type {
  CustomEndpointConfig,
  TtsEngineId,
  TtsGenerationResult,
  VoiceProfile,
} from '../lib/types.ts';
import WaveformPlayer from './WaveformPlayer.tsx';

interface TtsStudioProps {
  voices: VoiceProfile[];
  selectedEngineId: TtsEngineId;
  onSelectEngineId: (id: TtsEngineId) => void;
  selectedVoiceId: string;
  onSelectVoiceId: (id: string) => void;
  customEndpoints: Record<string, CustomEndpointConfig>;
  onUpdateCustomEndpoint: (engineId: TtsEngineId, config: CustomEndpointConfig) => void;
  ttsResult: TtsGenerationResult | null;
  onTtsResult: (res: TtsGenerationResult) => void;
  onSendAudioToSrt: (file: File) => void;
  onGoToClone: () => void;
}

export default function TtsStudio({
  voices,
  selectedEngineId,
  onSelectEngineId,
  selectedVoiceId,
  onSelectVoiceId,
  customEndpoints,
  onUpdateCustomEndpoint,
  ttsResult,
  onTtsResult,
  onSendAudioToSrt,
  onGoToClone,
}: TtsStudioProps) {
  const [text, setText] = useState(KHMER_SAMPLE_SCRIPTS[0].text);
  const [styleOverride, setStyleOverride] = useState('');
  const [speedRate, setSpeedRate] = useState(1.0);
  const [includeRomanization, setIncludeRomanization] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showEndpointConfig, setShowEndpointConfig] = useState(false);
  const [isDraggingScript, setIsDraggingScript] = useState(false);
  const scriptDragDepthRef = useRef(0);

  const activeEngine =
    TTS_ENGINES.find((e) => e.id === selectedEngineId) ?? TTS_ENGINES[0];
  const activeVoice =
    voices.find((v) => v.id === selectedVoiceId) ?? voices[0];
  const endpointCfg = customEndpoints[selectedEngineId] ?? {
    enabled: false,
    endpointUrl: '',
  };

  const estimatedWords = text.trim() ? text.trim().split(/\s+/).length : 0;
  const charCount = text.length;

  const handleSynthesize = async () => {
    setError(null);
    setStatusMessage(null);
    if (!text.trim()) {
      setError('Enter Khmer or bilingual text before generating speech.');
      return;
    }

    setIsGenerating(true);
    setStatusMessage('Synthesizing open-source audio...');
    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          engineId: selectedEngineId,
          voiceProfile: activeVoice,
          speedRate,
          styleOverride,
          includeRomanization,
          customEndpointUrl: endpointCfg.enabled ? endpointCfg.endpointUrl : '',
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to synthesize speech.');
      }
      onTtsResult(data as TtsGenerationResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate speech.');
    } finally {
      setIsGenerating(false);
      setStatusMessage(null);
    }
  };

  const handleSendToSrt = () => {
    if (!ttsResult) return;
    const bytes = base64ToUint8(ttsResult.audioBase64);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const file = new File([copy.buffer], `kirivoice-${ttsResult.engineUsed}.wav`, {
      type: 'audio/wav',
    });
    onSendAudioToSrt(file);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      <section
        aria-label="Khmer Text-to-Speech Editor"
        className="lg:col-span-8 min-w-0 rounded-2xl border border-slate-200 bg-white p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Khmer Speech Script
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {activeEngine.name} · {activeVoice.name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {KHMER_SAMPLE_SCRIPTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  setText(sample.text);
                  onSelectEngineId(sample.recommendedEngine);
                  setError(null);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-2">
            <label
              htmlFor="khmer-tts-input"
              className="text-sm font-medium text-slate-700"
            >
              Khmer or Bilingual Text Input
            </label>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500 tabular-nums">
              <span>{charCount} / 4,000 chars</span>
              <span aria-hidden="true">·</span>
              <span>{estimatedWords} segments</span>
              {text.length > 0 && (
                <button
                  type="button"
                  onClick={() => setText('')}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>

          <div
            data-testid="tts-script-dropzone"
            data-dragging={isDraggingScript ? 'true' : 'false'}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              scriptDragDepthRef.current += 1;
              setIsDraggingScript(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              scriptDragDepthRef.current = Math.max(
                0,
                scriptDragDepthRef.current - 1
              );
              if (scriptDragDepthRef.current === 0) {
                setIsDraggingScript(false);
              }
            }}
            onDrop={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              scriptDragDepthRef.current = 0;
              setIsDraggingScript(false);
              const file = e.dataTransfer?.files?.[0];
              if (!file) return;
              const check = classifyDroppedFile(file, ['text', 'subtitle']);
              if (!check.accepted) {
                setError(
                  check.reason ||
                    'Drop a .TXT, .SRT, or .VTT file to load text.'
                );
                return;
              }
              const raw = await file.text();
              const extracted = extractTextForTtsFromFile(file.name, raw);
              if (!extracted) {
                setError(`"${file.name}" did not contain readable text.`);
                return;
              }
              setError(null);
              setText(extracted.slice(0, 4000));
            }}
            className="relative"
          >
            <textarea
              id="khmer-tts-input"
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="សរសេរអត្ថបទភាសាខ្មែរ ឬភាសាអង់គ្លេសនៅទីនេះ — ឬទម្លាក់ឯកសារ .TXT / .SRT..."
              className={`khmer-text w-full rounded-xl border px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 transition-colors ${
                isDraggingScript
                  ? 'border-[#0F766E] bg-[#0F766E]/[0.05] ring-2 ring-[#0F766E]/25'
                  : 'border-slate-300 bg-white'
              }`}
            />
            <p className="mt-1.5 text-[11px] text-slate-400">
              {isDraggingScript
                ? 'Drop .TXT, .SRT, or .VTT file to load script text'
                : 'Tip: Drag & drop a .TXT, .SRT, or .VTT file directly onto the editor to load text.'}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="style-direction-input"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              Delivery &amp; Emotion Direction (optional)
            </label>
            <input
              id="style-direction-input"
              type="text"
              value={styleOverride}
              onChange={(e) => setStyleOverride(e.target.value)}
              placeholder="e.g. Warm storytelling pace, clear pauses"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
            />
          </div>

          <div className="flex items-end pb-1">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={includeRomanization}
                onChange={(e) => setIncludeRomanization(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span>Generate Khmer phonetic romanization guide</span>
            </label>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
          <div className="text-xs text-slate-500">
            <span>Output: 24kHz 16-bit WAV</span>
            <span aria-hidden="true"> · </span>
            <span>{activeVoice.pitchHint}</span>
          </div>

          <button
            type="button"
            disabled={isGenerating}
            onClick={handleSynthesize}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-70 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] focus-visible:ring-offset-2"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{statusMessage || 'Synthesizing Speech...'}</span>
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                <span>Generate Khmer Speech</span>
              </>
            )}
          </button>
        </div>

        {ttsResult && (
          <div className="mt-6 space-y-4 border-t border-slate-200 pt-6">
            <WaveformPlayer
              audioBase64={ttsResult.audioBase64}
              mimeType={ttsResult.mimeType}
              title={`Synthesized Output — ${ttsResult.voiceName}`}
              subtitle={`${
                TTS_ENGINES.find((e) => e.id === ttsResult.engineUsed)?.name ??
                ttsResult.engineUsed
              } · ${ttsResult.durationSec}s`}
              downloadFileName={`kirivoice-${ttsResult.engineUsed}.wav`}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleSendToSrt}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Captions className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <span>Transcribe This Audio into SRT</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {ttsResult.romanization && (
              <div className="border-t border-slate-200 pt-4">
                <p className="text-xs font-semibold text-slate-500">
                  Khmer Phonetic Romanization
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                  {ttsResult.romanization}
                </p>
              </div>
            )}
          </div>
        )}
      </section>

      <aside
        aria-label="Speech Model and Voice Selection"
        className="lg:col-span-4 min-w-0 space-y-6"
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <h2 className="font-display text-base font-bold text-slate-900">
              Speech Engine
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {TTS_ENGINES.length} models
            </span>
          </div>

          <div className="mt-3 space-y-1.5" role="radiogroup" aria-label="TTS Engine">
            {TTS_ENGINES.map((engine) => {
              const selected = engine.id === selectedEngineId;
              return (
                <button
                  key={engine.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectEngineId(engine.id)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border-[#0F766E] bg-[#0F766E]/[0.05]'
                      : 'border-transparent hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {engine.name}
                    </span>
                    {selected && (
                      <span className="text-xs font-semibold text-[#0F766E]">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {engine.architecture} · {engine.languageFocus}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="mt-4 border-t border-slate-200 pt-4 space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                <label htmlFor="speech-speed-range">Speaking Rate</label>
                <span className="font-mono tabular-nums">{speedRate.toFixed(2)}x</span>
              </div>
              <input
                id="speech-speed-range"
                type="range"
                min={0.75}
                max={1.25}
                step={0.05}
                value={speedRate}
                onChange={(e) => setSpeedRate(Number(e.target.value))}
                className="w-full accent-[#0F766E]"
              />
            </div>

            {activeEngine.supportsCustomEndpoint && (
              <div>
                <button
                  type="button"
                  aria-expanded={showEndpointConfig}
                  onClick={() => setShowEndpointConfig((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900 py-1"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Self-Hosted Open-Source Endpoint</span>
                  </span>
                  {showEndpointConfig ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>

                {showEndpointConfig && (
                  <div className="mt-2 space-y-2 border-t border-slate-100 pt-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={endpointCfg.enabled}
                        onChange={(e) =>
                          onUpdateCustomEndpoint(selectedEngineId, {
                            ...endpointCfg,
                            enabled: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#0F766E]"
                      />
                      <span>Route {activeEngine.name} to custom server</span>
                    </label>
                    <input
                      type="url"
                      value={endpointCfg.endpointUrl}
                      onChange={(e) =>
                        onUpdateCustomEndpoint(selectedEngineId, {
                          ...endpointCfg,
                          endpointUrl: e.target.value,
                        })
                      }
                      placeholder="http://localhost:8000/v1/audio/speech"
                      aria-label="Custom inference endpoint URL"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <h2 className="font-display text-base font-bold text-slate-900">
              Speaker Voice
            </h2>
            <button
              type="button"
              onClick={onGoToClone}
              className="text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
            >
              + Clone Voice
            </button>
          </div>

          <div className="mt-3 space-y-1.5" role="radiogroup" aria-label="Speaker Voice">
            {voices.map((voice) => {
              const selected = voice.id === selectedVoiceId;
              return (
                <button
                  key={voice.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectVoiceId(voice.id)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border-[#0F766E] bg-[#0F766E]/[0.05]'
                      : 'border-transparent hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {voice.name}
                    </span>
                    <span className="text-xs text-slate-500 shrink-0">
                      {voice.isCloned ? 'Cloned' : voice.gender}
                    </span>
                  </div>
                  <p className="khmer-text mt-0.5 text-xs text-slate-600 truncate">
                    {voice.khmerLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400 truncate">
                    {voice.pitchHint} · {voice.cadenceHint}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="mt-4 border-t border-slate-200 pt-3">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => setText(activeVoice.sampleText)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Load {activeVoice.name.split(' ')[0]} Sample Line</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
