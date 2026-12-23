import type { TtsEngineSpec, VoiceProfile } from './types.ts';

export const TTS_ENGINES: TtsEngineSpec[] = [
  {
    id: 'kiri-tts',
    name: 'Kiri TTS',
    architecture: 'Local Open-Source Khmer VITS + Prosody',
    languageFocus: 'Khmer & Bilingual (Zero Quota)',
    supportsCloning: true,
    supportsCustomEndpoint: true,
    defaultBaseVoice: 'Kore',
    defaultStylePrompt:
      'Local open-source Khmer VITS neural synthesis with Khmer syllable normalization and studio formant shaping.',
    description:
      'Default open-source Khmer neural voice stack running locally in ONNX Runtime with zero API tokens, zero rate limits, and bilingual switching.',
  },
  {
    id: 'mms-bilingual',
    name: 'MMS Bilingual Hybrid',
    architecture: 'MMS-TTS (khm + eng) Code-Switching',
    languageFocus: 'Mixed Khmer & English',
    supportsCloning: true,
    supportsCustomEndpoint: true,
    defaultBaseVoice: 'Zephyr',
    defaultStylePrompt:
      'Dual open-source VITS models seamlessly alternating between Khmer and English phrases without API quotas.',
    description:
      'Pairs Meta MMS-TTS Khmer and MMS-TTS English ONNX models locally for tech tutorials, YouTube narration, and bilingual subtitles.',
  },
  {
    id: 'mms-tts-khm',
    name: 'Meta MMS-TTS (khm)',
    architecture: 'VITS Open-Source Khmer ONNX',
    languageFocus: 'Khmer Only (Local ONNX)',
    supportsCloning: false,
    supportsCustomEndpoint: true,
    defaultBaseVoice: 'Charon',
    defaultStylePrompt:
      'Pure Meta Massively Multilingual Speech VITS Khmer acoustic output with zero cloud tokens.',
    description:
      'Open-source facebook/mms-tts-khm quantized VITS model running locally on server CPU with unlimited offline synthesis.',
  },
  {
    id: 'mms-tts-eng',
    name: 'Meta MMS-TTS (eng)',
    architecture: 'VITS Open-Source English ONNX',
    languageFocus: 'English Dubbing (Local ONNX)',
    supportsCloning: false,
    supportsCustomEndpoint: true,
    defaultBaseVoice: 'Puck',
    defaultStylePrompt:
      'Pure Meta VITS English open-source synthesis for English subtitle dubbing and technical explainers.',
    description:
      'Lightweight quantized English VITS model running locally with zero API keys or usage limits.',
  },
  {
    id: 'coqui-xtts-v2',
    name: 'Coqui XTTS-v2 Profile',
    architecture: 'Open-Source Acoustic DNA Cloning',
    languageFocus: 'Voice Cloning & Bilingual',
    supportsCloning: true,
    supportsCustomEndpoint: true,
    defaultBaseVoice: 'Fenrir',
    defaultStylePrompt:
      'Conditions local VITS synthesis with extracted F0 pitch, formant shift, and speaking cadence from your reference recording.',
    description:
      'Local acoustic-matched cloning using extracted pitch & vocal tract shaping, or connect a self-hosted Coqui XTTS-v2 server URL.',
  },
  {
    id: 'f5-tts',
    name: 'F5-TTS Flow Profile',
    architecture: 'Flow-Paced Local VITS / Endpoint',
    languageFocus: 'Natural Prosody & Cloning',
    supportsCloning: true,
    supportsCustomEndpoint: true,
    defaultBaseVoice: 'Kore',
    defaultStylePrompt:
      'Smooth studio EQ and natural pause pacing over local ONNX synthesis, or self-hosted F5-TTS endpoint.',
    description:
      'Runs locally via shaped open-source VITS acoustics with zero token limits, plus optional self-hosted Gradio/FastAPI forwarding.',
  },
  {
    id: 'piper-khmer',
    name: 'Piper VITS Khmer',
    architecture: 'Fast Edge Neural TTS',
    languageFocus: 'Rapid Multi-Cue SRT Dubbing',
    supportsCloning: false,
    supportsCustomEndpoint: true,
    defaultBaseVoice: 'Puck',
    defaultStylePrompt:
      'Slightly brisk, crystal-clear Khmer articulation tuned for multi-cue SRT-to-speech timeline fit.',
    description:
      'High-speed local ONNX profile tuned for rapid SRT dubbing and concise instructional narration.',
  },
];

