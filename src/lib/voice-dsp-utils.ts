import type { TtsEngineId, VoiceProfile } from './types.ts';

// Baseline fundamental frequency of Meta MMS-TTS Khmer VITS (~140 Hz)
export const BASE_MODEL_PITCH_HZ = 140;

export interface VoiceShapingParams {
  pitchScale: number;
  tempoScale: number;
  formantPreserved: boolean;
  lowEqDb: number;
  presenceEqDb: number;
  airEqDb: number;
}

/**
 * Pure autocorrelation pitch (F0) estimator across voiced frames of 16kHz PCM audio.
 * Returns median F0 in Hz between 75 Hz and 340 Hz, or null if signal is silent/unvoiced.
 */
export function estimatePitchHzFromPcm(
  samples: Float32Array,
  sampleRate = 16000
): number | null {
  if (samples.length < sampleRate * 0.15) return null;

  const frameSize = Math.floor(sampleRate * 0.04); // 40ms
  const hopSize = Math.floor(sampleRate * 0.02); // 20ms
  const minLag = Math.floor(sampleRate / 340);
  const maxLag = Math.floor(sampleRate / 75);

  const f0Candidates: number[] = [];

  for (let start = 0; start + frameSize <= samples.length; start += hopSize) {
    let energy = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = samples[start + i];
      energy += s * s;
    }
    const rms = Math.sqrt(energy / frameSize);
    if (rms < 0.012) continue; // skip silence

    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag && lag < frameSize - 1; lag++) {
      let num = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < frameSize - lag; i++) {
        const a = samples[start + i];
        const b = samples[start + i + lag];
        num += a * b;
        normA += a * a;
        normB += b * b;
      }
      const denom = Math.sqrt(normA * normB);
      const corr = denom > 1e-8 ? num / denom : 0;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    if (bestLag > 0 && bestCorr > 0.42) {
      f0Candidates.push(sampleRate / bestLag);
    }
  }

  if (f0Candidates.length === 0) return null;
  f0Candidates.sort((a, b) => a - b);
  return Math.round(f0Candidates[Math.floor(f0Candidates.length / 2)]);
}

/**
 * Estimates syllable-envelope speech cadence in words per minute (WPM) and
 * average spectral brightness (zero-crossing rate proxy) from 16kHz PCM audio.
 */
export function analyzeAcousticTraits(
  samples: Float32Array,
  sampleRate = 16000
): {
  pitchHz: number;
  gender: VoiceProfile['gender'];
  estimatedWpm: number;
  brightnessRatio: number;
  pitchLabel: string;
  toneSummary: string;
} {
  const pitchHz = estimatePitchHzFromPcm(samples, sampleRate) ?? 150;

  let gender: VoiceProfile['gender'] = 'Neutral';
  if (pitchHz >= 168) gender = 'Female';
  else if (pitchHz <= 145) gender = 'Male';

  // Estimate cadence from voiced envelope peaks (25ms windows)
  const win = Math.floor(sampleRate * 0.025);
  const energies: number[] = [];
  let zcrSum = 0;
  let totalSamplePairs = 0;

  for (let i = 0; i + win <= samples.length; i += win) {
    let sumSq = 0;
    let zcr = 0;
    for (let j = 0; j < win; j++) {
      const val = samples[i + j];
      sumSq += val * val;
      if (j > 0 && ((val >= 0 && samples[i + j - 1] < 0) || (val < 0 && samples[i + j - 1] >= 0))) {
        zcr++;
      }
    }
    const rms = Math.sqrt(sumSq / win);
    energies.push(rms);
    if (rms > 0.015) {
      zcrSum += zcr / win;
      totalSamplePairs++;
    }
  }

  const maxE = Math.max(...energies, 0.01);
  let peaks = 0;
  let voicedWindows = 0;
  const thresh = maxE * 0.22;
  for (let i = 1; i < energies.length - 1; i++) {
    if (energies[i] > thresh * 0.6) voicedWindows++;
    if (
      energies[i] > thresh &&
      energies[i] > energies[i - 1] &&
      energies[i] >= energies[i + 1]
    ) {
      peaks++;
    }
  }

  const voicedSec = Math.max(0.8, (voicedWindows * win) / sampleRate);
  // Rough Khmer/bilingual syllable-peak to WPM conversion clamped realistically
  const syllablesPerSec = peaks / voicedSec;
  const estimatedWpm = Math.max(
    108,
    Math.min(168, Math.round(syllablesPerSec * 28 + 55))
  );

  const brightnessRatio =
    totalSamplePairs > 0 ? Number((zcrSum / totalSamplePairs).toFixed(3)) : 0.12;

  const pitchBand =
    pitchHz >= 200
      ? 'High-mid'
      : pitchHz >= 165
        ? 'Mid-high'
        : pitchHz >= 135
          ? 'Mid-register'
          : 'Low-register';

  const brightnessDesc =
    brightnessRatio > 0.16
      ? 'bright, crisp articulation'
      : brightnessRatio > 0.1
        ? 'balanced, warm studio clarity'
        : 'deep, smooth chest resonance';

  const paceDesc =
    estimatedWpm >= 148
      ? 'brisk conversational flow'
      : estimatedWpm >= 128
        ? 'steady broadcast pacing'
        : 'measured storytelling cadence';

  return {
    pitchHz,
    gender,
    estimatedWpm,
    brightnessRatio,
    pitchLabel: `${pitchBand} (${pitchHz} Hz)`,
    toneSummary: `Extracted acoustic DNA: ${brightnessDesc} with ${paceDesc}`,
  };
}

