import { describe, expect, it } from 'vitest';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import { Contract } from '../types/bvnt';
import {
  addAgentToState,
  countManagerDependents,
  deleteManagerFromState,
  deleteTvvFromState,
  isAgentCodeTaken,
  resolveTvvManagerChain,
} from '../utils/agentAdmin';
import {
  buildBanLedger,
  buildTvvLedger,
  filterLedger,
  summarizeLedgerByPeriod,
} from '../utils/contractLedger';
import {
  buildAllMilestones,
  buildBmMilestones,
  buildPumMilestones,
  buildTvvMilestones,
  buildUmMilestones,
} from '../utils/milestoneReminders';
import {
  buildBvntImportPreview,
  applyBvntReportsToState,
  parseBc02Text,
} from '../utils/bvntReportParser';
import {
  calcContractAvgRate,
  calcContractFyc,
  calcDefaultPremiumSplit,
  ensureDefaultContractSplit,
  evaluateSystem,
  normalizeContractSplit,
} from '../utils/policyEngine';

describe('Module 1 & 2: Quản trị Đại lý Đa cấp (Thêm mới, Đồng bộ & Xóa an toàn)', () => {
  it('Thêm mới 1 TVV dưới quyền PUM Quỳnh -> tự động cập nhật doanh số & thưởng cho PUM Quỳnh, UM Trà và BM Bình', () => {
    const baseState = createSampleBanBinhState(11);
    const baseEval = evaluateSystem(baseState);

    const basePumQuynh = baseEval.pumMap['pum_quynh'];
    const baseUmTra = baseEval.umMap['um_tra'];
    const baseBmBinh = baseEval.bmResult;

    // Kiểm tra chống trùng mã đại lý
    expect(isAgentCodeTaken(baseState, 'D267680004')).toBe(true); // Mã của PUM Quỳnh
    expect(isAgentCodeTaken(baseState, 'D269999888')).toBe(false);

    // Thêm TVV mới dưới PUM Quỳnh
    const { state: addedState, newId } = addAgentToState(baseState, {
      role: 'TVV',
      name: 'Nguyễn Hoàng Phúc',
      agentCode: 'D269999888',
      startDate: '2026-11-02',
      recruiterId: 'pum_quynh',
      completedAS1: true,
      depositPaidPreviously: 500_000,
    });
    const createdId = newId!;

    // Kiểm tra liên kết vào PUM Quỳnh -> UM Trà -> BM Bình
    const pumQuynhAfterAdd = addedState.pums.find((p) => p.id === 'pum_quynh')!;
    expect(pumQuynhAfterAdd.tvvIds).toContain(createdId);
    const chain = resolveTvvManagerChain(addedState, createdId);
    expect(chain.pum?.id).toBe('pum_quynh');
    expect(chain.um?.id).toBe('um_tra');
    expect(chain.bm.id).toBe('bm_binh');
    expect(chain.isOrphan).toBe(false);

    // Gán 1 hợp đồng 20tr (15tr SP chính 30% + 5tr SP bổ trợ 20% => FYC 5,5tr) cho TVV mới
    const splitContract = normalizeContractSplit({
      id: 'c_new_phuc',
      policyNumber: 'BV26-888999',
      gycNumber: 'GYC-888999',
      customerName: 'Trần Minh Quân',
      insuredName: 'Trần Minh Quân',
      mainPremium: 15_000_000,
      riderPremium: 5_000_000,
      mainRate: 30,
      riderRate: 20,
      ip: 20_000_000,
      fyp: 20_000_000,
      afyp: 20_000_000,
      totalPremium: 20_000_000,
      commissionRate: 27.5,
      submitDate: '2026-11-08',
      issueDate: '2026-11-09',
      planStatus: 'issued',
    });

    const stateWithContract = {
      ...addedState,
      tvvs: addedState.tvvs.map((t) =>
        t.id === createdId ? { ...t, contracts: [splitContract] } : t
      ),
    };

    const nextEval = evaluateSystem(stateWithContract);
    const nextPumQuynh = nextEval.pumMap['pum_quynh'];
    const nextUmTra = nextEval.umMap['um_tra'];
    const nextBmBinh = nextEval.bmResult;

    // Doanh số FYP của PUM Quỳnh, UM Trà, BM Bình đều tăng đúng 20.000.000 đ
    expect(nextPumQuynh.teamTotalFYP - basePumQuynh.teamTotalFYP).toBe(20_000_000);
    expect(nextUmTra.groupTotalFYP - baseUmTra.groupTotalFYP).toBe(20_000_000);
    expect(nextBmBinh.divisionTotalFYP - baseBmBinh.divisionTotalFYP).toBe(20_000_000);

    // Vì PUM Quỳnh tuyển trực tiếp (không phải UM Trà tự tuyển), UM Trà ghi nhận 70% FYC cho TVV này
    const memberRowInUmTra = nextUmTra.memberRows.find(
      (r) => r.tvvResult.tvv.id === createdId
    )!;
    expect(memberRowInUmTra.fycRatio).toBe(0.7);
    expect(memberRowInUmTra.recognizedFYC).toBe(Math.round(5_500_000 * 0.7)); // 3.850.000 đ

    // Thưởng Đồng hành PUM Quỳnh, PTKD UM Trà và PTKD-TB BM Bình đều tăng và không có NaN
    expect(nextPumQuynh.companionBonus).toBeGreaterThan(basePumQuynh.companionBonus);
    expect(nextUmTra.ptkdBonus).toBeGreaterThan(baseUmTra.ptkdBonus);
    expect(nextBmBinh.ptkdBmBonus).toBeGreaterThan(baseBmBinh.ptkdBmBonus);
  });

  it('Chặn trùng mã đại lý khi gọi addAgentToState', () => {
    const state = createSampleBanBinhState(11);
    const res = addAgentToState(state, {
      role: 'TVV',
      name: 'TVV Trùng Mã',
      agentCode: 'D267662850', // Trùng mã PUM Ngọc
      startDate: '2026-11-01',
      recruiterId: 'pum_ngoc',
      completedAS1: true,
      depositPaidPreviously: 0,
    });
    expect(res.error).toMatch(/đã tồn tại/i);
  });

  it('Xóa TVV và xóa Cấp quản lý (PUM Quỳnh) theo cả 2 phương án promote & detach không gây lỗi hay NaN', () => {
    const state = createSampleBanBinhState(11);

    // 1. Xóa 1 TVV
    const targetTvvId = state.tvvs[0].id;
    const afterDelTvv = deleteTvvFromState(state, targetTvvId);
    expect(afterDelTvv.tvvs.some((t) => t.id === targetTvvId)).toBe(false);
    expect(afterDelTvv.pums.every((p) => !p.tvvIds.includes(targetTvvId))).toBe(true);
    const evalAfterDelTvv = evaluateSystem(afterDelTvv);
    expect(Number.isNaN(evalAfterDelTvv.bmResult.netIncome)).toBe(false);

    // 2. Xóa PUM Quỳnh theo phương án (a) promote: chuyển toàn bộ TVV của PUM Quỳnh lên UM Trà
    const depInfo = countManagerDependents(state, 'PUM', 'pum_quynh');
    expect(depInfo.tvvCount).toBeGreaterThan(0);
    expect(depInfo.parentLabel).toContain('Lê Thu Trà');

    const promotedState = deleteManagerFromState(state, 'PUM', 'pum_quynh', 'promote');
    expect(promotedState.pums.some((p) => p.id === 'pum_quynh')).toBe(false);
    const umTraPromoted = promotedState.ums.find((u) => u.id === 'um_tra')!;
    for (const tvvId of state.pums.find((p) => p.id === 'pum_quynh')!.tvvIds) {
      expect(umTraPromoted.directTvvIds).toContain(tvvId);
    }
    const evalPromoted = evaluateSystem(promotedState);
    expect(Number.isNaN(evalPromoted.umMap['um_tra'].netIncome)).toBe(false);
    expect(Number.isNaN(evalPromoted.bmResult.netIncome)).toBe(false);

    // 3. Xóa PUM Quỳnh theo phương án (b) detach: chuyển TVV về trạng thái "Chưa gắn quản lý"
    const detachedState = deleteManagerFromState(state, 'PUM', 'pum_quynh', 'detach');
    const sampleOrphanTvvId = state.pums.find((p) => p.id === 'pum_quynh')!.tvvIds[0];
    const orphanChain = resolveTvvManagerChain(detachedState, sampleOrphanTvvId);
    expect(orphanChain.isOrphan).toBe(true);
    expect(orphanChain.groupLabel).toBe('Chưa gắn quản lý');
    const evalDetached = evaluateSystem(detachedState);
    expect(Number.isNaN(evalDetached.tvvMap[sampleOrphanTvvId].netIncome)).toBe(false);
    expect(Number.isNaN(evalDetached.bmResult.netIncome)).toBe(false);
  });
});

