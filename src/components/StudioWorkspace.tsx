import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AudioLines, Captions, Mic2, Volume2 } from 'lucide-react';
import { DEFAULT_VOICE_PROFILES } from '../lib/engines.ts';
import type {
  CustomEndpointConfig,
  SrtToSpeechResult,
  SubtitleCue,
  SubtitleLanguageMode,
  TtsEngineId,
  TtsGenerationResult,
  VoiceProfile,
} from '../lib/types.ts';
import TopBar, { type WorkspaceTab } from './TopBar.tsx';
import TtsStudio from './TtsStudio.tsx';
import SrtStudio from './SrtStudio.tsx';
import SrtToSpeechStudio from './SrtToSpeechStudio.tsx';
import VoiceCloneStudio from './VoiceCloneStudio.tsx';
import ExportModal from './ExportModal.tsx';

const STORAGE_VOICES_KEY = 'kirivoice_custom_voices_v1';
const STORAGE_ENDPOINTS_KEY = 'kirivoice_custom_endpoints_v1';

export default function StudioWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tts');
  const [customVoices, setCustomVoices] = useState<VoiceProfile[]>([]);
  const [selectedEngineId, setSelectedEngineId] =
    useState<TtsEngineId>('kiri-tts');
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(
    DEFAULT_VOICE_PROFILES[0].id
  );
  const [customEndpoints, setCustomEndpoints] = useState<
    Record<string, CustomEndpointConfig>
  >({});

  const [ttsResult, setTtsResult] = useState<TtsGenerationResult | null>(null);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [subtitleLanguageMode, setSubtitleLanguageMode] =
    useState<SubtitleLanguageMode>('bilingual');
  const [dubbedTrackBase64, setDubbedTrackBase64] = useState<string | null>(
    null
  );
  const [srtSpeechResult, setSrtSpeechResult] =
    useState<SrtToSpeechResult | null>(null);
  const [incomingSrtAudio, setIncomingSrtAudio] = useState<File | null>(null);
  const [isExportOpen, setIsExportOpen] = useState(false);

  useEffect(() => {
    try {
      const savedVoices = window.localStorage.getItem(STORAGE_VOICES_KEY);
      if (savedVoices) {
        const parsed = JSON.parse(savedVoices) as VoiceProfile[];
        if (Array.isArray(parsed)) setCustomVoices(parsed);
      }
      const savedEndpoints = window.localStorage.getItem(STORAGE_ENDPOINTS_KEY);
      if (savedEndpoints) {
        const parsed = JSON.parse(savedEndpoints) as Record<
          string,
          CustomEndpointConfig
        >;
        if (parsed && typeof parsed === 'object') setCustomEndpoints(parsed);
      }
    } catch {
      // Ignore storage read errors
    }
  }, []);

  const allVoices: VoiceProfile[] = [...customVoices, ...DEFAULT_VOICE_PROFILES];
  const activeVoice =
    allVoices.find((v) => v.id === selectedVoiceId) ?? allVoices[0];

  const handleAddClonedVoice = (profile: VoiceProfile) => {
    const next = [profile, ...customVoices];
    setCustomVoices(next);
    setSelectedVoiceId(profile.id);
    if (profile.engineAffinity) {
      setSelectedEngineId(profile.engineAffinity);
    }
    try {
      window.localStorage.setItem(STORAGE_VOICES_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const handleDeleteClonedVoice = (id: string) => {
    const next = customVoices.filter((v) => v.id !== id);
    setCustomVoices(next);
    if (selectedVoiceId === id) {
      setSelectedVoiceId(DEFAULT_VOICE_PROFILES[0].id);
    }
    try {
      window.localStorage.setItem(STORAGE_VOICES_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const handleUpdateEndpoint = (
    engineId: TtsEngineId,
    config: CustomEndpointConfig
  ) => {
    const next = { ...customEndpoints, [engineId]: config };
    setCustomEndpoints(next);
    try {
      window.localStorage.setItem(STORAGE_ENDPOINTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const tabs: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof Volume2;
  }> = [
    { id: 'tts', label: 'Khmer TTS', icon: Volume2 },
    { id: 'srt', label: 'Audio to SRT', icon: Captions },
    { id: 'srt-tts', label: 'SRT to Speech', icon: AudioLines },
    { id: 'clone', label: 'Voice Cloning', icon: Mic2 },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenExport={() => setIsExportOpen(true)}
      />

      <main className="mx-auto w-full max-w-[1360px] flex-1 overflow-x-clip px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 border-b border-slate-200 pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
              Khmer Speech Synthesis &amp; Subtitle Studio
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
              Run 100% open-source Khmer speech synthesis, Whisper transcription, NLLB translation, and acoustic voice cloning locally—with zero API tokens or quota limits.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Studio workspace modes"
            className="grid w-full grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:inline-flex sm:w-auto sm:flex-nowrap shrink-0"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex min-w-0 items-center justify-center gap-1 sm:gap-1.5 rounded-lg px-2 py-2 sm:px-3 text-[11px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                    selected
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6 min-w-0">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="min-w-0"
            >
              {activeTab === 'tts' && (
                <TtsStudio
                  voices={allVoices}
                  selectedEngineId={selectedEngineId}
                  onSelectEngineId={setSelectedEngineId}
                  selectedVoiceId={selectedVoiceId}
                  onSelectVoiceId={setSelectedVoiceId}
                  customEndpoints={customEndpoints}
                  onUpdateCustomEndpoint={handleUpdateEndpoint}
                  ttsResult={ttsResult}
                  onTtsResult={setTtsResult}
                  onSendAudioToSrt={(file) => {
                    setIncomingSrtAudio(file);
                    setActiveTab('srt');
                  }}
                  onGoToClone={() => setActiveTab('clone')}
                />
              )}

              {activeTab === 'srt' && (
                <SrtStudio
                  cues={cues}
                  onChangeCues={setCues}
                  languageMode={subtitleLanguageMode}
                  onChangeLanguageMode={setSubtitleLanguageMode}
                  activeVoice={activeVoice}
                  activeEngineId={selectedEngineId}
                  dubbedTrackBase64={dubbedTrackBase64}
                  onChangeDubbedTrackBase64={setDubbedTrackBase64}
                  incomingAudioFile={incomingSrtAudio}
                  onConsumeIncomingAudio={() => setIncomingSrtAudio(null)}
                  onOpenSrtToSpeech={() => setActiveTab('srt-tts')}
                />
              )}

              {activeTab === 'srt-tts' && (
                <SrtToSpeechStudio
                  cues={cues}
                  onChangeCues={setCues}
                  voices={allVoices}
                  selectedEngineId={selectedEngineId}
                  onSelectEngineId={setSelectedEngineId}
                  selectedVoiceId={selectedVoiceId}
                  onSelectVoiceId={setSelectedVoiceId}
                  customEndpoints={customEndpoints}
                  srtSpeechResult={srtSpeechResult}
                  onSrtSpeechResult={setSrtSpeechResult}
                  onGoToClone={() => setActiveTab('clone')}
                />
              )}

              {activeTab === 'clone' && (
                <VoiceCloneStudio
                  voices={allVoices}
                  onAddClonedVoice={handleAddClonedVoice}
                  onDeleteClonedVoice={handleDeleteClonedVoice}
                  onUseVoiceInTts={(voiceId, engineId) => {
                    setSelectedVoiceId(voiceId);
                    if (engineId) setSelectedEngineId(engineId);
                    setActiveTab('tts');
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-4 py-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <span>
            KiriVoice Studio · Khmer Text-to-Speech &amp; Subtitle Workbench
          </span>
          <span>
            Supports SRT, WebVTT, ASS (Noto Sans Khmer), TXT, JSON &amp; 24kHz WAV
          </span>
        </div>
      </footer>

      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        ttsResult={ttsResult}
        dubbedTrackBase64={dubbedTrackBase64}
        srtSpeechResult={srtSpeechResult}
        cues={cues}
        subtitleLanguageMode={subtitleLanguageMode}
      />
    </div>
  );
}
