import * as XLSX from 'xlsx';
import {
  AgentTVV,
  ManagerPUM,
  ManagerUM,
  RoleType,
  SystemState,
} from '../types/bvnt';
import {
  parseCsvText,
  parseReportDate,
  syncStateWithImportedHistoryForPeriod,
} from './bvntReportParser';
import { generateId, parseISODateParts } from './format';
import { MAX_TVV_DEPOSIT } from './policyEngine';

/**
 * Bộ đọc & đồng bộ file Excel/CSV "Danh sách Thành viên" (chuẩn APM01 & mẫu 11 cột A..K)
 * cùng danh sách chuẩn 36 thành viên của Ban Nguyễn Văn Bình (cập nhật 21/12/2026).
 */

export interface TvvRosterRow {
  divisionManagerRaw: string; // Ban / Trưởng Ban
  groupManagerRaw: string; // Nhóm / Trưởng Nhóm
  agentCode: string; // Mã TVV
  agentName: string; // Tên TVV
  startDate: string; // Ngày bắt đầu làm việc (YYYY-MM-DD)
  role: RoleType; // Chức vụ: BM | UM | PUM | TVV
  roleRaw: string;
  roleEffectiveDate: string; // Ngày hiệu lực chức vụ (YYYY-MM-DD)
  recruiterCode: string; // Mã TVV tuyển dụng
  recruiterName: string; // Tên TVV tuyển dụng
  recruiterRoleRaw: string; // Chức vụ TVV tuyển dụng
  adoRaw: string; // ADO
  adoCode?: string;
  adoName?: string;
  statusRaw?: string; // Trạng thái TVV / Tình trạng
  isActive?: boolean; // true = đang hoạt động; false = ngừng hoạt động
}

export interface ParsedRosterFile {
  fileName: string;
  sheetName: string;
  format: 'apm01' | 'standard' | 'csv';
  allRows: TvvRosterRow[];
  divisions: string[];
  defaultDivision: string;
}

export interface RosterDiffItem {
  agentCode: string;
  agentName: string;
  oldRole?: RoleType;
  newRole: RoleType;
  oldGroup?: string;
  newGroup?: string;
  statusRaw?: string;
  detail: string;
}

export interface RosterDiffPreview {
  division: string;
  totalInFile: number;
  activeInFile: number;
  added: RosterDiffItem[];
  changed: RosterDiffItem[];
  inactiveOrLeft: RosterDiffItem[];
  unchangedCount: number;
  rowsToApply: TvvRosterRow[];
}

export interface TvvRosterSyncResult {
  state: SystemState;
  addedCount: number;
  updatedCount: number;
  totalProcessed: number;
  message: string;
}

export const ALL_DIVISIONS_KEY = '__ALL__';

function normCode(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\uFEFF/g, '')
    .trim()
    .toUpperCase();
}

