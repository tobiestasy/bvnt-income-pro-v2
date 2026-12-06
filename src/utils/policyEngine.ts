import {
  AgentTVV,
  AppSettings,
  BmCalculationResult,
  Contract,
  FormulaNote,
  LateralCatchUpPrior,
  ManagerBM,
  ManagerPUM,
  ManagerUM,
  MemoProgram,
  PumCalculationResult,
  SystemEvaluation,
  SystemState,
  ThresholdAlert,
  TvvCalculationResult,
  UmCalculationResult,
  UmMemberRow,
} from '../types/bvnt';
import {
  calcTenureMonth,
  diffDaysInclusive,
  formatMillion,
  formatPercent,
  formatShortVND,
  formatVND,
  generateId,
  getPeriodKey,
  getQuarterBounds,
  parseISODateParts,
} from './format';
import {
  evaluateMemosForBM,
  evaluateMemosForPUM,
  evaluateMemosForTVV,
  evaluateMemosForUM,
} from './memoEngine';

// ============================================================================
// BẢNG THAM SỐ CHÍNH SÁCH TUYỂN NGANG BVNT 2026 (HIỆU LỰC ĐẾN 31/12/2026)
// ============================================================================

export interface LateralPumRow {
  month: number;
  targetHDC: number;
  bonusI: number;
  targetFYP: number;
  bonusII: number;
}

export interface LateralUmRow {
  month: number;
  targetHDC: number;
  bonusI: number;
  targetFYP: number;
  bonusII: number;
}

export interface LateralBmRow {
  month: number;
  targetHDC: number;
  bonusI: number;
  targetFYP: number;
  bonusII: number;
  targetUM: number;
  bonusC: number;
  hasPr15Multiplier: boolean;
}

/** Bảng 6 tháng PUM Tuyển ngang (CV 3481) */
export const PUM_LATERAL_TABLE: LateralPumRow[] = [
  { month: 1, targetHDC: 2, bonusI: 2_000_000, targetFYP: 40_000_000, bonusII: 6_000_000 },
  { month: 2, targetHDC: 2, bonusI: 2_000_000, targetFYP: 50_000_000, bonusII: 6_000_000 },
  { month: 3, targetHDC: 2, bonusI: 2_000_000, targetFYP: 60_000_000, bonusII: 8_000_000 },
  { month: 4, targetHDC: 3, bonusI: 3_000_000, targetFYP: 60_000_000, bonusII: 8_000_000 },
  { month: 5, targetHDC: 3, bonusI: 3_000_000, targetFYP: 70_000_000, bonusII: 10_000_000 },
  { month: 6, targetHDC: 3, bonusI: 3_000_000, targetFYP: 70_000_000, bonusII: 10_000_000 },
];

/** Bảng 9 tháng UM Tuyển ngang (CV 3482) */
export const UM_LATERAL_TABLE: LateralUmRow[] = [
  { month: 1, targetHDC: 3, bonusI: 2_000_000, targetFYP: 80_000_000, bonusII: 10_000_000 },
  { month: 2, targetHDC: 3, bonusI: 2_000_000, targetFYP: 80_000_000, bonusII: 10_000_000 },
  { month: 3, targetHDC: 4, bonusI: 3_000_000, targetFYP: 90_000_000, bonusII: 12_000_000 },
  { month: 4, targetHDC: 4, bonusI: 3_000_000, targetFYP: 100_000_000, bonusII: 12_000_000 },
  { month: 5, targetHDC: 5, bonusI: 4_000_000, targetFYP: 120_000_000, bonusII: 16_000_000 },
  { month: 6, targetHDC: 5, bonusI: 4_000_000, targetFYP: 120_000_000, bonusII: 18_000_000 },
  { month: 7, targetHDC: 6, bonusI: 5_000_000, targetFYP: 140_000_000, bonusII: 20_000_000 },
  { month: 8, targetHDC: 6, bonusI: 5_000_000, targetFYP: 140_000_000, bonusII: 22_000_000 },
  { month: 9, targetHDC: 6, bonusI: 5_000_000, targetFYP: 160_000_000, bonusII: 24_000_000 },
];

/** Bảng 18 tháng BM Tuyển ngang (CV 3480) */
export const BM_LATERAL_TABLE: LateralBmRow[] = [
  { month: 1, targetHDC: 7, bonusI: 4_000_000, targetFYP: 180_000_000, bonusII: 16_000_000, targetUM: 2, bonusC: 0, hasPr15Multiplier: false },
  { month: 2, targetHDC: 8, bonusI: 4_000_000, targetFYP: 200_000_000, bonusII: 16_000_000, targetUM: 2, bonusC: 0, hasPr15Multiplier: false },
  { month: 3, targetHDC: 9, bonusI: 4_000_000, targetFYP: 220_000_000, bonusII: 20_000_000, targetUM: 2, bonusC: 0, hasPr15Multiplier: false },
  { month: 4, targetHDC: 10, bonusI: 6_000_000, targetFYP: 240_000_000, bonusII: 20_000_000, targetUM: 3, bonusC: 0, hasPr15Multiplier: false },
  { month: 5, targetHDC: 10, bonusI: 6_000_000, targetFYP: 260_000_000, bonusII: 20_000_000, targetUM: 3, bonusC: 0, hasPr15Multiplier: false },
  { month: 6, targetHDC: 12, bonusI: 6_000_000, targetFYP: 300_000_000, bonusII: 24_000_000, targetUM: 3, bonusC: 0, hasPr15Multiplier: false },
  { month: 7, targetHDC: 13, bonusI: 8_000_000, targetFYP: 320_000_000, bonusII: 24_000_000, targetUM: 4, bonusC: 0, hasPr15Multiplier: false },
  { month: 8, targetHDC: 14, bonusI: 8_000_000, targetFYP: 340_000_000, bonusII: 26_000_000, targetUM: 4, bonusC: 0, hasPr15Multiplier: false },
  { month: 9, targetHDC: 14, bonusI: 8_000_000, targetFYP: 350_000_000, bonusII: 28_000_000, targetUM: 4, bonusC: 20_000_000, hasPr15Multiplier: false },
  { month: 10, targetHDC: 15, bonusI: 10_000_000, targetFYP: 370_000_000, bonusII: 28_000_000, targetUM: 5, bonusC: 0, hasPr15Multiplier: false },
  { month: 11, targetHDC: 16, bonusI: 10_000_000, targetFYP: 400_000_000, bonusII: 30_000_000, targetUM: 5, bonusC: 0, hasPr15Multiplier: false },
  { month: 12, targetHDC: 17, bonusI: 10_000_000, targetFYP: 430_000_000, bonusII: 34_000_000, targetUM: 6, bonusC: 0, hasPr15Multiplier: false },
  { month: 13, targetHDC: 18, bonusI: 12_000_000, targetFYP: 450_000_000, bonusII: 36_000_000, targetUM: 6, bonusC: 0, hasPr15Multiplier: false },
  { month: 14, targetHDC: 19, bonusI: 12_000_000, targetFYP: 470_000_000, bonusII: 36_000_000, targetUM: 6, bonusC: 0, hasPr15Multiplier: false },
  { month: 15, targetHDC: 20, bonusI: 12_000_000, targetFYP: 500_000_000, bonusII: 38_000_000, targetUM: 7, bonusC: 0, hasPr15Multiplier: false },
  { month: 16, targetHDC: 21, bonusI: 14_000_000, targetFYP: 520_000_000, bonusII: 38_000_000, targetUM: 7, bonusC: 0, hasPr15Multiplier: true },
  { month: 17, targetHDC: 22, bonusI: 14_000_000, targetFYP: 550_000_000, bonusII: 42_000_000, targetUM: 7, bonusC: 0, hasPr15Multiplier: true },
  { month: 18, targetHDC: 23, bonusI: 14_000_000, targetFYP: 580_000_000, bonusII: 42_000_000, targetUM: 8, bonusC: 40_000_000, hasPr15Multiplier: true },
];

export const MAX_TVV_DEPOSIT = 2_000_000;
export const MANAGER_PIT_RATE = 0.1;
export const DEFAULT_MAIN_CAP = 10_000_000;
export const DEFAULT_MAIN_RATE = 30;
export const DEFAULT_RIDER_RATE = 20;

// ============================================================================
// HÀM TIỆN ÍCH CỐI LÕI & CÔNG THỨC TÁCH SP CHÍNH / SP BỔ TRỢ
// ============================================================================

/**
 * Quy tắc tách phí mặc định theo AFYP:
 * - Giá trị SP chính (mặc định) = min(AFYP, 10.000.000 đ), tỷ lệ HH = 30%
 * - Giá trị SP bổ trợ = max(0, AFYP - 10.000.000 đ), tỷ lệ HH = 20%
 * - Tổng FYC = HH SP chính + HH SP bổ trợ
 * - Tỷ lệ HH bình quân (%) = (FYC / AFYP) * 100%
 */
export function calcDefaultPremiumSplit(afyp: number): {
  mainPremium: number;
  riderPremium: number;
  mainRate: number;
  riderRate: number;
  mainFyc: number;
  riderFyc: number;
  fyc: number;
  avgRate: number;
} {
  const safeAfyp = Math.max(0, Math.round(afyp || 0));
  const mainPremium = Math.min(safeAfyp, DEFAULT_MAIN_CAP);
  const riderPremium = Math.max(0, safeAfyp - DEFAULT_MAIN_CAP);
  const mainFyc = Math.round((mainPremium * DEFAULT_MAIN_RATE) / 100);
  const riderFyc = Math.round((riderPremium * DEFAULT_RIDER_RATE) / 100);
  const fyc = mainFyc + riderFyc;
  const avgRate = safeAfyp > 0 ? Math.round((fyc / safeAfyp) * 10000) / 100 : 0;
  return {
    mainPremium,
    riderPremium,
    mainRate: DEFAULT_MAIN_RATE,
    riderRate: DEFAULT_RIDER_RATE,
    mainFyc,
    riderFyc,
    fyc,
    avgRate,
  };
}

/**
 * Kiểm tra hợp đồng có đang sử dụng chế độ tách Phí Sản phẩm chính & Sản phẩm bổ trợ hay không.
 */
export function hasPremiumSplit(c: Contract): boolean {
  return c.mainPremium !== undefined || c.riderPremium !== undefined;
}

/**
 * Tính Hoa hồng khai thác (FYC) chuẩn cho một hợp đồng:
 * - Nếu tách SP chính / SP bổ trợ: FYC = Phí SP chính × Tỷ lệ chính (mặc định 30%) + Phí SP bổ trợ × Tỷ lệ bổ trợ (mặc định 20%)
 * - Nếu hợp đồng kiểu cũ (chưa tách): FYC = FYP × commissionRate%
 */
export function calcContractFyc(c: Contract): number {
  if (c.status && c.status.trim().toLowerCase() !== 'có hiệu lực') {
    return 0;
  }
  if (hasPremiumSplit(c)) {
    const main = Math.max(0, c.mainPremium ?? 0);
    const rider = Math.max(0, c.riderPremium ?? 0);
    const mRate = Math.max(0, c.mainRate ?? DEFAULT_MAIN_RATE);
    const rRate = Math.max(0, c.riderRate ?? DEFAULT_RIDER_RATE);
    return Math.round((main * mRate) / 100) + Math.round((rider * rRate) / 100);
  }
  return Math.round((Math.max(0, c.fyp || 0) * Math.max(0, c.commissionRate || 0)) / 100);
}

/**
 * Tính Tỷ lệ hoa hồng bình quân gia quyền (%) của hợp đồng = (Tổng FYC / Tổng phí) × 100%
 * (làm tròn 1 chữ số thập phân, ví dụ 15tr chính 30% + 5tr bổ trợ 20% → 5,5tr / 20tr = 27.5%).
 */
export function calcContractAvgRate(c: Contract): number {
  if (hasPremiumSplit(c)) {
    const main = Math.max(0, c.mainPremium ?? 0);
    const rider = Math.max(0, c.riderPremium ?? 0);
    const total = main + rider;
    const denom = c.afyp && c.afyp > 0 ? c.afyp : total;
    if (denom <= 0) return 0;
    const fyc = calcContractFyc(c);
    return Math.round((fyc / denom) * 10000) / 100;
  }
  const base = Math.max(0, c.afyp || c.fyp || c.ip || 0);
  if (base <= 0) return Math.max(0, c.commissionRate || 0);
  return Math.round((calcContractFyc(c) / base) * 10000) / 100;
}

/**
 * Chuẩn hóa đối tượng Contract khi nhập/sửa theo Phí SP chính & Phí SP bổ trợ:
 * đồng bộ ip = fyp = mainPremium + riderPremium, commissionRate = (FYC / AFYP) * 100%.
 */
export function normalizeContractSplit(c: Contract): Contract {
  if (!hasPremiumSplit(c)) return c;
  const main = Math.max(0, Math.round(c.mainPremium ?? 0));
  const rider = Math.max(0, Math.round(c.riderPremium ?? 0));
  const mRate = Math.max(0, c.mainRate ?? DEFAULT_MAIN_RATE);
  const rRate = Math.max(0, c.riderRate ?? DEFAULT_RIDER_RATE);
  const total = main + rider;
  const fyc = Math.round((main * mRate) / 100) + Math.round((rider * rRate) / 100);
  const prevTotal = Math.max(0, c.ip || 0);
  const nextAfyp =
    c.afyp && c.afyp > prevTotal && c.afyp >= total
      ? c.afyp
      : total;
  const avgRate = nextAfyp > 0 ? Math.round((fyc / nextAfyp) * 10000) / 100 : mRate;
  return {
    ...c,
    mainPremium: main,
    riderPremium: rider,
    mainRate: mRate,
    riderRate: rRate,
    ip: total,
    fyp: total,
    afyp: nextAfyp,
    totalPremium: Math.max(total, nextAfyp),
    commissionRate: avgRate,
    planStatus: c.planStatus ?? 'issued',
  };
}

/**
 * Chuẩn hóa hợp đồng cũ / hợp đồng chưa tách phí hoặc đang bị tỷ lệ 50% / 100% vào SP chính
 * về quy tắc mặc định: SP chính = min(AFYP, 10tr) @ 30%, SP bổ trợ = max(0, AFYP - 10tr) @ 20%.
 */
export function ensureDefaultContractSplit(c: Contract): Contract {
  const isCancelled = Boolean(c.status && c.status.trim().toLowerCase() !== 'có hiệu lực');
  if (hasPremiumSplit(c) && (c.mainPremium ?? 0) + (c.riderPremium ?? 0) > 0) {
    const normalized = normalizeContractSplit(c);
    return isCancelled ? { ...normalized, commissionRate: 0 } : normalized;
  }
  const baseIp = Math.max(
    0,
    Math.round(
      c.ip > 0
        ? c.ip
        : (c.mainPremium ?? 0) + (c.riderPremium ?? 0) || c.fyp || c.afyp || 0
    )
  );
  const split = calcDefaultPremiumSplit(baseIp);
  return {
    ...c,
    mainPremium: split.mainPremium,
    riderPremium: split.riderPremium,
    mainRate: split.mainRate,
    riderRate: split.riderRate,
    ip: baseIp,
    fyp: c.fyp > 0 ? c.fyp : baseIp,
    afyp: c.afyp > 0 ? c.afyp : baseIp,
    totalPremium: c.totalPremium > 0 ? c.totalPremium : baseIp,
    commissionRate: isCancelled ? 0 : split.avgRate,
    planStatus: c.planStatus ?? 'issued',
  };
}

/**
 * Di trú an toàn toàn bộ hợp đồng đang lưu trong SystemState (localStorage / JSON backup)
 * để đảm bảo đồng bộ quy tắc mặc định 10tr SP chính (30%) + SP bổ trợ (20%).
 */
export function migrateSystemStateContracts(state: SystemState): SystemState {
  return {
    ...state,
    tvvs: state.tvvs.map((tvv) => {
      const { suggestedCommissionRate: _removed, ...restTvv } = tvv as AgentTVV & {
        suggestedCommissionRate?: number;
      };
      return {
        ...restTvv,
        contracts: (tvv.contracts || []).map(ensureDefaultContractSplit),
        contractHistory: tvv.contractHistory
          ? tvv.contractHistory.map(ensureDefaultContractSplit)
          : undefined,
      };
    }),
  };
}

