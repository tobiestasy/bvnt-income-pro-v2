import * as XLSX from 'xlsx';
import {
  AgentTVV,
  ManagerBM,
  ManagerPUM,
  ManagerUM,
  RoleType,
  SystemState,
} from '../types/bvnt';
import { parseReportDate } from './bvntReportParser';
import { generateId, parseISODateParts } from './format';
import { MAX_TVV_DEPOSIT } from './policyEngine';

/**
 * Bộ đọc & đồng bộ file Excel "Danh sách TVV.xlsx" (11 cột A..K) và danh sách chuẩn
 * 33 thành viên của Ban Nguyễn Văn Bình.
 *
 * Cấu trúc 11 cột chuẩn của file Danh sách TVV.xlsx:
 * - Cột A (0): Trưởng Ban
 * - Cột B (1): Trưởng Nhóm
 * - Cột C (2): Mã TVV
 * - Cột D (3): Tên TVV
 * - Cột E (4): Ngày bắt đầu làm việc (DD/MM/YYYY)
 * - Cột F (5): Chức vụ ("Trưởng ban" / "Trưởng nhóm" / "Tiền trưởng nhóm" / "Tư vấn tài chính" — tiêu đề cột F có thể trống)
 * - Cột G (6): Ngày hiệu lực chức vụ (DD/MM/YYYY)
 * - Cột H (7): Mã TVV tuyển dụng
 * - Cột I (8): Tên TVV tuyển dụng
 * - Cột J (9): Chức vụ TVV tuyển dụng
 * - Cột K (10): ADO
 */

export interface TvvRosterRow {
  divisionManagerRaw: string; // Cột A: Trưởng Ban
  groupManagerRaw: string; // Cột B: Trưởng Nhóm
  agentCode: string; // Cột C: Mã TVV
  agentName: string; // Cột D: Tên TVV
  startDate: string; // Cột E: YYYY-MM-DD
  role: RoleType; // Cột F: BM | UM | PUM | TVV
  roleRaw: string;
  roleEffectiveDate: string; // Cột G: YYYY-MM-DD
  recruiterCode: string; // Cột H: Mã TVV tuyển dụng
  recruiterName: string; // Cột I: Tên TVV tuyển dụng
  recruiterRoleRaw: string; // Cột J: Chức vụ TVV tuyển dụng
  adoRaw: string; // Cột K: ADO
  adoCode?: string;
  adoName?: string;
}

export interface TvvRosterSyncResult {
  state: SystemState;
  addedCount: number;
  updatedCount: number;
  totalProcessed: number;
  message: string;
}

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

/**
 * Danh sách chuẩn xác 33 thành viên của Ban Nguyễn Văn Bình (1 BM + 2 UM + 3 PUM + 27 TVV).
 */
