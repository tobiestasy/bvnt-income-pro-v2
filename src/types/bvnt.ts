export type RoleType = 'TVV' | 'PUM' | 'UM' | 'BM';
export type ManagerType = 'internal' | 'lateral';
export type CV3003Rank = 'none' | 'top1_project' | 'top1_ttkd' | 'top2_ttkd' | 'top3_ttkd';
export type TabId =
  | 'dashboard'
  | 'tvv'
  | 'pum'
  | 'um'
  | 'bm'
  | 'memo'
  | 'structure'
  | 'reconciliation';

export interface Contract {
  id: string;
  policyNumber?: string;
  customerName?: string;
  /** Số Giấy yêu cầu bảo hiểm (GYC — khóa chống trùng từ báo cáo BC02) */
  gycNumber?: string;
  /** Tên sản phẩm chính (BC02) */
  productName?: string;
  /** Định kỳ nộp phí (Năm / Nửa năm / Quý / Tháng — BC02) */
  paymentFrequency?: string;
  /** Số tiền bảo hiểm STBH (VNĐ — BC02) */
  sumAssured?: number;
  /** Tên Người được bảo hiểm (BC02) */
  insuredName?: string;
  /** Tình trạng hồ sơ thực tế (vd "Có hiệu lực", "YCBH hết hiệu lực", "Từ chối" — BC02) */
  status?: string;
  /** Tên nhóm (BC02) */
  groupName?: string;
  /** Tên tệp báo cáo nguồn nếu được nhập tự động */
  sourceFile?: string;
  /** Phí tính thưởng IP (VNĐ) */
  ip: number;
  /** Phí năm đầu FYP (VNĐ) */
  fyp: number;
  /** Phí quy năm AFYP (VNĐ) */
  afyp: number;
  /** Tỷ lệ hoa hồng khai thác (%) */
  commissionRate: number;
  /** Tổng phí hợp đồng (VNĐ) */
  totalPremium: number;
  /** Ngày nộp hợp đồng (YYYY-MM-DD) */
  submitDate: string;
  /** Ngày phát hành hợp đồng (YYYY-MM-DD) */
  issueDate?: string;
  /** Phí Sản phẩm chính (VNĐ) — khi tách riêng SP chính / SP bổ trợ */
  mainPremium?: number;
  /** Phí Sản phẩm bổ trợ (VNĐ) — khi tách riêng SP chính / SP bổ trợ */
  riderPremium?: number;
  /** Tỷ lệ hoa hồng Sản phẩm chính (%, mặc định 30%) */
  mainRate?: number;
  /** Tỷ lệ hoa hồng Sản phẩm bổ trợ (%, mặc định 20%) */
  riderRate?: number;
  /** Phân loại trạng thái hợp đồng trong tháng: Đã phát hành (Có hiệu lực) hoặc Kế hoạch dự kiến */
  planStatus?: 'issued' | 'planned';
}