/**
 * Quy tắc ghi nhận tỷ lệ FYC nhóm trực tiếp (cho UM / BM):
 * - TVV gia nhập trước 01/01/2025 HOẶC do chính cá nhân UM/BM trực tiếp tuyển từ 01/01/2025: 100%
 * - TVV gia nhập từ 01/01/2025 nhưng KHÔNG do UM/BM trực tiếp tuyển: 70%
 */
export function getRecognizedFycRatio(tvv: AgentTVV, managerId: string): 1 | 0.7 {
  if (tvv.startDate && tvv.startDate < '2025-01-01') return 1;
  if (tvv.recruiterId === managerId) return 1;
  return 0.7;
}

/**
 * Hệ số điều chỉnh hiệu quả (ii) chương trình Tuyển ngang (CV 3481 / 3482 / 3480)
 */
export function getLateralAdjustmentFactor(ratio: number): number {
  if (ratio >= 1.3) return 1.2;
  if (ratio >= 1.0) return 1.0;
  if (ratio >= 0.6) return 0.5;
  return 0;
}

/**
 * Tỷ lệ điều chỉnh theo TLTP quý & Phí thực thu quý
 * (TVV: 30tr | UM: 100tr | BM: 300tr)
 */
export function getTltpAdjustment(
  tltpPercent: number,
  collectedPremium: number,
  minCollectedThreshold: number
): number {
  if (tltpPercent >= 88) {
    return collectedPremium >= minCollectedThreshold ? tltpPercent / 88 : 1.0;
  }
  if (tltpPercent >= 80) return 0.8;
  if (tltpPercent >= 70) return 0.5;
  if (tltpPercent >= 60) return 0.3;
  return 0;
}

/**
 * Tính tổng hợp danh sách hợp đồng
 */
export function summarizeContracts(contracts: Contract[]): {
  count: number;
  ip: number;
  fyp: number;
  afyp: number;
  totalPremium: number;
  fyc: number;
} {
  let ip = 0;
  let fyp = 0;
  let afyp = 0;
  let totalPremium = 0;
  let fyc = 0;
  for (const c of contracts) {
    const splitTotal = hasPremiumSplit(c)
      ? Math.max(0, c.mainPremium ?? 0) + Math.max(0, c.riderPremium ?? 0)
      : null;
    const cIp = splitTotal !== null ? splitTotal : Math.max(0, c.ip || 0);
    const cFyp = splitTotal !== null ? splitTotal : Math.max(0, c.fyp || 0);
    const cAfyp =
      splitTotal !== null ? Math.max(cIp, Math.max(0, c.afyp || 0)) : Math.max(0, c.afyp || 0);
    const cTotalPrem =
      splitTotal !== null
        ? Math.max(cAfyp, Math.max(0, c.totalPremium || 0))
        : Math.max(0, c.totalPremium || 0);

    ip += cIp;
    fyp += cFyp;
    afyp += cAfyp;
    totalPremium += cTotalPrem;
    fyc += calcContractFyc(c);
  }
  return { count: contracts.length, ip, fyp, afyp, totalPremium, fyc };
}

/**
 * Tính Thù lao Bắt kịp mỗi 3 tháng (T3, T6, T9, T12, T15, T18) cho Tuyển ngang
 */
function calcLateralCatchUp(
  table: Array<{ month: number; targetHDC: number; bonusI: number; targetFYP: number; bonusII: number }>,
  roleMonth: number,
  currentHDC: number,
  currentFYP: number,
  currentBonusI: number,
  currentBonusII: number,
  prior?: LateralCatchUpPrior
): number {
  if (!prior || roleMonth < 3 || roleMonth % 3 !== 0) return 0;
  const blockStart = roleMonth - 2;
  const blockRows = table.filter((r) => r.month >= blockStart && r.month <= roleMonth);
  if (blockRows.length !== 3) return 0;

  const sumTargetHDC = blockRows.reduce((s, r) => s + r.targetHDC, 0);
  const sumBonusI = blockRows.reduce((s, r) => s + r.bonusI, 0);
  const sumTargetFYP = blockRows.reduce((s, r) => s + r.targetFYP, 0);
  const sumBonusII = blockRows.reduce((s, r) => s + r.bonusII, 0);

  const cumActualHDC = prior.priorBlockActualHDC + currentHDC;
  const cumActualFYP = prior.priorBlockActualFYP + currentFYP;

  const paidI = prior.priorBlockPaidI + currentBonusI;
  const paidII = prior.priorBlockPaidII + currentBonusII;

  const eligibleI = cumActualHDC >= sumTargetHDC ? sumBonusI : paidI;
  const fypRatio = sumTargetFYP > 0 ? cumActualFYP / sumTargetFYP : 0;
  const eligibleII = Math.round(sumBonusII * getLateralAdjustmentFactor(fypRatio));

  return Math.max(0, eligibleI - paidI) + Math.max(0, eligibleII - paidII);
}

// ============================================================================
// 1. TÍNH THU NHẬP TƯ VẤN VIÊN (TVV) — CV 3996/BVNT-PTĐL
// ============================================================================

export function calculateTvvIncome(
  tvv: AgentTVV,
  settings: AppSettings,
  memos: MemoProgram[]
): TvvCalculationResult {
  const { evalYear, evalMonth, includeQuarterly, includeAnnual } = settings;
  const tenureMonth = calcTenureMonth(tvv.startDate, evalYear, evalMonth);
  const isNewAgent = tenureMonth >= 1 && tenureMonth <= 12;
  const isNewHiredInEvalMonth = tenureMonth === 1;

  const summary = summarizeContracts(tvv.contracts);
  const { count: contractCount, ip: totalIP, fyp: totalFYP, afyp: totalAFYP, totalPremium, fyc } = summary;

  // Chuẩn hoạt động trong tháng
  const isActive = contractCount >= 1 && totalIP >= 3_000_000;
  const isStandardActive = contractCount >= 1 && totalIP >= 12_000_000;

  // 2. Thưởng TVV mới (TVVm — trong 12 tháng đầu)
  const stageIndex = isNewAgent ? Math.ceil(tenureMonth / 3) : 0;
  const stagePriorIP = Math.max(0, tvv.stagePriorIP || 0);
  const stageTotalIP = stagePriorIP + totalIP;

  let newAgentMonthlyBonus = 0;
  let newAgentMonthlyDetail = 'Không đủ ĐK (cần TVVm thâm niên 1–12 tháng và IP tháng >= 12tr)';
  if (isNewAgent && isStandardActive) {
    if (tenureMonth <= 3) {
      newAgentMonthlyBonus = 1_000_000;
      newAgentMonthlyDetail = `Tháng thâm niên ${tenureMonth} (T1–T3) đạt HĐC (IP ${formatMillion(totalIP)} >= 12tr): 1.000.000 đ`;
    } else if (tvv.completedAS1) {
      newAgentMonthlyBonus = 1_000_000;
      newAgentMonthlyDetail = `Tháng thâm niên ${tenureMonth} (T4–T12), đã hoàn thành AS1.i.1, đạt HĐC: 1.000.000 đ`;
    } else {
      newAgentMonthlyBonus = 500_000;
      newAgentMonthlyDetail = `Tháng thâm niên ${tenureMonth} (T4–T12), CHƯA hoàn thành AS1.i.1, đạt HĐC: 500.000 đ`;
    }
  }

  let newAgentStageBonus = 0;
  let newAgentStageDetail = 'Chưa đạt mốc Thưởng Chặng hoặc TVV không thuộc diện xét';
  if (isNewAgent && !tvv.isRehired) {
    if (stageIndex === 1) {
      const parts: string[] = [];
      if (stageTotalIP >= 50_000_000 && stagePriorIP < 50_000_000) {
        newAgentStageBonus += 3_000_000;
        parts.push('Vượt chặng 1 (>=50tr): +3.000.000 đ');
      }
      if (stageTotalIP >= 100_000_000 && stagePriorIP < 100_000_000) {
        newAgentStageBonus += 3_000_000;
        parts.push('Xuất phát nhanh Chặng 1 (>=100tr): +3.000.000 đ');
      }
      if (parts.length > 0) {
        newAgentStageDetail = `IP Chặng 1 = ${formatMillion(stageTotalIP)} → ${parts.join(' | ')}`;
      } else {
        newAgentStageDetail = `Chặng 1 hiện đạt ${formatMillion(stageTotalIP)} (mốc 50tr: 3tr; 100tr: +3tr)`;
      }
    } else if (stageIndex >= 2 && stageIndex <= 4) {
      if (stageTotalIP >= 50_000_000 && stagePriorIP < 50_000_000) {
        newAgentStageBonus = tvv.completedAS1 ? 3_000_000 : 1_500_000;
        newAgentStageDetail = `Vượt Chặng ${stageIndex} (IP ${formatMillion(stageTotalIP)} >= 50tr), ${
          tvv.completedAS1 ? 'đã xong AS1.i.1: 3.000.000 đ' : 'chưa xong AS1.i.1: 1.500.000 đ'
        }`;
      } else {
        newAgentStageDetail = `Chặng ${stageIndex} hiện đạt ${formatMillion(stageTotalIP)} / 50,0 trđ`;
      }
    }
  } else if (tvv.isRehired) {
    newAgentStageDetail = 'TVV tái tuyển dụng: không áp dụng Thưởng Chặng TVVm (CV 3996)';
  }

  const newAgentTotalBonus = newAgentMonthlyBonus + newAgentStageBonus;

  // 3. Thưởng Năng suất tháng TVV (ĐK: Có hoạt động tại tháng liền trước)
  let monthlyProductivityRate = 0;
  if (tvv.activePrevMonth) {
    if (totalIP >= 50_000_000) monthlyProductivityRate = 0.18;
    else if (totalIP >= 24_000_000) monthlyProductivityRate = 0.15;
    else if (totalIP >= 12_000_000) monthlyProductivityRate = 0.10;
  }
  const monthlyProductivityBonus = Math.round(fyc * monthlyProductivityRate);

  // 4. Thưởng Quý TVV (ĐK: PR15 cuối quý >= 85%)
  const quarterFypActual = Math.max(0, tvv.quarterPriorFYP || 0) + totalFYP;
  const quarterFycTotal = Math.max(0, tvv.quarterPriorFYC || 0) + fyc;
  const qBounds = getQuarterBounds(evalYear, evalMonth);

  let quarterFypQualified = quarterFypActual;
  let quarterProrationNote = 'Đủ ngày làm việc trong quý (không nâng quy đổi)';
  if (isNewAgent && tvv.startDate > qBounds.startISO && tvv.startDate <= qBounds.endISO) {
    const workingDays = Math.max(1, diffDaysInclusive(tvv.startDate, qBounds.endISO));
    quarterFypQualified = Math.round(quarterFypActual * (qBounds.daysInQuarter / workingDays));
    quarterProrationNote = `TVVm vào làm ngày ${tvv.startDate} (${workingDays}/${qBounds.daysInQuarter} ngày quý) → Nâng FYP xét thưởng: ${formatMillion(
      quarterFypActual
    )} × (${qBounds.daysInQuarter}/${workingDays}) = ${formatMillion(quarterFypQualified)}`;
  }

  let quarterRate = 0;
  if (quarterFypQualified >= 500_000_000) quarterRate = 0.25;
  else if (quarterFypQualified >= 350_000_000) quarterRate = 0.20;
  else if (quarterFypQualified >= 250_000_000) quarterRate = 0.18;
  else if (quarterFypQualified >= 150_000_000) quarterRate = 0.15;
  else if (quarterFypQualified >= 90_000_000) quarterRate = 0.13;
  else if (quarterFypQualified >= 60_000_000) quarterRate = 0.10;
  else if (quarterFypQualified >= 24_000_000) quarterRate = 0.08;

  const collectedQuarter =
    tvv.quarterCollectedPremium > 0 ? tvv.quarterCollectedPremium : quarterFypActual;
  const quarterTltpAdj = getTltpAdjustment(tvv.tltpQuarter ?? 100, collectedQuarter, 30_000_000);

  const quarterlyBonus =
    (tvv.pr15Quarter ?? 100) >= 85
      ? Math.round(quarterRate * quarterTltpAdj * quarterFycTotal)
      : 0;

  // 5. Thưởng Tháng 13 (ĐK: Có hoạt động tại Quý IV/2026)
  let thirteenthMonthBonus = 0;
  const annualFypEffective = Math.max(tvv.annualFyp2026 || 0, quarterFypActual);
  const effectiveActiveInQ4 = tvv.activeInQ4 || (evalYear === 2026 && evalMonth >= 10 && isActive);
  if (effectiveActiveInQ4) {
    if (tvv.quartersAchievedInYear >= 4) thirteenthMonthBonus = 10_000_000;
    else if (tvv.quartersAchievedInYear === 3) thirteenthMonthBonus = 5_000_000;
    else if (tvv.quartersAchievedInYear === 2) thirteenthMonthBonus = 3_000_000;
    else if (tvv.quartersAchievedInYear === 1 && annualFypEffective >= 50_000_000) {
      thirteenthMonthBonus = 1_000_000;
    }
  }

  // 6. Thưởng Chương trình ngắn hạn (Memo)
  const memoAwards = evaluateMemosForTVV(tvv, tenureMonth, totalIP, memos, evalYear, evalMonth);
  const memoCashTotal = memoAwards.reduce((s, a) => s + a.cashAmount, 0);
  const memoGifts = memoAwards.flatMap((a) => a.gifts);

  // 7. Tổng hợp & Cấn trừ Ký quỹ TVV (tối đa 2.000.000 đ lũy kế)
  const grossMonthly = fyc + newAgentTotalBonus + monthlyProductivityBonus + memoCashTotal;
  const grossTotal =
    grossMonthly +
    (includeQuarterly ? quarterlyBonus : 0) +
    (includeAnnual ? thirteenthMonthBonus : 0);

  const depositCap = Math.min(Math.max(0, tvv.depositTarget ?? MAX_TVV_DEPOSIT), MAX_TVV_DEPOSIT);
  const paidBefore = Math.max(0, tvv.depositPaidPreviously || 0);
  const depositRemainingBefore = Math.max(0, depositCap - paidBefore);
  const depositDeductedThisPeriod = Math.min(depositRemainingBefore, Math.max(0, grossTotal));
  const depositPaidAfterClose = Math.min(depositCap, paidBefore + depositDeductedThisPeriod);
  const isDepositCompleted = depositRemainingBefore === 0;
  const netIncome = grossTotal - depositDeductedThisPeriod;

  const formulas: Record<string, FormulaNote> = {
    fyc: {
      title: 'Hoa hồng khai thác (FYC)',
      cvRef: 'CV 3996/BVNT-PTĐL',
      formula: 'Tổng (FYP từng HĐ × Tỷ lệ hoa hồng % từng HĐ)',
      detail: `${contractCount} HĐ, tổng FYP ${formatVND(totalFYP)} → FYC = ${formatVND(fyc)}`,
    },
    newAgentMonthly: {
      title: 'Thưởng Tháng TVV mới',
      cvRef: 'CV 3996/BVNT-PTĐL',
      formula: 'T1–T3: 1tr | T4–T12: 1tr (đã xong AS1.i.1) hoặc 500k (chưa xong) khi IP >= 12tr',
      detail: newAgentMonthlyDetail,
    },
    newAgentStage: {
      title: 'Thưởng Chặng TVV mới',
      cvRef: 'CV 3996/BVNT-PTĐL',
      formula: 'Chặng 1: >=50tr (+3tr), >=100tr (+3tr) | Chặng 2–4: >=50tr (3tr xong AS1 / 1,5tr chưa xong)',
      detail: newAgentStageDetail,
    },
    productivity: {
      title: 'Thưởng Năng suất tháng TVV',
      cvRef: 'CV 3996/BVNT-PTĐL',
      formula: 'ĐK: Hoạt động tháng liền trước. IP >=50tr: 18% | 24–<50tr: 15% | 12–<24tr: 10% × FYC tháng',
      detail: tvv.activePrevMonth
        ? `IP tháng ${formatMillion(totalIP)} → ${formatPercent(monthlyProductivityRate, 0)} × ${formatVND(fyc)} = ${formatVND(monthlyProductivityBonus)}`
        : 'Chưa hoạt động tháng liền trước → 0 đ',
    },
    quarterly: {
      title: 'Thưởng Quý TVV',
      cvRef: 'CV 3996/BVNT-PTĐL',
      formula: 'Tỷ lệ thưởng (8%–25%) × Hệ số TLTP quý × FYC quý (ĐK: PR15 >= 85%)',
      detail: `${quarterProrationNote}. Tỷ lệ ${formatPercent(quarterRate, 0)} × TLTP adj ${formatPercent(quarterTltpAdj)} × FYC quý ${formatVND(quarterFycTotal)} (PR15: ${tvv.pr15Quarter}%) = ${formatVND(quarterlyBonus)}`,
    },
    thirteenthMonth: {
      title: 'Thưởng Tháng 13',
      cvRef: 'CV 3996/BVNT-PTĐL',
      formula: 'ĐK hoạt động Q4/2026: 4 quý (10tr) | 3 quý (5tr) | 2 quý (3tr) | 1 quý & FYP năm >=50tr (1tr)',
      detail: `Hoạt động Q4: ${effectiveActiveInQ4 ? 'Có' : 'Không'}, ${tvv.quartersAchievedInYear} quý đạt, FYP năm ${formatMillion(annualFypEffective)} → ${formatVND(thirteenthMonthBonus)}`,
    },
    deposit: {
      title: 'Cấn trừ Tiền Ký quỹ TVV',
      cvRef: 'Quy chế đại lý BVNT',
      formula: 'min(max(0, min(Mục tiêu, 2tr) - Đã trích kỳ trước), Thu nhập Gross)',
      detail: isDepositCompleted
        ? `Đã trích đủ ${formatVND(depositCap)} ở các kỳ trước → Đã đủ ký quỹ (trừ 0 đ)`
        : `Mục tiêu ${formatVND(depositCap)} - Đã trừ ${formatVND(paidBefore)} = Còn thiếu ${formatVND(depositRemainingBefore)} → Trừ kỳ này ${formatVND(depositDeductedThisPeriod)}`,
    },
  };

  return {
    tvv,
    tenureMonth,
    isNewAgent,
    isNewHiredInEvalMonth,
    contractCount,
    totalIP,
    totalFYP,
    totalAFYP,
    totalPremium,
    fyc,
    isActive,
    isStandardActive,
    stageIndex,
    stageTotalIP,
    newAgentMonthlyBonus,
    newAgentStageBonus,
    newAgentTotalBonus,
    monthlyProductivityRate,
    monthlyProductivityBonus,
    quarterFypActual,
    quarterFypQualified,
    quarterProrationNote,
    quarterRate,
    quarterTltpAdj,
    quarterlyBonus,
    thirteenthMonthBonus,
    memoAwards,
    memoCashTotal,
    memoGifts,
    grossMonthly,
    grossTotal,
    depositCap,
    depositRemainingBefore,
    depositDeductedThisPeriod,
    depositPaidAfterClose,
    isDepositCompleted,
    netIncome,
    formulas,
  };
}

