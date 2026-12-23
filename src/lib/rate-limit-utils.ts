export interface GeminiRetryInfo {
  isRateLimit: boolean;
  isDailyOrHardQuota: boolean;
  retryAfterSec: number;
  userMessage: string;
}

export function parseGeminiRetryInfo(rawError: string): GeminiRetryInfo {
  const raw = rawError || '';
  const lower = raw.toLowerCase();

  const isRateLimit =
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests');

  const isDailyOrHardQuota =
    lower.includes('perday') ||
    lower.includes('requests_per_day') ||
    lower.includes('limit: 0') ||
    lower.includes('billing') ||
    (lower.includes('exceeded your current quota') && !lower.includes('perminute'));

  let retryAfterSec = 10;
  const retryInMatch = raw.match(/retry in\s+([\d.]+)\s*s/i);
  const retryDelayMatch = raw.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (retryInMatch) {
    retryAfterSec = Math.max(2, Math.min(60, Math.ceil(Number(retryInMatch[1]))));
  } else if (retryDelayMatch) {
    retryAfterSec = Math.max(2, Math.min(60, Math.ceil(Number(retryDelayMatch[1]))));
  }

  let userMessage = raw || 'An unexpected AI processing error occurred.';
  if (isRateLimit) {
    if (isDailyOrHardQuota) {
      userMessage =
        'Gemini API quota exceeded for this key (daily or free-tier limit reached). Check your Google AI Studio plan/billing, wait for quota reset, or connect a self-hosted open-source TTS endpoint.';
    } else {
      userMessage = `AI rate limit reached. Please wait about ${retryAfterSec} seconds and try again.`;
    }
  }

  return {
    isRateLimit,
    isDailyOrHardQuota,
    retryAfterSec,
    userMessage,
  };
}

export function buildCueCacheKey(params: {
  cueText: string;
  engineId: string;
  voiceId: string;
  speedRate: number;
  styleOverride: string;
}): string {
  return [
    params.engineId,
    params.voiceId,
    params.speedRate.toFixed(2),
    params.styleOverride.trim(),
    params.cueText.trim(),
  ].join('|');
}
