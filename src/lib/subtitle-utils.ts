import type { SubtitleCue, SubtitleExportFormat, SubtitleLanguageMode } from './types.ts';

function pad(value: number, width: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(width, '0');
}

export function formatSrtTime(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const millis = safeMs % 1000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}

export function formatVttTime(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const millis = safeMs % 1000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(millis, 3)}`;
}

export function formatAssTime(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const centis = Math.floor((safeMs % 1000) / 10);
  return `${hours}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(centis, 2)}`;
}

export function parseTimecodeToMs(tc: string): number {
  const trimmed = tc.trim().replace(',', '.');
  const parts = trimmed.split(':');
  if (parts.length === 3) {
    const hours = Number(parts[0]) || 0;
    const minutes = Number(parts[1]) || 0;
    const seconds = Number(parts[2]) || 0;
    return Math.max(0, Math.round((hours * 3600 + minutes * 60 + seconds) * 1000));
  }
  if (parts.length === 2) {
    const minutes = Number(parts[0]) || 0;
    const seconds = Number(parts[1]) || 0;
    return Math.max(0, Math.round((minutes * 60 + seconds) * 1000));
  }
  const sec = Number(trimmed);
  return Number.isFinite(sec) ? Math.max(0, Math.round(sec * 1000)) : 0;
}

export function renderCueText(cue: SubtitleCue, mode: SubtitleLanguageMode): string {
  const km = cue.translatedText.trim();
  const src = cue.sourceText.trim();
  if (mode === 'km') return km || src;
  if (mode === 'en') return src || km;
  if (km && src && km !== src) {
    return `${km}\n${src}`;
  }
  return km || src;
}

export function reindexCues(cues: SubtitleCue[]): SubtitleCue[] {
  return [...cues]
    .sort((a, b) => a.startMs - b.startMs)
    .map((cue, idx) => ({
      ...cue,
      index: idx + 1,
      endMs: Math.max(cue.startMs + 250, cue.endMs),
    }));
}

export function cuesToSrt(cues: SubtitleCue[], mode: SubtitleLanguageMode): string {
  const ordered = reindexCues(cues);
  return ordered
    .map((cue) => {
      const text = renderCueText(cue, mode);
      return `${cue.index}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${text}`;
    })
    .join('\n\n')
    .concat(ordered.length > 0 ? '\n' : '');
}

export function cuesToVtt(cues: SubtitleCue[], mode: SubtitleLanguageMode): string {
  const ordered = reindexCues(cues);
  const body = ordered
    .map((cue) => {
      const text = renderCueText(cue, mode);
      return `${cue.index}\n${formatVttTime(cue.startMs)} --> ${formatVttTime(cue.endMs)}\n${text}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}${ordered.length > 0 ? '\n' : ''}`;
}

export function cuesToAss(cues: SubtitleCue[], mode: SubtitleLanguageMode): string {
  const ordered = reindexCues(cues);
  const header = `[Script Info]
Title: KiriVoice Studio Subtitles
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: KhmerDefault,Noto Sans Khmer,52,&H00FFFFFF,&H000000FF,&H000F172A,&H64000000,0,0,0,0,100,100,0,0,1,2.5,1,2,40,40,48,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const events = ordered.map((cue) => {
    const text = renderCueText(cue, mode).replace(/\n/g, '\\N');
    const speaker = cue.speaker || 'Speaker';
    return `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},KhmerDefault,${speaker},0,0,0,,${text}`;
  });

  return `${header}\n${events.join('\n')}\n`;
}

export function cuesToTxt(cues: SubtitleCue[], mode: SubtitleLanguageMode): string {
  const ordered = reindexCues(cues);
  return ordered
    .map((cue) => {
      const prefix = cue.speaker ? `[${cue.speaker}] ` : '';
      return `${prefix}${renderCueText(cue, mode).replace(/\n/g, ' / ')}`;
    })
    .join('\n');
}

export function cuesToJson(cues: SubtitleCue[]): string {
  return JSON.stringify(reindexCues(cues), null, 2);
}

export function exportSubtitles(
  cues: SubtitleCue[],
  format: SubtitleExportFormat,
  mode: SubtitleLanguageMode
): { content: string; mimeType: string; extension: string } {
  switch (format) {
    case 'srt':
      return {
        content: cuesToSrt(cues, mode),
        mimeType: 'application/x-subrip;charset=utf-8',
        extension: 'srt',
      };
    case 'vtt':
      return {
        content: cuesToVtt(cues, mode),
        mimeType: 'text/vtt;charset=utf-8',
        extension: 'vtt',
      };
    case 'ass':
      return {
        content: cuesToAss(cues, mode),
        mimeType: 'text/plain;charset=utf-8',
        extension: 'ass',
      };
    case 'txt':
      return {
        content: cuesToTxt(cues, mode),
        mimeType: 'text/plain;charset=utf-8',
        extension: 'txt',
      };
    case 'json':
      return {
        content: cuesToJson(cues),
        mimeType: 'application/json;charset=utf-8',
        extension: 'json',
      };
  }
}