// ============================================================================
// 2. TÍNH THU NHẬP TIỀN TRƯỞNG NHÓM (PUM / TTN) — CV 3998 & CV 3481
// ============================================================================

export function calculatePumIncome(
  pum: ManagerPUM,
  tvvMap: Record<string, TvvCalculationResult>,
  allTvvResults: TvvCalculationResult[],
  settings: AppSettings,
  memos: MemoProgram[]
): PumCalculationResult {
  const { evalYear, evalMonth } = settings;
  const tenureMonth = calcTenureMonth(pum.startDate, evalYear, evalMonth);
  const roleMonth = calcTenureMonth(pum.roleEffectiveDate, evalYear, evalMonth);

  const uniqueIds = Array.from(new Set(pum.tvvIds));
  const teamTvvs = uniqueIds
    .map((id) => tvvMap[id])
    .filter((x): x is TvvCalculationResult => Boolean(x));

  const personalSummary = summarizeContracts(pum.personalContracts || []);
  const personalIncome = personalSummary.fyc;

  // TVVm do PUM trực tiếp tuyển trong danh sách quản lý
  const recruitedNewAgents = teamTvvs.filter(
    (r) => r.tvv.recruiterId === pum.id && r.isNewAgent
  );
  const recruitedNewHdc = recruitedNewAgents.filter((r) => r.isStandardActive);
  const recruitedNewHdcCount = recruitedNewHdc.length;
  const recruitedNewFYP = recruitedNewAgents.reduce((s, r) => s + r.totalFYP, 0);
  const totalNewAgentBonus = recruitedNewAgents.reduce((s, r) => s + r.newAgentTotalBonus, 0);

  const teamContractCount = teamTvvs.reduce((s, r) => s + r.contractCount, 0) + personalSummary.count;
  const teamTotalIP = teamTvvs.reduce((s, r) => s + r.totalIP, 0) + personalSummary.ip;
  const teamTotalFYP = teamTvvs.reduce((s, r) => s + r.totalFYP, 0) + personalSummary.fyp;
  const teamTotalFYC = teamTvvs.reduce((s, r) => s + r.fyc, 0) + personalSummary.fyc;
  const teamStandardActiveCount = teamTvvs.filter((r) => r.isStandardActive).length;
  const teamGrossTotal = teamTvvs.reduce((s, r) => s + r.grossTotal, 0);
  const teamDepositTotal = teamTvvs.reduce((s, r) => s + r.depositDeductedThisPeriod, 0);
  const teamNetTotal = teamTvvs.reduce((s, r) => s + r.netIncome, 0);

  // 2. Thưởng Đồng hành (CV 3998 Mục I.1)
  let companionRate = 0;
  if (recruitedNewHdcCount >= 2) companionRate = 2.0;
  else if (recruitedNewHdcCount === 1) companionRate = 1.0;
  const companionBonus = Math.round(totalNewAgentBonus * companionRate);

  // 3. Thưởng Vượt trội (CV 3998 Mục I.2)
  let excellenceBonus = 0;
  if (recruitedNewHdcCount >= 3 && recruitedNewFYP >= 45_000_000) {
    excellenceBonus = 5_000_000;
  } else if (recruitedNewHdcCount >= 3 && recruitedNewFYP >= 35_000_000) {
    excellenceBonus = 3_000_000;
  } else if (recruitedNewHdcCount === 2 && recruitedNewFYP >= 35_000_000) {
    excellenceBonus = 3_000_000;
  }

  // 4. Thù lao An tâm gắn bó — PUM Tuyển ngang (CV 3481, 6 tháng đầu)
  let lateralTargetHDC = 0;
  let lateralTargetFYP = 0;
  let lateralBonusI = 0;
  let lateralFactorII = 0;
  let lateralBonusII = 0;
  let lateralCatchUpBonus = 0;
  let lateralTotalBonus = 0;

  if (pum.managerType === 'lateral' && roleMonth >= 1 && roleMonth <= 6) {
    const row = PUM_LATERAL_TABLE[roleMonth - 1];
    lateralTargetHDC = row.targetHDC;
    lateralTargetFYP = row.targetFYP;
    lateralBonusI = teamStandardActiveCount >= row.targetHDC ? row.bonusI : 0;
    const fypRatio = row.targetFYP > 0 ? teamTotalFYP / row.targetFYP : 0;
    lateralFactorII = getLateralAdjustmentFactor(fypRatio);
    lateralBonusII = Math.round(row.bonusII * lateralFactorII);
    lateralCatchUpBonus = calcLateralCatchUp(
      PUM_LATERAL_TABLE,
      roleMonth,
      teamStandardActiveCount,
      teamTotalFYP,
      lateralBonusI,
      lateralBonusII,
      pum.lateralCatchUp
    );
    lateralTotalBonus = lateralBonusI + lateralBonusII + lateralCatchUpBonus;
  }

  // 5. Memo ngắn hạn & Quà tặng
  const memoAwards = evaluateMemosForPUM(
    pum.id,
    teamTvvs,
    allTvvResults,
    teamTotalIP,
    memos,
    evalYear,
    evalMonth,
    pum.personalContracts || []
  );
  const memoCashTotal = memoAwards.reduce((s, a) => s + a.cashAmount, 0);
  const memoGifts = memoAwards.flatMap((a) => a.gifts);
  if (pum.managerType === 'lateral' && pum.promotedToUmWithin6Months) {
    memoGifts.push('01 Laptop (PUM Tuyển ngang thăng tiến lên UM trong 6 tháng đầu — CV 3481)');
  }

  // 6. Tổng hợp & Khấu trừ Thuế TNCN 10%
  const grossTotal =
    personalIncome + companionBonus + excellenceBonus + lateralTotalBonus + memoCashTotal;
  const pitTax = Math.round(Math.max(0, grossTotal) * MANAGER_PIT_RATE);
  const netIncome = grossTotal - pitTax;

  // 7. Tiến độ thăng tiến lên UM (CV 3686)
  const totalRecruitedTVVm = Math.max(0, pum.priorRecruitedTVVm || 0) + recruitedNewAgents.length;
  const threeMonthFypTVVm = Math.max(0, pum.prior2MonthsFypTVVm || 0) + recruitedNewFYP;
  const umPromotionProgress = {
    tenureMonths: tenureMonth,
    tenureMet: tenureMonth >= 3,
    totalRecruitedTVVm,
    recruitedMet: totalRecruitedTVVm >= 5,
    threeMonthFypTVVm,
    fypMet: threeMonthFypTVVm >= 120_000_000,
    currentNewHDC: recruitedNewHdcCount,
    hdcMet: recruitedNewHdcCount >= 3,
    allMet:
      tenureMonth >= 3 &&
      totalRecruitedTVVm >= 5 &&
      threeMonthFypTVVm >= 120_000_000 &&
      recruitedNewHdcCount >= 3,
  };

  const formulas: Record<string, FormulaNote> = {
    personal: {
      title: 'Thu nhập bán hàng cá nhân (PUM)',
      cvRef: 'CV 3996 & CV 3998/BVNT',
      formula: 'Tổng (FYP từng HĐ cá nhân PUM × Tỷ lệ hoa hồng %)',
      detail: `${personalSummary.count} HĐ cá nhân, FYP ${formatMillion(personalSummary.fyp)} → FYC = ${formatVND(personalIncome)}`,
    },
    companion: {
      title: 'Thưởng Đồng hành (PUM)',
      cvRef: 'CV 3998/BVNT — Mục I.1',
      formula: '>=2 TVVm HĐC: 200% | 1 TVVm HĐC: 100% × Tổng Thưởng TVVm (Tháng + Chặng)',
      detail: `${recruitedNewHdcCount} TVVm HĐC do PUM tuyển × ${formatPercent(companionRate, 0)} × ${formatVND(totalNewAgentBonus)} = ${formatVND(companionBonus)}`,
    },
    excellence: {
      title: 'Thưởng Vượt trội (PUM)',
      cvRef: 'CV 3998/BVNT — Mục I.2',
      formula: '>=3 TVVm HĐC & FYP >=45tr: 5tr | >=3 HĐC & 35–<45tr: 3tr | 2 HĐC & >=35tr: 3tr',
      detail: `${recruitedNewHdcCount} TVVm HĐC, Tổng FYP TVVm = ${formatMillion(recruitedNewFYP)} → ${formatVND(excellenceBonus)}`,
    },
    lateral: {
      title: 'Thù lao An tâm gắn bó — PUM Tuyển ngang',
      cvRef: 'CV 3481/BVNT (6 tháng đầu)',
      formula: '(i) QL năng động (100% khi đạt HĐC) + (ii) Hiệu quả × Hệ số (<60%:0%, >=60%:50%, >=100%:100%, >=130%:120%) + Bắt kịp 3T',
      detail:
        pum.managerType === 'lateral' && roleMonth >= 1 && roleMonth <= 6
          ? `Tháng chức vụ ${roleMonth}: HĐC ${teamStandardActiveCount}/${lateralTargetHDC} → (i) ${formatVND(lateralBonusI)}; FYP ${formatMillion(teamTotalFYP)}/${formatMillion(lateralTargetFYP)} (${formatPercent(lateralFactorII, 0)}) → (ii) ${formatVND(lateralBonusII)}; Bắt kịp: ${formatVND(lateralCatchUpBonus)}`
          : 'Không áp dụng (PUM Nội bộ hoặc vượt quá 6 tháng chức vụ)',
    },
    pitTax: {
      title: 'Thuế TNCN Cấp Quản lý (10%)',
      cvRef: 'Quy tắc cấn trừ CQL BVNT',
      formula: '10% × Tổng thu nhập trước thuế (Gross)',
      detail: `10% × ${formatVND(grossTotal)} = ${formatVND(pitTax)}`,
    },
  };

  return {
    pum,
    tenureMonth,
    roleMonth,
    teamTvvs,
    recruitedNewAgentsCount: recruitedNewAgents.length,
    recruitedNewHdcCount,
    recruitedNewFYP,
    teamContractCount,
    teamTotalIP,
    teamTotalFYP,
    teamTotalFYC,
    teamStandardActiveCount,
    teamGrossTotal,
    teamDepositTotal,
    teamNetTotal,
    personalFYP: personalSummary.fyp,
    personalIP: personalSummary.ip,
    personalFYC: personalSummary.fyc,
    personalIncome,
    companionRate,
    companionBonus,
    excellenceBonus,
    lateralTargetHDC,
    lateralTargetFYP,
    lateralBonusI,
    lateralFactorII,
    lateralBonusII,
    lateralCatchUpBonus,
    lateralTotalBonus,
    memoAwards,
    memoCashTotal,
    memoGifts,
    grossTotal,
    pitTax,
    netIncome,
    umPromotionProgress,
    formulas,
  };
}

// ============================================================================
// 3. TÍNH THU NHẬP TRƯỞNG NHÓM (UM / TN) — CV 3998 & CV 3482
// ============================================================================

export function getUmPtkdRate(groupFYP: number, groupHDC: number): number {
  if (groupFYP >= 400_000_000) {
    if (groupHDC >= 5) return 0.30;
    if (groupHDC >= 3) return 0.28;
    if (groupHDC === 2) return 0.26;
    return 0.10;
  }
  if (groupFYP >= 200_000_000) {
    if (groupHDC >= 5) return 0.26;
    if (groupHDC >= 3) return 0.22;
    if (groupHDC === 2) return 0.20;
    return 0.10;
  }
  if (groupFYP >= 100_000_000) {
    if (groupHDC >= 5) return 0.22;
    if (groupHDC >= 3) return 0.20;
    if (groupHDC === 2) return 0.18;
    return 0.10;
  }
  if (groupFYP >= 50_000_000) {
    if (groupHDC >= 5) return 0.20;
    if (groupHDC >= 3) return 0.18;
    if (groupHDC === 2) return 0.14;
    return 0.10;
  }
  // FYP < 50tr
  if (groupHDC >= 3) return 0.16;
  if (groupHDC === 2) return 0.14;
  return 0.10;
}

export function getUmQuarterStandardRate(
  quarterGroupFYP: number,
  hasDirectNewHDC: boolean
): number {
  if (quarterGroupFYP < 150_000_000) return 0;
  if (!hasDirectNewHDC) return 0.04;
  if (quarterGroupFYP >= 600_000_000) return 0.22;
  if (quarterGroupFYP >= 450_000_000) return 0.18;
  if (quarterGroupFYP >= 270_000_000) return 0.14;
  return 0.09;
}

export function getNewUmManagerBonus(groupFYP: number, groupHDC: number): number {
  if (groupHDC >= 4) {
    if (groupFYP >= 85_000_000) return 8_000_000;
    if (groupFYP >= 55_000_000) return 5_000_000;
    if (groupFYP >= 45_000_000) return 5_000_000;
    return 0;
  }
  if (groupHDC === 3) {
    if (groupFYP >= 85_000_000) return 5_000_000;
    if (groupFYP >= 55_000_000) return 5_000_000;
    if (groupFYP >= 45_000_000) return 3_000_000;
    return 0;
  }
  if (groupHDC === 2) {
    if (groupFYP >= 45_000_000) return 3_000_000;
    return 0;
  }
  return 0;
}

