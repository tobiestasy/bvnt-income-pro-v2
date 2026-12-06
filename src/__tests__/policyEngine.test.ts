import { describe, expect, it } from 'vitest';
import {
  applyMemoPresetForMonth,
  cloneActiveMemosToNextMonth,
  createPreloadedMemos,
  mergeMissingPreloadedMemos,
} from '../data/preloadedMemos';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import {
  AgentTVV,
  AppSettings,
  Contract,
  ManagerBM,
  ManagerPUM,
  ManagerUM,
  MemoProgram,
  SystemState,
} from '../types/bvnt';
import {
  adjustTvvIpForWhatIf,
  calculateTvvIncome,
  cloneStateForForecast,
  closeDepositPeriod,
  evaluateSystem,
  getRecognizedFycRatio,
  simulatePromotePumToUm,
} from '../utils/policyEngine';
import { applyMemoRounding, filterContractsByMemo } from '../utils/memoEngine';
import { parseBvntMemoTextOffline } from '../utils/bvntMemoTextParser';
import {
  extractTextFromDocxArrayBuffer,
  extractTextFromPptxArrayBuffer,
  parsePastedMemoText,
  processUploadedMemoFile,
} from '../utils/geminiMemoParser';

function baseSettings(overrides?: Partial<AppSettings>): AppSettings {
  return {
    evalYear: 2026,
    evalMonth: 10,
    includeQuarterly: false,
    includeAnnual: false,
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    inputUnitMode: 'million',
    ...overrides,
  };
}

function mkContract(id: string, ip: number, commissionRate = 35, submitDate = '2026-10-15'): Contract {
  return {
    id,
    ip,
    fyp: ip,
    afyp: ip,
    commissionRate,
    totalPremium: ip,
    submitDate,
    issueDate: submitDate,
  };
}

function mkTvv(overrides: Partial<AgentTVV> & { id: string; name: string }): AgentTVV {
  return {
    agentCode: 'D269900001',
    startDate: '2026-10-01',
    recruiterId: 'pum_1',
    completedAS1: true,
    activePrevMonth: false,
    isRehired: false,
    depositTarget: 2_000_000,
    depositPaidPreviously: 0,
    contracts: [],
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
    ...overrides,
  };
}

function mkEmptyBm(overrides?: Partial<ManagerBM>): ManagerBM {
  return {
    id: 'bm_1',
    name: 'Trưởng Ban Test',
    agentCode: 'D263700001',
    startDate: '2025-07-01',
    roleEffectiveDate: '2025-07-01',
    managerType: 'internal',
    directPumIds: [],
    directTvvIds: [],
    indirectUmIds: [],
    pr15Division: 100,
    tltpQuarterDivision: 100,
    quarterCollectedPremiumDivision: 0,
    quarterPriorDivisionFYP: 0,
    stagePriorDivisionFYP: 0,
    annualDivisionFYP: 0,
    spunOffBms: [],
    ...overrides,
  };
}

