import React, { useMemo, useState } from 'react';
import {
  Award,
  BadgePercent,
  Calendar,
  ChevronRight,
  Copy,
  Download,
  Gift,
  Layers,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { RoleType, SystemState } from '../../types/bvnt';
import { useAppStore } from '../../store/useAppStore';
import { foldViText } from '../../utils/contractLedger';
import { downloadPayslipAsPng } from '../../utils/exportPng';
import { formatMillion, formatVND, getPeriodKey } from '../../utils/format';
import {
  BonusItemStatus,
  BreakdownMode,
  computeBanIncomeBreakdown,
  getAvailableBreakdownPeriods,
  MemberForecastOverride,
  MemberIncomeBreakdown,
} from '../../utils/memberIncomeBreakdown';
import { buildMemberZaloSummaryText } from '../../utils/zaloSummary';
import { ProgressBar } from '../common/ProgressBar';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { BentoCard } from '../ui/BentoCard';
import { Drawer } from '../ui/Drawer';

interface IncomeBreakdownSubTabProps {
  state: SystemState;
}

const ROLE_BADGE_MAP: Record<RoleType, { label: string; cls: string }> = {
  BM: {
    label: 'BM / TB',
    cls: 'bg-[#0B1B3B] text-[#E5B44B] border-[#0B1B3B]',
  },
  UM: {
    label: 'UM / TN',
    cls: 'bg-blue-50 text-[#2563EB] border-blue-200',
  },
  PUM: {
    label: 'PUM / TTN',
    cls: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  TVV: {
    label: 'TVV',
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const STATUS_BADGE_MAP: Record<BonusItemStatus, { label: string; cls: string }> = {
  achieved: {
    label: 'Đạt',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  near: {
    label: 'Gần đạt',
    cls: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  not_achieved: {
    label: 'Chưa đạt',
    cls: 'bg-slate-100 text-slate-500 border-slate-200',
  },
};

export const IncomeBreakdownSubTab: React.FC<IncomeBreakdownSubTabProps> = ({ state }) => {
  const { showToast } = useAppStore();
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);

  const availablePeriods = useMemo(() => getAvailableBreakdownPeriods(state), [state]);

  const [selectedPeriod, setSelectedPeriod] = useState<string>(currentPeriod);
  const [mode, setMode] = useState<BreakdownMode>('actual');
  const [roleFilter, setRoleFilter] = useState<'all' | RoleType>('all');
  const [query, setQuery] = useState<string>('');
  const [simOverrides, setSimOverrides] = useState<Record<string, MemberForecastOverride>>({});
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);

  const hasAnyOverride = useMemo(
    () =>
      Object.values(simOverrides).some(
        (ov) =>
          (ov.extraAfyp ?? 0) > 0 ||
          (ov.extraContracts ?? 0) > 0 ||
          (ov.extraRecruitedNewHdc ?? 0) > 0
      ),
    [simOverrides]
  );

  const summary = useMemo(
    () =>
      computeBanIncomeBreakdown(state, {
        period: selectedPeriod,
        mode,
        overrides: mode === 'forecast' ? simOverrides : undefined,
      }),
    [state, selectedPeriod, mode, simOverrides]
  );

  const filteredMembers = useMemo(() => {
    const qFold = foldViText(query.trim());
    return summary.members.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!qFold) return true;
      return (
        foldViText(m.name).includes(qFold) ||
        foldViText(m.agentCode).includes(qFold) ||
        foldViText(m.groupLabel).includes(qFold)
      );
    });
  }, [summary.members, roleFilter, query]);

  const selectedMember: MemberIncomeBreakdown | null = useMemo(() => {
    if (!selectedMemberId) return null;
    return summary.members.find((m) => m.id === selectedMemberId) || null;
  }, [summary.members, selectedMemberId]);

  const handleSwitchMode = (nextMode: BreakdownMode) => {
    setMode(nextMode);
    if (nextMode === 'forecast') {
      setSelectedPeriod(currentPeriod);
    }
  };

  const updateMemberSim = (memberId: string, patch: Partial<MemberForecastOverride>) => {
    setSimOverrides((prev) => ({
      ...prev,
      [memberId]: {
        ...prev[memberId],
        ...patch,
      },
    }));
  };

  const clearMemberSim = (memberId: string) => {
    setSimOverrides((prev) => {
      const next = { ...prev };
      delete next[memberId];
      return next;
    });
  };

  const handleCopyZalo = async (member: MemberIncomeBreakdown) => {
    const text = buildMemberZaloSummaryText(member);
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Đã copy tóm tắt thu nhập của ${member.name} gửi Zalo!`);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      showToast(`Đã copy tóm tắt thu nhập của ${member.name} gửi Zalo!`);
    }
  };

  const handleDownloadPng = (member: MemberIncomeBreakdown) => {
    downloadPayslipAsPng(member.payslipData);
    showToast(`Đã tải ảnh phiếu thu nhập PNG cho ${member.name}!`);
  };

  const currentOverride = selectedMember ? simOverrides[selectedMember.id] || {} : {};
  const extraAfypMillion = (currentOverride.extraAfyp ?? 0) / 1_000_000;

  return (
    <div className="space-y-5">
      {/* 1. Thanh điều khiển & Bộ lọc trực quan */}
      <BentoCard padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Bộ chọn tháng */}
            <div className="flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-[#2563EB]" />
              <select
                aria-label="Chọn tháng xét thưởng"
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
                className="input-bvnt w-auto py-1.5 text-xs font-bold text-[#0B1B3B]"
              >
                {availablePeriods.map((p) => (
                  <option key={p} value={p}>
                    Tháng {p.slice(5, 7)}/{p.slice(0, 4)}
                    {p === currentPeriod ? ' (Hiện tại)' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Nút chuyển 2 chế độ */}
            <div className="inline-flex items-center rounded-2xl bg-[#EEF4FB] p-1 border border-slate-200/80">
              <button
                type="button"
                onClick={() => handleSwitchMode('actual')}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  mode === 'actual'
                    ? 'bg-[#0B1B3B] text-white shadow-sm'
                    : 'text-slate-600 hover:text-[#0B1B3B]'
                }`}
              >
                Thực tế theo dữ liệu
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('forecast')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  mode === 'forecast'
                    ? 'bg-[#E5B44B] text-[#0B1B3B] shadow-sm'
                    : 'text-slate-600 hover:text-[#0B1B3B]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Dự đoán tháng hiện tại (Giả lập nhanh)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Bộ lọc cấp bậc */}
            <select
              aria-label="Lọc theo cấp bậc"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | RoleType)}
              className="input-bvnt w-auto py-1.5 text-xs font-semibold"
            >
              <option value="all">Tất cả cấp bậc ({summary.members.length})</option>
              <option value="TVV">Tư vấn viên (TVV)</option>
              <option value="PUM">Tiền Trưởng nhóm (PUM-TTN)</option>
              <option value="UM">Trưởng nhóm (UM-TN)</option>
              <option value="BM">Trưởng ban (BM-TB)</option>
            </select>

            {/* Tìm kiếm nhanh */}
            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm họ tên hoặc mã đại lý..."
                className="input-bvnt pl-8 py-1.5 text-xs"
              />
            </div>

            {mode === 'forecast' && hasAnyOverride && (
              <button
                type="button"
                onClick={() => setSimOverrides({})}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Đặt lại giả lập
              </button>
            )}
          </div>
        </div>

        {mode === 'forecast' && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5B44B]/50 bg-amber-50/80 px-3.5 py-2 text-xs text-[#0B1B3B]">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#B8871F]" />
              Chế độ giả lập nhanh đang bật: bấm vào bất kỳ thành viên nào bên dưới để nhập doanh
              số / HĐ / tuyển dụng dự kiến. Kết quả tính theo thời gian thực và{' '}
              <strong>không ghi đè dữ liệu gốc</strong>.
            </span>
            <span className="text-[11px] font-bold text-amber-800">
              {summary.periodLabel}
            </span>
          </div>
        )}
      </BentoCard>

      {/* 2. Hàng 4 thẻ KPI tổng quan toàn Ban */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <BentoCard padding="sm" className="border-l-4 border-l-[#E5B44B]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Tổng Thực lĩnh toàn Ban</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0B1B3B] text-[#E5B44B]">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#0B1B3B]">
            <AnimatedNumber value={summary.kpiTotals.totalNet} formatter={(v) => formatVND(v)} />
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Gross {formatMillion(summary.kpiTotals.totalGross)} • {summary.kpiTotals.totalContracts}{' '}
            HĐ ({formatMillion(summary.kpiTotals.totalAFYP)} AFYP)
          </div>
        </BentoCard>

        <BentoCard padding="sm" className="border-l-4 border-l-[#2563EB]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">
              Tổng Hoa hồng &amp; Thưởng Chính sách
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#2563EB]">
            <AnimatedNumber
              value={summary.kpiTotals.totalCommissionAndPolicy}
              formatter={(v) => formatVND(v)}
            />
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            FYC, Phụ cấp, Thưởng CV 3996 / 3998 / 3999
          </div>
        </BentoCard>

        <BentoCard padding="sm" className="border-l-4 border-l-amber-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">
              Tổng Thưởng Memo / Thi đua
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Award className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#B8871F]">
            <AnimatedNumber
              value={summary.kpiTotals.totalMemoCash}
              formatter={(v) => formatVND(v)}
            />
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Tính tự động theo từng giai đoạn hiệu lực
          </div>
        </BentoCard>

        <BentoCard padding="sm" className="border-l-4 border-l-rose-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">
              Tổng Khấu trừ (Ký quỹ + Thuế TNCN)
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <ShieldAlert className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-rose-600">
            <AnimatedNumber
              value={summary.kpiTotals.totalDeductions}
              formatter={(v) => formatVND(v)}
            />
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Ký quỹ TVV (tối đa 2tr) &amp; Thuế TNCN CQL 10%
          </div>
        </BentoCard>
      </div>

      {/* 3. Bảng danh sách thành viên */}
      <BentoCard padding="none" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <div className="text-sm font-extrabold text-[#0B1B3B]">
            Bảng Giải trình Thu nhập &amp; Thưởng theo Thành viên — {summary.periodLabel}
          </div>
          <div className="text-xs text-slate-500">
            Hiển thị <strong>{filteredMembers.length}</strong> / {summary.members.length} thành viên
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <th className="py-3 px-4 text-left">Thành viên</th>
                <th className="py-3 px-3 text-right">Doanh số AFYP &amp; Số HĐ</th>
                <th className="py-3 px-3 text-right">Hoa hồng &amp; Thưởng Chính sách</th>
                <th className="py-3 px-3 text-right">Thưởng Memo / Thi đua</th>
                <th className="py-3 px-3 text-right">Khấu trừ (Ký quỹ / Thuế)</th>
                <th className="py-3 px-3 text-right">Thực lĩnh (Net)</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-400">
                    Không tìm thấy thành viên phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredMembers.map((m) => {
                  const roleBadge = ROLE_BADGE_MAP[m.role];
                  return (
                    <tr
                      key={`${m.role}-${m.id}`}
                      onClick={() => setSelectedMemberId(m.id)}
                      className="cursor-pointer transition hover:bg-[#EEF4FB]/70"
                    >
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[10px] font-extrabold ${roleBadge.cls}`}
                          >
                            {roleBadge.label}
                          </span>
                          <span className="font-bold text-[#0B1B3B] text-[13px]">{m.name}</span>
                          {m.hasSimulationOverride && (
                            <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Đang giả lập
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-mono font-semibold text-slate-600">
                            {m.agentCode}
                          </span>
                          <span>•</span>
                          <span className="truncate max-w-[230px]">{m.groupLabel}</span>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums">
                        <div className="font-bold text-[#0B1B3B]">{formatVND(m.totalAFYP)}</div>
                        <div className="text-[11px] text-slate-500">{m.contractCount} HĐ</div>
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#2563EB]">
                        {formatVND(m.commissionAndPolicyTotal)}
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums">
                        <div
                          className={`font-bold ${
                            m.memoCashTotal > 0 ? 'text-[#B8871F]' : 'text-slate-400'
                          }`}
                        >
                          {formatVND(m.memoCashTotal)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {m.achievedMemoCount > 0 ? (
                            <span className="inline-flex items-center rounded-full bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700">
                              {m.achievedMemoCount} memo đạt
                            </span>
                          ) : (
                            '0 memo đạt'
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums">
                        <div className="font-semibold text-rose-600">
                          -{formatVND(m.deductionAmount)}
                        </div>
                        <div className="text-[10px] text-slate-400">{m.deductionLabel}</div>
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums">
                        <span className="inline-flex items-center rounded-xl bg-amber-50/90 border border-[#E5B44B]/40 px-2.5 py-1 text-[13px] font-extrabold text-[#0B1B3B]">
                          {formatVND(m.netIncome)}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMemberId(m.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#0B1B3B] px-3 py-1.5 text-[11px] font-bold text-[#E5B44B] hover:bg-[#132957] transition"
                        >
                          Chi tiết
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </BentoCard>

      {/* 4. Ngăn kéo giải trình chi tiết từng thành viên */}
      <Drawer
        open={Boolean(selectedMember)}
        onClose={() => setSelectedMemberId(null)}
        widthClass="max-w-2xl"
        title={
          selectedMember ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>{selectedMember.name}</span>
              <span className="rounded-lg bg-[#E5B44B] px-2 py-0.5 text-[11px] font-extrabold text-[#0B1B3B]">
                {ROLE_BADGE_MAP[selectedMember.role].label}
              </span>
            </div>
          ) : (
            ''
          )
        }
        subtitle={
          selectedMember
            ? `${selectedMember.agentCode} • ${selectedMember.groupLabel} • ${selectedMember.periodLabel} (${
                selectedMember.mode === 'forecast' ? 'Giả lập dự đoán' : 'Thực tế'
              })`
            : undefined
        }
      >
        {selectedMember && (
          <div className="space-y-4 pb-4">
            {/* Bảng giả lập nhanh trong Drawer (chỉ hiện ở chế độ Dự đoán) */}
            {mode === 'forecast' && (
              <BentoCard
                padding="sm"
                className="border border-[#E5B44B]/70 bg-gradient-to-br from-amber-50 to-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B1B3B]">
                    <SlidersHorizontal className="h-4 w-4 text-[#B8871F]" />
                    <span>Giả lập nhanh cho {selectedMember.name} (Thời gian thực)</span>
                  </div>
                  {selectedMember.hasSimulationOverride && (
                    <button
                      type="button"
                      onClick={() => clearMemberSim(selectedMember.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-amber-800 border border-amber-200 hover:bg-amber-100 transition"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Xóa giả lập
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Doanh số AFYP thêm (triệu đ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={extraAfypMillion || ''}
                      placeholder="VD: 20"
                      onChange={(e) => {
                        const mil = Math.max(0, Number(e.target.value) || 0);
                        updateMemberSim(selectedMember.id, {
                          extraAfyp: Math.round(mil * 1_000_000),
                          extraContracts:
                            mil > 0 ? Math.max(1, currentOverride.extraContracts ?? 1) : 0,
                        });
                      }}
                      className="input-bvnt py-1.5 text-xs font-bold text-right tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Số HĐ dự kiến thêm
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={currentOverride.extraContracts ?? ''}
                      placeholder="VD: 1"
                      onChange={(e) =>
                        updateMemberSim(selectedMember.id, {
                          extraContracts: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                        })
                      }
                      className="input-bvnt py-1.5 text-xs font-bold text-right tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Ngày nộp dự kiến
                    </label>
                    <input
                      type="date"
                      value={currentOverride.simSubmitDate || `${selectedMember.period}-18`}
                      onChange={(e) =>
                        updateMemberSim(selectedMember.id, {
                          simSubmitDate: e.target.value,
                        })
                      }
                      className="input-bvnt py-1.5 text-xs font-semibold"
                    />
                  </div>
                </div>

                {selectedMember.role !== 'TVV' && (
                  <div className="mt-3 pt-2.5 border-t border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-slate-700 inline-flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-[#2563EB]" />
                      Tuyển dụng TVVm đạt chuẩn HĐC dự kiến thêm:
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={1}
                      value={currentOverride.extraRecruitedNewHdc ?? ''}
                      placeholder="0"
                      onChange={(e) =>
                        updateMemberSim(selectedMember.id, {
                          extraRecruitedNewHdc: Math.max(
                            0,
                            Math.floor(Number(e.target.value) || 0)
                          ),
                        })
                      }
                      className="input-bvnt w-24 py-1 text-xs font-bold text-right tabular-nums"
                    />
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold text-slate-500">Chọn nhanh:</span>
                  {[15, 25, 40, 60].map((mil) => (
                    <button
                      key={mil}
                      type="button"
                      onClick={() =>
                        updateMemberSim(selectedMember.id, {
                          extraAfyp: mil * 1_000_000,
                          extraContracts: Math.max(1, currentOverride.extraContracts ?? 1),
                        })
                      }
                      className="rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-bold text-[#0B1B3B] hover:bg-amber-100 transition"
                    >
                      +{mil} trđ
                    </button>
                  ))}
                </div>
              </BentoCard>
            )}

            {/* Khối 1: Hoa hồng & Phụ cấp cấp bậc */}
            <BentoCard padding="sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B1B3B]">
                  <BadgePercent className="h-4 w-4 text-[#2563EB]" />
                  <span>Khối 1 — Hoa hồng &amp; Phụ cấp cấp bậc</span>
                </div>
                <span className="text-sm font-extrabold text-[#2563EB] tabular-nums">
                  {formatVND(selectedMember.commissionAndAllowanceTotal)}
                </span>
              </div>

              <div className="space-y-2.5">
                {selectedMember.commissionAndAllowanceItems.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0B1B3B]">{item.label}</div>
                        <div className="text-[10px] font-semibold text-[#2563EB]">{item.cvRef}</div>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-extrabold tabular-nums ${
                          item.amount > 0 ? 'text-[#0B1B3B]' : 'text-slate-400'
                        }`}
                      >
                        {formatVND(item.amount)}
                      </span>
                    </div>
                    {item.formula && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        Công thức: {item.formula}
                      </div>
                    )}
                    {item.detail && (
                      <div className="mt-0.5 text-[11px] font-medium text-slate-700">
                        {item.detail}
                      </div>
                    )}
                    {item.progress && (
                      <div className="mt-2">
                        <ProgressBar
                          compact
                          label={item.progress.label}
                          current={item.progress.current}
                          target={item.progress.target}
                          currentText={item.progress.currentText}
                          targetText={item.progress.targetText}
                          gapText={item.progress.gapText}
                          color="blue"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </BentoCard>

            {/* Khối 2: Thưởng Chính sách 2026 */}
            <BentoCard padding="sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B1B3B]">
                  <Layers className="h-4 w-4 text-[#10B981]" />
                  <span>Khối 2 — Thưởng Chính sách 2026</span>
                </div>
                <span className="text-sm font-extrabold text-[#10B981] tabular-nums">
                  {formatVND(selectedMember.policyBonusTotal)}
                </span>
              </div>

              <div className="space-y-2.5">
                {selectedMember.policyBonusItems.map((item) => {
                  const st = STATUS_BADGE_MAP[item.status];
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-[#0B1B3B]">{item.label}</span>
                            <span
                              className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${st.cls}`}
                            >
                              {st.label}
                            </span>
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500">
                            {item.cvRef}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-xs font-extrabold tabular-nums ${
                            item.amount > 0 ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {formatVND(item.amount)}
                        </span>
                      </div>
                      {item.formula && (
                        <div className="mt-1 text-[11px] text-slate-500">
                          Áp dụng: {item.formula}
                        </div>
                      )}
                      {item.detail && (
                        <div className="mt-0.5 text-[11px] font-medium text-slate-700">
                          {item.detail}
                        </div>
                      )}
                      {item.progress && (
                        <div className="mt-2 pt-2 border-t border-slate-200/70">
                          <ProgressBar
                            compact
                            label={item.progress.label}
                            current={item.progress.current}
                            target={item.progress.target}
                            currentText={item.progress.currentText}
                            targetText={item.progress.targetText}
                            gapText={
                              item.progress.rewardText
                                ? `${item.progress.gapText} → ${item.progress.rewardText}`
                                : item.progress.gapText
                            }
                            color={item.status === 'near' ? 'amber' : 'blue'}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}

                {selectedMember.extraPolicyMilestones.map((ep, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-amber-200/70 bg-amber-50/40 p-3"
                  >
                    <ProgressBar
                      compact
                      label={ep.label}
                      current={ep.current}
                      target={ep.target}
                      currentText={ep.currentText}
                      targetText={ep.targetText}
                      gapText={ep.rewardText ? `${ep.gapText} → ${ep.rewardText}` : ep.gapText}
                      color="gold"
                    />
                  </div>
                ))}
              </div>
            </BentoCard>

            {/* Khối 3: Thưởng Memo & Thi đua theo từng giai đoạn */}
            <BentoCard padding="sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B1B3B]">
                  <Award className="h-4 w-4 text-[#B8871F]" />
                  <span>
                    Khối 3 — Thưởng Memo &amp; Thi đua theo giai đoạn (
                    {selectedMember.achievedMemoCount}/{selectedMember.memoItems.length} đạt)
                  </span>
                </div>
                <span className="text-sm font-extrabold text-[#B8871F] tabular-nums">
                  {formatVND(selectedMember.memoCashTotal)}
                </span>
              </div>

              {selectedMember.memoItems.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">
                  Không có chương trình Memo áp dụng cho cấp bậc này trong kỳ đang chọn.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {selectedMember.memoItems.map((m) => {
                    const st = STATUS_BADGE_MAP[m.status];
                    return (
                      <div
                        key={m.memoId}
                        className={`rounded-xl border p-3 ${
                          m.achieved
                            ? 'border-emerald-200 bg-emerald-50/40'
                            : 'border-slate-100 bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-[#0B1B3B]">{m.memoName}</span>
                              <span
                                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${st.cls}`}
                              >
                                {st.label}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] font-semibold text-slate-500">
                              {m.docNumber ? `${m.docNumber} • ` : ''}
                              Hiệu lực: {m.periodWindowText}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 text-xs font-extrabold tabular-nums ${
                              m.cashAmount > 0 ? 'text-[#B8871F]' : 'text-slate-400'
                            }`}
                          >
                            {formatVND(m.cashAmount)}
                          </span>
                        </div>

                        <div className="mt-1.5 text-[11px] text-slate-600">{m.conditionSummary}</div>
                        <div className="mt-1 text-[11px] font-semibold text-[#0B1B3B]">
                          Kết quả: {m.detail}
                        </div>

                        {m.gifts.length > 0 && (
                          <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-amber-100/80 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                            <Gift className="h-3 w-3" />
                            Quà hiện vật: {m.gifts.join(', ')}
                          </div>
                        )}

                        {m.progress && (
                          <div className="mt-2 pt-2 border-t border-slate-200/70">
                            <ProgressBar
                              compact
                              label={m.progress.label}
                              current={m.progress.current}
                              target={m.progress.target}
                              currentText={m.progress.currentText}
                              targetText={m.progress.targetText}
                              gapText={
                                m.progress.rewardText
                                  ? `${m.progress.gapText} → ${m.progress.rewardText}`
                                  : m.progress.gapText
                              }
                              color="amber"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </BentoCard>

            {/* Khối 4: Khấu trừ & Thực lĩnh */}
            <BentoCard padding="md" className="bg-[#0B1B3B] text-white border-none">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#E5B44B] mb-3">
                Khối 4 — Tổng hợp Khấu trừ &amp; Thực lĩnh
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between text-slate-200">
                  <span>Tổng thu nhập trước khấu trừ (Gross)</span>
                  <span className="font-bold text-white tabular-nums">
                    {formatVND(selectedMember.grossTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-rose-300">
                  <span>Khấu trừ ({selectedMember.deductionLabel})</span>
                  <span className="font-bold tabular-nums">
                    -{formatVND(selectedMember.deductionAmount)}
                  </span>
                </div>
                {selectedMember.deductionDetail && (
                  <div className="text-[11px] text-slate-300">
                    {selectedMember.deductionDetail}
                  </div>
                )}
                {selectedMember.depositProgress && (
                  <div className="pt-1">
                    <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                      <span>Tiến độ Ký quỹ lũy kế</span>
                      <span className="tabular-nums font-semibold">
                        {formatVND(selectedMember.depositProgress.paidAfter)} /{' '}
                        {formatVND(selectedMember.depositProgress.cap)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full bg-[#10B981] transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (selectedMember.depositProgress.paidAfter /
                                Math.max(1, selectedMember.depositProgress.cap)) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-white/15 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-100">THỰC LĨNH CUỐI CÙNG (NET)</span>
                <span className="text-2xl font-extrabold text-[#E5B44B] tabular-nums">
                  {formatVND(selectedMember.netIncome)}
                </span>
              </div>
            </BentoCard>

            {/* 2 nút tiện ích cuối Drawer */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleDownloadPng(selectedMember)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-[#0B1B3B] shadow-sm hover:bg-slate-50 transition"
              >
                <Download className="h-4 w-4 text-[#2563EB]" />
                Tải ảnh phiếu thu nhập (PNG)
              </button>
              <button
                type="button"
                onClick={() => handleCopyZalo(selectedMember)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E5B44B] px-4 py-2.5 text-xs font-extrabold text-[#0B1B3B] shadow-sm hover:brightness-95 transition"
              >
                <Copy className="h-4 w-4" />
                Copy tóm tắt gửi Zalo
              </button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
