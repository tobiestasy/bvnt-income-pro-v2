import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  Filter,
  Plus,
  Search,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AgentTVV, Contract, LedgerRow, SystemState } from '../../types/bvnt';
import { buildBanLedger, filterLedger } from '../../utils/contractLedger';
import { formatDateVN, formatMillion, formatVND, getPeriodKey } from '../../utils/format';
import { ContractEditorModal } from './ContractEditorModal';

export interface CustomerListPanelProps {
  state: SystemState;
  defaultTvvId?: string;
  defaultPeriod?: string;
  onUpdateTvv: (tvvId: string, patch: Partial<AgentTVV>) => void;
  title?: string;
}

export const CustomerListPanel: React.FC<CustomerListPanelProps> = ({
  state,
  defaultTvvId = 'all',
  defaultPeriod = 'all',
  onUpdateTvv,
  title = 'Danh sách Khách hàng & Hợp đồng Khai thác toàn Ban',
}) => {
  const [period, setPeriod] = useState<string>(defaultPeriod);
  const [umGroup, setUmGroup] = useState<string>('all');
  const [tvvId, setTvvId] = useState<string>(defaultTvvId);
  const [status, setStatus] = useState<'all' | 'issued' | 'planned' | 'cancelled'>('all');
  const [query, setQuery] = useState<string>('');

  const [editorState, setEditorState] = useState<{
    open: boolean;
    tvv: AgentTVV | null;
    contract: Contract | null;
    source: 'current' | 'history';
    targetPeriod: string;
  }>({
    open: false,
    tvv: null,
    contract: null,
    source: 'current',
    targetPeriod: getPeriodKey(state.settings.evalYear, state.settings.evalMonth),
  });

  const allLedgerRows = useMemo(() => buildBanLedger(state), [state]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>(['2026-09', '2026-10', '2026-11', '2026-12']);
    set.add(getPeriodKey(state.settings.evalYear, state.settings.evalMonth));
    for (const r of allLedgerRows) {
      if (r.period) set.add(r.period);
    }
    return Array.from(set).sort();
  }, [allLedgerRows, state.settings.evalYear, state.settings.evalMonth]);

  const availableGroups = useMemo(() => {
    const set = new Set<string>(state.ums.map((u) => u.name));
    for (const r of allLedgerRows) {
      if (r.groupName) set.add(r.groupName);
    }
    return Array.from(set);
  }, [state.ums, allLedgerRows]);

  const filteredRows = useMemo(
    () =>
      filterLedger(allLedgerRows, {
        period,
        umGroup,
        tvvId,
        status,
        query,
      }),
    [allLedgerRows, period, umGroup, tvvId, status, query]
  );

  const summary = useMemo(() => {
    let validCount = 0;
    let plannedCount = 0;
    let cancelledCount = 0;
    let mainSum = 0;
    let riderSum = 0;
    let ipSum = 0;
    let fycSum = 0;

    for (const r of filteredRows) {
      if (r.status === 'cancelled') {
        cancelledCount += 1;
      } else {
        validCount += 1;
        if (r.status === 'planned') plannedCount += 1;
        mainSum += r.mainPremium;
        riderSum += r.riderPremium;
        ipSum += r.ip;
        fycSum += r.fyc;
      }
    }
    const avgRate = ipSum > 0 ? Math.round((fycSum / ipSum) * 1000) / 10 : 0;
    return {
      validCount,
      plannedCount,
      cancelledCount,
      mainSum,
      riderSum,
      ipSum,
      fycSum,
      avgRate,
    };
  }, [filteredRows]);

  const handleOpenEditRow = (row: LedgerRow) => {
    if (!row.editable || !row.tvvId || !row.contractId) return;
    const targetTvv = state.tvvs.find((t) => t.id === row.tvvId);
    if (!targetTvv) return;
    const pool =
      row.source === 'history' ? targetTvv.contractHistory || [] : targetTvv.contracts;
    const found = pool.find((c) => c.id === row.contractId);
    if (!found) return;

    setEditorState({
      open: true,
      tvv: targetTvv,
      contract: found,
      source: row.source === 'history' ? 'history' : 'current',
      targetPeriod: row.period,
    });
  };

  const handleOpenAddForTvv = () => {
    const targetTvv =
      (tvvId !== 'all' ? state.tvvs.find((t) => t.id === tvvId) : undefined) || state.tvvs[0];
    if (!targetTvv) return;
    const curPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);
    const chosenPeriod = period !== 'all' ? period : curPeriod;
    setEditorState({
      open: true,
      tvv: targetTvv,
      contract: null,
      source: chosenPeriod === curPeriod ? 'current' : 'history',
      targetPeriod: chosenPeriod,
    });
  };

  const handleDeleteRow = (row: LedgerRow) => {
    if (!row.editable || !row.tvvId || !row.contractId) return;
    const targetTvv = state.tvvs.find((t) => t.id === row.tvvId);
    if (!targetTvv) return;

    const ok = window.confirm(
      `Xác nhận xóa hợp đồng "${row.policyNumber}" (BMBH: ${row.policyHolder}, Tổng phí: ${formatVND(
        row.ip
      )}) của TVV ${targetTvv.name}?`
    );
    if (!ok) return;

    if (row.source === 'history') {
      onUpdateTvv(targetTvv.id, {
        contractHistory: (targetTvv.contractHistory || []).filter((c) => c.id !== row.contractId),
      });
    } else {
      onUpdateTvv(targetTvv.id, {
        contracts: targetTvv.contracts.filter((c) => c.id !== row.contractId),
      });
    }
  };

  const handleSaveEditedContract = (saved: Contract) => {
    const targetTvv = editorState.tvv;
    if (!targetTvv) return;

    if (editorState.source === 'history') {
      const existing = targetTvv.contractHistory || [];
      const exists = existing.some((c) => c.id === saved.id);
      const nextHistory = exists
        ? existing.map((c) => (c.id === saved.id ? saved : c))
        : [saved, ...existing];
      onUpdateTvv(targetTvv.id, { contractHistory: nextHistory });
    } else {
      const exists = targetTvv.contracts.some((c) => c.id === saved.id);
      const nextContracts = exists
        ? targetTvv.contracts.map((c) => (c.id === saved.id ? saved : c))
        : [...targetTvv.contracts, saved];
      onUpdateTvv(targetTvv.id, { contracts: nextContracts });
    }
  };

  return (
    <div className="card-bvnt p-5 sm:p-6 space-y-5 border border-slate-200/75">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E6F2FC] text-[#003B73]">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#003B73]">{title}</h3>
            <p className="text-xs text-slate-500">
              Tra cứu khách hàng (BMBH / NĐBH), lọc theo Tháng, Nhóm UM, TVV và Trạng thái
            </p>
          </div>
        </div>

        {state.tvvs.length > 0 && (
          <button
            type="button"
            onClick={handleOpenAddForTvv}
            className="btn-blue text-xs py-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm Hợp đồng mới
          </button>
        )}
      </div>

      {/* Bộ lọc nhanh theo Tháng (Pills) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-[#003B73] mr-1 flex items-center gap-1">
          <Filter className="w-3.5 h-3.5 text-[#0072CE]" />
          Tháng khai thác:
        </span>
        <button
          type="button"
          onClick={() => setPeriod('all')}
          className={`rounded-full px-3 py-1 text-xs font-bold transition ${
            period === 'all'
              ? 'bg-[#003B73] text-[#FDE68A] shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          Tất cả các tháng ({allLedgerRows.length})
        </button>
        {availablePeriods.map((p) => {
          const [y, m] = p.split('-');
          const countInP = allLedgerRows.filter((r) => r.period === p).length;
          return (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                period === p
                  ? 'bg-[#0072CE] text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0072CE]'
              }`}
            >
              Tháng {m}/{y} ({countInP})
            </button>
          );
        })}
      </div>

      {/* Thanh tìm kiếm & 3 dropdown lọc chi tiết */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <div className="lg:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm nhanh theo Tên BMBH, Tên NĐBH, Số GYC, Số HĐ hoặc Tên TVV..."
            className="input-bvnt text-xs pl-9 pr-8"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Xóa từ khóa"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="lg:col-span-2">
          <select
            aria-label="Lọc theo Nhóm UM"
            value={umGroup}
            onChange={(e) => setUmGroup(e.target.value)}
            className="input-bvnt text-xs"
          >
            <option value="all">Tất cả Nhóm (UM)</option>
            {availableGroups.map((g) => (
              <option key={g} value={g}>
                Nhóm: {g}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3">
          <select
            aria-label="Lọc theo TVV phụ trách"
            value={tvvId}
            onChange={(e) => setTvvId(e.target.value)}
            className="input-bvnt text-xs"
          >
            <option value="all">Tất cả TVV phụ trách ({state.tvvs.length})</option>
            {state.tvvs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.agentCode})
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <select
            aria-label="Lọc theo Trạng thái hợp đồng"
            value={status}
            onChange={(e) =>
              setStatus(e.target.value as 'all' | 'issued' | 'planned' | 'cancelled')
            }
            className="input-bvnt text-xs"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="issued">Đã phát hành (Có HL)</option>
            <option value="planned">Kế hoạch dự kiến</option>
            <option value="cancelled">Đã hủy / Từ chối</option>
          </select>
        </div>
      </div>

      {/* 4 Thẻ tóm tắt kết quả lọc */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="rounded-xl bg-slate-50/80 border border-slate-200/75 p-3.5 sm:p-4">
          <div className="text-[11px] text-slate-500 font-semibold">Số hợp đồng khớp lọc</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl font-extrabold text-[#003B73]">
            {summary.validCount} HĐ
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            Kế hoạch: <strong>{summary.plannedCount}</strong> • Đã hủy:{' '}
            <strong className="text-rose-600">{summary.cancelledCount}</strong>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50/80 border border-slate-200/75 p-3.5 sm:p-4">
          <div className="text-[11px] text-slate-500 font-semibold">
            Phân bổ Trạng thái HĐ
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-base font-extrabold text-[#003B73]">
            Chính thức: {summary.validCount - summary.plannedCount} HĐ
          </div>
          <div className="mt-0.5 text-[10px] font-mono tabular-nums text-amber-700 font-semibold">
            Dự kiến: {summary.plannedCount} HĐ
          </div>
        </div>

        <div className="rounded-xl bg-emerald-50/50 border border-emerald-200/75 p-3.5 sm:p-4">
          <div className="text-[11px] text-emerald-800/80 font-semibold">Tổng phí hợp lệ (IP)</div>
          <div className="mt-1.5 font-mono tabular-nums text-xl sm:text-2xl font-extrabold tracking-tight text-emerald-700">
            {formatMillion(summary.ipSum)}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500 font-mono tabular-nums">
            {formatVND(summary.ipSum)}
          </div>
        </div>

        <div className="rounded-xl bg-gradient-to-br from-[#002850] to-[#00498D] text-white p-3.5 sm:p-4 shadow-sm">
          <div className="text-[11px] text-sky-200 font-semibold">
            Tổng Hoa hồng FYC (BQ {summary.avgRate.toLocaleString('vi-VN')}%)
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-xl sm:text-2xl font-extrabold tracking-tight text-[#FDE047]">
            {formatVND(summary.fycSum)}
          </div>
          <div className="mt-0.5 text-[10px] text-sky-200 font-mono tabular-nums">
            {formatMillion(summary.fycSum)}
          </div>
        </div>
      </div>

      {/* Bảng danh sách khách hàng */}
      <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-xl border border-slate-200/75">
        <table className="w-full text-xs table-sticky">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200/80">
            <tr>
              <th className="px-2.5 py-2.5 text-center">STT</th>
              <th className="px-2.5 py-2.5 text-left">Tháng</th>
              <th className="px-2.5 py-2.5 text-left">Số GYC / Số HĐ</th>
              <th className="px-2.5 py-2.5 text-left">Tên BMBH</th>
              <th className="px-2.5 py-2.5 text-left">Tên NĐBH</th>
              <th className="px-2.5 py-2.5 text-left">TVV phụ trách / Nhóm</th>
              <th className="px-2.5 py-2.5 text-center">Ngày nộp / PH</th>
              <th className="px-2.5 py-2.5 num-cell tabular-nums text-right">Tổng phí (IP)</th>
              <th className="px-2.5 py-2.5 num-cell tabular-nums text-right">Hoa hồng FYC</th>
              <th className="px-2.5 py-2.5 text-center">Trạng thái</th>
              <th className="px-2.5 py-2.5 text-center">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-4 py-8 text-center text-xs text-slate-400">
                  Không có hợp đồng / khách hàng nào khớp với bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredRows.map((row, idx) => (
                <tr
                  key={row.key}
                  className={`hover:bg-slate-50/90 ${
                    row.status === 'cancelled' ? 'bg-rose-50/30 text-slate-500' : ''
                  }`}
                >
                  <td className="px-2.5 py-2 text-center font-mono text-slate-500">{idx + 1}</td>
                  <td className="px-2.5 py-2 font-mono font-bold text-[#003B73] whitespace-nowrap">
                    {row.period}
                  </td>
                  <td className="px-2.5 py-2 font-mono">
                    <div className="font-semibold text-slate-800">{row.policyNumber}</div>
                    {row.gycNumber && row.gycNumber !== row.policyNumber && (
                      <div className="text-[10px] text-slate-500">GYC: {row.gycNumber}</div>
                    )}
                  </td>
                  <td className="px-2.5 py-2 font-bold text-[#003B73]">{row.policyHolder}</td>
                  <td className="px-2.5 py-2 text-slate-700">{row.insuredName}</td>
                  <td className="px-2.5 py-2">
                    <div className="font-semibold text-slate-800">
                      {row.agentName}{' '}
                      <span className="font-mono text-[10px] text-slate-500">
                        ({row.agentCode})
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500">{row.groupName}</div>
                  </td>
                  <td className="px-2.5 py-2 text-center font-mono text-[11px] whitespace-nowrap">
                    <div>{formatDateVN(row.submitDate)}</div>
                    <div className="text-[10px] text-slate-400">
                      PH: {formatDateVN(row.issueDate)}
                    </div>
                  </td>
                  <td className="px-2.5 py-2 num-cell tabular-nums text-right font-mono font-bold text-[#003B73]">
                    {formatVND(row.ip, false)}
                  </td>
                  <td className="px-2.5 py-2 num-cell tabular-nums text-right font-mono font-extrabold text-emerald-700">
                    {formatVND(row.fyc, false)}
                  </td>
                  <td className="px-2.5 py-2 text-center whitespace-nowrap">
                    {row.status === 'issued' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        <CheckCircle2 className="w-3 h-3" />
                        Đã phát hành
                      </span>
                    ) : row.status === 'planned' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        <Clock className="w-3 h-3" />
                        Kế hoạch dự kiến
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                        <XCircle className="w-3 h-3" />
                        Đã hủy / Từ chối
                      </span>
                    )}
                  </td>
                  <td className="px-2.5 py-2 text-center whitespace-nowrap">
                    {row.editable ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditRow(row)}
                          className="rounded-lg border border-slate-200 bg-white hover:bg-[#E6F2FC] px-2 py-1 text-[11px] font-bold text-[#003B73] transition"
                          title="Chỉnh sửa hợp đồng (tách Phí SP chính / SP bổ trợ)"
                        >
                          <Edit3 className="w-3 h-3 inline mr-0.5" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row)}
                          className="rounded-lg border border-rose-200 bg-white hover:bg-rose-50 p-1 text-rose-600 transition"
                          title="Xóa hợp đồng"
                          aria-label="Xóa hợp đồng"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] text-slate-400 font-semibold"
                        title="Bản ghi lịch sử từ báo cáo BC02"
                      >
                        <FileSpreadsheet className="w-3 h-3" />
                        BC02
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {filteredRows.length > 0 && (
            <tfoot className="bg-[#003B73]/5 font-bold text-[#003B73] border-t-2 border-[#003B73]/20">
              <tr>
                <td colSpan={7} className="px-2.5 py-2.5">
                  TỔNG CỘNG ({summary.validCount} HĐ hợp lệ
                  {summary.cancelledCount > 0 ? ` • ${summary.cancelledCount} HĐ hủy` : ''})
                </td>
                <td className="px-2.5 py-2.5 num-cell tabular-nums text-right font-mono">
                  {formatVND(summary.ipSum, false)}
                </td>
                <td className="px-2.5 py-2.5 num-cell tabular-nums text-right font-mono text-emerald-700">
                  {formatVND(summary.fycSum)}
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Modal thêm / sửa hợp đồng */}
      <ContractEditorModal
        open={editorState.open}
        tvvName={editorState.tvv?.name || ''}
        tvvCode={editorState.tvv?.agentCode || ''}
        settings={state.settings}
        initialContract={editorState.contract}
        targetPeriod={editorState.targetPeriod}
        onClose={() => setEditorState((prev) => ({ ...prev, open: false }))}
        onSave={handleSaveEditedContract}
      />
    </div>
  );
};