describe('BVNT Income Pro 2026 — Policy Engine Unit Tests', () => {
  // ==========================================================================
  // KỊCH BẢN 1: TVVm 3 HĐ x 20tr + cấn trừ ký quỹ (trích đủ 2tr thì kỳ sau trừ 0đ)
  // ==========================================================================
  it('Kịch bản 1: TVVm 3 HĐ x 20tr + cấn trừ ký quỹ tối đa 2tr và kỳ sau trừ 0đ sau khi Chốt kỳ', () => {
    const tvv = mkTvv({
      id: 'tvv_lan',
      name: 'Cao Thị Lan',
      agentCode: 'D269904152',
      startDate: '2026-10-01',
      completedAS1: true,
      activePrevMonth: false,
      depositTarget: 5_000_000, // Kiểm tra luôn trần tối đa 2.000.000 đ
      depositPaidPreviously: 0,
      contracts: [
        mkContract('c1', 20_000_000, 35, '2026-10-10'),
        mkContract('c2', 20_000_000, 35, '2026-10-15'),
        mkContract('c3', 20_000_000, 35, '2026-10-20'),
      ],
    });

    const stateOct: SystemState = {
      settings: baseSettings({ evalYear: 2026, evalMonth: 10 }),
      tvvs: [tvv],
      pums: [],
      ums: [],
      bm: mkEmptyBm(),
      memos: [],
    };

    const evalOct = evaluateSystem(stateOct);
    const resOct = evalOct.tvvMap['tvv_lan'];

    expect(resOct.tenureMonth).toBe(1);
    expect(resOct.isNewAgent).toBe(true);
    expect(resOct.isStandardActive).toBe(true);
    expect(resOct.totalIP).toBe(60_000_000);
    expect(resOct.fyc).toBe(21_000_000);
    expect(resOct.newAgentMonthlyBonus).toBe(1_000_000);
    expect(resOct.newAgentStageBonus).toBe(3_000_000); // Chặng 1 >= 50tr
    expect(resOct.monthlyProductivityBonus).toBe(0); // Chưa HĐ tháng trước
    expect(resOct.grossTotal).toBe(25_000_000);
    expect(resOct.depositCap).toBe(2_000_000); // Bắt buộc chặn trần 2tr
    expect(resOct.depositDeductedThisPeriod).toBe(2_000_000);
    expect(resOct.isDepositCompleted).toBe(false);
    expect(resOct.netIncome).toBe(23_000_000);

    // Chốt kỳ Tháng 10 -> sang Tháng 11 (đã đủ 2tr ký quỹ -> kỳ sau trừ 0 đ!)
    const closedState = closeDepositPeriod(stateOct);
    expect(closedState.tvvs[0].depositPaidPreviously).toBe(2_000_000);

    const stateNov: SystemState = {
      ...closedState,
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [
        {
          ...closedState.tvvs[0],
          activePrevMonth: true,
          stagePriorIP: 60_000_000, // Đã đạt 60tr ở T10 -> T11 thêm 60tr = 120tr (vượt mốc 100tr Xuất phát nhanh!)
        },
      ],
    };

    const evalNov = evaluateSystem(stateNov);
    const resNov = evalNov.tvvMap['tvv_lan'];

    expect(resNov.tenureMonth).toBe(2);
    expect(resNov.isDepositCompleted).toBe(true);
    expect(resNov.depositRemainingBefore).toBe(0);
    expect(resNov.depositDeductedThisPeriod).toBe(0);
    expect(resNov.newAgentMonthlyBonus).toBe(1_000_000);
    // Chỉ trả thêm 3tr Xuất phát nhanh (>=100tr), KHÔNG trả trùng 3tr Vượt chặng 50tr đã đạt T10
    expect(resNov.newAgentStageBonus).toBe(3_000_000);
    // Năng suất tháng: activePrevMonth=true & IP 60tr >= 50tr => 18% * 21tr = 3.780.000 đ
    expect(resNov.monthlyProductivityBonus).toBe(3_780_000);
    expect(resNov.grossTotal).toBe(28_780_000);
    expect(resNov.netIncome).toBe(28_780_000); // Không bị trừ thêm ký quỹ!
  });

  // ==========================================================================
  // KỊCH BẢN 2: Nhóm PUM Ngọc 4 TVVm tổng 180tr + khấu trừ 10% thuế TNCN PUM & UM
  // ==========================================================================
  it('Kịch bản 2: Nhóm PUM Ngọc 4 TVVm tổng 180tr + ghi nhận 70% FYC cho UM + khấu trừ 10% thuế TNCN', () => {
    const tvvs: AgentTVV[] = [
      mkTvv({
        id: 't1',
        name: 'TVVm 1',
        startDate: '2026-10-01',
        recruiterId: 'pum_ngoc',
        contracts: [mkContract('c1', 60_000_000, 35)], // FYC 21tr, TVVm 1tr+3tr=4tr
      }),
      mkTvv({
        id: 't2',
        name: 'TVVm 2',
        startDate: '2026-10-02',
        recruiterId: 'pum_ngoc',
        contracts: [mkContract('c2', 50_000_000, 35)], // FYC 17.5tr, TVVm 1tr+3tr=4tr
      }),
      mkTvv({
        id: 't3',
        name: 'TVVm 3',
        startDate: '2026-10-03',
        recruiterId: 'pum_ngoc',
        contracts: [mkContract('c3', 40_000_000, 35)], // FYC 14tr, TVVm 1tr
      }),
      mkTvv({
        id: 't4',
        name: 'TVVm 4',
        startDate: '2026-10-04',
        recruiterId: 'pum_ngoc',
        contracts: [mkContract('c4', 30_000_000, 35)], // FYC 10.5tr, TVVm 1tr
      }),
    ];

    const pumNgoc: ManagerPUM = {
      id: 'pum_ngoc',
      name: 'Nguyễn Thị Ngọc',
      agentCode: 'D267662850',
      startDate: '2026-09-01',
      roleEffectiveDate: '2026-09-01',
      managerType: 'internal',
      tvvIds: ['t1', 't2', 't3', 't4'],
      personalContracts: [],
      priorRecruitedTVVm: 1,
      prior2MonthsFypTVVm: 0,
    };

    const umDuc: ManagerUM = {
      id: 'um_duc',
      name: 'Nguyễn Trung Đức',
      agentCode: 'D263732263',
      startDate: '2026-09-01',
      roleEffectiveDate: '2026-09-01',
      managerType: 'internal',
      pumIds: ['pum_ngoc'],
      directTvvIds: [],
      pr15Group: 100,
      tltpQuarterGroup: 100,
      quarterCollectedPremiumGroup: 180_000_000,
      quarterPriorGroupFYP: 0,
      quarterPriorGroupFYC: 0,
      quarterPriorActiveTurns: 0,
      quarterPriorDirectNewHDC: 0,
      newlyPromotedInQuarter: true,
      quartersAchievedInYear: 0,
      annualGroupFYP: 180_000_000,
      spunOffUms: [],
    };

    const state: SystemState = {
      settings: baseSettings({ evalYear: 2026, evalMonth: 10 }),
      tvvs,
      pums: [pumNgoc],
      ums: [umDuc],
      bm: mkEmptyBm({ indirectUmIds: ['um_duc'] }),
      memos: [],
    };

    const ev = evaluateSystem(state);
    const pumRes = ev.pumMap['pum_ngoc'];
    const umRes = ev.umMap['um_duc'];

    // Kiểm tra PUM Ngọc
    expect(pumRes.teamTotalFYP).toBe(180_000_000);
    expect(pumRes.recruitedNewHdcCount).toBe(4);
    expect(pumRes.companionRate).toBe(2.0); // >= 2 TVVm HĐC => 200%
    expect(pumRes.companionBonus).toBe(20_000_000); // 200% * (4+4+1+1)tr
    expect(pumRes.excellenceBonus).toBe(5_000_000); // >= 3 TVVm HĐC & >= 45tr
    expect(pumRes.grossTotal).toBe(25_000_000);
    expect(pumRes.pitTax).toBe(2_500_000); // 10% TNCN
    expect(pumRes.netIncome).toBe(22_500_000);

    // Kiểm tra UM Đức (TVV từ 01/01/2025 do PUM tuyển => ghi nhận 70% FYC)
    expect(getRecognizedFycRatio(tvvs[0], 'um_duc')).toBe(0.7);
    expect(umRes.groupFyc100).toBe(0);
    expect(umRes.groupFyc70Raw).toBe(63_000_000);
    expect(umRes.groupFycAdjusted).toBe(44_100_000);
    expect(umRes.groupStandardActiveCount).toBe(4);
    expect(umRes.ptkdRate).toBe(0.2); // FYP 180tr (100-<200tr), 4 HĐC (3-4 HĐC) => 20%
    expect(umRes.ptkdBonus).toBe(8_820_000); // 20% * 44.1tr
    expect(umRes.newUmManagerBonus).toBe(8_000_000); // Nội bộ T2, >=4 HĐC & >=85tr => 8tr
    expect(umRes.grossTotal).toBe(16_820_000);
    expect(umRes.pitTax).toBe(1_682_000); // 10% TNCN
    expect(umRes.netIncome).toBe(15_138_000);
  });

  // ==========================================================================
  // KỊCH BẢN 3: TN tụt 1 HĐC (tụt cột PTKD) & 0 TVVm HĐC (Thưởng Quý tụt về 4%)
  // ==========================================================================
  it('Kịch bản 3: TN tụt 1 HĐC (5 -> 4 HĐC) và tụt xuống 0 TVVm HĐC làm Thưởng Quý rơi từ 14% xuống 4%', () => {
    const buildUmState = (directNewAgentIP: number): SystemState => {
      const oldTvvs = [1, 2, 3, 4].map((i) =>
        mkTvv({
          id: `old_${i}`,
          name: `TVV Cũ ${i}`,
          startDate: '2024-06-01', // Trước 01/01/2025 -> 100% FYC
          recruiterId: 'other',
          contracts: [mkContract(`co_${i}`, 50_000_000, 30)], // FYC 15tr mỗi người
        })
      );
      const newDirectTvv = mkTvv({
        id: 'new_direct',
        name: 'TVVm Trực Tiếp',
        startDate: '2026-10-01',
        recruiterId: 'um_test', // Do UM trực tiếp tuyển -> 100% FYC
        contracts: [mkContract('cn_1', directNewAgentIP, 30)],
      });

      const um: ManagerUM = {
        id: 'um_test',
        name: 'UM Kiểm Chứng',
        agentCode: 'D263700099',
        startDate: '2023-01-01',
        roleEffectiveDate: '2024-01-01', // > 12 tháng -> không hưởng QLM-TN
        managerType: 'internal',
        pumIds: [],
        directTvvIds: [...oldTvvs.map((x) => x.id), newDirectTvv.id],
        pr15Group: 95,
        tltpQuarterGroup: 88,
        quarterCollectedPremiumGroup: 200_000_000, // TLTP adj = 88/88 = 100%
        quarterPriorGroupFYP: 100_000_000,
        quarterPriorGroupFYC: 30_000_000,
        quarterPriorActiveTurns: 6,
        quarterPriorDirectNewHDC: 0,
        newlyPromotedInQuarter: false,
        quartersAchievedInYear: 0,
        annualGroupFYP: 350_000_000,
        spunOffUms: [],
      };

      return {
        settings: baseSettings({ evalYear: 2026, evalMonth: 10, includeQuarterly: true }),
        tvvs: [...oldTvvs, newDirectTvv],
        pums: [],
        ums: [um],
        bm: mkEmptyBm({ indirectUmIds: ['um_test'] }),
        memos: [],
      };
    };

    // Trường hợp A: 5 HĐC (trong đó có 1 TVVm HĐC trực tiếp đạt 50tr)
    const resA = evaluateSystem(buildUmState(50_000_000)).umMap['um_test'];
    expect(resA.groupStandardActiveCount).toBe(5);
    expect(resA.directRecruitedNewHdcCount).toBe(1);
    expect(resA.ptkdRate).toBe(0.26); // FYP 250tr (200-<400tr), >=5 HĐC => 26%
    expect(resA.ptkdBonus).toBe(19_500_000); // 26% * 75tr
    expect(resA.quarterStandardRate).toBe(0.14); // FYP quý 350tr (270-<450tr), CÓ >=1 TVVm HĐC => 14%
    expect(resA.quarterlyBonus).toBe(14_700_000); // 14% * 105tr

    // Trường hợp B: TVVm trực tiếp chỉ đạt 10tr (< 12tr) => tụt 1 HĐC (còn 4 HĐC) & 0 TVVm HĐC!
    const resB = evaluateSystem(buildUmState(10_000_000)).umMap['um_test'];
    expect(resB.groupStandardActiveCount).toBe(4);
    expect(resB.directRecruitedNewHdcCount).toBe(0);
    expect(resB.recruitmentTrainingBonus).toBe(0);
    expect(resB.ptkdRate).toBe(0.22); // Tụt từ 26% xuống 22% (FYP 210tr, 3-4 HĐC)
    expect(resB.ptkdBonus).toBe(13_860_000); // 22% * 63tr
    expect(resB.quarterStandardRate).toBe(0.04); // Tụt mạnh từ 14% về 4% vì 0 TVVm HĐC!
    expect(resB.quarterlyBonus).toBe(3_720_000); // 4% * 93tr
  });

  // ==========================================================================
  // KỊCH BẢN 4: BM Tuyển ngang tháng 16 có hệ số PR15 + khấu trừ 10% thuế TNCN
  // ==========================================================================
  it('Kịch bản 4: BM Tuyển ngang tháng chức vụ 16 áp dụng PR15 (110% / 100% / 0%) + 10% thuế TNCN', () => {
    const buildBmMonth16 = (pr15Division: number): SystemState => {
      // 21 TVV đạt chuẩn mỗi người 25tr -> Tổng FYP Ban = 525tr (100% chỉ tiêu T16 là 520tr), 21 HĐC (đạt 21 HĐC T16)
      const tvvs = Array.from({ length: 21 }, (_, idx) =>
        mkTvv({
          id: `t_${idx}`,
          name: `TVV ${idx + 1}`,
          startDate: '2024-01-01', // 100% FYC
          recruiterId: 'um_1',
          contracts: [mkContract(`c_${idx}`, 25_000_000, 30)], // FYC 7.5tr/người
        })
      );

      const um: ManagerUM = {
        id: 'um_1',
        name: 'UM Gián Tiếp 1',
        agentCode: 'D263700010',
        startDate: '2024-01-01',
        roleEffectiveDate: '2024-01-01',
        managerType: 'internal',
        pumIds: [],
        directTvvIds: tvvs.map((t) => t.id),
        pr15Group: 95,
        tltpQuarterGroup: 100,
        quarterCollectedPremiumGroup: 525_000_000,
        quarterPriorGroupFYP: 0,
        quarterPriorGroupFYC: 0,
        quarterPriorActiveTurns: 0,
        quarterPriorDirectNewHDC: 0,
        newlyPromotedInQuarter: false,
        quartersAchievedInYear: 0,
        annualGroupFYP: 525_000_000,
        spunOffUms: [],
      };

      const bm = mkEmptyBm({
        id: 'bm_lat',
        name: 'BM Tuyển Ngang T16',
        startDate: '2025-07-01',
        roleEffectiveDate: '2025-07-01', // 07/2025 -> 10/2026 = Tháng chức vụ 16!
        managerType: 'lateral',
        indirectUmIds: ['um_1'],
        pr15Division,
      });

      return {
        settings: baseSettings({ evalYear: 2026, evalMonth: 10 }),
        tvvs,
        pums: [],
        ums: [um],
        bm,
        memos: [],
      };
    };

    // 4a. PR15 = 90% (>= 85%) -> nhân 110% toàn bộ (A)
    const res90 = evaluateSystem(buildBmMonth16(90)).bmResult;
    expect(res90.roleMonth).toBe(16);
    expect(res90.newBmMonthlyBonus).toBe(0); // BM Tuyển ngang không hưởng QLM-TB nội bộ
    expect(res90.lateralBonusI).toBe(14_000_000);
    expect(res90.lateralBonusII).toBe(38_000_000);
    expect(res90.lateralPr15Multiplier).toBe(1.1);
    expect(res90.lateralFinalA).toBe(57_200_000); // (14tr + 38tr) * 110%
    expect(res90.ptkdBmBonus).toBe(28_350_000); // 60% * (30% * 157.5tr)
    expect(res90.grossTotal).toBe(85_550_000);
    expect(res90.pitTax).toBe(8_555_000);
    expect(res90.netIncome).toBe(76_995_000);

    // 4b. PR15 = 75% (70% - <85%) -> nhân 100%
    const res75 = evaluateSystem(buildBmMonth16(75)).bmResult;
    expect(res75.lateralPr15Multiplier).toBe(1.0);
    expect(res75.lateralFinalA).toBe(52_000_000);
    expect(res75.grossTotal).toBe(80_350_000);
    expect(res75.pitTax).toBe(8_035_000);
    expect(res75.netIncome).toBe(72_315_000);

    // 4c. PR15 = 65% (< 70%) -> nhân 0% (mất toàn bộ Thù lao Tuyển ngang!)
    const res65 = evaluateSystem(buildBmMonth16(65)).bmResult;
    expect(res65.lateralPr15Multiplier).toBe(0);
    expect(res65.lateralFinalA).toBe(0);
    expect(res65.grossTotal).toBe(28_350_000);
    expect(res65.pitTax).toBe(2_835_000);
    expect(res65.netIncome).toBe(25_515_000);
  });

  // ==========================================================================
  // KIỂM CHỨNG BỔ SUNG: Nâng FYP quý lẻ tháng, 08 Memo & Mẫu Ban Nguyễn Văn Bình
  // ==========================================================================
  it('Kiểm chứng nâng FYP quý lẻ tháng TVVm và điều chỉnh TLTP quý', () => {
    // TVVm vào làm 16/10/2026 trong Q4 (92 ngày: 01/10–31/12; làm việc 77 ngày: 16/10–31/12)
    const tvv = mkTvv({
      id: 'tvv_prorate',
      name: 'TVVm Lẻ Tháng',
      startDate: '2026-10-16',
      pr15Quarter: 90,
      tltpQuarter: 96.8, // 96.8 / 88 = 1.1 khi Phí thực thu >= 30tr
      quarterCollectedPremium: 60_000_000,
      contracts: [mkContract('cp', 55_000_000, 30, '2026-10-20')], // 55tr * 92/77 = 65.714tr >= 60tr -> nấc 10%!
    });

    const res = calculateTvvIncome(
      tvv,
      baseSettings({ evalYear: 2026, evalMonth: 10, includeQuarterly: true }),
      []
    );
    expect(res.quarterFypActual).toBe(55_000_000);
    expect(res.quarterFypQualified).toBe(Math.round((55_000_000 * 92) / 77));
    expect(res.quarterRate).toBe(0.1); // Nếu không nâng sẽ chỉ ở mức 8% (<60tr)
    expect(res.quarterTltpAdj).toBeCloseTo(1.1, 4);
    expect(res.quarterlyBonus).toBe(Math.round(0.1 * (96.8 / 88) * 16_500_000));
  });

  it('Kiểm chứng 08 Memo Tháng 10 & Quý IV + Dữ liệu mẫu Ban Nguyễn Văn Bình (33 thành viên) + What-If thăng tiến PUM', () => {
    const sample = createSampleBanBinhState(10);
    // Kiểm tra đủ đúng 33 thành viên (1 BM + 2 UM + 3 PUM + 27 TVV) và đủ 13 Memo nạp sẵn (8 Memo T10/Q4 đang bật)
    expect(sample.tvvs).toHaveLength(27);
    expect(sample.pums).toHaveLength(3);
    expect(sample.ums).toHaveLength(2);
    expect(sample.bm.agentCode).toBe('D263732219');
    expect(sample.memos).toHaveLength(13);
    expect(sample.memos.filter((m) => m.enabled)).toHaveLength(8);

    const ev = evaluateSystem(sample);
    // Cao Thị Lan (code 10/2026, 3 HĐ x 20tr trong đó 2 HĐ nộp 03/10 & 06/10) phải ăn KĐVV, CV 2784, CV 2856, CV 3003!
    const lan = ev.tvvMap['tvv_ctlan'];
    expect(lan.memoAwards.some((m) => m.memoId === 'memo_khoi_dong_vung_vang')).toBe(true);
    expect(lan.memoAwards.some((m) => m.memoId === 'memo_cv_2784')).toBe(true);
    expect(lan.memoAwards.some((m) => m.memoId === 'memo_cv_2856')).toBe(true);
    expect(lan.memoGifts.some((g) => g.includes('Cặp da'))).toBe(true);

    // PUM Nguyễn Thị Ngọc nhận thưởng NTD từ CV 2784
    const ngoc = ev.pumMap['pum_ngoc'];
    expect(ngoc.memoCashTotal).toBeGreaterThan(0);
    expect(ngoc.pitTax).toBe(Math.round(ngoc.grossTotal * 0.1));

    // BM Nguyễn Văn Bình tháng 2 Tuyển ngang (hiệu lực 01/09/2026 -> T10/2026 là T2)
    expect(ev.bmResult.roleMonth).toBe(2);
    expect(ev.bmResult.netIncome).toBeGreaterThan(0);
    expect(ev.alerts.length).toBeGreaterThan(0);

    // Giả lập thăng tiến PUM Nguyễn Thị Ngọc lên UM trong What-If -> tăng từ 2 UM lên 3 UM gián tiếp
    const promotedState = simulatePromotePumToUm(sample, 'pum_ngoc');
    expect(promotedState.ums).toHaveLength(3);
    expect(promotedState.pums).toHaveLength(2);
    const promotedEval = evaluateSystem(promotedState);
    expect(promotedEval.bmResult.indirectUmResults).toHaveLength(3);
    // UM Đức nhận Thưởng PTHT-TN (Mục II.7) = 200% * Thưởng QLM tân UM Ngọc (8tr) = 16tr!
    expect(promotedEval.umMap['um_duc'].systemDevBonus).toBe(16_000_000);
    // Vì toàn bộ TVV nhánh 2 đã tách sang tân UM Ngọc, còn 2/3 nhóm đạt >=2 HĐC -> PTKD-TB = 75%
    expect(promotedEval.bmResult.qualifiedIndirectGroupsCount).toBe(2);
    expect(promotedEval.bmResult.ptkdBmRate).toBe(0.75);
  });

  it('Kiểm chứng tính độc lập bật/tắt Memo: tắt hết toàn bộ Memo thì memoCashTotal = 0 trên mọi cấp và không phát cảnh báo Memo đã tắt', () => {
    const sample = createSampleBanBinhState(10);
    sample.memos = createPreloadedMemos(10).map((m) => ({ ...m, enabled: false }));
    const ev = evaluateSystem(sample);
    expect(ev.bmResult.memoCashTotal).toBe(0);
    for (const u of Object.values(ev.umMap)) expect(u.memoCashTotal).toBe(0);
    for (const p of Object.values(ev.pumMap)) expect(p.memoCashTotal).toBe(0);
    for (const t of Object.values(ev.tvvMap)) expect(t.memoCashTotal).toBe(0);
    // Cảnh báo cận mốc CV 2784 / 2856 / 2858 / 3177 / 3175 không được phát khi công văn đã tắt
    expect(ev.alerts.some((a) => a.id.includes('2784') || a.id.includes('2858') || a.id.includes('3175'))).toBe(false);
    expect(ev.alerts.some((a) => a.category.includes('2856') || a.category.includes('3177'))).toBe(false);
  });

  it('Edge case Ký quỹ TVV: Gross < Ký quỹ còn thiếu & Gross = 0 không báo sai Đã đủ ký quỹ', () => {
    const tvvLowGross = mkTvv({
      id: 'tvv_low',
      name: 'TVV Thu nhập thấp',
      depositTarget: 2_000_000,
      depositPaidPreviously: 0,
      contracts: [mkContract('c_low', 2_000_000, 25)], // FYC = 500k
    });
    const tvvZero = mkTvv({
      id: 'tvv_zero',
      name: 'TVV Chưa có HĐ',
      depositTarget: 2_000_000,
      depositPaidPreviously: 0,
      contracts: [],
    });

    const st1: SystemState = {
      settings: baseSettings(),
      tvvs: [tvvLowGross, tvvZero],
      pums: [],
      ums: [],
      bm: mkEmptyBm(),
      memos: [],
    };

    const ev1 = evaluateSystem(st1);
    const rLow1 = ev1.tvvMap['tvv_low'];
    const rZero = ev1.tvvMap['tvv_zero'];

    expect(rLow1.grossTotal).toBe(500_000);
    expect(rLow1.depositDeductedThisPeriod).toBe(500_000);
    expect(rLow1.netIncome).toBe(0);
    expect(rLow1.isDepositCompleted).toBe(false);

    expect(rZero.grossTotal).toBe(0);
    expect(rZero.depositDeductedThisPeriod).toBe(0);
    expect(rZero.depositRemainingBefore).toBe(2_000_000);
    expect(rZero.isDepositCompleted).toBe(false);

    // Chốt kỳ 1 -> TVV thu nhập thấp đã trích 500k, kỳ 2 chỉ còn thiếu 1,5tr
    const closed1 = closeDepositPeriod(st1);
    expect(closed1.tvvs[0].depositPaidPreviously).toBe(500_000);
    expect(closed1.tvvs[1].depositPaidPreviously).toBe(0);

    const st2: SystemState = {
      ...closed1,
      tvvs: [
        { ...closed1.tvvs[0], contracts: [mkContract('c_next', 10_000_000, 40)] }, // FYC 4tr
        closed1.tvvs[1],
      ],
    };
    const rLow2 = evaluateSystem(st2).tvvMap['tvv_low'];
    expect(rLow2.depositRemainingBefore).toBe(1_500_000);
    expect(rLow2.depositDeductedThisPeriod).toBe(1_500_000);
    expect(rLow2.netIncome).toBe(2_500_000);

    // Chốt kỳ 2 -> đã đủ 2tr -> kỳ 3 trừ 0đ & isDepositCompleted = true
    const closed2 = closeDepositPeriod(st2);
    const rLow3 = evaluateSystem(closed2).tvvMap['tvv_low'];
    expect(rLow3.isDepositCompleted).toBe(true);
    expect(rLow3.depositDeductedThisPeriod).toBe(0);
    expect(rLow3.netIncome).toBe(4_000_000);
  });

  it('Kiểm chứng chi tiết CV 2784 (lũy kế 2T), CV 2777 (vé Thái Lan TVVm & NTD >=2 TVVm) và CV 2856 (chống cộng trùng T9 & T10)', () => {
    const memos = createPreloadedMemos();

    // 1. CV 2856 tại Tháng 10: TVVm vào làm T10 không được cộng trùng cả phần T9>=12tr
    const tvvNewT10 = mkTvv({
      id: 't_new10',
      name: 'TVVm T10',
      startDate: '2026-10-01',
      prevMonthIP: 20_000_000, // Dữ liệu thừa T9 phải bị chặn với TVVm vào làm T10
      contracts: [mkContract('c_n10', 20_000_000, 35, '2026-10-15')],
    });
    const tvvOldT9 = mkTvv({
      id: 't_old9',
      name: 'TVV T9',
      startDate: '2026-09-01',
      prevMonthIP: 15_000_000,
      contracts: [mkContract('c_o9', 50_000_000, 35, '2026-10-15')],
    });
    const only2856 = memos.map((m) => ({ ...m, enabled: m.builtInKey === 'cv_2856' }));
    const resNew10 = calculateTvvIncome(tvvNewT10, baseSettings({ evalYear: 2026, evalMonth: 10 }), only2856);
    const resOld9 = calculateTvvIncome(tvvOldT9, baseSettings({ evalYear: 2026, evalMonth: 10 }), only2856);
    expect(resNew10.memoCashTotal).toBe(1_000_000); // 500k gốc + 500k vào làm T10 (không cộng 500k T9)
    expect(resOld9.memoCashTotal).toBe(6_500_000); // Di sản 3tr + 1.5tr (T9>=12tr) + Đặc biệt 4% * 50tr (2tr)

    // 2. CV 2784 (lũy kế 2T ở T11) & CV 2777 (2 TVVm đạt vé Thái Lan -> NTD đạt 01 vé Thái Lan)
    const tvvCum = mkTvv({
      id: 't_cum',
      name: 'TVVm Lũy kế',
      startDate: '2026-10-05',
      recruiterId: 'pum_ntd',
      completedAS1: true,
      prevMonthIP: 8_000_000,
      contracts: [mkContract('c_cum', 10_000_000, 35, '2026-11-10')],
    });
    const tvvThai1 = mkTvv({
      id: 't_thai1',
      name: 'TVVm Thái 1',
      startDate: '2026-10-01',
      recruiterId: 'pum_ntd',
      prevMonthIP: 90_000_000, // Đã đạt >=15tr ở T10 nên không tính trùng CV 2784 ở T11
      prior90DaysQualContracts: 4,
      prior90DaysIP: 90_000_000,
      contracts: [
        mkContract('ct1', 20_000_000, 35, '2026-11-05'),
        mkContract('ct2', 20_000_000, 35, '2026-11-12'),
      ],
    });
    const tvvThai2 = mkTvv({
      id: 't_thai2',
      name: 'TVVm Thái 2',
      startDate: '2026-10-02',
      recruiterId: 'pum_ntd',
      prevMonthIP: 160_000_000, // Đã đạt >=15tr ở T10 nên không tính trùng CV 2784 ở T11
      prior90DaysQualContracts: 4,
      prior90DaysIP: 160_000_000,
      contracts: [
        mkContract('ct3', 25_000_000, 35, '2026-11-06'),
        mkContract('ct4', 25_000_000, 35, '2026-11-14'),
      ],
    });
    const pumNtd: ManagerPUM = {
      id: 'pum_ntd',
      name: 'PUM NTD',
      agentCode: 'D267699999',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01',
      managerType: 'internal',
      tvvIds: ['t_cum', 't_thai1', 't_thai2'],
      personalContracts: [],
      priorRecruitedTVVm: 0,
      prior2MonthsFypTVVm: 0,
    };

    const promosNov = memos.map((m) => ({
      ...m,
      enabled: m.builtInKey === 'cv_2784' || m.builtInKey === 'cv_2777',
    }));
    const evNov = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [tvvCum, tvvThai1, tvvThai2],
      pums: [pumNtd],
      ums: [],
      bm: mkEmptyBm(),
      memos: promosNov,
    });

    expect(evNov.tvvMap['t_cum'].memoCashTotal).toBe(1_000_000); // 500k cấp mã + 500k lũy kế 2T
    expect(evNov.tvvMap['t_thai1'].memoGifts.some((g) => g.includes('01 Vé du lịch Thái Lan'))).toBe(true);
    expect(evNov.tvvMap['t_thai2'].memoGifts.some((g) => g.includes('02 Vé du lịch Thái Lan'))).toBe(true);
    expect(evNov.pumMap['pum_ntd'].memoCashTotal).toBe(500_000); // 500k NTD từ TVVm đạt lũy kế 2T
    expect(evNov.pumMap['pum_ntd'].memoGifts.some((g) => g.includes('dành cho NTD'))).toBe(true);
  });

  it('Kiểm chứng chuỗi Dự báo Quý & Năm toàn Ban (Thưởng Quý-TB đủ 3 mức 15% / 7% / 3% + Thưởng Năm-TB)', () => {
    const tvvs: AgentTVV[] = [
      // Nhóm UM 1 (300tr FYP, 90tr FYC, CÓ 1 TVVm HĐC trực tiếp -> Quý-TN 14% -> BM hưởng 15%)
      mkTvv({ id: 'u1_1', name: 'U1-1', startDate: '2024-01-01', recruiterId: 'um_1', quartersAchievedInYear: 4, contracts: [mkContract('c1', 100_000_000, 30)] }),
      mkTvv({ id: 'u1_2', name: 'U1-2', startDate: '2024-01-01', recruiterId: 'um_1', contracts: [mkContract('c2', 100_000_000, 30)] }),
      mkTvv({ id: 'u1_3', name: 'U1-3', startDate: '2026-10-01', recruiterId: 'um_1', contracts: [mkContract('c3', 100_000_000, 30)] }),
      // Nhóm UM 2 (300tr FYP, 90tr FYC, 0 TVVm HĐC -> Quý-TN 4% -> BM hưởng 7%)
      mkTvv({ id: 'u2_1', name: 'U2-1', startDate: '2024-01-01', recruiterId: 'um_2', contracts: [mkContract('c4', 150_000_000, 30)] }),
      mkTvv({ id: 'u2_2', name: 'U2-2', startDate: '2024-01-01', recruiterId: 'um_2', contracts: [mkContract('c5', 150_000_000, 30)] }),
      // Nhóm UM 3 (100tr FYP < 150tr, 30tr FYC -> Quý-TN 0% -> BM hưởng 3%)
      mkTvv({ id: 'u3_1', name: 'U3-1', startDate: '2024-01-01', recruiterId: 'um_3', contracts: [mkContract('c6', 100_000_000, 30)] }),
    ];

    const mkUm = (id: string, directTvvIds: string[]): ManagerUM => ({
      id,
      name: id,
      agentCode: 'D263700000',
      startDate: '2023-01-01',
      roleEffectiveDate: '2024-01-01',
      managerType: 'internal',
      pumIds: [],
      directTvvIds,
      pr15Group: 95,
      tltpQuarterGroup: 88,
      quarterCollectedPremiumGroup: 300_000_000,
      quarterPriorGroupFYP: 0,
      quarterPriorGroupFYC: 0,
      quarterPriorActiveTurns: 0,
      quarterPriorDirectNewHDC: 0,
      newlyPromotedInQuarter: true,
      quartersAchievedInYear: 4,
      annualGroupFYP: 600_000_000,
      spunOffUms: [],
    });

    const bm = mkEmptyBm({
      indirectUmIds: ['um_1', 'um_2', 'um_3'],
      pr15Division: 95,
      tltpQuarterDivision: 88,
      quarterCollectedPremiumDivision: 400_000_000,
      quarterPriorDivisionFYP: 100_000_000, // 100tr + 700tr = 800tr >= 750tr
      annualDivisionFYP: 6_500_000_000, // 6–<8 tỷ => 30tr
    });

    const ev = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 12, includeQuarterly: true, includeAnnual: true }),
      tvvs,
      pums: [],
      ums: [
        mkUm('um_1', ['u1_1', 'u1_2', 'u1_3']),
        mkUm('um_2', ['u2_1', 'u2_2']),
        mkUm('um_3', ['u3_1']),
      ],
      bm,
      memos: [],
    });

    expect(ev.tvvMap['u1_1'].thirteenthMonthBonus).toBe(10_000_000);
    expect(ev.umMap['um_1'].quarterStandardRate).toBe(0.14);
    expect(ev.umMap['um_1'].quarterlyBonus).toBe(12_600_000);
    expect(ev.umMap['um_2'].quarterStandardRate).toBe(0.04);
    expect(ev.umMap['um_2'].quarterlyBonus).toBe(3_600_000);
    expect(ev.umMap['um_3'].quarterlyBonus).toBe(0);
    // BM Quý = (90tr * 15% + 90tr * 7% + 30tr * 3%) * 100% = 13.5tr + 6.3tr + 0.9tr = 20.7tr
    expect(ev.bmResult.quarterlyBmBonus).toBe(20_700_000);
    expect(ev.bmResult.annualBmBonus).toBe(30_000_000);
  });

  it('Kiểm chứng khử trùng lặp TVV toàn Ban (BM Direct vs Indirect UM) & Thù lao Bắt kịp 3 tháng PUM Tuyển ngang T3', () => {
    const tvvs: AgentTVV[] = [
      mkTvv({ id: 'd1', name: 'TVV 1', startDate: '2026-09-01', recruiterId: 'pum_lat', contracts: [mkContract('cd1', 30_000_000, 30)] }),
      mkTvv({ id: 'd2', name: 'TVV 2', startDate: '2026-09-01', recruiterId: 'pum_lat', contracts: [mkContract('cd2', 30_000_000, 30)] }),
      mkTvv({ id: 'd3', name: 'TVV 3', startDate: '2026-09-01', recruiterId: 'pum_lat', contracts: [mkContract('cd3', 20_000_000, 30)] }),
    ];

    const pumLat: ManagerPUM = {
      id: 'pum_lat',
      name: 'PUM Tuyển Ngang T3',
      agentCode: 'D267611111',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01', // T10/2026 = Tháng chức vụ 3
      managerType: 'lateral',
      tvvIds: ['d1', 'd2', 'd3'],
      personalContracts: [],
      priorRecruitedTVVm: 0,
      prior2MonthsFypTVVm: 0,
      lateralCatchUp: {
        priorBlockActualHDC: 3, // +3 T3 = 6/6 HĐC chặng T1-T3
        priorBlockPaidI: 2_000_000, // +2tr T3 = 4tr -> bắt kịp +2tr
        priorBlockActualFYP: 70_000_000, // +80tr T3 = 150tr/150tr (100%)
        priorBlockPaidII: 9_000_000, // +9.6tr T3 = 18.6tr -> bắt kịp +1.4tr
      },
    };

    const um1: ManagerUM = {
      id: 'um_dup',
      name: 'UM 1',
      agentCode: 'D263711111',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01',
      managerType: 'internal',
      pumIds: ['pum_lat'],
      directTvvIds: [],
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
      spunOffUms: [],
    };

    // Cố tình gán trùng TVV 'd1' vào cả nhóm trực tiếp của BM lẫn gián tiếp qua UM 1
    const bm = mkEmptyBm({
      directTvvIds: ['d1'],
      indirectUmIds: ['um_dup'],
    });

    const ev = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 10 }),
      tvvs,
      pums: [pumLat],
      ums: [um1],
      bm,
      memos: [],
    });

    // Không được đếm trùng 'd1': tổng Ban vẫn là 80tr & 3 HĐC (không phải 110tr & 4 HĐC)
    expect(ev.bmResult.divisionTotalFYP).toBe(80_000_000);
    expect(ev.bmResult.divisionStandardActiveCount).toBe(3);

    // Kiểm chứng PUM Tuyển ngang T3 Bắt kịp chặng 3 tháng
    const pr = ev.pumMap['pum_lat'];
    expect(pr.roleMonth).toBe(3);
    expect(pr.lateralBonusI).toBe(2_000_000);
    expect(pr.lateralBonusII).toBe(9_600_000); // 80/60 >= 1.3 => 120% * 8tr
    expect(pr.lateralCatchUpBonus).toBe(3_400_000); // +2tr (i) + 1.4tr (ii)
    expect(pr.lateralTotalBonus).toBe(15_000_000);
  });

  it('Kiểm chứng trích xuất nội dung slide PowerPoint (.pptx) phía client hoàn toàn offline', async () => {
    const encoder = new TextEncoder();
    const files: Array<{ name: string; data: Uint8Array }> = [
      {
        name: 'ppt/slides/slide2.xml',
        data: encoder.encode('<p:sld><a:p><a:t>Thưởng 5 triệu đồng</a:t></a:p></p:sld>'),
      },
      {
        name: 'ppt/slides/slide1.xml',
        data: encoder.encode('<p:sld><a:p><a:t>Thi đua Tháng 11 &amp; Q4</a:t></a:p></p:sld>'),
      },
    ];

    // Đóng gói tệp ZIP chuẩn (phương thức Stored = 0) trong bộ nhớ
    const localParts: Uint8Array[] = [];
    const cdParts: Uint8Array[] = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = encoder.encode(f.name);
      const local = new Uint8Array(30 + nameBytes.length + f.data.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(8, 0, true);
      lv.setUint32(18, f.data.length, true);
      lv.setUint32(22, f.data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);
      local.set(f.data, 30 + nameBytes.length);
      localParts.push(local);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(20, f.data.length, true);
      cv.setUint32(24, f.data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      cdParts.push(cd);

      offset += local.length;
    }

    const cdOffset = offset;
    const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdOffset, true);

    const totalLen = cdOffset + cdSize + eocd.length;
    const zip = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of [...localParts, ...cdParts, eocd]) {
      zip.set(p, pos);
      pos += p.length;
    }

    const extracted = await extractTextFromPptxArrayBuffer(zip.buffer);
    expect(extracted).toContain('SLIDE 1');
    expect(extracted).toContain('Thi đua Tháng 11 & Q4');
    expect(extracted).toContain('SLIDE 2');
    expect(extracted).toContain('Thưởng 5 triệu đồng');
    // Đảm bảo Slide 1 luôn đứng trước Slide 2
    expect(extracted.indexOf('SLIDE 1')).toBeLessThan(extracted.indexOf('SLIDE 2'));
  });

  it('Kiểm chứng cloneStateForForecast dịch chuyển ngày HĐ sang tháng sau (kẹp cuối tháng, không ăn trùng KĐVV T10 ở T11)', () => {
    const sample = createSampleBanBinhState(10);
    // Thêm HĐ ngày 31/10 để kiểm chứng kẹp cuối tháng 11 (30/11) trên TVV, PUM và 15/10 -> 15/11 trên UM
    const cuong = sample.tvvs.find((t) => t.id === 'tvv_nvcuong');
    if (cuong) {
      cuong.contracts.push(mkContract('c_oct31', 15_000_000, 35, '2026-10-31'));
    }
    sample.pums[0].personalContracts.push(mkContract('pc_pum_oct31', 10_000_000, 30, '2026-10-31'));
    sample.ums[0].personalContracts = [mkContract('pc_um_oct15', 12_000_000, 30, '2026-10-15')];

    // Bổ sung 1 Memo nhân bản cho Tháng 11 lọc theo ngày 01/11–07/11
    const memoNov: MemoProgram = {
      id: 'memo_nov_week1',
      name: 'Khởi động Tháng 11 (Nhân bản Offline)',
      docNumber: 'KDVV-T11/2026',
      startDate: '2026-11-01',
      endDate: '2026-11-07',
      enabled: true,
      description: 'HĐ nộp 01/11–07/11 có IP >= 6tr; tổng >= 30tr thưởng 1,5tr.',
      targets: ['TVV'],
      conditionType: 'total_ip',
      filterByContractDate: true,
      minContractIP: 6_000_000,
      tiers: [{ id: 't1', minThreshold: 30_000_000, rewardType: 'fixed', rewardValue: 1_500_000 }],
    };
    sample.memos.push(memoNov);

    // Ở Tháng 10 gốc: Cao Thị Lan ăn KĐVV T10 (2 HĐ 03/10 & 06/10 = 40tr -> 2,5tr) và KHÔNG ăn Memo T11
    const evalOct = evaluateSystem(sample);
    const lanOct = evalOct.tvvMap['tvv_ctlan'];
    expect(lanOct.memoAwards.find((a) => a.memoId === 'memo_khoi_dong_vung_vang')?.cashAmount).toBe(
      2_500_000
    );
    expect(lanOct.memoAwards.some((a) => a.memoId === 'memo_nov_week1')).toBe(false);

    // Mở What-If dự báo Tháng 11/2026 -> ngày HĐ phải dịch chuyển sang Tháng 11
    const novState = cloneStateForForecast(sample, 2026, 11);
    expect(novState.settings.evalYear).toBe(2026);
    expect(novState.settings.evalMonth).toBe(11);

    const lanNovRaw = novState.tvvs.find((t) => t.id === 'tvv_ctlan');
    expect(lanNovRaw?.contracts.map((c) => c.submitDate)).toEqual([
      '2026-11-03',
      '2026-11-06',
      '2026-11-19',
    ]);
    expect(lanNovRaw?.contracts.map((c) => c.issueDate)).toEqual([
      '2026-11-03',
      '2026-11-06',
      '2026-11-19',
    ]);

    // Kiểm chứng kẹp ngày 31/10 -> 30/11 trên TVV, PUM và 15/10 -> 15/11 trên UM
    const cuongNov = novState.tvvs.find((t) => t.id === 'tvv_nvcuong');
    expect(cuongNov?.contracts[0].submitDate).toBe('2026-11-30');
    expect(cuongNov?.contracts[0].issueDate).toBe('2026-11-30');
    expect(novState.pums[0].personalContracts[0].submitDate).toBe('2026-11-30');
    expect(novState.ums[0].personalContracts?.[0].submitDate).toBe('2026-11-15');
    // Dữ liệu gốc không bị biến đổi
    expect(sample.tvvs.find((t) => t.id === 'tvv_ctlan')?.contracts[0].submitDate).toBe('2026-10-03');

    // Ở Tháng 11: KĐVV T10 (02/10–07/10) KHÔNG còn ăn trùng, còn Memo T11 tính đúng 1,5tr!
    const evalNov = evaluateSystem(novState);
    const lanNov = evalNov.tvvMap['tvv_ctlan'];
    expect(lanNov.memoAwards.some((a) => a.memoId === 'memo_khoi_dong_vung_vang')).toBe(false);
    expect(lanNov.memoAwards.find((a) => a.memoId === 'memo_nov_week1')?.cashAmount).toBe(
      1_500_000
    );

    // Khi tắt cờ filterByContractDate trên KĐVV thì KĐVV tính trên toàn bộ 3 HĐ (60tr -> 6% = 3,6tr)
    const novNoDateFilter: SystemState = {
      ...novState,
      memos: novState.memos.map((m) =>
        m.builtInKey === 'khoi_dong_vung_vang' ? { ...m, filterByContractDate: false } : m
      ),
    };
    const lanNoFilter = evaluateSystem(novNoDateFilter).tvvMap['tvv_ctlan'];
    expect(
      lanNoFilter.memoAwards.find((a) => a.memoId === 'memo_khoi_dong_vung_vang')?.cashAmount
    ).toBe(3_600_000);
  });

  it('Kiểm chứng bộ máy Memo tùy chỉnh Offline cho PUM / UM / BM (filterByContractDate, minContractAFYP, per_contract_ip)', () => {
    const mkCustomContract = (
      id: string,
      ip: number,
      afyp: number,
      submitDate: string
    ): Contract => ({
      id,
      ip,
      fyp: ip,
      afyp,
      commissionRate: 30,
      totalPremium: afyp,
      submitDate,
      issueDate: submitDate,
    });

    const t1 = mkTvv({
      id: 't_m1',
      name: 'TVV M1',
      startDate: '2026-09-01',
      recruiterId: 'pum_m1',
      contracts: [
        mkCustomContract('cm1', 20_000_000, 20_000_000, '2026-11-05'), // Đạt tất cả ĐK
        mkCustomContract('cm2', 25_000_000, 10_000_000, '2026-11-06'), // Loại vì AFYP < 15tr
        mkCustomContract('cm3', 30_000_000, 30_000_000, '2026-11-20'), // Loại vì ngoài khoảng ngày 01–10/11
      ],
    });
    const t2 = mkTvv({
      id: 't_m2',
      name: 'TVV M2',
      startDate: '2026-09-01',
      recruiterId: 'pum_m1',
      contracts: [
        mkCustomContract('cm4', 40_000_000, 40_000_000, '2026-11-08'), // Đạt tất cả ĐK
      ],
    });
    const t3 = mkTvv({
      id: 't_m3',
      name: 'TVV M3',
      startDate: '2026-09-01',
      recruiterId: 'um_m1',
      contracts: [
        mkCustomContract('cm5', 15_000_000, 10_000_000, '2026-11-04'), // Loại vì AFYP < 15tr
      ],
    });

    const pum: ManagerPUM = {
      id: 'pum_m1',
      name: 'PUM Memo Test',
      agentCode: 'D267600111',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01',
      managerType: 'internal',
      tvvIds: ['t_m1', 't_m2'],
      personalContracts: [],
      priorRecruitedTVVm: 0,
      prior2MonthsFypTVVm: 0,
    };

    const um: ManagerUM = {
      id: 'um_m1',
      name: 'UM Memo Test',
      agentCode: 'D263700111',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01',
      managerType: 'internal',
      pumIds: ['pum_m1'],
      directTvvIds: ['t_m3'],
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
      spunOffUms: [],
    };

    const memoPerContract: MemoProgram = {
      id: 'custom_per_contract',
      name: 'Thưởng từng HĐ chuẩn cho Quản lý',
      docNumber: 'CUSTOM-PC-T11',
      startDate: '2026-11-01',
      endDate: '2026-11-10',
      enabled: true,
      description: 'Tính theo từng HĐ nộp 01–10/11 có AFYP >= 15tr.',
      targets: ['PUM', 'UM', 'BM'],
      conditionType: 'per_contract_ip',
      filterByContractDate: true,
      minContractAFYP: 15_000_000,
      tiers: [
        { id: 'pc1', minThreshold: 18_000_000, rewardType: 'fixed', rewardValue: 500_000 },
        { id: 'pc2', minThreshold: 35_000_000, rewardType: 'fixed', rewardValue: 1_500_000 },
      ],
    };

    const memoQualCount: MemoProgram = {
      id: 'custom_qual_count',
      name: 'Nhân bản Thủ lĩnh dẫn đường T11',
      docNumber: 'CV-2775-T11',
      startDate: '2026-11-01',
      endDate: '2026-11-10',
      enabled: true,
      description: 'Đếm số TVV đạt >= 15tr IP từ HĐ nộp 01–10/11 có AFYP >= 15tr.',
      targets: ['UM', 'BM'],
      conditionType: 'qualified_tvv_count',
      filterByContractDate: true,
      minContractAFYP: 15_000_000,
      tvvMinIPForCount: 15_000_000,
      tiers: [
        { id: 'qc1', minThreshold: 1, rewardType: 'fixed', rewardValue: 1_000_000 },
        { id: 'qc2', minThreshold: 2, rewardType: 'fixed', rewardValue: 3_000_000 },
        { id: 'qc3', minThreshold: 3, rewardType: 'fixed', rewardValue: 6_000_000 },
      ],
    };

    const memoTotalIp: MemoProgram = {
      id: 'custom_total_ip_bm',
      name: 'Thưởng tổng IP Ban tuần 1 T11',
      docNumber: 'CUSTOM-IP-BM-T11',
      startDate: '2026-11-01',
      endDate: '2026-11-10',
      enabled: true,
      description: 'Chỉ cộng IP các HĐ nộp 01–10/11 có AFYP >= 15tr.',
      targets: ['BM'],
      conditionType: 'total_ip',
      filterByContractDate: true,
      minContractAFYP: 15_000_000,
      tiers: [
        { id: 'ti1', minThreshold: 50_000_000, rewardType: 'percent_ip', rewardValue: 5 },
        { id: 'ti2', minThreshold: 100_000_000, rewardType: 'percent_ip', rewardValue: 10 },
      ],
    };

    const ev = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [t1, t2, t3],
      pums: [pum],
      ums: [um],
      bm: mkEmptyBm({ indirectUmIds: ['um_m1'] }),
      memos: [memoPerContract, memoQualCount, memoTotalIp],
    });

    // Chỉ có cm1 (20tr -> 500k) và cm4 (40tr -> 1,5tr) vượt qua cả 2 bộ lọc ngày & AFYP >= 15tr => 2tr
    expect(
      ev.pumMap['pum_m1'].memoAwards.find((a) => a.memoId === 'custom_per_contract')?.cashAmount
    ).toBe(2_000_000);
    expect(ev.pumMap['pum_m1'].memoCashTotal).toBe(2_000_000);

    // UM: per_contract_ip (2tr) + qualified_tvv_count (2 TVV t_m1 & t_m2 đạt; t_m3 bị loại do AFYP 10tr < 15tr => 3tr) = 5tr
    expect(
      ev.umMap['um_m1'].memoAwards.find((a) => a.memoId === 'custom_per_contract')?.cashAmount
    ).toBe(2_000_000);
    expect(
      ev.umMap['um_m1'].memoAwards.find((a) => a.memoId === 'custom_qual_count')?.cashAmount
    ).toBe(3_000_000);
    expect(ev.umMap['um_m1'].memoCashTotal).toBe(5_000_000);

    // BM: per_contract_ip (2tr) + qualified_tvv_count (3tr) + total_ip (60tr lọc ĐK * 5% = 3tr, không phải 130tr * 10%) = 8tr
    expect(
      ev.bmResult.memoAwards.find((a) => a.memoId === 'custom_per_contract')?.cashAmount
    ).toBe(2_000_000);
    expect(
      ev.bmResult.memoAwards.find((a) => a.memoId === 'custom_qual_count')?.cashAmount
    ).toBe(3_000_000);
    expect(
      ev.bmResult.memoAwards.find((a) => a.memoId === 'custom_total_ip_bm')?.cashAmount
    ).toBe(3_000_000);
    expect(ev.bmResult.memoCashTotal).toBe(8_000_000);
  });

  it('Kiểm chứng nhân bản CV 2775 Offline (minContractsPerTvv >= 2, tvvMinIPForCount = 0) & bất biến issueDate/What-If adjustTvvIpForWhatIf', () => {
    const mkC = (
      id: string,
      ip: number,
      fyp: number,
      afyp: number,
      totalPremium: number,
      submitDate: string,
      issueDate?: string
    ): Contract => ({
      id,
      ip,
      fyp,
      afyp,
      commissionRate: 30,
      totalPremium,
      submitDate,
      issueDate: issueDate ?? submitDate,
    });

    // 1. Nhân bản CV 2775 sang quy tắc Offline (builtInKey = undefined)
    const cv2775Preloaded = createPreloadedMemos(10).find((m) => m.builtInKey === 'cv_2775')!;
    const cv2775CloneNov: MemoProgram = {
      ...JSON.parse(JSON.stringify(cv2775Preloaded)),
      id: 'cv2775_clone_nov',
      builtInKey: undefined,
      enabled: true,
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      filterByContractDate: true,
    };

    const tvvOneContract = mkTvv({
      id: 't_1hd',
      name: 'TVV 1 HĐ Lớn',
      startDate: '2026-09-01',
      recruiterId: 'um_c',
      // Chỉ có 1 HĐ >= 12tr AFYP -> KHÔNG đạt >= 2 HĐ chuẩn!
      contracts: [mkC('c1', 20_000_000, 20_000_000, 20_000_000, 20_000_000, '2026-11-05')],
    });
    const tvvTwoLowIp = mkTvv({
      id: 't_2hd_lowip',
      name: 'TVV 2 HĐ Chuẩn AFYP',
      startDate: '2026-09-01',
      recruiterId: 'um_c',
      // 2 HĐ mỗi HĐ AFYP = 12tr, IP = 5tr (tổng IP 10tr < 12tr nhưng đạt >= 2 HĐ chuẩn AFYP >= 12tr!)
      contracts: [
        mkC('c2', 5_000_000, 5_000_000, 12_000_000, 12_000_000, '2026-11-06'),
        mkC('c3', 5_000_000, 5_000_000, 12_000_000, 12_000_000, '2026-11-09'),
      ],
    });
    const tvvTwoStd = mkTvv({
      id: 't_2hd_std',
      name: 'TVV 2 HĐ Chuẩn Đủ',
      startDate: '2026-09-01',
      recruiterId: 'um_c',
      contracts: [
        mkC('c4', 15_000_000, 15_000_000, 15_000_000, 15_000_000, '2026-11-04'),
        mkC('c5', 15_000_000, 15_000_000, 15_000_000, 15_000_000, '2026-11-12'),
      ],
    });

    const umC: ManagerUM = {
      id: 'um_c',
      name: 'UM CV2775 Clone',
      agentCode: 'D263700222',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01',
      managerType: 'internal',
      pumIds: [],
      directTvvIds: ['t_1hd', 't_2hd_lowip', 't_2hd_std'],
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
      spunOffUms: [],
    };

    const evClone = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [tvvOneContract, tvvTwoLowIp, tvvTwoStd],
      pums: [],
      ums: [umC],
      bm: mkEmptyBm({ indirectUmIds: ['um_c'] }),
      memos: [cv2775CloneNov],
    });
    // Đúng 2 TVV đạt (t_2hd_lowip & t_2hd_std); t_1hd bị loại vì chỉ có 1 HĐ -> mốc 2 TVV = 2.000.000 đ
    expect(
      evClone.umMap['um_c'].memoAwards.find((a) => a.memoId === 'cv2775_clone_nov')?.cashAmount
    ).toBe(2_000_000);

    // 2. Kiểm chứng adjustTvvIpForWhatIf bảo toàn tỷ lệ FYP/AFYP/totalPremium ở cả HĐ cuối & chống lệch tổng làm tròn
    const tvvRatios = mkTvv({
      id: 't_ratio',
      name: 'TVV Tỷ Lệ',
      contracts: [
        mkC('r1', 10_000_000, 10_000_000, 15_000_000, 16_000_000, '2026-10-10'),
        mkC('r2', 20_000_000, 18_000_000, 30_000_000, 32_000_000, '2026-10-31', '2026-11-02'),
      ],
    });
    const tvvTiny = mkTvv({
      id: 't_tiny',
      name: 'TVV Biên Làm Tròn',
      contracts: [
        mkC('b1', 1, 1, 1, 1, '2026-10-05'),
        mkC('b2', 1, 1, 1, 1, '2026-10-06'),
        mkC('b3', 1, 1, 1, 1, '2026-10-07'),
        mkC('b4', 1, 1, 1, 1, '2026-10-08'),
      ],
    });
    const baseSt: SystemState = {
      settings: baseSettings({ evalYear: 2026, evalMonth: 10 }),
      tvvs: [tvvRatios, tvvTiny],
      pums: [],
      ums: [],
      bm: mkEmptyBm(),
      memos: [],
    };

    const scaled = adjustTvvIpForWhatIf(baseSt, 't_ratio', 60_000_000);
    const scaledContracts = scaled.tvvs[0].contracts;
    expect(scaledContracts[0].ip).toBe(20_000_000);
    expect(scaledContracts[0].afyp).toBe(30_000_000);
    expect(scaledContracts[0].totalPremium).toBe(32_000_000);
    expect(scaledContracts[1].ip).toBe(40_000_000);
    expect(scaledContracts[1].fyp).toBe(36_000_000);
    expect(scaledContracts[1].afyp).toBe(60_000_000);
    expect(scaledContracts[1].totalPremium).toBe(64_000_000);

    const scaledTiny = adjustTvvIpForWhatIf(baseSt, 't_tiny', 2);
    const tinySum = scaledTiny.tvvs[1].contracts.reduce((s, c) => s + c.ip, 0);
    expect(tinySum).toBe(2);

    // 3. Kiểm chứng cloneStateForForecast giữ bất biến issueDate >= submitDate khi nộp 31/10 phát hành 02/11
    const shifted = cloneStateForForecast(baseSt, 2026, 11);
    expect(shifted.tvvs[0].contracts[1].submitDate).toBe('2026-11-30');
    expect(shifted.tvvs[0].contracts[1].issueDate).toBe('2026-11-30');
  });

  // ==========================================================================
  // BỘ TEST MỚI THÁNG 11/2026 & NÂNG CẤP UPLOAD / PARSER CÔNG VĂN OFFLINE
  // ==========================================================================

  /** Helper tạo hợp đồng đầy đủ tham số (IP, AFYP, ngày nộp, ngày phát hành) */
  function mkNovContract(
    id: string,
    ip: number,
    options?: {
      afyp?: number;
      submitDate?: string;
      issueDate?: string;
      commissionRate?: number;
    }
  ): Contract {
    const submitDate = options?.submitDate ?? '2026-11-10';
    const afyp = options?.afyp ?? ip;
    return {
      id,
      ip,
      fyp: ip,
      afyp,
      commissionRate: options?.commissionRate ?? 35,
      totalPremium: afyp,
      submitDate,
      issueDate: options?.issueDate ?? submitDate,
    };
  }

  /** Helper đóng gói tệp ZIP trong bộ nhớ (hỗ trợ cả Stored = 0 và Deflate-raw = 8) */
  async function buildInMemoryZip(
    files: Array<{ name: string; content: string }>,
    useDeflate = false
  ): Promise<ArrayBuffer> {
    const encoder = new TextEncoder();
    const localParts: Uint8Array[] = [];
    const cdParts: Uint8Array[] = [];
    let offset = 0;

    const compressRaw = async (raw: Uint8Array): Promise<Uint8Array> => {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(raw);
      writer.close();
      const reader = cs.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.length;
        }
      }
      const out = new Uint8Array(total);
      let p = 0;
      for (const ch of chunks) {
        out.set(ch, p);
        p += ch.length;
      }
      return out;
    };

    for (const f of files) {
      const nameBytes = encoder.encode(f.name);
      const rawBytes = encoder.encode(f.content);
      const method = useDeflate && typeof CompressionStream !== 'undefined' ? 8 : 0;
      const payload = method === 8 ? await compressRaw(rawBytes) : rawBytes;

      const local = new Uint8Array(30 + nameBytes.length + payload.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(8, method, true);
      lv.setUint32(18, payload.length, true);
      lv.setUint32(22, rawBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);
      local.set(payload, 30 + nameBytes.length);
      localParts.push(local);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(10, method, true);
      cv.setUint32(20, payload.length, true);
      cv.setUint32(24, rawBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      cdParts.push(cd);

      offset += local.length;
    }

    const cdOffset = offset;
    const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdOffset, true);

    const zip = new Uint8Array(cdOffset + cdSize + eocd.length);
    let pos = 0;
    for (const p of [...localParts, ...cdParts, eocd]) {
      zip.set(p, pos);
      pos += p.length;
    }
    return zip.buffer;
  }

  // ==========================================================================
  // KỊCH BẢN MỚI 1: Nhấn ga khởi động (03–07/11/2026, hạn PH 20/11/2026)
  // ==========================================================================
  it('Nhấn ga khởi động (03–07/11/2026, hạn PH 20/11/2026): đủ 7 nấc PĐT/HĐ, loại HĐ ngoài ngày nộp / quá hạn PH và chặn trần 100tr', () => {
    const memoNgkd = createPreloadedMemos(11).find((m) => m.builtInKey === 'nhan_ga_khoi_dong')!;
    expect(memoNgkd).toBeDefined();
    expect(memoNgkd.startDate).toBe('2026-11-03');
    expect(memoNgkd.endDate).toBe('2026-11-07');
    expect(memoNgkd.maxIssueDate).toBe('2026-11-20');
    expect(memoNgkd.conditionType).toBe('per_contract_ip');
    expect(memoNgkd.maxCap).toBe(100_000_000);
    expect(memoNgkd.tiers).toHaveLength(7);

    const onlyNgkd = [{ ...memoNgkd, enabled: true }];
    const evalOneContract = (c: Contract) =>
      calculateTvvIncome(
        mkTvv({ id: 't_ng', name: 'TVV Test NGKĐ', startDate: '2026-08-01', contracts: [c] }),
        baseSettings({ evalYear: 2026, evalMonth: 11 }),
        onlyNgkd
      ).memoCashTotal;

    // Kiểm chứng từng nấc trong đủ 7 nấc PĐT/HĐ (+ dưới ngưỡng 10tr & mốc % trung gian)
    expect(evalOneContract(mkNovContract('ng0', 9_900_000, { submitDate: '2026-11-03', issueDate: '2026-11-10' }))).toBe(0);
    expect(evalOneContract(mkNovContract('ng1', 10_000_000, { submitDate: '2026-11-03', issueDate: '2026-11-10' }))).toBe(500_000);
    expect(evalOneContract(mkNovContract('ng2', 20_000_000, { submitDate: '2026-11-04', issueDate: '2026-11-12' }))).toBe(1_000_000);
    expect(evalOneContract(mkNovContract('ng3', 30_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-15' }))).toBe(1_800_000);
    expect(evalOneContract(mkNovContract('ng4', 40_000_000, { submitDate: '2026-11-06', issueDate: '2026-11-18' }))).toBe(2_500_000);
    expect(evalOneContract(mkNovContract('ng5', 50_000_000, { submitDate: '2026-11-07', issueDate: '2026-11-20' }))).toBe(3_000_000); // 6% * 50tr
    expect(evalOneContract(mkNovContract('ng5b', 55_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-19' }))).toBe(3_300_000); // 6% * 55tr
    expect(evalOneContract(mkNovContract('ng6', 60_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-20' }))).toBe(4_200_000); // 7% * 60tr
    expect(evalOneContract(mkNovContract('ng7', 80_000_000, { submitDate: '2026-11-07', issueDate: '2026-11-20' }))).toBe(6_400_000); // 8% * 80tr

    // Loại HĐ nộp ngoài 03–07/11 và HĐ phát hành sau 20/11/2026
    expect(evalOneContract(mkNovContract('ng_early', 40_000_000, { submitDate: '2026-11-02', issueDate: '2026-11-10' }))).toBe(0);
    expect(evalOneContract(mkNovContract('ng_late_sub', 40_000_000, { submitDate: '2026-11-08', issueDate: '2026-11-15' }))).toBe(0);
    expect(evalOneContract(mkNovContract('ng_late_iss', 80_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-21' }))).toBe(0);

    // Chặn trần 100.000.000 đ (cả trên 1 HĐ rất lớn lẫn cộng dồn nhiều HĐ)
    expect(evalOneContract(mkNovContract('ng_cap1', 1_500_000_000, { submitDate: '2026-11-04', issueDate: '2026-11-15' }))).toBe(100_000_000);
    const multiCapRes = calculateTvvIncome(
      mkTvv({
        id: 't_ng_cap2',
        name: 'TVV Trần 100tr',
        startDate: '2026-08-01',
        contracts: [
          mkNovContract('ng_m1', 800_000_000, { submitDate: '2026-11-03', issueDate: '2026-11-12' }), // 64tr
          mkNovContract('ng_m2', 800_000_000, { submitDate: '2026-11-06', issueDate: '2026-11-20' }), // 64tr -> tổng 128tr -> chặn 100tr
        ],
      }),
      baseSettings({ evalYear: 2026, evalMonth: 11 }),
      onlyNgkd
    );
    expect(multiCapRes.memoCashTotal).toBe(100_000_000);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 2: Tiếp đà về đích (16–21/11/2026, hạn PH 04/12/2026)
  // ==========================================================================
  it('Tiếp đà về đích (16–21/11/2026, hạn PH 04/12/2026): xét bậc AFYP/HĐ nhân % × PĐT/HĐ, loại IP < 6tr, loại PH sau 04/12 và chặn trần 100tr', () => {
    const memoTdvd = createPreloadedMemos(11).find((m) => m.builtInKey === 'tiep_da_ve_dich')!;
    expect(memoTdvd).toBeDefined();
    expect(memoTdvd.startDate).toBe('2026-11-16');
    expect(memoTdvd.endDate).toBe('2026-11-21');
    expect(memoTdvd.maxIssueDate).toBe('2026-12-04');
    expect(memoTdvd.conditionType).toBe('per_contract_afyp');
    expect(memoTdvd.minContractIP).toBe(6_000_000);
    expect(memoTdvd.maxCap).toBe(100_000_000);
    expect(memoTdvd.tiers).toHaveLength(5);

    const onlyTdvd = [{ ...memoTdvd, enabled: true }];
    const evalOne = (c: Contract) =>
      calculateTvvIncome(
        mkTvv({ id: 't_td', name: 'TVV Test TĐVĐ', startDate: '2026-08-01', contracts: [c] }),
        baseSettings({ evalYear: 2026, evalMonth: 11 }),
        onlyTdvd
      ).memoCashTotal;

    // Kiểm chứng đủ 5 nấc với AFYP != IP (xét bậc AFYP, nhân % trên IP/PĐT)
    expect(evalOne(mkNovContract('td1', 10_000_000, { afyp: 13_000_000, submitDate: '2026-11-16', issueDate: '2026-11-25' }))).toBe(300_000); // 3% * 10tr
    expect(evalOne(mkNovContract('td2', 12_000_000, { afyp: 20_000_000, submitDate: '2026-11-17', issueDate: '2026-11-28' }))).toBe(480_000); // 4% * 12tr
    expect(evalOne(mkNovContract('td3', 15_000_000, { afyp: 30_000_000, submitDate: '2026-11-18', issueDate: '2026-12-01' }))).toBe(750_000); // 5% * 15tr
    expect(evalOne(mkNovContract('td4', 25_000_000, { afyp: 50_000_000, submitDate: '2026-11-19', issueDate: '2026-12-03' }))).toBe(1_500_000); // 6% * 25tr
    expect(evalOne(mkNovContract('td5', 35_000_000, { afyp: 70_000_000, submitDate: '2026-11-21', issueDate: '2026-12-04' }))).toBe(2_800_000); // 8% * 35tr

    // Biên IP = 6tr đúng chuẩn vẫn đạt, còn IP = 5tr < 6tr dù AFYP = 20tr phải bị LOẠI!
    expect(evalOne(mkNovContract('td_ip6', 6_000_000, { afyp: 13_000_000, submitDate: '2026-11-18', issueDate: '2026-11-25' }))).toBe(180_000);
    expect(evalOne(mkNovContract('td_ip5', 5_000_000, { afyp: 20_000_000, submitDate: '2026-11-18', issueDate: '2026-11-25' }))).toBe(0);

    // Loại HĐ nộp ngoài 16–21/11 và HĐ phát hành sau 04/12/2026
    expect(evalOne(mkNovContract('td_early', 15_000_000, { afyp: 30_000_000, submitDate: '2026-11-15', issueDate: '2026-11-25' }))).toBe(0);
    expect(evalOne(mkNovContract('td_late_sub', 15_000_000, { afyp: 30_000_000, submitDate: '2026-11-22', issueDate: '2026-12-01' }))).toBe(0);
    expect(evalOne(mkNovContract('td_late_iss', 35_000_000, { afyp: 70_000_000, submitDate: '2026-11-21', issueDate: '2026-12-05' }))).toBe(0);

    // Chặn trần 100tr khi tổng các HĐ vượt 100tr
    const capRes = calculateTvvIncome(
      mkTvv({
        id: 't_td_cap',
        name: 'TVV Trần TĐVĐ',
        startDate: '2026-08-01',
        contracts: [
          mkNovContract('td_c1', 800_000_000, { afyp: 900_000_000, submitDate: '2026-11-16', issueDate: '2026-11-25' }), // 64tr
          mkNovContract('td_c2', 800_000_000, { afyp: 900_000_000, submitDate: '2026-11-20', issueDate: '2026-12-04' }), // 64tr -> 128tr -> chặn 100tr
        ],
      }),
      baseSettings({ evalYear: 2026, evalMonth: 11 }),
      onlyTdvd
    );
    expect(capRes.memoCashTotal).toBe(100_000_000);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 3: CV 3177 (TVV Tháng 11/2026)
  // ==========================================================================
  it('CV 3177 (TVV T11): Giải HĐ Di sản (18/35/50/81tr) + Duy trì T10 >=12tr + Năng động TVVm T11 (không cộng trùng) + Đặc biệt 4%/6% làm tròn 1.000đ + hạn PH 05/12', () => {
    const memo3177 = createPreloadedMemos(11).find((m) => m.builtInKey === 'cv_3177')!;
    expect(memo3177).toBeDefined();
    expect(memo3177.maxIssueDate).toBe('2026-12-05');
    expect(memo3177.roundToThousand).toBe(true);
    const only3177 = [{ ...memo3177, enabled: true }];
    const settingsNov = baseSettings({ evalYear: 2026, evalMonth: 11 });

    // Kiểm chứng hàm applyMemoRounding độc lập
    expect(applyMemoRounding(1_649_360, true)).toBe(1_649_000);
    expect(applyMemoRounding(1_600_560, true)).toBe(1_601_000);
    expect(applyMemoRounding(1_649_360, false)).toBe(1_649_360);

    // 1. Đủ 4 nấc Giải HĐ Di sản: TVV không duy trì T10 vs có duy trì T10 >=12tr vs TVVm vào làm T11 (không cộng trùng!)
    const tierExpectations = [
      { ip: 18_000_000, base: 500_000, plus: 500_000, specialPct: 0 },
      { ip: 35_000_000, base: 1_200_000, plus: 1_000_000, specialPct: 0 },
      { ip: 50_000_000, base: 3_000_000, plus: 1_500_000, specialPct: 4 },
      { ip: 81_000_000, base: 8_000_000, plus: 1_500_000, specialPct: 6 },
    ];
    for (const row of tierExpectations) {
      const sp = applyMemoRounding((row.ip * row.specialPct) / 100, true);
      // 1a. TVV cũ không duy trì T10 (prevMonthIP = 10tr < 12tr)
      const rNoPrev = calculateTvvIncome(
        mkTvv({
          id: `t_np_${row.ip}`,
          name: 'TVV Không Duy Trì',
          startDate: '2026-09-01',
          prevMonthIP: 10_000_000,
          contracts: [mkNovContract(`c_np_${row.ip}`, row.ip, { submitDate: '2026-11-15', issueDate: '2026-12-05' })],
        }),
        settingsNov,
        only3177
      );
      expect(rNoPrev.memoCashTotal).toBe(row.base + sp);

      // 1b. TVV cũ duy trì T10 (prevMonthIP = 12tr >= 12tr)
      const rPrev = calculateTvvIncome(
        mkTvv({
          id: `t_pr_${row.ip}`,
          name: 'TVV Duy Trì T10',
          startDate: '2026-09-01',
          prevMonthIP: 12_000_000,
          contracts: [mkNovContract(`c_pr_${row.ip}`, row.ip, { submitDate: '2026-11-15', issueDate: '2026-12-05' })],
        }),
        settingsNov,
        only3177
      );
      expect(rPrev.memoCashTotal).toBe(row.base + row.plus + sp);

      // 1c. TVVm vào làm T11 (cố tình điền prevMonthIP = 20tr -> KHÔNG được cộng trùng prevActiveBonus + newHireBonus!)
      const rNew = calculateTvvIncome(
        mkTvv({
          id: `t_nw_${row.ip}`,
          name: 'TVVm Vào Làm T11',
          startDate: '2026-11-02',
          prevMonthIP: 20_000_000,
          contracts: [mkNovContract(`c_nw_${row.ip}`, row.ip, { submitDate: '2026-11-15', issueDate: '2026-12-05' })],
        }),
        settingsNov,
        only3177
      );
      expect(rNew.memoCashTotal).toBe(row.base + row.plus + sp);
    }

    // 2. Làm tròn đến ngàn đồng:
    // 2a. 4% × 41.234.000 = 1.649.360 -> làm tròn xuống 1.649.000 đ (cộng Di sản 2 HĐ >=18tr = 1.000.000 đ -> tổng 2.649.000 đ)
    const rRoundDown = calculateTvvIncome(
      mkTvv({
        id: 't_rdown',
        name: 'TVV Làm Tròn Xuống',
        startDate: '2026-09-01',
        prevMonthIP: 0,
        contracts: [
          mkNovContract('rd1', 21_000_000, { submitDate: '2026-11-10', issueDate: '2026-11-20' }),
          mkNovContract('rd2', 20_234_000, { submitDate: '2026-11-18', issueDate: '2026-11-28' }),
        ],
      }),
      settingsNov,
      only3177
    );
    expect(rRoundDown.memoCashTotal).toBe(2_649_000);

    // 2b. 4% × 40.014.000 = 1.600.560 -> làm tròn lên 1.601.000 đ (HĐ < 18tr nên Di sản = 0 -> tổng 1.601.000 đ)
    const rRoundUp = calculateTvvIncome(
      mkTvv({
        id: 't_rup',
        name: 'TVV Làm Tròn Lên',
        startDate: '2026-09-01',
        prevMonthIP: 0,
        contracts: [
          mkNovContract('ru1', 15_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-12' }),
          mkNovContract('ru2', 15_000_000, { submitDate: '2026-11-12', issueDate: '2026-11-20' }),
          mkNovContract('ru3', 10_014_000, { submitDate: '2026-11-22', issueDate: '2026-12-01' }),
        ],
      }),
      settingsNov,
      only3177
    );
    expect(rRoundUp.memoCashTotal).toBe(1_601_000);

    // 2c. 6% × 61.550.000 = 3.693.000 đ (cộng Di sản 35tr duy trì = 2,2tr & 26,55tr duy trì = 1tr -> tổng 6.893.000 đ)
    const rSixPct = calculateTvvIncome(
      mkTvv({
        id: 't_6pct',
        name: 'TVV Đặc Biệt 6%',
        startDate: '2026-09-01',
        prevMonthIP: 15_000_000,
        contracts: [
          mkNovContract('s1', 35_000_000, { submitDate: '2026-11-08', issueDate: '2026-11-18' }),
          mkNovContract('s2', 26_550_000, { submitDate: '2026-11-24', issueDate: '2026-12-05' }),
        ],
      }),
      settingsNov,
      only3177
    );
    expect(rSixPct.memoCashTotal).toBe(6_893_000);

    // 3. Loại HĐ phát hành sau 05/12/2026 (cả Di sản lẫn Đặc biệt đều loại)
    const rLateIssue = calculateTvvIncome(
      mkTvv({
        id: 't_late3177',
        name: 'TVV Quá Hạn PH',
        startDate: '2026-09-01',
        prevMonthIP: 20_000_000,
        contracts: [
          mkNovContract('ok1', 20_000_000, { submitDate: '2026-11-10', issueDate: '2026-12-05' }), // Đạt Di sản 1tr
          mkNovContract('late1', 50_000_000, { submitDate: '2026-11-28', issueDate: '2026-12-06' }), // Loại vì PH 06/12 > 05/12!
        ],
      }),
      settingsNov,
      only3177
    );
    expect(rLateIssue.memoCashTotal).toBe(1_000_000); // Không ăn 50tr Di sản & không ăn Đặc biệt 6%!
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 4: CV 3176 (TN/UM & TB/BM quản lý nhóm trực tiếp T11/2026)
  // ==========================================================================
  it('CV 3176 (TN & TB QL nhóm trực tiếp T11): áp dụng cả UM lẫn BM có nhóm trực tiếp, PTLL lấy mức cao nhất/TVV, QL đỉnh cao 100/200/300/450tr (3,5%) làm tròn 1.000đ', () => {
    const memo3176 = createPreloadedMemos(11).find((m) => m.builtInKey === 'cv_3176')!;
    expect(memo3176).toBeDefined();
    expect(memo3176.appliesToBmDirectGroup).toBe(true);
    expect(memo3176.excludePersonalContracts).toBe(true);
    expect(memo3176.roundToThousand).toBe(true);
    expect(memo3176.maxIssueDate).toBe('2026-12-05');
    const only3176 = [{ ...memo3176, enabled: true }];

    // Nhóm UM 1: kiểm chứng PTLL mức cao nhất/TVV + loại HĐ cá nhân UM + loại HĐ quá hạn PH 06/12 + mốc 450tr (3,5%) làm tròn ngàn đồng
    const umTvvs: AgentTVV[] = [
      // TVVm T11 đạt 25tr (>=20tr VÀ >=24tr) -> chỉ lấy mức cao nhất 2.000.000 đ (KHÔNG cộng 500k)
      mkTvv({
        id: 'u_new25',
        name: 'TVVm T11 25tr',
        startDate: '2026-11-02',
        recruiterId: 'um_3176',
        contracts: [mkNovContract('u1', 25_000_000, { submitDate: '2026-11-10', issueDate: '2026-11-20' })],
      }),
      // TVVm T11 đạt 15tr (>=12tr <20tr) -> 1.000.000 đ
      mkTvv({
        id: 'u_new15',
        name: 'TVVm T11 15tr',
        startDate: '2026-11-04',
        recruiterId: 'um_3176',
        contracts: [mkNovContract('u2', 15_000_000, { submitDate: '2026-11-12', issueDate: '2026-11-22' })],
      }),
      // TVV cũ đạt 24tr (>=24tr) -> 500.000 đ
      mkTvv({
        id: 'u_old24',
        name: 'TVV Cũ 24tr',
        startDate: '2026-08-01',
        recruiterId: 'um_3176',
        contracts: [mkNovContract('u3', 24_000_000, { submitDate: '2026-11-14', issueDate: '2026-12-05' })],
      }),
      // TVV cũ đạt 387.234.000 đ (>=24tr -> 500k) + 1 HĐ 50tr phát hành 06/12 (bị loại!)
      // Tổng IP nhóm đủ ĐK = 25tr + 15tr + 24tr + 387.234tr = 451.234.000 đ -> 3,5% = 15.793.190 -> làm tròn 15.793.000 đ!
      mkTvv({
        id: 'u_big',
        name: 'TVV Lớn',
        startDate: '2026-06-01',
        recruiterId: 'um_3176',
        contracts: [
          mkNovContract('u4', 387_234_000, { submitDate: '2026-11-18', issueDate: '2026-12-02' }),
          mkNovContract('u4_late', 50_000_000, { submitDate: '2026-11-29', issueDate: '2026-12-06' }),
        ],
      }),
    ];

    // Nhóm TRỰC TIẾP của BM (gồm 1 directTvvIds + 1 directPumIds quản lý 2 TVV)
    const bmDirectTvvs: AgentTVV[] = [
      // TVVm T11 thuộc directTvvIds của BM: 22tr -> PTLL 2.000.000 đ
      mkTvv({
        id: 'bm_d_new22',
        name: 'BM Direct TVVm 22tr',
        startDate: '2026-11-03',
        recruiterId: 'bm_3176',
        contracts: [mkNovContract('bd1', 22_000_000, { submitDate: '2026-11-09', issueDate: '2026-11-19' })],
      }),
      // TVV cũ qua directPumIds của BM: 200tr -> PTLL 500.000 đ
      mkTvv({
        id: 'bm_p_old200',
        name: 'BM Direct PUM TVV 200tr',
        startDate: '2026-07-01',
        recruiterId: 'pum_bm_direct',
        contracts: [mkNovContract('bd2', 200_000_000, { submitDate: '2026-11-15', issueDate: '2026-12-01' })],
      }),
      // TVV cũ qua directPumIds của BM: 85tr -> PTLL 500.000 đ
      // Tổng IP nhóm trực tiếp BM = 22 + 200 + 85 = 307tr (>=300tr -> QL Đỉnh cao 9.000.000 đ; PTLL = 2tr + 500k + 500k = 3tr -> Tổng 12.000.000 đ!)
      mkTvv({
        id: 'bm_p_old85',
        name: 'BM Direct PUM TVV 85tr',
        startDate: '2026-07-01',
        recruiterId: 'pum_bm_direct',
        contracts: [mkNovContract('bd3', 85_000_000, { submitDate: '2026-11-20', issueDate: '2026-12-04' })],
      }),
    ];

    const pumBmDirect: ManagerPUM = {
      id: 'pum_bm_direct',
      name: 'PUM Nhóm Trực Tiếp BM',
      agentCode: 'D267600317',
      startDate: '2026-06-01',
      roleEffectiveDate: '2026-06-01',
      managerType: 'internal',
      tvvIds: ['bm_p_old200', 'bm_p_old85'],
      personalContracts: [],
      priorRecruitedTVVm: 0,
      prior2MonthsFypTVVm: 0,
    };

    const um3176: ManagerUM = {
      id: 'um_3176',
      name: 'UM CV 3176',
      agentCode: 'D263700317',
      startDate: '2025-01-01',
      roleEffectiveDate: '2025-01-01',
      managerType: 'internal',
      pumIds: [],
      directTvvIds: umTvvs.map((t) => t.id),
      // HĐ cá nhân 100tr của UM phải bị loại trừ khỏi CV 3176!
      personalContracts: [mkNovContract('um_pers', 100_000_000, { submitDate: '2026-11-10', issueDate: '2026-11-20' })],
      pr15Group: 100,
      tltpQuarterGroup: 100,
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

    const bm3176 = mkEmptyBm({
      id: 'bm_3176',
      name: 'BM Có Nhóm Trực Tiếp',
      directTvvIds: ['bm_d_new22'],
      directPumIds: ['pum_bm_direct'],
      indirectUmIds: ['um_3176'],
    });

    const ev = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [...umTvvs, ...bmDirectTvvs],
      pums: [pumBmDirect],
      ums: [um3176],
      bm: bm3176,
      memos: only3176,
    });

    // UM: PTLL = 2tr + 1tr + 500k + 500k = 4.000.000 đ; QL Đỉnh cao = round1k(3,5% * 451.234.000) = 15.793.000 đ => 19.793.000 đ
    expect(ev.umMap['um_3176'].memoCashTotal).toBe(19_793_000);
    // BM (vai trò quản lý nhóm trực tiếp — KHÔNG cộng nhóm gián tiếp um_3176): PTLL = 3.000.000 đ + QL Đỉnh cao (>=300tr) = 9.000.000 đ => 12.000.000 đ!
    expect(ev.bmResult.memoCashTotal).toBe(12_000_000);

    // Kiểm chứng thêm các mốc 100tr (3tr), 200tr (5tr) và làm tròn lên trên 450tr (3,5% * 451.245.000 = 15.793.575 -> 15.794.000)
    const testUmPeakOnly = (ip: number) => {
      const t = mkTvv({
        id: 't_pk',
        name: 'TVV Cũ',
        startDate: '2026-01-01',
        contracts: [mkNovContract('cpk', ip, { submitDate: '2026-11-10', issueDate: '2026-11-20' })],
      });
      const u: ManagerUM = { ...um3176, id: 'um_pk', directTvvIds: ['t_pk'], personalContracts: [] };
      const r = evaluateSystem({
        settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
        tvvs: [t],
        pums: [],
        ums: [u],
        bm: mkEmptyBm({ indirectUmIds: ['um_pk'] }),
        memos: only3176,
      });
      return r.umMap['um_pk'].memoCashTotal; // gồm 500k PTLL (TVV >= 24tr) + QL Đỉnh cao
    };
    expect(testUmPeakOnly(100_000_000)).toBe(500_000 + 3_000_000);
    expect(testUmPeakOnly(200_000_000)).toBe(500_000 + 5_000_000);
    expect(testUmPeakOnly(300_000_000)).toBe(500_000 + 9_000_000);
    expect(testUmPeakOnly(451_245_000)).toBe(500_000 + 15_794_000);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 5: CV 3175 (TB/BM Tháng 11/2026)
  // ==========================================================================
  it('CV 3175 (BM T11): PTLL (>=4/8/10 TVTC/TTN vào làm T11 đạt IP >=12tr -> 2/5/8tr) + QL đỉnh cao (200/300/420/600tr 3%) làm tròn 1.000đ + hạn PH 05/12', () => {
    const memo3175 = createPreloadedMemos(11).find((m) => m.builtInKey === 'cv_3175')!;
    expect(memo3175).toBeDefined();
    expect(memo3175.roundToThousand).toBe(true);
    expect(memo3175.maxIssueDate).toBe('2026-12-05');
    const only3175 = [{ ...memo3175, enabled: true }];

    const evalBmScenario = (
      newHireQualTvvs: number,
      extraOldIp: number,
      includeNewPumPersonal15m = false
    ) => {
      const tvvs: AgentTVV[] = [];
      for (let i = 0; i < newHireQualTvvs; i++) {
        tvvs.push(
          mkTvv({
            id: `nh_${i}`,
            name: `TVVm T11 ${i + 1}`,
            startDate: '2026-11-05',
            contracts: [mkNovContract(`cnh_${i}`, 12_000_000, { submitDate: '2026-11-12', issueDate: '2026-12-05' })],
          })
        );
      }
      // 1 TVVm T11 chỉ đạt 10tr (<12tr) -> không được đếm PTLL
      tvvs.push(
        mkTvv({
          id: 'nh_low',
          name: 'TVVm T11 10tr',
          startDate: '2026-11-05',
          contracts: [mkNovContract('cnh_low', 10_000_000, { submitDate: '2026-11-12', issueDate: '2026-11-20' })],
        })
      );
      // 1 TVVm T11 có HĐ 20tr nhưng phát hành 06/12 (>05/12) -> bị loại khỏi cả PTLL lẫn IP Ban!
      tvvs.push(
        mkTvv({
          id: 'nh_late',
          name: 'TVVm T11 Trễ PH',
          startDate: '2026-11-06',
          contracts: [mkNovContract('cnh_late', 20_000_000, { submitDate: '2026-11-29', issueDate: '2026-12-06' })],
        })
      );
      // 1 TVV cũ (code T9) -> KHÔNG được đếm PTLL, chỉ đóng góp IP Ban
      if (extraOldIp > 0) {
        tvvs.push(
          mkTvv({
            id: 'old_anchor',
            name: 'TVV Cũ Chủ Lực',
            startDate: '2026-09-01',
            contracts: [mkNovContract('cold', extraOldIp, { submitDate: '2026-11-15', issueDate: '2026-11-25' })],
          })
        );
      }

      const pums: ManagerPUM[] = includeNewPumPersonal15m
        ? [
            {
              id: 'pum_new_t11',
              name: 'TTN Mới Vào Làm T11',
              agentCode: 'D267699315',
              startDate: '2026-11-01',
              roleEffectiveDate: '2026-11-01',
              managerType: 'internal',
              tvvIds: [],
              personalContracts: [
                mkNovContract('cpum1', 15_000_000, { submitDate: '2026-11-10', issueDate: '2026-11-22' }),
              ],
              priorRecruitedTVVm: 0,
              prior2MonthsFypTVVm: 0,
            },
          ]
        : [];

      const um: ManagerUM = {
        id: 'um_3175',
        name: 'UM Ban 3175',
        agentCode: 'D263799315',
        startDate: '2025-01-01',
        roleEffectiveDate: '2025-01-01',
        managerType: 'internal',
        pumIds: pums.map((p) => p.id),
        directTvvIds: tvvs.map((t) => t.id),
        pr15Group: 100,
        tltpQuarterGroup: 100,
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

      return evaluateSystem({
        settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
        tvvs,
        pums,
        ums: [um],
        bm: mkEmptyBm({ indirectUmIds: ['um_3175'] }),
        memos: only3175,
      }).bmResult.memoCashTotal;
    };

    // 3 TVVm (chưa đủ 4) + IP Ban = 3*12 + 10 + 154 = 200tr -> PTLL 0đ + QL Đỉnh cao 4tr = 4.000.000 đ
    expect(evalBmScenario(3, 154_000_000, false)).toBe(4_000_000);
    // 3 TVVm + 1 TTN mới vào làm T11 bán cá nhân 15tr = đúng 4 người -> PTLL 2tr; IP Ban = 36+10+15+239 = 300tr -> QL Đỉnh cao 8tr => 10.000.000 đ
    expect(evalBmScenario(3, 239_000_000, true)).toBe(2_000_000 + 8_000_000);
    // 8 TVVm -> PTLL 5tr; IP Ban = 96+10+314 = 420tr -> QL Đỉnh cao 12tr => 17.000.000 đ
    expect(evalBmScenario(8, 314_000_000, false)).toBe(5_000_000 + 12_000_000);
    // 10 TVVm -> PTLL 8tr; IP Ban = 120+10+475.12tr = 605.120.000 đ -> 3% = 18.153.600 -> làm tròn 18.154.000 đ => 26.154.000 đ!
    expect(evalBmScenario(10, 475_120_000, false)).toBe(8_000_000 + 18_154_000);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 6: CV 2784 trong Tháng 11/2026 (cấp mã T10 lũy kế 2T & cấp mã T11 đạt ngay T11)
  // ==========================================================================
  it('CV 2784 trong Tháng 11/2026: TVVm cấp mã T10 đạt lũy kế 2T (1tr / NTD 500k), TVVm cấp mã T11 đạt ngay (1,5tr / NTD 1tr) & lọc hạn PH 30/11', () => {
    const memo2784 = createPreloadedMemos(11).find((m) => m.builtInKey === 'cv_2784')!;
    expect(memo2784).toBeDefined();
    expect(memo2784.maxIssueDate).toBe('2026-11-30');
    const only2784 = [{ ...memo2784, enabled: true }];

    const tvvOctCum = mkTvv({
      id: 't_oct_cum',
      name: 'TVVm Cấp Mã T10 Lũy Kế',
      startDate: '2026-10-08',
      recruiterId: 'pum_2784',
      completedAS1: true,
      prevMonthIP: 5_000_000,
      contracts: [mkNovContract('c_oc', 10_000_000, { submitDate: '2026-11-12', issueDate: '2026-11-25' })], // 5+10 = 15tr
    });
    const tvvNovImmediate = mkTvv({
      id: 't_nov_imm',
      name: 'TVVm Cấp Mã T11 Đạt Ngay',
      startDate: '2026-11-04',
      recruiterId: 'pum_2784',
      completedAS1: true,
      prevMonthIP: 0,
      contracts: [mkNovContract('c_ni', 15_000_000, { submitDate: '2026-11-18', issueDate: '2026-11-30' })],
    });
    const tvvNovNoAs1 = mkTvv({
      id: 't_nov_noas1',
      name: 'TVVm T11 Chưa AS1',
      startDate: '2026-11-05',
      recruiterId: 'pum_2784',
      completedAS1: false,
      contracts: [mkNovContract('c_na', 20_000_000, { submitDate: '2026-11-15', issueDate: '2026-11-22' })],
    });
    const tvvNovLateIssue = mkTvv({
      id: 't_nov_late',
      name: 'TVVm T11 PH 01/12',
      startDate: '2026-11-06',
      recruiterId: 'pum_2784',
      completedAS1: true,
      contracts: [mkNovContract('c_nl', 20_000_000, { submitDate: '2026-11-28', issueDate: '2026-12-01' })], // Quá hạn PH 30/11!
    });

    const pum2784: ManagerPUM = {
      id: 'pum_2784',
      name: 'PUM NTD 2784',
      agentCode: 'D267602784',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01',
      managerType: 'internal',
      tvvIds: ['t_oct_cum', 't_nov_imm', 't_nov_noas1', 't_nov_late'],
      personalContracts: [],
      priorRecruitedTVVm: 0,
      prior2MonthsFypTVVm: 0,
    };

    const ev = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [tvvOctCum, tvvNovImmediate, tvvNovNoAs1, tvvNovLateIssue],
      pums: [pum2784],
      ums: [],
      bm: mkEmptyBm(),
      memos: only2784,
    });

    expect(ev.tvvMap['t_oct_cum'].memoCashTotal).toBe(1_000_000); // 500k + 500k lũy kế 2T
    expect(ev.tvvMap['t_nov_imm'].memoCashTotal).toBe(1_500_000); // 500k + 1tr đạt ngay T11
    expect(ev.tvvMap['t_nov_noas1'].memoCashTotal).toBe(0);
    expect(ev.tvvMap['t_nov_late'].memoCashTotal).toBe(0);
    // NTD PUM nhận 500k (từ t_oct_cum lũy kế 2T) + 1.000.000 đ (từ t_nov_imm đạt ngay T11) = 1.500.000 đ
    expect(ev.pumMap['pum_2784'].memoCashTotal).toBe(1_500_000);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 7: Trích xuất Word (.docx) + Bộ phân tích công văn BVNT Offline -> evaluateSystem
  // ==========================================================================
  it('Trích xuất Word (.docx) bảng <w:tbl> (Tiếp đà về đích & Nhấn ga khởi động) -> parseBvntMemoTextOffline -> evaluateSystem ra đúng từng đồng', async () => {
    // 1. Tạo file .docx (nén Deflate-raw chuẩn Word thực tế) chứa bảng Tiếp đà về đích
    const tdvdWordXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>CHƯƠNG TRÌNH HỖ TRỢ KINH DOANH "TIẾP ĐÀ VỀ ĐÍCH"</w:t></w:r></w:p>
          <w:p><w:r><w:t>Mã chương trình: HTKD-G2-T11/2026</w:t></w:r></w:p>
          <w:p><w:r><w:t>Thời gian áp dụng: HĐ nộp từ 16/11/2026 đến 21/11/2026, phát hành đến hết ngày 04/12/2026.</w:t></w:r></w:p>
          <w:p><w:r><w:t>Đối tượng áp dụng: Tư vấn viên (TVV). Điều kiện: PĐT/HĐ tối thiểu 6 triệu đồng. Mức thưởng tối đa 100 triệu đồng.</w:t></w:r></w:p>
          <w:tbl>
            <w:tr>
              <w:tc><w:p><w:r><w:t>Mức AFYP/HĐ (triệu đồng)</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>Tỷ lệ thưởng (% × PĐT/HĐ)</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>13 - &lt;20</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>3%</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>20 - &lt;30</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>4%</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>30 - &lt;50</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>5%</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>50 - &lt;70</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>6%</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>&gt;= 70</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>8%</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
        </w:body>
      </w:document>`;

    const tdvdDocxBuf = await buildInMemoryZip(
      [{ name: 'word/document.xml', content: tdvdWordXml }],
      true
    );
    const tdvdExtracted = await extractTextFromDocxArrayBuffer(tdvdDocxBuf);
    expect(tdvdExtracted).toContain('13 - <20 | 3%');
    expect(tdvdExtracted).toContain('>= 70 | 8%');

    const tdvdParsed = parseBvntMemoTextOffline(tdvdExtracted, 'Tiep_da_ve_dich.docx');
    expect(tdvdParsed.recognizedTemplate).toBe('per_contract_afyp');
    expect(tdvdParsed.memo.conditionType).toBe('per_contract_afyp');
    expect(tdvdParsed.memo.startDate).toBe('2026-11-16');
    expect(tdvdParsed.memo.endDate).toBe('2026-11-21');
    expect(tdvdParsed.memo.maxIssueDate).toBe('2026-12-04');
    expect(tdvdParsed.memo.minContractIP).toBe(6_000_000);
    expect(tdvdParsed.memo.maxCap).toBe(100_000_000);
    expect(tdvdParsed.memo.tiers).toHaveLength(5);

    // Chạy evaluateSystem bằng đúng Memo vừa giải nén từ .docx
    const evTdvd = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [
        mkTvv({
          id: 't_docx_td',
          name: 'TVV DOCX TĐVĐ',
          startDate: '2026-08-01',
          contracts: [
            mkNovContract('d1', 15_000_000, { afyp: 30_000_000, submitDate: '2026-11-18', issueDate: '2026-12-04' }), // 5% * 15tr = 750.000 đ
            mkNovContract('d2', 5_000_000, { afyp: 20_000_000, submitDate: '2026-11-19', issueDate: '2026-12-01' }), // Loại vì IP 5tr < 6tr
            mkNovContract('d3', 20_000_000, { afyp: 70_000_000, submitDate: '2026-11-20', issueDate: '2026-12-05' }), // Loại vì PH sau 04/12
          ],
        }),
      ],
      pums: [],
      ums: [],
      bm: mkEmptyBm(),
      memos: [tdvdParsed.memo],
    });
    expect(evTdvd.tvvMap['t_docx_td'].memoCashTotal).toBe(750_000);

    // 2. Tạo file .docx (Stored) chứa bảng ngang 7 nấc Nhấn ga khởi động
    const ngkdWordXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>CHƯƠNG TRÌNH "NHẤN GA KHỞI ĐỘNG" — HTKD-T11/2026</w:t></w:r></w:p>
          <w:p><w:r><w:t>Áp dụng cho TVV có HĐ nộp từ 03/11/2026 đến 07/11/2026, phát hành đến hết 20/11/2026. Thưởng tối đa 100 triệu đồng.</w:t></w:r></w:p>
          <w:tbl>
            <w:tr>
              <w:tc><w:p><w:r><w:t>PĐT/HĐ (triệu đồng)</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>10 - &lt;20</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>20 - &lt;30</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>30 - &lt;40</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>40 - &lt;50</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>50 - &lt;60</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>60 - &lt;80</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>&gt;= 80</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>Mức thưởng</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>500.000đ</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>1.000.000đ</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>1.800.000đ</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>2.500.000đ</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>6%</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>7%</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>8%</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
        </w:body>
      </w:document>`;

    const ngkdDocxBuf = await buildInMemoryZip(
      [{ name: 'word/document.xml', content: ngkdWordXml }],
      false
    );
    const ngkdExtracted = await extractTextFromDocxArrayBuffer(ngkdDocxBuf);
    const ngkdPastedRes = await parsePastedMemoText(ngkdExtracted, '', 'gemini-2.5-flash', 'Nhan_ga.docx');
    expect(ngkdPastedRes.usedAI).toBe(false);
    expect(ngkdPastedRes.detectedSummary && ngkdPastedRes.detectedSummary.length).toBeGreaterThan(2);

    const ngkdMemo = ngkdPastedRes.memos[0];
    expect(ngkdMemo.conditionType).toBe('per_contract_ip');
    expect(ngkdMemo.startDate).toBe('2026-11-03');
    expect(ngkdMemo.endDate).toBe('2026-11-07');
    expect(ngkdMemo.maxIssueDate).toBe('2026-11-20');
    expect(ngkdMemo.tiers).toHaveLength(7);

    const evNgkd = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [
        mkTvv({
          id: 't_docx_ng',
          name: 'TVV DOCX NGKĐ',
          startDate: '2026-08-01',
          contracts: [
            mkNovContract('n1', 30_000_000, { submitDate: '2026-11-04', issueDate: '2026-11-15' }), // 1.800.000 đ
            mkNovContract('n2', 60_000_000, { submitDate: '2026-11-07', issueDate: '2026-11-20' }), // 7% * 60tr = 4.200.000 đ
            mkNovContract('n3', 40_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-21' }), // Loại vì quá hạn PH 20/11
          ],
        }),
      ],
      pums: [],
      ums: [],
      bm: mkEmptyBm(),
      memos: [ngkdMemo],
    });
    expect(evNgkd.tvvMap['t_docx_ng'].memoCashTotal).toBe(6_000_000);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 8: Phân tích Offline CV 3177, CV 3176, CV 3175, CV 2784 & Công văn giả lập Tháng 12/2026
  // ==========================================================================
  it('Bộ phân tích Offline hiểu chính xác CV 3177, CV 3176, CV 3175, CV 2784 VÀ công văn giả lập Tháng 12/2026 (không hardcode T11)', () => {
    // 1. Mẫu CV 3177 (TVV T11)
    const txt3177 = `Số: 3177/BVNT-DAPTKKDM
V/v Chương trình thi đua Đồng lòng tạo kỳ tích Tháng 11 dành cho TVV
Thời gian áp dụng: từ 01/11/2026 đến 30/11/2026, HĐ phát hành đến hết ngày 05/12/2026.
Tiền thưởng được làm tròn đến đơn vị ngàn đồng. Mức thưởng tối đa 100 triệu đồng.
1. Giải Hợp đồng Di sản (duy trì tháng 10 đạt IP >= 12 triệu đồng):
PĐT/HĐ (triệu đồng) | Thưởng cơ bản | Thưởng duy trì T10 | Thưởng năng động TVVm T11
18 - <35 | 500.000đ | 500.000đ | 500.000đ
35 - <50 | 1.200.000đ | 1.000.000đ | 1.000.000đ
50 - <81 | 3.000.000đ | 1.500.000đ | 1.500.000đ
>= 81 | 8.000.000đ | 1.500.000đ | 1.500.000đ
2. Thưởng Đặc biệt theo tổng IP tháng:
Tổng IP (triệu đồng) | Tỷ lệ thưởng
40 - <60 | 4%
>= 60 | 6%`;

    const p3177 = parseBvntMemoTextOffline(txt3177);
    expect(p3177.recognizedTemplate).toBe('heritage_dual');
    expect(p3177.memo.docNumber).toBe('CV 3177/BVNT-DAPTKKDM');
    expect(p3177.memo.maxIssueDate).toBe('2026-12-05');
    expect(p3177.memo.roundToThousand).toBe(true);
    expect(p3177.memo.heritageConfig?.prevMonthMinIP).toBe(12_000_000);
    expect(p3177.memo.heritageConfig?.contractTiers).toHaveLength(4);
    expect(p3177.memo.heritageConfig?.specialTiers).toHaveLength(2);
    // Chạy thử evaluateSystem với chính Memo vừa parse
    const rParsed3177 = calculateTvvIncome(
      mkTvv({
        id: 't_p3177',
        name: 'TVV Parsed 3177',
        startDate: '2026-09-01',
        prevMonthIP: 15_000_000,
        contracts: [mkNovContract('cp1', 50_000_000, { submitDate: '2026-11-15', issueDate: '2026-12-05' })],
      }),
      baseSettings({ evalYear: 2026, evalMonth: 11 }),
      [p3177.memo]
    );
    expect(rParsed3177.memoCashTotal).toBe(6_500_000); // Di sản 3tr+1,5tr + Đặc biệt 4%*50tr (2tr)

    // 2. Mẫu CV 3176 (TN & TB QL nhóm trực tiếp T11)
    const txt3176 = `Số: 3176/BVNT-DAPTKKDM
V/v Chương trình Đồng lòng tạo kỳ tích Tháng 11 cho Trưởng nhóm (TN) và Trưởng ban (TB) quản lý nhóm trực tiếp
Thời gian áp dụng: 01/11/2026 - 30/11/2026, phát hành đến hết 05/12/2026. Làm tròn đến ngàn đồng. Không tính hợp đồng cá nhân của TN/TB. Thưởng tối đa 100 triệu đồng.
1. Giải Phát triển lực lượng (theo từng TVV):
- TVVm vào làm trong tháng đạt >= 20 triệu: 2.000.000đ; >= 12 triệu: 1.000.000đ
- TVV bất kỳ khác đạt >= 24 triệu: 500.000đ
2. Giải Quản lý đỉnh cao (theo tổng IP nhóm):
Tổng IP nhóm (triệu đồng) | Mức thưởng
100 - <200 | 3.000.000đ
200 - <300 | 5.000.000đ
300 - <450 | 9.000.000đ
>= 450 | 3,5%`;

    const p3176 = parseBvntMemoTextOffline(txt3176);
    expect(p3176.recognizedTemplate).toBe('force_dev_group');
    expect(p3176.memo.docNumber).toBe('CV 3176/BVNT-DAPTKKDM');
    expect(p3176.memo.appliesToBmDirectGroup).toBe(true);
    expect(p3176.memo.excludePersonalContracts).toBe(true);
    expect(p3176.memo.roundToThousand).toBe(true);
    expect(p3176.memo.forceDevPerTvvConfig?.newHireTiers).toEqual([
      { minIP: 20_000_000, bonus: 2_000_000 },
      { minIP: 12_000_000, bonus: 1_000_000 },
    ]);
    expect(p3176.memo.forceDevPerTvvConfig?.anyTvvMinIP).toBe(24_000_000);
    expect(p3176.memo.forceDevPerTvvConfig?.anyTvvBonus).toBe(500_000);
    expect(p3176.memo.forceDevPerTvvConfig?.peakIpTiers).toHaveLength(4);
    expect(p3176.memo.forceDevPerTvvConfig?.peakIpTiers[3].rewardValue).toBe(3.5);

    // 3. Mẫu CV 3175 (TB/BM T11)
    const txt3175 = `Số: 3175/BVNT-DAPTKKDM
V/v Chương trình Đồng lòng tạo kỳ tích Tháng 11 dành cho Trưởng ban (TB/BM)
Thời gian áp dụng: 01/11/2026 đến 30/11/2026, phát hành đến hết 05/12/2026. Làm tròn đến ngàn đồng. Mức thưởng tối đa 100 triệu đồng.
1. Giải Phát triển lực lượng toàn Ban (số TVTC/TTN vào làm trong tháng đạt IP >= 12 triệu):
Số lượng TVTC/TTN | Mức thưởng
4 - <8 | 2.000.000đ
8 - <10 | 5.000.000đ
>= 10 | 8.000.000đ
2. Giải Quản lý đỉnh cao (theo tổng IP Ban):
Tổng IP Ban (triệu đồng) | Mức thưởng
200 - <300 | 4.000.000đ
300 - <420 | 8.000.000đ
420 - <600 | 12.000.000đ
>= 600 | 3%`;

    const p3175 = parseBvntMemoTextOffline(txt3175);
    expect(p3175.recognizedTemplate).toBe('division_dual');
    expect(p3175.memo.docNumber).toBe('CV 3175/BVNT-DAPTKKDM');
    expect(p3175.memo.roundToThousand).toBe(true);
    expect(p3175.memo.divisionDualConfig?.tvvMinIP).toBe(12_000_000);
    expect(p3175.memo.divisionDualConfig?.forceTiers).toEqual([
      { minCount: 4, bonus: 2_000_000 },
      { minCount: 8, bonus: 5_000_000 },
      { minCount: 10, bonus: 8_000_000 },
    ]);
    expect(p3175.memo.divisionDualConfig?.peakIpTiers).toHaveLength(4);
    expect(p3175.memo.divisionDualConfig?.peakIpTiers[3].rewardValue).toBe(3);

    // 4. Mẫu CV 2784 (Tuyển dụng & Thúc đẩy TVVm)
    const txt2784 = `Công văn số 2784/BVNT
V/v Chương trình Tuyển dụng và Thúc đẩy TVV mới
Thời gian áp dụng: 01/10/2026 - 30/11/2026, phát hành đến hết 30/11/2026.
Điều kiện: TVVm hoàn thành khóa đào tạo nền tảng AS1.i.1 và đạt IP >= 15 triệu đồng.
Hạng mục | TVVm | Người tuyển dụng (NTD)
Thưởng cấp mã | 500.000đ | 500.000đ
Đạt ngay tháng cấp mã | 1.000.000đ | 500.000đ
Đạt lũy kế 2 tháng | 500.000đ | 0đ`;

    const p2784 = parseBvntMemoTextOffline(txt2784);
    expect(p2784.recognizedTemplate).toBe('recruitment_drive');
    expect(p2784.memo.docNumber).toBe('CV 2784/BVNT');
    expect(p2784.memo.startDate).toBe('2026-10-01');
    expect(p2784.memo.endDate).toBe('2026-11-30');
    expect(p2784.memo.maxIssueDate).toBe('2026-11-30');
    expect(p2784.memo.recruitmentDriveConfig).toEqual({
      minIP: 15_000_000,
      requireAS1: true,
      codeBonusTvv: 500_000,
      codeBonusRecruiter: 500_000,
      sameMonthBonusTvv: 1_000_000,
      sameMonthBonusRecruiter: 500_000,
      cumulativeBonusTvv: 500_000,
      cumulativeBonusRecruiter: 0,
    });

    // Chạy evaluateSystem end-to-end trực tiếp bằng 3 Memo vừa phân tích Offline (CV 3176, CV 3175, CV 2784)
    const parsedTvvNew = mkTvv({
      id: 'pt_new',
      name: 'TVVm Parsed',
      startDate: '2026-11-05',
      recruiterId: 'p_um_direct',
      completedAS1: true,
      contracts: [mkNovContract('pc_new', 22_000_000, { submitDate: '2026-11-12', issueDate: '2026-11-25' })],
    });
    const parsedTvvOld = mkTvv({
      id: 'pt_old',
      name: 'TVV Cũ Parsed',
      startDate: '2026-08-01',
      recruiterId: 'p_um_direct',
      contracts: [mkNovContract('pc_old', 200_000_000, { submitDate: '2026-11-15', issueDate: '2026-12-05' })],
    });
    const parsedUm: ManagerUM = {
      id: 'p_um_direct',
      name: 'UM Parsed',
      agentCode: 'D263709999',
      startDate: '2025-01-01',
      roleEffectiveDate: '2025-01-01',
      managerType: 'internal',
      pumIds: [],
      directTvvIds: ['pt_new', 'pt_old'],
      pr15Group: 100,
      tltpQuarterGroup: 100,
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
    const evParsedMgmt = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [parsedTvvNew, parsedTvvOld],
      pums: [],
      ums: [parsedUm],
      bm: mkEmptyBm({ indirectUmIds: ['p_um_direct'] }),
      memos: [p3176.memo, p3175.memo, p2784.memo],
    });
    // CV 2784 parsed: TVVm đạt ngay 1,5tr, NTD UM nhận 1tr
    expect(evParsedMgmt.tvvMap['pt_new'].memoCashTotal).toBe(1_500_000);
    // UM nhận: CV 2784 NTD (1tr) + CV 3176 parsed (PTLL 2tr + 500k + QL Đỉnh cao >=200tr: 5tr = 7,5tr) => 8,5tr
    expect(evParsedMgmt.umMap['p_um_direct'].memoCashTotal).toBe(8_500_000);
    // BM nhận CV 3175 parsed: IP Ban 222tr (>=200tr -> 4tr)
    expect(evParsedMgmt.bmResult.memoCashTotal).toBe(4_000_000);

    // 5. Công văn GIẢ LẬP THÁNG 12/2026 (khác hoàn toàn số CV, ngày, hạn PH 2027, ngưỡng & mức thưởng -> chứng minh 0% hardcode!)
    const txtDec2026Heritage = `Số: 3599/BVNT-DAPTKKDM
V/v Chương trình Bứt phá Về đích Tháng 12/2026 dành cho TVV
Thời gian áp dụng: từ 01/12/2026 đến 31/12/2026, HĐ phát hành đến hết ngày 08/01/2027.
Làm tròn tiền thưởng đến đơn vị ngàn đồng. Mức thưởng tối đa 150 triệu đồng.
1. Giải Hợp đồng Di sản (duy trì tháng 11 đạt IP >= 15 triệu đồng):
PĐT/HĐ (triệu đồng) | Thưởng cơ bản | Thưởng duy trì T11 | Thưởng năng động TVVm T12
20 - <40 | 800.000đ | 600.000đ | 700.000đ
40 - <75 | 2.000.000đ | 1.200.000đ | 1.400.000đ
>= 75 | 6.000.000đ | 2.000.000đ | 2.500.000đ
2. Thưởng Đặc biệt theo tổng IP tháng 12:
Tổng IP (triệu đồng) | Tỷ lệ thưởng
50 - <80 | 5%
>= 80 | 7%`;

    const pDec = parseBvntMemoTextOffline(txtDec2026Heritage);
    expect(pDec.recognizedTemplate).toBe('heritage_dual');
    expect(pDec.memo.docNumber).toBe('CV 3599/BVNT-DAPTKKDM');
    expect(pDec.memo.startDate).toBe('2026-12-01');
    expect(pDec.memo.endDate).toBe('2026-12-31');
    expect(pDec.memo.maxIssueDate).toBe('2027-01-08');
    expect(pDec.memo.applicablePeriod).toBe('2026-12');
    expect(pDec.memo.maxCap).toBe(150_000_000);
    expect(pDec.memo.heritageConfig?.prevMonthMinIP).toBe(15_000_000);
    expect(pDec.memo.heritageConfig?.contractTiers).toEqual([
      { minIP: 20_000_000, baseBonus: 800_000, prevActiveBonus: 600_000, newHireBonus: 700_000 },
      { minIP: 40_000_000, baseBonus: 2_000_000, prevActiveBonus: 1_200_000, newHireBonus: 1_400_000 },
      { minIP: 75_000_000, baseBonus: 6_000_000, prevActiveBonus: 2_000_000, newHireBonus: 2_500_000 },
    ]);
    expect(pDec.memo.heritageConfig?.specialTiers.map((t) => [t.minThreshold, t.rewardValue])).toEqual([
      [50_000_000, 5],
      [80_000_000, 7],
    ]);

    // Chạy evaluateSystem ở Tháng 12/2026 bằng đúng Memo T12 vừa phân tích!
    const evDec = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 12 }),
      tvvs: [
        mkTvv({
          id: 't_dec_new',
          name: 'TVVm Tháng 12',
          startDate: '2026-12-02',
          prevMonthIP: 0,
          contracts: [
            mkNovContract('cd1', 42_500_000, { submitDate: '2026-12-10', issueDate: '2027-01-08' }), // Di sản 2tr + 1,4tr = 3,4tr
            mkNovContract('cd2', 40_000_000, { submitDate: '2026-12-20', issueDate: '2027-01-05' }), // Di sản 2tr + 1,4tr = 3,4tr
            // Tổng IP T12 = 82.500.000 đ -> Đặc biệt 7% = 5.775.000 đ -> Tổng = 3,4tr + 3,4tr + 5,775tr = 12.575.000 đ!
            mkNovContract('cd3_late', 50_000_000, { submitDate: '2026-12-30', issueDate: '2027-01-09' }), // Quá hạn PH 08/01/2027 -> loại!
          ],
        }),
      ],
      pums: [],
      ums: [],
      bm: mkEmptyBm(),
      memos: [pDec.memo],
    });
    expect(evDec.tvvMap['t_dec_new'].memoCashTotal).toBe(12_575_000);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 9: Nhân bản bộ Memo sang Tháng 12 + Di trú Memo cũ + Mẫu mặc định T11 Ban Nguyễn Văn Bình
  // ==========================================================================
  it('Kiểm chứng mẫu mặc định Tháng 11 Ban Nguyễn Văn Bình (33 thành viên, 13 Memo), nhân bản bộ Memo sang T12 (cloneActiveMemosToNextMonth) & di trú localStorage', () => {
    // 1. Dữ liệu mẫu mặc định (evalMonth = 11)
    const sampleNov = createSampleBanBinhState();
    expect(sampleNov.settings.evalYear).toBe(2026);
    expect(sampleNov.settings.evalMonth).toBe(11);
    expect(sampleNov.tvvs).toHaveLength(27);
    expect(sampleNov.pums).toHaveLength(3);
    expect(sampleNov.ums).toHaveLength(2);
    expect(sampleNov.bm.agentCode).toBe('D263732219');
    expect(sampleNov.memos).toHaveLength(13);
    expect(sampleNov.memos.filter((m) => m.enabled)).toHaveLength(8); // 5 Memo T11 + 3 Memo liên tháng/Q4

    const evNov = evaluateSystem(sampleNov);

    // Phạm Thị Tuyết Mai có HĐ n04 (IP 15tr / AFYP 30tr, 18/11) -> Tiếp đà về đích đúng 5% * 15tr = 750.000 đ
    const mai = evNov.tvvMap['tvv_ptmai'];
    expect(mai.memoAwards.find((a) => a.memoId === 'memo_tiep_da_ve_dich')?.cashAmount).toBe(750_000);
    expect(mai.memoAwards.find((a) => a.memoId === 'memo_nhan_ga_khoi_dong')?.cashAmount).toBe(500_000);
    expect(mai.memoAwards.find((a) => a.memoId === 'memo_cv_3177')?.cashAmount).toBe(1_000_000);

    // Cao Thị Lan ăn đủ Nhấn ga khởi động (30tr->1,8tr), Tiếp đà về đích (IP 20tr/AFYP 35tr -> 5%*20tr=1tr), CV 3177 (2tr Di sản + 3,9tr ĐB = 5,9tr), CV 3003 (2tr) & Vé Thái Lan CV 2777
    const lan = evNov.tvvMap['tvv_ctlan'];
    expect(lan.memoAwards.find((a) => a.memoId === 'memo_nhan_ga_khoi_dong')?.cashAmount).toBe(1_800_000);
    expect(lan.memoAwards.find((a) => a.memoId === 'memo_tiep_da_ve_dich')?.cashAmount).toBe(1_000_000);
    expect(lan.memoAwards.find((a) => a.memoId === 'memo_cv_3177')?.cashAmount).toBe(5_900_000);
    expect(lan.memoAwards.find((a) => a.memoId === 'memo_cv_3003')?.cashAmount).toBe(2_000_000);
    expect(lan.memoGifts.some((g) => g.includes('Vé du lịch Thái Lan'))).toBe(true);

    // Nguyễn Văn Cường (code 08/10, prevMonthIP = 0, AS1 = true, HĐ 18tr T11) đạt CV 2784 lũy kế 2 tháng: TVVm +1.000.000 đ!
    const cuong = evNov.tvvMap['tvv_nvcuong'];
    expect(cuong.memoAwards.find((a) => a.memoId === 'memo_cv_2784')?.cashAmount).toBe(1_000_000);
    // PUM Nguyễn Thị Ngọc nhận thưởng NTD từ CV 2784 (4 TVVm đạt lũy kế 2T: Hòa, Trà My, Ánh, Cường -> 4 * 500k = 2.000.000 đ)
    expect(evNov.pumMap['pum_ngoc'].memoAwards.find((a) => a.memoId === 'memo_cv_2784')?.cashAmount).toBe(
      2_000_000
    );

    // UM Trà, UM Đức nhận CV 3176; BM Bình (tháng chức vụ 4) nhận CV 3175 & CV 3003; không có Memo T10 nào bật nhầm!
    expect(evNov.umMap['um_tra'].memoAwards.some((a) => a.memoId === 'memo_cv_3176')).toBe(true);
    expect(evNov.umMap['um_duc'].memoAwards.some((a) => a.memoId === 'memo_cv_3176')).toBe(true);
    expect(evNov.bmResult.roleMonth).toBe(3);
    expect(evNov.bmResult.memoAwards.some((a) => a.memoId === 'memo_cv_3175')).toBe(true);
    expect(evNov.bmResult.memoAwards.some((a) => a.memoId === 'memo_cv_3003')).toBe(true);
    expect(evNov.tvvMap['tvv_ctlan'].memoAwards.some((a) => a.memoId === 'memo_cv_2856')).toBe(false);

    // 2. Nhân bản bộ Memo T11 sang Tháng 12/2026 (cloneActiveMemosToNextMonth)
    const cloned = cloneActiveMemosToNextMonth(createPreloadedMemos(11), 2026, 11);
    expect(cloned.dstYear).toBe(2026);
    expect(cloned.dstMonth).toBe(12);
    // 5 Memo T11 + CV 2784 (kết thúc 30/11) = 6 bản sao T12; 2 Memo Q4 (CV 2777 & CV 3003) đã phủ T12 nên giữ nguyên bật, không nhân đôi
    expect(cloned.clonedCount).toBe(6);
    const clonedDecMemos = cloned.memos.slice(0, 6);
    expect(clonedDecMemos.every((m) => m.enabled && m.builtInKey === undefined && m.applicablePeriod === '2026-12')).toBe(
      true
    );

    const decNgkd = clonedDecMemos.find((m) => m.docNumber === 'HTKD-T12/2026')!;
    expect(decNgkd.startDate).toBe('2026-12-03');
    expect(decNgkd.endDate).toBe('2026-12-07');
    expect(decNgkd.maxIssueDate).toBe('2026-12-20');

    const decTdvd = clonedDecMemos.find((m) => m.docNumber === 'HTKD-G2-T12/2026')!;
    expect(decTdvd.startDate).toBe('2026-12-16');
    expect(decTdvd.endDate).toBe('2026-12-21');
    expect(decTdvd.maxIssueDate).toBe('2027-01-04');

    const decHeritage = clonedDecMemos.find((m) => m.heritageConfig)!;
    expect(decHeritage.startDate).toBe('2026-12-01');
    expect(decHeritage.endDate).toBe('2026-12-31'); // Tự kéo cuối tháng 30/11 -> 31/12!
    expect(decHeritage.maxIssueDate).toBe('2027-01-05');
    expect(decHeritage.roundToThousand).toBe(true);

    // Các bản gốc T11 đã tắt, còn 2 Memo Q4 (CV 2777 & CV 3003) vẫn bật
    expect(cloned.memos.find((m) => m.id === 'memo_cv_3177')?.enabled).toBe(false);
    expect(cloned.memos.find((m) => m.id === 'memo_cv_2777')?.enabled).toBe(true);
    expect(cloned.memos.find((m) => m.id === 'memo_cv_3003')?.enabled).toBe(true);

    // Chạy evaluateSystem ở Tháng 12/2026 với bộ Memo nhân bản (không builtInKey) -> vẫn tính đúng!
    const evClonedDec = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 12 }),
      tvvs: [
        mkTvv({
          id: 't_c12',
          name: 'TVV Tháng 12 Clone',
          startDate: '2026-09-01',
          prevMonthIP: 20_000_000,
          contracts: [
            mkNovContract('cc1', 20_000_000, { afyp: 20_000_000, submitDate: '2026-12-05', issueDate: '2026-12-15' }), // NGKĐ 1tr + Di sản 1tr
            mkNovContract('cc2', 15_000_000, { afyp: 30_000_000, submitDate: '2026-12-18', issueDate: '2027-01-04' }), // TĐVĐ 5%*15tr = 750k
          ],
        }),
      ],
      pums: [],
      ums: [],
      bm: mkEmptyBm(),
      memos: cloned.memos,
    });
    expect(evClonedDec.tvvMap['t_c12'].memoAwards.find((a) => a.memoId === decNgkd.id)?.cashAmount).toBe(1_000_000);
    expect(evClonedDec.tvvMap['t_c12'].memoAwards.find((a) => a.memoId === decTdvd.id)?.cashAmount).toBe(750_000);
    expect(evClonedDec.tvvMap['t_c12'].memoAwards.find((a) => a.memoId === decHeritage.id)?.cashAmount).toBe(1_000_000);

    // 3. Kiểm chứng di trú localStorage (mergeMissingPreloadedMemos) & chuyển bộ tháng (applyMemoPresetForMonth)
    const legacyOctMemos = createPreloadedMemos(10).filter(
      (m) =>
        m.builtInKey !== 'nhan_ga_khoi_dong' &&
        m.builtInKey !== 'tiep_da_ve_dich' &&
        m.builtInKey !== 'cv_3177' &&
        m.builtInKey !== 'cv_3176' &&
        m.builtInKey !== 'cv_3175'
    );
    const customUserMemo: MemoProgram = {
      id: 'memo_custom_user',
      name: 'Memo Riêng Của Ban',
      docNumber: 'BAN-CUSTOM/2026',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      enabled: true,
      description: 'Memo tùy chỉnh của người dùng phải luôn được bảo toàn.',
      targets: ['TVV'],
      conditionType: 'total_ip',
      tiers: [{ id: 'u1', minThreshold: 15_000_000, rewardType: 'fixed', rewardValue: 500_000 }],
    };
    const merged = mergeMissingPreloadedMemos([...legacyOctMemos, customUserMemo], 11);
    expect(merged.addedCount).toBe(5);
    expect(merged.memos).toHaveLength(14); // 13 Memo chuẩn + 1 Memo tùy chỉnh
    expect(merged.memos.some((m) => m.id === 'memo_custom_user' && m.enabled)).toBe(true);
    expect(merged.memos.find((m) => m.id === 'memo_cv_3177')?.enabled).toBe(true);

    const switchedOct = applyMemoPresetForMonth(merged.memos, 2026, 10);
    expect(switchedOct.find((m) => m.id === 'memo_cv_2856')?.enabled).toBe(true);
    expect(switchedOct.find((m) => m.id === 'memo_cv_3177')?.enabled).toBe(false);
    expect(switchedOct.find((m) => m.id === 'memo_custom_user')?.enabled).toBe(true);

    // Kiểm chứng trực tiếp filterContractsByMemo với maxIssueDate
    const sampleContracts = [
      mkNovContract('f1', 20_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-20' }),
      mkNovContract('f2', 20_000_000, { submitDate: '2026-11-05', issueDate: '2026-11-21' }),
    ];
    const ngkdPreset = createPreloadedMemos(11).find((m) => m.builtInKey === 'nhan_ga_khoi_dong')!;
    expect(filterContractsByMemo(sampleContracts, ngkdPreset).map((c) => c.id)).toEqual(['f1']);
  });

  // ==========================================================================
  // KỊCH BẢN HỒI QUY #31: 05 edge-cases Parser công văn Offline T12/2027 & Boolean false tường minh
  // ==========================================================================
  it('Hồi quy #31: Parser Offline xử lý chuẩn TVTC/TTN, câu kết thúc sau năm 2026, văn xuôi dấu chấm TN/TB, tóm tắt tuyển dụng không ghi "cấp mã" và bảo toàn cờ false tường minh', async () => {
    // 1. Văn bản division_dual có dấu "/" trong "TVTC/TTN" dạng văn xuôi T12/2026
    const txtDivDec = `Số: 3610/BVNT-DAPTKKDM
V/v Chương trình Đồng lòng tạo kỳ tích Tháng 12 dành cho Trưởng ban (TB/BM)
Thời gian áp dụng: 01/12/2026 - 31/12/2026, phát hành đến hết 06/01/2027. Làm tròn đến ngàn đồng.
1. Giải Phát triển lực lượng toàn Ban (TVTC/TTN vào làm T12 đạt IP >= 14tr): >= 5 TVTC/TTN: 3tr; >= 9 TVTC/TTN: 6tr; >= 12 TVTC/TTN: 10tr.
2. Giải Quản lý đỉnh cao (tổng IP Ban): >= 250tr: 5tr; >= 500tr: 12tr; >= 700tr: 3,5%.`;
    const pDivDec = parseBvntMemoTextOffline(txtDivDec);
    expect(pDivDec.recognizedTemplate).toBe('division_dual');
    expect(pDivDec.memo.divisionDualConfig?.tvvMinIP).toBe(14_000_000);
    expect(pDivDec.memo.divisionDualConfig?.forceTiers).toEqual([
      { minCount: 5, bonus: 3_000_000 },
      { minCount: 9, bonus: 6_000_000 },
      { minCount: 12, bonus: 10_000_000 },
    ]);
    expect(pDivDec.memo.divisionDualConfig?.peakIpTiers.map((t) => [t.minThreshold, t.rewardValue])).toEqual([
      [250_000_000, 5_000_000],
      [500_000_000, 12_000_000],
      [700_000_000, 3.5],
    ]);

    // 2. Câu kết thúc ngay sau năm "20/12/2026. Xét theo PĐT/HĐ: >=10tr: 500k" không làm rớt bậc đầu & không cắt số 1.800.000đ
    const txtAfterYear = `CHƯƠNG TRÌNH KHỞI ĐỘNG THÁNG 12 (HTKD-T12/2026)
HĐ nộp từ 01/12/2026 đến 07/12/2026, phát hành đến hết 20/12/2026. Xét theo PĐT/HĐ: >=10tr: 500k; >=20tr: 1tr; >=30tr: 1.800.000đ.`;
    const pAfterYear = parseBvntMemoTextOffline(txtAfterYear);
    expect(pAfterYear.recognizedTemplate).toBe('per_contract_ip');
    expect(pAfterYear.memo.startDate).toBe('2026-12-01');
    expect(pAfterYear.memo.endDate).toBe('2026-12-07');
    expect(pAfterYear.memo.maxIssueDate).toBe('2026-12-20');
    expect(pAfterYear.memo.tiers.map((t) => [t.minThreshold, t.rewardValue])).toEqual([
      [10_000_000, 500_000],
      [20_000_000, 1_000_000],
      [30_000_000, 1_800_000],
    ]);

    // 3. Văn xuôi force_dev_group phân tách câu bằng ". " không nuốt bậc 15tr của TVVm vào TVV bất kỳ
    const txtForceProse = `Số: 3606/BVNT-DAPTKKDM
V/v Chương trình Đồng lòng tạo kỳ tích Tháng 12 cho Trưởng nhóm (TN) và Trưởng ban (TB) quản lý nhóm trực tiếp
Thời gian áp dụng: 01/12/2026 - 31/12/2026, phát hành đến hết 06/01/2027. Không tính HĐ cá nhân.
Giải Phát triển lực lượng: TVVm vào làm T12 đạt >= 25tr: 2,5tr; >= 15tr: 1,2tr. TVV bất kỳ >= 30tr: 700k.
Giải Quản lý đỉnh cao: >= 120tr: 3,5tr; >= 350tr: 10tr; >= 500tr: 4%.`;
    const pForceProse = parseBvntMemoTextOffline(txtForceProse);
    expect(pForceProse.recognizedTemplate).toBe('force_dev_group');
    expect(pForceProse.memo.appliesToBmDirectGroup).toBe(true);
    expect(pForceProse.memo.forceDevPerTvvConfig?.newHireTiers).toEqual([
      { minIP: 25_000_000, bonus: 2_500_000 },
      { minIP: 15_000_000, bonus: 1_200_000 },
    ]);
    expect(pForceProse.memo.forceDevPerTvvConfig?.anyTvvMinIP).toBe(30_000_000);
    expect(pForceProse.memo.forceDevPerTvvConfig?.anyTvvBonus).toBe(700_000);
    expect(pForceProse.memo.forceDevPerTvvConfig?.peakIpTiers.map((t) => [t.minThreshold, t.rewardValue])).toEqual([
      [120_000_000, 3_500_000],
      [350_000_000, 10_000_000],
      [500_000_000, 4],
    ]);

    // 4. Tóm tắt Tuyển dụng & Thúc đẩy TVVm KHÔNG có cụm "cấp mã" vẫn nhận diện đúng recruitment_drive & đọc đúng số T12
    const txtRecruitCompact = `Tuyển dụng và thúc đẩy TVV mới Tháng 12/2026 (01/12/2026 - 31/12/2026):
TVVm hoàn thành đào tạo AS1 đạt IP >= 18trđ: TVVm 600k+1,2trđ / lũy kế 600k+600k; NTD 600k+600k / lũy kế 600k+200k.`;
    const pRecruitCompact = parseBvntMemoTextOffline(txtRecruitCompact);
    expect(pRecruitCompact.recognizedTemplate).toBe('recruitment_drive');
    expect(pRecruitCompact.memo.recruitmentDriveConfig).toEqual({
      minIP: 18_000_000,
      requireAS1: true,
      codeBonusTvv: 600_000,
      sameMonthBonusTvv: 1_200_000,
      cumulativeBonusTvv: 600_000,
      codeBonusRecruiter: 600_000,
      sameMonthBonusRecruiter: 600_000,
      cumulativeBonusRecruiter: 200_000,
    });

    // 5a. Bảo toàn cờ boolean `false` tường minh khi import JSON qua processUploadedMemoFile (không bị mất thành undefined)
    const rawJsonMemo = JSON.stringify({
      id: 'memo_explicit_false',
      name: 'Test Explicit False',
      docNumber: 'CV-TEST-FALSE',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      enabled: true,
      builtInKey: 'cv_3177',
      roundToThousand: false,
      appliesToBmDirectGroup: false,
      excludePersonalContracts: false,
      targets: ['TVV'],
      conditionType: 'per_contract_ip',
      tiers: [{ id: 't1', minThreshold: 18_000_000, rewardType: 'fixed', rewardValue: 500_000 }],
    });
    const fakeJsonFile = {
      name: 'explicit_false.json',
      text: async () => rawJsonMemo,
    } as unknown as File;
    const uploadedJson = await processUploadedMemoFile(fakeJsonFile, '', 'gemini-2.5-flash');
    expect(uploadedJson.memos[0].roundToThousand).toBe(false);
    expect(uploadedJson.memos[0].appliesToBmDirectGroup).toBe(false);
    expect(uploadedJson.memos[0].excludePersonalContracts).toBe(false);

    // 5b. Bỏ tick `roundToThousand: false` trực tiếp trên cv_3177 KHÔNG bị fallback về làm tròn 1.000đ
    const cv3177NoRound: MemoProgram = {
      ...createPreloadedMemos(11).find((m) => m.builtInKey === 'cv_3177')!,
      enabled: true,
      roundToThousand: false,
    };
    const rNoRound = calculateTvvIncome(
      mkTvv({
        id: 't_nr3177',
        name: 'TVV Không Làm Tròn',
        startDate: '2026-09-01',
        prevMonthIP: 0,
        contracts: [
          mkNovContract('nr1', 21_000_000, { submitDate: '2026-11-10', issueDate: '2026-11-20' }),
          mkNovContract('nr2', 20_234_000, { submitDate: '2026-11-18', issueDate: '2026-11-28' }),
        ],
      }),
      baseSettings({ evalYear: 2026, evalMonth: 11 }),
      [cv3177NoRound]
    );
    // Di sản 1.000.000 + Đặc biệt 4% * 41.234.000 = 1.649.360 (giữ nguyên lẻ 360đ thay vì làm tròn 1.649.000!)
    expect(rNoRound.memoCashTotal).toBe(2_649_360);

    // 5c. Bỏ tick `appliesToBmDirectGroup: false` trực tiếp trên cv_3176 KHÔNG bị fallback về true trên nhóm trực tiếp BM
    const cv3176NoBmDirect: MemoProgram = {
      ...createPreloadedMemos(11).find((m) => m.builtInKey === 'cv_3176')!,
      enabled: true,
      appliesToBmDirectGroup: false,
    };
    const tvvBmDirectOnly = mkTvv({
      id: 't_bmd_off',
      name: 'TVVm Nhóm Trực Tiếp BM',
      startDate: '2026-11-05',
      recruiterId: 'bm_off',
      contracts: [mkNovContract('bmo1', 120_000_000, { submitDate: '2026-11-12', issueDate: '2026-11-20' })],
    });
    const evBmOff = evaluateSystem({
      settings: baseSettings({ evalYear: 2026, evalMonth: 11 }),
      tvvs: [tvvBmDirectOnly],
      pums: [],
      ums: [],
      bm: mkEmptyBm({ id: 'bm_off', directTvvIds: ['t_bmd_off'] }),
      memos: [cv3176NoBmDirect],
    });
    expect(evBmOff.bmResult.memoCashTotal).toBe(0);
  });

  // ==========================================================================
  // KỊCH BẢN MỚI 10 (#45): 03 Kịch bản số học Memo T11 + Tooltip formulaNote 4 cấp + Cấn trừ KQ & 10% TNCN trên Gross gồm Memo
  // ==========================================================================
  it('Memo T11 (#45 — 3 kịch bản số học chuẩn) & Tooltip formulaNote đầy đủ trên cả 4 cấp (TVV/PUM/UM/BM)', () => {
    const preloadedNov = createPreloadedMemos(11);
    const settingsNov = baseSettings({ evalYear: 2026, evalMonth: 11 });

    // Kịch bản A: TVV cũ (T10 đạt >= 12tr) bán 2 HĐ × 25tr trong T11 -> bật riêng CV 3177
    // HĐ Di sản = 2 × (500k + 500k duy trì T10) = 2.000.000 đ; Thưởng Đặc biệt 4% × 50tr = 2.000.000 đ -> Tổng Memo = 4.000.000 đ
    const only3177 = preloadedNov.map((m) => ({ ...m, enabled: m.builtInKey === 'cv_3177' }));
    const tvvScenarioA = mkTvv({
      id: 't_sc_a',
      name: 'TVV Cũ 2x25tr',
      startDate: '2026-09-01',
      prevMonthIP: 15_000_000,
      activePrevMonth: true,
      contracts: [
        mkNovContract('sa1', 25_000_000, { submitDate: '2026-11-08', issueDate: '2026-11-18' }),
        mkNovContract('sa2', 25_000_000, { submitDate: '2026-11-15', issueDate: '2026-11-25' }),
      ],
    });
    const resA = calculateTvvIncome(tvvScenarioA, settingsNov, only3177);
    expect(resA.memoCashTotal).toBe(4_000_000);
    const line3177A = resA.memoAwards.find((a) => a.memoId === 'memo_cv_3177')!;
    expect(line3177A.cashAmount).toBe(4_000_000);
    expect(line3177A.formulaNote).toBeDefined();
    expect(line3177A.formulaNote?.cvRef).toContain('3177');
    expect(line3177A.formulaNote?.formula.length).toBeGreaterThan(5);

    // Kịch bản B: TVV mới vào T11 bán 1 HĐ 35tr (AS1 = true)
    // - TVVm: CV 3177 HĐ Di sản = 1,2tr + 1tr Năng động = 2.200.000 đ; CV 2784 = 1.500.000 đ (500k + 1tr)
    // - NTD (PUM) nhận CV 2784 = 1.000.000 đ (500k + 500k)
    // - UM quản lý trực tiếp nhóm nhận CV 3176 Phát triển lực lượng = 2.000.000 đ (TVVm T11 >= 20tr)
    const promosB = preloadedNov.map((m) => ({
      ...m,
      enabled:
        m.builtInKey === 'cv_3177' ||
        m.builtInKey === 'cv_2784' ||
        m.builtInKey === 'cv_3176',
    }));
    const tvvScenarioB = mkTvv({
      id: 't_sc_b',
      name: 'TVVm T11 35tr',
      startDate: '2026-11-02',
      recruiterId: 'pum_sc_b',
      completedAS1: true,
      prevMonthIP: 0,
      contracts: [mkNovContract('sb1', 35_000_000, { submitDate: '2026-11-10', issueDate: '2026-11-20' })],
    });
    const pumScenarioB: ManagerPUM = {
      id: 'pum_sc_b',
      name: 'PUM NTD Kịch Bản B',
      agentCode: 'D267699001',
      startDate: '2026-08-01',
      roleEffectiveDate: '2026-08-01',
      managerType: 'internal',
      tvvIds: ['t_sc_b'],
      personalContracts: [],
      priorRecruitedTVVm: 0,
      prior2MonthsFypTVVm: 0,
    };
    const umScenarioB: ManagerUM = {
      id: 'um_sc_b',
      name: 'UM Kịch Bản B',
      agentCode: 'D263799001',
      startDate: '2025-01-01',
      roleEffectiveDate: '2025-01-01',
      managerType: 'internal',
      pumIds: ['pum_sc_b'],
      directTvvIds: [],
      pr15Group: 100,
      tltpQuarterGroup: 100,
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
    const evB = evaluateSystem({
      settings: settingsNov,
      tvvs: [tvvScenarioB],
      pums: [pumScenarioB],
      ums: [umScenarioB],
      bm: mkEmptyBm({ indirectUmIds: ['um_sc_b'] }),
      memos: promosB,
    });
    const resB = evB.tvvMap['t_sc_b'];
    expect(resB.memoAwards.find((a) => a.memoId === 'memo_cv_3177')?.cashAmount).toBe(2_200_000);
    expect(resB.memoAwards.find((a) => a.memoId === 'memo_cv_2784')?.cashAmount).toBe(1_500_000);
    expect(resB.memoCashTotal).toBe(3_700_000);
    expect(evB.pumMap['pum_sc_b'].memoAwards.find((a) => a.memoId === 'memo_cv_2784')?.cashAmount).toBe(
      1_000_000
    );
    expect(evB.umMap['um_sc_b'].memoAwards.find((a) => a.memoId === 'memo_cv_3176')?.cashAmount).toBe(
      2_000_000
    );
    // Kiểm chứng formulaNote gắn trên cả TVV, PUM, UM
    for (const award of [
      ...resB.memoAwards,
      ...evB.pumMap['pum_sc_b'].memoAwards,
      ...evB.umMap['um_sc_b'].memoAwards,
    ]) {
      expect(award.formulaNote).toBeDefined();
      expect(award.formulaNote?.title.length).toBeGreaterThan(0);
      expect(award.formulaNote?.cvRef.length).toBeGreaterThan(0);
    }

    // Kịch bản C: BM có 4 TVVm T11 đạt >= 12tr và tổng IP Ban = 350tr -> CV 3175 nhận 2tr (PTLL) + 8tr (QLĐC >=300tr) = 10.000.000 đ
    // Đồng thời kiểm chứng 10% thuế TNCN trên Gross (bao gồm cả thưởng Memo) cho cả PUM, UM và BM!
    const only3175 = preloadedNov.map((m) => ({ ...m, enabled: m.builtInKey === 'cv_3175' }));
    const noMemos = preloadedNov.map((m) => ({ ...m, enabled: false }));
    const tvvsC: AgentTVV[] = [
      // 4 TVVm T11 mỗi người 15tr = 60tr
      ...[1, 2, 3, 4].map((i) =>
        mkTvv({
          id: `sc_c_nh_${i}`,
          name: `TVVm T11 #${i}`,
          startDate: '2026-11-03',
          recruiterId: 'um_sc_c',
          contracts: [mkNovContract(`scc_nh_${i}`, 15_000_000, { submitDate: '2026-11-10', issueDate: '2026-11-20' })],
        })
      ),
      // 1 TVV cũ đạt 290tr -> Tổng IP Ban = 60 + 290 = 350tr
      mkTvv({
        id: 'sc_c_old',
        name: 'TVV Cũ 290tr',
        startDate: '2026-06-01',
        recruiterId: 'um_sc_c',
        contracts: [mkNovContract('scc_old', 290_000_000, { submitDate: '2026-11-12', issueDate: '2026-11-22' })],
      }),
    ];
    const umScenarioC: ManagerUM = {
      ...umScenarioB,
      id: 'um_sc_c',
      name: 'UM Kịch Bản C',
      pumIds: [],
      directTvvIds: tvvsC.map((t) => t.id),
    };
    const stateCBase: SystemState = {
      settings: settingsNov,
      tvvs: tvvsC,
      pums: [],
      ums: [umScenarioC],
      bm: mkEmptyBm({ id: 'bm_sc_c', indirectUmIds: ['um_sc_c'] }),
      memos: only3175,
    };

    const evCWithMemo = evaluateSystem(stateCBase);
    const evCNoMemo = evaluateSystem({ ...stateCBase, memos: noMemos });

    const bmC = evCWithMemo.bmResult;
    expect(bmC.divisionTotalIP).toBe(350_000_000);
    expect(bmC.memoCashTotal).toBe(10_000_000); // 2tr PTLL + 8tr QL Đỉnh cao
    expect(bmC.memoAwards[0].formulaNote).toBeDefined();
    expect(bmC.memoAwards[0].formulaNote?.cvRef).toContain('3175');

    // Khấu trừ đúng 10% thuế TNCN trên Gross (bao gồm 10.000.000 đ Memo -> pitTax tăng đúng 1.000.000 đ!)
    expect(bmC.grossTotal).toBe(evCNoMemo.bmResult.grossTotal + 10_000_000);
    expect(bmC.pitTax).toBe(Math.round(bmC.grossTotal * 0.1));
    expect(bmC.pitTax - evCNoMemo.bmResult.pitTax).toBe(1_000_000);
    expect(bmC.netIncome).toBe(bmC.grossTotal - bmC.pitTax);

    // Kiểm chứng cấn trừ 10% thuế TNCN bao gồm cả thưởng Memo trên PUM & UM ở kịch bản B
    const evBNoMemo = evaluateSystem({
      settings: settingsNov,
      tvvs: [tvvScenarioB],
      pums: [pumScenarioB],
      ums: [umScenarioB],
      bm: mkEmptyBm({ indirectUmIds: ['um_sc_b'] }),
      memos: noMemos,
    });
    expect(evB.pumMap['pum_sc_b'].pitTax - evBNoMemo.pumMap['pum_sc_b'].pitTax).toBe(100_000); // 10% * 1tr
    expect(evB.umMap['um_sc_b'].pitTax - evBNoMemo.umMap['um_sc_b'].pitTax).toBe(200_000); // 10% * 2tr
    expect(evB.pumMap['pum_sc_b'].netIncome).toBe(
      evB.pumMap['pum_sc_b'].grossTotal - evB.pumMap['pum_sc_b'].pitTax
    );
    expect(evB.umMap['um_sc_b'].netIncome).toBe(
      evB.umMap['um_sc_b'].grossTotal - evB.umMap['um_sc_b'].pitTax
    );
  });
});
