import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  FileText,
  FileUp,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  AppSettings,
  MemoConditionType,
  MemoProgram,
  MemoTargetRole,
  MemoTier,
  SystemEvaluation,
} from '../../types/bvnt';
import {
  applyMemoPresetForMonth,
  cloneActiveMemosToNextMonth,
} from '../../data/preloadedMemos';
import {
  formatDateVN,
  formatVND,
  generateId,
  parseISODateParts,
} from '../../utils/format';
import {
  parsePastedMemoText,
  processUploadedMemoFiles,
} from '../../utils/geminiMemoParser';
import { MoneyInput } from '../common/MoneyInput';

interface MemoTabProps {
  memos: MemoProgram[];
  evaluation: SystemEvaluation;
  settings: AppSettings;
  onUpdateMemos: (memos: MemoProgram[]) => void;
  onUpdateSettings?: (patch: Partial<AppSettings>) => void;
  onOpenSettings: () => void;
  pendingUploadFiles?: File[] | null;
  onConsumedPendingUpload?: () => void;
}

interface ReviewQueueItem {
  memo: MemoProgram;
  extractedPreviewText?: string;
  detectedSummary?: string[];
  fileName?: string;
}

const TARGET_OPTIONS: Array<{ id: MemoTargetRole; label: string }> = [
  { id: 'TVV', label: 'TVV (Tất cả)' },
  { id: 'TVVm_MONTH', label: 'TVVm cấp mã trong tháng' },
  { id: 'PUM', label: 'PUM / TTN' },
  { id: 'UM', label: 'UM / TN' },
  { id: 'BM', label: 'BM / TB' },
];

const CONDITION_LABELS: Record<MemoConditionType, string> = {
  total_ip: 'Theo Tổng IP tháng',
  per_contract_ip: 'Theo từng Hợp đồng (PĐT/IP)',
  per_contract_afyp: 'Theo AFYP từng HĐ (% × PĐT/HĐ)',
  qualified_tvv_count: 'Theo số lượng TVV đạt chuẩn',
  gift_only: 'Quà hiện vật / Chuyến đi',
};

function createEmptyMemo(evalYear: number, evalMonth: number): MemoProgram {
  const m = String(evalMonth).padStart(2, '0');
  const lastDay = new Date(Date.UTC(evalYear, evalMonth, 0)).getUTCDate();
  return {
    id: generateId('memo'),
    name: `Chương trình thưởng thêm T${m}/${evalYear}`,
    docNumber: `MEMO-T${m}/${evalYear}`,
    startDate: `${evalYear}-${m}-01`,
    endDate: `${evalYear}-${m}-${String(lastDay).padStart(2, '0')}`,
    applicablePeriod: `${evalYear}-${m}`,
    enabled: true,
    description: 'Quy tắc thưởng ngắn hạn tạo thủ công (chạy 100% offline).',
    targets: ['TVV'],
    conditionType: 'total_ip',
    filterByContractDate: false,
    maxCap: 100_000_000,
    tiers: [
      { id: generateId('t'), minThreshold: 15_000_000, rewardType: 'fixed', rewardValue: 1_000_000 },
      { id: generateId('t'), minThreshold: 30_000_000, rewardType: 'percent_ip', rewardValue: 5, maxCap: 100_000_000 },
    ],
  };
}

