import {
  AgentTVV,
  BmCalculationResult,
  Contract,
  MemoAwardLine,
  MemoProgram,
  MilestoneReminder,
  PumCalculationResult,
  RoleType,
  SystemEvaluation,
  SystemState,
  TvvCalculationResult,
  UmCalculationResult,
} from '../types/bvnt';
import { applyMemoPresetForMonth } from '../data/preloadedMemos';
import { resolveTvvManagerChain } from './agentAdmin';
import { syncStateWithImportedHistoryForPeriod } from './bvntReportParser';
import { buildBanLedger, buildTvvLedger } from './contractLedger';
import { PayslipData } from './exportPng';
import {
  formatDateVN,
  formatMillion,
  formatMonthYearVN,
  formatPercent,
  formatVND,
  getPeriodKey,
} from './format';
import {
  buildBmMilestones,
  buildPumMilestones,
  buildTvvMilestones,
  buildUmMilestones,
  isMemoActiveForPeriod,
} from './milestoneReminders';
import {
  calcDefaultPremiumSplit,
  cloneStateForForecast,
  evaluateSystem,
} from './policyEngine';
import {
  buildBmPayslip,
  buildPumPayslip,
  buildTvvPayslip,
  buildUmPayslip,
} from '../components/common/PayslipModal';

export type BreakdownMode = 'actual' | 'forecast';
export type BonusItemStatus = 'achieved' | 'near' | 'not_achieved';

export interface MemberForecastOverride {
  /** Doanh số AFYP (VNĐ) dự kiến thêm trong tháng */
  extraAfyp?: number;
  /** Số hợp đồng dự kiến thêm (mặc định 1 nếu extraAfyp > 0) */
  extraContracts?: number;
  /** Số TVVm đạt chuẩn HĐC dự kiến tuyển thêm (áp dụng cho PUM / UM / BM) */
  extraRecruitedNewHdc?: number;
  /** Ngày nộp HĐ dự kiến YYYY-MM-DD (mặc định ngày 18 trong tháng đang xét) */
  simSubmitDate?: string;
}

export interface ItemProgressInfo {
  label: string;
  current: number;
  target: number;
  unit: 'vnd' | 'count';
  currentText: string;
  targetText: string;
  gapText: string;
  rewardText?: string;
}

export interface IncomeBreakdownLineItem {
  key: string;
  label: string;
  cvRef: string;
  formula: string;
  detail: string;
  amount: number;
  status: BonusItemStatus;
  progress?: ItemProgressInfo;
  isReferenceOnly?: boolean;
}

export interface MemoBreakdownItem {
  memoId: string;
  memoName: string;
  docNumber: string;
  startDate: string;
  endDate: string;
  maxIssueDate?: string;
  periodWindowText: string;
  conditionSummary: string;
  status: BonusItemStatus;
  achieved: boolean;
  cashAmount: number;
  gifts: string[];
  detail: string;
  progress?: ItemProgressInfo;
}

export interface MemberIncomeBreakdown {
  id: string;
  role: RoleType;
  name: string;
  agentCode: string;
  groupLabel: string;
  period: string;
  periodLabel: string;
  mode: BreakdownMode;
  hasSimulationOverride: boolean;
  contractCount: number;
  totalIP: number;
  totalAFYP: number;
  totalFYP: number;
  /** Khối 1: Hoa hồng & Phụ cấp cấp bậc */
  commissionAndAllowanceItems: IncomeBreakdownLineItem[];
  /** Khối 2: Thưởng Chính sách 2026 */
  policyBonusItems: IncomeBreakdownLineItem[];
  /** Các mốc gần đạt bổ sung của Chính sách 2026 (từ milestoneReminders) */
  extraPolicyMilestones: ItemProgressInfo[];
  /** Khối 3: Thưởng Memo & Thi đua theo từng giai đoạn */
  memoItems: MemoBreakdownItem[];
  achievedMemoCount: number;
  /** Tổng hợp khớp tuyệt đối với policyEngine */
  commissionAndAllowanceTotal: number;
  policyBonusTotal: number;
  commissionAndPolicyTotal: number;
  memoCashTotal: number;
  memoGifts: string[];
  grossTotal: number;
  /** Khối 4: Khấu trừ & Thực lĩnh */
  deductionLabel: string;
  deductionAmount: number;
  deductionDetail: string;
  depositProgress?: {
    paidBefore: number;
    deductedNow: number;
    paidAfter: number;
    cap: number;
    completed: boolean;
  };
  netIncome: number;
  payslipData: PayslipData;
}

export interface BanIncomeBreakdownSummary {
  period: string;
  periodLabel: string;
  mode: BreakdownMode;
  kpiTotals: {
    totalNet: number;
    totalCommissionAndPolicy: number;
    totalMemoCash: number;
    totalDeductions: number;
    totalGross: number;
    totalAFYP: number;
    totalContracts: number;
  };
  members: MemberIncomeBreakdown[];
  evaluatedState: SystemState;
  evaluation: SystemEvaluation;
}

function getLastDayOfMonth(year: number, month: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/**
 * Lấy danh sách các kỳ (YYYY-MM) có sẵn từ BC02, BK07, Sổ cái và kỳ đang xét (sắp xếp giảm dần).
 */
export function getAvailableBreakdownPeriods(state: SystemState): string[] {
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);
  const periods = new Set<string>([
    '2026-09',
    '2026-10',
    '2026-11',
    '2026-12',
    currentPeriod,
  ]);

  for (const r of state.bc02Records || []) {
    periods.add(getPeriodKey(r.evalYear, r.evalMonth));
  }
  for (const r of state.bk07Records || []) {
    if (r.dataMonth) periods.add(r.dataMonth);
  }
  for (const row of buildBanLedger(state)) {
    if (row.period) periods.add(row.period);
  }

  return Array.from(periods).sort((a, b) => b.localeCompare(a));
}

function hasForecastOverride(ov?: MemberForecastOverride): boolean {
  if (!ov) return false;
  return (
    (ov.extraAfyp ?? 0) > 0 ||
    (ov.extraContracts ?? 0) > 0 ||
    (ov.extraRecruitedNewHdc ?? 0) > 0
  );
}

function buildSimulatedContracts(
  prefix: string,
  totalAfyp: number,
  count: number,
  submitDate: string
): Contract[] {
  const safeAfyp = Math.max(0, Math.round(totalAfyp));
  const safeCount = Math.max(0, Math.floor(count));
  if (safeAfyp <= 0 && safeCount <= 0) return [];

  const n = safeCount > 0 ? safeCount : 1;
  const effectiveTotal = safeAfyp > 0 ? safeAfyp : n * 15_000_000;
  const perContractBase = Math.floor(effectiveTotal / n);
  const remainder = effectiveTotal - perContractBase * n;

  const list: Contract[] = [];
  for (let i = 0; i < n; i++) {
    const ip = i === n - 1 ? perContractBase + remainder : perContractBase;
    const split = calcDefaultPremiumSplit(ip);
    list.push({
      id: `${prefix}_c_${i + 1}`,
      customerName: `KH Dự kiến #${i + 1}`,
      mainPremium: split.mainPremium,
      riderPremium: split.riderPremium,
      mainRate: split.mainRate,
      riderRate: split.riderRate,
      ip,
      fyp: ip,
      afyp: ip,
      commissionRate: split.avgRate,
      totalPremium: ip,
      submitDate,
      issueDate: submitDate,
      planStatus: 'planned',
    });
  }
  return list;
}

