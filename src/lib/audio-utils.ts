import type { CueTimingFit, SubtitleCue } from './types.ts';

export interface WavMetadata {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataLength: number;
  durationSec: number;
}

export function parseWavHeader(bytes: Uint8Array): WavMetadata {
  if (bytes.length < 44) {
    throw new Error('Invalid WAV buffer: shorter than 44 bytes');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Invalid WAV header: missing RIFF/WAVE signature');
  }

  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataLength = Math.max(0, bytes.length - 44);

  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ') {
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataLength = Math.min(chunkSize, bytes.length - dataOffset);
      break;
    }

    offset += 8 + chunkSize + (chunkSize % 2);
  }

  const bytesPerSample = Math.max(1, (bitsPerSample / 8) * numChannels);
  const durationSec = dataLength / (sampleRate * bytesPerSample);

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    dataOffset,
    dataLength,
    durationSec,
  };
}

export function encodePcm16ToWav(
  pcmSamples: Int16Array,
  sampleRate = 24000,
  numChannels = 1
): Uint8Array {
  const dataByteLength = pcmSamples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let byteOffset = 44;
  for (let i = 0; i < pcmSamples.length; i++) {
    view.setInt16(byteOffset, pcmSamples[i], true);
    byteOffset += 2;
  }

  return new Uint8Array(buffer);
}

function readWavPcm16Mono(wavBytes: Uint8Array): {
  sampleRate: number;
  samples: Int16Array;
} {
  const meta = parseWavHeader(wavBytes);
  const frameCount = Math.floor(
    meta.dataLength / Math.max(2, (meta.bitsPerSample / 8) * meta.numChannels)
  );
  const view = new DataView(
    wavBytes.buffer,
    wavBytes.byteOffset + meta.dataOffset,
    meta.dataLength
  );
  const samples = new Int16Array(frameCount);
  const stride = Math.max(2, (meta.bitsPerSample / 8) * meta.numChannels);
  for (let i = 0; i < frameCount; i++) {
    samples[i] = view.getInt16(i * stride, true);
  }
  return {
    sampleRate: meta.sampleRate || 24000,
    samples,
  };
}

function resamplePcm16(
  samples: Int16Array,
  fromRate: number,
  toRate: number
): Int16Array {
  if (fromRate === toRate || samples.length === 0 || fromRate <= 0 || toRate <= 0) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[Math.min(samples.length - 1, idx)];
    const s1 = samples[Math.min(samples.length - 1, idx + 1)];
    out[i] = Math.round(s0 + (s1 - s0) * frac);
  }
  return out;
}

export function mergeTimedWavClips(
  clips: Array<{ startMs: number; wavBytes: Uint8Array }>
): Uint8Array {
  if (clips.length === 0) {
    return encodePcm16ToWav(new Int16Array(2400), 24000, 1);
  }

  const parsedClips = clips.map((clip) => {
    const decoded = readWavPcm16Mono(clip.wavBytes);
    return {
      startMs: Math.max(0, clip.startMs),
      sampleRate: decoded.sampleRate,
      samples: decoded.samples,
    };
  });

  const targetSampleRate = parsedClips[0].sampleRate || 24000;
  const normalizedClips = parsedClips.map((clip) => ({
    startMs: clip.startMs,
    samples: resamplePcm16(clip.samples, clip.sampleRate, targetSampleRate),
  }));

  let maxEndSample = 0;
  for (const clip of normalizedClips) {
    const startSample = Math.round((clip.startMs / 1000) * targetSampleRate);
    const endSample = startSample + clip.samples.length;
    if (endSample > maxEndSample) {
      maxEndSample = endSample;
    }
  }

  const mixBuffer = new Int32Array(Math.max(1, maxEndSample));
  for (const clip of normalizedClips) {
    const startSample = Math.round((clip.startMs / 1000) * targetSampleRate);
    for (let i = 0; i < clip.samples.length; i++) {
      const targetIdx = startSample + i;
      if (targetIdx >= 0 && targetIdx < mixBuffer.length) {
        mixBuffer[targetIdx] += clip.samples[i];
      }
    }
  }

  const outSamples = new Int16Array(mixBuffer.length);
  for (let i = 0; i < mixBuffer.length; i++) {
    const clamped = Math.max(-32768, Math.min(32767, mixBuffer[i]));
    outSamples[i] = clamped;
  }

  return encodePcm16ToWav(outSamples, targetSampleRate, 1);
}

