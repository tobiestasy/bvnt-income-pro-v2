import React, { useMemo, useState } from 'react';
import {
  Award,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Gift,
  PenLine,
  Plus,
  Receipt,
  ShieldAlert,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AgentTVV,
  AppSettings,
  BMDirectGroupConfig,
  BmCalculationResult,
  CV3003Rank,
  ManagerBM,
  ManagerPUM,
  ManagerUM,
  MemoProgram,
  UmCalculationResult,
} from '../../types/bvnt';
import {
  formatMillion,
  formatPercent,
  formatVND,
  generateId,
} from '../../utils/format';
import { BM_LATERAL_TABLE } from '../../utils/policyEngine';
import { buildBmMilestones } from '../../utils/milestoneReminders';
import { FormulaTooltip } from '../common/FormulaTooltip';
import { MilestoneReminderPanel } from '../common/MilestoneReminderPanel';
import { MoneyInput } from '../common/MoneyInput';
import { ProgressBar } from '../common/ProgressBar';

interface BmTabProps {
  bm: ManagerBM;
  bmResult: BmCalculationResult;
  ums: ManagerUM[];
  umMap: Record<string, UmCalculationResult>;
  pums: ManagerPUM[];
  tvvs: AgentTVV[];
  memos: MemoProgram[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUpdateBm: (patch: Partial<ManagerBM>) => void;
  onOpenAddAgent: (presetRole?: 'TVV' | 'PUM' | 'UM', presetRecruiterId?: string) => void;
  onDeleteUm: (id: string) => void;
  onDeletePum: (id: string) => void;
  onDeleteTvv: (id: string) => void;
  onOpenPayslip: (res: BmCalculationResult) => void;
}

export const BmTab: React.FC<BmTabProps> = ({
  bm,
  bmResult,
  ums,
  umMap,
  pums,
  tvvs,
  memos,
  settings,
  onUpdateSettings,
  onUpdateBm,
  onOpenAddAgent,
  onDeleteUm,
  onDeletePum,
  onDeleteTvv,
  onOpenPayslip,
}) => {
  const [showLateralTable, setShowLateralTable] = useState(bm.managerType === 'lateral');
  const [showDirectConfig, setShowDirectConfig] = useState(false);
  const [expandedUmIds, setExpandedUmIds] = useState<Record<string, boolean>>({});
  const [isQuickEditing, setIsQuickEditing] = useState(false);
  const [quickDraft, setQuickDraft] = useState<{
    startDate: string;
    roleEffectiveDate: string;
    managerType: 'internal' | 'lateral';
    pr15Division: number;
    tltpQuarterDivision: number;
  }>({
    startDate: bm.startDate,
    roleEffectiveDate: bm.roleEffectiveDate,
    managerType: bm.managerType,
    pr15Division: bm.pr15Division,
    tltpQuarterDivision: bm.tltpQuarterDivision,
  });

  const bmMilestones = useMemo(
    () => buildBmMilestones(bmResult, memos, settings),
    [bmResult, memos, settings]
  );

  /** Mở form sửa nhanh thông số BM (ngày, loại hình, PR15, TLTP). */
  const openQuickEdit = () => {
    setQuickDraft({
      startDate: bm.startDate,
      roleEffectiveDate: bm.roleEffectiveDate,
      managerType: bm.managerType,
      pr15Division: bm.pr15Division,
      tltpQuarterDivision: bm.tltpQuarterDivision,
    });
    setIsQuickEditing(true);
  };

  /** Lưu thông số sửa nhanh BM. */
  const saveQuickEdit = () => {
    onUpdateBm({
      startDate: quickDraft.startDate,
      roleEffectiveDate: quickDraft.roleEffectiveDate,
      managerType: quickDraft.managerType,
      pr15Division: quickDraft.pr15Division,
      tltpQuarterDivision: quickDraft.tltpQuarterDivision,
    });
    setIsQuickEditing(false);
  };

  /** Hủy sửa nhanh thông số BM. */
  const cancelQuickEdit = () => {
    setIsQuickEditing(false);
  };

  const handleQuickEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveQuickEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelQuickEdit();
    }
  };

  const defaultDirectConfig: BMDirectGroupConfig = {
    pr15Group: bm.directGroupConfig?.pr15Group ?? bm.pr15Division,
    tltpQuarterGroup: bm.directGroupConfig?.tltpQuarterGroup ?? bm.tltpQuarterDivision,
    quarterCollectedPremiumGroup: bm.directGroupConfig?.quarterCollectedPremiumGroup ?? 0,
    quarterPriorGroupFYP: bm.directGroupConfig?.quarterPriorGroupFYP ?? 0,
    quarterPriorGroupFYC: bm.directGroupConfig?.quarterPriorGroupFYC ?? 0,
    quarterPriorActiveTurns: bm.directGroupConfig?.quarterPriorActiveTurns ?? 0,
    quarterPriorDirectNewHDC: bm.directGroupConfig?.quarterPriorDirectNewHDC ?? 0,
    newlyPromotedInQuarter: bm.directGroupConfig?.newlyPromotedInQuarter ?? false,
    quartersAchievedInYear: bm.directGroupConfig?.quartersAchievedInYear ?? 0,
    annualGroupFYP: bm.directGroupConfig?.annualGroupFYP ?? 0,
    spunOffUms: bm.directGroupConfig?.spunOffUms ?? [],
  };

  const updateDirectConfig = (patch: Partial<BMDirectGroupConfig>) => {
    onUpdateBm({
      directGroupConfig: {
        ...defaultDirectConfig,
        ...patch,
      },
    });
  };

  const toggleIndirectUm = (umId: string) => {
    const exists = bm.indirectUmIds.includes(umId);
    onUpdateBm({
      indirectUmIds: exists
        ? bm.indirectUmIds.filter((id) => id !== umId)
        : [...bm.indirectUmIds, umId],
    });
  };

  const toggleDirectPum = (pumId: string) => {
    const exists = bm.directPumIds.includes(pumId);
    onUpdateBm({
      directPumIds: exists
        ? bm.directPumIds.filter((id) => id !== pumId)
        : [...bm.directPumIds, pumId],
    });
  };

  const toggleDirectTvv = (tvvId: string) => {
    const exists = bm.directTvvIds.includes(tvvId);
    onUpdateBm({
      directTvvIds: exists
        ? bm.directTvvIds.filter((id) => id !== tvvId)
        : [...bm.directTvvIds, tvvId],
    });
  };

  const handleAddSpunOffBm = () => {
    onUpdateBm({
      spunOffBms: [
        ...bm.spunOffBms,
        {
          id: generateId('spinbm'),
          name: `Ban mới tách ${bm.spunOffBms.length + 1}`,
          isLaunchMonth: true,
          roleMonth: 1,
          newBmBonus: 10_000_000,
        },
      ],
    });
  };

  return (
    <div className="space-y-6">
      {/* Tiêu đề & Nút xuất phiếu */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#003B73]">
            Trưởng ban (BM / TB) — CV 3999 &amp; Tuyển ngang CV 3480 (18 tháng)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Quản trị cây phân cấp Ban (UM → PUM → TVV), tính thù lao trực tiếp, PTKD-TB, Quý/Năm,
            An tâm gắn bó CV 3480 &amp; PR15 từ Tháng 16
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenAddAgent('TVV', bm.id)}
            className="btn-blue text-xs"
          >
            <UserPlus className="w-4 h-4" />
            + Thêm Đại lý mới vào Ban
          </button>
          <button type="button" onClick={() => onOpenPayslip(bmResult)} className="btn-gold text-xs">
            <Receipt className="w-4 h-4" />
            Xuất phiếu BM (Zalo / PDF)
          </button>
        </div>
      </div>

      {/* Thẻ KPI tổng quan Trưởng ban */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">Tổng IP toàn Ban</div>
          <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#0072CE]">
            {formatMillion(bmResult.divisionTotalIP)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            FYP: {formatMillion(bmResult.divisionTotalFYP)} • {bmResult.divisionStandardActiveCount} HĐC
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold text-slate-500">Chất lượng Ban (PR15 / TLTP)</span>
            <button
              type="button"
              onClick={() => (isQuickEditing ? cancelQuickEdit() : openQuickEdit())}
              title="Sửa nhanh thông số BM"
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                isQuickEditing
                  ? 'bg-[#0072CE] text-white'
                  : 'bg-sky-50 text-[#0072CE] hover:bg-[#0072CE] hover:text-white'
              }`}
            >
              <PenLine className="w-3 h-3" />
              Sửa nhanh
            </button>
          </div>
          <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#003B73]">
            {bm.pr15Division}% / {bm.tltpQuarterDivision}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            PTKD-TB: {formatPercent(bmResult.ptkdBmRate, 0)} • T{bmResult.roleMonth}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">Thu nhập Gross BM</div>
          <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-slate-800">
            {formatVND(bmResult.grossTotal)}
          </div>
          <div className="text-[11px] text-rose-600 mt-0.5 tabular-nums">
            Thuế TNCN 10%: -{formatVND(bmResult.pitTax)}
          </div>
        </div>
        <div className="rounded-xl border border-[#0072CE]/30 bg-gradient-to-br from-[#002850] to-[#00498D] p-4 text-white shadow-sm">
          <div className="text-[11px] font-bold text-[#FDE68A]">THỰC NHẬN BM (NET)</div>
          <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#FDE047]">
            {formatVND(bmResult.netIncome)}
          </div>
          <div className="text-[11px] text-sky-200 mt-0.5">
            {bm.managerType === 'lateral' ? 'Tuyển ngang CV 3480' : 'BM Nội bộ CV 3999'}
          </div>
        </div>
      </div>

      {/* Form sửa nhanh thông số BM (Enter lưu / Esc hủy) */}
      {isQuickEditing && (
        <div
          onKeyDown={handleQuickEditKeyDown}
          className="rounded-xl border-2 border-[#0072CE]/40 bg-[#F0F7FF] p-4 space-y-3 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#003B73] flex items-center gap-1.5">
              <PenLine className="w-3.5 h-3.5 text-[#0072CE]" />
              Sửa nhanh thông số Trưởng ban {bm.name}
            </span>
            <span className="text-[11px] text-slate-500">Enter để lưu • Esc để hủy</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                Ngày bắt đầu
              </label>
              <input
                type="date"
                autoFocus
                className="input-bvnt text-xs py-1.5"
                value={quickDraft.startDate}
                onChange={(e) => setQuickDraft((d) => ({ ...d, startDate: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                Ngày hiệu lực BM
              </label>
              <input
                type="date"
                className="input-bvnt text-xs py-1.5"
                value={quickDraft.roleEffectiveDate}
                onChange={(e) =>
                  setQuickDraft((d) => ({ ...d, roleEffectiveDate: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                Loại hình BM
              </label>
              <select
                className="input-bvnt text-xs py-1.5"
                value={quickDraft.managerType}
                onChange={(e) =>
                  setQuickDraft((d) => ({
                    ...d,
                    managerType: e.target.value as 'internal' | 'lateral',
                  }))
                }
              >
                <option value="internal">BM Nội bộ (CV 3999)</option>
                <option value="lateral">BM Tuyển ngang (CV 3480)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                PR15 Ban (%)
              </label>
              <input
                type="number"
                className="input-bvnt text-xs py-1.5 text-right font-mono tabular-nums"
                value={quickDraft.pr15Division}
                onChange={(e) =>
                  setQuickDraft((d) => ({ ...d, pr15Division: Number(e.target.value) || 0 }))
                }
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                TLTP quý Ban (%)
              </label>
              <input
                type="number"
                className="input-bvnt text-xs py-1.5 text-right font-mono tabular-nums"
                value={quickDraft.tltpQuarterDivision}
                onChange={(e) =>
                  setQuickDraft((d) => ({
                    ...d,
                    tltpQuarterDivision: Number(e.target.value) || 0,
                  }))
                }
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={cancelQuickEdit} className="btn-outline text-xs py-1">
              <X className="w-3.5 h-3.5" />
              Hủy (Esc)
            </button>
            <button type="button" onClick={saveQuickEdit} className="btn-navy text-xs py-1">
              <Check className="w-3.5 h-3.5" />
              Lưu thay đổi (Enter)
            </button>
          </div>
        </div>
      )}

      {/* Thẻ nhắc nhở nổi bật cho Trưởng ban (BM) */}
      <MilestoneReminderPanel
        reminders={bmMilestones}
        title={`Nhắc nhở mốc thưởng & Memo tiếp theo — Trưởng ban ${bm.name}`}
      />

      {/* Hồ sơ BM */}
      <div className="card-bvnt p-4 sm:p-6 space-y-5 border-slate-200/75">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#003B73] text-[#D4AF37]">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#003B73]">
                Ban {bm.name} <span className="font-mono text-sm text-[#0072CE]">({bm.agentCode})</span>
              </h3>
              <p className="text-xs text-slate-500">
                Tháng chức vụ BM: <strong className="text-[#003B73]">Tháng {bmResult.roleMonth}</strong>{' '}
                • Loại hình:{' '}
                <strong>
                  {bm.managerType === 'lateral'
                    ? 'Tuyển ngang BM (CV 3480)'
                    : 'BM Nội bộ (CV 3999)'}
                </strong>
                {bm.managerType === 'lateral' && bmResult.roleMonth >= 16 && bmResult.roleMonth <= 18 && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                    <ShieldAlert className="w-3 h-3" /> Áp dụng hệ số PR15 ({formatPercent(bmResult.lateralPr15Multiplier, 0)})
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-slate-500">Thực nhận BM (Net sau 10% TNCN)</div>
            <div className="font-mono text-xl font-extrabold text-[#003B73]">
              {formatVND(bmResult.netIncome)}
            </div>
          </div>
        </div>

        {/* Form thông tin chính BM */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tên Trưởng ban</label>
            <input
              type="text"
              className="input-bvnt"
              value={bm.name}
              onChange={(e) => onUpdateBm({ name: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mã đại lý</label>
            <input
              type="text"
              className="input-bvnt font-mono"
              value={bm.agentCode}
              onChange={(e) => onUpdateBm({ agentCode: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Ngày bắt đầu làm việc
            </label>
            <input
              type="date"
              className="input-bvnt"
              value={bm.startDate}
              onChange={(e) => onUpdateBm({ startDate: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Ngày hiệu lực chức vụ BM
            </label>
            <input
              type="date"
              className="input-bvnt"
              value={bm.roleEffectiveDate}
              onChange={(e) => onUpdateBm({ roleEffectiveDate: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Loại hình BM</label>
            <select
              className="input-bvnt"
              value={bm.managerType}
              onChange={(e) =>
                onUpdateBm({ managerType: e.target.value as 'internal' | 'lateral' })
              }
            >
              <option value="internal">BM Nội bộ (CV 3999)</option>
              <option value="lateral">BM Tuyển ngang (CV 3480)</option>
            </select>
          </div>
        </div>

        {/* Chỉ số Ban (PR15, TLTP, Quý, Chặng QLM-TB, Năm, CV 3003) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 rounded-xl bg-slate-50 p-3.5 border border-slate-200">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              PR15 Ban (%)
            </label>
            <input
              type="number"
              className="input-bvnt text-right font-mono"
              value={bm.pr15Division}
              onChange={(e) => onUpdateBm({ pr15Division: Number(e.target.value) || 0 })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              TLTP quý Ban (%)
            </label>
            <input
              type="number"
              className="input-bvnt text-right font-mono"
              value={bm.tltpQuarterDivision}
              onChange={(e) => onUpdateBm({ tltpQuarterDivision: Number(e.target.value) || 0 })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Phí thực thu quý Ban
            </label>
            <MoneyInput
              value={bm.quarterCollectedPremiumDivision}
              unitMode={settings.inputUnitMode}
              onChange={(v) => onUpdateBm({ quarterCollectedPremiumDivision: v })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              FYP Ban các tháng trước Quý
            </label>
            <MoneyInput
              value={bm.quarterPriorDivisionFYP}
              unitMode={settings.inputUnitMode}
              onChange={(v) => onUpdateBm({ quarterPriorDivisionFYP: v })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              FYP Ban 2T đầu Chặng (QLM)
            </label>
            <MoneyInput
              value={bm.stagePriorDivisionFYP}
              unitMode={settings.inputUnitMode}
              onChange={(v) => onUpdateBm({ stagePriorDivisionFYP: v })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Tổng FYP Ban năm 2026
            </label>
            <MoneyInput
              value={bm.annualDivisionFYP}
              unitMode={settings.inputUnitMode}
              onChange={(v) => onUpdateBm({ annualDivisionFYP: v })}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Xếp hạng CV 3003 (Q4)
            </label>
            <select
              className="input-bvnt text-xs"
              value={bm.cv3003Rank ?? 'none'}
              onChange={(e) => onUpdateBm({ cv3003Rank: e.target.value as CV3003Rank })}
            >
              <option value="none">Không chọn</option>
              <option value="top1_project">Top 1 Dự án (5tr, &gt;=400tr)</option>
              <option value="top1_ttkd">Top 1 TTKD (3tr, &gt;=300tr)</option>
              <option value="top2_ttkd">Top 2 TTKD (2tr, &gt;=300tr)</option>
              <option value="top3_ttkd">Top 3 TTKD (1tr, &gt;=300tr)</option>
            </select>
          </div>
        </div>

        {/* Cấu hình nâng cao Nhóm trực tiếp của BM (Quý/Năm/PTHT-TN) */}
        <div className="rounded-xl bg-slate-50/70 p-3 border border-slate-200">
          <button
            type="button"
            onClick={() => setShowDirectConfig((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-bold text-[#003B73]"
          >
            <span>
              Cấu hình nâng cao Nhóm trực tiếp của BM (Quý-TN, Năm-TN &amp; TN tách từ nhóm trực tiếp)
            </span>
            {showDirectConfig ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showDirectConfig && (
            <div className="mt-3 space-y-3 pt-2 border-t border-slate-200">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                    FYP nhóm TT các tháng trước Quý
                  </label>
                  <MoneyInput
                    value={defaultDirectConfig.quarterPriorGroupFYP}
                    unitMode={settings.inputUnitMode}
                    className="text-xs py-1"
                    onChange={(v) => updateDirectConfig({ quarterPriorGroupFYP: v })}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                    FYC nhóm TT các tháng trước Quý
                  </label>
                  <MoneyInput
                    value={defaultDirectConfig.quarterPriorGroupFYC}
                    unitMode={settings.inputUnitMode}
                    className="text-xs py-1"
                    onChange={(v) => updateDirectConfig({ quarterPriorGroupFYC: v })}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                    Số quý đạt Quý-TN nhóm TT (0–4)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    className="input-bvnt text-xs py-1 text-right font-mono"
                    value={defaultDirectConfig.quartersAchievedInYear}
                    onChange={(e) =>
                      updateDirectConfig({
                        quartersAchievedInYear: Math.min(4, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                    FYP nhóm TT cả năm 2026
                  </label>
                  <MoneyInput
                    value={defaultDirectConfig.annualGroupFYP}
                    unitMode={settings.inputUnitMode}
                    className="text-xs py-1"
                    onChange={(v) => updateDirectConfig({ annualGroupFYP: v })}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={defaultDirectConfig.newlyPromotedInQuarter}
                    onChange={(e) =>
                      updateDirectConfig({ newlyPromotedInQuarter: e.target.checked })
                    }
                  />
                  Miễn điều kiện 6 lượt HĐ nhóm trực tiếp trong quý
                </label>
                <button
                  type="button"
                  onClick={() =>
                    updateDirectConfig({
                      spunOffUms: [
                        ...defaultDirectConfig.spunOffUms,
                        {
                          id: generateId('bm_spin_um'),
                          name: `TN tách từ nhóm TT ${defaultDirectConfig.spunOffUms.length + 1}`,
                          roleMonth: 1,
                          newManagerBonus: 5_000_000,
                        },
                      ],
                    })
                  }
                  className="btn-outline text-xs py-1 px-2"
                >
                  <Plus className="w-3 h-3" /> Thêm TN tách từ nhóm trực tiếp
                </button>
              </div>
              {defaultDirectConfig.spunOffUms.map((sp) => (
                <div key={sp.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                  <input
                    type="text"
                    className="input-bvnt text-xs py-1"
                    value={sp.name}
                    onChange={(e) =>
                      updateDirectConfig({
                        spunOffUms: defaultDirectConfig.spunOffUms.map((x) =>
                          x.id === sp.id ? { ...x, name: e.target.value } : x
                        ),
                      })
                    }
                  />
                  <input
                    type="number"
                    min={1}
                    max={12}
                    className="input-bvnt text-xs py-1 text-right font-mono"
                    value={sp.roleMonth}
                    onChange={(e) =>
                      updateDirectConfig({
                        spunOffUms: defaultDirectConfig.spunOffUms.map((x) =>
                          x.id === sp.id ? { ...x, roleMonth: Number(e.target.value) || 1 } : x
                        ),
                      })
                    }
                  />
                  <MoneyInput
                    value={sp.newManagerBonus}
                    unitMode={settings.inputUnitMode}
                    className="text-xs py-1"
                    onChange={(v) =>
                      updateDirectConfig({
                        spunOffUms: defaultDirectConfig.spunOffUms.map((x) =>
                          x.id === sp.id ? { ...x, newManagerBonus: v } : x
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDirectConfig({
                        spunOffUms: defaultDirectConfig.spunOffUms.filter((x) => x.id !== sp.id),
                      })
                    }
                    className="text-xs text-rose-600 hover:underline justify-self-start"
                  >
                    Xóa
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Ban mới tách (PTHT-TB Mục II.5) */}
        <div className="rounded-xl bg-slate-50/70 p-3 border border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#003B73]">
              Ban mới tách (Thưởng PTHT-TB Mục II.5: 30tr/ban mới + 200% × QLM-TB trong 12T)
            </span>
            <button type="button" onClick={handleAddSpunOffBm} className="btn-outline text-xs py-1 px-2">
              <Plus className="w-3 h-3" /> Thêm Ban mới tách
            </button>
          </div>
          {bm.spunOffBms.length === 0 ? (
            <p className="text-xs text-slate-400">Chưa có Ban mới tách.</p>
          ) : (
            bm.spunOffBms.map((sp) => (
              <div key={sp.id} className="grid grid-cols-1 sm:grid-cols-5 gap-2 mb-2 items-center">
                <input
                  type="text"
                  className="input-bvnt text-xs"
                  value={sp.name}
                  onChange={(e) =>
                    onUpdateBm({
                      spunOffBms: bm.spunOffBms.map((x) =>
                        x.id === sp.id ? { ...x, name: e.target.value } : x
                      ),
                    })
                  }
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={sp.isLaunchMonth}
                    onChange={(e) =>
                      onUpdateBm({
                        spunOffBms: bm.spunOffBms.map((x) =>
                          x.id === sp.id ? { ...x, isLaunchMonth: e.target.checked } : x
                        ),
                      })
                    }
                  />
                  Tháng tách ban (+30tr)
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  className="input-bvnt text-xs text-right font-mono"
                  value={sp.roleMonth}
                  onChange={(e) =>
                    onUpdateBm({
                      spunOffBms: bm.spunOffBms.map((x) =>
                        x.id === sp.id ? { ...x, roleMonth: Number(e.target.value) || 1 } : x
                      ),
                    })
                  }
                />
                <MoneyInput
                  value={sp.newBmBonus}
                  unitMode={settings.inputUnitMode}
                  className="text-xs"
                  onChange={(v) =>
                    onUpdateBm({
                      spunOffBms: bm.spunOffBms.map((x) =>
                        x.id === sp.id ? { ...x, newBmBonus: v } : x
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBm({
                      spunOffBms: bm.spunOffBms.filter((x) => x.id !== sp.id),
                    })
                  }
                  className="text-xs text-rose-600 hover:underline justify-self-start"
                >
                  Xóa
                </button>
              </div>
            ))
          )}
        </div>

        {/* Bảng 18 tháng BM Tuyển ngang (CV 3480) */}
        {bm.managerType === 'lateral' && (
          <div className="rounded-xl border border-[#D4AF37] bg-[#FBF5DF]/60 p-3.5 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowLateralTable((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-extrabold text-amber-950"
            >
              <span>
                BẢNG 18 THÁNG BM TUYỂN NGANG (CV 3480) — Đang xét Tháng {bmResult.roleMonth}
              </span>
              {showLateralTable ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {bmResult.roleMonth >= 1 && bmResult.roleMonth <= 18 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <ProgressBar
                  label={`Chỉ tiêu (i) QL năng động T${bmResult.roleMonth}`}
                  current={bmResult.divisionStandardActiveCount}
                  target={bmResult.lateralTargetHDC}
                  currentText={`${bmResult.divisionStandardActiveCount} HĐC`}
                  targetText={`${bmResult.lateralTargetHDC} HĐC`}
                  gapText={
                    bmResult.divisionStandardActiveCount >= bmResult.lateralTargetHDC
                      ? `Đạt 100% → Nhận đủ ${formatVND(bmResult.lateralBonusI)}`
                      : `Còn thiếu ${bmResult.lateralTargetHDC - bmResult.divisionStandardActiveCount} HĐC`
                  }
                  color="navy"
                  compact
                />
                <ProgressBar
                  label={`Chỉ tiêu (ii) Hiệu quả FYP T${bmResult.roleMonth} (Hệ số ${formatPercent(bmResult.lateralFactorII, 0)})`}
                  current={bmResult.divisionTotalFYP}
                  target={bmResult.lateralTargetFYP}
                  currentText={formatMillion(bmResult.divisionTotalFYP)}
                  targetText={formatMillion(bmResult.lateralTargetFYP)}
                  gapText={`Thù lao (ii) hiện đạt: ${formatVND(bmResult.lateralBonusII)}`}
                  color="gold"
                  compact
                />
                <ProgressBar
                  label={`Chỉ tiêu Số TN (UM) T${bmResult.roleMonth}${
                    bmResult.roleMonth === 9
                      ? ' — Thưởng (C) 20tr'
                      : bmResult.roleMonth === 18
                      ? ' — Thưởng (C) 40tr'
                      : ' (Thưởng C: T9/T18)'
                  }`}
                  current={bmResult.indirectUmResults.length}
                  target={bmResult.lateralTargetUM}
                  currentText={`${bmResult.indirectUmResults.length} TN`}
                  targetText={`${bmResult.lateralTargetUM} TN`}
                  gapText={
                    bmResult.indirectUmResults.length >= bmResult.lateralTargetUM
                      ? bmResult.lateralBonusC > 0
                        ? `Đạt chỉ tiêu → Nhận Thưởng (C): ${formatVND(bmResult.lateralBonusC)}`
                        : `Đạt mốc T${bmResult.roleMonth} (Thưởng C chi tại T9: 4 TN / T18: 8 TN)`
                      : `Còn thiếu ${bmResult.lateralTargetUM - bmResult.indirectUmResults.length} TN (UM) gián tiếp`
                  }
                  color="emerald"
                  compact
                />
              </div>
            )}

            {bmResult.roleMonth >= 3 && bmResult.roleMonth <= 18 && bmResult.roleMonth % 3 === 0 && (
              <div className="rounded-lg border border-amber-300 bg-white/90 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-amber-950">
                    Thù lao Bắt kịp chặng 3 tháng (T{bmResult.roleMonth - 2}–T{bmResult.roleMonth})
                  </span>
                  <span className="font-mono font-extrabold text-emerald-700">
                    Bắt kịp nhận thêm: +{formatVND(bmResult.lateralCatchUpBonus)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Lượt HĐC 2 tháng trước
                    </label>
                    <input
                      type="number"
                      min={0}
                      className="input-bvnt text-xs py-1 text-right font-mono"
                      value={bm.lateralCatchUp?.priorBlockActualHDC ?? 0}
                      onChange={(e) =>
                        onUpdateBm({
                          lateralCatchUp: {
                            priorBlockPaidI: bm.lateralCatchUp?.priorBlockPaidI ?? 0,
                            priorBlockPaidII: bm.lateralCatchUp?.priorBlockPaidII ?? 0,
                            priorBlockActualFYP: bm.lateralCatchUp?.priorBlockActualFYP ?? 0,
                            priorBlockActualHDC: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      FYP 2 tháng trước
                    </label>
                    <MoneyInput
                      value={bm.lateralCatchUp?.priorBlockActualFYP ?? 0}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        onUpdateBm({
                          lateralCatchUp: {
                            priorBlockPaidI: bm.lateralCatchUp?.priorBlockPaidI ?? 0,
                            priorBlockPaidII: bm.lateralCatchUp?.priorBlockPaidII ?? 0,
                            priorBlockActualHDC: bm.lateralCatchUp?.priorBlockActualHDC ?? 0,
                            priorBlockActualFYP: v,
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Đã nhận (i) 2 tháng trước
                    </label>
                    <MoneyInput
                      value={bm.lateralCatchUp?.priorBlockPaidI ?? 0}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        onUpdateBm({
                          lateralCatchUp: {
                            priorBlockPaidII: bm.lateralCatchUp?.priorBlockPaidII ?? 0,
                            priorBlockActualHDC: bm.lateralCatchUp?.priorBlockActualHDC ?? 0,
                            priorBlockActualFYP: bm.lateralCatchUp?.priorBlockActualFYP ?? 0,
                            priorBlockPaidI: v,
                          },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Đã nhận (ii) 2 tháng trước
                    </label>
                    <MoneyInput
                      value={bm.lateralCatchUp?.priorBlockPaidII ?? 0}
                      unitMode={settings.inputUnitMode}
                      className="text-xs py-1"
                      onChange={(v) =>
                        onUpdateBm({
                          lateralCatchUp: {
                            priorBlockPaidI: bm.lateralCatchUp?.priorBlockPaidI ?? 0,
                            priorBlockActualHDC: bm.lateralCatchUp?.priorBlockActualHDC ?? 0,
                            priorBlockActualFYP: bm.lateralCatchUp?.priorBlockActualFYP ?? 0,
                            priorBlockPaidII: v,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            {showLateralTable && (
              <div className="overflow-x-auto max-h-72 overflow-y-auto rounded-lg border border-amber-200/80 bg-white">
                <table className="w-full text-[11px] table-sticky">
                  <thead className="bg-amber-100/90 text-amber-950 sticky top-0 z-10">
                    <tr>
                      <th className="px-2.5 py-1.5 text-left">Tháng</th>
                      <th className="px-2.5 py-1.5 text-right">HĐC</th>
                      <th className="px-2.5 py-1.5 text-right">Mức (i)</th>
                      <th className="px-2.5 py-1.5 text-right">FYP Ban</th>
                      <th className="px-2.5 py-1.5 text-right">Mức (ii)</th>
                      <th className="px-2.5 py-1.5 text-center">Số TN</th>
                      <th className="px-2.5 py-1.5 text-right">Thưởng (C)</th>
                      <th className="px-2.5 py-1.5 text-center">PR15 (*)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-100">
                    {BM_LATERAL_TABLE.map((row) => (
                      <tr
                        key={row.month}
                        className={
                          row.month === bmResult.roleMonth
                            ? 'bg-[#003B73] text-white font-bold'
                            : ''
                        }
                      >
                        <td className="px-2.5 py-1.5">
                          T{row.month} {row.hasPr15Multiplier ? '(*)' : ''}
                        </td>
                        <td className="px-2.5 py-1.5 num-cell">{row.targetHDC}</td>
                        <td className="px-2.5 py-1.5 num-cell font-mono">{formatMillion(row.bonusI)}</td>
                        <td className="px-2.5 py-1.5 num-cell font-mono">{formatMillion(row.targetFYP)}</td>
                        <td className="px-2.5 py-1.5 num-cell font-mono">{formatMillion(row.bonusII)}</td>
                        <td className="px-2.5 py-1.5 text-center">{row.targetUM} TN</td>
                        <td className="px-2.5 py-1.5 num-cell font-mono">
                          {row.bonusC > 0 ? formatMillion(row.bonusC) : '—'}
                        </td>
                        <td className="px-2.5 py-1.5 text-center">
                          {row.hasPr15Multiplier ? 'Nhân PR15' : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cơ cấu Ban 2 phần + Cây phân cấp UM -> PUM -> TVV */}
      <div className="card-bvnt p-4 sm:p-6 space-y-5 border-slate-200/75">
        <h3 className="text-sm font-extrabold text-[#003B73]">
          Cơ cấu nhân sự &amp; Cây phân cấp Ban {bm.name}
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-2">
            <p className="text-xs font-bold text-[#003B73]">
              Phần 1: Nhóm trực tiếp của BM (PUM &amp; TVV trực tiếp)
            </p>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {pums.map((p) => (
                <label
                  key={p.id}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] cursor-pointer ${
                    bm.directPumIds.includes(p.id)
                      ? 'bg-[#E6F2FC] border-[#0072CE] text-[#003B73] font-semibold'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={bm.directPumIds.includes(p.id)}
                    onChange={() => toggleDirectPum(p.id)}
                  />
                  PUM {p.name}
                </label>
              ))}
              {tvvs.map((t) => (
                <label
                  key={t.id}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] cursor-pointer ${
                    bm.directTvvIds.includes(t.id)
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={bm.directTvvIds.includes(t.id)}
                    onChange={() => toggleDirectTvv(t.id)}
                  />
                  {t.name}
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-2">
            <p className="text-xs font-bold text-[#003B73]">
              Phần 2: Các Nhóm gián tiếp (Tích chọn các UM từ Tab 4)
            </p>
            <div className="flex flex-wrap gap-2">
              {ums.map((u) => {
                const checked = bm.indirectUmIds.includes(u.id);
                const r = umMap[u.id];
                return (
                  <label
                    key={u.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                      checked
                        ? 'bg-[#E6F2FC] border-[#0072CE] text-[#003B73] font-bold'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleIndirectUm(u.id)}
                    />
                    <span>UM {u.name}</span>
                    <span className="text-[10px] font-mono text-slate-500">
                      ({formatMillion(r?.groupTotalFYP ?? 0)} | {r?.groupStandardActiveCount ?? 0} HĐC)
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Cây phân cấp Nhóm trực tiếp BM & UM -> PUM -> TVV cùng Gross / Cấn trừ / Thực nhận Net */}
        <div className="space-y-2.5">
          {/* Nhóm trực tiếp của BM (nếu có PUM hoặc TVV trực tiếp) */}
          {(bmResult.directGroupResult.pumResults.length > 0 ||
            bmResult.directGroupResult.memberRows.length > 0) && (
            <div className="rounded-xl border border-emerald-200 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/90 px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    NHÓM TRỰC TIẾP BM
                  </span>
                  <span className="text-sm font-extrabold text-[#003B73]">{bm.name}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    {bmResult.directGroupResult.groupStandardActiveCount} HĐC • FYP{' '}
                    {formatMillion(bmResult.directGroupResult.groupTotalFYP)}
                  </span>
                </div>
                <div className="text-xs font-mono font-bold text-emerald-800">
                  Thù lao QL nhóm trực tiếp: {formatVND(bmResult.directGroupRoleIncome)}
                </div>
              </div>
              <div className="divide-y divide-slate-100 bg-white">
                {bmResult.directGroupResult.pumResults.map((p) => (
                  <div key={`bm_dir_pum_${p.pum.id}`} className="pl-6 sm:pl-9 pr-4 py-2 bg-slate-50/70">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[#0072CE] px-1.5 py-0.5 text-[10px] font-bold text-white">
                          PUM
                        </span>
                        <span className="font-bold text-slate-800">{p.pum.name}</span>
                        <span className="text-slate-500">
                          • {p.teamTvvs.length} TVV • FYP {formatMillion(p.teamTotalFYP)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono">
                        <span>Gross: {formatMillion(p.grossTotal)}</span>
                        <span className="text-rose-600">-{formatMillion(p.pitTax)}</span>
                        <span className="font-bold text-[#003B73]">Net: {formatVND(p.netIncome)}</span>
                      </div>
                    </div>
                    <div className="mt-2 pl-4 border-l-2 border-[#0072CE]/30 space-y-1">
                      {p.teamTvvs.map((t) => (
                        <div
                          key={t.tvv.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-0.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-700">{t.tvv.name}</span>
                            <span className="font-mono text-slate-400">({t.tvv.agentCode})</span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-slate-600">
                            <span>IP: {formatMillion(t.totalIP)}</span>
                            <span>Gross: {formatMillion(t.grossTotal)}</span>
                            <span className="text-rose-600">
                              {t.isDepositCompleted ? 'Đủ KQ' : `KQ -${formatMillion(t.depositDeductedThisPeriod)}`}
                            </span>
                            <span className="font-bold text-[#003B73]">Net: {formatVND(t.netIncome)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {bmResult.directGroupResult.memberRows
                  .filter((m) => !m.viaPumName)
                  .map((m) => {
                    const t = m.tvvResult;
                    return (
                      <div
                        key={`bm_dir_tvv_${t.tvv.id}`}
                        className="pl-6 sm:pl-9 pr-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            TVV trực tiếp
                          </span>
                          <span className="font-medium text-slate-700">{t.tvv.name}</span>
                          <span className="font-mono text-slate-400">({t.tvv.agentCode})</span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-slate-600">
                          <span>IP: {formatMillion(t.totalIP)}</span>
                          <span>Gross: {formatMillion(t.grossTotal)}</span>
                          <span className="text-rose-600">
                            {t.isDepositCompleted ? 'Đủ KQ' : `KQ -${formatMillion(t.depositDeductedThisPeriod)}`}
                          </span>
                          <span className="font-bold text-[#003B73]">Net: {formatVND(t.netIncome)}</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {bmResult.indirectUmResults.map((u) => {
            const isOpen = expandedUmIds[u.um.id] ?? true;
            const directTvvsUnderUm = u.memberRows.filter((m) => !m.viaPumName);
            return (
              <div key={u.um.id} className="rounded-xl border border-slate-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedUmIds((prev) => ({ ...prev, [u.um.id]: !isOpen }))
                  }
                  className="w-full flex flex-wrap items-center justify-between gap-2 bg-[#E6F2FC]/80 px-4 py-2.5 text-left hover:bg-[#E6F2FC] transition"
                >
                  <div className="flex items-center gap-2">
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-[#003B73]" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#003B73]" />
                    )}
                    <span className="rounded bg-[#003B73] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      UM
                    </span>
                    <span className="text-sm font-extrabold text-[#003B73]">{u.um.name}</span>
                    <span className="font-mono text-xs text-slate-500">({u.um.agentCode})</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0072CE]">
                      {u.groupStandardActiveCount} HĐC • FYP {formatMillion(u.groupTotalFYP)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono">
                    <span className="text-slate-600">Gross: {formatMillion(u.grossTotal)}</span>
                    <span className="text-rose-600">TNCN: -{formatMillion(u.pitTax)}</span>
                    <span className="font-extrabold text-[#003B73]">Net: {formatVND(u.netIncome)}</span>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteUm(u.um.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                          onDeleteUm(u.um.id);
                        }
                      }}
                      title={`Xóa UM ${u.um.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="divide-y divide-slate-100 bg-white">
                    {u.pumResults.map((p) => (
                      <div key={p.pum.id} className="pl-6 sm:pl-9 pr-4 py-2 bg-slate-50/70">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-[#0072CE] px-1.5 py-0.5 text-[10px] font-bold text-white">
                              PUM
                            </span>
                            <span className="font-bold text-slate-800">{p.pum.name}</span>
                            <span className="font-mono text-[11px] text-slate-500">({p.pum.agentCode})</span>
                            <span className="text-slate-500">
                              • {p.teamTvvs.length} TVV • FYP {formatMillion(p.teamTotalFYP)}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 font-mono">
                            <span>Gross: {formatMillion(p.grossTotal)}</span>
                            <span className="text-rose-600">-{formatMillion(p.pitTax)}</span>
                            <span className="font-bold text-[#003B73]">Net: {formatVND(p.netIncome)}</span>
                            <button
                              type="button"
                              onClick={() => onDeletePum(p.pum.id)}
                              title={`Xóa PUM ${p.pum.name}`}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {/* Các TVV thuộc PUM */}
                        <div className="mt-2 pl-4 border-l-2 border-[#0072CE]/30 space-y-1">
                          {p.teamTvvs.map((t) => (
                            <div
                              key={t.tvv.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-0.5"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-slate-700">{t.tvv.name}</span>
                                <span className="font-mono text-slate-400">({t.tvv.agentCode})</span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    t.isStandardActive
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {t.isStandardActive ? 'HĐC' : 'Chưa HĐC'}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 font-mono text-slate-600">
                                <span>IP: {formatMillion(t.totalIP)}</span>
                                <span>Gross: {formatMillion(t.grossTotal)}</span>
                                <span className="text-rose-600">
                                  {t.isDepositCompleted ? 'Đủ KQ' : `KQ -${formatMillion(t.depositDeductedThisPeriod)}`}
                                </span>
                                <span className="font-bold text-[#003B73]">
                                  Net: {formatVND(t.netIncome)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onDeleteTvv(t.tvv.id)}
                                  title={`Xóa TVV ${t.tvv.name}`}
                                  className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}

                    {/* TVV trực tiếp của UM (không qua PUM — bao gồm cả tân UM giả lập từ PUM trong What-If) */}
                    {directTvvsUnderUm.length > 0 && (
                      <div className="pl-6 sm:pl-9 pr-4 py-2 space-y-1 bg-white">
                        <div className="text-[11px] font-bold text-[#003B73] mb-1">
                          TVV trực tiếp của UM ({directTvvsUnderUm.length} TVV):
                        </div>
                        <div className="pl-4 border-l-2 border-emerald-400/50 space-y-1">
                          {directTvvsUnderUm.map((row) => {
                            const t = row.tvvResult;
                            return (
                              <div
                                key={t.tvv.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-0.5"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-medium text-slate-700">{t.tvv.name}</span>
                                  <span className="font-mono text-slate-400">({t.tvv.agentCode})</span>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                      t.isStandardActive
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {t.isStandardActive ? 'HĐC' : 'Chưa HĐC'}
                                  </span>
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">
                                    FYC {row.fycRatio === 1 ? '100%' : '70%'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 font-mono text-slate-600">
                                  <span>IP: {formatMillion(t.totalIP)}</span>
                                  <span>Gross: {formatMillion(t.grossTotal)}</span>
                                  <span className="text-rose-600">
                                    {t.isDepositCompleted ? 'Đủ KQ' : `KQ -${formatMillion(t.depositDeductedThisPeriod)}`}
                                  </span>
                                  <span className="font-bold text-[#003B73]">
                                    Net: {formatVND(t.netIncome)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {u.pumResults.length === 0 && directTvvsUnderUm.length === 0 && (
                      <div className="px-6 py-3 text-xs text-slate-400 italic">
                        Nhóm UM này hiện chưa gán PUM hoặc TVV trực tiếp nào.
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bảng kết quả thu nhập BM chi tiết */}
      <div className="card-bvnt p-4 sm:p-6 space-y-5 border-slate-200/75">
        <h3 className="text-sm font-extrabold text-[#003B73] flex items-center gap-2">
          <Award className="w-4 h-4 text-[#D4AF37]" />
          TỔNG HỢP THU NHẬP TRƯỞNG BAN (BM / TB)
        </h3>

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5">
            <div className="flex items-center gap-1.5 text-sm text-slate-700">
              1. Thù lao vai trò Quản lý Nhóm trực tiếp (5 khoản như UM)
              <FormulaTooltip note={bmResult.formulas.directGroup} />
            </div>
            <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
              {formatVND(bmResult.directGroupRoleIncome)}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5 bg-sky-50/40">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#003B73]">
              2. Thưởng Phát triển kinh doanh — TB ({formatPercent(bmResult.ptkdBmRate, 0)})
              <FormulaTooltip note={bmResult.formulas.ptkdBm} />
            </div>
            <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
              {formatVND(bmResult.ptkdBmBonus)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/70">
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-slate-700">
              <span>3. Thưởng Quý — TB (CV 3999 Mục II.2)</span>
              <FormulaTooltip note={bmResult.formulas.quarterlyBm} />
              <label className="ml-1 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 cursor-pointer hover:border-[#0072CE]">
                <input
                  type="checkbox"
                  checked={settings.includeQuarterly}
                  onChange={(e) => onUpdateSettings({ includeQuarterly: e.target.checked })}
                  className="rounded border-slate-300 text-[#0072CE]"
                />
                {settings.includeQuarterly ? 'Đang cộng Gross' : 'Tham khảo (tích để cộng)'}
              </label>
            </div>
            <span
              className={`num-cell font-mono font-bold text-sm ${
                settings.includeQuarterly ? 'text-[#003B73]' : 'text-slate-600'
              }`}
            >
              {formatVND(bmResult.quarterlyBmBonus)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/70">
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-slate-700">
              <span>4. Thưởng Năm — TB (CV 3999 Mục II.3)</span>
              <FormulaTooltip note={bmResult.formulas.annualBm} />
              <label className="ml-1 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 cursor-pointer hover:border-[#0072CE]">
                <input
                  type="checkbox"
                  checked={settings.includeAnnual}
                  onChange={(e) => onUpdateSettings({ includeAnnual: e.target.checked })}
                  className="rounded border-slate-300 text-[#0072CE]"
                />
                {settings.includeAnnual ? 'Đang cộng Gross' : 'Tham khảo (tích để cộng)'}
              </label>
            </div>
            <span
              className={`num-cell font-mono font-bold text-sm ${
                settings.includeAnnual ? 'text-[#003B73]' : 'text-slate-600'
              }`}
            >
              {formatVND(bmResult.annualBmBonus)}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5">
            <div className="flex items-center gap-1.5 text-sm text-slate-700">
              5. Thưởng Quản lý mới — TB (Hàng tháng + Bứt phá chặng; chỉ BM Nội bộ)
              <FormulaTooltip note={bmResult.formulas.newBm} />
            </div>
            <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
              {formatVND(bmResult.newBmMonthlyBonus + bmResult.newBmBreakthroughBonus)}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5">
            <div className="flex items-center gap-1.5 text-sm text-slate-700">
              6. Thưởng Phát triển hệ thống — TB (Mục II.5)
              <FormulaTooltip note={bmResult.formulas.systemDevBm} />
            </div>
            <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
              {formatVND(bmResult.systemDevBmBonus)}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-2.5 bg-[#FBF5DF]/40">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#003B73]">
              7. Thù lao An tâm gắn bó — BM Tuyển ngang (CV 3480 — T{bmResult.roleMonth})
              <FormulaTooltip note={bmResult.formulas.lateralBm} />
            </div>
            <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
              {formatVND(bmResult.lateralFinalA)}
            </span>
          </div>
          <div className="px-4 py-3 bg-[#FBF5DF]/60">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-amber-900">
                8. Thưởng thêm ngắn hạn (Memo BM)
              </span>
              <span className="num-cell font-mono font-bold text-sm text-amber-900">
                {formatVND(bmResult.memoCashTotal)}
              </span>
            </div>
            {bmResult.memoAwards.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {bmResult.memoAwards.map((a) => (
                  <div
                    key={a.memoId}
                    className="flex items-start justify-between gap-2 text-xs text-amber-950/90"
                  >
                    <div className="flex items-start gap-1.5 min-w-0">
                      <span className="leading-snug">
                        • <strong>{a.docNumber}</strong>: {a.detail}
                      </span>
                      <FormulaTooltip note={a.formulaNote} className="shrink-0 mt-0.5" />
                    </div>
                    {a.cashAmount > 0 && (
                      <span className="font-mono font-semibold shrink-0 text-amber-950">
                        {formatVND(a.cashAmount)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {bmResult.memoGifts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {bmResult.memoGifts.map((g, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-bold text-amber-950"
                  >
                    <Gift className="w-3 h-3" /> {g}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-gradient-to-r from-[#002850] to-[#00498D] p-5 text-white grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <div>
            <div className="text-xs text-sky-200">Tổng thu nhập trước thuế (Gross)</div>
            <div className="font-mono text-xl font-bold">{formatVND(bmResult.grossTotal)}</div>
          </div>
          <div>
            <div className="text-xs text-rose-200 flex items-center gap-1">
              Khấu trừ Thuế TNCN (10%)
              <FormulaTooltip note={bmResult.formulas.pitTax} />
            </div>
            <div className="font-mono text-xl font-bold text-rose-300">
              - {formatVND(bmResult.pitTax)}
            </div>
          </div>
          <div className="sm:text-right border-t sm:border-t-0 sm:border-l border-white/20 pt-3 sm:pt-0 sm:pl-4">
            <div className="text-xs font-bold text-[#FDE68A]">THỰC NHẬN TRƯỞNG BAN (NET)</div>
            <div className="font-mono text-2xl sm:text-3xl font-extrabold text-[#FDE047]">
              {formatVND(bmResult.netIncome)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