export function calculateUmIncome(
  um: ManagerUM,
  pumMap: Record<string, PumCalculationResult>,
  tvvMap: Record<string, TvvCalculationResult>,
  allTvvResults: TvvCalculationResult[],
  settings: AppSettings,
  memos: MemoProgram[],
  options?: { skipMemosAndLateral?: boolean }
): UmCalculationResult {
  const { evalYear, evalMonth, includeQuarterly, includeAnnual } = settings;
  const tenureMonth = calcTenureMonth(um.startDate, evalYear, evalMonth);
  const roleMonth = calcTenureMonth(um.roleEffectiveDate, evalYear, evalMonth);

  const pumResults = Array.from(new Set(um.pumIds))
    .map((id) => pumMap[id])
    .filter((x): x is PumCalculationResult => Boolean(x));

  // Gom toàn bộ TVV thuộc nhóm UM (khử trùng lặp giữa directTvvIds và TVV của PUM)
  const seenTvvIds = new Set<string>();
  const memberRows: UmMemberRow[] = [];

  for (const tvvId of um.directTvvIds) {
    const res = tvvMap[tvvId];
    if (!res || seenTvvIds.has(tvvId)) continue;
    seenTvvIds.add(tvvId);
    const ratio = getRecognizedFycRatio(res.tvv, um.id);
    memberRows.push({
      tvvResult: res,
      fycRatio: ratio,
      recognizedFYC: Math.round(res.fyc * ratio),
    });
  }

  for (const pumRes of pumResults) {
    for (const tvvRes of pumRes.teamTvvs) {
      if (seenTvvIds.has(tvvRes.tvv.id)) continue;
      seenTvvIds.add(tvvRes.tvv.id);
      const ratio = getRecognizedFycRatio(tvvRes.tvv, um.id);
      memberRows.push({
        tvvResult: tvvRes,
        viaPumName: pumRes.pum.name,
        fycRatio: ratio,
        recognizedFYC: Math.round(tvvRes.fyc * ratio),
      });
    }
  }

  const groupTvvs = memberRows.map((m) => m.tvvResult);
  const personalSummary = summarizeContracts(um.personalContracts || []);
  const personalIncome = personalSummary.fyc;

  // Cộng thêm doanh số cá nhân của các PUM tuyến dưới (nếu có)
  let pumPersonalIP = 0;
  let pumPersonalFYP = 0;
  let pumPersonalContracts = 0;
  let pumPersonalFyc100 = 0;
  let pumPersonalFyc70Raw = 0;
  let pumPersonalActive = 0;
  let pumPersonalHdc = 0;
  for (const pr of pumResults) {
    if (pr.personalIP > 0 || pr.personalFYP > 0) {
      pumPersonalIP += pr.personalIP;
      pumPersonalFYP += pr.personalFYP;
      pumPersonalContracts += pr.pum.personalContracts.length;
      const ratio: 1 | 0.7 =
        (pr.pum.startDate && pr.pum.startDate < '2025-01-01') || pr.pum.recruiterId === um.id
          ? 1
          : 0.7;
      if (ratio === 1) pumPersonalFyc100 += pr.personalFYC;
      else pumPersonalFyc70Raw += pr.personalFYC;
      if (pr.pum.personalContracts.length >= 1 && pr.personalIP >= 3_000_000) pumPersonalActive += 1;
      if (pr.pum.personalContracts.length >= 1 && pr.personalIP >= 12_000_000) pumPersonalHdc += 1;
    }
  }

  const groupContractCount =
    memberRows.reduce((s, m) => s + m.tvvResult.contractCount, 0) + pumPersonalContracts;
  const groupTotalIP =
    memberRows.reduce((s, m) => s + m.tvvResult.totalIP, 0) + pumPersonalIP;
  const groupTotalFYP =
    memberRows.reduce((s, m) => s + m.tvvResult.totalFYP, 0) + pumPersonalFYP;

  const groupFyc100 =
    memberRows
      .filter((m) => m.fycRatio === 1)
      .reduce((s, m) => s + m.tvvResult.fyc, 0) + pumPersonalFyc100;
  const groupFyc70Raw =
    memberRows
      .filter((m) => m.fycRatio === 0.7)
      .reduce((s, m) => s + m.tvvResult.fyc, 0) + pumPersonalFyc70Raw;
  const groupFyc70Adjusted = Math.round(groupFyc70Raw * 0.7);
  const groupFycRaw = groupFyc100 + groupFyc70Raw;
  const groupFycAdjusted = groupFyc100 + groupFyc70Adjusted;

  const groupActiveCount =
    memberRows.filter((m) => m.tvvResult.isActive).length + pumPersonalActive;
  const groupStandardActiveCount =
    memberRows.filter((m) => m.tvvResult.isStandardActive).length + pumPersonalHdc;

  // 1. Thưởng Tuyển luyện (CV 3998 Mục II.1 — tính trên TVVm do chính UM trực tiếp tuyển)
  const directRecruitedNewAgents = groupTvvs.filter(
    (r) => r.tvv.recruiterId === um.id && r.isNewAgent
  );
  const directRecruitedNewHdcCount = directRecruitedNewAgents.filter(
    (r) => r.isStandardActive
  ).length;
  const directRecruitedNewBonusSum = directRecruitedNewAgents.reduce(
    (s, r) => s + r.newAgentTotalBonus,
    0
  );

  let recruitmentTrainingRate = 0;
  if (directRecruitedNewHdcCount >= 3) recruitmentTrainingRate = 1.5;
  else if (directRecruitedNewHdcCount === 2) recruitmentTrainingRate = 1.25;
  else if (directRecruitedNewHdcCount === 1) recruitmentTrainingRate = 1.0;
  const recruitmentTrainingBonus = Math.round(directRecruitedNewBonusSum * recruitmentTrainingRate);

  // 2. Thưởng Phát triển kinh doanh — TN (CV 3998 Mục II.2)
  const ptkdRate = getUmPtkdRate(groupTotalFYP, groupStandardActiveCount);
  const ptkdBonus = Math.round(ptkdRate * groupFycAdjusted);

  // 3. Thưởng Quý — TN (CV 3998 Mục II.3)
  const quarterGroupFYP = Math.max(0, um.quarterPriorGroupFYP || 0) + groupTotalFYP;
  const quarterGroupFYC = Math.max(0, um.quarterPriorGroupFYC || 0) + groupFycAdjusted;
  const quarterActiveTurns = Math.max(0, um.quarterPriorActiveTurns || 0) + groupActiveCount;
  const hasDirectNewHDCInQuarter =
    directRecruitedNewHdcCount >= 1 || (um.quarterPriorDirectNewHDC || 0) >= 1;

  const quarterQualifiesBase =
    (um.pr15Group ?? 100) >= 85 && (um.newlyPromotedInQuarter || quarterActiveTurns >= 6);
  const quarterStandardRate = getUmQuarterStandardRate(quarterGroupFYP, hasDirectNewHDCInQuarter);
  const collectedQuarterGroup =
    um.quarterCollectedPremiumGroup > 0 ? um.quarterCollectedPremiumGroup : quarterGroupFYP;
  const quarterTltpAdj = getTltpAdjustment(
    um.tltpQuarterGroup ?? 100,
    collectedQuarterGroup,
    100_000_000
  );
  const quarterlyBonus = quarterQualifiesBase
    ? Math.round(quarterGroupFYC * quarterStandardRate * quarterTltpAdj)
    : 0;

  // 4. Thưởng Năm — TN (CV 3998 Mục II.4)
  let annualBonus = 0;
  const annualFypEffective = Math.max(um.annualGroupFYP || 0, quarterGroupFYP);
  if (um.quartersAchievedInYear >= 4) annualBonus = 20_000_000;
  else if (um.quartersAchievedInYear === 3) annualBonus = 10_000_000;
  else if (um.quartersAchievedInYear === 2) annualBonus = 6_000_000;
  else if (um.quartersAchievedInYear === 1 && annualFypEffective >= 300_000_000) {
    annualBonus = 3_000_000;
  }

  // 5. Thưởng Vinh danh TN mới (Mục II.5) & Thưởng Quản lý mới - TN (Mục II.6)
  // CHỈ tính cho UM Nội bộ; bằng 0 nếu là UM Tuyển ngang
  let newUmHonorBonus = 0;
  let newUmManagerBonus = 0;
  if (!options?.skipMemosAndLateral && um.managerType === 'internal') {
    const pumTenure = um.pumTenureAtPromotion ?? 6;
    if (um.isHonorMonth && pumTenure <= 6) {
      const hdcForHonor =
        um.honorNewHdcOverride !== undefined ? um.honorNewHdcOverride : directRecruitedNewHdcCount;
      if (hdcForHonor >= 6) newUmHonorBonus = 8_000_000;
      else if (hdcForHonor === 5) newUmHonorBonus = 5_000_000;
      else if (hdcForHonor === 4) newUmHonorBonus = 3_000_000;
    }

    if (roleMonth >= 1 && roleMonth <= 12) {
      newUmManagerBonus = getNewUmManagerBonus(groupTotalFYP, groupStandardActiveCount);
    }
  }

  // 6. Thưởng Phát triển hệ thống — TN (Mục II.7)
  let systemDevBonus = 0;
  for (const child of um.spunOffUms || []) {
    if (child.roleMonth >= 1 && child.roleMonth <= 6) {
      systemDevBonus += Math.round(child.newManagerBonus * 2.0);
    } else if (child.roleMonth >= 7 && child.roleMonth <= 12) {
      systemDevBonus += Math.round(child.newManagerBonus * 1.5);
    }
  }

  // 7. Thù lao An tâm gắn bó — UM Tuyển ngang (CV 3482, 9 tháng đầu)
  let lateralTargetHDC = 0;
  let lateralTargetFYP = 0;
  let lateralBonusI = 0;
  let lateralFactorII = 0;
  let lateralBonusII = 0;
  let lateralCatchUpBonus = 0;
  let lateralTotalBonus = 0;

  if (
    !options?.skipMemosAndLateral &&
    um.managerType === 'lateral' &&
    roleMonth >= 1 &&
    roleMonth <= 9
  ) {
    const row = UM_LATERAL_TABLE[roleMonth - 1];
    lateralTargetHDC = row.targetHDC;
    lateralTargetFYP = row.targetFYP;
    lateralBonusI = groupStandardActiveCount >= row.targetHDC ? row.bonusI : 0;
    const fypRatio = row.targetFYP > 0 ? groupTotalFYP / row.targetFYP : 0;
    lateralFactorII = getLateralAdjustmentFactor(fypRatio);
    lateralBonusII = Math.round(row.bonusII * lateralFactorII);
    lateralCatchUpBonus = calcLateralCatchUp(
      UM_LATERAL_TABLE,
      roleMonth,
      groupStandardActiveCount,
      groupTotalFYP,
      lateralBonusI,
      lateralBonusII,
      um.lateralCatchUp
    );
    lateralTotalBonus = lateralBonusI + lateralBonusII + lateralCatchUpBonus;
  }

  // 8. Thưởng Memo ngắn hạn dành cho UM
  const memoAwards = options?.skipMemosAndLateral
    ? []
    : evaluateMemosForUM(
        um.id,
        groupTvvs,
        allTvvResults,
        groupTotalIP,
        um.cv3003Rank,
        memos,
        evalYear,
        evalMonth,
        pumResults.flatMap((p) => p.pum.personalContracts || [])
      );
  const memoCashTotal = memoAwards.reduce((s, a) => s + a.cashAmount, 0);
  const memoGifts = memoAwards.flatMap((a) => a.gifts);

  // 9. Tổng hợp & Khấu trừ Thuế TNCN 10%
  const grossTotal =
    personalIncome +
    recruitmentTrainingBonus +
    ptkdBonus +
    (includeQuarterly ? quarterlyBonus : 0) +
    (includeAnnual ? annualBonus : 0) +
    newUmHonorBonus +
    newUmManagerBonus +
    systemDevBonus +
    lateralTotalBonus +
    memoCashTotal;

  const pitTax = Math.round(Math.max(0, grossTotal) * MANAGER_PIT_RATE);
  const netIncome = grossTotal - pitTax;

  const formulas: Record<string, FormulaNote> = {
    personal: {
      title: 'Hoa hồng bán hàng cá nhân (UM)',
      cvRef: 'CV 3996 & CV 3998/BVNT',
      formula: 'Tổng (FYP từng HĐ cá nhân UM × Tỷ lệ hoa hồng %) — không tính vào PTKD-TN',
      detail: `${personalSummary.count} HĐ cá nhân, FYP ${formatMillion(personalSummary.fyp)} → FYC = ${formatVND(personalIncome)}`,
    },
    recruitmentTraining: {
      title: 'Thưởng Tuyển luyện (UM)',
      cvRef: 'CV 3998/BVNT — Mục II.1',
      formula: 'TVVm HĐC do chính UM trực tiếp tuyển: >=3 (150%) | 2 (125%) | 1 (100%) × Tổng Thưởng TVVm',
      detail: `${directRecruitedNewHdcCount} TVVm HĐC trực tiếp tuyển × ${formatPercent(recruitmentTrainingRate, 0)} × ${formatVND(directRecruitedNewBonusSum)} = ${formatVND(recruitmentTrainingBonus)}`,
    },
    ptkd: {
      title: 'Thưởng Phát triển kinh doanh — TN',
      cvRef: 'CV 3998/BVNT — Mục II.2',
      formula: 'Tỷ lệ thưởng (10%–30% theo FYP nhóm & số TVV HĐC) × FYC nhóm điều chỉnh (100%/70%)',
      detail: `FYP nhóm ${formatMillion(groupTotalFYP)}, ${groupStandardActiveCount} HĐC → ${formatPercent(ptkdRate, 0)} × FYC điều chỉnh ${formatVND(groupFycAdjusted)} (100%: ${formatVND(groupFyc100)} + 70%×${formatVND(groupFyc70Raw)}) = ${formatVND(ptkdBonus)}`,
    },
    quarterly: {
      title: 'Thưởng Quý — TN',
      cvRef: 'CV 3998/BVNT — Mục II.3',
      formula: 'FYC nhóm/quý × Tỷ lệ tiêu chuẩn (9–22% nếu có TVVm HĐC; 4% nếu không) × Hệ số TLTP (ĐK: >=6 lượt HĐ & PR15>=85%)',
      detail: quarterQualifiesBase
        ? `FYP quý ${formatMillion(quarterGroupFYP)}, ${hasDirectNewHDCInQuarter ? 'CÓ >=1 TVVm HĐC trực tiếp' : 'KHÔNG có TVVm HĐC trực tiếp (tụt về 4%)'} → ${formatPercent(quarterStandardRate, 0)} × TLTP adj ${formatPercent(quarterTltpAdj)} × ${formatVND(quarterGroupFYC)} = ${formatVND(quarterlyBonus)}`
        : `Chưa đủ ĐK nền (Lượt HĐ quý: ${quarterActiveTurns}/6, Mới thăng tiến: ${um.newlyPromotedInQuarter ? 'Có' : 'Không'}, PR15: ${um.pr15Group}%) → 0 đ`,
    },
    annual: {
      title: 'Thưởng Năm — TN',
      cvRef: 'CV 3998/BVNT — Mục II.4',
      formula: '4 quý (20tr) | 3 quý (10tr) | 2 quý (6tr) | 1 quý & FYP năm >=300tr (3tr)',
      detail: `${um.quartersAchievedInYear} quý đạt, FYP năm ${formatMillion(annualFypEffective)} → ${formatVND(annualBonus)}`,
    },
    newUmHonor: {
      title: 'Thưởng Vinh danh TN mới',
      cvRef: 'CV 3998/BVNT — Mục II.5',
      formula: 'Chỉ UM Nội bộ (thâm niên TTN <= 6T): >=6 TVVm HĐC (8tr) | 5 (5tr) | 4 (3tr)',
      detail:
        um.managerType === 'lateral'
          ? 'UM Tuyển ngang: bằng 0 đ theo quy định'
          : um.isHonorMonth
          ? `Đang bật tháng Vinh danh → ${formatVND(newUmHonorBonus)}`
          : 'Không phải tháng xét Vinh danh',
    },
    newUmManager: {
      title: 'Thưởng Quản lý mới — TN',
      cvRef: 'CV 3998/BVNT — Mục II.6',
      formula: 'Chỉ UM Nội bộ (12 tháng đầu): >=4 HĐC (5–8tr), 3 HĐC (3–5tr), 2 HĐC (3tr) theo FYP >=45/55/85tr',
      detail:
        um.managerType === 'lateral'
          ? 'UM Tuyển ngang: bằng 0 đ (hưởng CV 3482)'
          : `Tháng chức vụ ${roleMonth}, ${groupStandardActiveCount} HĐC, FYP ${formatMillion(groupTotalFYP)} → ${formatVND(newUmManagerBonus)}`,
    },
    systemDev: {
      title: 'Thưởng Phát triển hệ thống — TN',
      cvRef: 'CV 3998/BVNT — Mục II.7',
      formula: '200% (T1–T6) | 150% (T7–T12) × Thưởng QLM của TN mới tách nhóm',
      detail: `${(um.spunOffUms || []).length} TN mới tách nhóm → ${formatVND(systemDevBonus)}`,
    },
    lateral: {
      title: 'Thù lao An tâm gắn bó — UM Tuyển ngang',
      cvRef: 'CV 3482/BVNT (9 tháng đầu)',
      formula: '(i) QL năng động + (ii) Hiệu quả × Hệ số + Bắt kịp mỗi 3 tháng',
      detail:
        um.managerType === 'lateral' && roleMonth >= 1 && roleMonth <= 9
          ? `Tháng chức vụ ${roleMonth}: HĐC ${groupStandardActiveCount}/${lateralTargetHDC} → (i) ${formatVND(lateralBonusI)}; FYP ${formatMillion(groupTotalFYP)}/${formatMillion(lateralTargetFYP)} (${formatPercent(lateralFactorII, 0)}) → (ii) ${formatVND(lateralBonusII)}; Bắt kịp: ${formatVND(lateralCatchUpBonus)}`
          : 'Không áp dụng (UM Nội bộ hoặc vượt quá 9 tháng chức vụ)',
    },
    pitTax: {
      title: 'Thuế TNCN Cấp Quản lý (10%)',
      cvRef: 'Quy tắc cấn trừ CQL BVNT',
      formula: '10% × Tổng thu nhập trước thuế (Gross)',
      detail: `10% × ${formatVND(grossTotal)} = ${formatVND(pitTax)}`,
    },
  };

  return {
    um,
    tenureMonth,
    roleMonth,
    pumResults,
    memberRows,
    directRecruitedNewHdcCount,
    directRecruitedNewBonusSum,
    groupContractCount,
    groupTotalIP,
    groupTotalFYP,
    groupFyc100,
    groupFyc70Raw,
    groupFyc70Adjusted,
    groupFycRaw,
    groupFycAdjusted,
    groupActiveCount,
    groupStandardActiveCount,
    personalIncome,
    recruitmentTrainingRate,
    recruitmentTrainingBonus,
    ptkdRate,
    ptkdBonus,
    quarterGroupFYP,
    quarterGroupFYC,
    quarterStandardRate,
    quarterTltpAdj,
    quarterlyBonus,
    annualBonus,
    newUmHonorBonus,
    newUmManagerBonus,
    systemDevBonus,
    lateralTargetHDC,
    lateralTargetFYP,
    lateralBonusI,
    lateralFactorII,
    lateralBonusII,
    lateralCatchUpBonus,
    lateralTotalBonus,
    memoAwards,
    memoCashTotal,
    memoGifts,
    grossTotal,
    pitTax,
    netIncome,
    formulas,
  };
}