function extractSpeakerPrefix(line: string): { speaker: string | null; text: string } {
  const bracketMatch = line.match(/^\[([^\]]{1,32})\]\s*(.+)$/);
  if (bracketMatch) {
    return {
      speaker: bracketMatch[1].trim(),
      text: bracketMatch[2].trim(),
    };
  }
  const colonMatch = line.match(/^([A-Za-z][A-Za-z0-9 _-]{0,24}):\s+(.+)$/);
  if (colonMatch) {
    return {
      speaker: colonMatch[1].trim(),
      text: colonMatch[2].trim(),
    };
  }
  return { speaker: null, text: line };
}

export function parseSrtText(rawSrt: string): SubtitleCue[] {
  const normalized = rawSrt
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    if (/^NOTE\b/i.test(lines[0])) continue;

    let timeLineIdx = 0;
    if (/^\d+$/.test(lines[0])) {
      timeLineIdx = 1;
    }
    const timeLine = lines[timeLineIdx];
    if (!timeLine || !timeLine.includes('-->')) continue;

    const [startRaw, endRaw] = timeLine.split('-->').map((s) => s.trim().split(/\s+/)[0]);
    const startMs = parseTimecodeToMs(startRaw);
    const endMs = Math.max(startMs + 300, parseTimecodeToMs(endRaw));
    const textLines = lines.slice(timeLineIdx + 1);
    const rawFirst = textLines[0] ?? '';
    const extracted = extractSpeakerPrefix(rawFirst);
    const firstLine = extracted.text;
    const secondLine = textLines.slice(1).join(' ');

    const firstHasKhmer = /[\u1780-\u17FF]/.test(firstLine);
    const secondHasKhmer = /[\u1780-\u17FF]/.test(secondLine);

    let translatedText = firstLine;
    let sourceText = firstLine;

    if (secondLine) {
      if (firstHasKhmer && !secondHasKhmer) {
        translatedText = firstLine;
        sourceText = secondLine;
      } else if (!firstHasKhmer && secondHasKhmer) {
        sourceText = firstLine;
        translatedText = secondLine;
      } else {
        translatedText = firstHasKhmer ? firstLine : `${firstLine} ${secondLine}`.trim();
        sourceText = `${firstLine} ${secondLine}`.trim();
      }
    }

    cues.push({
      id: `cue-${cues.length + 1}-${startMs}`,
      index: cues.length + 1,
      startMs,
      endMs,
      translatedText,
      sourceText,
      speaker: extracted.speaker || 'Speaker 1',
      confidence: 1,
    });
  }

  return reindexCues(cues);
}

export function extractUniqueSpeakers(cues: SubtitleCue[]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const cue of cues) {
    const name = cue.speaker.trim() || 'Speaker 1';
    if (!seen.has(name)) {
      seen.add(name);
      ordered.push(name);
    }
  }
  return ordered;
}

export const SAMPLE_SRT_SCRIPT = `1
00:00:00,200 --> 00:00:03,400
[Sophea] សួស្តី! សូមស្វាគមន៍មកកាន់ KiriVoice Studio។
Welcome to KiriVoice Studio.

2
00:00:03,700 --> 00:00:07,200
[Vannak] ថ្ងៃនេះយើងនឹងបម្លែងឯកសារអក្សររត់ SRT ទៅជាសំឡេងភាសាខ្មែរ។
Today we convert SRT subtitle files into natural Khmer speech.

3
00:00:07,500 --> 00:00:11,000
[Sophea] លោកអ្នកអាចកំណត់សំឡេងផ្សេងគ្នាសម្រាប់អ្នកនិយាយនីមួយៗ។
You can assign distinct voices to each speaker in the timeline.`;


export function shiftCuesTiming(cues: SubtitleCue[], offsetMs: number): SubtitleCue[] {
  return reindexCues(
    cues.map((cue) => {
      const nextStart = Math.max(0, cue.startMs + offsetMs);
      const duration = Math.max(300, cue.endMs - cue.startMs);
      return {
        ...cue,
        startMs: nextStart,
        endMs: nextStart + duration,
      };
    })
  );
}

