import React, { useEffect, useRef, useState } from 'react';
import {
  Database,
  Download,
  KeyRound,
  RotateCcw,
  Settings,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  getVietnameseVoices,
  loadVoicePrefs,
  saveVoicePrefs,
  VOICE_RATES,
  VoicePrefs,
  VoiceRateOption,
} from '../../hooks/useVoiceAssistant';
import { AppSettings } from '../../types/bvnt';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onLoadSample: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onClose,
  onUpdateSettings,
  onExportJson,
  onImportJson,
  onLoadSample,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [viVoices, setViVoices] = useState<SpeechSynthesisVoice[]>(() => getVietnameseVoices());

  useEffect(() => {
    if (!open) return;
    setVoicePrefs(loadVoicePrefs());
    setViVoices(getVietnameseVoices());
  }, [open]);

  const updateVoicePrefs = (patch: Partial<VoicePrefs>) => {
    setVoicePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between bg-[#003B73] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#D4AF37]" />
            <h3 className="text-base font-bold">Cài đặt Hệ thống &amp; Kết nối Gemini AI</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-sky-200 hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Kỳ xét thưởng & Dự báo */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Kỳ tính toán &amp; Đơn vị nhập liệu
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tháng xét</label>
                <select
                  className="input-bvnt"
                  value={settings.evalMonth}
                  onChange={(e) => onUpdateSettings({ evalMonth: Number(e.target.value) })}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>
                      Tháng {String(m).padStart(2, '0')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Năm xét</label>
                <input
                  type="number"
                  className="input-bvnt font-mono"
                  value={settings.evalYear}
                  min={2025}
                  max={2030}
                  onChange={(e) => onUpdateSettings({ evalYear: Number(e.target.value) || 2026 })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Đơn vị nhập nhanh</label>
                <select
                  className="input-bvnt"
                  value={settings.inputUnitMode}
                  onChange={(e) =>
                    onUpdateSettings({ inputUnitMode: e.target.value as 'million' | 'vnd' })
                  }
                >
                  <option value="million">Triệu đồng (trđ)</option>
                  <option value="vnd">VNĐ nguyên (đ)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-slate-300 text-[#0072CE] focus:ring-[#0072CE]"
                  checked={settings.includeQuarterly}
                  onChange={(e) => onUpdateSettings({ includeQuarterly: e.target.checked })}
                />
                <span>Cộng Dự báo Thưởng Quý vào Gross/Net</span>
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-slate-300 text-[#0072CE] focus:ring-[#0072CE]"
                  checked={settings.includeAnnual}
                  onChange={(e) => onUpdateSettings({ includeAnnual: e.target.checked })}
                />
                <span>Cộng Dự báo Thưởng Năm / Tháng 13</span>
              </label>
            </div>
          </div>

          {/* Cấu hình Trợ lý Giọng nói & Gemini API Key */}
          <div className="space-y-3 border-t border-slate-200 pt-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0072CE]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Trợ lý Giọng nói &amp; Gemini API Key
              </h4>
            </div>
            <p className="text-xs text-slate-500">
              API Key chỉ lưu cục bộ trên máy (localStorage), dùng chung cho Trợ lý Giọng nói và
              tự động đọc file Memo. Nếu để trống, các câu hỏi tra cứu &amp; giả lập vẫn chạy{' '}
              <strong>100% offline</strong>.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Gemini API Key
                </label>
                <input
                  type="password"
                  className="input-bvnt font-mono"
                  placeholder="AIzaSy..."
                  value={settings.geminiApiKey}
                  onChange={(e) => onUpdateSettings({ geminiApiKey: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Model AI</label>
                <select
                  className="input-bvnt"
                  value={settings.geminiModel}
                  onChange={(e) => onUpdateSettings({ geminiModel: e.target.value })}
                >
                  <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                  <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                  <option value="gemini-1.5-pro">gemini-1.5-pro</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1B3B]">
                <Volume2 className="w-3.5 h-3.5 text-[#D4A438]" />
                <span>Tùy chọn phản hồi giọng nói Tiếng Việt (TTS)</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-slate-300 text-[#0072CE] focus:ring-[#0072CE]"
                  checked={voicePrefs.autoSpeak}
                  onChange={(e) => updateVoicePrefs({ autoSpeak: e.target.checked })}
                />
                <span>Tự động đọc câu trả lời bằng giọng Tiếng Việt</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Tốc độ đọc
                  </label>
                  <select
                    className="input-bvnt text-xs"
                    value={voicePrefs.rate}
                    onChange={(e) =>
                      updateVoicePrefs({ rate: Number(e.target.value) as VoiceRateOption })
                    }
                  >
                    {VOICE_RATES.map((r) => (
                      <option key={r} value={r}>
                        {r}x {r === 1.0 ? '(Chuẩn)' : r < 1.0 ? '(Chậm rãi)' : '(Nhanh)'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Giọng đọc Tiếng Việt
                  </label>
                  <select
                    className="input-bvnt text-xs"
                    value={voicePrefs.voiceURI}
                    onChange={(e) => updateVoicePrefs({ voiceURI: e.target.value })}
                  >
                    <option value="">Tự động chọn giọng vi-VN tốt nhất</option>
                    {viVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Sao lưu & Nạp dữ liệu mẫu */}
          <div className="space-y-3 border-t border-slate-200 pt-4">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#003B73]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                3. Sao lưu dữ liệu JSON &amp; Dữ liệu mẫu
              </h4>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button type="button" onClick={onExportJson} className="btn-outline text-xs">
                <Download className="w-3.5 h-3.5" />
                Xuất sao lưu (.json)
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-outline text-xs"
              >
                <Upload className="w-3.5 h-3.5" />
                Nhập sao lưu (.json)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onImportJson(file);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => {
                  onLoadSample();
                  onClose();
                }}
                className="btn-gold text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Nạp mẫu Ban Nguyễn Văn Bình (20 thành viên)
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end bg-slate-50 px-5 py-3 border-t border-slate-200">
          <button type="button" onClick={onClose} className="btn-navy text-sm">
            Lưu &amp; Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
