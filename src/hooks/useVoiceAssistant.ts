import { useCallback, useEffect, useRef, useState } from 'react';
import { SystemState } from '../types/bvnt';
import {
  routeVoiceQuery,
  transcribeAudioWithGemini,
  VoiceMetricCard,
  VoiceQueryIntent,
} from '../utils/voiceQueryRouter';
import { normalizeTextForSpeech } from '../utils/voiceTextNormalizer';

export const VOICE_PREFS_STORAGE_KEY = 'bvnt_voice_prefs_v1';
export const VOICE_HISTORY_STORAGE_KEY = 'bvnt_voice_history_v1';
export const VOICE_PREFS_CHANGED_EVENT = 'bvnt:voice-prefs-changed';
export const VOICE_RATES = [0.9, 1.0, 1.15, 1.25] as const;
export type VoiceRateOption = (typeof VOICE_RATES)[number];

export interface VoicePrefs {
  autoSpeak: boolean;
  rate: VoiceRateOption;
  voiceURI: string;
}

export interface VoiceChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  spokenText?: string;
  cards?: VoiceMetricCard[];
  periodLabel?: string;
  intent?: VoiceQueryIntent;
  usedGemini?: boolean;
  timestamp: number;
}

export type VoiceAssistantStatus =
  | 'idle'
  | 'listening'
  | 'recording'
  | 'thinking'
  | 'speaking'
  | 'error';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

const DEFAULT_PREFS: VoicePrefs = {
  autoSpeak: true,
  rate: 1.0,
  voiceURI: '',
};

export function loadVoicePrefs(): VoicePrefs {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(VOICE_PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<VoicePrefs>;
        const rate = VOICE_RATES.includes(parsed.rate as VoiceRateOption)
          ? (parsed.rate as VoiceRateOption)
          : 1.0;
        return {
          autoSpeak: parsed.autoSpeak !== false,
          rate,
          voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
        };
      }
    }
  } catch {
    // Bỏ qua lỗi đọc localStorage
  }
  return DEFAULT_PREFS;
}

export function saveVoicePrefs(prefs: VoicePrefs): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(VOICE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
      window.dispatchEvent(new Event(VOICE_PREFS_CHANGED_EVENT));
    }
  } catch {
    // Bỏ qua lỗi lưu localStorage
  }
}

function loadVoiceHistory(): VoiceChatMessage[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(VOICE_HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as VoiceChatMessage[];
        if (Array.isArray(parsed)) return parsed.slice(-30);
      }
    }
  } catch {
    // Bỏ qua lỗi đọc lịch sử
  }
  return [];
}

function saveVoiceHistory(messages: VoiceChatMessage[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(VOICE_HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    }
  } catch {
    // Bỏ qua lỗi lưu lịch sử
  }
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Không đọc được dữ liệu âm thanh ghi âm.'));
    reader.readAsDataURL(blob);
  });
}

export function getVietnameseVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const all = window.speechSynthesis.getVoices();
  return all.filter((v) => v.lang.toLowerCase().startsWith('vi'));
}

