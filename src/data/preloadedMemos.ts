import { MemoProgram } from '../types/bvnt';
import { generateId, parseISODateParts } from '../utils/format';

const NOV_2026_KEYS = new Set([
  'nhan_ga_khoi_dong',
  'tiep_da_ve_dich',
  'cv_3177',
  'cv_3176',
  'cv_3175',
]);

const OCT_2026_KEYS = new Set([
  'khoi_dong_vung_vang',
  'cv_2775',
  'cv_2856',
  'cv_2857',
  'cv_2858',
]);

const OCT_NOV_2026_KEYS = new Set(['cv_2784']);
const Q4_2026_KEYS = new Set(['cv_2777', 'cv_3003']);

/**
 * 13 chương trình thi đua chuẩn BVNT 2026 nạp sẵn:
 * - 05 chương trình chính thức Tháng 11/2026 (Nhấn ga khởi động, Tiếp đà về đích, CV 3177, CV 3176, CV 3175)
 * - 03 chương trình liên tháng / Quý IV (CV 2784, CV 2777, CV 3003)
 * - 05 chương trình Tháng 10/2026 (Khởi động vững vàng, CV 2775, CV 2856, CV 2857, CV 2858)
 *
 * Khi `activeMonth === 11` (mặc định): tự bật 05 Memo T11 + 03 Memo liên tháng/Q4 và tắt 05 Memo riêng T10.
 * Khi `activeMonth === 10`: tự bật 08 Memo T10/Q4 và tắt 05 Memo riêng T11.
 */
