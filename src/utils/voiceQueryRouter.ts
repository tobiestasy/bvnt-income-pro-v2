import { applyMemoPresetForMonth } from '../data/preloadedMemos';
import { AgentTVV, Contract, RoleType, SystemState } from '../types/bvnt';
import { foldViText } from './contractLedger';
import { formatMillion, formatMonthYearVN, formatVND, getPeriodKey } from './format';
import {
  computeBanIncomeBreakdown,
  getAvailableBreakdownPeriods,
  MemberIncomeBreakdown,
} from './memberIncomeBreakdown';
import { buildAllMilestones } from './milestoneReminders';
import {
  calcDefaultPremiumSplit,
  cloneStateForForecast,
  evaluateSystem,
} from './policyEngine';
import { normalizeTextForSpeech } from './voiceTextNormalizer';

export type VoiceQueryIntent =
  | 'member_income'
  | 'ban_overview'
  | 'milestones'
  | 'what_if'
  | 'top_ranking'
  | 'gemini_fallback'
  | 'help_fallback';

export interface VoiceMetricCard {
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'navy' | 'gold' | 'blue' | 'emerald' | 'rose';
}

export interface VoiceQueryResponse {
  intent: VoiceQueryIntent;
  period: string;
  periodLabel: string;
  displayText: string;
  spokenText: string;
  cards: VoiceMetricCard[];
  usedGemini?: boolean;
}

const ROLE_VI_NAME: Record<RoleType, string> = {
  BM: 'Trưởng ban',
  UM: 'Trưởng nhóm',
  PUM: 'Trưởng nhóm tiềm năng',
  TVV: 'Tư vấn viên',
};

const VI_WORD_NUMBERS: Record<string, number> = {
  mot: 1,
  hai: 2,
  ba: 3,
  bon: 4,
  tu: 4,
  nam: 5,
  sau: 6,
  bay: 7,
  tam: 8,
  chin: 9,
  muoi: 10,
};

function stepMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

/**
 * Nhận diện kỳ tháng (YYYY-MM) trong câu hỏi tiếng Việt.
 */
export function extractPeriodFromQuery(query: string, state: SystemState): string {
  const folded = foldViText(query);
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);

  if (/(thang\s*gan\s*nhat|thang\s*moi\s*nhat|ky\s*moi\s*nhat)/i.test(folded)) {
    const periods = getAvailableBreakdownPeriods(state);
    const bc02Periods = new Set(
      (state.bc02Records || []).map((r) => getPeriodKey(r.evalYear, r.evalMonth))
    );
    const latestImported = periods.find((p) => bc02Periods.has(p));
    return latestImported || currentPeriod;
  }

  if (/thang\s*truoc|ky\s*truoc/i.test(folded)) {
    const prev = stepMonth(state.settings.evalYear, state.settings.evalMonth, -1);
    return getPeriodKey(prev.year, prev.month);
  }

  if (/thang\s*nay|ky\s*nay|hien\s*tai/i.test(folded)) {
    return currentPeriod;
  }

  // "tháng 11/2026", "thang 11 năm 2026", "t11/2026", "11/2026"
  const fullMatch = /(?:thang|t)\s*(\d{1,2})\s*(?:\/|-|nam\s*)(\d{4})/i.exec(folded);
  if (fullMatch) {
    const m = Math.min(12, Math.max(1, Number(fullMatch[1])));
    const y = Number(fullMatch[2]);
    return getPeriodKey(y, m);
  }

  // "tháng 11", "t11"
  const monthOnly = /(?:^|\s)(?:thang|t)\s*(\d{1,2})(?=\s|$|[.,?!])/i.exec(folded);
  if (monthOnly) {
    const m = Math.min(12, Math.max(1, Number(monthOnly[1])));
    return getPeriodKey(state.settings.evalYear, m);
  }

  return currentPeriod;
}

/**
 * Trích xuất các con số giả lập What-If (AFYP, số hợp đồng, số tuyển dụng, chế độ cộng thêm).
 */
