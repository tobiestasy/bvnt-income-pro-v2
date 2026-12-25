import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { SystemState } from '../../types/bvnt';
import {
  ALL_DIVISIONS_KEY,
  buildRosterDiffPreview,
  downloadSampleTvvRosterExcel,
  ParsedRosterFile,
  parseTvvRosterFile,
  TvvRosterRow,
} from '../../utils/tvvRosterParser';

interface RosterImportModalProps {
  open: boolean;
  initialFile?: File | null;
  currentState: SystemState;
  onClose: () => void;
  onConfirmApply: (rows: TvvRosterRow[], summaryMsg: string) => void;
}

export const RosterImportModal: React.FC<RosterImportModalProps> = ({
  open,
  initialFile,
  currentState,
  onClose,
  onConfirmApply,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedRosterFile | null>(null);
  const [selectedDivision, setSelectedDivision] = useState<string>(ALL_DIVISIONS_KEY);

  const handleLoadFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const res = await parseTvvRosterFile(file);
      setParsed(res);
      setSelectedDivision(res.defaultDivision);
    } catch (err) {
      setParsed(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc tệp Danh sách Thành viên (.xlsx/.csv).'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) {
      setParsed(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (initialFile) {
      void handleLoadFile(initialFile);
    }
  }, [open, initialFile]);

  const diff = useMemo(() => {
    if (!parsed) return null;
    return buildRosterDiffPreview(currentState, parsed, selectedDivision);
  }, [currentState, parsed, selectedDivision]);

  if (!open) return null;

  const formatBadge =
    parsed?.format === 'apm01'
      ? 'Chuẩn APM01 (2 dòng tiêu đề)'
      : parsed?.format === 'csv'
        ? 'Tệp CSV UTF-8'
        : 'Excel Chuẩn';

  const handleConfirm = () => {
    if (!diff || diff.rowsToApply.length === 0) return;
    const summaryMsg = `Đã cập nhật cơ cấu (${
      diff.division === ALL_DIVISIONS_KEY ? 'Tất cả Ban' : `Ban ${diff.division}`
    }): +${diff.added.length} mới, ${diff.changed.length} thay đổi chức vụ/nhóm, giữ nguyên toàn bộ BC02/BK07 & Memo.`;
    onConfirmApply(diff.rowsToApply, summaryMsg);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3B]/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-2xl">
        {/* Header Navy & Gold */}
        <div className="flex items-center justify-between bg-[#0B1B3B] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E5B44B] text-[#0B1B3B]">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white">
                Nhập &amp; Xem trước Danh sách Thành viên (APM01 / Excel / CSV)
              </h3>
              <p className="text-[11px] text-slate-300">
                Kiểm tra nhân sự mới, thăng chức, đổi nhóm trước khi áp dụng vào hệ thống
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Nội dung */}
        <div className="max-h-[75vh] overflow-y-auto p-5 space-y-4">
          {/* Thanh chọn tệp & tải mẫu */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-dashed border-slate-300 bg-[#EEF4FB]/70 p-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSpreadsheet className="h-5 w-5 shrink-0 text-[#2563EB]" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#0B1B3B] truncate">
                  {parsed ? parsed.fileName : 'Chọn tệp báo cáo APM01 hoặc Danh sách TVV (.xlsx, .xls, .csv)'}
                </div>
                {parsed && (
                  <div className="text-[11px] text-slate-500">
                    Sheet: <strong>{parsed.sheetName}</strong> • {formatBadge} •{' '}
                    <strong>{parsed.allRows.length}</strong> nhân sự đọc được
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleLoadFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B3B] px-3 py-1.5 text-xs font-bold text-[#E5B44B] hover:bg-[#132957] transition"
              >
                <FileUp className="h-3.5 w-3.5" />
                {parsed ? 'Chọn tệp khác' : 'Chọn tệp (.xlsx/.csv)'}
              </button>
              <button
                type="button"
                onClick={downloadSampleTvvRosterExcel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                <Download className="h-3.5 w-3.5 text-[#2563EB]" />
                Tải file mẫu (36 TV)
              </button>
            </div>
          </div>

          {loading && (
            <div className="py-8 text-center text-xs font-semibold text-slate-500">
              Đang đọc và phân tích cơ cấu tổ chức từ tệp...
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {parsed && diff && !loading && (
            <>
              {/* Bộ chọn Ban nếu tệp có nhiều Ban */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                <div>
                  <div className="text-xs font-bold text-[#0B1B3B]">
                    Lọc theo Ban cần cập nhật
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {parsed.divisions.length > 1
                      ? `Phát hiện ${parsed.divisions.length} Ban trong tệp, mặc định chọn Ban Nguyễn Văn Bình`
                      : 'Tệp chứa dữ liệu 1 Ban'}
                  </div>
                </div>
                <select
                  aria-label="Chọn Ban cần cập nhật"
                  value={selectedDivision}
                  onChange={(e) => setSelectedDivision(e.target.value)}
                  className="input-bvnt w-auto min-w-[240px] py-1.5 text-xs font-bold text-[#0B1B3B]"
                >
                  {parsed.divisions.map((div) => (
                    <option key={div} value={div}>
                      Ban: {div}
                    </option>
                  ))}
                  <option value={ALL_DIVISIONS_KEY}>
                    Tất cả các Ban trong tệp ({parsed.allRows.length} người)
                  </option>
                </select>
              </div>

              {/* 3 thẻ tóm tắt Diff Preview */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-800">
                    <span>Thành viên mới thêm</span>
                    <UserPlus className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
                    +{diff.added.length}
                  </div>
                  <div className="text-[11px] text-emerald-700/80">
                    Trong tổng số {diff.activeInFile} người đang hoạt động
                  </div>
                </div>

                <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5">
                  <div className="flex items-center justify-between text-xs font-bold text-blue-800">
                    <span>Đổi chức vụ / Nhóm</span>
                    <ArrowRightLeft className="h-4 w-4 text-blue-600" />
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-[#2563EB] tabular-nums">
                    {diff.changed.length}
                  </div>
                  <div className="text-[11px] text-blue-700/80">
                    Thăng chức (PUM → UM), đổi NTD hoặc HLCV
                  </div>
                </div>

                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
                  <div className="flex items-center justify-between text-xs font-bold text-rose-800">
                    <span>Ngừng hoạt động / Rời Ban</span>
                    <UserMinus className="h-4 w-4 text-rose-600" />
                  </div>
                  <div className="mt-1 text-2xl font-extrabold text-rose-600 tabular-nums">
                    {diff.inactiveOrLeft.length}
                  </div>
                  <div className="text-[11px] text-rose-700/80">
                    Giữ nguyên lịch sử cũ để đối soát
                  </div>
                </div>
              </div>

              {/* Chi tiết các thay đổi */}
              <div className="space-y-2.5 max-h-[230px] overflow-y-auto pr-1">
                {diff.added.length === 0 &&
                diff.changed.length === 0 &&
                diff.inactiveOrLeft.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      Danh sách hoàn toàn trùng khớp với cơ cấu hiện tại ({diff.unchangedCount}{' '}
                      thành viên không đổi).
                    </span>
                  </div>
                ) : (
                  <>
                    {diff.added.map((item) => (
                      <div
                        key={`add-${item.agentCode}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/40 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                            MỚI +{item.newRole}
                          </span>
                          <span className="font-bold text-[#0B1B3B]">{item.agentName}</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            ({item.agentCode})
                          </span>
                        </div>
                        <span className="text-[11px] text-emerald-800 font-medium">
                          {item.detail}
                        </span>
                      </div>
                    ))}

                    {diff.changed.map((item) => (
                      <div
                        key={`chg-${item.agentCode}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-[#0B1B3B] px-1.5 py-0.5 text-[10px] font-extrabold text-[#E5B44B]">
                            CẬP NHẬT
                          </span>
                          <span className="font-bold text-[#0B1B3B]">{item.agentName}</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            ({item.agentCode})
                          </span>
                        </div>
                        <span className="text-[11px] text-amber-900 font-semibold">
                          {item.detail}
                        </span>
                      </div>
                    ))}

                    {diff.inactiveOrLeft.map((item) => (
                      <div
                        key={`left-${item.agentCode}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/40 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                            NGỪNG / RỜI
                          </span>
                          <span className="font-bold text-[#0B1B3B]">{item.agentName}</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            ({item.agentCode})
                          </span>
                        </div>
                        <span className="text-[11px] text-rose-700 font-medium">{item.detail}</span>
                      </div>
                    ))}
                  </>
                )}
              </div>

              {/* Cam kết bảo toàn dữ liệu */}
              <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-[#EEF4FB] px-3.5 py-2.5 text-[11px] text-[#0B1B3B]">
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#2563EB]" />
                <span>
                  <strong>Bảo toàn 100% dữ liệu đã nạp:</strong> Việc cập nhật danh sách thành viên
                  tuyệt đối không xóa dữ liệu hợp đồng <strong>BC02</strong>, bảng lương{' '}
                  <strong>BK07</strong>, hợp đồng dự kiến và các chương trình <strong>Memo</strong>{' '}
                  đã cài đặt; hệ thống tự động khớp lại doanh số theo Mã TVV.
                </span>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={!diff || diff.rowsToApply.length === 0 || loading}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5B44B] px-4 py-2 text-xs font-extrabold text-[#0B1B3B] shadow-sm hover:brightness-95 disabled:opacity-40 transition"
          >
            <CheckCircle2 className="h-4 w-4" />
            Xác nhận cập nhật danh sách
          </button>
        </div>
      </div>
    </div>
  );
};