export interface AgentTVV {
  id: string;
  name: string;
  agentCode: string;
  /** Ngày bắt đầu làm việc / cấp mã (YYYY-MM-DD) */
  startDate: string;
  /** ID của người tuyển dụng trực tiếp (PUM / UM / BM) */
  recruiterId: string;
  /** Đã hoàn thành đào tạo nền tảng AS1.i.1 */
  completedAS1: boolean;
  /** Đã hoạt động tháng liền trước (ĐK Thưởng Năng suất tháng) */
  activePrevMonth: boolean;
  /** TVV tái tuyển dụng (không áp dụng Thưởng Chặng TVVm) */
  isRehired: boolean;
  /** Tiền ký quỹ mục tiêu (tối đa 2.000.000 đ) */
  depositTarget: number;
  /** Tiền ký quỹ đã trích ở các kỳ trước */
  depositPaidPreviously: number;
  /** Danh sách hợp đồng trong tháng đang xét */
  contracts: Contract[];
  /** Lịch sử hợp đồng đã khai thác ở các tháng trước (phục vụ xem lại theo từng tháng) */
  contractHistory?: Contract[];
  /** IP tháng liền trước (dùng cho CV 2856 T9 >= 12tr & CV 2784 lũy kế 2 tháng) */
  prevMonthIP: number;
  /** IP tích lũy các tháng trước trong cùng Chặng 3 tháng */
  stagePriorIP: number;
  /** FYP tích lũy các tháng trước trong Quý hiện tại */
  quarterPriorFYP: number;
  /** FYC tích lũy các tháng trước trong Quý hiện tại */
  quarterPriorFYC: number;
  /** Tỷ lệ duy trì PR15 cuối quý (%, mặc định 100) */
  pr15Quarter: number;
  /** Tỷ lệ thu phí TLTP quý (%, mặc định 100) */
  tltpQuarter: number;
  /** Phí thực thu quý (VNĐ) */
  quarterCollectedPremium: number;
  /** Số quý đã đạt Thưởng Quý trong năm (0 - 4) */
  quartersAchievedInYear: number;
  /** Tổng FYP thực đạt cả năm 2026 (VNĐ) */
  annualFyp2026: number;
  /** Có hoạt động tại Quý IV/2026 (ĐK Thưởng Tháng 13) */
  activeInQ4: boolean;
  /** Số HĐ chuẩn [AFYP>=15tr & IP>=7tr] các tháng trước trong 90 ngày đầu (CV 2777) */
  prior90DaysQualContracts?: number;
  /** Tổng IP các tháng trước trong 90 ngày đầu (CV 2777) */
  prior90DaysIP?: number;
  /** Dự kiến xếp hạng Đỉnh cao Quý 4 (CV 3003) */
  cv3003Rank?: CV3003Rank;
  /** Mã / Tên ADO & Mã NTD lưu vết từ Danh sách TVV.xlsx */
  adoCode?: string;
  adoName?: string;
  recruiterCode?: string;
}

export interface LateralCatchUpPrior {
  /** Tổng thù lao (i) đã nhận ở 2 tháng đầu chặng 3 tháng */
  priorBlockPaidI: number;
  /** Tổng thù lao (ii) đã nhận ở 2 tháng đầu chặng 3 tháng */
  priorBlockPaidII: number;
  /** Tổng lượt TVV HĐC thực đạt 2 tháng trước trong chặng */
  priorBlockActualHDC: number;
  /** Tổng FYP thực đạt 2 tháng trước trong chặng */
  priorBlockActualFYP: number;
}

export interface ManagerPUM {
  id: string;
  name: string;
  agentCode: string;
  startDate: string;
  roleEffectiveDate: string;
  managerType: ManagerType;
  /** ID của người tuyển dụng trực tiếp PUM (UM / BM) để ghi nhận 100%/70% FYC cá nhân PUM */
  recruiterId?: string;
  /** Danh sách TVV thuộc PUM quản lý */
  tvvIds: string[];
  /** Hợp đồng bán hàng cá nhân của PUM (nếu có) */
  personalContracts: Contract[];
  /** Số TVVm đã tuyển trước tháng hiện tại (xét thăng tiến UM CV 3686) */
  priorRecruitedTVVm: number;
  /** FYP TVVm 2 tháng trước (xét FYP TVVm 3 tháng >= 120tr CV 3686) */
  prior2MonthsFypTVVm: number;
  /** Ghi nhận quà tặng 01 Laptop nếu PUM Tuyển ngang thăng tiến UM trong 6 tháng đầu */
  promotedToUmWithin6Months?: boolean;
  lateralCatchUp?: LateralCatchUpPrior;
  adoCode?: string;
  adoName?: string;
  recruiterCode?: string;
}

export interface SpunOffUM {
  id: string;
  name: string;
  /** Tháng chức vụ của TN mới tách nhóm (1 - 12) */
  roleMonth: number;
  /** Thưởng Quản lý mới - TN của TN mới tách nhóm trong tháng xét */
  newManagerBonus: number;
  /** Liên kết động tới UM giả lập trong What-If để tự đồng bộ QLM-TN khi kéo thanh trượt */
  linkedUmId?: string;
}

