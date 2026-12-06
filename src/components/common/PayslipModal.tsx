import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Gift, Loader2, Printer, X } from 'lucide-react';
import {
  BmCalculationResult,
  MemoAwardLine,
  PumCalculationResult,
  TvvCalculationResult,
  UmCalculationResult,
} from '../../types/bvnt';
import {
  downloadPayslipAsPng,
  PayslipData,
  PayslipLineItem,
  sanitizeFileNameSegment,
} from '../../utils/exportPng';
import { formatDateVN, formatMillion, formatPercent, formatVND } from '../../utils/format';

interface PayslipModalProps {
  data: PayslipData | null;
  onClose: () => void;
}

interface PdfSaveNotice {
  type: 'success' | 'info' | 'error';
  message: string;
}

function buildSuggestedPdfFileName(data: PayslipData): string {
  const safeName = sanitizeFileNameSegment(data.name) || 'Dai_Ly';
  const safeCode = data.agentCode.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const parts = ['Phieu_Thu_Nhap', safeName, safeCode].filter(Boolean);
  return `${parts.join('_')}.pdf`;
}

export const PayslipModal: React.FC<PayslipModalProps> = ({ data, onClose }) => {
  const [isSavingPdf, setIsSavingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<PdfSaveNotice | null>(null);

  useEffect(() => {
    setIsSavingPdf(false);
    setPdfNotice(null);
  }, [data]);

  if (!data) return null;

  const isElectronPdfAvailable = Boolean(
    typeof window !== 'undefined' &&
      window.bvntDesktop?.isElectron &&
      typeof window.bvntDesktop.savePdf === 'function'
  );

  const handlePrintOrSavePdf = async (): Promise<void> => {
    const desktopApi = typeof window !== 'undefined' ? window.bvntDesktop : undefined;

    if (desktopApi?.isElectron && typeof desktopApi.savePdf === 'function') {
      if (isSavingPdf) return;
      setIsSavingPdf(true);
      setPdfNotice(null);

      try {
        const suggestedFileName = buildSuggestedPdfFileName(data);
        const result = await desktopApi.savePdf(suggestedFileName);

        if (result.saved) {
          setPdfNotice({
            type: 'success',
            message: result.filePath
              ? `Đã lưu tệp PDF thành công: ${result.filePath}`
              : 'Đã lưu tệp PDF thành công.',
          });
        } else if (result.canceled) {
          setPdfNotice({
            type: 'info',
            message: 'Đã hủy thao tác lưu tệp PDF.',
          });
        } else {
          setPdfNotice({
            type: 'error',
            message: result.error
              ? `Không thể lưu tệp PDF: ${result.error}`
              : 'Không thể lưu tệp PDF. Vui lòng thử lại.',
          });
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Lỗi không xác định khi xuất PDF.';
        setPdfNotice({
          type: 'error',
          message: `Không thể lưu tệp PDF: ${message}`,
        });
      } finally {
        setIsSavingPdf(false);
      }
      return;
    }

    window.print();
  };

  return (
    <div className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-sm overflow-y-auto">
      <div className="print-modal-card relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
        {/* Thanh công cụ không in */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-slate-100 px-4 py-3 border-b border-slate-200">
          <span className="text-sm font-bold text-[#003B73]">
            Phiếu Dự Báo Thu Nhập — Sẵn sàng gửi Zalo / In PDF
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadPayslipAsPng(data)}
              className="btn-gold text-xs py-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Tải ảnh PNG (Gửi Zalo)
            </button>
            <button
              type="button"
              onClick={() => {
                void handlePrintOrSavePdf();
              }}
              disabled={isSavingPdf}
              className="btn-navy text-xs py-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSavingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              {isSavingPdf
                ? 'Đang lưu PDF...'
                : isElectronPdfAvailable
                  ? 'Lưu PDF'
                  : 'In / Lưu PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 transition"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Thông báo kết quả xuất PDF gốc trên ứng dụng Desktop (ẩn khi in) */}
        {pdfNotice && (
          <div
            role="status"
            className={`no-print flex items-center justify-between gap-2 px-4 py-2 text-xs font-medium border-b ${
              pdfNotice.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : pdfNotice.type === 'error'
                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {pdfNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : pdfNotice.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              ) : (
                <Printer className="w-4 h-4 shrink-0 text-slate-500" />
              )}
              <span className="break-all">{pdfNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setPdfNotice(null)}
              className="shrink-0 rounded p-0.5 hover:bg-black/5 transition"
              aria-label="Ẩn thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Nội dung Phiếu thu nhập có thể in */}
        <div id="printable-payslip" className="max-h-[80vh] overflow-y-auto bg-white">
          <div className="bg-gradient-to-r from-[#002850] via-[#003B73] to-[#005AA7] px-6 py-5 text-white border-b-4 border-[#D4AF37]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold tracking-widest text-[#FDE68A] uppercase">
                  Bảo Việt Nhân Thọ • BVNT Income Pro 2026
                </p>
                <h2 className="mt-1 text-xl font-extrabold tracking-tight">
                  PHIẾU DỰ BÁO THU NHẬP
                </h2>
              </div>
              <span className="rounded-full bg-[#D4AF37]/20 border border-[#D4AF37] px-3 py-1 text-xs font-bold text-[#FEF3C7]">
                {data.periodLabel}
              </span>
            </div>
            <div className="mt-3 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-base font-bold">
                  {data.name}{' '}
                  <span className="font-mono text-sm font-medium text-sky-200">
                    ({data.agentCode})
                  </span>
                </p>
                <p className="text-xs text-sky-100 mt-0.5">
                  {data.roleLabel} • {data.metaChips.join(' | ')}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {/* KPI nhanh */}
            <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-3 gap-3">
              {data.kpiCards.map((kpi, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                >
                  <div className="text-[11px] font-semibold text-slate-500">{kpi.label}</div>
                  <div className="mt-0.5 text-base font-extrabold text-[#003B73] font-mono">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Bảng chi tiết từng khoản */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="flex items-center justify-between bg-[#E6F2FC] px-4 py-2.5 text-xs font-bold text-[#003B73]">
                <span>CHI TIẾT CÁC KHOẢN THU NHẬP &amp; THƯỞNG</span>
                <span>SỐ TIỀN (VNĐ)</span>
              </div>
              <div className="divide-y divide-slate-100">
                {data.items.map((item, idx) => (
                  <div
                    key={idx}
                    className={`print-avoid-break flex items-center justify-between gap-3 px-4 py-2.5 ${
                      item.highlight ? 'bg-sky-50/50' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800">{item.label}</p>
                      {item.sublabel && (
                        <p className="text-xs text-slate-500 mt-0.5">{item.sublabel}</p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 font-mono text-sm font-bold num-cell ${
                        item.amount > 0 ? 'text-[#003B73]' : 'text-slate-400'
                      }`}
                    >
                      {formatVND(item.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Khối tổng kết Gross -> Cấn trừ -> Thực nhận Net */}
            <div className="print-avoid-break rounded-2xl bg-gradient-to-r from-[#002850] to-[#00498D] p-5 text-white space-y-2.5">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-200 font-medium">
                  Tổng thu nhập trước cấn trừ (Gross)
                </span>
                <span className="font-mono text-base font-bold">{formatVND(data.grossTotal)}</span>
              </div>
              <div className="flex items-start justify-between text-sm">
                <div>
                  <span className="text-rose-200 font-medium">{data.deductionLabel}</span>
                  {data.deductionNote && (
                    <p className="text-[11px] text-sky-200 mt-0.5">{data.deductionNote}</p>
                  )}
                </div>
                <span
                  className={`font-mono text-base font-bold ${
                    data.deductionAmount > 0 ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {data.deductionAmount > 0 ? `- ${formatVND(data.deductionAmount)}` : '0 đ'}
                </span>
              </div>
              <div className="pt-2.5 border-t border-[#D4AF37]/50 flex items-center justify-between">
                <span className="text-sm sm:text-base font-extrabold text-[#FDE68A]">
                  THU NHẬP THỰC NHẬN (NET)
                </span>
                <span className="font-mono text-xl sm:text-2xl font-extrabold text-[#FDE047]">
                  {formatVND(data.netIncome)}
                </span>
              </div>
            </div>

            {/* Quà tặng hiện vật */}
            {data.gifts.length > 0 && (
              <div className="print-avoid-break rounded-xl border border-[#D4AF37] bg-[#FBF5DF] p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-900 mb-1.5">
                  <Gift className="w-4 h-4 text-[#D4AF37]" />
                  QUÀ HIỆN VẬT &amp; CHUYẾN ĐI THI ĐUA
                </div>
                <ul className="space-y-1 text-xs font-medium text-amber-950 list-disc pl-5">
                  {data.gifts.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-[11px] text-slate-400 text-center">
              {data.footerNote ||
                'Phiếu dự báo tính tự động theo Chính sách Đại lý BVNT 2026 & các chương trình Tuyển ngang hiệu lực đến 31/12/2026.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// BUILDER CHUẨN HÓA DỮ LIỆU PHIẾU THU NHẬP CHO TỪNG CẤP BẬC
// ============================================================================

/**
 * Tách bạch từng chương trình thưởng Memo đạt tiền mặt thành từng dòng riêng biệt
 * trên Phiếu thu nhập (hiển thị Web, bản in PDF và ảnh PNG gửi Zalo).
 */
function buildMemoPayslipLines(awards: MemoAwardLine[], startIndex: number): PayslipLineItem[] {
  const cashAwards = awards.filter((m) => m.cashAmount > 0);
  if (cashAwards.length > 0) {
    return cashAwards.map((m, idx) => ({
      label: `${startIndex}.${idx + 1}. Memo ${m.docNumber}: ${m.memoName}`,
      sublabel: m.detail,
      amount: m.cashAmount,
      highlight: true,
    }));
  }

  const giftDocs = awards.map((m) => m.docNumber).filter(Boolean);
  return [
    {
      label: `${startIndex}. Thưởng thêm ngắn hạn (Memo)`,
      sublabel:
        giftDocs.length > 0
          ? `${giftDocs.join(', ')} (Quà hiện vật)`
          : 'Không phát sinh thưởng tiền mặt Memo kỳ này',
      amount: 0,
    },
  ];
}

export function buildTvvPayslip(
  r: TvvCalculationResult,
  periodLabel: string,
  includeQuarterly: boolean,
  includeAnnual: boolean
): PayslipData {
  const items: PayslipLineItem[] = [
    {
      label: '1. Hoa hồng khai thác (FYC)',
      sublabel: `${r.contractCount} HĐ • Tổng FYP: ${formatMillion(r.totalFYP)}`,
      amount: r.fyc,
      highlight: true,
    },
    {
      label: '2. Thưởng Tháng TVV mới (CV 3996)',
      sublabel: r.isNewAgent ? `Tháng thâm niên ${r.tenureMonth} • ${r.tvv.completedAS1 ? 'Đã xong AS1.i.1' : 'Chưa xong AS1.i.1'}` : 'TVV > 12 tháng',
      amount: r.newAgentMonthlyBonus,
    },
    {
      label: '3. Thưởng Chặng TVV mới (CV 3996)',
      sublabel: r.isNewAgent ? `Chặng ${r.stageIndex} • Lũy kế IP chặng: ${formatMillion(r.stageTotalIP)}` : 'Không áp dụng',
      amount: r.newAgentStageBonus,
    },
    {
      label: '4. Thưởng Năng suất tháng TVV',
      sublabel: r.tvv.activePrevMonth ? `Tỷ lệ ${formatPercent(r.monthlyProductivityRate, 0)} × FYC tháng` : 'Chưa hoạt động tháng liền trước',
      amount: r.monthlyProductivityBonus,
    },
    ...buildMemoPayslipLines(r.memoAwards, 5),
  ];
  if (includeQuarterly) {
    items.push({
      label: '6. Dự báo Thưởng Quý TVV',
      sublabel: `Tỷ lệ ${formatPercent(r.quarterRate, 0)} • TLTP adj ${formatPercent(r.quarterTltpAdj)}`,
      amount: r.quarterlyBonus,
    });
  }
  if (includeAnnual) {
    items.push({
      label: '7. Dự báo Thưởng Tháng 13',
      sublabel: `${r.tvv.quartersAchievedInYear} quý đạt trong năm 2026`,
      amount: r.thirteenthMonthBonus,
    });
  }

  return {
    roleLabel: r.isNewAgent ? `Tư vấn viên mới (Tháng ${r.tenureMonth})` : `Tư vấn viên (Tháng ${r.tenureMonth})`,
    name: r.tvv.name,
    agentCode: r.tvv.agentCode,
    periodLabel,
    metaChips: [
      `Ngày cấp mã: ${formatDateVN(r.tvv.startDate)}`,
      r.isStandardActive ? 'Đạt chuẩn HĐC' : r.isActive ? 'Hoạt động' : 'Chưa đạt chuẩn',
    ],
    kpiCards: [
      { label: 'Số hợp đồng', value: `${r.contractCount} HĐ` },
      { label: 'Tổng IP tháng', value: formatMillion(r.totalIP) },
      { label: 'Hoa hồng FYC', value: formatMillion(r.fyc) },
    ],
    items,
    grossTotal: r.grossTotal,
    deductionLabel: r.isDepositCompleted
      ? 'Ký quỹ TVV (Đã đủ ký quỹ)'
      : 'Cấn trừ Tiền ký quỹ kỳ này',
    deductionAmount: r.depositDeductedThisPeriod,
    deductionNote: r.isDepositCompleted
      ? `Đã hoàn thành đủ ${formatVND(r.depositCap)} ở các kỳ trước (trừ 0 đ)`
      : `Đã trừ trước đó ${formatVND(r.tvv.depositPaidPreviously)} / mục tiêu ${formatVND(r.depositCap)}`,
    netIncome: r.netIncome,
    gifts: r.memoGifts,
  };
}

export function buildPumPayslip(r: PumCalculationResult, periodLabel: string): PayslipData {
  const items: PayslipLineItem[] = [
    { label: '1. Thu nhập bán hàng cá nhân', amount: r.personalIncome },
    {
      label: '2. Thưởng Đồng hành (CV 3998)',
      sublabel: `${r.recruitedNewHdcCount} TVVm HĐC → ${formatPercent(r.companionRate, 0)} × Tổng Thưởng TVVm`,
      amount: r.companionBonus,
      highlight: true,
    },
    {
      label: '3. Thưởng Vượt trội (CV 3998)',
      sublabel: `FYP TVVm: ${formatMillion(r.recruitedNewFYP)}`,
      amount: r.excellenceBonus,
    },
    {
      label: '4. Thù lao An tâm gắn bó (CV 3481)',
      sublabel:
        r.pum.managerType === 'lateral'
          ? `(i) ${formatVND(r.lateralBonusI)} + (ii) ${formatVND(r.lateralBonusII)} + Bắt kịp ${formatVND(r.lateralCatchUpBonus)}`
          : 'Chỉ áp dụng PUM Tuyển ngang',
      amount: r.lateralTotalBonus,
    },
    ...buildMemoPayslipLines(r.memoAwards, 5),
  ];

  return {
    roleLabel: `Tiền Trưởng nhóm (PUM / TTN) — ${
      r.pum.managerType === 'lateral' ? 'Tuyển ngang CV 3481' : 'Nội bộ CV 3998'
    }`,
    name: r.pum.name,
    agentCode: r.pum.agentCode,
    periodLabel,
    metaChips: [
      `Tháng chức vụ: T${r.roleMonth}`,
      `${r.teamTvvs.length} TVV quản lý`,
      `${r.recruitedNewHdcCount} TVVm HĐC`,
    ],
    kpiCards: [
      { label: 'FYP nhóm PUM', value: formatMillion(r.teamTotalFYP) },
      { label: 'TVVm HĐC tuyển', value: `${r.recruitedNewHdcCount} người` },
      { label: 'Tổng HĐ nhóm', value: `${r.teamContractCount} HĐ` },
    ],
    items,
    grossTotal: r.grossTotal,
    deductionLabel: 'Khấu trừ Thuế TNCN Cấp Quản lý (10%)',
    deductionAmount: r.pitTax,
    deductionNote: '10% × Tổng thu nhập trước thuế (Gross)',
    netIncome: r.netIncome,
    gifts: r.memoGifts,
  };
}

export function buildUmPayslip(
  r: UmCalculationResult,
  periodLabel: string,
  includeQuarterly: boolean,
  includeAnnual: boolean
): PayslipData {
  const items: PayslipLineItem[] = [
    ...(r.personalIncome > 0
      ? [
          {
            label: '0. Hoa hồng bán hàng cá nhân (UM)',
            sublabel: `${(r.um.personalContracts || []).length} HĐ cá nhân`,
            amount: r.personalIncome,
          },
        ]
      : []),
    {
      label: '1. Thưởng Tuyển luyện (CV 3998 Mục II.1)',
      sublabel: `${r.directRecruitedNewHdcCount} TVVm HĐC trực tiếp tuyển (${formatPercent(r.recruitmentTrainingRate, 0)})`,
      amount: r.recruitmentTrainingBonus,
    },
    {
      label: '2. Thưởng Phát triển kinh doanh — TN (Mục II.2)',
      sublabel: `${formatPercent(r.ptkdRate, 0)} × FYC điều chỉnh ${formatMillion(r.groupFycAdjusted)}`,
      amount: r.ptkdBonus,
      highlight: true,
    },
    {
      label: '3. Vinh danh TN mới & Quản lý mới — TN',
      sublabel: r.um.managerType === 'lateral' ? '0 đ đối với UM Tuyển ngang' : `Vinh danh: ${formatVND(r.newUmHonorBonus)} + QLM: ${formatVND(r.newUmManagerBonus)}`,
      amount: r.newUmHonorBonus + r.newUmManagerBonus,
    },
    {
      label: '4. Thưởng Phát triển hệ thống — TN (Mục II.7)',
      sublabel: `${r.um.spunOffUms.length} nhóm mới tách`,
      amount: r.systemDevBonus,
    },
    {
      label: '5. Thù lao An tâm gắn bó — UM Tuyển ngang (CV 3482)',
      sublabel:
        r.um.managerType === 'lateral'
          ? `T${r.roleMonth}: (i) ${formatVND(r.lateralBonusI)} + (ii) ${formatVND(r.lateralBonusII)} + Bắt kịp ${formatVND(r.lateralCatchUpBonus)}`
          : 'Không áp dụng UM Nội bộ',
      amount: r.lateralTotalBonus,
    },
    ...buildMemoPayslipLines(r.memoAwards, 6),
  ];
  if (includeQuarterly) {
    items.push({
      label: '7. Dự báo Thưởng Quý — TN (Mục II.3)',
      sublabel: `Tỷ lệ ${formatPercent(r.quarterStandardRate, 0)} × TLTP adj ${formatPercent(r.quarterTltpAdj)}`,
      amount: r.quarterlyBonus,
    });
  }
  if (includeAnnual) {
    items.push({
      label: '8. Dự báo Thưởng Năm — TN (Mục II.4)',
      sublabel: `${r.um.quartersAchievedInYear} quý đạt`,
      amount: r.annualBonus,
    });
  }

  return {
    roleLabel: `Trưởng nhóm (UM / TN) — ${
      r.um.managerType === 'lateral' ? 'Tuyển ngang CV 3482' : 'Nội bộ CV 3998'
    }`,
    name: r.um.name,
    agentCode: r.um.agentCode,
    periodLabel,
    metaChips: [
      `Tháng chức vụ: T${r.roleMonth}`,
      `${r.memberRows.length} TVV nhóm`,
      `${r.groupStandardActiveCount} HĐC`,
    ],
    kpiCards: [
      { label: 'FYP nhóm UM', value: formatMillion(r.groupTotalFYP) },
      { label: 'FYC điều chỉnh', value: formatMillion(r.groupFycAdjusted) },
      { label: 'TVV HĐC nhóm', value: `${r.groupStandardActiveCount} người` },
    ],
    items,
    grossTotal: r.grossTotal,
    deductionLabel: 'Khấu trừ Thuế TNCN Cấp Quản lý (10%)',
    deductionAmount: r.pitTax,
    deductionNote: '10% × Tổng thu nhập trước thuế (Gross)',
    netIncome: r.netIncome,
    gifts: r.memoGifts,
  };
}

export function buildBmPayslip(
  r: BmCalculationResult,
  periodLabel: string,
  includeQuarterly: boolean,
  includeAnnual: boolean
): PayslipData {
  const items: PayslipLineItem[] = [
    {
      label: '1. Thù lao Quản lý Nhóm trực tiếp của BM',
      sublabel: `${r.directGroupResult.memberRows.length} TVV trực tiếp`,
      amount: r.directGroupRoleIncome,
    },
    {
      label: '2. Thưởng Phát triển kinh doanh — TB (CV 3999)',
      sublabel: `${r.qualifiedIndirectGroupsCount} nhóm >=2 HĐC → ${formatPercent(r.ptkdBmRate, 0)} × ${formatMillion(r.ptkdIndirectSum)}`,
      amount: r.ptkdBmBonus,
      highlight: true,
    },
    {
      label: '3. Thưởng Quản lý mới — TB (Tháng + Bứt phá)',
      sublabel: r.bm.managerType === 'lateral' ? '0 đ đối với BM Tuyển ngang' : `Tháng ${formatVND(r.newBmMonthlyBonus)} + Chặng ${formatVND(r.newBmBreakthroughBonus)}`,
      amount: r.newBmMonthlyBonus + r.newBmBreakthroughBonus,
    },
    {
      label: '4. Thưởng Phát triển hệ thống — TB',
      sublabel: `${r.bm.spunOffBms.length} ban mới tách`,
      amount: r.systemDevBmBonus,
    },
    {
      label: '5. Thù lao An tâm gắn bó — BM Tuyển ngang (CV 3480)',
      sublabel:
        r.bm.managerType === 'lateral'
          ? `T${r.roleMonth}: (i) ${formatVND(r.lateralBonusI)} + (ii) ${formatVND(r.lateralBonusII)} + (C) ${formatVND(r.lateralBonusC)}${
              r.lateralCatchUpBonus > 0 ? ` + Bắt kịp ${formatVND(r.lateralCatchUpBonus)}` : ''
            }${r.roleMonth >= 16 ? ` × PR15 (${formatPercent(r.lateralPr15Multiplier, 0)})` : ''}`
          : 'Không áp dụng BM Nội bộ',
      amount: r.lateralFinalA,
      highlight: r.bm.managerType === 'lateral',
    },
    ...buildMemoPayslipLines(r.memoAwards, 6),
  ];
  if (includeQuarterly) {
    items.push({
      label: '7. Dự báo Thưởng Quý — TB (CV 3999 Mục II.2)',
      sublabel: `FYP Ban quý ${formatMillion(r.divisionQuarterFYP)} • PR15 ${r.bm.pr15Division}%`,
      amount: r.quarterlyBmBonus,
    });
  }
  if (includeAnnual) {
    items.push({
      label: '8. Dự báo Thưởng Năm — TB (CV 3999 Mục II.3)',
      sublabel: `FYP Ban năm ${formatMillion(Math.max(r.bm.annualDivisionFYP || 0, r.divisionQuarterFYP))}`,
      amount: r.annualBmBonus,
    });
  }

  return {
    roleLabel: `Trưởng ban (BM / TB) — ${
      r.bm.managerType === 'lateral' ? 'Tuyển ngang CV 3480' : 'Nội bộ CV 3999'
    }`,
    name: r.bm.name,
    agentCode: r.bm.agentCode,
    periodLabel,
    metaChips: [
      `Tháng chức vụ: T${r.roleMonth}`,
      `${r.indirectUmResults.length} nhóm UM gián tiếp`,
      `${r.divisionStandardActiveCount} HĐC toàn Ban`,
    ],
    kpiCards: [
      { label: 'Tổng FYP toàn Ban', value: formatMillion(r.divisionTotalFYP) },
      { label: 'TVV HĐC toàn Ban', value: `${r.divisionStandardActiveCount} người` },
      { label: 'Nhóm >=2 HĐC', value: `${r.qualifiedIndirectGroupsCount} / ${r.indirectUmResults.length}` },
    ],
    items,
    grossTotal: r.grossTotal,
    deductionLabel: 'Khấu trừ Thuế TNCN Cấp Quản lý (10%)',
    deductionAmount: r.pitTax,
    deductionNote: '10% × Tổng thu nhập trước thuế (Gross)',
    netIncome: r.netIncome,
    gifts: r.memoGifts,
  };
}
