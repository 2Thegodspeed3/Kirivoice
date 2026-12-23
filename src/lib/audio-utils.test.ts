import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodePcm16ToWav,
  parseWavHeader,
  mergeTimedWavClips,
  extractWaveformPeaks,
  extractWaveformPeaksFromSamples,
  positionToMs,
  concatenateWavClipsWithGap,
  analyzeCueTimingFit,
} from './audio-utils.ts';

test('encodePcm16ToWav and parseWavHeader round-trip metadata accurately', () => {
  const samples = new Int16Array(2400);
  samples[100] = 12000;
  const wav = encodePcm16ToWav(samples, 24000, 1);
  const meta = parseWavHeader(wav);

  assert.equal(meta.sampleRate, 24000);
  assert.equal(meta.numChannels, 1);
  assert.equal(meta.bitsPerSample, 16);
  assert.equal(meta.dataLength, 4800);
  assert.ok(Math.abs(meta.durationSec - 0.1) < 0.001);
});

test('mergeTimedWavClips places clips at exact millisecond offsets', () => {
  const clipA = encodePcm16ToWav(new Int16Array(2400).fill(5000), 24000, 1);
  const clipB = encodePcm16ToWav(new Int16Array(2400).fill(8000), 24000, 1);

  const merged = mergeTimedWavClips([
    { startMs: 0, wavBytes: clipA },
    { startMs: 500, wavBytes: clipB },
  ]);

  const meta = parseWavHeader(merged);
  assert.ok(Math.abs(meta.durationSec - 0.6) < 0.005);

  const peaks = extractWaveformPeaks(merged, 12);
  assert.equal(peaks.length, 12);
  assert.ok(peaks[0] > 0.1);
});

test('extractWaveformPeaksFromSamples and positionToMs compute normalized timeline positions', () => {
  const floatSamples = new Float32Array(1000);
  floatSamples[250] = -0.85;
  floatSamples[750] = 0.42;

  const peaks = extractWaveformPeaksFromSamples(floatSamples, 16);
  assert.equal(peaks.length, 16);
  assert.ok(peaks[4] >= 0.8);
  assert.ok(peaks[12] >= 0.4);
  assert.equal(peaks[0], 0.06);

  assert.equal(positionToMs(-0.2, 10000), 0);
  assert.equal(positionToMs(0.5, 10000), 5000);
  assert.equal(positionToMs(1.4, 10000), 10000);
});

test('concatenateWavClipsWithGap joins clips sequentially with configurable pause', () => {
  const clipA = encodePcm16ToWav(new Int16Array(2400).fill(4000), 24000, 1); // 100ms
  const clipB = encodePcm16ToWav(new Int16Array(4800).fill(7000), 24000, 1); // 200ms

  const result = concatenateWavClipsWithGap([clipA, clipB], 250);
  const meta = parseWavHeader(result.wavBytes);
  assert.ok(Math.abs(meta.durationSec - 0.55) < 0.01);
  assert.equal(result.cueOffsetsMs.length, 2);
  assert.equal(result.cueOffsetsMs[0].startMs, 0);
  assert.equal(result.cueOffsetsMs[1].startMs, 350);
});

test('analyzeCueTimingFit detects slot fits and overflow into next cue', () => {
  const cues = [
    {
      id: 'c1',
      index: 1,
      startMs: 0,
      endMs: 2000,
      sourceText: 'First',
      translatedText: 'ទីមួយ',
      speaker: 'Sophea',
    },
    {
      id: 'c2',
      index: 2,
      startMs: 2500,
      endMs: 4500,
      sourceText: 'Second',
      translatedText: 'ទីពីរ',
      speaker: 'Vannak',
    },
  ];
  const fit = analyzeCueTimingFit(cues, {
    c1: 2200, // fits before c2 starts at 2500ms!
    c2: 2600, // overruns c2 window (2000ms) by 600ms
  });
  assert.equal(fit.items[0].fitsSlot, true);
  assert.equal(fit.items[0].overflowMs, 0);
  assert.equal(fit.items[1].fitsSlot, false);
  assert.equal(fit.items[1].overflowMs, 600);
  assert.equal(fit.overflowCount, 1);
  assert.equal(fit.totalSpeechMs, 4800);
});