function foldVi(raw: string): string {
  return String(raw || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseAdoCell(raw: string): { adoCode?: string; adoName?: string } {
  const clean = String(raw || '').trim();
  if (!clean) return {};
  const m = /^(.+?)\s*\(\s*([A-Za-z0-9_-]+)\s*\)$/.exec(clean);
  if (m) {
    return { adoName: m[1].trim(), adoCode: m[2].trim().toUpperCase() };
  }
  const m2 = /^([A-Za-z0-9_-]+)\s*[-–:]\s*(.+)$/.exec(clean);
  if (m2) {
    return { adoCode: m2[1].trim().toUpperCase(), adoName: m2[2].trim() };
  }
  return { adoName: clean };
}

function parseRoleFromCell(raw: unknown): RoleType {
  const f = foldVi(String(raw ?? ''));
  if (!f) return 'TVV';
  if (f === 'bm' || f.includes('truong ban') || f === 'tb') return 'BM';
  if (f === 'pum' || f.includes('tien truong nhom') || f === 'ttn') return 'PUM';
  if (f === 'um' || f.includes('truong nhom') || f === 'tn') return 'UM';
  return 'TVV';
}

function parseActiveStatus(raw: unknown): { statusRaw: string; isActive: boolean } {
  const statusRaw = String(raw ?? '').trim();
  if (!statusRaw) return { statusRaw: '', isActive: true };
  const f = foldVi(statusRaw);
  const inactiveKeywords = [
    'ngung',
    'cham dut',
    'nghi viec',
    'da nghi',
    'huy ma',
    'terminated',
    'inactive',
    'resigned',
    'tam ngung',
    'khoa ma',
  ];
  const isInactive = inactiveKeywords.some((kw) => f.includes(kw));
  return { statusRaw, isActive: !isInactive };
}

function normalizeRosterDate(raw: unknown, fallback = '2026-09-01'): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const d = String(raw.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const parsed = parseReportDate(raw);
  if (parsed && parseISODateParts(parsed)) return parsed;
  return fallback;
}

const ADO_DEFAULT = 'Nguyễn Thị Thu Hiền (L2609038590)';

/**
 * Danh sách chuẩn xác 36 thành viên của Ban Nguyễn Văn Bình (cập nhật 21/12/2026):
 * 1 BM + 3 UM (Lê Thu Trà, Nguyễn Thị Ngọc, Nguyễn Trung Đức) + 2 PUM (Lê Thu Quỳnh, Phạm Thị Thu Thủy) + 30 TVV.
 */
export const CANONICAL_BAN_BINH_36_ROSTER: TvvRosterRow[] = [
  // TRƯỞNG BAN (BM)
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: '',
    agentCode: 'D263732219',
    agentName: 'Nguyễn Văn Bình',
    startDate: '2026-07-19',
    role: 'BM',
    roleRaw: 'Trưởng ban',
    roleEffectiveDate: '2026-08-01',
    recruiterCode: '',
    recruiterName: '',
    recruiterRoleRaw: '',
    adoRaw: ADO_DEFAULT,
    adoName: 'Nguyễn Thị Thu Hiền',
    adoCode: 'L2609038590',
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },

  // TVV TRỰC TIẾP BM BÌNH (NHÓM TRỐNG)
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: '',
    agentCode: 'D269951818',
    agentName: 'Nguyễn Phương Anh',
    startDate: '2026-11-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-18',
    recruiterCode: 'D263732219',
    recruiterName: 'Nguyễn Văn Bình',
    recruiterRoleRaw: 'Trưởng ban',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },

  // NHÓM 1 — UM LÊ THU TRÀ (1 UM, 2 PUM, 10 TVV)
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D263732298',
    agentName: 'Lê Thu Trà',
    startDate: '2026-08-04',
    role: 'UM',
    roleRaw: 'Trưởng nhóm',
    roleEffectiveDate: '2026-09-01',
    recruiterCode: 'D263732219',
    recruiterName: 'Nguyễn Văn Bình',
    recruiterRoleRaw: 'Trưởng ban',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D267680004',
    agentName: 'Lê Thu Quỳnh',
    startDate: '2026-09-16',
    role: 'PUM',
    roleRaw: 'Tiền trưởng nhóm',
    roleEffectiveDate: '2026-09-16',
    recruiterCode: 'D263732298',
    recruiterName: 'Lê Thu Trà',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D267659201',
    agentName: 'Lê Minh Đức',
    startDate: '2026-09-16',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-16',
    recruiterCode: 'D267680004',
    recruiterName: 'Lê Thu Quỳnh',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D267664029',
    agentName: 'Đinh Xuân Tùng',
    startDate: '2026-09-16',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-16',
    recruiterCode: 'D267680004',
    recruiterName: 'Lê Thu Quỳnh',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D267679631',
    agentName: 'Phạm Thị Tuyết Mai',
    startDate: '2026-09-16',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-16',
    recruiterCode: 'D267680004',
    recruiterName: 'Lê Thu Quỳnh',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D267705269',
    agentName: 'Lê Yến Ngọc',
    startDate: '2026-09-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-18',
    recruiterCode: 'D267680004',
    recruiterName: 'Lê Thu Quỳnh',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D269956946',
    agentName: 'Nguyễn Quang An',
    startDate: '2026-11-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-18',
    recruiterCode: 'D267680004',
    recruiterName: 'Lê Thu Quỳnh',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D269956922',
    agentName: 'Lý Mạnh Quân',
    startDate: '2026-11-19',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-19',
    recruiterCode: 'D267680004',
    recruiterName: 'Lê Thu Quỳnh',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D261111333',
    agentName: 'Đinh Thị Thanh Ngân',
    startDate: '2026-12-14',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-12-14',
    recruiterCode: 'D267680004',
    recruiterName: 'Lê Thu Quỳnh',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D269979582',
    agentName: 'Phạm Thị Thu Thủy',
    startDate: '2026-11-25',
    role: 'PUM',
    roleRaw: 'Tiền trưởng nhóm',
    roleEffectiveDate: '2026-11-25',
    recruiterCode: 'D263732298',
    recruiterName: 'Lê Thu Trà',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D269981399',
    agentName: 'Hồ Thanh Hoa',
    startDate: '2026-11-25',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-25',
    recruiterCode: 'D269979582',
    recruiterName: 'Phạm Thị Thu Thủy',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D269981438',
    agentName: 'Trần Quang Trung',
    startDate: '2026-11-25',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-25',
    recruiterCode: 'D269979582',
    recruiterName: 'Phạm Thị Thu Thủy',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Lê Thu Trà',
    agentCode: 'D269989305',
    agentName: 'Lê Thị Hồng Nhung',
    startDate: '2026-12-09',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-12-09',
    recruiterCode: 'D269979582',
    recruiterName: 'Phạm Thị Thu Thủy',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },

  // NHÓM 2 — UM NGUYỄN THỊ NGỌC (THĂNG CHỨC TRƯỞNG NHÓM HIỆU LỰC 01/12/2026) & 18 TVV TRỰC TIẾP
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267662850',
    agentName: 'Nguyễn Thị Ngọc',
    startDate: '2026-09-16',
    role: 'UM',
    roleRaw: 'Trưởng nhóm',
    roleEffectiveDate: '2026-12-01',
    recruiterCode: 'D263732263',
    recruiterName: 'Nguyễn Trung Đức',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267685489',
    agentName: 'Doãn Trung Quyết',
    startDate: '2026-09-16',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-16',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267681621',
    agentName: 'Nguyễn Viết Minh',
    startDate: '2026-09-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-18',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267681779',
    agentName: 'Phạm Thị Ót',
    startDate: '2026-09-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-18',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267716919',
    agentName: 'Phùng Quỳnh Chi',
    startDate: '2026-09-21',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-21',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267717582',
    agentName: 'Nguyễn Huy Chiến',
    startDate: '2026-09-22',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-22',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267717762',
    agentName: 'Nguyễn Trang Vi Hương',
    startDate: '2026-09-22',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-22',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267717949',
    agentName: 'Trịnh Khánh Huyền',
    startDate: '2026-09-22',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-22',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267664207',
    agentName: 'Lê Thị Hoà',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267716787',
    agentName: 'Vương Trà My',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267716926',
    agentName: 'Nguyễn Văn Cường',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267717060',
    agentName: 'Đinh Thị Ngọc Dung',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D267717341',
    agentName: 'Phạm Ngọc Ánh',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D269904152',
    agentName: 'Cao Thị Lan',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D269904220',
    agentName: 'Thái Quốc Anh',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D269904668',
    agentName: 'Nguyễn Thị Hạnh',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D269904856',
    agentName: 'Nguyễn Tiến Dũng',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D269904887',
    agentName: 'Vũ Quang Chính',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Thị Ngọc',
    agentCode: 'D269922226',
    agentName: 'Trần Thị Mai',
    startDate: '2026-11-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },

  // NHÓM 3 — UM NGUYỄN TRUNG ĐỨC (1 UM, 1 TVV TRỰC TIẾP)
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D263732263',
    agentName: 'Nguyễn Trung Đức',
    startDate: '2026-08-04',
    role: 'UM',
    roleRaw: 'Trưởng nhóm',
    roleEffectiveDate: '2026-09-01',
    recruiterCode: 'D263732219',
    recruiterName: 'Nguyễn Văn Bình',
    recruiterRoleRaw: 'Trưởng ban',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D269950916',
    agentName: 'Nguyễn Thị Ngọc Bích',
    startDate: '2026-11-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-18',
    recruiterCode: 'D263732263',
    recruiterName: 'Nguyễn Trung Đức',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: ADO_DEFAULT,
    statusRaw: 'Đang hoạt động',
    isActive: true,
  },
];

