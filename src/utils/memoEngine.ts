import {
  AgentTVV,
  Contract,
  CV3003Rank,
  DivisionDualConfig,
  ForceDevPerTvvConfig,
  FormulaNote,
  HeritageMemoConfig,
  MemoAwardLine,
  MemoProgram,
  MemoTier,
  PumCalculationResult,
  RecruitmentDriveConfig,
  TvvCalculationResult,
} from '../types/bvnt';
import { diffDaysInclusive, formatDateVN, formatMillion, formatVND, isDateInRange } from './format';

/**
 * Bộ đánh giá Chương trình thưởng thêm ngắn hạn (Memo):
 * - Tổng quát hóa 100% theo cấu hình khai báo JSON (chạy hoàn toàn offline cho Tháng 10, Tháng 11, Tháng 12/2026 và các năm tiếp theo)
 * - Hỗ trợ đầy đủ: per_contract_ip, per_contract_afyp (% × PĐT/HĐ), total_ip, qualified_tvv_count, gift_only
 * - Hỗ trợ 4 cấu trúc công văn phức hợp BVNT: heritageConfig, forceDevPerTvvConfig, divisionDualConfig, recruitmentDriveConfig
 * - Hỗ trợ hạn phát hành HĐ (maxIssueDate), làm tròn ngàn đồng (roundToThousand) và BM trong vai trò QL nhóm trực tiếp (appliesToBmDirectGroup)
 */

const DEFAULT_HERITAGE_CONFIG: HeritageMemoConfig = {
  prevMonthMinIP: 12_000_000,
  contractTiers: [
    { minIP: 18_000_000, baseBonus: 500_000, prevActiveBonus: 500_000, newHireBonus: 500_000 },
    { minIP: 35_000_000, baseBonus: 1_200_000, prevActiveBonus: 1_000_000, newHireBonus: 1_000_000 },
    { minIP: 50_000_000, baseBonus: 3_000_000, prevActiveBonus: 1_500_000, newHireBonus: 1_500_000 },
    { minIP: 81_000_000, baseBonus: 8_000_000, prevActiveBonus: 1_500_000, newHireBonus: 1_500_000 },
  ],
  specialTiers: [
    { id: 'sp_40', minThreshold: 40_000_000, rewardType: 'percent_ip', rewardValue: 4, maxCap: 100_000_000 },
    { id: 'sp_60', minThreshold: 60_000_000, rewardType: 'percent_ip', rewardValue: 6, maxCap: 100_000_000 },
  ],
};

const DEFAULT_FORCE_DEV_PER_TVV_CONFIG: ForceDevPerTvvConfig = {
  newHireTiers: [
    { minIP: 20_000_000, bonus: 2_000_000 },
    { minIP: 12_000_000, bonus: 1_000_000 },
  ],
  anyTvvMinIP: 24_000_000,
  anyTvvBonus: 500_000,
  peakIpTiers: [
    { id: 'pk_100', minThreshold: 100_000_000, rewardType: 'fixed', rewardValue: 3_000_000 },
    { id: 'pk_200', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 5_000_000 },
    { id: 'pk_300', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 9_000_000 },
    { id: 'pk_450', minThreshold: 450_000_000, rewardType: 'percent_ip', rewardValue: 3.5, maxCap: 100_000_000 },
  ],
};

const DEFAULT_DIVISION_DUAL_CONFIG: DivisionDualConfig = {
  tvvMinIP: 12_000_000,
  onlyNewHiredInMonth: true,
  includePumPersonal: true,
  forceTiers: [
    { minCount: 4, bonus: 2_000_000 },
    { minCount: 8, bonus: 5_000_000 },
    { minCount: 10, bonus: 8_000_000 },
  ],
  peakIpTiers: [
    { id: 'bm_200', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 4_000_000 },
    { id: 'bm_300', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 8_000_000 },
    { id: 'bm_420', minThreshold: 420_000_000, rewardType: 'fixed', rewardValue: 12_000_000 },
    { id: 'bm_600', minThreshold: 600_000_000, rewardType: 'percent_ip', rewardValue: 3, maxCap: 100_000_000 },
  ],
};

const DEFAULT_RECRUITMENT_DRIVE_CONFIG: RecruitmentDriveConfig = {
  minIP: 15_000_000,
  requireAS1: true,
  codeBonusTvv: 500_000,
  codeBonusRecruiter: 500_000,
  sameMonthBonusTvv: 1_000_000,
  sameMonthBonusRecruiter: 500_000,
  cumulativeBonusTvv: 500_000,
  cumulativeBonusRecruiter: 0,
};

const DEFAULT_KDVV_TIERS: MemoTier[] = [
  { id: 'kdvv_1', minThreshold: 13_000_000, rewardType: 'fixed', rewardValue: 700_000 },
  { id: 'kdvv_2', minThreshold: 20_000_000, rewardType: 'fixed', rewardValue: 1_000_000 },
  { id: 'kdvv_3', minThreshold: 30_000_000, rewardType: 'fixed', rewardValue: 1_500_000 },
  { id: 'kdvv_4', minThreshold: 40_000_000, rewardType: 'fixed', rewardValue: 2_500_000 },
  { id: 'kdvv_5', minThreshold: 50_000_000, rewardType: 'percent_ip', rewardValue: 6, maxCap: 100_000_000 },
  { id: 'kdvv_6', minThreshold: 70_000_000, rewardType: 'percent_ip', rewardValue: 7, maxCap: 100_000_000 },
];

/**
 * Làm tròn tiền thưởng (làm tròn đến đơn vị ngàn đồng nếu công văn quy định).
 */
export function applyMemoRounding(amount: number, roundToThousand?: boolean): number {
  const safe = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  if (!roundToThousand) return safe;
  return Math.round(safe / 1000) * 1000;
}

function pickHighestTier(tiers: MemoTier[], value: number): MemoTier | null {
  const sorted = [...tiers].sort((a, b) => b.minThreshold - a.minThreshold);
  for (const tier of sorted) {
    if (value >= tier.minThreshold) {
      return tier;
    }
  }
  return null;
}

function evalTierReward(tier: MemoTier, baseIP: number, programCap?: number): { cash: number; gift?: string } {
  const cap = tier.maxCap ?? programCap;
  if (tier.rewardType === 'gift') {
    return { cash: 0, gift: tier.giftLabel || 'Quà hiện vật thi đua' };
  }
  let raw =
    tier.rewardType === 'percent_ip'
      ? Math.round((baseIP * tier.rewardValue) / 100)
      : Math.round(tier.rewardValue);
  if (cap !== undefined && cap > 0) {
    raw = Math.min(raw, cap);
  }
  return { cash: Math.max(0, raw), gift: tier.giftLabel };
}

function hasActiveContractFilter(memo: MemoProgram): boolean {
  return Boolean(
    memo.filterByContractDate ||
      memo.maxIssueDate ||
      (memo.minContractIP && memo.minContractIP > 0) ||
      (memo.minContractAFYP && memo.minContractAFYP > 0)
  );
}

/**
 * Lọc danh sách hợp đồng theo điều kiện ngày nộp, hạn ngày phát hành (maxIssueDate),
 * IP (PĐT) tối thiểu và AFYP tối thiểu của Memo.
 */
export function filterContractsByMemo(contracts: Contract[], memo: MemoProgram): Contract[] {
  const maxIssue = memo.maxIssueDate ? memo.maxIssueDate.slice(0, 10) : '';
  return contracts.filter((c) => {
    if (memo.filterByContractDate && !isDateInRange(c.submitDate, memo.startDate, memo.endDate)) {
      return false;
    }
    if (maxIssue) {
      const effectiveIssue = (c.issueDate || c.submitDate || '').slice(0, 10);
      if (!effectiveIssue || effectiveIssue > maxIssue) {
        return false;
      }
    }
    if (memo.minContractIP && c.ip < memo.minContractIP) return false;
    if (memo.minContractAFYP && c.afyp < memo.minContractAFYP) return false;
    return true;
  });
}

function buildMemoFormulaNote(
  title: string,
  cvRef: string,
  formula: string,
  detail: string
): FormulaNote {
  return {
    title,
    cvRef: cvRef || 'Memo BVNT',
    formula,
    detail,
  };
}