export function concatenateWavClipsWithGap(
  wavClips: Uint8Array[],
  gapMs = 250
): { wavBytes: Uint8Array; cueOffsetsMs: Array<{ startMs: number; endMs: number }> } {
  if (wavClips.length === 0) {
    return {
      wavBytes: encodePcm16ToWav(new Int16Array(2400), 24000, 1),
      cueOffsetsMs: [],
    };
  }

  const decoded = wavClips.map((bytes) => readWavPcm16Mono(bytes));
  const targetSampleRate = decoded[0].sampleRate || 24000;
  const resampled = decoded.map((d) =>
    resamplePcm16(d.samples, d.sampleRate, targetSampleRate)
  );
  const gapSamples = Math.max(0, Math.round((Math.max(0, gapMs) / 1000) * targetSampleRate));

  const totalSamples = resampled.reduce(
    (sum, s, idx) => sum + s.length + (idx < resampled.length - 1 ? gapSamples : 0),
    0
  );
  const outSamples = new Int16Array(Math.max(1, totalSamples));
  const cueOffsetsMs: Array<{ startMs: number; endMs: number }> = [];

  let cursor = 0;
  for (let i = 0; i < resampled.length; i++) {
    const clip = resampled[i];
    const startMs = Math.round((cursor / targetSampleRate) * 1000);
    outSamples.set(clip, cursor);
    cursor += clip.length;
    const endMs = Math.max(startMs + 250, Math.round((cursor / targetSampleRate) * 1000));
    cueOffsetsMs.push({ startMs, endMs });
    if (i < resampled.length - 1) {
      cursor += gapSamples;
    }
  }

  return {
    wavBytes: encodePcm16ToWav(outSamples, targetSampleRate, 1),
    cueOffsetsMs,
  };
}

export function analyzeCueTimingFit(
  cues: SubtitleCue[],
  synthesizedDurationsMs: Record<string, number>
): {
  items: CueTimingFit[];
  overflowCount: number;
  totalSpeechMs: number;
} {
  const ordered = [...cues].sort((a, b) => a.startMs - b.startMs);
  let overflowCount = 0;
  let totalSpeechMs = 0;

  const items: CueTimingFit[] = ordered.map((cue, idx) => {
    const nextCue = idx < ordered.length - 1 ? ordered[idx + 1] : null;
    const slotMs = Math.max(100, cue.endMs - cue.startMs);
    const availableUntilNextMs = nextCue
      ? Math.max(slotMs, nextCue.startMs - cue.startMs)
      : slotMs;
    const synthesizedMs = Math.max(0, Math.round(synthesizedDurationsMs[cue.id] ?? 0));
    totalSpeechMs += synthesizedMs;
    const overflowMs =
      synthesizedMs > 0 ? Math.max(0, synthesizedMs - availableUntilNextMs) : 0;
    const fitsSlot = synthesizedMs === 0 || overflowMs === 0;
    if (!fitsSlot) overflowCount += 1;

    return {
      cueId: cue.id,
      index: cue.index,
      slotMs,
      synthesizedMs,
      overflowMs,
      fitsSlot,
    };
  });

  return {
    items,
    overflowCount,
    totalSpeechMs,
  };
}


export function extractWaveformPeaksFromSamples(
  samples: ArrayLike<number>,
  buckets = 96
): number[] {
  const safeBuckets = Math.max(8, Math.floor(buckets));
  const total = samples.length;
  if (total === 0) {
    return Array(safeBuckets).fill(0.08);
  }

  const peaks: number[] = [];
  for (let b = 0; b < safeBuckets; b++) {
    const start = Math.floor((b / safeBuckets) * total);
    const end = Math.max(start + 1, Math.floor(((b + 1) / safeBuckets) * total));
    let maxAmp = 0;
    for (let i = start; i < end && i < total; i++) {
      const val = Math.abs(samples[i] ?? 0);
      if (val > maxAmp) maxAmp = val;
    }
    peaks.push(Math.max(0.06, Math.min(1, maxAmp)));
  }
  return peaks;
}

export function clampTimelineFraction(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.max(0, Math.min(1, fraction));
}

export function positionToMs(fraction: number, totalMs: number): number {
  if (!Number.isFinite(totalMs) || totalMs <= 0) return 0;
  return Math.round(clampTimelineFraction(fraction) * totalMs);
}

export function extractWaveformPeaks(wavBytes: Uint8Array, buckets = 64): number[] {
  try {
    const meta = parseWavHeader(wavBytes);
    const sampleCount = Math.floor(meta.dataLength / 2);
    if (sampleCount === 0) return Array(buckets).fill(0.08);
    const view = new DataView(
      wavBytes.buffer,
      wavBytes.byteOffset + meta.dataOffset,
      sampleCount * 2
    );
    const safeBuckets = Math.max(8, Math.floor(buckets));
    const peaks: number[] = [];
    for (let b = 0; b < safeBuckets; b++) {
      const start = Math.floor((b / safeBuckets) * sampleCount);
      const end = Math.max(start + 1, Math.floor(((b + 1) / safeBuckets) * sampleCount));
      let maxAmp = 0;
      for (let i = start; i < end && i < sampleCount; i++) {
        const val = Math.abs(view.getInt16(i * 2, true)) / 32768;
        if (val > maxAmp) maxAmp = val;
      }
      peaks.push(Math.max(0.06, Math.min(1, maxAmp)));
    }
    return peaks;
  } catch {
    return Array.from({ length: buckets }, (_, i) =>
      0.15 + Math.abs(Math.sin(i * 0.45)) * 0.55
    );
  }
}

export function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  return uint8ToBase64(new Uint8Array(buf));
}