// Alias tương thích ngược
export const CANONICAL_BAN_BINH_33_ROSTER = CANONICAL_BAN_BINH_36_ROSTER;

interface RosterColumnMap {
  division: number;
  group: number;
  agentCode: number;
  agentName: number;
  startDate: number;
  status: number;
  role: number;
  roleEffectiveDate: number;
  recruiterCode: number;
  recruiterName: number;
  recruiterRole: number;
  ado: number;
}

function isHeaderRepeatRow(row: unknown[]): boolean {
  const joined = row.map((c) => foldVi(String(c ?? ''))).join(' | ');
  return (
    joined.includes('ma tvv') ||
    joined.includes('ten tvv') ||
    joined.includes('ngay bat dau lam viec') ||
    joined.includes('chuc vu tvv')
  );
}

function detectRosterColumns(aoa: unknown[][]): {
  cols: RosterColumnMap;
  startDataIdx: number;
  isDoubleHeader: boolean;
} {
  let headerRowIdx = -1;
  let codeColFound = 2;

  for (let i = 0; i < Math.min(12, aoa.length); i++) {
    const row = aoa[i] || [];
    for (let c = 0; c < row.length; c++) {
      const f = foldVi(String(row[c] ?? ''));
      if (f === 'ma tvv' || f === 'ma dai ly' || (f.includes('ma tvv') && !f.includes('tuyen dung'))) {
        headerRowIdx = i;
        codeColFound = c;
        break;
      }
    }
    if (headerRowIdx >= 0) break;
  }

  if (headerRowIdx < 0) {
    return {
      cols: {
        division: 0,
        group: 1,
        agentCode: 2,
        agentName: 3,
        startDate: 4,
        status: -1,
        role: 5,
        roleEffectiveDate: 6,
        recruiterCode: 7,
        recruiterName: 8,
        recruiterRole: 9,
        ado: 10,
      },
      startDataIdx: 1,
      isDoubleHeader: false,
    };
  }

  const nextRow = aoa[headerRowIdx + 1] || [];
  const nextRowFirstCode = normCode(nextRow[codeColFound]);
  const nextRowLooksLikeData = /^[A-Z]\d{4,}$/i.test(nextRowFirstCode);
  const isDoubleHeader =
    headerRowIdx + 1 < aoa.length && !nextRowLooksLikeData && isHeaderRepeatRow(nextRow);

  const startDataIdx = isDoubleHeader ? headerRowIdx + 2 : headerRowIdx + 1;
  const maxCols = Math.max(
    (aoa[headerRowIdx] || []).length,
    isDoubleHeader ? nextRow.length : 0
  );

  const cols: RosterColumnMap = {
    division: -1,
    group: -1,
    agentCode: -1,
    agentName: -1,
    startDate: -1,
    status: -1,
    role: -1,
    roleEffectiveDate: -1,
    recruiterCode: -1,
    recruiterName: -1,
    recruiterRole: -1,
    ado: -1,
  };

  for (let c = 0; c < maxCols; c++) {
    const h1 = foldVi(String((aoa[headerRowIdx] || [])[c] ?? ''));
    const h2 = isDoubleHeader ? foldVi(String(nextRow[c] ?? '')) : '';
    const h = `${h1} ${h2}`.trim();
    if (!h) continue;

    if (cols.division < 0 && (h.includes('truong ban') || h === 'ban' || h.startsWith('ban '))) {
      cols.division = c;
    } else if (
      cols.group < 0 &&
      (h.includes('truong nhom') || h === 'nhom' || h.startsWith('nhom '))
    ) {
      cols.group = c;
    } else if (
      cols.recruiterCode < 0 &&
      (h.includes('ma tvv tuyen dung') ||
        h.includes('ma ntd') ||
        (h.includes('ma') && h.includes('tuyen dung')))
    ) {
      cols.recruiterCode = c;
    } else if (
      cols.recruiterName < 0 &&
      (h.includes('ten tvv tuyen dung') ||
        h.includes('ten ntd') ||
        (h.includes('ten') && h.includes('tuyen dung')))
    ) {
      cols.recruiterName = c;
    } else if (
      cols.recruiterRole < 0 &&
      h.includes('chuc vu') &&
      h.includes('tuyen dung')
    ) {
      cols.recruiterRole = c;
    } else if (
      cols.agentCode < 0 &&
      (h.includes('ma tvv') || h.includes('ma dai ly')) &&
      !h.includes('tuyen dung')
    ) {
      cols.agentCode = c;
    } else if (
      cols.agentName < 0 &&
      (h.includes('ten tvv') || h.includes('ten dai ly') || h.includes('ho ten')) &&
      !h.includes('tuyen dung')
    ) {
      cols.agentName = c;
    } else if (
      cols.startDate < 0 &&
      (h.includes('ngay bat dau') || h.includes('ngay bdlv') || h.includes('ngay cap ma'))
    ) {
      cols.startDate = c;
    } else if (cols.status < 0 && (h.includes('trang thai') || h.includes('tinh trang'))) {
      cols.status = c;
    } else if (cols.roleEffectiveDate < 0 && h.includes('ngay hieu luc')) {
      cols.roleEffectiveDate = c;
    } else if (
      cols.role < 0 &&
      h.includes('chuc vu') &&
      !h.includes('tuyen dung') &&
      !h.includes('hieu luc')
    ) {
      cols.role = c;
    } else if (cols.ado < 0 && h.includes('ado')) {
      cols.ado = c;
    }
  }

  // Fallback tương thích mẫu 11 cột có tiêu đề cột F (sau startDate) bị trống
  if (cols.role < 0 && cols.startDate >= 0 && cols.status !== cols.startDate + 1) {
    cols.role = cols.startDate + 1;
  }

  return { cols, startDataIdx, isDoubleHeader };
}

