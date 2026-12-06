import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  BarChart3,
  Calendar,
  Check,
  Copy,
  FlaskConical,
  Plus,
  Receipt,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AgentTVV,
  BmCalculationResult,
  Contract,
  MilestoneReminder,
  PumCalculationResult,
  SystemEvaluation,
  SystemState,
  TvvCalculationResult,
  UmCalculationResult,
} from '../../types/bvnt';
import { useAppStore } from '../../store/useAppStore';
import { applyMemoPresetForMonth } from '../../data/preloadedMemos';
import { buildPayslipPngFileName, renderPayslipPngBytes, sanitizeFileNameSegment } from '../../utils/exportPng';
import { exportSystemToExcel } from '../../utils/exportExcel';
import {
  formatMillion,
  formatMonthYearVN,
  formatShortVND,
  formatVND,
  getPeriodKey,
} from '../../utils/format';
import { buildAllMilestones } from '../../utils/milestoneReminders';
import { calcDefaultPremiumSplit, evaluateSystem } from '../../utils/policyEngine';
import { buildBanZaloSummaryText } from '../../utils/zaloSummary';
import { createStoredZipBytes } from '../../utils/zipWriter';
import { MiniMonthCalendar } from '../common/MiniMonthCalendar';
import { MilestoneReminderPanel } from '../common/MilestoneReminderPanel';
import {
  buildBmPayslip,
  buildPumPayslip,
  buildTvvPayslip,
  buildUmPayslip,
} from '../common/PayslipModal';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { BentoCard } from '../ui/BentoCard';

interface DashboardTabProps {
  state: SystemState;
  evaluation: SystemEvaluation;
  baselineEvaluation?: SystemEvaluation;
  isWhatIfMode: boolean;
  onOpenBmPayslip: (res: BmCalculationResult) => void;
  onOpenUmPayslip: (res: UmCalculationResult) => void;
  onOpenPumPayslip: (res: PumCalculationResult) => void;
  onOpenTvvPayslip: (res: TvvCalculationResult) => void;
}

interface QuickForecastDraft {
  ipSpec: string;
  submitDate: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return 'BV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function parseIpSpecList(spec: string, unitMode: 'million' | 'vnd'): number[] {
  const tokens = String(spec || '')
    .split(/[,;/]+/)
    .map((s) => Number(s.replace(/[^\d.]/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);
  const mult = unitMode === 'million' ? 1_000_000 : 1;
  return tokens.map((v) => Math.round(v * mult));
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  state,
  evaluation,
  baselineEvaluation,
  isWhatIfMode,
  onOpenBmPayslip,
}) => {
  const {
    setEvalPeriod,
    transitionNextMonth,
    addPlannedContract,
    applyQuickForecast,
    startWhatIf,
    exitWhatIf,
    applyWhatIf,
    showToast,
    setActiveTab,
  } = useAppStore();

  const quickForecastRef = useRef<HTMLDivElement>(null);
  const [copiedZalo, setCopiedZalo] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);

