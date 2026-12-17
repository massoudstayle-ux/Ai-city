import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';

interface ChatHistoryTurn {
  sender: 'player' | 'npc';
  text: string;
}

interface WorldContextPayload {
  districtName?: string;
  wantedLevel?: number;
  cash?: number;
  stuntsCompleted?: number;
  missionsCompleted?: number;
  scared?: boolean;
}

interface NpcVoiceChatRequestBody {
  npcId?: string;
  npcName?: string;
  npcRoleLabel?: string;
  npcPersonality?: string;
  npcBackstory?: string;
  npcSpeakingStyle?: string;
  voice?: string;
  voiceStyle?: string;
  playerMessage?: string;
  history?: ChatHistoryTurn[];
  worldContext?: WorldContextPayload;
}

interface NpcTtsRequestBody {
  text?: string;
  voice?: string;
  voiceStyle?: string;
}

const VALID_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

let cachedApiKey = process.env.GEMINI_API_KEY?.trim() || '';
let sharedAi: GoogleGenAI | null = cachedApiKey
  ? new GoogleGenAI({
      apiKey: cachedApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

let sharedAudioAi: GoogleGenAI | null = cachedApiKey
  ? new GoogleGenAI({
      apiKey: cachedApiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function getGeminiClients(): { ai: GoogleGenAI; audioAi: GoogleGenAI } | null {
  const key = process.env.GEMINI_API_KEY?.trim() || '';
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (key !== cachedApiKey || !sharedAi || !sharedAudioAi) {
    cachedApiKey = key;
    sharedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    sharedAudioAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { ai: sharedAi, audioAi: sharedAudioAi };
}

function clampText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientOverload(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return /\b(503|500)\b|UNAVAILABLE|high demand|overloaded|timed out/i.test(raw);
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts - 1 && isTransientOverload(err)) {
        await sleep(350 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function extractErrorDetails(err: unknown): { status: number; message: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const statusMatch = raw.match(/\b(400|401|403|404|429|500|503)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : 500;

  if (/API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(raw) || status === 401 || status === 403) {
    return {
      status: 403,
      code: 'INVALID_API_KEY',
      message: 'Gemini API key is invalid or rejected. Check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|quota|429/i.test(raw) || status === 429) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message: 'Gemini quota exceeded temporarily. Please try again shortly.',
    };
  }
  if (isTransientOverload(err)) {
    return {
      status: 503,
      code: 'MODEL_BUSY',
      message: 'Gemini is busy right now. Try sending again in a moment.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 502,
    code: 'GEMINI_UPSTREAM_ERROR',
    message: 'Could not reach Gemini right now. Please try again.',
  };
}

async function synthesizeEnglishSpeech(
  audioAi: GoogleGenAI,
  text: string,
  voice: string,
  voiceStyle: string,
  timeoutMs = 6500
): Promise<string> {
  const ttsPromise = audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text,
        annotations: [
          {
            type: 'speech_metadata',
            style: voiceStyle,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'en-US',
          voice,
        },
      ],
    },
    store: false,
  });

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('TTS_TIMEOUT')), timeoutMs);
  });

  const interaction = await Promise.race([ttsPromise, timeoutPromise]);
  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('EMPTY_AUDIO');
  }
  return audio.data;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  app.use('/api', (req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiClients()),
    });
  });

  app.post('/api/npc-voice-reply', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as NpcVoiceChatRequestBody;
    const playerMessage = clampText(body.playerMessage, 400);
    const npcName = clampText(body.npcName, 80);
    const npcRoleLabel = clampText(body.npcRoleLabel, 80);
    const npcPersonality = clampText(body.npcPersonality, 300);
    const npcBackstory = clampText(body.npcBackstory, 350);
    const npcSpeakingStyle = clampText(body.npcSpeakingStyle, 220);
    const requestedVoice = clampText(body.voice, 32);
    const voice = VALID_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';
    const voiceStyle =
      clampText(body.voiceStyle, 180) || 'Natural, expressive English character voice';

    if (!playerMessage || !npcName || !npcPersonality) {
      res.status(400).json({
        errorCode: 'BAD_REQUEST',
        error: 'Incomplete conversation payload.',
      });
      return;
    }

    const clients = getGeminiClients();
    if (!clients) {
      res.status(503).json({
        errorCode: 'MISSING_API_KEY',
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const ctx = body.worldContext ?? {};
    const districtName = clampText(ctx.districtName, 80) || 'Downtown';
    const wantedLevel =
      typeof ctx.wantedLevel === 'number' && Number.isFinite(ctx.wantedLevel)
        ? Math.max(0, Math.min(5, Math.round(ctx.wantedLevel)))
        : 0;
    const cash =
      typeof ctx.cash === 'number' && Number.isFinite(ctx.cash)
        ? Math.max(0, Math.round(ctx.cash))
        : 500;
    const stunts =
      typeof ctx.stuntsCompleted === 'number' && Number.isFinite(ctx.stuntsCompleted)
        ? Math.max(0, Math.round(ctx.stuntsCompleted))
        : 0;
    const missions =
      typeof ctx.missionsCompleted === 'number' && Number.isFinite(ctx.missionsCompleted)
        ? Math.max(0, Math.round(ctx.missionsCompleted))
        : 0;
    const isScared = Boolean(ctx.scared);

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-10) : [];
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

    for (const turn of rawHistory) {
      const text = clampText(turn?.text, 400);
      if (!text) continue;
      const role = turn?.sender === 'npc' ? 'model' : 'user';
      if (contents.length === 0 && role === 'model') {
        contents.push({ role: 'user', parts: [{ text: 'Hey there!' }] });
      }
      if (contents.length > 0 && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts[0].text += `\n${text}`;
      } else {
        contents.push({ role, parts: [{ text }] });
      }
    }

    if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
      contents[contents.length - 1].parts[0].text += `\n${playerMessage}`;
    } else {
      contents.push({ role: 'user', parts: [{ text: playerMessage }] });
    }

    const systemInstruction = [
      `You are a real street character inside the 3D open-world coastal city game "Midan City" (sunlit waterfront, glass skyscrapers, sports cars, and busy avenues).`,
      `Your identity:`,
      `- Name: ${npcName}`,
      `- Role: ${npcRoleLabel || 'City Resident'}`,
      `- Personality: ${npcPersonality}`,
      npcBackstory ? `- Backstory: ${npcBackstory}` : '',
      npcSpeakingStyle ? `- Speaking style: ${npcSpeakingStyle}` : '',
      `Live street context around you:`,
      `- Current district: ${districtName}`,
      `- Player wanted level: ${wantedLevel} out of 5 stars`,
      `- Player visible cash: $${cash}, completed missions: ${missions}, stunt jumps: ${stunts}`,
      isScared
        ? `- Note: The player bumped or startled you recently, so react with realistic caution or attitude matching your personality.`
        : '',
      `Rules for your spoken reply:`,
      `1. Reply strictly in natural, lively spoken English.`,
      `2. Keep it concise and punchy (1 to 2 short spoken sentences max) so it sounds great read aloud.`,
      `3. Plain spoken words only—no emojis, no asterisks, no stage directions, no markdown.`,
      `4. Stay 100% in character and never mention AI or language models.`,
    ]
      .filter(Boolean)
      .join('\n');

    const historyLines = contents
      .slice(0, -1)
      .map((turn) => `${turn.role === 'model' ? npcName : 'Player'}: ${turn.parts.map((p) => p.text).join(' ')}`)
      .join('\n');
    const latestPlayerText = contents[contents.length - 1]?.parts.map((p) => p.text).join(' ') || playerMessage;
    const interactionInput = historyLines
      ? `Recent conversation:\n${historyLines}\n\nPlayer just said: "${latestPlayerText}"\nReply as ${npcName} in 1-2 short natural spoken English sentences.`
      : latestPlayerText;

    try {
      let interaction;
      try {
        interaction = await withRetry(
          () =>
            clients.audioAi.interactions.create({
              model: 'gemini-3.5-flash-lite',
              input: interactionInput,
              system_instruction: systemInstruction,
              generation_config: {
                thinking_level: 'minimal',
              },
              stream: false,
              store: false,
            }),
          2
        );
      } catch (primaryErr) {
        if (!isTransientOverload(primaryErr)) {
          throw primaryErr;
        }
        interaction = await clients.audioAi.interactions.create({
          model: 'gemini-4-hydrogen',
          input: interactionInput,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: 'low',
          },
          stream: false,
          store: false,
        });
      }

      const replyText = interaction.output_text?.trim();
      if (!replyText) {
        res.status(502).json({
          errorCode: 'EMPTY_REPLY',
          error: 'No reply received from Gemini. Please try again.',
        });
        return;
      }

      let audioBase64: string | undefined;
      try {
        audioBase64 = await synthesizeEnglishSpeech(
          clients.audioAi,
          replyText,
          voice,
          voiceStyle,
          6500
        );
      } catch {
        audioBase64 = undefined;
      }

      res.json({
        replyText,
        ...(audioBase64
          ? { audioBase64, mimeType: 'audio/wav' }
          : { ttsUnavailable: true }),
      });
    } catch (err) {
      const info = extractErrorDetails(err);
      res.status(info.status).json({
        errorCode: info.code,
        error: info.message,
      });
    }
  });

  app.post('/api/npc-tts', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as NpcTtsRequestBody;
    const text = clampText(body.text, 500);
    const requestedVoice = clampText(body.voice, 32);
    const voice = VALID_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';
    const voiceStyle =
      clampText(body.voiceStyle, 180) || 'Natural, expressive English character voice';

    if (!text) {
      res.status(400).json({
        errorCode: 'BAD_REQUEST',
        error: 'Text for speech synthesis is empty.',
      });
      return;
    }

    const clients = getGeminiClients();
    if (!clients) {
      res.status(503).json({
        errorCode: 'MISSING_API_KEY',
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const audioBase64 = await synthesizeEnglishSpeech(
        clients.audioAi,
        text,
        voice,
        voiceStyle
      );

      res.json({
        audioBase64,
        mimeType: 'audio/wav',
      });
    } catch (err) {
      const info = extractErrorDetails(err);
      res.status(info.status).json({
        errorCode: info.code,
        error: info.message,
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const rootDir = process.cwd();

  if (!isProd) {
    if (process.env.DISABLE_HMR === undefined) {
      process.env.DISABLE_HMR = 'true';
    }
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : undefined,
        watch: hmrDisabled ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(rootDir, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Midan 3D server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