export function createPreloadedMemos(activeMonth: 10 | 11 = 11): MemoProgram[] {
  const isNov = activeMonth === 11;
  const isOct = activeMonth === 10;

  return [
    // =========================================================================
    // 05 CHƯƠNG TRÌNH CHÍNH THỨC THÁNG 11/2026
    // =========================================================================
    {
      id: 'memo_nhan_ga_khoi_dong',
      name: 'Nhấn ga khởi động (Đầu tháng 11)',
      docNumber: 'HTKD-T11/2026',
      startDate: '2026-11-03',
      endDate: '2026-11-07',
      maxIssueDate: '2026-11-20',
      applicablePeriod: '2026-11',
      enabled: isNov,
      builtInKey: 'nhan_ga_khoi_dong',
      description:
        'HĐ nộp từ 03/11–07/11/2026, phát hành đến hết 20/11/2026. Xét theo PĐT (IP) từng HĐ: >=10tr: 500k; >=20tr: 1tr; >=30tr: 1,8tr; >=40tr: 2,5tr; >=50tr: 6% PĐT; >=60tr: 7% PĐT; >=80tr: 8% PĐT (tối đa 100tr).',
      targets: ['TVV'],
      conditionType: 'per_contract_ip',
      filterByContractDate: true,
      maxCap: 100_000_000,
      tiers: [
        { id: 'ngkd_1', minThreshold: 10_000_000, rewardType: 'fixed', rewardValue: 500_000 },
        { id: 'ngkd_2', minThreshold: 20_000_000, rewardType: 'fixed', rewardValue: 1_000_000 },
        { id: 'ngkd_3', minThreshold: 30_000_000, rewardType: 'fixed', rewardValue: 1_800_000 },
        { id: 'ngkd_4', minThreshold: 40_000_000, rewardType: 'fixed', rewardValue: 2_500_000 },
        { id: 'ngkd_5', minThreshold: 50_000_000, rewardType: 'percent_ip', rewardValue: 6, maxCap: 100_000_000 },
        { id: 'ngkd_6', minThreshold: 60_000_000, rewardType: 'percent_ip', rewardValue: 7, maxCap: 100_000_000 },
        { id: 'ngkd_7', minThreshold: 80_000_000, rewardType: 'percent_ip', rewardValue: 8, maxCap: 100_000_000 },
      ],
    },
    {
      id: 'memo_tiep_da_ve_dich',
      name: 'Tiếp đà về đích (Giữa tháng 11)',
      docNumber: 'HTKD-G2-T11/2026',
      startDate: '2026-11-16',
      endDate: '2026-11-21',
      maxIssueDate: '2026-12-04',
      applicablePeriod: '2026-11',
      enabled: isNov,
      builtInKey: 'tiep_da_ve_dich',
      description:
        'HĐ nộp từ 16/11–21/11/2026, phát hành đến hết 04/12/2026, điều kiện PĐT/HĐ >= 6tr. Xét bậc theo AFYP/HĐ, thưởng % × PĐT/HĐ: AFYP >=13tr: 3%; >=20tr: 4%; >=30tr: 5%; >=50tr: 6%; >=70tr: 8% (tối đa 100tr).',
      targets: ['TVV'],
      conditionType: 'per_contract_afyp',
      filterByContractDate: true,
      minContractIP: 6_000_000,
      maxCap: 100_000_000,
      tiers: [
        { id: 'tdvd_1', minThreshold: 13_000_000, rewardType: 'percent_ip', rewardValue: 3, maxCap: 100_000_000 },
        { id: 'tdvd_2', minThreshold: 20_000_000, rewardType: 'percent_ip', rewardValue: 4, maxCap: 100_000_000 },
        { id: 'tdvd_3', minThreshold: 30_000_000, rewardType: 'percent_ip', rewardValue: 5, maxCap: 100_000_000 },
        { id: 'tdvd_4', minThreshold: 50_000_000, rewardType: 'percent_ip', rewardValue: 6, maxCap: 100_000_000 },
        { id: 'tdvd_5', minThreshold: 70_000_000, rewardType: 'percent_ip', rewardValue: 8, maxCap: 100_000_000 },
      ],
    },
    {
      id: 'memo_cv_3177',
      name: 'CV 3177 – Đồng lòng tạo kỳ tích Tháng 11 (TVV)',
      docNumber: 'CV 3177/BVNT-DAPTKKDM',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      maxIssueDate: '2026-12-05',
      applicablePeriod: '2026-11',
      roundToThousand: true,
      filterByContractDate: true,
      enabled: isNov,
      builtInKey: 'cv_3177',
      description:
        'HĐ nộp 01/11–30/11/2026, phát hành đến hết 05/12/2026 (làm tròn 1.000đ). Giải HĐ Di sản/HĐ: >=18tr (500k +500k nếu T10>=12tr / +500k nếu vào làm T11); >=35tr (1,2tr+1tr/1tr); >=50tr (3tr+1,5tr/1,5tr); >=81tr (8tr+1,5tr/1,5tr). Thưởng Đặc biệt (tổng IP T11): >=40tr = 4% IP; >=60tr = 6% IP (tối đa 100tr, không cộng dồn).',
      targets: ['TVV'],
      conditionType: 'per_contract_ip',
      maxCap: 100_000_000,
      tiers: [
        { id: 'cv3177_t1', minThreshold: 18_000_000, rewardType: 'fixed', rewardValue: 500_000 },
        { id: 'cv3177_t2', minThreshold: 35_000_000, rewardType: 'fixed', rewardValue: 1_200_000 },
        { id: 'cv3177_t3', minThreshold: 50_000_000, rewardType: 'fixed', rewardValue: 3_000_000 },
        { id: 'cv3177_t4', minThreshold: 81_000_000, rewardType: 'fixed', rewardValue: 8_000_000 },
      ],
      heritageConfig: {
        prevMonthMinIP: 12_000_000,
        contractTiers: [
          { minIP: 18_000_000, baseBonus: 500_000, prevActiveBonus: 500_000, newHireBonus: 500_000 },
          { minIP: 35_000_000, baseBonus: 1_200_000, prevActiveBonus: 1_000_000, newHireBonus: 1_000_000 },
          { minIP: 50_000_000, baseBonus: 3_000_000, prevActiveBonus: 1_500_000, newHireBonus: 1_500_000 },
          { minIP: 81_000_000, baseBonus: 8_000_000, prevActiveBonus: 1_500_000, newHireBonus: 1_500_000 },
        ],
        specialTiers: [
          { id: 'sp3177_40', minThreshold: 40_000_000, rewardType: 'percent_ip', rewardValue: 4, maxCap: 100_000_000 },
          { id: 'sp3177_60', minThreshold: 60_000_000, rewardType: 'percent_ip', rewardValue: 6, maxCap: 100_000_000 },
        ],
      },
    },
    {
      id: 'memo_cv_3176',
      name: 'CV 3176 – Đồng lòng tạo kỳ tích Tháng 11 (TN & TB QL nhóm trực tiếp)',
      docNumber: 'CV 3176/BVNT-DAPTKKDM',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      maxIssueDate: '2026-12-05',
      applicablePeriod: '2026-11',
      roundToThousand: true,
      filterByContractDate: true,
      excludePersonalContracts: true,
      appliesToBmDirectGroup: true,
      enabled: isNov,
      builtInKey: 'cv_3176',
      description:
        'Áp dụng TN & TB quản lý nhóm trực tiếp (01/11–30/11, phát hành đến hết 05/12/2026, làm tròn 1.000đ, không tính HĐ cá nhân). Giải PTLL (mức cao nhất/TVV): TVVm T11 >=20tr (2tr), >=12tr (1tr); TVV bất kỳ >=24tr (500k). Giải QL Đỉnh cao (IP nhóm): >=100tr (3tr), >=200tr (5tr), >=300tr (9tr), >=450tr (3,5% IP nhóm, tối đa 100tr).',
      targets: ['UM', 'BM'],
      conditionType: 'total_ip',
      maxCap: 100_000_000,
      tiers: [
        { id: 'cv3176_t1', minThreshold: 100_000_000, rewardType: 'fixed', rewardValue: 3_000_000 },
        { id: 'cv3176_t2', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 5_000_000 },
        { id: 'cv3176_t3', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 9_000_000 },
        { id: 'cv3176_t4', minThreshold: 450_000_000, rewardType: 'percent_ip', rewardValue: 3.5, maxCap: 100_000_000 },
      ],
      forceDevPerTvvConfig: {
        newHireTiers: [
          { minIP: 20_000_000, bonus: 2_000_000 },
          { minIP: 12_000_000, bonus: 1_000_000 },
        ],
        anyTvvMinIP: 24_000_000,
        anyTvvBonus: 500_000,
        peakIpTiers: [
          { id: 'pk3176_100', minThreshold: 100_000_000, rewardType: 'fixed', rewardValue: 3_000_000 },
          { id: 'pk3176_200', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 5_000_000 },
          { id: 'pk3176_300', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 9_000_000 },
          { id: 'pk3176_450', minThreshold: 450_000_000, rewardType: 'percent_ip', rewardValue: 3.5, maxCap: 100_000_000 },
        ],
      },
    },
    {
      id: 'memo_cv_3175',
      name: 'CV 3175 – Đồng lòng tạo kỳ tích Tháng 11 (TB/BM)',
      docNumber: 'CV 3175/BVNT-DAPTKKDM',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      maxIssueDate: '2026-12-05',
      applicablePeriod: '2026-11',
      roundToThousand: true,
      filterByContractDate: true,
      enabled: isNov,
      builtInKey: 'cv_3175',
      description:
        'Áp dụng TB/BM (01/11–30/11, phát hành đến hết 05/12/2026, làm tròn 1.000đ). Giải PTLL (số TVTC/TTN vào làm T11 đạt IP >=12tr): >=4 người (2tr); >=8 người (5tr); >=10 người (8tr). Giải QL Đỉnh cao (IP Ban): >=200tr (4tr); >=300tr (8tr); >=420tr (12tr); >=600tr (3% IP Ban, tối đa 100tr).',
      targets: ['BM'],
      conditionType: 'total_ip',
      maxCap: 100_000_000,
      tiers: [
        { id: 'cv3175_t1', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 4_000_000 },
        { id: 'cv3175_t2', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 8_000_000 },
        { id: 'cv3175_t3', minThreshold: 420_000_000, rewardType: 'fixed', rewardValue: 12_000_000 },
        { id: 'cv3175_t4', minThreshold: 600_000_000, rewardType: 'percent_ip', rewardValue: 3, maxCap: 100_000_000 },
      ],
      divisionDualConfig: {
        tvvMinIP: 12_000_000,
        onlyNewHiredInMonth: true,
        includePumPersonal: true,
        forceTiers: [
          { minCount: 4, bonus: 2_000_000 },
          { minCount: 8, bonus: 5_000_000 },
          { minCount: 10, bonus: 8_000_000 },
        ],
        peakIpTiers: [
          { id: 'bm3175_200', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 4_000_000 },
          { id: 'bm3175_300', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 8_000_000 },
          { id: 'bm3175_420', minThreshold: 420_000_000, rewardType: 'fixed', rewardValue: 12_000_000 },
          { id: 'bm3175_600', minThreshold: 600_000_000, rewardType: 'percent_ip', rewardValue: 3, maxCap: 100_000_000 },
        ],
      },
    },

    // =========================================================================
    // 03 CHƯƠNG TRÌNH LIÊN THÁNG / QUÝ IV/2026
    // =========================================================================
    {
      id: 'memo_cv_2784',
      name: 'CV 2784 – Tuyển dụng & Thúc đẩy TVVm',
      docNumber: 'CV 2784/BVNT',
      startDate: '2026-10-01',
      endDate: '2026-11-30',
      maxIssueDate: '2026-11-30',
      applicablePeriod: '2026-10..11',
      enabled: true,
      builtInKey: 'cv_2784',
      description:
        'TVVm cấp mã T10–T11 đạt IP >= 15tr (HĐ phát hành đến hết 30/11/2026) + hoàn thành đào tạo AS1: Cấp mã thưởng TVVm 500k & NTD 500k; đạt >= 15tr ngay tháng cấp mã thưởng thêm TVVm 1tr & NTD 500k; đạt lũy kế 2 tháng thưởng thêm TVVm 500k (NTD nhận 500k cấp mã).',
      targets: ['TVVm_MONTH', 'PUM', 'UM', 'BM'],
      conditionType: 'total_ip',
      onlyNewHiredInEvalMonth: true,
      tiers: [
        { id: 't1', minThreshold: 15_000_000, rewardType: 'fixed', rewardValue: 1_500_000 },
      ],
      recruitmentDriveConfig: {
        minIP: 15_000_000,
        requireAS1: true,
        codeBonusTvv: 500_000,
        codeBonusRecruiter: 500_000,
        sameMonthBonusTvv: 1_000_000,
        sameMonthBonusRecruiter: 500_000,
        cumulativeBonusTvv: 500_000,
        cumulativeBonusRecruiter: 0,
      },
    },
    {
      id: 'memo_cv_2777',
      name: 'CV 2777 – Thành công sớm Quý IV',
      docNumber: 'CV 2777/BVNT',
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      applicablePeriod: '2026-Q4',
      enabled: true,
      builtInKey: 'cv_2777',
      description:
        'TVVm T7–T12 đạt IP >= 12tr tặng 01 cặp da + 01 mũ BH. TVVm T10–T12 đạt >= 6 HĐ [AFYP >= 15tr & IP >= 7tr] và >= 120tr trong 90 ngày đầu tặng 01 vé Thái Lan + vali + đồng phục; >= 200tr tặng thêm 01 vé Thái Lan; NTD có >= 2 TVVm đạt vé tặng 01 vé Thái Lan.',
      targets: ['TVV', 'TVVm_MONTH', 'PUM', 'UM', 'BM'],
      conditionType: 'gift_only',
      tiers: [
        {
          id: 't1',
          minThreshold: 12_000_000,
          rewardType: 'gift',
          rewardValue: 0,
          giftLabel: '01 Cặp da + 01 Mũ bảo hiểm',
        },
        {
          id: 't2',
          minThreshold: 120_000_000,
          rewardType: 'gift',
          rewardValue: 0,
          giftLabel: '01 Vé Thái Lan + Vali + Đồng phục',
        },
        {
          id: 't3',
          minThreshold: 200_000_000,
          rewardType: 'gift',
          rewardValue: 0,
          giftLabel: '02 Vé Thái Lan + Vali + Đồng phục',
        },
      ],
    },
    {
      id: 'memo_cv_3003',
      name: 'CV 3003 – Đỉnh cao Quý 4',
      docNumber: 'CV 3003/BVNT',
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      applicablePeriod: '2026-Q4',
      enabled: true,
      builtInKey: 'cv_3003',
      description:
        'Top 1 toàn Dự án (5tr/giải: TVV >= 80tr, TN >= 200tr, TB >= 400tr); Top 1/2/3 mỗi TTKD (3tr/2tr/1tr: TVV >= 60tr, TN >= 150tr, TB >= 300tr). Chọn hạng dự kiến tại từng thành viên để tính dự báo.',
      targets: ['TVV', 'UM', 'BM'],
      conditionType: 'total_ip',
      tiers: [
        { id: 't1', minThreshold: 60_000_000, rewardType: 'fixed', rewardValue: 1_000_000 },
        { id: 't2', minThreshold: 80_000_000, rewardType: 'fixed', rewardValue: 5_000_000 },
      ],
    },

    // =========================================================================
    // 05 CHƯƠNG TRÌNH THÁNG 10/2026
    // =========================================================================
    {
      id: 'memo_khoi_dong_vung_vang',
      name: 'Khởi động vững vàng (Tuần 1)',
      docNumber: 'KĐVV-T10/2026',
      startDate: '2026-10-02',
      endDate: '2026-10-07',
      applicablePeriod: '2026-10',
      enabled: isOct,
      builtInKey: 'khoi_dong_vung_vang',
      description:
        'HĐ nộp từ 02/10–07/10 có IP >= 6tr. Tổng IP >=13tr: 700k; >=20tr: 1tr; >=30tr: 1,5tr; >=40tr: 2,5tr; >=50tr: 6% IP; >=70tr: 7% IP (tối đa 100tr).',
      targets: ['TVV'],
      conditionType: 'total_ip',
      filterByContractDate: true,
      minContractIP: 6_000_000,
      maxCap: 100_000_000,
      tiers: [
        { id: 't1', minThreshold: 13_000_000, rewardType: 'fixed', rewardValue: 700_000 },
        { id: 't2', minThreshold: 20_000_000, rewardType: 'fixed', rewardValue: 1_000_000 },
        { id: 't3', minThreshold: 30_000_000, rewardType: 'fixed', rewardValue: 1_500_000 },
        { id: 't4', minThreshold: 40_000_000, rewardType: 'fixed', rewardValue: 2_500_000 },
        { id: 't5', minThreshold: 50_000_000, rewardType: 'percent_ip', rewardValue: 6, maxCap: 100_000_000 },
        { id: 't6', minThreshold: 70_000_000, rewardType: 'percent_ip', rewardValue: 7, maxCap: 100_000_000 },
      ],
    },
    {
      id: 'memo_cv_2775',
      name: 'CV 2775 – Thủ lĩnh dẫn đường',
      docNumber: 'CV 2775/BVNT',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      applicablePeriod: '2026-10',
      enabled: isOct,
      builtInKey: 'cv_2775',
      description:
        'TN/TB có TVV nhóm trực tiếp đạt >= 2 HĐ chuẩn [AFYP >= 12tr/HĐ]: 1 TVV = 1tr; 2 TVV = 2tr; >= 3 TVV = 5tr.',
      targets: ['UM', 'BM'],
      conditionType: 'qualified_tvv_count',
      minContractAFYP: 12_000_000,
      minContractsPerTvv: 2,
      tvvMinIPForCount: 0,
      tiers: [
        { id: 't1', minThreshold: 1, rewardType: 'fixed', rewardValue: 1_000_000 },
        { id: 't2', minThreshold: 2, rewardType: 'fixed', rewardValue: 2_000_000 },
        { id: 't3', minThreshold: 3, rewardType: 'fixed', rewardValue: 5_000_000 },
      ],
    },
    {
      id: 'memo_cv_2856',
      name: 'CV 2856 – Đồng lòng tạo kỳ tích (TVV)',
      docNumber: 'CV 2856/BVNT',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      applicablePeriod: '2026-10',
      enabled: isOct,
      builtInKey: 'cv_2856',
      description:
        'Giải HĐ Di sản (mỗi HĐ): >=18tr (500k +500k nếu T9>=12tr +500k nếu vào làm T10); >=35tr (1,2tr+1tr+1tr); >=50tr (3tr+1,5tr+1,5tr); >=81tr (8tr+1,5tr+1,5tr). Thưởng Đặc biệt (tổng IP tháng): >=40tr = 4% IP; >=60tr = 6% IP (tối đa 100tr, không cộng dồn).',
      targets: ['TVV'],
      conditionType: 'per_contract_ip',
      maxCap: 100_000_000,
      tiers: [
        { id: 't1', minThreshold: 18_000_000, rewardType: 'fixed', rewardValue: 500_000 },
        { id: 't2', minThreshold: 35_000_000, rewardType: 'fixed', rewardValue: 1_200_000 },
        { id: 't3', minThreshold: 50_000_000, rewardType: 'fixed', rewardValue: 3_000_000 },
        { id: 't4', minThreshold: 81_000_000, rewardType: 'fixed', rewardValue: 8_000_000 },
      ],
      heritageConfig: {
        prevMonthMinIP: 12_000_000,
        contractTiers: [
          { minIP: 18_000_000, baseBonus: 500_000, prevActiveBonus: 500_000, newHireBonus: 500_000 },
          { minIP: 35_000_000, baseBonus: 1_200_000, prevActiveBonus: 1_000_000, newHireBonus: 1_000_000 },
          { minIP: 50_000_000, baseBonus: 3_000_000, prevActiveBonus: 1_500_000, newHireBonus: 1_500_000 },
          { minIP: 81_000_000, baseBonus: 8_000_000, prevActiveBonus: 1_500_000, newHireBonus: 1_500_000 },
        ],
        specialTiers: [
          { id: 'sp2856_40', minThreshold: 40_000_000, rewardType: 'percent_ip', rewardValue: 4, maxCap: 100_000_000 },
          { id: 'sp2856_60', minThreshold: 60_000_000, rewardType: 'percent_ip', rewardValue: 6, maxCap: 100_000_000 },
        ],
      },
    },
    {
      id: 'memo_cv_2857',
      name: 'CV 2857 – Đồng lòng tạo kỳ tích (TN/UM)',
      docNumber: 'CV 2857/BVNT',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      applicablePeriod: '2026-10',
      excludePersonalContracts: true,
      appliesToBmDirectGroup: true,
      enabled: isOct,
      builtInKey: 'cv_2857',
      description:
        'Giải Phát triển lực lượng (theo từng TVV trực tiếp, mức cao nhất/TVV, không tính HĐ cá nhân TN/TB): TVVm vào làm trong tháng >=20tr (2tr), >=12tr (1tr); TVV bất kỳ >=24tr (500k). Giải Quản lý đỉnh cao (IP nhóm): >=100tr (3tr), >=200tr (5tr), >=300tr (9tr), >=450tr (3,5% IP nhóm, tối đa 100tr).',
      targets: ['UM', 'BM'],
      conditionType: 'total_ip',
      maxCap: 100_000_000,
      tiers: [
        { id: 't1', minThreshold: 100_000_000, rewardType: 'fixed', rewardValue: 3_000_000 },
        { id: 't2', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 5_000_000 },
        { id: 't3', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 9_000_000 },
        { id: 't4', minThreshold: 450_000_000, rewardType: 'percent_ip', rewardValue: 3.5, maxCap: 100_000_000 },
      ],
      forceDevPerTvvConfig: {
        newHireTiers: [
          { minIP: 20_000_000, bonus: 2_000_000 },
          { minIP: 12_000_000, bonus: 1_000_000 },
        ],
        anyTvvMinIP: 24_000_000,
        anyTvvBonus: 500_000,
        peakIpTiers: [
          { id: 'pk2857_100', minThreshold: 100_000_000, rewardType: 'fixed', rewardValue: 3_000_000 },
          { id: 'pk2857_200', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 5_000_000 },
          { id: 'pk2857_300', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 9_000_000 },
          { id: 'pk2857_450', minThreshold: 450_000_000, rewardType: 'percent_ip', rewardValue: 3.5, maxCap: 100_000_000 },
        ],
      },
    },
    {
      id: 'memo_cv_2858',
      name: 'CV 2858 – Đồng lòng tạo kỳ tích (TB/BM)',
      docNumber: 'CV 2858/BVNT',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      applicablePeriod: '2026-10',
      enabled: isOct,
      builtInKey: 'cv_2858',
      description:
        'Giải Phát triển lực lượng (số TVTC/TTN vào làm trong tháng đạt IP >= 12tr): >=4 TVV (2tr); >=8 TVV (5tr); >=10 TVV (8tr). Giải Quản lý đỉnh cao (IP Ban): >=200tr (4tr); >=300tr (8tr); >=420tr (12tr); >=600tr (3% IP Ban, tối đa 100tr).',
      targets: ['BM'],
      conditionType: 'total_ip',
      maxCap: 100_000_000,
      tiers: [
        { id: 't1', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 4_000_000 },
        { id: 't2', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 8_000_000 },
        { id: 't3', minThreshold: 420_000_000, rewardType: 'fixed', rewardValue: 12_000_000 },
        { id: 't4', minThreshold: 600_000_000, rewardType: 'percent_ip', rewardValue: 3, maxCap: 100_000_000 },
      ],
      divisionDualConfig: {
        tvvMinIP: 12_000_000,
        onlyNewHiredInMonth: true,
        includePumPersonal: true,
        forceTiers: [
          { minCount: 4, bonus: 2_000_000 },
          { minCount: 8, bonus: 5_000_000 },
          { minCount: 10, bonus: 8_000_000 },
        ],
        peakIpTiers: [
          { id: 'bm2858_200', minThreshold: 200_000_000, rewardType: 'fixed', rewardValue: 4_000_000 },
          { id: 'bm2858_300', minThreshold: 300_000_000, rewardType: 'fixed', rewardValue: 8_000_000 },
          { id: 'bm2858_420', minThreshold: 420_000_000, rewardType: 'fixed', rewardValue: 12_000_000 },
          { id: 'bm2858_600', minThreshold: 600_000_000, rewardType: 'percent_ip', rewardValue: 3, maxCap: 100_000_000 },
        ],
      },
    },
  ];
}