  // Modal/Bar nhập nhanh 1 HĐ dự kiến từ Hero CTA
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddTvvId, setQuickAddTvvId] = useState<string>(state.tvvs[0]?.id ?? '');
  const [quickAddIpMillions, setQuickAddIpMillions] = useState<string>('20');
  const [quickAddSubmitDate, setQuickAddSubmitDate] = useState<string>(
    `${getPeriodKey(state.settings.evalYear, state.settings.evalMonth)}-15`
  );
  const [quickAddCustomer, setQuickAddCustomer] = useState<string>('');

  // Khu vực Nhập Dự báo nhanh theo bảng bên dưới lưới Bento
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);
  const nextMonth = state.settings.evalMonth === 12 ? 1 : state.settings.evalMonth + 1;
  const nextYear =
    state.settings.evalMonth === 12 ? state.settings.evalYear + 1 : state.settings.evalYear;
  const nextPeriod = getPeriodKey(nextYear, nextMonth);

  const [forecastTargetPeriod, setForecastTargetPeriod] = useState<string>(currentPeriod);
  const [forecastDrafts, setForecastDrafts] = useState<Record<string, QuickForecastDraft>>({});

  const bmRes = evaluation.bmResult;
  const periodLabel = formatMonthYearVN(state.settings.evalYear, state.settings.evalMonth);
  const tvvList = useMemo(
    () => state.tvvs.map((t) => evaluation.tvvMap[t.id]).filter(Boolean),
    [state.tvvs, evaluation.tvvMap]
  );
  const pumList = useMemo(
    () => state.pums.map((p) => evaluation.pumMap[p.id]).filter(Boolean),
    [state.pums, evaluation.pumMap]
  );
  const umList = useMemo(
    () => state.ums.map((u) => evaluation.umMap[u.id]).filter(Boolean),
    [state.ums, evaluation.umMap]
  );

  const totalNetAll = useMemo(
    () =>
      bmRes.netIncome +
      umList.reduce((s, u) => s + u.netIncome, 0) +
      pumList.reduce((s, p) => s + p.netIncome, 0) +
      tvvList.reduce((s, t) => s + t.netIncome, 0),
    [bmRes.netIncome, umList, pumList, tvvList]
  );

  const activeMemoCount = useMemo(
    () => state.memos.filter((m) => m.enabled).length,
    [state.memos]
  );

  const allMilestones = useMemo(
    () => buildAllMilestones(state, evaluation),
    [state, evaluation]
  );

  // Tách riêng cảnh báo TVV cận mốc & toàn Ban
  const topMilestones = useMemo(() => allMilestones.slice(0, 12), [allMilestones]);

  // Avatar các UM & PUM dẫn đầu
  const topLeaders = useMemo(() => {
    const items = [
      ...umList.map((u) => ({
        id: u.um.id,
        name: u.um.name,
        role: 'UM',
        ip: u.groupTotalIP,
        net: u.netIncome,
        hdc: u.groupStandardActiveCount,
      })),
      ...pumList.map((p) => ({
        id: p.pum.id,
        name: p.pum.name,
        role: 'PUM',
        ip: p.teamTotalIP,
        net: p.netIncome,
        hdc: p.teamStandardActiveCount,
      })),
    ];
    return items.sort((a, b) => b.ip - a.ip).slice(0, 5);
  }, [umList, pumList]);

  // Dữ liệu biểu đồ Tăng trưởng theo Nhóm (cột bo tròn gradient xanh dương-ngọc)
  const groupChartData = useMemo(() => {
    const rows = [
      {
        name: 'Nhóm TT BM',
        ipTr: Math.round((bmRes.directGroupResult.groupTotalIP / 1_000_000) * 10) / 10,
        fycTr: Math.round((bmRes.directGroupResult.groupFycRaw / 1_000_000) * 10) / 10,
      },
      ...umList.map((u) => ({
        name: u.um.name.split(' ').slice(-2).join(' '),
        ipTr: Math.round((u.groupTotalIP / 1_000_000) * 10) / 10,
        fycTr: Math.round((u.groupFycRaw / 1_000_000) * 10) / 10,
      })),
    ];
    return rows;
  }, [bmRes.directGroupResult, umList]);

  // Dữ liệu biểu đồ Dự báo Doanh số 6 tháng (so sánh Thực đạt & Dự kiến)
  const sixMonthForecastData = useMemo(() => {
    const curY = state.settings.evalYear;
    const curM = state.settings.evalMonth;

    // Tính doanh số thực đạt vs dự kiến trong kỳ đang xét
    let issuedCurIp = 0;
    let plannedCurIp = 0;
    for (const t of state.tvvs) {
      for (const c of t.contracts) {
        if (c.status && c.status.trim().toLowerCase() !== 'có hiệu lực') continue;
        if (c.planStatus === 'planned') plannedCurIp += c.ip || 0;
        else issuedCurIp += c.ip || 0;
      }
    }

    // Tổng hợp lịch sử các tháng trước từ contractHistory + prevMonthIP
    const historyMap = new Map<string, number>();
    for (const t of state.tvvs) {
      for (const h of t.contractHistory || []) {
        if (h.status && h.status.trim().toLowerCase() !== 'có hiệu lực') continue;
        const p = (h.submitDate || h.issueDate || '').slice(0, 7);
        if (p) historyMap.set(p, (historyMap.get(p) || 0) + (h.ip || 0));
      }
    }

    const points: Array<{
      month: string;
      actualTr: number;
      forecastTr: number;
    }> = [];

    for (let offset = -4; offset <= 1; offset++) {
      const totalM = curY * 12 + (curM - 1) + offset;
      const y = Math.floor(totalM / 12);
      const m = ((totalM % 12) + 12) % 12 + 1;
      const key = getPeriodKey(y, m);
      const label = `T${String(m).padStart(2, '0')}`;

      if (offset === 0) {
        points.push({
          month: label,
          actualTr: Math.round((issuedCurIp / 1_000_000) * 10) / 10,
          forecastTr: Math.round((plannedCurIp / 1_000_000) * 10) / 10,
        });
      } else if (offset > 0) {
        const nextHist = historyMap.get(key) || 0;
        const estNext =
          nextHist > 0
            ? nextHist
            : Math.round((bmRes.divisionTotalIP * 1.12) / 1_000_000) * 1_000_000;
        points.push({
          month: `${label} (DK)`,
          actualTr: 0,
          forecastTr: Math.round((estNext / 1_000_000) * 10) / 10,
        });
      } else {
        let histIp = historyMap.get(key) || 0;
        if (histIp === 0 && offset === -1) {
          histIp = state.tvvs.reduce((s, t) => s + (t.prevMonthIP || 0), 0);
        }
        points.push({
          month: label,
          actualTr: Math.round((histIp / 1_000_000) * 10) / 10,
          forecastTr: 0,
        });
      }
    }

    return points;
  }, [state.settings.evalYear, state.settings.evalMonth, state.tvvs, bmRes.divisionTotalIP]);

  // Thanh tiến độ phân đoạn đa màu hướng tới mục tiêu Tháng / Quý của Ban
  const monthlyGoalIP = Math.max(300_000_000, bmRes.newBmMonthlyTarget || 400_000_000);
  const issuedIpTotal = useMemo(() => {
    let sum = 0;
    for (const t of state.tvvs) {
      for (const c of t.contracts) {
        if (c.status && c.status.trim().toLowerCase() !== 'có hiệu lực') continue;
        if (c.planStatus !== 'planned') sum += c.ip || 0;
      }
    }
    return sum;
  }, [state.tvvs]);
  const plannedIpTotal = Math.max(0, bmRes.divisionTotalIP - issuedIpTotal);
  const issuedPct = Math.min(100, Math.round((issuedIpTotal / monthlyGoalIP) * 100));
  const plannedPct = Math.min(
    100 - issuedPct,
    Math.round((plannedIpTotal / monthlyGoalIP) * 100)
  );

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ipVal = Math.round((parseFloat(quickAddIpMillions.replace(',', '.')) || 0) * 1_000_000);
    if (!quickAddTvvId || ipVal <= 0) {
      showToast('Vui lòng chọn TVV và nhập IP hợp lệ (> 0).');
      return;
    }
    addPlannedContract({
      tvvId: quickAddTvvId,
      ip: ipVal,
      submitDate: quickAddSubmitDate,
      customerName: quickAddCustomer,
      targetPeriod: currentPeriod,
    });
    setQuickAddCustomer('');
    setQuickAddOpen(false);
  };

  const handleQuickFillMilestone = (r: MilestoneReminder) => {
    if (r.role !== 'TVV' || r.gap <= 0) return;
    addPlannedContract({
      tvvId: r.memberId,
      ip: r.gap,
      submitDate: `${currentPeriod}-25`,
      customerName: `KH Bù mốc (${r.title.slice(0, 24)})`,
      targetPeriod: currentPeriod,
    });
  };

  // Xem trước & Áp dụng bảng Nhập Dự báo nhanh bên dưới Bento
  const forecastPreviewStats = useMemo(() => {
    let extraContracts = 0;
    let extraIp = 0;
    let extraFyc = 0;
    for (const tvv of state.tvvs) {
      const draft = forecastDrafts[tvv.id];
      if (!draft || !draft.ipSpec.trim()) continue;
      const ips = parseIpSpecList(draft.ipSpec, state.settings.inputUnitMode);
      for (const ip of ips) {
        extraContracts += 1;
        extraIp += ip;
        extraFyc += calcDefaultPremiumSplit(ip).fyc;
      }
    }
    return { extraContracts, extraIp, extraFyc };
  }, [forecastDrafts, state.tvvs, state.settings.inputUnitMode]);

  const handleApplyQuickForecastTable = () => {
    if (forecastPreviewStats.extraContracts === 0) {
      showToast('Vui lòng nhập ít nhất 1 hợp đồng dự kiến (VD: 20 hoặc 20, 25).');
      return;
    }
    const [fYStr, fMStr] = forecastTargetPeriod.split('-');
    const fYear = Number(fYStr) || state.settings.evalYear;
    const fMonth = Number(fMStr) || state.settings.evalMonth;
    const isSamePeriod = forecastTargetPeriod === currentPeriod;

    const updatedTvvs: AgentTVV[] = state.tvvs.map((tvv) => {
      const draft = forecastDrafts[tvv.id];
      if (!draft || !draft.ipSpec.trim()) return tvv;
      const ips = parseIpSpecList(draft.ipSpec, state.settings.inputUnitMode);
      if (ips.length === 0) return tvv;

      const newContracts: Contract[] = ips.map((ip, idx) => {
        const split = calcDefaultPremiumSplit(ip);
        const rand = Math.floor(1000 + Math.random() * 9000);
        const tag = forecastTargetPeriod.replace('-', '');
        return {
          id: `qf_${tvv.id}_${Date.now()}_${idx}`,
          gycNumber: `GYC-DK-${tag}-${rand}`,
          policyNumber: `DK-${tag}-${rand}`,
          customerName: `KH Dự kiến ${tvv.name.split(' ').slice(-1)[0]} #${idx + 1}`,
          insuredName: `KH Dự kiến ${tvv.name.split(' ').slice(-1)[0]} #${idx + 1}`,
          mainPremium: split.mainPremium,
          riderPremium: split.riderPremium,
          mainRate: split.mainRate,
          riderRate: split.riderRate,
          ip,
          fyp: ip,
          afyp: ip,
          totalPremium: ip,
          commissionRate: split.avgRate,
          submitDate: draft.submitDate || `${forecastTargetPeriod}-15`,
          issueDate: draft.submitDate || `${forecastTargetPeriod}-15`,
          planStatus: 'planned',
        };
      });

      if (isSamePeriod) {
        return { ...tvv, contracts: [...tvv.contracts, ...newContracts] };
      }
      return {
        ...tvv,
        contractHistory: [...(tvv.contractHistory || []), ...newContracts],
      };
    });

    const nextMemos = applyMemoPresetForMonth(state.memos, fYear, fMonth);
    const nextState: SystemState = {
      ...state,
      settings: isSamePeriod
        ? state.settings
        : { ...state.settings, evalYear: fYear, evalMonth: fMonth },
      memos: nextMemos,
      tvvs: updatedTvvs,
    };

    if (!isSamePeriod) {
      // Nếu chuyển sang tháng mới bằng Dự báo nhanh: đưa hợp đồng dự kiến của tháng mới vào `contracts`
      const migratedTvvs = nextState.tvvs.map((t) => {
        const futurePlanned = (t.contractHistory || []).filter(
          (c) => (c.submitDate || '').startsWith(forecastTargetPeriod) && c.planStatus === 'planned'
        );
        const remainingHistory = (t.contractHistory || []).filter(
          (c) => !((c.submitDate || '').startsWith(forecastTargetPeriod) && c.planStatus === 'planned')
        );
        return {
          ...t,
          contracts: futurePlanned.length > 0 ? futurePlanned : t.contracts,
          contractHistory: remainingHistory,
        };
      });
      applyQuickForecast({ ...nextState, tvvs: migratedTvvs });
    } else {
      applyQuickForecast(nextState);
    }
    setForecastDrafts({});
  };

  const handleCopyZalo = async () => {
    const text = buildBanZaloSummaryText(state, evaluation);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedZalo(true);
      showToast('Đã sao chép Bản tin Zalo toàn Ban!');
      setTimeout(() => setCopiedZalo(false), 2500);
    } catch {
      showToast('Không thể truy cập clipboard tự động.');
    }
  };

  const handleDownloadAllPayslipsZip = async () => {
    if (zipBusy) return;
    setZipBusy(true);
    try {
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      const addPayslip = async (pData: ReturnType<typeof buildBmPayslip>) => {
        const bytes = await renderPayslipPngBytes(pData);
        if (bytes) {
          entries.push({ name: buildPayslipPngFileName(pData), data: bytes });
        }
      };

      await addPayslip(
        buildBmPayslip(
          bmRes,
          periodLabel,
          state.settings.includeQuarterly,
          state.settings.includeAnnual
        )
      );
      for (const u of umList) {
        await addPayslip(
          buildUmPayslip(
            u,
            periodLabel,
            state.settings.includeQuarterly,
            state.settings.includeAnnual
          )
        );
      }
      for (const p of pumList) {
        await addPayslip(buildPumPayslip(p, periodLabel));
      }
      for (const t of tvvList) {
        await addPayslip(
          buildTvvPayslip(
            t,
            periodLabel,
            state.settings.includeQuarterly,
            state.settings.includeAnnual
          )
        );
      }

      const zipBytes = createStoredZipBytes(entries);
      const blob = new Blob([zipBytes], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Phieu_Thu_Nhap_${sanitizeFileNameSegment(bmRes.bm.name)}_${currentPeriod}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Đã nén ${entries.length} Phiếu thu nhập PNG vào file ZIP!`);
    } finally {
      setZipBusy(false);
    }
  };

  const selectableMonths = useMemo(() => {
    const y = state.settings.evalYear;
    return [9, 10, 11, 12].map((m) => ({
      year: y,
      month: m,
      key: getPeriodKey(y, m),
      label: `T${String(m).padStart(2, '0')}/${y}`,
    }));
  }, [state.settings.evalYear]);

  return (
    <div className="space-y-5">
      {/* Banner What-If nếu đang bật */}
      {isWhatIfMode && baselineEvaluation && (
        <div className="bento-card bg-gradient-to-r from-[#0B1B3B] to-[#1D4ED8] px-5 py-3.5 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm">
            <FlaskConical className="h-5 w-5 text-[#E5B44B] shrink-0" />
            <span>
              <strong>Chế độ Giả lập What-If:</strong> Thực nhận BM đang thử nghiệm{' '}
              <strong className="text-[#E5B44B] tabular-nums">
                {formatVND(bmRes.netIncome)}
              </strong>{' '}
              (Chênh lệch:{' '}
              <strong className="tabular-nums">
                {bmRes.netIncome - baselineEvaluation.bmResult.netIncome >= 0 ? '+' : ''}
                {formatVND(bmRes.netIncome - baselineEvaluation.bmResult.netIncome)}
              </strong>
              )
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={exitWhatIf} className="btn-outline text-xs py-1.5">
              Hủy giả lập
            </button>
            <button type="button" onClick={applyWhatIf} className="btn-gold text-xs py-1.5">
              Áp dụng làm chính thức
            </button>
          </div>
        </div>
      )}

      {/* 1. HERO BANNER NAVY ĐẬM TRÊN CÙNG */}
      <section className="relative overflow-hidden rounded-[22px] bg-[#0B1B3B] px-6 py-5 text-white shadow-elevated">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#2563EB]/20 blur-3xl" />
        <div className="pointer-events-none absolute right-40 -bottom-20 h-44 w-44 rounded-full bg-[#E5B44B]/15 blur-2xl" />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-[#E5B44B]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>BVNT INCOME PRO V2 • {periodLabel.toUpperCase()}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Chào Trưởng ban {bmRes.bm.name}!
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              Toàn Ban đang có{' '}
              <strong className="text-white tabular-nums">{bmRes.divisionContractCount} HĐ</strong>{' '}
              • Tổng IP{' '}
              <strong className="text-[#E5B44B] tabular-nums">
                {formatMillion(bmRes.divisionTotalIP)}
              </strong>{' '}
              •{' '}
              <strong className="text-emerald-300 tabular-nums">
                {bmRes.divisionStandardActiveCount}/{tvvList.length} TVV HĐC
              </strong>{' '}
              • {activeMemoCount} Memo đang bật.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Bộ chọn Tháng đang xét */}
            <div className="flex items-center gap-1 rounded-2xl bg-white/10 p-1 backdrop-blur-xs">
              {selectableMonths.map((item) => {
                const active = item.month === state.settings.evalMonth;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setEvalPeriod(item.year, item.month)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition tabular-nums ${
                      active
                        ? 'bg-white text-[#0B1B3B] shadow-xs'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Primary CTA Vàng Gold */}
            <button
              type="button"
              onClick={() => setQuickAddOpen((v) => !v)}
              className="btn-gold text-xs sm:text-sm px-4 py-2.5"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              Nhập HĐ dự kiến
            </button>

            <button
              type="button"
              onClick={() => onOpenBmPayslip(bmRes)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-white/20 transition"
            >
              <Receipt className="h-4 w-4 text-[#E5B44B]" />
              Phiếu BM
            </button>
          </div>
        </div>

        {/* Form xổ xuống thêm nhanh 1 HĐ dự kiến */}
        {quickAddOpen && (
          <form
            onSubmit={handleQuickAddSubmit}
            className="relative z-10 mt-4 rounded-2xl bg-white/10 p-4 backdrop-blur-md border border-white/15 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] font-bold text-slate-200 mb-1">
                Tư vấn viên (TVV)
              </label>
              <select
                value={quickAddTvvId}
                onChange={(e) => setQuickAddTvvId(e.target.value)}
                className="w-full rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none"
              >
                {state.tvvs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.agentCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-200 mb-1">
                IP Dự kiến (Triệu đồng)
              </label>
              <input
                type="text"
                value={quickAddIpMillions}
                onChange={(e) => setQuickAddIpMillions(e.target.value)}
                placeholder="VD: 20"
                className="w-full rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-200 mb-1">
                Ngày nộp dự kiến
              </label>
              <input
                type="date"
                value={quickAddSubmitDate}
                onChange={(e) => setQuickAddSubmitDate(e.target.value)}
                className="w-full rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-200 mb-1">
                Tên khách hàng (tùy chọn)
              </label>
              <input
                type="text"
                value={quickAddCustomer}
                onChange={(e) => setQuickAddCustomer(e.target.value)}
                placeholder="VD: Nguyễn Văn A"
                className="w-full rounded-xl bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <button type="submit" className="btn-gold flex-1 text-xs py-2">
                Thêm ngay
              </button>
              <button
                type="button"
                onClick={() => setQuickAddOpen(false)}
                className="rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
              >
                Đóng
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 2. BỐ CỤC CHÍNH: LƯỚI BENTO GIỮA (8/12) + CỘT PHẢI LỊCH & CẬN MỐC (4/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* KHU VỰC TRUNG TÂM (8 CỘT) */}
        <div className="xl:col-span-8 space-y-5">
          {/* HÀNG 1: 2 THẺ BENTO KPI CHÍNH */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Thẻ 1: Đội ngũ hoạt động */}
            <BentoCard hover className="flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Đội ngũ hoạt động
                  </span>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-[32px] leading-none font-extrabold text-[#0B1B3B]">
                      <AnimatedNumber value={bmRes.divisionStandardActiveCount} />
                    </span>
                    <span className="text-base font-bold text-slate-400 tabular-nums">
                      / {tvvList.length} TVV HĐC
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {umList.length} Nhóm UM • {pumList.length} PUM •{' '}
                    <strong className="text-[#2563EB]">
                      {bmRes.qualifiedIndirectGroupsCount}/{bmRes.indirectUmResults.length} nhóm đạt chuẩn
                    </strong>
                  </p>
                </div>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
                  <Users className="h-5 w-5" />
                </div>
              </div>

              {/* Avatar chữ cái của các UM/PUM dẫn đầu */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  <span>UM / PUM dẫn đầu</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('structure')}
                    className="text-[#2563EB] hover:underline normal-case font-semibold"
                  >
                    Xem sơ đồ Ban →
                  </button>
                </div>
                <div className="space-y-1.5">
                  {topLeaders.slice(0, 3).map((leader, idx) => (
                    <div
                      key={leader.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#EEF4FB]/60 px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white ${
                            idx === 0
                              ? 'bg-[#0B1B3B] text-[#E5B44B]'
                              : idx === 1
                                ? 'bg-[#2563EB]'
                                : 'bg-[#10B981]'
                          }`}
                        >
                          {getInitials(leader.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800 truncate">
                            {leader.name}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {leader.role} • {leader.hdc} HĐC
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-extrabold text-[#0B1B3B] tabular-nums shrink-0">
                        {formatMillion(leader.ip)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </BentoCard>

            {/* Thẻ 2: Tổng Doanh số IP & Thực nhận Net của BM */}
            <BentoCard hover className="flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Tổng Doanh số IP toàn Ban
                  </span>
                  <div className="mt-1.5 text-[30px] sm:text-[34px] leading-none font-extrabold text-[#0B1B3B]">
                    <AnimatedNumber
                      value={bmRes.divisionTotalIP}
                      formatter={(v) => formatMillion(v, 1, true)}
                    />
                  </div>
                </div>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#10B981]">
                  <TrendingUp className="h-5 w-5" />
                </div>
              </div>

              {/* Thực nhận Net BM & Tổng thực nhận toàn Ban */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-[#ECFDF5] p-3">
                  <div className="text-[11px] font-semibold text-emerald-800">
                    Thực nhận Net BM
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#10B981] tabular-nums">
                    <AnimatedNumber
                      value={bmRes.netIncome}
                      formatter={(v) => formatShortVND(v)}
                    />
                  </div>
                </div>
                <div className="rounded-2xl bg-[#FFFBEB] p-3">
                  <div className="text-[11px] font-semibold text-amber-900">
                    Tổng Net toàn Ban
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#0B1B3B] tabular-nums">
                    <AnimatedNumber
                      value={totalNetAll}
                      formatter={(v) => formatShortVND(v)}
                    />
                  </div>
                </div>
              </div>

              {/* Thanh tiến độ phân đoạn đa màu */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600">
                    Tiến độ Mục tiêu Tháng ({formatMillion(monthlyGoalIP, 0)})
                  </span>
                  <span className="font-extrabold text-[#0B1B3B] tabular-nums">
                    {Math.min(100, issuedPct + plannedPct)}%
                  </span>
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 p-0.5 gap-0.5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] transition-all duration-500"
                    style={{ width: `${issuedPct}%` }}
                    title={`Đã phát hành: ${formatMillion(issuedIpTotal)}`}
                  />
                  {plannedPct > 0 && (
                    <div
                      className="h-full rounded-full bg-[#E5B44B] transition-all duration-500"
                      style={{ width: `${plannedPct}%` }}
                      title={`Dự kiến: ${formatMillion(plannedIpTotal)}`}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                    Đã phát hành: <strong className="tabular-nums">{formatMillion(issuedIpTotal)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#E5B44B]" />
                    Dự kiến: <strong className="tabular-nums">{formatMillion(plannedIpTotal)}</strong>
                  </span>
                </div>
              </div>
            </BentoCard>
          </div>

          {/* HÀNG 2: 2 BIỂU ĐỒ BENTO */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Biểu đồ Tăng trưởng theo Nhóm */}
            <BentoCard>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-[#0B1B3B]">
                    Tăng trưởng Doanh số theo Nhóm
                  </h3>
                  <p className="text-[11px] text-slate-500">Đơn vị: Triệu đồng (IP &amp; FYC)</p>
                </div>
                <BarChart3 className="h-4 w-4 text-[#2563EB]" />
              </div>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={groupChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="bvntIpGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563EB" />
                        <stop offset="100%" stopColor="#0EA5E9" />
                      </linearGradient>
                      <linearGradient id="bvntFycGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10B981" />
                        <stop offset="100%" stopColor="#34D399" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: number) => `${val.toLocaleString('vi-VN')} trđ`}
                      contentStyle={{
                        borderRadius: '14px',
                        border: 'none',
                        boxShadow: '0 8px 24px rgba(15,41,74,0.12)',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="ipTr"
                      name="IP Nhóm (trđ)"
                      fill="url(#bvntIpGrad)"
                      radius={[8, 8, 0, 0]}
                      barSize={22}
                    />
                    <Bar
                      dataKey="fycTr"
                      name="FYC Nhóm (trđ)"
                      fill="url(#bvntFycGrad)"
                      radius={[8, 8, 0, 0]}
                      barSize={22}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </BentoCard>

            {/* Biểu đồ Dự báo Doanh số 6 tháng */}
            <BentoCard>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-[#0B1B3B]">
                    Dự báo Doanh số 6 tháng
                  </h3>
                  <p className="text-[11px] text-slate-500">So sánh Thực đạt &amp; Dự kiến (trđ)</p>
                </div>
                <Calendar className="h-4 w-4 text-[#E5B44B]" />
              </div>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={sixMonthForecastData}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="bvntForecastArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#E5B44B" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#E5B44B" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(val: number) => `${val.toLocaleString('vi-VN')} trđ`}
                      contentStyle={{
                        borderRadius: '14px',
                        border: 'none',
                        boxShadow: '0 8px 24px rgba(15,41,74,0.12)',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="actualTr"
                      name="Thực đạt (trđ)"
                      stackId="a"
                      fill="#0B1B3B"
                      radius={[6, 6, 0, 0]}
                      barSize={24}
                    />
                    <Area
                      type="monotone"
                      dataKey="forecastTr"
                      name="Dự kiến (trđ)"
                      stroke="#E5B44B"
                      strokeWidth={2.5}
                      fill="url(#bvntForecastArea)"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </BentoCard>
          </div>

          {/* THANH CÔNG CỤ NHANH TOÀN BAN */}
          <BentoCard padding="sm" className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => startWhatIf(state.settings.evalMonth)}
                className="btn-navy text-xs"
              >
                <FlaskConical className="h-3.5 w-3.5 text-[#E5B44B]" />
                Giả lập What-If
              </button>
              <button
                type="button"
                onClick={handleCopyZalo}
                className="btn-outline text-xs"
              >
                {copiedZalo ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#2563EB]" />
                )}
                {copiedZalo ? 'Đã chép Zalo' : 'Sao chép tin Zalo'}
              </button>
              <button
                type="button"
                onClick={() => {
                  exportSystemToExcel(state, evaluation);
                  showToast('Đã xuất báo cáo Excel (.xlsx) toàn Ban!');
                }}
                className="btn-outline text-xs"
              >
                Xuất Excel (.xlsx)
              </button>
              <button
                type="button"
                disabled={zipBusy}
                onClick={handleDownloadAllPayslipsZip}
                className="btn-outline text-xs"
              >
                <Archive className="h-3.5 w-3.5 text-amber-600" />
                {zipBusy ? 'Đang nén...' : 'Tải ZIP Phiếu (20 người)'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `Chuyển sang kỳ Dự báo tiếp theo (${formatMonthYearVN(nextYear, nextMonth)})?`
                  )
                ) {
                  transitionNextMonth();
                }
              }}
              className="btn-blue text-xs"
            >
              Chốt kỳ &amp; sang {`T${String(nextMonth).padStart(2, '0')}/${nextYear}`}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </BentoCard>
        </div>

        {/* CỘT PHẢI CHUYÊN BIỆT: LỊCH THÁNG & CẢNH BÁO CẬN MỐC (4 CỘT) */}
        <div className="xl:col-span-4 space-y-5">
          <MiniMonthCalendar
            year={state.settings.evalYear}
            month={state.settings.evalMonth}
            memos={state.memos}
          />

          <MilestoneReminderPanel
            reminders={topMilestones}
            title="Cận mốc thưởng & Memo toàn Ban"
            subtitle="Nhắc nhở thông minh — Bấm + Bù ngay để thử"
            showMemberBadge
            compact
            defaultLimit={5}
            onQuickFillMilestone={handleQuickFillMilestone}
          />
        </div>
      </div>

      {/* 3. KHU VỰC NHẬP DỰ BÁO NHANH NGAY DƯỚI LƯỚI BENTO */}
      <BentoCard ref={quickForecastRef}>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-extrabold text-[#0B1B3B] flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#E5B44B]" />
              Nhập Dự báo nhanh theo TVV
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Điền nhanh IP từng hợp đồng (vd: <code>20</code> hoặc <code>20, 25</code> triệu) &amp;
              Ngày nộp dự kiến — hệ thống tự tách FYC mặc định (30% cho 10tr đầu + 20% phần vượt) và
              cập nhật ngay lên các thẻ Bento phía trên.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={forecastTargetPeriod}
              onChange={(e) => setForecastTargetPeriod(e.target.value)}
              className="input-bvnt w-auto py-1.5 text-xs font-bold text-[#0B1B3B]"
            >
              <option value={currentPeriod}>
                Kỳ hiện tại (T{String(state.settings.evalMonth).padStart(2, '0')}/
                {state.settings.evalYear})
              </option>
              <option value={nextPeriod}>
                Tháng tiếp theo (T{String(nextMonth).padStart(2, '0')}/{nextYear})
              </option>
            </select>

            <button
              type="button"
              onClick={handleApplyQuickForecastTable}
              className="btn-gold text-xs py-2"
            >
              Áp dụng Dự báo ({forecastPreviewStats.extraContracts} HĐ •{' '}
              {formatMillion(forecastPreviewStats.extraIp)})
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto max-h-[380px] table-sticky">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2.5 px-3 text-left font-bold">Tư vấn viên</th>
                <th className="py-2.5 px-3 text-right font-bold">IP hiện có</th>
                <th className="py-2.5 px-3 text-right font-bold">Thực nhận Net</th>
                <th className="py-2.5 px-3 text-left font-bold">
                  IP HĐ dự kiến ({state.settings.inputUnitMode === 'million' ? 'trđ' : 'VNĐ'})
                </th>
                <th className="py-2.5 px-3 text-left font-bold">Ngày nộp dự kiến</th>
                <th className="py-2.5 px-3 text-right font-bold">FYC dự kiến (tự tính)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tvvList.map((res) => {
                const tvv = res.tvv;
                const draft = forecastDrafts[tvv.id] || {
                  ipSpec: '',
                  submitDate: `${forecastTargetPeriod}-18`,
                };
                const parsedIps = parseIpSpecList(draft.ipSpec, state.settings.inputUnitMode);
                const previewFyc = parsedIps.reduce(
                  (s, ip) => s + calcDefaultPremiumSplit(ip).fyc,
                  0
                );

                return (
                  <tr key={tvv.id} className="hover:bg-[#EEF4FB]/50 transition-colors">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-[#0B1B3B]">{tvv.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{tvv.agentCode}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-slate-700 tabular-nums">
                      {formatMillion(res.totalIP)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-[#10B981] tabular-nums">
                      {formatVND(res.netIncome)}
                    </td>
                    <td className="py-2.5 px-3 min-w-[180px]">
                      <input
                        type="text"
                        value={draft.ipSpec}
                        onChange={(e) =>
                          setForecastDrafts((prev) => ({
                            ...prev,
                            [tvv.id]: { ...draft, ipSpec: e.target.value },
                          }))
                        }
                        placeholder={
                          state.settings.inputUnitMode === 'million'
                            ? 'VD: 20 hoặc 15, 25'
                            : 'VD: 20000000'
                        }
                        className="input-bvnt py-1.5 text-xs tabular-nums"
                      />
                    </td>
                    <td className="py-2.5 px-3 min-w-[140px]">
                      <input
                        type="date"
                        value={draft.submitDate}
                        onChange={(e) =>
                          setForecastDrafts((prev) => ({
                            ...prev,
                            [tvv.id]: { ...draft, submitDate: e.target.value },
                          }))
                        }
                        className="input-bvnt py-1.5 text-xs"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-[#2563EB] tabular-nums">
                      {previewFyc > 0 ? `+${formatVND(previewFyc)}` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </BentoCard>
    </div>
  );
};
