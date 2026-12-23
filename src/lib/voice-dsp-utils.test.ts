import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeAcousticTraits,
  estimatePitchHzFromPcm,
  resolveVoiceShapingParams,
} from './voice-dsp-utils.ts';

function makeSineWave(freqHz: number, sampleRate: number, durationSec: number): Float32Array {
  const len = Math.floor(sampleRate * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = 0.45 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

test('estimatePitchHzFromPcm accurately recovers fundamental pitch from audio frames', () => {
  const wave200 = makeSineWave(200, 16000, 0.5);
  const f0 = estimatePitchHzFromPcm(wave200, 16000);
  assert.notEqual(f0, null);
  assert.equal(Math.abs((f0 ?? 0) - 200) <= 6, true);

  const wave115 = makeSineWave(115, 16000, 0.5);
  const f0Low = estimatePitchHzFromPcm(wave115, 16000);
  assert.notEqual(f0Low, null);
  assert.equal(Math.abs((f0Low ?? 0) - 115) <= 6, true);
});

test('analyzeAcousticTraits classifies female/male register and builds tone profile', () => {
  const femaleSample = makeSineWave(210, 16000, 0.6);
  const traits = analyzeAcousticTraits(femaleSample, 16000);
  assert.equal(traits.gender, 'Female');
  assert.equal(traits.pitchLabel.includes('Hz'), true);
  assert.equal(traits.estimatedWpm >= 100, true);
});

test('resolveVoiceShapingParams computes distinct pitch and EQ for cloned/preset voices', () => {
  const sophea = resolveVoiceShapingParams(
    { gender: 'Female', pitchHint: 'Mid-register (195 Hz)' },
    'kiri-tts',
    1.0
  );
  const vannak = resolveVoiceShapingParams(
    { gender: 'Male', pitchHint: 'Low-register (118 Hz)' },
    'mms-tts-khm',
    0.9
  );
  assert.equal(sophea.pitchScale > 1.25, true);
  assert.equal(vannak.pitchScale < 0.9, true);
  assert.equal(vannak.tempoScale, 0.9);
});
