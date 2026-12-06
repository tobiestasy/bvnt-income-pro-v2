import React, { useMemo, useState } from 'react';
import {
  Award,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Gift,
  PenLine,
  Plus,
  Receipt,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AgentTVV,
  AppSettings,
  CV3003Rank,
  ManagerPUM,
  ManagerUM,
  MemoProgram,
  PumCalculationResult,
  TvvCalculationResult,
  UmCalculationResult,
} from '../../types/bvnt';
import {
  formatMillion,
  formatPercent,
  formatVND,
  generateId,
} from '../../utils/format';
import { UM_LATERAL_TABLE } from '../../utils/policyEngine';
import { buildUmMilestones } from '../../utils/milestoneReminders';
import { FormulaTooltip } from '../common/FormulaTooltip';
import { MilestoneReminderPanel } from '../common/MilestoneReminderPanel';
import { MoneyInput } from '../common/MoneyInput';
import { ProgressBar } from '../common/ProgressBar';

interface UmTabProps {
  ums: ManagerUM[];
  umMap: Record<string, UmCalculationResult>;
  pums: ManagerPUM[];
  pumMap: Record<string, PumCalculationResult>;
  tvvs: AgentTVV[];
  tvvMap: Record<string, TvvCalculationResult>;
  memos: MemoProgram[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddUm: (um: ManagerUM) => void;
  onOpenAddAgent: (presetRole?: 'TVV' | 'PUM' | 'UM', presetRecruiterId?: string) => void;
  onUpdateUm: (id: string, patch: Partial<ManagerUM>) => void;
  onDeleteUm: (id: string) => void;
  onDeletePum: (id: string) => void;
  onDeleteTvv: (id: string) => void;
  onOpenPayslip: (res: UmCalculationResult) => void;
}

export const UmTab: React.FC<UmTabProps> = ({
  ums,
  umMap,
  pums,
  pumMap,
  tvvs,
  memos,
  settings,
  onUpdateSettings,
  onOpenAddAgent,
  onUpdateUm,
  onDeleteUm,
  onDeletePum,
  onDeleteTvv,
  onOpenPayslip,
}) => {
  const [selectedId, setSelectedId] = useState<string>(ums[0]?.id ?? '');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [quickEditUmId, setQuickEditUmId] = useState<string | null>(null);
  const [quickDraft, setQuickDraft] = useState<{
    startDate: string;
    roleEffectiveDate: string;
    managerType: 'internal' | 'lateral';
    pr15Group: number;
    tltpQuarterGroup: number;
  }>({
    startDate: '',
    roleEffectiveDate: '',
    managerType: 'internal',
    pr15Group: 85,
    tltpQuarterGroup: 85,
  });

  const activeId = ums.some((u) => u.id === selectedId) ? selectedId : ums[0]?.id ?? '';
  const selectedUm = ums.find((u) => u.id === activeId);
  const selectedRes = activeId ? umMap[activeId] : undefined;
  const umMilestones = useMemo(
    () => (selectedRes ? buildUmMilestones(selectedRes, memos, settings) : []),
    [selectedRes, memos, settings]
  );

  /** Mở form sửa nhanh thông số UM (ngày, loại hình, PR15, TLTP) ngay trên thẻ. */
  const openQuickEdit = (um: ManagerUM) => {
    setQuickEditUmId(um.id);
    setQuickDraft({
      startDate: um.startDate,
      roleEffectiveDate: um.roleEffectiveDate,
      managerType: um.managerType,
      pr15Group: um.pr15Group,
      tltpQuarterGroup: um.tltpQuarterGroup,
    });
  };

  /** Lưu nhanh các thông số UM vừa chỉnh sửa. */
  const saveQuickEdit = (umId: string) => {
    onUpdateUm(umId, {
      startDate: quickDraft.startDate,
      roleEffectiveDate: quickDraft.roleEffectiveDate,
      managerType: quickDraft.managerType,
      pr15Group: quickDraft.pr15Group,
      tltpQuarterGroup: quickDraft.tltpQuarterGroup,
    });
    setQuickEditUmId(null);
  };

  /** Hủy sửa nhanh thông số UM. */
  const cancelQuickEdit = () => {
    setQuickEditUmId(null);
  };

  const handleQuickEditKeyDown = (e: React.KeyboardEvent, umId: string) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveQuickEdit(umId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelQuickEdit();
    }
  };

  const togglePum = (um: ManagerUM, pumId: string) => {
    const exists = um.pumIds.includes(pumId);
    onUpdateUm(um.id, {
      pumIds: exists ? um.pumIds.filter((id) => id !== pumId) : [...um.pumIds, pumId],
    });
  };

  const toggleDirectTvv = (um: ManagerUM, tvvId: string) => {
    const exists = um.directTvvIds.includes(tvvId);
    onUpdateUm(um.id, {
      directTvvIds: exists
        ? um.directTvvIds.filter((id) => id !== tvvId)
        : [...um.directTvvIds, tvvId],
    });
  };

  const handleAddSpunOff = (um: ManagerUM) => {
    onUpdateUm(um.id, {
      spunOffUms: [
        ...um.spunOffUms,
        {
          id: generateId('spin'),
          name: `TN mới tách ${um.spunOffUms.length + 1}`,
          roleMonth: 1,
          newManagerBonus: 5_000_000,
        },
      ],
    });
  };

  const handleAddPersonalContract = (um: ManagerUM) => {
    const mStr = String(settings.evalMonth).padStart(2, '0');
    onUpdateUm(um.id, {
      personalContracts: [
        ...(um.personalContracts || []),
        {
          id: generateId('um_pc'),
          customerName: 'KH Cá nhân UM',
          ip: 15_000_000,
          fyp: 15_000_000,
          afyp: 15_000_000,
          commissionRate: 35,
          totalPremium: 15_000_000,
          submitDate: `${settings.evalYear}-${mStr}-10`,
        },
      ],
    });
  };