describe('Module 3: Công thức tách Phí SP chính (30%) & SP bổ trợ (20%), Lịch sử HĐ theo tháng & Danh sách KH', () => {
  it('Tính chuẩn xác HĐ có Phí SP chính 15tr (30%) + Phí SP bổ trợ 5tr (20%) => Tổng phí 20tr, FYC 5,5tr, Tỷ lệ HH bình quân 27,5%', () => {
    const rawContract: Contract = {
      id: 'c_test_split',
      policyNumber: 'BV26-20001',
      gycNumber: 'GYC-20001',
      customerName: 'Lê Hoàng Nam',
      insuredName: 'Lê Bảo Ngọc',
      mainPremium: 15_000_000,
      riderPremium: 5_000_000,
      mainRate: 30,
      riderRate: 20,
      ip: 0,
      fyp: 0,
      afyp: 0,
      commissionRate: 0,
      totalPremium: 0,
      submitDate: '2026-11-10',
      issueDate: '2026-11-11',
      planStatus: 'issued',
    };

    const normalized = normalizeContractSplit(rawContract);
    expect(normalized.ip).toBe(20_000_000);
    expect(normalized.fyp).toBe(20_000_000);
    expect(calcContractFyc(normalized)).toBe(5_500_000); // 4.500.000 + 1.000.000
    expect(calcContractAvgRate(normalized)).toBe(27.5);
    expect(normalized.commissionRate).toBe(27.5);

    // Gắn HĐ này cho 1 TVV có activePrevMonth = true để kiểm tra Thưởng Năng suất tháng (10% x 5,5tr = 550.000 đ)
    const state = createSampleBanBinhState(11);
    const tvvId = state.tvvs[0].id;
    const updatedState = {
      ...state,
      tvvs: state.tvvs.map((t) =>
        t.id === tvvId
          ? { ...t, activePrevMonth: true, contracts: [normalized] }
          : t
      ),
    };
    const ev = evaluateSystem(updatedState);
    const tvvRes = ev.tvvMap[tvvId];
    expect(tvvRes.totalIP).toBe(20_000_000);
    expect(tvvRes.fyc).toBe(5_500_000);
    expect(tvvRes.monthlyProductivityRate).toBe(0.1);
    expect(tvvRes.monthlyProductivityBonus).toBe(550_000);
  });

  it('Xem lại lịch sử hợp đồng theo tháng (T09, T10, T11, Tất cả) và tìm kiếm khách hàng theo Tên BMBH / NĐBH', () => {
    const state = createSampleBanBinhState(11);
    const tvv = state.tvvs[0]; // Đỗ Thị Quyết

    const tvvLedger = buildTvvLedger(state, tvv.id);
    const summaryByPeriod = summarizeLedgerByPeriod(tvvLedger);
    const periods = summaryByPeriod.map((s) => s.period);
    expect(periods).toContain('2026-09');
    expect(periods).toContain('2026-10');
    expect(periods).toContain('2026-11');

    // Lọc riêng từng tháng
    const octRows = filterLedger(tvvLedger, { period: '2026-10' });
    expect(octRows.length).toBeGreaterThan(0);
    expect(octRows.every((r) => r.period === '2026-10')).toBe(true);

    const novRows = filterLedger(tvvLedger, { period: '2026-11' });
    expect(novRows.length).toBe(tvv.contracts.length);

    // Sổ cái toàn Ban & tìm kiếm theo tên BMBH / NĐBH
    const banLedger = buildBanLedger(state);
    expect(banLedger.length).toBeGreaterThan(state.tvvs.length);
    const targetCustomer = banLedger[0].policyHolder;
    const searched = filterLedger(banLedger, { query: targetCustomer });
    expect(searched.length).toBeGreaterThan(0);
    expect(searched[0].policyHolder).toBe(targetCustomer);
  });
});