function makeSimNewHdcTvv(
  id: string,
  recruiterId: string,
  periodStr: string,
  submitDate: string
): AgentTVV {
  const ip = 15_000_000;
  const split = calcDefaultPremiumSplit(ip);
  return {
    id,
    name: `TVVm Dự kiến (${id.slice(-4)})`,
    agentCode: `SIM_${id.slice(-4)}`,
    startDate: `${periodStr}-05`,
    recruiterId,
    completedAS1: true,
    activePrevMonth: false,
    isRehired: false,
    depositTarget: 2_000_000,
    depositPaidPreviously: 0,
    contracts: [
      {
        id: `${id}_c1`,
        customerName: 'KH Tuyển dụng dự kiến',
        mainPremium: split.mainPremium,
        riderPremium: split.riderPremium,
        mainRate: split.mainRate,
        riderRate: split.riderRate,
        ip,
        fyp: ip,
        afyp: ip,
        commissionRate: split.avgRate,
        totalPremium: ip,
        submitDate,
        issueDate: submitDate,
        planStatus: 'planned',
      },
    ],
    prevMonthIP: 0,
    stagePriorIP: 0,
    quarterPriorFYP: 0,
    quarterPriorFYC: 0,
    pr15Quarter: 100,
    tltpQuarter: 100,
    quarterCollectedPremium: 0,
    quartersAchievedInYear: 0,
    annualFyp2026: 0,
    activeInQ4: true,
  };
}

/**
 * Xây dựng bản sao SystemState theo tháng (period) và chế độ (actual / forecast)
 * mà không bao giờ làm thay đổi state gốc.
 */