function buildFilterConditionSummary(memo: MemoProgram): string {
  const parts: string[] = [];
  if (memo.filterByContractDate) {
    parts.push(`HĐ nộp ${formatDateVN(memo.startDate)}–${formatDateVN(memo.endDate)}`);
  }
  if (memo.maxIssueDate) {
    parts.push(`PH <= ${formatDateVN(memo.maxIssueDate)}`);
  }
  if (memo.minContractIP && memo.minContractIP > 0) {
    parts.push(`PĐT/HĐ >= ${formatMillion(memo.minContractIP, 0)}`);
  }
  if (memo.minContractAFYP && memo.minContractAFYP > 0) {
    parts.push(`AFYP/HĐ >= ${formatMillion(memo.minContractAFYP, 0)}`);
  }
  if (memo.maxCap && memo.maxCap > 0) {
    parts.push(`trần ${formatMillion(memo.maxCap, 0)}`);
  }
  if (memo.roundToThousand) {
    parts.push('làm tròn 1.000đ');
  }
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

/**
 * Đánh giá Memo dạng từng hợp đồng:
 * - `per_contract_ip`: xét bậc theo `c.ip >= tier.minThreshold`, tính `% × c.ip` hoặc tiền cố định.
 * - `per_contract_afyp`: xét bậc theo `c.afyp >= tier.minThreshold`, tính `% × c.ip (PĐT/HĐ)` hoặc tiền cố định.
 */
function evaluatePerContractRule(
  memo: MemoProgram,
  contracts: Contract[],
  scopeLabel?: string
): MemoAwardLine | null {
  const isAfypMode = memo.conditionType === 'per_contract_afyp';
  let cash = 0;
  const gifts: string[] = [];
  let matched = 0;
  const perContractParts: string[] = [];

  for (const c of contracts) {
    const metric = isAfypMode ? c.afyp : c.ip;
    const tier = pickHighestTier(memo.tiers, metric);
    if (tier) {
      matched += 1;
      const r = evalTierReward(tier, c.ip, memo.maxCap);
      cash += r.cash;
      if (r.gift) gifts.push(r.gift);
      const rewardDesc =
        tier.rewardType === 'percent_ip'
          ? `${tier.rewardValue}% × PĐT ${formatMillion(c.ip)} = ${formatVND(r.cash)}`
          : `${formatVND(r.cash)}`;
      perContractParts.push(
        isAfypMode
          ? `HĐ ${c.policyNumber || c.id} (AFYP ${formatMillion(c.afyp)}): ${rewardDesc}`
          : `HĐ ${c.policyNumber || c.id} (PĐT ${formatMillion(c.ip)}): ${rewardDesc}`
      );
    }
  }

  if (memo.maxCap && memo.maxCap > 0) {
    cash = Math.min(cash, memo.maxCap);
  }
  cash = applyMemoRounding(cash, memo.roundToThousand);

  if (cash <= 0 && gifts.length === 0) return null;

  const modeNote = isAfypMode ? 'AFYP/HĐ (% × PĐT/HĐ)' : 'PĐT/HĐ';
  const scopePart = scopeLabel ? ` ${scopeLabel}` : '';
  const detail = `${matched} HĐ${scopePart} đạt chuẩn theo ${modeNote} (${memo.docNumber}) → ${formatVND(cash)}`;
  const formula = isAfypMode
    ? `Xét bậc theo AFYP/HĐ → tính % × PĐT (IP)/HĐ hoặc tiền cố định, cộng các HĐ đạt ĐK${buildFilterConditionSummary(memo)}`
    : `Xét bậc theo PĐT (IP)/HĐ → cộng thưởng các HĐ đạt ĐK${buildFilterConditionSummary(memo)}`;
  const tooltipDetail =
    perContractParts.length > 0
      ? `${perContractParts.join(' | ')} → Tổng: ${formatVND(cash)}`
      : detail;

  return {
    memoId: memo.id,
    memoName: memo.name,
    docNumber: memo.docNumber,
    cashAmount: cash,
    gifts,
    detail,
    formulaNote: buildMemoFormulaNote(memo.name, memo.docNumber, formula, tooltipDetail),
  };
}

/**
 * Đánh giá công văn cấu trúc Giải HĐ Di sản + Thưởng Đặc biệt (TVV — CV 3177, CV 2856 & công văn T12/2027+).
 */
function evaluateHeritageMemo(
  memo: MemoProgram,
  tvv: AgentTVV,
  isNewHiredInEvalMonth: boolean,
  totalIP: number
): MemoAwardLine | null {
  const config = memo.heritageConfig ?? DEFAULT_HERITAGE_CONFIG;
  const shouldRound = memo.roundToThousand ?? memo.builtInKey === 'cv_3177';
  const cap = memo.maxCap && memo.maxCap > 0 ? memo.maxCap : 100_000_000;

  // TVV vào làm ngay tháng xét không được cộng trùng phần duy trì tháng liền trước
  const joinedThisMonth = isNewHiredInEvalMonth;
  const hasPrevQual = !joinedThisMonth && tvv.prevMonthIP >= config.prevMonthMinIP;

  const useFilter = hasActiveContractFilter(memo);
  const eligibleContracts = useFilter ? filterContractsByMemo(tvv.contracts, memo) : tvv.contracts;
  const effectiveIP = useFilter
    ? eligibleContracts.reduce((s, c) => s + c.ip, 0)
    : totalIP;

  const sortedContractTiers = [...config.contractTiers].sort((a, b) => b.minIP - a.minIP);
  let heritageRaw = 0;
  let heritageCount = 0;

  for (const c of eligibleContracts) {
    for (const tier of sortedContractTiers) {
      if (c.ip >= tier.minIP) {
        heritageCount += 1;
        heritageRaw +=
          tier.baseBonus +
          (hasPrevQual ? tier.prevActiveBonus : 0) +
          (joinedThisMonth ? tier.newHireBonus : 0);
        break;
      }
    }
  }
  const heritageTotal = applyMemoRounding(heritageRaw, shouldRound);

  // Thưởng Đặc biệt theo tổng IP các HĐ đủ điều kiện (không cộng dồn, trần maxCap)
  let specialBonus = 0;
  let specialNote = '';
  const specialTier = pickHighestTier(config.specialTiers, effectiveIP);
  if (specialTier) {
    const r = evalTierReward(specialTier, effectiveIP, cap);
    specialBonus = applyMemoRounding(r.cash, shouldRound);
    if (specialBonus > 0) {
      specialNote =
        specialTier.rewardType === 'percent_ip'
          ? `Thưởng Đặc biệt ${specialTier.rewardValue}% × ${formatMillion(effectiveIP)} = ${formatVND(
              specialBonus
            )}`
          : `Thưởng Đặc biệt mốc >= ${formatMillion(specialTier.minThreshold)}: ${formatVND(
              specialBonus
            )}`;
    }
  }

  const totalCash = applyMemoRounding(heritageTotal + specialBonus, shouldRound);
  if (totalCash <= 0) return null;

  const parts: string[] = [];
  if (heritageTotal > 0) {
    parts.push(`Giải HĐ Di sản (${heritageCount} HĐ): ${formatVND(heritageTotal)}`);
  }
  if (specialBonus > 0) {
    parts.push(specialNote);
  }
  if (shouldRound) {
    parts.push('làm tròn 1.000đ');
  }

  const detail = parts.join(' + ');
  const formula = `Giải HĐ Di sản (theo PĐT từng HĐ + thưởng Duy trì tháng trước >= ${formatMillion(
    config.prevMonthMinIP,
    0
  )} hoặc Năng động TVVm mới, không cộng trùng) + Thưởng Đặc biệt theo tổng IP đủ ĐK (không cộng dồn, trần ${formatMillion(
    cap,
    0
  )}${shouldRound ? ', làm tròn 1.000đ' : ''})`;

  return {
    memoId: memo.id,
    memoName: memo.name,
    docNumber: memo.docNumber,
    cashAmount: totalCash,
    gifts: [],
    detail,
    formulaNote: buildMemoFormulaNote(
      memo.name,
      memo.docNumber,
      formula,
      `${detail} (Tổng IP đủ ĐK: ${formatMillion(effectiveIP)}, Duy trì T-1: ${
        hasPrevQual ? 'Có' : 'Không'
      }, TVVm vào làm tháng xét: ${joinedThisMonth ? 'Có' : 'Không'}) → ${formatVND(totalCash)}`
    ),
  };
}

/**
 * Đánh giá công văn cấu trúc PTLL theo từng TVV + Quản lý đỉnh cao nhóm
 * (TN/UM và TB vai trò quản lý nhóm trực tiếp — CV 3176, CV 2857 & công văn T12/2027+).
 * Không tính HĐ cá nhân của TN/TB; mỗi TVV trong nhóm nhận mức thưởng PTLL cao nhất.
 */
function evaluateForceDevPerTvvMemo(
  memo: MemoProgram,
  groupTvvs: TvvCalculationResult[],
  fallbackGroupTotalIP: number,
  scopeLabel: string,
  extraGroupPumContracts: Contract[] = []
): MemoAwardLine | null {
  const config = memo.forceDevPerTvvConfig ?? DEFAULT_FORCE_DEV_PER_TVV_CONFIG;
  const shouldRound = memo.roundToThousand ?? memo.builtInKey === 'cv_3176';
  const cap = memo.maxCap && memo.maxCap > 0 ? memo.maxCap : 100_000_000;
  const useFilter = hasActiveContractFilter(memo);

  const sortedNewHireTiers = [...config.newHireTiers].sort((a, b) => b.minIP - a.minIP);

  let forceRaw = 0;
  const forceNotes: string[] = [];
  let filteredTvvIpSum = 0;

  for (const r of groupTvvs) {
    const tvvIP = useFilter
      ? filterContractsByMemo(r.tvv.contracts, memo).reduce((s, c) => s + c.ip, 0)
      : r.totalIP;
    filteredTvvIpSum += tvvIP;

    let newHireBest = 0;
    if (r.isNewHiredInEvalMonth) {
      for (const tier of sortedNewHireTiers) {
        if (tvvIP >= tier.minIP) {
          newHireBest = tier.bonus;
          break;
        }
      }
    }

    let anyBest = 0;
    if (
      config.anyTvvMinIP !== undefined &&
      config.anyTvvMinIP > 0 &&
      config.anyTvvBonus !== undefined &&
      config.anyTvvBonus > 0 &&
      tvvIP >= config.anyTvvMinIP
    ) {
      anyBest = config.anyTvvBonus;
    }

    const perTvv = Math.max(newHireBest, anyBest);
    if (perTvv > 0) {
      forceRaw += perTvv;
      forceNotes.push(`${r.tvv.name} (+${formatMillion(perTvv, 1)})`);
    }
  }
  const forceBonus = applyMemoRounding(forceRaw, shouldRound);

  // Giải Quản lý đỉnh cao theo tổng IP nhóm đủ điều kiện (không tính HĐ cá nhân của TN/TB)
  const filteredPumIpSum = useFilter
    ? filterContractsByMemo(extraGroupPumContracts, memo).reduce((s, c) => s + c.ip, 0)
    : extraGroupPumContracts.reduce((s, c) => s + c.ip, 0);
  const qualGroupIP = useFilter ? filteredTvvIpSum + filteredPumIpSum : fallbackGroupTotalIP;

  let peakBonus = 0;
  let peakNote = '';
  const peakTier = pickHighestTier(config.peakIpTiers, qualGroupIP);
  if (peakTier) {
    const r = evalTierReward(peakTier, qualGroupIP, cap);
    peakBonus = applyMemoRounding(r.cash, shouldRound);
    if (peakBonus > 0) {
      peakNote =
        peakTier.rewardType === 'percent_ip'
          ? `Quản lý đỉnh cao ${peakTier.rewardValue}% × ${formatMillion(qualGroupIP)} = ${formatVND(
              peakBonus
            )}`
          : `Quản lý đỉnh cao mốc >= ${formatMillion(peakTier.minThreshold)}: ${formatVND(
              peakBonus
            )}`;
    }
  }

  const totalCash = applyMemoRounding(forceBonus + peakBonus, shouldRound);
  if (totalCash <= 0) return null;

  const parts: string[] = [];
  if (forceBonus > 0) {
    parts.push(`PT lực lượng ${scopeLabel} (${forceNotes.length} TVV): ${formatVND(forceBonus)}`);
  }
  if (peakBonus > 0) {
    parts.push(peakNote);
  }
  if (shouldRound) {
    parts.push('làm tròn 1.000đ');
  }

  const memoTitle =
    scopeLabel.includes('trực tiếp TB') && !memo.name.includes('nhóm trực tiếp')
      ? `${memo.name} (Nhóm trực tiếp TB)`
      : memo.name;
  const detail = parts.join(' + ');
  const formula = `Giải PTLL (từng TVV trong nhóm, lấy mức cao nhất/TVV, không tính HĐ cá nhân TN/TB) + Giải QL Đỉnh cao theo tổng IP nhóm đủ ĐK (trần ${formatMillion(
    cap,
    0
  )}${shouldRound ? ', làm tròn 1.000đ' : ''})`;
  const tooltipDetail = `${detail}${
    forceNotes.length > 0 ? ` | Chi tiết PTLL: ${forceNotes.join(', ')}` : ''
  } | IP nhóm đủ ĐK: ${formatMillion(qualGroupIP)} → ${formatVND(totalCash)}`;

  return {
    memoId: memo.id,
    memoName: memoTitle,
    docNumber: memo.docNumber,
    cashAmount: totalCash,
    gifts: [],
    detail,
    formulaNote: buildMemoFormulaNote(memoTitle, memo.docNumber, formula, tooltipDetail),
  };
}

/**
 * Đánh giá công văn cấu trúc PTLL số lượng TVTC/TTN toàn Ban + Quản lý đỉnh cao IP Ban
 * (TB/BM — CV 3175, CV 2858 & công văn T12/2027+).
 */
function evaluateDivisionDualMemo(
  memo: MemoProgram,
  allDivisionTvvs: TvvCalculationResult[],
  divisionPums: PumCalculationResult[],
  fallbackDivisionTotalIP: number
): MemoAwardLine | null {
  const config = memo.divisionDualConfig ?? DEFAULT_DIVISION_DUAL_CONFIG;
  const shouldRound = memo.roundToThousand ?? memo.builtInKey === 'cv_3175';
  const cap = memo.maxCap && memo.maxCap > 0 ? memo.maxCap : 100_000_000;
  const useFilter = hasActiveContractFilter(memo);

  let qualTvvCount = 0;
  let filteredTvvIpSum = 0;
  for (const r of allDivisionTvvs) {
    const ip = useFilter
      ? filterContractsByMemo(r.tvv.contracts, memo).reduce((s, c) => s + c.ip, 0)
      : r.totalIP;
    filteredTvvIpSum += ip;
    if ((!config.onlyNewHiredInMonth || r.isNewHiredInEvalMonth) && ip >= config.tvvMinIP) {
      qualTvvCount += 1;
    }
  }

  let qualPumCount = 0;
  let filteredPumIpSum = 0;
  for (const p of divisionPums) {
    const ip = useFilter
      ? filterContractsByMemo(p.pum.personalContracts || [], memo).reduce((s, c) => s + c.ip, 0)
      : p.personalIP;
    filteredPumIpSum += ip;
    if (
      config.includePumPersonal &&
      (!config.onlyNewHiredInMonth || p.tenureMonth === 1) &&
      ip >= config.tvvMinIP
    ) {
      qualPumCount += 1;
    }
  }

  const totalForceCount = qualTvvCount + qualPumCount;
  const sortedForceTiers = [...config.forceTiers].sort((a, b) => b.minCount - a.minCount);
  let forceRaw = 0;
  for (const tier of sortedForceTiers) {
    if (totalForceCount >= tier.minCount) {
      forceRaw = tier.bonus;
      break;
    }
  }
  const forceBonus = applyMemoRounding(forceRaw, shouldRound);

  const qualDivisionIP = useFilter
    ? filteredTvvIpSum + (config.includePumPersonal ? filteredPumIpSum : 0)
    : fallbackDivisionTotalIP;

  let peakBonus = 0;
  let peakNote = '';
  const peakTier = pickHighestTier(config.peakIpTiers, qualDivisionIP);
  if (peakTier) {
    const r = evalTierReward(peakTier, qualDivisionIP, cap);
    peakBonus = applyMemoRounding(r.cash, shouldRound);
    if (peakBonus > 0) {
      peakNote =
        peakTier.rewardType === 'percent_ip'
          ? `Quản lý đỉnh cao ${peakTier.rewardValue}% × ${formatMillion(qualDivisionIP)} = ${formatVND(
              peakBonus
            )}`
          : `Quản lý đỉnh cao mốc >= ${formatMillion(peakTier.minThreshold)}: ${formatVND(
              peakBonus
            )}`;
    }
  }

  const totalCash = applyMemoRounding(forceBonus + peakBonus, shouldRound);
  if (totalCash <= 0) return null;

  const parts: string[] = [];
  if (forceBonus > 0) {
    parts.push(
      `PT lực lượng (${totalForceCount} ${
        config.onlyNewHiredInMonth ? 'TVTC/TTN vào làm trong tháng' : 'TVTC/TTN'
      } >= ${formatMillion(config.tvvMinIP, 0)}): ${formatVND(forceBonus)}`
    );
  }
  if (peakBonus > 0) {
    parts.push(peakNote);
  }
  if (shouldRound) {
    parts.push('làm tròn 1.000đ');
  }

  const detail = parts.join(' + ');
  const formula = `Giải PTLL (số ${
    config.onlyNewHiredInMonth ? 'TVTC/TTN vào làm trong tháng' : 'TVTC/TTN'
  } đạt IP >= ${formatMillion(config.tvvMinIP, 0)} toàn Ban) + Giải QL Đỉnh cao theo tổng IP Ban đủ ĐK (trần ${formatMillion(
    cap,
    0
  )}${shouldRound ? ', làm tròn 1.000đ' : ''})`;

  return {
    memoId: memo.id,
    memoName: memo.name,
    docNumber: memo.docNumber,
    cashAmount: totalCash,
    gifts: [],
    detail,
    formulaNote: buildMemoFormulaNote(
      memo.name,
      memo.docNumber,
      formula,
      `${detail} | IP Ban đủ ĐK: ${formatMillion(qualDivisionIP)} → ${formatVND(totalCash)}`
    ),
  };
}

/**
 * Đánh giá công văn Tuyển dụng & Thúc đẩy TVVm cho phần TVVm (CV 2784 & các công văn tương tự).
 */
function evaluateRecruitmentDriveForTVV(
  memo: MemoProgram,
  tvv: AgentTVV,
  tenureMonth: number,
  totalIP: number
): MemoAwardLine | null {
  const config = memo.recruitmentDriveConfig ?? DEFAULT_RECRUITMENT_DRIVE_CONFIG;
  const codedInProgram = isDateInRange(tvv.startDate, memo.startDate, memo.endDate);
  if (!codedInProgram) return null;
  if (config.requireAS1 && !tvv.completedAS1) return null;

  const useFilter = hasActiveContractFilter(memo);
  const qualMonthIP = useFilter
    ? filterContractsByMemo(tvv.contracts, memo).reduce((s, c) => s + c.ip, 0)
    : totalIP;

  const recruitFormulaTvv = `TVVm cấp mã trong kỳ đạt IP >= ${formatMillion(config.minIP, 0)}${
    config.requireAS1 ? ' + hoàn thành AS1.i.1' : ''
  }: Cấp mã (${formatVND(config.codeBonusTvv)}) + Đạt ngay T1 (${formatVND(
    config.sameMonthBonusTvv
  )}) hoặc Lũy kế 2T (${formatVND(config.cumulativeBonusTvv)})`;

  if (tenureMonth === 1 && qualMonthIP >= config.minIP) {
    const cash = applyMemoRounding(
      config.codeBonusTvv + config.sameMonthBonusTvv,
      memo.roundToThousand
    );
    if (cash <= 0) return null;
    const detail = `TVVm cấp mã đạt IP >= ${formatMillion(config.minIP, 0)}${
      config.requireAS1 ? ' + xong đào tạo' : ''
    } ngay tháng cấp mã: ${formatVND(config.codeBonusTvv)} (cấp mã) + ${formatVND(
      config.sameMonthBonusTvv
    )} (đạt ngay T1) = ${formatVND(cash)}`;
    return {
      memoId: memo.id,
      memoName: memo.name,
      docNumber: memo.docNumber,
      cashAmount: cash,
      gifts: [],
      detail,
      formulaNote: buildMemoFormulaNote(memo.name, memo.docNumber, recruitFormulaTvv, detail),
    };
  }

  if (
    tenureMonth === 2 &&
    tvv.prevMonthIP < config.minIP &&
    tvv.prevMonthIP + qualMonthIP >= config.minIP
  ) {
    const cash = applyMemoRounding(
      config.codeBonusTvv + config.cumulativeBonusTvv,
      memo.roundToThousand
    );
    if (cash <= 0) return null;
    const detail = `TVVm đạt lũy kế 2 tháng (${formatMillion(
      tvv.prevMonthIP + qualMonthIP
    )} >= ${formatMillion(config.minIP, 0)})${
      config.requireAS1 ? ' + xong đào tạo' : ''
    }: ${formatVND(config.codeBonusTvv)} (cấp mã) + ${formatVND(
      config.cumulativeBonusTvv
    )} (lũy kế 2T) = ${formatVND(cash)}`;
    return {
      memoId: memo.id,
      memoName: memo.name,
      docNumber: memo.docNumber,
      cashAmount: cash,
      gifts: [],
      detail,
      formulaNote: buildMemoFormulaNote(memo.name, memo.docNumber, recruitFormulaTvv, detail),
    };
  }

  return null;
}

/**
 * Đánh giá công văn Tuyển dụng & Thúc đẩy TVVm cho phần Người tuyển dụng (NTD).
 */
function evaluateRecruitmentDriveForRecruiter(
  memo: MemoProgram,
  recruited: TvvCalculationResult[]
): MemoAwardLine | null {
  const config = memo.recruitmentDriveConfig ?? DEFAULT_RECRUITMENT_DRIVE_CONFIG;
  const useFilter = hasActiveContractFilter(memo);

  let totalNtdCash = 0;
  const details: string[] = [];

  for (const r of recruited) {
    const codedInProgram = isDateInRange(r.tvv.startDate, memo.startDate, memo.endDate);
    if (!codedInProgram) continue;
    if (config.requireAS1 && !r.tvv.completedAS1) continue;

    const qualMonthIP = useFilter
      ? filterContractsByMemo(r.tvv.contracts, memo).reduce((s, c) => s + c.ip, 0)
      : r.totalIP;

    if (r.tenureMonth === 1 && qualMonthIP >= config.minIP) {
      const add = config.codeBonusRecruiter + config.sameMonthBonusRecruiter;
      if (add > 0) {
        totalNtdCash += add;
        details.push(`${r.tvv.name} (đạt T1 >=${formatMillion(config.minIP, 0)}: +${formatMillion(add, 1)})`);
      }
    } else if (
      r.tenureMonth === 2 &&
      r.tvv.prevMonthIP < config.minIP &&
      r.tvv.prevMonthIP + qualMonthIP >= config.minIP
    ) {
      const add = config.codeBonusRecruiter + config.cumulativeBonusRecruiter;
      if (add > 0) {
        totalNtdCash += add;
        details.push(`${r.tvv.name} (đạt lũy kế 2T: +${formatMillion(add, 1)})`);
      }
    }
  }

  const finalCash = applyMemoRounding(totalNtdCash, memo.roundToThousand);
  if (finalCash <= 0) return null;

  const ntdTitle = `${memo.name} (Thưởng NTD)`;
  const ntdDetail = `NTD nhận thưởng từ ${details.length} TVVm: ${details.join(', ')} → ${formatVND(
    finalCash
  )}`;
  const ntdFormula = `NTD trực tiếp tuyển TVVm đạt IP >= ${formatMillion(config.minIP, 0)}${
    config.requireAS1 ? ' + AS1.i.1' : ''
  }: Cấp mã (${formatVND(config.codeBonusRecruiter)}) + TVVm đạt ngay T1 (${formatVND(
    config.sameMonthBonusRecruiter
  )}) hoặc Lũy kế 2T (${formatVND(config.cumulativeBonusRecruiter)})`;

  return {
    memoId: memo.id,
    memoName: ntdTitle,
    docNumber: memo.docNumber,
    cashAmount: finalCash,
    gifts: [],
    detail: ntdDetail,
    formulaNote: buildMemoFormulaNote(ntdTitle, memo.docNumber, ntdFormula, ntdDetail),
  };
}

/**
 * Bộ máy quy tắc Memo tùy chỉnh / nhân bản chạy 100% Offline cho Cấp Quản lý (PUM / UM / BM).
 * Áp dụng đầy đủ bộ lọc ngày nộp HĐ, hạn ngày phát hành (maxIssueDate), IP/AFYP tối thiểu/HĐ,
 * TVVm cấp mã trong tháng và hỗ trợ đủ 5 loại điều kiện (total_ip, per_contract_ip, per_contract_afyp, qualified_tvv_count, gift_only).
 */
function evaluateCustomManagerMemo(
  memo: MemoProgram,
  scopeTvvs: TvvCalculationResult[],
  fallbackScopeTotalIP: number,
  scopeLabel: string,
  extraContracts: Contract[] = []
): MemoAwardLine | null {
  const useFilter = hasActiveContractFilter(memo);
  const eligibleTvvs = memo.onlyNewHiredInEvalMonth
    ? scopeTvvs.filter((t) => t.isNewHiredInEvalMonth)
    : scopeTvvs;

  const tvvFilteredContracts = eligibleTvvs.flatMap((t) =>
    filterContractsByMemo(t.tvv.contracts, memo)
  );
  const extraFilteredContracts =
    memo.onlyNewHiredInEvalMonth || memo.excludePersonalContracts
      ? []
      : filterContractsByMemo(extraContracts, memo);
  const allQualContracts = [...tvvFilteredContracts, ...extraFilteredContracts];

  const qualScopeIP =
    useFilter || memo.onlyNewHiredInEvalMonth || memo.excludePersonalContracts
      ? allQualContracts.reduce((s, c) => s + c.ip, 0)
      : fallbackScopeTotalIP;

  if (memo.conditionType === 'per_contract_ip' || memo.conditionType === 'per_contract_afyp') {
    return evaluatePerContractRule(memo, allQualContracts, scopeLabel);
  }

  if (memo.conditionType === 'qualified_tvv_count') {
    const minContracts = Math.max(1, Math.floor(memo.minContractsPerTvv ?? 1));
    const minIP =
      memo.tvvMinIPForCount !== undefined
        ? Math.max(0, memo.tvvMinIPForCount)
        : memo.minContractsPerTvv && memo.minContractsPerTvv > 1
        ? 0
        : 12_000_000;
    const qualCount = eligibleTvvs.filter((t) => {
      const contracts = filterContractsByMemo(t.tvv.contracts, memo);
      if (contracts.length < minContracts) return false;
      const qualIP = contracts.reduce((s, c) => s + c.ip, 0);
      return qualIP >= minIP;
    }).length;
    const tier = pickHighestTier(memo.tiers, qualCount);
    if (tier) {
      const r = evalTierReward(tier, qualScopeIP, memo.maxCap);
      const cash = applyMemoRounding(r.cash, memo.roundToThousand);
      if (cash > 0 || r.gift) {
        const condParts: string[] = [];
        if (minContracts > 1) condParts.push(`>= ${minContracts} HĐ chuẩn`);
        if (minIP > 0) condParts.push(`IP >= ${formatMillion(minIP)}`);
        const condText = condParts.length > 0 ? condParts.join(' & ') : 'đạt chuẩn';
        const detail = `${qualCount} TVV ${scopeLabel} đạt ${condText}${
          useFilter ? ' (đã lọc ĐK HĐ)' : ''
        }`;
        const formula = `Đếm số TVV ${scopeLabel} đạt ${condText}${buildFilterConditionSummary(memo)} → xét bậc thưởng tương ứng`;
        return {
          memoId: memo.id,
          memoName: memo.name,
          docNumber: memo.docNumber,
          cashAmount: cash,
          gifts: r.gift ? [r.gift] : [],
          detail,
          formulaNote: buildMemoFormulaNote(
            memo.name,
            memo.docNumber,
            formula,
            `${detail} → ${cash > 0 ? formatVND(cash) : r.gift || ''}`
          ),
        };
      }
    }
    return null;
  }

  if (memo.conditionType === 'total_ip' || memo.conditionType === 'gift_only') {
    const tier = pickHighestTier(memo.tiers, qualScopeIP);
    if (tier) {
      const r = evalTierReward(tier, qualScopeIP, memo.maxCap);
      const cash = applyMemoRounding(r.cash, memo.roundToThousand);
      if (cash > 0 || r.gift) {
        const detail = `IP đủ ĐK ${scopeLabel} ${formatMillion(qualScopeIP)} >= ${formatMillion(
          tier.minThreshold
        )}`;
        const tierFormula =
          tier.rewardType === 'percent_ip'
            ? `${tier.rewardValue}% × Tổng IP đủ ĐK ${scopeLabel}`
            : tier.rewardType === 'gift'
            ? `Quà tặng ${r.gift || ''}`
            : `Thưởng cố định theo mốc Tổng IP ${scopeLabel}`;
        return {
          memoId: memo.id,
          memoName: memo.name,
          docNumber: memo.docNumber,
          cashAmount: cash,
          gifts: r.gift ? [r.gift] : [],
          detail,
          formulaNote: buildMemoFormulaNote(
            memo.name,
            memo.docNumber,
            `${tierFormula}${buildFilterConditionSummary(memo)}`,
            `${detail} → ${cash > 0 ? formatVND(cash) : r.gift || ''}`
          ),
        };
      }
    }
  }

  return null;
}

/**
 * Kiểm tra TVVm có đạt vé Thái Lan theo CV 2777 hay không (dùng chung cho TVV & NTD).
 */
export function evaluateCv2777ThailandTickets(
  tvv: AgentTVV,
  totalIP: number,
  tenureMonth?: number,
  evalYear?: number,
  evalMonth?: number
): {
  giftBagHelmet: boolean;
  ticketCount: number;
  qualContracts90d: number;
  totalIP90d: number;
} {
  if (tenureMonth !== undefined && tenureMonth < 1) {
    return { giftBagHelmet: false, ticketCount: 0, qualContracts90d: 0, totalIP90d: 0 };
  }

  const start = tvv.startDate || '';
  const giftBagHelmet =
    start >= '2026-07-01' && start <= '2026-12-31' && totalIP >= 12_000_000;

  let ticketCount = 0;
  const currentQualContracts = tvv.contracts.filter(
    (c) => c.afyp >= 15_000_000 && c.ip >= 7_000_000
  ).length;
  const qualContracts90d = (tvv.prior90DaysQualContracts ?? 0) + currentQualContracts;
  const totalIP90d = (tvv.prior90DaysIP ?? 0) + totalIP;

  let within90Days = true;
  if (evalYear !== undefined && evalMonth !== undefined && start) {
    const evalMonthStart = `${evalYear}-${String(evalMonth).padStart(2, '0')}-01`;
    if (evalMonthStart >= start) {
      within90Days = diffDaysInclusive(start, evalMonthStart) <= 90;
    }
  }

  if (within90Days && start >= '2026-10-01' && start <= '2026-12-31') {
    if (qualContracts90d >= 6 && totalIP90d >= 200_000_000) {
      ticketCount = 2;
    } else if (qualContracts90d >= 6 && totalIP90d >= 120_000_000) {
      ticketCount = 1;
    }
  }

  return { giftBagHelmet, ticketCount, qualContracts90d, totalIP90d };
}

function evalCv3003(
  rank: CV3003Rank | undefined,
  actualIP: number,
  topProjectMin: number,
  topTtkdMin: number,
  roleLabel: string
): { cash: number; detail: string } {
  if (!rank || rank === 'none') return { cash: 0, detail: '' };
  if (rank === 'top1_project') {
    if (actualIP >= topProjectMin) {
      return {
        cash: 5_000_000,
        detail: `Top 1 toàn Dự án (${roleLabel} IP ${formatMillion(actualIP)} >= ${formatMillion(topProjectMin)}): 5.000.000 đ`,
      };
    }
    return { cash: 0, detail: '' };
  }
  if (actualIP < topTtkdMin) return { cash: 0, detail: '' };
  const map: Record<string, { cash: number; label: string }> = {
    top1_ttkd: { cash: 3_000_000, label: 'Top 1 TTKD' },
    top2_ttkd: { cash: 2_000_000, label: 'Top 2 TTKD' },
    top3_ttkd: { cash: 1_000_000, label: 'Top 3 TTKD' },
  };
  const item = map[rank];
  if (!item) return { cash: 0, detail: '' };
  return {
    cash: item.cash,
    detail: `${item.label} (${roleLabel} IP ${formatMillion(actualIP)} >= ${formatMillion(topTtkdMin)}): ${formatVND(item.cash)}`,
  };
}

/**
 * Đánh giá tất cả Memo đang BẬT cho một Tư vấn viên (TVV).
 */
export function evaluateMemosForTVV(
  tvv: AgentTVV,
  tenureMonth: number,
  totalIP: number,
  memos: MemoProgram[],
  evalYear: number,
  evalMonth: number
): MemoAwardLine[] {
  const awards: MemoAwardLine[] = [];
  const isNewHiredInEvalMonth = tenureMonth === 1;

  for (const memo of memos) {
    if (!memo.enabled) continue;

    // 1. Khởi động vững vàng (Tuần 1 T10 — giữ tương thích ngược và tôn trọng maxIssueDate/tiers/rounding)
    if (memo.builtInKey === 'khoi_dong_vung_vang') {
      const cap = memo.maxCap && memo.maxCap > 0 ? memo.maxCap : 100_000_000;
      const shouldFilterDate = memo.filterByContractDate !== false;
      const minIp = memo.minContractIP ?? 6_000_000;
      const qualContracts = filterContractsByMemo(tvv.contracts, {
        ...memo,
        filterByContractDate: shouldFilterDate,
        minContractIP: minIp,
      });
      const qualIP = qualContracts.reduce((s, c) => s + c.ip, 0);
      const tiers = memo.tiers && memo.tiers.length > 0 ? memo.tiers : DEFAULT_KDVV_TIERS;
      const tier = pickHighestTier(tiers, qualIP);
      if (tier) {
        const r = evalTierReward(tier, qualIP, cap);
        const cash = applyMemoRounding(r.cash, memo.roundToThousand);
        if (cash > 0) {
          const tierText =
            tier.rewardType === 'percent_ip'
              ? `${tier.rewardValue}% × ${formatMillion(qualIP)}`
              : `Mốc >= ${formatMillion(tier.minThreshold, 0)}`;
          const detail = `${qualContracts.length} HĐ đạt ĐK (>=${formatMillion(minIp, 0)}${
            shouldFilterDate ? ` trong ${memo.startDate}..${memo.endDate}` : ''
          }), IP = ${formatMillion(qualIP)} → ${tierText} = ${formatVND(cash)}`;
          awards.push({
            memoId: memo.id,
            memoName: memo.name,
            docNumber: memo.docNumber,
            cashAmount: cash,
            gifts: [],
            detail,
            formulaNote: buildMemoFormulaNote(
              memo.name,
              memo.docNumber,
              `Tổng IP các HĐ đủ ĐK (IP/HĐ >= ${formatMillion(minIp, 0)}${
                shouldFilterDate
                  ? `, nộp ${formatDateVN(memo.startDate)}–${formatDateVN(memo.endDate)}`
                  : ''
              }) xét bậc thưởng (trần ${formatMillion(cap, 0)})`,
              detail
            ),
          });
        }
      }
      continue;
    }

    // 2. Cấu trúc Tuyển dụng & Thúc đẩy TVVm (CV 2784 & mọi công văn có recruitmentDriveConfig)
    if (memo.recruitmentDriveConfig || memo.builtInKey === 'cv_2784') {
      const award = evaluateRecruitmentDriveForTVV(memo, tvv, tenureMonth, totalIP);
      if (award) awards.push(award);
      continue;
    }

    // 3. CV 2777 – Thành công sớm Quý IV (phần TVVm)
    if (memo.builtInKey === 'cv_2777') {
      const res2777 = evaluateCv2777ThailandTickets(tvv, totalIP, tenureMonth, evalYear, evalMonth);
      const gifts: string[] = [];
      const notes: string[] = [];
      if (res2777.giftBagHelmet) {
        gifts.push('01 Cặp da + 01 Mũ bảo hiểm (CV 2777)');
        notes.push(`Vào làm T7–T12 & IP ${formatMillion(totalIP)} >= 12tr`);
      }
      if (res2777.ticketCount >= 2) {
        gifts.push('02 Vé du lịch Thái Lan + Vali + Đồng phục (CV 2777)');
        notes.push(
          `${res2777.qualContracts90d} HĐ chuẩn & 90 ngày IP ${formatMillion(res2777.totalIP90d)} >= 200tr`
        );
      } else if (res2777.ticketCount === 1) {
        gifts.push('01 Vé du lịch Thái Lan + Vali + Đồng phục (CV 2777)');
        notes.push(
          `${res2777.qualContracts90d} HĐ chuẩn & 90 ngày IP ${formatMillion(res2777.totalIP90d)} >= 120tr`
        );
      }
      if (gifts.length > 0) {
        const detail = notes.join('; ');
        awards.push({
          memoId: memo.id,
          memoName: memo.name,
          docNumber: memo.docNumber,
          cashAmount: 0,
          gifts,
          detail,
          formulaNote: buildMemoFormulaNote(
            memo.name,
            memo.docNumber,
            'TVVm T7–T12 đạt IP >= 12tr tặng Cặp da + Mũ BH; TVVm T10–T12 đạt >= 6 HĐ [AFYP>=15tr & IP>=7tr] & IP 90 ngày >= 120tr (1 vé) / >= 200tr (2 vé Thái Lan)',
            detail
          ),
        });
      }
      continue;
    }

    // 4. Cấu trúc Giải HĐ Di sản + Thưởng Đặc biệt (CV 3177, CV 2856 & mọi công văn có heritageConfig)
    if (memo.heritageConfig || memo.builtInKey === 'cv_3177' || memo.builtInKey === 'cv_2856') {
      const award = evaluateHeritageMemo(memo, tvv, isNewHiredInEvalMonth, totalIP);
      if (award) awards.push(award);
      continue;
    }

    // 5. CV 3003 – Đỉnh cao Quý 4 (TVV)
    if (memo.builtInKey === 'cv_3003') {
      const res3003 = evalCv3003(tvv.cv3003Rank, totalIP, 80_000_000, 60_000_000, 'TVV');
      if (res3003.cash > 0) {
        awards.push({
          memoId: memo.id,
          memoName: memo.name,
          docNumber: memo.docNumber,
          cashAmount: res3003.cash,
          gifts: [],
          detail: res3003.detail,
          formulaNote: buildMemoFormulaNote(
            memo.name,
            memo.docNumber,
            'Top 1 toàn Dự án (TVV IP >= 80tr: 5tr); Top 1/2/3 TTKD (TVV IP >= 60tr: 3tr/2tr/1tr)',
            res3003.detail
          ),
        });
      }
      continue;
    }

    // Bỏ qua các công văn cấu trúc dành riêng cho cấp quản lý (UM/BM)
    if (
      memo.forceDevPerTvvConfig ||
      memo.divisionDualConfig ||
      memo.builtInKey === 'cv_2775' ||
      memo.builtInKey === 'cv_2857' ||
      memo.builtInKey === 'cv_2858' ||
      memo.builtInKey === 'cv_3176' ||
      memo.builtInKey === 'cv_3175'
    ) {
      continue;
    }

    // Quy tắc tổng quát cho TVV / TVVm_MONTH (bao gồm Nhấn ga khởi động, Tiếp đà về đích và mọi Memo upload/nhân bản!)
    const appliesToTVV =
      memo.targets.includes('TVV') ||
      (memo.targets.includes('TVVm_MONTH') && isNewHiredInEvalMonth);
    if (!appliesToTVV) continue;
    if (memo.onlyNewHiredInEvalMonth && !isNewHiredInEvalMonth) continue;

    const filteredContracts = filterContractsByMemo(tvv.contracts, memo);

    if (memo.conditionType === 'per_contract_ip' || memo.conditionType === 'per_contract_afyp') {
      const award = evaluatePerContractRule(memo, filteredContracts);
      if (award) awards.push(award);
    } else if (memo.conditionType === 'total_ip' || memo.conditionType === 'gift_only') {
      const qualIP = filteredContracts.reduce((s, c) => s + c.ip, 0);
      const tier = pickHighestTier(memo.tiers, qualIP);
      if (tier) {
        const r = evalTierReward(tier, qualIP, memo.maxCap);
        const cash = applyMemoRounding(r.cash, memo.roundToThousand);
        if (cash > 0 || r.gift) {
          const detail = `Tổng IP đủ ĐK ${formatMillion(qualIP)} >= ${formatMillion(tier.minThreshold)}`;
          const tierFormula =
            tier.rewardType === 'percent_ip'
              ? `${tier.rewardValue}% × Tổng IP đủ ĐK`
              : tier.rewardType === 'gift'
              ? `Quà hiện vật: ${r.gift || ''}`
              : `Thưởng cố định theo mốc Tổng IP`;
          awards.push({
            memoId: memo.id,
            memoName: memo.name,
            docNumber: memo.docNumber,
            cashAmount: cash,
            gifts: r.gift ? [r.gift] : [],
            detail,
            formulaNote: buildMemoFormulaNote(
              memo.name,
              memo.docNumber,
              `${tierFormula}${buildFilterConditionSummary(memo)}`,
              `${detail} → ${cash > 0 ? formatVND(cash) : r.gift || ''}`
            ),
          });
        }
      }
    }
  }

  return awards;
}

/**
 * Đánh giá Memo vai trò Người tuyển dụng (NTD) — áp dụng chung cho PUM / UM / BM
 * (CV 2784 & mọi công văn có recruitmentDriveConfig, CV 2777 vé Thái Lan NTD)
 */
export function evaluateRecruiterMemos(
  managerId: string,
  allTvvs: TvvCalculationResult[],
  memos: MemoProgram[],
  evalYear?: number,
  evalMonth?: number
): MemoAwardLine[] {
  const awards: MemoAwardLine[] = [];
  const recruited = allTvvs.filter((r) => r.tvv.recruiterId === managerId);
  if (recruited.length === 0) return awards;

  for (const memo of memos) {
    if (!memo.enabled) continue;

    // Công văn Tuyển dụng & Thúc đẩy TVVm (CV 2784 & recruitmentDriveConfig)
    if (memo.recruitmentDriveConfig || memo.builtInKey === 'cv_2784') {
      const award = evaluateRecruitmentDriveForRecruiter(memo, recruited);
      if (award) awards.push(award);
    }

    // CV 2777 phần NTD (có >= 2 TVVm đạt vé Thái Lan -> tặng 01 vé Thái Lan)
    if (memo.builtInKey === 'cv_2777') {
      const winners = recruited.filter(
        (r) =>
          evaluateCv2777ThailandTickets(r.tvv, r.totalIP, r.tenureMonth, evalYear, evalMonth)
            .ticketCount >= 1
      );
      if (winners.length >= 2) {
        const title = `${memo.name} (Thưởng NTD)`;
        const detail = `Có ${winners.length} TVVm trực tiếp tuyển đạt vé Thái Lan (>= 2 TVVm)`;
        awards.push({
          memoId: memo.id,
          memoName: title,
          docNumber: memo.docNumber,
          cashAmount: 0,
          gifts: ['01 Vé du lịch Thái Lan dành cho NTD (CV 2777)'],
          detail,
          formulaNote: buildMemoFormulaNote(
            title,
            memo.docNumber,
            'NTD có >= 2 TVVm trực tiếp tuyển đạt vé Thái Lan trong 90 ngày đầu → tặng 01 vé Thái Lan',
            detail
          ),
        });
      }
    }
  }

  return awards;
}

/**
 * Đánh giá Memo dành cho PUM (bao gồm vai trò NTD và các Memo tùy chỉnh nhắm tới PUM).
 */
export function evaluateMemosForPUM(
  pumId: string,
  teamTvvs: TvvCalculationResult[],
  allTvvs: TvvCalculationResult[],
  teamTotalIP: number,
  memos: MemoProgram[],
  evalYear?: number,
  evalMonth?: number,
  extraContracts: Contract[] = []
): MemoAwardLine[] {
  const awards: MemoAwardLine[] = evaluateRecruiterMemos(pumId, allTvvs, memos, evalYear, evalMonth);

  for (const memo of memos) {
    if (!memo.enabled) continue;
    if (
      memo.heritageConfig ||
      memo.forceDevPerTvvConfig ||
      memo.divisionDualConfig ||
      memo.recruitmentDriveConfig ||
      memo.builtInKey === 'khoi_dong_vung_vang' ||
      memo.builtInKey === 'cv_2784' ||
      memo.builtInKey === 'cv_2777' ||
      memo.builtInKey === 'cv_2775' ||
      memo.builtInKey === 'cv_2856' ||
      memo.builtInKey === 'cv_2857' ||
      memo.builtInKey === 'cv_2858' ||
      memo.builtInKey === 'cv_3003' ||
      memo.builtInKey === 'cv_3177' ||
      memo.builtInKey === 'cv_3176' ||
      memo.builtInKey === 'cv_3175'
    ) {
      continue;
    }
    if (!memo.targets.includes('PUM')) continue;

    const customAward = evaluateCustomManagerMemo(
      memo,
      teamTvvs,
      teamTotalIP,
      'nhóm PUM',
      extraContracts
    );
    if (customAward) awards.push(customAward);
  }

  return awards;
}

/**
 * Đánh giá CV 2775 – Thủ lĩnh dẫn đường (dùng cho cả UM và nhóm trực tiếp của BM).
 */
export function evaluateCv2775(
  directGroupTvvs: TvvCalculationResult[],
  memo: MemoProgram
): MemoAwardLine | null {
  const minAfyp = memo.minContractAFYP && memo.minContractAFYP > 0 ? memo.minContractAFYP : 12_000_000;
  const minContracts = Math.max(1, Math.floor(memo.minContractsPerTvv ?? 2));
  const qualTvvs = directGroupTvvs.filter((r) => {
    const stdContracts = filterContractsByMemo(r.tvv.contracts, {
      ...memo,
      minContractAFYP: minAfyp,
    }).length;
    return stdContracts >= minContracts;
  });
  let cash = 0;
  if (qualTvvs.length >= 3) cash = 5_000_000;
  else if (qualTvvs.length === 2) cash = 2_000_000;
  else if (qualTvvs.length === 1) cash = 1_000_000;

  cash = applyMemoRounding(cash, memo.roundToThousand);
  if (cash <= 0) return null;
  const detail = `Có ${qualTvvs.length} TVV nhóm trực tiếp đạt >= ${minContracts} HĐ chuẩn [AFYP >= ${formatMillion(
    minAfyp,
    0
  )}]: ${qualTvvs.map((x) => x.tvv.name).join(', ')} → ${formatVND(cash)}`;
  return {
    memoId: memo.id,
    memoName: memo.name,
    docNumber: memo.docNumber,
    cashAmount: cash,
    gifts: [],
    detail,
    formulaNote: buildMemoFormulaNote(
      memo.name,
      memo.docNumber,
      `Số TVV nhóm trực tiếp đạt >= ${minContracts} HĐ [AFYP >= ${formatMillion(
        minAfyp,
        0
      )}]: 1 TVV (1tr) | 2 TVV (2tr) | >= 3 TVV (5tr)`,
      detail
    ),
  };
}

/**
 * Đánh giá tất cả Memo đang BẬT cho Trưởng nhóm (UM / TN).
 */
export function evaluateMemosForUM(
  umId: string,
  groupTvvs: TvvCalculationResult[],
  allTvvs: TvvCalculationResult[],
  groupTotalIP: number,
  cv3003Rank: CV3003Rank | undefined,
  memos: MemoProgram[],
  evalYear?: number,
  evalMonth?: number,
  extraContracts: Contract[] = []
): MemoAwardLine[] {
  const awards: MemoAwardLine[] = evaluateRecruiterMemos(umId, allTvvs, memos, evalYear, evalMonth);

  for (const memo of memos) {
    if (!memo.enabled) continue;

    // 1. CV 2775 – Thủ lĩnh dẫn đường
    if (memo.builtInKey === 'cv_2775') {
      const award = evaluateCv2775(groupTvvs, memo);
      if (award) awards.push(award);
      continue;
    }

    // 2. Cấu trúc PTLL từng TVV + QL Đỉnh cao nhóm (CV 3176, CV 2857 & mọi công văn có forceDevPerTvvConfig)
    if (
      memo.forceDevPerTvvConfig ||
      memo.builtInKey === 'cv_3176' ||
      memo.builtInKey === 'cv_2857'
    ) {
      if (
        memo.targets.length === 0 ||
        memo.targets.includes('UM') ||
        memo.builtInKey === 'cv_3176' ||
        memo.builtInKey === 'cv_2857'
      ) {
        const award = evaluateForceDevPerTvvMemo(
          memo,
          groupTvvs,
          groupTotalIP,
          'nhóm TN/UM',
          extraContracts
        );
        if (award) awards.push(award);
      }
      continue;
    }

    // 3. CV 3003 – Đỉnh cao Quý 4 (UM)
    if (memo.builtInKey === 'cv_3003') {
      const res3003 = evalCv3003(cv3003Rank, groupTotalIP, 200_000_000, 150_000_000, 'TN/UM');
      if (res3003.cash > 0) {
        awards.push({
          memoId: memo.id,
          memoName: memo.name,
          docNumber: memo.docNumber,
          cashAmount: res3003.cash,
          gifts: [],
          detail: res3003.detail,
          formulaNote: buildMemoFormulaNote(
            memo.name,
            memo.docNumber,
            'Top 1 toàn Dự án (TN IP nhóm >= 200tr: 5tr); Top 1/2/3 TTKD (TN IP nhóm >= 150tr: 3tr/2tr/1tr)',
            res3003.detail
          ),
        });
      }
      continue;
    }

    if (
      memo.heritageConfig ||
      memo.divisionDualConfig ||
      memo.recruitmentDriveConfig ||
      memo.builtInKey === 'khoi_dong_vung_vang' ||
      memo.builtInKey === 'cv_2784' ||
      memo.builtInKey === 'cv_2777' ||
      memo.builtInKey === 'cv_2856' ||
      memo.builtInKey === 'cv_2858' ||
      memo.builtInKey === 'cv_3177' ||
      memo.builtInKey === 'cv_3175'
    ) {
      continue;
    }

    if (!memo.targets.includes('UM')) continue;

    const customAward = evaluateCustomManagerMemo(
      memo,
      groupTvvs,
      groupTotalIP,
      'nhóm UM',
      extraContracts
    );
    if (customAward) awards.push(customAward);
  }

  return awards;
}

/**
 * Đánh giá tất cả Memo đang BẬT cho Trưởng ban (BM / TB).
 * - Đánh giá toàn Ban cho CV 3175 / CV 2858 / divisionDualConfig / CV 3003 và Memo tùy chỉnh của BM.
 * - Đánh giá trên nhóm trực tiếp của BM (`directGroupTvvs` & `directGroupTotalIP`) cho CV 2775,
 *   CV 3176 / CV 2857 và bất kỳ Memo nào có `appliesToBmDirectGroup: true`.
 */
export function evaluateMemosForBM(
  bmId: string,
  directGroupTvvs: TvvCalculationResult[],
  allDivisionTvvs: TvvCalculationResult[],
  allTvvs: TvvCalculationResult[],
  divisionTotalIP: number,
  cv3003Rank: CV3003Rank | undefined,
  memos: MemoProgram[],
  divisionPums: PumCalculationResult[] = [],
  evalYear?: number,
  evalMonth?: number,
  directGroupTotalIP = 0,
  directGroupPums: PumCalculationResult[] = []
): MemoAwardLine[] {
  const awards: MemoAwardLine[] = evaluateRecruiterMemos(bmId, allTvvs, memos, evalYear, evalMonth);
  const directGroupPumContracts = directGroupPums.flatMap((p) => p.pum.personalContracts || []);
  const effectiveDirectGroupIP =
    directGroupTotalIP > 0
      ? directGroupTotalIP
      : directGroupTvvs.reduce((s, r) => s + r.totalIP, 0) +
        directGroupPumContracts.reduce((s, c) => s + c.ip, 0);

  for (const memo of memos) {
    if (!memo.enabled) continue;

    // 1. CV 2775 – Thủ lĩnh dẫn đường (nhóm trực tiếp của BM)
    if (memo.builtInKey === 'cv_2775') {
      const award = evaluateCv2775(directGroupTvvs, memo);
      if (award) awards.push(award);
      continue;
    }

    // 2. Cấu trúc PTLL số lượng TVVm toàn Ban + QL Đỉnh cao IP Ban (CV 3175, CV 2858 & divisionDualConfig)
    if (
      memo.divisionDualConfig ||
      memo.builtInKey === 'cv_3175' ||
      memo.builtInKey === 'cv_2858'
    ) {
      const award = evaluateDivisionDualMemo(memo, allDivisionTvvs, divisionPums, divisionTotalIP);
      if (award) awards.push(award);
      continue;
    }

    // 3. Cấu trúc PTLL từng TVV + QL Đỉnh cao nhóm trực tiếp của BM (CV 3176, CV 2857 & forceDevPerTvvConfig khi appliesToBmDirectGroup)
    if (
      memo.forceDevPerTvvConfig ||
      memo.builtInKey === 'cv_3176' ||
      memo.builtInKey === 'cv_2857'
    ) {
      const appliesDirect =
        memo.appliesToBmDirectGroup ??
        (memo.builtInKey === 'cv_3176' || memo.builtInKey === 'cv_2857');
      if (appliesDirect) {
        const award = evaluateForceDevPerTvvMemo(
          memo,
          directGroupTvvs,
          effectiveDirectGroupIP,
          'nhóm trực tiếp TB',
          directGroupPumContracts
        );
        if (award) awards.push(award);
      }
      continue;
    }

    // 4. CV 3003 – Đỉnh cao Quý 4 (BM)
    if (memo.builtInKey === 'cv_3003') {
      const res3003 = evalCv3003(cv3003Rank, divisionTotalIP, 400_000_000, 300_000_000, 'TB/BM');
      if (res3003.cash > 0) {
        awards.push({
          memoId: memo.id,
          memoName: memo.name,
          docNumber: memo.docNumber,
          cashAmount: res3003.cash,
          gifts: [],
          detail: res3003.detail,
          formulaNote: buildMemoFormulaNote(
            memo.name,
            memo.docNumber,
            'Top 1 toàn Dự án (TB IP Ban >= 400tr: 5tr); Top 1/2/3 TTKD (TB IP Ban >= 300tr: 3tr/2tr/1tr)',
            res3003.detail
          ),
        });
      }
      continue;
    }

    if (
      memo.heritageConfig ||
      memo.recruitmentDriveConfig ||
      memo.builtInKey === 'khoi_dong_vung_vang' ||
      memo.builtInKey === 'cv_2784' ||
      memo.builtInKey === 'cv_2777' ||
      memo.builtInKey === 'cv_2856' ||
      memo.builtInKey === 'cv_3177'
    ) {
      continue;
    }

    // Memo tùy chỉnh áp dụng cho BM trong vai trò quản lý nhóm trực tiếp
    if (memo.appliesToBmDirectGroup) {
      const directAward = evaluateCustomManagerMemo(
        memo,
        directGroupTvvs,
        effectiveDirectGroupIP,
        'nhóm trực tiếp TB',
        directGroupPumContracts
      );
      if (directAward) awards.push(directAward);
      continue;
    }

    if (!memo.targets.includes('BM')) continue;

    const divisionPumContracts = divisionPums.flatMap((p) => p.pum.personalContracts || []);
    const customAward = evaluateCustomManagerMemo(
      memo,
      allDivisionTvvs,
      divisionTotalIP,
      'toàn Ban',
      divisionPumContracts
    );
    if (customAward) awards.push(customAward);
  }

  return awards;
}
