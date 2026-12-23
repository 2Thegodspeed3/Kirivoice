import { parseSrtText, renderCueText } from './subtitle-utils.ts';

export type DropFileKind = 'audio' | 'video' | 'subtitle' | 'text';

const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass']);
const TEXT_EXTENSIONS = new Set(['txt']);
const AUDIO_EXTENSIONS = new Set([
  'wav',
  'mp3',
  'm4a',
  'aac',
  'ogg',
  'flac',
  'opus',
  'webm',
]);
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'mkv', 'avi', 'm4v', 'webm']);

export function getFileExtension(fileName: string): string {
  const parts = fileName.trim().toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function detectDropFileKind(file: {
  name: string;
  type: string;
}): DropFileKind | null {
  const ext = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();

  if (SUBTITLE_EXTENSIONS.has(ext) || mime === 'text/vtt' || mime.includes('subrip')) {
    return 'subtitle';
  }
  if (TEXT_EXTENSIONS.has(ext)) {
    return 'text';
  }
  if (mime.startsWith('audio/') || (ext !== 'webm' && AUDIO_EXTENSIONS.has(ext))) {
    return 'audio';
  }
  if (mime.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) {
    return ext === 'webm' && mime.startsWith('audio/') ? 'audio' : 'video';
  }
  if (mime === 'text/plain') {
    return 'text';
  }
  return null;
}

export function classifyDroppedFile(
  file: { name: string; type: string },
  allowedKinds: DropFileKind[]
): { accepted: boolean; kind?: DropFileKind; reason?: string } {
  const detected = detectDropFileKind(file);
  if (!detected || !allowedKinds.includes(detected)) {
    const labelMap: Record<DropFileKind, string> = {
      audio: 'audio (WAV, MP3, M4A, WebM)',
      video: 'video (MP4, MOV, WebM)',
      subtitle: 'subtitle (.SRT, .VTT)',
      text: 'plain text (.TXT)',
    };
    const expected = allowedKinds.map((k) => labelMap[k]).join(' or ');
    return {
      accepted: false,
      reason: `Unsupported file "${file.name}". Please drop ${expected}.`,
    };
  }

  return {
    accepted: true,
    kind: detected,
  };
}

export function extractTextForTtsFromFile(
  fileName: string,
  rawContent: string
): string {
  const ext = getFileExtension(fileName);
  if (ext === 'srt' || ext === 'vtt') {
    const cues = parseSrtText(rawContent);
    if (cues.length > 0) {
      return cues
        .map((cue) => renderCueText(cue, 'km').trim())
        .filter(Boolean)
        .join(' ');
    }
  }
  return rawContent.trim();
}
