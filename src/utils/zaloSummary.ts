import { SystemEvaluation, SystemState } from '../types/bvnt';
import { formatMillion, formatMonthYearVN, formatVND } from './format';
import type { MemberIncomeBreakdown } from './memberIncomeBreakdown';

/**
 * Tạo bản tin tóm tắt Tiếng Việt gọn đẹp cho toàn Ban, sẵn sàng dán trực tiếp vào nhóm Zalo.
 * Đảm bảo mọi số liệu hữu hạn (không bao giờ xuất hiện NaN/undefined/Infinity).
 */
export function buildBanZaloSummaryText(
  state: SystemState,
  evaluation: SystemEvaluation
): string {
  const bmRes = evaluation.bmResult;
  const tvvList = state.tvvs
    .map((t) => evaluation.tvvMap[t.id])
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  const pumList = state.pums
    .map((p) => evaluation.pumMap[p.id])
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  const umList = state.ums
    .map((u) => evaluation.umMap[u.id])
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const periodLabel = formatMonthYearVN(state.settings.evalYear, state.settings.evalMonth);
  const totalNetAll =
    bmRes.netIncome +
    umList.reduce((s, u) => s + u.netIncome, 0) +
    pumList.reduce((s, p) => s + p.netIncome, 0) +
    tvvList.reduce((s, t) => s + t.netIncome, 0);

  const lines: string[] = [
    `📊 BÁO CÁO DỰ BÁO THU NHẬP — BAN ${bmRes.bm.name.toUpperCase()} — ${periodLabel.toUpperCase()}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `1) CHỈ SỐ TOÀN BAN:`,
    `• Doanh số FYP: ${formatMillion(bmRes.divisionTotalFYP)} (${bmRes.divisionContractCount} HĐ)`,
    `• TVV đạt chuẩn HĐC: ${bmRes.divisionStandardActiveCount}/${tvvList.length} TVV`,
    `• Tổng thực nhận toàn Ban (Net): ${formatVND(totalNetAll)}`,
    ``,
    `2) CẤP QUẢN LÝ:`,
    `• BM ${bmRes.bm.name} (${bmRes.bm.agentCode}): Net ${formatVND(bmRes.netIncome)} (Gross ${formatMillion(bmRes.grossTotal)})`,
  ];

  for (const u of umList) {
    lines.push(
      `• UM ${u.um.name} (${u.um.agentCode}): Net ${formatVND(u.netIncome)} | FYP ${formatMillion(u.groupTotalFYP)} (${u.groupStandardActiveCount} HĐC)`
    );
  }
  for (const p of pumList) {
    lines.push(
      `• PUM ${p.pum.name} (${p.pum.agentCode}): Net ${formatVND(p.netIncome)} | FYP ${formatMillion(p.teamTotalFYP)} (${p.recruitedNewHdcCount} TVVm HĐC)`
    );
  }

  lines.push('', `3) TƯ VẤN VIÊN (${tvvList.length} TVV):`);
  const sortedTvvs = [...tvvList].sort((a, b) => b.netIncome - a.netIncome);
  for (const t of sortedTvvs) {
    const statusText = t.isStandardActive ? 'Đạt HĐC' : t.isActive ? 'Hoạt động' : 'Chưa HĐC';
    const kqText = t.isDepositCompleted
      ? 'Đã đủ KQ'
      : `Cấn KQ ${formatMillion(t.depositDeductedThisPeriod)}`;
    lines.push(
      `• ${t.tvv.name} (${t.tvv.agentCode}): IP ${formatMillion(t.totalIP)} | Net ${formatVND(t.netIncome)} [${statusText} • ${kqText}]`
    );
  }

  if (evaluation.alerts.length > 0) {
    lines.push('', `4) TOP CƠ HỘI CẬN MỐC THƯỞNG:`);
    for (const al of evaluation.alerts.slice(0, 5)) {
      lines.push(`• [${al.role}] ${al.memberName}: ${al.message} (${al.potentialRewardText})`);
    }
  }

  return lines.join('\n');
}

const ROLE_DISPLAY: Record<MemberIncomeBreakdown['role'], string> = {
  TVV: 'Tư vấn viên (TVV)',
  PUM: 'Tiền Trưởng nhóm (PUM/TTN)',
  UM: 'Trưởng nhóm (UM/TN)',
  BM: 'Trưởng ban (BM/TB)',
};

/**
 * Tạo bản tin tóm tắt thu nhập cá nhân gọn đẹp, sẵn sàng dán gửi Zalo cho từng thành viên.
 * Đảm bảo mọi con số hữu hạn (không bao giờ xuất hiện NaN/undefined/Infinity).
 */
export function buildMemberZaloSummaryText(member: MemberIncomeBreakdown): string {
  const modeLabel =
    member.mode === 'forecast' ? 'Dự báo giả lập' : 'Thực tế theo dữ liệu';

  const lines: string[] = [
    `PHIẾU CHI TIẾT THU NHẬP — ${member.periodLabel.toUpperCase()} (${modeLabel})`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `• Thành viên: ${member.name} (${member.agentCode})`,
    `• Chức vụ: ${ROLE_DISPLAY[member.role]}`,
    `• Đơn vị: ${member.groupLabel}`,
    `• Kết quả: ${member.contractCount} HĐ | AFYP ${formatVND(member.totalAFYP)} | IP ${formatVND(member.totalIP)}`,
    ``,
    `1) HOA HỒNG & THƯỞNG CHÍNH SÁCH 2026: ${formatVND(member.commissionAndPolicyTotal)}`,
  ];

  const positiveComm = member.commissionAndAllowanceItems.filter((x) => x.amount > 0);
  const positivePolicy = member.policyBonusItems.filter((x) => x.amount > 0);
  for (const item of [...positiveComm, ...positivePolicy]) {
    lines.push(`• ${item.label}: ${formatVND(item.amount)}`);
  }
  if (positiveComm.length === 0 && positivePolicy.length === 0) {
    lines.push(`• Chưa phát sinh hoa hồng & thưởng chính sách trong kỳ`);
  }

  lines.push(
    ``,
    `2) THƯỞNG MEMO & THI ĐUA: ${formatVND(member.memoCashTotal)} (${member.achievedMemoCount} memo đạt)`
  );
  const achievedMemos = member.memoItems.filter((m) => m.achieved);
  if (achievedMemos.length > 0) {
    for (const m of achievedMemos) {
      const giftStr = m.gifts.length > 0 ? ` + Quà: ${m.gifts.join(', ')}` : '';
      lines.push(`• [${m.docNumber || 'Memo'}] ${m.memoName}: ${formatVND(m.cashAmount)}${giftStr}`);
    }
  } else {
    lines.push(`• Chưa đạt thưởng Memo tiền mặt trong kỳ`);
  }

  lines.push(
    ``,
    `3) TỔNG HỢP & THỰC LĨNH:`,
    `• Tổng thu nhập (Gross): ${formatVND(member.grossTotal)}`,
    `• Khấu trừ (${member.deductionLabel}): -${formatVND(member.deductionAmount)}`,
    `• THỰC LĨNH (NET): ${formatVND(member.netIncome)}`
  );

  const nextTips: string[] = [];
  for (const p of member.policyBonusItems) {
    if (p.status !== 'achieved' && p.progress?.gapText) {
      nextTips.push(`${p.label}: ${p.progress.gapText}`);
    }
  }
  for (const ep of member.extraPolicyMilestones) {
    nextTips.push(`${ep.label}: ${ep.gapText}`);
  }
  for (const m of member.memoItems) {
    if (!m.achieved && m.progress?.gapText) {
      nextTips.push(`${m.memoName}: ${m.progress.gapText}`);
    }
  }

  if (nextTips.length > 0) {
    lines.push(``, `4) MỤC TIÊU CẬN MỐC TIẾP THEO:`);
    for (const tip of nextTips.slice(0, 2)) {
      lines.push(`• ${tip}`);
    }
  }

  return lines.join('\n');
}
