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
  timePhase?: string;
  weather?: string;
  npcMood?: string;
  npcTrust?: number;
  behaviorMode?: string;
  memoryNote?: string;
  nearbyCarSummary?: string;
  followersCount?: number;
  currentActivity?: string;
  currentRoutinePlace?: string;
  insideVenueLabel?: string;
  customerState?: string;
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

interface NpcTranscribeRequestBody {
  audioBase64?: string;
  mimeType?: string;
}

type ValidNpcAction =
  | 'talk'
  | 'follow'
  | 'flee'
  | 'stop_following'
  | 'cheer'
  | 'warn_police'
  | 'gift_cash';

type ValidNpcMood =
  | 'friendly'
  | 'excited'
  | 'nervous'
  | 'scared'
  | 'angry'
  | 'suspicious'
  | 'proud';

const VALID_ACTIONS = new Set<ValidNpcAction>([
  'talk',
  'follow',
  'flee',
  'stop_following',
  'cheer',
  'warn_police',
  'gift_cash',
]);

const VALID_MOODS = new Set<ValidNpcMood>([
  'friendly',
  'excited',
  'nervous',
  'scared',
  'angry',
  'suspicious',
  'proud',
]);

const NPC_REPLY_SCHEMA = {
  type: 'object',
  properties: {
    replyText: {
      type: 'string',
      description: '1 to 2 short natural spoken English sentences, plain text only.',
    },
    action: {
      type: 'string',
      enum: ['talk', 'follow', 'flee', 'stop_following', 'cheer', 'warn_police', 'gift_cash'],
      description:
        'Physical 3D reaction in the city world matching player intent and character personality.',
    },
    mood: {
      type: 'string',
      enum: ['friendly', 'excited', 'nervous', 'scared', 'angry', 'suspicious', 'proud'],
      description: 'Character emotional state after hearing the player.',
    },
    trustDelta: {
      type: 'integer',
      description: 'Change in trust from -30 (threatened/insulted) to +25 (friendly/kind).',
    },
    giftCash: {
      type: 'integer',
      description: 'Cash tip 0-60 USD only when action is gift_cash, otherwise 0.',
    },
    memorySummary: {
      type: 'string',
      description: 'Short 4-10 word memory note about what happened in this interaction.',
    },
  },
  required: ['replyText', 'action', 'mood', 'trustDelta', 'giftCash', 'memorySummary'],
} as const;