/**
 * Đọc ArrayBuffer của file Danh sách Thành viên (.xlsx, .xls, .csv) chuẩn APM01 hoặc mẫu 11 cột.
 */
export function parseTvvRosterFileBuffer(
  buffer: ArrayBuffer,
  fileName = 'Danh_sach_TVV.xlsx'
): ParsedRosterFile {
  const isCsv = fileName.toLowerCase().endsWith('.csv');
  let aoa: unknown[][];
  let sheetName = 'CSV';

  if (isCsv) {
    const text = new TextDecoder('utf-8').decode(new Uint8Array(buffer));
    aoa = parseCsvText(text);
  } else {
    const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
    const apmSheet = wb.SheetNames.find((n) => foldVi(n).includes('apm01'));
    sheetName = apmSheet || wb.SheetNames[0] || '';
    if (!sheetName) {
      throw new Error('Tệp Excel không có trang tính (Sheet) nào.');
    }
    const sheet = wb.Sheets[sheetName];
    aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });
  }

  const { cols, startDataIdx, isDoubleHeader } = detectRosterColumns(aoa);
  const rowByCode = new Map<string, TvvRosterRow>();

  for (let i = startDataIdx; i < aoa.length; i++) {
    const r = aoa[i] || [];
    if (isHeaderRepeatRow(r)) continue;

    const getAt = (idx: number) => (idx >= 0 ? r[idx] : '');
    const agentCode = normCode(getAt(cols.agentCode));
    const agentName = String(getAt(cols.agentName) ?? '').trim();

    if (!agentCode || !agentName || !/^[A-Z]\d{4,}$/i.test(agentCode)) {
      continue;
    }

    const startDate = normalizeRosterDate(getAt(cols.startDate), '2026-09-01');
    const roleRaw = String(getAt(cols.role) ?? '').trim();
    const role = parseRoleFromCell(roleRaw);
    const roleEffectiveDate = normalizeRosterDate(getAt(cols.roleEffectiveDate), startDate);
    const recruiterCode = normCode(getAt(cols.recruiterCode));
    const recruiterName = String(getAt(cols.recruiterName) ?? '').trim();
    const recruiterRoleRaw = String(getAt(cols.recruiterRole) ?? '').trim();
    const adoRaw = String(getAt(cols.ado) ?? '').trim();
    const { adoCode, adoName } = parseAdoCell(adoRaw);
    const { statusRaw, isActive } = parseActiveStatus(getAt(cols.status));

    const parsedRow: TvvRosterRow = {
      divisionManagerRaw: String(getAt(cols.division) ?? '').trim(),
      groupManagerRaw: String(getAt(cols.group) ?? '').trim(),
      agentCode,
      agentName,
      startDate,
      role,
      roleRaw,
      roleEffectiveDate,
      recruiterCode,
      recruiterName,
      recruiterRoleRaw,
      adoRaw,
      adoCode,
      adoName,
      statusRaw,
      isActive,
    };

    const existing = rowByCode.get(agentCode);
    if (!existing || (!existing.isActive && parsedRow.isActive)) {
      rowByCode.set(agentCode, parsedRow);
    }
  }

  const allRows = Array.from(rowByCode.values());
  if (allRows.length === 0) {
    throw new Error(
      'Không tìm thấy dòng nhân sự hợp lệ nào trong tệp (kiểm tra cột Mã TVV và Tên TVV).'
    );
  }

  // Phát hiện danh sách Ban trong tệp
  const divMap = new Map<string, string>();
  for (const row of allRows) {
    const rawDiv = row.divisionManagerRaw || (row.role === 'BM' ? row.agentName : '');
    const clean = rawDiv.trim();
    if (!clean) continue;
    const key = foldVi(clean);
    if (!divMap.has(key)) divMap.set(key, clean);
  }

  const divisions = Array.from(divMap.values());
  const binhDiv = divisions.find((d) => foldVi(d).includes('nguyen van binh'));
  const defaultDivision =
    binhDiv || (divisions.length > 0 ? divisions[0] : ALL_DIVISIONS_KEY);

  return {
    fileName,
    sheetName,
    format: isCsv ? 'csv' : isDoubleHeader ? 'apm01' : 'standard',
    allRows,
    divisions,
    defaultDivision,
  };
}