  const forceDevMemo = memos.find(
    (m) =>
      m.enabled &&
      (m.builtInKey === 'cv_3176' ||
        m.builtInKey === 'cv_2857' ||
        Boolean(m.forceDevPerTvvConfig))
  );
  const forceDevDocLabel = forceDevMemo
    ? forceDevMemo.docNumber.split('/')[0].trim()
    : 'CV 3176';

  const getNextUmFypTarget = (fyp: number) => {
    if (fyp < 50_000_000) return { target: 50_000_000, label: 'Mốc PTKD-TN 50 trđ' };
    if (fyp < 100_000_000) {
      return {
        target: 100_000_000,
        label: forceDevMemo
          ? `Mốc PTKD-TN & ${forceDevDocLabel} 100 trđ`
          : 'Mốc PTKD-TN 100 trđ',
      };
    }
    if (fyp < 200_000_000) {
      return {
        target: 200_000_000,
        label: forceDevMemo
          ? `Mốc PTKD-TN & ${forceDevDocLabel} 200 trđ`
          : 'Mốc PTKD-TN 200 trđ',
      };
    }
    if (forceDevMemo && fyp < 300_000_000) {
      return { target: 300_000_000, label: `Mốc ${forceDevDocLabel} 300 trđ (+9tr)` };
    }
    if (fyp < 400_000_000) return { target: 400_000_000, label: 'Mốc PTKD-TN tối đa 30% (400 trđ)' };
    if (forceDevMemo) {
      return {
        target: 450_000_000,
        label: `Mốc ${forceDevDocLabel} Đỉnh cao 3,5% IP (450 trđ)`,
      };
    }
    return { target: 400_000_000, label: 'Mốc PTKD-TN tối đa 30% (400 trđ)' };
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#003B73]">
            Trưởng nhóm (UM / TN) — CV 3998 &amp; Tuyển ngang CV 3482
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tự động phân tách FYC 100% &amp; FYC 70%, tính Tuyển luyện, PTKD-TN, Quý/Năm, Quản lý
            mới, PTHT &amp; Tuyển ngang
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedUm && (
            <button
              type="button"
              onClick={() => onOpenAddAgent('TVV', selectedUm.id)}
              className="btn-blue text-xs"
            >
              <UserPlus className="w-4 h-4" />
              + Tuyển TVV vào nhóm {selectedUm.name}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenAddAgent('UM')}
            className="btn-gold text-xs"
          >
            <UserPlus className="w-4 h-4" />
            + Thêm Đại lý / UM mới
          </button>
        </div>
      </div>

      {/* Chọn nhanh UM */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {ums.map((u) => {
          const r = umMap[u.id];
          const active = u.id === activeId;
          const isEditing = quickEditUmId === u.id;
          return (
            <div
              key={u.id}
              onClick={() => setSelectedId(u.id)}
              className={`cursor-pointer text-left rounded-xl p-4 sm:p-5 border transition ${
                active
                  ? 'bg-[#E6F2FC]/90 border-[#0072CE] shadow-sm'
                  : 'bg-white border-slate-200/75 hover:bg-slate-50/80 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#003B73] truncate">{u.name}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {u.agentCode} • T{r?.roleMonth ?? 0} chức vụ
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      u.managerType === 'lateral'
                        ? 'bg-[#FBF5DF] text-amber-900 border border-[#D4AF37]/80'
                        : 'bg-sky-100 text-[#003B73]'
                    }`}
                  >
                    {u.managerType === 'lateral' ? 'Tuyển ngang' : 'Nội bộ'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isEditing) cancelQuickEdit();
                      else openQuickEdit(u);
                    }}
                    title="Sửa nhanh thông số UM"
                    className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-semibold transition ${
                      isEditing
                        ? 'bg-[#0072CE] text-white'
                        : 'text-slate-500 hover:bg-sky-100 hover:text-[#003B73]'
                    }`}
                  >
                    <PenLine className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteUm(u.id);
                    }}
                    title={`Xóa UM ${u.name}`}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {isEditing ? (
                <div
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => handleQuickEditKeyDown(e, u.id)}
                  className="mt-3 pt-3 border-t border-slate-200/80 space-y-2"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Ngày bắt đầu
                      </label>
                      <input
                        type="date"
                        autoFocus
                        className="input-bvnt text-xs py-1 px-2"
                        value={quickDraft.startDate}
                        onChange={(e) =>
                          setQuickDraft((d) => ({ ...d, startDate: e.target.value }))
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Hiệu lực UM
                      </label>
                      <input
                        type="date"
                        className="input-bvnt text-xs py-1 px-2"
                        value={quickDraft.roleEffectiveDate}
                        onChange={(e) =>
                          setQuickDraft((d) => ({ ...d, roleEffectiveDate: e.target.value }))
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        PR15 nhóm (%)
                      </label>
                      <input
                        type="number"
                        className="input-bvnt text-xs py-1 px-2 text-right font-mono tabular-nums"
                        value={quickDraft.pr15Group}
                        onChange={(e) =>
                          setQuickDraft((d) => ({ ...d, pr15Group: Number(e.target.value) || 0 }))
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        TLTP quý (%)
                      </label>
                      <input
                        type="number"
                        className="input-bvnt text-xs py-1 px-2 text-right font-mono tabular-nums"
                        value={quickDraft.tltpQuarterGroup}
                        onChange={(e) =>
                          setQuickDraft((d) => ({
                            ...d,
                            tltpQuarterGroup: Number(e.target.value) || 0,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <select
                      className="input-bvnt text-xs py-1 px-2 flex-1"
                      value={quickDraft.managerType}
                      onChange={(e) =>
                        setQuickDraft((d) => ({
                          ...d,
                          managerType: e.target.value as 'internal' | 'lateral',
                        }))
                      }
                    >
                      <option value="internal">Nội bộ (CV 3998)</option>
                      <option value="lateral">Tuyển ngang (CV 3482)</option>
                    </select>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => saveQuickEdit(u.id)}
                        title="Lưu (Enter)"
                        className="rounded-lg bg-[#003B73] text-white p-1.5 hover:bg-[#002850] transition"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={cancelQuickEdit}
                        title="Hủy (Esc)"
                        className="rounded-lg border border-slate-200 bg-white text-slate-600 p-1.5 hover:bg-slate-100 transition"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400">Nhấn Enter để lưu • Esc để hủy</p>
                </div>
              ) : (
                <div className="mt-3 pt-3 border-t border-slate-200/70 grid grid-cols-2 gap-2 items-end">
                  <div>
                    <div className="text-[10px] text-slate-500">
                      Tổng IP ({r?.groupStandardActiveCount ?? 0} HĐC)
                    </div>
                    <div className="font-mono tabular-nums text-sm font-bold text-[#0072CE]">
                      {formatMillion(r?.groupTotalIP ?? 0)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-slate-500">Thực nhận (Net)</div>
                    <div className="font-mono tabular-nums text-base font-extrabold text-[#003B73]">
                      {formatMillion(r?.netIncome ?? 0)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {selectedUm && selectedRes ? (
        <div className="space-y-6">
          {/* Thẻ KPI tổng quan UM */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
              <div className="text-[11px] font-semibold text-slate-500">Tổng IP nhóm UM</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#0072CE]">
                {formatMillion(selectedRes.groupTotalIP)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                FYP: {formatMillion(selectedRes.groupTotalFYP)} • {selectedRes.groupStandardActiveCount} HĐC
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
              <div className="text-[11px] font-semibold text-slate-500">PTKD-TN &amp; Chất lượng</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#003B73]">
                {formatPercent(selectedRes.ptkdRate, 0)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                PR15: {selectedUm.pr15Group}% • TLTP: {selectedUm.tltpQuarterGroup}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
              <div className="text-[11px] font-semibold text-slate-500">Thu nhập Gross UM</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-slate-800">
                {formatVND(selectedRes.grossTotal)}
              </div>
              <div className="text-[11px] text-rose-600 mt-0.5 tabular-nums">
                Thuế TNCN 10%: -{formatVND(selectedRes.pitTax)}
              </div>
            </div>
            <div className="rounded-xl border border-[#0072CE]/30 bg-gradient-to-br from-[#002850] to-[#00498D] p-4 text-white shadow-sm">
              <div className="text-[11px] font-bold text-[#FDE68A]">THỰC NHẬN UM (NET)</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#FDE047]">
                {formatVND(selectedRes.netIncome)}
              </div>
              <div className="text-[11px] text-sky-200 mt-0.5">
                Tháng chức vụ T{selectedRes.roleMonth} •{' '}
                {selectedUm.managerType === 'lateral' ? 'Tuyển ngang' : 'Nội bộ'}
              </div>
            </div>
          </div>

          {/* Thẻ nhắc nhở nổi bật cho UM */}
          <MilestoneReminderPanel
            reminders={umMilestones}
            title={`Nhắc nhở mốc thưởng & Memo tiếp theo — UM ${selectedUm.name}`}
          />
          {/* Hồ sơ UM */}
          <div className="card-bvnt p-4 sm:p-6 space-y-5 border-slate-200/75">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-[#003B73] flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[#0072CE]" />
                  Trưởng nhóm: {selectedUm.name} ({selectedUm.agentCode})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tháng chức vụ UM: <strong>Tháng {selectedRes.roleMonth}</strong> • Tỷ lệ PTKD-TN
                  hiện tại: <strong className="text-[#0072CE]">{formatPercent(selectedRes.ptkdRate, 0)}</strong> •{' '}
                  {selectedRes.directRecruitedNewHdcCount} TVVm HĐC trực tiếp tuyển
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenPayslip(selectedRes)}
                  className="btn-gold text-xs py-1.5"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Xuất phiếu Zalo
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteUm(selectedUm.id)}
                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tên UM</label>
                <input
                  type="text"
                  className="input-bvnt"
                  value={selectedUm.name}
                  onChange={(e) => onUpdateUm(selectedUm.id, { name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mã đại lý</label>
                <input
                  type="text"
                  className="input-bvnt font-mono"
                  value={selectedUm.agentCode}
                  onChange={(e) => onUpdateUm(selectedUm.id, { agentCode: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ngày bắt đầu làm việc
                </label>
                <input
                  type="date"
                  className="input-bvnt"
                  value={selectedUm.startDate}
                  onChange={(e) => onUpdateUm(selectedUm.id, { startDate: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ngày hiệu lực UM
                </label>
                <input
                  type="date"
                  className="input-bvnt"
                  value={selectedUm.roleEffectiveDate}
                  onChange={(e) => onUpdateUm(selectedUm.id, { roleEffectiveDate: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Loại hình UM</label>
                <select
                  className="input-bvnt"
                  value={selectedUm.managerType}
                  onChange={(e) =>
                    onUpdateUm(selectedUm.id, {
                      managerType: e.target.value as 'internal' | 'lateral',
                    })
                  }
                >
                  <option value="internal">Nội bộ (CV 3998)</option>
                  <option value="lateral">Tuyển ngang UM (CV 3482)</option>
                </select>
              </div>
            </div>

            {/* Chỉ số chất lượng nhóm */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 rounded-xl bg-slate-50 p-3.5 border border-slate-200">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  PR15 nhóm (%)
                </label>
                <input
                  type="number"
                  className="input-bvnt text-right font-mono"
                  value={selectedUm.pr15Group}
                  onChange={(e) =>
                    onUpdateUm(selectedUm.id, { pr15Group: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  TLTP quý (%)
                </label>
                <input
                  type="number"
                  className="input-bvnt text-right font-mono"
                  value={selectedUm.tltpQuarterGroup}
                  onChange={(e) =>
                    onUpdateUm(selectedUm.id, { tltpQuarterGroup: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Phí thực thu quý
                </label>
                <MoneyInput
                  value={selectedUm.quarterCollectedPremiumGroup}
                  unitMode={settings.inputUnitMode}
                  onChange={(v) => onUpdateUm(selectedUm.id, { quarterCollectedPremiumGroup: v })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Số quý đạt (0–4)
                </label>
                <input
                  type="number"
                  min={0}
                  max={4}
                  className="input-bvnt text-right font-mono"
                  value={selectedUm.quartersAchievedInYear}
                  onChange={(e) =>
                    onUpdateUm(selectedUm.id, {
                      quartersAchievedInYear: Math.min(4, Math.max(0, Number(e.target.value) || 0)),
                    })
                  }
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Xếp hạng dự kiến CV 3003 (Q4)
                </label>
                <select
                  className="input-bvnt text-xs"
                  value={selectedUm.cv3003Rank ?? 'none'}
                  onChange={(e) =>
                    onUpdateUm(selectedUm.id, { cv3003Rank: e.target.value as CV3003Rank })
                  }
                >
                  <option value="none">Không chọn</option>
                  <option value="top1_project">Top 1 toàn Dự án (5tr, IP&gt;=200tr)</option>
                  <option value="top1_ttkd">Top 1 TTKD (3tr, IP&gt;=150tr)</option>
                  <option value="top2_ttkd">Top 2 TTKD (2tr, IP&gt;=150tr)</option>
                  <option value="top3_ttkd">Top 3 TTKD (1tr, IP&gt;=150tr)</option>
                </select>
              </div>
            </div>

            {/* Mở rộng: Quý trước, Vinh danh TN mới, PTHT TN mới tách nhóm */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-bold text-[#003B73] hover:bg-slate-100 transition"
              >
                <span>Cấu hình nâng cao: Tích lũy Quý/Năm, Vinh danh TN mới &amp; TN mới tách nhóm (PTHT)</span>
                {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {showAdvanced && (
                <div className="mt-3 space-y-3 rounded-xl bg-slate-50/70 p-3.5 border border-slate-200">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        FYP nhóm các tháng trước trong Quý
                      </label>
                      <MoneyInput
                        value={selectedUm.quarterPriorGroupFYP}
                        unitMode={settings.inputUnitMode}
                        onChange={(v) => onUpdateUm(selectedUm.id, { quarterPriorGroupFYP: v })}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        FYC nhóm các tháng trước trong Quý
                      </label>
                      <MoneyInput
                        value={selectedUm.quarterPriorGroupFYC}
                        unitMode={settings.inputUnitMode}
                        onChange={(v) => onUpdateUm(selectedUm.id, { quarterPriorGroupFYC: v })}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        FYP nhóm cả năm 2026
                      </label>
                      <MoneyInput
                        value={selectedUm.annualGroupFYP}
                        unitMode={settings.inputUnitMode}
                        onChange={(v) => onUpdateUm(selectedUm.id, { annualGroupFYP: v })}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Lượt HĐ nhóm các tháng trước Quý
                      </label>
                      <input
                        type="number"
                        min={0}
                        className="input-bvnt text-right font-mono"
                        value={selectedUm.quarterPriorActiveTurns}
                        onChange={(e) =>
                          onUpdateUm(selectedUm.id, {
                            quarterPriorActiveTurns: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        TVVm HĐC trực tiếp các tháng trước Quý
                      </label>
                      <input
                        type="number"
                        min={0}
                        className="input-bvnt text-right font-mono"
                        value={selectedUm.quarterPriorDirectNewHDC}
                        onChange={(e) =>
                          onUpdateUm(selectedUm.id, {
                            quarterPriorDirectNewHDC: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Thâm niên TTN khi lên TN (tháng)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        className="input-bvnt text-right font-mono"
                        value={selectedUm.pumTenureAtPromotion ?? 6}
                        onChange={(e) =>
                          onUpdateUm(selectedUm.id, {
                            pumTenureAtPromotion: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        TVVm HĐC xét Vinh danh (để trống = tự đếm)
                      </label>
                      <input
                        type="number"
                        min={0}
                        placeholder={`${selectedRes.directRecruitedNewHdcCount}`}
                        className="input-bvnt text-right font-mono"
                        value={selectedUm.honorNewHdcOverride ?? ''}
                        onChange={(e) =>
                          onUpdateUm(selectedUm.id, {
                            honorNewHdcOverride:
                              e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                      />
                    </div>
                    <div className="flex flex-col justify-center gap-2 pt-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedUm.newlyPromotedInQuarter}
                          onChange={(e) =>
                            onUpdateUm(selectedUm.id, { newlyPromotedInQuarter: e.target.checked })
                          }
                        />
                        Mới thăng tiến trong quý (miễn 6 lượt HĐ)
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedUm.isHonorMonth)}
                          onChange={(e) =>
                            onUpdateUm(selectedUm.id, { isHonorMonth: e.target.checked })
                          }
                        />
                        Bật tháng Vinh danh TN mới (Mục II.5)
                      </label>
                    </div>
                  </div>

                  {/* Bán hàng cá nhân UM (tùy chọn) */}
                  <div className="border-t border-slate-200 pt-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-[#003B73]">
                        Bán hàng cá nhân của UM ({(selectedUm.personalContracts || []).length} HĐ — không tính vào PTKD-TN)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddPersonalContract(selectedUm)}
                        className="btn-outline text-xs py-1 px-2"
                      >
                        <Plus className="w-3 h-3" /> Thêm HĐ cá nhân
                      </button>
                    </div>
                    {(selectedUm.personalContracts || []).map((pc) => (
                      <div key={pc.id} className="flex items-center gap-2 mb-1.5">
                        <div className="w-44">
                          <MoneyInput
                            value={pc.fyp}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdateUm(selectedUm.id, {
                                personalContracts: (selectedUm.personalContracts || []).map((x) =>
                                  x.id === pc.id ? { ...x, ip: v, fyp: v, afyp: v, totalPremium: v } : x
                                ),
                              })
                            }
                          />
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={60}
                          className="input-bvnt w-20 text-xs py-1 text-right font-mono"
                          value={pc.commissionRate}
                          onChange={(e) =>
                            onUpdateUm(selectedUm.id, {
                              personalContracts: (selectedUm.personalContracts || []).map((x) =>
                                x.id === pc.id
                                  ? { ...x, commissionRate: Math.max(0, Number(e.target.value) || 0) }
                                  : x
                              ),
                            })
                          }
                        />
                        <span className="text-xs text-slate-500">% HH</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateUm(selectedUm.id, {
                              personalContracts: (selectedUm.personalContracts || []).filter(
                                (x) => x.id !== pc.id
                              ),
                            })
                          }
                          className="text-xs text-rose-600 hover:underline"
                        >
                          Xóa
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* TN mới tách nhóm (Mục II.7) */}
                  <div className="border-t border-slate-200 pt-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-[#003B73]">
                        TN mới tách nhóm (Thưởng PTHT — Mục II.7: T1–T6 200%, T7–T12 150%)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddSpunOff(selectedUm)}
                        className="btn-outline text-xs py-1 px-2"
                      >
                        <Plus className="w-3 h-3" /> Thêm TN tách nhóm
                      </button>
                    </div>
                    {selectedUm.spunOffUms.map((sp) => (
                      <div key={sp.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-2 items-center">
                        <input
                          type="text"
                          className="input-bvnt text-xs"
                          value={sp.name}
                          onChange={(e) =>
                            onUpdateUm(selectedUm.id, {
                              spunOffUms: selectedUm.spunOffUms.map((x) =>
                                x.id === sp.id ? { ...x, name: e.target.value } : x
                              ),
                            })
                          }
                        />
                        <input
                          type="number"
                          min={1}
                          max={12}
                          className="input-bvnt text-xs text-right font-mono"
                          value={sp.roleMonth}
                          placeholder="Tháng chức vụ (1-12)"
                          onChange={(e) =>
                            onUpdateUm(selectedUm.id, {
                              spunOffUms: selectedUm.spunOffUms.map((x) =>
                                x.id === sp.id ? { ...x, roleMonth: Number(e.target.value) || 1 } : x
                              ),
                            })
                          }
                        />
                        <MoneyInput
                          value={sp.newManagerBonus}
                          unitMode={settings.inputUnitMode}
                          className="text-xs"
                          onChange={(v) =>
                            onUpdateUm(selectedUm.id, {
                              spunOffUms: selectedUm.spunOffUms.map((x) =>
                                x.id === sp.id ? { ...x, newManagerBonus: v } : x
                              ),
                            })
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateUm(selectedUm.id, {
                              spunOffUms: selectedUm.spunOffUms.filter((x) => x.id !== sp.id),
                            })
                          }
                          className="text-xs text-rose-600 hover:underline justify-self-start"
                        >
                          Xóa
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Bảng 9 tháng UM Tuyển ngang khi chọn Lateral */}
            {selectedUm.managerType === 'lateral' && (
              <div className="rounded-xl border border-[#D4AF37] bg-[#FBF5DF]/60 p-3.5 space-y-2.5">
                <p className="text-xs font-extrabold text-amber-900">
                  BẢNG THÙ LAO AN TÂM GẮN BÓ — UM TUYỂN NGANG (CV 3482 — 9 THÁNG ĐẦU)
                </p>

                {selectedRes.roleMonth >= 1 && selectedRes.roleMonth <= 9 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <ProgressBar
                      label={`Chỉ tiêu (i) QL năng động T${selectedRes.roleMonth}`}
                      current={selectedRes.groupStandardActiveCount}
                      target={selectedRes.lateralTargetHDC}
                      currentText={`${selectedRes.groupStandardActiveCount} HĐC`}
                      targetText={`${selectedRes.lateralTargetHDC} HĐC`}
                      gapText={
                        selectedRes.groupStandardActiveCount >= selectedRes.lateralTargetHDC
                          ? `Đạt 100% → Nhận đủ ${formatVND(selectedRes.lateralBonusI)}`
                          : `Còn thiếu ${selectedRes.lateralTargetHDC - selectedRes.groupStandardActiveCount} HĐC`
                      }
                      color="navy"
                      compact
                    />
                    <ProgressBar
                      label={`Chỉ tiêu (ii) Hiệu quả FYP T${selectedRes.roleMonth} (Hệ số ${formatPercent(selectedRes.lateralFactorII, 0)})`}
                      current={selectedRes.groupTotalFYP}
                      target={selectedRes.lateralTargetFYP}
                      currentText={formatMillion(selectedRes.groupTotalFYP)}
                      targetText={formatMillion(selectedRes.lateralTargetFYP)}
                      gapText={`Thù lao (ii) hiện đạt: ${formatVND(selectedRes.lateralBonusII)}`}
                      color="gold"
                      compact
                    />
                  </div>
                )}

                {selectedRes.roleMonth >= 3 &&
                  selectedRes.roleMonth <= 9 &&
                  selectedRes.roleMonth % 3 === 0 && (
                    <div className="rounded-lg border border-amber-300 bg-white/90 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-amber-950">
                          Thù lao Bắt kịp chặng 3 tháng (T{selectedRes.roleMonth - 2}–T{selectedRes.roleMonth})
                        </span>
                        <span className="font-mono font-extrabold text-emerald-700">
                          Bắt kịp nhận thêm: +{formatVND(selectedRes.lateralCatchUpBonus)}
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
                            value={selectedUm.lateralCatchUp?.priorBlockActualHDC ?? 0}
                            onChange={(e) =>
                              onUpdateUm(selectedUm.id, {
                                lateralCatchUp: {
                                  priorBlockPaidI: selectedUm.lateralCatchUp?.priorBlockPaidI ?? 0,
                                  priorBlockPaidII: selectedUm.lateralCatchUp?.priorBlockPaidII ?? 0,
                                  priorBlockActualFYP: selectedUm.lateralCatchUp?.priorBlockActualFYP ?? 0,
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
                            value={selectedUm.lateralCatchUp?.priorBlockActualFYP ?? 0}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdateUm(selectedUm.id, {
                                lateralCatchUp: {
                                  priorBlockPaidI: selectedUm.lateralCatchUp?.priorBlockPaidI ?? 0,
                                  priorBlockPaidII: selectedUm.lateralCatchUp?.priorBlockPaidII ?? 0,
                                  priorBlockActualHDC: selectedUm.lateralCatchUp?.priorBlockActualHDC ?? 0,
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
                            value={selectedUm.lateralCatchUp?.priorBlockPaidI ?? 0}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdateUm(selectedUm.id, {
                                lateralCatchUp: {
                                  priorBlockPaidII: selectedUm.lateralCatchUp?.priorBlockPaidII ?? 0,
                                  priorBlockActualHDC: selectedUm.lateralCatchUp?.priorBlockActualHDC ?? 0,
                                  priorBlockActualFYP: selectedUm.lateralCatchUp?.priorBlockActualFYP ?? 0,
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
                            value={selectedUm.lateralCatchUp?.priorBlockPaidII ?? 0}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdateUm(selectedUm.id, {
                                lateralCatchUp: {
                                  priorBlockPaidI: selectedUm.lateralCatchUp?.priorBlockPaidI ?? 0,
                                  priorBlockActualHDC: selectedUm.lateralCatchUp?.priorBlockActualHDC ?? 0,
                                  priorBlockActualFYP: selectedUm.lateralCatchUp?.priorBlockActualFYP ?? 0,
                                  priorBlockPaidII: v,
                                },
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  )}
                <div className="overflow-x-auto max-h-72 overflow-y-auto rounded-lg border border-amber-200/80 bg-white">
                  <table className="w-full text-[11px] table-sticky">
                    <thead className="bg-amber-100/80 text-amber-950 sticky top-0 z-10">
                      <tr>
                        <th className="px-2.5 py-1.5 text-left">Tháng</th>
                        <th className="px-2.5 py-1.5 text-right">HĐC mục tiêu</th>
                        <th className="px-2.5 py-1.5 text-right">Mức (i)</th>
                        <th className="px-2.5 py-1.5 text-right">FYP mục tiêu</th>
                        <th className="px-2.5 py-1.5 text-right">Mức (ii)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100">
                      {UM_LATERAL_TABLE.map((row) => (
                        <tr
                          key={row.month}
                          className={
                            row.month === selectedRes.roleMonth
                              ? 'bg-[#003B73] text-white font-bold'
                              : ''
                          }
                        >
                          <td className="px-2.5 py-1.5">Tháng {row.month}</td>
                          <td className="px-2.5 py-1.5 num-cell">{row.targetHDC} HĐC</td>
                          <td className="px-2.5 py-1.5 num-cell font-mono">{formatMillion(row.bonusI)}</td>
                          <td className="px-2.5 py-1.5 num-cell font-mono">{formatMillion(row.targetFYP)}</td>
                          <td className="px-2.5 py-1.5 num-cell font-mono">{formatMillion(row.bonusII)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Chọn PUM & TVV trực tiếp + Bảng phân tách FYC 100% / 70% */}
          <div className="card-bvnt p-4 sm:p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-[#003B73]">
              Cơ cấu nhân sự tuyến dưới UM {selectedUm.name}
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-slate-50 p-3 border border-slate-200">
                <p className="text-xs font-bold text-[#003B73] mb-2">
                  Tích chọn PUM tuyến dưới (tự kéo theo TVV của PUM)
                </p>
                <div className="flex flex-wrap gap-2">
                  {pums.map((p) => {
                    const checked = selectedUm.pumIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                          checked
                            ? 'bg-[#E6F2FC] border-[#0072CE] text-[#003B73] font-semibold'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePum(selectedUm, p.id)}
                        />
                        <span>{p.name}</span>
                        <span className="text-[10px] text-slate-400">
                          ({pumMap[p.id]?.teamTvvs.length ?? 0} TVV)
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 p-3 border border-slate-200">
                <p className="text-xs font-bold text-[#003B73] mb-2">
                  Tích chọn TVV trực tiếp (không qua PUM)
                </p>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {tvvs.map((t) => {
                    const checked = selectedUm.directTvvIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] cursor-pointer ${
                          checked
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDirectTvv(selectedUm, t.id)}
                        />
                        {t.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Thanh tổng hợp phân tách FYC 100% và FYC 70% */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-emerald-800">
                  FYC ghi nhận 100% (trước 01/01/2025 hoặc UM trực tiếp tuyển)
                </div>
                <div className="font-mono text-base font-extrabold text-emerald-900 mt-0.5">
                  {formatVND(selectedRes.groupFyc100)}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-amber-800">
                  FYC ghi nhận 70% (từ 01/01/2025 do tuyến dưới tuyển)
                </div>
                <div className="font-mono text-base font-extrabold text-amber-900 mt-0.5">
                  {formatVND(selectedRes.groupFyc70Adjusted)}{' '}
                  <span className="text-xs font-normal text-amber-700">
                    (gốc {formatMillion(selectedRes.groupFyc70Raw)})
                  </span>
                </div>
              </div>
              <div className="rounded-xl bg-[#E6F2FC] border border-[#0072CE]/30 px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-[#003B73]">
                  Tổng FYC nhóm điều chỉnh tính PTKD-TN
                </div>
                <div className="font-mono text-base font-extrabold text-[#003B73] mt-0.5">
                  {formatVND(selectedRes.groupFycAdjusted)}
                </div>
              </div>
            </div>

            {/* Bảng từng thành viên TVV & PUM thuộc nhóm UM */}
            <div className="overflow-x-auto max-h-[480px] overflow-y-auto rounded-xl border border-slate-200/75">
              <table className="w-full text-xs table-sticky">
                <thead className="bg-slate-50/95 backdrop-blur-xs text-slate-600 border-b border-slate-200/80 sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Thành viên</th>
                    <th className="px-3 py-2.5 text-left">Thuộc PUM</th>
                    <th className="px-3 py-2.5 text-right">IP / FYP</th>
                    <th className="px-3 py-2.5 text-right">FYC gốc</th>
                    <th className="px-3 py-2.5 text-center">Tỷ lệ FYC</th>
                    <th className="px-3 py-2.5 text-right">FYC ghi nhận</th>
                    <th className="px-3 py-2.5 text-center">HĐC</th>
                    <th className="px-3 py-2.5 text-right">Thực nhận Net</th>
                    <th className="px-2 py-2.5 text-center">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedRes.pumResults.map((p) => (
                    <tr key={`pum_${p.pum.id}`} className="bg-[#E6F2FC]/40 font-semibold">
                      <td className="px-2.5 py-2 text-[#003B73]">
                        [PUM] {p.pum.name}{' '}
                        <span className="font-mono text-[10px] text-slate-500">({p.pum.agentCode})</span>
                      </td>
                      <td className="px-2.5 py-2 text-slate-500">Quản lý {p.teamTvvs.length} TVV</td>
                      <td className="px-2.5 py-2 num-cell font-mono">{formatMillion(p.teamTotalFYP)}</td>
                      <td className="px-2.5 py-2 num-cell font-mono">{formatVND(p.teamTotalFYC, false)}</td>
                      <td className="px-2.5 py-2 text-center text-[10px] text-slate-500">Tuyến dưới</td>
                      <td className="px-2.5 py-2 num-cell text-slate-400">—</td>
                      <td className="px-2.5 py-2 text-center">{p.teamStandardActiveCount} HĐC</td>
                      <td className="px-2.5 py-2 num-cell font-mono text-[#003B73]">
                        {formatVND(p.netIncome, false)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => onDeletePum(p.pum.id)}
                          title={`Xóa PUM ${p.pum.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {selectedRes.memberRows.map((row) => (
                    <tr key={row.tvvResult.tvv.id} className="hover:bg-slate-50">
                      <td className="px-2.5 py-2">
                        <span className="font-semibold text-slate-800">{row.tvvResult.tvv.name}</span>
                        <span className="ml-1 font-mono text-[10px] text-slate-400">
                          ({row.tvvResult.tvv.agentCode})
                        </span>
                      </td>
                      <td className="px-2.5 py-2 text-slate-500">
                        {row.viaPumName ?? 'Trực tiếp UM'}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono">
                        {formatMillion(row.tvvResult.totalFYP)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono">
                        {formatVND(row.tvvResult.fyc, false)}
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            row.fycRatio === 1
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {row.fycRatio === 1 ? '100%' : '70%'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono font-bold text-[#003B73]">
                        {formatVND(row.recognizedFYC, false)}
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            row.tvvResult.isStandardActive
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {row.tvvResult.isStandardActive ? 'HĐC' : '—'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono">
                        {formatVND(row.tvvResult.netIncome, false)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => onDeleteTvv(row.tvvResult.tvv.id)}
                          title={`Xóa TVV ${row.tvvResult.tvv.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#003B73]/5 font-bold text-[#003B73] border-t-2 border-[#003B73]/20">
                  <tr>
                    <td colSpan={2} className="px-2.5 py-2">
                      TỔNG CỘNG NHÓM UM ({selectedRes.memberRows.length} TVV)
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatMillion(selectedRes.groupTotalFYP)}
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(selectedRes.groupFycRaw, false)}
                    </td>
                    <td className="px-2.5 py-2 text-center text-[10px]">100% / 70%</td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(selectedRes.groupFycAdjusted, false)}
                    </td>
                    <td className="px-2.5 py-2 text-center">
                      {selectedRes.groupStandardActiveCount} HĐC
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(
                        selectedRes.memberRows.reduce((s, r) => s + r.tvvResult.netIncome, 0) +
                          selectedRes.pumResults.reduce((s, p) => s + p.netIncome, 0),
                        false
                      )}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Kết quả tính thu nhập UM */}
          <div className="card-bvnt p-4 sm:p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-[#003B73] flex items-center gap-2">
              <Award className="w-4 h-4 text-[#D4AF37]" />
              BẢNG TÍNH CHI TIẾT THU NHẬP TRƯỞNG NHÓM (UM / TN)
            </h3>

            {(() => {
              const next = getNextUmFypTarget(selectedRes.groupTotalFYP);
              return (
                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3.5">
                  <ProgressBar
                    label={next.label}
                    current={selectedRes.groupTotalFYP}
                    target={next.target}
                    currentText={formatMillion(selectedRes.groupTotalFYP)}
                    targetText={formatMillion(next.target)}
                    gapText={
                      selectedRes.groupTotalFYP >= next.target
                        ? 'Đã đạt mốc tối đa!'
                        : `Còn thiếu ${formatMillion(next.target - selectedRes.groupTotalFYP)} FYP nhóm`
                    }
                    color="navy"
                  />
                </div>
              );
            })()}

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
              {selectedRes.personalIncome > 0 && (
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    0. Hoa hồng bán hàng cá nhân (UM)
                    <FormulaTooltip note={selectedRes.formulas.personal} />
                  </div>
                  <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                    {formatVND(selectedRes.personalIncome)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                  1. Thưởng Tuyển luyện ({formatPercent(selectedRes.recruitmentTrainingRate, 0)})
                  <FormulaTooltip note={selectedRes.formulas.recruitmentTraining} />
                </div>
                <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                  {formatVND(selectedRes.recruitmentTrainingBonus)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 bg-sky-50/40">
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#003B73]">
                  2. Thưởng Phát triển kinh doanh — TN ({formatPercent(selectedRes.ptkdRate, 0)})
                  <FormulaTooltip note={selectedRes.formulas.ptkd} />
                </div>
                <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                  {formatVND(selectedRes.ptkdBonus)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/70">
                <div className="flex flex-wrap items-center gap-1.5 text-sm text-slate-700">
                  <span>3. Thưởng Quý — TN ({formatPercent(selectedRes.quarterStandardRate, 0)})</span>
                  <FormulaTooltip note={selectedRes.formulas.quarterly} />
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
                  {formatVND(selectedRes.quarterlyBonus)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/70">
                <div className="flex flex-wrap items-center gap-1.5 text-sm text-slate-700">
                  <span>4. Thưởng Năm — TN</span>
                  <FormulaTooltip note={selectedRes.formulas.annual} />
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
                  {formatVND(selectedRes.annualBonus)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-sm text-slate-700">
                  5a. Thưởng Vinh danh TN mới (chỉ UM Nội bộ)
                  <FormulaTooltip note={selectedRes.formulas.newUmHonor} />
                </div>
                <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                  {formatVND(selectedRes.newUmHonorBonus)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-sm text-slate-700">
                  5b. Thưởng Quản lý mới — TN (12 tháng đầu, chỉ UM Nội bộ)
                  <FormulaTooltip note={selectedRes.formulas.newUmManager} />
                </div>
                <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                  {formatVND(selectedRes.newUmManagerBonus)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-sm text-slate-700">
                  6. Thưởng Phát triển hệ thống — TN (Mục II.7)
                  <FormulaTooltip note={selectedRes.formulas.systemDev} />
                </div>
                <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                  {formatVND(selectedRes.systemDevBonus)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-sm text-slate-700">
                  7. Thù lao An tâm gắn bó — UM Tuyển ngang (CV 3482)
                  <FormulaTooltip note={selectedRes.formulas.lateral} />
                </div>
                <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                  {formatVND(selectedRes.lateralTotalBonus)}
                </span>
              </div>
              <div className="px-4 py-3 bg-[#FBF5DF]/50">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-amber-900">
                    8. Thưởng thêm ngắn hạn (Memo UM)
                  </span>
                  <span className="num-cell font-mono font-bold text-sm text-amber-900">
                    {formatVND(selectedRes.memoCashTotal)}
                  </span>
                </div>
                {selectedRes.memoAwards.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {selectedRes.memoAwards.map((a) => (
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
                {selectedRes.memoGifts.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedRes.memoGifts.map((g, idx) => (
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

            <div className="rounded-2xl bg-gradient-to-r from-[#002850] to-[#00498D] p-4 sm:p-5 text-white grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <div>
                <div className="text-xs text-sky-200">Tổng trước thuế (Gross)</div>
                <div className="font-mono text-lg font-bold">{formatVND(selectedRes.grossTotal)}</div>
              </div>
              <div>
                <div className="text-xs text-rose-200 flex items-center gap-1">
                  Khấu trừ Thuế TNCN (10%)
                  <FormulaTooltip note={selectedRes.formulas.pitTax} />
                </div>
                <div className="font-mono text-lg font-bold text-rose-300">
                  - {formatVND(selectedRes.pitTax)}
                </div>
              </div>
              <div className="sm:text-right border-t sm:border-t-0 sm:border-l border-white/20 pt-2 sm:pt-0 sm:pl-4">
                <div className="text-xs font-bold text-[#FDE68A]">THỰC NHẬN UM (NET)</div>
                <div className="font-mono text-2xl font-extrabold text-[#FDE047]">
                  {formatVND(selectedRes.netIncome)}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="card-bvnt p-10 text-center text-sm text-slate-500">
          Chưa có Trưởng nhóm nào. Bấm <strong>Thêm UM mới</strong> hoặc nạp mẫu Ban Nguyễn Văn Bình.
        </div>
      )}
    </div>
  );
};
