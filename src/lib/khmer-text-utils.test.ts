import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeKhmerForVits,
  romanizeKhmerText,
  segmentMixedKhmerEnglish,
} from './khmer-text-utils.ts';

test('normalizeKhmerForVits expands digits, repetition sign, and strips unsupported punctuation', () => {
  const normalized = normalizeKhmerForVits('ប្រាសាទ ២ ល្អៗ។\u200b');
  assert.equal(normalized.includes('ពីរ'), true);
  assert.equal(normalized.includes('ល្អ ល្អ'), true);
  assert.equal(normalized.includes('។'), false);
  assert.equal(normalized.includes('\u200b'), false);
});

test('segmentMixedKhmerEnglish splits bilingual Khmer and English clauses cleanly', () => {
  const segs = segmentMixedKhmerEnglish(
    'ថ្ងៃនេះយើងប្រើប្រាស់ Khmer TTS សម្រាប់ YouTube។'
  );
  assert.equal(segs.length >= 3, true);
  assert.equal(segs[0].lang, 'km');
  assert.equal(segs.some((s) => s.lang === 'en' && s.text.includes('Khmer TTS')), true);
  assert.equal(segs.some((s) => s.lang === 'en' && s.text.includes('YouTube')), true);
  assert.equal(segs[segs.length - 1].pauseAfterMs >= 200, true);
});

test('romanizeKhmerText produces readable Latin phonetics without API calls', () => {
  const rom = romanizeKhmerText('សួស្តី កម្ពុជា');
  assert.equal(rom.length > 0, true);
  assert.equal(/[A-Za-z]/.test(rom), true);
  assert.equal(/[\u1780-\u17FF]/.test(rom), false);
});