// ============================================================================
// 4. TÍNH THU NHẬP TRƯỞNG BAN (BM / TB) — CV 3999 & CV 3480
// ============================================================================

export function getNewBmMonthlyTarget(roleMonth: number): number {
  if (roleMonth === 1) return 200_000_000;
  if (roleMonth === 2) return 250_000_000;
  if (roleMonth >= 3 && roleMonth <= 6) return 300_000_000;
  if (roleMonth >= 7 && roleMonth <= 9) return 400_000_000;
  if (roleMonth >= 10 && roleMonth <= 12) return 500_000_000;
  return 0;
}

export function getNewBmBreakthroughBonus(roleMonth: number, stageDivisionFYP: number): number {
  if (roleMonth === 3) {
    if (stageDivisionFYP >= 1_000_000_000) return 20_000_000;
    if (stageDivisionFYP >= 800_000_000) return 10_000_000;
  } else if (roleMonth === 6) {
    if (stageDivisionFYP >= 1_200_000_000) return 20_000_000;
    if (stageDivisionFYP >= 1_000_000_000) return 10_000_000;
  } else if (roleMonth === 9) {
    if (stageDivisionFYP >= 1_500_000_000) return 10_000_000;
  } else if (roleMonth === 12) {
    if (stageDivisionFYP >= 1_800_000_000) return 10_000_000;
  }
  return 0;
}

export function getBmLateralPr15Multiplier(roleMonth: number, pr15Division: number): number {
  if (roleMonth < 16 || roleMonth > 18) return 1.0;
  if (pr15Division >= 85) return 1.1;
  if (pr15Division >= 70) return 1.0;
  return 0;
}

export function calculateBmIncome(
  bm: ManagerBM,
  pumMap: Record<string, PumCalculationResult>,
  umMap: Record<string, UmCalculationResult>,
  tvvMap: Record<string, TvvCalculationResult>,
  allTvvResults: TvvCalculationResult[],
  settings: AppSettings,
  memos: MemoProgram[]
): BmCalculationResult {
  const { evalYear, evalMonth, includeQuarterly, includeAnnual } = settings;
  const tenureMonth = calcTenureMonth(bm.startDate, evalYear, evalMonth);
  const roleMonth = calcTenureMonth(bm.roleEffectiveDate, evalYear, evalMonth);

  // 1. Nhóm trực tiếp của BM — tính đủ 5 khoản như UM (Tuyển luyện, PTKD-TN, Quý-TN, Năm-TN, PTHT-TN)
  const dg = bm.directGroupConfig;
  const virtualDirectUm: ManagerUM = {
    id: bm.id,
    name: `${bm.name} (Nhóm trực tiếp)`,
    agentCode: bm.agentCode,
    startDate: bm.startDate,
    roleEffectiveDate: bm.roleEffectiveDate,
    managerType: bm.managerType,
    pumIds: bm.directPumIds,
    directTvvIds: bm.directTvvIds,
    pr15Group: dg?.pr15Group ?? bm.pr15Division,
    tltpQuarterGroup: dg?.tltpQuarterGroup ?? bm.tltpQuarterDivision,
    quarterCollectedPremiumGroup: dg?.quarterCollectedPremiumGroup ?? 0,
    quarterPriorGroupFYP: dg?.quarterPriorGroupFYP ?? 0,
    quarterPriorGroupFYC: dg?.quarterPriorGroupFYC ?? 0,
    quarterPriorActiveTurns: dg?.quarterPriorActiveTurns ?? 0,
    quarterPriorDirectNewHDC: dg?.quarterPriorDirectNewHDC ?? 0,
    newlyPromotedInQuarter: dg?.newlyPromotedInQuarter ?? false,
    quartersAchievedInYear: dg?.quartersAchievedInYear ?? 0,
    annualGroupFYP: dg?.annualGroupFYP ?? 0,
    spunOffUms: dg?.spunOffUms ?? [],
  };
  const directGroupResult = calculateUmIncome(
    virtualDirectUm,
    pumMap,
    tvvMap,
    allTvvResults,
    settings,
    memos,
    { skipMemosAndLateral: true }
  );

  const directGroupRoleIncome =
    directGroupResult.recruitmentTrainingBonus +
    directGroupResult.ptkdBonus +
    (includeQuarterly ? directGroupResult.quarterlyBonus : 0) +
    (includeAnnual ? directGroupResult.annualBonus : 0) +
    directGroupResult.systemDevBonus;

  // Các nhóm gián tiếp (UM)
  const indirectUmResults = Array.from(new Set(bm.indirectUmIds))
    .map((id) => umMap[id])
    .filter((x): x is UmCalculationResult => Boolean(x));

  // Tổng hợp toàn Ban (khử trùng lặp TVV & PUM giữa nhóm trực tiếp và các nhóm gián tiếp)
  const divisionTvvMap = new Map<string, TvvCalculationResult>();
  const divisionPumMap = new Map<string, PumCalculationResult>();

  for (const row of directGroupResult.memberRows) {
    divisionTvvMap.set(row.tvvResult.tvv.id, row.tvvResult);
  }
  for (const pr of directGroupResult.pumResults) {
    divisionPumMap.set(pr.pum.id, pr);
  }
  for (const u of indirectUmResults) {
    for (const row of u.memberRows) {
      divisionTvvMap.set(row.tvvResult.tvv.id, row.tvvResult);
    }
    for (const pr of u.pumResults) {
      divisionPumMap.set(pr.pum.id, pr);
    }
  }
  const allDivisionTvvs = Array.from(divisionTvvMap.values());
  const allDivisionPums = Array.from(divisionPumMap.values());

  let divisionPumPersonalIP = 0;
  let divisionPumPersonalFYP = 0;
  let divisionPumPersonalFYC = 0;
  let divisionPumPersonalContracts = 0;
  let divisionPumPersonalHdc = 0;
  for (const pr of allDivisionPums) {
    if (pr.personalIP > 0 || pr.personalFYP > 0) {
      divisionPumPersonalIP += pr.personalIP;
      divisionPumPersonalFYP += pr.personalFYP;
      divisionPumPersonalFYC += pr.personalFYC;
      divisionPumPersonalContracts += pr.pum.personalContracts.length;
      if (pr.pum.personalContracts.length >= 1 && pr.personalIP >= 12_000_000) {
        divisionPumPersonalHdc += 1;
      }
    }
  }

  const divisionTotalIP =
    allDivisionTvvs.reduce((s, r) => s + r.totalIP, 0) + divisionPumPersonalIP;
  const divisionTotalFYP =
    allDivisionTvvs.reduce((s, r) => s + r.totalFYP, 0) + divisionPumPersonalFYP;
  const divisionTotalFYC =
    allDivisionTvvs.reduce((s, r) => s + r.fyc, 0) + divisionPumPersonalFYC;
  const divisionContractCount =
    allDivisionTvvs.reduce((s, r) => s + r.contractCount, 0) + divisionPumPersonalContracts;
  const divisionStandardActiveCount =
    allDivisionTvvs.filter((r) => r.isStandardActive).length + divisionPumPersonalHdc;

  const qualifiedIndirectGroupsCount = indirectUmResults.filter(
    (u) => u.groupStandardActiveCount >= 2
  ).length;

  // 2. Thưởng Phát triển kinh doanh — TB (CV 3999 Mục II.1)
  const ptkdIndirectSum = indirectUmResults.reduce((s, u) => s + u.ptkdBonus, 0);
  let ptkdBmRate = 0.6;
  if (qualifiedIndirectGroupsCount >= 5) ptkdBmRate = 1.0;
  else if (qualifiedIndirectGroupsCount >= 3) ptkdBmRate = 0.9;
  else if (qualifiedIndirectGroupsCount === 2) ptkdBmRate = 0.75;
  const ptkdBmBonus = Math.round(ptkdIndirectSum * ptkdBmRate);

  // 3. Thưởng Quý — TB (CV 3999 Mục II.2 — ĐK: FYP Ban >= 750tr/quý & PR15 Ban >= 85%)
  const divisionQuarterFYP = Math.max(0, bm.quarterPriorDivisionFYP || 0) + divisionTotalFYP;
  const collectedQuarterDiv =
    bm.quarterCollectedPremiumDivision > 0
      ? bm.quarterCollectedPremiumDivision
      : divisionQuarterFYP;
  const quarterlyBmTltpAdj = getTltpAdjustment(
    bm.tltpQuarterDivision ?? 100,
    collectedQuarterDiv,
    300_000_000
  );

  let quarterlyBmBase = 0;
  for (const u of indirectUmResults) {
    let groupRate = 0.03;
    if (u.quarterlyBonus > 0 && u.quarterStandardRate > 0.04) groupRate = 0.15;
    else if (u.quarterlyBonus > 0 && u.quarterStandardRate === 0.04) groupRate = 0.07;
    quarterlyBmBase += u.quarterGroupFYC * groupRate;
  }
  const quarterlyBmBonus =
    divisionQuarterFYP >= 750_000_000 && (bm.pr15Division ?? 100) >= 85
      ? Math.round(quarterlyBmBase * quarterlyBmTltpAdj)
      : 0;

  // 4. Thưởng Năm — TB (CV 3999 Mục II.3)
  const annualDivFypEffective = Math.max(bm.annualDivisionFYP || 0, divisionQuarterFYP);
  let annualBmBonus = 0;
  if (annualDivFypEffective >= 18_000_000_000) annualBmBonus = 200_000_000;
  else if (annualDivFypEffective >= 12_000_000_000) annualBmBonus = 100_000_000;
  else if (annualDivFypEffective >= 8_000_000_000) annualBmBonus = 60_000_000;
  else if (annualDivFypEffective >= 6_000_000_000) annualBmBonus = 30_000_000;
  else if (annualDivFypEffective >= 3_000_000_000) annualBmBonus = 15_000_000;
  else if (annualDivFypEffective > 0) annualBmBonus = 5_000_000;

  // 5. Thưởng Quản lý mới — TB (CV 3999 Mục II.4) — CHỈ BM Nội bộ; bằng 0 nếu BM Tuyển ngang
  let newBmMonthlyTarget = 0;
  let newBmMonthlyBonus = 0;
  let newBmBreakthroughBonus = 0;
  if (bm.managerType === 'internal' && roleMonth >= 1 && roleMonth <= 12) {
    newBmMonthlyTarget = getNewBmMonthlyTarget(roleMonth);
    if (divisionTotalFYP >= newBmMonthlyTarget && newBmMonthlyTarget > 0) {
      newBmMonthlyBonus = 10_000_000;
    }
    const stageDivisionFYP = Math.max(0, bm.stagePriorDivisionFYP || 0) + divisionTotalFYP;
    newBmBreakthroughBonus = getNewBmBreakthroughBonus(roleMonth, stageDivisionFYP);
  }

  // 6. Thưởng Phát triển hệ thống — TB (CV 3999 Mục II.5)
  let systemDevBmBonus = 0;
  for (const childBm of bm.spunOffBms || []) {
    if (childBm.isLaunchMonth) systemDevBmBonus += 30_000_000;
    if (childBm.roleMonth >= 1 && childBm.roleMonth <= 12) {
      systemDevBmBonus += Math.round(childBm.newBmBonus * 2.0);
    }
  }

  // 7. Thù lao An tâm gắn bó — BM Tuyển ngang (CV 3480, 18 tháng đầu)
  let lateralTargetHDC = 0;
  let lateralTargetFYP = 0;
  let lateralTargetUM = 0;
  let lateralBonusI = 0;
  let lateralFactorII = 0;
  let lateralBonusII = 0;
  let lateralBonusB = 0;
  let lateralBonusC = 0;
  let lateralCatchUpBonus = 0;
  let lateralPr15Multiplier = 1.0;
  let lateralFinalA = 0;

  if (bm.managerType === 'lateral' && roleMonth >= 1 && roleMonth <= 18) {
    const row = BM_LATERAL_TABLE[roleMonth - 1];
    lateralTargetHDC = row.targetHDC;
    lateralTargetFYP = row.targetFYP;
    lateralTargetUM = row.targetUM;

    lateralBonusI = divisionStandardActiveCount >= row.targetHDC ? row.bonusI : 0;
    const fypRatio = row.targetFYP > 0 ? divisionTotalFYP / row.targetFYP : 0;
    lateralFactorII = getLateralAdjustmentFactor(fypRatio);
    lateralBonusII = Math.round(row.bonusII * lateralFactorII);
    lateralBonusB = lateralBonusI + lateralBonusII;

    // Thưởng phát triển đội ngũ (C) tại T9 (20tr, >=4 TN) và T18 (40tr, >=8 TN)
    const activeUmCount = indirectUmResults.length;
    if (row.bonusC > 0 && activeUmCount >= row.targetUM) {
      lateralBonusC = row.bonusC;
    }

    lateralCatchUpBonus = calcLateralCatchUp(
      BM_LATERAL_TABLE,
      roleMonth,
      divisionStandardActiveCount,
      divisionTotalFYP,
      lateralBonusI,
      lateralBonusII,
      bm.lateralCatchUp
    );

    const rawA = lateralBonusB + lateralBonusC + lateralCatchUpBonus;
    lateralPr15Multiplier = getBmLateralPr15Multiplier(roleMonth, bm.pr15Division ?? 100);
    lateralFinalA = Math.round(rawA * lateralPr15Multiplier);
  }

  // 8. Thưởng Memo ngắn hạn dành cho BM (bao gồm cả Memo áp dụng cho BM vai trò QL nhóm trực tiếp như CV 3176)
  const directGroupTvvs = directGroupResult.memberRows.map((m) => m.tvvResult);
  const memoAwards = evaluateMemosForBM(
    bm.id,
    directGroupTvvs,
    allDivisionTvvs,
    allTvvResults,
    divisionTotalIP,
    bm.cv3003Rank,
    memos,
    allDivisionPums,
    evalYear,
    evalMonth,
    directGroupResult.groupTotalIP,
    directGroupResult.pumResults
  );
  const memoCashTotal = memoAwards.reduce((s, a) => s + a.cashAmount, 0);
  const memoGifts = memoAwards.flatMap((a) => a.gifts);

  // 9. Tổng hợp & Khấu trừ Thuế TNCN 10%
  const grossTotal =
    directGroupRoleIncome +
    ptkdBmBonus +
    (includeQuarterly ? quarterlyBmBonus : 0) +
    (includeAnnual ? annualBmBonus : 0) +
    newBmMonthlyBonus +
    newBmBreakthroughBonus +
    systemDevBmBonus +
    lateralFinalA +
    memoCashTotal;

  const pitTax = Math.round(Math.max(0, grossTotal) * MANAGER_PIT_RATE);
  const netIncome = grossTotal - pitTax;

  const formulas: Record<string, FormulaNote> = {
    directGroup: {
      title: 'Thù lao vai trò Quản lý Nhóm trực tiếp của BM',
      cvRef: 'CV 3998 & CV 3999/BVNT',
      formula: 'Tuyển luyện + PTKD-TN + Quý-TN + Năm-TN + PTHT-TN của Nhóm trực tiếp',
      detail: `${directGroupResult.memberRows.length} TVV nhóm trực tiếp: Tuyển luyện ${formatVND(
        directGroupResult.recruitmentTrainingBonus
      )} + PTKD-TN ${formatVND(directGroupResult.ptkdBonus)} + Quý-TN ${
        includeQuarterly
          ? formatVND(directGroupResult.quarterlyBonus)
          : `0 đ (tham khảo ${formatVND(directGroupResult.quarterlyBonus)})`
      } + Năm-TN ${
        includeAnnual
          ? formatVND(directGroupResult.annualBonus)
          : `0 đ (tham khảo ${formatVND(directGroupResult.annualBonus)})`
      } + PTHT-TN ${formatVND(directGroupResult.systemDevBonus)} = ${formatVND(directGroupRoleIncome)}`,
    },
    ptkdBm: {
      title: 'Thưởng Phát triển kinh doanh — TB',
      cvRef: 'CV 3999/BVNT — Mục II.1',
      formula: 'Tổng PTKD-TN các nhóm gián tiếp × Tỷ lệ (>=5 nhóm đạt >=2 HĐC: 100% | 3–4: 90% | 2: 75% | <2: 60%)',
      detail: `${qualifiedIndirectGroupsCount}/${indirectUmResults.length} nhóm gián tiếp đạt >=2 HĐC → ${formatPercent(ptkdBmRate, 0)} × ${formatVND(ptkdIndirectSum)} = ${formatVND(ptkdBmBonus)}`,
    },
    quarterlyBm: {
      title: 'Thưởng Quý — TB',
      cvRef: 'CV 3999/BVNT — Mục II.2',
      formula: 'ĐK: FYP Ban >=750tr/quý & PR15 >=85%. Tổng [FYC nhóm gián tiếp × (15%/7%/3%)] × Hệ số TLTP Ban',
      detail: `FYP Ban quý ${formatMillion(divisionQuarterFYP)}, PR15 ${bm.pr15Division}%, TLTP adj ${formatPercent(quarterlyBmTltpAdj)} → ${formatVND(quarterlyBmBonus)}`,
    },
    annualBm: {
      title: 'Thưởng Năm — TB',
      cvRef: 'CV 3999/BVNT — Mục II.3',
      formula: '>=18 tỷ (200tr) | 12–<18 tỷ (100tr) | 8–<12 tỷ (60tr) | 6–<8 tỷ (30tr) | 3–<6 tỷ (15tr) | <3 tỷ (5tr)',
      detail: `FYP Ban năm 2026: ${formatMillion(annualDivFypEffective)} → ${formatVND(annualBmBonus)}`,
    },
    newBm: {
      title: 'Thưởng Quản lý mới — TB',
      cvRef: 'CV 3999/BVNT — Mục II.4',
      formula: 'Chỉ BM Nội bộ (12 tháng đầu): 10tr/tháng khi đạt mốc FYP Ban + Bứt phá cuối chặng C1–C4 (10–20tr)',
      detail:
        bm.managerType === 'lateral'
          ? 'BM Tuyển ngang: bằng 0 đ (hưởng CV 3480)'
          : `Tháng chức vụ ${roleMonth}, mốc FYP ${formatMillion(newBmMonthlyTarget)} → Tháng: ${formatVND(newBmMonthlyBonus)} + Bứt phá chặng: ${formatVND(newBmBreakthroughBonus)}`,
    },
    systemDevBm: {
      title: 'Thưởng Phát triển hệ thống — TB',
      cvRef: 'CV 3999/BVNT — Mục II.5',
      formula: '30tr/ban mới tách + 200% × Thưởng QLM-TB của TB mới trong 12 tháng đầu',
      detail: `${(bm.spunOffBms || []).length} Ban mới tách → ${formatVND(systemDevBmBonus)}`,
    },
    lateralBm: {
      title: 'Thù lao An tâm gắn bó — BM Tuyển ngang',
      cvRef: 'CV 3480/BVNT (18 tháng đầu)',
      formula: '[(i) QL năng động + (ii) Hiệu quả × Hệ số + (C) PT đội ngũ + Bắt kịp] × Hệ số PR15 từ T16 (>=85%:110%, 70–<85%:100%, <70%:0%)',
      detail:
        bm.managerType === 'lateral' && roleMonth >= 1 && roleMonth <= 18
          ? `Tháng ${roleMonth}: HĐC ${divisionStandardActiveCount}/${lateralTargetHDC} → (i) ${formatVND(lateralBonusI)}; FYP ${formatMillion(divisionTotalFYP)}/${formatMillion(lateralTargetFYP)} (${formatPercent(lateralFactorII, 0)}) → (ii) ${formatVND(lateralBonusII)}; (C) ${formatVND(lateralBonusC)} (${indirectUmResults.length}/${lateralTargetUM} TN); Bắt kịp ${formatVND(lateralCatchUpBonus)}${roleMonth >= 16 ? ` × PR15 (${bm.pr15Division}% → ${formatPercent(lateralPr15Multiplier, 0)})` : ''} = ${formatVND(lateralFinalA)}`
          : 'Không áp dụng (BM Nội bộ hoặc vượt quá 18 tháng chức vụ)',
    },
    pitTax: {
      title: 'Thuế TNCN Cấp Quản lý (10%)',
      cvRef: 'Quy tắc cấn trừ CQL BVNT',
      formula: '10% × Tổng thu nhập trước thuế (Gross)',
      detail: `10% × ${formatVND(grossTotal)} = ${formatVND(pitTax)}`,
    },
  };

  return {
    bm,
    tenureMonth,
    roleMonth,
    directGroupResult,
    indirectUmResults,
    divisionTotalIP,
    divisionTotalFYP,
    divisionTotalFYC,
    divisionContractCount,
    divisionStandardActiveCount,
    qualifiedIndirectGroupsCount,
    directGroupRoleIncome,
    ptkdIndirectSum,
    ptkdBmRate,
    ptkdBmBonus,
    divisionQuarterFYP,
    quarterlyBmTltpAdj,
    quarterlyBmBonus,
    annualBmBonus,
    newBmMonthlyTarget,
    newBmMonthlyBonus,
    newBmBreakthroughBonus,
    systemDevBmBonus,
    lateralTargetHDC,
    lateralTargetFYP,
    lateralTargetUM,
    lateralBonusI,
    lateralFactorII,
    lateralBonusII,
    lateralBonusB,
    lateralBonusC,
    lateralCatchUpBonus,
    lateralPr15Multiplier,
    lateralFinalA,
    memoAwards,
    memoCashTotal,
    memoGifts,
    grossTotal,
    pitTax,
    netIncome,
    formulas,
  };
}

