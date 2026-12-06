import React, { useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Gift,
  Laptop,
  PenLine,
  Plus,
  Receipt,
  Trash2,
  TrendingUp,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AgentTVV,
  AppSettings,
  ManagerBM,
  ManagerPUM,
  ManagerUM,
  PumCalculationResult,
  TvvCalculationResult,
} from '../../types/bvnt';
import {
  formatDateVN,
  formatMillion,
  formatPercent,
  formatVND,
  generateId,
} from '../../utils/format';
import { PUM_LATERAL_TABLE } from '../../utils/policyEngine';
import { buildPumMilestones } from '../../utils/milestoneReminders';
import { FormulaTooltip } from '../common/FormulaTooltip';
import { MilestoneReminderPanel } from '../common/MilestoneReminderPanel';
import { MoneyInput } from '../common/MoneyInput';
import { ProgressBar } from '../common/ProgressBar';

interface PumTabProps {
  pums: ManagerPUM[];
  pumMap: Record<string, PumCalculationResult>;
  tvvs: AgentTVV[];
  tvvMap: Record<string, TvvCalculationResult>;
  ums: ManagerUM[];
  bm: ManagerBM;
  settings: AppSettings;
  onAddPum: (pum: ManagerPUM) => void;
  onOpenAddAgent: (presetRole?: 'TVV' | 'PUM' | 'UM', presetRecruiterId?: string) => void;
  onUpdatePum: (id: string, patch: Partial<ManagerPUM>) => void;
  onDeletePum: (id: string) => void;
  onDeleteTvv: (id: string) => void;
  onOpenPayslip: (res: PumCalculationResult) => void;
}