/**
 * Bổ sung an toàn các Memo nạp sẵn còn thiếu (đặc biệt 05 Memo Tháng 11/2026) và cấu hình
 * khai báo mới vào danh sách Memo đã lưu của người dùng mà KHÔNG làm mất dữ liệu cũ.
 */
export function mergeMissingPreloadedMemos(
  existingMemos: MemoProgram[],
  evalMonth: number
): { memos: MemoProgram[]; addedCount: number } {
  const defaults = createPreloadedMemos(evalMonth === 10 ? 10 : 11);
  const defaultById = new Map(defaults.map((m) => [m.id, m]));
  const existingIds = new Set(existingMemos.map((m) => m.id));
  const existingKeys = new Set(
    existingMemos.map((m) => m.builtInKey).filter((k): k is NonNullable<typeof k> => Boolean(k))
  );

  // Backfill nhẹ nhàng cấu hình khai báo cho các Memo chuẩn cũ nếu chưa có
  const upgradedExisting = existingMemos.map((m) => {
    const template = defaultById.get(m.id);
    if (!template) return m;
    return {
      ...m,
      applicablePeriod: m.applicablePeriod ?? template.applicablePeriod,
      maxIssueDate: m.maxIssueDate ?? template.maxIssueDate,
      excludePersonalContracts: m.excludePersonalContracts ?? template.excludePersonalContracts,
      appliesToBmDirectGroup: m.appliesToBmDirectGroup ?? template.appliesToBmDirectGroup,
      heritageConfig: m.heritageConfig ?? template.heritageConfig,
      forceDevPerTvvConfig: m.forceDevPerTvvConfig ?? template.forceDevPerTvvConfig,
      divisionDualConfig: m.divisionDualConfig ?? template.divisionDualConfig,
      recruitmentDriveConfig: m.recruitmentDriveConfig ?? template.recruitmentDriveConfig,
    };
  });

  const missingDefaults = defaults
    .filter((d) => !existingIds.has(d.id) && (!d.builtInKey || !existingKeys.has(d.builtInKey)))
    .map((d) => {
      if (d.builtInKey && NOV_2026_KEYS.has(d.builtInKey)) {
        return { ...d, enabled: evalMonth === 11 };
      }
      if (d.builtInKey && OCT_2026_KEYS.has(d.builtInKey)) {
        return { ...d, enabled: evalMonth === 10 };
      }
      return d;
    });

  if (missingDefaults.length === 0) {
    return { memos: upgradedExisting, addedCount: 0 };
  }

  return {
    memos: [...missingDefaults, ...upgradedExisting],
    addedCount: missingDefaults.length,
  };
}

