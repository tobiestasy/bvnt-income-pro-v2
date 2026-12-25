import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Edit3,
  FileUp,
  Network,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AgentTVV,
  BmCalculationResult,
  Contract,
  PumCalculationResult,
  RoleType,
  SystemState,
  TvvCalculationResult,
  UmCalculationResult,
} from '../../types/bvnt';
import { applyMemoPresetForMonth } from '../../data/preloadedMemos';
import { resolveTvvManagerChain } from '../../utils/agentAdmin';
import { buildTvvLedger } from '../../utils/contractLedger';
import { formatDateVN, formatMillion, formatVND, generateId, getPeriodKey } from '../../utils/format';
import { calcDefaultPremiumSplit, evaluateSystem } from '../../utils/policyEngine';
import { useAppStore } from '../../store/useAppStore';
import { MoneyInput } from '../common/MoneyInput';
import { RosterImportModal } from '../common/RosterImportModal';
import { Drawer } from '../ui/Drawer';

interface StructureTabProps {
  state: SystemState;
  onUpdateTvv: (tvvId: string, patch: Partial<AgentTVV>) => void;
  onShowToast?: (msg: string) => void;
  onOpenBmPayslip: (res: BmCalculationResult, periodLabel: string) => void;
  onOpenUmPayslip: (res: UmCalculationResult, periodLabel: string) => void;
  onOpenPumPayslip: (res: PumCalculationResult, periodLabel: string) => void;
  onOpenTvvPayslip: (res: TvvCalculationResult, periodLabel: string) => void;
}

type SelectedPersonDetail =
  | { role: 'BM'; res: BmCalculationResult }
  | { role: 'UM'; res: UmCalculationResult }
  | { role: 'PUM'; res: PumCalculationResult }
  | { role: 'TVV'; res: TvvCalculationResult };

interface QuickForecastSummaryBanner {
  tvvName: string;
  periodLabel: string;
  tvvRes: TvvCalculationResult;
  pumRes?: PumCalculationResult;
  umRes?: UmCalculationResult;
  bmRes: BmCalculationResult;
}

function getLastDayOfMonth(year: number, month: number): string {
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

function buildPlannedContract(
  ipValue: number,
  submitDate: string,
  customerName: string,
  selectedPeriod: string,
  existingId?: string
): Contract {
  const safeIp = Math.max(0, Math.round(ipValue || 0));
  const split = calcDefaultPremiumSplit(safeIp);
  const cleanName = customerName.trim() || `KH Dự kiến T${selectedPeriod.slice(5, 7)}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  const periodTag = selectedPeriod.replace('-', '');
  return {
    id: existingId || generateId('plan'),
    gycNumber: `GYC-DK-${periodTag}-${rand}`,
    policyNumber: `DK-${periodTag}-${rand}`,
    customerName: cleanName,
    insuredName: cleanName,
    mainPremium: split.mainPremium,
    riderPremium: split.riderPremium,
    mainRate: split.mainRate,
    riderRate: split.riderRate,
    ip: safeIp,
    fyp: safeIp,
    afyp: safeIp,
    totalPremium: safeIp,
    commissionRate: split.avgRate,
    submitDate: submitDate || `${selectedPeriod}-05`,
    issueDate: submitDate || `${selectedPeriod}-05`,
    planStatus: 'planned',
  };
}

interface TvvTreeCardProps {
  res: TvvCalculationResult;
  badgeClass: string;
  extraClassName?: string;
  onSelect: (res: TvvCalculationResult) => void;
  onDoubleClickPlan: (tvv: AgentTVV) => void;
}

const TvvTreeCard: React.FC<TvvTreeCardProps> = memo(
  ({
    res,
    badgeClass,
    extraClassName = 'border-slate-200/80 hover:border-emerald-500 hover:bg-emerald-50/30',
    onSelect,
    onDoubleClickPlan,
  }) => (
    <button
      type="button"
      onClick={() => onSelect(res)}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDoubleClickPlan(res.tvv);
      }}
      title="Click đúp để nhập HĐ dự kiến • Click đơn để xem thu nhập"
      className={`group w-52 rounded-lg border bg-white p-2.5 text-left shadow-2xs transition block ${extraClassName}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className={`rounded px-1.5 py-0.2 text-[9px] font-bold ${badgeClass}`}>TVV</span>
        <span className="font-mono text-[10px] text-slate-400">{res.tvv.agentCode}</span>
      </div>
      <div className="text-xs font-bold text-slate-800 mt-0.5 truncate">{res.tvv.name}</div>
      <div className="mt-1 flex items-center justify-between text-[10px]">
        <span className={res.isStandardActive ? 'text-emerald-700 font-bold' : 'text-slate-400'}>
          {res.isStandardActive ? '✓ Đạt HĐC' : 'Chưa HĐC'}
        </span>
        <span className="font-mono tabular-nums font-bold text-[#003B73]">
          IP: {formatMillion(res.totalIP)}
        </span>
      </div>
      <div className="mt-1.5 pt-1 border-t border-slate-100 text-[9px] text-slate-400 group-hover:text-[#0072CE] flex items-center justify-between gap-1 transition">
        <span className="truncate">Click đúp để nhập HĐ dự kiến</span>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDoubleClickPlan(res.tvv);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onDoubleClickPlan(res.tvv);
            }
          }}
          className="shrink-0 inline-flex items-center gap-0.5 rounded bg-sky-50 hover:bg-[#0072CE] text-[#0072CE] hover:text-white border border-sky-200 px-1.5 py-0.5 font-bold transition"
          title="Bấm để mở nhanh hộp thoại nhập HĐ dự kiến tháng"
        >
          <Sparkles className="w-2.5 h-2.5" />
          + Dự kiến
        </span>
      </div>
    </button>
  )
);

