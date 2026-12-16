import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Send,
  X,
  AlertCircle,
  Loader2,
  Volume2,
  Square,
  AudioLines,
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

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '')
  .trim()
  .replace(/\/+$/, '');

function isRunningInNativeApk(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return Boolean(w.Capacitor?.isNativePlatform?.());
}

interface VoiceApiPayload {
  replyText?: string;
  audioBase64?: string;
  mimeType?: string;
  error?: string;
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
  const [loadingGreeting, setLoadingGreeting] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const greetingCacheRef = useRef<Map<string, string>>(new Map());
  const ownedUrlsRef = useRef<Set<string>>(new Set());
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const stopAudio = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
    }
    if (mountedRef.current) {
      setIsSpeaking(false);
    }
  }, []);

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
    const greetingCache = greetingCacheRef.current;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
        activeAudioRef.current = null;
      }
      ownedUrls.forEach((url) => URL.revokeObjectURL(url));
      ownedUrls.clear();
      greetingCache.clear();
    };
  }, []);

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    setErrorMsg(null);
    setInputValue('');
    stopAudio();

    const cachedGreeting = greetingCacheRef.current.get(npc.id) ?? null;
    setLastAudioUrl(cachedGreeting);

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);

    if (muted) {
      setLoadingGreeting(false);
      return () => window.clearTimeout(focusTimer);
    }

    if (cachedGreeting) {
      setLoadingGreeting(false);
      playAudioUrl(cachedGreeting);
      return () => window.clearTimeout(focusTimer);
    }

    setLoadingGreeting(true);
    void (async () => {
      try {
        if (isRunningInNativeApk() && !API_BASE) {
          return;
        }
        const res = await fetch(`${API_BASE}/api/npc-tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: npc.greeting,
            voice: npc.voice,
            voiceStyle: npc.voiceStyle,
          }),
        });
        const rawText = await res.text();
        const data = tryParseJson(rawText);
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        if (!res.ok || !data?.audioBase64) return;

        const blobUrl = base64ToWavBlobUrl(
          data.audioBase64,
          data.mimeType || 'audio/wav'
        );
        ownedUrlsRef.current.add(blobUrl);
        greetingCacheRef.current.set(npc.id, blobUrl);
        setLastAudioUrl(blobUrl);
        playAudioUrl(blobUrl);
      } catch {
        // Greeting audio is best-effort; user can type immediately.
      } finally {
        if (mountedRef.current && requestSeqRef.current === seq) {
          setLoadingGreeting(false);
        }
      }
    })();

    return () => {
      window.clearTimeout(focusTimer);
    };
  }, [npc.id, npc.greeting, npc.voice, npc.voiceStyle, muted, playAudioUrl, stopAudio]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const seq = ++requestSeqRef.current;
    setErrorMsg(null);
    setInputValue('');
    setLoadingGreeting(false);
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

    // Stored in hidden conversation memory for multi-turn context only (never displayed as text).
    onAppendMessage(npc.id, playerMsg);
    setSending(true);

    try {
      if (isRunningInNativeApk() && !API_BASE) {
        setErrorMsg(
          'تطبيق APK يعمل محلياً على الهاتف؛ لعمل صوت AI أضف رابط الخادم المنشور في متغير API_BASE_URL قبل بناء APK.'
        );
        return;
      }

      const res = await fetch(`${API_BASE}/api/npc-voice-reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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

      const rawText = await res.text();
      const data = tryParseJson(rawText);

      if (!mountedRef.current || requestSeqRef.current !== seq) return;

      if (!data) {
        setErrorMsg(
          isRunningInNativeApk()
            ? 'تعذر الوصول إلى خادم AI من التطبيق. تأكد من نشر الخادم وضبط API_BASE_URL.'
            : 'Invalid server response from AI voice service.'
        );
        return;
      }

      if (!res.ok || !data.replyText || !data.audioBase64) {
        setErrorMsg(
          data.error || 'Could not get a voice reply right now. Try again.'
        );
        return;
      }

      onAppendMessage(npc.id, {
        id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: 'npc',
        text: data.replyText,
      });

      const blobUrl = base64ToWavBlobUrl(
        data.audioBase64,
        data.mimeType || 'audio/wav'
      );
      ownedUrlsRef.current.add(blobUrl);
      setLastAudioUrl(blobUrl);
      playAudioUrl(blobUrl);
    } catch {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setErrorMsg(
          isRunningInNativeApk()
            ? 'تعذر الاتصال بخادم AI من APK. تحقق من الإنترنت ورابط الخادم المنشور.'
            : 'Network error while contacting Gemini voice service.'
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
      className="pointer-events-auto absolute inset-x-0 bottom-2.5 z-30 flex justify-center px-3"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0c1322]/95 shadow-2xl">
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
                sending || loadingGreeting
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
              ) : loadingGreeting ? (
                <>
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  <span>Voice...</span>
                </>
              ) : isSpeaking ? (
                <>
                  <AudioLines className="h-2.5 w-2.5 animate-pulse" />
                  <span>Speaking...</span>
                </>
              ) : (
                <span>Voice only · EN</span>
              )}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {lastAudioUrl && (
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  if (isSpeaking) {
                    stopAudio();
                  } else {
                    playAudioUrl(lastAudioUrl);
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
          <div className="flex items-center gap-1.5 border-b border-rose-400/25 bg-rose-950/75 px-3 py-1.5 text-[11px] text-rose-200">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span className="truncate">{errorMsg}</span>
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