export function extractWhatIfNumbers(query: string): {
  afyp: number;
  contracts: number;
  recruits: number;
  isAdditive: boolean;
} {
  const folded = foldViText(query);
  const isAdditive = /(lam\s*them|cong\s*them|tang\s*them|tuyen\s*them|ban\s*them|\bthem\b)/i.test(
    folded
  );

  let afyp = 0;

  // 1. "1 tỷ 2" / "1,5 tỷ" / "1 tỷ 200 triệu"
  const tyMatch = /(\d+(?:[.,]\d+)?)\s*ty(?:\s*(\d+))?(?:\s*trieu)?/i.exec(folded);
  if (tyMatch) {
    const mainTy = parseFloat(tyMatch[1].replace(',', '.')) || 0;
    const sub = tyMatch[2] ? Number(tyMatch[2]) : 0;
    let subVal = 0;
    if (sub > 0) {
      subVal = sub < 10 ? sub * 100_000_000 : sub * 1_000_000;
    }
    afyp = Math.round(mainTy * 1_000_000_000 + subVal);
  }

  // 2. "50 triệu rưỡi" / "50,5 triệu" / "50tr" / "50 trd"
  if (afyp === 0) {
    const trRuoiMatch = /(\d+)\s*(?:trieu|trd|tr)\s*ruoi/i.exec(folded);
    if (trRuoiMatch) {
      afyp = Number(trRuoiMatch[1]) * 1_000_000 + 500_000;
    } else {
      const trMatch = /(\d+(?:[.,]\d+)?)\s*(?:trieu|trd|tr)(?![a-z0-9])/i.exec(folded);
      if (trMatch) {
        const val = parseFloat(trMatch[1].replace(',', '.'));
        if (Number.isFinite(val)) afyp = Math.round(val * 1_000_000);
      }
    }
  }

  // 3. "500 nghìn" / "500k"
  if (afyp === 0) {
    const kMatch = /(\d+(?:[.,]\d+)?)\s*(?:nghin|ngan|k)(?![a-z0-9])/i.exec(folded);
    if (kMatch) {
      const val = parseFloat(kMatch[1].replace(',', '.'));
      if (Number.isFinite(val)) afyp = Math.round(val * 1_000);
    }
  }

  // 4. Số tiền đầy đủ kiểu "50.000.000"
  if (afyp === 0) {
    const fullMoney = /(\d{1,3}(?:[.,]\d{3}){2,})/i.exec(folded);
    if (fullMoney) {
      const val = parseInt(fullMoney[1].replace(/[.,]/g, ''), 10);
      if (Number.isFinite(val)) afyp = val;
    }
  }

  // Số hợp đồng
  let contracts = 0;
  const hdNumMatch = /(\d+)\s*(?:hop\s*dong|hd)(?![a-z0-9])/i.exec(folded);
  if (hdNumMatch) {
    contracts = Math.max(0, Math.floor(Number(hdNumMatch[1])));
  } else {
    const hdWordMatch =
      /\b(mot|hai|ba|bon|tu|nam|sau|bay|tam|chin|muoi)\s*(?:cai\s*)?(?:hop\s*dong|hd)\b/i.exec(
        folded
      );
    if (hdWordMatch) {
      contracts = VI_WORD_NUMBERS[hdWordMatch[1].toLowerCase()] || 0;
    }
  }

  // Số tuyển dụng
  let recruits = 0;
  const recMatch = /tuyen(?:\s+them)?\s*(\d+)\s*(?:tvv|tvvm|tu\s*van\s*vien|nguoi)?/i.exec(
    folded
  );
  if (recMatch) {
    recruits = Math.max(0, Math.floor(Number(recMatch[1])));
  }

  return { afyp, contracts, recruits, isAdditive };
}

/**
 * Tìm thành viên được nhắc trong câu hỏi theo Mã đại lý, Họ tên đầy đủ, hoặc tên riêng không trùng.
 */