/**
 * Tương thích ngược: trả về toàn bộ danh sách dòng đã đọc từ ArrayBuffer Excel.
 */
export function parseTvvRosterArrayBuffer(buffer: ArrayBuffer): TvvRosterRow[] {
  return parseTvvRosterFileBuffer(buffer).allRows;
}

export async function parseTvvRosterFile(file: File): Promise<ParsedRosterFile> {
  const buf = await file.arrayBuffer();
  return parseTvvRosterFileBuffer(buf, file.name);
}

export async function parseTvvRosterExcelFile(file: File): Promise<TvvRosterRow[]> {
  const parsed = await parseTvvRosterFile(file);
  return filterRosterRowsByDivision(parsed.allRows, parsed.defaultDivision);
}

/**
 * Lọc danh sách dòng theo Ban đã chọn.
 */
export function filterRosterRowsByDivision(
  allRows: TvvRosterRow[],
  division: string
): TvvRosterRow[] {
  if (!division || division === ALL_DIVISIONS_KEY) {
    return allRows;
  }
  const target = foldVi(division);
  return allRows.filter((r) => {
    const rowDiv = foldVi(r.divisionManagerRaw);
    if (rowDiv) return rowDiv === target;
    return r.role === 'BM' && foldVi(r.agentName) === target;
  });
}

/**
 * Tính bảng Xem trước thay đổi (Diff Preview) giữa file mới và danh sách đang có trong hệ thống.
 */
export function buildRosterDiffPreview(
  currentState: SystemState,
  parsed: ParsedRosterFile,
  selectedDivision: string
): RosterDiffPreview {
  const divisionRows = filterRosterRowsByDivision(parsed.allRows, selectedDivision);
  const activeRows = divisionRows.filter((r) => r.isActive !== false);
  const inactiveRows = divisionRows.filter((r) => r.isActive === false);

  interface ExistingInfo {
    agentCode: string;
    agentName: string;
    role: RoleType;
    startDate: string;
    roleEffectiveDate: string;
    recruiterCode: string;
    groupLabel: string;
  }

  const existingByCode = new Map<string, ExistingInfo>();
  existingByCode.set(normCode(currentState.bm.agentCode), {
    agentCode: normCode(currentState.bm.agentCode),
    agentName: currentState.bm.name,
    role: 'BM',
    startDate: currentState.bm.startDate,
    roleEffectiveDate: currentState.bm.roleEffectiveDate,
    recruiterCode: '',
    groupLabel: 'Trưởng ban',
  });
  for (const u of currentState.ums) {
    existingByCode.set(normCode(u.agentCode), {
      agentCode: normCode(u.agentCode),
      agentName: u.name,
      role: 'UM',
      startDate: u.startDate,
      roleEffectiveDate: u.roleEffectiveDate,
      recruiterCode: normCode(u.recruiterCode),
      groupLabel: u.name,
    });
  }
  for (const p of currentState.pums) {
    const parentUm = currentState.ums.find((u) => u.pumIds.includes(p.id));
    existingByCode.set(normCode(p.agentCode), {
      agentCode: normCode(p.agentCode),
      agentName: p.name,
      role: 'PUM',
      startDate: p.startDate,
      roleEffectiveDate: p.roleEffectiveDate,
      recruiterCode: normCode(p.recruiterCode),
      groupLabel: parentUm?.name || 'Nhóm TT BM',
    });
  }
  for (const t of currentState.tvvs) {
    const parentPum = currentState.pums.find((p) => p.tvvIds.includes(t.id));
    const parentUm =
      currentState.ums.find((u) => u.directTvvIds.includes(t.id)) ||
      (parentPum ? currentState.ums.find((u) => u.pumIds.includes(parentPum.id)) : undefined);
    existingByCode.set(normCode(t.agentCode), {
      agentCode: normCode(t.agentCode),
      agentName: t.name,
      role: 'TVV',
      startDate: t.startDate,
      roleEffectiveDate: t.startDate,
      recruiterCode: normCode(t.recruiterCode),
      groupLabel: parentUm?.name || parentPum?.name || 'Nhóm TT BM',
    });
  }

  const added: RosterDiffItem[] = [];
  const changed: RosterDiffItem[] = [];
  const inactiveOrLeft: RosterDiffItem[] = [];
  let unchangedCount = 0;

  const activeCodeSet = new Set<string>();

  for (const row of activeRows) {
    activeCodeSet.add(row.agentCode);
    const prev = existingByCode.get(row.agentCode);
    if (!prev) {
      added.push({
        agentCode: row.agentCode,
        agentName: row.agentName,
        newRole: row.role,
        newGroup: row.groupManagerRaw || row.recruiterName || 'Trực thuộc BM',
        statusRaw: row.statusRaw,
        detail: `Thêm mới (${row.roleRaw || row.role}) • BĐLV ${row.startDate}`,
      });
      continue;
    }

    const diffs: string[] = [];
    if (prev.role !== row.role) {
      diffs.push(`Chức vụ: ${prev.role} → ${row.role}`);
    }
    if (
      row.recruiterCode &&
      prev.recruiterCode &&
      row.recruiterCode !== prev.recruiterCode
    ) {
      diffs.push(`Đổi NTD: ${prev.recruiterCode} → ${row.recruiterCode}`);
    }
    if (prev.roleEffectiveDate !== row.roleEffectiveDate && row.role !== 'TVV') {
      diffs.push(`HLCV: ${prev.roleEffectiveDate} → ${row.roleEffectiveDate}`);
    }

    if (diffs.length > 0) {
      changed.push({
        agentCode: row.agentCode,
        agentName: row.agentName,
        oldRole: prev.role,
        newRole: row.role,
        oldGroup: prev.groupLabel,
        newGroup: row.groupManagerRaw || row.recruiterName || prev.groupLabel,
        statusRaw: row.statusRaw,
        detail: diffs.join(' • '),
      });
    } else {
      unchangedCount += 1;
    }
  }

  for (const row of inactiveRows) {
    inactiveOrLeft.push({
      agentCode: row.agentCode,
      agentName: row.agentName,
      oldRole: existingByCode.get(row.agentCode)?.role,
      newRole: row.role,
      statusRaw: row.statusRaw || 'Ngừng hoạt động',
      detail: `Trạng thái trong file: ${row.statusRaw || 'Ngừng hoạt động'}`,
    });
  }

  for (const [code, info] of existingByCode.entries()) {
    if (activeCodeSet.has(code)) continue;
    if (inactiveRows.some((r) => r.agentCode === code)) continue;
    inactiveOrLeft.push({
      agentCode: code,
      agentName: info.agentName,
      oldRole: info.role,
      newRole: info.role,
      oldGroup: info.groupLabel,
      detail: 'Không có trong danh sách đang hoạt động của Ban trên tệp mới',
    });
  }

  return {
    division: selectedDivision,
    totalInFile: divisionRows.length,
    activeInFile: activeRows.length,
    added,
    changed,
    inactiveOrLeft,
    unchangedCount,
    rowsToApply: activeRows,
  };
}

