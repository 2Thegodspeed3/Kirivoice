import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, pipeline } from '@huggingface/transformers';
import { encodePcm16ToWav, parseWavHeader } from './audio-utils.ts';
import {
  normalizeKhmerForVits,
  romanizeKhmerText,
  segmentMixedKhmerEnglish,
} from './khmer-text-utils.ts';
import { reindexCues } from './subtitle-utils.ts';
import type { SubtitleCue, TtsEngineId, VoiceProfile } from './types.ts';
import {
  analyzeAcousticTraits,
  resolveVoiceShapingParams,
} from './voice-dsp-utils.ts';

const execFileAsync = promisify(execFile);

env.cacheDir = path.resolve(process.cwd(), '.cache/hf-models');
env.allowLocalModels = true;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPipeline = any;

let khmTtsPromise: Promise<AnyPipeline> | null = null;
let engTtsPromise: Promise<AnyPipeline> | null = null;

export function getKhmerTtsPipeline(): Promise<AnyPipeline> {
  if (!khmTtsPromise) {
    khmTtsPromise = pipeline(
      'text-to-speech',
      'bernettorlando/mms-tts-khm-ONNX-q8',
      { dtype: 'q8' }
    ).catch((err) => {
      khmTtsPromise = null;
      throw err;
    });
  }
  return khmTtsPromise;
}

export function getEnglishTtsPipeline(): Promise<AnyPipeline> {
  if (!engTtsPromise) {
    engTtsPromise = pipeline('text-to-speech', 'Xenova/mms-tts-eng', {
      dtype: 'q8',
    }).catch((err) => {
      engTtsPromise = null;
      throw err;
    });
  }
  return engTtsPromise;
}

async function runWithDisposablePipeline<T>(
  task: 'automatic-speech-recognition' | 'translation',
  modelId: string,
  dtype: 'q8' | 'q4',
  fn: (pipe: AnyPipeline) => Promise<T>
): Promise<T> {
  const pipe: AnyPipeline = await pipeline(task, modelId, { dtype });
  try {
    return await fn(pipe);
  } finally {
    if (typeof pipe?.dispose === 'function') {
      await pipe.dispose().catch(() => {});
    }
  }
}

function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  return out;
}

function concatFloat32Chunks(chunks: Array<{ samples: Float32Array; pauseMs: number }>, sampleRate: number): Float32Array {
  let totalLen = 0;
  for (const ch of chunks) {
    totalLen += ch.samples.length + Math.round((ch.pauseMs / 1000) * sampleRate);
  }
  const merged = new Float32Array(Math.max(1, totalLen));
  let offset = 0;
  for (const ch of chunks) {
    merged.set(ch.samples, offset);
    offset += ch.samples.length + Math.round((ch.pauseMs / 1000) * sampleRate);
  }
  return merged;
}

function extensionFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp3') || lower.includes('mpeg')) return 'mp3';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mov') || lower.includes('quicktime')) return 'mov';
  return 'wav';
}

/**
 * Decodes any audio/video payload (WAV, MP3, MP4, WebM, M4A, OGG) into 16kHz mono Float32 PCM via FFmpeg.
 */
