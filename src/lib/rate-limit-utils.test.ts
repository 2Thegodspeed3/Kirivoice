import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCueCacheKey, parseGeminiRetryInfo } from './rate-limit-utils.ts';

test('parseGeminiRetryInfo extracts retry seconds from Gemini 429 responses', () => {
  const rpmErr =
    '429 RESOURCE_EXHAUSTED: Quota exceeded for metric GenerateRequestsPerMinute. Please retry in 14.2s.';
  const info = parseGeminiRetryInfo(rpmErr);
  assert.equal(info.isRateLimit, true);
  assert.equal(info.isDailyOrHardQuota, false);
  assert.equal(info.retryAfterSec, 15);
  assert.ok(info.userMessage.includes('15 seconds'));
});

test('parseGeminiRetryInfo distinguishes daily/hard quota exhaustion from burst RPM limits', () => {
  const dailyErr =
    'You exceeded your current quota, please check your plan and billing details. GenerateRequestsPerDayPerProjectPerModel limit: 0';
  const info = parseGeminiRetryInfo(dailyErr);
  assert.equal(info.isRateLimit, true);
  assert.equal(info.isDailyOrHardQuota, true);
  assert.ok(info.userMessage.includes('daily or free-tier limit'));
});

test('buildCueCacheKey changes only when synthesis-affecting inputs change', () => {
  const k1 = buildCueCacheKey({
    cueText: 'សួស្តី',
    engineId: 'kiri-tts',
    voiceId: 'kiri-sophea',
    speedRate: 1.0,
    styleOverride: '',
  });
  const k2 = buildCueCacheKey({
    cueText: 'សួស្តី',
    engineId: 'kiri-tts',
    voiceId: 'kiri-sophea',
    speedRate: 1.0,
    styleOverride: '  ',
  });
  const k3 = buildCueCacheKey({
    cueText: 'សួស្តី',
    engineId: 'kiri-tts',
    voiceId: 'kiri-vannak',
    speedRate: 1.0,
    styleOverride: '',
  });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});