export interface ManagerUM {
  id: string;
  name: string;
  agentCode: string;
  startDate: string;
  roleEffectiveDate: string;
  managerType: ManagerType;
  /** Danh sách PUM thuộc UM quản lý */
  pumIds: string[];
  /** Danh sách TVV trực tiếp (không qua PUM) thuộc UM */
  directTvvIds: string[];
  /** Hợp đồng cá nhân của UM (nếu có) */
  personalContracts?: Contract[];
  pr15Group: number;
  tltpQuarterGroup: number;
  quarterCollectedPremiumGroup: number;
  quarterPriorGroupFYP: number;
  quarterPriorGroupFYC: number;
  quarterPriorActiveTurns: number;
  quarterPriorDirectNewHDC: number;
  newlyPromotedInQuarter: boolean;
  quartersAchievedInYear: number;
  annualGroupFYP: number;
  /** Thâm niên TTN khi thăng tiến lên TN (<= 6 tháng đủ ĐK Vinh danh TN mới) */
  pumTenureAtPromotion?: number;
  /** Bật nếu kỳ đang xét là tháng tính Thưởng Vinh danh TN mới */
  isHonorMonth?: boolean;
  /** Số TVVm HĐC xét Vinh danh (nếu bỏ trống sẽ lấy số TVVm HĐC thực tế hiện tại) */
  honorNewHdcOverride?: number;
  /** Danh sách TN mới tách nhóm để tính Thưởng PTHT - TN */
  spunOffUms: SpunOffUM[];
  lateralCatchUp?: LateralCatchUpPrior;
  cv3003Rank?: CV3003Rank;
  adoCode?: string;
  adoName?: string;
  recruiterCode?: string;
}

export interface SpunOffBM {
  id: string;
  name: string;
  /** Ban mới tách ngay trong kỳ (+30tr) */
  isLaunchMonth: boolean;
  /** Tháng chức vụ của TB mới (1 - 12) */
  roleMonth: number;
  /** Thưởng Quản lý mới - TB của TB mới trong tháng */
  newBmBonus: number;
}

export interface BMDirectGroupConfig {
  pr15Group: number;
  tltpQuarterGroup: number;
  quarterCollectedPremiumGroup: number;
  quarterPriorGroupFYP: number;
  quarterPriorGroupFYC: number;
  quarterPriorActiveTurns: number;
  quarterPriorDirectNewHDC: number;
  newlyPromotedInQuarter: boolean;
  quartersAchievedInYear: number;
  annualGroupFYP: number;
  spunOffUms: SpunOffUM[];
}

export interface ManagerBM {
  id: string;
  name: string;
  agentCode: string;
  startDate: string;
  roleEffectiveDate: string;
  managerType: ManagerType;
  /** Nhóm trực tiếp của BM */
  directPumIds: string[];
  directTvvIds: string[];
  /** Các nhóm gián tiếp (UM) thuộc Ban */
  indirectUmIds: string[];
  pr15Division: number;
  tltpQuarterDivision: number;
  quarterCollectedPremiumDivision: number;
  quarterPriorDivisionFYP: number;
  /** Tổng FYP Ban 2 tháng đầu chặng (xét Bứt phá cuối chặng QLM-TB) */
  stagePriorDivisionFYP: number;
  annualDivisionFYP: number;
  spunOffBms: SpunOffBM[];
  lateralCatchUp?: LateralCatchUpPrior;
  cv3003Rank?: CV3003Rank;
  directGroupConfig?: BMDirectGroupConfig;
  adoCode?: string;
  adoName?: string;
}

export type MemoTargetRole = 'TVV' | 'TVVm_MONTH' | 'PUM' | 'UM' | 'BM';
export type MemoConditionType =
  | 'total_ip'
  | 'per_contract_ip'
  | 'per_contract_afyp'
  | 'qualified_tvv_count'
  | 'gift_only';

export type BuiltInMemoKey =
  | 'khoi_dong_vung_vang'
  | 'cv_2784'
  | 'cv_2777'
  | 'cv_2775'
  | 'cv_2856'
  | 'cv_2857'
  | 'cv_2858'
  | 'cv_3003'
  | 'nhan_ga_khoi_dong'
  | 'tiep_da_ve_dich'
  | 'cv_3177'
  | 'cv_3176'
  | 'cv_3175';

