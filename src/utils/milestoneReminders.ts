import {
  AppSettings,
  BmCalculationResult,
  MemoProgram,
  MilestoneReminder,
  PumCalculationResult,
  SystemEvaluation,
  SystemState,
  TvvCalculationResult,
  UmCalculationResult,
} from '../types/bvnt';
import { formatMillion, formatVND } from './format';

/**
 * Kiểm tra xem một Memo có hiệu lực trong kỳ đang xét hay không
 */
export function isMemoActiveForPeriod(memo: MemoProgram, settings: AppSettings): boolean {
  if (!memo.enabled) return false;
  if (!memo.applicablePeriod) return true;
  const period = `${settings.evalYear}-${String(settings.evalMonth).padStart(2, '0')}`;
  const ap = memo.applicablePeriod.trim();
  if (ap === period) return true;
  if (ap.includes('..')) {
    const [start, end] = ap.split('..').map((s) => s.trim());
    const endFull = end.length === 2 ? `${start.slice(0, 5)}${end}` : end;
    return period >= start && period <= endFull;
  }
  if (ap.includes('-Q')) {
    const [yStr, qStr] = ap.split('-Q');
    const q = Number(qStr);
    const curQ = Math.ceil(settings.evalMonth / 3);
    return Number(yStr) === settings.evalYear && q === curQ;
  }
  return true;
}

/**
 * Xây dựng danh sách Thẻ Nhắc nhở Mốc thưởng & Memo tiếp theo cho Tư vấn viên (TVV)
 */