export function findMemberInQuery(
  query: string,
  members: MemberIncomeBreakdown[]
): MemberIncomeBreakdown | null {
  const folded = foldViText(query);
  const rawUpper = query.toUpperCase();

  // 1. Khớp chính xác mã đại lý (vd D267659201)
  for (const m of members) {
    if (m.agentCode && rawUpper.includes(m.agentCode.toUpperCase())) {
      return m;
    }
  }

  // 2. Khớp họ tên đầy đủ (ưu tiên tên dài nhất trước)
  const sortedByNameLen = [...members].sort((a, b) => b.name.length - a.name.length);
  for (const m of sortedByNameLen) {
    const foldedName = foldViText(m.name);
    if (foldedName && folded.includes(foldedName)) {
      return m;
    }
  }

  // 3. Khớp 2 từ cuối của tên (vd "thu tra", "minh duc", "van binh", "ngoc bich") nếu duy nhất
  const twoWordCandidates: MemberIncomeBreakdown[] = [];
  for (const m of members) {
    const tokens = foldViText(m.name).split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      const lastTwo = `${tokens[tokens.length - 2]} ${tokens[tokens.length - 1]}`;
      const escaped = lastTwo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|\\s)${escaped}(\\s|$|[.,?!])`, 'i').test(folded)) {
        twoWordCandidates.push(m);
      }
    }
  }
  if (twoWordCandidates.length === 1) {
    return twoWordCandidates[0];
  }

  // 4. Từ khóa đại diện Trưởng ban
  if (/\b(truong\s*ban|cua\s*toi|ban\s*than|anh\s*binh)\b/i.test(folded)) {
    return members.find((m) => m.role === 'BM') || null;
  }

  return null;
}

function buildMemberCards(m: MemberIncomeBreakdown): VoiceMetricCard[] {
  return [
    {
      label: 'Doanh số AFYP',
      value: formatVND(m.totalAFYP),
      sublabel: `${m.contractCount} hợp đồng • IP ${formatMillion(m.totalIP)}`,
      tone: 'navy',
    },
    {
      label: 'Hoa hồng & Chính sách',
      value: formatVND(m.commissionAndPolicyTotal),
      sublabel: `HH ${formatMillion(m.commissionAndAllowanceTotal)} • CS ${formatMillion(m.policyBonusTotal)}`,
      tone: 'blue',
    },
    {
      label: 'Thưởng Memo / Thi đua',
      value: formatVND(m.memoCashTotal),
      sublabel: `${m.achievedMemoCount} chương trình đạt`,
      tone: 'gold',
    },
    {
      label: 'Thực lĩnh (Net)',
      value: formatVND(m.netIncome),
      sublabel: `Khấu trừ ${m.deductionLabel}: -${formatVND(m.deductionAmount)}`,
      tone: 'emerald',
    },
  ];
}

function makeSimulatedStandaloneTvvState(
  baseState: SystemState,
  period: string,
  afyp: number,
  contractsCount: number
): { simState: SystemState; simTvvId: string } {
  const cloned = cloneStateForForecast(baseState);
  const [yStr, mStr] = period.split('-');
  const selYear = Number(yStr) || baseState.settings.evalYear;
  const selMonth = Number(mStr) || baseState.settings.evalMonth;
  cloned.settings = {
    ...cloned.settings,
    evalYear: selYear,
    evalMonth: selMonth,
  };
  cloned.memos = applyMemoPresetForMonth(cloned.memos, selYear, selMonth);

  const n = Math.max(1, contractsCount);
  const effectiveTotal = afyp > 0 ? afyp : n * 15_000_000;
  const perBase = Math.floor(effectiveTotal / n);
  const rem = effectiveTotal - perBase * n;
  const submitDate = `${period}-18`;

  const simContracts: Contract[] = [];
  for (let i = 0; i < n; i++) {
    const ip = i === n - 1 ? perBase + rem : perBase;
    const split = calcDefaultPremiumSplit(ip);
    simContracts.push({
      id: `__voice_sim_c_${i + 1}`,
      customerName: `KH Giả lập #${i + 1}`,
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

  const simTvvId = '__voice_sim_tvv_standalone';
  const simTvv: AgentTVV = {
    id: simTvvId,
    name: 'Tư vấn viên mới (Giả lập)',
    agentCode: 'SIM_TVV',
    startDate: `${period}-01`,
    recruiterId: cloned.bm.id,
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

  cloned.tvvs = [...cloned.tvvs, simTvv];
  cloned.bm.directTvvIds = [...cloned.bm.directTvvIds, simTvvId];

  return { simState: cloned, simTvvId };
}

/**
 * Bộ phân tích câu hỏi tiếng Việt cục bộ (100% offline, không dùng API key).
 * Trả về `null` nếu câu hỏi không khớp 5 nhóm nội bộ để chuyển sang Gemini fallback hoặc hướng dẫn.
 */
export function routeVoiceQueryLocal(
  rawQuery: string,
  state: SystemState
): VoiceQueryResponse | null {
  const query = rawQuery.trim();
  if (!query) return null;

  const folded = foldViText(query);
  const period = extractPeriodFromQuery(query, state);
  const [yStr, mStr] = period.split('-');
  const periodLabel = formatMonthYearVN(
    Number(yStr) || state.settings.evalYear,
    Number(mStr) || state.settings.evalMonth
  );

  const baseSummary = computeBanIncomeBreakdown(state, {
    period,
    mode: 'actual',
  });

  const matchedMember = findMemberInQuery(query, baseSummary.members);
  const whatIfNums = extractWhatIfNumbers(query);
  const hasWhatIfNumbers =
    whatIfNums.afyp > 0 || whatIfNums.contracts > 0 || whatIfNums.recruits > 0;
  const hasWhatIfIntent =
    /(neu\b|gia\s*su|gia\s*lap|uoc\s*tinh|du\s*kien\s*lam|lam\s*them|du\s*bao\s*neu)/i.test(
      folded
    ) ||
    (hasWhatIfNumbers && /(thi\s*thuc\s*linh|thi\s*nhan|duoc\s*bao\s*nhieu|thu\s*nhap)/i.test(folded));

  // =========================================================================
  // NHÓM (4): GIẢ LẬP NHANH WHAT-IF BẰNG GIỌNG NÓI
  // =========================================================================
  if (hasWhatIfIntent && hasWhatIfNumbers) {
    const isBanTarget = /(ca\s*ban|toan\s*ban)/i.test(folded);
    const targetMember =
      matchedMember || (isBanTarget ? baseSummary.members.find((m) => m.role === 'BM') || null : null);

    if (targetMember) {
      let extraAfyp = whatIfNums.afyp;
      let extraContracts = whatIfNums.contracts;
      const extraRecruits = whatIfNums.recruits;

      if (!whatIfNums.isAdditive && whatIfNums.afyp > 0) {
        extraAfyp = Math.max(0, whatIfNums.afyp - targetMember.totalAFYP);
        if (whatIfNums.contracts > 0) {
          extraContracts = Math.max(1, whatIfNums.contracts - targetMember.contractCount);
        }
      }

      if (targetMember.role === 'TVV' && !whatIfNums.isAdditive && whatIfNums.afyp > 0) {
        const cloned = cloneStateForForecast(state);
        const tvv = cloned.tvvs.find((t) => t.id === targetMember.id);
        if (tvv) {
          const n = Math.max(1, whatIfNums.contracts || 1);
          const perBase = Math.floor(whatIfNums.afyp / n);
          const rem = whatIfNums.afyp - perBase * n;
          tvv.contracts = Array.from({ length: n }, (_, idx) => {
            const ip = idx === n - 1 ? perBase + rem : perBase;
            const split = calcDefaultPremiumSplit(ip);
            return {
              id: `__voice_goal_c_${idx + 1}`,
              customerName: `KH Mục tiêu #${idx + 1}`,
              mainPremium: split.mainPremium,
              riderPremium: split.riderPremium,
              mainRate: split.mainRate,
              riderRate: split.riderRate,
              ip,
              fyp: ip,
              afyp: ip,
              commissionRate: split.avgRate,
              totalPremium: ip,
              submitDate: `${period}-18`,
              issueDate: `${period}-18`,
              planStatus: 'planned',
            };
          });
          const simSummary = computeBanIncomeBreakdown(cloned, { period, mode: 'actual' });
          const simMember = simSummary.members.find((m) => m.id === targetMember.id);
          if (simMember) {
            const displayText = `Kịch bản giả lập ${periodLabel} cho ${ROLE_VI_NAME[simMember.role]} ${simMember.name} (${simMember.contractCount} HĐ, tổng ${formatVND(simMember.totalAFYP)} AFYP): Tổng Gross ${formatVND(simMember.grossTotal)}, Hoa hồng & Chính sách ${formatVND(simMember.commissionAndPolicyTotal)}, Memo đạt ${simMember.achievedMemoCount} chương trình (${formatVND(simMember.memoCashTotal)}), Thực lĩnh dự kiến ${formatVND(simMember.netIncome)}.`;
            const spokenRaw = `${periodLabel}, nếu ${simMember.name} đạt ${formatVND(simMember.totalAFYP)} AFYP với ${simMember.contractCount} hợp đồng, thực lĩnh dự kiến là ${formatVND(simMember.netIncome)}. Trong đó hoa hồng và chính sách ${formatVND(simMember.commissionAndPolicyTotal)}, thưởng memo ${formatVND(simMember.memoCashTotal)}.`;
            return {
              intent: 'what_if',
              period,
              periodLabel,
              displayText,
              spokenText: normalizeTextForSpeech(spokenRaw),
              cards: buildMemberCards(simMember),
            };
          }
        }
      }

      const simSummary = computeBanIncomeBreakdown(state, {
        period,
        mode: 'forecast',
        overrides: {
          [targetMember.id]: {
            extraAfyp,
            extraContracts: extraAfyp > 0 ? Math.max(1, extraContracts) : extraContracts,
            extraRecruitedNewHdc: extraRecruits,
            simSubmitDate: `${period}-18`,
          },
        },
      });
      const simMember = simSummary.members.find((m) => m.id === targetMember.id)!;
      const diffNet = simMember.netIncome - targetMember.netIncome;

      const displayText = `Giả lập ${periodLabel} cho ${ROLE_VI_NAME[simMember.role]} ${simMember.name}: Tổng AFYP đạt ${formatVND(simMember.totalAFYP)} (${simMember.contractCount} HĐ). Hoa hồng & Chính sách ${formatVND(simMember.commissionAndPolicyTotal)}, Thưởng Memo ${formatVND(simMember.memoCashTotal)}, Thực lĩnh dự kiến ${formatVND(simMember.netIncome)} (${diffNet >= 0 ? `tăng +${formatVND(diffNet)}` : formatVND(diffNet)} so với thực tế).`;
      const spokenRaw = `${periodLabel}, nếu giả lập cho ${simMember.name} với doanh số ${formatVND(simMember.totalAFYP)}, thực lĩnh dự kiến là ${formatVND(simMember.netIncome)}, tăng ${formatVND(Math.max(0, diffNet))} so với hiện tại. Hoa hồng và chính sách đạt ${formatVND(simMember.commissionAndPolicyTotal)}, thưởng memo đạt ${formatVND(simMember.memoCashTotal)}.`;

      return {
        intent: 'what_if',
        period,
        periodLabel,
        displayText,
        spokenText: normalizeTextForSpeech(spokenRaw),
        cards: buildMemberCards(simMember),
      };
    }

    // Không nêu tên -> giả lập kịch bản TVV mới độc lập trong kỳ đang xét
    const { simState, simTvvId } = makeSimulatedStandaloneTvvState(
      state,
      period,
      whatIfNums.afyp,
      whatIfNums.contracts
    );
    const simEval = evaluateSystem(simState);
    const tvvRes = simEval.tvvMap[simTvvId];
    const commPolicy = tvvRes.grossTotal - tvvRes.memoCashTotal;

    const displayText = `Giả lập nhanh kịch bản Tư vấn viên mới (${periodLabel}) với ${tvvRes.contractCount} HĐ, tổng AFYP ${formatVND(tvvRes.totalAFYP)}: Hoa hồng FYC ${formatVND(tvvRes.fyc)}, Thưởng Chính sách TVVm ${formatVND(commPolicy - tvvRes.fyc)}, Thưởng Memo đạt ${tvvRes.memoAwards.filter((a) => a.cashAmount > 0).length} chương trình (${formatVND(tvvRes.memoCashTotal)}), Cấn trừ ký quỹ -${formatVND(tvvRes.depositDeductedThisPeriod)}, Thực lĩnh dự kiến ${formatVND(tvvRes.netIncome)}.`;
    const spokenRaw = `Với kịch bản tư vấn viên mới làm ${formatVND(tvvRes.totalAFYP)} AFYP và ${tvvRes.contractCount} hợp đồng trong ${periodLabel}, thực lĩnh dự kiến là ${formatVND(tvvRes.netIncome)}. Trong đó hoa hồng và thưởng chính sách là ${formatVND(commPolicy)}, thưởng memo là ${formatVND(tvvRes.memoCashTotal)}.`;

    return {
      intent: 'what_if',
      period,
      periodLabel,
      displayText,
      spokenText: normalizeTextForSpeech(spokenRaw),
      cards: [
        {
          label: 'Doanh số giả lập',
          value: formatVND(tvvRes.totalAFYP),
          sublabel: `${tvvRes.contractCount} hợp đồng (TVV mới)`,
          tone: 'navy',
        },
        {
          label: 'Hoa hồng & Chính sách',
          value: formatVND(commPolicy),
          sublabel: `FYC ${formatMillion(tvvRes.fyc)} + CS ${formatMillion(commPolicy - tvvRes.fyc)}`,
          tone: 'blue',
        },
        {
          label: 'Thưởng Memo đạt',
          value: formatVND(tvvRes.memoCashTotal),
          sublabel: `${tvvRes.memoAwards.filter((a) => a.cashAmount > 0).length} chương trình`,
          tone: 'gold',
        },
        {
          label: 'Thực lĩnh dự kiến (Net)',
          value: formatVND(tvvRes.netIncome),
          sublabel: `Cấn trừ ký quỹ: -${formatVND(tvvRes.depositDeductedThisPeriod)}`,
          tone: 'emerald',
        },
      ],
    };
  }

  // =========================================================================
  // NHÓM (5): TOP THÀNH VIÊN DOANH SỐ / THU NHẬP CAO NHẤT
  // =========================================================================
  if (
    /(top\b|cao\s*nhat|dan\s*dau|nhieu\s*nhat|dung\s*dau|xuat\s*sac\s*nhat|ai\s*co\s*doanh\s*so|ai\s*thu\s*nhap)/i.test(
      folded
    )
  ) {
    const byIncome = /(thu\s*nhap|thuc\s*linh|luong|thuong)/i.test(folded);
    let pool = baseSummary.members;
    let scopeLabel = 'Tư vấn viên';

    if (/(truong\s*nhom\s*tiem\s*nang|pum|ttn)/i.test(folded)) {
      pool = pool.filter((m) => m.role === 'PUM');
      scopeLabel = 'PUM';
    } else if (/(truong\s*nhom|\bum\b|\btn\b)/i.test(folded)) {
      pool = pool.filter((m) => m.role === 'UM');
      scopeLabel = 'UM';
    } else if (/(tat\s*ca|toan\s*ban)/i.test(folded) && byIncome) {
      scopeLabel = 'toàn Ban';
    } else {
      pool = pool.filter((m) => m.role === 'TVV');
    }

    const sorted = [...pool].sort((a, b) =>
      byIncome ? b.netIncome - a.netIncome : b.totalAFYP - a.totalAFYP
    );
    const top3 = sorted.slice(0, 3);
    const nonZeroTop = top3.filter((m) => (byIncome ? m.netIncome > 0 : m.totalAFYP > 0));
    const displayList = nonZeroTop.length > 0 ? nonZeroTop : top3;

    if (displayList.length === 0) {
      const msg = `Chưa có dữ liệu ${scopeLabel} trong ${periodLabel}.`;
      return {
        intent: 'top_ranking',
        period,
        periodLabel,
        displayText: msg,
        spokenText: normalizeTextForSpeech(msg),
        cards: [],
      };
    }

    const metricLabel = byIncome ? 'Thực lĩnh' : 'Doanh số AFYP';
    const lines = displayList.map(
      (m, idx) =>
        `Hạng ${idx + 1}: ${m.name} (${m.agentCode}) — ${metricLabel} ${formatVND(
          byIncome ? m.netIncome : m.totalAFYP
        )} (${m.contractCount} HĐ)`
    );
    const displayText = `Top ${displayList.length} ${scopeLabel} có ${metricLabel.toLowerCase()} cao nhất ${periodLabel}:\n• ${lines.join('\n• ')}`;

    const spokenTop = displayList
      .map(
        (m, idx) =>
          `Hạng ${idx + 1} là ${m.name} với ${formatVND(byIncome ? m.netIncome : m.totalAFYP)}`
      )
      .join('. ');
    const spokenRaw = `Top ${scopeLabel} ${byIncome ? 'thu nhập' : 'doanh số'} cao nhất ${periodLabel}. ${spokenTop}.`;

    return {
      intent: 'top_ranking',
      period,
      periodLabel,
      displayText,
      spokenText: normalizeTextForSpeech(spokenRaw),
      cards: displayList.map((m, idx) => ({
        label: `Hạng ${idx + 1} • ${m.name}`,
        value: formatVND(byIncome ? m.netIncome : m.totalAFYP),
        sublabel: `${m.agentCode} • ${m.contractCount} HĐ • Net ${formatMillion(m.netIncome)}`,
        tone: idx === 0 ? 'gold' : idx === 1 ? 'blue' : 'navy',
      })),
    };
  }

  // =========================================================================
  // NHÓM (3): TIẾN ĐỘ MỐC THƯỞNG & KHOẢNG CÁCH CÒN THIẾU
  // =========================================================================
  if (
    /(moc\s*thuong|\bmoc\b|con\s*thieu|thieu\s*bao\s*nhieu|len\s*bac|gan\s*dat|tien\s*do|can\s*moc|cham\s*moc|dat\s*memo)/i.test(
      folded
    )
  ) {
    if (matchedMember) {
      const gaps: Array<{ title: string; gapText: string; rewardText: string; currentText: string; targetText: string }> = [];
      for (const p of matchedMember.policyBonusItems) {
        if (p.status !== 'achieved' && p.progress) {
          gaps.push({
            title: p.label,
            gapText: p.progress.gapText,
            rewardText: p.progress.rewardText || 'Mở khóa thưởng chính sách',
            currentText: p.progress.currentText,
            targetText: p.progress.targetText,
          });
        }
      }
      for (const ep of matchedMember.extraPolicyMilestones) {
        gaps.push({
          title: ep.label,
          gapText: ep.gapText,
          rewardText: ep.rewardText || 'Mốc thăng tiến / chính sách',
          currentText: ep.currentText,
          targetText: ep.targetText,
        });
      }
      for (const mm of matchedMember.memoItems) {
        if (!mm.achieved && mm.progress) {
          gaps.push({
            title: mm.memoName,
            gapText: mm.progress.gapText,
            rewardText: mm.progress.rewardText || 'Đạt thưởng Memo',
            currentText: mm.progress.currentText,
            targetText: mm.progress.targetText,
          });
        }
      }

      const topGaps = gaps.slice(0, 4);
      if (topGaps.length === 0) {
        const msg = `${matchedMember.name} (${periodLabel}) hiện không còn mốc cận ngưỡng nào chưa hoàn thành.`;
        return {
          intent: 'milestones',
          period,
          periodLabel,
          displayText: msg,
          spokenText: normalizeTextForSpeech(msg),
          cards: buildMemberCards(matchedMember),
        };
      }

      const displayText = `Các mốc thưởng & Memo tiếp theo của ${matchedMember.name} (${periodLabel}):\n• ${topGaps
        .map((g) => `${g.title}: ${g.gapText} (${g.rewardText})`)
        .join('\n• ')}`;
      const spokenRaw = `${matchedMember.name} trong ${periodLabel} có ${topGaps.length} mốc cần chú ý. Gần nhất là ${topGaps[0].title}, ${topGaps[0].gapText}.`;

      return {
        intent: 'milestones',
        period,
        periodLabel,
        displayText,
        spokenText: normalizeTextForSpeech(spokenRaw),
        cards: topGaps.map((g) => ({
          label: g.title,
          value: `${g.currentText} / ${g.targetText}`,
          sublabel: g.gapText,
          tone: 'gold',
        })),
      };
    }

    const allMilestones = buildAllMilestones(
      baseSummary.evaluatedState,
      baseSummary.evaluation
    ).slice(0, 4);

    if (allMilestones.length === 0) {
      const msg = `Toàn Ban trong ${periodLabel} chưa ghi nhận mốc cận ngưỡng nổi bật nào.`;
      return {
        intent: 'milestones',
        period,
        periodLabel,
        displayText: msg,
        spokenText: normalizeTextForSpeech(msg),
        cards: [],
      };
    }

    const displayText = `Top ${allMilestones.length} mốc thưởng & Memo toàn Ban đang cận ngưỡng (${periodLabel}):\n• ${allMilestones
      .map((al) => `[${al.role}] ${al.memberName} — ${al.title}: ${al.gapText}`)
      .join('\n• ')}`;
    const spokenRaw = `Trong ${periodLabel}, toàn Ban có ${allMilestones.length} mốc thưởng cận ngưỡng nổi bật. Sát nhất là ${allMilestones[0].memberName}, ${allMilestones[0].gapText}, để ${allMilestones[0].rewardText}.`;

    return {
      intent: 'milestones',
      period,
      periodLabel,
      displayText,
      spokenText: normalizeTextForSpeech(spokenRaw),
      cards: allMilestones.map((al) => ({
        label: `[${al.role}] ${al.memberName}`,
        value: al.gapText,
        sublabel: al.title,
        tone: al.severity === 'high' ? 'gold' : 'blue',
      })),
    };
  }

  // =========================================================================
  // NHÓM (2): TỔNG QUAN TOÀN BAN THEO THÁNG
  // =========================================================================
  if (
    /(toan\s*ban|ca\s*ban|tong\s*quan|tong\s*thu\s*nhap|tong\s*thuc\s*linh|tong\s*doanh\s*so|tong\s*thuong|tinh\s*hinh\s*ban|bao\s*cao\s*thang)/i.test(
      folded
    )
  ) {
    const k = baseSummary.kpiTotals;
    const displayText = `Tổng quan toàn Ban Nguyễn Văn Bình (${periodLabel}): ${k.totalContracts} hợp đồng, tổng doanh số AFYP ${formatVND(k.totalAFYP)}. Tổng Hoa hồng & Chính sách ${formatVND(k.totalCommissionAndPolicy)}, Tổng Thưởng Memo ${formatVND(k.totalMemoCash)}, Tổng Khấu trừ -${formatVND(k.totalDeductions)}. Tổng Thực lĩnh toàn Ban: ${formatVND(k.totalNet)}.`;
    const spokenRaw = `Tổng quan toàn Ban trong ${periodLabel}: đạt ${k.totalContracts} hợp đồng với doanh số quy năm ${formatVND(k.totalAFYP)}. Tổng thực lĩnh toàn Ban là ${formatVND(k.totalNet)}, trong đó hoa hồng và chính sách ${formatVND(k.totalCommissionAndPolicy)}, thưởng memo ${formatVND(k.totalMemoCash)}.`;

    return {
      intent: 'ban_overview',
      period,
      periodLabel,
      displayText,
      spokenText: normalizeTextForSpeech(spokenRaw),
      cards: [
        {
          label: 'Tổng Thực lĩnh toàn Ban',
          value: formatVND(k.totalNet),
          sublabel: `${baseSummary.members.length} thành viên • Gross ${formatMillion(k.totalGross)}`,
          tone: 'emerald',
        },
        {
          label: 'Hoa hồng & Chính sách',
          value: formatVND(k.totalCommissionAndPolicy),
          sublabel: 'CV 3996 / 3998 / 3999',
          tone: 'blue',
        },
        {
          label: 'Thưởng Memo / Thi đua',
          value: formatVND(k.totalMemoCash),
          sublabel: 'Tổng toàn Ban đạt trong kỳ',
          tone: 'gold',
        },
        {
          label: 'Doanh số AFYP toàn Ban',
          value: formatVND(k.totalAFYP),
          sublabel: `${k.totalContracts} HĐ • Khấu trừ -${formatMillion(k.totalDeductions)}`,
          tone: 'navy',
        },
      ],
    };
  }

  // =========================================================================
  // NHÓM (1): THU NHẬP CỦA TRƯỞNG BAN HOẶC THÀNH VIÊN CỤ THỂ
  // =========================================================================
  if (matchedMember) {
    const m = matchedMember;
    const displayText = `${ROLE_VI_NAME[m.role]} ${m.name} (${m.agentCode}) trong ${periodLabel}: Đạt ${m.contractCount} hợp đồng, Doanh số AFYP ${formatVND(m.totalAFYP)}. Hoa hồng & Chính sách ${formatVND(m.commissionAndPolicyTotal)}, Thưởng Memo ${formatVND(m.memoCashTotal)} (${m.achievedMemoCount} chương trình đạt), Khấu trừ ${m.deductionLabel} -${formatVND(m.deductionAmount)}. Thực lĩnh cuối cùng: ${formatVND(m.netIncome)}.`;
    const spokenRaw = `${periodLabel}, ${ROLE_VI_NAME[m.role]} ${m.name} đạt doanh số quy năm ${formatVND(m.totalAFYP)} với ${m.contractCount} hợp đồng. Thực lĩnh là ${formatVND(m.netIncome)}, gồm hoa hồng và chính sách ${formatVND(m.commissionAndPolicyTotal)}, thưởng memo ${formatVND(m.memoCashTotal)}.`;

    return {
      intent: 'member_income',
      period,
      periodLabel,
      displayText,
      spokenText: normalizeTextForSpeech(spokenRaw),
      cards: buildMemberCards(m),
    };
  }

  return null;
}

/**
 * Xây dựng bản tóm tắt JSON số liệu thật để gửi kèm lên Gemini API khi fallback.
 */
function buildGeminiContextPayload(state: SystemState, period: string) {
  const summary = computeBanIncomeBreakdown(state, { period, mode: 'actual' });
  const topMilestones = buildAllMilestones(summary.evaluatedState, summary.evaluation)
    .slice(0, 6)
    .map((al) => ({
      role: al.role,
      memberName: al.memberName,
      title: al.title,
      gapText: al.gapText,
      rewardText: al.rewardText,
    }));

  return {
    period: summary.period,
    periodLabel: summary.periodLabel,
    banKpiTotalsVND: summary.kpiTotals,
    members: summary.members.map((m) => ({
      name: m.name,
      agentCode: m.agentCode,
      role: m.role,
      group: m.groupLabel,
      contracts: m.contractCount,
      afyp: m.totalAFYP,
      ip: m.totalIP,
      commissionAndPolicy: m.commissionAndPolicyTotal,
      memoCash: m.memoCashTotal,
      achievedMemos: m.achievedMemoCount,
      deduction: m.deductionAmount,
      netIncome: m.netIncome,
    })),
    topNearMilestones: topMilestones,
  };
}

/**
 * Định tuyến câu hỏi giọng nói đầy đủ: ưu tiên 100% offline qua routeVoiceQueryLocal,
 * nếu không khớp mẫu cục bộ và đã có Gemini API Key thì gọi Gemini Flash kèm JSON số liệu thật.
 */
export async function routeVoiceQuery(
  rawQuery: string,
  state: SystemState,
  options?: { allowGemini?: boolean; fetchImpl?: typeof fetch }
): Promise<VoiceQueryResponse> {
  const local = routeVoiceQueryLocal(rawQuery, state);
  if (local) return local;

  const period = extractPeriodFromQuery(rawQuery, state);
  const [yStr, mStr] = period.split('-');
  const periodLabel = formatMonthYearVN(
    Number(yStr) || state.settings.evalYear,
    Number(mStr) || state.settings.evalMonth
  );

  const apiKey = state.settings.geminiApiKey?.trim();
  const fetchFn = options?.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

  if (options?.allowGemini !== false && apiKey && fetchFn) {
    try {
      const contextJson = buildGeminiContextPayload(state, period);
      const model = state.settings.geminiModel || 'gemini-2.5-flash';
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const prompt = [
        'Bạn là Trợ lý Giọng nói Tiếng Việt của ứng dụng BVNT Income Pro V2 (Bảo Việt Nhân Thọ).',
        'CHỈ ĐƯỢC SỬ DỤNG số liệu chính xác có trong JSON dưới đây để trả lời. Tuyệt đối không bịa số liệu.',
        'Nếu JSON không có thông tin cần tìm, hãy nói rõ là dữ liệu hiện tại chưa có thông tin đó.',
        'Trả lời tự nhiên, ngắn gọn tối đa 3–4 câu bằng Tiếng Việt, không dùng Markdown phức tạp.',
        `DỮ LIỆU THẬT (${periodLabel}):`,
        JSON.stringify(contextJson),
        `CÂU HỎI CỦA NGƯỜI DÙNG: ${rawQuery}`,
      ].join('\n\n');

      const resp = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2 },
        }),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const answer = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (answer) {
          return {
            intent: 'gemini_fallback',
            period,
            periodLabel,
            displayText: answer,
            spokenText: normalizeTextForSpeech(answer),
            cards: [],
            usedGemini: true,
          };
        }
      }
    } catch {
      // Rơi xuống hướng dẫn offline nếu mất mạng hoặc lỗi API
    }
  }

  const helpText = apiKey
    ? `Tôi chưa nhận diện rõ ý câu hỏi trong ${periodLabel}. Bạn có thể hỏi theo mẫu: "Tổng thu nhập toàn Ban tháng 11", "Tháng 11 Lê Minh Đức thực lĩnh bao nhiêu?", "Ai có doanh số cao nhất tháng?", "Các mốc thưởng gần đạt nhất", hoặc "Nếu tháng này làm 50 triệu và 3 hợp đồng thì thực lĩnh bao nhiêu?".`
    : `Câu hỏi này chưa khớp mẫu tra cứu offline trong ${periodLabel}. Bạn có thể hỏi: "Tổng thu nhập toàn Ban tháng 11", "Tháng 11 Lê Minh Đức thực lĩnh bao nhiêu?", "Ai có doanh số cao nhất tháng?", "Các mốc thưởng gần đạt nhất", "Nếu làm 50 triệu và 3 hợp đồng thì thực lĩnh bao nhiêu?" — hoặc nhập Gemini API Key trong Cài đặt để hỏi đáp tự do bằng AI.`;

  return {
    intent: 'help_fallback',
    period,
    periodLabel,
    displayText: helpText,
    spokenText: normalizeTextForSpeech(helpText),
    cards: [],
  };
}

