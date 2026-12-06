import React, { useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileSpreadsheet,
  Gift,
  GitBranch,
  History,
  PenLine,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AgentTVV,
  AppSettings,
  Bc02Record,
  Bk07Record,
  CV3003Rank,
  Contract,
  LedgerRow,
  ManagerBM,
  ManagerPUM,
  ManagerUM,
  MemoProgram,
  SystemState,
  TvvCalculationResult,
} from '../../types/bvnt';
import { resolveTvvManagerChain } from '../../utils/agentAdmin';
import { classifyBk07Bucket } from '../../utils/bvntReportParser';
import {
  buildTvvLedger,
  filterLedger,
  summarizeLedgerByPeriod,
} from '../../utils/contractLedger';
import {
  formatDateVN,
  formatMillion,
  formatPercent,
  formatVND,
  getPeriodKey,
} from '../../utils/format';
import { buildTvvMilestones } from '../../utils/milestoneReminders';
import { ContractEditorModal } from '../common/ContractEditorModal';
import { CustomerListPanel } from '../common/CustomerListPanel';
import { FormulaTooltip } from '../common/FormulaTooltip';
import { MilestoneReminderPanel } from '../common/MilestoneReminderPanel';
import { MoneyInput } from '../common/MoneyInput';
import { ProgressBar } from '../common/ProgressBar';

interface TvvTabProps {
  state: SystemState;
  tvvs: AgentTVV[];
  tvvMap: Record<string, TvvCalculationResult>;
  pums: ManagerPUM[];
  ums: ManagerUM[];
  bm: ManagerBM;
  memos: MemoProgram[];
  bc02Records?: Bc02Record[];
  bk07Records?: Bk07Record[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddTvv: (tvv: AgentTVV) => void;
  onOpenAddAgent: (presetRole?: 'TVV' | 'PUM' | 'UM', presetRecruiterId?: string) => void;
  onUpdateTvv: (id: string, patch: Partial<AgentTVV>) => void;
  onDeleteTvv: (id: string) => void;
  onCloseDepositPeriod: (tvvId?: string) => void;
  onOpenPayslip: (res: TvvCalculationResult) => void;
}

export const TvvTab: React.FC<TvvTabProps> = ({
  state,
  tvvs,
  tvvMap,
  pums,
  ums,
  bm,
  memos,
  bc02Records = [],
  bk07Records = [],
  settings,
  onUpdateSettings,
  onOpenAddAgent,
  onUpdateTvv,
  onDeleteTvv,
  onCloseDepositPeriod,
  onOpenPayslip,
}) => {
  const [subView, setSubView] = useState<'detail' | 'customers'>('detail');
  const [selectedId, setSelectedId] = useState<string>(tvvs[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [showQuarterYear, setShowQuarterYear] = useState(false);
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);
  const [quickEditTvvId, setQuickEditTvvId] = useState<string | null>(null);
  const [quickEditDraft, setQuickEditDraft] = useState<{
    name: string;
    startDate: string;
    depositPaidPreviously: number;
    completedAS1: boolean;
  }>({
    name: '',
    startDate: '',
    depositPaidPreviously: 0,
    completedAS1: false,
  });
  const currentEvalPeriod = getPeriodKey(settings.evalYear, settings.evalMonth);
  const [selectedContractPeriod, setSelectedContractPeriod] = useState<string>(currentEvalPeriod);
  const [contractModal, setContractModal] = useState<{
    open: boolean;
    contract: Contract | null;
    source: 'current' | 'history';
    targetPeriod: string;
  }>({
    open: false,
    contract: null,
    source: 'current',
    targetPeriod: currentEvalPeriod,
  });

  const activeId = tvvs.some((t) => t.id === selectedId) ? selectedId : tvvs[0]?.id ?? '';
  const selectedTvv = tvvs.find((t) => t.id === activeId);
  const selectedRes = activeId ? tvvMap[activeId] : undefined;

  // Sổ cái hợp đồng đa kỳ của TVV đang chọn (T09, T10, T11, T12...)
  const tvvLedger = useMemo(
    () => (selectedTvv ? buildTvvLedger(state, selectedTvv.id) : []),
    [state, selectedTvv]
  );

  const periodSummaryList = useMemo(
    () => summarizeLedgerByPeriod(tvvLedger),
    [tvvLedger]
  );

  const availableContractPeriods = useMemo(() => {
    const s = new Set<string>(['2026-09', '2026-10', '2026-11', '2026-12', currentEvalPeriod]);
    for (const row of tvvLedger) s.add(row.period);
    return Array.from(s).sort();
  }, [tvvLedger, currentEvalPeriod]);

  const effectiveContractPeriod =
    selectedContractPeriod === 'all' || availableContractPeriods.includes(selectedContractPeriod)
      ? selectedContractPeriod
      : currentEvalPeriod;

  const filteredTvvLedger = useMemo(
    () =>
      filterLedger(tvvLedger, {
        period: effectiveContractPeriod,
      }),
    [tvvLedger, effectiveContractPeriod]
  );

  // Thẻ nhắc nhở mốc thưởng & Memo tiếp theo cho TVV đang chọn
  const tvvMilestones = useMemo(
    () => (selectedRes ? buildTvvMilestones(selectedRes, memos, settings) : []),
    [selectedRes, memos, settings]
  );

  const selectedChain = useMemo(
    () => (selectedTvv ? resolveTvvManagerChain(state, selectedTvv.id) : null),
    [state, selectedTvv]
  );

  // Lịch sử BC02 / BK07 riêng cho TVV đang chọn
  const selectedTvvHistory = useMemo(() => {
    if (!selectedTvv) return null;
    const normCode = selectedTvv.agentCode.trim().toUpperCase();
    const myBc02 = bc02Records.filter((r) => r.agentCode.trim().toUpperCase() === normCode);
    const myBk07 = bk07Records.filter((r) => r.agentCode.trim().toUpperCase() === normCode);
    if (myBc02.length === 0 && myBk07.length === 0) return null;

    const periodsMap = new Map<
      string,
      {
        period: string;
        effectiveCount: number;
        rejectedCount: number;
        ip: number;
        hh01: number;
        policy: number;
        promo: number;
        rec013: number;
        pay100: number;
      }
    >();

    const ensure = (p: string) => {
      let row = periodsMap.get(p);
      if (!row) {
        row = {
          period: p,
          effectiveCount: 0,
          rejectedCount: 0,
          ip: 0,
          hh01: 0,
          policy: 0,
          promo: 0,
          rec013: 0,
          pay100: 0,
        };
        periodsMap.set(p, row);
      }
      return row;
    };

    for (const r of myBc02) {
      const row = ensure(getPeriodKey(r.evalYear, r.evalMonth));
      if (r.isEffective) {
        row.effectiveCount += 1;
        row.ip += r.ip;
      } else {
        row.rejectedCount += 1;
      }
    }

    let totalRec013 = 0;
    for (const r of myBk07) {
      const row = ensure(r.dataMonth);
      const bucket = classifyBk07Bucket(r);
      const absAmt = Math.abs(r.amount);
      if (bucket === 'hh01') row.hh01 += r.amount;
      else if (bucket === 'policy') row.policy += r.amount;
      else if (bucket === 'promo') row.promo += r.amount;
      else if (bucket === 'rec013') {
        row.rec013 += absAmt;
        totalRec013 += absAmt;
      } else if (bucket === 'pay100') {
        row.pay100 += r.amount;
      }
    }

    return {
      monthlyRows: Array.from(periodsMap.values()).sort((a, b) =>
        a.period.localeCompare(b.period)
      ),
      rejectedContracts: myBc02.filter((r) => !r.isEffective),
      totalRec013,
    };
  }, [selectedTvv, bc02Records, bk07Records]);

  const recruiterOptions = useMemo(
    () => [
      ...pums.map((p) => ({ id: p.id, label: `PUM — ${p.name} (${p.agentCode})` })),
      ...ums.map((u) => ({ id: u.id, label: `UM — ${u.name} (${u.agentCode})` })),
      { id: bm.id, label: `BM — ${bm.name} (${bm.agentCode})` },
    ],
    [pums, ums, bm]
  );

  const managerChainMap = useMemo(() => {
    const map: Record<string, ReturnType<typeof resolveTvvManagerChain>> = {};
    for (const t of tvvs) {
      map[t.id] = resolveTvvManagerChain(state, t.id);
    }
    return map;
  }, [tvvs, state]);

  const filteredTvvs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tvvs;
    return tvvs.filter(
      (t) => t.name.toLowerCase().includes(q) || t.agentCode.toLowerCase().includes(q)
    );
  }, [tvvs, search]);