export function buildTvvMilestones(
  res: TvvCalculationResult,
  memos: MemoProgram[],
  settings: AppSettings
): MilestoneReminder[] {
  const list: MilestoneReminder[] = [];
  const tvv = res.tvv;
  const avgFycRate = res.totalIP > 0 ? res.fyc / res.totalIP : 0.3;

  // 1. Thưởng Tháng TVV mới (12.000.000 đ)
  if (res.isNewAgent && res.totalIP < 12_000_000) {
    const target = 12_000_000;
    const gap = target - res.totalIP;
    const reward = res.tenureMonth <= 3 || tvv.completedAS1 ? 1_000_000 : 500_000;
    list.push({
      id: `tvv-new-month-${tvv.id}`,
      role: 'TVV',
      memberId: tvv.id,
      memberName: tvv.name,
      title: `Thưởng Tháng TVVm (Mốc 12,0 trđ IP)`,
      current: res.totalIP,
      target,
      gap,
      unit: 'vnd',
      gapText: `Còn thiếu ${formatVND(gap)} IP (${formatMillion(gap)})`,
      rewardText: `Nhận ngay +${formatVND(reward)} Thưởng Tháng TVVm & mở khóa chuẩn HĐC`,
      rewardEstimate: reward,
      source: 'policy',
      severity: gap <= 4_000_000 ? 'high' : 'medium',
    });
  }

  // 2. Thưởng Vượt chặng (50.000.000 đ) & Xuất phát nhanh Chặng 1 (100.000.000 đ)
  if (res.isNewAgent && !tvv.isRehired) {
    if (res.stageTotalIP < 50_000_000) {
      const target = 50_000_000;
      const gap = target - res.stageTotalIP;
      const reward = res.stageIndex === 1 || tvv.completedAS1 ? 3_000_000 : 1_500_000;
      list.push({
        id: `tvv-stage-50m-${tvv.id}`,
        role: 'TVV',
        memberId: tvv.id,
        memberName: tvv.name,
        title: `Thưởng Vượt chặng ${res.stageIndex} (Mốc 50,0 trđ IP chặng)`,
        current: res.stageTotalIP,
        target,
        gap,
        unit: 'vnd',
        gapText: `Còn thiếu ${formatVND(gap)} IP lũy kế chặng (${formatMillion(gap)})`,
        rewardText: `Nhận thêm +${formatVND(reward)} Thưởng Vượt chặng ${res.stageIndex}`,
        rewardEstimate: reward,
        source: 'policy',
        severity: gap <= 15_000_000 ? 'high' : 'medium',
      });
    } else if (res.stageIndex === 1 && res.stageTotalIP < 100_000_000) {
      const target = 100_000_000;
      const gap = target - res.stageTotalIP;
      const reward = 3_000_000;
      list.push({
        id: `tvv-faststart-100m-${tvv.id}`,
        role: 'TVV',
        memberId: tvv.id,
        memberName: tvv.name,
        title: `Thưởng Xuất phát nhanh Chặng 1 (Mốc 100,0 trđ IP chặng)`,
        current: res.stageTotalIP,
        target,
        gap,
        unit: 'vnd',
        gapText: `Còn thiếu ${formatVND(gap)} IP lũy kế Chặng 1 (${formatMillion(gap)})`,
        rewardText: `Nhận thêm +${formatVND(reward)} Thưởng Xuất phát nhanh (Tổng thưởng chặng 6.000.000 đ)`,
        rewardEstimate: reward,
        source: 'policy',
        severity: gap <= 25_000_000 ? 'high' : 'medium',
      });
    }
  }

  // 3. Thưởng Năng suất Tháng (12tr -> 10%, 24tr -> 15%, 50tr -> 18% FYC)
  const prodTiers = [
    { target: 12_000_000, rate: 0.1, label: '10% FYC (Mốc 12,0 trđ IP)' },
    { target: 24_000_000, rate: 0.15, label: '15% FYC (Mốc 24,0 trđ IP)' },
    { target: 50_000_000, rate: 0.18, label: '18% FYC (Mốc 50,0 trđ IP)' },
  ];
  const nextProd = prodTiers.find((t) => res.totalIP < t.target);
  if (nextProd) {
    const gap = nextProd.target - res.totalIP;
    const estFycAtTarget = res.fyc + Math.round(gap * avgFycRate);
    const totalProdAtTarget = Math.round(estFycAtTarget * nextProd.rate);
    const incReward = Math.max(0, totalProdAtTarget - res.monthlyProductivityBonus);
    const activeNote = tvv.activePrevMonth
      ? ''
      : ' (Lưu ý: cần đạt ĐK hoạt động tháng liền trước >= 3tr IP)';
    list.push({
      id: `tvv-prod-${nextProd.target}-${tvv.id}`,
      role: 'TVV',
      memberId: tvv.id,
      memberName: tvv.name,
      title: `Thưởng Năng suất tháng — ${nextProd.label}`,
      current: res.totalIP,
      target: nextProd.target,
      gap,
      unit: 'vnd',
      gapText: `Còn thiếu ${formatVND(gap)} IP (${formatMillion(gap)})`,
      rewardText: `Nhận thêm ước tính +${formatVND(incReward)} (Tổng thưởng NS ~${formatVND(totalProdAtTarget)})${activeNote}`,
      rewardEstimate: incReward,
      source: 'policy',
      severity: gap <= 10_000_000 ? 'high' : 'medium',
    });
  }

  // 4. Thưởng Quý TVV (24 / 60 / 90 / 150 / 250 / 350 / 500 trđ FYP Quý)
  const qTiers = [
    { target: 24_000_000, rate: 0.08 },
    { target: 60_000_000, rate: 0.1 },
    { target: 90_000_000, rate: 0.13 },
    { target: 150_000_000, rate: 0.15 },
    { target: 250_000_000, rate: 0.18 },
    { target: 350_000_000, rate: 0.2 },
    { target: 500_000_000, rate: 0.25 },
  ];
  const nextQ = qTiers.find((t) => res.quarterFypQualified < t.target);
  if (nextQ) {
    const gap = nextQ.target - res.quarterFypQualified;
    const estQuarterFyc =
      Math.max(0, tvv.quarterPriorFYC || 0) + res.fyc + Math.round(gap * avgFycRate);
    const tltpMult = res.quarterTltpAdj > 0 ? res.quarterTltpAdj : 1;
    const totalQAtTarget = Math.round(estQuarterFyc * nextQ.rate * tltpMult);
    const incQ = Math.max(0, totalQAtTarget - res.quarterlyBonus);
    list.push({
      id: `tvv-quarter-${nextQ.target}-${tvv.id}`,
      role: 'TVV',
      memberId: tvv.id,
      memberName: tvv.name,
      title: `Thưởng Quý TVV — Mốc ${formatMillion(nextQ.target)} FYP Quý (${Math.round(nextQ.rate * 100)}% FYC)`,
      current: res.quarterFypQualified,
      target: nextQ.target,
      gap,
      unit: 'vnd',
      gapText: `Còn thiếu ${formatVND(gap)} FYP Quý (${formatMillion(gap)})`,
      rewardText: `Nhận thêm ước tính +${formatVND(incQ)} (Tổng thưởng Quý ~${formatVND(totalQAtTarget)})`,
      rewardEstimate: incQ,
      source: 'policy',
      severity: gap <= 12_000_000 ? 'high' : 'medium',
    });
  }

  // 5. Các chương trình Memo đang bật dành cho TVV
  const activeMemos = memos.filter(
    (m) =>
      isMemoActiveForPeriod(m, settings) &&
      (m.targets.includes('TVV') || (m.targets.includes('TVVm_MONTH') && res.isNewHiredInEvalMonth))
  );

  for (const memo of activeMemos) {
    // 5a. Memo cấu trúc Giải HĐ Di sản + Thưởng Đặc biệt (CV 3177 / CV 2856)
    if (memo.heritageConfig) {
      const hc = memo.heritageConfig;
      // Thưởng Đặc biệt theo Tổng IP tháng (vd: 40tr -> 4% IP, 60tr -> 6% IP)
      const sortedSpecial = [...hc.specialTiers].sort((a, b) => a.minThreshold - b.minThreshold);
      const reachedSpecial = [...sortedSpecial]
        .reverse()
        .find((t) => res.totalIP >= t.minThreshold);
      const currentSpecialCash = reachedSpecial
        ? reachedSpecial.rewardType === 'percent_ip'
          ? Math.round((res.totalIP * reachedSpecial.rewardValue) / 100)
          : reachedSpecial.rewardValue
        : 0;
      const nextSpecial = sortedSpecial.find((t) => res.totalIP < t.minThreshold);
      if (nextSpecial) {
        const gap = nextSpecial.minThreshold - res.totalIP;
        const targetCash =
          nextSpecial.rewardType === 'percent_ip'
            ? Math.round((nextSpecial.minThreshold * nextSpecial.rewardValue) / 100)
            : nextSpecial.rewardValue;
        const incCash = Math.max(0, targetCash - currentSpecialCash);
        const rateLabel =
          nextSpecial.rewardType === 'percent_ip'
            ? `${nextSpecial.rewardValue}% Tổng IP`
            : formatVND(nextSpecial.rewardValue);
        list.push({
          id: `tvv-memo-special-${memo.id}-${nextSpecial.minThreshold}-${tvv.id}`,
          role: 'TVV',
          memberId: tvv.id,
          memberName: tvv.name,
          title: `Memo ${memo.docNumber || memo.name} — Thưởng Đặc biệt mốc ${formatMillion(nextSpecial.minThreshold)} (${rateLabel})`,
          current: res.totalIP,
          target: nextSpecial.minThreshold,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} Tổng IP tháng (${formatMillion(gap)})`,
          rewardText: `Nhận thêm +${formatVND(incCash)} (Tổng thưởng Đặc biệt ${formatVND(targetCash)})`,
          rewardEstimate: incCash,
          source: 'memo',
          severity: gap <= 10_000_000 ? 'high' : 'medium',
        });
      }

      // Giải HĐ Di sản theo từng HĐ (18tr / 35tr / 50tr / 81tr)
      const sortedContractTiers = [...hc.contractTiers].sort((a, b) => a.minIP - b.minIP);
      const maxContractIp =
        tvv.contracts.length > 0 ? Math.max(...tvv.contracts.map((c) => c.ip || 0)) : 0;
      const prevQual = (tvv.prevMonthIP || 0) >= hc.prevMonthMinIP;
      const calcTierBonus = (tier: (typeof sortedContractTiers)[number]) =>
        tier.baseBonus +
        (res.isNewHiredInEvalMonth
          ? tier.newHireBonus
          : prevQual
            ? tier.prevActiveBonus
            : 0);

      const currentReachedCT = [...sortedContractTiers]
        .reverse()
        .find((t) => maxContractIp >= t.minIP);
      const currentCTCash = currentReachedCT ? calcTierBonus(currentReachedCT) : 0;
      const nextCT = sortedContractTiers.find((t) => maxContractIp < t.minIP);
      if (nextCT) {
        const gap = nextCT.minIP - maxContractIp;
        const targetCash = calcTierBonus(nextCT);
        const incCash = Math.max(0, targetCash - currentCTCash);
        list.push({
          id: `tvv-memo-heritage-contract-${memo.id}-${nextCT.minIP}-${tvv.id}`,
          role: 'TVV',
          memberId: tvv.id,
          memberName: tvv.name,
          title: `Memo ${memo.docNumber || memo.name} — Giải HĐ Di sản mốc ${formatMillion(nextCT.minIP)}/HĐ`,
          current: maxContractIp,
          target: nextCT.minIP,
          gap,
          unit: 'vnd',
          gapText:
            maxContractIp > 0
              ? `HĐ lớn nhất (${formatMillion(maxContractIp)}) còn thiếu ${formatVND(gap)} IP`
              : `Cần 01 HĐ đạt từ ${formatVND(nextCT.minIP)} IP`,
          rewardText: `Nhận thêm +${formatVND(incCash)} trên HĐ đạt mốc (Tổng ${formatVND(targetCash)}/HĐ)`,
          rewardEstimate: incCash,
          source: 'memo',
          severity: gap <= 6_000_000 ? 'high' : 'medium',
        });
      }
      continue;
    }

    // 5b. Memo Thúc đẩy Tuyển dụng & TVVm (CV 2784 — mốc 15.000.000 đ)
    if (memo.recruitmentDriveConfig && res.isNewAgent && res.tenureMonth <= 2) {
      const rc = memo.recruitmentDriveConfig;
      const cumIp = res.tenureMonth === 1 ? res.totalIP : (tvv.prevMonthIP || 0) + res.totalIP;
      if (cumIp < rc.minIP) {
        const gap = rc.minIP - cumIp;
        const reward = res.tenureMonth === 1 ? rc.sameMonthBonusTvv : rc.cumulativeBonusTvv;
        list.push({
          id: `tvv-memo-cv2784-${memo.id}-${tvv.id}`,
          role: 'TVV',
          memberId: tvv.id,
          memberName: tvv.name,
          title: `Memo ${memo.docNumber || memo.name} — TVVm đạt chuẩn ${formatMillion(rc.minIP)} IP`,
          current: cumIp,
          target: rc.minIP,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} IP (${formatMillion(gap)})`,
          rewardText: `Nhận thêm +${formatVND(reward)} cho TVVm (và thưởng tương ứng cho Người tuyển dụng)`,
          rewardEstimate: reward,
          source: 'memo',
          severity: gap <= 5_000_000 ? 'high' : 'medium',
        });
      }
      continue;
    }

    // 5c. Memo tùy chỉnh hoặc theo bậc Tổng IP / AFYP / HĐ
    if (memo.tiers && memo.tiers.length > 0 && memo.conditionType === 'total_ip') {
      const sorted = [...memo.tiers].sort((a, b) => a.minThreshold - b.minThreshold);
      const nextTier = sorted.find((t) => res.totalIP < t.minThreshold);
      if (nextTier) {
        const gap = nextTier.minThreshold - res.totalIP;
        const estReward =
          nextTier.rewardType === 'percent_ip'
            ? Math.round((nextTier.minThreshold * nextTier.rewardValue) / 100)
            : nextTier.rewardValue;
        list.push({
          id: `tvv-memo-generic-${memo.id}-${nextTier.minThreshold}-${tvv.id}`,
          role: 'TVV',
          memberId: tvv.id,
          memberName: tvv.name,
          title: `Memo ${memo.docNumber || memo.name} — Mốc ${formatMillion(nextTier.minThreshold)} IP`,
          current: res.totalIP,
          target: nextTier.minThreshold,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} IP (${formatMillion(gap)})`,
          rewardText: nextTier.giftLabel
            ? `Nhận ${nextTier.giftLabel}${estReward > 0 ? ` + ${formatVND(estReward)}` : ''}`
            : `Nhận thưởng +${formatVND(estReward)}`,
          rewardEstimate: estReward,
          source: 'memo',
          severity: gap <= 8_000_000 ? 'high' : 'medium',
        });
      }
    }
  }

  return list;
}

/**
 * Xây dựng danh sách Thẻ Nhắc nhở Mốc thưởng cho Tiền Trưởng nhóm (PUM)
 */
export function buildPumMilestones(res: PumCalculationResult): MilestoneReminder[] {
  const list: MilestoneReminder[] = [];
  const pum = res.pum;

  // 1. Thưởng Vượt trội PUM (35tr & 2 TVVm HĐC -> 3tr | 45tr & 3 TVVm HĐC -> 5tr)
  if (res.excellenceBonus < 3_000_000) {
    const fypGap = Math.max(0, 35_000_000 - res.recruitedNewFYP);
    const hdcGap = Math.max(0, 2 - res.recruitedNewHdcCount);
    const parts: string[] = [];
    if (fypGap > 0) parts.push(`${formatVND(fypGap)} FYP TVVm trực tiếp`);
    if (hdcGap > 0) parts.push(`${hdcGap} TVVm đạt chuẩn HĐC (>= 12tr)`);
    list.push({
      id: `pum-exc-35m-${pum.id}`,
      role: 'PUM',
      memberId: pum.id,
      memberName: pum.name,
      title: `Thưởng Vượt trội PUM — Bậc 1 (35,0 trđ FYP & 2 TVVm HĐC)`,
      current: res.recruitedNewFYP,
      target: 35_000_000,
      gap: fypGap > 0 ? fypGap : hdcGap,
      unit: fypGap > 0 ? 'vnd' : 'count',
      gapText: `Còn thiếu ${parts.join(' và ')}`,
      rewardText: `Nhận ngay +${formatVND(3_000_000)} Thưởng Vượt trội PUM`,
      rewardEstimate: 3_000_000,
      source: 'policy',
      severity: fypGap <= 10_000_000 ? 'high' : 'medium',
    });
  } else if (res.excellenceBonus < 5_000_000) {
    const fypGap = Math.max(0, 45_000_000 - res.recruitedNewFYP);
    const hdcGap = Math.max(0, 3 - res.recruitedNewHdcCount);
    const parts: string[] = [];
    if (fypGap > 0) parts.push(`${formatVND(fypGap)} FYP TVVm trực tiếp`);
    if (hdcGap > 0) parts.push(`${hdcGap} TVVm đạt chuẩn HĐC (>= 12tr)`);
    list.push({
      id: `pum-exc-45m-${pum.id}`,
      role: 'PUM',
      memberId: pum.id,
      memberName: pum.name,
      title: `Thưởng Vượt trội PUM — Bậc 2 (45,0 trđ FYP & 3 TVVm HĐC)`,
      current: res.recruitedNewFYP,
      target: 45_000_000,
      gap: fypGap > 0 ? fypGap : hdcGap,
      unit: fypGap > 0 ? 'vnd' : 'count',
      gapText: `Còn thiếu ${parts.join(' và ')}`,
      rewardText: `Nhận thêm +${formatVND(2_000_000)} (Nâng Thưởng Vượt trội từ 3tr lên 5.000.000 đ)`,
      rewardEstimate: 2_000_000,
      source: 'policy',
      severity: fypGap <= 10_000_000 ? 'high' : 'medium',
    });
  }

  // 2. Tuyển ngang PUM (CV 3481) — Mốc 100% và 130% FYP
  if (pum.managerType === 'lateral' && res.lateralTargetFYP > 0) {
    if (res.teamTotalFYP < res.lateralTargetFYP) {
      const gap = res.lateralTargetFYP - res.teamTotalFYP;
      list.push({
        id: `pum-lat-100-${pum.id}`,
        role: 'PUM',
        memberId: pum.id,
        memberName: pum.name,
        title: `Hỗ trợ Tuyển ngang PUM (CV 3481) — Mốc 100% Chỉ tiêu FYP (${formatMillion(res.lateralTargetFYP)})`,
        current: res.teamTotalFYP,
        target: res.lateralTargetFYP,
        gap,
        unit: 'vnd',
        gapText: `Còn thiếu ${formatVND(gap)} FYP nhóm (${formatMillion(gap)})`,
        rewardText: `Nhận 100% Thù lao hiệu quả (ii) chương trình Tuyển ngang PUM`,
        rewardEstimate: 2_000_000,
        source: 'policy',
        severity: 'high',
      });
    } else {
      const target130 = Math.round(res.lateralTargetFYP * 1.3);
      if (res.teamTotalFYP < target130) {
        const gap = target130 - res.teamTotalFYP;
        const inc = Math.round(res.lateralBonusII * 0.2);
        list.push({
          id: `pum-lat-130-${pum.id}`,
          role: 'PUM',
          memberId: pum.id,
          memberName: pum.name,
          title: `Hỗ trợ Tuyển ngang PUM (CV 3481) — Mốc 130% FYP kịch trần hệ số 120%`,
          current: res.teamTotalFYP,
          target: target130,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} FYP nhóm để đạt mốc 130% (${formatMillion(target130)})`,
          rewardText: `Nhận thêm +20% Thù lao hiệu quả (ii) (+${formatVND(Math.max(500_000, inc))})`,
          rewardEstimate: Math.max(500_000, inc),
          source: 'policy',
          severity: 'medium',
        });
      }
    }
  }

  return list;
}