export interface MemoTier {
  id: string;
  /** Ngưỡng tối thiểu (VNĐ cho IP/AFYP, hoặc số lượng TVV cho qualified_tvv_count) */
  minThreshold: number;
  rewardType: 'fixed' | 'percent_ip' | 'gift';
  /** Số tiền cố định (VNĐ) hoặc tỷ lệ % (ví dụ 6 cho 6%) */
  rewardValue: number;
  /** Trần thưởng tối đa (VNĐ) */
  maxCap?: number;
  /** Nhãn quà hiện vật / chuyến đi nếu có */
  giftLabel?: string;
}

export interface HeritageContractTier {
  /** Ngưỡng PĐT (IP) tối thiểu của từng HĐ (VNĐ) */
  minIP: number;
  /** Mức thưởng cơ bản cho mỗi HĐ đạt chuẩn (VNĐ) */
  baseBonus: number;
  /** Thưởng cộng thêm nếu TVV duy trì hoạt động tháng liền trước >= prevMonthMinIP (VNĐ) */
  prevActiveBonus: number;
  /** Thưởng cộng thêm nếu TVV vào làm ngay trong tháng xét thưởng (VNĐ, không cộng trùng prevActiveBonus) */
  newHireBonus: number;
}

export interface HeritageMemoConfig {
  /** Ngưỡng IP tháng liền trước để nhận phần thưởng duy trì (vd: 12.000.000 đ) */
  prevMonthMinIP: number;
  /** Bảng bậc Giải HĐ Di sản theo từng hợp đồng */
  contractTiers: HeritageContractTier[];
  /** Bảng bậc Thưởng Đặc biệt theo tổng IP đủ điều kiện trong tháng (không cộng dồn) */
  specialTiers: MemoTier[];
}

export interface ForceDevPerTvvTier {
  /** Ngưỡng IP đủ điều kiện tối thiểu của TVVm vào làm trong tháng (VNĐ) */
  minIP: number;
  /** Mức thưởng cho quản lý trên mỗi TVVm đạt ngưỡng (VNĐ) */
  bonus: number;
}

export interface ForceDevPerTvvConfig {
  /** Các bậc thưởng PTLL cho TVVm vào làm trong tháng (xét từ cao xuống thấp) */
  newHireTiers: ForceDevPerTvvTier[];
  /** Ngưỡng IP đủ điều kiện của TVV bất kỳ trong nhóm (vd: 24.000.000 đ) */
  anyTvvMinIP?: number;
  /** Mức thưởng cho quản lý trên mỗi TVV bất kỳ đạt ngưỡng (vd: 500.000 đ) */
  anyTvvBonus?: number;
  /** Bảng bậc Giải Quản lý đỉnh cao theo tổng IP nhóm đủ điều kiện */
  peakIpTiers: MemoTier[];
}

export interface DivisionForceTier {
  /** Số lượng TVTC/TTN đạt chuẩn tối thiểu toàn Ban */
  minCount: number;
  /** Mức thưởng Giải Phát triển lực lượng (VNĐ) */
  bonus: number;
}

export interface DivisionDualConfig {
  /** Ngưỡng IP đủ điều kiện tối thiểu của từng TVTC/TTN (vd: 12.000.000 đ) */
  tvvMinIP: number;
  /** Chỉ đếm TVTC/TTN vào làm trong tháng xét thưởng */
  onlyNewHiredInMonth: boolean;
  /** Bao gồm doanh số cá nhân của TTN (PUM) trong tháng */
  includePumPersonal: boolean;
  /** Bảng bậc Giải Phát triển lực lượng theo số lượng TVTC/TTN đạt chuẩn */
  forceTiers: DivisionForceTier[];
  /** Bảng bậc Giải Quản lý đỉnh cao theo tổng IP Ban đủ điều kiện */
  peakIpTiers: MemoTier[];
}