/**
 * Extracts numeric Hz from strings like "Mid-register (195 Hz)" if present.
 */
export function parsePitchHzFromHint(hint?: string): number | null {
  if (!hint) return null;
  const m = hint.match(/(\d{2,3})\s*Hz/i);
  if (!m) return null;
  const hz = Number(m[1]);
  return Number.isFinite(hz) && hz >= 70 && hz <= 340 ? hz : null;
}

/**
 * Computes ffmpeg rubberband + studio EQ parameters for any voice profile & open-source engine.
 */
export function resolveVoiceShapingParams(
  voiceProfile: Partial<VoiceProfile>,
  engineId: TtsEngineId,
  speedRate = 1.0
): VoiceShapingParams {
  const hintedHz = parsePitchHzFromHint(voiceProfile.pitchHint);
  let targetHz = hintedHz;

  if (!targetHz) {
    if (voiceProfile.gender === 'Female') targetHz = 195;
    else if (voiceProfile.gender === 'Male') targetHz = 126;
    else targetHz = BASE_MODEL_PITCH_HZ;
  }

  let pitchScale = targetHz / BASE_MODEL_PITCH_HZ;
  pitchScale = Math.max(0.72, Math.min(1.52, Number(pitchScale.toFixed(3))));

  let tempoScale = Math.max(0.7, Math.min(1.35, Number(speedRate || 1.0)));
  let lowEqDb = 0;
  let presenceEqDb = 1.5;
  let airEqDb = 0.5;

  if (voiceProfile.gender === 'Female') {
    presenceEqDb = 2.4;
    airEqDb = 1.6;
  } else if (voiceProfile.gender === 'Male') {
    lowEqDb = 2.2;
    presenceEqDb = 1.4;
  }

  if (engineId === 'kiri-tts') {
    presenceEqDb += 0.6;
  } else if (engineId === 'piper-khmer') {
    tempoScale = Math.min(1.35, Number((tempoScale * 1.04).toFixed(3)));
  } else if (engineId === 'f5-tts') {
    lowEqDb += 0.5;
    airEqDb += 0.8;
  }

  return {
    pitchScale,
    tempoScale,
    // Allow subtle vocal tract formant shift when moving significantly between male/female registers
    formantPreserved: Math.abs(pitchScale - 1.0) < 0.16,
    lowEqDb,
    presenceEqDb,
    airEqDb,
  };
}
