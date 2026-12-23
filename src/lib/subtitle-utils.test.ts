import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSrtTime,
  formatVttTime,
  formatAssTime,
  parseTimecodeToMs,
  cuesToSrt,
  cuesToVtt,
  cuesToAss,
  parseSrtText,
  shiftCuesTiming,
  splitCueAtMidpoint,
  mergeCueWithNext,
  computeCueMetrics,
  estimateTimelineDurationMs,
  mapCuesToTimelineRegions,
  findActiveCueAtMs,
  extractUniqueSpeakers,
  SAMPLE_SRT_SCRIPT,
} from './subtitle-utils.ts';
import type { SubtitleCue } from './types.ts';

const sampleCues: SubtitleCue[] = [
  {
    id: 'c1',
    index: 1,
    startMs: 500,
    endMs: 3250,
    sourceText: 'Welcome to KiriVoice Studio.',
    translatedText: 'សូមស្វាគមន៍មកកាន់ KiriVoice Studio។',
    speaker: 'Sophea',
  },
  {
    id: 'c2',
    index: 2,
    startMs: 3500,
    endMs: 7000,
    sourceText: 'Let us translate audio into accurate Khmer subtitles.',
    translatedText: 'តោះបកប្រែសំឡេងទៅជាអក្សររត់ភាសាខ្មែរដ៏ត្រឹមត្រូវ។',
    speaker: 'Vannak',
  },
];

test('timecode formatting matches SRT, VTT, and ASS standards', () => {
  assert.equal(formatSrtTime(3661234), '01:01:01,234');
  assert.equal(formatVttTime(3661234), '01:01:01.234');
  assert.equal(formatAssTime(3661234), '1:01:01.23');
  assert.equal(parseTimecodeToMs('01:01:01,234'), 3661234);
  assert.equal(parseTimecodeToMs('00:03.500'), 3500);
});

test('cuesToSrt and parseSrtText round-trip bilingual and Khmer cues', () => {
  const srt = cuesToSrt(sampleCues, 'km');
  assert.ok(srt.includes('00:00:00,500 --> 00:00:03,250'));
  assert.ok(srt.includes('សូមស្វាគមន៍មកកាន់ KiriVoice Studio។'));

  const parsed = parseSrtText(srt);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].startMs, 500);
  assert.equal(parsed[0].endMs, 3250);
  assert.equal(parsed[1].translatedText, 'តោះបកប្រែសំឡេងទៅជាអក្សររត់ភាសាខ្មែរដ៏ត្រឹមត្រូវ។');
});

test('cuesToVtt and cuesToAss generate valid headers and Khmer styles', () => {
  const vtt = cuesToVtt(sampleCues, 'bilingual');
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:00.500 --> 00:00:03.250'));

  const ass = cuesToAss(sampleCues, 'km');
  assert.ok(ass.includes('Style: KhmerDefault,Noto Sans Khmer'));
  assert.ok(ass.includes('Dialogue: 0,0:00:00.50,0:00:03.25,KhmerDefault,Sophea'));
});

test('shiftCuesTiming clamps negative offsets at zero', () => {
  const shifted = shiftCuesTiming(sampleCues, -1000);
  assert.equal(shifted[0].startMs, 0);
  assert.equal(shifted[0].endMs, 2750);
  assert.equal(shifted[1].startMs, 2500);
});

test('splitCueAtMidpoint and mergeCueWithNext preserve chronological order', () => {
  const split = splitCueAtMidpoint(sampleCues, 'c1');
  assert.equal(split.length, 3);
  assert.equal(split[0].index, 1);
  assert.equal(split[1].index, 2);
  assert.equal(split[2].index, 3);

  const merged = mergeCueWithNext(split, split[0].id);
  assert.equal(merged.length, 2);
  assert.ok(merged[0].translatedText.includes('សូមស្វាគមន៍'));
});

test('computeCueMetrics detects reading speed and duration', () => {
  const metrics = computeCueMetrics(sampleCues[0], 'km');
  assert.equal(metrics.durationSec, 2.75);
  assert.equal(metrics.isTooShort, false);
  assert.equal(metrics.isFastReading, false);
});

test('mapCuesToTimelineRegions projects cue percentages and detects overlaps', () => {
  const totalMs = estimateTimelineDurationMs(sampleCues, 10000);
  assert.equal(totalMs, 10000);

  const regions = mapCuesToTimelineRegions(sampleCues, totalMs, 'km');
  assert.equal(regions.length, 2);
  assert.equal(regions[0].leftPct, 5);
  assert.equal(regions[0].widthPct, 27.5);
  assert.equal(regions[0].isOverlapping, false);

  const overlapping: SubtitleCue[] = [
    sampleCues[0],
    { ...sampleCues[1], startMs: 3000, endMs: 6000 },
  ];
  const overlapRegions = mapCuesToTimelineRegions(overlapping, 10000, 'km');
  assert.equal(overlapRegions[0].isOverlapping, true);
  assert.equal(overlapRegions[1].isOverlapping, true);

  assert.equal(findActiveCueAtMs(sampleCues, 2000)?.id, 'c1');
  assert.equal(findActiveCueAtMs(sampleCues, 3400), undefined);
});

test('parseSrtText supports WebVTT headers, speaker prefixes, and unique speaker extraction', () => {
  const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:03.000
[Sophea] សួស្តី!
Hello!

2
00:00:03.500 --> 00:00:06.000
Vannak: តោះចាប់ផ្តើម។`;

  const parsedVtt = parseSrtText(vtt);
  assert.equal(parsedVtt.length, 2);
  assert.equal(parsedVtt[0].speaker, 'Sophea');
  assert.equal(parsedVtt[0].translatedText, 'សួស្តី!');
  assert.equal(parsedVtt[0].sourceText, 'Hello!');
  assert.equal(parsedVtt[1].speaker, 'Vannak');
  assert.equal(parsedVtt[1].translatedText, 'តោះចាប់ផ្តើម។');
  assert.deepEqual(extractUniqueSpeakers(parsedVtt), ['Sophea', 'Vannak']);

  const parsedSample = parseSrtText(SAMPLE_SRT_SCRIPT);
  assert.equal(parsedSample.length, 3);
  assert.deepEqual(extractUniqueSpeakers(parsedSample), ['Sophea', 'Vannak']);
});

