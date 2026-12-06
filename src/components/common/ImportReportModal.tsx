import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Info,
  Loader2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserPlus,
  X,
} from 'lucide-react';
import { BvntImportPreview, SystemState } from '../../types/bvnt';
import {
  generateSampleBc02Csv,
  generateSampleBk07Csv,
  previewBvntReports,
} from '../../utils/bvntReportParser';
import {
  downloadSampleTvvRosterExcel,
} from '../../utils/tvvRosterParser';
import { useAppStore } from '../../store/useAppStore';
import { formatMillion } from '../../utils/format';

interface ImportReportModalProps {
  open: boolean;
  currentState: SystemState;
  onClose: () => void;
  onConfirmImport: (preview: BvntImportPreview) => void;
}

export const ImportReportModal: React.FC<ImportReportModalProps> = ({
  open,
  currentState,
  onClose,
  onConfirmImport,
}) => {
  const bc02InputRef = useRef<HTMLInputElement>(null);
  const bk07InputRef = useRef<HTMLInputElement>(null);
  const rosterInputRef = useRef<HTMLInputElement>(null);
  const importTvvRosterExcel = useAppStore((s) => s.importTvvRosterExcel);
  const clearImportedHistory = useAppStore((s) => s.clearImportedHistory);

  const [bc02Files, setBc02Files] = useState<File[]>([]);
  const [bk07Files, setBk07Files] = useState<File[]>([]);
  const [draggingSlot, setDraggingSlot] = useState<'bc02' | 'bk07' | null>(null);
  const [parsing, setParsing] = useState(false);
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterSummary, setRosterSummary] = useState<string | null>(null);
  const [preview, setPreview] = useState<BvntImportPreview | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  // Tự động chạy phân tích Xem trước mỗi khi danh sách file BC02 / BK07 thay đổi
  useEffect(() => {
    if (!open) return;
    if (bc02Files.length === 0 && bk07Files.length === 0) {
      setPreview(null);
      setFatalError(null);
      return;
    }

    let cancelled = false;
    setParsing(true);
    setFatalError(null);

    previewBvntReports(bc02Files, bk07Files, currentState)
      .then((res) => {
        if (!cancelled) {
          setPreview(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFatalError(err instanceof Error ? err.message : 'Lỗi phân tích tệp báo cáo BVNT.');
          setPreview(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setParsing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, bc02Files, bk07Files, currentState]);

  if (!open) return null;

  const appendUniqueFiles = (existing: File[], incoming: FileList | File[]): File[] => {
    const arr = Array.from(incoming);
    const seen = new Set(existing.map((f) => `${f.name}_${f.size}_${f.lastModified}`));
    const merged = [...existing];
    for (const f of arr) {
      const key = `${f.name}_${f.size}_${f.lastModified}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(f);
      }
    }
    return merged;
  };

  const handleResetAndClose = () => {
    setBc02Files([]);
    setBk07Files([]);
    setPreview(null);
    setFatalError(null);
    onClose();
  };

  const handleConfirm = () => {
    if (!preview) return;
    onConfirmImport(preview);
    setBc02Files([]);
    setBk07Files([]);
    setPreview(null);
    setFatalError(null);
    onClose();
  };

  const downloadSampleCsvFile = (csvContent: string, fileName: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const periodTag = `${currentState.settings.evalYear}_${String(
    currentState.settings.evalMonth
  ).padStart(2, '0')}`;

  const canConfirm = Boolean(
    preview &&
      !parsing &&
      (preview.bc02Records.length > 0 || preview.bk07Records.length > 0)
  );

  const handlePickRosterFile = async (file: File) => {
    setRosterBusy(true);
    setFatalError(null);
    setRosterSummary(null);
    try {
      const res = await importTvvRosterExcel(file);
      setRosterSummary(`${res.message} (từ tệp "${file.name}").`);
    } catch (err) {
      setFatalError(err instanceof Error ? err.message : 'Lỗi đọc tệp Danh sách TVV (.xlsx).');
    } finally {
      setRosterBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-5 backdrop-blur-sm">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        {/* Thanh tiêu đề Modal */}
        <div className="flex items-center justify-between bg-gradient-to-r from-[#002850] via-[#003B73] to-[#0057A3] px-5 py-4 text-white shrink-0 border-b-2 border-[#D4AF37]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D4AF37] text-[#002850]">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold leading-tight">
                Nhập Dữ liệu BVNT (BC02, BK07 &amp; Danh sách TVV)
              </h3>
              <p className="text-[11px] text-sky-200 mt-0.5">
                Hỗ trợ kéo-thả nhiều tệp CSV / Excel (.xlsx) — Tự chống trùng, cộng dồn Ký quỹ &amp;
                đồng bộ sơ đồ nhân sự
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Đóng cửa sổ nhập báo cáo"
            className="rounded-lg p-1.5 text-sky-200 hover:bg-white/15 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Nội dung chính */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Thanh Nhập Danh sách TVV (.xlsx) */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <input
              ref={rosterInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handlePickRosterFile(f);
              }}
            />
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                <UserPlus className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-extrabold text-emerald-950">
                  3. Cập nhật Nhân sự hàng tháng — Danh sách TVV (.xlsx)
                </h4>
                <p className="text-[11px] text-emerald-800 mt-0.5">
                  Đọc chuẩn 11 cột (A..K), khớp theo <strong>Mã TVV</strong>: tự cập nhật Chức vụ,
                  Ngày BĐLV, NTD &amp; thêm nhân sự mới (giữ nguyên toàn bộ HĐ &amp; ký quỹ cũ).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={rosterBusy}
                onClick={() => rosterInputRef.current?.click()}
                className="btn-navy text-xs py-1.5"
              >
                {rosterBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileUp className="w-3.5 h-3.5 text-[#E5B44B]" />
                )}
                Nhập Danh sách TVV (.xlsx)
              </button>
              <button
                type="button"
                onClick={downloadSampleTvvRosterExcel}
                className="btn-outline text-[11px] py-1.5 px-2.5"
                title="Tải file Danh sách TVV.xlsx mẫu chuẩn 33 thành viên"
              >
                <Download className="w-3 h-3" /> Tải mẫu (.xlsx)
              </button>
            </div>
          </div>

          {rosterSummary && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{rosterSummary}</span>
            </div>
          )}
          {/* 2 Ô kéo-thả BC02 & BK07 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Ô 1: BC02 */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingSlot('bc02');
              }}
              onDragLeave={() => setDraggingSlot(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingSlot(null);
                const dropped = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
                if (dropped.length > 0) {
                  setBc02Files((prev) => appendUniqueFiles(prev, dropped));
                }
              }}
              className={`rounded-xl border-2 border-dashed p-4 transition flex flex-col justify-between gap-3 ${
                draggingSlot === 'bc02'
                  ? 'border-[#0072CE] bg-[#E6F2FC]'
                  : 'border-slate-300 bg-slate-50/60 hover:border-[#0072CE]/70'
              }`}
            >
              <input
                ref={bc02InputRef}
                type="file"
                multiple
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  if (picked.length > 0) {
                    setBc02Files((prev) => appendUniqueFiles(prev, picked));
                  }
                }}
              />
              <div className="text-center space-y-1.5">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[#E6F2FC] text-[#0072CE]">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <h4 className="text-sm font-extrabold text-[#003B73]">
                  1. Báo cáo Doanh thu ước tính (BC02)
                </h4>
                <p className="text-[11px] text-slate-500">
                  Chọn nhiều tháng (T9, T10, T11...). Tự đọc 2 dòng tiêu đề, chỉ tính{' '}
                  <strong>&ldquo;Có hiệu lực&rdquo;</strong>, chống trùng theo <strong>SỐ GYC</strong>.
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => bc02InputRef.current?.click()}
                    className="btn-blue text-xs py-1.5"
                  >
                    <FileUp className="w-3.5 h-3.5" /> Chọn tệp BC02 (.csv / .xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadSampleCsvFile(
                        generateSampleBc02Csv(
                          currentState.settings.evalYear,
                          currentState.settings.evalMonth
                        ),
                        `Mau_BC02_${periodTag}.csv`
                      )
                    }
                    className="btn-outline text-[11px] py-1.5 px-2.5"
                    title="Tải tệp BC02 CSV mẫu chuẩn 2 dòng tiêu đề BVNT"
                  >
                    <Download className="w-3 h-3" /> Tải mẫu BC02 (.csv)
                  </button>
                </div>
              </div>

              {bc02Files.length > 0 && (
                <div className="space-y-1 border-t border-slate-200 pt-2">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#003B73]">
                    <span>Đã chọn {bc02Files.length} tệp BC02:</span>
                    <button
                      type="button"
                      onClick={() => setBc02Files([])}
                      className="text-rose-600 hover:underline font-semibold"
                    >
                      Xóa hết
                    </button>
                  </div>
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {bc02Files.map((f, idx) => (
                      <div
                        key={`${f.name}_${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px]"
                      >
                        <span className="truncate font-mono text-slate-700">{f.name}</span>
                        <button
                          type="button"
                          onClick={() => setBc02Files((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-rose-600 shrink-0"
                          title="Gỡ tệp này"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Ô 2: BK07 */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingSlot('bk07');
              }}
              onDragLeave={() => setDraggingSlot(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingSlot(null);
                const dropped = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
                if (dropped.length > 0) {
                  setBk07Files((prev) => appendUniqueFiles(prev, dropped));
                }
              }}
              className={`rounded-xl border-2 border-dashed p-4 transition flex flex-col justify-between gap-3 ${
                draggingSlot === 'bk07'
                  ? 'border-[#D4AF37] bg-[#FBF5DF]'
                  : 'border-slate-300 bg-slate-50/60 hover:border-[#D4AF37]'
              }`}
            >
              <input
                ref={bk07InputRef}
                type="file"
                multiple
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  if (picked.length > 0) {
                    setBk07Files((prev) => appendUniqueFiles(prev, picked));
                  }
                }}
              />
              <div className="text-center space-y-1.5">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[#FBF5DF] text-amber-800">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h4 className="text-sm font-extrabold text-[#003B73]">
                  2. Báo cáo Bảng lương đại lý (BK07)
                </h4>
                <p className="text-[11px] text-slate-500">
                  Chọn nhiều kỳ lương. Tự cộng dồn ký quỹ <strong>REC-013</strong> &amp; đối soát
                  thực nhận <strong>PAY-100</strong>.
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => bk07InputRef.current?.click()}
                    className="btn-gold text-xs py-1.5"
                  >
                    <FileUp className="w-3.5 h-3.5" /> Chọn tệp BK07 (.csv / .xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadSampleCsvFile(
                        generateSampleBk07Csv(
                          currentState.settings.evalYear,
                          currentState.settings.evalMonth
                        ),
                        `Mau_BK07_${periodTag}.csv`
                      )
                    }
                    className="btn-outline text-[11px] py-1.5 px-2.5"
                    title="Tải tệp BK07 CSV mẫu chuẩn 2 dòng tiêu đề BVNT"
                  >
                    <Download className="w-3 h-3" /> Tải mẫu BK07 (.csv)
                  </button>
                </div>
              </div>

              {bk07Files.length > 0 && (
                <div className="space-y-1 border-t border-slate-200 pt-2">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#003B73]">
                    <span>Đã chọn {bk07Files.length} tệp BK07:</span>
                    <button
                      type="button"
                      onClick={() => setBk07Files([])}
                      className="text-rose-600 hover:underline font-semibold"
                    >
                      Xóa hết
                    </button>
                  </div>
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {bk07Files.map((f, idx) => (
                      <div
                        key={`${f.name}_${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px]"
                      >
                        <span className="truncate font-mono text-slate-700">{f.name}</span>
                        <button
                          type="button"
                          onClick={() => setBk07Files((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-rose-600 shrink-0"
                          title="Gỡ tệp này"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Trạng thái đang đọc */}
          {parsing && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-[#003B73] flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#0072CE]" />
              Đang phân tích cấu trúc 2 dòng tiêu đề, khử trùng lặp và đối chiếu mã đại lý...
            </div>
          )}

          {/* Lỗi nghiêm trọng */}
          {fatalError && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{fatalError}</span>
            </div>
          )}

          {/* Màn hình XEM TRƯỚC (Preview) */}
          {preview && !parsing && (
            <div className="space-y-3.5 rounded-2xl border border-[#0072CE]/30 bg-[#F8FBFF] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <h4 className="text-sm font-extrabold text-[#003B73] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Xem trước kết quả đối chiếu trước khi đồng bộ
                </h4>
                {preview.detectedPeriods.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[11px] text-slate-500">Kỳ dữ liệu:</span>
                    {preview.detectedPeriods.map((p) => (
                      <span
                        key={p}
                        className="rounded-full bg-[#E6F2FC] border border-[#0072CE]/30 px-2 py-0.5 font-mono text-[10px] font-bold text-[#003B73]"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* 4 Thẻ tóm tắt Preview */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl bg-white border border-slate-200 p-3">
                  <div className="text-[11px] text-slate-500 font-semibold">Tổng dòng đọc được</div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-[#003B73]">
                    {preview.totalRowsRead}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    BC02: <strong>{preview.bc02TotalRows}</strong> • BK07:{' '}
                    <strong>{preview.bk07TotalRows}</strong>
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-slate-200 p-3">
                  <div className="text-[11px] text-slate-500 font-semibold">HĐ BC02 (Mới thêm)</div>
                  <div className="mt-1 flex items-baseline gap-2 font-mono">
                    <span className="text-xl font-extrabold text-emerald-700">
                      {preview.effectiveContractsCount}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-700">Có hiệu lực</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Tách riêng hủy / từ chối:{' '}
                    <strong className="text-rose-600">{preview.rejectedContractsCount}</strong> HĐ
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-slate-200 p-3">
                  <div className="text-[11px] text-slate-500 font-semibold">Khớp mã TVV</div>
                  <div className="mt-1 flex items-baseline gap-2 font-mono">
                    <span className="text-xl font-extrabold text-[#0072CE]">
                      {preview.matchedTvvCount}
                    </span>
                    <span className="text-[11px] text-slate-600">đã có</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Phát hiện TVV mới:{' '}
                    <strong className="text-amber-700">{preview.newTvvsDetected.length}</strong> TVV
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-slate-200 p-3">
                  <div className="text-[11px] text-slate-500 font-semibold">
                    Ký quỹ REC-013 (BK07)
                  </div>
                  <div className="mt-1 font-mono text-lg font-extrabold text-[#003B73]">
                    {formatMillion(preview.totalRec013Amount)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Tự động cộng dồn lũy kế (tối đa 2 trđ)
                  </div>
                </div>
              </div>

              {/* Thông báo khử trùng lặp */}
              {preview.duplicateRowsSkipped > 0 && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-[#003B73] flex items-center gap-2">
                  <Info className="w-4 h-4 text-[#0072CE] shrink-0" />
                  <span>
                    Đã tự động bỏ qua <strong>{preview.duplicateRowsSkipped} dòng trùng lặp</strong>{' '}
                    (đã có cùng SỐ GYC hoặc Tháng + Mã TVV + ID tham chiếu) để đảm bảo không cộng
                    trùng doanh số hay ký quỹ.
                  </span>
                </div>
              )}

              {/* Lỗi đọc tệp (nếu có) */}
              {preview.errors.length > 0 && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    Cảnh báo khi đọc tệp ({preview.errors.length}):
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                    {preview.errors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Danh sách TVV mới sẽ tự động tạo & gán nhóm UM */}
              {preview.newTvvsDetected.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white overflow-hidden">
                  <div className="bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 flex items-center gap-1.5 border-b border-amber-200">
                    <UserPlus className="w-3.5 h-3.5 text-amber-700" />
                    Sẽ tự động tạo mới {preview.newTvvsDetected.length} TVV &amp; gán nhóm UM theo
                    TÊN NHÓM:
                  </div>
                  <div className="max-h-36 overflow-y-auto">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-2.5 py-1.5 text-left">Mã TVV</th>
                          <th className="px-2.5 py-1.5 text-left">Họ tên</th>
                          <th className="px-2.5 py-1.5 text-left">Nhóm UM sẽ gán</th>
                          <th className="px-2.5 py-1.5 text-right">HĐ hiệu lực</th>
                          <th className="px-2.5 py-1.5 text-right">Tổng IP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {preview.newTvvsDetected.map((t) => (
                          <tr key={t.agentCode}>
                            <td className="px-2.5 py-1.5 font-mono font-semibold text-[#003B73]">
                              {t.agentCode}
                            </td>
                            <td className="px-2.5 py-1.5 font-semibold text-slate-800">
                              {t.agentName}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-600">
                              {t.groupName || 'Nhóm trực tiếp BM'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono">
                              {t.effectiveCount}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-emerald-700">
                              {formatMillion(t.totalIP)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

            </div>
          )}

          {!preview && !parsing && !fatalError && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-600">
              <strong>Mẹo nhập nhanh:</strong> Bạn có thể kéo-thả đồng thời tất cả các tệp{' '}
              <code>BC02</code> nhiều tháng vào Ô 1 và các tệp <code>BK07</code> nhiều kỳ vào Ô 2.
              Hệ thống sẽ xem trước toàn bộ số liệu, khử trùng lặp và chỉ cập nhật sau khi bạn bấm{' '}
              <strong>Xác nhận đồng bộ</strong>.
            </div>
          )}
        </div>

        {/* Chân Modal */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-5 py-3.5 border-t border-slate-200 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500">
            <span>
              Dữ liệu lịch sử hiện có: <strong>{(currentState.bc02Records || []).length}</strong> bản
              ghi BC02 • <strong>{(currentState.bk07Records || []).length}</strong> bản ghi BK07
            </span>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    'Xác nhận xóa toàn bộ dữ liệu BC02 / BK07 cũ và đặt lại ký quỹ về 0 đ?\n\n(Danh sách 33 thành viên Ban Nguyễn Văn Bình và toàn bộ Memo sẽ được giữ nguyên.)'
                  )
                ) {
                  clearImportedHistory();
                  setPreview(null);
                  setBc02Files([]);
                  setBk07Files([]);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 transition"
            >
              <Trash2 className="w-3 h-3" />
              Xóa toàn bộ dữ liệu BC02 / BK07
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleResetAndClose} className="btn-outline text-xs">
              Đóng / Hủy
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={handleConfirm}
              className="btn-navy text-xs disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-[#FDE68A]" />
              Xác nhận đồng bộ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