/**
 * Đồng bộ an toàn danh sách nhân sự (từ Excel/CSV hoặc danh sách chuẩn 36 thành viên) vào `SystemState`:
 * - Khớp theo Mã TVV (`agentCode`):
 *   + Nếu đã có: cập nhật Tên, Chức vụ, Ngày BĐLV, Ngày hiệu lực chức vụ, NTD trực tiếp, ADO;
 *     GIỮ NGUYÊN toàn bộ hợp đồng (`contracts`, `contractHistory`), lịch sử ký quỹ, BC02, BK07, Memo.
 *   + Nếu chưa có: thêm mới đúng cấp bậc & nối đúng nhánh PUM / UM / BM trên sơ đồ.
 */
export function applyTvvRosterToState(
  state: SystemState,
  rows: TvvRosterRow[]
): TvvRosterSyncResult {
  const cloned: SystemState = JSON.parse(JSON.stringify(state));
  const activeRows = rows.filter((r) => r.isActive !== false);

  // Lưu trữ hợp đồng / lịch sử cũ theo agentCode để bảo toàn 100% dù nhân sự thay đổi cấp bậc
  const oldTvvByCode = new Map<string, AgentTVV>();
  for (const t of cloned.tvvs) oldTvvByCode.set(normCode(t.agentCode), t);

  const oldPumByCode = new Map<string, ManagerPUM>();
  for (const p of cloned.pums) oldPumByCode.set(normCode(p.agentCode), p);

  const oldUmByCode = new Map<string, ManagerUM>();
  for (const u of cloned.ums) oldUmByCode.set(normCode(u.agentCode), u);

  let addedCount = 0;
  let updatedCount = 0;

  const detachPumFromAllUms = (pumId: string) => {
    for (const u of cloned.ums) {
      u.pumIds = u.pumIds.filter((pid) => pid !== pumId);
    }
    cloned.bm.directPumIds = cloned.bm.directPumIds.filter((pid) => pid !== pumId);
  };

  const detachTvvFromAllParents = (tvvId: string) => {
    for (const p of cloned.pums) p.tvvIds = p.tvvIds.filter((id) => id !== tvvId);
    for (const u of cloned.ums) u.directTvvIds = u.directTvvIds.filter((id) => id !== tvvId);
    cloned.bm.directTvvIds = cloned.bm.directTvvIds.filter((id) => id !== tvvId);
  };

  const roleOrder: Record<RoleType, number> = { BM: 0, UM: 1, PUM: 2, TVV: 3 };
  const sortedRows = [...activeRows].sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);

  // 1. Xử lý BM
  for (const row of sortedRows.filter((r) => r.role === 'BM')) {
    const bmCode = normCode(cloned.bm.agentCode);
    if (bmCode === row.agentCode) {
      updatedCount += 1;
    } else {
      addedCount += 1;
    }
    cloned.bm = {
      ...cloned.bm,
      name: row.agentName,
      agentCode: row.agentCode,
      startDate: row.startDate,
      roleEffectiveDate: row.roleEffectiveDate || row.startDate,
      adoCode: row.adoCode ?? cloned.bm.adoCode,
      adoName: row.adoName ?? cloned.bm.adoName,
    };
  }

  // 2. Xử lý UM
  for (const row of sortedRows.filter((r) => r.role === 'UM')) {
    const existingUm = oldUmByCode.get(row.agentCode);
    if (existingUm) {
      existingUm.name = row.agentName;
      existingUm.startDate = row.startDate;
      existingUm.roleEffectiveDate = row.roleEffectiveDate || row.startDate;
      existingUm.adoCode = row.adoCode ?? existingUm.adoCode;
      existingUm.adoName = row.adoName ?? existingUm.adoName;
      existingUm.recruiterCode = row.recruiterCode || existingUm.recruiterCode;
      if (!cloned.bm.indirectUmIds.includes(existingUm.id)) {
        cloned.bm.indirectUmIds.push(existingUm.id);
      }
      updatedCount += 1;
    } else {
      const prevPum = oldPumByCode.get(row.agentCode);
      const prevTvv = oldTvvByCode.get(row.agentCode);
      const newUmId = prevPum?.id || generateId('um');
      const newUm: ManagerUM = {
        id: newUmId,
        name: row.agentName,
        agentCode: row.agentCode,
        startDate: row.startDate,
        roleEffectiveDate: row.roleEffectiveDate || row.startDate,
        managerType: prevPum?.managerType ?? 'internal',
        pumIds: [],
        directTvvIds: prevPum ? [...prevPum.tvvIds] : [],
        personalContracts: prevPum?.personalContracts || prevTvv?.contracts || [],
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
        pumTenureAtPromotion: 3,
        isHonorMonth: false,
        spunOffUms: [],
        adoCode: row.adoCode,
        adoName: row.adoName,
        recruiterCode: row.recruiterCode,
      };
      if (prevPum) {
        detachPumFromAllUms(prevPum.id);
        cloned.pums = cloned.pums.filter((p) => p.id !== prevPum.id);
        oldPumByCode.delete(row.agentCode);
      }
      if (prevTvv) {
        detachTvvFromAllParents(prevTvv.id);
        cloned.tvvs = cloned.tvvs.filter((t) => t.id !== prevTvv.id);
        oldTvvByCode.delete(row.agentCode);
      }
      cloned.ums.push(newUm);
      oldUmByCode.set(row.agentCode, newUm);
      if (!cloned.bm.indirectUmIds.includes(newUmId)) {
        cloned.bm.indirectUmIds.push(newUmId);
      }
      if (prevPum || prevTvv) updatedCount += 1;
      else addedCount += 1;
    }
  }

  // Helper tìm UM cha theo Mã NTD hoặc Tên Trưởng Nhóm
  const findParentUm = (row: TvvRosterRow): ManagerUM | undefined => {
    if (row.recruiterCode) {
      const byRec = cloned.ums.find((u) => normCode(u.agentCode) === row.recruiterCode);
      if (byRec) return byRec;
    }
    if (row.groupManagerRaw) {
      const target = foldVi(row.groupManagerRaw);
      const byName = cloned.ums.find((u) => foldVi(u.name) === target);
      if (byName) return byName;
    }
    return undefined;
  };

  // 3. Xử lý PUM
  for (const row of sortedRows.filter((r) => r.role === 'PUM')) {
    const parentUm = findParentUm(row);
    const parentId = parentUm ? parentUm.id : cloned.bm.id;
    const existingPum = oldPumByCode.get(row.agentCode);

    if (existingPum) {
      existingPum.name = row.agentName;
      existingPum.startDate = row.startDate;
      existingPum.roleEffectiveDate = row.roleEffectiveDate || row.startDate;
      existingPum.recruiterId = parentId;
      existingPum.recruiterCode = row.recruiterCode || existingPum.recruiterCode;
      existingPum.adoCode = row.adoCode ?? existingPum.adoCode;
      existingPum.adoName = row.adoName ?? existingPum.adoName;

      detachPumFromAllUms(existingPum.id);
      if (parentUm) {
        parentUm.pumIds.push(existingPum.id);
      } else {
        cloned.bm.directPumIds.push(existingPum.id);
      }
      updatedCount += 1;
    } else {
      const prevTvv = oldTvvByCode.get(row.agentCode);
      const prevUm = oldUmByCode.get(row.agentCode);
      const newPumId = generateId('pum');
      const newPum: ManagerPUM = {
        id: newPumId,
        name: row.agentName,
        agentCode: row.agentCode,
        startDate: row.startDate,
        roleEffectiveDate: row.roleEffectiveDate || row.startDate,
        managerType: prevUm?.managerType ?? 'internal',
        recruiterId: parentId,
        recruiterCode: row.recruiterCode,
        tvvIds: prevUm ? [...prevUm.directTvvIds] : [],
        personalContracts: prevTvv
          ? [...prevTvv.contracts]
          : prevUm?.personalContracts
            ? [...prevUm.personalContracts]
            : [],
        priorRecruitedTVVm: 0,
        prior2MonthsFypTVVm: 0,
        adoCode: row.adoCode,
        adoName: row.adoName,
      };

      if (prevTvv) {
        detachTvvFromAllParents(prevTvv.id);
        cloned.tvvs = cloned.tvvs.filter((t) => t.id !== prevTvv.id);
        oldTvvByCode.delete(row.agentCode);
        updatedCount += 1;
      } else if (prevUm) {
        cloned.bm.indirectUmIds = cloned.bm.indirectUmIds.filter((uid) => uid !== prevUm.id);
        cloned.ums = cloned.ums.filter((u) => u.id !== prevUm.id);
        oldUmByCode.delete(row.agentCode);
        updatedCount += 1;
      } else {
        addedCount += 1;
      }

      cloned.pums.push(newPum);
      oldPumByCode.set(row.agentCode, newPum);
      if (parentUm) {
        parentUm.pumIds.push(newPumId);
      } else {
        cloned.bm.directPumIds.push(newPumId);
      }
    }
  }

  // 4. Xử lý TVV
  for (const row of sortedRows.filter((r) => r.role === 'TVV')) {
    const recCode = row.recruiterCode;
    const targetPum = recCode
      ? cloned.pums.find((p) => normCode(p.agentCode) === recCode)
      : undefined;
    const targetUm = !targetPum
      ? (recCode
          ? cloned.ums.find((u) => normCode(u.agentCode) === recCode)
          : undefined) ||
        (row.groupManagerRaw
          ? cloned.ums.find((u) => foldVi(u.name) === foldVi(row.groupManagerRaw))
          : undefined)
      : undefined;
    const resolvedRecruiterId = targetPum
      ? targetPum.id
      : targetUm
        ? targetUm.id
        : cloned.bm.id;

    const existingTvv = oldTvvByCode.get(row.agentCode);
    if (existingTvv) {
      existingTvv.name = row.agentName;
      existingTvv.startDate = row.startDate;
      existingTvv.recruiterId = resolvedRecruiterId;
      existingTvv.recruiterCode = recCode || existingTvv.recruiterCode;
      existingTvv.adoCode = row.adoCode ?? existingTvv.adoCode;
      existingTvv.adoName = row.adoName ?? existingTvv.adoName;

      detachTvvFromAllParents(existingTvv.id);
      if (targetPum) targetPum.tvvIds.push(existingTvv.id);
      else if (targetUm) targetUm.directTvvIds.push(existingTvv.id);
      else cloned.bm.directTvvIds.push(existingTvv.id);

      updatedCount += 1;
    } else {
      const newTvvId = generateId('tvv');
      const newTvv: AgentTVV = {
        id: newTvvId,
        name: row.agentName,
        agentCode: row.agentCode,
        startDate: row.startDate,
        recruiterId: resolvedRecruiterId,
        recruiterCode: recCode,
        adoCode: row.adoCode,
        adoName: row.adoName,
        completedAS1: true,
        activePrevMonth: false,
        isRehired: false,
        depositTarget: MAX_TVV_DEPOSIT,
        depositPaidPreviously: 0,
        contracts: [],
        contractHistory: [],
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
      cloned.tvvs.push(newTvv);
      oldTvvByCode.set(row.agentCode, newTvv);
      if (targetPum) targetPum.tvvIds.push(newTvvId);
      else if (targetUm) targetUm.directTvvIds.push(newTvvId);
      else cloned.bm.directTvvIds.push(newTvvId);

      addedCount += 1;
    }
  }

  // Bảo toàn & tự động khớp lại dữ liệu BC02 / BK07 theo Mã TVV nếu đã nạp trước đó
  let finalState = cloned;
  if ((cloned.bc02Records?.length || 0) > 0 || (cloned.bk07Records?.length || 0) > 0) {
    finalState = syncStateWithImportedHistoryForPeriod(
      cloned,
      cloned.settings.evalYear,
      cloned.settings.evalMonth
    );
  }

  const totalProcessed = addedCount + updatedCount;
  return {
    state: finalState,
    addedCount,
    updatedCount,
    totalProcessed,
    message: `Đã thêm mới ${addedCount} nhân sự, cập nhật ${updatedCount} nhân sự`,
  };
}