export function splitCueAtMidpoint(cues: SubtitleCue[], targetId: string): SubtitleCue[] {
  const result: SubtitleCue[] = [];
  for (const cue of cues) {
    if (cue.id !== targetId) {
      result.push(cue);
      continue;
    }
    const midMs = Math.round((cue.startMs + cue.endMs) / 2);
    const splitText = (txt: string): [string, string] => {
      const words = txt.trim().split(/\s+/);
      if (words.length <= 1) {
        const half = Math.ceil(txt.length / 2);
        return [txt.slice(0, half).trim(), txt.slice(half).trim()];
      }
      const midWord = Math.ceil(words.length / 2);
      return [words.slice(0, midWord).join(' '), words.slice(midWord).join(' ')];
    };
    const [srcA, srcB] = splitText(cue.sourceText);
    const [kmA, kmB] = splitText(cue.translatedText);

    result.push({
      ...cue,
      id: `${cue.id}-a`,
      endMs: Math.max(cue.startMs + 250, midMs),
      sourceText: srcA,
      translatedText: kmA,
    });
    result.push({
      ...cue,
      id: `${cue.id}-b`,
      startMs: Math.max(cue.startMs + 260, midMs + 20),
      endMs: Math.max(midMs + 350, cue.endMs),
      sourceText: srcB || srcA,
      translatedText: kmB || kmA,
    });
  }
  return reindexCues(result);
}

export function mergeCueWithNext(cues: SubtitleCue[], targetId: string): SubtitleCue[] {
  const ordered = reindexCues(cues);
  const idx = ordered.findIndex((c) => c.id === targetId);
  if (idx === -1 || idx >= ordered.length - 1) return ordered;

  const current = ordered[idx];
  const next = ordered[idx + 1];
  const merged: SubtitleCue = {
    ...current,
    endMs: Math.max(current.endMs, next.endMs),
    sourceText: [current.sourceText, next.sourceText].filter(Boolean).join(' ').trim(),
    translatedText: [current.translatedText, next.translatedText].filter(Boolean).join(' ').trim(),
  };

  const nextList = [...ordered.slice(0, idx), merged, ...ordered.slice(idx + 2)];
  return reindexCues(nextList);
}

export function computeCueMetrics(
  cue: SubtitleCue,
  mode: SubtitleLanguageMode
): {
  durationSec: number;
  charCount: number;
  cps: number;
  isFastReading: boolean;
  isTooShort: boolean;
} {
  const durationMs = Math.max(100, cue.endMs - cue.startMs);
  const durationSec = durationMs / 1000;
  const text = renderCueText(cue, mode).replace(/\n/g, ' ');
  const charCount = text.length;
  const cps = charCount / durationSec;
  return {
    durationSec: Number(durationSec.toFixed(2)),
    charCount,
    cps: Number(cps.toFixed(1)),
    isFastReading: cps > 22,
    isTooShort: durationMs < 700,
  };
}

export interface TimelineCueRegion {
  id: string;
  index: number;
  startMs: number;
  endMs: number;
  leftPct: number;
  widthPct: number;
  isOverlapping: boolean;
  label: string;
}

export function estimateTimelineDurationMs(
  cues: SubtitleCue[],
  audioDurationMs = 0
): number {
  const maxCueEnd = cues.reduce((max, cue) => Math.max(max, cue.endMs), 0);
  return Math.max(1000, Math.round(audioDurationMs), maxCueEnd);
}

export function mapCuesToTimelineRegions(
  cues: SubtitleCue[],
  totalMs: number,
  mode: SubtitleLanguageMode = 'bilingual'
): TimelineCueRegion[] {
  if (cues.length === 0 || totalMs <= 0) return [];
  const ordered = reindexCues(cues);

  return ordered.map((cue, idx) => {
    const prev = idx > 0 ? ordered[idx - 1] : null;
    const next = idx < ordered.length - 1 ? ordered[idx + 1] : null;
    const isOverlapping = Boolean(
      (prev && cue.startMs < prev.endMs) || (next && cue.endMs > next.startMs)
    );
    const clampedStart = Math.max(0, Math.min(totalMs, cue.startMs));
    const clampedEnd = Math.max(clampedStart, Math.min(totalMs, cue.endMs));
    const leftPct = (clampedStart / totalMs) * 100;
    const rawWidthPct = ((clampedEnd - clampedStart) / totalMs) * 100;
    const widthPct = Math.max(1.2, Math.min(100 - leftPct, rawWidthPct));
    const label = renderCueText(cue, mode).split('\n')[0] || `Cue ${cue.index}`;

    return {
      id: cue.id,
      index: cue.index,
      startMs: cue.startMs,
      endMs: cue.endMs,
      leftPct: Number(leftPct.toFixed(3)),
      widthPct: Number(widthPct.toFixed(3)),
      isOverlapping,
      label,
    };
  });
}

export function findActiveCueAtMs(
  cues: SubtitleCue[],
  currentMs: number
): SubtitleCue | undefined {
  return cues.find((c) => currentMs >= c.startMs && currentMs <= c.endMs);
}

