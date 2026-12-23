import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDroppedFile,
  detectDropFileKind,
  extractTextForTtsFromFile,
} from './file-drop-utils.ts';

test('detectDropFileKind identifies audio, video, subtitle, and text files accurately', () => {
  assert.equal(detectDropFileKind({ name: 'clip.wav', type: 'audio/wav' }), 'audio');
  assert.equal(detectDropFileKind({ name: 'interview.mp4', type: 'video/mp4' }), 'video');
  assert.equal(detectDropFileKind({ name: 'captions.srt', type: '' }), 'subtitle');
  assert.equal(detectDropFileKind({ name: 'captions.vtt', type: 'text/vtt' }), 'subtitle');
  assert.equal(detectDropFileKind({ name: 'script.txt', type: 'text/plain' }), 'text');
  assert.equal(detectDropFileKind({ name: 'photo.png', type: 'image/png' }), null);
});

test('classifyDroppedFile enforces allowed file kinds with clear error reasons', () => {
  const validSrt = classifyDroppedFile(
    { name: 'movie.srt', type: 'application/x-subrip' },
    ['subtitle']
  );
  assert.equal(validSrt.accepted, true);
  assert.equal(validSrt.kind, 'subtitle');

  const rejectedImage = classifyDroppedFile(
    { name: 'avatar.png', type: 'image/png' },
    ['audio', 'video']
  );
  assert.equal(rejectedImage.accepted, false);
  assert.ok(rejectedImage.reason?.includes('Unsupported file'));
});

test('extractTextForTtsFromFile strips SRT timecodes and joins Khmer lines cleanly', () => {
  const rawSrt = `1
00:00:00,200 --> 00:00:02,000
សួស្តី!

2
00:00:02,300 --> 00:00:04,500
សូមស្វាគមន៍។`;

  const extracted = extractTextForTtsFromFile('demo.srt', rawSrt);
  assert.equal(extracted, 'សួស្តី! សូមស្វាគមន៍។');

  const plain = extractTextForTtsFromFile('note.txt', '  អត្ថបទសាកល្បង  ');
  assert.equal(plain, 'អត្ថបទសាកល្បង');
});