/**
 * Tự động bật/tắt đúng bộ Memo nạp sẵn theo tháng/năm xét thưởng,
 * giữ nguyên toàn bộ các Memo tùy chỉnh do người dùng tải lên hoặc nhân bản.
 */
export function applyMemoPresetForMonth(
  memos: MemoProgram[],
  evalYear: number,
  evalMonth: number
): MemoProgram[] {
  const { memos: ensured } = mergeMissingPreloadedMemos(memos, evalMonth);
  return ensured.map((m) => {
    if (!m.builtInKey) {
      return m;
    }
    if (NOV_2026_KEYS.has(m.builtInKey)) {
      return { ...m, enabled: evalYear === 2026 && evalMonth === 11 };
    }
    if (OCT_2026_KEYS.has(m.builtInKey)) {
      return { ...m, enabled: evalYear === 2026 && evalMonth === 10 };
    }
    if (OCT_NOV_2026_KEYS.has(m.builtInKey)) {
      return { ...m, enabled: evalYear === 2026 && (evalMonth === 10 || evalMonth === 11) };
    }
    if (Q4_2026_KEYS.has(m.builtInKey)) {
      return { ...m, enabled: evalYear === 2026 && evalMonth >= 10 && evalMonth <= 12 };
    }
    return m;
  });
}

function getLastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shiftIsoDateByMonths(isoDate: string, monthDelta: number): string {
  const parts = parseISODateParts(isoDate);
  if (!parts) return isoDate;

  const srcLastDay = getLastDayOfMonth(parts.year, parts.month);
  const totalMonths = parts.year * 12 + (parts.month - 1) + monthDelta;
  const dstYear = Math.floor(totalMonths / 12);
  const dstMonth = (totalMonths % 12) + 1;
  const dstLastDay = getLastDayOfMonth(dstYear, dstMonth);

  const dstDay = parts.day === srcLastDay ? dstLastDay : Math.min(parts.day, dstLastDay);
  return `${dstYear}-${String(dstMonth).padStart(2, '0')}-${String(dstDay).padStart(2, '0')}`;
}

function updateMonthText(
  text: string,
  srcYear: number,
  srcMonth: number,
  dstYear: number,
  dstMonth: number
): string {
  const srcM2 = String(srcMonth).padStart(2, '0');
  const dstM2 = String(dstMonth).padStart(2, '0');
  let out = text;
  let replaced = false;

  const fullMonthPattern = new RegExp(`(Tháng\\s*)0?${srcMonth}(?:\\s*/\\s*${srcYear})?`, 'gi');
  if (fullMonthPattern.test(out)) {
    out = out.replace(fullMonthPattern, (_m, prefix: string) =>
      _m.includes('/') ? `${prefix}${dstMonth}/${dstYear}` : `${prefix}${dstMonth}`
    );
    replaced = true;
  }

  const shortMonthYearPattern = new RegExp(`(\\bT)0?${srcMonth}/${srcYear}\\b`, 'gi');
  if (shortMonthYearPattern.test(out)) {
    out = out.replace(shortMonthYearPattern, `$1${dstM2}/${dstYear}`);
    replaced = true;
  } else {
    const shortMonthPattern = new RegExp(`(\\bT)0?${srcMonth}\\b`, 'gi');
    if (shortMonthPattern.test(out)) {
      out = out.replace(shortMonthPattern, `$1${dstM2}`);
      replaced = true;
    }
  }

  if (!replaced) {
    // Tránh lặp chuỗi nếu người dùng đã gắn hậu tố trước đó
    const suffix = `T${dstM2}/${dstYear}`;
    if (!out.includes(suffix) && !out.includes(`T${srcM2}/${srcYear}`)) {
      return `${out} (${suffix})`;
    }
  }
  return out;
}