/**
 * Xây dựng danh sách Thẻ Nhắc nhở Mốc thưởng & Memo tiếp theo cho Trưởng nhóm (UM)
 */
export function buildUmMilestones(
  res: UmCalculationResult,
  memos: MemoProgram[],
  settings: AppSettings
): MilestoneReminder[] {
  const list: MilestoneReminder[] = [];
  const um = res.um;
  const avgGroupFycRate = res.groupTotalFYP > 0 ? res.groupFycAdjusted / res.groupTotalFYP : 0.27;

  // 1. Thưởng PTKD-TN (50tr / 100tr / 200tr / 400tr & 2 / 3 / 5 lượt HĐC)
  const ptkdFypTiers = [50_000_000, 100_000_000, 200_000_000, 400_000_000];
  const nextPtkdFyp = ptkdFypTiers.find((t) => res.groupTotalFYP < t);
  if (nextPtkdFyp) {
    const gap = nextPtkdFyp - res.groupTotalFYP;
    const targetRate =
      nextPtkdFyp >= 400_000_000
        ? 0.42
        : nextPtkdFyp >= 200_000_000
          ? 0.36
          : nextPtkdFyp >= 100_000_000
            ? 0.3
            : 0.24;
    const estFycAtTarget = res.groupFycAdjusted + Math.round(gap * avgGroupFycRate);
    const estPtkdAtTarget = Math.round(estFycAtTarget * targetRate);
    const incReward = Math.max(0, estPtkdAtTarget - res.ptkdBonus);
    list.push({
      id: `um-ptkd-fyp-${nextPtkdFyp}-${um.id}`,
      role: 'UM',
      memberId: um.id,
      memberName: um.name,
      title: `Thưởng PTKD-TN — Mốc ${formatMillion(nextPtkdFyp)} FYP nhóm (tối đa ${Math.round(targetRate * 100)}% FYC)`,
      current: res.groupTotalFYP,
      target: nextPtkdFyp,
      gap,
      unit: 'vnd',
      gapText: `Còn thiếu ${formatVND(gap)} FYP nhóm (${formatMillion(gap)})`,
      rewardText: `Nhận thêm ước tính +${formatVND(incReward)} Thưởng PTKD-TN (Tổng ~${formatVND(estPtkdAtTarget)})`,
      rewardEstimate: incReward,
      source: 'policy',
      severity: gap <= 25_000_000 ? 'high' : 'medium',
    });
  }

  // Nhắc nhở lượt HĐC nhóm cho PTKD-TN (2 / 3 / 5 lượt HĐC)
  const hdcTiers = [2, 3, 5];
  const nextHdc = hdcTiers.find((h) => res.groupStandardActiveCount < h);
  if (nextHdc && res.groupTotalFYP >= 50_000_000) {
    const gapHdc = nextHdc - res.groupStandardActiveCount;
    const extraReward = Math.round(res.groupFycAdjusted * 0.04);
    list.push({
      id: `um-ptkd-hdc-${nextHdc}-${um.id}`,
      role: 'UM',
      memberId: um.id,
      memberName: um.name,
      title: `Thưởng PTKD-TN — Mốc ${nextHdc} lượt TVV đạt chuẩn HĐC (>= 12tr IP)`,
      current: res.groupStandardActiveCount,
      target: nextHdc,
      gap: gapHdc,
      unit: 'count',
      gapText: `Còn thiếu ${gapHdc} lượt TVV đạt chuẩn HĐC trong nhóm`,
      rewardText: `Mở khóa bậc tỷ lệ PTKD-TN cao hơn (+${formatVND(extraReward)} ước tính)`,
      rewardEstimate: extraReward,
      source: 'policy',
      severity: 'high',
    });
  }

  // 2. Thưởng Quý-TN (150tr -> 9%, 270tr -> 14%, 450tr -> 18%, 600tr -> 22%)
  const qUmTiers = [
    { target: 150_000_000, rate: 0.09 },
    { target: 270_000_000, rate: 0.14 },
    { target: 450_000_000, rate: 0.18 },
    { target: 600_000_000, rate: 0.22 },
  ];
  const nextUmQ = qUmTiers.find((t) => res.quarterGroupFYP < t.target);
  if (nextUmQ) {
    const gap = nextUmQ.target - res.quarterGroupFYP;
    const estQFyc = res.quarterGroupFYC + Math.round(gap * avgGroupFycRate);
    const estQBonus = Math.round(estQFyc * nextUmQ.rate * (res.quarterTltpAdj || 1));
    const incQ = Math.max(0, estQBonus - res.quarterlyBonus);
    list.push({
      id: `um-quarter-${nextUmQ.target}-${um.id}`,
      role: 'UM',
      memberId: um.id,
      memberName: um.name,
      title: `Thưởng Quý-TN — Mốc ${formatMillion(nextUmQ.target)} FYP Quý (${Math.round(nextUmQ.rate * 100)}% FYC Quý)`,
      current: res.quarterGroupFYP,
      target: nextUmQ.target,
      gap,
      unit: 'vnd',
      gapText: `Còn thiếu ${formatVND(gap)} FYP Quý nhóm (${formatMillion(gap)})`,
      rewardText: `Nhận thêm ước tính +${formatVND(incQ)} (Tổng Thưởng Quý-TN ~${formatVND(estQBonus)})`,
      rewardEstimate: incQ,
      source: 'policy',
      severity: gap <= 40_000_000 ? 'high' : 'medium',
    });
  }

  // 3. Tuyển ngang UM (CV 3482) — Mốc 100% và 130% (kịch trần 120%)
  if (um.managerType === 'lateral' && res.lateralTargetFYP > 0) {
    if (res.groupTotalFYP < res.lateralTargetFYP) {
      const gap = res.lateralTargetFYP - res.groupTotalFYP;
      list.push({
        id: `um-lat-100-${um.id}`,
        role: 'UM',
        memberId: um.id,
        memberName: um.name,
        title: `Hỗ trợ Tuyển ngang TN (CV 3482) — Mốc 100% Chỉ tiêu FYP (${formatMillion(res.lateralTargetFYP)})`,
        current: res.groupTotalFYP,
        target: res.lateralTargetFYP,
        gap,
        unit: 'vnd',
        gapText: `Còn thiếu ${formatVND(gap)} FYP nhóm (${formatMillion(gap)})`,
        rewardText: `Đạt hệ số 100% Thù lao hiệu quả (ii) Tuyển ngang Trưởng nhóm`,
        rewardEstimate: 4_000_000,
        source: 'policy',
        severity: 'high',
      });
    } else {
      const target130 = Math.round(res.lateralTargetFYP * 1.3);
      if (res.groupTotalFYP < target130) {
        const gap = target130 - res.groupTotalFYP;
        const inc = Math.max(1_000_000, Math.round(res.lateralBonusII * 0.2));
        list.push({
          id: `um-lat-130-${um.id}`,
          role: 'UM',
          memberId: um.id,
          memberName: um.name,
          title: `Hỗ trợ Tuyển ngang TN (CV 3482) — Mốc 130% FYP kịch trần hệ số 120%`,
          current: res.groupTotalFYP,
          target: target130,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} FYP nhóm để đạt 130% chỉ tiêu (${formatMillion(target130)})`,
          rewardText: `Nhận thêm +20% Thù lao hiệu quả (ii) (+${formatVND(inc)})`,
          rewardEstimate: inc,
          source: 'policy',
          severity: 'medium',
        });
      }
    }
  }

  // 4. Memo Trưởng nhóm đang bật (CV 3176 / CV 2857 — Giải Quản lý đỉnh cao 100/200/300/450tr)
  const activeUmMemos = memos.filter(
    (m) => isMemoActiveForPeriod(m, settings) && m.targets.includes('UM')
  );
  for (const memo of activeUmMemos) {
    if (memo.forceDevPerTvvConfig) {
      const tiers = [...memo.forceDevPerTvvConfig.peakIpTiers].sort(
        (a, b) => a.minThreshold - b.minThreshold
      );
      const reached = [...tiers].reverse().find((t) => res.groupTotalIP >= t.minThreshold);
      const currentCash = reached
        ? reached.rewardType === 'percent_ip'
          ? Math.round((res.groupTotalIP * reached.rewardValue) / 100)
          : reached.rewardValue
        : 0;
      const nextTier = tiers.find((t) => res.groupTotalIP < t.minThreshold);
      if (nextTier) {
        const gap = nextTier.minThreshold - res.groupTotalIP;
        const targetCash =
          nextTier.rewardType === 'percent_ip'
            ? Math.round((nextTier.minThreshold * nextTier.rewardValue) / 100)
            : nextTier.rewardValue;
        const incCash = Math.max(0, targetCash - currentCash);
        list.push({
          id: `um-memo-peak-${memo.id}-${nextTier.minThreshold}-${um.id}`,
          role: 'UM',
          memberId: um.id,
          memberName: um.name,
          title: `Memo ${memo.docNumber || memo.name} — Giải Quản lý đỉnh cao TN mốc ${formatMillion(nextTier.minThreshold)} IP`,
          current: res.groupTotalIP,
          target: nextTier.minThreshold,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} IP nhóm (${formatMillion(gap)})`,
          rewardText: `Nhận thêm +${formatVND(incCash)} (Tổng giải QL đỉnh cao ${formatVND(targetCash)})`,
          rewardEstimate: incCash,
          source: 'memo',
          severity: gap <= 30_000_000 ? 'high' : 'medium',
        });
      }
    }
  }

  return list;
}