export const DEFAULT_VOICE_PROFILES: VoiceProfile[] = [
  {
    id: 'kiri-sophea',
    name: 'Sophea (Kiri Broadcast)',
    khmerLabel: 'សុភា — អ្នកអានព័ត៌មាន',
    gender: 'Female',
    tone: 'Clear, authoritative, warm Phnom Penh broadcast',
    baseVoice: 'Kore',
    stylePrompt:
      'Clear Phnom Penh female broadcast register with crisp presence.',
    pitchHint: 'Mid-register (195 Hz)',
    cadenceHint: 'Balanced 135 WPM',
    isCloned: false,
    createdAt: '2026-01-15T08:00:00.000Z',
    sampleText:
      'សួស្តី! ថ្ងៃនេះយើងនឹងស្វែងយល់អំពីបច្ចេកវិទ្យាបញ្ញាសិប្បនិម្មិតសម្រាប់ភាសាខ្មែរ និងការបង្កើតអក្សររត់។',
    engineAffinity: 'kiri-tts',
  },
  {
    id: 'kiri-vannak',
    name: 'Vannak (Documentary)',
    khmerLabel: 'វណ្ណៈ — អ្នកនិទានឯកសារ',
    gender: 'Male',
    tone: 'Deep, calm, resonant documentary narrator',
    baseVoice: 'Charon',
    stylePrompt:
      'Calm, resonant low-register male narrator suited for documentaries.',
    pitchHint: 'Low-register (118 Hz)',
    cadenceHint: 'Measured 120 WPM',
    isCloned: false,
    createdAt: '2026-01-15T08:00:00.000Z',
    sampleText:
      'ប្រាសាទអង្គរវត្ត គឺជាស្នាដៃស្ថាបត្យកម្មដ៏អស្ចារ្យរបស់បុព្វបុរសខ្មែរ ដែលមានតម្លៃមិនអាចកាត់ថ្លៃបាន។',
    engineAffinity: 'mms-tts-khm',
  },
  {
    id: 'kiri-bopha',
    name: 'Bopha (Conversational)',
    khmerLabel: 'បុប្ផា — សំឡេងធម្មជាតិ',
    gender: 'Female',
    tone: 'Friendly, bright, natural daily conversation',
    baseVoice: 'Zephyr',
    stylePrompt:
      'Warm, bright conversational female register for tutorials and podcasts.',
    pitchHint: 'Mid-high (212 Hz)',
    cadenceHint: 'Natural 145 WPM',
    isCloned: false,
    createdAt: '2026-01-15T08:00:00.000Z',
    sampleText:
      'តោះ! ចាប់ផ្តើមសាកល្បងបំប្លែងអត្ថបទខ្មែរទៅជាសំឡេងធម្មជាតិ ជាមួយឧបករណ៍ KiriVoice Studio ទាំងអស់គ្នា។',
    engineAffinity: 'mms-bilingual',
  },
  {
    id: 'kiri-dara',
    name: 'Dara (Crisp Explainer)',
    khmerLabel: 'តារា — អ្នកពន្យល់បច្ចេកវិទ្យា',
    gender: 'Male',
    tone: 'Energetic, crisp, modern tech presenter',
    baseVoice: 'Puck',
    stylePrompt:
      'Crisp mid-tenor tech presenter cadence with clear bilingual delivery.',
    pitchHint: 'Mid-tenor (142 Hz)',
    cadenceHint: 'Brisk 155 WPM',
    isCloned: false,
    createdAt: '2026-01-15T08:00:00.000Z',
    sampleText:
      'ការបង្កើតអក្សររត់ SRT ដោយស្វ័យប្រវត្តិ ជួយសន្សំសំចៃពេលវេលាសម្រាប់អ្នកផលិតវីដេអូ និងគ្រូបង្រៀន។',
    engineAffinity: 'piper-khmer',
  },
  {
    id: 'kiri-raksmey',
    name: 'Raksmey (Cinema Dubbing)',
    khmerLabel: 'រស្មី — បញ្ចូលសំឡេងភាពយន្ត',
    gender: 'Male',
    tone: 'Expressive, dramatic, cinema voiceover',
    baseVoice: 'Fenrir',
    stylePrompt:
      'Rich baritone-mid film dubbing delivery with warm low-end presence.',
    pitchHint: 'Baritone-mid (128 Hz)',
    cadenceHint: 'Dynamic 130 WPM',
    isCloned: false,
    createdAt: '2026-01-15T08:00:00.000Z',
    sampleText:
      'គ្រប់សំឡេងទាំងអស់សុទ្ធតែមានរឿងរ៉ាវ ហើយអក្សររត់ដ៏ត្រឹមត្រូវនាំសារនោះទៅដល់ទស្សនិកជនទូទាំងពិភពលោក។',
    engineAffinity: 'coqui-xtts-v2',
  },
];

export const KHMER_SAMPLE_SCRIPTS: Array<{
  id: string;
  label: string;
  text: string;
  recommendedEngine: TtsEngineSpec['id'];
}> = [
  {
    id: 'heritage',
    label: 'Angkor Heritage Narration',
    text: 'សួស្តីអ្នកទាំងអស់គ្នា។ នៅក្នុងវីដេអូនេះ យើងនឹងធ្វើដំណើរទៅទស្សនាប្រាង្គប្រាសាទបុរាណនៅខេត្តសៀមរាប និងស្វែងយល់ពីប្រវត្តិសាស្ត្រដ៏រុងរឿងរបស់អរិយធម៌ខ្មែរ។',
    recommendedEngine: 'kiri-tts',
  },
  {
    id: 'tech-bilingual',
    label: 'Bilingual AI Tutorial',
    text: 'ថ្ងៃនេះយើងនឹងរៀនពីរបៀបប្រើប្រាស់ Khmer Text-to-Speech និង Subtitle Generator ដើម្បីបង្កើតមាតិកាវីដេអូប្រកបដោយគុណភាពខ្ពស់សម្រាប់ YouTube និង TikTok។',
    recommendedEngine: 'mms-bilingual',
  },
  {
    id: 'news-brief',
    label: 'Phnom Penh Morning Brief',
    text: 'ព័ត៌មានបច្ចេកវិទ្យាប្រចាំថ្ងៃ៖ ការអភិវឌ្ឍប្រព័ន្ធសំឡេង AI សម្រាប់ភាសាខ្មែរ កំពុងជួយសម្រួលដល់វិស័យអប់រំ ប្រព័ន្ធផ្សព្វផ្សាយ និងភាពងាយស្រៀលសម្រាប់ជនពិការភ្នែក។',
    recommendedEngine: 'mms-tts-khm',
  },
];