export const PumTab: React.FC<PumTabProps> = ({
  pums,
  pumMap,
  tvvs,
  tvvMap,
  ums,
  bm,
  settings,
  onOpenAddAgent,
  onUpdatePum,
  onDeletePum,
  onDeleteTvv,
  onOpenPayslip,
}) => {
  const [selectedId, setSelectedId] = useState<string>(pums[0]?.id ?? '');
  const [quickEditPumId, setQuickEditPumId] = useState<string | null>(null);
  const [quickDraft, setQuickDraft] = useState<{
    startDate: string;
    roleEffectiveDate: string;
    managerType: 'internal' | 'lateral';
  }>({
    startDate: '',
    roleEffectiveDate: '',
    managerType: 'internal',
  });

  const activeId = pums.some((p) => p.id === selectedId) ? selectedId : pums[0]?.id ?? '';
  const selectedPum = pums.find((p) => p.id === activeId);
  const selectedRes = activeId ? pumMap[activeId] : undefined;
  const pumMilestones = useMemo(
    () => (selectedRes ? buildPumMilestones(selectedRes) : []),
    [selectedRes]
  );

  /** Mở form sửa nhanh thông số PUM ngay trên thẻ hoặc hồ sơ. */
  const openQuickEdit = (pum: ManagerPUM) => {
    setQuickEditPumId(pum.id);
    setQuickDraft({
      startDate: pum.startDate,
      roleEffectiveDate: pum.roleEffectiveDate,
      managerType: pum.managerType,
    });
  };

  /** Lưu thông số sửa nhanh PUM và đóng form. */
  const saveQuickEdit = (pumId: string) => {
    onUpdatePum(pumId, {
      startDate: quickDraft.startDate,
      roleEffectiveDate: quickDraft.roleEffectiveDate,
      managerType: quickDraft.managerType,
    });
    setQuickEditPumId(null);
  };

  /** Hủy thao tác sửa nhanh PUM. */
  const cancelQuickEdit = () => {
    setQuickEditPumId(null);
  };

  const handleQuickEditKeyDown = (e: React.KeyboardEvent, pumId: string) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveQuickEdit(pumId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelQuickEdit();
    }
  };

  const toggleTvvMembership = (pum: ManagerPUM, tvvId: string) => {
    const exists = pum.tvvIds.includes(tvvId);
    const nextIds = exists
      ? pum.tvvIds.filter((id) => id !== tvvId)
      : [...pum.tvvIds, tvvId];
    onUpdatePum(pum.id, { tvvIds: nextIds });
  };

  const handleAddPersonalContract = (pum: ManagerPUM) => {
    const mStr = String(settings.evalMonth).padStart(2, '0');
    onUpdatePum(pum.id, {
      personalContracts: [
        ...(pum.personalContracts || []),
        {
          id: generateId('pc'),
          customerName: 'KH Cá nhân PUM',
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#003B73]">
            Tiền Trưởng nhóm (PUM / TTN) — CV 3998 &amp; Tuyển ngang CV 3481
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tích chọn TVV thuộc PUM quản lý • Tự động tính Đồng hành, Vượt trội, An tâm gắn bó &amp;
            Thuế TNCN 10%
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedPum && (
            <button
              type="button"
              onClick={() => onOpenAddAgent('TVV', selectedPum.id)}
              className="btn-blue text-xs"
            >
              <UserPlus className="w-4 h-4" />
              + Tuyển TVV vào nhóm {selectedPum.name}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenAddAgent('PUM')}
            className="btn-gold text-xs"
          >
            <UserPlus className="w-4 h-4" />
            + Thêm Đại lý / PUM mới
          </button>
        </div>
      </div>

      {/* Thẻ chọn nhanh các PUM */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {pums.map((p) => {
          const r = pumMap[p.id];
          const active = p.id === activeId;
          const isEditing = quickEditPumId === p.id;
          return (
            <div
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={`cursor-pointer text-left rounded-xl p-4 sm:p-5 border transition ${
                active
                  ? 'bg-[#E6F2FC]/90 border-[#0072CE] shadow-sm'
                  : 'bg-white border-slate-200/75 hover:bg-slate-50/80 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#003B73] truncate">{p.name}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {p.agentCode} • T{r?.roleMonth ?? 0} chức vụ
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      p.managerType === 'lateral'
                        ? 'bg-[#FBF5DF] text-amber-900 border border-[#D4AF37]/80'
                        : 'bg-sky-100 text-[#003B73]'
                    }`}
                  >
                    {p.managerType === 'lateral' ? 'Tuyển ngang' : 'Nội bộ'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isEditing) cancelQuickEdit();
                      else openQuickEdit(p);
                    }}
                    title="Sửa nhanh thông số PUM"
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
                      onDeletePum(p.id);
                    }}
                    title={`Xóa PUM ${p.name}`}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {isEditing ? (
                <div
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => handleQuickEditKeyDown(e, p.id)}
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
                        Hiệu lực PUM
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
                      <option value="lateral">Tuyển ngang (CV 3481)</option>
                    </select>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => saveQuickEdit(p.id)}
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
                      Tổng IP ({r?.teamTvvs.length ?? 0} TVV • {r?.recruitedNewHdcCount ?? 0} TVVm HĐC)
                    </div>
                    <div className="font-mono tabular-nums text-sm font-bold text-[#0072CE]">
                      {formatMillion(r?.teamTotalIP ?? 0)}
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

      {selectedPum && selectedRes ? (
        <div className="space-y-6">
          {/* Thẻ KPI tổng quan PUM */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
              <div className="text-[11px] font-semibold text-slate-500">Tổng IP nhóm PUM</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#0072CE]">
                {formatMillion(selectedRes.teamTotalIP)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {selectedRes.teamStandardActiveCount} HĐC • {selectedRes.teamTvvs.length} TVV
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
              <div className="text-[11px] font-semibold text-slate-500">TVVm HĐC &amp; Thâm niên</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#003B73]">
                {selectedRes.recruitedNewHdcCount} TVVm HĐC
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Thâm niên T{selectedRes.tenureMonth} • Chức vụ T{selectedRes.roleMonth}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/75 bg-white p-4 shadow-2xs">
              <div className="text-[11px] font-semibold text-slate-500">Thu nhập Gross PUM</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-slate-800">
                {formatVND(selectedRes.grossTotal)}
              </div>
              <div className="text-[11px] text-rose-600 mt-0.5 tabular-nums">
                Thuế TNCN 10%: -{formatVND(selectedRes.pitTax)}
              </div>
            </div>
            <div className="rounded-xl border border-[#0072CE]/30 bg-gradient-to-br from-[#002850] to-[#00498D] p-4 text-white shadow-sm">
              <div className="text-[11px] font-bold text-[#FDE68A]">THỰC NHẬN PUM (NET)</div>
              <div className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-[#FDE047]">
                {formatVND(selectedRes.netIncome)}
              </div>
              <div className="text-[11px] text-sky-200 mt-0.5">
                {selectedPum.managerType === 'lateral' ? 'Tuyển ngang CV 3481' : 'Nội bộ CV 3998'}
              </div>
            </div>
          </div>

          {/* Thẻ nhắc nhở nổi bật cho PUM */}
          <MilestoneReminderPanel
            reminders={pumMilestones}
            title={`Nhắc nhở mốc thưởng tiếp theo — PUM ${selectedPum.name}`}
          />
          {/* Hồ sơ PUM */}
          <div className="card-bvnt p-4 sm:p-6 space-y-5 border-slate-200/75">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-[#003B73]">
                  Hồ sơ PUM: {selectedPum.name} ({selectedPum.agentCode})
                </h3>
                <p className="text-xs text-slate-500">
                  Thâm niên làm việc: Tháng {selectedRes.tenureMonth} • Tháng chức vụ PUM: Tháng{' '}
                  {selectedRes.roleMonth}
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
                  onClick={() => onDeletePum(selectedPum.id)}
                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 transition"
                  title="Xóa PUM này"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tên PUM
                </label>
                <input
                  type="text"
                  className="input-bvnt"
                  value={selectedPum.name}
                  onChange={(e) => onUpdatePum(selectedPum.id, { name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Mã đại lý
                </label>
                <input
                  type="text"
                  className="input-bvnt font-mono"
                  value={selectedPum.agentCode}
                  onChange={(e) => onUpdatePum(selectedPum.id, { agentCode: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ngày bắt đầu làm việc
                </label>
                <input
                  type="date"
                  className="input-bvnt"
                  value={selectedPum.startDate}
                  onChange={(e) => onUpdatePum(selectedPum.id, { startDate: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ngày hiệu lực PUM
                </label>
                <input
                  type="date"
                  className="input-bvnt"
                  value={selectedPum.roleEffectiveDate}
                  onChange={(e) =>
                    onUpdatePum(selectedPum.id, { roleEffectiveDate: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Loại hình PUM
                </label>
                <select
                  className="input-bvnt"
                  value={selectedPum.managerType}
                  onChange={(e) =>
                    onUpdatePum(selectedPum.id, {
                      managerType: e.target.value as 'internal' | 'lateral',
                    })
                  }
                >
                  <option value="internal">Nội bộ (CV 3998)</option>
                  <option value="lateral">Tuyển ngang PUM (CV 3481)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Người tuyển PUM (FYC 100%/70%)
                </label>
                <select
                  className="input-bvnt text-xs"
                  value={selectedPum.recruiterId ?? ''}
                  onChange={(e) =>
                    onUpdatePum(selectedPum.id, {
                      recruiterId: e.target.value || undefined,
                    })
                  }
                >
                  <option value="">Khác / Tuyến dưới (70%)</option>
                  {ums.map((u) => (
                    <option key={u.id} value={u.id}>
                      UM — {u.name}
                    </option>
                  ))}
                  <option value={bm.id}>BM — {bm.name}</option>
                </select>
              </div>
            </div>

            {/* Thông số thăng tiến UM & bán hàng cá nhân */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3.5 border border-slate-200">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  TVVm đã tuyển các tháng trước (xét lên UM)
                </label>
                <input
                  type="number"
                  min={0}
                  className="input-bvnt text-right font-mono"
                  value={selectedPum.priorRecruitedTVVm}
                  onChange={(e) =>
                    onUpdatePum(selectedPum.id, {
                      priorRecruitedTVVm: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  FYP TVVm 2 tháng trước (xét &gt;=120tr)
                </label>
                <MoneyInput
                  value={selectedPum.prior2MonthsFypTVVm}
                  unitMode={settings.inputUnitMode}
                  onChange={(v) => onUpdatePum(selectedPum.id, { prior2MonthsFypTVVm: v })}
                />
              </div>
              <div className="flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Bán hàng cá nhân PUM ({selectedPum.personalContracts.length} HĐ)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddPersonalContract(selectedPum)}
                    className="text-[11px] font-bold text-[#0072CE] hover:underline flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" /> Thêm HĐ
                  </button>
                </div>
                {selectedPum.personalContracts.length > 0 ? (
                  <div className="mt-1 space-y-1">
                    {selectedPum.personalContracts.map((pc) => (
                      <div key={pc.id} className="flex items-center gap-1.5">
                        <div className="flex-1">
                          <MoneyInput
                            value={pc.fyp}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdatePum(selectedPum.id, {
                                personalContracts: selectedPum.personalContracts.map((x) =>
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
                          title="Tỷ lệ hoa hồng (%)"
                          className="input-bvnt w-16 text-xs py-1 text-right font-mono"
                          value={pc.commissionRate}
                          onChange={(e) =>
                            onUpdatePum(selectedPum.id, {
                              personalContracts: selectedPum.personalContracts.map((x) =>
                                x.id === pc.id
                                  ? { ...x, commissionRate: Math.max(0, Number(e.target.value) || 0) }
                                  : x
                              ),
                            })
                          }
                        />
                        <span className="text-[10px] text-slate-400">%</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePum(selectedPum.id, {
                              personalContracts: selectedPum.personalContracts.filter(
                                (x) => x.id !== pc.id
                              ),
                            })
                          }
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Chưa có HĐ cá nhân (0 đ)</p>
                )}
              </div>
            </div>

            {selectedPum.managerType === 'lateral' && (
              <div className="rounded-xl border border-[#D4AF37] bg-[#FBF5DF]/60 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                    <Laptop className="w-4 h-4 text-[#D4AF37]" />
                    CHẾ ĐỘ PUM TUYỂN NGANG (CV 3481 — 6 THÁNG ĐẦU)
                  </span>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedPum.promotedToUmWithin6Months)}
                      onChange={(e) =>
                        onUpdatePum(selectedPum.id, {
                          promotedToUmWithin6Months: e.target.checked,
                        })
                      }
                    />
                    Thăng tiến lên UM trong 6 tháng đầu (Tặng 01 Laptop)
                  </label>
                </div>

                {selectedRes.roleMonth >= 1 && selectedRes.roleMonth <= 6 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <ProgressBar
                      label={`Chỉ tiêu (i) QL năng động T${selectedRes.roleMonth}`}
                      current={selectedRes.teamStandardActiveCount}
                      target={selectedRes.lateralTargetHDC}
                      currentText={`${selectedRes.teamStandardActiveCount} HĐC`}
                      targetText={`${selectedRes.lateralTargetHDC} HĐC`}
                      gapText={
                        selectedRes.teamStandardActiveCount >= selectedRes.lateralTargetHDC
                          ? `Đạt 100% → Nhận đủ ${formatVND(selectedRes.lateralBonusI)}`
                          : `Còn thiếu ${selectedRes.lateralTargetHDC - selectedRes.teamStandardActiveCount} HĐC`
                      }
                      color="navy"
                      compact
                    />
                    <ProgressBar
                      label={`Chỉ tiêu (ii) Hiệu quả FYP T${selectedRes.roleMonth} (Hệ số ${formatPercent(selectedRes.lateralFactorII, 0)})`}
                      current={selectedRes.teamTotalFYP}
                      target={selectedRes.lateralTargetFYP}
                      currentText={formatMillion(selectedRes.teamTotalFYP)}
                      targetText={formatMillion(selectedRes.lateralTargetFYP)}
                      gapText={`Thù lao (ii) hiện đạt: ${formatVND(selectedRes.lateralBonusII)}`}
                      color="gold"
                      compact
                    />
                  </div>
                )}

                {selectedRes.roleMonth >= 3 &&
                  selectedRes.roleMonth <= 6 &&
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
                            value={selectedPum.lateralCatchUp?.priorBlockActualHDC ?? 0}
                            onChange={(e) =>
                              onUpdatePum(selectedPum.id, {
                                lateralCatchUp: {
                                  priorBlockPaidI: selectedPum.lateralCatchUp?.priorBlockPaidI ?? 0,
                                  priorBlockPaidII: selectedPum.lateralCatchUp?.priorBlockPaidII ?? 0,
                                  priorBlockActualFYP: selectedPum.lateralCatchUp?.priorBlockActualFYP ?? 0,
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
                            value={selectedPum.lateralCatchUp?.priorBlockActualFYP ?? 0}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdatePum(selectedPum.id, {
                                lateralCatchUp: {
                                  priorBlockPaidI: selectedPum.lateralCatchUp?.priorBlockPaidI ?? 0,
                                  priorBlockPaidII: selectedPum.lateralCatchUp?.priorBlockPaidII ?? 0,
                                  priorBlockActualHDC: selectedPum.lateralCatchUp?.priorBlockActualHDC ?? 0,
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
                            value={selectedPum.lateralCatchUp?.priorBlockPaidI ?? 0}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdatePum(selectedPum.id, {
                                lateralCatchUp: {
                                  priorBlockPaidII: selectedPum.lateralCatchUp?.priorBlockPaidII ?? 0,
                                  priorBlockActualHDC: selectedPum.lateralCatchUp?.priorBlockActualHDC ?? 0,
                                  priorBlockActualFYP: selectedPum.lateralCatchUp?.priorBlockActualFYP ?? 0,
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
                            value={selectedPum.lateralCatchUp?.priorBlockPaidII ?? 0}
                            unitMode={settings.inputUnitMode}
                            className="text-xs py-1"
                            onChange={(v) =>
                              onUpdatePum(selectedPum.id, {
                                lateralCatchUp: {
                                  priorBlockPaidI: selectedPum.lateralCatchUp?.priorBlockPaidI ?? 0,
                                  priorBlockActualHDC: selectedPum.lateralCatchUp?.priorBlockActualHDC ?? 0,
                                  priorBlockActualFYP: selectedPum.lateralCatchUp?.priorBlockActualFYP ?? 0,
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
                        <th className="px-2.5 py-1.5 text-right">Chỉ tiêu HĐC</th>
                        <th className="px-2.5 py-1.5 text-right">Mức (i)</th>
                        <th className="px-2.5 py-1.5 text-right">Chỉ tiêu FYP</th>
                        <th className="px-2.5 py-1.5 text-right">Mức (ii)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100">
                      {PUM_LATERAL_TABLE.map((row) => (
                        <tr
                          key={row.month}
                          className={
                            row.month === selectedRes.roleMonth
                              ? 'bg-[#003B73] text-white font-bold'
                              : ''
                          }
                        >
                          <td className="px-2.5 py-1.5">
                            Tháng {row.month} {row.month === selectedRes.roleMonth ? '(Đang xét)' : ''}
                          </td>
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

          {/* Tích chọn TVV từ Tab 1 + Bảng chi tiết đội ngũ TVV */}
          <div className="card-bvnt p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[#003B73]">
              Đội ngũ Tư vấn viên thuộc PUM {selectedPum.name} ({selectedRes.teamTvvs.length} TVV)
            </h3>
            <div className="flex flex-wrap gap-2">
              {tvvs.map((t) => {
                const checked = selectedPum.tvvIds.includes(t.id);
                return (
                  <label
                    key={t.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer transition ${
                      checked
                        ? 'bg-[#E6F2FC] border-[#0072CE] text-[#003B73] font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTvvMembership(selectedPum, t.id)}
                      className="rounded border-slate-300 text-[#0072CE]"
                    />
                    <span>{t.name}</span>
                    <span className="text-[10px] font-mono text-slate-400">
                      ({formatMillion(tvvMap[t.id]?.totalIP ?? 0)})
                    </span>
                  </label>
                );
              })}
            </div>

            {/* Bảng chi tiết từng TVV của PUM */}
            <div className="overflow-x-auto max-h-[460px] overflow-y-auto rounded-xl border border-slate-200/75">
              <table className="w-full text-xs table-sticky">
                <thead className="bg-slate-50/95 backdrop-blur-xs text-slate-600 border-b border-slate-200/80 sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Họ tên / Mã</th>
                    <th className="px-3 py-2.5 text-center">Ngày cấp mã</th>
                    <th className="px-3 py-2.5 text-right">HĐ</th>
                    <th className="px-3 py-2.5 text-right">IP / FYP</th>
                    <th className="px-3 py-2.5 text-right">FYC</th>
                    <th className="px-3 py-2.5 text-center">HĐC</th>
                    <th className="px-3 py-2.5 text-right">Thưởng TVVm</th>
                    <th className="px-3 py-2.5 text-right">Memo</th>
                    <th className="px-3 py-2.5 text-right">Gross</th>
                    <th className="px-3 py-2.5 text-right">Ký quỹ</th>
                    <th className="px-3 py-2.5 text-right">Thực nhận Net</th>
                    <th className="px-2 py-2.5 text-center">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedRes.teamTvvs.map((r) => (
                    <tr key={r.tvv.id} className="hover:bg-slate-50">
                      <td className="px-2.5 py-2">
                        <div className="font-bold text-[#003B73]">{r.tvv.name}</div>
                        <div className="text-[10px] font-mono text-slate-500">{r.tvv.agentCode}</div>
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono text-slate-600">
                        {formatDateVN(r.tvv.startDate)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono">{r.contractCount}</td>
                      <td className="px-2.5 py-2 num-cell font-mono font-semibold">
                        {formatMillion(r.totalFYP)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono">{formatVND(r.fyc, false)}</td>
                      <td className="px-2.5 py-2 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            r.isStandardActive
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {r.isStandardActive ? 'Đạt' : 'Chưa'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono text-[#0072CE] font-semibold">
                        {formatVND(r.newAgentTotalBonus, false)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono text-amber-800">
                        {formatVND(r.memoCashTotal, false)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono font-bold">
                        {formatVND(r.grossTotal, false)}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono text-rose-600">
                        {r.isDepositCompleted ? 'Đã đủ' : `-${formatVND(r.depositDeductedThisPeriod, false)}`}
                      </td>
                      <td className="px-2.5 py-2 num-cell font-mono font-extrabold text-[#003B73]">
                        {formatVND(r.netIncome, false)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => onDeleteTvv(r.tvv.id)}
                          title={`Xóa đại lý ${r.tvv.name}`}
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
                      TỔNG CỘNG NHÓM TVV ({selectedRes.teamTvvs.length})
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {selectedRes.teamTvvs.reduce((s, x) => s + x.contractCount, 0)}
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatMillion(selectedRes.teamTvvs.reduce((s, x) => s + x.totalFYP, 0))}
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(
                        selectedRes.teamTvvs.reduce((s, x) => s + x.fyc, 0),
                        false
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-center">
                      {selectedRes.teamStandardActiveCount} HĐC
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(
                        selectedRes.teamTvvs.reduce((s, x) => s + x.newAgentTotalBonus, 0),
                        false
                      )}
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(
                        selectedRes.teamTvvs.reduce((s, x) => s + x.memoCashTotal, 0),
                        false
                      )}
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(selectedRes.teamGrossTotal, false)}
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono text-rose-700">
                      -{formatVND(selectedRes.teamDepositTotal, false)}
                    </td>
                    <td className="px-2.5 py-2 num-cell font-mono">
                      {formatVND(selectedRes.teamNetTotal)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Bảng tính thu nhập PUM + Thanh tiến độ thăng tiến UM */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 card-bvnt p-4 sm:p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-[#003B73] flex items-center gap-2">
                <Award className="w-4 h-4 text-[#D4AF37]" />
                KẾT QUẢ THU NHẬP PUM / TTN
              </h3>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div className="flex items-center gap-1.5 text-sm text-slate-700">
                    1. Thu nhập bán hàng cá nhân
                    <FormulaTooltip note={selectedRes.formulas.personal} />
                  </div>
                  <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                    {formatVND(selectedRes.personalIncome)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                    2. Thưởng Đồng hành ({formatPercent(selectedRes.companionRate, 0)})
                    <FormulaTooltip note={selectedRes.formulas.companion} />
                  </div>
                  <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                    {formatVND(selectedRes.companionBonus)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                    3. Thưởng Vượt trội (CV 3998)
                    <FormulaTooltip note={selectedRes.formulas.excellence} />
                  </div>
                  <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                    {formatVND(selectedRes.excellenceBonus)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    4. Thù lao An tâm gắn bó (CV 3481)
                    <FormulaTooltip note={selectedRes.formulas.lateral} />
                  </div>
                  <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                    {formatVND(selectedRes.lateralTotalBonus)}
                  </span>
                </div>
                <div className="px-4 py-3 bg-[#FBF5DF]/50">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-amber-900">
                      5. Thưởng Memo ngắn hạn (PUM / NTD)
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

              <div className="rounded-2xl bg-gradient-to-r from-[#002850] to-[#00498D] p-4 text-white grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div>
                  <div className="text-xs text-sky-200">Tổng trước thuế (Gross)</div>
                  <div className="font-mono text-lg font-bold">{formatVND(selectedRes.grossTotal)}</div>
                </div>
                <div>
                  <div className="text-xs text-rose-200 flex items-center gap-1">
                    Thuế TNCN (10%)
                    <FormulaTooltip note={selectedRes.formulas.pitTax} />
                  </div>
                  <div className="font-mono text-lg font-bold text-rose-300">
                    - {formatVND(selectedRes.pitTax)}
                  </div>
                </div>
                <div className="sm:text-right border-t sm:border-t-0 sm:border-l border-white/20 pt-2 sm:pt-0 sm:pl-4">
                  <div className="text-xs font-bold text-[#FDE68A]">THỰC NHẬN PUM (NET)</div>
                  <div className="font-mono text-2xl font-extrabold text-[#FDE047]">
                    {formatVND(selectedRes.netIncome)}
                  </div>
                </div>
              </div>
            </div>

            {/* Thanh tiến độ kiểm tra điều kiện thăng tiến lên UM (CV 3686) */}
            <div className="lg:col-span-5 card-bvnt p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[#003B73] flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-[#0072CE]" />
                  ĐIỀU KIỆN THĂNG TIẾN LÊN UM (CV 3686)
                </h3>
                {selectedRes.umPromotionProgress.allMet && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5" /> ĐỦ ĐK LÊN UM
                  </span>
                )}
              </div>

              <div className="space-y-3.5">
                <ProgressBar
                  label="1. Thâm niên làm việc >= 3 tháng"
                  current={selectedRes.umPromotionProgress.tenureMonths}
                  target={3}
                  currentText={`${selectedRes.umPromotionProgress.tenureMonths} tháng`}
                  targetText="3 tháng"
                  gapText={
                    selectedRes.umPromotionProgress.tenureMet
                      ? 'Đã đạt điều kiện thâm niên'
                      : `Còn thiếu ${3 - selectedRes.umPromotionProgress.tenureMonths} tháng`
                  }
                  color="navy"
                />
                <ProgressBar
                  label="2. Tuyển >= 5 TVV mới (TVVm)"
                  current={selectedRes.umPromotionProgress.totalRecruitedTVVm}
                  target={5}
                  currentText={`${selectedRes.umPromotionProgress.totalRecruitedTVVm} TVVm`}
                  targetText="5 TVVm"
                  gapText={
                    selectedRes.umPromotionProgress.recruitedMet
                      ? 'Đã đạt chỉ tiêu tuyển dụng'
                      : `Còn thiếu ${5 - selectedRes.umPromotionProgress.totalRecruitedTVVm} TVVm`
                  }
                  color="blue"
                />
                <ProgressBar
                  label="3. Tổng FYP TVVm trong 3 tháng >= 120 trđ"
                  current={selectedRes.umPromotionProgress.threeMonthFypTVVm}
                  target={120_000_000}
                  currentText={formatMillion(selectedRes.umPromotionProgress.threeMonthFypTVVm)}
                  targetText="120,0 trđ"
                  gapText={
                    selectedRes.umPromotionProgress.fypMet
                      ? 'Đã vượt mốc 120 trđ'
                      : `Còn thiếu ${formatMillion(120_000_000 - selectedRes.umPromotionProgress.threeMonthFypTVVm)}`
                  }
                  color="gold"
                />
                <ProgressBar
                  label="4. Số TVVm Hoạt động chuẩn (HĐC) >= 3"
                  current={selectedRes.umPromotionProgress.currentNewHDC}
                  target={3}
                  currentText={`${selectedRes.umPromotionProgress.currentNewHDC} HĐC`}
                  targetText="3 HĐC"
                  gapText={
                    selectedRes.umPromotionProgress.hdcMet
                      ? 'Đã đạt >= 3 TVVm HĐC'
                      : `Còn thiếu ${3 - selectedRes.umPromotionProgress.currentNewHDC} TVVm HĐC`
                  }
                  color="emerald"
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="card-bvnt p-10 text-center text-sm text-slate-500">
          Chưa có PUM nào. Bấm <strong>Thêm PUM mới</strong> hoặc nạp mẫu Ban Nguyễn Văn Bình.
        </div>
      )}
    </div>
  );
};
