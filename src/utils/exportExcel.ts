import * as XLSX from 'xlsx';
import { MemoAwardLine, SystemEvaluation, SystemState } from '../types/bvnt';
import { computeTvvHistorySummaries } from './bvntReportParser';
import { buildBanLedger } from './contractLedger';
import { formatMonthYearVN, formatVND } from './format';

function formatMemoBreakdown(awards: MemoAwardLine[]): string {
  if (!awards || awards.length === 0) return '';
  return awards
    .map((a) => {
      const cashPart = a.cashAmount > 0 ? `: ${formatVND(a.cashAmount)}` : '';
      return `[${a.docNumber}${cashPart}] ${a.detail}`;
    })
    .join(' | ');
}

/**
 * Xuất báo cáo Excel (.xlsx) đa trang cho toàn Ban
 * (Tổng quan, TVV, PUM, UM, BM, Memo, và Lịch sử BC02/BK07 nếu có).
 */
export function exportSystemToExcel(state: SystemState, evaluation: SystemEvaluation): void {
  const wb = XLSX.utils.book_new();
  const periodLabel = formatMonthYearVN(state.settings.evalYear, state.settings.evalMonth);

  // Sheet 1: Tổng quan Ban
  const bm = evaluation.bmResult;
  const tvvList = state.tvvs.map((t) => evaluation.tvvMap[t.id]).filter(Boolean);
  const pumList = state.pums.map((p) => evaluation.pumMap[p.id]).filter(Boolean);
  const umList = state.ums.map((u) => evaluation.umMap[u.id]).filter(Boolean);

  const totalGrossAll =
    bm.grossTotal +
    umList.reduce((s, u) => s + u.grossTotal, 0) +
    pumList.reduce((s, p) => s + p.grossTotal, 0) +
    tvvList.reduce((s, t) => s + t.grossTotal, 0);
  const totalDeductAll =
    bm.pitTax +
    umList.reduce((s, u) => s + u.pitTax, 0) +
    pumList.reduce((s, p) => s + p.pitTax, 0) +
    tvvList.reduce((s, t) => s + t.depositDeductedThisPeriod, 0);
  const totalNetAll =
    bm.netIncome +
    umList.reduce((s, u) => s + u.netIncome, 0) +
    pumList.reduce((s, p) => s + p.netIncome, 0) +
    tvvList.reduce((s, t) => s + t.netIncome, 0);

  const overviewRows = [
    ['BVNT INCOME PRO 2026 — BÁO CÁO TỔNG HỢP THU NHẬP ĐA CẤP BẬC'],
    ['Kỳ xét thưởng', periodLabel, 'Trưởng ban', `${bm.bm.name} (${bm.bm.agentCode})`],
    ['Loại hình BM', bm.bm.managerType === 'lateral' ? 'Tuyển ngang BM (CV 3480)' : 'Nội bộ (CV 3999)', 'Tháng chức vụ BM', bm.roleMonth],
    [],
    ['Cấp bậc', 'Họ và tên', 'Mã đại lý', 'Số HĐ', 'Doanh số IP (VNĐ)', 'Doanh số FYP (VNĐ)', 'Thu nhập Gross (VNĐ)', 'Cấn trừ (KQ / TNCN 10%)', 'Thực nhận Net (VNĐ)', 'Quà hiện vật / Ghi chú'],
    [
      'BM',
      bm.bm.name,
      bm.bm.agentCode,
      bm.divisionContractCount,
      bm.divisionTotalIP,
      bm.divisionTotalFYP,
      bm.grossTotal,
      bm.pitTax,
      bm.netIncome,
      bm.memoGifts.join('; '),
    ],
    ...umList.map((u) => [
      'UM',
      u.um.name,
      u.um.agentCode,
      u.groupContractCount,
      u.groupTotalIP,
      u.groupTotalFYP,
      u.grossTotal,
      u.pitTax,
      u.netIncome,
      u.memoGifts.join('; '),
    ]),
    ...pumList.map((p) => [
      'PUM',
      p.pum.name,
      p.pum.agentCode,
      p.teamContractCount,
      p.teamTotalIP,
      p.teamTotalFYP,
      p.grossTotal,
      p.pitTax,
      p.netIncome,
      p.memoGifts.join('; '),
    ]),
    ...tvvList.map((t) => [
      'TVV',
      t.tvv.name,
      t.tvv.agentCode,
      t.contractCount,
      t.totalIP,
      t.totalFYP,
      t.grossTotal,
      t.depositDeductedThisPeriod,
      t.netIncome,
      [t.isDepositCompleted ? 'Đã đủ ký quỹ' : '', ...t.memoGifts].filter(Boolean).join('; '),
    ]),
    [
      'TỔNG',
      `Toàn Ban (${1 + umList.length + pumList.length + tvvList.length} thành viên)`,
      '',
      bm.divisionContractCount,
      bm.divisionTotalIP,
      bm.divisionTotalFYP,
      totalGrossAll,
      totalDeductAll,
      totalNetAll,
      'Tổng cộng thu nhập Gross / Cấn trừ / Thực nhận Net tất cả 4 cấp bậc',
    ],
  ];
  const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
  wsOverview['!cols'] = [
    { wch: 8 },
    { wch: 24 },
    { wch: 14 },
    { wch: 8 },
    { wch: 18 },
    { wch: 18 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsOverview, 'Tong_Quan_Ban');

  // Sheet 2: Chi tiết TVV
  const qColTvv = state.settings.includeQuarterly
    ? 'Thưởng Quý (đã cộng Gross)'
    : 'Dự báo Thưởng Quý (tham khảo)';
  const yColTvv = state.settings.includeAnnual
    ? 'Thưởng Tháng 13 (đã cộng Gross)'
    : 'Dự báo Tháng 13 (tham khảo)';
  const tvvRows = tvvList.map((r) => ({
    'Họ tên TVV': r.tvv.name,
    'Mã đại lý': r.tvv.agentCode,
    'Ngày cấp mã': r.tvv.startDate,
    'Tháng thâm niên': r.tenureMonth,
    'Phân loại': r.isNewAgent ? 'TVVm' : 'TVV cũ',
    'Hoàn thành AS1': r.tvv.completedAS1 ? 'Có' : 'Chưa',
    'Số HĐ': r.contractCount,
    'Tổng IP (VNĐ)': r.totalIP,
    'Tổng FYP (VNĐ)': r.totalFYP,
    'Hoa hồng FYC (VNĐ)': r.fyc,
    'Đạt HĐC': r.isStandardActive ? 'Đạt' : 'Chưa',
    'Thưởng Tháng TVVm': r.newAgentMonthlyBonus,
    'Thưởng Chặng TVVm': r.newAgentStageBonus,
    'Thưởng Năng suất': r.monthlyProductivityBonus,
    [qColTvv]: r.quarterlyBonus,
    [yColTvv]: r.thirteenthMonthBonus,
    'Thưởng Memo': r.memoCashTotal,
    'Chi tiết Memo đạt được': formatMemoBreakdown(r.memoAwards),
    'Tổng Gross (VNĐ)': r.grossTotal,
    'Ký quỹ đã trừ kỳ trước': r.tvv.depositPaidPreviously,
    'Ký quỹ trừ kỳ này': r.depositDeductedThisPeriod,
    'Trạng thái Ký quỹ': r.isDepositCompleted ? 'Đã đủ ký quỹ' : 'Đang cấn trừ',
    'Thực nhận Net (VNĐ)': r.netIncome,
    'Quà hiện vật': r.memoGifts.join('; '),
  }));
  const wsTvv = XLSX.utils.json_to_sheet(tvvRows);
  wsTvv['!cols'] = Array.from({ length: 24 }, (_, i) => ({
    wch: i === 0 ? 24 : i === 17 ? 44 : i === 23 ? 32 : 16,
  }));
  XLSX.utils.book_append_sheet(wb, wsTvv, 'Chi_Tiet_TVV');

  // Sheet 3: Chi tiết PUM
  const pumRows = pumList.map((r) => ({
    'Họ tên PUM': r.pum.name,
    'Mã đại lý': r.pum.agentCode,
    'Loại hình': r.pum.managerType === 'lateral' ? 'Tuyển ngang (CV 3481)' : 'Nội bộ (CV 3998)',
    'Tháng chức vụ': r.roleMonth,
    'Số TVV quản lý': r.teamTvvs.length,
    'TVVm HĐC trực tiếp tuyển': r.recruitedNewHdcCount,
    'FYP nhóm (VNĐ)': r.teamTotalFYP,
    'Thu nhập bán hàng cá nhân': r.personalIncome,
    'Thưởng Đồng hành': r.companionBonus,
    'Thưởng Vượt trội': r.excellenceBonus,
    'An tâm gắn bó (CV 3481)': r.lateralTotalBonus,
    'Thưởng Memo': r.memoCashTotal,
    'Chi tiết Memo đạt được': formatMemoBreakdown(r.memoAwards),
    'Tổng Gross (VNĐ)': r.grossTotal,
    'Thuế TNCN 10%': r.pitTax,
    'Thực nhận Net (VNĐ)': r.netIncome,
    'Đủ ĐK lên UM': r.umPromotionProgress.allMet ? 'Đủ ĐK' : 'Chưa đủ',
    'Quà hiện vật': r.memoGifts.join('; '),
  }));
  const wsPum = XLSX.utils.json_to_sheet(pumRows);
  wsPum['!cols'] = Array.from({ length: 18 }, (_, i) => ({
    wch: i === 0 ? 24 : i === 12 ? 44 : i === 17 ? 32 : 17,
  }));
  XLSX.utils.book_append_sheet(wb, wsPum, 'Chi_Tiet_PUM');

  // Sheet 4: Chi tiết UM
  const qColUm = state.settings.includeQuarterly
    ? 'Thưởng Quý-TN (đã cộng Gross)'
    : 'Dự báo Thưởng Quý-TN (tham khảo)';
  const yColUm = state.settings.includeAnnual
    ? 'Thưởng Năm-TN (đã cộng Gross)'
    : 'Dự báo Thưởng Năm-TN (tham khảo)';
  const umRows = umList.map((r) => ({
    'Họ tên UM': r.um.name,
    'Mã đại lý': r.um.agentCode,
    'Loại hình': r.um.managerType === 'lateral' ? 'Tuyển ngang (CV 3482)' : 'Nội bộ (CV 3998)',
    'Tháng chức vụ': r.roleMonth,
    'Số TVV HĐC nhóm': r.groupStandardActiveCount,
    'TVVm HĐC trực tiếp': r.directRecruitedNewHdcCount,
    'FYP nhóm (VNĐ)': r.groupTotalFYP,
    'FYC 100%': r.groupFyc100,
    'FYC 70% (gốc)': r.groupFyc70Raw,
    'FYC điều chỉnh': r.groupFycAdjusted,
    'Hoa hồng cá nhân': r.personalIncome,
    'Thưởng Tuyển luyện': r.recruitmentTrainingBonus,
    'Tỷ lệ PTKD-TN': `${Math.round(r.ptkdRate * 100)}%`,
    'Thưởng PTKD-TN': r.ptkdBonus,
    [qColUm]: r.quarterlyBonus,
    [yColUm]: r.annualBonus,
    'Vinh danh TN mới': r.newUmHonorBonus,
    'Quản lý mới-TN': r.newUmManagerBonus,
    'PTHT-TN': r.systemDevBonus,
    'An tâm gắn bó (CV 3482)': r.lateralTotalBonus,
    'Thưởng Memo': r.memoCashTotal,
    'Chi tiết Memo đạt được': formatMemoBreakdown(r.memoAwards),
    'Tổng Gross (VNĐ)': r.grossTotal,
    'Thuế TNCN 10%': r.pitTax,
    'Thực nhận Net (VNĐ)': r.netIncome,
    'Quà hiện vật': r.memoGifts.join('; '),
  }));
  const wsUm = XLSX.utils.json_to_sheet(umRows);
  wsUm['!cols'] = Array.from({ length: 26 }, (_, i) => ({
    wch: i === 0 ? 24 : i === 21 ? 44 : i === 25 ? 32 : 17,
  }));
  XLSX.utils.book_append_sheet(wb, wsUm, 'Chi_Tiet_UM');

  // Sheet 5: Chi tiết BM
  const bmRows: Array<{ 'Hạng mục thu nhập BM': string; 'Giá trị': string | number; 'Diễn giải': string }> = [
    { 'Hạng mục thu nhập BM': 'Họ tên Trưởng ban', 'Giá trị': `${bm.bm.name} (${bm.bm.agentCode})`, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Loại hình', 'Giá trị': bm.bm.managerType === 'lateral' ? 'Tuyển ngang BM (CV 3480)' : 'Nội bộ (CV 3999)', 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Tháng chức vụ BM', 'Giá trị': bm.roleMonth, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Tổng IP toàn Ban', 'Giá trị': bm.divisionTotalIP, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Tổng FYP toàn Ban', 'Giá trị': bm.divisionTotalFYP, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Tổng TVV HĐC toàn Ban', 'Giá trị': bm.divisionStandardActiveCount, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Thù lao Quản lý Nhóm trực tiếp', 'Giá trị': bm.directGroupRoleIncome, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': `Thưởng PTKD-TB (${Math.round(bm.ptkdBmRate * 100)}%)`, 'Giá trị': bm.ptkdBmBonus, 'Diễn giải': '' },
    {
      'Hạng mục thu nhập BM': state.settings.includeQuarterly
        ? 'Thưởng Quý-TB (đã cộng Gross)'
        : 'Dự báo Thưởng Quý-TB (tham khảo)',
      'Giá trị': bm.quarterlyBmBonus,
      'Diễn giải': '',
    },
    {
      'Hạng mục thu nhập BM': state.settings.includeAnnual
        ? 'Thưởng Năm-TB (đã cộng Gross)'
        : 'Dự báo Thưởng Năm-TB (tham khảo)',
      'Giá trị': bm.annualBmBonus,
      'Diễn giải': '',
    },
    { 'Hạng mục thu nhập BM': 'Thưởng QLM-TB (Hàng tháng)', 'Giá trị': bm.newBmMonthlyBonus, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Thưởng QLM-TB (Bứt phá chặng)', 'Giá trị': bm.newBmBreakthroughBonus, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Thưởng PTHT-TB', 'Giá trị': bm.systemDevBmBonus, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Thù lao An tâm gắn bó BM Tuyển ngang (CV 3480)', 'Giá trị': bm.lateralFinalA, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Thưởng thêm ngắn hạn (Tổng Memo BM)', 'Giá trị': bm.memoCashTotal, 'Diễn giải': formatMemoBreakdown(bm.memoAwards) },
    ...bm.memoAwards.map((a) => ({
      'Hạng mục thu nhập BM': `   ↳ Memo ${a.docNumber} (${a.memoName})`,
      'Giá trị': a.cashAmount,
      'Diễn giải': a.detail,
    })),
    { 'Hạng mục thu nhập BM': 'TỔNG THU NHẬP TRƯỚC THUẾ (GROSS)', 'Giá trị': bm.grossTotal, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Khấu trừ Thuế TNCN (10%)', 'Giá trị': bm.pitTax, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'THU NHẬP THỰC NHẬN (NET)', 'Giá trị': bm.netIncome, 'Diễn giải': '' },
    { 'Hạng mục thu nhập BM': 'Quà hiện vật / Chuyến đi', 'Giá trị': bm.memoGifts.join('; '), 'Diễn giải': '' },
  ];
  const wsBm = XLSX.utils.json_to_sheet(bmRows);
  wsBm['!cols'] = [{ wch: 46 }, { wch: 24 }, { wch: 52 }];
  XLSX.utils.book_append_sheet(wb, wsBm, 'Chi_Tiet_BM');

  // Sheet 6: Chương trình Memo
  const memoRows = state.memos.map((m) => ({
    'Tên chương trình': m.name,
    'Số công văn': m.docNumber,
    'Đơn vị áp dụng': m.apDungDonVi ?? '',
    'Từ ngày': m.startDate,
    'Đến ngày': m.endDate,
    'Hạn phát hành': m.maxIssueDate ?? '',
    'Trạng thái': m.enabled ? 'ĐANG BẬT' : 'Đang tắt',
    'Đối tượng': m.targets.join(', '),
    'Mô tả': m.description,
  }));
  const wsMemo = XLSX.utils.json_to_sheet(memoRows);
  wsMemo['!cols'] = [
    { wch: 34 },
    { wch: 20 },
    { wch: 30 },
    { wch: 13 },
    { wch: 13 },
    { wch: 14 },
    { wch: 13 },
    { wch: 22 },
    { wch: 56 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMemo, 'Chuong_Trinh_Memo');

  // Sheet 7: Lịch sử BC02 & BK07 (chỉ xuất khi đã nạp dữ liệu thực tế)
  const hasImported =
    (state.bc02Records && state.bc02Records.length > 0) ||
    (state.bk07Records && state.bk07Records.length > 0);
  if (hasImported) {
    const summaries = computeTvvHistorySummaries(state);
    const historyRows = Object.values(summaries)
      .filter(
        (s) =>
          Object.keys(s.monthlyBc02).length > 0 ||
          Object.keys(s.monthlyBk07).length > 0 ||
          s.totalDepositPaidBK07 > 0
      )
      .map((s) => {
        const effCount = Object.values(s.monthlyBc02).reduce((sum, m) => sum + m.effectiveCount, 0);
        const rejCount = Object.values(s.monthlyBc02).reduce((sum, m) => sum + m.rejectedCount, 0);
        const totalIpBc02 = Object.values(s.monthlyBc02).reduce((sum, m) => sum + m.ip, 0);
        const monthlyDetail = Object.entries(s.monthlyBc02)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([p, m]) => `${p}: ${formatVND(m.ip, false)} (${m.effectiveCount} HĐ)`)
          .join(' | ');
        return {
          'Mã TVV': s.agentCode,
          'Họ tên TVV': s.agentName,
          'Số HĐ hiệu lực (BC02)': effCount,
          'Hồ sơ hủy/từ chối (BC02)': rejCount,
          'Tổng IP BC02 (VNĐ)': totalIpBc02,
          'Hoa hồng HH01 (BK07)': s.totalCommissionHH01,
          'Thưởng chính sách (BK07)': s.totalPolicyBonus,
          'Thưởng thi đua (BK07)': s.totalPromoBonus,
          'Thuế TNCN (BK07)': s.totalTax,
          'Ký quỹ REC-013 (VNĐ)': s.totalDepositPaidBK07,
          'Trạng thái Ký quỹ': s.isDepositCompleted ? 'Đã đủ ký quỹ' : 'Chưa đủ 2tr',
          'Thực nhận PAY-100 (VNĐ)': s.totalNetPaid,
          'Chi tiết BC02 theo tháng': monthlyDetail,
        };
      });
    const wsHist = XLSX.utils.json_to_sheet(historyRows);
    wsHist['!cols'] = [
      { wch: 14 },
      { wch: 24 },
      { wch: 16 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 16 },
      { wch: 18 },
      { wch: 16 },
      { wch: 18 },
      { wch: 48 },
    ];
    XLSX.utils.book_append_sheet(wb, wsHist, 'Lich_Su_BC02_BK07');
  }

  // Sheet Danh sách Khách hàng & Hợp đồng các tháng
  const ledgerRows = buildBanLedger(state);
  if (ledgerRows.length > 0) {
    const customerSheetRows = ledgerRows.map((r, idx) => ({
      STT: idx + 1,
      Tháng: r.period,
      'Số GYC': r.gycNumber,
      'Số Hợp đồng': r.policyNumber,
      'Tên BMBH': r.policyHolder,
      'Tên NĐBH': r.insuredName,
      'TVV phụ trách': r.agentName,
      'Mã TVV': r.agentCode,
      Nhóm: r.groupName,
      'Ngày nộp': r.submitDate,
      'Ngày phát hành': r.issueDate,
      'Phí SP chính (VNĐ)': r.mainPremium,
      'Phí SP bổ trợ (VNĐ)': r.riderPremium,
      'Tổng phí IP (VNĐ)': r.ip,
      'Tỷ lệ HH bình quân (%)': r.avgRate,
      'Hoa hồng FYC (VNĐ)': r.fyc,
      'Trạng thái':
        r.status === 'issued'
          ? 'Đã phát hành (Có hiệu lực)'
          : r.status === 'planned'
          ? 'Kế hoạch dự kiến'
          : 'Đã hủy / Từ chối',
    }));
    const wsCustomers = XLSX.utils.json_to_sheet(customerSheetRows);
    wsCustomers['!cols'] = [
      { wch: 6 },
      { wch: 10 },
      { wch: 18 },
      { wch: 16 },
      { wch: 24 },
      { wch: 24 },
      { wch: 22 },
      { wch: 14 },
      { wch: 20 },
      { wch: 13 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsCustomers, 'Danh_Sach_KH');
  }

  const fileName = `BVNT_Income_Pro_${state.settings.evalYear}_${String(state.settings.evalMonth).padStart(2, '0')}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