function updateDocNumberForNextMonth(
  docNumber: string,
  srcYear: number,
  srcMonth: number,
  dstYear: number,
  dstMonth: number
): string {
  const dstM2 = String(dstMonth).padStart(2, '0');
  const withYearPattern = new RegExp(`T0?${srcMonth}/${srcYear}`, 'gi');
  if (withYearPattern.test(docNumber)) {
    return docNumber.replace(withYearPattern, `T${dstM2}/${dstYear}`);
  }
  const shortPattern = new RegExp(`(-T)0?${srcMonth}\\b`, 'gi');
  if (shortPattern.test(docNumber)) {
    return docNumber.replace(shortPattern, `$1${dstM2}`);
  }
  return `${docNumber}-T${dstM2}`;
}

/**
 * Nhân bản toàn bộ các Memo đang bật của tháng hiện tại sang tháng kế tiếp (vd T11/2026 -> T12/2026):
 * - Tự dịch `startDate`, `endDate`, `maxIssueDate`, `name`, `docNumber`, `applicablePeriod`.
 * - Bỏ `builtInKey` trên bản sao để người dùng tự do tùy biến mọi nấc thưởng & cấu hình kép 100% Offline.
 * - Các chương trình liên Quý đã bao phủ sẵn tháng đích (như CV 2777, CV 3003 Q4) được giữ nguyên bật, không nhân đôi trùng lặp.
 * - Các bản gốc của tháng nguồn sau khi nhân bản sẽ tự tắt để tránh tính trùng.
 */