export interface RecruitmentDriveConfig {
  /** Ngưỡng IP đạt chuẩn của TVVm (vd: 15.000.000 đ) */
  minIP: number;
  /** Yêu cầu hoàn thành đào tạo nền tảng AS1.i.1 */
  requireAS1: boolean;
  /** Thưởng cấp mã dành cho TVVm (VNĐ) */
  codeBonusTvv: number;
  /** Thưởng cấp mã dành cho Người tuyển dụng (VNĐ) */
  codeBonusRecruiter: number;
  /** Thưởng thêm cho TVVm khi đạt minIP ngay tháng cấp mã (VNĐ) */
  sameMonthBonusTvv: number;
  /** Thưởng thêm cho NTD khi TVVm đạt minIP ngay tháng cấp mã (VNĐ) */
  sameMonthBonusRecruiter: number;
  /** Thưởng thêm cho TVVm khi đạt minIP lũy kế 2 tháng đầu (VNĐ) */
  cumulativeBonusTvv: number;
  /** Thưởng thêm cho NTD khi TVVm đạt minIP lũy kế 2 tháng đầu (VNĐ) */
  cumulativeBonusRecruiter: number;
}

export interface MemoProgram {
  id: string;
  name: string;
  docNumber: string;
  startDate: string;
  endDate: string;
  enabled: boolean;
  description: string;
  targets: MemoTargetRole[];
  /** Kỳ áp dụng tham chiếu (vd '2026-10', '2026-11', '2026-Q4', '2026-10..11') */
  applicablePeriod?: string;
  /** Hạn ngày phát hành HĐ (YYYY-MM-DD, vd '2026-11-20', '2026-12-04', '2026-12-05') */
  maxIssueDate?: string;
  /** Làm tròn tiền thưởng đến đơn vị ngàn đồng: Math.round(v / 1000) * 1000 */
  roundToThousand?: boolean;
  /** Loại trừ hợp đồng bán hàng cá nhân của cấp quản lý (TN/TB) */
  excludePersonalContracts?: boolean;
  /** Áp dụng cho cả Trưởng ban (BM) trong vai trò quản lý nhóm trực tiếp (như CV 3176 / CV 2857) */
  appliesToBmDirectGroup?: boolean;
  /** Nếu có builtInKey, engine nhận diện công văn chuẩn nạp sẵn đồng thời vẫn tôn trọng cấu hình khai báo */
  builtInKey?: BuiltInMemoKey;
  /** Quy tắc tùy chỉnh / nhân bản (chạy 100% offline) */
  conditionType: MemoConditionType;
  /** Lọc theo ngày nộp hợp đồng trong khoảng startDate..endDate */
  filterByContractDate?: boolean;
  /** IP tối thiểu của mỗi HĐ để được tính */
  minContractIP?: number;
  /** AFYP tối thiểu của mỗi HĐ để được tính */
  minContractAFYP?: number;
  /** Chỉ áp dụng TVVm cấp mã trong tháng đang xét */
  onlyNewHiredInEvalMonth?: boolean;
  /** Số HĐ đạt chuẩn tối thiểu trên mỗi TVV khi đếm TVV đạt chuẩn (vd: CV 2775 = 2 HĐ) */
  minContractsPerTvv?: number;
  /** IP tối thiểu của mỗi TVV khi đếm số TVV đạt chuẩn (cho UM/BM; 0 = không giới hạn tổng IP) */
  tvvMinIPForCount?: number;
  /** Trần tối đa toàn chương trình (VNĐ) */
  maxCap?: number;
  tiers: MemoTier[];
  /** Cấu hình khai báo Giải HĐ Di sản + Thưởng Đặc biệt (TVV — CV 3177 / CV 2856 / T12+) */
  heritageConfig?: HeritageMemoConfig;
  /** Cấu hình khai báo Giải PTLL từng TVV + QL Đỉnh cao (TN & TB nhóm trực tiếp — CV 3176 / CV 2857 / T12+) */
  forceDevPerTvvConfig?: ForceDevPerTvvConfig;
  /** Cấu hình khai báo Giải PTLL số lượng TVVm toàn Ban + QL Đỉnh cao IP Ban (TB/BM — CV 3175 / CV 2858 / T12+) */
  divisionDualConfig?: DivisionDualConfig;
  /** Cấu hình khai báo Tuyển dụng & Thúc đẩy TVVm (CV 2784 / T12+) */
  recruitmentDriveConfig?: RecruitmentDriveConfig;
  /** Tên file nguồn nếu được tải lên */
  sourceFileName?: string;
  /** Đơn vị áp dụng (vd: "05 TTKD Cầu Kiệu 1, Cầu Kiệu 2, Vĩnh Hội 1, Tây Đô 1, Thăng Long 1") */
  apDungDonVi?: string;
  /** Ghi chú bổ sung của công văn */
  ghiChu?: string;
}