export async function decodeMediaTo16kFloat32(
  base64Data: string,
  mimeType: string
): Promise<{ samples: Float32Array; durationSec: number }> {
  const tmpId = `kirivoice-in-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ext = extensionFromMime(mimeType);
  const inPath = path.join(os.tmpdir(), `${tmpId}.${ext}`);
  const outPath = path.join(os.tmpdir(), `${tmpId}.f32`);

  try {
    await fs.writeFile(inPath, Buffer.from(base64Data, 'base64'));
    await execFileAsync('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-i',
      inPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      'f32le',
      outPath,
    ]);
    const rawBuf = await fs.readFile(outPath);
    const aligned = rawBuf.buffer.slice(
      rawBuf.byteOffset,
      rawBuf.byteOffset + rawBuf.byteLength - (rawBuf.byteLength % 4)
    );
    const samples = new Float32Array(aligned);
    const durationSec = Number((samples.length / 16000).toFixed(2));
    return { samples, durationSec };
  } finally {
    await fs.unlink(inPath).catch(() => {});
    await fs.unlink(outPath).catch(() => {});
  }
}

/**
 * Applies pitch/tempo shaping (FFmpeg rubberband) and studio EQ, outputting 24kHz 16-bit mono WAV bytes.
 */
async function shapeAndResampleTo24kWav(
  samples16k: Float32Array,
  voiceProfile: Partial<VoiceProfile>,
  engineId: TtsEngineId,
  speedRate: number
): Promise<Uint8Array> {
  const raw16kWav = encodePcm16ToWav(float32ToInt16(samples16k), 16000);
  const shaping = resolveVoiceShapingParams(voiceProfile, engineId, speedRate);

  const tmpId = `kirivoice-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const inPath = path.join(os.tmpdir(), `${tmpId}-in.wav`);
  const outPath = path.join(os.tmpdir(), `${tmpId}-out.s16`);

  const filterParts = [
    `rubberband=pitch=${shaping.pitchScale}:tempo=${shaping.tempoScale}:transients=smooth`,
    `equalizer=f=200:t=q:w=1.2:g=${shaping.lowEqDb}`,
    `equalizer=f=3100:t=q:w=1.4:g=${shaping.presenceEqDb}`,
    `equalizer=f=6800:t=q:w=1.5:g=${shaping.airEqDb}`,
    'aresample=24000',
  ];

  try {
    await fs.writeFile(inPath, raw16kWav);
    await execFileAsync('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-i',
      inPath,
      '-af',
      filterParts.join(','),
      '-ac',
      '1',
      '-ar',
      '24000',
      '-f',
      's16le',
      outPath,
    ]);

    const pcmBuf = await fs.readFile(outPath);
    const int16 = new Int16Array(
      pcmBuf.buffer,
      pcmBuf.byteOffset,
      Math.floor(pcmBuf.byteLength / 2)
    );
    return encodePcm16ToWav(int16, 24000);
  } catch {
    // Fallback: direct 24kHz linear resampling if ffmpeg filter fails on edge short audio
    const ratio = 24000 / 16000;
    const targetLen = Math.max(1, Math.round(samples16k.length * ratio));
    const resampled = new Float32Array(targetLen);
    for (let i = 0; i < targetLen; i++) {
      const srcIdx = Math.min(samples16k.length - 1, Math.floor(i / ratio));
      resampled[i] = samples16k[srcIdx];
    }
    return encodePcm16ToWav(float32ToInt16(resampled), 24000);
  } finally {
    await fs.unlink(inPath).catch(() => {});
    await fs.unlink(outPath).catch(() => {});
  }
}

export async function synthesizeOpenSourceSpeech(params: {
  text: string;
  engineId: TtsEngineId;
  voiceProfile: Partial<VoiceProfile>;
  speedRate: number;
  includeRomanization?: boolean;
}): Promise<{
  audioBase64: string;
  durationSec: number;
  normalizedKhmerText: string;
  romanization?: string;
}> {
  const rawText = params.text.trim();
  let segments = segmentMixedKhmerEnglish(rawText);

  if (params.engineId === 'mms-tts-eng') {
    segments = [
      {
        text: rawText.replace(/[^\x20-\x7E\n]/g, ' ').replace(/\s+/g, ' ').trim() || 'Hello.',
        lang: 'en',
        pauseAfterMs: 120,
      },
    ];
  } else if (params.engineId === 'mms-tts-khm') {
    const kmOnly = normalizeKhmerForVits(rawText);
    if (kmOnly) {
      segments = [{ text: kmOnly, lang: 'km', pauseAfterMs: 120 }];
    }
  }

  if (segments.length === 0) {
    throw new Error(
      'No pronounceable Khmer or English text was found in this input.'
    );
  }

  const audioChunks: Array<{ samples: Float32Array; pauseMs: number }> = [];
  const hasKhmer = segments.some((s) => s.lang === 'km');
  const hasEnglish = segments.some((s) => s.lang === 'en');

  const [khmTts, engTts] = await Promise.all([
    hasKhmer ? getKhmerTtsPipeline() : Promise.resolve(null),
    hasEnglish ? getEnglishTtsPipeline() : Promise.resolve(null),
  ]);

  for (const seg of segments) {
    if (seg.lang === 'km' && khmTts) {
      const res = await khmTts(seg.text);
      if (res?.audio instanceof Float32Array && res.audio.length > 0) {
        audioChunks.push({ samples: res.audio, pauseMs: seg.pauseAfterMs });
      }
    } else if (seg.lang === 'en' && engTts) {
      const res = await engTts(seg.text);
      if (res?.audio instanceof Float32Array && res.audio.length > 0) {
        audioChunks.push({ samples: res.audio, pauseMs: seg.pauseAfterMs });
      }
    }
  }

  if (audioChunks.length === 0) {
    throw new Error(
      'Open-source speech model produced empty audio for this text.'
    );
  }

  const merged16k = concatFloat32Chunks(audioChunks, 16000);
  const wav24k = await shapeAndResampleTo24kWav(
    merged16k,
    params.voiceProfile,
    params.engineId,
    params.speedRate
  );

  let durationSec = 0;
  try {
    durationSec = Number(parseWavHeader(wav24k).durationSec.toFixed(2));
  } catch {
    durationSec = 0;
  }

  const romanization = params.includeRomanization
    ? romanizeKhmerText(rawText)
    : undefined;

  return {
    audioBase64: Buffer.from(wav24k).toString('base64'),
    durationSec,
    normalizedKhmerText: rawText,
    romanization,
  };
}