describe('Module 4: Hệ thống Nhắc nhở nổi bật "Số phí còn thiếu để đạt mốc thưởng & Memo tiếp theo"', () => {
  it('TVV đang có IP dự kiến 35tr -> nhắc thiếu 5tr đạt Thưởng Đặc biệt 4% (1.600.000 đ) và thiếu 15tr đạt Thưởng Vượt chặng 50tr (3.000.000 đ) + Năng suất 18%', () => {
    const state = createSampleBanBinhState(11);
    const targetTvv = state.tvvs[0];

    const c35m = normalizeContractSplit({
      id: 'c_35m',
      policyNumber: 'BV26-35000',
      customerName: 'Khách Hàng 35Tr',
      insuredName: 'Khách Hàng 35Tr',
      mainPremium: 35_000_000,
      riderPremium: 0,
      mainRate: 30,
      riderRate: 20,
      ip: 35_000_000,
      fyp: 35_000_000,
      afyp: 35_000_000,
      commissionRate: 30,
      totalPremium: 35_000_000,
      submitDate: '2026-11-12',
      issueDate: '2026-11-12',
      planStatus: 'planned',
    });

    const customState = {
      ...state,
      tvvs: state.tvvs.map((t) =>
        t.id === targetTvv.id
          ? {
              ...t,
              startDate: '2026-11-01', // TVVm tháng 1 (Chặng 1)
              stagePriorIP: 0,
              activePrevMonth: true,
              completedAS1: true,
              contracts: [c35m],
            }
          : t
      ),
    };

    const ev = evaluateSystem(customState);
    const tvvRes = ev.tvvMap[targetTvv.id];
    const reminders = buildTvvMilestones(tvvRes, customState.memos, customState.settings);

    // 1. Nhắc nhở thiếu 5.000.000 đ để đạt Thưởng Đặc biệt Memo 40tr (4% = 1.600.000 đ)
    const memoSpecial40 = reminders.find((r) => r.id.includes('tvv-memo-special') && r.target === 40_000_000);
    expect(memoSpecial40).toBeDefined();
    expect(memoSpecial40?.gap).toBe(5_000_000);
    expect(memoSpecial40?.rewardEstimate).toBe(1_600_000);

    // 2. Nhắc nhở thiếu 15.000.000 đ để đạt Thưởng Vượt chặng 1 (50tr -> 3.000.000 đ)
    const stage50 = reminders.find((r) => r.id.includes('tvv-stage-50m'));
    expect(stage50).toBeDefined();
    expect(stage50?.gap).toBe(15_000_000);
    expect(stage50?.rewardEstimate).toBe(3_000_000);

    // 3. Nhắc nhở thiếu 15.000.000 đ để đạt Thưởng Năng suất 18% (mốc 50tr)
    const prod50 = reminders.find((r) => r.id.includes('tvv-prod-50000000'));
    expect(prod50).toBeDefined();
    expect(prod50?.gap).toBe(15_000_000);

    // Kiểm tra nhắc nhở cho PUM, UM, BM và toàn Ban
    const pumReminders = buildPumMilestones(ev.pumMap['pum_quynh']);
    const umReminders = buildUmMilestones(ev.umMap['um_tra'], customState.memos, customState.settings);
    const bmReminders = buildBmMilestones(ev.bmResult, customState.memos, customState.settings);
    const allReminders = buildAllMilestones(customState, ev);

    expect(Array.isArray(pumReminders)).toBe(true);
    expect(umReminders.length).toBeGreaterThan(0);
    expect(bmReminders.length).toBeGreaterThan(0);
    expect(allReminders.length).toBeGreaterThan(0);
  });
});