function shiftDateOneMonth(isoDate?: string): string | undefined {
  if (!isoDate) return undefined;
  const parts = parseISODateParts(isoDate);
  if (!parts) return isoDate;
  const srcLast = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();
  const nextMonth = parts.month === 12 ? 1 : parts.month + 1;
  const nextYear = parts.month === 12 ? parts.year + 1 : parts.year;
  const dstLast = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const dstDay = parts.day === srcLast ? dstLast : Math.min(parts.day, dstLast);
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(dstDay).padStart(2, '0')}`;
}

function getPeriodBadgeLabel(memo: MemoProgram): string | null {
  if (!memo.builtInKey) return null;
  if (memo.applicablePeriod === '2026-11') return 'Mẫu chuẩn T11/2026';
  if (memo.applicablePeriod === '2026-10') return 'Mẫu chuẩn T10/2026';
  if (memo.applicablePeriod === '2026-10..11') return 'Liên tháng T10–T11';
  if (memo.applicablePeriod === '2026-Q4') return 'Mẫu chuẩn Quý IV';
  return 'Mẫu chuẩn BVNT';
}

function getStructureBadgeLabel(memo: MemoProgram): string | null {
  if (memo.heritageConfig) return 'Di sản + Đặc biệt';
  if (memo.forceDevPerTvvConfig) return 'PTLL + QL Đỉnh cao';
  if (memo.divisionDualConfig) return 'PTLL Ban + Đỉnh cao';
  if (memo.recruitmentDriveConfig) return 'Tuyển dụng TVVm';
  if (memo.conditionType === 'per_contract_afyp') return 'AFYP/HĐ × PĐT';
  return null;
}

function getRuleCategoryLabel(memo: MemoProgram): string {
  if (memo.heritageConfig || memo.conditionType === 'per_contract_ip' || memo.conditionType === 'per_contract_afyp') {
    return 'Nhóm 1: Theo từng HĐ / Giải HĐ Di sản';
  }
  if (memo.recruitmentDriveConfig) {
    return 'Nhóm 4: Tuyển dụng & Thúc đẩy TVVm';
  }
  if (memo.forceDevPerTvvConfig || memo.divisionDualConfig || memo.conditionType === 'qualified_tvv_count') {
    return 'Nhóm 3: Phát triển lực lượng & Quản lý Đỉnh cao (UM/BM)';
  }
  return 'Nhóm 2: Theo Tổng IP / Quản lý Đỉnh cao';
}

export const MemoTab: React.FC<MemoTabProps> = ({
  memos,
  evaluation,
  settings,
  onUpdateMemos,
  onUpdateSettings,
  onOpenSettings,
  pendingUploadFiles,
  onConsumedPendingUpload,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [editingMemo, setEditingMemo] = useState<MemoProgram | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(false);
  const [extractedPreviewText, setExtractedPreviewText] = useState<string | null>(null);
  const [detectedSummary, setDetectedSummary] = useState<string[] | null>(null);
  const [showPreviewText, setShowPreviewText] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<ReviewQueueItem[]>([]);
  const [reviewTotalCount, setReviewTotalCount] = useState(0);

  // Panel Dán văn bản công văn tự bóc tách Offline
  const [showPastePanel, setShowPastePanel] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteLabel, setPasteLabel] = useState('');

  const nextMonth = settings.evalMonth === 12 ? 1 : settings.evalMonth + 1;
  const nextYear = settings.evalMonth === 12 ? settings.evalYear + 1 : settings.evalYear;
  const nextMonthLabel = `T${String(nextMonth).padStart(2, '0')}/${nextYear}`;

  const closeEditorModal = () => {
    setEditingMemo(null);
    setIsNewDraft(false);
    setExtractedPreviewText(null);
    setDetectedSummary(null);
    setReviewQueue([]);
    setReviewTotalCount(0);
  };

  const openDraftQueueForReview = (items: ReviewQueueItem[]) => {
    if (items.length === 0) {
      closeEditorModal();
      return;
    }
    const [first, ...rest] = items;
    setEditingMemo(first.memo);
    setIsNewDraft(true);
    setExtractedPreviewText(first.extractedPreviewText ?? null);
    setDetectedSummary(first.detectedSummary ?? null);
    setShowPreviewText(false);
    setReviewQueue(rest);
    setReviewTotalCount(items.length);
  };

  // Tính tổng tiền thưởng mà từng Memo đang chi trả cho toàn Ban
  const getMemoImpact = (memoId: string): { cash: number; recipients: number } => {
    let cash = 0;
    let recipients = 0;
    const scan = (awards: Array<{ memoId: string; cashAmount: number; gifts: string[] }>) => {
      for (const a of awards) {
        if (a.memoId === memoId) {
          cash += a.cashAmount;
          recipients += 1;
        }
      }
    };
    Object.values(evaluation.tvvMap).forEach((r) => scan(r.memoAwards));
    Object.values(evaluation.pumMap).forEach((r) => scan(r.memoAwards));
    Object.values(evaluation.umMap).forEach((r) => scan(r.memoAwards));
    scan(evaluation.bmResult.memoAwards);
    return { cash, recipients };
  };

  const handleFilesSelected = async (files: File[]) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadNotice(null);
    setExtractedPreviewText(null);
    setDetectedSummary(null);
    try {
      const result = await processUploadedMemoFiles(
        files,
        settings.geminiApiKey,
        settings.geminiModel
      );
      if (result.memos.length > 0) {
        const detailByMemoId = new Map(
          (result.perMemoDetails || []).map((d) => [d.memoId, d])
        );
        const queueItems: ReviewQueueItem[] = result.memos.map((m) => {
          const detail = detailByMemoId.get(m.id);
          return {
            memo: m,
            extractedPreviewText: detail?.extractedPreviewText ?? result.extractedPreviewText,
            detectedSummary: detail?.detectedSummary ?? result.detectedSummary,
            fileName: detail?.fileName ?? m.sourceFileName,
          };
        });
        openDraftQueueForReview(queueItems);
        setUploadNotice({
          type: result.errors && result.errors.length > 0 ? 'err' : 'ok',
          text:
            result.errors && result.errors.length > 0
              ? `${result.message} Lỗi chi tiết: ${result.errors.join(' | ')}`
              : result.message,
        });
      }
    } catch (err) {
      setUploadNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể đọc tệp tải lên.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleParsePastedText = async () => {
    setUploading(true);
    setUploadNotice(null);
    setExtractedPreviewText(null);
    setDetectedSummary(null);
    try {
      const result = await parsePastedMemoText(
        pasteText,
        settings.geminiApiKey,
        settings.geminiModel,
        pasteLabel.trim() || undefined
      );
      if (result.memos.length >= 1) {
        openDraftQueueForReview([
          {
            memo: result.memos[0],
            extractedPreviewText: result.extractedPreviewText,
            detectedSummary: result.detectedSummary,
          },
        ]);
        setShowPastePanel(false);
        setUploadNotice({ type: 'ok', text: result.message });
      }
    } catch (err) {
      setUploadNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể phân tích văn bản công văn.',
      });
    } finally {
      setUploading(false);
    }
  };

  useEffect(() => {
    if (!pendingUploadFiles || pendingUploadFiles.length === 0) return;
    void handleFilesSelected(pendingUploadFiles);
    onConsumedPendingUpload?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingUploadFiles]);

  const handleToggleMemo = (id: string) => {
    onUpdateMemos(memos.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m)));
  };

  const handleApplyMonthPreset = (targetMonth: 10 | 11) => {
    const updated = applyMemoPresetForMonth(memos, 2026, targetMonth);
    onUpdateMemos(updated);
    onUpdateSettings?.({ evalYear: 2026, evalMonth: targetMonth });
    const enabledCount = updated.filter((m) => m.enabled).length;
    setUploadNotice({
      type: 'ok',
      text:
        targetMonth === 11
          ? `Đã áp dụng bộ chương trình Tháng 11/2026 (đang bật ${enabledCount} Memo: 05 Memo T11 + 03 Memo Q4/liên tháng, giữ nguyên Memo tùy chỉnh).`
          : `Đã áp dụng bộ chương trình Tháng 10/2026 (đang bật ${enabledCount} Memo: 05 Memo T10 + 03 Memo Q4/liên tháng, giữ nguyên Memo tùy chỉnh).`,
    });
  };

  const handleCloneActiveSetToNextMonth = () => {
    const res = cloneActiveMemosToNextMonth(memos, settings.evalYear, settings.evalMonth);
    if (res.clonedCount === 0) {
      setUploadNotice({
        type: 'err',
        text: `Không có Memo nào đang bật thuộc Tháng ${String(settings.evalMonth).padStart(
          2,
          '0'
        )}/${settings.evalYear} cần nhân bản sang T${String(res.dstMonth).padStart(2, '0')}/${
          res.dstYear
        }.`,
      });
      return;
    }
    onUpdateMemos(res.memos);
    onUpdateSettings?.({ evalYear: res.dstYear, evalMonth: res.dstMonth });
    setUploadNotice({
      type: 'ok',
      text: `Đã nhân bản ${res.clonedCount} chương trình sang Tháng ${String(res.dstMonth).padStart(
        2,
        '0'
      )}/${res.dstYear} (tự dịch ngày hiệu lực, hạn phát hành & mở khóa sửa mọi nấc thưởng).`,
    });
  };

  const handleDuplicateForNextMonth = (memo: MemoProgram) => {
    const mStr = String(nextMonth).padStart(2, '0');
    const cloned: MemoProgram = {
      ...JSON.parse(JSON.stringify(memo)),
      id: generateId('memo'),
      builtInKey: undefined, // Cho phép sửa mọi mốc/tỷ lệ/cấu trúc trực quan hoàn toàn offline!
      name: `${memo.name} (Bản sao T${mStr}/${nextYear})`,
      docNumber: `${memo.docNumber}-T${mStr}`,
      startDate: shiftDateOneMonth(memo.startDate) ?? `${nextYear}-${mStr}-01`,
      endDate:
        shiftDateOneMonth(memo.endDate) ??
        `${nextYear}-${mStr}-${String(new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate()).padStart(2, '0')}`,
      maxIssueDate: shiftDateOneMonth(memo.maxIssueDate),
      applicablePeriod: `${nextYear}-${mStr}`,
      enabled: true,
    };
    setEditingMemo(cloned);
    setIsNewDraft(true);
    setExtractedPreviewText(null);
    setDetectedSummary(null);
  };

  const handleSaveEditing = () => {
    if (!editingMemo) return;
    const savedMemo: MemoProgram = isNewDraft ? { ...editingMemo, enabled: true } : editingMemo;
    if (isNewDraft) {
      onUpdateMemos([savedMemo, ...memos]);
    } else {
      onUpdateMemos(memos.map((m) => (m.id === savedMemo.id ? savedMemo : m)));
    }

    if (reviewQueue.length > 0) {
      const [nextItem, ...rest] = reviewQueue;
      setEditingMemo(nextItem.memo);
      setIsNewDraft(true);
      setExtractedPreviewText(nextItem.extractedPreviewText ?? null);
      setDetectedSummary(nextItem.detectedSummary ?? null);
      setShowPreviewText(false);
      setReviewQueue(rest);
      return;
    }

    closeEditorModal();
  };

  const handleSaveAllInQueue = () => {
    if (!editingMemo) return;
    const batch: MemoProgram[] = [
      { ...editingMemo, enabled: true },
      ...reviewQueue.map((q) => ({ ...q.memo, enabled: true })),
    ];
    if (isNewDraft) {
      onUpdateMemos([...batch, ...memos]);
    } else {
      const updated = memos.map((m) => (m.id === editingMemo.id ? editingMemo : m));
      onUpdateMemos([...batch.slice(1), ...updated]);
    }
    setUploadNotice({
      type: 'ok',
      text: `Đã lưu & kích hoạt thành công ${batch.length} chương trình Memo mới!`,
    });
    closeEditorModal();
  };

  const handleSkipCurrentInQueue = () => {
    if (reviewQueue.length > 0) {
      const [nextItem, ...rest] = reviewQueue;
      setEditingMemo(nextItem.memo);
      setIsNewDraft(true);
      setExtractedPreviewText(nextItem.extractedPreviewText ?? null);
      setDetectedSummary(nextItem.detectedSummary ?? null);
      setShowPreviewText(false);
      setReviewQueue(rest);
    } else {
      closeEditorModal();
    }
  };

  const handleDeleteMemo = (id: string) => {
    onUpdateMemos(memos.filter((m) => m.id !== id));
  };

  const handleExportMemosJson = () => {
    const blob = new Blob([JSON.stringify(memos, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BVNT_Memos_${settings.evalYear}_${String(settings.evalMonth).padStart(2, '0')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const toggleAllMemos = (enabled: boolean) => {
    onUpdateMemos(memos.map((m) => ({ ...m, enabled })));
  };

  const hasStructuredConfig = Boolean(
    editingMemo &&
      (editingMemo.heritageConfig ||
        editingMemo.forceDevPerTvvConfig ||
        editingMemo.divisionDualConfig ||
        editingMemo.recruitmentDriveConfig)
  );

  // Hàm phụ render bảng MemoTier tái sử dụng cho specialTiers / peakIpTiers
  const renderSubTierList = (
    tiers: MemoTier[],
    thresholdLabel: string,
    onChangeTiers: (next: MemoTier[]) => void,
    defaultThreshold: number
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-[#003B73]">
          {thresholdLabel} ({tiers.length} bậc)
        </span>
        <button
          type="button"
          onClick={() =>
            onChangeTiers([
              ...tiers,
              {
                id: generateId('st'),
                minThreshold: defaultThreshold,
                rewardType: 'fixed',
                rewardValue: 2_000_000,
                maxCap: editingMemo?.maxCap ?? 100_000_000,
              },
            ])
          }
          className="btn-outline text-[11px] py-1 px-2"
        >
          <Plus className="w-3 h-3" /> Thêm bậc
        </button>
      </div>
      <div className="space-y-1.5">
        {tiers.map((tier, idx) => (
          <div
            key={tier.id}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg bg-white p-2 border border-slate-200"
          >
            <div className="sm:col-span-3">
              <label className="block text-[10px] text-slate-500 mb-0.5">Ngưỡng tối thiểu</label>
              <MoneyInput
                value={tier.minThreshold}
                unitMode={settings.inputUnitMode}
                className="text-xs py-1"
                onChange={(v) =>
                  onChangeTiers(tiers.map((x, i) => (i === idx ? { ...x, minThreshold: v } : x)))
                }
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[10px] text-slate-500 mb-0.5">Loại thưởng</label>
              <select
                className="input-bvnt text-xs py-1"
                value={tier.rewardType}
                onChange={(e) =>
                  onChangeTiers(
                    tiers.map((x, i) =>
                      i === idx
                        ? { ...x, rewardType: e.target.value as 'fixed' | 'percent_ip' }
                        : x
                    )
                  )
                }
              >
                <option value="fixed">Số tiền cố định</option>
                <option value="percent_ip">Phần trăm (% IP)</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[10px] text-slate-500 mb-0.5">
                {tier.rewardType === 'percent_ip' ? 'Tỷ lệ (%)' : 'Mức thưởng'}
              </label>
              {tier.rewardType === 'percent_ip' ? (
                <input
                  type="number"
                  step="0.5"
                  className="input-bvnt text-xs py-1 text-right font-mono"
                  value={tier.rewardValue}
                  onChange={(e) =>
                    onChangeTiers(
                      tiers.map((x, i) =>
                        i === idx ? { ...x, rewardValue: Number(e.target.value) || 0 } : x
                      )
                    )
                  }
                />
              ) : (
                <MoneyInput
                  value={tier.rewardValue}
                  unitMode={settings.inputUnitMode}
                  className="text-xs py-1"
                  onChange={(v) =>
                    onChangeTiers(tiers.map((x, i) => (i === idx ? { ...x, rewardValue: v } : x)))
                  }
                />
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] text-slate-500 mb-0.5">Trần (nếu có)</label>
              <MoneyInput
                value={tier.maxCap ?? 0}
                unitMode={settings.inputUnitMode}
                className="text-xs py-1"
                onChange={(v) =>
                  onChangeTiers(
                    tiers.map((x, i) => (i === idx ? { ...x, maxCap: v > 0 ? v : undefined } : x))
                  )
                }
              />
            </div>
            <div className="sm:col-span-1 text-right pt-3">
              <button
                type="button"
                onClick={() => onChangeTiers(tiers.filter((_, i) => i !== idx))}
                className="text-rose-500 hover:text-rose-700"
                title="Xóa bậc này"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Tiêu đề & Nút thao tác */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#003B73]">
            Chương trình Thưởng thêm ngắn hạn (Upload Memo &amp; Trình sửa Offline)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Đang bật <strong>{memos.filter((m) => m.enabled).length}/{memos.length}</strong> chương
            trình — Tự động cộng vào các Tab TVV, PUM, UM, BM
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => toggleAllMemos(true)}
            className="btn-outline text-xs"
          >
            Bật tất cả
          </button>
          <button
            type="button"
            onClick={() => toggleAllMemos(false)}
            className="btn-outline text-xs"
          >
            Tắt tất cả
          </button>
          <button
            type="button"
            onClick={handleExportMemosJson}
            className="btn-outline text-xs"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Memo JSON
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingMemo(createEmptyMemo(settings.evalYear, settings.evalMonth));
              setIsNewDraft(true);
              setExtractedPreviewText(null);
              setDetectedSummary(null);
            }}
            className="btn-navy text-xs"
          >
            <Plus className="w-4 h-4" /> Tạo quy tắc Offline
          </button>
        </div>
      </div>

      {/* Thanh công cụ chuyển nhanh bộ Memo theo tháng & Nhân bản sang tháng kế tiếp */}
      <div className="card-bvnt p-3 sm:px-4 flex flex-wrap items-center justify-between gap-2.5 bg-gradient-to-r from-[#F0F7FF] via-white to-[#FBF5DF]/60 border-[#0072CE]/25">
        <div className="flex items-center gap-2 text-xs font-bold text-[#003B73]">
          <Calendar className="w-4 h-4 text-[#0072CE] shrink-0" />
          <span>
            Chuyển nhanh bộ Memo theo kỳ (đang xét{' '}
            <strong className="font-mono text-[#0072CE]">
              T{String(settings.evalMonth).padStart(2, '0')}/{settings.evalYear}
            </strong>
            ):
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleApplyMonthPreset(11)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition border ${
              settings.evalYear === 2026 && settings.evalMonth === 11
                ? 'bg-[#003B73] text-white border-[#003B73] shadow-sm'
                : 'bg-white text-[#003B73] border-slate-200 hover:bg-[#E6F2FC]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
            Áp dụng bộ T11/2026
          </button>
          <button
            type="button"
            onClick={() => handleApplyMonthPreset(10)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition border ${
              settings.evalYear === 2026 && settings.evalMonth === 10
                ? 'bg-[#003B73] text-white border-[#003B73] shadow-sm'
                : 'bg-white text-[#003B73] border-slate-200 hover:bg-[#E6F2FC]'
            }`}
          >
            Áp dụng bộ T10/2026
          </button>
          <button
            type="button"
            onClick={handleCloneActiveSetToNextMonth}
            title={`Nhân bản toàn bộ Memo đang bật của tháng hiện tại sang ${nextMonthLabel}, tự dịch ngày & mở khóa chỉnh sửa`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#C29E2B] px-3 py-1.5 text-xs font-bold text-[#002850] shadow-sm transition"
          >
            <Layers className="w-3.5 h-3.5" />
            Nhân bản Memo tháng trước sang tháng mới ({nextMonthLabel})
          </button>
        </div>
      </div>

      {/* Khu vực Kéo-thả Upload NHIỀU File Memo (PDF Offline, DOCX, Ảnh, PPTX, Excel, TXT, JSON) + Dán văn bản Offline */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const files = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
          if (files.length > 0) handleFilesSelected(files);
        }}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${
          dragging
            ? 'border-[#0072CE] bg-[#E6F2FC]'
            : 'border-slate-300 bg-white hover:border-[#0072CE]/60'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.pptx,.xlsx,.xls,.json,.txt"
          className="hidden"
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            if (files.length > 0) {
              handleFilesSelected(files);
              e.target.value = '';
            }
          }}
        />
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F2FC] text-[#0072CE]">
          {uploading ? (
            <Loader2 className="w-6 h-6 animate-spin" />
          ) : (
            <UploadCloud className="w-6 h-6" />
          )}
        </div>
        <h3 className="mt-3 text-sm sm:text-base font-extrabold text-[#003B73]">
          Kéo-thả NHIỀU tệp Công văn / Memo cùng lúc hoặc Dán văn bản tự bóc tách 100% Offline
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          Hỗ trợ chọn nhiều tệp: <strong>PDF (đọc Offline bằng PDF.js), Word (.docx), Ảnh (PNG/JPG), PowerPoint (.pptx), Excel (.xlsx), Văn bản (.txt), JSON</strong>
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="btn-blue text-xs"
          >
            <FileUp className="w-4 h-4" />
            {uploading ? 'Đang bóc tách tệp...' : 'Chọn 1 hoặc nhiều tệp công văn'}
          </button>

          <button
            type="button"
            disabled={uploading}
            onClick={() => setShowPastePanel((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#003B73] hover:bg-[#002850] px-3 py-2 text-xs font-bold text-white shadow-sm transition"
          >
            <ClipboardPaste className="w-4 h-4 text-[#FDE68A]" />
            Dán văn bản công văn (Tự bóc tách Offline)
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              settings.geminiApiKey
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            {settings.geminiApiKey
              ? `AI Gemini sẵn sàng (${settings.geminiModel})`
              : 'Chế độ bóc tách Offline (không cần API Key) — Cài Gemini Key'}
          </button>
        </div>

        {/* Khung Dán văn bản công văn (PDF/Word/Zalo) */}
        {showPastePanel && (
          <div className="mt-4 mx-auto max-w-3xl text-left rounded-xl border border-[#0072CE]/40 bg-[#F8FBFF] p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#003B73] flex items-center gap-1.5">
                <ClipboardPaste className="w-4 h-4 text-[#0072CE]" />
                Dán nội dung công văn thi đua BVNT (từ Word, PDF, Zalo, Email)
              </span>
              <button
                type="button"
                onClick={() => setShowPastePanel(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              className="input-bvnt text-xs"
              placeholder="Nhãn nguồn tùy chọn (vd: Công văn thưởng T12/2026 từ Zalo TTKD)..."
              value={pasteLabel}
              onChange={(e) => setPasteLabel(e.target.value)}
            />
            <textarea
              rows={7}
              className="input-bvnt text-xs font-mono leading-relaxed"
              placeholder="Dán toàn bộ nội dung chữ & bảng mức thưởng của công văn vào đây... Bộ phân tích Offline sẽ tự nhận diện số công văn, ngày hiệu lực, hạn phát hành, làm tròn 1.000đ, đối tượng, nấc thưởng IP/AFYP hoặc cấu trúc kép (Di sản / PTLL / QL Đỉnh cao / Tuyển dụng)."
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {settings.geminiApiKey
                  ? `Đang bật Gemini AI (${settings.geminiModel}) — sẽ bóc tách bằng AI.`
                  : 'Chạy 100% Offline ngay trên máy bằng Bộ phân tích công văn BVNT.'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPasteText('');
                    setPasteLabel('');
                  }}
                  className="btn-outline text-xs py-1.5"
                >
                  Xóa trắng
                </button>
                <button
                  type="button"
                  disabled={uploading || !pasteText.trim()}
                  onClick={handleParsePastedText}
                  className="btn-navy text-xs py-1.5 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#FDE68A]" />
                  {uploading ? 'Đang phân tích...' : 'Phân tích & Tự điền quy tắc'}
                </button>
              </div>
            </div>
          </div>
        )}

        {uploadNotice && (
          <div
            className={`mt-4 mx-auto max-w-3xl rounded-xl px-4 py-2.5 text-xs font-medium ${
              uploadNotice.type === 'ok'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}
          >
            {uploadNotice.text}
          </div>
        )}
      </div>

      {/* Màn hình "Kiểm tra & Xác nhận Quy tắc" (Preview & Edit Modal — 100% offline & multi-file queue) */}
      {editingMemo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-5 backdrop-blur-sm">
          <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-white border-2 border-[#0072CE] shadow-2xl overflow-hidden">
            {/* Header Modal */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-[#002850] via-[#003B73] to-[#0057A3] px-5 py-3.5 text-white border-b-2 border-[#D4AF37] shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#FDE68A] shrink-0" />
                  <h3 className="text-sm sm:text-base font-extrabold truncate">
                    {isNewDraft
                      ? 'Kiểm tra & Xác nhận Quy tắc Memo'
                      : `Chỉnh sửa Quy tắc: ${editingMemo.name}`}
                  </h3>
                  {reviewTotalCount > 1 && (
                    <span className="rounded-full bg-[#D4AF37] px-2.5 py-0.5 text-[11px] font-extrabold text-[#002850]">
                      Quy tắc {reviewTotalCount - reviewQueue.length} / {reviewTotalCount}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-sky-200 mt-0.5">
                  {getRuleCategoryLabel(editingMemo)}
                  {editingMemo.sourceFileName ? ` • Nguồn: ${editingMemo.sourceFileName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditorModal}
                aria-label="Đóng trình kiểm duyệt Memo"
                className="rounded-lg p-1.5 text-sky-200 hover:bg-white/15 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body cuộn mượt */}
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">

          {editingMemo.builtInKey && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
              Đây là mẫu chuẩn nạp sẵn (<strong>{editingMemo.docNumber}</strong>). Bạn có thể sửa
              trực tiếp <strong>thời gian áp dụng, hạn phát hành, mọi mức thưởng trong bảng bên dưới</strong>{' '}
              hoặc bấm <strong>Nhân bản</strong> để tạo bản mới cho Tháng 12 / năm 2027.
            </div>
          )}

          {/* Danh sách điều kiện đã tự nhận diện (detectedSummary) */}
          {detectedSummary && detectedSummary.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2">
              <div className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Các điều kiện đã tự nhận diện tự động ({detectedSummary.length} mục):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {detectedSummary.map((line, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-1.5 text-[11px] text-emerald-950 bg-white/80 rounded-lg px-2.5 py-1.5 border border-emerald-200/70"
                  >
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {extractedPreviewText && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowPreviewText((v) => !v)}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-xs font-bold text-[#003B73] hover:bg-sky-100/70 transition"
              >
                <span className="flex items-center gap-1.5 text-left">
                  <FileText className="w-3.5 h-3.5 text-[#0072CE] shrink-0" />
                  Nội dung gốc đã trích xuất
                  {editingMemo.sourceFileName ? ` (${editingMemo.sourceFileName})` : ''} — đối chiếu
                  số liệu
                </span>
                <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-semibold text-[#0072CE]">
                  {showPreviewText ? (
                    <>
                      Thu gọn <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      Mở rộng <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </span>
              </button>
              {showPreviewText && (
                <pre className="max-h-56 overflow-auto border-t border-sky-200/80 bg-white px-3.5 py-2.5 text-[11px] font-mono leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                  {extractedPreviewText}
                </pre>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Tên chương trình
              </label>
              <input
                type="text"
                className="input-bvnt"
                value={editingMemo.name}
                onChange={(e) => setEditingMemo({ ...editingMemo, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Số công văn
              </label>
              <input
                type="text"
                className="input-bvnt font-mono"
                value={editingMemo.docNumber}
                onChange={(e) => setEditingMemo({ ...editingMemo, docNumber: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Điều kiện thưởng
              </label>
              <select
                className="input-bvnt"
                value={editingMemo.conditionType}
                onChange={(e) =>
                  setEditingMemo({
                    ...editingMemo,
                    builtInKey: undefined,
                    conditionType: e.target.value as MemoConditionType,
                  })
                }
              >
                {Object.entries(CONDITION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Từ ngày (nộp HĐ)
              </label>
              <input
                type="date"
                className="input-bvnt"
                value={editingMemo.startDate}
                onChange={(e) => setEditingMemo({ ...editingMemo, startDate: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Đến ngày (nộp HĐ)
              </label>
              <input
                type="date"
                className="input-bvnt"
                value={editingMemo.endDate}
                onChange={(e) => setEditingMemo({ ...editingMemo, endDate: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Hạn ngày phát hành HĐ (tùy chọn)
              </label>
              <div className="flex items-center gap-1">
                <input
                  type="date"
                  className="input-bvnt"
                  value={editingMemo.maxIssueDate ?? ''}
                  onChange={(e) =>
                    setEditingMemo({
                      ...editingMemo,
                      maxIssueDate: e.target.value || undefined,
                    })
                  }
                />
                {editingMemo.maxIssueDate && (
                  <button
                    type="button"
                    onClick={() => setEditingMemo({ ...editingMemo, maxIssueDate: undefined })}
                    title="Bỏ giới hạn ngày phát hành"
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:text-rose-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Trần thưởng tối đa (tùy chọn)
              </label>
              <MoneyInput
                value={editingMemo.maxCap ?? 0}
                unitMode={settings.inputUnitMode}
                onChange={(v) => setEditingMemo({ ...editingMemo, maxCap: v > 0 ? v : undefined })}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                PĐT (IP) tối thiểu mỗi HĐ (tùy chọn)
              </label>
              <MoneyInput
                value={editingMemo.minContractIP ?? 0}
                unitMode={settings.inputUnitMode}
                onChange={(v) =>
                  setEditingMemo({
                    ...editingMemo,
                    minContractIP: v > 0 ? v : undefined,
                  })
                }
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                AFYP tối thiểu mỗi HĐ (tùy chọn)
              </label>
              <MoneyInput
                value={editingMemo.minContractAFYP ?? 0}
                unitMode={settings.inputUnitMode}
                onChange={(v) =>
                  setEditingMemo({
                    ...editingMemo,
                    minContractAFYP: v > 0 ? v : undefined,
                  })
                }
              />
            </div>
            {editingMemo.conditionType === 'qualified_tvv_count' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Số HĐ đạt chuẩn tối thiểu / TVV
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    className="input-bvnt text-right font-mono"
                    value={editingMemo.minContractsPerTvv ?? 1}
                    onChange={(e) => {
                      const count = Math.max(1, Math.floor(Number(e.target.value) || 1));
                      setEditingMemo({
                        ...editingMemo,
                        ...(editingMemo.builtInKey && editingMemo.builtInKey !== 'cv_2775'
                          ? { builtInKey: undefined }
                          : {}),
                        minContractsPerTvv: count,
                      });
                    }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    IP tối thiểu / TVV (0 = chỉ cần đủ số HĐ)
                  </label>
                  <MoneyInput
                    value={
                      editingMemo.tvvMinIPForCount !== undefined
                        ? editingMemo.tvvMinIPForCount
                        : editingMemo.minContractsPerTvv && editingMemo.minContractsPerTvv > 1
                        ? 0
                        : 12_000_000
                    }
                    unitMode={settings.inputUnitMode}
                    onChange={(v) =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        tvvMinIPForCount: Math.max(0, v),
                      })
                    }
                  />
                </div>
              </>
            )}
          </div>

          {/* Đối tượng áp dụng & Các cờ nghiệp vụ */}
          <div className="space-y-2.5 rounded-xl bg-slate-50/80 border border-slate-200 p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-bold text-slate-700">Đối tượng áp dụng:</span>
              {TARGET_OPTIONS.map((opt) => {
                const checked = editingMemo.targets.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                      checked
                        ? 'bg-[#E6F2FC] border-[#0072CE] text-[#003B73] font-semibold'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? editingMemo.targets.filter((x) => x !== opt.id)
                          : [...editingMemo.targets, opt.id];
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: hasStructuredConfig ? editingMemo.builtInKey : undefined,
                          targets: next.length ? next : ['TVV'],
                        });
                      }}
                    />
                    {opt.label}
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1.5 border-t border-slate-200/80">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingMemo.filterByContractDate)}
                  onChange={(e) =>
                    setEditingMemo({
                      ...editingMemo,
                      filterByContractDate: e.target.checked,
                    })
                  }
                />
                Chỉ tính HĐ nộp trong khoảng ngày trên
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingMemo.onlyNewHiredInEvalMonth)}
                  onChange={(e) =>
                    setEditingMemo({
                      ...editingMemo,
                      onlyNewHiredInEvalMonth: e.target.checked,
                    })
                  }
                />
                Chỉ xét TVVm cấp mã trong tháng đang xét
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#003B73] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingMemo.roundToThousand)}
                  onChange={(e) =>
                    setEditingMemo({
                      ...editingMemo,
                      roundToThousand: e.target.checked,
                    })
                  }
                />
                Làm tròn tiền thưởng đến ngàn đồng (1.000đ)
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#003B73] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingMemo.appliesToBmDirectGroup)}
                  onChange={(e) =>
                    setEditingMemo({
                      ...editingMemo,
                      appliesToBmDirectGroup: e.target.checked,
                    })
                  }
                />
                Áp dụng cho cả BM quản lý nhóm trực tiếp
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingMemo.excludePersonalContracts)}
                  onChange={(e) =>
                    setEditingMemo({
                      ...editingMemo,
                      excludePersonalContracts: e.target.checked,
                    })
                  }
                />
                Không tính HĐ cá nhân của TN/TB
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Đơn vị áp dụng (tùy chọn)
              </label>
              <input
                type="text"
                className="input-bvnt text-xs"
                placeholder="Vd: 05 TTKD Cầu Kiệu 1, Cầu Kiệu 2, Vĩnh Hội 1, Tây Đô 1, Thăng Long 1"
                value={editingMemo.apDungDonVi ?? ''}
                onChange={(e) =>
                  setEditingMemo({
                    ...editingMemo,
                    apDungDonVi: e.target.value || undefined,
                  })
                }
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Ghi chú công văn (tùy chọn)
              </label>
              <input
                type="text"
                className="input-bvnt text-xs"
                placeholder="Ghi chú thêm điều kiện đặc biệt, thời điểm chi trả..."
                value={editingMemo.ghiChu ?? ''}
                onChange={(e) =>
                  setEditingMemo({
                    ...editingMemo,
                    ghiChu: e.target.value || undefined,
                  })
                }
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Mô tả tóm tắt chương trình
            </label>
            <textarea
              rows={2}
              className="input-bvnt"
              value={editingMemo.description}
              onChange={(e) => setEditingMemo({ ...editingMemo, description: e.target.value })}
            />
          </div>

          {/* ================================================================= */}
          {/* BẢNG XEM & CHỈNH SỬA TRỰC QUAN CHO 4 CÔNG VĂN CẤU TRÚC KÉP        */}
          {/* ================================================================= */}

          {/* 1. Cấu trúc Di sản + Thưởng Đặc biệt (TVV — CV 3177 / CV 2856 / T12+) */}
          {editingMemo.heritageConfig && (
            <div className="rounded-xl border border-[#0072CE]/35 bg-[#F0F7FF]/60 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0072CE]/20 pb-2">
                <h4 className="text-xs font-extrabold text-[#003B73] uppercase tracking-wide">
                  Cấu trúc kép: Giải HĐ Di sản (theo từng HĐ) + Thưởng Đặc biệt (TVV)
                </h4>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    PĐT tháng trước nhận duy trì &gt;=
                  </span>
                  <div className="w-32">
                    <MoneyInput
                      value={editingMemo.heritageConfig.prevMonthMinIP}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          heritageConfig: {
                            ...editingMemo.heritageConfig!,
                            prevMonthMinIP: v,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Bảng Giải HĐ Di sản */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#003B73]">
                    A. Bảng Giải HĐ Di sản ({editingMemo.heritageConfig.contractTiers.length} bậc/HĐ)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        heritageConfig: {
                          ...editingMemo.heritageConfig!,
                          contractTiers: [
                            ...editingMemo.heritageConfig!.contractTiers,
                            {
                              minIP: 20_000_000,
                              baseBonus: 500_000,
                              prevActiveBonus: 500_000,
                              newHireBonus: 500_000,
                            },
                          ],
                        },
                      })
                    }
                    className="btn-outline text-[11px] py-1 px-2"
                  >
                    <Plus className="w-3 h-3" /> Thêm bậc Di sản
                  </button>
                </div>

                <div className="space-y-1.5">
                  {editingMemo.heritageConfig.contractTiers.map((ct, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg bg-white p-2 border border-slate-200"
                    >
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          PĐT/HĐ tối thiểu
                        </label>
                        <MoneyInput
                          value={ct.minIP}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              heritageConfig: {
                                ...editingMemo.heritageConfig!,
                                contractTiers: editingMemo.heritageConfig!.contractTiers.map(
                                  (x, i) => (i === idx ? { ...x, minIP: v } : x)
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Thưởng cơ bản/HĐ
                        </label>
                        <MoneyInput
                          value={ct.baseBonus}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              heritageConfig: {
                                ...editingMemo.heritageConfig!,
                                contractTiers: editingMemo.heritageConfig!.contractTiers.map(
                                  (x, i) => (i === idx ? { ...x, baseBonus: v } : x)
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Cộng duy trì T trước
                        </label>
                        <MoneyInput
                          value={ct.prevActiveBonus}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              heritageConfig: {
                                ...editingMemo.heritageConfig!,
                                contractTiers: editingMemo.heritageConfig!.contractTiers.map(
                                  (x, i) => (i === idx ? { ...x, prevActiveBonus: v } : x)
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Cộng TVVm vào làm tháng
                        </label>
                        <MoneyInput
                          value={ct.newHireBonus}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              heritageConfig: {
                                ...editingMemo.heritageConfig!,
                                contractTiers: editingMemo.heritageConfig!.contractTiers.map(
                                  (x, i) => (i === idx ? { ...x, newHireBonus: v } : x)
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-1 text-right pt-3">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              heritageConfig: {
                                ...editingMemo.heritageConfig!,
                                contractTiers: editingMemo.heritageConfig!.contractTiers.filter(
                                  (_, i) => i !== idx
                                ),
                              },
                            })
                          }
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bảng Thưởng Đặc biệt */}
              {renderSubTierList(
                editingMemo.heritageConfig.specialTiers,
                'B. Thưởng Đặc biệt theo Tổng IP đủ ĐK tháng (không cộng dồn)',
                (nextTiers) =>
                  setEditingMemo({
                    ...editingMemo,
                    builtInKey: undefined,
                    heritageConfig: {
                      ...editingMemo.heritageConfig!,
                      specialTiers: nextTiers,
                    },
                  }),
                40_000_000
              )}
            </div>
          )}

          {/* 2. Cấu trúc PTLL từng TVV + QL Đỉnh cao (TN & TB nhóm trực tiếp — CV 3176 / CV 2857) */}
          {editingMemo.forceDevPerTvvConfig && (
            <div className="rounded-xl border border-[#0072CE]/35 bg-[#F0F7FF]/60 p-4 space-y-4">
              <h4 className="text-xs font-extrabold text-[#003B73] uppercase tracking-wide border-b border-[#0072CE]/20 pb-2">
                Cấu trúc kép: Giải PTLL từng TVV + Quản lý Đỉnh cao (TN &amp; TB QL nhóm trực tiếp)
              </h4>

              {/* Phần PTLL TVVm trong tháng */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#003B73]">
                    A. Giải PTLL theo từng TVVm vào làm trong tháng (lấy mức cao nhất/TVV)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        forceDevPerTvvConfig: {
                          ...editingMemo.forceDevPerTvvConfig!,
                          newHireTiers: [
                            ...editingMemo.forceDevPerTvvConfig!.newHireTiers,
                            { minIP: 12_000_000, bonus: 1_000_000 },
                          ],
                        },
                      })
                    }
                    className="btn-outline text-[11px] py-1 px-2"
                  >
                    <Plus className="w-3 h-3" /> Thêm bậc TVVm
                  </button>
                </div>
                <div className="space-y-1.5">
                  {editingMemo.forceDevPerTvvConfig.newHireTiers.map((nt, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg bg-white p-2 border border-slate-200"
                    >
                      <div className="sm:col-span-5">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          PĐT TVVm tối thiểu
                        </label>
                        <MoneyInput
                          value={nt.minIP}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              forceDevPerTvvConfig: {
                                ...editingMemo.forceDevPerTvvConfig!,
                                newHireTiers: editingMemo.forceDevPerTvvConfig!.newHireTiers.map(
                                  (x, i) => (i === idx ? { ...x, minIP: v } : x)
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-6">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Thưởng TN/TB trên mỗi TVVm đạt
                        </label>
                        <MoneyInput
                          value={nt.bonus}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              forceDevPerTvvConfig: {
                                ...editingMemo.forceDevPerTvvConfig!,
                                newHireTiers: editingMemo.forceDevPerTvvConfig!.newHireTiers.map(
                                  (x, i) => (i === idx ? { ...x, bonus: v } : x)
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-1 text-right pt-3">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              forceDevPerTvvConfig: {
                                ...editingMemo.forceDevPerTvvConfig!,
                                newHireTiers: editingMemo.forceDevPerTvvConfig!.newHireTiers.filter(
                                  (_, i) => i !== idx
                                ),
                              },
                            })
                          }
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Ngưỡng TVV bất kỳ */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg bg-white p-2.5 border border-slate-200">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Ngưỡng PĐT TVV bất kỳ trong nhóm (0 = không áp dụng)
                    </label>
                    <MoneyInput
                      value={editingMemo.forceDevPerTvvConfig.anyTvvMinIP ?? 0}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          forceDevPerTvvConfig: {
                            ...editingMemo.forceDevPerTvvConfig!,
                            anyTvvMinIP: v > 0 ? v : undefined,
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Mức thưởng trên mỗi TVV bất kỳ đạt ngưỡng
                    </label>
                    <MoneyInput
                      value={editingMemo.forceDevPerTvvConfig.anyTvvBonus ?? 0}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          forceDevPerTvvConfig: {
                            ...editingMemo.forceDevPerTvvConfig!,
                            anyTvvBonus: v > 0 ? v : undefined,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Phần Quản lý Đỉnh cao nhóm */}
              {renderSubTierList(
                editingMemo.forceDevPerTvvConfig.peakIpTiers,
                'B. Giải Quản lý Đỉnh cao (theo tổng IP nhóm đủ điều kiện)',
                (nextTiers) =>
                  setEditingMemo({
                    ...editingMemo,
                    builtInKey: undefined,
                    forceDevPerTvvConfig: {
                      ...editingMemo.forceDevPerTvvConfig!,
                      peakIpTiers: nextTiers,
                    },
                  }),
                100_000_000
              )}
            </div>
          )}

          {/* 3. Cấu trúc PTLL toàn Ban + QL Đỉnh cao Ban (TB/BM — CV 3175 / CV 2858) */}
          {editingMemo.divisionDualConfig && (
            <div className="rounded-xl border border-[#0072CE]/35 bg-[#F0F7FF]/60 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0072CE]/20 pb-2">
                <h4 className="text-xs font-extrabold text-[#003B73] uppercase tracking-wide">
                  Cấu trúc kép: Giải PTLL toàn Ban + Quản lý Đỉnh cao Ban (TB/BM)
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg bg-white p-2.5 border border-slate-200 items-center">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    PĐT tối thiểu / TVTC, TTN
                  </label>
                  <MoneyInput
                    value={editingMemo.divisionDualConfig.tvvMinIP}
                    unitMode={settings.inputUnitMode}
                    className="text-xs py-1"
                    onChange={(v) =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        divisionDualConfig: {
                          ...editingMemo.divisionDualConfig!,
                          tvvMinIP: v,
                        },
                      })
                    }
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingMemo.divisionDualConfig.onlyNewHiredInMonth}
                    onChange={(e) =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        divisionDualConfig: {
                          ...editingMemo.divisionDualConfig!,
                          onlyNewHiredInMonth: e.target.checked,
                        },
                      })
                    }
                  />
                  Chỉ tính TVTC/TTN vào làm trong tháng
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingMemo.divisionDualConfig.includePumPersonal}
                    onChange={(e) =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        divisionDualConfig: {
                          ...editingMemo.divisionDualConfig!,
                          includePumPersonal: e.target.checked,
                        },
                      })
                    }
                  />
                  Gồm doanh số cá nhân PUM/TTN
                </label>
              </div>

              {/* Bảng số lượng TVTC/TTN toàn Ban */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#003B73]">
                    A. Giải Phát triển lực lượng theo số TVTC/TTN đạt chuẩn ({editingMemo.divisionDualConfig.forceTiers.length} bậc)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        divisionDualConfig: {
                          ...editingMemo.divisionDualConfig!,
                          forceTiers: [
                            ...editingMemo.divisionDualConfig!.forceTiers,
                            { minCount: 4, bonus: 2_000_000 },
                          ],
                        },
                      })
                    }
                    className="btn-outline text-[11px] py-1 px-2"
                  >
                    <Plus className="w-3 h-3" /> Thêm bậc PTLL
                  </button>
                </div>
                <div className="space-y-1.5">
                  {editingMemo.divisionDualConfig.forceTiers.map((ft, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg bg-white p-2 border border-slate-200"
                    >
                      <div className="sm:col-span-5">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Số TVTC/TTN đạt chuẩn tối thiểu
                        </label>
                        <input
                          type="number"
                          min={1}
                          className="input-bvnt text-xs py-1 text-right font-mono"
                          value={ft.minCount}
                          onChange={(e) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              divisionDualConfig: {
                                ...editingMemo.divisionDualConfig!,
                                forceTiers: editingMemo.divisionDualConfig!.forceTiers.map(
                                  (x, i) =>
                                    i === idx
                                      ? { ...x, minCount: Math.max(1, Number(e.target.value) || 1) }
                                      : x
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-6">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Mức thưởng PTLL
                        </label>
                        <MoneyInput
                          value={ft.bonus}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              divisionDualConfig: {
                                ...editingMemo.divisionDualConfig!,
                                forceTiers: editingMemo.divisionDualConfig!.forceTiers.map(
                                  (x, i) => (i === idx ? { ...x, bonus: v } : x)
                                ),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-1 text-right pt-3">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              divisionDualConfig: {
                                ...editingMemo.divisionDualConfig!,
                                forceTiers: editingMemo.divisionDualConfig!.forceTiers.filter(
                                  (_, i) => i !== idx
                                ),
                              },
                            })
                          }
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Phần Quản lý Đỉnh cao Ban */}
              {renderSubTierList(
                editingMemo.divisionDualConfig.peakIpTiers,
                'B. Giải Quản lý Đỉnh cao (theo tổng IP Ban đủ điều kiện)',
                (nextTiers) =>
                  setEditingMemo({
                    ...editingMemo,
                    builtInKey: undefined,
                    divisionDualConfig: {
                      ...editingMemo.divisionDualConfig!,
                      peakIpTiers: nextTiers,
                    },
                  }),
                200_000_000
              )}
            </div>
          )}

          {/* 4. Cấu trúc Tuyển dụng & Thúc đẩy TVVm (CV 2784 & tương tự) */}
          {editingMemo.recruitmentDriveConfig && (
            <div className="rounded-xl border border-[#0072CE]/35 bg-[#F0F7FF]/60 p-4 space-y-3">
              <h4 className="text-xs font-extrabold text-[#003B73] uppercase tracking-wide border-b border-[#0072CE]/20 pb-2">
                Cấu trúc kép: Tuyển dụng &amp; Thúc đẩy TVVm (Cấp mã + Đạt ngay T1 / Lũy kế 2 tháng)
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg bg-white p-2.5 border border-slate-200 items-center">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Ngưỡng PĐT đạt chuẩn của TVVm
                  </label>
                  <MoneyInput
                    value={editingMemo.recruitmentDriveConfig.minIP}
                    unitMode={settings.inputUnitMode}
                    className="text-xs py-1"
                    onChange={(v) =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        recruitmentDriveConfig: {
                          ...editingMemo.recruitmentDriveConfig!,
                          minIP: v,
                        },
                      })
                    }
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={editingMemo.recruitmentDriveConfig.requireAS1}
                    onChange={(e) =>
                      setEditingMemo({
                        ...editingMemo,
                        builtInKey: undefined,
                        recruitmentDriveConfig: {
                          ...editingMemo.recruitmentDriveConfig!,
                          requireAS1: e.target.checked,
                        },
                      })
                    }
                  />
                  Yêu cầu hoàn thành đào tạo nền tảng AS1.i.1
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-lg bg-white p-3 border border-slate-200 space-y-2">
                  <span className="text-[11px] font-bold text-[#003B73]">
                    Mức thưởng dành cho TVV mới (TVVm)
                  </span>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">
                      Thưởng cấp mã (TVVm)
                    </label>
                    <MoneyInput
                      value={editingMemo.recruitmentDriveConfig.codeBonusTvv}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          recruitmentDriveConfig: {
                            ...editingMemo.recruitmentDriveConfig!,
                            codeBonusTvv: v,
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">
                      Thưởng thêm đạt ngay T1 (TVVm)
                    </label>
                    <MoneyInput
                      value={editingMemo.recruitmentDriveConfig.sameMonthBonusTvv}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          recruitmentDriveConfig: {
                            ...editingMemo.recruitmentDriveConfig!,
                            sameMonthBonusTvv: v,
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">
                      Thưởng thêm đạt lũy kế 2T (TVVm)
                    </label>
                    <MoneyInput
                      value={editingMemo.recruitmentDriveConfig.cumulativeBonusTvv}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          recruitmentDriveConfig: {
                            ...editingMemo.recruitmentDriveConfig!,
                            cumulativeBonusTvv: v,
                          },
                        })
                      }
                    />
                  </div>
                </div>

                <div className="rounded-lg bg-white p-3 border border-slate-200 space-y-2">
                  <span className="text-[11px] font-bold text-[#003B73]">
                    Mức thưởng dành cho Người tuyển dụng (NTD)
                  </span>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">
                      Thưởng cấp mã (NTD)
                    </label>
                    <MoneyInput
                      value={editingMemo.recruitmentDriveConfig.codeBonusRecruiter}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          recruitmentDriveConfig: {
                            ...editingMemo.recruitmentDriveConfig!,
                            codeBonusRecruiter: v,
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">
                      Thưởng thêm đạt ngay T1 (NTD)
                    </label>
                    <MoneyInput
                      value={editingMemo.recruitmentDriveConfig.sameMonthBonusRecruiter}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          recruitmentDriveConfig: {
                            ...editingMemo.recruitmentDriveConfig!,
                            sameMonthBonusRecruiter: v,
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">
                      Thưởng thêm đạt lũy kế 2T (NTD)
                    </label>
                    <MoneyInput
                      value={editingMemo.recruitmentDriveConfig.cumulativeBonusRecruiter}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        setEditingMemo({
                          ...editingMemo,
                          builtInKey: undefined,
                          recruitmentDriveConfig: {
                            ...editingMemo.recruitmentDriveConfig!,
                            cumulativeBonusRecruiter: v,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Danh sách các nấc thưởng tiêu chuẩn (khi không dùng cấu trúc kép) */}
          {!hasStructuredConfig && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#003B73]">
                  Các nấc điều kiện &amp; mức thưởng ({editingMemo.tiers.length} nấc)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setEditingMemo({
                      ...editingMemo,
                      builtInKey: undefined,
                      tiers: [
                        ...editingMemo.tiers,
                        {
                          id: generateId('tier'),
                          minThreshold:
                            editingMemo.conditionType === 'qualified_tvv_count' ? 2 : 20_000_000,
                          rewardType:
                            editingMemo.conditionType === 'per_contract_afyp'
                              ? 'percent_ip'
                              : 'fixed',
                          rewardValue:
                            editingMemo.conditionType === 'per_contract_afyp' ? 4 : 1_000_000,
                        },
                      ],
                    })
                  }
                  className="btn-outline text-xs py-1 px-2"
                >
                  <Plus className="w-3.5 h-3.5" /> Thêm nấc thưởng
                </button>
              </div>

              <div className="space-y-2">
                {editingMemo.tiers.map((tier: MemoTier, idx) => (
                  <div
                    key={tier.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-xl bg-slate-50 p-2.5 border border-slate-200"
                  >
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] text-slate-500 mb-0.5">
                        {editingMemo.conditionType === 'qualified_tvv_count'
                          ? 'Số TVV tối thiểu'
                          : editingMemo.conditionType === 'per_contract_afyp'
                          ? 'Ngưỡng AFYP/HĐ tối thiểu'
                          : 'Ngưỡng PĐT (IP) tối thiểu'}
                      </label>
                      {editingMemo.conditionType === 'qualified_tvv_count' ? (
                        <input
                          type="number"
                          className="input-bvnt text-xs text-right font-mono"
                          value={tier.minThreshold}
                          onChange={(e) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              tiers: editingMemo.tiers.map((x, i) =>
                                i === idx ? { ...x, minThreshold: Number(e.target.value) || 0 } : x
                              ),
                            })
                          }
                        />
                      ) : (
                        <MoneyInput
                          value={tier.minThreshold}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              tiers: editingMemo.tiers.map((x, i) =>
                                i === idx ? { ...x, minThreshold: v } : x
                              ),
                            })
                          }
                        />
                      )}
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-[10px] text-slate-500 mb-0.5">Loại thưởng</label>
                      <select
                        className="input-bvnt text-xs py-1"
                        value={tier.rewardType}
                        onChange={(e) =>
                          setEditingMemo({
                            ...editingMemo,
                            builtInKey: undefined,
                            tiers: editingMemo.tiers.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    rewardType: e.target.value as 'fixed' | 'percent_ip' | 'gift',
                                  }
                                : x
                            ),
                          })
                        }
                      >
                        <option value="fixed">Số tiền cố định</option>
                        <option value="percent_ip">
                          {editingMemo.conditionType === 'per_contract_afyp'
                            ? 'Phần trăm (% × PĐT/HĐ)'
                            : 'Phần trăm (% IP)'}
                        </option>
                        <option value="gift">Quà hiện vật / Chuyến đi</option>
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-[10px] text-slate-500 mb-0.5">
                        {tier.rewardType === 'percent_ip'
                          ? 'Tỷ lệ (%)'
                          : tier.rewardType === 'gift'
                          ? 'Tên quà hiện vật'
                          : 'Mức thưởng tiền'}
                      </label>
                      {tier.rewardType === 'percent_ip' ? (
                        <input
                          type="number"
                          step="0.5"
                          className="input-bvnt text-xs py-1 text-right font-mono"
                          value={tier.rewardValue}
                          onChange={(e) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              tiers: editingMemo.tiers.map((x, i) =>
                                i === idx ? { ...x, rewardValue: Number(e.target.value) || 0 } : x
                              ),
                            })
                          }
                        />
                      ) : tier.rewardType === 'gift' ? (
                        <input
                          type="text"
                          className="input-bvnt text-xs py-1"
                          placeholder="Vd: 01 Vé du lịch Thái Lan"
                          value={tier.giftLabel ?? ''}
                          onChange={(e) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              tiers: editingMemo.tiers.map((x, i) =>
                                i === idx ? { ...x, giftLabel: e.target.value } : x
                              ),
                            })
                          }
                        />
                      ) : (
                        <MoneyInput
                          value={tier.rewardValue}
                          unitMode={settings.inputUnitMode}
                          className="text-xs py-1"
                          onChange={(v) =>
                            setEditingMemo({
                              ...editingMemo,
                              builtInKey: undefined,
                              tiers: editingMemo.tiers.map((x, i) =>
                                i === idx ? { ...x, rewardValue: v } : x
                              ),
                            })
                          }
                        />
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      {tier.rewardType === 'gift' ? (
                        <div className="text-[10px] text-slate-400 italic pt-4">
                          Thưởng hiện vật / chuyến đi
                        </div>
                      ) : (
                        <>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            Quà kèm (tùy chọn)
                          </label>
                          <input
                            type="text"
                            className="input-bvnt text-xs py-1"
                            placeholder="Quà thêm..."
                            value={tier.giftLabel ?? ''}
                            onChange={(e) =>
                              setEditingMemo({
                                ...editingMemo,
                                builtInKey: undefined,
                                tiers: editingMemo.tiers.map((x, i) =>
                                  i === idx ? { ...x, giftLabel: e.target.value || undefined } : x
                                ),
                              })
                            }
                          />
                        </>
                      )}
                    </div>

                    <div className="sm:col-span-1 text-right pt-3">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingMemo({
                            ...editingMemo,
                            builtInKey: undefined,
                            tiers: editingMemo.tiers.filter((_, i) => i !== idx),
                          })
                        }
                        className="text-rose-500 hover:text-rose-700"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

            </div>

            {/* Footer Modal */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-5 py-3.5 border-t border-slate-200 shrink-0">
              <div className="text-[11px] text-slate-500">
                {reviewQueue.length > 0
                  ? `Còn ${reviewQueue.length} quy tắc trong hàng đợi sau quy tắc này.`
                  : 'Kiểm tra kỹ ngày áp dụng, hạn phát hành & các bậc thưởng trước khi kích hoạt.'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={closeEditorModal}
                  className="btn-outline text-xs"
                >
                  Hủy / Đóng
                </button>
                {reviewQueue.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleSkipCurrentInQueue}
                      className="btn-outline text-xs border-amber-300 text-amber-800 hover:bg-amber-50"
                    >
                      Bỏ qua tệp này
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAllInQueue}
                      className="btn-gold text-xs"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Lưu &amp; Kích hoạt tất cả ({reviewQueue.length + 1})
                    </button>
                  </>
                )}
                <button type="button" onClick={handleSaveEditing} className="btn-navy text-xs">
                  <Check className="w-4 h-4 text-[#FDE68A]" />
                  {reviewQueue.length > 0 ? 'Lưu & Kích hoạt (Tiếp theo)' : 'Lưu & Kích hoạt'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Danh sách 13 chương trình nạp sẵn + các Memo tùy chỉnh */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {memos.map((memo) => {
          const impact = getMemoImpact(memo.id);
          const periodBadge = getPeriodBadgeLabel(memo);
          const structureBadge = getStructureBadgeLabel(memo);

          return (
            <div
              key={memo.id}
              className={`card-bvnt p-4 flex flex-col justify-between gap-3 border-l-4 transition ${
                memo.enabled
                  ? 'border-l-[#0072CE] bg-white'
                  : 'border-l-slate-300 bg-slate-50/70 opacity-75'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-[#003B73] px-2 py-0.5 font-mono text-[10px] font-bold text-[#FDE68A]">
                        {memo.docNumber}
                      </span>
                      {periodBadge && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            memo.applicablePeriod === '2026-11'
                              ? 'bg-[#E6F2FC] text-[#003B73] border border-[#0072CE]/30'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {periodBadge}
                        </span>
                      )}
                      {structureBadge && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 border border-indigo-200/70">
                          {structureBadge}
                        </span>
                      )}
                      {memo.maxIssueDate && (
                        <span className="rounded bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          Hạn PH: {formatDateVN(memo.maxIssueDate)}
                        </span>
                      )}
                      {memo.roundToThousand && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Làm tròn 1.000đ
                        </span>
                      )}
                      {memo.appliesToBmDirectGroup && (
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                          Gồm BM nhóm trực tiếp
                        </span>
                      )}
                      {memo.sourceFileName && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Nguồn: {memo.sourceFileName}
                        </span>
                      )}
                    </div>
                    <h4 className="mt-1.5 text-sm font-extrabold text-[#003B73]">{memo.name}</h4>
                    <p className="text-[11px] text-slate-500">
                      Hiệu lực: {formatDateVN(memo.startDate)} – {formatDateVN(memo.endDate)} • Đối
                      tượng: <strong>{memo.targets.join(', ')}</strong>
                    </p>
                    {memo.apDungDonVi && (
                      <p className="text-[11px] text-[#0072CE] font-medium mt-0.5">
                        Đơn vị áp dụng: {memo.apDungDonVi}
                      </p>
                    )}
                  </div>

                  {/* Công tắc Bật / Tắt */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={memo.enabled}
                    onClick={() => handleToggleMemo(memo.id)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      memo.enabled ? 'bg-[#0072CE]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        memo.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{memo.description}</p>
              </div>

              <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  {memo.enabled ? (
                    <span className="text-slate-600">
                      Đang chi toàn Ban:{' '}
                      <strong className="font-mono text-[#003B73]">
                        {formatVND(impact.cash)}
                      </strong>{' '}
                      <span className="text-slate-400">({impact.recipients} lượt đạt)</span>
                    </span>
                  ) : (
                    <span className="text-slate-400 italic">Đang tắt cho tháng này</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDuplicateForNextMonth(memo)}
                    title="Nhân bản chương trình này sang tháng sau để chỉnh sửa"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="w-3 h-3" /> Nhân bản
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMemo(JSON.parse(JSON.stringify(memo)));
                      setIsNewDraft(false);
                      setExtractedPreviewText(null);
                      setDetectedSummary(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#0072CE] hover:bg-[#E6F2FC]"
                  >
                    <Edit3 className="w-3 h-3" /> Sửa
                  </button>
                  {!memo.builtInKey && (
                    <button
                      type="button"
                      onClick={() => handleDeleteMemo(memo.id)}
                      className="rounded-lg border border-rose-200 p-1 text-rose-600 hover:bg-rose-50"
                      title="Xóa Memo này"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
