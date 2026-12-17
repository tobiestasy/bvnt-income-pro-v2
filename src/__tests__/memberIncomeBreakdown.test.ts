import { describe, expect, it } from 'vitest';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import { evaluateSystem } from '../utils/policyEngine';
import {
  computeBanIncomeBreakdown,
  getAvailableBreakdownPeriods,
} from '../utils/memberIncomeBreakdown';
import { buildMemberZaloSummaryText } from '../utils/zaloSummary';

describe('memberIncomeBreakdown', () => {
  it('khớp 100% số liệu Gross, Memo, Khấu trừ, Net với policyEngine cho toàn bộ 33 thành viên ở chế độ actual', () => {
    const state = createSampleBanBinhState(11);
    const expectedEval = evaluateSystem(state);
    const summary = computeBanIncomeBreakdown(state, {
      period: '2026-11',
      mode: 'actual',
    });

    expect(summary.members).toHaveLength(33);

    // Kiểm tra BM
    const bmItem = summary.members.find((m) => m.role === 'BM');
    expect(bmItem).toBeDefined();
    expect(bmItem!.grossTotal).toBe(expectedEval.bmResult.grossTotal);
    expect(bmItem!.memoCashTotal).toBe(expectedEval.bmResult.memoCashTotal);
    expect(bmItem!.deductionAmount).toBe(expectedEval.bmResult.pitTax);
    expect(bmItem!.netIncome).toBe(expectedEval.bmResult.netIncome);

    // Kiểm tra tất cả UM, PUM, TVV
    for (const m of summary.members) {
      expect(m.commissionAndAllowanceTotal + m.policyBonusTotal).toBe(
        m.commissionAndPolicyTotal
      );
      expect(m.commissionAndPolicyTotal + m.memoCashTotal).toBe(m.grossTotal);
      expect(m.grossTotal - m.deductionAmount).toBe(m.netIncome);
      expect(m.payslipData.grossTotal).toBe(m.grossTotal);
      expect(m.payslipData.netIncome).toBe(m.netIncome);

      if (m.role === 'UM') {
        const uRes = expectedEval.umMap[m.id];
        expect(m.grossTotal).toBe(uRes.grossTotal);
        expect(m.netIncome).toBe(uRes.netIncome);
      } else if (m.role === 'PUM') {
        const pRes = expectedEval.pumMap[m.id];
        expect(m.grossTotal).toBe(pRes.grossTotal);
        expect(m.netIncome).toBe(pRes.netIncome);
      } else if (m.role === 'TVV') {
        const tRes = expectedEval.tvvMap[m.id];
        expect(m.grossTotal).toBe(tRes.grossTotal);
        expect(m.deductionAmount).toBe(tRes.depositDeductedThisPeriod);
        expect(m.netIncome).toBe(tRes.netIncome);
      }
    }

    // Kiểm tra tổng 4 thẻ KPI toàn Ban
    const sumNet = summary.members.reduce((s, m) => s + m.netIncome, 0);
    const sumCommPolicy = summary.members.reduce((s, m) => s + m.commissionAndPolicyTotal, 0);
    const sumMemo = summary.members.reduce((s, m) => s + m.memoCashTotal, 0);
    const sumDed = summary.members.reduce((s, m) => s + m.deductionAmount, 0);

    expect(summary.kpiTotals.totalNet).toBe(sumNet);
    expect(summary.kpiTotals.totalCommissionAndPolicy).toBe(sumCommPolicy);
    expect(summary.kpiTotals.totalMemoCash).toBe(sumMemo);
    expect(summary.kpiTotals.totalDeductions).toBe(sumDed);
  });

  it('chuyển đổi kỳ lịch sử (2026-10 vs 2026-11) lọc đúng nhân sự theo ngày BĐLV và tự bật Memo theo kỳ', () => {
    const state = createSampleBanBinhState(11);
    const periods = getAvailableBreakdownPeriods(state);
    expect(periods).toContain('2026-10');
    expect(periods).toContain('2026-11');

    const octSummary = computeBanIncomeBreakdown(state, {
      period: '2026-10',
      mode: 'actual',
    });
    const novSummary = computeBanIncomeBreakdown(state, {
      period: '2026-11',
      mode: 'actual',
    });

    // Tháng 10 chưa có PUM Phạm Thị Thu Thủy (BĐLV 25/11/2026) và TVV mới T11
    expect(octSummary.members.length).toBeLessThan(novSummary.members.length);
    expect(octSummary.members.some((m) => m.agentCode === 'D269979582')).toBe(false);
    expect(novSummary.members.some((m) => m.agentCode === 'D269979582')).toBe(true);

    // Kiểm tra Memo tháng 10 khác tháng 11
    const octBm = octSummary.members.find((m) => m.role === 'BM')!;
    const novBm = novSummary.members.find((m) => m.role === 'BM')!;
    expect(octBm.memoItems.some((m) => m.docNumber.includes('2858'))).toBe(true);
    expect(novBm.memoItems.some((m) => m.docNumber.includes('3175'))).toBe(true);
  });

  it('chế độ forecast giả lập tăng AFYP cho TVV và tăng tuyển dụng cho PUM hoạt động real-time mà không làm đổi state gốc', () => {
    const state = createSampleBanBinhState(11);
    const beforeSnapshot = JSON.stringify(state);

    const targetTvv = state.tvvs[0];
    const targetPum = state.pums[0];

    const baseSummary = computeBanIncomeBreakdown(state, {
      period: '2026-11',
      mode: 'actual',
    });
    const baseTvv = baseSummary.members.find((m) => m.id === targetTvv.id)!;
    const basePum = baseSummary.members.find((m) => m.id === targetPum.id)!;

    const forecastSummary = computeBanIncomeBreakdown(state, {
      period: '2026-11',
      mode: 'forecast',
      overrides: {
        [targetTvv.id]: {
          extraAfyp: 40_000_000,
          extraContracts: 2,
          simSubmitDate: '2026-11-18',
        },
        [targetPum.id]: {
          extraRecruitedNewHdc: 2,
          simSubmitDate: '2026-11-18',
        },
      },
    });

    // State gốc không bị thay đổi
    expect(JSON.stringify(state)).toBe(beforeSnapshot);
    // Không lọt node giả lập __sim_* vào bảng thành viên
    expect(forecastSummary.members.every((m) => !m.id.startsWith('__sim_'))).toBe(true);
    expect(forecastSummary.members.length).toBe(baseSummary.members.length);

    const fcTvv = forecastSummary.members.find((m) => m.id === targetTvv.id)!;
    expect(fcTvv.hasSimulationOverride).toBe(true);
    expect(fcTvv.totalAFYP).toBe(baseTvv.totalAFYP + 40_000_000);
    expect(fcTvv.contractCount).toBe(baseTvv.contractCount + 2);
    expect(fcTvv.grossTotal).toBeGreaterThan(baseTvv.grossTotal);

    const fcPum = forecastSummary.members.find((m) => m.id === targetPum.id)!;
    expect(fcPum.hasSimulationOverride).toBe(true);
    expect(fcPum.grossTotal).toBeGreaterThan(basePum.grossTotal);
  });

  it('buildMemberZaloSummaryText xuất đầy đủ thông tin Tiếng Việt, không chứa NaN/undefined/Infinity', () => {
    const state = createSampleBanBinhState(11);
    const summary = computeBanIncomeBreakdown(state, {
      period: '2026-11',
      mode: 'actual',
    });

    for (const m of summary.members) {
      const text = buildMemberZaloSummaryText(m);
      expect(text).toContain(m.name);
      expect(text).toContain(m.agentCode);
      expect(text).toContain('THỰC LĨNH (NET)');
      expect(text).not.toContain('NaN');
      expect(text).not.toContain('undefined');
      expect(text).not.toContain('Infinity');
    }
  });
});