// ============================================================================
// 5. CẢNH BÁO THÔNG MINH "CẬN MỐC THƯỞNG"
// ============================================================================

export function generateThresholdAlerts(
  tvvResults: TvvCalculationResult[],
  pumResults: PumCalculationResult[],
  umResults: UmCalculationResult[],
  bmResult: BmCalculationResult,
  memos: MemoProgram[] = []
): ThresholdAlert[] {
  const alerts: ThresholdAlert[] = [];

  const getMemoDocLabel = (memo: MemoProgram, fallback: string): string => {
    const raw = (memo.docNumber || '').trim();
    if (!raw) return fallback;
    const match = /^((?:CV|QĐ|TB)\s*\d+)/i.exec(raw);
    return match ? match[1].toUpperCase() : raw;
  };

  const activeRecruitmentMemo = memos.find(
    (m) => m.enabled && (Boolean(m.recruitmentDriveConfig) || m.builtInKey === 'cv_2784')
  );
  const activeHeritageMemo = memos.find(
    (m) =>
      m.enabled &&
      (Boolean(m.heritageConfig) || m.builtInKey === 'cv_3177' || m.builtInKey === 'cv_2856')
  );
  const activeForceDevMemo = memos.find(
    (m) =>
      m.enabled &&
      (Boolean(m.forceDevPerTvvConfig) || m.builtInKey === 'cv_3176' || m.builtInKey === 'cv_2857')
  );
  const activeDivisionMemo = memos.find(
    (m) =>
      m.enabled &&
      (Boolean(m.divisionDualConfig) || m.builtInKey === 'cv_3175' || m.builtInKey === 'cv_2858')
  );

  const recruitDoc = activeRecruitmentMemo ? getMemoDocLabel(activeRecruitmentMemo, 'CV 2784') : '';
  const heritageDoc = activeHeritageMemo ? getMemoDocLabel(activeHeritageMemo, 'CV 3177') : '';
  const forceDevDoc = activeForceDevMemo ? getMemoDocLabel(activeForceDevMemo, 'CV 3176') : '';
  const divisionDoc = activeDivisionMemo ? getMemoDocLabel(activeDivisionMemo, 'CV 3175') : '';

  const recruitMinIP = activeRecruitmentMemo?.recruitmentDriveConfig?.minIP ?? 15_000_000;
  const recruitTvvSameBonus =
    (activeRecruitmentMemo?.recruitmentDriveConfig?.codeBonusTvv ?? 500_000) +
    (activeRecruitmentMemo?.recruitmentDriveConfig?.sameMonthBonusTvv ?? 1_000_000);
  const recruitNtdSameBonus =
    (activeRecruitmentMemo?.recruitmentDriveConfig?.codeBonusRecruiter ?? 500_000) +
    (activeRecruitmentMemo?.recruitmentDriveConfig?.sameMonthBonusRecruiter ?? 500_000);

  const heritageSpecialTiers = activeHeritageMemo
    ? (
        activeHeritageMemo.heritageConfig?.specialTiers?.length
          ? activeHeritageMemo.heritageConfig.specialTiers
          : [
              { id: 'sp40', minThreshold: 40_000_000, rewardType: 'percent_ip' as const, rewardValue: 4 },
              { id: 'sp60', minThreshold: 60_000_000, rewardType: 'percent_ip' as const, rewardValue: 6 },
            ]
      )
        .slice()
        .sort((a, b) => a.minThreshold - b.minThreshold)
    : [];

  const forceDevAnyMinIP = activeForceDevMemo?.forceDevPerTvvConfig?.anyTvvMinIP ?? 24_000_000;
  const forceDevAnyBonus = activeForceDevMemo?.forceDevPerTvvConfig?.anyTvvBonus ?? 500_000;
  const forceDevPeakTiers = activeForceDevMemo
    ? (
        activeForceDevMemo.forceDevPerTvvConfig?.peakIpTiers?.length
          ? activeForceDevMemo.forceDevPerTvvConfig.peakIpTiers
          : [
              { id: 'pk100', minThreshold: 100_000_000, rewardType: 'fixed' as const, rewardValue: 3_000_000 },
              { id: 'pk200', minThreshold: 200_000_000, rewardType: 'fixed' as const, rewardValue: 5_000_000 },
              { id: 'pk300', minThreshold: 300_000_000, rewardType: 'fixed' as const, rewardValue: 9_000_000 },
              { id: 'pk450', minThreshold: 450_000_000, rewardType: 'percent_ip' as const, rewardValue: 3.5 },
            ]
      )
        .slice()
        .sort((a, b) => a.minThreshold - b.minThreshold)
    : [];

  const divisionPeakTiers = activeDivisionMemo
    ? (
        activeDivisionMemo.divisionDualConfig?.peakIpTiers?.length
          ? activeDivisionMemo.divisionDualConfig.peakIpTiers
          : [
              { id: 'bm200', minThreshold: 200_000_000, rewardType: 'fixed' as const, rewardValue: 4_000_000 },
              { id: 'bm300', minThreshold: 300_000_000, rewardType: 'fixed' as const, rewardValue: 8_000_000 },
              { id: 'bm420', minThreshold: 420_000_000, rewardType: 'fixed' as const, rewardValue: 12_000_000 },
              { id: 'bm600', minThreshold: 600_000_000, rewardType: 'percent_ip' as const, rewardValue: 3 },
            ]
      )
        .slice()
        .sort((a, b) => a.minThreshold - b.minThreshold)
    : [];

  // Cảnh báo TVV
  for (const r of tvvResults) {
    // Cận mốc HĐC 12tr
    if (r.totalIP > 0 && r.totalIP < 12_000_000 && 12_000_000 - r.totalIP <= 5_000_000) {
      const gap = 12_000_000 - r.totalIP;
      alerts.push({
        id: `alert_tvv_hdc_${r.tvv.id}`,
        memberId: r.tvv.id,
        memberName: r.tvv.name,
        role: 'TVV',
        category: 'Đạt chuẩn HĐC (12 trđ)',
        currentValue: r.totalIP,
        targetValue: 12_000_000,
        gap,
        unit: 'vnd',
        potentialRewardText: r.isNewAgent ? '+1,0 trđ TVVm & +1 HĐC cho nhóm' : '+10% FYC Năng suất & +1 HĐC cho nhóm',
        message: `${r.tvv.name} chỉ còn thiếu ${formatMillion(gap)} IP để đạt HĐC (12 trđ) — mở khóa thưởng cá nhân và kéo tỷ lệ thưởng cho PUM/UM/BM!`,
        severity: 'high',
      });
    }

    // Cận mốc TVVm Tuyển dụng & Thúc đẩy (CV 2784 hoặc công văn có recruitmentDriveConfig đang BẬT)
    if (
      activeRecruitmentMemo &&
      r.isNewHiredInEvalMonth &&
      r.totalIP >= Math.max(1, recruitMinIP - 5_000_000) &&
      r.totalIP < recruitMinIP
    ) {
      const gap = recruitMinIP - r.totalIP;
      alerts.push({
        id: `alert_tvv_recruit_${r.tvv.id}`,
        memberId: r.tvv.id,
        memberName: r.tvv.name,
        role: 'TVV',
        category: `Mốc ${formatMillion(recruitMinIP, 0)} ${recruitDoc}`,
        currentValue: r.totalIP,
        targetValue: recruitMinIP,
        gap,
        unit: 'vnd',
        potentialRewardText: `+${formatMillion(recruitTvvSameBonus)} TVVm & +${formatMillion(recruitNtdSameBonus)} NTD`,
        message: `${r.tvv.name} (TVVm tháng 1) chỉ thiếu ${formatMillion(gap)} để chạm ${formatMillion(recruitMinIP, 0)} nhận ${formatMillion(recruitTvvSameBonus)} (và NTD nhận ${formatMillion(recruitNtdSameBonus)}) theo ${recruitDoc}.`,
        severity: 'high',
      });
    }

    // Cận mốc Năng suất 24tr (kết hợp PTLL TVV bất kỳ của CV 3176 / CV 2857 / forceDevPerTvvConfig)
    if (r.totalIP >= 18_000_000 && r.totalIP < 24_000_000) {
      const gap = 24_000_000 - r.totalIP;
      const matchesForceDevAny = Boolean(activeForceDevMemo && forceDevAnyMinIP === 24_000_000 && forceDevAnyBonus > 0);
      alerts.push({
        id: `alert_tvv_24_${r.tvv.id}`,
        memberId: r.tvv.id,
        memberName: r.tvv.name,
        role: 'TVV',
        category: 'Nấc Năng suất 15% (24 trđ)',
        currentValue: r.totalIP,
        targetValue: 24_000_000,
        gap,
        unit: 'vnd',
        potentialRewardText: matchesForceDevAny
          ? `Nâng Năng suất 10% → 15% FYC (+${formatShortVND(forceDevAnyBonus)} UM/TB ${forceDevDoc})`
          : 'Nâng Năng suất tháng 10% → 15% FYC',
        message: matchesForceDevAny
          ? `${r.tvv.name} còn thiếu ${formatMillion(gap)} IP để lên nấc 24 trđ (Năng suất 15% FYC & giúp UM/TB nhận thưởng PTLL ${forceDevDoc}).`
          : `${r.tvv.name} còn thiếu ${formatMillion(gap)} IP để lên nấc Năng suất tháng 15% FYC (24 trđ).`,
        severity: 'medium',
      });
    }

    // Cận mốc Vượt chặng 50tr & Năng suất 18%
    if (r.isNewAgent && !r.tvv.isRehired && r.stageTotalIP >= 40_000_000 && r.stageTotalIP < 50_000_000) {
      const gap = 50_000_000 - r.stageTotalIP;
      const stageRewardText =
        r.stageIndex >= 2 && !r.tvv.completedAS1 ? '1,5 trđ' : '3,0 trđ';
      alerts.push({
        id: `alert_tvv_stage50_${r.tvv.id}`,
        memberId: r.tvv.id,
        memberName: r.tvv.name,
        role: 'TVV',
        category: 'Vượt Chặng TVVm (50 trđ)',
        currentValue: r.stageTotalIP,
        targetValue: 50_000_000,
        gap,
        unit: 'vnd',
        potentialRewardText: `+${stageRewardText} Thưởng Chặng (+ Đồng hành PUM x200%)`,
        message: `${r.tvv.name} chỉ thiếu ${formatMillion(gap)} IP để Vượt Chặng 50 trđ (+${stageRewardText} cho TVV và nhân đôi cho PUM!).`,
        severity: 'high',
      });
    }

    // Cận mốc Thưởng Đặc biệt (CV 3177 / CV 2856 / bất kỳ Memo bật nào có heritageConfig)
    for (const st of heritageSpecialTiers) {
      if (r.totalIP >= Math.max(1, st.minThreshold - 8_000_000) && r.totalIP < st.minThreshold) {
        const gap = st.minThreshold - r.totalIP;
        const rewardLabel =
          st.rewardType === 'percent_ip'
            ? `${st.rewardValue}% IP`
            : formatMillion(st.rewardValue);
        const estBonus =
          st.rewardType === 'percent_ip'
            ? Math.round((st.minThreshold * st.rewardValue) / 100)
            : st.rewardValue;
        alerts.push({
          id: `alert_tvv_heritage_${st.minThreshold}_${r.tvv.id}`,
          memberId: r.tvv.id,
          memberName: r.tvv.name,
          role: 'TVV',
          category: `Thưởng Đặc biệt ${rewardLabel} (${heritageDoc})`,
          currentValue: r.totalIP,
          targetValue: st.minThreshold,
          gap,
          unit: 'vnd',
          potentialRewardText: `+${formatMillion(estBonus)} (${rewardLabel})`,
          message: `${r.tvv.name} còn thiếu ${formatMillion(gap)} IP để chạm mốc ${formatMillion(
            st.minThreshold,
            0
          )} nhận Thưởng Đặc biệt ${rewardLabel} (${heritageDoc}).`,
          severity: 'medium',
        });
        break;
      }
    }
  }

  // Cảnh báo PUM
  for (const p of pumResults) {
    if (p.recruitedNewHdcCount === 2 && p.recruitedNewFYP >= 28_000_000 && p.recruitedNewFYP < 35_000_000) {
      const gap = 35_000_000 - p.recruitedNewFYP;
      alerts.push({
        id: `alert_pum_vt_${p.pum.id}`,
        memberId: p.pum.id,
        memberName: p.pum.name,
        role: 'PUM',
        category: 'Thưởng Vượt trội 3 trđ',
        currentValue: p.recruitedNewFYP,
        targetValue: 35_000_000,
        gap,
        unit: 'vnd',
        potentialRewardText: '+3,0 trđ Thưởng Vượt trội',
        message: `PUM ${p.pum.name} chỉ thiếu ${formatMillion(gap)} FYP TVVm để nhận ngay 3,0 trđ Thưởng Vượt trội.`,
        severity: 'high',
      });
    }
    if (p.recruitedNewHdcCount >= 3 && p.recruitedNewFYP >= 35_000_000 && p.recruitedNewFYP < 45_000_000) {
      const gap = 45_000_000 - p.recruitedNewFYP;
      alerts.push({
        id: `alert_pum_vt5_${p.pum.id}`,
        memberId: p.pum.id,
        memberName: p.pum.name,
        role: 'PUM',
        category: 'Thưởng Vượt trội 5 trđ',
        currentValue: p.recruitedNewFYP,
        targetValue: 45_000_000,
        gap,
        unit: 'vnd',
        potentialRewardText: '+2,0 trđ tăng thêm (3tr → 5tr)',
        message: `PUM ${p.pum.name} thiếu ${formatMillion(gap)} FYP TVVm để nâng Thưởng Vượt trội từ 3 trđ lên 5 trđ.`,
        severity: 'high',
      });
    }
  }

  // Cảnh báo UM
  for (const u of umResults) {
    // Thiếu 1 HĐC để nhảy cột PTKD
    const nextHdcTargets = [2, 3, 5];
    for (const t of nextHdcTargets) {
      if (u.groupStandardActiveCount === t - 1) {
        alerts.push({
          id: `alert_um_hdc_${u.um.id}_${t}`,
          memberId: u.um.id,
          memberName: u.um.name,
          role: 'UM',
          category: `Nấc ${t} TVV HĐC (PTKD-TN)`,
          currentValue: u.groupStandardActiveCount,
          targetValue: t,
          gap: 1,
          unit: 'count',
          potentialRewardText: `Tăng tỷ lệ PTKD-TN từ ${formatPercent(u.ptkdRate, 0)} → ${formatPercent(getUmPtkdRate(u.groupTotalFYP, t), 0)}`,
          message: `UM ${u.um.name} chỉ cần thêm 1 TVV HĐC (lên ${t} HĐC) để nâng tỷ lệ PTKD-TN từ ${formatPercent(u.ptkdRate, 0)} lên ${formatPercent(getUmPtkdRate(u.groupTotalFYP, t), 0)}!`,
          severity: 'high',
        });
        break;
      }
    }

    // Cận mốc FYP PTKD & Giải QL đỉnh cao (CV 3176 / CV 2857 / forceDevPerTvvConfig)
    const umMilestoneMap = new Map<number, string>();
    umMilestoneMap.set(100_000_000, 'Mốc 100 trđ (Nâng bậc PTKD-TN)');
    umMilestoneMap.set(200_000_000, 'Mốc 200 trđ (Nâng bậc PTKD-TN)');
    umMilestoneMap.set(400_000_000, 'Mốc 400 trđ (PTKD max 30%)');

    for (const pt of forceDevPeakTiers) {
      const rewardDesc =
        pt.rewardType === 'percent_ip'
          ? `${pt.rewardValue}% IP nhóm`
          : `+${formatShortVND(pt.rewardValue)}`;
      const existing = umMilestoneMap.get(pt.minThreshold);
      if (existing) {
        umMilestoneMap.set(
          pt.minThreshold,
          `Mốc ${formatMillion(pt.minThreshold, 0)} (PTKD + ${forceDevDoc} ${rewardDesc})`
        );
      } else {
        umMilestoneMap.set(
          pt.minThreshold,
          `Mốc ${formatMillion(pt.minThreshold, 0)} (${forceDevDoc} ${rewardDesc})`
        );
      }
    }

    const fypMilestones = Array.from(umMilestoneMap.entries())
      .map(([target, label]) => ({ target, label }))
      .sort((a, b) => a.target - b.target);

    for (const m of fypMilestones) {
      const metric = activeForceDevMemo && m.target !== 400_000_000 ? u.groupTotalIP : u.groupTotalFYP;
      if (metric < m.target && m.target - metric <= 30_000_000 && metric > 0) {
        const gap = m.target - metric;
        alerts.push({
          id: `alert_um_fyp_${u.um.id}_${m.target}`,
          memberId: u.um.id,
          memberName: u.um.name,
          role: 'UM',
          category: m.label,
          currentValue: metric,
          targetValue: m.target,
          gap,
          unit: 'vnd',
          potentialRewardText: activeForceDevMemo
            ? `Nâng bậc PTKD-TN & Giải QL đỉnh cao (${forceDevDoc})`
            : 'Nâng bậc tỷ lệ PTKD-TN',
          message: `UM ${u.um.name} còn thiếu ${formatMillion(gap)} IP/FYP nhóm để chạm ${m.label}.`,
          severity: 'medium',
        });
        break;
      }
    }

    // Cảnh báo chưa có TVVm HĐC trực tiếp trong cả quý (rủi ro tụt Thưởng Quý về 4%)
    if (
      u.directRecruitedNewHdcCount === 0 &&
      (u.um.quarterPriorDirectNewHDC || 0) === 0 &&
      u.quarterGroupFYP >= 120_000_000
    ) {
      alerts.push({
        id: `alert_um_no_direct_new_${u.um.id}`,
        memberId: u.um.id,
        memberName: u.um.name,
        role: 'UM',
        category: 'Rủi ro Thưởng Quý tụt về 4%',
        currentValue: 0,
        targetValue: 1,
        gap: 1,
        unit: 'count',
        potentialRewardText: 'Giữ tỷ lệ Quý 9%–22% thay vì 4%',
        message: `UM ${u.um.name} hiện có 0 TVVm HĐC trực tiếp tuyển — cần có tối thiểu 1 TVVm HĐC để tránh tụt tỷ lệ Thưởng Quý-TN xuống 4%!`,
        severity: 'high',
      });
    }
  }

  // Cảnh báo BM
  if (bmResult.bm.managerType === 'lateral' && bmResult.lateralTargetHDC > 0) {
    if (
      bmResult.divisionStandardActiveCount < bmResult.lateralTargetHDC &&
      bmResult.lateralTargetHDC - bmResult.divisionStandardActiveCount <= 3
    ) {
      const gap = bmResult.lateralTargetHDC - bmResult.divisionStandardActiveCount;
      alerts.push({
        id: `alert_bm_lat_hdc_${bmResult.bm.id}`,
        memberId: bmResult.bm.id,
        memberName: bmResult.bm.name,
        role: 'BM',
        category: `Mục tiêu (i) BM Tuyển ngang T${bmResult.roleMonth}`,
        currentValue: bmResult.divisionStandardActiveCount,
        targetValue: bmResult.lateralTargetHDC,
        gap,
        unit: 'count',
        potentialRewardText: `+${formatMillion(BM_LATERAL_TABLE[bmResult.roleMonth - 1]?.bonusI || 0)} thù lao (i)`,
        message: `BM ${bmResult.bm.name} chỉ thiếu ${gap} TVV HĐC toàn Ban để mở khóa đủ ${formatVND(BM_LATERAL_TABLE[bmResult.roleMonth - 1]?.bonusI || 0)} thù lao QL năng động (i)!`,
        severity: 'high',
      });
    }
    if (bmResult.lateralTargetFYP > 0) {
      const target130 = Math.round(bmResult.lateralTargetFYP * 1.3);
      if (
        bmResult.divisionTotalFYP < bmResult.lateralTargetFYP &&
        bmResult.lateralTargetFYP - bmResult.divisionTotalFYP <= 50_000_000
      ) {
        const gap = bmResult.lateralTargetFYP - bmResult.divisionTotalFYP;
        alerts.push({
          id: `alert_bm_lat_fyp100_${bmResult.bm.id}`,
          memberId: bmResult.bm.id,
          memberName: bmResult.bm.name,
          role: 'BM',
          category: `Mốc 100% FYP BM Tuyển ngang T${bmResult.roleMonth}`,
          currentValue: bmResult.divisionTotalFYP,
          targetValue: bmResult.lateralTargetFYP,
          gap,
          unit: 'vnd',
          potentialRewardText: 'Nâng hệ số (ii) lên 100%',
          message: `Ban ${bmResult.bm.name} thiếu ${formatMillion(gap)} FYP để đạt 100% chỉ tiêu FYP tháng ${bmResult.roleMonth} (CV 3480).`,
          severity: 'high',
        });
      } else if (
        bmResult.divisionTotalFYP >= bmResult.lateralTargetFYP &&
        bmResult.divisionTotalFYP < target130 &&
        target130 - bmResult.divisionTotalFYP <= 50_000_000
      ) {
        const gap = target130 - bmResult.divisionTotalFYP;
        alerts.push({
          id: `alert_bm_lat_fyp130_${bmResult.bm.id}`,
          memberId: bmResult.bm.id,
          memberName: bmResult.bm.name,
          role: 'BM',
          category: `Mốc 130% FYP BM Tuyển ngang T${bmResult.roleMonth}`,
          currentValue: bmResult.divisionTotalFYP,
          targetValue: target130,
          gap,
          unit: 'vnd',
          potentialRewardText: 'Nâng hệ số (ii) từ 100% → 120%',
          message: `Ban ${bmResult.bm.name} chỉ cần thêm ${formatMillion(gap)} FYP để chạm 130% chỉ tiêu — nhận hệ số 120% cho (ii) CV 3480!`,
          severity: 'medium',
        });
      }
    }
  }

  // Cảnh báo cận mốc toàn Ban (CV 3175 / CV 2858 / bất kỳ Memo bật nào có divisionDualConfig)
  if (activeDivisionMemo && divisionPeakTiers.length > 0) {
    for (const pt of divisionPeakTiers) {
      if (
        bmResult.divisionTotalIP < pt.minThreshold &&
        pt.minThreshold - bmResult.divisionTotalIP <= 50_000_000 &&
        bmResult.divisionTotalIP > 0
      ) {
        const gap = pt.minThreshold - bmResult.divisionTotalIP;
        const rewardDesc =
          pt.rewardType === 'percent_ip'
            ? `${pt.rewardValue}% IP Ban`
            : `+${formatShortVND(pt.rewardValue)}`;
        const label = `${divisionDoc} mốc ${formatMillion(pt.minThreshold, 0)} (${rewardDesc})`;
        alerts.push({
          id: `alert_bm_division_${pt.minThreshold}`,
          memberId: bmResult.bm.id,
          memberName: bmResult.bm.name,
          role: 'BM',
          category: label,
          currentValue: bmResult.divisionTotalIP,
          targetValue: pt.minThreshold,
          gap,
          unit: 'vnd',
          potentialRewardText: label,
          message: `Toàn Ban chỉ thiếu ${formatMillion(gap)} IP để mở khóa ${label}.`,
          severity: 'high',
        });
        break;
      }
    }
  }

  // Cảnh báo cận mốc Nhóm trực tiếp của BM (khi có công văn áp dụng cho BM QL nhóm trực tiếp như CV 3176)
  if (
    activeForceDevMemo &&
    (activeForceDevMemo.appliesToBmDirectGroup ??
      (activeForceDevMemo.builtInKey === 'cv_3176' || activeForceDevMemo.builtInKey === 'cv_2857')) &&
    bmResult.directGroupResult.groupTotalIP > 0
  ) {
    const directIP = bmResult.directGroupResult.groupTotalIP;
    for (const pt of forceDevPeakTiers) {
      if (directIP < pt.minThreshold && pt.minThreshold - directIP <= 30_000_000) {
        const gap = pt.minThreshold - directIP;
        const rewardDesc =
          pt.rewardType === 'percent_ip'
            ? `${pt.rewardValue}% IP nhóm`
            : `+${formatShortVND(pt.rewardValue)}`;
        const label = `${forceDevDoc} nhóm trực tiếp TB mốc ${formatMillion(pt.minThreshold, 0)} (${rewardDesc})`;
        alerts.push({
          id: `alert_bm_direct_${pt.minThreshold}`,
          memberId: bmResult.bm.id,
          memberName: bmResult.bm.name,
          role: 'BM',
          category: label,
          currentValue: directIP,
          targetValue: pt.minThreshold,
          gap,
          unit: 'vnd',
          potentialRewardText: label,
          message: `Nhóm trực tiếp của BM ${bmResult.bm.name} chỉ thiếu ${formatMillion(gap)} IP để chạm ${label}.`,
          severity: 'medium',
        });
        break;
      }
    }
  }

  // Sắp xếp cảnh báo ưu tiên 'high' trước
  return alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
}