export const StructureTab: React.FC<StructureTabProps> = ({
  state,
  onUpdateTvv,
  onShowToast,
  onOpenBmPayslip,
  onOpenUmPayslip,
  onOpenPumPayslip,
  onOpenTvvPayslip,
}) => {
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);
  const rosterInputRef = useRef<HTMLInputElement>(null);
  const applyParsedTvvRoster = useAppStore((s) => s.applyParsedTvvRoster);
  const [rosterModalState, setRosterModalState] = useState<{ open: boolean; file: File | null }>({
    open: false,
    file: null,
  });
  const [selectedPeriod, setSelectedPeriod] = useState<string>(currentPeriod);
  const [zoom, setZoom] = useState<number>(100);
  const [selectedPerson, setSelectedPerson] = useState<SelectedPersonDetail | null>(null);

  // State cho Modal nhập nhanh Hợp đồng Dự kiến khi click đúp vào TVV
  const [quickPlanTvvId, setQuickPlanTvvId] = useState<string | null>(null);
  const [draftContracts, setDraftContracts] = useState<Contract[]>([]);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [formIp, setFormIp] = useState<number>(20_000_000);
  const [formSubmitDate, setFormSubmitDate] = useState<string>(`${currentPeriod}-05`);
  const [formCustomerName, setFormCustomerName] = useState<string>('');
  const [formDirty, setFormDirty] = useState<boolean>(false);
  const [lastForecastBanner, setLastForecastBanner] =
    useState<QuickForecastSummaryBanner | null>(null);

  const selectablePeriods = useMemo(() => {
    const s = new Set<string>([
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      currentPeriod,
    ]);
    for (const r of state.bc02Records || []) {
      s.add(getPeriodKey(r.evalYear, r.evalMonth));
    }
    return Array.from(s).sort();
  }, [currentPeriod, state.bc02Records]);

  const [selYearStr, selMonthStr] = selectedPeriod.split('-');
  const selYear = Number(selYearStr) || state.settings.evalYear;
  const selMonth = Number(selMonthStr) || state.settings.evalMonth;
  const periodLabel = `Tháng ${selMonthStr}/${selYear}`;
  const cutoffDate = getLastDayOfMonth(selYear, selMonth);

  // Lọc nhân sự & đánh giá doanh số/thu nhập theo đúng tháng đang chọn
  const periodView = useMemo(() => {
    const isActiveInPeriod = (startDate?: string) => !startDate || startDate <= cutoffDate;

    const visibleTvvs: AgentTVV[] = state.tvvs
      .filter((t) => isActiveInPeriod(t.startDate))
      .map((t) => {
        if (selectedPeriod === currentPeriod) {
          return t;
        }
        const ledgerRows = buildTvvLedger(state, t.id).filter(
          (row) => row.period === selectedPeriod && row.status !== 'cancelled'
        );
        const mappedContracts: Contract[] = ledgerRows.map((row) => ({
          id: row.contractId || row.key,
          gycNumber: row.gycNumber,
          policyNumber: row.policyNumber,
          customerName: row.policyHolder,
          insuredName: row.insuredName,
          mainPremium: row.mainPremium,
          riderPremium: row.riderPremium,
          mainRate: row.mainRate,
          riderRate: row.riderRate,
          ip: row.ip,
          fyp: row.ip,
          afyp: row.afyp,
          totalPremium: row.afyp,
          commissionRate: row.avgRate,
          submitDate: row.submitDate,
          issueDate: row.issueDate,
          planStatus: row.status === 'planned' ? 'planned' : 'issued',
        }));
        return {
          ...t,
          contracts: mappedContracts,
        };
      });

    const visibleTvvIds = new Set(visibleTvvs.map((t) => t.id));
    const visiblePums = state.pums
      .filter((p) => isActiveInPeriod(p.startDate))
      .map((p) => ({
        ...p,
        tvvIds: p.tvvIds.filter((id) => visibleTvvIds.has(id)),
      }));
    const visiblePumIds = new Set(visiblePums.map((p) => p.id));

    const visibleUms = state.ums
      .filter((u) => isActiveInPeriod(u.startDate))
      .map((u) => ({
        ...u,
        pumIds: u.pumIds.filter((id) => visiblePumIds.has(id)),
        directTvvIds: u.directTvvIds.filter((id) => visibleTvvIds.has(id)),
      }));
    const visibleUmIds = new Set(visibleUms.map((u) => u.id));

    const periodState: SystemState = {
      ...state,
      settings: {
        ...state.settings,
        evalYear: selYear,
        evalMonth: selMonth,
      },
      tvvs: visibleTvvs,
      pums: visiblePums,
      ums: visibleUms,
      bm: {
        ...state.bm,
        indirectUmIds: state.bm.indirectUmIds.filter((id) => visibleUmIds.has(id)),
        directPumIds: state.bm.directPumIds.filter((id) => visiblePumIds.has(id)),
        directTvvIds: state.bm.directTvvIds.filter((id) => visibleTvvIds.has(id)),
      },
      memos: applyMemoPresetForMonth(state.memos, selYear, selMonth),
    };

    const evaluation = evaluateSystem(periodState);

    const assignedTvvIds = new Set<string>();
    for (const p of visiblePums) {
      for (const id of p.tvvIds) assignedTvvIds.add(id);
    }
    for (const u of visibleUms) {
      for (const id of u.directTvvIds) assignedTvvIds.add(id);
    }
    for (const id of periodState.bm.directTvvIds) assignedTvvIds.add(id);

    const orphanTvvs = visibleTvvs
      .filter((t) => !assignedTvvIds.has(t.id))
      .map((t) => evaluation.tvvMap[t.id])
      .filter(Boolean);

    return {
      periodState,
      evaluation,
      orphanTvvs,
      totalVisibleCount: 1 + visibleUms.length + visiblePums.length + visibleTvvs.length,
    };
  }, [state, selectedPeriod, currentPeriod, cutoffDate, selYear, selMonth]);

  const { periodState, evaluation, orphanTvvs, totalVisibleCount } = periodView;
  const bmRes = evaluation.bmResult;

  const badgeStyles: Record<RoleType, string> = {
    BM: 'bg-[#D4AF37] text-[#002850]',
    UM: 'bg-[#0072CE] text-white',
    PUM: 'bg-amber-500 text-white',
    TVV: 'bg-emerald-600 text-white',
  };

  const quickPlanTvv = useMemo(
    () => (quickPlanTvvId ? state.tvvs.find((t) => t.id === quickPlanTvvId) ?? null : null),
    [quickPlanTvvId, state.tvvs]
  );

  const handleSelectTvv = useCallback((res: TvvCalculationResult) => {
    setSelectedPerson({ role: 'TVV', res });
  }, []);

  const openQuickPlannedModal = useCallback(
    (tvv: AgentTVV) => {
      setSelectedPerson(null);
      setQuickPlanTvvId(tvv.id);
      setEditingDraftId(null);
      setFormIp(20_000_000);
      setFormSubmitDate(`${selectedPeriod}-05`);
      setFormCustomerName('');
      setFormDirty(false);

      if (selectedPeriod === currentPeriod) {
        setDraftContracts([...(tvv.contracts || [])]);
      } else {
        const existingInPeriod = (tvv.contractHistory || []).filter(
          (c) => (c.submitDate || '').slice(0, 7) === selectedPeriod
        );
        setDraftContracts([...existingInPeriod]);
      }
    },
    [selectedPeriod, currentPeriod]
  );

  const closeQuickPlannedModal = useCallback(() => {
    setQuickPlanTvvId(null);
    setEditingDraftId(null);
    setFormDirty(false);
  }, []);

  const draftTotalIp = useMemo(
    () => draftContracts.reduce((s, c) => s + (c.ip || 0), 0),
    [draftContracts]
  );

  const formSplitPreview = useMemo(() => calcDefaultPremiumSplit(formIp), [formIp]);

  // Danh sách hợp đồng hiệu lực dự kiến sau khi gộp form nếu người dùng đang nhập dở mà bấm Lưu & Dự báo
  const effectiveDraftContracts = useMemo(() => {
    if (!formDirty || formIp <= 0) return draftContracts;
    if (editingDraftId) {
      return draftContracts.map((c) =>
        c.id === editingDraftId
          ? buildPlannedContract(formIp, formSubmitDate, formCustomerName, selectedPeriod, c.id)
          : c
      );
    }
    return [
      ...draftContracts,
      buildPlannedContract(formIp, formSubmitDate, formCustomerName, selectedPeriod, 'pending_form'),
    ];
  }, [draftContracts, formDirty, formIp, editingDraftId, formSubmitDate, formCustomerName, selectedPeriod]);

  // Tính toán Live Preview thu nhập TVV & PUM / UM / BM ngay trong Modal
  const liveModalPreview = useMemo(() => {
    if (!quickPlanTvv) return null;
    const simulatedState: SystemState = {
      ...periodState,
      tvvs: periodState.tvvs.map((t) =>
        t.id === quickPlanTvv.id ? { ...t, contracts: effectiveDraftContracts } : t
      ),
    };
    const simEval = evaluateSystem(simulatedState);
    const chain = resolveTvvManagerChain(state, quickPlanTvv.id);

    const tvvRes = simEval.tvvMap[quickPlanTvv.id];
    const pumRes = chain.pum ? simEval.pumMap[chain.pum.id] : undefined;
    const umRes = chain.um ? simEval.umMap[chain.um.id] : undefined;
    const simBmRes = simEval.bmResult;

    return { tvvRes, pumRes, umRes, bmRes: simBmRes };
  }, [quickPlanTvv, periodState, effectiveDraftContracts, state]);

  const handleAddOrUpdateDraftRow = useCallback(() => {
    if (formIp <= 0) return;
    if (editingDraftId) {
      setDraftContracts((prev) =>
        prev.map((c) =>
          c.id === editingDraftId
            ? buildPlannedContract(formIp, formSubmitDate, formCustomerName, selectedPeriod, c.id)
            : c
        )
      );
      setEditingDraftId(null);
    } else {
      const created = buildPlannedContract(
        formIp,
        formSubmitDate,
        formCustomerName,
        selectedPeriod
      );
      setDraftContracts((prev) => [...prev, created]);
    }
    setFormIp(20_000_000);
    setFormSubmitDate(`${selectedPeriod}-05`);
    setFormCustomerName('');
    setFormDirty(false);
  }, [formIp, editingDraftId, formSubmitDate, formCustomerName, selectedPeriod]);

  const handleEditDraftRow = useCallback(
    (c: Contract) => {
      setEditingDraftId(c.id);
      setFormIp(c.ip || c.afyp || 0);
      setFormSubmitDate(c.submitDate || `${selectedPeriod}-05`);
      setFormCustomerName(c.customerName || '');
      setFormDirty(true);
    },
    [selectedPeriod]
  );

  const handleDeleteDraftRow = useCallback(
    (id: string) => {
      setDraftContracts((prev) => prev.filter((c) => c.id !== id));
      if (editingDraftId === id) {
        setEditingDraftId(null);
        setFormIp(20_000_000);
        setFormCustomerName('');
        setFormDirty(false);
      }
    },
    [editingDraftId]
  );

  const handleSaveAndForecast = useCallback(() => {
    if (!quickPlanTvv) return;

    const finalContracts = effectiveDraftContracts.map((c) =>
      c.id === 'pending_form'
        ? buildPlannedContract(formIp, formSubmitDate, formCustomerName, selectedPeriod)
        : c
    );

    if (selectedPeriod === currentPeriod) {
      onUpdateTvv(quickPlanTvv.id, { contracts: finalContracts });
    } else {
      const otherHistory = (quickPlanTvv.contractHistory || []).filter(
        (c) => (c.submitDate || '').slice(0, 7) !== selectedPeriod
      );
      onUpdateTvv(quickPlanTvv.id, {
        contractHistory: [...otherHistory, ...finalContracts],
      });
    }

    if (liveModalPreview?.tvvRes) {
      setLastForecastBanner({
        tvvName: quickPlanTvv.name,
        periodLabel,
        tvvRes: liveModalPreview.tvvRes,
        pumRes: liveModalPreview.pumRes,
        umRes: liveModalPreview.umRes,
        bmRes: liveModalPreview.bmRes,
      });
    }

    onShowToast?.(
      `Đã lưu ${finalContracts.length} HĐ dự kiến cho TVV ${quickPlanTvv.name} (${periodLabel}) & đồng bộ toàn hệ thống!`
    );
    closeQuickPlannedModal();
  }, [
    quickPlanTvv,
    effectiveDraftContracts,
    formIp,
    formSubmitDate,
    formCustomerName,
    selectedPeriod,
    currentPeriod,
    onUpdateTvv,
    liveModalPreview,
    periodLabel,
    onShowToast,
    closeQuickPlannedModal,
  ]);

  return (
    <div className="space-y-5">
      {/* Thanh tiêu đề & Bộ lọc chọn Tháng + Thu phóng */}
      <div className="card-bvnt p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#003B73] text-[#FDE68A]">
              <Network className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-[#003B73]">
                Sơ đồ Cấu trúc Ban — Cây Tổ chức 4 Tầng
              </h2>
              <p className="text-xs text-slate-500">
                Hiển thị nhân sự có ngày bắt đầu &le; {cutoffDate} • Đang xem{' '}
                <strong className="text-[#003B73]">{totalVisibleCount} thành viên</strong> trong{' '}
                <strong>{periodLabel}</strong> (click đơn để xem thu nhập •{' '}
                <strong className="text-[#0072CE]">click đúp vào TVV để nhập HĐ dự kiến</strong>)
              </p>
            </div>
          </div>

          {/* Công cụ Nhập Danh sách Thành viên (.xlsx/.csv) + Thu phóng */}
          <div className="flex flex-wrap items-center gap-2">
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B3B] border border-[#E5B44B] px-3 py-1.5 text-xs font-extrabold text-[#E5B44B] shadow-sm hover:bg-[#132957] transition"
              title="Tải file APM01 / Danh sách Thành viên (.xlsx/.csv) và xem trước thay đổi"
            >
              <FileUp className="w-3.5 h-3.5" />
              Nhập / Cập nhật DS Thành viên (.xlsx)
            </button>

            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(70, z - 10))}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white transition"
              title="Thu nhỏ"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            {[75, 90, 100, 115].map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className={`rounded-lg px-2 py-1 text-xs font-bold transition ${
                  zoom === z
                    ? 'bg-[#003B73] text-[#FDE68A]'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                {z}%
              </button>
            ))}
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(125, z + 10))}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white transition"
              title="Phóng to"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
          </div>
        </div>

        {/* Bộ lọc chọn Tháng */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#003B73]">
            <Calendar className="w-3.5 h-3.5 text-[#0072CE]" />
            Xem cấu trúc &amp; doanh số theo tháng:
          </span>
          {selectablePeriods.map((p) => {
            const [y, m] = p.split('-');
            const active = selectedPeriod === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setSelectedPeriod(p)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  active
                    ? 'bg-[#003B73] text-[#FDE68A] shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0072CE]'
                }`}
              >
                Tháng {m}/{y}
                {p === currentPeriod ? ' (Đang xét)' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bảng tóm tắt nhanh dự báo thu nhập vừa cập nhật */}
      {lastForecastBanner && (
        <div className="card-bvnt border-2 border-emerald-400 bg-gradient-to-r from-emerald-50 via-white to-[#F0F7FF] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-[#003B73]">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Dự báo thu nhập sau khi cập nhật HĐ dự kiến — TVV {lastForecastBanner.tvvName} (
                {lastForecastBanner.periodLabel})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastForecastBanner(null)}
              className="rounded p-1 text-slate-400 hover:bg-slate-200/70"
              aria-label="Ẩn bảng tóm tắt dự báo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 text-left">Cấp bậc / Họ tên</th>
                  <th className="px-3 py-2 text-right">Doanh số IP</th>
                  <th className="px-3 py-2 text-right">Thu nhập Gross</th>
                  <th className="px-3 py-2 text-right">Cấn trừ (KQ / TNCN)</th>
                  <th className="px-3 py-2 text-right">Thực nhận Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-emerald-50/40 font-semibold">
                  <td className="px-3 py-2 text-[#003B73]">
                    <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] text-white mr-1.5">
                      TVV
                    </span>
                    {lastForecastBanner.tvvRes.tvv.name}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatMillion(lastForecastBanner.tvvRes.totalIP)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatVND(lastForecastBanner.tvvRes.grossTotal)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-rose-600">
                    -{formatVND(lastForecastBanner.tvvRes.depositDeductedThisPeriod)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-extrabold text-emerald-700">
                    {formatVND(lastForecastBanner.tvvRes.netIncome)}
                  </td>
                </tr>
                {lastForecastBanner.pumRes && (
                  <tr>
                    <td className="px-3 py-2 text-[#003B73]">
                      <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] text-white mr-1.5">
                        PUM
                      </span>
                      {lastForecastBanner.pumRes.pum.name}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatMillion(lastForecastBanner.pumRes.teamTotalIP)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatVND(lastForecastBanner.pumRes.grossTotal)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-rose-600">
                      -{formatVND(lastForecastBanner.pumRes.pitTax)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-extrabold text-[#003B73]">
                      {formatVND(lastForecastBanner.pumRes.netIncome)}
                    </td>
                  </tr>
                )}
                {lastForecastBanner.umRes && (
                  <tr>
                    <td className="px-3 py-2 text-[#003B73]">
                      <span className="rounded bg-[#0072CE] px-1.5 py-0.5 text-[10px] text-white mr-1.5">
                        UM
                      </span>
                      {lastForecastBanner.umRes.um.name}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatMillion(lastForecastBanner.umRes.groupTotalIP)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatVND(lastForecastBanner.umRes.grossTotal)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-rose-600">
                      -{formatVND(lastForecastBanner.umRes.pitTax)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-extrabold text-[#003B73]">
                      {formatVND(lastForecastBanner.umRes.netIncome)}
                    </td>
                  </tr>
                )}
                <tr className="bg-[#FBF5DF]/50 font-bold">
                  <td className="px-3 py-2 text-[#003B73]">
                    <span className="rounded bg-[#D4AF37] px-1.5 py-0.5 text-[10px] text-[#002850] mr-1.5">
                      BM
                    </span>
                    {lastForecastBanner.bmRes.bm.name}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatMillion(lastForecastBanner.bmRes.divisionTotalIP)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatVND(lastForecastBanner.bmRes.grossTotal)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-rose-600">
                    -{formatVND(lastForecastBanner.bmRes.pitTax)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-extrabold text-[#003B73]">
                    {formatVND(lastForecastBanner.bmRes.netIncome)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Khung Sơ đồ cây phân cấp (cuộn ngang mượt mà + thu phóng) */}
      <div className="card-bvnt p-5 overflow-x-auto bg-gradient-to-b from-slate-50/70 to-white min-h-[520px]">
        <div
          className="inline-flex min-w-full flex-col items-center pb-6 transition-transform origin-top-left"
          style={{ zoom: `${zoom}%` }}
        >
          {/* TẦNG 1: TRƯỞNG BAN (BM) */}
          <button
            type="button"
            onClick={() => setSelectedPerson({ role: 'BM', res: bmRes })}
            className="w-72 rounded-2xl border-2 border-[#D4AF37] bg-gradient-to-br from-[#002850] to-[#00498D] p-4 text-left text-white shadow-lg hover:scale-[1.02] transition"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${badgeStyles.BM}`}>
                BM — Trưởng ban
              </span>
              <span className="font-mono text-[11px] text-sky-200">{bmRes.bm.agentCode}</span>
            </div>
            <div className="text-base font-extrabold text-[#FDE68A] flex items-center gap-1.5">
              <Building2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{bmRes.bm.name}</span>
            </div>
            <div className="mt-2 pt-2 border-t border-white/20 flex items-center justify-between text-xs">
              <span className="text-sky-100">IP toàn Ban:</span>
              <span className="font-mono font-extrabold text-[#FDE047]">
                {formatMillion(bmRes.divisionTotalIP)} ({bmRes.divisionStandardActiveCount} HĐC)
              </span>
            </div>
          </button>

          {/* Đường nối dọc từ BM xuống nhánh Tầng 2 */}
          <div className="h-7 w-0.5 bg-[#0072CE]/50" />

          {/* TẦNG 2: CÁC TRƯỞNG NHÓM (UM) & NHÓM TRỰC TIẾP BM */}
          <div className="relative flex items-start justify-center gap-8 pt-6 border-t-2 border-[#0072CE]/40">
            {/* Nhánh nhóm trực tiếp BM (nếu có PUM hoặc TVV trực tiếp) */}
            {(bmRes.directGroupResult.pumResults.length > 0 ||
              bmRes.directGroupResult.memberRows.length > 0) && (
              <div className="relative flex flex-col items-center">
                <div className="absolute -top-6 h-6 w-0.5 bg-[#0072CE]/40" />
                <div className="w-60 rounded-xl border-2 border-emerald-500 bg-emerald-50 p-3 shadow-sm text-left">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                      Nhóm trực tiếp BM
                    </span>
                    <span className="font-mono text-[10px] text-emerald-800">
                      {bmRes.bm.agentCode}
                    </span>
                  </div>
                  <div className="text-sm font-extrabold text-emerald-950 truncate">
                    {bmRes.bm.name}
                  </div>
                  <div className="mt-1.5 pt-1.5 border-t border-emerald-200 flex items-center justify-between text-[11px]">
                    <span className="text-emerald-800">IP nhánh:</span>
                    <span className="font-mono font-bold text-emerald-950">
                      {formatMillion(bmRes.directGroupResult.groupTotalIP)} (
                      {bmRes.directGroupResult.groupStandardActiveCount} HĐC)
                    </span>
                  </div>
                </div>

                {/* Tầng 3 & 4 dưới nhóm trực tiếp BM */}
                <div className="h-5 w-0.5 bg-emerald-400" />
                <div className="flex flex-col items-center gap-2 border-t-2 border-emerald-300 pt-3">
                  {bmRes.directGroupResult.pumResults.map((p) => (
                    <div key={p.pum.id} className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPerson({ role: 'PUM', res: p })}
                        className="w-56 rounded-xl border border-amber-400 bg-amber-50 p-2.5 text-left shadow-xs hover:shadow-md transition"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeStyles.PUM}`}>
                            PUM
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">{p.pum.agentCode}</span>
                        </div>
                        <div className="text-xs font-extrabold text-[#003B73] mt-1 truncate">
                          {p.pum.name}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px]">
                          <span className="text-slate-600">IP nhánh:</span>
                          <span className="font-mono font-bold text-amber-900">
                            {formatMillion(p.teamTotalIP)} ({p.teamStandardActiveCount} HĐC)
                          </span>
                        </div>
                      </button>
                      <div className="pl-3 border-l-2 border-amber-300 space-y-1.5">
                        {p.teamTvvs.map((t) => (
                          <TvvTreeCard
                            key={t.tvv.id}
                            res={t}
                            badgeClass={badgeStyles.TVV}
                            onSelect={handleSelectTvv}
                            onDoubleClickPlan={openQuickPlannedModal}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                  {bmRes.directGroupResult.memberRows
                    .filter((m) => !m.viaPumName)
                    .map((m) => (
                      <TvvTreeCard
                        key={m.tvvResult.tvv.id}
                        res={m.tvvResult}
                        badgeClass={badgeStyles.TVV}
                        onSelect={handleSelectTvv}
                        onDoubleClickPlan={openQuickPlannedModal}
                      />
                    ))}
                </div>
              </div>
            )}

            {/* Các nhánh UM */}
            {bmRes.indirectUmResults.map((um) => {
              const directTvvsOfUm = um.memberRows.filter((m) => !m.viaPumName);
              return (
                <div key={um.um.id} className="relative flex flex-col items-center">
                  <div className="absolute -top-6 h-6 w-0.5 bg-[#0072CE]/40" />

                  {/* Thẻ UM (Tầng 2) */}
                  <button
                    type="button"
                    onClick={() => setSelectedPerson({ role: 'UM', res: um })}
                    className="w-64 rounded-xl border-2 border-[#0072CE] bg-[#E6F2FC] p-3 text-left shadow-sm hover:shadow-md transition"
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeStyles.UM}`}>
                        UM — Trưởng nhóm
                      </span>
                      <span className="font-mono text-[10px] text-[#003B73]">{um.um.agentCode}</span>
                    </div>
                    <div className="text-sm font-extrabold text-[#003B73] truncate">
                      {um.um.name}
                    </div>
                    <div className="mt-1.5 pt-1.5 border-t border-[#0072CE]/25 flex items-center justify-between text-[11px]">
                      <span className="text-slate-600">IP cả nhánh:</span>
                      <span className="font-mono font-extrabold text-[#003B73]">
                        {formatMillion(um.groupTotalIP)} ({um.groupStandardActiveCount} HĐC)
                      </span>
                    </div>
                  </button>

                  {(um.pumResults.length > 0 || directTvvsOfUm.length > 0) && (
                    <>
                      <div className="h-6 w-0.5 bg-[#0072CE]/40" />
                      {/* TẦNG 3: PUM & TVV TRỰC TIẾP DƯỚI UM */}
                      <div className="flex items-start justify-center gap-5 border-t-2 border-[#0072CE]/30 pt-5 relative">
                        {um.pumResults.map((p) => (
                          <div key={p.pum.id} className="relative flex flex-col items-center">
                            <div className="absolute -top-5 h-5 w-0.5 bg-[#0072CE]/30" />
                            <button
                              type="button"
                              onClick={() => setSelectedPerson({ role: 'PUM', res: p })}
                              className="w-56 rounded-xl border-2 border-amber-400 bg-amber-50/90 p-2.5 text-left shadow-xs hover:shadow-md transition"
                            >
                              <div className="flex items-center justify-between gap-1 mb-0.5">
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeStyles.PUM}`}>
                                  PUM
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {p.pum.agentCode}
                                </span>
                              </div>
                              <div className="text-xs font-extrabold text-[#003B73] truncate">
                                {p.pum.name}
                              </div>
                              <div className="mt-1 pt-1 border-t border-amber-200 flex items-center justify-between text-[11px]">
                                <span className="text-slate-600">IP nhánh ({p.teamTvvs.length} TVV):</span>
                                <span className="font-mono font-bold text-amber-900">
                                  {formatMillion(p.teamTotalIP)} ({p.teamStandardActiveCount} HĐC)
                                </span>
                              </div>
                            </button>

                            {/* TẦNG 4: CÁC TVV DƯỚI PUM */}
                            {p.teamTvvs.length > 0 && (
                              <div className="mt-2 flex flex-col items-center">
                                <div className="h-3 w-0.5 bg-amber-300" />
                                <div className="pl-3 border-l-2 border-amber-300 space-y-1.5">
                                  {p.teamTvvs.map((t) => (
                                    <TvvTreeCard
                                      key={t.tvv.id}
                                      res={t}
                                      badgeClass={badgeStyles.TVV}
                                      onSelect={(r) => setSelectedPerson({ role: 'TVV', res: r })}
                                      onDoubleClickPlan={openQuickPlannedModal}
                                    />
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}

                        {/* TVV trực tiếp dưới UM */}
                        {directTvvsOfUm.length > 0 && (
                          <div className="relative flex flex-col items-center">
                            <div className="absolute -top-5 h-5 w-0.5 bg-emerald-400/50" />
                            <div className="w-52 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[10px] font-bold text-emerald-800 mb-2 text-center">
                              TVV trực tiếp UM ({directTvvsOfUm.length})
                            </div>
                            <div className="space-y-1.5">
                              {directTvvsOfUm.map((m) => (
                                <TvvTreeCard
                                  key={m.tvvResult.tvv.id}
                                  res={m.tvvResult}
                                  badgeClass={badgeStyles.TVV}
                                  onSelect={(r) => setSelectedPerson({ role: 'TVV', res: r })}
                                  onDoubleClickPlan={openQuickPlannedModal}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* TVV Chưa gắn quản lý (nếu có) */}
          {orphanTvvs.length > 0 && (
            <div className="mt-8 w-full max-w-4xl rounded-xl border border-amber-300 bg-amber-50/70 p-3.5">
              <div className="text-xs font-extrabold text-amber-900 mb-2 flex items-center gap-1.5">
                <Users className="w-4 h-4" />
                Nhân sự Chưa gắn quản lý ({orphanTvvs.length} TVV)
              </div>
              <div className="flex flex-wrap gap-2">
                {orphanTvvs.map((t) => (
                  <TvvTreeCard
                    key={t.tvv.id}
                    res={t}
                    badgeClass={badgeStyles.TVV}
                    extraClassName="border-amber-300 hover:border-amber-500"
                    onSelect={handleSelectTvv}
                    onDoubleClickPlan={openQuickPlannedModal}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal Xem nhanh Chi tiết Thu nhập tháng đang chọn khi bấm đơn vào 1 thẻ nhân sự */}
      {selectedPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between bg-gradient-to-r from-[#002850] to-[#00498D] px-5 py-3.5 text-white border-b-2 border-[#D4AF37]">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${badgeStyles[selectedPerson.role]}`}>
                    {selectedPerson.role}
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold">
                    {selectedPerson.role === 'BM'
                      ? selectedPerson.res.bm.name
                      : selectedPerson.role === 'UM'
                        ? selectedPerson.res.um.name
                        : selectedPerson.role === 'PUM'
                          ? selectedPerson.res.pum.name
                          : selectedPerson.res.tvv.name}
                  </h3>
                </div>
                <p className="text-[11px] text-sky-200 mt-0.5">
                  Mã:{' '}
                  {selectedPerson.role === 'BM'
                    ? selectedPerson.res.bm.agentCode
                    : selectedPerson.role === 'UM'
                      ? selectedPerson.res.um.agentCode
                      : selectedPerson.role === 'PUM'
                        ? selectedPerson.res.pum.agentCode
                        : selectedPerson.res.tvv.agentCode}{' '}
                  • Kỳ xem: <strong>{periodLabel}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPerson(null)}
                className="rounded-lg p-1.5 text-sky-200 hover:bg-white/15 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              {selectedPerson.role === 'TVV' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                      <div className="text-slate-500">Doanh số IP ({periodLabel})</div>
                      <div className="font-mono text-sm font-extrabold text-[#003B73]">
                        {formatVND(selectedPerson.res.totalIP)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                      <div className="text-slate-500">Hoa hồng FYC</div>
                      <div className="font-mono text-sm font-extrabold text-[#0072CE]">
                        {formatVND(selectedPerson.res.fyc)}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                    <div className="flex justify-between px-3 py-2">
                      <span>Thưởng TVV mới (Tháng &amp; Chặng)</span>
                      <span className="font-mono font-bold">{formatVND(selectedPerson.res.newAgentTotalBonus)}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span>Thưởng Năng suất tháng</span>
                      <span className="font-mono font-bold">{formatVND(selectedPerson.res.monthlyProductivityBonus)}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span>Thưởng Memo ngắn hạn</span>
                      <span className="font-mono font-bold text-amber-800">
                        {formatVND(selectedPerson.res.memoCashTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2 bg-slate-50 font-bold">
                      <span>Thu nhập Gross</span>
                      <span className="font-mono">{formatVND(selectedPerson.res.grossTotal)}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2 text-rose-600">
                      <span>Cấn trừ Ký quỹ kỳ này</span>
                      <span className="font-mono font-bold">
                        -{formatVND(selectedPerson.res.depositDeductedThisPeriod)}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2.5 bg-[#E6F2FC] font-extrabold text-[#003B73] text-sm">
                      <span>Thực nhận Net</span>
                      <span className="font-mono">{formatVND(selectedPerson.res.netIncome)}</span>
                    </div>
                  </div>
                </>
              )}

              {selectedPerson.role !== 'TVV' && (
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                  <div className="flex justify-between px-3 py-2">
                    <span>Tổng IP nhánh ({periodLabel})</span>
                    <span className="font-mono font-extrabold text-[#003B73]">
                      {formatVND(
                        selectedPerson.role === 'BM'
                          ? selectedPerson.res.divisionTotalIP
                          : selectedPerson.role === 'UM'
                            ? selectedPerson.res.groupTotalIP
                            : selectedPerson.res.teamTotalIP
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between px-3 py-2">
                    <span>Số TVV đạt chuẩn HĐC</span>
                    <span className="font-mono font-bold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />
                      {selectedPerson.role === 'BM'
                        ? selectedPerson.res.divisionStandardActiveCount
                        : selectedPerson.role === 'UM'
                          ? selectedPerson.res.groupStandardActiveCount
                          : selectedPerson.res.teamStandardActiveCount}{' '}
                      HĐC
                    </span>
                  </div>
                  <div className="flex justify-between px-3 py-2">
                    <span>Tổng thu nhập Gross</span>
                    <span className="font-mono font-bold">{formatVND(selectedPerson.res.grossTotal)}</span>
                  </div>
                  <div className="flex justify-between px-3 py-2 text-rose-600">
                    <span>Thuế TNCN (10%)</span>
                    <span className="font-mono font-bold">-{formatVND(selectedPerson.res.pitTax)}</span>
                  </div>
                  <div className="flex justify-between px-3 py-2.5 bg-[#E6F2FC] font-extrabold text-[#003B73] text-sm">
                    <span>Thực nhận Net</span>
                    <span className="font-mono">{formatVND(selectedPerson.res.netIncome)}</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {selectedPerson.role === 'TVV' && (
                  <button
                    type="button"
                    onClick={() => openQuickPlannedModal(selectedPerson.res.tvv)}
                    className="btn-blue text-xs mr-auto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nhập HĐ dự kiến
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedPerson(null)}
                  className="btn-outline text-xs"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPerson.role === 'BM') onOpenBmPayslip(selectedPerson.res, periodLabel);
                    else if (selectedPerson.role === 'UM') onOpenUmPayslip(selectedPerson.res, periodLabel);
                    else if (selectedPerson.role === 'PUM') onOpenPumPayslip(selectedPerson.res, periodLabel);
                    else onOpenTvvPayslip(selectedPerson.res, periodLabel);
                  }}
                  className="btn-gold text-xs"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Xem Phiếu Thu nhập Zalo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Ngăn trượt phải (Drawer) Nhập Hợp đồng Dự kiến khi Click đúp vào TVV */}
      <Drawer
        open={Boolean(quickPlanTvv)}
        onClose={closeQuickPlannedModal}
        widthClass="max-w-2xl"
        title={
          quickPlanTvv
            ? `Hồ sơ & Dự kiến HĐ — ${quickPlanTvv.name} (${periodLabel})`
            : ''
        }
        subtitle={
          quickPlanTvv
            ? `Mã: ${quickPlanTvv.agentCode} • Tự động tính FYC chuẩn (10tr × 30% + phần vượt × 20%)`
            : undefined
        }
      >
        {quickPlanTvv && (
          <div className="space-y-4 text-xs">
              {/* 1. Danh sách các HĐ dự kiến / hiện có trong tháng của TVV */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-[#003B73] uppercase tracking-wider text-[11px]">
                    1. Danh sách Hợp đồng trong {periodLabel} ({draftContracts.length} HĐ)
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Tổng IP danh sách:{' '}
                    <strong className="font-mono tabular-nums text-[#003B73]">
                      {formatMillion(draftTotalIp)}
                    </strong>
                  </span>
                </div>

                {draftContracts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center text-slate-500">
                    TVV chưa có hợp đồng nào trong {periodLabel}. Hãy nhập hợp đồng dự kiến ở form bên
                    dưới.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-56 overflow-y-auto rounded-xl border border-slate-200/75">
                    <table className="w-full text-xs table-sticky">
                      <thead className="bg-slate-50/95 backdrop-blur-xs text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                        <tr>
                          <th className="px-2.5 py-2 text-center">STT</th>
                          <th className="px-2.5 py-2 text-left">BMBH / NĐBH</th>
                          <th className="px-2.5 py-2 text-center">Ngày nộp</th>
                          <th className="px-2.5 py-2 text-right">Tổng phí (IP)</th>
                          <th className="px-2.5 py-2 text-right">FYC ước tính</th>
                          <th className="px-2.5 py-2 text-center">Trạng thái</th>
                          <th className="px-2.5 py-2 text-center">Sửa / Xóa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draftContracts.map((c, idx) => {
                          const split = calcDefaultPremiumSplit(c.ip || 0);
                          return (
                            <tr
                              key={c.id}
                              className={editingDraftId === c.id ? 'bg-sky-50' : 'hover:bg-slate-50'}
                            >
                              <td className="px-2.5 py-2 text-center font-mono text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="px-2.5 py-2 font-semibold text-slate-800">
                                {c.customerName || 'KH Dự kiến'}
                              </td>
                              <td className="px-2.5 py-2 text-center font-mono">
                                {formatDateVN(c.submitDate)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-[#003B73]">
                                {formatVND(c.ip, false)}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-700">
                                {formatVND(split.fyc, false)}
                              </td>
                              <td className="px-2.5 py-2 text-center">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    c.planStatus === 'planned'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {c.planStatus === 'planned' ? 'Dự kiến' : 'Đã PH'}
                                </span>
                              </td>
                              <td className="px-2.5 py-2 text-center">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleEditDraftRow(c)}
                                    className="rounded p-1 text-[#0072CE] hover:bg-sky-100 transition"
                                    title="Sửa nhanh hợp đồng này"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDraftRow(c.id)}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                                    title="Xóa hợp đồng này"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 2. Form thêm nhanh / cập nhật HĐ dự kiến */}
              <div className="rounded-2xl border-2 border-[#0072CE]/30 bg-[#F8FBFF] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-[#003B73] uppercase tracking-wider text-[11px]">
                    {editingDraftId
                      ? '2. Đang sửa Hợp đồng đã chọn'
                      : '2. Thêm nhanh Hợp đồng Dự kiến mới'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Đơn vị nhập:{' '}
                    <strong>{state.settings.inputUnitMode === 'million' ? 'Triệu đồng' : 'VNĐ'}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#003B73] mb-1">
                      Giá trị HĐ dự kiến (IP / AFYP)
                    </label>
                    <MoneyInput
                      value={formIp}
                      unitMode={state.settings.inputUnitMode}
                      onChange={(val) => {
                        setFormIp(val);
                        setFormDirty(true);
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#003B73] mb-1">
                      Ngày nộp dự kiến (khớp Memo)
                    </label>
                    <input
                      type="date"
                      value={formSubmitDate}
                      onChange={(e) => {
                        setFormSubmitDate(e.target.value);
                        setFormDirty(true);
                      }}
                      className="input-bvnt text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#003B73] mb-1">
                      Tên BMBH / NĐBH (tùy chọn)
                    </label>
                    <input
                      type="text"
                      value={formCustomerName}
                      onChange={(e) => {
                        setFormCustomerName(e.target.value);
                        setFormDirty(true);
                      }}
                      placeholder={`VD: KH Dự kiến T${selMonthStr}`}
                      className="input-bvnt text-xs"
                    />
                  </div>
                </div>

                {/* Xem trước FYC ước tính theo công thức chuẩn */}
                <div className="rounded-xl bg-white border border-sky-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-slate-600">
                    Công thức chuẩn: SP chính{' '}
                    <strong className="font-mono text-[#003B73]">
                      {formatMillion(formSplitPreview.mainPremium)}
                    </strong>{' '}
                    × 30% + SP bổ trợ{' '}
                    <strong className="font-mono text-[#0072CE]">
                      {formatMillion(formSplitPreview.riderPremium)}
                    </strong>{' '}
                    × 20%
                  </div>
                  <div className="text-xs font-extrabold text-emerald-700">
                    FYC ước tính:{' '}
                    <span className="font-mono text-sm">{formatVND(formSplitPreview.fyc)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  {editingDraftId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDraftId(null);
                        setFormIp(20_000_000);
                        setFormSubmitDate(`${selectedPeriod}-05`);
                        setFormCustomerName('');
                        setFormDirty(false);
                      }}
                      className="btn-outline text-xs py-1.5"
                    >
                      Hủy sửa dòng
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={formIp <= 0}
                    onClick={handleAddOrUpdateDraftRow}
                    className="btn-blue text-xs py-1.5 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {editingDraftId ? 'Cập nhật dòng HĐ' : 'Thêm vào danh sách tháng'}
                  </button>
                </div>
              </div>

              {/* 3. Bảng tóm tắt dự báo thu nhập trực tiếp (TVV + PUM / UM / BM) */}
              {liveModalPreview && liveModalPreview.tvvRes && (
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-[#003B73] px-3.5 py-2 text-white flex items-center justify-between">
                    <span className="font-bold text-xs">
                      3. Xem trước Dự báo Thu nhập ({periodLabel} — áp dụng Memo đang bật)
                    </span>
                    <span className="text-[10px] text-[#FDE68A]">Cập nhật tức thì</span>
                  </div>
                  <div className="overflow-x-auto bg-white">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2 text-left">Cấp bậc / Họ tên</th>
                          <th className="px-3 py-2 text-right">Tổng IP</th>
                          <th className="px-3 py-2 text-right">Thu nhập Gross</th>
                          <th className="px-3 py-2 text-right">Cấn trừ</th>
                          <th className="px-3 py-2 text-right">Thực nhận Net</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr className="bg-emerald-50/50 font-semibold">
                          <td className="px-3 py-2 text-[#003B73]">
                            TVV: {liveModalPreview.tvvRes.tvv.name}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {formatMillion(liveModalPreview.tvvRes.totalIP)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {formatVND(liveModalPreview.tvvRes.grossTotal)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-rose-600">
                            -{formatVND(liveModalPreview.tvvRes.depositDeductedThisPeriod)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-extrabold text-emerald-700">
                            {formatVND(liveModalPreview.tvvRes.netIncome)}
                          </td>
                        </tr>
                        {liveModalPreview.pumRes && (
                          <tr>
                            <td className="px-3 py-2 text-slate-700">
                              PUM: {liveModalPreview.pumRes.pum.name}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              {formatMillion(liveModalPreview.pumRes.teamTotalIP)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              {formatVND(liveModalPreview.pumRes.grossTotal)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-rose-600">
                              -{formatVND(liveModalPreview.pumRes.pitTax)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-[#003B73]">
                              {formatVND(liveModalPreview.pumRes.netIncome)}
                            </td>
                          </tr>
                        )}
                        {liveModalPreview.umRes && (
                          <tr>
                            <td className="px-3 py-2 text-slate-700">
                              UM: {liveModalPreview.umRes.um.name}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              {formatMillion(liveModalPreview.umRes.groupTotalIP)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              {formatVND(liveModalPreview.umRes.grossTotal)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-rose-600">
                              -{formatVND(liveModalPreview.umRes.pitTax)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-[#003B73]">
                              {formatVND(liveModalPreview.umRes.netIncome)}
                            </td>
                          </tr>
                        )}
                        <tr className="bg-[#FBF5DF]/50 font-bold">
                          <td className="px-3 py-2 text-[#003B73]">
                            BM: {liveModalPreview.bmRes.bm.name}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {formatMillion(liveModalPreview.bmRes.divisionTotalIP)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {formatVND(liveModalPreview.bmRes.grossTotal)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-rose-600">
                            -{formatVND(liveModalPreview.bmRes.pitTax)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-extrabold text-[#003B73]">
                            {formatVND(liveModalPreview.bmRes.netIncome)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

            {/* Footer Drawer */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <button type="button" onClick={closeQuickPlannedModal} className="btn-outline text-xs">
                Hủy
              </button>
              <button type="button" onClick={handleSaveAndForecast} className="btn-gold text-xs">
                <CheckCircle2 className="w-4 h-4 text-[#0B1B3B]" />
                Lưu &amp; Dự báo
              </button>
            </div>
          </div>
        )}
      </Drawer>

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
