import React, { useEffect, useState } from 'react';
import { AlertTriangle, GitBranch, Trash2, UserMinus, X } from 'lucide-react';
import { SystemState } from '../../types/bvnt';
import { countManagerDependents } from '../../utils/agentAdmin';

export interface DeleteAgentTarget {
  role: 'TVV' | 'PUM' | 'UM';
  id: string;
}

export interface ConfirmDeleteAgentModalProps {
  target: DeleteAgentTarget | null;
  state: SystemState;
  onClose: () => void;
  onConfirmDeleteTvv: (tvvId: string) => void;
  onConfirmDeleteManager: (
    role: 'PUM' | 'UM',
    id: string,
    mode: 'promote' | 'detach'
  ) => void;
}

export const ConfirmDeleteAgentModal: React.FC<ConfirmDeleteAgentModalProps> = ({
  target,
  state,
  onClose,
  onConfirmDeleteTvv,
  onConfirmDeleteManager,
}) => {
  const [mode, setMode] = useState<'promote' | 'detach'>('promote');

  useEffect(() => {
    setMode('promote');
  }, [target]);

  if (!target) return null;

  if (target.role === 'TVV') {
    const tvv = state.tvvs.find((t) => t.id === target.id);
    if (!tvv) return null;
    const contractCount = tvv.contracts.length + (tvv.contractHistory?.length || 0);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-5 backdrop-blur-sm">
        <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-rose-200 overflow-hidden">
          <div className="flex items-center justify-between bg-rose-700 px-5 py-3.5 text-white">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-200" />
              <h3 className="text-sm sm:text-base font-extrabold">
                Xác nhận xóa Tư vấn viên (TVV)
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại xác nhận xóa"
              className="rounded-lg p-1 text-rose-100 hover:bg-white/15 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 space-y-4 text-xs text-slate-700">
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 space-y-1.5">
              <div className="text-sm font-extrabold text-rose-950">
                {tvv.name}{' '}
                <span className="font-mono text-xs font-semibold text-rose-700">
                  ({tvv.agentCode})
                </span>
              </div>
              <div className="text-xs text-rose-800">
                Số hợp đồng đi kèm: <strong>{contractCount} hợp đồng</strong> ({tvv.contracts.length}{' '}
                HĐ kỳ hiện tại
                {(tvv.contractHistory?.length || 0) > 0
                  ? ` + ${tvv.contractHistory?.length} HĐ lịch sử`
                  : ''}
                )
              </div>
            </div>

            <p className="leading-relaxed">
              Khi xác nhận xóa, hệ thống sẽ xóa Tư vấn viên này cùng các hợp đồng thuộc TVV, tự động
              gỡ khỏi nhóm <strong>PUM / UM / BM</strong> bên trên và tính lại ngay lập tức toàn bộ
              doanh số, hoa hồng, thưởng chính sách &amp; Memo của cả hệ thống.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={onClose} className="btn-outline text-xs">
                Giữ lại / Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirmDeleteTvv(tvv.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xác nhận xóa TVV
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Xóa CQL (PUM hoặc UM)
  const manager =
    target.role === 'PUM'
      ? state.pums.find((p) => p.id === target.id)
      : state.ums.find((u) => u.id === target.id);
  if (!manager) return null;

  const roleLabel = target.role === 'PUM' ? 'Tiền Trưởng nhóm (PUM)' : 'Trưởng nhóm (UM)';
  const dependents = countManagerDependents(state, target.role, target.id);
  const hasDependents = dependents.tvvCount > 0 || dependents.pumCount > 0;
  const personalContractCount = manager.personalContracts?.length || 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-5 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-rose-200 overflow-hidden">
        <div className="flex items-center justify-between bg-rose-700 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-200" />
            <h3 className="text-sm sm:text-base font-extrabold">
              Xác nhận xóa {roleLabel}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại xác nhận xóa"
            className="rounded-lg p-1 text-rose-100 hover:bg-white/15 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-700">
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 space-y-1.5">
            <div className="text-sm font-extrabold text-rose-950">
              {manager.name}{' '}
              <span className="font-mono text-xs font-semibold text-rose-700">
                ({manager.agentCode})
              </span>
            </div>
            <div className="text-xs text-rose-800">
              HĐ cá nhân của {target.role}: <strong>{personalContractCount} HĐ</strong> • Nhân sự
              tuyến dưới đang phụ thuộc:{' '}
              <strong>
                {dependents.pumCount > 0 ? `${dependents.pumCount} PUM & ` : ''}
                {dependents.tvvCount} TVV ({dependents.contractCount} HĐ)
              </strong>
            </div>
          </div>

          {hasDependents ? (
            <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3.5">
              <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-amber-700 shrink-0" />
                Chọn phương án xử lý {dependents.pumCount > 0 ? `${dependents.pumCount} PUM & ` : ''}
                {dependents.tvvCount} TVV tuyến dưới (bảo toàn 100% dữ liệu TVV):
              </div>

              <label
                className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
                  mode === 'promote'
                    ? 'border-[#0072CE] bg-white shadow-sm'
                    : 'border-slate-200 bg-white/70 hover:bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="delete_manager_mode"
                  checked={mode === 'promote'}
                  onChange={() => setMode('promote')}
                  className="mt-0.5 text-[#0072CE]"
                />
                <div>
                  <div className="font-bold text-[#003B73]">
                    Phương án (a): Tự động chuyển toàn bộ tuyến dưới lên CQL cấp trên trực tiếp
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Chuyển toàn bộ nhân sự tuyến dưới lên <strong>{dependents.parentLabel}</strong>{' '}
                    quản lý trực tiếp và tự động tính lại doanh số, hoa hồng, thưởng của hệ thống.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
                  mode === 'detach'
                    ? 'border-[#0072CE] bg-white shadow-sm'
                    : 'border-slate-200 bg-white/70 hover:bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="delete_manager_mode"
                  checked={mode === 'detach'}
                  onChange={() => setMode('detach')}
                  className="mt-0.5 text-[#0072CE]"
                />
                <div>
                  <div className="font-bold text-slate-800 flex items-center gap-1">
                    <UserMinus className="w-3.5 h-3.5 text-amber-700" />
                    Phương án (b): Chuyển tuyến dưới về trạng thái &ldquo;Chưa gắn quản lý&rdquo;
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Giữ nguyên toàn bộ TVV và hợp đồng trong hệ thống ở trạng thái{' '}
                    <strong>Chưa gắn quản lý</strong> để bạn phân bổ lại sau.
                  </div>
                </div>
              </label>
            </div>
          ) : (
            <p className="leading-relaxed">
              {roleLabel} này hiện không có nhân sự tuyến dưới phụ thuộc. Hệ thống sẽ gỡ {target.role}{' '}
              khỏi cây quản lý và cập nhật lại bảng tính ngay lập tức.
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={onClose} className="btn-outline text-xs">
              Giữ lại / Hủy
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirmDeleteManager(target.role as 'PUM' | 'UM', target.id, mode);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xác nhận xóa {target.role}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