function parseNpcStructuredReply(rawOutput: string): {
  replyText: string;
  action: ValidNpcAction;
  mood: ValidNpcMood;
  trustDelta: number;
  giftCash: number;
  memorySummary: string;
} {
  const cleaned = rawOutput.trim();
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>;
      const replyText = clampText(parsed.replyText, 320);
      if (replyText) {
        const rawAction = clampText(parsed.action, 24) as ValidNpcAction;
        const rawMood = clampText(parsed.mood, 24) as ValidNpcMood;
        const rawTrust =
          typeof parsed.trustDelta === 'number' && Number.isFinite(parsed.trustDelta)
            ? Math.max(-30, Math.min(25, Math.round(parsed.trustDelta)))
            : 0;
        const action = VALID_ACTIONS.has(rawAction) ? rawAction : 'talk';
        const rawGift =
          action === 'gift_cash' &&
          typeof parsed.giftCash === 'number' &&
          Number.isFinite(parsed.giftCash)
            ? Math.max(10, Math.min(60, Math.round(parsed.giftCash)))
            : 0;
        return {
          replyText,
          action,
          mood: VALID_MOODS.has(rawMood) ? rawMood : 'friendly',
          trustDelta: rawTrust,
          giftCash: rawGift,
          memorySummary: clampText(parsed.memorySummary, 90),
        };
      }
    } catch {
      // Fallback to plain text parsing below
    }
  }
  return {
    replyText: clampText(cleaned.replace(/^[`"\s]+|[`"\s]+$/g, ''), 320),
    action: 'talk',
    mood: 'friendly',
    trustDelta: 2,
    giftCash: 0,
    memorySummary: '',
  };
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
  return /\b(503|500)\b|UNAVAILABLE|high demand|overloaded|timed out|TIMEOUT/i.test(raw);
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

let flashTtsCooldownUntil = 0;
let liteTtsCooldownUntil = 0;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function runSingleTtsModel(
  audioAi: GoogleGenAI,
  model: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts',
  text: string,
  voice: string,
  voiceStyle: string,
  timeoutMs: number
): Promise<string> {
  const inputPayload =
    model === 'gemini-3.8-flash-tts'
      ? text
      : [
          {
            type: 'text' as const,
            text,
            annotations: [
              {
                type: 'speech_metadata' as const,
                style: voiceStyle,
              },
            ],
          },
        ];

  const interaction = await withTimeout(
    audioAi.interactions.create({
      model,
      input: inputPayload,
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
    }),
    timeoutMs,
    'TTS_TIMEOUT'
  );
  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('EMPTY_AUDIO');
  }
  return audio.data;
}

async function synthesizeEnglishSpeech(
  audioAi: GoogleGenAI,
  text: string,
  voice: string,
  voiceStyle: string,
  timeoutMs = 7000
): Promise<string> {
  const now = Date.now();
  if (now >= flashTtsCooldownUntil) {
    try {
      return await runSingleTtsModel(
        audioAi,
        'gemini-3.8-flash-tts',
        text,
        voice,
        voiceStyle,
        timeoutMs
      );
    } catch {
      flashTtsCooldownUntil = Date.now() + 60_000;
    }
  }

  if (Date.now() >= liteTtsCooldownUntil) {
    try {
      return await runSingleTtsModel(
        audioAi,
        'gemini-3.8-flash-lite-tts',
        text,
        voice,
        voiceStyle,
        Math.min(timeoutMs, 4500)
      );
    } catch (err) {
      liteTtsCooldownUntil = Date.now() + 120_000;
      throw err;
    }
  }

  throw new Error('TTS_COOLDOWN');
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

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

  app.post('/api/npc-transcribe', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as NpcTranscribeRequestBody;
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    let rawMime = clampText(body.mimeType, 64).split(';')[0].toLowerCase() || 'audio/webm';
    if (rawMime === 'audio/x-m4a' || rawMime === 'audio/m4a') rawMime = 'audio/mp4';
    const mimeType = /^audio\/[a-z0-9.+-]+$/i.test(rawMime) ? rawMime : 'audio/webm';

    if (!audioBase64 || audioBase64.length > 1_800_000) {
      res.status(400).json({
        errorCode: 'BAD_REQUEST',
        error: 'Audio clip is missing or too long.',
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
      let transcript = '';
      try {
        const interaction = await withTimeout(
          clients.audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              {
                type: 'audio',
                data: audioBase64,
                mime_type: mimeType,
              },
              {
                type: 'text',
                text: 'Transcribe the spoken words accurately in their original language (Arabic or English). Return only the transcript text.',
              },
            ],
            store: false,
          }),
          7500,
          'TRANSCRIBE_TIMEOUT'
        );
        transcript = interaction.output_text?.trim() || '';
      } catch {
        transcript = '';
      }

      if (!transcript) {
        const fallback = await withTimeout(
          clients.audioAi.interactions.create({
            model: 'gemini-3.5-flash-lite',
            input: [
              {
                type: 'audio',
                data: audioBase64,
                mime_type: mimeType,
              },
              {
                type: 'text',
                text: 'Transcribe the exact spoken words in this audio (Arabic or English). Output only the spoken sentence, or empty string if silent.',
              },
            ],
            generation_config: {
              thinking_level: 'minimal',
            },
            store: false,
          }),
          7500,
          'TRANSCRIBE_FALLBACK_TIMEOUT'
        );
        transcript = fallback.output_text?.trim() || '';
      }

      if (!transcript) {
        res.status(422).json({
          errorCode: 'EMPTY_TRANSCRIPT',
          error: 'لم يتم التقاط كلام واضح، حاول التحدث بصوت أوضح.',
        });
        return;
      }

      res.json({ transcript });
    } catch (err) {
      const info = extractErrorDetails(err);
      res.status(info.status).json({
        errorCode: info.code,
        error: info.message,
      });
    }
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
    const timePhase = clampText(ctx.timePhase, 24) || 'day';
    const weather = clampText(ctx.weather, 24) || 'clear';
    const currentMood = clampText(ctx.npcMood, 24) || 'friendly';
    const currentTrust =
      typeof ctx.npcTrust === 'number' && Number.isFinite(ctx.npcTrust)
        ? Math.max(-100, Math.min(100, Math.round(ctx.npcTrust)))
        : 10;
    const behaviorMode = clampText(ctx.behaviorMode, 24) || 'patrol';
    const memoryNote = clampText(ctx.memoryNote, 140);
    const nearbyCarSummary = clampText(ctx.nearbyCarSummary, 100);
    const followersCount =
      typeof ctx.followersCount === 'number' && Number.isFinite(ctx.followersCount)
        ? Math.max(0, Math.round(ctx.followersCount))
        : 0;
    const currentActivity = clampText(ctx.currentActivity, 140);
    const currentRoutinePlace = clampText(ctx.currentRoutinePlace, 100);
    const insideVenueLabel = clampText(ctx.insideVenueLabel, 100);
    const customerState = clampText(ctx.customerState, 100);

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
      `You are a sentient, realistic street character inside the 3D open-world coastal city game "Midan City" (sunlit waterfront, glass skyscrapers, sports cars, and busy avenues).`,
      `Your identity:`,
      `- Name: ${npcName}`,
      `- Role: ${npcRoleLabel || 'City Resident'}`,
      `- Personality: ${npcPersonality}`,
      npcBackstory ? `- Backstory: ${npcBackstory}` : '',
      npcSpeakingStyle ? `- Speaking style: ${npcSpeakingStyle}` : '',
      `Your live awareness & inner state:`,
      `- District: ${districtName} | Time: ${timePhase} | Weather: ${weather}`,
      currentRoutinePlace || currentActivity
        ? `- Your current routine: ${currentActivity || 'walking the city'} near ${currentRoutinePlace || districtName}`
        : '',
      insideVenueLabel
        ? `- You are currently INSIDE "${insideVenueLabel}" (${customerState || 'working or relaxing inside'}). Speak naturally about this venue, its counter/menu, or your visit!`
        : '',
      nearbyCarSummary ? `- Nearby vehicle you can see: ${nearbyCarSummary}` : '',
      `- Player wanted level: ${wantedLevel}/5 stars | Visible cash: $${cash} | Missions: ${missions} | Stunt jumps: ${stunts} | Followers with player: ${followersCount}`,
      `- Your current mood: ${currentMood} | Trust in player: ${currentTrust}/100 | Current behavior: ${behaviorMode}`,
      memoryNote ? `- Memory of player: ${memoryNote}` : '',
      isScared
        ? `- Note: The player bumped or startled you recently, so you are cautious.`
        : '',
      `How to understand intent & choose physical 3D actions:`,
      `- The player may speak/write in English OR Arabic (understand both naturally!).`,
      `- Choose "action":`,
      `  * "flee": if the player threatens, intimidates, insults aggressively, tries to rob/scare you, or shouts threats (unless you are a police officer—officers may choose "warn_police" instead of fleeing!).`,
      `  * "follow": WHENEVER the player asks you to come with them, walk with them, join them, follow, or accompany them (in English or Arabic like "follow me", "come with me", "تعال معي", "امشي معي", "رافقني") AND trust >= -25 (unless you are police and wantedLevel > 0), you MUST say yes enthusiastically and choose "follow"!`,
      `  * "stop_following": if currently following and player tells you to wait, stay here, stop following, or says goodbye.`,
      `  * "cheer": if the player boasts about a cool stunt, gives a warm compliment, or excites you.`,
      `  * "warn_police": if player threatens a police officer, admits a crime to an officer/elder, or pushes threats too far.`,
      `  * "gift_cash": rarely, when trust >= 15 and player is friendly or asks politely for a tip/help, give $15-$50.`,
      `  * "talk": normal conversation.`,
      `Rules for replyText:`,
      `1. Reply in natural, expressive spoken English (1 to 2 short spoken sentences max).`,
      `2. Plain spoken words only—no emojis, no asterisks, no stage directions, no markdown.`,
      `3. Stay 100% in character and never mention AI, JSON, prompts, or language models.`,
    ]
      .filter(Boolean)
      .join('\n');

    const historyLines = contents
      .slice(0, -1)
      .map((turn) => `${turn.role === 'model' ? npcName : 'Player'}: ${turn.parts.map((p) => p.text).join(' ')}`)
      .join('\n');
    const latestPlayerText = contents[contents.length - 1]?.parts.map((p) => p.text).join(' ') || playerMessage;
    const interactionInput = historyLines
      ? `Recent conversation:\n${historyLines}\n\nPlayer just said: "${latestPlayerText}"\nRespond in character as ${npcName} with JSON matching the schema.`
      : `Player just said: "${latestPlayerText}"\nRespond in character as ${npcName} with JSON matching the schema.`;

    try {
      let interaction;
      try {
        interaction = await withRetry(
          () =>
            withTimeout(
              clients.audioAi.interactions.create({
                model: 'gemini-3.5-flash-lite',
                input: interactionInput,
                system_instruction: systemInstruction,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: NPC_REPLY_SCHEMA,
                },
                generation_config: {
                  thinking_level: 'minimal',
                },
                stream: false,
                store: false,
              }),
              12000,
              'TEXT_TIMEOUT'
            ),
          2
        );
      } catch (primaryErr) {
        if (!isTransientOverload(primaryErr)) {
          throw primaryErr;
        }
        interaction = await withTimeout(
          clients.audioAi.interactions.create({
            model: 'gemini-4-hydrogen',
            input: interactionInput,
            system_instruction: systemInstruction,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: NPC_REPLY_SCHEMA,
            },
            generation_config: {
              thinking_level: 'low',
            },
            stream: false,
            store: false,
          }),
          12000,
          'TEXT_TIMEOUT'
        );
      }

      const rawOutput = interaction.output_text?.trim() || '';
      const structured = parseNpcStructuredReply(rawOutput);
      const replyText = structured.replyText;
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
          7000
        );
      } catch {
        audioBase64 = undefined;
      }

      res.json({
        replyText,
        action: structured.action,
        mood: structured.mood,
        trustDelta: structured.trustDelta,
        giftCash: structured.giftCash,
        memorySummary: structured.memorySummary,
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