export const CANONICAL_BAN_BINH_33_ROSTER: TvvRosterRow[] = [
  // TRƯỞNG BAN (BM)
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: '',
    agentCode: 'D263732219',
    agentName: 'Nguyễn Văn Bình',
    startDate: '2026-08-04',
    role: 'BM',
    roleRaw: 'Trưởng ban',
    roleEffectiveDate: '2026-09-01',
    recruiterCode: '',
    recruiterName: '',
    recruiterRoleRaw: '',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
    adoName: 'Nguyễn Thị Thu Hiền',
    adoCode: 'L2609038590',
  },

  // NHÁNH 1 — UM LÊ THU TRÀ (1 UM, 2 PUM, 8 TVV)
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
    adoName: 'Nguyễn Thị Thu Hiền',
    adoCode: 'L2609038590',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },

  // NHÁNH 2 — UM NGUYỄN TRUNG ĐỨC (1 UM, 1 PUM, 19 TVV)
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  // TVV trực tiếp của UM Nguyễn Trung Đức (hưởng 100% FYC & Thưởng Tuyển luyện UM)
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
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267662850',
    agentName: 'Nguyễn Thị Ngọc',
    startDate: '2026-09-16',
    role: 'PUM',
    roleRaw: 'Tiền trưởng nhóm',
    roleEffectiveDate: '2026-09-16',
    recruiterCode: 'D263732263',
    recruiterName: 'Nguyễn Trung Đức',
    recruiterRoleRaw: 'Trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267685489',
    agentName: 'Doãn Trung Quyết',
    startDate: '2026-09-16',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-16',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267681621',
    agentName: 'Nguyễn Viết Minh',
    startDate: '2026-09-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-18',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267681779',
    agentName: 'Phạm Thị Ót',
    startDate: '2026-09-18',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-18',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267716919',
    agentName: 'Phùng Quỳnh Chi',
    startDate: '2026-09-21',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-21',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267717582',
    agentName: 'Nguyễn Huy Chiến',
    startDate: '2026-09-22',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-22',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267717762',
    agentName: 'Nguyễn Trang Vi Hương',
    startDate: '2026-09-22',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-22',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267717949',
    agentName: 'Trịnh Khánh Huyền',
    startDate: '2026-09-22',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-09-22',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267664207',
    agentName: 'Lê Thị Hoà',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267716787',
    agentName: 'Vương Trà My',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267716926',
    agentName: 'Nguyễn Văn Cường',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267717060',
    agentName: 'Đinh Thị Ngọc Dung',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D267717341',
    agentName: 'Phạm Ngọc Ánh',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D269904152',
    agentName: 'Cao Thị Lan',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D269904220',
    agentName: 'Thái Quốc Anh',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D269904668',
    agentName: 'Nguyễn Thị Hạnh',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D269904856',
    agentName: 'Nguyễn Tiến Dũng',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D269904887',
    agentName: 'Vũ Quang Chính',
    startDate: '2026-10-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-10-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
  {
    divisionManagerRaw: 'Nguyễn Văn Bình',
    groupManagerRaw: 'Nguyễn Trung Đức',
    agentCode: 'D269922226',
    agentName: 'Trần Thị Mai',
    startDate: '2026-11-12',
    role: 'TVV',
    roleRaw: 'Tư vấn tài chính',
    roleEffectiveDate: '2026-11-12',
    recruiterCode: 'D267662850',
    recruiterName: 'Nguyễn Thị Ngọc',
    recruiterRoleRaw: 'Tiền trưởng nhóm',
    adoRaw: 'Nguyễn Thị Thu Hiền (L2609038590)',
  },
];

/**
 * Đọc ArrayBuffer của file Excel "Danh sách TVV.xlsx" (11 cột A..K, hỗ trợ tiêu đề cột F bị trống).
 */
export function parseTvvRosterArrayBuffer(buffer: ArrayBuffer): TvvRosterRow[] {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Tệp Excel không có trang tính (Sheet) nào.');
  }
  const sheet = wb.Sheets[firstSheetName];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  // Tìm dòng tiêu đề (chứa "Mã TVV" ở cột C hoặc gần cột C), nếu không thấy thì mặc định dòng 0 là tiêu đề
  let headerRowIdx = -1;
  let colOffset = 0;
  for (let i = 0; i < Math.min(10, aoa.length); i++) {
    const row = aoa[i] || [];
    for (let c = 0; c < Math.min(6, row.length); c++) {
      const cell = foldVi(String(row[c] ?? ''));
      if (cell === 'ma tvv' || cell.includes('ma tvv')) {
        headerRowIdx = i;
        // Cột C có index 2
        colOffset = c - 2;
        break;
      }
    }
    if (headerRowIdx >= 0) break;
  }

  const startDataIdx = headerRowIdx >= 0 ? headerRowIdx + 1 : 1;
  const rows: TvvRosterRow[] = [];

  for (let i = startDataIdx; i < aoa.length; i++) {
    const r = aoa[i] || [];
    const getCol = (idx: number) => r[idx + colOffset];

    const agentCode = normCode(getCol(2));
    const agentName = String(getCol(3) ?? '').trim();

    // Bỏ qua dòng trống hoặc dòng tổng cộng
    if (!agentCode || !agentName || !/[A-Z]\d+/i.test(agentCode)) {
      continue;
    }

    const startDate = normalizeRosterDate(getCol(4), '2026-09-01');
    const roleRaw = String(getCol(5) ?? '').trim();
    const role = parseRoleFromCell(roleRaw);
    const roleEffectiveDate = normalizeRosterDate(getCol(6), startDate);
    const recruiterCode = normCode(getCol(7));
    const recruiterName = String(getCol(8) ?? '').trim();
    const recruiterRoleRaw = String(getCol(9) ?? '').trim();
    const adoRaw = String(getCol(10) ?? '').trim();
    const { adoCode, adoName } = parseAdoCell(adoRaw);

    rows.push({
      divisionManagerRaw: String(getCol(0) ?? '').trim(),
      groupManagerRaw: String(getCol(1) ?? '').trim(),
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
    });
  }

  if (rows.length === 0) {
    throw new Error(
      'Không tìm thấy dòng nhân sự hợp lệ nào trong tệp Excel (kiểm tra Cột C: Mã TVV, Cột D: Tên TVV).'
    );
  }

  return rows;
}