export function buildStateForPeriodAndForecast(
  state: SystemState,
  period: string,
  mode: BreakdownMode,
  overrides?: Record<string, MemberForecastOverride>
): SystemState {
  let cloned = cloneStateForForecast(state);

  const [yStr, mStr] = period.split('-');
  const selYear = Number(yStr) || state.settings.evalYear;
  const selMonth = Number(mStr) || state.settings.evalMonth;
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);
  const cutoffDate = getLastDayOfMonth(selYear, selMonth);

  if (period !== currentPeriod) {
    const hasBc02 = (cloned.bc02Records || []).some(
      (r) => getPeriodKey(r.evalYear, r.evalMonth) === period
    );
    const hasBk07 = (cloned.bk07Records || []).some((r) => r.dataMonth === period);

    if (hasBc02 || hasBk07) {
      cloned = syncStateWithImportedHistoryForPeriod(cloned, selYear, selMonth);
    } else {
      cloned.tvvs = cloned.tvvs.map((t) => {
        const ledgerRows = buildTvvLedger(state, t.id).filter(
          (row) => row.period === period && row.status !== 'cancelled'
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
      cloned.settings = {
        ...cloned.settings,
        evalYear: selYear,
        evalMonth: selMonth,
      };
    }

    const isActiveInPeriod = (startDate?: string) => !startDate || startDate <= cutoffDate;
    cloned.tvvs = cloned.tvvs.filter((t) => isActiveInPeriod(t.startDate));
    const visibleTvvIds = new Set(cloned.tvvs.map((t) => t.id));

    cloned.pums = cloned.pums
      .filter((p) => isActiveInPeriod(p.startDate))
      .map((p) => ({
        ...p,
        tvvIds: p.tvvIds.filter((id) => visibleTvvIds.has(id)),
      }));
    const visiblePumIds = new Set(cloned.pums.map((p) => p.id));

    cloned.ums = cloned.ums
      .filter((u) => isActiveInPeriod(u.startDate))
      .map((u) => ({
        ...u,
        pumIds: u.pumIds.filter((id) => visiblePumIds.has(id)),
        directTvvIds: u.directTvvIds.filter((id) => visibleTvvIds.has(id)),
      }));
    const visibleUmIds = new Set(cloned.ums.map((u) => u.id));

    cloned.bm = {
      ...cloned.bm,
      indirectUmIds: cloned.bm.indirectUmIds.filter((id) => visibleUmIds.has(id)),
      directPumIds: cloned.bm.directPumIds.filter((id) => visiblePumIds.has(id)),
      directTvvIds: cloned.bm.directTvvIds.filter((id) => visibleTvvIds.has(id)),
    };

    cloned.memos = applyMemoPresetForMonth(cloned.memos, selYear, selMonth);
  }

  if (mode === 'forecast' && overrides) {
    const defaultSubmitDate = `${period}-18`;

    // 1. Giả lập cho TVV
    for (const tvv of cloned.tvvs) {
      const ov = overrides[tvv.id];
      if (!hasForecastOverride(ov)) continue;
      const submitDate = ov?.simSubmitDate || defaultSubmitDate;
      const simContracts = buildSimulatedContracts(
        `__sim_tvv_${tvv.id}`,
        ov?.extraAfyp ?? 0,
        ov?.extraContracts ?? 0,
        submitDate
      );
      if (simContracts.length > 0) {
        tvv.contracts.push(...simContracts);
      }
    }

    // 2. Giả lập cho PUM
    for (const pum of cloned.pums) {
      const ov = overrides[pum.id];
      if (!hasForecastOverride(ov)) continue;
      const submitDate = ov?.simSubmitDate || defaultSubmitDate;

      const recCount = Math.max(0, Math.floor(ov?.extraRecruitedNewHdc ?? 0));
      for (let i = 0; i < recCount; i++) {
        const simTvv = makeSimNewHdcTvv(
          `__sim_rec_pum_${pum.id}_${i + 1}`,
          pum.id,
          period,
          submitDate
        );
        cloned.tvvs.push(simTvv);
        pum.tvvIds.push(simTvv.id);
      }

      const simContracts = buildSimulatedContracts(
        `__sim_sales_pum_${pum.id}`,
        ov?.extraAfyp ?? 0,
        ov?.extraContracts ?? 0,
        submitDate
      );
      if (simContracts.length > 0) {
        const simSalesTvv: AgentTVV = {
          id: `__sim_sales_pum_${pum.id}`,
          name: `Doanh số dự kiến (${pum.name})`,
          agentCode: `SIM_PUM`,
          startDate: `${period}-05`,
          recruiterId: pum.id,
          completedAS1: true,
          activePrevMonth: false,
          isRehired: false,
          depositTarget: 2_000_000,
          depositPaidPreviously: 0,
          contracts: simContracts,
          prevMonthIP: 0,
          stagePriorIP: 0,
          quarterPriorFYP: 0,
          quarterPriorFYC: 0,
          pr15Quarter: 100,
          tltpQuarter: 100,
          quarterCollectedPremium: 0,
          quartersAchievedInYear: 0,
          annualFyp2026: 0,
          activeInQ4: true,
        };
        cloned.tvvs.push(simSalesTvv);
        pum.tvvIds.push(simSalesTvv.id);
      }
    }

    // 3. Giả lập cho UM
    for (const um of cloned.ums) {
      const ov = overrides[um.id];
      if (!hasForecastOverride(ov)) continue;
      const submitDate = ov?.simSubmitDate || defaultSubmitDate;

      const recCount = Math.max(0, Math.floor(ov?.extraRecruitedNewHdc ?? 0));
      for (let i = 0; i < recCount; i++) {
        const simTvv = makeSimNewHdcTvv(
          `__sim_rec_um_${um.id}_${i + 1}`,
          um.id,
          period,
          submitDate
        );
        cloned.tvvs.push(simTvv);
        um.directTvvIds.push(simTvv.id);
      }

      const simContracts = buildSimulatedContracts(
        `__sim_sales_um_${um.id}`,
        ov?.extraAfyp ?? 0,
        ov?.extraContracts ?? 0,
        submitDate
      );
      if (simContracts.length > 0) {
        const simSalesTvv: AgentTVV = {
          id: `__sim_sales_um_${um.id}`,
          name: `Doanh số dự kiến (${um.name})`,
          agentCode: `SIM_UM`,
          startDate: `${selYear - 2}-01-01`,
          recruiterId: um.id,
          completedAS1: true,
          activePrevMonth: true,
          isRehired: false,
          depositTarget: 2_000_000,
          depositPaidPreviously: 2_000_000,
          contracts: simContracts,
          prevMonthIP: 0,
          stagePriorIP: 0,
          quarterPriorFYP: 0,
          quarterPriorFYC: 0,
          pr15Quarter: 100,
          tltpQuarter: 100,
          quarterCollectedPremium: 0,
          quartersAchievedInYear: 0,
          annualFyp2026: 0,
          activeInQ4: true,
        };
        cloned.tvvs.push(simSalesTvv);
        um.directTvvIds.push(simSalesTvv.id);
      }
    }

    // 4. Giả lập cho BM
    const bmOv = overrides[cloned.bm.id];
    if (hasForecastOverride(bmOv)) {
      const submitDate = bmOv?.simSubmitDate || defaultSubmitDate;
      const recCount = Math.max(0, Math.floor(bmOv?.extraRecruitedNewHdc ?? 0));
      for (let i = 0; i < recCount; i++) {
        const simTvv = makeSimNewHdcTvv(
          `__sim_rec_bm_${cloned.bm.id}_${i + 1}`,
          cloned.bm.id,
          period,
          submitDate
        );
        cloned.tvvs.push(simTvv);
        cloned.bm.directTvvIds.push(simTvv.id);
      }

      const simContracts = buildSimulatedContracts(
        `__sim_sales_bm_${cloned.bm.id}`,
        bmOv?.extraAfyp ?? 0,
        bmOv?.extraContracts ?? 0,
        submitDate
      );
      if (simContracts.length > 0) {
        const simSalesTvv: AgentTVV = {
          id: `__sim_sales_bm_${cloned.bm.id}`,
          name: `Doanh số dự kiến (${cloned.bm.name})`,
          agentCode: `SIM_BM`,
          startDate: `${selYear - 2}-01-01`,
          recruiterId: cloned.bm.id,
          completedAS1: true,
          activePrevMonth: true,
          isRehired: false,
          depositTarget: 2_000_000,
          depositPaidPreviously: 2_000_000,
          contracts: simContracts,
          prevMonthIP: 0,
          stagePriorIP: 0,
          quarterPriorFYP: 0,
          quarterPriorFYC: 0,
          pr15Quarter: 100,
          tltpQuarter: 100,
          quarterCollectedPremium: 0,
          quartersAchievedInYear: 0,
          annualFyp2026: 0,
          activeInQ4: true,
        };
        cloned.tvvs.push(simSalesTvv);
        cloned.bm.directTvvIds.push(simSalesTvv.id);
      }
    }
  }

  return cloned;
}

function milestoneToProgress(m: MilestoneReminder): ItemProgressInfo {
  return {
    label: m.title,
    current: m.current,
    target: m.target,
    unit: m.unit,
    currentText: m.unit === 'vnd' ? formatMillion(m.current) : `${m.current}`,
    targetText: m.unit === 'vnd' ? formatMillion(m.target) : `${m.target}`,
    gapText: m.gapText,
    rewardText: m.rewardText,
  };
}

function statusFromAmountAndProgress(
  amount: number,
  milestone?: MilestoneReminder
): BonusItemStatus {
  if (amount > 0) return 'achieved';
  if (milestone) {
    const ratio = milestone.target > 0 ? milestone.current / milestone.target : 0;
    if (milestone.severity === 'high' || ratio >= 0.65) return 'near';
  }
  return 'not_achieved';
}

function buildMemoItemsForRole(
  role: RoleType,
  awards: MemoAwardLine[],
  memos: MemoProgram[],
  settings: SystemState['settings'],
  milestones: MilestoneReminder[]
): MemoBreakdownItem[] {
  const awardByMemoId = new Map<string, MemoAwardLine>();
  for (const a of awards) {
    awardByMemoId.set(a.memoId, a);
  }

  const activeMemos = memos.filter((m) => {
    if (!isMemoActiveForPeriod(m, settings)) return false;
    if (role === 'TVV') return m.targets.includes('TVV') || m.targets.includes('TVVm_MONTH');
    if (role === 'PUM') return m.targets.includes('PUM');
    if (role === 'UM') return m.targets.includes('UM');
    return m.targets.includes('BM') || Boolean(m.appliesToBmDirectGroup);
  });

  const seenIds = new Set<string>();
  const items: MemoBreakdownItem[] = [];

  const pushMemo = (m: MemoProgram, award?: MemoAwardLine) => {
    seenIds.add(m.id);
    const cashAmount = award?.cashAmount ?? 0;
    const gifts = award?.gifts ?? [];
    const achieved = cashAmount > 0 || gifts.length > 0;

    const matchingMilestone = milestones.find(
      (ms) => ms.source === 'memo' && ms.id.includes(m.id)
    );

    const status: BonusItemStatus = achieved
      ? 'achieved'
      : matchingMilestone &&
          (matchingMilestone.severity === 'high' ||
            (matchingMilestone.target > 0 &&
              matchingMilestone.current / matchingMilestone.target >= 0.6))
        ? 'near'
        : 'not_achieved';

    const windowParts = [`${formatDateVN(m.startDate)} – ${formatDateVN(m.endDate)}`];
    if (m.maxIssueDate) {
      windowParts.push(`PH đến ${formatDateVN(m.maxIssueDate)}`);
    }

    items.push({
      memoId: m.id,
      memoName: m.name,
      docNumber: m.docNumber,
      startDate: m.startDate,
      endDate: m.endDate,
      maxIssueDate: m.maxIssueDate,
      periodWindowText: windowParts.join(' | '),
      conditionSummary: m.description,
      status,
      achieved,
      cashAmount,
      gifts,
      detail:
        award?.detail ||
        (matchingMilestone ? matchingMilestone.gapText : 'Chưa phát sinh kết quả đạt chuẩn trong kỳ'),
      progress: matchingMilestone ? milestoneToProgress(matchingMilestone) : undefined,
    });
  };

  for (const m of activeMemos) {
    pushMemo(m, awardByMemoId.get(m.id));
  }

  for (const a of awards) {
    if (seenIds.has(a.memoId)) continue;
    const found = memos.find((m) => m.id === a.memoId);
    if (found) {
      pushMemo(found, a);
    } else {
      items.push({
        memoId: a.memoId,
        memoName: a.memoName,
        docNumber: a.docNumber,
        startDate: '',
        endDate: '',
        periodWindowText: 'Theo kỳ đang xét',
        conditionSummary: a.formulaNote?.formula || a.detail,
        status: a.cashAmount > 0 || a.gifts.length > 0 ? 'achieved' : 'not_achieved',
        achieved: a.cashAmount > 0 || a.gifts.length > 0,
        cashAmount: a.cashAmount,
        gifts: a.gifts,
        detail: a.detail,
      });
    }
  }

  return items;
}

function decoratePayslipPeriod(
  payslip: PayslipData,
  mode: BreakdownMode
): PayslipData {
  if (mode !== 'forecast') return payslip;
  return {
    ...payslip,
    periodLabel: `${payslip.periodLabel} (Dự báo giả lập)`,
  };
}

function buildTvvBreakdown(
  state: SystemState,
  r: TvvCalculationResult,
  period: string,
  periodLabel: string,
  mode: BreakdownMode,
  hasOverride: boolean
): MemberIncomeBreakdown {
  const { includeQuarterly, includeAnnual } = state.settings;
  const chain = resolveTvvManagerChain(state, r.tvv.id);
  const milestones = buildTvvMilestones(r, state.memos, state.settings);

  const findPolicyMs = (prefix: string) =>
    milestones.find((m) => m.source === 'policy' && m.id.startsWith(prefix));

  const commissionAndAllowanceItems: IncomeBreakdownLineItem[] = [
    {
      key: 'fyc',
      label: r.formulas.fyc?.title || 'Hoa hồng khai thác (FYC)',
      cvRef: r.formulas.fyc?.cvRef || 'CV 3996/BVNT-PTĐL',
      formula: r.formulas.fyc?.formula || '',
      detail: r.formulas.fyc?.detail || '',
      amount: r.fyc,
      status: r.fyc > 0 ? 'achieved' : 'not_achieved',
    },
  ];

  const newMonthMs = findPolicyMs('tvv-new-month-');
  const stageMs = findPolicyMs('tvv-stage-') || findPolicyMs('tvv-faststart-');
  const prodMs = findPolicyMs('tvv-prod-');

  const policyBonusItems: IncomeBreakdownLineItem[] = [
    {
      key: 'newAgentMonthly',
      label: r.formulas.newAgentMonthly?.title || 'Thưởng Tháng TVV mới',
      cvRef: r.formulas.newAgentMonthly?.cvRef || 'CV 3996/BVNT-PTĐL',
      formula: r.formulas.newAgentMonthly?.formula || '',
      detail: r.formulas.newAgentMonthly?.detail || '',
      amount: r.newAgentMonthlyBonus,
      status: statusFromAmountAndProgress(r.newAgentMonthlyBonus, newMonthMs),
      progress: newMonthMs ? milestoneToProgress(newMonthMs) : undefined,
    },
    {
      key: 'newAgentStage',
      label: r.formulas.newAgentStage?.title || 'Thưởng Chặng TVV mới',
      cvRef: r.formulas.newAgentStage?.cvRef || 'CV 3996/BVNT-PTĐL',
      formula: r.formulas.newAgentStage?.formula || '',
      detail: r.formulas.newAgentStage?.detail || '',
      amount: r.newAgentStageBonus,
      status: statusFromAmountAndProgress(r.newAgentStageBonus, stageMs),
      progress: stageMs ? milestoneToProgress(stageMs) : undefined,
    },
    {
      key: 'productivity',
      label: r.formulas.productivity?.title || 'Thưởng Năng suất tháng TVV',
      cvRef: r.formulas.productivity?.cvRef || 'CV 3996/BVNT-PTĐL',
      formula: r.formulas.productivity?.formula || '',
      detail: r.formulas.productivity?.detail || '',
      amount: r.monthlyProductivityBonus,
      status: statusFromAmountAndProgress(r.monthlyProductivityBonus, prodMs),
      progress: prodMs ? milestoneToProgress(prodMs) : undefined,
    },
  ];

  if (includeQuarterly) {
    policyBonusItems.push({
      key: 'quarterly',
      label: r.formulas.quarterly?.title || 'Thưởng Quý TVV',
      cvRef: r.formulas.quarterly?.cvRef || 'CV 3996/BVNT-PTĐL',
      formula: r.formulas.quarterly?.formula || '',
      detail: r.formulas.quarterly?.detail || '',
      amount: r.quarterlyBonus,
      status: r.quarterlyBonus > 0 ? 'achieved' : 'not_achieved',
    });
  }
  if (includeAnnual) {
    policyBonusItems.push({
      key: 'thirteenthMonth',
      label: r.formulas.thirteenthMonth?.title || 'Thưởng Tháng 13',
      cvRef: r.formulas.thirteenthMonth?.cvRef || 'CV 3996/BVNT-PTĐL',
      formula: r.formulas.thirteenthMonth?.formula || '',
      detail: r.formulas.thirteenthMonth?.detail || '',
      amount: r.thirteenthMonthBonus,
      status: r.thirteenthMonthBonus > 0 ? 'achieved' : 'not_achieved',
    });
  }

  const memoItems = buildMemoItemsForRole(
    'TVV',
    r.memoAwards,
    state.memos,
    state.settings,
    milestones
  );

  const commissionAndAllowanceTotal = commissionAndAllowanceItems.reduce(
    (s, x) => s + x.amount,
    0
  );
  const policyBonusTotal = policyBonusItems.reduce((s, x) => s + x.amount, 0);

  return {
    id: r.tvv.id,
    role: 'TVV',
    name: r.tvv.name,
    agentCode: r.tvv.agentCode,
    groupLabel: chain.groupLabel,
    period,
    periodLabel,
    mode,
    hasSimulationOverride: hasOverride,
    contractCount: r.contractCount,
    totalIP: r.totalIP,
    totalAFYP: r.totalAFYP,
    totalFYP: r.totalFYP,
    commissionAndAllowanceItems,
    policyBonusItems,
    extraPolicyMilestones: [],
    memoItems,
    achievedMemoCount: memoItems.filter((m) => m.achieved).length,
    commissionAndAllowanceTotal,
    policyBonusTotal,
    commissionAndPolicyTotal: commissionAndAllowanceTotal + policyBonusTotal,
    memoCashTotal: r.memoCashTotal,
    memoGifts: r.memoGifts,
    grossTotal: r.grossTotal,
    deductionLabel: r.isDepositCompleted ? 'Đã đủ KQ (2tr)' : 'Ký quỹ đại lý',
    deductionAmount: r.depositDeductedThisPeriod,
    deductionDetail: r.formulas.deposit?.detail || '',
    depositProgress: {
      paidBefore: Math.max(0, r.tvv.depositPaidPreviously || 0),
      deductedNow: r.depositDeductedThisPeriod,
      paidAfter: r.depositPaidAfterClose,
      cap: r.depositCap,
      completed: r.isDepositCompleted,
    },
    netIncome: r.netIncome,
    payslipData: decoratePayslipPeriod(
      buildTvvPayslip(r, periodLabel, includeQuarterly, includeAnnual),
      mode
    ),
  };
}

function buildPumBreakdown(
  state: SystemState,
  r: PumCalculationResult,
  period: string,
  periodLabel: string,
  mode: BreakdownMode,
  hasOverride: boolean
): MemberIncomeBreakdown {
  const milestones = buildPumMilestones(r);
  const excMs = milestones.find((m) => m.id.startsWith('pum-exc-'));
  const latMs = milestones.find((m) => m.id.startsWith('pum-lat-'));

  const personalAFYP = (r.pum.personalContracts || []).reduce(
    (s, c) => s + (c.afyp || c.ip || 0),
    0
  );
  const teamAFYP = r.teamTvvs.reduce((s, t) => s + t.totalAFYP, 0) + personalAFYP;

  const commissionAndAllowanceItems: IncomeBreakdownLineItem[] = [
    {
      key: 'personal',
      label: r.formulas.personal?.title || 'Thu nhập bán hàng cá nhân (PUM)',
      cvRef: r.formulas.personal?.cvRef || 'CV 3996 & CV 3998/BVNT',
      formula: r.formulas.personal?.formula || '',
      detail: r.formulas.personal?.detail || '',
      amount: r.personalIncome,
      status: r.personalIncome > 0 ? 'achieved' : 'not_achieved',
    },
  ];
  if (r.pum.managerType === 'lateral' || r.lateralTotalBonus > 0) {
    commissionAndAllowanceItems.push({
      key: 'lateral',
      label: r.formulas.lateral?.title || 'Thù lao An tâm gắn bó — PUM Tuyển ngang',
      cvRef: r.formulas.lateral?.cvRef || 'CV 3481/BVNT',
      formula: r.formulas.lateral?.formula || '',
      detail: r.formulas.lateral?.detail || '',
      amount: r.lateralTotalBonus,
      status: statusFromAmountAndProgress(r.lateralTotalBonus, latMs),
      progress: latMs ? milestoneToProgress(latMs) : undefined,
    });
  }

  const policyBonusItems: IncomeBreakdownLineItem[] = [
    {
      key: 'companion',
      label: r.formulas.companion?.title || 'Thưởng Đồng hành (PUM)',
      cvRef: r.formulas.companion?.cvRef || 'CV 3998/BVNT — Mục I.1',
      formula: r.formulas.companion?.formula || '',
      detail: r.formulas.companion?.detail || '',
      amount: r.companionBonus,
      status: r.companionBonus > 0 ? 'achieved' : 'not_achieved',
      progress:
        r.recruitedNewHdcCount < 2
          ? {
              label: 'Nâng bậc Thưởng Đồng hành (200% khi >= 2 TVVm HĐC)',
              current: r.recruitedNewHdcCount,
              target: 2,
              unit: 'count',
              currentText: `${r.recruitedNewHdcCount} TVVm HĐC`,
              targetText: '2 TVVm HĐC',
              gapText: `Còn thiếu ${2 - r.recruitedNewHdcCount} TVVm đạt chuẩn HĐC (>= 12tr IP)`,
              rewardText: 'Mở khóa hệ số 200% Thưởng Đồng hành',
            }
          : undefined,
    },
    {
      key: 'excellence',
      label: r.formulas.excellence?.title || 'Thưởng Vượt trội (PUM)',
      cvRef: r.formulas.excellence?.cvRef || 'CV 3998/BVNT — Mục I.2',
      formula: r.formulas.excellence?.formula || '',
      detail: r.formulas.excellence?.detail || '',
      amount: r.excellenceBonus,
      status: statusFromAmountAndProgress(r.excellenceBonus, excMs),
      progress: excMs ? milestoneToProgress(excMs) : undefined,
    },
  ];

  const umProg = r.umPromotionProgress;
  const extraPolicyMilestones: ItemProgressInfo[] = [];
  if (!umProg.allMet) {
    if (!umProg.recruitedMet) {
      extraPolicyMilestones.push({
        label: 'Tiến độ Thăng tiến UM (CV 3686) — Tổng TVVm đã tuyển',
        current: umProg.totalRecruitedTVVm,
        target: 5,
        unit: 'count',
        currentText: `${umProg.totalRecruitedTVVm} TVVm`,
        targetText: '5 TVVm',
        gapText: `Còn thiếu ${Math.max(0, 5 - umProg.totalRecruitedTVVm)} TVVm`,
      });
    }
    if (!umProg.fypMet) {
      const gap = Math.max(0, 120_000_000 - umProg.threeMonthFypTVVm);
      extraPolicyMilestones.push({
        label: 'Tiến độ Thăng tiến UM (CV 3686) — FYP TVVm 3 tháng',
        current: umProg.threeMonthFypTVVm,
        target: 120_000_000,
        unit: 'vnd',
        currentText: formatMillion(umProg.threeMonthFypTVVm),
        targetText: '120,0 trđ',
        gapText: `Còn thiếu ${formatVND(gap)} (${formatMillion(gap)})`,
      });
    }
    if (!umProg.hdcMet) {
      extraPolicyMilestones.push({
        label: 'Tiến độ Thăng tiến UM (CV 3686) — TVVm HĐC tháng xét',
        current: umProg.currentNewHDC,
        target: 2,
        unit: 'count',
        currentText: `${umProg.currentNewHDC} TVVm HĐC`,
        targetText: '2 TVVm HĐC',
        gapText: `Còn thiếu ${Math.max(0, 2 - umProg.currentNewHDC)} TVVm HĐC`,
      });
    }
  }

  const memoItems = buildMemoItemsForRole(
    'PUM',
    r.memoAwards,
    state.memos,
    state.settings,
    milestones
  );

  const commissionAndAllowanceTotal = commissionAndAllowanceItems.reduce(
    (s, x) => s + x.amount,
    0
  );
  const policyBonusTotal = policyBonusItems.reduce((s, x) => s + x.amount, 0);

  return {
    id: r.pum.id,
    role: 'PUM',
    name: r.pum.name,
    agentCode: r.pum.agentCode,
    groupLabel: `Nhóm PUM ${r.pum.name} (${r.teamTvvs.length} TVV)`,
    period,
    periodLabel,
    mode,
    hasSimulationOverride: hasOverride,
    contractCount: r.teamContractCount,
    totalIP: r.teamTotalIP,
    totalAFYP: teamAFYP,
    totalFYP: r.teamTotalFYP,
    commissionAndAllowanceItems,
    policyBonusItems,
    extraPolicyMilestones,
    memoItems,
    achievedMemoCount: memoItems.filter((m) => m.achieved).length,
    commissionAndAllowanceTotal,
    policyBonusTotal,
    commissionAndPolicyTotal: commissionAndAllowanceTotal + policyBonusTotal,
    memoCashTotal: r.memoCashTotal,
    memoGifts: r.memoGifts,
    grossTotal: r.grossTotal,
    deductionLabel: 'Thuế TNCN 10%',
    deductionAmount: r.pitTax,
    deductionDetail: r.formulas.pitTax?.detail || '',
    netIncome: r.netIncome,
    payslipData: decoratePayslipPeriod(buildPumPayslip(r, periodLabel), mode),
  };
}

function buildUmBreakdown(
  state: SystemState,
  r: UmCalculationResult,
  period: string,
  periodLabel: string,
  mode: BreakdownMode,
  hasOverride: boolean
): MemberIncomeBreakdown {
  const { includeQuarterly, includeAnnual } = state.settings;
  const milestones = buildUmMilestones(r, state.memos, state.settings);
  const findMs = (prefix: string) =>
    milestones.find((m) => m.source === 'policy' && m.id.startsWith(prefix));

  const personalAFYP = (r.um.personalContracts || []).reduce(
    (s, c) => s + (c.afyp || c.ip || 0),
    0
  );
  const groupAFYP =
    r.memberRows.reduce((s, row) => s + row.tvvResult.totalAFYP, 0) + personalAFYP;

  const ptkdMs = findMs('um-ptkd-');
  const latMs = findMs('um-lat-');
  const qlmMs = findMs('um-qlm-');
  const qMs = findMs('um-quarter-');

  const commissionAndAllowanceItems: IncomeBreakdownLineItem[] = [];
  if (r.personalIncome > 0) {
    commissionAndAllowanceItems.push({
      key: 'personal',
      label: r.formulas.personal?.title || 'Hoa hồng bán hàng cá nhân (UM)',
      cvRef: r.formulas.personal?.cvRef || 'CV 3996 & CV 3998/BVNT',
      formula: r.formulas.personal?.formula || '',
      detail: r.formulas.personal?.detail || '',
      amount: r.personalIncome,
      status: 'achieved',
    });
  }
  commissionAndAllowanceItems.push({
    key: 'ptkd',
    label: r.formulas.ptkd?.title || 'Thưởng Phát triển kinh doanh — TN',
    cvRef: r.formulas.ptkd?.cvRef || 'CV 3998/BVNT — Mục II.2',
    formula: r.formulas.ptkd?.formula || '',
    detail: r.formulas.ptkd?.detail || '',
    amount: r.ptkdBonus,
    status: statusFromAmountAndProgress(r.ptkdBonus, ptkdMs),
    progress: ptkdMs ? milestoneToProgress(ptkdMs) : undefined,
  });
  if (r.um.managerType === 'lateral' || r.lateralTotalBonus > 0) {
    commissionAndAllowanceItems.push({
      key: 'lateral',
      label: r.formulas.lateral?.title || 'Thù lao An tâm gắn bó — UM Tuyển ngang',
      cvRef: r.formulas.lateral?.cvRef || 'CV 3482/BVNT',
      formula: r.formulas.lateral?.formula || '',
      detail: r.formulas.lateral?.detail || '',
      amount: r.lateralTotalBonus,
      status: statusFromAmountAndProgress(r.lateralTotalBonus, latMs),
      progress: latMs ? milestoneToProgress(latMs) : undefined,
    });
  }

  const policyBonusItems: IncomeBreakdownLineItem[] = [
    {
      key: 'recruitmentTraining',
      label: r.formulas.recruitmentTraining?.title || 'Thưởng Tuyển luyện (UM)',
      cvRef: r.formulas.recruitmentTraining?.cvRef || 'CV 3998/BVNT — Mục II.1',
      formula: r.formulas.recruitmentTraining?.formula || '',
      detail: r.formulas.recruitmentTraining?.detail || '',
      amount: r.recruitmentTrainingBonus,
      status: r.recruitmentTrainingBonus > 0 ? 'achieved' : 'not_achieved',
    },
  ];

  if (r.um.managerType === 'internal' || r.newUmHonorBonus > 0) {
    policyBonusItems.push({
      key: 'newUmHonor',
      label: r.formulas.newUmHonor?.title || 'Thưởng Vinh danh TN mới',
      cvRef: r.formulas.newUmHonor?.cvRef || 'CV 3998/BVNT — Mục II.5',
      formula: r.formulas.newUmHonor?.formula || '',
      detail: r.formulas.newUmHonor?.detail || '',
      amount: r.newUmHonorBonus,
      status: r.newUmHonorBonus > 0 ? 'achieved' : 'not_achieved',
    });
  }
  if (r.um.managerType === 'internal' || r.newUmManagerBonus > 0) {
    policyBonusItems.push({
      key: 'newUmManager',
      label: r.formulas.newUmManager?.title || 'Thưởng Quản lý mới — TN',
      cvRef: r.formulas.newUmManager?.cvRef || 'CV 3998/BVNT — Mục II.6',
      formula: r.formulas.newUmManager?.formula || '',
      detail: r.formulas.newUmManager?.detail || '',
      amount: r.newUmManagerBonus,
      status: statusFromAmountAndProgress(r.newUmManagerBonus, qlmMs),
      progress: qlmMs ? milestoneToProgress(qlmMs) : undefined,
    });
  }
  if ((r.um.spunOffUms || []).length > 0 || r.systemDevBonus > 0) {
    policyBonusItems.push({
      key: 'systemDev',
      label: r.formulas.systemDev?.title || 'Thưởng Phát triển hệ thống — TN',
      cvRef: r.formulas.systemDev?.cvRef || 'CV 3998/BVNT — Mục II.7',
      formula: r.formulas.systemDev?.formula || '',
      detail: r.formulas.systemDev?.detail || '',
      amount: r.systemDevBonus,
      status: r.systemDevBonus > 0 ? 'achieved' : 'not_achieved',
    });
  }
  if (includeQuarterly) {
    policyBonusItems.push({
      key: 'quarterly',
      label: r.formulas.quarterly?.title || 'Thưởng Quý — TN',
      cvRef: r.formulas.quarterly?.cvRef || 'CV 3998/BVNT — Mục II.3',
      formula: r.formulas.quarterly?.formula || '',
      detail: r.formulas.quarterly?.detail || '',
      amount: r.quarterlyBonus,
      status: statusFromAmountAndProgress(r.quarterlyBonus, qMs),
      progress: qMs ? milestoneToProgress(qMs) : undefined,
    });
  }
  if (includeAnnual) {
    policyBonusItems.push({
      key: 'annual',
      label: r.formulas.annual?.title || 'Thưởng Năm — TN',
      cvRef: r.formulas.annual?.cvRef || 'CV 3998/BVNT — Mục II.4',
      formula: r.formulas.annual?.formula || '',
      detail: r.formulas.annual?.detail || '',
      amount: r.annualBonus,
      status: r.annualBonus > 0 ? 'achieved' : 'not_achieved',
    });
  }

  const usedMilestonePrefixes = new Set(['um-ptkd-', 'um-lat-', 'um-qlm-']);
  if (includeQuarterly) usedMilestonePrefixes.add('um-quarter-');
  const extraPolicyMilestones = milestones
    .filter(
      (m) =>
        m.source === 'policy' &&
        !Array.from(usedMilestonePrefixes).some((p) => m.id.startsWith(p))
    )
    .map(milestoneToProgress);

  const memoItems = buildMemoItemsForRole(
    'UM',
    r.memoAwards,
    state.memos,
    state.settings,
    milestones
  );

  const commissionAndAllowanceTotal = commissionAndAllowanceItems.reduce(
    (s, x) => s + x.amount,
    0
  );
  const policyBonusTotal = policyBonusItems.reduce((s, x) => s + x.amount, 0);

  return {
    id: r.um.id,
    role: 'UM',
    name: r.um.name,
    agentCode: r.um.agentCode,
    groupLabel: `Nhóm UM ${r.um.name} (${r.memberRows.length} TVV)`,
    period,
    periodLabel,
    mode,
    hasSimulationOverride: hasOverride,
    contractCount: r.groupContractCount,
    totalIP: r.groupTotalIP,
    totalAFYP: groupAFYP,
    totalFYP: r.groupTotalFYP,
    commissionAndAllowanceItems,
    policyBonusItems,
    extraPolicyMilestones,
    memoItems,
    achievedMemoCount: memoItems.filter((m) => m.achieved).length,
    commissionAndAllowanceTotal,
    policyBonusTotal,
    commissionAndPolicyTotal: commissionAndAllowanceTotal + policyBonusTotal,
    memoCashTotal: r.memoCashTotal,
    memoGifts: r.memoGifts,
    grossTotal: r.grossTotal,
    deductionLabel: 'Thuế TNCN 10%',
    deductionAmount: r.pitTax,
    deductionDetail: r.formulas.pitTax?.detail || '',
    netIncome: r.netIncome,
    payslipData: decoratePayslipPeriod(
      buildUmPayslip(r, periodLabel, includeQuarterly, includeAnnual),
      mode
    ),
  };
}

function buildBmBreakdown(
  state: SystemState,
  r: BmCalculationResult,
  period: string,
  periodLabel: string,
  mode: BreakdownMode,
  hasOverride: boolean
): MemberIncomeBreakdown {
  const { includeQuarterly, includeAnnual } = state.settings;
  const milestones = buildBmMilestones(r, state.memos, state.settings);
  const findMs = (prefix: string) =>
    milestones.find((m) => m.source === 'policy' && m.id.startsWith(prefix));

  const sumUmAfyp = (u: UmCalculationResult) =>
    u.memberRows.reduce((s, row) => s + row.tvvResult.totalAFYP, 0) +
    (u.um.personalContracts || []).reduce((s, c) => s + (c.afyp || c.ip || 0), 0);

  const divisionAFYP =
    sumUmAfyp(r.directGroupResult) +
    r.indirectUmResults.reduce((s, u) => s + sumUmAfyp(u), 0);

  const qMs = findMs('bm-quarter-');
  const btMs = findMs('bm-breakthrough-');
  const latMs = findMs('bm-lat-');

  const commissionAndAllowanceItems: IncomeBreakdownLineItem[] = [
    {
      key: 'directGroup',
      label: r.formulas.directGroup?.title || 'Thù lao Quản lý Nhóm trực tiếp của BM',
      cvRef: r.formulas.directGroup?.cvRef || 'CV 3998 & CV 3999/BVNT',
      formula: r.formulas.directGroup?.formula || '',
      detail: r.formulas.directGroup?.detail || '',
      amount: r.directGroupRoleIncome,
      status: r.directGroupRoleIncome > 0 ? 'achieved' : 'not_achieved',
    },
    {
      key: 'ptkdBm',
      label: r.formulas.ptkdBm?.title || 'Thưởng Phát triển kinh doanh — TB',
      cvRef: r.formulas.ptkdBm?.cvRef || 'CV 3999/BVNT — Mục II.1',
      formula: r.formulas.ptkdBm?.formula || '',
      detail: r.formulas.ptkdBm?.detail || '',
      amount: r.ptkdBmBonus,
      status: r.ptkdBmBonus > 0 ? 'achieved' : 'not_achieved',
    },
  ];
  if (r.bm.managerType === 'lateral' || r.lateralFinalA > 0) {
    commissionAndAllowanceItems.push({
      key: 'lateralBm',
      label: r.formulas.lateralBm?.title || 'Thù lao An tâm gắn bó — BM Tuyển ngang',
      cvRef: r.formulas.lateralBm?.cvRef || 'CV 3480/BVNT',
      formula: r.formulas.lateralBm?.formula || '',
      detail: r.formulas.lateralBm?.detail || '',
      amount: r.lateralFinalA,
      status: statusFromAmountAndProgress(r.lateralFinalA, latMs),
      progress: latMs ? milestoneToProgress(latMs) : undefined,
    });
  }

  const policyBonusItems: IncomeBreakdownLineItem[] = [];
  if (
    r.bm.managerType === 'internal' ||
    r.newBmMonthlyBonus + r.newBmBreakthroughBonus > 0
  ) {
    const newBmSum = r.newBmMonthlyBonus + r.newBmBreakthroughBonus;
    policyBonusItems.push({
      key: 'newBm',
      label: r.formulas.newBm?.title || 'Thưởng Quản lý mới — TB',
      cvRef: r.formulas.newBm?.cvRef || 'CV 3999/BVNT — Mục II.4',
      formula: r.formulas.newBm?.formula || '',
      detail: r.formulas.newBm?.detail || '',
      amount: newBmSum,
      status: statusFromAmountAndProgress(newBmSum, btMs),
      progress: btMs ? milestoneToProgress(btMs) : undefined,
    });
  }
  if ((r.bm.spunOffBms || []).length > 0 || r.systemDevBmBonus > 0) {
    policyBonusItems.push({
      key: 'systemDevBm',
      label: r.formulas.systemDevBm?.title || 'Thưởng Phát triển hệ thống — TB',
      cvRef: r.formulas.systemDevBm?.cvRef || 'CV 3999/BVNT — Mục II.5',
      formula: r.formulas.systemDevBm?.formula || '',
      detail: r.formulas.systemDevBm?.detail || '',
      amount: r.systemDevBmBonus,
      status: r.systemDevBmBonus > 0 ? 'achieved' : 'not_achieved',
    });
  }
  if (includeQuarterly) {
    policyBonusItems.push({
      key: 'quarterlyBm',
      label: r.formulas.quarterlyBm?.title || 'Thưởng Quý — TB',
      cvRef: r.formulas.quarterlyBm?.cvRef || 'CV 3999/BVNT — Mục II.2',
      formula: r.formulas.quarterlyBm?.formula || '',
      detail: r.formulas.quarterlyBm?.detail || '',
      amount: r.quarterlyBmBonus,
      status: statusFromAmountAndProgress(r.quarterlyBmBonus, qMs),
      progress: qMs ? milestoneToProgress(qMs) : undefined,
    });
  }
  if (includeAnnual) {
    policyBonusItems.push({
      key: 'annualBm',
      label: r.formulas.annualBm?.title || 'Thưởng Năm — TB',
      cvRef: r.formulas.annualBm?.cvRef || 'CV 3999/BVNT — Mục II.3',
      formula: r.formulas.annualBm?.formula || '',
      detail: r.formulas.annualBm?.detail || '',
      amount: r.annualBmBonus,
      status: r.annualBmBonus > 0 ? 'achieved' : 'not_achieved',
    });
  }

  const usedPrefixes = new Set(['bm-lat-', 'bm-breakthrough-']);
  if (includeQuarterly) usedPrefixes.add('bm-quarter-');
  const extraPolicyMilestones = milestones
    .filter(
      (m) =>
        m.source === 'policy' &&
        !Array.from(usedPrefixes).some((p) => m.id.startsWith(p))
    )
    .map(milestoneToProgress);

  const memoItems = buildMemoItemsForRole(
    'BM',
    r.memoAwards,
    state.memos,
    state.settings,
    milestones
  );

  const commissionAndAllowanceTotal = commissionAndAllowanceItems.reduce(
    (s, x) => s + x.amount,
    0
  );
  const policyBonusTotal = policyBonusItems.reduce((s, x) => s + x.amount, 0);

  return {
    id: r.bm.id,
    role: 'BM',
    name: r.bm.name,
    agentCode: r.bm.agentCode,
    groupLabel: `Toàn Ban ${r.bm.name}`,
    period,
    periodLabel,
    mode,
    hasSimulationOverride: hasOverride,
    contractCount: r.divisionContractCount,
    totalIP: r.divisionTotalIP,
    totalAFYP: divisionAFYP,
    totalFYP: r.divisionTotalFYP,
    commissionAndAllowanceItems,
    policyBonusItems,
    extraPolicyMilestones,
    memoItems,
    achievedMemoCount: memoItems.filter((m) => m.achieved).length,
    commissionAndAllowanceTotal,
    policyBonusTotal,
    commissionAndPolicyTotal: commissionAndAllowanceTotal + policyBonusTotal,
    memoCashTotal: r.memoCashTotal,
    memoGifts: r.memoGifts,
    grossTotal: r.grossTotal,
    deductionLabel: 'Thuế TNCN 10%',
    deductionAmount: r.pitTax,
    deductionDetail: r.formulas.pitTax?.detail || '',
    netIncome: r.netIncome,
    payslipData: decoratePayslipPeriod(
      buildBmPayslip(r, periodLabel, includeQuarterly, includeAnnual),
      mode
    ),
  };
}

/**
 * Tính toán toàn bộ bảng giải trình thu nhập từng thành viên và 4 KPI toàn Ban theo tháng & chế độ.
 * Tái sử dụng hoàn toàn policyEngine.ts, memoEngine.ts và milestoneReminders.ts.
 */
export function computeBanIncomeBreakdown(
  state: SystemState,
  options: {
    period: string;
    mode: BreakdownMode;
    overrides?: Record<string, MemberForecastOverride>;
  }
): BanIncomeBreakdownSummary {
  const { period, mode, overrides } = options;
  const effectiveState = buildStateForPeriodAndForecast(state, period, mode, overrides);
  const evaluation = evaluateSystem(effectiveState);

  const periodLabel = formatMonthYearVN(
    effectiveState.settings.evalYear,
    effectiveState.settings.evalMonth
  );

  const members: MemberIncomeBreakdown[] = [];

  // 1. Trưởng ban (BM)
  const bmOv = mode === 'forecast' && hasForecastOverride(overrides?.[effectiveState.bm.id]);
  const bmBreakdown = buildBmBreakdown(
    effectiveState,
    evaluation.bmResult,
    period,
    periodLabel,
    mode,
    bmOv
  );
  members.push(bmBreakdown);

  // 2. Trưởng nhóm (UM)
  for (const um of effectiveState.ums) {
    const r = evaluation.umMap[um.id];
    if (!r) continue;
    const hasOv = mode === 'forecast' && hasForecastOverride(overrides?.[um.id]);
    members.push(buildUmBreakdown(effectiveState, r, period, periodLabel, mode, hasOv));
  }

  // 3. Tiền Trưởng nhóm (PUM)
  for (const pum of effectiveState.pums) {
    const r = evaluation.pumMap[pum.id];
    if (!r) continue;
    const hasOv = mode === 'forecast' && hasForecastOverride(overrides?.[pum.id]);
    members.push(buildPumBreakdown(effectiveState, r, period, periodLabel, mode, hasOv));
  }

  // 4. Tư vấn viên (TVV thật — loại bỏ node giả lập __sim_*)
  for (const tvv of effectiveState.tvvs) {
    if (tvv.id.startsWith('__sim_')) continue;
    const r = evaluation.tvvMap[tvv.id];
    if (!r) continue;
    const hasOv = mode === 'forecast' && hasForecastOverride(overrides?.[tvv.id]);
    members.push(buildTvvBreakdown(effectiveState, r, period, periodLabel, mode, hasOv));
  }

  const kpiTotals = {
    totalNet: members.reduce((s, m) => s + m.netIncome, 0),
    totalCommissionAndPolicy: members.reduce((s, m) => s + m.commissionAndPolicyTotal, 0),
    totalMemoCash: members.reduce((s, m) => s + m.memoCashTotal, 0),
    totalDeductions: members.reduce((s, m) => s + m.deductionAmount, 0),
    totalGross: members.reduce((s, m) => s + m.grossTotal, 0),
    totalAFYP: bmBreakdown.totalAFYP,
    totalContracts: bmBreakdown.contractCount,
  };

  return {
    period,
    periodLabel,
    mode,
    kpiTotals,
    members,
    evaluatedState: effectiveState,
    evaluation,
  };
}
