import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Send,
  X,
  AlertCircle,
  Loader2,
  Volume2,
  Square,
  AudioLines,
  Link2,
} from 'lucide-react';
import { NpcChatTarget } from '../game/types';

export interface NpcChatMessage {
  id: string;
  sender: 'player' | 'npc';
  text: string;
}

interface NpcChatModalProps {
  npc: NpcChatTarget;
  messages: NpcChatMessage[];
  districtName: string;
  wantedLevel: number;
  cash: number;
  stuntsCompleted: number;
  missionsCompleted: number;
  muted: boolean;
  onAppendMessage: (npcId: string, msg: NpcChatMessage) => void;
  onClose: () => void;
}

const BUILD_API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '')
  .trim()
  .replace(/\/+$/, '');

const EMBEDDED_SERVER_URL = 'https://midan-3d-open-world-city.ai.studio';

const SERVER_URL_STORAGE_KEY = 'midan_server_url_v1';

function readStoredServerUrl(): string {
  try {
    const val = (localStorage.getItem(SERVER_URL_STORAGE_KEY) || '')
      .trim()
      .replace(/\/+$/, '');
    if (/ais-(dev|pre)-/i.test(val)) {
      return '';
    }
    return val;
  } catch {
    return '';
  }
}

function isRunningInNativeApk(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return (
    Boolean(w.Capacitor?.isNativePlatform?.()) ||
    window.location.protocol === 'capacitor:'
  );
}

interface VoiceApiPayload {
  replyText?: string;
  audioBase64?: string;
  mimeType?: string;
  ttsUnavailable?: boolean;
  error?: string;
  ok?: boolean;
  geminiConfigured?: boolean;
}

function tryParseJson(raw: string): VoiceApiPayload | null {
  try {
    return JSON.parse(raw) as VoiceApiPayload;
  } catch {
    return null;
  }
}