/**
 * Đồng bộ an toàn danh sách 36 thành viên chuẩn Ban Nguyễn Văn Bình vào state hiện tại
 * (giữ nguyên toàn bộ BC02, BK07, Memo và HĐ dự kiến đã nhập).
 */
export function syncCanonicalBanBinh36ToState(state: SystemState): SystemState {
  if (normCode(state.bm.agentCode) !== 'D263732219') {
    return state;
  }
  return applyTvvRosterToState(state, CANONICAL_BAN_BINH_36_ROSTER).state;
}

// Alias tương thích ngược
export const syncCanonicalBanBinh33ToState = syncCanonicalBanBinh36ToState;

/**
 * Tạo & tải xuống file Excel mẫu "Danh_sach_TVV_Ban_Nguyen_Van_Binh_36.xlsx" đúng chuẩn 11 cột A..K.
 */
export function downloadSampleTvvRosterExcel(): void {
  const header = [
    'Trưởng Ban',
    'Trưởng Nhóm',
    'Mã TVV',
    'Tên TVV',
    'Ngày bắt đầu làm việc',
    'Chức vụ',
    'Ngày hiệu lực chức vụ',
    'Mã TVV tuyển dụng',
    'Tên TVV tuyển dụng',
    'Chức vụ TVV tuyển dụng',
    'ADO',
  ];

  const toVnDate = (iso: string) => {
    const p = parseISODateParts(iso);
    if (!p) return iso;
    return `${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${p.year}`;
  };

  const rows = CANONICAL_BAN_BINH_36_ROSTER.map((r) => [
    r.divisionManagerRaw,
    r.groupManagerRaw,
    r.agentCode,
    r.agentName,
    toVnDate(r.startDate),
    r.roleRaw,
    toVnDate(r.roleEffectiveDate),
    r.recruiterCode,
    r.recruiterName,
    r.recruiterRoleRaw,
    r.adoRaw,
  ]);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = [
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
    { wch: 24 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 18 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Danh sách TVV');
  XLSX.writeFile(wb, 'Danh_sach_TVV_Ban_Nguyen_Van_Binh_36.xlsx');
}