  const handleOpenNewContractModal = () => {
    if (!selectedTvv) return;
    const targetPeriod =
      effectiveContractPeriod !== 'all' ? effectiveContractPeriod : currentEvalPeriod;
    const source: 'current' | 'history' =
      targetPeriod === currentEvalPeriod ? 'current' : 'history';
    setContractModal({
      open: true,
      contract: null,
      source,
      targetPeriod,
    });
  };

  const handleOpenEditLedgerRow = (row: LedgerRow) => {
    if (!selectedTvv || !row.editable || !row.contractId) return;
    const pool =
      row.source === 'current'
        ? selectedTvv.contracts
        : selectedTvv.contractHistory || [];
    const found = pool.find((c) => c.id === row.contractId);
    if (!found) return;
    setContractModal({
      open: true,
      contract: found,
      source: row.source === 'history' ? 'history' : 'current',
      targetPeriod: row.period,
    });
  };

  const handleDeleteLedgerRow = (row: LedgerRow) => {
    if (!selectedTvv || !row.editable || !row.contractId) return;
    const ok = window.confirm(
      `Xác nhận xóa hợp đồng "${row.policyNumber}" (BMBH: ${row.policyHolder}) của TVV ${selectedTvv.name}?`
    );
    if (!ok) return;
    if (row.source === 'current') {
      onUpdateTvv(selectedTvv.id, {
        contracts: selectedTvv.contracts.filter((c) => c.id !== row.contractId),
      });
    } else if (row.source === 'history') {
      onUpdateTvv(selectedTvv.id, {
        contractHistory: (selectedTvv.contractHistory || []).filter(
          (c) => c.id !== row.contractId
        ),
      });
    }
  };

  const handleSaveContractFromModal = (saved: Contract) => {
    if (!selectedTvv) return;
    const submitPrefix = saved.submitDate ? saved.submitDate.slice(0, 7) : currentEvalPeriod;
    const targetSource: 'current' | 'history' =
      contractModal.contract !== null
        ? contractModal.source
        : submitPrefix === currentEvalPeriod
          ? 'current'
          : 'history';

    if (targetSource === 'current') {
      const exists = selectedTvv.contracts.some((c) => c.id === saved.id);
      const nextContracts = exists
        ? selectedTvv.contracts.map((c) => (c.id === saved.id ? saved : c))
        : [...selectedTvv.contracts, saved];
      onUpdateTvv(selectedTvv.id, { contracts: nextContracts });
    } else {
      const hist = selectedTvv.contractHistory || [];
      const exists = hist.some((c) => c.id === saved.id);
      const nextHistory = exists
        ? hist.map((c) => (c.id === saved.id ? saved : c))
        : [...hist, saved];
      onUpdateTvv(selectedTvv.id, { contractHistory: nextHistory });
    }
    setContractModal((prev) => ({ ...prev, open: false }));
  };

  const handleOpenQuickEditTvv = (t: AgentTVV, e: React.MouseEvent) => {
    e.stopPropagation();
    setQuickEditTvvId(t.id);
    setQuickEditDraft({
      name: t.name,
      startDate: t.startDate,
      depositPaidPreviously: t.depositPaidPreviously,
      completedAS1: t.completedAS1,
    });
  };

  const handleSaveQuickEditTvv = () => {
    if (!quickEditTvvId) return;
    const target = tvvs.find((item) => item.id === quickEditTvvId);
    onUpdateTvv(quickEditTvvId, {
      name: quickEditDraft.name.trim() || target?.name || '',
      startDate: quickEditDraft.startDate,
      depositPaidPreviously: Math.max(0, Math.min(2_000_000, quickEditDraft.depositPaidPreviously)),
      completedAS1: quickEditDraft.completedAS1,
    });
    setQuickEditTvvId(null);
  };

  const handleCancelQuickEditTvv = () => {
    setQuickEditTvvId(null);
  };

