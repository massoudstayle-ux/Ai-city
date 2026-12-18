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
  Mic,
} from 'lucide-react';
import {
  NpcActionPayload,
  NpcAiAction,
  NpcChatTarget,
  NpcMood,
} from '../game/types';

export interface NpcChatMessage {
  id: string;
  sender: 'player' | 'npc';
  text: string;
}

interface NpcChatModalProps {
  npc: NpcChatTarget;
  messages: NpcChatMessage[];
  districtName: string;
  timePhase: string;
  weather: string;
  wantedLevel: number;
  cash: number;
  stuntsCompleted: number;
  missionsCompleted: number;
  muted: boolean;
  onAppendMessage: (npcId: string, msg: NpcChatMessage) => void;
  onApplyNpcAction: (payload: NpcActionPayload) => void;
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
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  );
}

function resolveInitialServerBase(): string {
  if (BUILD_API_BASE) return BUILD_API_BASE;
  const stored = readStoredServerUrl();
  if (stored) return stored;
  if (isRunningInNativeApk()) return EMBEDDED_SERVER_URL;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' && window.location.port !== '3000') {
      return EMBEDDED_SERVER_URL;
    }
  }
  return '';
}

interface VoiceApiPayload {
  replyText?: string;
  action?: NpcAiAction;
  mood?: NpcMood;
  trustDelta?: number;
  giftCash?: number;
  memorySummary?: string;
  transcript?: string;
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

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio clip'));
    reader.readAsDataURL(blob);
  });
}

const MOOD_LABELS: Record<NpcMood, string> = {
  friendly: 'ودود',
  excited: 'متحمس',
  nervous: 'متوتر',
  scared: 'خائف',
  angry: 'غاضب',
  suspicious: 'مرتاب',
  proud: 'فخور',
};