/**
 * Chuyển đổi đoạn ghi âm (Audio Base64) sang văn bản Tiếng Việt thông qua Gemini API
 * (dùng làm fallback khi Electron Desktop / trình duyệt không hỗ trợ SpeechRecognition).
 */
export async function transcribeAudioWithGemini(
  audioBase64: string,
  mimeType: string,
  apiKey: string,
  model = 'gemini-2.5-flash',
  fetchImpl?: typeof fetch
): Promise<string> {
  const fetchFn = fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) {
    throw new Error('Môi trường hiện tại không hỗ trợ gửi yêu cầu mạng.');
  }
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Chưa cấu hình Gemini API Key.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model || 'gemini-2.5-flash'
  )}:generateContent?key=${encodeURIComponent(cleanKey)}`;

  const resp = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: 'Hãy nghe đoạn âm thanh tiếng Việt sau và chép lại CHÍNH XÁC nguyên văn câu nói của người dùng (liên quan đến bảo hiểm Bảo Việt Nhân Thọ, doanh số AFYP, IP, TVV, PUM, UM, BM, hợp đồng). Chỉ trả về đúng nội dung câu nói, không thêm lời giải thích hay dấu ngoặc kép.',
            },
            {
              inlineData: {
                mimeType: mimeType || 'audio/webm',
                data: audioBase64,
              },
            },
          ],
        },
      ],
      generationConfig: { temperature: 0.0 },
    }),
  });

  if (!resp.ok) {
    throw new Error(`Lỗi Gemini STT (${resp.status}). Vui lòng kiểm tra lại API Key.`);
  }

  const data = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const transcript = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
  return transcript;
}
