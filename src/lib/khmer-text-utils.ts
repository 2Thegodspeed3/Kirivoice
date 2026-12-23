export interface ScriptSpeechSegment {
  text: string;
  lang: 'km' | 'en';
  pauseAfterMs: number;
}

const KHMER_DIGITS: Record<string, string> = {
  '០': 'សូន្យ',
  '១': 'មួយ',
  '២': 'ពីរ',
  '៣': 'បី',
  '៤': 'បួន',
  '៥': 'ប្រាំ',
  '៦': 'ប្រាំមួយ',
  '៧': 'ប្រាំពីរ',
  '៨': 'ប្រាំបី',
  '៩': 'ប្រាំបួន',
};

const ARABIC_DIGITS_KHMER: Record<string, string> = {
  '0': 'សូន្យ',
  '1': 'មួយ',
  '2': 'ពីរ',
  '3': 'បី',
  '4': 'បួន',
  '5': 'ប្រាំ',
  '6': 'ប្រាំមួយ',
  '7': 'ប្រាំពីរ',
  '8': 'ប្រាំបី',
  '9': 'ប្រាំបួន',
};

const KHMER_ROMANIZATION_MAP: Record<string, string> = {
  ក: 'k', ខ: 'kh', គ: 'k', ឃ: 'kh', ង: 'ng',
  ច: 'ch', ឆ: 'chh', ជ: 'ch', ឈ: 'chh', ញ: 'nh',
  ដ: 'd', ឋ: 'th', ឌ: 'd', ឍ: 'th', ណ: 'n',
  ត: 't', ថ: 'th', ទ: 't', ធ: 'th', ន: 'n',
  ប: 'b', ផ: 'ph', ព: 'p', ភ: 'ph', ម: 'm',
  យ: 'y', រ: 'r', ល: 'l', វ: 'v', ស: 's',
  ហ: 'h', ឡ: 'l', អ: 'a',
  ឥ: 'e', ឦ: 'ei', ឧ: 'o', ឩ: 'ou', ឪ: 'ov',
  ឫ: 'roe', ឬ: 'rue', ឭ: 'loe', ឮ: 'lue',
  ឯ: 'ae', ឰ: 'ai', ឱ: 'ao', ឲ: 'ao', ឳ: 'au',
  'ា': 'a', 'ិ': 'e', 'ី': 'ei', 'ឹ': 'oe', 'ឺ': 'ue',
  'ុ': 'o', 'ូ': 'ou', 'ួ': 'uo', 'ើ': 'aeu', 'ឿ': 'oea',
  'ៀ': 'ie', 'េ': 'e', 'ែ': 'ae', 'ៃ': 'ai', 'ោ': 'ao', 'ៅ': 'au',
  'ំ': 'om', 'ះ': 'ah', 'ៈ': 'ak', '់': '', '៉': '', '៊': '',
  '៌': '', '៍': '', '៎': '', '៏': '', '័': 'a', '្': '',
  '។': '.', '៕': '.', '៖': ':', 'ៗ': ' (x2)',
  '០': '0', '១': '1', '២': '2', '៣': '3', '៤': '4',
  '៥': '5', '៦': '6', '៧': '7', '៨': '8', '៩': '9',
};

const KHMER_VOCAB_REGEX =
  /[^\u1780-\u17AA\u17AF\u17B1\u17B3\u17B6-\u17CA\u17CB-\u17D2\s\-]/g;

/**
 * Converts Khmer/Arabic digits in Khmer context to spoken Khmer digit words,
 * expands Khmer repetition sign (ៗ), and strips characters outside mms-tts-khm vocab.
 */
