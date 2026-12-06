import { SystemEvaluation, SystemState } from '../types/bvnt';
import { formatMillion, formatMonthYearVN, formatVND } from './format';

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