export interface FormulaNote {
  title: string;
  cvRef: string;
  formula: string;
  detail: string;
}

export interface MemoAwardLine {
  memoId: string;
  memoName: string;
  docNumber: string;
  cashAmount: number;
  gifts: string[];
  detail: string;
  /** Diễn giải công thức & phép tính chi tiết để hiển thị Tooltip (i) trên các Tab */
  formulaNote?: FormulaNote;
}

export interface TvvCalculationResult {
  tvv: AgentTVV;
  tenureMonth: number;
  isNewAgent: boolean;
  isNewHiredInEvalMonth: boolean;
  contractCount: number;
  totalIP: number;
  totalFYP: number;
  totalAFYP: number;
  totalPremium: number;
  fyc: number;
  isActive: boolean;
  isStandardActive: boolean;
  stageIndex: number;
  stageTotalIP: number;
  newAgentMonthlyBonus: number;
  newAgentStageBonus: number;
  newAgentTotalBonus: number;
  monthlyProductivityRate: number;
  monthlyProductivityBonus: number;
  quarterFypActual: number;
  quarterFypQualified: number;
  quarterProrationNote: string;
  quarterRate: number;
  quarterTltpAdj: number;
  quarterlyBonus: number;
  thirteenthMonthBonus: number;
  memoAwards: MemoAwardLine[];
  memoCashTotal: number;
  memoGifts: string[];
  grossMonthly: number;
  grossTotal: number;
  depositCap: number;
  depositRemainingBefore: number;
  depositDeductedThisPeriod: number;
  depositPaidAfterClose: number;
  isDepositCompleted: boolean;
  netIncome: number;
  formulas: Record<string, FormulaNote>;
}

export interface PumCalculationResult {
  pum: ManagerPUM;
  tenureMonth: number;
  roleMonth: number;
  teamTvvs: TvvCalculationResult[];
  recruitedNewAgentsCount: number;
  recruitedNewHdcCount: number;
  recruitedNewFYP: number;
  teamContractCount: number;
  teamTotalIP: number;
  teamTotalFYP: number;
  teamTotalFYC: number;
  teamStandardActiveCount: number;
  teamGrossTotal: number;
  teamDepositTotal: number;
  teamNetTotal: number;
  personalFYP: number;
  personalIP: number;
  personalFYC: number;
  personalIncome: number;
  companionRate: number;
  companionBonus: number;
  excellenceBonus: number;
  lateralTargetHDC: number;
  lateralTargetFYP: number;
  lateralBonusI: number;
  lateralFactorII: number;
  lateralBonusII: number;
  lateralCatchUpBonus: number;
  lateralTotalBonus: number;
  memoAwards: MemoAwardLine[];
  memoCashTotal: number;
  memoGifts: string[];
  grossTotal: number;
  pitTax: number;
  netIncome: number;
  umPromotionProgress: {
    tenureMonths: number;
    tenureMet: boolean;
    totalRecruitedTVVm: number;
    recruitedMet: boolean;
    threeMonthFypTVVm: number;
    fypMet: boolean;
    currentNewHDC: number;
    hdcMet: boolean;
    allMet: boolean;
  };
  formulas: Record<string, FormulaNote>;
}

export interface UmMemberRow {
  tvvResult: TvvCalculationResult;
  viaPumName?: string;
  fycRatio: 1 | 0.7;
  recognizedFYC: number;
}