// ============================================================================
// 6. ĐÁNH GIÁ TOÀN HỆ THỐNG, CHỐT KỲ KÝ QUỸ & GIẢ LẬP WHAT-IF
// ============================================================================

export function evaluateSystem(state: SystemState): SystemEvaluation {
  const tvvMap: Record<string, TvvCalculationResult> = {};
  const allTvvResults: TvvCalculationResult[] = [];

  for (const tvv of state.tvvs) {
    const res = calculateTvvIncome(tvv, state.settings, state.memos);
    tvvMap[tvv.id] = res;
    allTvvResults.push(res);
  }

  const pumMap: Record<string, PumCalculationResult> = {};
  const allPumResults: PumCalculationResult[] = [];
  for (const pum of state.pums) {
    const res = calculatePumIncome(pum, tvvMap, allTvvResults, state.settings, state.memos);
    pumMap[pum.id] = res;
    allPumResults.push(res);
  }

  const umMap: Record<string, UmCalculationResult> = {};
  const allUmResults: UmCalculationResult[] = [];
  for (const um of state.ums) {
    const res = calculateUmIncome(um, pumMap, tvvMap, allTvvResults, state.settings, state.memos);
    umMap[um.id] = res;
    allUmResults.push(res);
  }

  // Đồng bộ động Thưởng QLM-TN của các TN tách nhóm có linkedUmId (phục vụ What-If khi kéo thanh trượt sau khi giả lập thăng tiến PUM -> UM)
  let needsUmRefresh = false;
  for (const um of state.ums) {
    if (um.spunOffUms?.some((sp) => sp.linkedUmId && umMap[sp.linkedUmId])) {
      needsUmRefresh = true;
      break;
    }
  }
  if (needsUmRefresh) {
    allUmResults.length = 0;
    for (const um of state.ums) {
      const hasLinked = um.spunOffUms?.some((sp) => sp.linkedUmId && umMap[sp.linkedUmId]);
      if (hasLinked) {
        const syncedUm: ManagerUM = {
          ...um,
          spunOffUms: um.spunOffUms.map((sp) =>
            sp.linkedUmId && umMap[sp.linkedUmId]
              ? { ...sp, newManagerBonus: umMap[sp.linkedUmId].newUmManagerBonus }
              : sp
          ),
        };
        const res = calculateUmIncome(
          syncedUm,
          pumMap,
          tvvMap,
          allTvvResults,
          state.settings,
          state.memos
        );
        umMap[um.id] = res;
      }
      allUmResults.push(umMap[um.id]);
    }
  }

  // Đồng bộ động nếu BM nhóm trực tiếp có TN tách nhóm liên kết động
  const directCfg = state.bm.directGroupConfig;
  const directSpunOffs = directCfg?.spunOffUms || [];
  const effectiveBm: ManagerBM =
    directCfg && directSpunOffs.some((sp) => Boolean(sp.linkedUmId && umMap[sp.linkedUmId]))
      ? {
          ...state.bm,
          directGroupConfig: {
            ...directCfg,
            spunOffUms: directSpunOffs.map((sp) =>
              sp.linkedUmId && umMap[sp.linkedUmId]
                ? { ...sp, newManagerBonus: umMap[sp.linkedUmId].newUmManagerBonus }
                : sp
            ),
          },
        }
      : state.bm;

  const bmResult = calculateBmIncome(
    effectiveBm,
    pumMap,
    umMap,
    tvvMap,
    allTvvResults,
    state.settings,
    state.memos
  );

  const alerts = generateThresholdAlerts(
    allTvvResults,
    allPumResults,
    allUmResults,
    bmResult,
    state.memos
  );

  return { tvvMap, pumMap, umMap, bmResult, alerts };
}

