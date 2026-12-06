import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileInput,
  History,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AgentTVV,
  Contract,
  MemoProgram,
  SystemState,
} from '../../types/bvnt';
import { applyMemoPresetForMonth } from '../../data/preloadedMemos';
import { computeTvvHistorySummaries } from '../../utils/bvntReportParser';
import {
  formatMillion,
  formatShortVND,
  formatVND,
  getPeriodKey,
} from '../../utils/format';
import {
  calcDefaultPremiumSplit,
  evaluateSystem,
} from '../../utils/policyEngine';

interface QuickForecastRowInput {
  contractCount: number;
  afypSpec: string; // VD: "20" hoặc "20, 25" (đơn vị theo settings.inputUnitMode)
  submitDate: string;
}

interface HistoryAndForecastSectionProps {
  state: SystemState;
  onOpenImportReport: () => void;
  onTransitionNextMonth: () => void;
  onClearImportedHistory: (targetPeriod?: string) => void;
  onApplyQuickForecast: (nextState: SystemState) => void;
}

function parseAfypSpecList(
  spec: string,
  count: number,
  unitMode: 'million' | 'vnd'
): number[] {
  const safeCount = Math.max(0, Math.min(20, Math.round(count || 0)));
  if (safeCount === 0) return [];
  const rawTokens = String(spec || '')
    .split(/[,;/]+/)
    .map((s) => Number(s.replace(/[^\d.]/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (rawTokens.length === 0) return [];
  const multiplier = unitMode === 'million' ? 1_000_000 : 1;
  const result: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    const val = rawTokens[i] ?? rawTokens[rawTokens.length - 1];
    result.push(Math.round(val * multiplier));
  }
  return result;
}

export const HistoryAndForecastSection: React.FC<HistoryAndForecastSectionProps> = ({
  state,
  onOpenImportReport,
  onTransitionNextMonth,
  onClearImportedHistory,
  onApplyQuickForecast,
}) => {
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);
  const nextEvalMonth = state.settings.evalMonth === 12 ? 1 : state.settings.evalMonth + 1;
  const nextEvalYear =
    state.settings.evalMonth === 12 ? state.settings.evalYear + 1 : state.settings.evalYear;
  const nextPeriodLabel = `T${String(nextEvalMonth).padStart(2, '0')}/${nextEvalYear}`;

  const bc02Records = useMemo(() => state.bc02Records || [], [state.bc02Records]);
  const bk07Records = useMemo(() => state.bk07Records || [], [state.bk07Records]);
  const hasImportedHistory = bc02Records.length > 0 || bk07Records.length > 0;

  const importedPeriods = useMemo(() => {
    const s = new Set<string>();
    for (const r of bc02Records) s.add(getPeriodKey(r.evalYear, r.evalMonth));
    for (const r of bk07Records) if (r.dataMonth) s.add(r.dataMonth);
    return Array.from(s).sort();
  }, [bc02Records, bk07Records]);

  const selectablePeriods = useMemo(() => {
    const base = new Set<string>([
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      currentPeriod,
      ...importedPeriods,
    ]);
    return Array.from(base).sort();
  }, [currentPeriod, importedPeriods]);

  const [selectedPeriod, setSelectedPeriod] = useState<string>(currentPeriod);
  const [forceForecastMode, setForceForecastMode] = useState<boolean>(false);
  const [showRejectedRecords, setShowRejectedRecords] = useState<boolean>(false);

  // State cho chế độ Nhập kế hoạch dự báo nhanh
  const [forecastInputs, setForecastInputs] = useState<Record<string, QuickForecastRowInput>>({});
  const [enabledMemoOverrides, setEnabledMemoOverrides] = useState<Record<string, boolean>>({});

  const [selYearStr, selMonthStr] = selectedPeriod.split('-');
  const selYear = Number(selYearStr) || state.settings.evalYear;
  const selMonth = Number(selMonthStr) || state.settings.evalMonth;

  const hasDataInSelectedPeriod = useMemo(() => {
    const hasBc = bc02Records.some(
      (r) => getPeriodKey(r.evalYear, r.evalMonth) === selectedPeriod
    );
    const hasBk = bk07Records.some((r) => r.dataMonth === selectedPeriod);
    return hasBc || hasBk;
  }, [bc02Records, bk07Records, selectedPeriod]);

  const isForecastMode = !hasDataInSelectedPeriod || forceForecastMode;

  const historySummaries = useMemo(() => computeTvvHistorySummaries(state), [state]);
  const rejectedInPeriod = useMemo(
    () =>
      bc02Records.filter(
        (r) => !r.isEffective && getPeriodKey(r.evalYear, r.evalMonth) === selectedPeriod
      ),
    [bc02Records, selectedPeriod]
  );

  // Tính danh sách Memo khả dụng cho tháng đang chọn
  const periodMemos: MemoProgram[] = useMemo(() => {
    const preset = applyMemoPresetForMonth(state.memos, selYear, selMonth);
    return preset.map((m) => ({
      ...m,
      enabled:
        enabledMemoOverrides[m.id] !== undefined ? enabledMemoOverrides[m.id] : m.enabled,
    }));
  }, [state.memos, selYear, selMonth, enabledMemoOverrides]);

  // Xây dựng state dự báo tạm thời cho tháng đang chọn (kế thừa lịch sử các tháng trước)
  const forecastPreview = useMemo(() => {
    if (!isForecastMode) return null;
    const defaultDate = `${selectedPeriod}-10`;

    const nextTvvs: AgentTVV[] = state.tvvs.map((tvv) => {
      const code = tvv.agentCode.trim().toUpperCase();
      const hist = historySummaries[code];

      // Kế thừa lịch sử các tháng trước < selectedPeriod
      const priorPeriods = Object.keys(hist?.monthlyBc02 || {})
        .filter((p) => p < selectedPeriod)
        .sort();
      const prevMonthKey = priorPeriods[priorPeriods.length - 1];
      const priorPrevIp = prevMonthKey ? hist?.monthlyBc02[prevMonthKey]?.ip ?? 0 : tvv.prevMonthIP;
      const priorActive = prevMonthKey ? priorPrevIp >= 3_000_000 : tvv.activePrevMonth;
      const priorDeposit = Math.min(
        tvv.depositTarget || 2_000_000,
        Math.max(tvv.depositPaidPreviously || 0, hist?.totalDepositPaidBK07 || 0)
      );

      // Lũy kế Quý trước trong cùng quý
      const qStartMonth = Math.floor((selMonth - 1) / 3) * 3 + 1;
      const qPriorIp = priorPeriods
        .filter((p) => {
          const [py, pm] = p.split('-').map(Number);
          return py === selYear && pm >= qStartMonth && pm < selMonth;
        })
        .reduce((s, p) => s + (hist?.monthlyBc02[p]?.ip ?? 0), 0);

      const input = forecastInputs[tvv.id];
      const count = input?.contractCount ?? tvv.contracts.length;
      const afypList = input
        ? parseAfypSpecList(input.afypSpec, count, state.settings.inputUnitMode)
        : tvv.contracts.map((c) => c.afyp || c.ip || 0).filter((v) => v > 0);
      const submitDate = input?.submitDate || defaultDate;

      const plannedContracts: Contract[] = input
        ? afypList.map((afypVal, idx) => {
            const split = calcDefaultPremiumSplit(afypVal);
            return {
              id: `fc_${tvv.id}_${selectedPeriod}_${idx + 1}`,
              policyNumber: `KH-${selMonthStr}-${idx + 1}`,
              customerName: `KH Dự kiến ${idx + 1}`,
              insuredName: `KH Dự kiến ${idx + 1}`,
              mainPremium: split.mainPremium,
              riderPremium: split.riderPremium,
              mainRate: split.mainRate,
              riderRate: split.riderRate,
              ip: afypVal,
              fyp: afypVal,
              afyp: afypVal,
              totalPremium: afypVal,
              commissionRate: split.avgRate,
              submitDate,
              issueDate: submitDate,
              planStatus: 'planned',
            };
          })
        : tvv.contracts;

      return {
        ...tvv,
        prevMonthIP: priorPrevIp,
        activePrevMonth: priorActive,
        depositPaidPreviously: priorDeposit,
        quarterPriorFYP: qPriorIp > 0 ? qPriorIp : tvv.quarterPriorFYP,
        contracts: plannedContracts,
      };
    });

    const nextState: SystemState = {
      ...state,
      settings: {
        ...state.settings,
        evalYear: selYear,
        evalMonth: selMonth,
      },
      tvvs: nextTvvs,
      memos: periodMemos,
    };
    return {
      state: nextState,
      evalResult: evaluateSystem(nextState),
    };
  }, [
    isForecastMode,
    selectedPeriod,
    state,
    historySummaries,
    selYear,
    selMonth,
    selMonthStr,
    forecastInputs,
    periodMemos,
  ]);

  const currentEvalResult = useMemo(() => evaluateSystem(state), [state]);

  const updateForecastRow = (tvv: AgentTVV, patch: Partial<QuickForecastRowInput>) => {
    const defaultDate = `${selectedPeriod}-10`;
    const defaultAfyp =
      tvv.contracts.length > 0
        ? state.settings.inputUnitMode === 'million'
          ? String(Math.round((tvv.contracts[0].afyp || tvv.contracts[0].ip || 20_000_000) / 1_000_000))
          : String(tvv.contracts[0].afyp || tvv.contracts[0].ip || 20_000_000)
        : state.settings.inputUnitMode === 'million'
          ? '20'
          : '20000000';

    setForecastInputs((prev) => {
      const cur: QuickForecastRowInput = prev[tvv.id] ?? {
        contractCount: tvv.contracts.length,
        afypSpec: defaultAfyp,
        submitDate: defaultDate,
      };
      return {
        ...prev,
        [tvv.id]: { ...cur, ...patch },
      };
    });
  };

  return (
    <div className="card-bvnt p-4 sm:p-5 space-y-4 border border-[#0072CE]/20">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E6F2FC] text-[#003B73]">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#003B73]">
              Lịch sử thực tế &amp; Kế hoạch Dự báo theo Tháng (BC02 &amp; BK07)
            </h3>
            <p className="text-xs text-slate-500">
              Chọn tháng để xem chi tiết doanh số thực đạt hoặc nhập nhanh kế hoạch dự báo (SP chính 10tr × 30% + SP bổ trợ × 20%)
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenImportReport}
            className="btn-outline text-xs py-1.5"
          >
            <FileInput className="w-3.5 h-3.5 text-[#0072CE]" />
            {hasImportedHistory ? 'Nạp thêm BC02 / BK07' : 'Nhập BC02 / BK07'}
          </button>
          <button
            type="button"
            onClick={onTransitionNextMonth}
            className="btn-navy text-xs py-1.5"
          >
            <Calendar className="w-3.5 h-3.5 text-[#FDE68A]" />
            Chuyển sang Dự báo tháng tiếp theo ({nextPeriodLabel})
          </button>
        </div>
      </div>

      {/* Thanh chọn Tháng xem Lịch sử / Dự báo nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-[#003B73] mr-1">Chọn Tháng:</span>
          {selectablePeriods.map((p) => {
            const [py, pm] = p.split('-');
            const active = selectedPeriod === p;
            const hasReal = importedPeriods.includes(p);
            return (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setSelectedPeriod(p);
                  setForceForecastMode(false);
                }}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  active
                    ? 'bg-[#003B73] text-[#FDE68A] shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0072CE]'
                }`}
              >
                <span>
                  Tháng {pm}/{py}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[9px] ${
                    hasReal
                      ? active
                        ? 'bg-emerald-500 text-white'
                        : 'bg-emerald-100 text-emerald-800'
                      : active
                        ? 'bg-amber-400 text-[#002850]'
                        : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {hasReal ? 'Thực tế' : 'Dự báo'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {hasDataInSelectedPeriod && (
            <button
              type="button"
              onClick={() => setForceForecastMode((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                forceForecastMode
                  ? 'border-[#003B73] bg-[#003B73] text-[#FDE68A]'
                  : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              {forceForecastMode
                ? 'Đang mở Nhập dự báo nhanh'
                : 'Nhập kế hoạch dự báo nhanh ngay tại bảng'}
            </button>
          )}
        </div>
      </div>

      {/* CHẾ ĐỘ 1: XEM SỐ LIỆU THỰC TẾ CỦA THÁNG ĐÃ CHỌN */}
      {!isForecastMode && (
        <div className="space-y-4">
          {importedPeriods.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[#003B73]">Các kỳ đã đồng bộ:</span>
                {importedPeriods.map((p) => (
                  <span
                    key={p}
                    className="inline-flex items-center gap-1 rounded-full bg-[#E6F2FC] border border-[#0072CE]/30 pl-2.5 pr-1 py-0.5 font-mono text-[11px] font-bold text-[#003B73]"
                  >
                    {p}
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Xóa toàn bộ dữ liệu BC02 & BK07 của kỳ ${p}? (Các TVV, Memo và hợp đồng nhập tay vẫn được giữ nguyên)`
                          )
                        ) {
                          onClearImportedHistory(p);
                        }
                      }}
                      title={`Xóa lịch sử kỳ ${p}`}
                      aria-label={`Xóa lịch sử kỳ ${p}`}
                      className="rounded-full p-0.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700 transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Xóa toàn bộ lịch sử BC02 & BK07 đã nạp? (Giữ nguyên nhân sự, cấu hình Memo và các hợp đồng nhập tay)'
                    )
                  ) {
                    onClearImportedHistory();
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 transition"
              >
                <Trash2 className="w-3 h-3" />
                Xóa toàn bộ lịch sử BC02/BK07
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 text-left">TVV &amp; Mã đại lý</th>
                  <th className="px-3 py-2 text-right">HĐ hiệu lực ({selectedPeriod})</th>
                  <th className="px-3 py-2 text-right">Doanh số IP ({selectedPeriod})</th>
                  <th className="px-3 py-2 text-right">Thực nhận BK07 ({selectedPeriod})</th>
                  <th className="px-3 py-2 text-left">Tiến độ Ký quỹ (REC-013 / 2tr)</th>
                  <th className="px-3 py-2 text-right">Đối soát kỳ đang xét</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.tvvs.map((tvv) => {
                  const normCode = tvv.agentCode.trim().toUpperCase();
                  const s = historySummaries[normCode];
                  const bcStats = s?.monthlyBc02[selectedPeriod];
                  const bkStats = s?.monthlyBk07[selectedPeriod];
                  const depositPaid = s?.totalDepositPaidBK07 ?? tvv.depositPaidPreviously ?? 0;
                  const pctDeposit = Math.min(100, Math.round((depositPaid / 2_000_000) * 100));
                  const tvvRes = currentEvalResult.tvvMap[tvv.id];
                  const bkPay = bkStats?.pay100 ?? 0;
                  const diffNet = tvvRes && bkPay > 0 ? bkPay - tvvRes.netIncome : null;

                  return (
                    <tr key={tvv.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <div className="font-bold text-[#003B73]">{tvv.name}</div>
                        <div className="font-mono text-[10px] text-slate-500">{tvv.agentCode}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {bcStats ? (
                          <span>
                            <strong>{bcStats.effectiveCount}</strong> HĐ
                            {bcStats.rejectedCount > 0 && (
                              <span className="text-rose-600 ml-1">(+{bcStats.rejectedCount} hủy)</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">0 HĐ</span>
                        )}
                      </td>
                      <td className="px-3 py-2 num-cell font-mono font-bold text-[#003B73]">
                        {bcStats && bcStats.ip > 0 ? formatMillion(bcStats.ip) : '—'}
                      </td>
                      <td className="px-3 py-2 num-cell font-mono font-bold text-[#003B73]">
                        {bkPay > 0 ? formatVND(bkPay, false) : '—'}
                      </td>
                      <td className="px-3 py-2 min-w-[160px]">
                        <div className="flex items-center justify-between gap-2 text-[10px] mb-1">
                          <span className="font-mono font-semibold text-slate-700">
                            {formatVND(Math.min(2_000_000, depositPaid), false)} / 2.000.000
                          </span>
                          <span className="font-mono font-bold text-slate-600">{pctDeposit}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              depositPaid >= 2_000_000 ? 'bg-emerald-500' : 'bg-[#0072CE]'
                            }`}
                            style={{ width: `${pctDeposit}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2 num-cell font-mono">
                        {diffNet !== null ? (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              diffNet === 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-sky-100 text-sky-800'
                            }`}
                          >
                            {diffNet === 0
                              ? 'Khớp'
                              : `${diffNet > 0 ? '+' : ''}${formatShortVND(diffNet)}`}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[10px]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rejectedInPeriod.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowRejectedRecords((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-bold text-rose-800 hover:bg-rose-50/60 transition"
              >
                <span>
                  Hồ sơ hủy / từ chối trong {selectedPeriod} ({rejectedInPeriod.length} hồ sơ — KHÔNG tính doanh số)
                </span>
                {showRejectedRecords ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {showRejectedRecords && (
                <div className="overflow-x-auto border-t border-slate-200 bg-white">
                  <table className="w-full text-[11px]">
                    <thead className="bg-rose-50 text-rose-900 border-b border-rose-200">
                      <tr>
                        <th className="px-2.5 py-1.5 text-left">Số GYC</th>
                        <th className="px-2.5 py-1.5 text-left">Đại lý</th>
                        <th className="px-2.5 py-1.5 text-left">Khách hàng</th>
                        <th className="px-2.5 py-1.5 text-left">Tình trạng</th>
                        <th className="px-2.5 py-1.5 text-right">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rejectedInPeriod.map((rc) => (
                        <tr key={rc.gycNumber}>
                          <td className="px-2.5 py-1.5 font-mono">{rc.gycNumber}</td>
                          <td className="px-2.5 py-1.5 font-semibold">{rc.agentName}</td>
                          <td className="px-2.5 py-1.5">{rc.policyHolder}</td>
                          <td className="px-2.5 py-1.5 text-rose-700 font-semibold">{rc.status}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono">{formatMillion(rc.ip)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* CHẾ ĐỘ 2: NHẬP KẾ HOẠCH DỰ BÁO NHANH NGAY TẠI BẢNG CHO THÁNG CHƯA CÓ SỐ LIỆU THỰC TẾ */}
      {isForecastMode && forecastPreview && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-[#FBF5DF] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
                <Sparkles className="w-4 h-4 text-amber-600" />
                CHẾ ĐỘ NHẬP KẾ HOẠCH DỰ BÁO NHANH — THÁNG {selMonthStr}/{selYear}
              </div>
              <button
                type="button"
                onClick={() => onApplyQuickForecast(forecastPreview.state)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#003B73] hover:bg-[#002850] px-3 py-1.5 text-xs font-bold text-[#FDE68A] shadow-sm transition"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Áp dụng Kế hoạch Dự báo Tháng {selMonthStr}/{selYear} vào hệ thống
              </button>
            </div>
            <p className="text-[11px] text-amber-900">
              Hệ thống tự động kế thừa trạng thái hoạt động tháng trước, lũy kế Chặng/Quý và Ký quỹ đã trích (REC-013 BK07). Nhập số HĐ &amp; giá trị AFYP (nhập nhiều HĐ cách nhau dấu phẩy, vd <code>20, 25</code>), công thức tự tách SP chính 10tr (30%) + SP bổ trợ (20%).
            </p>

            {/* Ô tích chọn các Memo thưởng thêm áp dụng tại tháng đó */}
            <div className="pt-2 border-t border-amber-200/80">
              <div className="text-[11px] font-bold text-amber-950 mb-1.5">
                Tích chọn các chương trình Memo áp dụng trong Tháng {selMonthStr}/{selYear}:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {periodMemos.map((m) => (
                  <label
                    key={m.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] cursor-pointer transition ${
                      m.enabled
                        ? 'border-[#0072CE] bg-white font-bold text-[#003B73]'
                        : 'border-slate-200 bg-slate-100/80 text-slate-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={m.enabled}
                      onChange={(e) =>
                        setEnabledMemoOverrides((prev) => ({
                          ...prev,
                          [m.id]: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-[#0072CE]"
                    />
                    <span>{m.docNumber || m.name}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Bảng nhập kế hoạch dự báo nhanh từng đại lý */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-2.5 py-2 text-left">TVV / Lịch sử kế thừa</th>
                  <th className="px-2 py-2 text-center w-20">Số HĐ</th>
                  <th className="px-2.5 py-2 text-left min-w-[140px]">
                    AFYP mỗi HĐ ({state.settings.inputUnitMode === 'million' ? 'trđ' : 'VNĐ'})
                  </th>
                  <th className="px-2 py-2 text-left">Ngày nộp dự kiến</th>
                  <th className="px-2.5 py-2 text-right">Tổng IP</th>
                  <th className="px-2.5 py-2 text-right">Tổng FYC</th>
                  <th className="px-2.5 py-2 text-right">Thưởng CS + Memo</th>
                  <th className="px-2.5 py-2 text-right">Gross</th>
                  <th className="px-2.5 py-2 text-right">Cấn trừ KQ</th>
                  <th className="px-2.5 py-2 text-right">Thực nhận Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {forecastPreview.state.tvvs.map((tvv) => {
                  const res = forecastPreview.evalResult.tvvMap[tvv.id];
                  const rowInput = forecastInputs[tvv.id];
                  const countVal = rowInput?.contractCount ?? tvv.contracts.length;
                  const afypVal =
                    rowInput?.afypSpec ??
                    (tvv.contracts.length > 0
                      ? tvv.contracts
                          .map((c) =>
                            state.settings.inputUnitMode === 'million'
                              ? String(Math.round((c.afyp || c.ip || 0) / 100_000) / 10)
                              : String(c.afyp || c.ip || 0)
                          )
                          .join(', ')
                      : state.settings.inputUnitMode === 'million'
                        ? '20'
                        : '20000000');
                  const submitVal = rowInput?.submitDate ?? `${selectedPeriod}-10`;
                  const bonusSum =
                    (res?.newAgentTotalBonus ?? 0) +
                    (res?.monthlyProductivityBonus ?? 0) +
                    (res?.quarterlyBonus ?? 0) +
                    (res?.memoCashTotal ?? 0);

                  return (
                    <tr key={tvv.id} className="hover:bg-slate-50/80">
                      <td className="px-2.5 py-2">
                        <div className="font-bold text-[#003B73]">{tvv.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {tvv.activePrevMonth ? '✓ HĐ T-1' : 'Chưa HĐ T-1'} • KQ đã đóng:{' '}
                          <span className="font-mono">{formatMillion(tvv.depositPaidPreviously)}</span>
                        </div>
                      </td>
                      <td className="px-2 py-2 text-center">
                        <input
                          type="number"
                          min={0}
                          max={20}
                          value={countVal}
                          onChange={(e) =>
                            updateForecastRow(tvv, {
                              contractCount: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="input-bvnt text-xs py-1 text-center font-mono w-16"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          type="text"
                          value={afypVal}
                          placeholder={state.settings.inputUnitMode === 'million' ? '20 hoặc 20, 25' : '20000000'}
                          onChange={(e) =>
                            updateForecastRow(tvv, { afypSpec: e.target.value })
                          }
                          className="input-bvnt text-xs py-1 font-mono"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="date"
                          value={submitVal}
                          onChange={(e) =>
                            updateForecastRow(tvv, { submitDate: e.target.value })
                          }
                          className="input-bvnt text-xs py-1"
                        />
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono font-bold">
                        {formatMillion(res?.totalIP ?? 0)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono font-bold text-[#0072CE]">
                        {formatVND(res?.fyc ?? 0, false)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono text-amber-800">
                        {formatVND(bonusSum, false)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono font-bold">
                        {formatVND(res?.grossTotal ?? 0, false)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono text-rose-600">
                        {res?.isDepositCompleted
                          ? 'Đủ KQ'
                          : `-${formatVND(res?.depositDeductedThisPeriod ?? 0, false)}`}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono font-extrabold text-[#003B73]">
                        {formatVND(res?.netIncome ?? 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Thanh tổng kết đồng bộ dự báo lên PUM, UM và BM */}
          <div className="rounded-xl bg-gradient-to-r from-[#002850] to-[#00498D] p-3.5 text-white grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
            <div>
              <div className="text-[11px] text-sky-200">Tổng IP dự báo toàn Ban</div>
              <div className="font-mono text-base font-extrabold text-[#FDE047]">
                {formatMillion(forecastPreview.evalResult.bmResult.divisionTotalIP)} (
                {forecastPreview.evalResult.bmResult.divisionStandardActiveCount} HĐC)
              </div>
            </div>
            <div>
              <div className="text-[11px] text-sky-200">Tổng Net PUM ({state.pums.length} PUM)</div>
              <div className="font-mono text-sm font-bold">
                {formatVND(
                  Object.values(forecastPreview.evalResult.pumMap).reduce(
                    (s, p) => s + p.netIncome,
                    0
                  )
                )}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-sky-200">Tổng Net UM ({state.ums.length} UM)</div>
              <div className="font-mono text-sm font-bold">
                {formatVND(
                  Object.values(forecastPreview.evalResult.umMap).reduce(
                    (s, u) => s + u.netIncome,
                    0
                  )
                )}
              </div>
            </div>
            <div className="sm:text-right">
              <div className="text-[11px] text-[#FDE68A]">Thực nhận BM dự kiến (Net)</div>
              <div className="font-mono text-base font-extrabold text-[#FDE047]">
                {formatVND(forecastPreview.evalResult.bmResult.netIncome)}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