export interface UmCalculationResult {
  um: ManagerUM;
  tenureMonth: number;
  roleMonth: number;
  pumResults: PumCalculationResult[];
  memberRows: UmMemberRow[];
  directRecruitedNewHdcCount: number;
  directRecruitedNewBonusSum: number;
  groupContractCount: number;
  groupTotalIP: number;
  groupTotalFYP: number;
  groupFyc100: number;
  groupFyc70Raw: number;
  groupFyc70Adjusted: number;
  groupFycRaw: number;
  groupFycAdjusted: number;
  groupActiveCount: number;
  groupStandardActiveCount: number;
  personalIncome: number;
  recruitmentTrainingRate: number;
  recruitmentTrainingBonus: number;
  ptkdRate: number;
  ptkdBonus: number;
  quarterGroupFYP: number;
  quarterGroupFYC: number;
  quarterStandardRate: number;
  quarterTltpAdj: number;
  quarterlyBonus: number;
  annualBonus: number;
  newUmHonorBonus: number;
  newUmManagerBonus: number;
  systemDevBonus: number;
  lateralTargetHDC: number;
  lateralTargetFYP: number;
  lateralBonusI: number;
  lateralFactorII: number;
  lateralBonusII: number;
  lateralCatchUpBonus: number;
  lateralTotalBonus: number;
  memoAwards: MemoAwardLine[];
  memoCashTotal: number;
  memoGifts: string[];
  grossTotal: number;
  pitTax: number;
  netIncome: number;
  formulas: Record<string, FormulaNote>;
}

export interface BmCalculationResult {
  bm: ManagerBM;
  tenureMonth: number;
  roleMonth: number;
  directGroupResult: UmCalculationResult;
  indirectUmResults: UmCalculationResult[];
  divisionTotalIP: number;
  divisionTotalFYP: number;
  divisionTotalFYC: number;
  divisionContractCount: number;
  divisionStandardActiveCount: number;
  qualifiedIndirectGroupsCount: number;
  directGroupRoleIncome: number;
  ptkdIndirectSum: number;
  ptkdBmRate: number;
  ptkdBmBonus: number;
  divisionQuarterFYP: number;
  quarterlyBmTltpAdj: number;
  quarterlyBmBonus: number;
  annualBmBonus: number;
  newBmMonthlyTarget: number;
  newBmMonthlyBonus: number;
  newBmBreakthroughBonus: number;
  systemDevBmBonus: number;
  lateralTargetHDC: number;
  lateralTargetFYP: number;
  lateralTargetUM: number;
  lateralBonusI: number;
  lateralFactorII: number;
  lateralBonusII: number;
  lateralBonusB: number;
  lateralBonusC: number;
  lateralCatchUpBonus: number;
  lateralPr15Multiplier: number;
  lateralFinalA: number;
  memoAwards: MemoAwardLine[];
  memoCashTotal: number;
  memoGifts: string[];
  grossTotal: number;
  pitTax: number;
  netIncome: number;
  formulas: Record<string, FormulaNote>;
}

export interface ThresholdAlert {
  id: string;
  memberId: string;
  memberName: string;
  role: RoleType;
  category: string;
  currentValue: number;
  targetValue: number;
  gap: number;
  unit: 'vnd' | 'count';
  potentialRewardText: string;
  message: string;
  severity: 'high' | 'medium';
}

export interface AppSettings {
  evalYear: number;
  evalMonth: number;
  includeQuarterly: boolean;
  includeAnnual: boolean;
  geminiApiKey: string;
  geminiModel: string;
  inputUnitMode: 'million' | 'vnd';
  lastClosedPeriod?: string;
}

// ============================================================================
// KIỂU DỮ LIỆU BÁO CÁO THỰC TẾ BVNT (BC02 DOANH THU & BK07 BẢNG LƯƠNG)
// ============================================================================

export interface Bc02Record {
  gycNumber: string;
  policyNumber: string;
  groupName: string;
  agentCode: string;
  agentName: string;
  policyHolder: string;
  insuredName: string;
  status: string;
  isEffective: boolean;
  submitDate: string;
  issueDate?: string;
  productName: string;
  paymentFrequency: string;
  sumAssured: number;
  ip: number;
  invoicePremium: number;
  afyp: number;
  evalYear: number;
  evalMonth: number;
  sourceFile?: string;
}