/**
 * Chốt kỳ Ký quỹ: Tự động cập nhật depositPaidPreviously cho từng TVV
 * để kỳ tiếp theo không cấn trừ vượt quá 2.000.000 đ (đủ 2tr sẽ trừ 0 đ).
 */
export function closeDepositPeriod(state: SystemState, targetTvvId?: string): SystemState {
  const evaluation = evaluateSystem(state);
  const updatedTvvs = state.tvvs.map((tvv) => {
    if (targetTvvId && tvv.id !== targetTvvId) return tvv;
    const res = evaluation.tvvMap[tvv.id];
    if (!res) return tvv;
    return {
      ...tvv,
      depositPaidPreviously: res.depositPaidAfterClose,
    };
  });

  return {
    ...state,
    tvvs: updatedTvvs,
    settings: {
      ...state.settings,
      lastClosedPeriod: targetTvvId
        ? state.settings.lastClosedPeriod
        : getPeriodKey(state.settings.evalYear, state.settings.evalMonth),
    },
  };
}

/**
 * Dịch chuyển chuỗi ngày YYYY-MM-DD thuộc kỳ cũ sang kỳ đích (giữ nguyên ngày, kẹp ngày cuối tháng đích).
 */
function shiftDateToTargetPeriod(
  isoDate: string,
  srcYear: number,
  srcMonth: number,
  dstYear: number,
  dstMonth: number
): string {
  const parts = parseISODateParts(isoDate);
  if (!parts || parts.year !== srcYear || parts.month !== srcMonth) return isoDate;
  const lastDay = new Date(Date.UTC(dstYear, dstMonth, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, parts.day), lastDay);
  return `${dstYear}-${String(dstMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function shiftContractsPeriod(
  contracts: Contract[],
  srcYear: number,
  srcMonth: number,
  dstYear: number,
  dstMonth: number
): Contract[] {
  return contracts.map((c) => {
    const shiftedSubmit = shiftDateToTargetPeriod(c.submitDate, srcYear, srcMonth, dstYear, dstMonth);
    if (c.issueDate === undefined) {
      return { ...c, submitDate: shiftedSubmit };
    }
    let shiftedIssue = shiftDateToTargetPeriod(c.issueDate, srcYear, srcMonth, dstYear, dstMonth);
    // Đảm bảo bất biến ngày phát hành không sớm hơn ngày nộp (vd: nộp 31/10, phát hành 02/11 -> dịch sang T11)
    if (c.issueDate >= c.submitDate && shiftedIssue < shiftedSubmit) {
      shiftedIssue = shiftedSubmit;
    }
    return {
      ...c,
      submitDate: shiftedSubmit,
      issueDate: shiftedIssue,
    };
  });
}

/**
 * Nhân bản sâu trạng thái hệ thống sang Kịch bản What-If (tùy chọn chuyển sang tháng dự báo tiếp theo).
 * Khi chuyển sang kỳ khác, tự động dịch chuyển submitDate/issueDate của các HĐ thuộc kỳ cũ sang kỳ đích
 * để không ăn trùng thưởng ngắn hạn theo ngày của tháng cũ (vd: KĐVV T10) và khớp Memo tháng mới.
 */
export function cloneStateForForecast(
  state: SystemState,
  targetYear?: number,
  targetMonth?: number
): SystemState {
  const srcYear = state.settings.evalYear;
  const srcMonth = state.settings.evalMonth;
  const dstYear = targetYear ?? srcYear;
  const dstMonth = targetMonth ?? srcMonth;

  const cloned: SystemState = JSON.parse(JSON.stringify(state));
  cloned.settings.evalYear = dstYear;
  cloned.settings.evalMonth = dstMonth;

  if (dstYear !== srcYear || dstMonth !== srcMonth) {
    cloned.tvvs = cloned.tvvs.map((t) => ({
      ...t,
      contracts: shiftContractsPeriod(t.contracts, srcYear, srcMonth, dstYear, dstMonth),
    }));
    cloned.pums = cloned.pums.map((p) => ({
      ...p,
      personalContracts: shiftContractsPeriod(
        p.personalContracts || [],
        srcYear,
        srcMonth,
        dstYear,
        dstMonth
      ),
    }));
    cloned.ums = cloned.ums.map((u) =>
      u.personalContracts
        ? {
            ...u,
            personalContracts: shiftContractsPeriod(
              u.personalContracts,
              srcYear,
              srcMonth,
              dstYear,
              dstMonth
            ),
          }
        : u
    );
  }

  return cloned;
}

/**
 * Điều chỉnh tổng IP của một TVV trong chế độ What-If bằng thanh trượt:
 * - Tổng IP sau điều chỉnh luôn đúng bằng newIpVnd (không sai lệch do làm tròn).
 * - Bảo toàn tỷ lệ FYP/IP, AFYP/IP và Tổng phí/IP trên TẤT CẢ hợp đồng kể cả HĐ cuối cùng.
 */
export function adjustTvvIpForWhatIf(
  state: SystemState,
  tvvId: string,
  newIpVnd: number
): SystemState {
  const safeTargetIp = Math.max(0, Math.round(newIpVnd));
  const mStr = String(state.settings.evalMonth).padStart(2, '0');

  return {
    ...state,
    tvvs: state.tvvs.map((t) => {
      if (t.id !== tvvId) return t;
      if (safeTargetIp <= 0) {
        return { ...t, contracts: [] };
      }
      if (t.contracts.length === 0) {
        const split = calcDefaultPremiumSplit(safeTargetIp);
        return {
          ...t,
          contracts: [
            {
              id: generateId('sim_c'),
              customerName: 'HĐ Dự báo What-If',
              mainPremium: split.mainPremium,
              riderPremium: split.riderPremium,
              mainRate: split.mainRate,
              riderRate: split.riderRate,
              ip: safeTargetIp,
              fyp: safeTargetIp,
              afyp: safeTargetIp,
              commissionRate: split.avgRate,
              totalPremium: safeTargetIp,
              submitDate: `${state.settings.evalYear}-${mStr}-05`,
              issueDate: `${state.settings.evalYear}-${mStr}-05`,
            },
          ],
        };
      }
      const currentSum = t.contracts.reduce((s, c) => s + Math.max(0, c.ip || 0), 0);
      if (currentSum <= 0) {
        const first = {
          ...t.contracts[0],
          ip: safeTargetIp,
          fyp: safeTargetIp,
          afyp: safeTargetIp,
          totalPremium: safeTargetIp,
        };
        return { ...t, contracts: [first, ...t.contracts.slice(1)] };
      }

      const ratio = safeTargetIp / currentSum;
      let runningIp = 0;
      const scaledContracts = t.contracts.map((c, idx) => {
        const isLast = idx === t.contracts.length - 1;
        const remaining = Math.max(0, safeTargetIp - runningIp);
        const nextIp = isLast
          ? remaining
          : Math.min(remaining, Math.max(0, Math.round(Math.max(0, c.ip || 0) * ratio)));
        runningIp += nextIp;

        const contractScale = c.ip > 0 ? nextIp / c.ip : null;
        const nextFyp =
          contractScale !== null
            ? c.fyp === c.ip
              ? nextIp
              : Math.round(c.fyp * contractScale)
            : nextIp > 0
            ? nextIp
            : Math.round(c.fyp * ratio);
        const nextAfyp =
          contractScale !== null
            ? c.afyp === c.ip
              ? nextIp
              : Math.round(c.afyp * contractScale)
            : nextIp > 0
            ? nextIp
            : Math.round(c.afyp * ratio);
        const nextTotalPremium =
          contractScale !== null
            ? c.totalPremium === c.ip
              ? nextIp
              : Math.round(c.totalPremium * contractScale)
            : nextIp > 0
            ? nextIp
            : Math.round(c.totalPremium * ratio);

        if (hasPremiumSplit(c)) {
          const prevMain = Math.max(0, c.mainPremium ?? 0);
          const prevRider = Math.max(0, c.riderPremium ?? 0);
          const prevSum = prevMain + prevRider;
          const nextMain =
            prevSum > 0
              ? Math.min(nextIp, Math.round((nextIp * prevMain) / prevSum))
              : nextIp;
          const nextRider = Math.max(0, nextIp - nextMain);
          return normalizeContractSplit({
            ...c,
            mainPremium: nextMain,
            riderPremium: nextRider,
            ip: nextIp,
            fyp: nextFyp,
            afyp: nextAfyp,
            totalPremium: nextTotalPremium,
          });
        }

        return {
          ...c,
          ip: nextIp,
          fyp: nextFyp,
          afyp: nextAfyp,
          totalPremium: nextTotalPremium,
        };
      });

      return {
        ...t,
        contracts: scaledContracts,
      };
    }),
  };
}

/**
 * Giả lập thăng tiến 1 PUM lên UM (Tách nhóm gián tiếp mới dưới quyền BM) trong chế độ What-If
 */
export function simulatePromotePumToUm(state: SystemState, pumId: string): SystemState {
  const cloned: SystemState = JSON.parse(JSON.stringify(state));
  const pum = cloned.pums.find((p) => p.id === pumId);
  if (!pum) return cloned;

  const newUmId = generateId('um_sim');
  const effDate = `${cloned.settings.evalYear}-${String(cloned.settings.evalMonth).padStart(2, '0')}-01`;

  // Tạo UM mới kế thừa toàn bộ TVV của PUM
  const newUm: ManagerUM = {
    id: newUmId,
    name: `${pum.name} (Giả lập UM)`,
    agentCode: pum.agentCode,
    startDate: pum.startDate,
    roleEffectiveDate: effDate,
    managerType: pum.managerType,
    pumIds: [],
    directTvvIds: [...pum.tvvIds],
    personalContracts: [...(pum.personalContracts || [])],
    pr15Group: 100,
    tltpQuarterGroup: 100,
    quarterCollectedPremiumGroup: 0,
    quarterPriorGroupFYP: 0,
    quarterPriorGroupFYC: 0,
    quarterPriorActiveTurns: 0,
    quarterPriorDirectNewHDC: 0,
    newlyPromotedInQuarter: true,
    quartersAchievedInYear: 0,
    annualGroupFYP: 0,
    pumTenureAtPromotion: calcTenureMonth(pum.roleEffectiveDate, cloned.settings.evalYear, cloned.settings.evalMonth),
    isHonorMonth: true,
    spunOffUms: [],
  };

  // Gắn lại recruiterId của các TVV do PUM tuyển sang newUmId để giữ tỷ lệ FYC 100% cho tân UM
  cloned.tvvs = cloned.tvvs.map((t) =>
    t.recruiterId === pum.id ? { ...t, recruiterId: newUmId } : t
  );

  // Gỡ PUM khỏi UM cũ (hoặc nhóm trực tiếp của BM) và ghi nhận TN mới tách nhóm (để hưởng PTHT-TN 200%)
  const parentUm = cloned.ums.find((u) => u.pumIds.includes(pum.id));
  const wasInBmDirect = cloned.bm.directPumIds.includes(pum.id);
  cloned.ums = cloned.ums.map((u) => ({
    ...u,
    pumIds: u.pumIds.filter((id) => id !== pum.id),
  }));
  cloned.pums = cloned.pums.filter((p) => p.id !== pum.id);
  cloned.bm.directPumIds = cloned.bm.directPumIds.filter((id) => id !== pum.id);

  cloned.ums.push(newUm);
  cloned.bm.indirectUmIds = Array.from(new Set([...cloned.bm.indirectUmIds, newUmId]));

  // Tính tạm Thưởng QLM của tân UM và gắn liên kết động linkedUmId để tự cập nhật khi kéo thanh trượt What-If
  const tempEval = evaluateSystem(cloned);
  const newUmRes = tempEval.umMap[newUmId];
  const initialNewMgrBonus = newUmRes?.newUmManagerBonus ?? 0;

  if (parentUm) {
    const targetParent = cloned.ums.find((u) => u.id === parentUm.id);
    if (targetParent) {
      targetParent.spunOffUms.push({
        id: generateId('spin'),
        name: newUm.name,
        roleMonth: 1,
        newManagerBonus: initialNewMgrBonus,
        linkedUmId: newUmId,
      });
    }
  } else if (wasInBmDirect) {
    const prevCfg = cloned.bm.directGroupConfig ?? {
      pr15Group: cloned.bm.pr15Division,
      tltpQuarterGroup: cloned.bm.tltpQuarterDivision,
      quarterCollectedPremiumGroup: 0,
      quarterPriorGroupFYP: 0,
      quarterPriorGroupFYC: 0,
      quarterPriorActiveTurns: 0,
      quarterPriorDirectNewHDC: 0,
      newlyPromotedInQuarter: false,
      quartersAchievedInYear: 0,
      annualGroupFYP: 0,
      spunOffUms: [],
    };
    cloned.bm.directGroupConfig = {
      ...prevCfg,
      spunOffUms: [
        ...prevCfg.spunOffUms,
        {
          id: generateId('spin'),
          name: newUm.name,
          roleMonth: 1,
          newManagerBonus: initialNewMgrBonus,
          linkedUmId: newUmId,
        },
      ],
    };
  }

  return cloned;
}
