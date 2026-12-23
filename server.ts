import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { DEFAULT_VOICE_PROFILES, TTS_ENGINES } from './src/lib/engines.ts';
import { parseWavHeader } from './src/lib/audio-utils.ts';
import {
  analyzeVoiceCloneOpenSource,
  synthesizeOpenSourceSpeech,
  transcribeAndTranslateOpenSource,
  translateTextsOpenSource,
} from './src/lib/open-source-ai.ts';
import type { TtsEngineId, VoiceProfile } from './src/lib/types.ts';

const ttsMemoryCache = new Map<
  string,
  { audioBase64: string; durationSec: number; romanization?: string }
>();

function setTtsCache(
  key: string,
  val: { audioBase64: string; durationSec: number; romanization?: string }
) {
  if (ttsMemoryCache.size >= 120) {
    const firstKey = ttsMemoryCache.keys().next().value;
    if (firstKey) ttsMemoryCache.delete(firstKey);
  }
  ttsMemoryCache.set(key, val);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  // 1. Open-Source Khmer & Multilingual TTS Endpoint (Zero Token · Zero Quota)
  app.post('/api/tts', async (req, res) => {
    try {
      const body = req.body as {
        text?: string;
        engineId?: TtsEngineId;
        voiceProfile?: Partial<VoiceProfile>;
        speedRate?: number;
        styleOverride?: string;
        includeRomanization?: boolean;
        customEndpointUrl?: string;
      };

      const rawText = (body.text ?? '').trim();
      if (!rawText) {
        res.status(400).json({
          error: 'Please enter Khmer or multilingual text to synthesize.',
        });
        return;
      }
      if (rawText.length > 4000) {
        res.status(400).json({
          error: 'Text exceeds the 4,000-character synthesis limit per clip.',
        });
        return;
      }

      const engineSpec =
        TTS_ENGINES.find((e) => e.id === body.engineId) ?? TTS_ENGINES[0];
      const fallbackVoice = DEFAULT_VOICE_PROFILES[0];
      const voiceProfile: Partial<VoiceProfile> = {
        ...fallbackVoice,
        ...(body.voiceProfile ?? {}),
      };
      const voiceName = voiceProfile.name ?? fallbackVoice.name;

      // Optional self-hosted open-source TTS server forwarding (XTTS-v2 / F5-TTS / Kiri FastAPI)
      const customUrl = (body.customEndpointUrl ?? '').trim();
      if (customUrl) {
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(customUrl);
          if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
            throw new Error('Invalid protocol');
          }
        } catch {
          res.status(400).json({
            error:
              'Custom open-source endpoint must be a valid http:// or https:// URL.',
          });
          return;
        }

        const upstream = await fetch(parsedUrl.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: rawText,
            model: engineSpec.id,
            voice: voiceName,
            speed: body.speedRate ?? 1.0,
          }),
        });

        if (!upstream.ok) {
          res.status(502).json({
            error: `Custom TTS endpoint returned HTTP ${upstream.status}.`,
          });
          return;
        }

        const contentType = upstream.headers.get('content-type') || 'audio/wav';
        const arrayBuf = await upstream.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        let durationSec = 0;
        try {
          if (contentType.includes('wav')) {
            durationSec = parseWavHeader(bytes).durationSec;
          }
        } catch {
          durationSec = 0;
        }

        res.json({
          audioBase64: Buffer.from(bytes).toString('base64'),
          mimeType: contentType.split(';')[0],
          durationSec,
          engineUsed: engineSpec.id,
          voiceName,
          normalizedKhmerText: rawText,
        });
        return;
      }

      const speedRate = Number(body.speedRate ?? 1.0);
      const cacheKey = `${engineSpec.id}|${voiceProfile.id ?? voiceName}|${voiceProfile.pitchHint ?? ''}|${speedRate}|${Boolean(body.includeRomanization)}|${rawText}`;
      const cached = ttsMemoryCache.get(cacheKey);
      if (cached) {
        res.json({
          audioBase64: cached.audioBase64,
          mimeType: 'audio/wav',
          durationSec: cached.durationSec,
          engineUsed: engineSpec.id,
          voiceName,
          normalizedKhmerText: rawText,
          romanization: cached.romanization,
        });
        return;
      }

      const synthesized = await synthesizeOpenSourceSpeech({
        text: rawText,
        engineId: engineSpec.id,
        voiceProfile,
        speedRate,
        includeRomanization: Boolean(body.includeRomanization),
      });

      setTtsCache(cacheKey, {
        audioBase64: synthesized.audioBase64,
        durationSec: synthesized.durationSec,
        romanization: synthesized.romanization,
      });

      res.json({
        audioBase64: synthesized.audioBase64,
        mimeType: 'audio/wav',
        durationSec: synthesized.durationSec,
        engineUsed: engineSpec.id,
        voiceName,
        normalizedKhmerText: synthesized.normalizedKhmerText,
        romanization: synthesized.romanization,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Open-source speech synthesis failed.',
      });
    }
  });

  // 2. Open-Source Whisper ASR + NLLB Khmer Translation (Zero Token · Zero Quota)
  app.post('/api/srt/transcribe', async (req, res) => {
    try {
      const body = req.body as {
        audioBase64?: string;
        mimeType?: string;
        sourceLanguage?: string;
        targetLanguage?: string;
      };

      const base64Audio = (body.audioBase64 ?? '').trim();
      if (!base64Audio) {
        res.status(400).json({
          error: 'No audio or video payload provided for subtitle generation.',
        });
        return;
      }

      const result = await transcribeAndTranslateOpenSource({
        audioBase64: base64Audio,
        mimeType: body.mimeType || 'audio/wav',
        sourceLanguage: body.sourceLanguage || 'auto',
        targetLanguage: body.targetLanguage || 'km',
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Open-source subtitle transcription failed.',
      });
    }
  });

  // 2b. Open-Source Batch Subtitle Cue Translation (NLLB 600M Khmer <-> English)
  app.post('/api/srt/translate', async (req, res) => {
    try {
      const body = req.body as {
        cues?: Array<{ id?: string; text?: string }>;
        targetLanguage?: 'km' | 'en';
      };

      const inputCues = Array.isArray(body.cues) ? body.cues : [];
      const validCues = inputCues
        .filter(
          (c) =>
            typeof c?.id === 'string' &&
            typeof c?.text === 'string' &&
            c.text.trim().length > 0
        )
        .slice(0, 60);

      if (validCues.length === 0) {
        res.status(400).json({
          error: 'Please load or paste subtitle cues before translating.',
        });
        return;
      }

      const targetLanguage = body.targetLanguage === 'en' ? 'en' : 'km';
      const translatedList = await translateTextsOpenSource(
        validCues.map((c) => (c.text ?? '').trim()),
        targetLanguage
      );

      const translations = validCues.map((c, idx) => ({
        id: String(c.id),
        translatedText: translatedList[idx] || String(c.text).trim(),
      }));

      res.json({ translations });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Open-source subtitle translation failed.',
      });
    }
  });

  // 3. Open-Source Local Acoustic DSP Voice Cloning Analysis (Zero Token · Zero Quota)
  app.post('/api/voice-clone/analyze', async (req, res) => {
    try {
      const body = req.body as {
        audioBase64?: string;
        mimeType?: string;
        voiceName?: string;
        khmerLabel?: string;
        engineAffinity?: TtsEngineId;
        durationSec?: number;
      };

      const voiceName = (body.voiceName ?? '').trim();
      const base64Audio = (body.audioBase64 ?? '').trim();
      if (!voiceName) {
        res.status(400).json({
          error: 'Please provide a name for your custom cloned voice.',
        });
        return;
      }
      if (!base64Audio) {
        res.status(400).json({
          error:
            'Please upload or record a reference voice sample (WAV, MP3, or WebM).',
        });
        return;
      }

      const profile = await analyzeVoiceCloneOpenSource({
        audioBase64: base64Audio,
        mimeType: body.mimeType || 'audio/wav',
        voiceName,
        khmerLabel: body.khmerLabel,
        engineAffinity: body.engineAffinity || 'kiri-tts',
        durationSec: Number(body.durationSec ?? 0),
      });

      res.json({ profile });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Open-source voice cloning analysis failed.',
      });
    }
  });

  // 4. Open-Source Demo Spoken Audio Clip Generator (Zero Token · Zero Quota)
  app.post('/api/demo-audio', async (_req, res) => {
    try {
      const demoCacheKey = 'demo-phnom-penh-oss-v1';
      const cached = ttsMemoryCache.get(demoCacheKey);
      if (cached) {
        res.json({
          audioBase64: cached.audioBase64,
          mimeType: 'audio/wav',
          durationSec: cached.durationSec,
          fileName: 'phnom-penh-documentary-sample.wav',
        });
        return;
      }

      const result = await synthesizeOpenSourceSpeech({
        text: 'Welcome to Phnom Penh. Today we are exploring open source Khmer speech synthesis and accurate bilingual subtitles.',
        engineId: 'mms-tts-eng',
        voiceProfile: DEFAULT_VOICE_PROFILES[1],
        speedRate: 1.0,
      });

      setTtsCache(demoCacheKey, {
        audioBase64: result.audioBase64,
        durationSec: result.durationSec,
      });

      res.json({
        audioBase64: result.audioBase64,
        mimeType: 'audio/wav',
        durationSec: result.durationSec,
        fileName: 'phnom-penh-documentary-sample.wav',
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to synthesize demo audio clip.',
      });
    }
  });

  // Vite middleware (dev) or static dist serving (production)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `KiriVoice Studio (100% Open-Source AI) listening on http://0.0.0.0:${port}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
