import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  GitBranch,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { ManagerType, SystemState } from '../../types/bvnt';
import {
  AddAgentInput,
  isAgentCodeTaken,
  resolveRecruiterHierarchyLabel,
} from '../../utils/agentAdmin';
import { calcTenureMonth, formatDateVN } from '../../utils/format';
import { MoneyInput } from './MoneyInput';

export interface AddAgentModalProps {
  open: boolean;
  state: SystemState;
  presetRole?: 'TVV' | 'PUM' | 'UM';
  presetRecruiterId?: string;
  onClose: () => void;
  onSubmit: (input: AddAgentInput) => void;
}

export const AddAgentModal: React.FC<AddAgentModalProps> = ({
  open,
  state,
  presetRole = 'TVV',
  presetRecruiterId,
  onClose,
  onSubmit,
}) => {
  const defaultMonthStr = String(state.settings.evalMonth).padStart(2, '0');
  const defaultDate = `${state.settings.evalYear}-${defaultMonthStr}-01`;

  const [role, setRole] = useState<'TVV' | 'PUM' | 'UM'>(presetRole);
  const [name, setName] = useState('');
  const [agentCode, setAgentCode] = useState('');
  const [startDate, setStartDate] = useState(defaultDate);
  const [managerType, setManagerType] = useState<ManagerType>('internal');
  const [recruiterId, setRecruiterId] = useState('');
  const [completedAS1, setCompletedAS1] = useState(true);
  const [depositPaidPreviously, setDepositPaidPreviously] = useState(0);

  useEffect(() => {
    if (!open) return;
    const nextRole = presetRole || 'TVV';
    setRole(nextRole);
    setName('');
    setStartDate(`${state.settings.evalYear}-${String(state.settings.evalMonth).padStart(2, '0')}-01`);
    setManagerType('internal');
    setCompletedAS1(true);
    setDepositPaidPreviously(0);

    // Gợi ý mã đại lý chưa trùng
    const baseNum = 9001 + state.tvvs.length + state.pums.length + state.ums.length;
    let candidate = `D2699${baseNum}`;
    let step = 1;
    while (isAgentCodeTaken(state, candidate)) {
      candidate = `D2699${baseNum + step}`;
      step += 1;
    }
    setAgentCode(candidate);

    // Gợi ý người tuyển dụng mặc định theo cấp bậc
    if (presetRecruiterId) {
      setRecruiterId(presetRecruiterId);
    } else if (nextRole === 'TVV') {
      setRecruiterId(state.pums[0]?.id ?? state.ums[0]?.id ?? state.bm.id);
    } else if (nextRole === 'PUM') {
      setRecruiterId(state.ums[0]?.id ?? state.bm.id);
    } else {
      setRecruiterId(state.bm.id);
    }
  }, [open, presetRole, presetRecruiterId, state]);

  if (!open) return null;

  const cleanName = name.trim();
  const cleanCode = agentCode.trim().toUpperCase();
  const codeDuplicate = cleanCode.length > 0 && isAgentCodeTaken(state, cleanCode);
  const tenureMonth = calcTenureMonth(
    startDate,
    state.settings.evalYear,
    state.settings.evalMonth
  );

  const effectiveRecruiterId =
    role === 'UM'
      ? state.bm.id
      : role === 'PUM' && state.pums.some((p) => p.id === recruiterId)
      ? state.ums.find((u) => u.pumIds.includes(recruiterId))?.id ?? state.bm.id
      : recruiterId || state.bm.id;

  const hierarchyLabel = resolveRecruiterHierarchyLabel(state, effectiveRecruiterId);
  const canSubmit = cleanName.length > 0 && cleanCode.length > 0 && !codeDuplicate && Boolean(startDate);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit({
      role,
      name: cleanName,
      agentCode: cleanCode,
      startDate,
      managerType: role === 'TVV' ? undefined : managerType,
      recruiterId: effectiveRecruiterId,
      completedAS1: role === 'TVV' ? completedAS1 : true,
      depositPaidPreviously: role === 'TVV' ? depositPaidPreviously : 0,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-5 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between bg-gradient-to-r from-[#002850] via-[#003B73] to-[#0057A3] px-5 py-4 text-white border-b-2 border-[#D4AF37] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D4AF37] text-[#002850]">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold leading-tight">
                Thêm Đại lý / Cấp quản lý mới &amp; Đồng bộ Đa cấp
              </h3>
              <p className="text-[11px] text-sky-200 mt-0.5">
                Tự động kiểm tra trùng mã, tính thâm niên và liên kết tức thì vào cây PUM → UM → BM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ thêm đại lý"
            className="rounded-lg p-1.5 text-sky-200 hover:bg-white/15 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleFormSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* 1. Chọn Cấp bậc */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#003B73] mb-1">
                Cấp bậc đại lý <span className="text-rose-600">*</span>
              </label>
              <select
                value={role}
                onChange={(e) => {
                  const next = e.target.value as 'TVV' | 'PUM' | 'UM';
                  setRole(next);
                  if (next === 'PUM' && state.pums.some((p) => p.id === recruiterId)) {
                    setRecruiterId(state.ums[0]?.id ?? state.bm.id);
                  } else if (next === 'UM') {
                    setRecruiterId(state.bm.id);
                  }
                }}
                className="input-bvnt text-xs font-semibold"
              >
                <option value="TVV">Tư vấn viên (TVV)</option>
                <option value="PUM">Tiền Trưởng nhóm (PUM / TTN)</option>
                <option value="UM">Trưởng nhóm (UM / TN)</option>
                <option value="BM" disabled>
                  Trưởng ban (BM / TB) — Hệ thống quản lý 1 Ban (sửa tại Tab BM)
                </option>
              </select>
            </div>

            {role !== 'TVV' ? (
              <div>
                <label className="block text-xs font-bold text-[#003B73] mb-1">
                  Loại hình Cấp quản lý
                </label>
                <select
                  value={managerType}
                  onChange={(e) => setManagerType(e.target.value as ManagerType)}
                  className="input-bvnt text-xs font-semibold"
                >
                  <option value="internal">Nội bộ (CV 3998)</option>
                  <option value="lateral">
                    Tuyển ngang ({role === 'PUM' ? 'CV 3481 — 6 tháng' : 'CV 3482 — 9 tháng'})
                  </option>
                </select>
              </div>
            ) : (
              <div className="rounded-xl bg-[#F0F7FF] border border-[#0072CE]/25 px-3.5 py-2 flex items-center gap-2">
                <Award className="w-4 h-4 text-[#0072CE] shrink-0" />
                <div className="text-[11px] text-[#003B73]">
                  <strong>Chính sách TVV 2026 (CV 3996):</strong> Tự động xét Thưởng Tháng, Thưởng
                  Chặng TVVm, Năng suất tháng, Quý &amp; Memo.
                </div>
              </div>
            )}
          </div>

          {/* 2. Họ tên & Mã đại lý */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#003B73] mb-1">
                Họ và tên đại lý <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="VD: Nguyễn Minh Tâm"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-bvnt text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#003B73] mb-1">
                Mã đại lý <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="VD: D269912345"
                value={agentCode}
                onChange={(e) => setAgentCode(e.target.value)}
                className={`input-bvnt text-xs font-mono ${
                  codeDuplicate ? 'border-rose-500 bg-rose-50 text-rose-900' : ''
                }`}
              />
              {codeDuplicate ? (
                <p className="mt-1 text-[11px] font-bold text-rose-600 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Mã đại lý &ldquo;{cleanCode}&rdquo; đã tồn tại trong hệ thống!
                </p>
              ) : cleanCode ? (
                <p className="mt-1 text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  Mã đại lý hợp lệ (chưa trùng lặp)
                </p>
              ) : null}
            </div>
          </div>

          {/* 3. Ngày bắt đầu làm việc & Tự động tính thâm niên */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
            <div>
              <label className="block text-xs font-bold text-[#003B73] mb-1">
                Ngày bắt đầu làm việc / cấp mã <span className="text-rose-600">*</span>
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="input-bvnt text-xs"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-1">
              <div className="text-[11px] text-slate-500 font-semibold">
                Tự động xác định thâm niên (tại T{String(state.settings.evalMonth).padStart(2, '0')}/
                {state.settings.evalYear}):
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-[#003B73] px-2 py-0.5 font-mono text-xs font-bold text-[#FDE68A]">
                  Tháng thâm niên: T{tenureMonth}
                </span>
                {tenureMonth >= 1 && tenureMonth <= 12 ? (
                  <span className="rounded-full bg-emerald-100 border border-emerald-300 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                    TVV mới (&lt;= 12 tháng • Chặng {Math.ceil(tenureMonth / 3)})
                  </span>
                ) : tenureMonth > 12 ? (
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-[#003B73]">
                    Đại lý thâm niên (&gt; 12 tháng)
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                    Ngày cấp mã sau kỳ đang xét ({formatDateVN(startDate)})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 4. Người tuyển dụng trực tiếp & Tự động ánh xạ cây quản lý */}
          <div className="rounded-xl border border-[#0072CE]/30 bg-[#F8FBFF] p-3.5 space-y-2.5">
            <div>
              <label className="block text-xs font-bold text-[#003B73] mb-1">
                Người tuyển dụng trực tiếp
              </label>
              <select
                value={effectiveRecruiterId}
                onChange={(e) => setRecruiterId(e.target.value)}
                disabled={role === 'UM'}
                className="input-bvnt text-xs font-semibold"
              >
                {role === 'TVV' && state.pums.length > 0 && (
                  <optgroup label="Tiền Trưởng nhóm (PUM / TTN — UM hưởng 70% FYC)">
                    {state.pums.map((p) => {
                      const parentUm = state.ums.find((u) => u.pumIds.includes(p.id));
                      return (
                        <option key={p.id} value={p.id}>
                          PUM — {p.name} ({p.agentCode})
                          {parentUm ? ` [Thuộc UM ${parentUm.name}]` : ' [Nhóm TT BM]'}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                {role !== 'UM' && state.ums.length > 0 && (
                  <optgroup label="Trưởng nhóm (UM / TN — UM trực tiếp tuyển hưởng 100% FYC)">
                    {state.ums.map((u) => (
                      <option key={u.id} value={u.id}>
                        UM — {u.name} ({u.agentCode})
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Trưởng ban (BM / TB)">
                  <option value={state.bm.id}>
                    BM — {state.bm.name} ({state.bm.agentCode})
                  </option>
                </optgroup>
              </select>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-white border border-sky-200 px-3 py-2 text-xs text-[#003B73]">
              <GitBranch className="w-4 h-4 text-[#0072CE] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Chuỗi liên kết đa cấp tự động khi lưu:</div>
                <div className="text-[11px] text-slate-600 mt-0.5">{hierarchyLabel}</div>
              </div>
            </div>
          </div>

          {/* 5. Tùy chọn bổ sung cho TVV (AS1.i.1 & Ký quỹ đã đóng) */}
          {role === 'TVV' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
              <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-amber-600" />
                Tùy chọn Đào tạo nền tảng &amp; Tiền ký quỹ ban đầu
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={completedAS1}
                    onChange={(e) => setCompletedAS1(e.target.checked)}
                    className="rounded border-slate-300 text-[#0072CE]"
                  />
                  <span>Đã hoàn thành đào tạo nền tảng AS1.i.1</span>
                </label>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Tiền ký quỹ đã đóng trước đó (mặc định 0 đ, tối đa 2tr)
                  </label>
                  <MoneyInput
                    value={depositPaidPreviously}
                    maxVnd={2_000_000}
                    unitMode={state.settings.inputUnitMode}
                    onChange={(v) => setDepositPaidPreviously(v)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={onClose} className="btn-outline text-xs">
              Hủy
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="btn-navy text-xs disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-[#FDE68A]" />
              Lưu &amp; Đồng bộ Hệ thống
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