export function normalizeKhmerForVits(input: string): string {
  let text = input
    .replace(/\u200b/g, ' ')
    .replace(/\u200c|\u200d/g, '')
    .replace(/([\u1780-\u17D2]+)ៗ/g, '$1 $1')
    .replace(/ៗ/g, '');

  text = text.replace(/[០-៩]/g, (ch) => ` ${KHMER_DIGITS[ch] ?? ch} `);
  text = text.replace(/\d/g, (ch) => ` ${ARABIC_DIGITS_KHMER[ch] ?? ch} `);

  text = text.replace(KHMER_VOCAB_REGEX, ' ').replace(/\s+/g, ' ').trim();
  return text;
}

/**
 * Splits mixed Khmer + English input into clause-level language segments with natural pause cues
 * so Khmer VITS and English VITS synthesize each script in its native voice cleanly.
 */
export function segmentMixedKhmerEnglish(input: string): ScriptSpeechSegment[] {
  const cleaned = input
    .replace(/\u200b/g, ' ')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!cleaned) return [];

  // First split into punctuation-delimited clauses to preserve natural breath pauses
  const rawClauses = cleaned
    .split(/(?<=[។៕៖.!?\n;])\s*/g)
    .map((c) => c.trim())
    .filter(Boolean);

  const segments: ScriptSpeechSegment[] = [];

  for (const clause of rawClauses) {
    const endsMajor = /[។៕.!?\n]$/.test(clause);
    const endsMinor = /[៖,;]$/.test(clause);
    const clausePause = endsMajor ? 260 : endsMinor ? 150 : 120;

    // Partition clause into runs of Khmer vs Latin words
    const tokens = clause.match(/[\u1780-\u17FF]+(?:[\s\u1780-\u17FF០-៩]*[\u1780-\u17FF០-៩])?|[A-Za-z0-9][A-Za-z0-9'.,:/+\- ]*/g);

    if (!tokens || tokens.length === 0) {
      const normalized = normalizeKhmerForVits(clause);
      if (normalized) {
        segments.push({ text: normalized, lang: 'km', pauseAfterMs: clausePause });
      }
      continue;
    }

    const clauseSegments: ScriptSpeechSegment[] = [];
    for (const token of tokens) {
      const trimmed = token.trim();
      if (!trimmed) continue;

      const hasKhmer = /[\u1780-\u17FF]/.test(trimmed);
      if (hasKhmer) {
        const km = normalizeKhmerForVits(trimmed);
        if (km) {
          clauseSegments.push({ text: km, lang: 'km', pauseAfterMs: 65 });
        }
      } else {
        const en = trimmed.replace(/[^A-Za-z0-9'.,!?\-: ]/g, ' ').replace(/\s+/g, ' ').trim();
        if (en && /[A-Za-z0-9]/.test(en)) {
          clauseSegments.push({ text: en, lang: 'en', pauseAfterMs: 65 });
        }
      }
    }

    if (clauseSegments.length > 0) {
      clauseSegments[clauseSegments.length - 1].pauseAfterMs = clausePause;
      segments.push(...clauseSegments);
    }
  }

  return segments;
}

/**
 * Generates an instant, zero-API Latin phonetic romanization guide for Khmer script.
 */
export function romanizeKhmerText(input: string): string {
  const cleaned = input.replace(/\u200b/g, ' ').trim();
  if (!cleaned) return '';

  let out = '';
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '្') {
      continue;
    }
    if (ch in KHMER_ROMANIZATION_MAP) {
      const mapped = KHMER_ROMANIZATION_MAP[ch];
      out += mapped;
      // Add subtle inherent 'a' after standalone Khmer consonant followed by consonant/space/end
      const code = ch.charCodeAt(0);
      const isConsonant = code >= 0x1780 && code <= 0x17a2;
      if (isConsonant) {
        const next = cleaned[i + 1];
        const nextCode = next ? next.charCodeAt(0) : 0;
        const nextIsVowel = nextCode >= 0x17b6 && nextCode <= 0x17c8;
        const nextIsSubscript = next === '្';
        if (!nextIsVowel && !nextIsSubscript) {
          out += 'a';
        }
      }
    } else {
      out += ch;
    }
  }

  return out.replace(/\s+/g, ' ').trim();
}