describe('Module 5: Công thức tách phí mặc định (10tr SP chính / SP bổ trợ)', () => {
  it('Công thức tách phí mặc định: SP chính 10tr (30%) + SP bổ trợ (AFYP - 10tr) (20%), an toàn khi AFYP < 10tr và đồng bộ thưởng toàn hệ thống', () => {
    // Case 1: AFYP = 20.000.000 đ -> SP chính 10tr (3tr) + SP bổ trợ 10tr (2tr) -> FYC = 5.000.000 đ (25,0%)
    const s20 = calcDefaultPremiumSplit(20_000_000);
    expect(s20.mainPremium).toBe(10_000_000);
    expect(s20.riderPremium).toBe(10_000_000);
    expect(s20.mainFyc).toBe(3_000_000);
    expect(s20.riderFyc).toBe(2_000_000);
    expect(s20.fyc).toBe(5_000_000);
    expect(s20.avgRate).toBe(25);

    // Case 2: AFYP = 25.000.000 đ -> SP chính 10tr (3tr) + SP bổ trợ 15tr (3tr) -> FYC = 6.000.000 đ (24,0%)
    const s25 = calcDefaultPremiumSplit(25_000_000);
    expect(s25.mainPremium).toBe(10_000_000);
    expect(s25.riderPremium).toBe(15_000_000);
    expect(s25.fyc).toBe(6_000_000);
    expect(s25.avgRate).toBe(24);

    // Case 3: AFYP = 7.500.000 đ (< 10tr) -> SP chính 7,5tr, SP bổ trợ 0 (không bị âm), FYC = 2.250.000 đ (30,0%)
    const s75 = calcDefaultPremiumSplit(7_500_000);
    expect(s75.mainPremium).toBe(7_500_000);
    expect(s75.riderPremium).toBe(0);
    expect(s75.fyc).toBe(2_250_000);
    expect(s75.avgRate).toBe(30);

    // Case 4: Kiểm chứng import từ BC02 tự động tách 10tr / (AFYP - 10tr) và đồng bộ Thưởng Năng suất tháng
    const bc02Csv = [
      'BÁO CÁO DOANH THU ƯỚC TÍNH,,,,,,,,,,,,Số đo,STBH,IP,PHÍ HÓA ĐƠN,AFYP',
      'TÊN NHÓM,MÃ ĐẠI LÝ,TÊN ĐẠI LÝ,SỐ GYC,SỐ HỢP ĐỒNG,BÊN MUA BẢO HIỂM,NGƯỜI ĐƯỢC BẢO HIỂM,TÌNH TRẠNG HỒ SƠ,NGÀY THU,NGÀY PHÁT HÀNH,SẢN PHẨM CHÍNH,ĐỊNH KỲ NỘP PHÍ,STBH,IP,PHÍ HÓA ĐƠN,AFYP',
      'NHÓM ĐỨC,D267662851,Doãn Trung Quyết,GYC-20M,BV26-20M,Nguyễn Văn A,Nguyễn Văn A,Có hiệu lực,10/11/2026,11/11/2026,An Phát Cát Tường,Năm,"500,000,000","20,000,000","20,000,000","20,000,000"',
    ].join('\n');

    const baseState = createSampleBanBinhState(11);
    const parsedBc02 = parseBc02Text(bc02Csv, 'BC02_T11.csv');
    const preview = buildBvntImportPreview([parsedBc02], [], {
      ...baseState,
      tvvs: baseState.tvvs.map((t, i) =>
        i === 0 ? { ...t, agentCode: 'D267662851', activePrevMonth: true, contracts: [] } : t
      ),
    });
    const syncedState = applyBvntReportsToState(
      {
        ...baseState,
        tvvs: baseState.tvvs.map((t, i) =>
          i === 0 ? { ...t, agentCode: 'D267662851', activePrevMonth: true, contracts: [] } : t
        ),
      },
      preview
    );
    const syncedTvv = syncedState.tvvs[0];
    expect(syncedTvv.contracts[0].mainPremium).toBe(10_000_000);
    expect(syncedTvv.contracts[0].riderPremium).toBe(10_000_000);
    expect(calcContractFyc(syncedTvv.contracts[0])).toBe(5_000_000);

    const ev = evaluateSystem(syncedState);
    const tvvRes = ev.tvvMap[syncedTvv.id];
    expect(tvvRes.fyc).toBe(5_000_000);
    expect(tvvRes.monthlyProductivityRate).toBe(0.1);
    expect(tvvRes.monthlyProductivityBonus).toBe(500_000); // 10% x 5.000.000 đ

    // Case 5: VD chuẩn HĐ 19.449.250 đ & tự động sửa hợp đồng cũ đang bị tỷ lệ 50%
    const legacyBrokenContract: Contract = {
      id: 'c_19449250',
      policyNumber: 'BV26-1944',
      customerName: 'Khách hàng 19.44tr',
      ip: 19_449_250,
      fyp: 19_449_250,
      afyp: 19_449_250,
      commissionRate: 50,
      totalPremium: 19_449_250,
      submitDate: '2026-11-12',
    };
    const fixed = ensureDefaultContractSplit(legacyBrokenContract);
    expect(fixed.mainPremium).toBe(10_000_000);
    expect(fixed.mainRate).toBe(30);
    expect(fixed.riderPremium).toBe(9_449_250);
    expect(fixed.riderRate).toBe(20);
    expect(calcContractFyc(fixed)).toBe(4_889_850); // 3.000.000 + 1.889.850
    expect(calcContractAvgRate(fixed)).toBe(25.14);

    // Case 6: HĐ 25.019.500 đ => 10.000.000 * 30% + 15.019.500 * 20% = 6.003.900 đ; HĐ "Từ chối" => FYC = 0
    const c25019500 = ensureDefaultContractSplit({
      id: 'c_25019500',
      policyNumber: 'BV26-2501',
      customerName: 'Khách hàng 25.0195tr',
      ip: 25_019_500,
      fyp: 25_019_500,
      afyp: 25_019_500,
      commissionRate: 30,
      totalPremium: 25_019_500,
      submitDate: '2026-11-15',
    });
    expect(c25019500.mainPremium).toBe(10_000_000);
    expect(c25019500.riderPremium).toBe(15_019_500);
    expect(calcContractFyc(c25019500)).toBe(6_003_900);

    const cancelledContract = ensureDefaultContractSplit({
      ...c25019500,
      id: 'c_cancelled',
      status: 'Từ chối',
    });
    expect(calcContractFyc(cancelledContract)).toBe(0);
  });
});