export function useVoiceAssistant(state: SystemState) {
  const [messages, setMessages] = useState<VoiceChatMessage[]>(() => loadVoiceHistory());
  const [prefs, setPrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [status, setStatus] = useState<VoiceAssistantStatus>('idle');
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [vietnameseVoices, setVietnameseVoices] = useState<SpeechSynthesisVoice[]>(() =>
    getVietnameseVoices()
  );

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const speechNetBrokenRef = useRef<boolean>(false);
  const stateRef = useRef<SystemState>(state);
  const prefsRef = useRef<VoicePrefs>(prefs);
  const isSubmittingFinalRef = useRef<boolean>(false);

  stateRef.current = state;
  prefsRef.current = prefs;

  // Lưu lịch sử mỗi khi messages thay đổi (tối đa 30 tin nhắn)
  useEffect(() => {
    saveVoiceHistory(messages);
  }, [messages]);

  // Lắng nghe thay đổi cấu hình từ SettingsModal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPrefsChanged = () => setPrefs(loadVoicePrefs());
    window.addEventListener(VOICE_PREFS_CHANGED_EVENT, onPrefsChanged);
    return () => window.removeEventListener(VOICE_PREFS_CHANGED_EVENT, onPrefsChanged);
  }, []);

  // Nạp danh sách giọng tiếng Việt từ trình duyệt / Windows
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refreshVoices = () => setVietnameseVoices(getVietnameseVoices());
    refreshVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
    setStatus((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, []);

  const speakText = useCallback(
    (rawText: string, messageId?: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const clean = normalizeTextForSpeech(rawText);
      if (!clean) return;

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = 'vi-VN';
      utterance.rate = prefsRef.current.rate;

      const viVoices = getVietnameseVoices();
      const selected =
        (prefsRef.current.voiceURI &&
          viVoices.find((v) => v.voiceURI === prefsRef.current.voiceURI)) ||
        viVoices.find((v) => /hoaimy|namminh|google/i.test(v.name)) ||
        viVoices[0];
      if (selected) {
        utterance.voice = selected;
      }

      utterance.onstart = () => {
        setStatus('speaking');
        setSpeakingMessageId(messageId || null);
      };
      utterance.onend = () => {
        setSpeakingMessageId(null);
        setStatus((prev) => (prev === 'speaking' ? 'idle' : prev));
      };
      utterance.onerror = () => {
        setSpeakingMessageId(null);
        setStatus((prev) => (prev === 'speaking' ? 'idle' : prev));
      };

      window.speechSynthesis.speak(utterance);
    },
    []
  );

  const submitQuery = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      setErrorMessage(null);
      setInterimTranscript('');
      setStatus('thinking');

      const userMsg: VoiceChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg].slice(-30));

      try {
        const res = await routeVoiceQuery(text, stateRef.current);
        const assistantId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const assistantMsg: VoiceChatMessage = {
          id: assistantId,
          role: 'assistant',
          text: res.displayText,
          spokenText: res.spokenText,
          cards: res.cards,
          periodLabel: res.periodLabel,
          intent: res.intent,
          usedGemini: res.usedGemini,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, assistantMsg].slice(-30));

        if (prefsRef.current.autoSpeak && res.spokenText) {
          speakText(res.spokenText, assistantId);
        } else {
          setStatus('idle');
        }
      } catch (err) {
        setStatus('error');
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Có lỗi khi xử lý câu hỏi. Vui lòng thử lại.'
        );
      }
    },
    [speakText]
  );

  const stopMediaRecorder = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  }, []);

  const startMediaRecorderFallback = useCallback(async () => {
    const apiKey = stateRef.current.settings.geminiApiKey?.trim();
    if (!apiKey) {
      setStatus('error');
      setErrorMessage(
        'Ứng dụng Desktop chưa hỗ trợ nhận diện giọng nói trực tiếp. Vui lòng nhập Gemini API Key trong Cài đặt để bật ghi âm giọng nói hoặc dùng ô nhập chữ bên dưới.'
      );
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setStatus('error');
      setErrorMessage(
        'Thiết bị hiện tại không hỗ trợ ghi âm Micro. Vui lòng gõ câu hỏi vào ô nhập chữ.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;

        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        audioChunksRef.current = [];

        if (blob.size < 200) {
          setStatus('idle');
          return;
        }

        try {
          setStatus('thinking');
          const b64 = await blobToBase64(blob);
          const transcript = await transcribeAudioWithGemini(
            b64,
            recorder.mimeType || 'audio/webm',
            apiKey,
            stateRef.current.settings.geminiModel
          );
          if (!transcript) {
            setStatus('error');
            setErrorMessage('Không nghe rõ câu nói. Vui lòng thử bấm Micro và nói lại.');
            return;
          }
          await submitQuery(transcript);
        } catch (err) {
          setStatus('error');
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Lỗi chuyển giọng nói thành văn bản qua Gemini.'
          );
        }
      };

      recorder.start();
      setErrorMessage(null);
      setStatus('recording');
    } catch {
      setStatus('error');
      setErrorMessage(
        'Chưa được cấp quyền Micro hoặc không tìm thấy Micro. Vui lòng kiểm tra quyền Micro trên máy.'
      );
    }
  }, [submitQuery]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Bỏ qua nếu đã dừng
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      stopMediaRecorder();
      return;
    }
    setInterimTranscript('');
    setStatus((prev) => (prev === 'listening' || prev === 'recording' ? 'idle' : prev));
  }, [stopMediaRecorder]);

  const startListening = useCallback(() => {
    // Luôn dừng giọng đọc TTS cũ trước khi bật Micro (tránh máy tự nghe giọng chính mình)
    stopSpeaking();
    setErrorMessage(null);
    setInterimTranscript('');
    isSubmittingFinalRef.current = false;

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor || speechNetBrokenRef.current) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = 'vi-VN';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;

      recognition.onresult = (event) => {
        let interim = '';
        let finalStr = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalStr += text;
          } else {
            interim += text;
          }
        }

        if (interim) {
          setInterimTranscript(interim);
        }
        if (finalStr.trim() && !isSubmittingFinalRef.current) {
          isSubmittingFinalRef.current = true;
          recognitionRef.current = null;
          void submitQuery(finalStr.trim());
        }
      };

      recognition.onerror = (event) => {
        recognitionRef.current = null;
        if (event.error === 'network') {
          speechNetBrokenRef.current = true;
          void startMediaRecorderFallback();
          return;
        }
        setInterimTranscript('');
        setStatus('error');
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setErrorMessage(
            'Chưa được cấp quyền Micro. Vui lòng cho phép sử dụng Micro trong cài đặt trình duyệt hoặc Windows.'
          );
        } else if (event.error === 'no-speech') {
          setErrorMessage('Không nghe thấy âm thanh. Vui lòng bấm Micro và nói rõ hơn.');
        } else if (event.error === 'audio-capture') {
          setErrorMessage('Không tìm thấy thiết bị Micro đang kết nối.');
        } else if (event.error === 'aborted') {
          setStatus('idle');
        } else {
          setErrorMessage(`Không thể nhận diện giọng nói (${event.error}). Hãy thử lại hoặc gõ chữ.`);
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (!isSubmittingFinalRef.current) {
          setStatus((prev) => (prev === 'listening' ? 'idle' : prev));
        }
      };

      setStatus('listening');
      recognition.start();
    } catch {
      void startMediaRecorderFallback();
    }
  }, [startMediaRecorderFallback, stopSpeaking, submitQuery]);

  const toggleMic = useCallback(() => {
    if (status === 'listening' || status === 'recording') {
      stopListening();
    } else {
      startListening();
    }
  }, [startListening, status, stopListening]);

  const updatePrefs = useCallback((patch: Partial<VoicePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  }, []);

  const toggleAutoSpeak = useCallback(() => {
    updatePrefs({ autoSpeak: !prefsRef.current.autoSpeak });
  }, [updatePrefs]);

  const setSpeechRate = useCallback(
    (rate: VoiceRateOption) => {
      updatePrefs({ rate });
    },
    [updatePrefs]
  );

  const setVoiceURI = useCallback(
    (voiceURI: string) => {
      updatePrefs({ voiceURI });
    },
    [updatePrefs]
  );

  const clearHistory = useCallback(() => {
    stopSpeaking();
    setMessages([]);
    saveVoiceHistory([]);
  }, [stopSpeaking]);

  // Cleanup khi unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  return {
    messages,
    prefs,
    status,
    interimTranscript,
    errorMessage,
    speakingMessageId,
    vietnameseVoices,
    clearError: () => {
      setErrorMessage(null);
      setStatus((prev) => (prev === 'error' ? 'idle' : prev));
    },
    toggleMic,
    startListening,
    stopListening,
    submitQuery,
    speakText,
    stopSpeaking,
    toggleAutoSpeak,
    setSpeechRate,
    setVoiceURI,
    clearHistory,
  };
}
