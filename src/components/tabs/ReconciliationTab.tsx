import React, { useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  FileUp,
  Filter,
  Receipt,
  Search,
  ShieldCheck,
  TableProperties,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AgentTVV,
  Contract,
  LedgerRow,
  RoleType,
  SystemEvaluation,
  SystemState,
} from '../../types/bvnt';
import { useAppStore } from '../../store/useAppStore';
import { resolveTvvManagerChain } from '../../utils/agentAdmin';
import { buildBanLedger, filterLedger } from '../../utils/contractLedger';
import { formatDateVN, formatMillion, formatVND, getPeriodKey } from '../../utils/format';
import { ContractEditorModal } from '../common/ContractEditorModal';
import { RosterImportModal } from '../common/RosterImportModal';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { BentoCard } from '../ui/BentoCard';
import { IncomeBreakdownSubTab } from './IncomeBreakdownSubTab';

interface ReconciliationTabProps {
  state: SystemState;
  evaluation: SystemEvaluation;
}

export const ReconciliationTab: React.FC<ReconciliationTabProps> = ({
  state,
  evaluation,
}) => {
  const { updateTvv, updateUm, updateBm, clearImportedHistory, applyParsedTvvRoster, showToast } =
    useAppStore();
  const rosterInputRef = useRef<HTMLInputElement>(null);
  const [rosterModalState, setRosterModalState] = useState<{ open: boolean; file: File | null }>({
    open: false,
    file: null,
  });

  const [subMode, setSubMode] = useState<'contracts' | 'income' | 'breakdown'>('contracts');
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);

  const [period, setPeriod] = useState<string>(currentPeriod);
  const [umId, setUmId] = useState<string>('all');
  const [pumId, setPumId] = useState<string>('all');
  const [tvvId, setTvvId] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | RoleType>('all');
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
    targetPeriod: currentPeriod,
  });

  const allLedgerRows = useMemo(() => buildBanLedger(state), [state]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>(['2026-09', '2026-10', '2026-11', '2026-12', currentPeriod]);
    for (const r of allLedgerRows) {
      if (r.period) set.add(r.period);
    }
    return Array.from(set).sort();
  }, [allLedgerRows, currentPeriod]);

  // Lọc TVV theo UM / PUM đang chọn
  const allowedTvvIdsByHierarchy = useMemo(() => {
    if (tvvId !== 'all') return new Set([tvvId]);
    if (pumId !== 'all') {
      const pum = state.pums.find((p) => p.id === pumId);
      return new Set(pum ? pum.tvvIds : []);
    }
    if (umId !== 'all') {
      if (umId === state.bm.id) {
        const directSet = new Set(state.bm.directTvvIds);
        for (const pid of state.bm.directPumIds) {
          const pum = state.pums.find((p) => p.id === pid);
          if (pum) pum.tvvIds.forEach((id) => directSet.add(id));
        }
        return directSet;
      }
      const um = state.ums.find((u) => u.id === umId);
      if (!um) return null;
      const set = new Set(um.directTvvIds);
      for (const pid of um.pumIds) {
        const pum = state.pums.find((p) => p.id === pid);
        if (pum) pum.tvvIds.forEach((id) => set.add(id));
      }
      return set;
    }
    return null;
  }, [tvvId, pumId, umId, state.pums, state.ums, state.bm]);

  const filteredContracts = useMemo(() => {
    const base = filterLedger(allLedgerRows, {
      period,
      umGroup: 'all',
      tvvId: 'all',
      status: 'all',
      query,
    });
    if (!allowedTvvIdsByHierarchy) return base;
    return base.filter((r) => r.tvvId && allowedTvvIdsByHierarchy.has(r.tvvId));
  }, [allLedgerRows, period, query, allowedTvvIdsByHierarchy]);

  const contractTotals = useMemo(() => {
    let validCount = 0;
    let totalIP = 0;
    let totalFYC = 0;
    for (const r of filteredContracts) {
      if (r.status === 'cancelled') continue;
      validCount += 1;
      totalIP += r.ip;
      totalFYC += r.fyc;
    }
    return { validCount, totalIP, totalFYC };
  }, [filteredContracts]);

  // Dữ liệu đối soát thu nhập đa cấp bậc
  const incomeRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows: Array<{
      id: string;
      role: RoleType;
      name: string;
      agentCode: string;
      groupLabel: string;
      contractCount: number;
      ip: number;
      fyc: number;
      policyBonus: number;
      memoBonus: number;
      deductionLabel: string;
      deductionAmount: number;
      grossTotal: number;
      netIncome: number;
      editableDepositPrev?: number;
      editablePr15?: number;
    }> = [];

    const bm = evaluation.bmResult;
    if (roleFilter === 'all' || roleFilter === 'BM') {
      const policyBm = Math.max(0, bm.grossTotal - bm.memoCashTotal);
      rows.push({
        id: bm.bm.id,
        role: 'BM',
        name: bm.bm.name,
        agentCode: bm.bm.agentCode,
        groupLabel: 'Toàn Ban',
        contractCount: bm.divisionContractCount,
        ip: bm.divisionTotalIP,
        fyc: bm.divisionTotalFYC,
        policyBonus: policyBm,
        memoBonus: bm.memoCashTotal,
        deductionLabel: 'Thuế TNCN 10%',
        deductionAmount: bm.pitTax,
        grossTotal: bm.grossTotal,
        netIncome: bm.netIncome,
        editablePr15: bm.bm.pr15Division,
      });
    }

    if (roleFilter === 'all' || roleFilter === 'UM') {
      for (const um of state.ums) {
        if (umId !== 'all' && um.id !== umId) continue;
        const r = evaluation.umMap[um.id];
        if (!r) continue;
        const policyUm = Math.max(0, r.grossTotal - r.memoCashTotal);
        rows.push({
          id: um.id,
          role: 'UM',
          name: um.name,
          agentCode: um.agentCode,
          groupLabel: `Nhóm UM ${um.name}`,
          contractCount: r.groupContractCount,
          ip: r.groupTotalIP,
          fyc: r.groupFycRaw,
          policyBonus: policyUm,
          memoBonus: r.memoCashTotal,
          deductionLabel: 'Thuế TNCN 10%',
          deductionAmount: r.pitTax,
          grossTotal: r.grossTotal,
          netIncome: r.netIncome,
          editablePr15: um.pr15Group,
        });
      }
    }

    if (roleFilter === 'all' || roleFilter === 'PUM') {
      for (const pum of state.pums) {
        if (pumId !== 'all' && pum.id !== pumId) continue;
        const r = evaluation.pumMap[pum.id];
        if (!r) continue;
        const policyPum = Math.max(0, r.grossTotal - r.memoCashTotal - r.personalIncome);
        rows.push({
          id: pum.id,
          role: 'PUM',
          name: pum.name,
          agentCode: pum.agentCode,
          groupLabel: `Nhóm PUM ${pum.name}`,
          contractCount: r.teamContractCount,
          ip: r.teamTotalIP,
          fyc: r.teamTotalFYC,
          policyBonus: policyPum + r.personalIncome,
          memoBonus: r.memoCashTotal,
          deductionLabel: 'Thuế TNCN 10%',
          deductionAmount: r.pitTax,
          grossTotal: r.grossTotal,
          netIncome: r.netIncome,
        });
      }
    }

    if (roleFilter === 'all' || roleFilter === 'TVV') {
      for (const tvv of state.tvvs) {
        if (allowedTvvIdsByHierarchy && !allowedTvvIdsByHierarchy.has(tvv.id)) continue;
        const r = evaluation.tvvMap[tvv.id];
        if (!r) continue;
        const chain = resolveTvvManagerChain(state, tvv.id);
        const policyTvv = Math.max(0, r.grossTotal - r.fyc - r.memoCashTotal);
        rows.push({
          id: tvv.id,
          role: 'TVV',
          name: tvv.name,
          agentCode: tvv.agentCode,
          groupLabel: chain.groupLabel,
          contractCount: r.contractCount,
          ip: r.totalIP,
          fyc: r.fyc,
          policyBonus: policyTvv,
          memoBonus: r.memoCashTotal,
          deductionLabel: r.isDepositCompleted ? 'Đã đủ KQ (2tr)' : 'Trừ Ký quỹ',
          deductionAmount: r.depositDeductedThisPeriod,
          grossTotal: r.grossTotal,
          netIncome: r.netIncome,
          editableDepositPrev: tvv.depositPaidPreviously,
        });
      }
    }

    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.agentCode.toLowerCase().includes(q) ||
        r.groupLabel.toLowerCase().includes(q)
    );
  }, [state, evaluation, roleFilter, umId, pumId, allowedTvvIdsByHierarchy, query]);

  const handleOpenEditContract = (row: LedgerRow) => {
    if (!row.tvvId || !row.contractId) return;
    const tvv = state.tvvs.find((t) => t.id === row.tvvId);
    if (!tvv) return;
    const source: 'current' | 'history' = row.source === 'history' ? 'history' : 'current';
    const list = source === 'history' ? tvv.contractHistory || [] : tvv.contracts;
    const found = list.find((c) => c.id === row.contractId) || null;
    if (!found) return;
    setEditorState({
      open: true,
      tvv,
      contract: found,
      source,
      targetPeriod: row.period,
    });
  };

  const handleSaveEditedContract = (updated: Contract) => {
    if (!editorState.tvv || !editorState.contract) return;
    const targetTvv = editorState.tvv;
    if (editorState.source === 'history') {
      updateTvv(targetTvv.id, {
        contractHistory: (targetTvv.contractHistory || []).map((c) =>
          c.id === updated.id ? updated : c
        ),
      });
    } else {
      updateTvv(targetTvv.id, {
        contracts: targetTvv.contracts.map((c) => (c.id === updated.id ? updated : c)),
      });
    }
    showToast(`Đã cập nhật hợp đồng ${updated.policyNumber || updated.gycNumber}!`);
    setEditorState((prev) => ({ ...prev, open: false }));
  };

  return (
    <div className="space-y-5">
      {/* Header Bento */}
      <BentoCard className="bg-[#0B1B3B] text-white border-none">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E5B44B] text-[#0B1B3B]">
              <TableProperties className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold text-white">
                Dữ liệu Chi tiết &amp; Đối soát Toàn Ban
              </h1>
              <p className="text-xs text-slate-300">
                Tra cứu Sổ cái Hợp đồng, Khách hàng (BMBH/NĐBH), Thù lao, Ký quỹ &amp; Thuế TNCN —
                chỉnh sửa trực tiếp đồng bộ tức thì.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-2xl bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setSubMode('contracts')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  subMode === 'contracts'
                    ? 'bg-[#E5B44B] text-[#0B1B3B]'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Hợp đồng &amp; Khách hàng
              </button>
              <button
                type="button"
                onClick={() => setSubMode('income')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  subMode === 'income'
                    ? 'bg-[#E5B44B] text-[#0B1B3B]'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Đối soát Thu nhập &amp; Ký quỹ / Thuế
              </button>
              <button
                type="button"
                onClick={() => setSubMode('breakdown')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  subMode === 'breakdown'
                    ? 'bg-[#E5B44B] text-[#0B1B3B]'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <Award className="h-3.5 w-3.5" />
                Chi tiết Thưởng &amp; Dự báo Thu nhập
              </button>
            </div>
            <input
              ref={rosterInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setRosterModalState({ open: true, file });
              }}
            />
            <button
              type="button"
              onClick={() => rosterInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5B44B] px-3 py-2 text-xs font-extrabold text-[#0B1B3B] hover:brightness-95 transition"
              title="Cập nhật Danh sách Thành viên từ file APM01 / Excel / CSV"
            >
              <FileUp className="h-3.5 w-3.5" />
              Cập nhật DS Thành viên (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    'Xác nhận xóa toàn bộ dữ liệu BC02 / BK07 cũ và đặt lại ký quỹ về 0 đ?\n\n(Danh sách 36 thành viên và toàn bộ Memo sẽ được giữ nguyên.)'
                  )
                ) {
                  clearImportedHistory();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 border border-rose-400/40 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/30 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Xóa toàn bộ dữ liệu BC02 / BK07
            </button>
          </div>
        </div>
      </BentoCard>

      {/* Bộ lọc đa chiều cho 2 sub-tab đối soát */}
      {subMode !== 'breakdown' && (
      <BentoCard padding="sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1B3B]">
            <Filter className="h-4 w-4 text-[#2563EB]" />
            <span>Bộ lọc:</span>
          </div>

          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="input-bvnt w-auto py-1.5 text-xs font-semibold"
          >
            <option value="all">Tất cả các tháng</option>
            {availablePeriods.map((p) => (
              <option key={p} value={p}>
                Tháng {p.slice(5, 7)}/{p.slice(0, 4)}
              </option>
            ))}
          </select>

          <select
            value={umId}
            onChange={(e) => {
              setUmId(e.target.value);
              setPumId('all');
              setTvvId('all');
            }}
            className="input-bvnt w-auto py-1.5 text-xs"
          >
            <option value="all">Tất cả Nhóm UM</option>
            <option value={state.bm.id}>Nhóm trực tiếp BM</option>
            {state.ums.map((u) => (
              <option key={u.id} value={u.id}>
                UM: {u.name}
              </option>
            ))}
          </select>

          <select
            value={pumId}
            onChange={(e) => {
              setPumId(e.target.value);
              setTvvId('all');
            }}
            className="input-bvnt w-auto py-1.5 text-xs"
          >
            <option value="all">Tất cả PUM</option>
            {state.pums.map((p) => (
              <option key={p.id} value={p.id}>
                PUM: {p.name}
              </option>
            ))}
          </select>

          <select
            value={tvvId}
            onChange={(e) => setTvvId(e.target.value)}
            className="input-bvnt w-auto py-1.5 text-xs"
          >
            <option value="all">Tất cả TVV</option>
            {state.tvvs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.agentCode})
              </option>
            ))}
          </select>

          {subMode === 'income' && (
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | RoleType)}
              className="input-bvnt w-auto py-1.5 text-xs font-semibold"
            >
              <option value="all">Tất cả cấp bậc</option>
              <option value="BM">Trưởng ban (BM)</option>
              <option value="UM">Trưởng nhóm (UM)</option>
              <option value="PUM">Tiền TN (PUM)</option>
              <option value="TVV">Tư vấn viên (TVV)</option>
            </select>
          )}

          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm BMBH, NĐBH, Số GYC, Số HĐ, Tên/Mã đại lý..."
              className="input-bvnt pl-8 py-1.5 text-xs"
            />
          </div>
        </div>
      </BentoCard>
      )}

      {/* CHẾ ĐỘ 3: CHI TIẾT THƯỞNG & DỰ BÁO THU NHẬP */}
      {subMode === 'breakdown' && <IncomeBreakdownSubTab state={state} />}

      {/* CHẾ ĐỘ 1: SỔ CÁI HỢP ĐỒNG & KHÁCH HÀNG (ẨN PHÍ SP CHÍNH, SP BỔ TRỢ, HH BQ) */}
      {subMode === 'contracts' && (
        <BentoCard>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span>
                HĐ hiệu lực / dự kiến:{' '}
                <strong className="text-[#0B1B3B] tabular-nums">
                  <AnimatedNumber value={contractTotals.validCount} /> HĐ
                </strong>
              </span>
              <span>
                Tổng IP:{' '}
                <strong className="text-[#2563EB] tabular-nums">
                  <AnimatedNumber
                    value={contractTotals.totalIP}
                    formatter={(v) => formatMillion(v)}
                  />
                </strong>
              </span>
              <span>
                Tổng FYC:{' '}
                <strong className="text-[#10B981] tabular-nums">
                  <AnimatedNumber
                    value={contractTotals.totalFYC}
                    formatter={(v) => formatVND(v)}
                  />
                </strong>
              </span>
            </div>
            <span className="text-[11px] text-slate-400">
              Bấm &quot;Sửa HĐ&quot; để tách tay Phí SP chính (30%) &amp; SP bổ trợ (20%)
            </span>
          </div>

          <div className="overflow-x-auto max-h-[540px] table-sticky">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 px-3 text-left font-bold">Kỳ / Ngày nộp</th>
                  <th className="py-2.5 px-3 text-left font-bold">Số GYC / Số HĐ</th>
                  <th className="py-2.5 px-3 text-left font-bold">Khách hàng (BMBH / NĐBH)</th>
                  <th className="py-2.5 px-3 text-left font-bold">TVV / Nhóm</th>
                  <th className="py-2.5 px-3 text-right font-bold">IP (VNĐ)</th>
                  <th className="py-2.5 px-3 text-right font-bold">FYC (VNĐ)</th>
                  <th className="py-2.5 px-3 text-center font-bold">Trạng thái</th>
                  <th className="py-2.5 px-3 text-center font-bold">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredContracts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      Không có hợp đồng nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  filteredContracts.map((row) => (
                    <tr key={row.key} className="hover:bg-[#EEF4FB]/50 transition-colors">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-bold text-[#0B1B3B] tabular-nums">{row.period}</div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {formatDateVN(row.submitDate)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px]">
                        <div className="font-bold text-slate-800">{row.gycNumber}</div>
                        <div className="text-slate-400">{row.policyNumber}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-800">{row.policyHolder}</div>
                        {row.insuredName && row.insuredName !== row.policyHolder && (
                          <div className="text-[11px] text-slate-400">NĐBH: {row.insuredName}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[#0B1B3B]">{row.agentName}</div>
                        <div className="text-[11px] text-slate-400">{row.groupName}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[#0B1B3B] tabular-nums">
                        {formatVND(row.ip)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[#10B981] tabular-nums">
                        {formatVND(row.fyc)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {row.status === 'issued' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Hiệu lực
                          </span>
                        ) : row.status === 'planned' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                            <Clock className="h-3 w-3" /> Dự kiến
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                            <XCircle className="h-3 w-3" /> Đã hủy
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {row.editable ? (
                          <button
                            type="button"
                            onClick={() => handleOpenEditContract(row)}
                            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-[#0B1B3B] hover:bg-[#E5B44B] transition"
                          >
                            <Edit3 className="h-3 w-3" />
                            Sửa HĐ
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">BC02</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </BentoCard>
      )}

      {/* CHẾ ĐỘ 2: ĐỐI SOÁT THU NHẬP, THÙ LAO, KÝ QUỸ & THUẾ TNCN */}
      {subMode === 'income' && (
        <BentoCard>
          <div className="overflow-x-auto max-h-[560px] table-sticky">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 px-3 text-left font-bold">Cấp / Thành viên</th>
                  <th className="py-2.5 px-3 text-right font-bold">Số HĐ</th>
                  <th className="py-2.5 px-3 text-right font-bold">IP (VNĐ)</th>
                  <th className="py-2.5 px-3 text-right font-bold">FYC</th>
                  <th className="py-2.5 px-3 text-right font-bold">Thưởng CS</th>
                  <th className="py-2.5 px-3 text-right font-bold">Memo</th>
                  <th className="py-2.5 px-3 text-right font-bold">Ký quỹ đã trích / PR15</th>
                  <th className="py-2.5 px-3 text-right font-bold">Cấn trừ kỳ này</th>
                  <th className="py-2.5 px-3 text-right font-bold">Thực nhận Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incomeRows.map((row) => (
                  <tr key={`${row.role}_${row.id}`} className="hover:bg-[#EEF4FB]/50 transition-colors">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-lg px-1.5 py-0.5 text-[10px] font-extrabold ${
                            row.role === 'BM'
                              ? 'bg-[#0B1B3B] text-[#E5B44B]'
                              : row.role === 'UM'
                                ? 'bg-blue-100 text-blue-900'
                                : row.role === 'PUM'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {row.role}
                        </span>
                        <div>
                          <div className="font-bold text-[#0B1B3B]">{row.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {row.agentCode} • {row.groupLabel}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                      {row.contractCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                      {formatMillion(row.ip)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatVND(row.fyc)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#2563EB] font-semibold">
                      {formatVND(row.policyBonus)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-amber-700 font-semibold">
                      {formatVND(row.memoBonus)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {row.role === 'TVV' ? (
                        <input
                          type="number"
                          min={0}
                          max={2000000}
                          step={100000}
                          value={row.editableDepositPrev ?? 0}
                          onChange={(e) =>
                            updateTvv(row.id, {
                              depositPaidPreviously: Math.max(
                                0,
                                Math.min(2_000_000, Number(e.target.value) || 0)
                              ),
                            })
                          }
                          title="Ký quỹ đã trích lũy kế trước kỳ này (tối đa 2.000.000 đ)"
                          className="input-bvnt w-28 py-1 px-2 text-right text-xs tabular-nums"
                        />
                      ) : row.role === 'UM' || row.role === 'BM' ? (
                        <div className="inline-flex items-center gap-1">
                          <span className="text-[10px] text-slate-400">PR15:</span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={row.editablePr15 ?? 100}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              if (row.role === 'BM') updateBm({ pr15Division: val });
                              else updateUm(row.id, { pr15Group: val });
                            }}
                            className="input-bvnt w-16 py-1 px-2 text-right text-xs tabular-nums"
                          />
                          <span className="text-[10px] text-slate-400">%</span>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <div className="font-semibold text-rose-600">
                        -{formatVND(row.deductionAmount)}
                      </div>
                      <div className="text-[10px] text-slate-400">{row.deductionLabel}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-extrabold text-[#10B981] tabular-nums">
                      <div className="inline-flex items-center gap-1">
                        <Receipt className="h-3 w-3 opacity-60" />
                        {formatVND(row.netIncome)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BentoCard>
      )}

      {/* Modal Chỉnh sửa chi tiết hợp đồng (chỉ hiển thị tách SP chính 30% & SP bổ trợ 20% bên trong Modal này) */}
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

      <RosterImportModal
        open={rosterModalState.open}
        initialFile={rosterModalState.file}
        currentState={state}
        onClose={() => setRosterModalState({ open: false, file: null })}
        onConfirmApply={(rows, msg) => {
          applyParsedTvvRoster(rows, msg);
        }}
      />
    </div>
  );
};
