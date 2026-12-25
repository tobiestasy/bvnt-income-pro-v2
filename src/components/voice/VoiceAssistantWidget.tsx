import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  Bot,
  Mic,
  MicOff,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  useVoiceAssistant,
  VOICE_RATES,
  VoiceAssistantStatus,
  VoiceRateOption,
} from '../../hooks/useVoiceAssistant';
import { SystemState } from '../../types/bvnt';
import { VoiceMetricCard } from '../../utils/voiceQueryRouter';

interface VoiceAssistantWidgetProps {
  state: SystemState;
  onOpenSettings?: () => void;
}

const SAMPLE_PROMPTS: string[] = [
  'Tổng thu nhập toàn Ban tháng gần nhất',
  'Ai có doanh số cao nhất tháng?',
  'Giả lập làm 50 triệu AFYP và 3 hợp đồng tháng này',
  'Các mốc thưởng nào toàn Ban đang gần đạt nhất?',
  'Thu nhập Trưởng ban Nguyễn Văn Bình tháng này',
];

const STATUS_BADGE: Record<VoiceAssistantStatus, { text: string; cls: string }> = {
  idle: { text: 'Sẵn sàng', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30' },
  listening: { text: 'Đang nghe...', cls: 'bg-[#D4A438]/25 text-[#FDE68A] border-[#D4A438]/60' },
  recording: { text: 'Đang ghi âm...', cls: 'bg-rose-500/25 text-rose-200 border-rose-400/50' },
  thinking: { text: 'Đang tính toán...', cls: 'bg-sky-500/25 text-sky-200 border-sky-400/50' },
  speaking: { text: 'Đang đọc...', cls: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50' },
  error: { text: 'Cần chú ý', cls: 'bg-rose-500/25 text-rose-200 border-rose-400/50' },
};

const CARD_TONE_CLS: Record<NonNullable<VoiceMetricCard['tone']>, string> = {
  navy: 'border-slate-200 bg-slate-50/90 text-[#0B1B3B]',
  gold: 'border-amber-200 bg-amber-50/80 text-[#9A6B12]',
  blue: 'border-blue-200 bg-blue-50/80 text-[#1D4ED8]',
  emerald: 'border-emerald-200 bg-emerald-50/80 text-emerald-700',
  rose: 'border-rose-200 bg-rose-50/80 text-rose-700',
};

export const VoiceAssistantWidget: React.FC<VoiceAssistantWidgetProps> = ({
  state,
  onOpenSettings,
}) => {
  const prefersReduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [textInput, setTextInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  const {
    messages,
    prefs,
    status,
    interimTranscript,
    errorMessage,
    speakingMessageId,
    clearError,
    toggleMic,
    submitQuery,
    speakText,
    stopSpeaking,
    toggleAutoSpeak,
    setSpeechRate,
    clearHistory,
  } = useVoiceAssistant(state);

  const isListening = status === 'listening' || status === 'recording';
  const isActiveWave = isListening || status === 'speaking';

  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, messages, interimTranscript, status]);

  const handleSendText = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    setTextInput('');
    void submitQuery(trimmed);
  };

  const badge = STATUS_BADGE[status];

  return (
    <div className="no-print">
      {/* Khung Trợ lý Giọng nói */}
      <AnimatePresence>
        {open && (
          <motion.section
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.96 }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
            aria-label="Trợ lý Giọng nói BVNT"
            className="fixed inset-x-3 bottom-20 z-40 sm:inset-x-auto sm:right-5 sm:bottom-22 flex h-[590px] max-h-[calc(100vh-105px)] w-auto sm:w-[420px] flex-col overflow-hidden rounded-[22px] border border-slate-200/80 bg-[#EEF4FB] shadow-2xl"
          >
            {/* Header Navy & Gold */}
            <div className="flex items-center justify-between gap-2 bg-[#0B1B3B] px-4 py-3.5 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D4A438] text-[#0B1B3B]">
                  <Bot className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold tracking-tight text-white truncate">
                      Trợ lý Giọng nói
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                    >
                      {isActiveWave && (
                        <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                      )}
                      {badge.text}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 truncate">
                    Hỏi &amp; phản hồi bằng giọng nói Tiếng Việt
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {status === 'speaking' && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    title="Dừng đọc ngay"
                    className="rounded-lg bg-white/10 p-1.5 text-[#D4A438] hover:bg-white/20 transition"
                  >
                    <Square className="h-4 w-4 fill-current" />
                  </button>
                )}
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={clearHistory}
                    title="Xóa lịch sử trò chuyện"
                    className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    title="Cài đặt Giọng nói & Gemini API"
                    className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Thu gọn Trợ lý Giọng nói"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 5 nút câu hỏi mẫu 1 chạm */}
            <div className="border-b border-slate-200/80 bg-white/90 px-3 py-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4A438]" />
                {SAMPLE_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void submitQuery(q)}
                    className="shrink-0 rounded-full border border-slate-200 bg-[#EEF4FB] px-2.5 py-1 text-[11px] font-semibold text-[#0B1B3B] hover:border-[#D4A438] hover:bg-amber-50 transition"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Khung lịch sử hỏi đáp dạng bong bóng chat */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {messages.length === 0 && !interimTranscript && (
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-xs text-slate-600 shadow-sm space-y-2">
                  <div className="font-bold text-[#0B1B3B] text-[13px]">
                    Chào Trưởng ban! Tôi sẵn sàng tra cứu &amp; giả lập nhanh cho bạn.
                  </div>
                  <p className="leading-relaxed">
                    Bấm nút <strong>Micro màu vàng</strong> bên dưới để nói hoặc chạm vào các câu hỏi
                    gợi ý phía trên:
                  </p>
                  <ul className="space-y-1 text-[11px] text-slate-500 list-disc pl-4">
                    <li>Tra thu nhập theo tên/mã đại lý và theo tháng</li>
                    <li>Tổng quan toàn Ban &amp; Top doanh số / thu nhập</li>
                    <li>Kiểm tra khoảng cách còn thiếu tới mốc thưởng &amp; Memo</li>
                    <li>Giả lập What-If: &ldquo;Nếu làm 50 triệu và 3 hợp đồng...&rdquo;</li>
                  </ul>
                </div>
              )}

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isThisSpeaking = speakingMessageId === msg.id && status === 'speaking';

                if (isUser) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#0B1B3B] px-3.5 py-2.5 text-xs font-medium text-white shadow-sm">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex justify-start">
                    <div className="w-full max-w-[95%] rounded-2xl rounded-bl-sm border border-slate-200/90 bg-white p-3.5 text-xs text-slate-700 shadow-sm space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {msg.periodLabel && (
                            <span className="rounded-md bg-[#EEF4FB] px-2 py-0.5 text-[10px] font-bold text-[#0B1B3B]">
                              {msg.periodLabel}
                            </span>
                          )}
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              msg.usedGemini
                                ? 'bg-purple-50 text-purple-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {msg.usedGemini ? 'Gemini AI' : 'Offline chính xác'}
                          </span>
                        </div>

                        {msg.spokenText && (
                          <button
                            type="button"
                            onClick={() =>
                              isThisSpeaking ? stopSpeaking() : speakText(msg.spokenText!, msg.id)
                            }
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                              isThisSpeaking
                                ? 'bg-amber-100 text-[#0B1B3B]'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {isThisSpeaking ? (
                              <>
                                <Square className="h-3 w-3 fill-current text-rose-600" />
                                Dừng
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3 text-[#0B1B3B]" />
                                Nghe lại
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      <div className="whitespace-pre-line leading-relaxed text-[12px] font-medium text-slate-800">
                        {msg.text}
                      </div>

                      {msg.cards && msg.cards.length > 0 && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {msg.cards.map((c, idx) => (
                            <div
                              key={idx}
                              className={`rounded-xl border px-2.5 py-2 ${
                                CARD_TONE_CLS[c.tone || 'navy']
                              }`}
                            >
                              <div className="text-[10px] font-semibold opacity-80 truncate">
                                {c.label}
                              </div>
                              <div className="mt-0.5 text-xs font-extrabold tabular-nums truncate">
                                {c.value}
                              </div>
                              {c.sublabel && (
                                <div className="mt-0.5 text-[10px] opacity-75 truncate">
                                  {c.sublabel}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Bong bóng chữ đang nói theo thời gian thực */}
              {(isListening || interimTranscript) && (
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-[#D4A438] bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-[#0B1B3B]">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-end gap-0.5 h-3">
                        <span className="w-0.5 h-2 bg-[#D4A438] animate-pulse rounded-full" />
                        <span className="w-0.5 h-3 bg-[#0B1B3B] animate-bounce rounded-full" />
                        <span className="w-0.5 h-1.5 bg-[#D4A438] animate-pulse rounded-full" />
                      </span>
                      <span>
                        {interimTranscript ||
                          (status === 'recording'
                            ? 'Đang ghi âm... bấm Micro để dừng và gửi'
                            : 'Đang lắng nghe giọng nói tiếng Việt...')}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Thông báo lỗi tiếng Việt dễ hiểu */}
            {errorMessage && (
              <div className="mx-3 mb-2 flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
                <div className="flex items-start gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={clearError}
                  className="shrink-0 font-bold text-rose-600 hover:text-rose-800"
                >
                  Đóng
                </button>
              </div>
            )}

            {/* Thanh điều khiển dưới cùng */}
            <div className="border-t border-slate-200 bg-white px-3 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={toggleAutoSpeak}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-bold transition ${
                    prefs.autoSpeak
                      ? 'bg-[#EEF4FB] text-[#0B1B3B]'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {prefs.autoSpeak ? (
                    <Volume2 className="h-3.5 w-3.5 text-[#2563EB]" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  <span>{prefs.autoSpeak ? 'Tự động đọc: Bật' : 'Tự động đọc: Tắt'}</span>
                </button>

                <div className="flex items-center gap-1">
                  <span className="text-[10px] font-semibold text-slate-400 mr-0.5">Tốc độ:</span>
                  {VOICE_RATES.map((r: VoiceRateOption) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSpeechRate(r)}
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                        prefs.rate === r
                          ? 'bg-[#0B1B3B] text-[#D4A438]'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {r}x
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSendText} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMic}
                  aria-label={isListening ? 'Dừng nói' : 'Bắt đầu nói'}
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold shadow-sm transition ${
                    isListening
                      ? 'bg-rose-600 text-white ring-4 ring-rose-200'
                      : 'bg-[#D4A438] text-[#0B1B3B] hover:brightness-95'
                  }`}
                >
                  {isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>

                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Hoặc gõ câu hỏi (VD: Tháng 11 anh Đức thực lĩnh?)"
                  className="input-bvnt flex-1 py-2 text-xs"
                />

                <button
                  type="submit"
                  disabled={!textInput.trim() || status === 'thinking'}
                  aria-label="Gửi câu hỏi"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B1B3B] text-[#D4A438] hover:bg-[#132957] disabled:opacity-40 transition"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Nút Micro nổi (Floating Button) góc dưới bên phải */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Mở Trợ lý Giọng nói BVNT"
        className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#0B1B3B] text-[#D4A438] border-2 border-[#D4A438] shadow-xl hover:scale-105 active:scale-95 transition"
      >
        {isActiveWave && (
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-[#D4A438] animate-ping opacity-60"
          />
        )}
        {open ? <X className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
      </button>
    </div>
  );
};