  const handleQuickEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveQuickEditTvv();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelQuickEditTvv();
    }
  };

  // Tính tổng toàn bộ TVV
  const totals = useMemo(
    () =>
      tvvs.reduce(
        (acc, t) => {
          const r = tvvMap[t.id];
          if (!r) return acc;
          acc.contracts += r.contractCount;
          acc.ip += r.totalIP;
          acc.fyc += r.fyc;
          acc.newBonus += r.newAgentTotalBonus;
          acc.memo += r.memoCashTotal;
          acc.gross += r.grossTotal;
          acc.deposit += r.depositDeductedThisPeriod;
          acc.net += r.netIncome;
          if (r.isStandardActive) acc.hdc += 1;
          return acc;
        },
        { contracts: 0, ip: 0, fyc: 0, newBonus: 0, memo: 0, gross: 0, deposit: 0, net: 0, hdc: 0 }
      ),
    [tvvs, tvvMap]
  );

  const heritageMemo = memos.find(
    (m) =>
      m.enabled &&
      (m.builtInKey === 'cv_3177' || m.builtInKey === 'cv_2856' || Boolean(m.heritageConfig))
  );
  const heritageDocLabel = heritageMemo
    ? heritageMemo.docNumber.split('/')[0].trim()
    : 'CV 3177';
  const sortedSpecialTiers = heritageMemo?.heritageConfig?.specialTiers?.length
    ? [...heritageMemo.heritageConfig.specialTiers].sort((a, b) => a.minThreshold - b.minThreshold)
    : [
        { id: 'sp_40', minThreshold: 40_000_000, rewardType: 'percent_ip' as const, rewardValue: 4 },
        { id: 'sp_60', minThreshold: 60_000_000, rewardType: 'percent_ip' as const, rewardValue: 6 },
      ];
  const specialTier1 = sortedSpecialTiers[0];
  const specialTier2 = sortedSpecialTiers[1];
  const cv3003Enabled = memos.some((m) => m.enabled && m.builtInKey === 'cv_3003');

  // Xác định mốc thưởng tiếp theo cho thanh ProgressBar của TVV đang chọn
  const getNextMilestone = (res: TvvCalculationResult) => {
    if (res.totalIP < 12_000_000) {
      return {
        label: 'Tiến độ đạt chuẩn HĐC & Thưởng tháng TVVm (12 trđ)',
        current: res.totalIP,
        target: 12_000_000,
        gapText: `Còn thiếu ${formatMillion(12_000_000 - res.totalIP)} để đạt HĐC`,
      };
    }
    if (res.totalIP < 24_000_000) {
      return {
        label: 'Tiến độ nấc Năng suất 15% FYC (24 trđ)',
        current: res.totalIP,
        target: 24_000_000,
        gapText: `Còn thiếu ${formatMillion(24_000_000 - res.totalIP)} để lên nấc 24 trđ`,
      };
    }
    if (heritageMemo && specialTier1 && res.totalIP < specialTier1.minThreshold) {
      const rewardLabel =
        specialTier1.rewardType === 'percent_ip'
          ? `${specialTier1.rewardValue}% IP`
          : formatMillion(specialTier1.rewardValue);
      return {
        label: `Tiến độ Thưởng Đặc biệt ${rewardLabel} ${heritageDocLabel} (${formatMillion(specialTier1.minThreshold, 0)})`,
        current: res.totalIP,
        target: specialTier1.minThreshold,
        gapText: `Còn thiếu ${formatMillion(specialTier1.minThreshold - res.totalIP)} để mở khóa ${rewardLabel} (${heritageDocLabel})`,
      };
    }
    if (res.totalIP < 50_000_000) {
      return {
        label: 'Tiến độ Năng suất 18% & Vượt chặng 50 trđ',
        current: res.totalIP,
        target: 50_000_000,
        gapText: `Còn thiếu ${formatMillion(50_000_000 - res.totalIP)} để đạt mốc 50 trđ`,
      };
    }
    if (heritageMemo && specialTier2 && res.totalIP < specialTier2.minThreshold) {
      const rewardLabel =
        specialTier2.rewardType === 'percent_ip'
          ? `${specialTier2.rewardValue}% IP`
          : formatMillion(specialTier2.rewardValue);
      return {
        label: `Tiến độ Thưởng Đặc biệt ${rewardLabel} ${heritageDocLabel} (${formatMillion(specialTier2.minThreshold, 0)})`,
        current: res.totalIP,
        target: specialTier2.minThreshold,
        gapText: `Còn thiếu ${formatMillion(specialTier2.minThreshold - res.totalIP)} để lên ${rewardLabel} (${heritageDocLabel})`,
      };
    }
    if (cv3003Enabled && res.totalIP < 80_000_000) {
      return {
        label: 'Tiến độ Top 1 toàn Dự án CV 3003 (80 trđ)',
        current: res.totalIP,
        target: 80_000_000,
        gapText: `Còn thiếu ${formatMillion(80_000_000 - res.totalIP)} để chạm chuẩn Top 1 Dự án (CV 3003)`,
      };
    }
    return {
      label: 'Tiến độ Xuất phát nhanh Chặng 1 (100 trđ)',
      current: res.totalIP,
      target: 100_000_000,
      gapText:
        res.totalIP >= 100_000_000
          ? 'Xuất sắc! Đã vượt mốc 100 trđ!'
          : `Còn thiếu ${formatMillion(100_000_000 - res.totalIP)} để đạt 100 trđ`,
    };
  };

  return (
    <div className="space-y-6">
      {/* Thanh tiêu đề Tab TVV, Chuyển Sub-tab & Nút Thêm Đại lý mới */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#003B73]">
            Quản lý &amp; Tính thu nhập Tư vấn viên (TVV) — CV 3996/BVNT-PTĐL
          </h2>
          <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Tổng {tvvs.length} TVV • {totals.hdc} HĐC</span>
            <span>•</span>
            <span>
              Tổng IP:{' '}
              <strong className="font-mono tabular-nums text-sm font-extrabold text-emerald-700">
                {formatMillion(totals.ip)}
              </strong>
            </span>
            <span>•</span>
            <span>
              Tổng Thực nhận Net:{' '}
              <strong className="font-mono tabular-nums text-sm font-extrabold text-[#003B73]">
                {formatVND(totals.net)}
              </strong>
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setSubView('detail')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                subView === 'detail'
                  ? 'bg-[#003B73] text-[#FDE68A]'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Hồ sơ &amp; Lịch sử Hợp đồng TVV
            </button>
            <button
              type="button"
              onClick={() => setSubView('customers')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                subView === 'customers'
                  ? 'bg-[#003B73] text-[#FDE68A]'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Danh sách Khách hàng toàn Ban
            </button>
          </div>

          <button
            type="button"
            onClick={() => onCloseDepositPeriod()}
            title="Cập nhật số tiền ký quỹ đã trích lũy kế cho toàn bộ TVV sang kỳ kế tiếp"
            className="btn-outline text-xs border-emerald-300 text-emerald-800 hover:bg-emerald-50"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Chốt kỳ Ký quỹ toàn Ban
          </button>
          <button
            type="button"
            onClick={() => onOpenAddAgent('TVV')}
            className="btn-gold text-xs shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            + Thêm Đại lý mới
          </button>
        </div>
      </div>

      {subView === 'customers' ? (
        <CustomerListPanel
          state={state}
          onUpdateTvv={onUpdateTvv}
          title="Danh sách Khách hàng & Hợp đồng Khai thác toàn Ban (Lọc theo Tháng / Nhóm / TVV / BMBH / NĐBH)"
        />
      ) : (
        <>
          {/* Layout 2 cột: Danh sách TVV bên trái + Chi tiết nhập liệu & Kết quả bên phải */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Cột trái: Danh sách TVV */}
            <div className="lg:col-span-4 card-bvnt p-3.5 flex flex-col max-h-[880px]">
              <div className="relative mb-3">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm tên hoặc mã đại lý TVV..."
                  className="input-bvnt pl-9 text-xs"
                />
              </div>

              <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
                {filteredTvvs.map((t) => {
                  const r = tvvMap[t.id];
                  const active = t.id === activeId;
                  const chain = managerChainMap[t.id] ?? resolveTvvManagerChain(state, t.id);
                  return (
                    <div
                      key={t.id}
                      onClick={() => setSelectedId(t.id)}
                      className={`w-full cursor-pointer text-left rounded-xl p-3 border transition ${
                        active
                          ? 'bg-[#E6F2FC] border-[#0072CE] shadow-sm'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#003B73] truncate">{t.name}</p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {t.agentCode} • T{r?.tenureMonth ?? 0}
                            {r?.isNewAgent ? ' (TVVm)' : ''}
                          </p>
                          <p
                            className={`text-[10px] font-semibold mt-0.5 truncate ${
                              chain.isOrphan ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            {chain.isOrphan
                              ? '⚠ Chưa gắn quản lý'
                              : `Nhóm: ${chain.groupLabel}`}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r?.isStandardActive
                                ? 'bg-emerald-100 text-emerald-800'
                                : r?.isActive
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {r?.isStandardActive ? 'HĐC' : r?.isActive ? 'HĐ' : '0 HĐC'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteTvv(t.id);
                            }}
                            title={`Xóa đại lý ${t.name}`}
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs border-t border-slate-200/70 pt-1.5">
                        <span className="text-slate-500">
                          {r?.contractCount ?? 0} HĐ • IP{' '}
                          <strong className="text-slate-700">{formatMillion(r?.totalIP ?? 0)}</strong>
                        </span>
                        <span className="font-mono font-bold text-[#003B73]">
                          Net: {formatMillion(r?.netIncome ?? 0)}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {filteredTvvs.length === 0 && (
                  <p className="text-center text-xs text-slate-400 py-8">
                    Không tìm thấy Tư vấn viên nào.
                  </p>
                )}
              </div>
            </div>

        {/* Cột phải: Biểu mẫu chỉnh sửa & Bảng tính chi tiết TVV đang chọn */}
        <div className="lg:col-span-8 space-y-4">
          {selectedTvv && selectedRes ? (
            <>
              {/* Thông tin hồ sơ & Ký quỹ */}
              <div className="card-bvnt p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#003B73] text-white font-bold text-sm">
                      {selectedTvv.name.slice(0, 1)}
                    </span>
                    <div>
                      <h3 className="text-base font-extrabold text-[#003B73] flex flex-wrap items-center gap-2">
                        {selectedTvv.name}
                        <span className="rounded-md bg-[#E6F2FC] px-2 py-0.5 text-xs font-mono text-[#0072CE]">
                          Thâm niên: Tháng {selectedRes.tenureMonth}
                          {selectedRes.isNewAgent ? ' • TVV mới' : ' • TVV thâm niên'}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                        <span>Cấp mã: {formatDateVN(selectedTvv.startDate)}</span>
                        <span>•</span>
                        {selectedRes.isDepositCompleted ? (
                          <span className="text-emerald-700 font-semibold">Đã đủ ký quỹ</span>
                        ) : (
                          <span className="text-amber-700 font-semibold">
                            Còn thiếu ký quỹ: {formatVND(selectedRes.depositRemainingBefore)}
                          </span>
                        )}
                        {selectedChain && (
                          <>
                            <span>•</span>
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${
                                selectedChain.isOrphan
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : 'bg-sky-50 text-[#003B73] border border-sky-200'
                              }`}
                            >
                              <GitBranch className="w-3 h-3" />
                              {selectedChain.isOrphan
                                ? 'Chưa gắn quản lý'
                                : `${selectedChain.pum ? `PUM ${selectedChain.pum.name} → ` : ''}${
                                    selectedChain.um ? `UM ${selectedChain.um.name} → ` : ''
                                  }BM ${selectedChain.bm.name}`}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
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
                      onClick={() => onDeleteTvv(selectedTvv.id)}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 transition"
                      title="Xóa TVV này"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Form thông tin cơ bản */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Họ và tên TVV
                    </label>
                    <input
                      type="text"
                      className="input-bvnt"
                      value={selectedTvv.name}
                      onChange={(e) => onUpdateTvv(selectedTvv.id, { name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Mã đại lý
                    </label>
                    <input
                      type="text"
                      className="input-bvnt font-mono"
                      value={selectedTvv.agentCode}
                      onChange={(e) => onUpdateTvv(selectedTvv.id, { agentCode: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Ngày bắt đầu làm việc
                    </label>
                    <input
                      type="date"
                      className="input-bvnt"
                      value={selectedTvv.startDate}
                      onChange={(e) => onUpdateTvv(selectedTvv.id, { startDate: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Người tuyển dụng trực tiếp
                    </label>
                    <select
                      className="input-bvnt"
                      value={selectedTvv.recruiterId}
                      onChange={(e) => onUpdateTvv(selectedTvv.id, { recruiterId: e.target.value })}
                    >
                      {recruiterOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Các cờ trạng thái */}
                <div className="flex flex-wrap gap-4 rounded-xl bg-slate-50 px-3.5 py-2.5 border border-slate-200/80">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedTvv.completedAS1}
                      onChange={(e) =>
                        onUpdateTvv(selectedTvv.id, { completedAS1: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#0072CE]"
                    />
                    Hoàn thành đào tạo AS1.i.1
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedTvv.activePrevMonth}
                      onChange={(e) =>
                        onUpdateTvv(selectedTvv.id, { activePrevMonth: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#0072CE]"
                    />
                    Đã hoạt động tháng liền trước (ĐK Năng suất)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedTvv.isRehired}
                      onChange={(e) => onUpdateTvv(selectedTvv.id, { isRehired: e.target.checked })}
                      className="rounded border-slate-300 text-[#0072CE]"
                    />
                    TVV tái tuyển dụng (không Thưởng Chặng)
                  </label>
                </div>

                {/* Thông tin Ký quỹ & Nút Chốt kỳ cá nhân */}
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-amber-600" />
                      QUẢN LÝ TIỀN KÝ QUỸ TVV (TỐI ĐA 2.000.000 Đ)
                      <FormulaTooltip note={selectedRes.formulas.deposit} />
                    </span>
                    {selectedRes.isDepositCompleted ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Đã đủ ký quỹ (0 đ)
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onCloseDepositPeriod(selectedTvv.id)}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white transition"
                      >
                        Chốt kỳ TVV này (+{formatVND(selectedRes.depositDeductedThisPeriod)})
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Ký quỹ mục tiêu (tối đa 2tr)
                      </label>
                      <MoneyInput
                        value={selectedTvv.depositTarget}
                        maxVnd={2_000_000}
                        unitMode={settings.inputUnitMode}
                        onChange={(v) => onUpdateTvv(selectedTvv.id, { depositTarget: v })}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Đã trích ở các kỳ trước
                      </label>
                      <MoneyInput
                        value={selectedTvv.depositPaidPreviously}
                        maxVnd={2_000_000}
                        unitMode={settings.inputUnitMode}
                        onChange={(v) => onUpdateTvv(selectedTvv.id, { depositPaidPreviously: v })}
                      />
                    </div>
                    <div className="rounded-lg bg-white border border-amber-200 px-3 py-1.5 flex flex-col justify-center">
                      <span className="text-[11px] text-slate-500">Cấn trừ kỳ này</span>
                      <span
                        className={`font-mono text-sm font-extrabold ${
                          selectedRes.depositDeductedThisPeriod > 0
                            ? 'text-rose-600'
                            : selectedRes.isDepositCompleted
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {selectedRes.depositDeductedThisPeriod > 0
                          ? `- ${formatVND(selectedRes.depositDeductedThisPeriod)}`
                          : selectedRes.isDepositCompleted
                          ? '0 đ (Đã đủ ký quỹ)'
                          : `0 đ (Còn thiếu ${formatVND(selectedRes.depositRemainingBefore)})`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Danh sách Hợp đồng theo từng tháng & Công thức tách Phí SP chính (30%) / SP bổ trợ (20%) */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#003B73] flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-[#0072CE]" />
                        Theo dõi Hợp đồng Khai thác theo từng tháng
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Bấm Sửa từng hợp đồng để tùy chỉnh tách giá trị Sản phẩm chính (30%) và Sản phẩm bổ trợ (20%)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenNewContractModal}
                      className="btn-blue text-xs py-1.5 px-3 shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Thêm Hợp đồng mới
                    </button>
                  </div>

                  {/* Bảng tóm tắt nhỏ: Lịch sử doanh số các tháng trước của TVV */}
                  {periodSummaryList.length > 0 && (
                    <div className="rounded-lg border border-sky-200 bg-[#F0F7FF] px-3 py-2">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#003B73] mb-1.5">
                        Lịch sử doanh số các tháng của TVV {selectedTvv.name}:
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {periodSummaryList.map((ps) => {
                          const [y, m] = ps.period.split('-');
                          const isCur = ps.period === effectiveContractPeriod;
                          return (
                            <button
                              key={ps.period}
                              type="button"
                              onClick={() => setSelectedContractPeriod(ps.period)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                isCur
                                  ? 'border-[#003B73] bg-[#003B73] text-[#FDE68A] shadow-2xs'
                                  : 'border-sky-200 bg-white text-[#003B73] hover:bg-sky-50'
                              }`}
                            >
                              <span className="font-mono font-bold">
                                T{m}/{y}:
                              </span>
                              <span>
                                {ps.count} HĐ — <strong>{formatMillion(ps.ip)}</strong>
                              </span>
                              <span className="text-[10px] opacity-80">
                                (FYC {formatMillion(ps.fyc)})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Thanh chọn Xem lại hợp đồng theo tháng */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600 mr-1">
                        Xem lại hợp đồng theo tháng:
                      </span>
                      {availableContractPeriods.map((p) => {
                        const [y, m] = p.split('-');
                        const active = effectiveContractPeriod === p;
                        const isEval = p === currentEvalPeriod;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setSelectedContractPeriod(p)}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                              active
                                ? 'bg-[#003B73] text-[#FDE68A] shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0072CE]'
                            }`}
                          >
                            Tháng {m}/{y}
                            {isEval ? ' (Kỳ đang xét)' : ''}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setSelectedContractPeriod('all')}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                          effectiveContractPeriod === 'all'
                            ? 'bg-[#003B73] text-[#FDE68A] shadow-2xs'
                            : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0072CE]'
                        }`}
                      >
                        Tất cả các tháng ({tvvLedger.length})
                      </button>
                    </div>
                  </div>

                  {/* Bảng chi tiết hợp đồng của tháng đã chọn */}
                  {filteredTvvLedger.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white py-6 text-center text-xs text-slate-500">
                      Chưa có hợp đồng nào trong kỳ đang chọn. Bấm{' '}
                      <strong>+ Thêm Hợp đồng mới</strong> để nhập mới.
                    </div>
                  ) : (
                    (() => {
                      const activeRows = filteredTvvLedger.filter((r) => r.status !== 'cancelled');
                      const sumIp = activeRows.reduce((s, r) => s + r.ip, 0);
                      const sumFyc = activeRows.reduce((s, r) => s + r.fyc, 0);

                      return (
                        <div className="overflow-x-auto max-h-[480px] overflow-y-auto rounded-xl border border-slate-200/75 bg-white">
                          <table className="w-full text-xs table-sticky">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200/80">
                              <tr>
                                <th className="px-2 py-2.5 text-center">STT</th>
                                <th className="px-2.5 py-2.5 text-left">Tháng</th>
                                <th className="px-2.5 py-2.5 text-left">Số GYC / Số HĐ</th>
                                <th className="px-2.5 py-2.5 text-left">Tên BMBH</th>
                                <th className="px-2.5 py-2.5 text-left">Tên NĐBH</th>
                                <th className="px-2.5 py-2.5 text-left">TVV phụ trách / Nhóm</th>
                                <th className="px-2 py-2.5 text-center">Ngày nộp / PH</th>
                                <th className="px-2.5 py-2.5 num-cell tabular-nums text-right">Tổng phí (IP)</th>
                                <th className="px-2.5 py-2.5 num-cell tabular-nums text-right">Hoa hồng FYC</th>
                                <th className="px-2 py-2.5 text-center">Trạng thái</th>
                                <th className="px-2 py-2.5 text-center">Thao tác</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredTvvLedger.map((row, idx) => (
                                <tr
                                  key={row.key}
                                  className={`hover:bg-slate-50/80 ${
                                    row.status === 'cancelled' ? 'bg-rose-50/40 text-slate-400' : ''
                                  }`}
                                >
                                  <td className="px-2 py-2 text-center font-mono text-slate-500">
                                    {idx + 1}
                                  </td>
                                  <td className="px-2.5 py-2 font-mono font-bold text-[#003B73] whitespace-nowrap">
                                    {row.period}
                                  </td>
                                  <td className="px-2.5 py-2 font-mono">
                                    <div className="font-bold text-[#003B73]">
                                      {row.policyNumber}
                                    </div>
                                    {row.gycNumber && row.gycNumber !== row.policyNumber && (
                                      <div className="text-[10px] text-slate-500">
                                        GYC: {row.gycNumber}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-2 font-semibold text-slate-800">
                                    {row.policyHolder}
                                  </td>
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
                                  <td className="px-2 py-2 text-center font-mono text-[11px] whitespace-nowrap">
                                    <div>{formatDateVN(row.submitDate)}</div>
                                    <div className="text-[10px] text-slate-500">
                                      PH: {formatDateVN(row.issueDate)}
                                    </div>
                                  </td>
                                  <td className="px-2.5 py-2 num-cell tabular-nums text-right font-mono font-bold text-slate-900">
                                    {formatVND(row.ip, false)}
                                  </td>
                                  <td className="px-2.5 py-2 num-cell tabular-nums text-right font-mono font-extrabold text-[#003B73]">
                                    {formatVND(row.fyc, false)}
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    {row.status === 'issued' ? (
                                      <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                        Đã phát hành
                                      </span>
                                    ) : row.status === 'planned' ? (
                                      <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                        Kế hoạch dự kiến
                                      </span>
                                    ) : (
                                      <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                        Hủy / Từ chối
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    {row.editable ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleOpenEditLedgerRow(row)}
                                          className="rounded p-1 text-[#0072CE] hover:bg-sky-50 transition"
                                          title="Sửa hợp đồng (Tách SP chính / bổ trợ)"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteLedgerRow(row)}
                                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                                          title="Xóa hợp đồng"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-[10px] text-slate-400">BC02</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot className="bg-[#003B73]/5 border-t-2 border-[#003B73]/20 font-bold text-[#003B73]">
                              <tr>
                                <td colSpan={7} className="px-2.5 py-2">
                                  TỔNG KẾT ({activeRows.length} HĐ hiệu lực/dự kiến)
                                  {effectiveContractPeriod === currentEvalPeriod && (
                                    <span className="ml-2 text-[11px] font-semibold text-emerald-800">
                                      • Thưởng TVVm: {formatVND(selectedRes.newAgentTotalBonus)} •
                                      Thưởng NS: {formatVND(selectedRes.monthlyProductivityBonus)} •
                                      Memo: {formatVND(selectedRes.memoCashTotal)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-2.5 py-2 num-cell font-mono">
                                  {formatVND(sumIp, false)}
                                </td>
                                <td className="px-2.5 py-2 num-cell font-mono text-sm">
                                  {formatVND(sumFyc)}
                                </td>
                                <td colSpan={2} />
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      );
                    })()
                  )}
                </div>

                {/* Thông số Chặng, Quý & Năm (Mở rộng) */}
                <div className="border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowQuarterYear((v) => !v)}
                    className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-bold text-[#003B73] hover:bg-slate-100 transition"
                  >
                    <span>
                      Thông số nâng cao: Tích lũy Chặng / Dự báo Quý, Tháng 13 &amp; CV 3003
                    </span>
                    {showQuarterYear ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showQuarterYear && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 rounded-xl bg-slate-50/70 p-3.5 border border-slate-200">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          IP tháng liền trước (CV 3177 / 2856 / 2784)
                        </label>
                        <MoneyInput
                          value={selectedTvv.prevMonthIP}
                          unitMode={settings.inputUnitMode}
                          onChange={(v) => onUpdateTvv(selectedTvv.id, { prevMonthIP: v })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          IP đã đạt các tháng trước trong Chặng
                        </label>
                        <MoneyInput
                          value={selectedTvv.stagePriorIP}
                          unitMode={settings.inputUnitMode}
                          onChange={(v) => onUpdateTvv(selectedTvv.id, { stagePriorIP: v })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Xếp hạng dự kiến CV 3003 (Q4)
                        </label>
                        <select
                          className="input-bvnt text-xs"
                          value={selectedTvv.cv3003Rank ?? 'none'}
                          onChange={(e) =>
                            onUpdateTvv(selectedTvv.id, {
                              cv3003Rank: e.target.value as CV3003Rank,
                            })
                          }
                        >
                          <option value="none">Không chọn</option>
                          <option value="top1_project">Top 1 toàn Dự án (5tr, IP&gt;=80tr)</option>
                          <option value="top1_ttkd">Top 1 TTKD (3tr, IP&gt;=60tr)</option>
                          <option value="top2_ttkd">Top 2 TTKD (2tr, IP&gt;=60tr)</option>
                          <option value="top3_ttkd">Top 3 TTKD (1tr, IP&gt;=60tr)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          FYP các tháng trước trong Quý
                        </label>
                        <MoneyInput
                          value={selectedTvv.quarterPriorFYP}
                          unitMode={settings.inputUnitMode}
                          onChange={(v) => onUpdateTvv(selectedTvv.id, { quarterPriorFYP: v })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          FYC các tháng trước trong Quý
                        </label>
                        <MoneyInput
                          value={selectedTvv.quarterPriorFYC}
                          unitMode={settings.inputUnitMode}
                          onChange={(v) => onUpdateTvv(selectedTvv.id, { quarterPriorFYC: v })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Phí thực thu Quý
                        </label>
                        <MoneyInput
                          value={selectedTvv.quarterCollectedPremium}
                          unitMode={settings.inputUnitMode}
                          onChange={(v) =>
                            onUpdateTvv(selectedTvv.id, { quarterCollectedPremium: v })
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          PR15 cuối quý (%)
                        </label>
                        <input
                          type="number"
                          className="input-bvnt text-right font-mono"
                          value={selectedTvv.pr15Quarter}
                          onChange={(e) =>
                            onUpdateTvv(selectedTvv.id, {
                              pr15Quarter: Number(e.target.value) || 0,
                            })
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
                          value={selectedTvv.tltpQuarter}
                          onChange={(e) =>
                            onUpdateTvv(selectedTvv.id, {
                              tltpQuarter: Number(e.target.value) || 0,
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Số quý đạt thưởng Quý (0–4)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={4}
                          className="input-bvnt text-right font-mono"
                          value={selectedTvv.quartersAchievedInYear}
                          onChange={(e) =>
                            onUpdateTvv(selectedTvv.id, {
                              quartersAchievedInYear: Math.min(4, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Tổng FYP cả năm 2026
                        </label>
                        <MoneyInput
                          value={selectedTvv.annualFyp2026}
                          unitMode={settings.inputUnitMode}
                          onChange={(v) => onUpdateTvv(selectedTvv.id, { annualFyp2026: v })}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          HĐ chuẩn trước đó trong 90 ngày (CV 2777)
                        </label>
                        <input
                          type="number"
                          min={0}
                          className="input-bvnt text-right font-mono"
                          value={selectedTvv.prior90DaysQualContracts ?? 0}
                          onChange={(e) =>
                            onUpdateTvv(selectedTvv.id, {
                              prior90DaysQualContracts: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          IP trước đó trong 90 ngày đầu (CV 2777)
                        </label>
                        <MoneyInput
                          value={selectedTvv.prior90DaysIP ?? 0}
                          unitMode={settings.inputUnitMode}
                          onChange={(v) => onUpdateTvv(selectedTvv.id, { prior90DaysIP: v })}
                        />
                      </div>
                      <div className="sm:col-span-3 flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200">
                        {(() => {
                          const autoActiveInQ4 =
                            settings.evalYear === 2026 &&
                            settings.evalMonth >= 10 &&
                            selectedRes.isActive;
                          const effectiveActiveInQ4 = selectedTvv.activeInQ4 || autoActiveInQ4;
                          return (
                            <label
                              className={`inline-flex items-center gap-2 text-xs font-semibold ${
                                autoActiveInQ4
                                  ? 'text-emerald-800 cursor-not-allowed'
                                  : 'text-slate-700 cursor-pointer'
                              }`}
                              title={
                                autoActiveInQ4
                                  ? 'TVV đang hoạt động ngay trong Q4/2026 (IP >= 3tr) nên tự động đạt điều kiện hoạt động Quý IV/2026.'
                                  : undefined
                              }
                            >
                              <input
                                type="checkbox"
                                checked={effectiveActiveInQ4}
                                disabled={autoActiveInQ4}
                                onChange={(e) =>
                                  onUpdateTvv(selectedTvv.id, { activeInQ4: e.target.checked })
                                }
                              />
                              <span>
                                Có hoạt động tại Quý IV/2026 (ĐK Tháng 13)
                                {autoActiveInQ4 && (
                                  <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                    Tự động đạt (đang HĐ tại Q4/2026)
                                  </span>
                                )}
                              </span>
                            </label>
                          );
                        })()}
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.includeQuarterly}
                            onChange={(e) =>
                              onUpdateSettings({ includeQuarterly: e.target.checked })
                            }
                          />
                          Cộng Thưởng Quý vào Gross
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.includeAnnual}
                            onChange={(e) => onUpdateSettings({ includeAnnual: e.target.checked })}
                          />
                          Cộng Thưởng Tháng 13 vào Gross
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {/* Khối mở rộng: Lịch sử thực tế BC02 / BK07 & Hồ sơ hủy/từ chối của TVV */}
                {selectedTvvHistory && (
                  <div className="border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowHistoryPanel((v) => !v)}
                      className="flex w-full items-center justify-between rounded-lg bg-[#F0F7FF] border border-[#0072CE]/25 px-3 py-2 text-xs font-bold text-[#003B73] hover:bg-[#E6F2FC] transition"
                    >
                      <span className="flex items-center gap-1.5">
                        <History className="w-4 h-4 text-[#0072CE]" />
                        Lịch sử thực tế BC02 / BK07 &amp; Hồ sơ hủy/từ chối (
                        {selectedTvvHistory.monthlyRows.length} kỳ
                        {selectedTvvHistory.rejectedContracts.length > 0
                          ? ` • ${selectedTvvHistory.rejectedContracts.length} hồ sơ hủy/từ chối`
                          : ''}
                        )
                      </span>
                      {showHistoryPanel ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {showHistoryPanel && (
                      <div className="mt-2.5 space-y-3 rounded-xl bg-slate-50/70 p-3.5 border border-slate-200">
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                          <span>
                            Ký quỹ đã trích (REC-013 BK07):{' '}
                            <strong className="font-mono text-[#003B73]">
                              {formatVND(selectedTvvHistory.totalRec013)}
                            </strong>
                          </span>
                        </div>

                        <div className="overflow-x-auto max-h-[360px] overflow-y-auto rounded-lg border border-slate-200/75 bg-white">
                          <table className="w-full text-[11px] table-sticky">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-2.5 py-2 text-left">Tháng</th>
                                <th className="px-2.5 py-2 num-cell tabular-nums text-right">HĐ hiệu lực</th>
                                <th className="px-2.5 py-2 num-cell tabular-nums text-right">IP BC02</th>
                                <th className="px-2.5 py-2 num-cell tabular-nums text-right">HH01</th>
                                <th className="px-2.5 py-2 num-cell tabular-nums text-right">Thưởng CS/CT</th>
                                <th className="px-2.5 py-2 num-cell tabular-nums text-right">REC-013</th>
                                <th className="px-2.5 py-2 num-cell tabular-nums text-right">Thực nhận PAY-100</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {selectedTvvHistory.monthlyRows.map((row) => (
                                <tr key={row.period}>
                                  <td className="px-2.5 py-1.5 font-mono font-bold text-[#003B73] text-left">
                                    {row.period}
                                  </td>
                                  <td className="px-2.5 py-1.5 num-cell tabular-nums text-right font-mono">
                                    {row.effectiveCount}
                                    {row.rejectedCount > 0 && (
                                      <span className="text-rose-600 ml-1">
                                        (+{row.rejectedCount} hủy)
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 num-cell tabular-nums text-right font-mono">
                                    {formatMillion(row.ip)}
                                  </td>
                                  <td className="px-2.5 py-1.5 num-cell tabular-nums text-right font-mono">
                                    {formatVND(row.hh01, false)}
                                  </td>
                                  <td className="px-2.5 py-1.5 num-cell tabular-nums text-right font-mono">
                                    {formatVND(row.policy + row.promo, false)}
                                  </td>
                                  <td className="px-2.5 py-1.5 num-cell tabular-nums text-right font-mono text-rose-600">
                                    {row.rec013 > 0 ? `-${formatVND(row.rec013, false)}` : '0'}
                                  </td>
                                  <td className="px-2.5 py-1.5 num-cell tabular-nums text-right font-mono font-bold text-[#003B73]">
                                    {formatVND(row.pay100, false)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {selectedTvvHistory.rejectedContracts.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-bold text-rose-700">
                              Hồ sơ hủy / từ chối / hết hiệu lực ({selectedTvvHistory.rejectedContracts.length}{' '}
                              hồ sơ — KHÔNG tính doanh số):
                            </div>
                            <div className="space-y-1">
                              {selectedTvvHistory.rejectedContracts.map((rc) => (
                                <div
                                  key={rc.gycNumber}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50/70 border border-rose-200 px-2.5 py-1.5 text-[11px]"
                                >
                                  <div>
                                    <span className="font-mono font-semibold text-rose-900">
                                      {rc.gycNumber}
                                    </span>{' '}
                                    — {rc.policyHolder} ({rc.productName || 'SP'})
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                      {rc.status}
                                    </span>
                                    <span className="font-mono text-slate-500">
                                      {formatMillion(rc.ip)}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Thẻ Nhắc nhở nổi bật: Số phí còn thiếu để đạt mốc thưởng & Memo tiếp theo */}
              <MilestoneReminderPanel
                reminders={tvvMilestones}
                title={`Nhắc nhở mốc thưởng & Memo tiếp theo — TVV ${selectedTvv.name}`}
              />

              {/* Khối Kết quả tính thu nhập chi tiết + ProgressBar */}
              <div className="card-bvnt p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#003B73] flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#D4AF37]" />
                    BẢNG TÍNH CHI TIẾT THU NHẬP TVV
                  </h3>
                  <div className="text-xs text-slate-500">
                    Di chuột hoặc bấm biểu tượng <strong className="text-[#0072CE]">(i)</strong> để
                    xem công thức chi tiết
                  </div>
                </div>

                {/* Progress Bar khoảng cách nấc thưởng kế tiếp */}
                {(() => {
                  const next = getNextMilestone(selectedRes);
                  return (
                    <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3.5">
                      <ProgressBar
                        label={next.label}
                        current={next.current}
                        target={next.target}
                        currentText={formatMillion(next.current)}
                        targetText={formatMillion(next.target)}
                        gapText={next.gapText}
                        color="blue"
                      />
                    </div>
                  );
                })()}

                {/* Các dòng thu nhập */}
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-white">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                      1. Hoa hồng khai thác (FYC)
                      <FormulaTooltip note={selectedRes.formulas.fyc} />
                    </div>
                    <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                      {formatVND(selectedRes.fyc)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between px-4 py-2.5 bg-white">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                      2a. Thưởng Tháng TVV mới (T1–T12)
                      <FormulaTooltip note={selectedRes.formulas.newAgentMonthly} />
                    </div>
                    <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                      {formatVND(selectedRes.newAgentMonthlyBonus)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between px-4 py-2.5 bg-white">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                      2b. Thưởng Chặng TVV mới (Chặng {selectedRes.stageIndex || '—'})
                      <FormulaTooltip note={selectedRes.formulas.newAgentStage} />
                    </div>
                    <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                      {formatVND(selectedRes.newAgentStageBonus)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between px-4 py-2.5 bg-white">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                      3. Thưởng Năng suất tháng ({formatPercent(selectedRes.monthlyProductivityRate, 0)})
                      <FormulaTooltip note={selectedRes.formulas.productivity} />
                    </div>
                    <span className="num-cell font-mono font-bold text-sm text-[#003B73]">
                      {formatVND(selectedRes.monthlyProductivityBonus)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/70">
                    <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-700">
                      <span>4. Thưởng Quý TVV ({formatPercent(selectedRes.quarterRate, 0)})</span>
                      <FormulaTooltip note={selectedRes.formulas.quarterly} />
                      <label className="ml-1 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 cursor-pointer hover:border-[#0072CE]">
                        <input
                          type="checkbox"
                          checked={settings.includeQuarterly}
                          onChange={(e) =>
                            onUpdateSettings({ includeQuarterly: e.target.checked })
                          }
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
                    <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-700">
                      <span>5. Thưởng Tháng 13</span>
                      <FormulaTooltip note={selectedRes.formulas.thirteenthMonth} />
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
                      {formatVND(selectedRes.thirteenthMonthBonus)}
                    </span>
                  </div>

                  {/* Thưởng Memo ngắn hạn */}
                  <div className="px-4 py-3 bg-[#FBF5DF]/50">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-amber-900">
                        6. Thưởng thêm ngắn hạn (Memo đang bật)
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
                        {selectedRes.memoGifts.map((g, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-bold text-amber-950"
                          >
                            <Gift className="w-3 h-3" />
                            {g}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Khối Gross -> Ký quỹ -> Thực nhận Net */}
                <div className="rounded-2xl bg-gradient-to-r from-[#002850] to-[#00498D] p-4 sm:p-5 text-white grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                  <div>
                    <div className="text-xs text-sky-200">Tổng trước cấn trừ (Gross)</div>
                    <div className="font-mono text-lg font-bold mt-0.5">
                      {formatVND(selectedRes.grossTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-rose-200 flex items-center gap-1">
                      Cấn trừ Ký quỹ kỳ này
                    </div>
                    <div
                      className={`font-mono text-lg font-bold mt-0.5 ${
                        selectedRes.depositDeductedThisPeriod > 0
                          ? 'text-rose-300'
                          : selectedRes.isDepositCompleted
                          ? 'text-emerald-300'
                          : 'text-amber-200'
                      }`}
                    >
                      {selectedRes.depositDeductedThisPeriod > 0
                        ? `- ${formatVND(selectedRes.depositDeductedThisPeriod)}`
                        : selectedRes.isDepositCompleted
                        ? '0 đ (Đã đủ ký quỹ)'
                        : `0 đ (Còn thiếu ${formatVND(selectedRes.depositRemainingBefore)})`}
                    </div>
                  </div>
                  <div className="sm:text-right border-t sm:border-t-0 sm:border-l border-white/20 pt-3 sm:pt-0 sm:pl-4">
                    <div className="text-xs font-bold text-[#FDE68A] uppercase">
                      Thực nhận TVV (Net)
                    </div>
                    <div className="font-mono tabular-nums text-2xl sm:text-3xl font-extrabold tracking-tight text-[#FDE047] mt-0.5">
                      {formatVND(selectedRes.netIncome)}
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="card-bvnt p-10 text-center text-sm text-slate-500">
              Chưa có Tư vấn viên nào. Hãy bấm <strong>+ Thêm Đại lý mới</strong> hoặc nạp{' '}
              <strong>Mẫu Ban Nguyễn Văn Bình</strong>.
            </div>
          )}
        </div>
      </div>

      {/* Bảng tổng hợp toàn bộ TVV */}
      <div className="card-bvnt overflow-hidden border border-slate-200/75">
        <div className="bg-[#003B73] px-4 py-3 text-white flex items-center justify-between">
          <h3 className="text-sm font-bold">Bảng tổng hợp toàn bộ Tư vấn viên ({tvvs.length})</h3>
          <span className="text-xs text-sky-200">Đơn vị: VNĐ (căn phải) • Bấm Sửa nhanh để chỉnh tại chỗ</span>
        </div>
        <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
          <table className="w-full text-xs table-sticky">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5 text-left">Họ tên / Mã</th>
                <th className="px-3 py-2.5 text-center">Thâm niên</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">HĐ</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">IP / FYP</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">FYC</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">Thưởng TVVm</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">Memo</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">Gross</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">Ký quỹ</th>
                <th className="px-3 py-2.5 num-cell tabular-nums text-right">Thực nhận Net</th>
                <th className="px-3 py-2.5 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tvvs.map((t) => {
                const r = tvvMap[t.id];
                if (!r) return null;
                const isEditing = quickEditTvvId === t.id;
                return (
                  <React.Fragment key={t.id}>
                    <tr
                      onClick={() => setSelectedId(t.id)}
                      className={`cursor-pointer transition ${
                        t.id === activeId ? 'bg-[#E6F2FC]/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3 py-2.5 text-left">
                        <div className="font-bold text-[#003B73]">{t.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{t.agentCode}</div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono tabular-nums">
                          T{r.tenureMonth}
                        </span>
                        {r.isStandardActive && (
                          <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            HĐC
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{r.contractCount}</td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono font-semibold">
                        {formatMillion(r.totalIP)}
                      </td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{formatVND(r.fyc, false)}</td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">
                        {formatVND(r.newAgentTotalBonus, false)}
                      </td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono text-amber-800 font-semibold">
                        {formatVND(r.memoCashTotal, false)}
                      </td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono font-bold text-slate-800">
                        {formatVND(r.grossTotal, false)}
                      </td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono text-rose-600">
                        {r.isDepositCompleted ? (
                          <span className="text-emerald-700 font-semibold">Đã đủ</span>
                        ) : (
                          `-${formatVND(r.depositDeductedThisPeriod, false)}`
                        )}
                      </td>
                      <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono font-extrabold text-[#003B73]">
                        {formatVND(r.netIncome, false)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => handleOpenQuickEditTvv(t, e)}
                            title={`Sửa nhanh ${t.name}`}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition inline-flex items-center gap-1 ${
                              isEditing
                                ? 'border-[#0072CE] bg-[#0072CE] text-white'
                                : 'border-slate-200 bg-white text-[#003B73] hover:bg-[#E6F2FC]'
                            }`}
                          >
                            <PenLine className="w-3 h-3" />
                            Sửa nhanh
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenPayslip(r);
                            }}
                            className="rounded-lg bg-[#FBF5DF] hover:bg-[#D4AF37]/30 px-2 py-1 text-[11px] font-bold text-[#003B73]"
                          >
                            Zalo
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteTvv(t.id);
                            }}
                            title={`Xóa đại lý ${t.name}`}
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isEditing && (
                      <tr
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={handleQuickEditKeyDown}
                        className="bg-[#F0F7FF] border-y border-[#0072CE]/30"
                      >
                        <td colSpan={11} className="px-4 py-3">
                          <div className="flex flex-wrap items-end gap-3">
                            <div className="min-w-[180px] flex-1">
                              <label className="block text-[10px] font-bold text-[#003B73] mb-1">
                                Họ và tên TVV
                              </label>
                              <input
                                type="text"
                                autoFocus
                                value={quickEditDraft.name}
                                onChange={(e) =>
                                  setQuickEditDraft((d) => ({ ...d, name: e.target.value }))
                                }
                                className="input-bvnt text-xs py-1.5"
                              />
                            </div>
                            <div className="w-40">
                              <label className="block text-[10px] font-bold text-[#003B73] mb-1">
                                Ngày bắt đầu
                              </label>
                              <input
                                type="date"
                                value={quickEditDraft.startDate}
                                onChange={(e) =>
                                  setQuickEditDraft((d) => ({ ...d, startDate: e.target.value }))
                                }
                                className="input-bvnt text-xs py-1.5"
                              />
                            </div>
                            <div className="w-44">
                              <label className="block text-[10px] font-bold text-[#003B73] mb-1">
                                Tiền ký quỹ đã đóng (VNĐ)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={2_000_000}
                                step={50_000}
                                value={quickEditDraft.depositPaidPreviously}
                                onChange={(e) =>
                                  setQuickEditDraft((d) => ({
                                    ...d,
                                    depositPaidPreviously: Number(e.target.value) || 0,
                                  }))
                                }
                                className="input-bvnt text-xs py-1.5 font-mono tabular-nums text-right"
                              />
                            </div>
                            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={quickEditDraft.completedAS1}
                                onChange={(e) =>
                                  setQuickEditDraft((d) => ({
                                    ...d,
                                    completedAS1: e.target.checked,
                                  }))
                                }
                                className="rounded border-slate-300 text-[#0072CE]"
                              />
                              AS1.i.1
                            </label>
                            <div className="flex items-center gap-1.5 ml-auto">
                              <button
                                type="button"
                                onClick={handleSaveQuickEditTvv}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#003B73] hover:bg-[#002850] px-3 py-1.5 text-xs font-bold text-white transition"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Lưu (Enter)
                              </button>
                              <button
                                type="button"
                                onClick={handleCancelQuickEditTvv}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition"
                              >
                                <X className="w-3.5 h-3.5" />
                                Hủy (Esc)
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot className="bg-[#003B73]/5 font-bold text-[#003B73] border-t-2 border-[#003B73]/20">
              <tr>
                <td className="px-3 py-2.5 text-left">TỔNG CỘNG ({tvvs.length} TVV)</td>
                <td className="px-3 py-2.5 text-center">{totals.hdc} HĐC</td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{totals.contracts}</td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{formatMillion(totals.ip)}</td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{formatVND(totals.fyc, false)}</td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{formatVND(totals.newBonus, false)}</td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{formatVND(totals.memo, false)}</td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono">{formatVND(totals.gross, false)}</td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono text-rose-700">
                  -{formatVND(totals.deposit, false)}
                </td>
                <td className="px-3 py-2.5 num-cell tabular-nums text-right font-mono text-sm">
                  {formatVND(totals.net)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
        </>
      )}

      {/* Modal Thêm / Sửa Hợp đồng tách Phí SP chính (30%) & SP bổ trợ (20%) */}
      {selectedTvv && (
        <ContractEditorModal
          open={contractModal.open}
          tvvName={selectedTvv.name}
          tvvCode={selectedTvv.agentCode}
          settings={settings}
          initialContract={contractModal.contract}
          targetPeriod={contractModal.targetPeriod}
          onClose={() => setContractModal((prev) => ({ ...prev, open: false }))}
          onSave={handleSaveContractFromModal}
        />
      )}
    </div>
  );
};