export interface Bk07Record {
  dedupKey: string;
  dataMonth: string;
  evalYear: number;
  evalMonth: number;
  agentCode: string;
  agentName: string;
  seqNo: string;
  category: string;
  description: string;
  itemCode: string;
  paymentMethod: string;
  paymentDate: string;
  refId: string;
  amount: number;
  sourceFile?: string;
}

export interface TvvMonthlyBc02Stats {
  effectiveCount: number;
  rejectedCount: number;
  ip: number;
  fyp: number;
  afyp: number;
}

export interface TvvMonthlyBk07Stats {
  hh01: number;
  policy: number;
  promo: number;
  tax: number;
  rec013: number;
  pay100: number;
}

export interface TvvHistorySummary {
  agentCode: string;
  agentName: string;
  totalDepositPaidBK07: number;
  isDepositCompleted: boolean;
  totalCommissionHH01: number;
  totalPolicyBonus: number;
  totalPromoBonus: number;
  totalTax: number;
  totalNetPaid: number;
  monthlyBc02: Record<string, TvvMonthlyBc02Stats>;
  monthlyBk07: Record<string, TvvMonthlyBk07Stats>;
}

export interface NewTvvFromImport {
  agentCode: string;
  agentName: string;
  groupName: string;
  effectiveCount: number;
  totalIP: number;
}

export interface BvntImportPreview {
  totalRowsRead: number;
  bc02TotalRows: number;
  bk07TotalRows: number;
  effectiveContractsCount: number;
  rejectedContractsCount: number;
  duplicateRowsSkipped: number;
  matchedTvvCount: number;
  newTvvsDetected: NewTvvFromImport[];
  totalRec013Amount: number;
  bc02Records: Bc02Record[];
  bk07Records: Bk07Record[];
  detectedPeriods: string[];
  errors: string[];
}

export interface SystemState {
  settings: AppSettings;
  tvvs: AgentTVV[];
  pums: ManagerPUM[];
  ums: ManagerUM[];
  bm: ManagerBM;
  memos: MemoProgram[];
  /** Lịch sử bản ghi báo cáo Doanh thu ước tính BC02 đã đồng bộ */
  bc02Records?: Bc02Record[];
  /** Lịch sử bản ghi Bảng lương đại lý BK07 đã đồng bộ */
  bk07Records?: Bk07Record[];
}

export interface SystemEvaluation {
  tvvMap: Record<string, TvvCalculationResult>;
  pumMap: Record<string, PumCalculationResult>;
  umMap: Record<string, UmCalculationResult>;
  bmResult: BmCalculationResult;
  alerts: ThresholdAlert[];
}

/**
 * Thẻ nhắc nhở mốc thưởng & Memo tiếp theo cho từng cá nhân (TVV / PUM / UM / BM) và toàn Ban.
 */
export interface MilestoneReminder {
  id: string;
  role: RoleType;
  memberId: string;
  memberName: string;
  title: string;
  current: number;
  target: number;
  gap: number;
  unit: 'vnd' | 'count';
  gapText: string;
  rewardText: string;
  rewardEstimate: number;
  source: 'policy' | 'memo';
  severity: 'high' | 'medium';
}

/**
 * Dòng sổ cái hợp đồng / khách hàng chuẩn hóa theo tháng (gồm HĐ kỳ hiện tại, lịch sử các tháng trước và BC02).
 */
export interface LedgerRow {
  key: string;
  period: string;
  tvvId?: string;
  agentCode: string;
  agentName: string;
  groupName: string;
  contractId?: string;
  gycNumber: string;
  policyNumber: string;
  policyHolder: string;
  insuredName: string;
  submitDate: string;
  issueDate: string;
  mainPremium: number;
  riderPremium: number;
  mainRate: number;
  riderRate: number;
  ip: number;
  afyp: number;
  fyc: number;
  avgRate: number;
  status: 'issued' | 'planned' | 'cancelled';
  source: 'current' | 'history' | 'bc02';
  editable: boolean;
}