function base64ToWavBlobUrl(base64: string, mimeType = 'audio/wav'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export const NpcChatModal: React.FC<NpcChatModalProps> = ({
  npc,
  messages,
  districtName,
  wantedLevel,
  cash,
  stuntsCompleted,
  missionsCompleted,
  muted,
  onAppendMessage,
  onClose,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(null);
  const [lastReplyText, setLastReplyText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const nativeApk = isRunningInNativeApk();
  const initialServerUrl =
    BUILD_API_BASE || readStoredServerUrl() || (nativeApk ? EMBEDDED_SERVER_URL : '');

  const [serverBaseUrl, setServerBaseUrl] = useState<string>(initialServerUrl);
  const [showServerSetup, setShowServerSetup] = useState(false);
  const [serverInput, setServerInput] = useState<string>(
    initialServerUrl || EMBEDDED_SERVER_URL
  );
  const [testingServer, setTestingServer] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const ownedUrlsRef = useRef<Set<string>>(new Set());
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const latestNpcMessage =
    [...messages].reverse().find((m) => m.sender === 'npc')?.text ||
    lastReplyText ||
    npc.greeting;

  const stopAudio = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore speechSynthesis errors on unsupported WebViews
    }
    if (mountedRef.current) {
      setIsSpeaking(false);
    }
  }, []);

  const speakWithDeviceTts = useCallback(
    (text: string): boolean => {
      try {
        if (
          typeof window === 'undefined' ||
          !('speechSynthesis' in window) ||
          typeof SpeechSynthesisUtterance === 'undefined'
        ) {
          return false;
        }
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-US';
        utterance.rate = 1;
        utterance.pitch = 1;
        const finish = () => {
          if (mountedRef.current) {
            setIsSpeaking(false);
          }
        };
        utterance.onend = finish;
        utterance.onerror = finish;
        if (mountedRef.current) {
          setIsSpeaking(true);
        }
        window.speechSynthesis.speak(utterance);
        return true;
      } catch {
        if (mountedRef.current) {
          setIsSpeaking(false);
        }
        return false;
      }
    },
    []
  );

  const playAudioUrl = useCallback(
    (url: string) => {
      stopAudio();
      if (!mountedRef.current) return;
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      setIsSpeaking(true);

      const finish = () => {
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null;
        }
        if (mountedRef.current) {
          setIsSpeaking(false);
        }
      };

      audio.addEventListener('ended', finish, { once: true });
      audio.addEventListener('error', finish, { once: true });
      void audio.play().catch(finish);
    },
    [stopAudio]
  );

  useEffect(() => {
    mountedRef.current = true;
    const ownedUrls = ownedUrlsRef.current;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
        activeAudioRef.current = null;
      }
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // Ignore cleanup errors
      }
      ownedUrls.forEach((url) => URL.revokeObjectURL(url));
      ownedUrls.clear();
    };
  }, []);

  useEffect(() => {
    requestSeqRef.current += 1;
    setErrorMsg(null);
    setInputValue('');
    setLastAudioUrl(null);
    setLastReplyText(npc.greeting);
    stopAudio();

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);

    if (isRunningInNativeApk() && !serverBaseUrl) {
      setErrorMsg(
        'لتشغيل صوت الذكاء الاصطناعي داخل APK، أدخل رابط الخادم المنشور (Deploy) أو اضبط API_BASE_URL عند البناء.'
      );
      return () => window.clearTimeout(focusTimer);
    }

    if (!muted && npc.greeting) {
      speakWithDeviceTts(npc.greeting);
    }

    return () => {
      window.clearTimeout(focusTimer);
    };
  }, [
    npc.id,
    npc.greeting,
    muted,
    serverBaseUrl,
    speakWithDeviceTts,
    stopAudio,
  ]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const seq = ++requestSeqRef.current;
    setErrorMsg(null);
    setInputValue('');
    stopAudio();

    const playerMsg: NpcChatMessage = {
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'player',
      text: trimmed,
    };

    const historySnapshot = messages.map((m) => ({
      sender: m.sender,
      text: m.text,
    }));

    // Stored in conversation memory for multi-turn context.
    onAppendMessage(npc.id, playerMsg);
    setSending(true);

    try {
      if (isRunningInNativeApk() && !serverBaseUrl) {
        setShowServerSetup(true);
        setErrorMsg(
          'التطبيق على الهاتف يحتاج رابط الخادم المنشور (Deploy). أضف الرابط في الأسفل أو في متغير API_BASE_URL.'
        );
        return;
      }

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 30000);
      let res: Response;
      let rawText: string;
      try {
        res = await fetch(`${serverBaseUrl}/api/npc-voice-reply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            npcId: npc.id,
            npcName: npc.name,
            npcRoleLabel: npc.roleLabel,
            npcPersonality: npc.personality,
            npcBackstory: npc.backstory,
            npcSpeakingStyle: npc.speakingStyle,
            voice: npc.voice,
            voiceStyle: npc.voiceStyle,
            playerMessage: trimmed,
            history: historySnapshot,
            worldContext: {
              districtName,
              wantedLevel,
              cash,
              stuntsCompleted,
              missionsCompleted,
              scared: npc.scared,
            },
          }),
        });
        rawText = await res.text();
      } finally {
        window.clearTimeout(timeoutId);
      }

      const data = tryParseJson(rawText);

      if (!mountedRef.current || requestSeqRef.current !== seq) return;

      if (!data) {
        if (nativeApk) {
          setShowServerSetup(true);
          setErrorMsg(
            'الرابط المضمن يتطلب تسجيل دخول Google من الهاتف. انشر المشروع على Render أو Cloud Run (وصول عام) ثم الصق الرابط واضغط ربط.'
          );
        } else {
          setErrorMsg('Invalid server response from AI voice service.');
        }
        return;
      }

      if (!res.ok || !data.replyText) {
        setErrorMsg(
          data.error || 'Could not get a reply right now. Try again.'
        );
        return;
      }

      onAppendMessage(npc.id, {
        id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: 'npc',
        text: data.replyText,
      });
      setLastReplyText(data.replyText);

      if (data.audioBase64) {
        const blobUrl = base64ToWavBlobUrl(
          data.audioBase64,
          data.mimeType || 'audio/wav'
        );
        ownedUrlsRef.current.add(blobUrl);
        setLastAudioUrl(blobUrl);
        if (!muted) {
          playAudioUrl(blobUrl);
        }
      } else {
        setLastAudioUrl(null);
        if (!muted) {
          speakWithDeviceTts(data.replyText);
        }
      }
    } catch (err) {
      if (mountedRef.current && requestSeqRef.current === seq) {
        const isTimeout = err instanceof DOMException && err.name === 'AbortError';
        if (nativeApk) {
          setShowServerSetup(true);
        }
        setErrorMsg(
          isTimeout
            ? 'استغرق الخادم وقتاً طويلاً للرد. حاول مرة أخرى.'
            : nativeApk
              ? 'تعذر الاتصال بخادم AI من التطبيق (رابط المعاينة محمي بتسجيل دخول Google). افتح Deploy في AI Studio على كمبيوتر أو انشر الخادم على Render ثم الصق الرابط العام في حقل AI Link.'
              : 'تعذر الاتصال بخادم Gemini. تأكد من تشغيل الخادم وحاول مرة أخرى.'
        );
      }
    } finally {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setSending(false);
        window.setTimeout(() => inputRef.current?.focus(), 40);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(inputValue);
  };

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = serverInput.trim().replace(/\/+$/, '');
    if (!cleaned || !/^https?:\/\//i.test(cleaned)) {
      setErrorMsg('أدخل رابطاً صحيحاً يبدأ بـ https://');
      return;
    }

    setTestingServer(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${cleaned}/api/health`);
      const rawText = await res.text();
      const data = tryParseJson(rawText);

      if (!mountedRef.current) return;

      if (!res.ok || !data?.ok) {
        setErrorMsg(
          'هذا الرابط لا يستجيب أو محمي بتسجيل الدخول. انشر التطبيق بشكل عام (Deploy) ثم استخدم رابطه.'
        );
        return;
      }

      if (data.geminiConfigured === false) {
        setErrorMsg('الخادم متصل لكن GEMINI_API_KEY غير مضاف في Secrets.');
        return;
      }

      try {
        localStorage.setItem(SERVER_URL_STORAGE_KEY, cleaned);
      } catch {
        // Ignore storage errors
      }
      setServerBaseUrl(cleaned);
      setShowServerSetup(false);
    } catch {
      if (mountedRef.current) {
        setErrorMsg('تعذر الوصول إلى الرابط. تأكد من الإنترنت ومن أن الخادم منشور للعامة.');
      }
    } finally {
      if (mountedRef.current) {
        setTestingServer(false);
      }
    }
  };

  return (
    <div
      dir="ltr"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          stopAudio();
          onClose();
        }
      }}
      className="pointer-events-auto absolute inset-x-0 bottom-1.5 sm:bottom-2.5 z-30 flex justify-center px-2 sm:px-3"
    >
      <div className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#0c1322]/95 shadow-2xl">
        {/* Compact Top Header Strip */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-xs font-extrabold text-white">
              {npc.name}
            </span>
            <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
              {npc.roleLabel}
            </span>
            <span
              className={`ml-1 inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                sending
                  ? 'bg-amber-500/15 text-amber-200'
                  : isSpeaking
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'bg-white/8 text-slate-300'
              }`}
            >
              {sending ? (
                <>
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  <span>Thinking...</span>
                </>
              ) : isSpeaking ? (
                <>
                  <AudioLines className="h-2.5 w-2.5 animate-pulse" />
                  <span>Speaking...</span>
                </>
              ) : (
                <span>Voice · EN</span>
              )}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {nativeApk && (
              <button
                type="button"
                onClick={() => setShowServerSetup((prev) => !prev)}
                aria-label="رابط الخادم"
                title="رابط خادم الذكاء الاصطناعي"
                className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition-colors ${
                  showServerSetup
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-white/15 bg-slate-800/80 text-amber-300 hover:bg-slate-700'
                }`}
              >
                <Link2 className="h-3 w-3" />
                <span>AI Link</span>
              </button>
            )}
            {(lastAudioUrl || latestNpcMessage) && (
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  if (isSpeaking) {
                    stopAudio();
                  } else if (lastAudioUrl) {
                    playAudioUrl(lastAudioUrl);
                  } else if (latestNpcMessage) {
                    speakWithDeviceTts(latestNpcMessage);
                  }
                }}
                aria-label={isSpeaking ? 'Stop voice' : 'Replay voice'}
                title={isSpeaking ? 'Stop voice' : 'Replay last reply'}
                className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition-colors disabled:opacity-45 ${
                  isSpeaking
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/15 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {isSpeaking ? (
                  <>
                    <Square className="h-2.5 w-2.5 fill-sky-300 text-sky-300" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3 w-3 text-sky-300" />
                    <span>Replay</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                stopAudio();
                onClose();
              }}
              aria-label="Close conversation"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-slate-800/80 text-slate-200 hover:bg-slate-700 active:scale-95 transition-transform"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Inline Error Toast (Only on Failure) */}
        {errorMsg && (
          <div
            dir="rtl"
            className="flex flex-col gap-1.5 border-b border-rose-400/25 bg-rose-950/80 px-3 py-2 text-right text-[11px] leading-relaxed text-rose-100"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-1.5">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
              {nativeApk && (
                <button
                  type="button"
                  onClick={() => setShowServerSetup((prev) => !prev)}
                  className="shrink-0 rounded-lg border border-amber-400/40 bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30"
                >
                  {showServerSetup ? 'إخفاء' : 'ربط الخادم'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Embedded Server URL Bar (Always openable via AI Link in APK or on error) */}
        {showServerSetup && (
          <div
            dir="rtl"
            className="border-b border-amber-400/25 bg-slate-900/95 px-3 py-2 text-right"
          >
            <div className="mb-1 text-[10px] font-semibold text-amber-200">
              رابط خادم الذكاء الاصطناعي (مضمّن افتراضياً · يمكنك استبداله برابط Render أو Cloud Run):
            </div>
            <form
              dir="ltr"
              onSubmit={(e) => void handleSaveServerUrl(e)}
              className="flex items-center gap-1.5"
            >
              <input
                type="url"
                value={serverInput}
                disabled={testingServer}
                onChange={(e) => setServerInput(e.target.value)}
                placeholder={EMBEDDED_SERVER_URL}
                className="h-7 flex-1 rounded-lg border border-white/20 bg-slate-950/90 px-2 text-[11px] text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={testingServer || !serverInput.trim()}
                className="flex h-7 shrink-0 items-center justify-center rounded-lg bg-amber-500 px-2.5 text-[11px] font-bold text-slate-950 disabled:opacity-50"
              >
                {testingServer ? '...' : 'ربط'}
              </button>
            </form>
          </div>
        )}

        {/* Slim Latest NPC Reply Line (Ensures reply is visible even if TTS quota is busy) */}
        {latestNpcMessage && (
          <div className="border-b border-white/10 bg-slate-900/55 px-3 py-1.5 text-xs leading-snug text-slate-100">
            <span className="font-bold text-amber-300">{npc.name}: </span>
            <span>{latestNpcMessage}</span>
          </div>
        )}

        {/* Slim English Text Input Bar */}
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 px-2.5 py-2"
        >
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            maxLength={400}
            disabled={sending}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={`Talk to ${npc.name} in English...`}
            className="h-9 flex-1 rounded-xl border border-white/15 bg-slate-900/90 px-3 text-xs text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !inputValue.trim()}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-slate-950 hover:bg-amber-400 active:scale-95 disabled:opacity-45 transition-all"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