/**
 * Xây dựng danh sách Thẻ Nhắc nhở Mốc thưởng & Memo tiếp theo cho Trưởng ban (BM)
 */
export function buildBmMilestones(
  res: BmCalculationResult,
  memos: MemoProgram[],
  settings: AppSettings
): MilestoneReminder[] {
  const list: MilestoneReminder[] = [];
  const bm = res.bm;

  // 1. Thưởng Quý-TB (Mốc 750.000.000 đ FYP Quý toàn Ban)
  if (res.divisionQuarterFYP < 750_000_000) {
    const target = 750_000_000;
    const gap = target - res.divisionQuarterFYP;
    const estReward = Math.max(5_000_000, Math.round(res.ptkdIndirectSum * 0.4));
    list.push({
      id: `bm-quarter-750m-${bm.id}`,
      role: 'BM',
      memberId: bm.id,
      memberName: bm.name,
      title: `Thưởng Quý-TB — Mốc 750,0 trđ FYP Quý toàn Ban`,
      current: res.divisionQuarterFYP,
      target,
      gap,
      unit: 'vnd',
      gapText: `Còn thiếu ${formatVND(gap)} FYP Quý toàn Ban (${formatMillion(gap)})`,
      rewardText: `Mở khóa Thưởng Quý Trưởng ban (~+${formatVND(estReward)})`,
      rewardEstimate: estReward,
      source: 'policy',
      severity: gap <= 120_000_000 ? 'high' : 'medium',
    });
  }

  // 2. Thưởng PTKD-TB theo số nhóm gián tiếp đạt >= 2 HĐC (2 -> 75%, 3 -> 90%, 5 -> 100%)
  const groupTiers = [
    { count: 2, rate: 0.75 },
    { count: 3, rate: 0.9 },
    { count: 5, rate: 1.0 },
  ];
  const nextGroupTier = groupTiers.find((t) => res.qualifiedIndirectGroupsCount < t.count);
  if (nextGroupTier && res.ptkdIndirectSum > 0) {
    const gap = nextGroupTier.count - res.qualifiedIndirectGroupsCount;
    const targetBonus = Math.round(res.ptkdIndirectSum * nextGroupTier.rate);
    const incBonus = Math.max(0, targetBonus - res.ptkdBmBonus);
    list.push({
      id: `bm-ptkd-groups-${nextGroupTier.count}-${bm.id}`,
      role: 'BM',
      memberId: bm.id,
      memberName: bm.name,
      title: `Thưởng PTKD-TB — Mốc ${nextGroupTier.count} Nhóm trực thuộc đạt >= 2 HĐC (${Math.round(nextGroupTier.rate * 100)}%)`,
      current: res.qualifiedIndirectGroupsCount,
      target: nextGroupTier.count,
      gap,
      unit: 'count',
      gapText: `Còn thiếu ${gap} Nhóm trực thuộc đạt >= 2 TVV chuẩn HĐC`,
      rewardText: `Nhận thêm +${formatVND(incBonus)} Thưởng PTKD-TB (Tổng ${formatVND(targetBonus)})`,
      rewardEstimate: incBonus,
      source: 'policy',
      severity: 'high',
    });
  }

  // 3. Tuyển ngang BM (CV 3480) — Mốc 100% và 130% FYP (kịch trần hệ số 120%)
  if (bm.managerType === 'lateral' && res.lateralTargetFYP > 0) {
    const actualHdc = res.divisionStandardActiveCount;
    if (actualHdc < res.lateralTargetHDC) {
      const gapHdc = res.lateralTargetHDC - actualHdc;
      list.push({
        id: `bm-lat-hdc-${bm.id}`,
        role: 'BM',
        memberId: bm.id,
        memberName: bm.name,
        title: `Tuyển ngang TB (CV 3480) — Mốc ${res.lateralTargetHDC} lượt HĐC toàn Ban`,
        current: actualHdc,
        target: res.lateralTargetHDC,
        gap: gapHdc,
        unit: 'count',
        gapText: `Còn thiếu ${gapHdc} lượt TVV đạt chuẩn HĐC (>= 12tr IP)`,
        rewardText: `Mở khóa Thù lao Tuyển dụng & Hoạt động (i) CV 3480`,
        rewardEstimate: 12_000_000,
        source: 'policy',
        severity: 'high',
      });
    }

    if (res.divisionTotalFYP < res.lateralTargetFYP) {
      const gap = res.lateralTargetFYP - res.divisionTotalFYP;
      list.push({
        id: `bm-lat-100-${bm.id}`,
        role: 'BM',
        memberId: bm.id,
        memberName: bm.name,
        title: `Tuyển ngang TB (CV 3480) — Mốc 100% Chỉ tiêu FYP Ban (${formatMillion(res.lateralTargetFYP)})`,
        current: res.divisionTotalFYP,
        target: res.lateralTargetFYP,
        gap,
        unit: 'vnd',
        gapText: `Còn thiếu ${formatVND(gap)} FYP toàn Ban (${formatMillion(gap)})`,
        rewardText: `Đạt hệ số 100% Thù lao hiệu quả (ii) Tuyển ngang Trưởng ban`,
        rewardEstimate: 15_000_000,
        source: 'policy',
        severity: 'high',
      });
    } else {
      const target130 = Math.round(res.lateralTargetFYP * 1.3);
      if (res.divisionTotalFYP < target130) {
        const gap = target130 - res.divisionTotalFYP;
        const inc = Math.max(3_000_000, Math.round(res.lateralBonusII * 0.2));
        list.push({
          id: `bm-lat-130-${bm.id}`,
          role: 'BM',
          memberId: bm.id,
          memberName: bm.name,
          title: `Tuyển ngang TB (CV 3480) — Mốc 130% FYP Ban kịch trần hệ số 120%`,
          current: res.divisionTotalFYP,
          target: target130,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} FYP toàn Ban để đạt 130% (${formatMillion(target130)})`,
          rewardText: `Nhận thêm +20% Thù lao hiệu quả (ii) (+${formatVND(inc)})`,
          rewardEstimate: inc,
          source: 'policy',
          severity: 'medium',
        });
      }
    }
  }

  // 4. Memo Trưởng ban đang bật (CV 3175 / CV 2858 — Giải QL đỉnh cao TB 200/300/420/600tr & Giải PTLL 4/8/10 TVVm)
  const activeBmMemos = memos.filter(
    (m) => isMemoActiveForPeriod(m, settings) && m.targets.includes('BM')
  );
  for (const memo of activeBmMemos) {
    if (memo.divisionDualConfig) {
      const dc = memo.divisionDualConfig;
      // Giải Quản lý đỉnh cao TB
      const peakTiers = [...dc.peakIpTiers].sort((a, b) => a.minThreshold - b.minThreshold);
      const reachedPeak = [...peakTiers]
        .reverse()
        .find((t) => res.divisionTotalIP >= t.minThreshold);
      const currentPeakCash = reachedPeak
        ? reachedPeak.rewardType === 'percent_ip'
          ? Math.round((res.divisionTotalIP * reachedPeak.rewardValue) / 100)
          : reachedPeak.rewardValue
        : 0;
      const nextPeak = peakTiers.find((t) => res.divisionTotalIP < t.minThreshold);
      if (nextPeak) {
        const gap = nextPeak.minThreshold - res.divisionTotalIP;
        const targetCash =
          nextPeak.rewardType === 'percent_ip'
            ? Math.round((nextPeak.minThreshold * nextPeak.rewardValue) / 100)
            : nextPeak.rewardValue;
        const incCash = Math.max(0, targetCash - currentPeakCash);
        list.push({
          id: `bm-memo-peak-${memo.id}-${nextPeak.minThreshold}-${bm.id}`,
          role: 'BM',
          memberId: bm.id,
          memberName: bm.name,
          title: `Memo ${memo.docNumber || memo.name} — Giải Quản lý đỉnh cao TB mốc ${formatMillion(nextPeak.minThreshold)} IP Ban`,
          current: res.divisionTotalIP,
          target: nextPeak.minThreshold,
          gap,
          unit: 'vnd',
          gapText: `Còn thiếu ${formatVND(gap)} IP toàn Ban (${formatMillion(gap)})`,
          rewardText: `Nhận thêm +${formatVND(incCash)} (Tổng giải QL đỉnh cao TB ${formatVND(targetCash)})`,
          rewardEstimate: incCash,
          source: 'memo',
          severity: gap <= 50_000_000 ? 'high' : 'medium',
        });
      }

      // Giải Phát triển lực lượng TB (4 / 8 / 10 TVVm đạt chuẩn)
      const forceTiers = [...dc.forceTiers].sort((a, b) => a.minCount - b.minCount);
      const currentCount = res.divisionStandardActiveCount;
      const reachedForce = [...forceTiers].reverse().find((t) => currentCount >= t.minCount);
      const currentForceCash = reachedForce ? reachedForce.bonus : 0;
      const nextForce = forceTiers.find((t) => currentCount < t.minCount);
      if (nextForce) {
        const gapCount = nextForce.minCount - currentCount;
        const incForce = Math.max(0, nextForce.bonus - currentForceCash);
        list.push({
          id: `bm-memo-force-${memo.id}-${nextForce.minCount}-${bm.id}`,
          role: 'BM',
          memberId: bm.id,
          memberName: bm.name,
          title: `Memo ${memo.docNumber || memo.name} — Giải Phát triển lực lượng TB mốc ${nextForce.minCount} đại lý đạt chuẩn`,
          current: currentCount,
          target: nextForce.minCount,
          gap: gapCount,
          unit: 'count',
          gapText: `Còn thiếu ${gapCount} đại lý đạt chuẩn >= ${formatMillion(dc.tvvMinIP)} IP`,
          rewardText: `Nhận thêm +${formatVND(incForce)} (Tổng giải PTLL TB ${formatVND(nextForce.bonus)})`,
          rewardEstimate: incForce,
          source: 'memo',
          severity: 'high',
        });
      }
    }
  }

  return list;
}

/**
 * Xây dựng danh sách tổng hợp các nhắc nhở mốc thưởng ưu tiên cao nhất toàn Ban (cho Dashboard BM)
 */
export function buildAllMilestones(
  state: SystemState,
  evaluation: SystemEvaluation
): MilestoneReminder[] {
  const all: MilestoneReminder[] = [];

  // BM milestones
  all.push(...buildBmMilestones(evaluation.bmResult, state.memos, state.settings));

  // UM milestones
  for (const um of state.ums) {
    const umRes = evaluation.umMap[um.id];
    if (umRes) {
      all.push(...buildUmMilestones(umRes, state.memos, state.settings));
    }
  }

  // PUM milestones
  for (const pum of state.pums) {
    const pumRes = evaluation.pumMap[pum.id];
    if (pumRes) {
      all.push(...buildPumMilestones(pumRes));
    }
  }

  // TVV milestones (chỉ lấy các TVV đã có doanh số hoặc TVVm đang gần mốc để bảng Dashboard gọn gàng, hữu ích)
  for (const tvv of state.tvvs) {
    const tvvRes = evaluation.tvvMap[tvv.id];
    if (tvvRes && (tvvRes.totalIP > 0 || tvvRes.stageTotalIP > 0)) {
      all.push(...buildTvvMilestones(tvvRes, state.memos, state.settings));
    }
  }

  return all.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
    const ratioA = a.target > 0 ? a.current / a.target : 0;
    const ratioB = b.target > 0 ? b.current / b.target : 0;
    return ratioB - ratioA;
  });
}