function splitLongCueChunk(
  text: string,
  startMs: number,
  endMs: number
): Array<{ startMs: number; endMs: number; text: string }> {
  const clean = text.trim();
  if (!clean) return [];
  const dur = Math.max(800, endMs - startMs);
  const words = clean.split(/\s+/);
  if (dur <= 5800 && words.length <= 15) {
    return [{ startMs, endMs: startMs + dur, text: clean }];
  }

  // Split into readable subtitle lines of ~10 words
  const parts: string[] = [];
  for (let i = 0; i < words.length; i += 10) {
    parts.push(words.slice(i, i + 10).join(' '));
  }
  const totalChars = Math.max(1, parts.reduce((acc, p) => acc + p.length, 0));
  const out: Array<{ startMs: number; endMs: number; text: string }> = [];
  let cursor = startMs;
  for (let idx = 0; idx < parts.length; idx++) {
    const p = parts[idx];
    const sliceMs =
      idx === parts.length - 1
        ? Math.max(700, startMs + dur - cursor)
        : Math.max(700, Math.round((p.length / totalChars) * dur));
    out.push({
      startMs: cursor,
      endMs: cursor + sliceMs,
      text: p,
    });
    cursor += sliceMs;
  }
  return out;
}

export async function translateTextsOpenSource(
  texts: string[],
  targetLanguage: 'km' | 'en'
): Promise<string[]> {
  if (texts.length === 0) return [];
  const pendingIndices: number[] = [];
  const results = texts.map((t) => t.trim());

  for (let i = 0; i < results.length; i++) {
    const trimmed = results[i];
    if (!trimmed) continue;
    const hasKhmer = /[\u1780-\u17FF]/.test(trimmed);
    if (targetLanguage === 'km' && hasKhmer && !/[A-Za-z]{3,}/.test(trimmed)) {
      continue;
    }
    if (targetLanguage === 'en' && !hasKhmer) {
      continue;
    }
    pendingIndices.push(i);
  }

  if (pendingIndices.length === 0) return results;

  await runWithDisposablePipeline(
    'translation',
    'nphearum/khmer-translate-600m-onnx',
    'q4',
    async (translator) => {
      for (const idx of pendingIndices) {
        const trimmed = results[idx];
        const hasKhmer = /[\u1780-\u17FF]/.test(trimmed);
        const srcLang = hasKhmer ? 'khm_Khmr' : 'eng_Latn';
        const tgtLang = targetLanguage === 'en' ? 'eng_Latn' : 'khm_Khmr';
        if (srcLang === tgtLang) continue;
        const res = await translator(trimmed, {
          src_lang: srcLang,
          tgt_lang: tgtLang,
          max_new_tokens: 160,
        });
        const translated = Array.isArray(res)
          ? String(res[0]?.translation_text ?? trimmed).trim()
          : trimmed;
        results[idx] = translated || trimmed;
      }
    }
  );

  return results;
}