export function cloneActiveMemosToNextMonth(
  memos: MemoProgram[],
  srcYear: number,
  srcMonth: number
): { memos: MemoProgram[]; dstYear: number; dstMonth: number; clonedCount: number } {
  const dstMonth = srcMonth === 12 ? 1 : srcMonth + 1;
  const dstYear = srcMonth === 12 ? srcYear + 1 : srcYear;
  const dstM2 = String(dstMonth).padStart(2, '0');
  const dstStartISO = `${dstYear}-${dstM2}-01`;
  const dstEndISO = `${dstYear}-${dstM2}-${String(getLastDayOfMonth(dstYear, dstMonth)).padStart(2, '0')}`;

  const cloned: MemoProgram[] = [];
  const clonedSourceIds = new Set<string>();

  for (const memo of memos) {
    if (!memo.enabled) continue;

    // Bỏ qua nhân bản đối với các chương trình dài hạn/Quý vốn đã phủ trọn tháng đích
    const alreadyCoversDst =
      Boolean(memo.startDate && memo.endDate) &&
      memo.startDate.slice(0, 10) <= dstStartISO &&
      memo.endDate.slice(0, 10) >= dstEndISO;
    if (alreadyCoversDst) {
      continue;
    }

    const copy: MemoProgram = JSON.parse(JSON.stringify(memo));
    copy.id = generateId('memo');
    copy.builtInKey = undefined;
    copy.name = updateMonthText(memo.name, srcYear, srcMonth, dstYear, dstMonth);
    copy.docNumber = updateDocNumberForNextMonth(memo.docNumber, srcYear, srcMonth, dstYear, dstMonth);
    copy.startDate = shiftIsoDateByMonths(memo.startDate, 1);
    copy.endDate = shiftIsoDateByMonths(memo.endDate, 1);
    if (memo.maxIssueDate) {
      copy.maxIssueDate = shiftIsoDateByMonths(memo.maxIssueDate, 1);
    }
    copy.applicablePeriod = `${dstYear}-${dstM2}`;
    copy.enabled = true;

    cloned.push(copy);
    clonedSourceIds.add(memo.id);
  }

  const updatedExisting = memos.map((m) =>
    clonedSourceIds.has(m.id) ? { ...m, enabled: false } : m
  );

  return {
    memos: [...cloned, ...updatedExisting],
    dstYear,
    dstMonth,
    clonedCount: cloned.length,
  };
}