export async function parseTvvRosterExcelFile(file: File): Promise<TvvRosterRow[]> {
  const buf = await file.arrayBuffer();
  return parseTvvRosterArrayBuffer(buf);
}

/**
 * Đồng bộ an toàn danh sách nhân sự (từ Excel hoặc danh sách chuẩn 33 thành viên) vào `SystemState`:
 * - Khớp theo Mã TVV (`agentCode`):
 *   + Nếu đã có: cập nhật Tên, Chức vụ, Ngày BĐLV, Ngày hiệu lực chức vụ, NTD trực tiếp, ADO;
 *     GIỮ NGUYÊN toàn bộ hợp đồng (`contracts`, `contractHistory`), lịch sử ký quỹ, BC02, BK07.
 *   + Nếu chưa có: thêm mới đúng cấp bậc & nối đúng nhánh PUM / UM / BM trên sơ đồ.
 */
export function applyTvvRosterToState(
  state: SystemState,
  rows: TvvRosterRow[]
): TvvRosterSyncResult {
  const cloned: SystemState = JSON.parse(JSON.stringify(state));

  // Lưu trữ hợp đồng / lịch sử cũ theo agentCode để bảo toàn 100% dù nhân sự thay đổi cấp bậc
  const oldTvvByCode = new Map<string, AgentTVV>();
  for (const t of cloned.tvvs) oldTvvByCode.set(normCode(t.agentCode), t);

  const oldPumByCode = new Map<string, ManagerPUM>();
  for (const p of cloned.pums) oldPumByCode.set(normCode(p.agentCode), p);

  const oldUmByCode = new Map<string, ManagerUM>();
  for (const u of cloned.ums) oldUmByCode.set(normCode(u.agentCode), u);

  let addedCount = 0;
  let updatedCount = 0;

  // Sắp xếp thứ tự xử lý: BM -> UM -> PUM -> TVV để đảm bảo cấp trên luôn có ID trước khi nối tuyến dưới
  const roleOrder: Record<RoleType, number> = { BM: 0, UM: 1, PUM: 2, TVV: 3 };
  const sortedRows = [...rows].sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);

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
      // Kiểm tra nếu trước đó từng là PUM hoặc TVV (thăng tiến lên UM)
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
        cloned.pums = cloned.pums.filter((p) => p.id !== prevPum.id);
        oldPumByCode.delete(row.agentCode);
      }
      if (prevTvv) {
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

      // Gỡ khỏi UM cũ nếu chuyển nhánh, gắn vào UM cha hoặc nhóm TT BM
      for (const u of cloned.ums) {
        u.pumIds = u.pumIds.filter((pid) => pid !== existingPum.id);
      }
      cloned.bm.directPumIds = cloned.bm.directPumIds.filter((pid) => pid !== existingPum.id);

      if (parentUm) {
        parentUm.pumIds.push(existingPum.id);
      } else {
        cloned.bm.directPumIds.push(existingPum.id);
      }
      updatedCount += 1;
    } else {
      const prevTvv = oldTvvByCode.get(row.agentCode);
      const newPumId = generateId('pum');
      const newPum: ManagerPUM = {
        id: newPumId,
        name: row.agentName,
        agentCode: row.agentCode,
        startDate: row.startDate,
        roleEffectiveDate: row.roleEffectiveDate || row.startDate,
        managerType: 'internal',
        recruiterId: parentId,
        recruiterCode: row.recruiterCode,
        tvvIds: [],
        personalContracts: prevTvv ? [...prevTvv.contracts] : [],
        priorRecruitedTVVm: 0,
        prior2MonthsFypTVVm: 0,
        adoCode: row.adoCode,
        adoName: row.adoName,
      };

      if (prevTvv) {
        cloned.tvvs = cloned.tvvs.filter((t) => t.id !== prevTvv.id);
        for (const p of cloned.pums) p.tvvIds = p.tvvIds.filter((tid) => tid !== prevTvv.id);
        for (const u of cloned.ums) u.directTvvIds = u.directTvvIds.filter((tid) => tid !== prevTvv.id);
        cloned.bm.directTvvIds = cloned.bm.directTvvIds.filter((tid) => tid !== prevTvv.id);
        oldTvvByCode.delete(row.agentCode);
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
  const detachTvvFromAllParents = (tvvId: string) => {
    for (const p of cloned.pums) p.tvvIds = p.tvvIds.filter((id) => id !== tvvId);
    for (const u of cloned.ums) u.directTvvIds = u.directTvvIds.filter((id) => id !== tvvId);
    cloned.bm.directTvvIds = cloned.bm.directTvvIds.filter((id) => id !== tvvId);
  };

  for (const row of sortedRows.filter((r) => r.role === 'TVV')) {
    // Xác định người tuyển dụng trực tiếp (ưu tiên khớp chính xác Mã NTD ở Cột H)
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
    const isBmDirect = !targetPum && !targetUm;
    const resolvedRecruiterId = targetPum
      ? targetPum.id
      : targetUm
        ? targetUm.id
        : cloned.bm.id;

    const existingTvv = oldTvvByCode.get(row.agentCode);
    if (existingTvv) {
      // Giữ nguyên 100% contracts, contractHistory, depositPaidPreviously, prevMonthIP, v.v.
      existingTvv.name = row.agentName;
      existingTvv.startDate = row.startDate;
      existingTvv.recruiterId = resolvedRecruiterId;
      existingTvv.recruiterCode = recCode || existingTvv.recruiterCode;
      existingTvv.adoCode = row.adoCode ?? existingTvv.adoCode;
      existingTvv.adoName = row.adoName ?? existingTvv.adoName;

      detachTvvFromAllParents(existingTvv.id);
      if (targetPum) targetPum.tvvIds.push(existingTvv.id);
      else if (targetUm) targetUm.directTvvIds.push(existingTvv.id);
      else if (isBmDirect) cloned.bm.directTvvIds.push(existingTvv.id);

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

  const totalProcessed = addedCount + updatedCount;
  return {
    state: cloned,
    addedCount,
    updatedCount,
    totalProcessed,
    message: `Đã thêm mới ${addedCount} nhân sự, cập nhật ${updatedCount} nhân sự`,
  };
}

/**
 * Đồng bộ an toàn danh sách 33 thành viên chuẩn Ban Nguyễn Văn Bình vào state hiện tại
 * (dùng khi khởi động từ localStorage cũ hoặc nạp mẫu mà vẫn giữ nguyên BC02/BK07/HĐ dự kiến).
 */
export function syncCanonicalBanBinh33ToState(state: SystemState): SystemState {
  if (normCode(state.bm.agentCode) !== 'D263732219') {
    return state;
  }
  return applyTvvRosterToState(state, CANONICAL_BAN_BINH_33_ROSTER).state;
}

/**
 * Tạo & tải xuống file Excel mẫu "Danh_sach_TVV_Ban_Nguyen_Van_Binh.xlsx" đúng chuẩn 11 cột A..K.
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

  const rows = CANONICAL_BAN_BINH_33_ROSTER.map((r) => [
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
  XLSX.writeFile(wb, 'Danh_sach_TVV_Ban_Nguyen_Van_Binh_33.xlsx');
}