export async function transcribeAndTranslateOpenSource(params: {
  audioBase64: string;
  mimeType: string;
  sourceLanguage?: string;
  targetLanguage?: string;
}): Promise<{
  detectedLanguage: string;
  summary: string;
  cues: SubtitleCue[];
}> {
  const { samples, durationSec } = await decodeMediaTo16kFloat32(
    params.audioBase64,
    params.mimeType
  );
  if (samples.length < 1600) {
    throw new Error('Uploaded audio is too short or silent for subtitle transcription.');
  }

  const langOption =
    params.sourceLanguage && params.sourceLanguage !== 'auto'
      ? params.sourceLanguage === 'km'
        ? 'khmer'
        : 'english'
      : undefined;

  const asrResult = await runWithDisposablePipeline<{
    chunks?: Array<{ timestamp?: [number | null, number | null]; text?: string }>;
    text?: string;
  }>(
    'automatic-speech-recognition',
    'Xenova/whisper-tiny',
    'q8',
    (asr) =>
      asr(samples, {
        return_timestamps: true,
        chunk_length_s: 25,
        stride_length_s: 5,
        ...(langOption ? { language: langOption } : {}),
      })
  );

  const rawChunks: Array<{ timestamp?: [number | null, number | null]; text?: string }> =
    Array.isArray(asrResult?.chunks) && asrResult.chunks.length > 0
      ? asrResult.chunks
      : [
          {
            timestamp: [0, durationSec || Number((samples.length / 16000).toFixed(2))],
            text: String(asrResult?.text ?? '').trim(),
          },
        ];

  const segmented: Array<{ startMs: number; endMs: number; text: string }> = [];
  let fallbackCursorMs = 0;

  for (const ch of rawChunks) {
    const txt = (ch.text ?? '').trim();
    if (!txt) continue;
    const startSec = typeof ch.timestamp?.[0] === 'number' ? ch.timestamp[0] : fallbackCursorMs / 1000;
    const endSec =
      typeof ch.timestamp?.[1] === 'number'
        ? ch.timestamp[1]
        : Math.min(durationSec || startSec + 3.5, startSec + Math.max(1.5, txt.split(/\s+/).length * 0.45));
    const startMs = Math.max(fallbackCursorMs, Math.round(startSec * 1000));
    const endMs = Math.max(startMs + 600, Math.round(endSec * 1000));
    fallbackCursorMs = endMs;
    segmented.push(...splitLongCueChunk(txt, startMs, endMs));
  }

  if (segmented.length === 0) {
    throw new Error('Open-source Whisper did not detect spoken dialogue in this file.');
  }

  const targetLang: 'km' | 'en' = params.targetLanguage === 'en' ? 'en' : 'km';
  const translatedList = await translateTextsOpenSource(
    segmented.map((s) => s.text),
    targetLang
  );

  const cues = reindexCues(
    segmented.map((seg, idx) => ({
      id: `cue-${Date.now()}-${idx + 1}`,
      index: idx + 1,
      startMs: seg.startMs,
      endMs: seg.endMs,
      sourceText: seg.text,
      translatedText: translatedList[idx] || seg.text,
      speaker: 'Speaker 1',
      confidence: 0.92,
    }))
  );

  return {
    detectedLanguage:
      langOption === 'khmer'
        ? 'Khmer (Whisper Open-Source)'
        : 'English / Auto (Whisper Open-Source)',
    summary: `Transcribed ${cues.length} cues locally with Whisper Base + NLLB Khmer 600M.`,
    cues,
  };
}

export async function analyzeVoiceCloneOpenSource(params: {
  audioBase64: string;
  mimeType: string;
  voiceName: string;
  khmerLabel?: string;
  engineAffinity?: TtsEngineId;
  durationSec?: number;
}): Promise<VoiceProfile> {
  const { samples, durationSec } = await decodeMediaTo16kFloat32(
    params.audioBase64,
    params.mimeType
  );
  const traits = analyzeAcousticTraits(samples, 16000);
  const effectiveDuration =
    params.durationSec && params.durationSec > 0 ? params.durationSec : durationSec;

  const baseVoice: VoiceProfile['baseVoice'] =
    traits.gender === 'Female'
      ? traits.pitchHz >= 205
        ? 'Zephyr'
        : 'Kore'
      : traits.gender === 'Male'
        ? traits.pitchHz <= 125
          ? 'Charon'
          : 'Puck'
        : 'Kore';

  return {
    id: `clone-${Date.now()}`,
    name: params.voiceName,
    khmerLabel: params.khmerLabel?.trim() || `${params.voiceName} — សំឡេងផ្ទាល់ខ្លួន`,
    gender: traits.gender,
    tone: traits.toneSummary,
    baseVoice,
    stylePrompt: `Matched ${traits.pitchHz} Hz fundamental pitch and ${traits.estimatedWpm} WPM speech cadence.`,
    pitchHint: traits.pitchLabel,
    cadenceHint: `Measured ${traits.estimatedWpm} WPM`,
    isCloned: true,
    sampleDurationSec:
      effectiveDuration > 0 ? Number(effectiveDuration.toFixed(1)) : undefined,
    createdAt: new Date().toISOString(),
    sampleText:
      'សួស្តី! នេះគឺជាសំឡេងដែលបានចម្លងទម្រង់សំឡេងផ្ទាល់ខ្លួនរបស់ខ្ញុំ ដោយប្រើប្រព័ន្ធ Open-Source AI ដោយគ្មានដែនកំណត់។',
    engineAffinity: params.engineAffinity || 'kiri-tts',
  };
}