export const NpcChatModal: React.FC<NpcChatModalProps> = ({
  npc,
  messages,
  districtName,
  timePhase,
  weather,
  wantedLevel,
  cash,
  stuntsCompleted,
  missionsCompleted,
  muted,
  onAppendMessage,
  onApplyNpcAction,
  onClose,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(null);
  const [lastReplyText, setLastReplyText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const nativeApk = isRunningInNativeApk();
  const initialServerUrl = resolveInitialServerBase();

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
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const fleeCloseTimerRef = useRef<number | null>(null);

  const latestNpcMessage =
    [...messages].reverse().find((m) => m.sender === 'npc')?.text ||
    lastReplyText ||
    npc.greeting;
  const latestPlayerMessage =
    [...messages].reverse().find((m) => m.sender === 'player')?.text || '';

  const nativeSpeechTimerRef = useRef<number | null>(null);

  const getAndroidSpeechBridge = () => {
    if (typeof window === 'undefined') return undefined;
    return (
      window as Window & {
        AndroidSpeechBridge?: { speak?: (text: string) => void; stop?: () => void };
      }
    ).AndroidSpeechBridge;
  };

  const stopAudio = useCallback(() => {
    if (nativeSpeechTimerRef.current !== null) {
      window.clearTimeout(nativeSpeechTimerRef.current);
      nativeSpeechTimerRef.current = null;
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
    }
    try {
      getAndroidSpeechBridge()?.stop?.();
    } catch {
      // Ignore Android bridge errors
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
      const cleanText = text.trim();
      if (!cleanText) return false;

      const bridge = getAndroidSpeechBridge();
      if (bridge?.speak) {
        try {
          if (nativeSpeechTimerRef.current !== null) {
            window.clearTimeout(nativeSpeechTimerRef.current);
          }
          if (mountedRef.current) {
            setIsSpeaking(true);
          }
          bridge.speak(cleanText);
          const approxMs = Math.min(9000, Math.max(2200, cleanText.length * 68));
          nativeSpeechTimerRef.current = window.setTimeout(() => {
            nativeSpeechTimerRef.current = null;
            if (mountedRef.current) {
              setIsSpeaking(false);
            }
          }, approxMs);
          return true;
        } catch {
          if (mountedRef.current) {
            setIsSpeaking(false);
          }
        }
      }

      try {
        if (
          typeof window === 'undefined' ||
          !('speechSynthesis' in window) ||
          typeof SpeechSynthesisUtterance === 'undefined'
        ) {
          return false;
        }
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(cleanText);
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
    (url: string, fallbackText?: string) => {
      stopAudio();
      if (!mountedRef.current) return;
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      setIsSpeaking(true);

      let handled = false;
      const finish = (failed = false) => {
        if (handled) return;
        handled = true;
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null;
        }
        if (failed && fallbackText && mountedRef.current && speakWithDeviceTts(fallbackText)) {
          return;
        }
        if (mountedRef.current) {
          setIsSpeaking(false);
        }
      };

      audio.addEventListener('ended', () => finish(false), { once: true });
      audio.addEventListener('error', () => finish(true), { once: true });
      void audio.play().catch(() => finish(true));
    },
    [speakWithDeviceTts, stopAudio]
  );

  const cleanupRecorder = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    audioChunksRef.current = [];
    if (mountedRef.current) {
      setIsRecording(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const ownedUrls = ownedUrlsRef.current;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      if (nativeSpeechTimerRef.current !== null) {
        window.clearTimeout(nativeSpeechTimerRef.current);
        nativeSpeechTimerRef.current = null;
      }
      if (fleeCloseTimerRef.current !== null) {
        window.clearTimeout(fleeCloseTimerRef.current);
        fleeCloseTimerRef.current = null;
      }
      if (recordTimerRef.current !== null) {
        window.clearTimeout(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
        activeAudioRef.current = null;
      }
      try {
        getAndroidSpeechBridge()?.stop?.();
      } catch {
        // Ignore Android bridge cleanup errors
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

  const fetchBackgroundTts = async (replyText: string, seq: number): Promise<void> => {
    const ttsController = new AbortController();
    const ttsTimeout = window.setTimeout(() => ttsController.abort(), 7500);
    try {
      const ttsRes = await fetch(`${serverBaseUrl}/api/npc-tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ttsController.signal,
        body: JSON.stringify({
          text: replyText,
          voice: npc.voice,
          voiceStyle: npc.voiceStyle,
        }),
      });
      const ttsRaw = await ttsRes.text();
      if (!mountedRef.current || requestSeqRef.current !== seq) return;
      const ttsData = tryParseJson(ttsRaw);
      if (ttsRes.ok && ttsData?.audioBase64) {
        const blobUrl = base64ToWavBlobUrl(
          ttsData.audioBase64,
          ttsData.mimeType || 'audio/wav'
        );
        ownedUrlsRef.current.add(blobUrl);
        setLastAudioUrl(blobUrl);
        if (!muted) {
          playAudioUrl(blobUrl, replyText);
        }
        return;
      }
      if (!muted) {
        speakWithDeviceTts(replyText);
      }
    } catch {
      if (mountedRef.current && requestSeqRef.current === seq && !muted) {
        speakWithDeviceTts(replyText);
      }
    } finally {
      window.clearTimeout(ttsTimeout);
    }
  };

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

      const payloadJson = JSON.stringify({
        npcId: npc.id,
        npcName: npc.name,
        npcRoleLabel: npc.roleLabel,
        npcPersonality: npc.personality,
        npcBackstory: npc.backstory,
        npcSpeakingStyle: npc.speakingStyle,
        voice: npc.voice,
        voiceStyle: npc.voiceStyle,
        playerMessage: trimmed,
        skipTts: true,
        history: historySnapshot,
        worldContext: {
          districtName,
          wantedLevel,
          cash,
          stuntsCompleted,
          missionsCompleted,
          scared: npc.scared,
          timePhase,
          weather,
          npcMood: npc.mood,
          npcTrust: npc.trust,
          behaviorMode: npc.behaviorMode,
          memoryNote: npc.memoryNote,
          nearbyCarSummary: npc.nearbyCarSummary,
          followersCount: npc.followersCount,
          currentActivity: npc.currentActivity,
          currentRoutinePlace: npc.currentRoutinePlace,
          insideVenueLabel: npc.insideVenueLabel,
          customerState: npc.customerState,
          lifeSituation: npc.lifeSituation,
        },
      });

      const attemptTextFetch = async (timeoutMs: number) => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(`${serverBaseUrl}/api/npc-voice-reply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: payloadJson,
          });
          const bodyText = await res.text();
          return { res, bodyText };
        } finally {
          window.clearTimeout(timeoutId);
        }
      };

      let res: Response;
      let rawResponseText: string;
      try {
        const first = await attemptTextFetch(14000);
        if (!first.res.ok && first.res.status >= 500) {
          await new Promise((r) => window.setTimeout(r, 300));
          const retry = await attemptTextFetch(14000);
          res = retry.res;
          rawResponseText = retry.bodyText;
        } else {
          res = first.res;
          rawResponseText = first.bodyText;
        }
      } catch (firstErr) {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        const retry = await attemptTextFetch(14000);
        res = retry.res;
        rawResponseText = retry.bodyText;
        void firstErr;
      }

      const data = tryParseJson(rawResponseText);

      if (!mountedRef.current || requestSeqRef.current !== seq) return;

      if (!data) {
        setErrorMsg(
          nativeApk
            ? 'تعذر قراءة رد الخادم، تأكد من الاتصال بالإنترنت وحاول مجدداً.'
            : 'Invalid server response from AI voice service.'
        );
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

      if (data.action) {
        onApplyNpcAction({
          npcId: npc.id,
          action: data.action,
          mood: data.mood,
          trustDelta: data.trustDelta,
          giftCash: data.giftCash,
          memorySummary: data.memorySummary,
        });
        if (data.action === 'flee') {
          if (fleeCloseTimerRef.current !== null) {
            window.clearTimeout(fleeCloseTimerRef.current);
          }
          fleeCloseTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) {
              onClose();
            }
          }, 2200);
        }
      }

      if (data.audioBase64) {
        const blobUrl = base64ToWavBlobUrl(
          data.audioBase64,
          data.mimeType || 'audio/wav'
        );
        ownedUrlsRef.current.add(blobUrl);
        setLastAudioUrl(blobUrl);
        if (!muted) {
          playAudioUrl(blobUrl, data.replyText);
        }
      } else {
        setLastAudioUrl(null);
        if (!muted) {
          void fetchBackgroundTts(data.replyText, seq);
        }
      }
    } catch (err) {
      if (mountedRef.current && requestSeqRef.current === seq) {
        const isTimeout = err instanceof DOMException && err.name === 'AbortError';
        setErrorMsg(
          isTimeout
            ? 'استغرق الخادم وقتاً طويلاً للرد. حاول مرة أخرى.'
            : 'تعذر الاتصال بخادم Gemini. تأكد من الإنترنت وحاول مرة أخرى.'
        );
      }
    } finally {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setSending(false);
        window.setTimeout(() => inputRef.current?.focus(), 40);
      }
    }
  };

  const tryBrowserSpeechRecognition = (): boolean => {
    const w = window as Window & {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) return false;

    try {
      const rec = new Rec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setIsRecording(true);
      rec.onresult = (ev) => {
        const text = ev.results?.[0]?.[0]?.transcript?.trim() || '';
        if (mountedRef.current) {
          setIsRecording(false);
          if (text) {
            void sendMessage(text);
          }
        }
      };
      rec.onerror = () => {
        if (mountedRef.current) {
          setIsRecording(false);
          setErrorMsg('تعذر التقاط الصوت. اسمح بصلاحية الميكروفون أو اكتب رسالتك.');
        }
      };
      rec.onend = () => {
        if (mountedRef.current) {
          setIsRecording(false);
        }
      };
      rec.start();
      return true;
    } catch {
      setIsRecording(false);
      return false;
    }
  };

  const handleToggleMic = async () => {
    if (sending || transcribing) return;

    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      } else {
        cleanupRecorder();
      }
      return;
    }

    inputRef.current?.blur();
    setErrorMsg(null);
    stopAudio();

    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia &&
      typeof MediaRecorder !== 'undefined'
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;
        const mimeOptions = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ];
        const chosenMime =
          mimeOptions.find((m) => MediaRecorder.isTypeSupported(m)) || '';
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        audioChunksRef.current = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const chunks = audioChunksRef.current.slice();
          const finalMime = recorder.mimeType || chosenMime || 'audio/webm';
          if (recordTimerRef.current !== null) {
            window.clearTimeout(recordTimerRef.current);
            recordTimerRef.current = null;
          }
          if (mediaStreamRef.current) {
            mediaStreamRef.current.getTracks().forEach((t) => t.stop());
            mediaStreamRef.current = null;
          }
          mediaRecorderRef.current = null;
          audioChunksRef.current = [];
          if (!mountedRef.current) return;
          setIsRecording(false);

          const audioBlob = new Blob(chunks, { type: finalMime });
          if (audioBlob.size < 450) {
            setErrorMsg('التسجيل قصير جداً، اضغط الميكروفون وتكلم بوضوح.');
            return;
          }

          setTranscribing(true);
          void (async () => {
            const controller = new AbortController();
            const timeoutId = window.setTimeout(() => controller.abort(), 16000);
            try {
              const audioBase64 = await blobToBase64(audioBlob);
              const res = await fetch(`${serverBaseUrl}/api/npc-transcribe`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({ audioBase64, mimeType: finalMime }),
              });
              const raw = await res.text();
              const data = tryParseJson(raw);
              if (!mountedRef.current) return;
              if (!data) {
                setErrorMsg(
                  raw.trimStart().startsWith('<')
                    ? 'الخادم المنشور يحتاج تحديث (Publish) لتفعيل الميكروفون.'
                    : 'تعذر قراءة رد الصوت من الخادم.'
                );
                return;
              }
              if (!res.ok || !data.transcript) {
                setErrorMsg(data.error || 'لم يتم التعرف على الصوت، حاول مجدداً.');
                return;
              }
              await sendMessage(data.transcript);
            } catch (err) {
              if (mountedRef.current) {
                const isTimeout = err instanceof DOMException && err.name === 'AbortError';
                setErrorMsg(
                  isTimeout
                    ? 'انتهى وقت معالجة الصوت. حاول بجملة أقصر.'
                    : 'تعذر إرسال الصوت إلى الخادم. تأكد من الإنترنت أو تحديث Publish.'
                );
              }
            } finally {
              window.clearTimeout(timeoutId);
              if (mountedRef.current) {
                setTranscribing(false);
              }
            }
          })();
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
        setIsRecording(true);
        recordTimerRef.current = window.setTimeout(() => {
          if (mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
        }, 12000);
        return;
      } catch {
        // Fallback to browser SpeechRecognition below if mic stream blocked or unsupported
      }
    }

    if (!tryBrowserSpeechRecognition()) {
      setErrorMsg('الميكروفون غير متاح أو مرفوض الصلاحية. يمكنك الكتابة مباشرة.');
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
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                npc.behaviorMode === 'follow'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : npc.behaviorMode === 'flee' || npc.mood === 'scared'
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-white/10 text-slate-200'
              }`}
            >
              {npc.behaviorMode === 'follow' ? 'يرافقك' : MOOD_LABELS[npc.mood] || 'ودود'}
            </span>
            <span
              className={`ml-0.5 inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                isRecording
                  ? 'bg-rose-500/25 text-rose-200'
                  : transcribing || sending
                    ? 'bg-amber-500/15 text-amber-200'
                    : isSpeaking
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'bg-white/8 text-slate-300'
              }`}
            >
              {isRecording ? (
                <span>Listening...</span>
              ) : transcribing ? (
                <>
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  <span>Voice...</span>
                </>
              ) : sending ? (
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
                <span>Text · Mic</span>
              )}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {nativeApk && (
              <button
                type="button"
                onClick={() => setShowServerSetup((prev) => !prev)}
                aria-label="رابط الخادم"
                title="تغيير رابط الخادم"
                className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                  showServerSetup
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-white/15 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" />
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
                    playAudioUrl(lastAudioUrl, latestNpcMessage);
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
                cleanupRecorder();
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

        {/* Optional Server Override Bar */}
        {showServerSetup && (
          <div
            dir="rtl"
            className="border-b border-amber-400/25 bg-slate-900/95 px-3 py-2 text-right"
          >
            <div className="mb-1 text-[10px] font-semibold text-amber-200">
              رابط الخادم مضمّن تلقائياً ({EMBEDDED_SERVER_URL}):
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

        {/* Compact Live Conversation Line (Shows voice-transcribed speech & NPC response) */}
        {(latestPlayerMessage || latestNpcMessage) && (
          <div className="border-b border-white/10 bg-slate-900/55 px-3 py-1.5 text-xs leading-snug text-slate-100 space-y-0.5">
            {latestPlayerMessage && (
              <div className="truncate text-[11px] text-slate-300">
                <span className="font-bold text-sky-300">You: </span>
                <span>{latestPlayerMessage}</span>
              </div>
            )}
            {latestNpcMessage && (
              <div>
                <span className="font-bold text-amber-300">{npc.name}: </span>
                <span>{latestNpcMessage}</span>
              </div>
            )}
          </div>
        )}

        {/* Dual Text + Mic Voice Input Bar */}
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-1.5 px-2.5 py-2"
        >
          <button
            type="button"
            disabled={sending || transcribing}
            onClick={() => void handleToggleMic()}
            aria-label={isRecording ? 'إيقاف وإرسال الصوت' : 'تحدث بالميكروفون'}
            title={isRecording ? 'اضغط لإرسال الصوت' : 'إدخال صوتي (عربي / إنجليزي)'}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-all active:scale-95 disabled:opacity-45 ${
              isRecording
                ? 'border-rose-400 bg-rose-500 text-white animate-pulse'
                : 'border-white/15 bg-slate-800/90 text-sky-300 hover:bg-slate-700'
            }`}
          >
            {transcribing ? (
              <Loader2 className="h-4 w-4 animate-spin text-amber-300" />
            ) : isRecording ? (
              <Square className="h-3.5 w-3.5 fill-white text-white" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>

          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            maxLength={400}
            disabled={sending || transcribing || isRecording}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={
              isRecording
                ? 'جاري الاستماع... اضغط المربع للإرسال'
                : `اكتب أو اضغط الميكروفون للتحدث مع ${npc.name}...`
            }
            className="h-9 flex-1 rounded-xl border border-white/15 bg-slate-900/90 px-3 text-xs text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={sending || transcribing || isRecording || !inputValue.trim()}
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
