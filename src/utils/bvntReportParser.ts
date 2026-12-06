import * as XLSX from 'xlsx';
import {
  AgentTVV,
  Bc02Record,
  Bk07Record,
  BvntImportPreview,
  Contract,
  ManagerUM,
  NewTvvFromImport,
  SystemState,
  TvvHistorySummary,
} from '../types/bvnt';
import { calcTenureMonth, generateId, getPeriodKey, parseISODateParts } from './format';
import { calcDefaultPremiumSplit, evaluateSystem, MAX_TVV_DEPOSIT } from './policyEngine';

/**
 * Bộ đọc & đồng bộ Báo cáo thực tế Bảo Việt Nhân Thọ (BVNT):
 * - BC02: Báo cáo Doanh thu ước tính (2 dòng header, lọc "Có hiệu lực", chống trùng SỐ GYC)
 * - BK07: Báo cáo Bảng lương đại lý (2 dòng header, chống trùng Tháng+Mã TVV+ID tham chiếu,
 *   lũy kế Ký quỹ REC-013, phân loại HH01/chính sách/thi đua/thuế/PAY-100)
 * - Hỗ trợ cả CSV (RFC-4180, UTF-8 & UTF-8-BOM, dấu ngoặc kép tiền tệ "25,019,500") và Excel (.xlsx/.xls).
 */

function foldText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function normalizeAgentCode(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\uFEFF/g, '')
    .trim()
    .toUpperCase();
}

function normalizeNameKey(raw: string): string {
  return foldText(raw)
    .replace(/^(?:nhom|nhóm|um|tn|ban|tb|bm|pum|ttn)\s*[:.-]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function stepPeriod(year: number, month: number, deltaMonths: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

// ============================================================================
// 1. BỘ ĐỌC CSV CHUẨN RFC-4180 (UTF-8 & UTF-8-BOM) + SỐ TIỀN + NGÀY THÁNG
// ============================================================================

/**
 * Phân tích nội dung CSV chuẩn RFC-4180:
 * - Xử lý UTF-8-BOM (`\uFEFF`), ngoặc kép chứa dấu phẩy (`"25,019,500"`), ngoặc kép thoát `""`,
 *   xuống dòng trong ô ngoặc kép, và tự nhận diện dấu phân cách `,` hoặc `;`.
 */
export function parseCsvText(rawText: string): string[][] {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  // Tự phát hiện delimiter (mặc định `,`, chỉ chuyển sang `;` nếu các dòng đầu hoàn toàn dùng `;` ngoài ngoặc kép)
  let delimiter = ',';
  const sampleLines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 4);
  let commaCount = 0;
  let semiCount = 0;
  for (const line of sampleLines) {
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch === ',') commaCount += 1;
      else if (!inQ && ch === ';') semiCount += 1;
    }
  }
  if (semiCount > commaCount && commaCount === 0) {
    delimiter = ';';
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

/**
 * Chuyển chuỗi/số tiền trong báo cáo BC02 & BK07 sang số nguyên VNĐ.
 * Hỗ trợ: `"25,019,500"`, `"-1,200,000"`, `"(1,200,000)"`, `"25.019.500"`, `"25,019,500.00"`.
 */
export function parseReportNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw) : 0;
  }
  let s = String(raw ?? '')
    .replace(/\uFEFF/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!s || s === '-' || s === '—' || s === 'N/A') return 0;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/(?:vnđ|vnd|đồng|đ|₫)/gi, '').replace(/\s+/g, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!s) return 0;

  let val = NaN;
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) {
    // Kiểu chuẩn Mỹ/CSV quốc tế: 25,019,500 hoặc 25,019,500.50
    val = parseFloat(s.replace(/,/g, ''));
  } else if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s)) {
    // Kiểu Việt Nam: 25.019.500 hoặc 25.019.500,50
    val = parseFloat(s.replace(/\./g, '').replace(',', '.'));
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    // Số thập phân dùng dấu phẩy (hiếm nhưng an toàn)
    val = parseFloat(s.replace(',', '.'));
  } else {
    val = parseFloat(s.replace(/,/g, ''));
  }

  if (!Number.isFinite(val)) return 0;
  const rounded = Math.round(val);
  return negative ? -rounded : rounded;
}

/**
 * Chuyển đổi ngày tháng trong BC02/BK07 sang chuỗi ISO `YYYY-MM-DD`.
 * Hỗ trợ: `DD/MM/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, `Date`, và Excel serial date.
 */
export function parseReportDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20_000 && raw < 80_000) {
    // Excel serial date (hệ 1900, mốc 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.floor(raw) * 86_400_000;
    const d = new Date(utcMs);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getUTCFullYear()}-${pad2(raw.getUTCMonth() + 1)}-${pad2(raw.getUTCDate())}`;
  }

  const s = String(raw).trim();
  if (!s) return '';

  // YYYY-MM-DD hoặc YYYY/MM/DD (có thể kèm giờ)
  const isoM = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(s);
  if (isoM) {
    const y = parseInt(isoM[1], 10);
    const m = parseInt(isoM[2], 10);
    const d = parseInt(isoM[3], 10);
    if (y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // DD/MM/YYYY hoặc DD-MM-YYYY hoặc DD.MM.YYYY (có thể kèm giờ)
  const vnM = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (vnM) {
    const d = parseInt(vnM[1], 10);
    const m = parseInt(vnM[2], 10);
    let y = parseInt(vnM[3], 10);
    if (y < 100) y += 2000;
    if (y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return '';
}

function parseDataMonth(
  raw: unknown
): { dataMonth: string; evalYear: number; evalMonth: number } | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Dạng số 202610
    if (raw >= 200001 && raw <= 209912) {
      const y = Math.floor(raw / 100);
      const m = raw % 100;
      if (m >= 1 && m <= 12) {
        return { dataMonth: `${y}-${pad2(m)}`, evalYear: y, evalMonth: m };
      }
    }
    // Excel serial date
    const iso = parseReportDate(raw);
    const parts = parseISODateParts(iso);
    if (parts) {
      return {
        dataMonth: `${parts.year}-${pad2(parts.month)}`,
        evalYear: parts.year,
        evalMonth: parts.month,
      };
    }
    return null;
  }

  const s = String(raw).replace(/\uFEFF/g, '').trim();
  if (!s) return null;

  // YYYY-MM hoặc YYYY/MM
  const ym1 = /^(\d{4})[/-](\d{1,2})$/.exec(s);
  if (ym1) {
    const y = parseInt(ym1[1], 10);
    const m = parseInt(ym1[2], 10);
    if (y >= 2000 && y <= 2099 && m >= 1 && m <= 12) {
      return { dataMonth: `${y}-${pad2(m)}`, evalYear: y, evalMonth: m };
    }
  }

  // YYYYMM (vd "202610")
  const ymCompact = /^(\d{4})(\d{2})$/.exec(s);
  if (ymCompact) {
    const y = parseInt(ymCompact[1], 10);
    const m = parseInt(ymCompact[2], 10);
    if (y >= 2000 && y <= 2099 && m >= 1 && m <= 12) {
      return { dataMonth: `${y}-${pad2(m)}`, evalYear: y, evalMonth: m };
    }
  }

  // Tháng 10 2026 / Tháng 11 2026 / MM/YYYY / MM-YYYY / T10/2026 / Tháng 10/2026
  const my = /^(?:th[aá]ng\s*|thang\s*|t)?(\d{1,2})\s*(?:[/.-]|n[aă]m\s*|nam\s*|\s)\s*(\d{4})$/i.exec(s);
  if (my) {
    const m = parseInt(my[1], 10);
    const y = parseInt(my[2], 10);
    if (y >= 2000 && y <= 2099 && m >= 1 && m <= 12) {
      return { dataMonth: `${y}-${pad2(m)}`, evalYear: y, evalMonth: m };
    }
  }

  // Ngày đầy đủ DD/MM/YYYY hoặc YYYY-MM-DD
  const iso = parseReportDate(s);
  const parts = parseISODateParts(iso);
  if (parts) {
    return {
      dataMonth: `${parts.year}-${pad2(parts.month)}`,
      evalYear: parts.year,
      evalMonth: parts.month,
    };
  }

  return null;
}

function inferPeriodFromFileName(fileName?: string): { year: number; month: number } | null {
  if (!fileName) return null;
  const m1 = /(20\d{2})[_-]?([01]\d)/.exec(fileName);
  if (m1) {
    const y = parseInt(m1[1], 10);
    const m = parseInt(m1[2], 10);
    if (m >= 1 && m <= 12) return { year: y, month: m };
  }
  const m2 = /(?:T|THANG)[_-]?(\d{1,2})[_-]?(20\d{2})/i.exec(fileName);
  if (m2) {
    const m = parseInt(m2[1], 10);
    const y = parseInt(m2[2], 10);
    if (m >= 1 && m <= 12) return { year: y, month: m };
  }
  return null;
}

async function readTabularFileToRows(file: File): Promise<unknown[][]> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'csv' || ext === 'txt') {
    const text = await file.text();
    return parseCsvText(text);
  }
  if (ext === 'xlsx' || ext === 'xls') {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) return [];
    const ws = wb.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: false,
      defval: '',
    });
    return rows.filter((r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== ''));
  }
  throw new Error(`Định dạng tệp "${file.name}" chưa hỗ trợ cho báo cáo BC02/BK07 (chỉ nhận .csv, .xlsx, .xls).`);
}

// ============================================================================
// 2. PARSER BC02 — BÁO CÁO DOANH THU ƯỚC TÍNH
// ============================================================================

interface Bc02ColumnMap {
  groupName: number;
  agentCode: number;
  agentName: number;
  gycNumber: number;
  policyNumber: number;
  policyHolder: number;
  insuredName: number;
  status: number;
  submitDate: number;
  issueDate: number;
  productName: number;
  paymentFrequency: number;
  sumAssured: number;
  ip: number;
  invoicePremium: number;
  afyp: number;
}

const DEFAULT_BC02_COLS: Bc02ColumnMap = {
  groupName: 0,
  agentCode: 1,
  agentName: 2,
  gycNumber: 3,
  policyNumber: 4,
  policyHolder: 5,
  insuredName: 6,
  status: 7,
  submitDate: 8,
  issueDate: 9,
  productName: 10,
  paymentFrequency: 11,
  sumAssured: 12,
  ip: 13,
  invoicePremium: 14,
  afyp: 15,
};

function detectBc02HeaderAndColumns(rows: unknown[][]): {
  dataStartIdx: number;
  cols: Bc02ColumnMap;
} {
  let headerRowIdx = -1;
  const maxScan = Math.min(rows.length, 10);

  for (let i = 0; i < maxScan; i++) {
    const row = rows[i] || [];
    const joined = foldText(row.map((c) => String(c ?? '')).join(' '));
    const score =
      (joined.includes('ma dai ly') ? 2 : 0) +
      (joined.includes('so gyc') ? 2 : 0) +
      (joined.includes('tinh trang ho so') || joined.includes('tinh trang') ? 2 : 0) +
      (joined.includes('ngay thu') ? 1 : 0) +
      (joined.includes('ten nhom') ? 1 : 0) +
      (joined.includes('afyp') ? 1 : 0);
    if (score >= 4) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx < 0) {
    // Mặc định theo cấu trúc 2 dòng header thực tế của BVNT (Dòng 0 gộp, Dòng 1 tiêu đề cột, Dòng 2 trở đi là dữ liệu)
    return { dataStartIdx: Math.min(2, rows.length), cols: { ...DEFAULT_BC02_COLS } };
  }

  const primaryRow = rows[headerRowIdx] || [];
  const upperRow = headerRowIdx > 0 ? rows[headerRowIdx - 1] || [] : [];
  const maxCols = Math.max(primaryRow.length, upperRow.length);

  const combinedHeaders: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const p = foldText(String(primaryRow[c] ?? ''));
    const u = foldText(String(upperRow[c] ?? ''));
    combinedHeaders.push(p || u);
  }

  const findCol = (predicates: Array<(h: string) => boolean>, fallback: number): number => {
    for (const pred of predicates) {
      const idx = combinedHeaders.findIndex((h) => h && pred(h));
      if (idx >= 0) return idx;
    }
    return fallback;
  };

  const cols: Bc02ColumnMap = {
    groupName: findCol([(h) => h.includes('ten nhom'), (h) => h === 'nhom'], DEFAULT_BC02_COLS.groupName),
    agentCode: findCol(
      [(h) => h.includes('ma dai ly'), (h) => h.includes('ma tvv')],
      DEFAULT_BC02_COLS.agentCode
    ),
    agentName: findCol(
      [(h) => h.includes('ten dai ly'), (h) => h.includes('ten tvv')],
      DEFAULT_BC02_COLS.agentName
    ),
    gycNumber: findCol([(h) => h.includes('so gyc'), (h) => h === 'gyc'], DEFAULT_BC02_COLS.gycNumber),
    policyNumber: findCol(
      [(h) => h.includes('so hop dong'), (h) => h === 'so hd'],
      DEFAULT_BC02_COLS.policyNumber
    ),
    policyHolder: findCol(
      [(h) => h.includes('ben mua bao hiem'), (h) => h.includes('bmbh')],
      DEFAULT_BC02_COLS.policyHolder
    ),
    insuredName: findCol(
      [(h) => h.includes('nguoi duoc bao hiem'), (h) => h.includes('ndbh')],
      DEFAULT_BC02_COLS.insuredName
    ),
    status: findCol(
      [(h) => h.includes('tinh trang ho so'), (h) => h.includes('trang thai')],
      DEFAULT_BC02_COLS.status
    ),
    submitDate: findCol(
      [(h) => h.includes('ngay thu'), (h) => h.includes('ngay nop')],
      DEFAULT_BC02_COLS.submitDate
    ),
    issueDate: findCol([(h) => h.includes('ngay phat hanh')], DEFAULT_BC02_COLS.issueDate),
    productName: findCol(
      [(h) => h.includes('san pham chinh'), (h) => h.includes('san pham')],
      DEFAULT_BC02_COLS.productName
    ),
    paymentFrequency: findCol(
      [(h) => h.includes('dinh ky nop phi'), (h) => h.includes('dinh ky')],
      DEFAULT_BC02_COLS.paymentFrequency
    ),
    sumAssured: findCol(
      [(h) => h === 'stbh', (h) => h.includes('so tien bao hiem')],
      DEFAULT_BC02_COLS.sumAssured
    ),
    ip: findCol(
      [(h) => h === 'ip', (h) => h === 'pdt', (h) => h.includes('phi tinh thuong')],
      DEFAULT_BC02_COLS.ip
    ),
    invoicePremium: findCol(
      [(h) => h.includes('phi hoa don'), (h) => h.includes('hoa don')],
      DEFAULT_BC02_COLS.invoicePremium
    ),
    afyp: findCol([(h) => h === 'afyp', (h) => h.includes('afyp')], DEFAULT_BC02_COLS.afyp),
  };

  return { dataStartIdx: headerRowIdx + 1, cols };
}

/**
 * Phân tích mảng dòng dữ liệu BC02 thành danh sách `Bc02Record` đã chuẩn hóa & khử trùng theo `SỐ GYC`.
 */
export function parseBc02Rows(
  rows: unknown[][],
  sourceFile?: string
): { records: Bc02Record[]; duplicateCount: number; errors: string[] } {
  const errors: string[] = [];
  const records: Bc02Record[] = [];
  let duplicateCount = 0;

  if (!rows || rows.length === 0) {
    errors.push(`Tệp BC02 "${sourceFile || 'không tên'}" không có dữ liệu.`);
    return { records, duplicateCount, errors };
  }

  const { dataStartIdx, cols } = detectBc02HeaderAndColumns(rows);
  const seenGyc = new Set<string>();
  const fileFallbackPeriod = inferPeriodFromFileName(sourceFile);

  for (let i = dataStartIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;

    const agentCode = normalizeAgentCode(row[cols.agentCode]);
    const gycRaw = String(row[cols.gycNumber] ?? '').trim();
    const firstCellFold = foldText(String(row[0] ?? ''));
    const codeFold = foldText(agentCode);

    // Dừng đọc ngay khi chạm phần chân trang metadata của SAP Analytics Cloud
    if (
      firstCellFold.startsWith('thong tin ky thuat') ||
      firstCellFold.startsWith('bo loc tap hop')
    ) {
      break;
    }

    // Bỏ qua dòng tổng cộng hoặc dòng trống
    if (
      firstCellFold.startsWith('tong') ||
      firstCellFold === 'total' ||
      codeFold.startsWith('tong') ||
      (!agentCode && !gycRaw)
    ) {
      continue;
    }
    if (!agentCode) continue;

    const policyNumber = String(row[cols.policyNumber] ?? '').trim();
    const groupName = String(row[cols.groupName] ?? '').trim();
    const agentName = String(row[cols.agentName] ?? '').trim() || agentCode;
    const policyHolder = String(row[cols.policyHolder] ?? '').trim();
    const insuredName = String(row[cols.insuredName] ?? '').trim();
    const status = String(row[cols.status] ?? '').normalize('NFC').trim();
    const isEffective = status.toLowerCase() === 'có hiệu lực';

    const submitDate = parseReportDate(row[cols.submitDate]);
    const issueDate = parseReportDate(row[cols.issueDate]) || undefined;
    const productName = String(row[cols.productName] ?? '').trim();
    const paymentFrequency = String(row[cols.paymentFrequency] ?? '').trim();

    const sumAssured = Math.max(0, parseReportNumber(row[cols.sumAssured]));
    const ip = Math.max(0, parseReportNumber(row[cols.ip]));
    const invoicePremium = Math.max(0, parseReportNumber(row[cols.invoicePremium]));
    const afyp = Math.max(0, parseReportNumber(row[cols.afyp]));

    // Khóa chống trùng theo SỐ GYC
    const gycKey = gycRaw
      ? gycRaw.toUpperCase()
      : `${policyNumber.toUpperCase()}|${agentCode}|${submitDate}|${ip}`;
    if (seenGyc.has(gycKey)) {
      duplicateCount += 1;
      continue;
    }
    seenGyc.add(gycKey);

    // Với BC02: lấy tháng theo cột NGÀY PHÁT HÀNH; nếu trống thì lấy theo NGÀY THU
    const effectiveDateParts =
      (issueDate ? parseISODateParts(issueDate) : null) ||
      parseISODateParts(submitDate);
    const evalYear = effectiveDateParts?.year ?? fileFallbackPeriod?.year ?? 2026;
    const evalMonth = effectiveDateParts?.month ?? fileFallbackPeriod?.month ?? 11;

    records.push({
      gycNumber: gycRaw || gycKey,
      policyNumber,
      groupName,
      agentCode,
      agentName,
      policyHolder,
      insuredName,
      status,
      isEffective,
      submitDate: submitDate || `${evalYear}-${pad2(evalMonth)}-01`,
      issueDate,
      productName,
      paymentFrequency,
      sumAssured,
      ip,
      invoicePremium,
      afyp: afyp || ip,
      evalYear,
      evalMonth,
      sourceFile,
    });
  }

  return { records, duplicateCount, errors };
}

export function parseBc02Text(
  csvText: string,
  sourceFile?: string
): { records: Bc02Record[]; duplicateCount: number; errors: string[] } {
  return parseBc02Rows(parseCsvText(csvText), sourceFile);
}

export async function parseBc02File(
  file: File
): Promise<{ records: Bc02Record[]; duplicateCount: number; errors: string[] }> {
  try {
    const rows = await readTabularFileToRows(file);
    return parseBc02Rows(rows, file.name);
  } catch (err) {
    return {
      records: [],
      duplicateCount: 0,
      errors: [err instanceof Error ? err.message : `Lỗi đọc tệp BC02 "${file.name}".`],
    };
  }
}

// ============================================================================
// 3. PARSER BK07 — BÁO CÁO BẢNG LƯƠNG ĐẠI LÝ
// ============================================================================

interface Bk07ColumnMap {
  dataMonth: number;
  agentCode: number;
  agentName: number;
  seqNo: number;
  category: number;
  description: number;
  paymentMethod: number;
  paymentDate: number;
  refId: number;
  amount: number;
}

const DEFAULT_BK07_COLS: Bk07ColumnMap = {
  dataMonth: 0,
  agentCode: 1,
  agentName: 2,
  seqNo: 3,
  category: 4,
  description: 5,
  paymentMethod: 6,
  paymentDate: 7,
  refId: 8,
  amount: 9,
};

function detectBk07HeaderAndColumns(rows: unknown[][]): {
  dataStartIdx: number;
  cols: Bk07ColumnMap;
} {
  let headerRowIdx = -1;
  const maxScan = Math.min(rows.length, 10);

  for (let i = 0; i < maxScan; i++) {
    const row = rows[i] || [];
    const joined = foldText(row.map((c) => String(c ?? '')).join(' '));
    const score =
      (joined.includes('thang du lieu') ? 2 : 0) +
      (joined.includes('ma tvv') || joined.includes('ma dai ly') ? 2 : 0) +
      (joined.includes('dien giai') ? 2 : 0) +
      (joined.includes('id tham chieu') || joined.includes('tham chieu') ? 1 : 0) +
      (joined.includes('noi dung') ? 1 : 0) +
      (joined.includes('seq') ? 1 : 0);
    if (score >= 4) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx < 0) {
    return { dataStartIdx: Math.min(2, rows.length), cols: { ...DEFAULT_BK07_COLS } };
  }

  const primaryRow = rows[headerRowIdx] || [];
  const upperRow = headerRowIdx > 0 ? rows[headerRowIdx - 1] || [] : [];
  const maxCols = Math.max(primaryRow.length, upperRow.length);

  const combinedHeaders: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const p = foldText(String(primaryRow[c] ?? ''));
    const u = foldText(String(upperRow[c] ?? ''));
    combinedHeaders.push(p || u);
  }

  const findCol = (predicates: Array<(h: string) => boolean>, fallback: number): number => {
    for (const pred of predicates) {
      const idx = combinedHeaders.findIndex((h) => h && pred(h));
      if (idx >= 0) return idx;
    }
    return fallback;
  };

  const cols: Bk07ColumnMap = {
    dataMonth: findCol([(h) => h.includes('thang du lieu'), (h) => h === 'thang'], DEFAULT_BK07_COLS.dataMonth),
    agentCode: findCol(
      [(h) => h.includes('ma tvv'), (h) => h.includes('ma dai ly')],
      DEFAULT_BK07_COLS.agentCode
    ),
    agentName: findCol(
      [(h) => h.includes('ten tvv'), (h) => h.includes('ten dai ly')],
      DEFAULT_BK07_COLS.agentName
    ),
    seqNo: findCol([(h) => h.includes('seq')], DEFAULT_BK07_COLS.seqNo),
    category: findCol([(h) => h.includes('noi dung')], DEFAULT_BK07_COLS.category),
    description: findCol([(h) => h.includes('dien giai')], DEFAULT_BK07_COLS.description),
    paymentMethod: findCol(
      [(h) => h.includes('phuong thuc')],
      DEFAULT_BK07_COLS.paymentMethod
    ),
    paymentDate: findCol([(h) => h.includes('ngay thanh toan')], DEFAULT_BK07_COLS.paymentDate),
    refId: findCol(
      [(h) => h.includes('id tham chieu'), (h) => h.includes('tham chieu')],
      DEFAULT_BK07_COLS.refId
    ),
    amount: findCol(
      [(h) => h.includes('so tien'), (h) => h === 'tien'],
      DEFAULT_BK07_COLS.amount
    ),
  };

  return { dataStartIdx: headerRowIdx + 1, cols };
}

/**
 * Nhận diện chuẩn mã mục BK07 từ `Diễn giải` và `Nội dung`.
 */
export function extractBk07ItemCode(category: string, description = ''): string {
  const combined = `${description} ${category}`;
  const folded = foldText(combined);
  const catFold = foldText(category);

  // 1. Ưu tiên nhận diện mã mục chính thức
  if (/REC[-_\s]?013/i.test(combined)) return 'REC-013';
  if (/\bHOLD2\b/i.test(combined)) return 'HOLD2';
  if (/PAY[-_\s]?100/i.test(combined)) return 'PAY-100';
  if (/CNKH2012000[-_\s]?1/i.test(combined)) return 'CNKH2012000-1';
  if (/BH6\.04[-_\s]?1/i.test(combined)) return 'BH6.04-1';
  if (/\bHH01\b/i.test(combined)) return 'HH01';

  const policyCodeMatch =
    /\b(BH0\.201|BH0\.202|BH0\.204|DN7\.2001|DN7\.2004|DN7\.2008|DN7\.2010|DN7\.2011)\b/i.exec(
      combined
    );
  if (policyCodeMatch) {
    return policyCodeMatch[1].toUpperCase();
  }

  // 2. Fallback theo nhóm nội dung La Mã / từ khóa tiếng Việt
  if (catFold.startsWith('vii.') || folded.includes('ky quy')) return 'REC-013';
  if (catFold.startsWith('viii.') || folded.includes('chua chi') || folded.includes('chua co stk')) {
    return 'HOLD2';
  }
  if (catFold.startsWith('ix.') || folded.includes('thuc nhan')) return 'PAY-100';
  if (catFold.startsWith('vi.') || folded.includes('thue thuc thu') || folded.includes('thue tncn')) {
    return 'CNKH2012000-1';
  }
  if (catFold.startsWith('iii.') || folded.includes('thi dua') || folded.includes('ho tro')) {
    return 'BH6.04-1';
  }
  if (catFold.startsWith('ii.') || folded.includes('thu lao chinh sach')) return 'POLICY';
  if (catFold.startsWith('i.') || folded.includes('hoa hong')) return 'HH01';

  // 3. Mã đầu chuỗi nếu có
  const leading = /^([A-Z0-9][A-Z0-9._-]{1,18})\b/.exec(description.trim());
  return leading ? leading[1].toUpperCase() : 'OTHER';
}

export type Bk07Bucket =
  | 'hh01'
  | 'policy'
  | 'promo'
  | 'tax'
  | 'rec013'
  | 'pay100'
  | 'other';

export function classifyBk07Bucket(rec: Bk07Record): Bk07Bucket {
  const code = rec.itemCode.toUpperCase();
  const catFold = foldText(rec.category);

  if (code === 'HH01') return 'hh01';
  if (code === 'REC-013') return 'rec013';
  if (code === 'PAY-100') return 'pay100';
  if (code === 'CNKH2012000-1') return 'tax';
  if (code === 'BH6.04-1' || catFold.startsWith('iii.')) return 'promo';
  if (
    code === 'POLICY' ||
    /^(?:BH0\.201|BH0\.202|BH0\.204|DN7\.2001|DN7\.2004|DN7\.2008|DN7\.2010|DN7\.2011)$/.test(code) ||
    catFold.startsWith('ii.')
  ) {
    return 'policy';
  }
  return 'other';
}

/**
 * Phân tích mảng dòng dữ liệu BK07 thành danh sách `Bk07Record` đã khử trùng theo
 * `(Tháng dữ liệu + Mã TVV + ID tham chiếu)` (fallback `Seq No + itemCode + amount` nếu `ID tham chiếu` rỗng).
 */
export function parseBk07Rows(
  rows: unknown[][],
  sourceFile?: string
): { records: Bk07Record[]; duplicateCount: number; errors: string[] } {
  const errors: string[] = [];
  const records: Bk07Record[] = [];
  let duplicateCount = 0;

  if (!rows || rows.length === 0) {
    errors.push(`Tệp BK07 "${sourceFile || 'không tên'}" không có dữ liệu.`);
    return { records, duplicateCount, errors };
  }

  const { dataStartIdx, cols } = detectBk07HeaderAndColumns(rows);
  const seenKeys = new Set<string>();
  const fileFallbackPeriod = inferPeriodFromFileName(sourceFile);

  for (let i = dataStartIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;

    const agentCode = normalizeAgentCode(row[cols.agentCode]);
    const firstFold = foldText(String(row[0] ?? ''));
    const codeFold = foldText(agentCode);

    // Dừng đọc ngay khi chạm phần chân trang metadata của SAP Analytics Cloud
    if (
      firstFold.startsWith('thong tin ky thuat') ||
      firstFold.startsWith('bo loc tap hop')
    ) {
      break;
    }

    if (
      !agentCode ||
      firstFold.startsWith('tong') ||
      firstFold === 'total' ||
      codeFold.startsWith('tong')
    ) {
      continue;
    }

    const agentName = String(row[cols.agentName] ?? '').trim() || agentCode;
    const seqNo = String(row[cols.seqNo] ?? '').trim();
    // Bỏ qua dòng tổng hợp cấp 1 / cấp 2 của BK07 (Seq No kết thúc bằng -1 hoặc -2, VD: 202611-10-1, 202611-22-2)
    // Chỉ giữ dòng lá chi tiết (-3) hoặc các dòng không theo cấu trúc phân cấp
    if (/^\d{6}-\d{2}-[12]$/.test(seqNo)) {
      continue;
    }
    const category = String(row[cols.category] ?? '').trim();
    const description = String(row[cols.description] ?? '').trim();
    const paymentMethod = String(row[cols.paymentMethod] ?? '').trim();
    const paymentDate = parseReportDate(row[cols.paymentDate]);
    const refId = String(row[cols.refId] ?? '').trim();
    const amount = parseReportNumber(row[cols.amount]);

    const parsedMonth =
      parseDataMonth(row[cols.dataMonth]) ||
      (paymentDate ? parseDataMonth(paymentDate) : null) ||
      (fileFallbackPeriod
        ? {
            dataMonth: getPeriodKey(fileFallbackPeriod.year, fileFallbackPeriod.month),
            evalYear: fileFallbackPeriod.year,
            evalMonth: fileFallbackPeriod.month,
          }
        : null);

    if (!parsedMonth) {
      errors.push(`BK07 dòng ${i + 1} (${agentCode}): không nhận diện được Tháng dữ liệu.`);
      continue;
    }

    const itemCode = extractBk07ItemCode(category, description);
    const descKey = foldText(description).slice(0, 60);
    const dedupKey = refId
      ? `${parsedMonth.dataMonth}|${agentCode}|${refId.toUpperCase()}|${seqNo}|${itemCode}|${descKey}|${amount}`
      : `${parsedMonth.dataMonth}|${agentCode}|SEQ:${seqNo}|${itemCode}|${descKey}|${amount}`;

    if (seenKeys.has(dedupKey)) {
      duplicateCount += 1;
      continue;
    }
    seenKeys.add(dedupKey);

    records.push({
      dedupKey,
      dataMonth: parsedMonth.dataMonth,
      evalYear: parsedMonth.evalYear,
      evalMonth: parsedMonth.evalMonth,
      agentCode,
      agentName,
      seqNo,
      category,
      description,
      itemCode,
      paymentMethod,
      paymentDate,
      refId,
      amount,
      sourceFile,
    });
  }

  return { records, duplicateCount, errors };
}

export function parseBk07Text(
  csvText: string,
  sourceFile?: string
): { records: Bk07Record[]; duplicateCount: number; errors: string[] } {
  return parseBk07Rows(parseCsvText(csvText), sourceFile);
}

export async function parseBk07File(
  file: File
): Promise<{ records: Bk07Record[]; duplicateCount: number; errors: string[] }> {
  try {
    const rows = await readTabularFileToRows(file);
    return parseBk07Rows(rows, file.name);
  } catch (err) {
    return {
      records: [],
      duplicateCount: 0,
      errors: [err instanceof Error ? err.message : `Lỗi đọc tệp BK07 "${file.name}".`],
    };
  }
}

// ============================================================================
// 4. TỔNG HỢP LỊCH SỬ & PREVIEW ĐỒNG BỘ
// ============================================================================

/**
 * Tổng hợp lịch sử BC02 & BK07 theo từng mã đại lý (key = `agentCode` in hoa):
 * - Tổng ký quỹ `REC-013` đã trích & cờ `isDepositCompleted`
 * - Doanh số BC02 theo tháng (`effectiveCount`, `rejectedCount`, `ip`, `fyp`, `afyp`)
 * - Chi trả BK07 theo tháng (`hh01`, `policy`, `promo`, `tax`, `rec013`, `pay100`)
 */
export function computeTvvHistorySummaries(
  state: SystemState
): Record<string, TvvHistorySummary> {
  const bc02Records = state.bc02Records || [];
  const bk07Records = state.bk07Records || [];
  const map: Record<string, TvvHistorySummary> = {};

  const ensureAgent = (rawCode: string, fallbackName: string): TvvHistorySummary => {
    const code = normalizeAgentCode(rawCode);
    if (!map[code]) {
      map[code] = {
        agentCode: code,
        agentName: fallbackName || code,
        totalDepositPaidBK07: 0,
        isDepositCompleted: false,
        totalCommissionHH01: 0,
        totalPolicyBonus: 0,
        totalPromoBonus: 0,
        totalTax: 0,
        totalNetPaid: 0,
        monthlyBc02: {},
        monthlyBk07: {},
      };
    } else if (fallbackName && map[code].agentName === code) {
      map[code].agentName = fallbackName;
    }
    return map[code];
  };

  for (const tvv of state.tvvs) {
    ensureAgent(tvv.agentCode, tvv.name);
  }

  for (const r of bc02Records) {
    const entry = ensureAgent(r.agentCode, r.agentName);
    const period = getPeriodKey(r.evalYear, r.evalMonth);
    if (!entry.monthlyBc02[period]) {
      entry.monthlyBc02[period] = {
        effectiveCount: 0,
        rejectedCount: 0,
        ip: 0,
        fyp: 0,
        afyp: 0,
      };
    }
    const bucket = entry.monthlyBc02[period];
    if (r.isEffective) {
      bucket.effectiveCount += 1;
      bucket.ip += r.ip;
      bucket.fyp += r.invoicePremium > 0 ? r.invoicePremium : r.ip;
      bucket.afyp += r.afyp > 0 ? r.afyp : r.ip;
    } else {
      bucket.rejectedCount += 1;
    }
  }

  for (const r of bk07Records) {
    const entry = ensureAgent(r.agentCode, r.agentName);
    const period = r.dataMonth;
    if (!entry.monthlyBk07[period]) {
      entry.monthlyBk07[period] = {
        hh01: 0,
        policy: 0,
        promo: 0,
        tax: 0,
        rec013: 0,
        pay100: 0,
      };
    }
    const bucket = entry.monthlyBk07[period];
    const kind = classifyBk07Bucket(r);
    const absAmt = Math.abs(r.amount);

    if (kind === 'hh01') {
      bucket.hh01 += r.amount;
      entry.totalCommissionHH01 += r.amount;
    } else if (kind === 'policy') {
      bucket.policy += r.amount;
      entry.totalPolicyBonus += r.amount;
    } else if (kind === 'promo') {
      bucket.promo += r.amount;
      entry.totalPromoBonus += r.amount;
    } else if (kind === 'tax') {
      bucket.tax += absAmt;
      entry.totalTax += absAmt;
    } else if (kind === 'rec013') {
      bucket.rec013 += absAmt;
      entry.totalDepositPaidBK07 += absAmt;
    } else if (kind === 'pay100') {
      bucket.pay100 += r.amount;
      entry.totalNetPaid += r.amount;
    }
  }

  for (const entry of Object.values(map)) {
    entry.isDepositCompleted = entry.totalDepositPaidBK07 >= MAX_TVV_DEPOSIT;
  }

  return map;
}

/**
 * Xây dựng kết quả Xem trước (`BvntImportPreview`) từ các lô BC02 & BK07 đã đọc,
 * đối chiếu trùng lặp với cả bên trong đợt nhập lẫn dữ liệu lịch sử đang có trong `currentState`.
 */
export function buildBvntImportPreview(
  bc02Batches: Array<{ records: Bc02Record[]; duplicateCount: number; errors: string[] }>,
  bk07Batches: Array<{ records: Bk07Record[]; duplicateCount: number; errors: string[] }>,
  currentState: SystemState
): BvntImportPreview {
  const errors: string[] = [];
  let duplicateRowsSkipped = 0;

  // Khử trùng lặp BC02 (gồm cả đối chiếu với state hiện có)
  const existingGycSet = new Set(
    (currentState.bc02Records || []).map((r) => r.gycNumber.trim().toUpperCase())
  );
  const batchGycSet = new Set<string>();
  const uniqueBc02: Bc02Record[] = [];
  let bc02TotalRows = 0;

  for (const batch of bc02Batches) {
    errors.push(...batch.errors);
    duplicateRowsSkipped += batch.duplicateCount;
    bc02TotalRows += batch.records.length + batch.duplicateCount;
    for (const r of batch.records) {
      const key = r.gycNumber.trim().toUpperCase();
      if (batchGycSet.has(key) || existingGycSet.has(key)) {
        duplicateRowsSkipped += 1;
        continue;
      }
      batchGycSet.add(key);
      uniqueBc02.push(r);
    }
  }

  // Khử trùng lặp BK07 (gồm cả đối chiếu với state hiện có)
  const existingBk07Set = new Set(
    (currentState.bk07Records || []).map((r) => r.dedupKey)
  );
  const batchBk07Set = new Set<string>();
  const uniqueBk07: Bk07Record[] = [];
  let bk07TotalRows = 0;

  for (const batch of bk07Batches) {
    errors.push(...batch.errors);
    duplicateRowsSkipped += batch.duplicateCount;
    bk07TotalRows += batch.records.length + batch.duplicateCount;
    for (const r of batch.records) {
      if (batchBk07Set.has(r.dedupKey) || existingBk07Set.has(r.dedupKey)) {
        duplicateRowsSkipped += 1;
        continue;
      }
      batchBk07Set.add(r.dedupKey);
      uniqueBk07.push(r);
    }
  }

  const effectiveContractsCount = uniqueBc02.filter((r) => r.isEffective).length;
  const rejectedContractsCount = uniqueBc02.filter((r) => !r.isEffective).length;

  const existingCodes = new Set([
    normalizeAgentCode(currentState.bm.agentCode),
    ...currentState.ums.map((u) => normalizeAgentCode(u.agentCode)),
    ...currentState.pums.map((p) => normalizeAgentCode(p.agentCode)),
    ...currentState.tvvs.map((t) => normalizeAgentCode(t.agentCode)),
  ]);
  const matchedCodes = new Set<string>();
  const newTvvMap = new Map<string, NewTvvFromImport>();

  for (const r of uniqueBc02) {
    const code = normalizeAgentCode(r.agentCode);
    if (existingCodes.has(code)) {
      matchedCodes.add(code);
    } else {
      const cur = newTvvMap.get(code);
      if (cur) {
        if (r.isEffective) {
          cur.effectiveCount += 1;
          cur.totalIP += r.ip;
        }
        if (!cur.groupName && r.groupName) cur.groupName = r.groupName;
      } else {
        newTvvMap.set(code, {
          agentCode: code,
          agentName: r.agentName || code,
          groupName: r.groupName || '',
          effectiveCount: r.isEffective ? 1 : 0,
          totalIP: r.isEffective ? r.ip : 0,
        });
      }
    }
  }

  for (const r of uniqueBk07) {
    const code = normalizeAgentCode(r.agentCode);
    if (existingCodes.has(code)) {
      matchedCodes.add(code);
    } else if (!newTvvMap.has(code)) {
      newTvvMap.set(code, {
        agentCode: code,
        agentName: r.agentName || code,
        groupName: '',
        effectiveCount: 0,
        totalIP: 0,
      });
    }
  }

  const totalRec013Amount = uniqueBk07
    .filter((r) => classifyBk07Bucket(r) === 'rec013')
    .reduce((s, r) => s + Math.abs(r.amount), 0);

  const periodSet = new Set<string>();
  for (const r of uniqueBc02) periodSet.add(getPeriodKey(r.evalYear, r.evalMonth));
  for (const r of uniqueBk07) periodSet.add(r.dataMonth);

  return {
    totalRowsRead: bc02TotalRows + bk07TotalRows,
    bc02TotalRows,
    bk07TotalRows,
    effectiveContractsCount,
    rejectedContractsCount,
    duplicateRowsSkipped,
    matchedTvvCount: matchedCodes.size,
    newTvvsDetected: Array.from(newTvvMap.values()),
    totalRec013Amount,
    bc02Records: uniqueBc02,
    bk07Records: uniqueBk07,
    detectedPeriods: Array.from(periodSet).sort(),
    errors,
  };
}

/**
 * Đọc nhiều tệp BC02 và BK07 (`.csv` UTF-8/BOM hoặc `.xlsx`) cùng lúc và trả về bản Xem trước `BvntImportPreview`.
 */
export async function previewBvntReports(
  bc02Files: File[],
  bk07Files: File[],
  currentState: SystemState
): Promise<BvntImportPreview> {
  const [bc02Batches, bk07Batches] = await Promise.all([
    Promise.all(bc02Files.map((f) => parseBc02File(f))),
    Promise.all(bk07Files.map((f) => parseBk07File(f))),
  ]);
  return buildBvntImportPreview(bc02Batches, bk07Batches, currentState);
}

// ============================================================================
// 5. ĐỒNG BỘ DỮ LIỆU BC02 & BK07 VÀO HỆ THỐNG & CHUYỂN KỲ DỰ BÁO
// ============================================================================

function bc02RecordToContract(rec: Bc02Record, _commissionRate?: number): Contract {
  const fyp = rec.invoicePremium > 0 ? rec.invoicePremium : rec.ip;
  const afyp = rec.afyp > 0 ? rec.afyp : rec.ip;
  const split = calcDefaultPremiumSplit(rec.ip);
  const isCancelled = Boolean(rec.status && rec.status.trim().toLowerCase() !== 'có hiệu lực');
  return {
    id: `bc02_${rec.gycNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    gycNumber: rec.gycNumber,
    policyNumber: rec.policyNumber || rec.gycNumber,
    customerName: rec.policyHolder || rec.insuredName || 'Khách hàng BC02',
    insuredName: rec.insuredName || rec.policyHolder || undefined,
    productName: rec.productName || undefined,
    paymentFrequency: rec.paymentFrequency || undefined,
    sumAssured: rec.sumAssured || undefined,
    status: rec.status || 'Có hiệu lực',
    groupName: rec.groupName || undefined,
    sourceFile: rec.sourceFile || 'BC02',
    mainPremium: split.mainPremium,
    riderPremium: split.riderPremium,
    mainRate: split.mainRate,
    riderRate: split.riderRate,
    planStatus: 'issued',
    ip: rec.ip,
    fyp,
    afyp,
    commissionRate: isCancelled ? 0 : split.avgRate,
    totalPremium: rec.invoicePremium > 0 ? rec.invoicePremium : afyp,
    submitDate: rec.submitDate,
    issueDate: rec.issueDate || rec.submitDate,
  };
}

/**
 * Đồng bộ trạng thái các TVV (HĐ "Có hiệu lực" kỳ đang xét, `prevMonthIP`, `activePrevMonth`,
 * `stagePriorIP`, `quarterPriorFYP`, `quarterPriorFYC`, `depositPaidPreviously` từ `REC-013`)
 * theo kỳ `(evalYear, evalMonth)` dựa trên lịch sử `bc02Records` & `bk07Records`.
 */
export function syncStateWithImportedHistoryForPeriod(
  state: SystemState,
  evalYear: number,
  evalMonth: number
): SystemState {
  const bc02Records = state.bc02Records || [];
  const bk07Records = state.bk07Records || [];

  const nextSettings = {
    ...state.settings,
    evalYear,
    evalMonth,
  };

  if (bc02Records.length === 0 && bk07Records.length === 0) {
    return { ...state, settings: nextSettings };
  }

  const summaries = computeTvvHistorySummaries(state);
  const currentPeriod = getPeriodKey(evalYear, evalMonth);
  const prev = stepPeriod(evalYear, evalMonth, -1);
  const prevPeriod = getPeriodKey(prev.year, prev.month);

  const bc02PeriodsSet = new Set(bc02Records.map((r) => getPeriodKey(r.evalYear, r.evalMonth)));
  const bk07PeriodsSet = new Set(bk07Records.map((r) => r.dataMonth));
  const hasBc02ForCurrentPeriod = bc02PeriodsSet.has(currentPeriod);
  const hasBc02ForPrevPeriod = bc02PeriodsSet.has(prevPeriod);

  // Các tháng trước cùng Quý với (evalYear, evalMonth)
  const qStartMonth = Math.floor((evalMonth - 1) / 3) * 3 + 1;
  const priorQuarterPeriods: string[] = [];
  for (let m = qStartMonth; m < evalMonth; m++) {
    priorQuarterPeriods.push(getPeriodKey(evalYear, m));
  }
  const hasAnyPriorQuarterData = priorQuarterPeriods.some(
    (p) => bc02PeriodsSet.has(p) || bk07PeriodsSet.has(p)
  );

  // Gom HĐ BC02 "Có hiệu lực" kỳ hiện tại theo agentCode
  const currentPeriodBc02ByCode = new Map<string, Bc02Record[]>();
  for (const r of bc02Records) {
    if (!r.isEffective) continue;
    if (r.evalYear !== evalYear || r.evalMonth !== evalMonth) continue;
    const code = normalizeAgentCode(r.agentCode);
    const list = currentPeriodBc02ByCode.get(code) || [];
    list.push(r);
    currentPeriodBc02ByCode.set(code, list);
  }

  const updatedTvvs: AgentTVV[] = state.tvvs.map((tvv) => {
    const code = normalizeAgentCode(tvv.agentCode);
    const summary = summaries[code];
    const effectiveRate = 25;

    // 1. Hợp đồng của kỳ đang xét:
    //    - Nếu đã nạp BC02 của kỳ này: dùng đúng HĐ "Có hiệu lực" BC02 kỳ này + giữ các HĐ nhập tay thuộc kỳ này.
    //    - Nếu chưa có BC02 cho kỳ này (vd dự báo tháng mới): giữ các HĐ nhập tay, bỏ HĐ BC02 của tháng cũ.
    let nextContracts = tvv.contracts;
    if (hasBc02ForCurrentPeriod) {
      const importedForPeriod = (currentPeriodBc02ByCode.get(code) || []).map((r) =>
        bc02RecordToContract(r, effectiveRate)
      );
      const importedGycSet = new Set(
        importedForPeriod.map((c) => (c.gycNumber || '').toUpperCase()).filter(Boolean)
      );
      const manualCurrentMonth = tvv.contracts.filter((c) => {
        if (c.gycNumber || c.sourceFile) return false;
        const p = parseISODateParts(c.submitDate);
        return p && p.year === evalYear && p.month === evalMonth && !importedGycSet.has((c.gycNumber || '').toUpperCase());
      });
      nextContracts = [...importedForPeriod, ...manualCurrentMonth];
    } else {
      const filteredManual = tvv.contracts.filter((c) => {
        if (!c.gycNumber && !c.sourceFile) return true;
        const p = parseISODateParts(c.submitDate);
        return Boolean(p && p.year === evalYear && p.month === evalMonth);
      });
      nextContracts = filteredManual;
    }

    // 2. Doanh số & trạng thái hoạt động tháng liền trước (T-1)
    let nextPrevMonthIP = tvv.prevMonthIP;
    let nextActivePrevMonth = tvv.activePrevMonth;
    if (hasBc02ForPrevPeriod) {
      const prevStats = summary?.monthlyBc02[prevPeriod];
      nextPrevMonthIP = prevStats?.ip ?? 0;
      nextActivePrevMonth = nextPrevMonthIP >= 3_000_000;
    }

    // 3. Lũy kế Chặng 3 tháng (các tháng trước trong cùng chặng của TVVm)
    let nextStagePriorIP = tvv.stagePriorIP;
    const tenureMonth = calcTenureMonth(tvv.startDate, evalYear, evalMonth);
    if (tenureMonth >= 1 && tenureMonth <= 12) {
      const posInStage = (tenureMonth - 1) % 3;
      if (posInStage === 0) {
        nextStagePriorIP = 0;
      } else {
        const priorStagePeriods: string[] = [];
        for (let step = 1; step <= posInStage; step++) {
          const p = stepPeriod(evalYear, evalMonth, -step);
          priorStagePeriods.push(getPeriodKey(p.year, p.month));
        }
        if (priorStagePeriods.some((p) => bc02PeriodsSet.has(p))) {
          nextStagePriorIP = priorStagePeriods.reduce(
            (s, p) => s + (summary?.monthlyBc02[p]?.ip ?? 0),
            0
          );
        }
      }
    }

    // 4. Lũy kế Quý hiện tại (các tháng trước cùng quý)
    let nextQuarterPriorFYP = tvv.quarterPriorFYP;
    let nextQuarterPriorFYC = tvv.quarterPriorFYC;
    if (evalMonth === qStartMonth) {
      nextQuarterPriorFYP = 0;
      nextQuarterPriorFYC = 0;
    } else if (hasAnyPriorQuarterData) {
      nextQuarterPriorFYP = priorQuarterPeriods.reduce(
        (s, p) => s + (summary?.monthlyBc02[p]?.fyp ?? 0),
        0
      );
      nextQuarterPriorFYC = priorQuarterPeriods.reduce((s, p) => {
        const bkHh01 = summary?.monthlyBk07[p]?.hh01 ?? 0;
        if (bkHh01 > 0) return s + bkHh01;
        const bcFyp = summary?.monthlyBc02[p]?.fyp ?? 0;
        return s + Math.round((bcFyp * effectiveRate) / 100);
      }, 0);
    }

    // 5. Lũy kế Ký quỹ đã trích (REC-013) từ BK07 tính đến kỳ đang xét (kẹp trần 2.000.000 đ)
    let nextDepositPaid = tvv.depositPaidPreviously;
    if (summary) {
      const rec013UpToPeriod = Object.entries(summary.monthlyBk07)
        .filter(([period]) => period <= currentPeriod)
        .reduce((s, [, m]) => s + m.rec013, 0);
      if (rec013UpToPeriod > 0) {
        nextDepositPaid = Math.min(MAX_TVV_DEPOSIT, rec013UpToPeriod);
      }
    }

    return {
      ...tvv,
      contracts: nextContracts,
      prevMonthIP: nextPrevMonthIP,
      activePrevMonth: nextActivePrevMonth,
      stagePriorIP: nextStagePriorIP,
      quarterPriorFYP: nextQuarterPriorFYP,
      quarterPriorFYC: nextQuarterPriorFYC,
      depositPaidPreviously: nextDepositPaid,
    };
  });

  // Đồng bộ hợp đồng cá nhân của PUM & UM nếu có trong BC02 kỳ đang xét (vd PUM Phạm Thị Thu Thủy)
  const syncManagerPersonalContracts = (existing: Contract[] | undefined, code: string): Contract[] => {
    const baseList = existing || [];
    if (!hasBc02ForCurrentPeriod) {
      return baseList.filter((c) => !c.gycNumber && !c.sourceFile);
    }
    const importedForPeriod = (currentPeriodBc02ByCode.get(code) || []).map((r) =>
      bc02RecordToContract(r)
    );
    const importedGycSet = new Set(
      importedForPeriod.map((c) => (c.gycNumber || '').toUpperCase()).filter(Boolean)
    );
    const manualCurrentMonth = baseList.filter((c) => {
      if (c.gycNumber || c.sourceFile) return false;
      const p = parseISODateParts(c.submitDate);
      return p && p.year === evalYear && p.month === evalMonth && !importedGycSet.has((c.gycNumber || '').toUpperCase());
    });
    return [...importedForPeriod, ...manualCurrentMonth];
  };

  const updatedPums = state.pums.map((p) => ({
    ...p,
    personalContracts: syncManagerPersonalContracts(
      p.personalContracts,
      normalizeAgentCode(p.agentCode)
    ),
  }));

  const updatedUms = state.ums.map((u) => ({
    ...u,
    personalContracts: syncManagerPersonalContracts(
      u.personalContracts,
      normalizeAgentCode(u.agentCode)
    ),
  }));

  return {
    ...state,
    settings: nextSettings,
    tvvs: updatedTvvs,
    pums: updatedPums,
    ums: updatedUms,
  };
}

/**
 * Áp dụng bản xem trước BC02 & BK07 đã xác nhận vào `SystemState`:
 * - Hợp nhất `bc02Records` (khử trùng `SỐ GYC`) & `bk07Records` (khử trùng `dedupKey`).
 * - Tự tạo `AgentTVV` mới nếu chưa có mã và tự gán vào UM khớp `TÊN NHÓM` (hoặc tạo UM mới gắn vào `bm.indirectUmIds`).
 * - Đồng bộ ký quỹ `REC-013` và lịch sử doanh số theo kỳ đang xét.
 */
export function applyBvntReportsToState(
  state: SystemState,
  preview: BvntImportPreview
): SystemState {
  const cloned: SystemState = JSON.parse(JSON.stringify(state));

  // 1. Hợp nhất BC02 (khử trùng gycNumber)
  const bc02Map = new Map<string, Bc02Record>();
  for (const r of cloned.bc02Records || []) {
    bc02Map.set(r.gycNumber.trim().toUpperCase(), r);
  }
  for (const r of preview.bc02Records) {
    const key = r.gycNumber.trim().toUpperCase();
    if (!bc02Map.has(key)) {
      bc02Map.set(key, r);
    }
  }
  cloned.bc02Records = Array.from(bc02Map.values());

  // 2. Hợp nhất BK07 (khử trùng dedupKey)
  const bk07Map = new Map<string, Bk07Record>();
  for (const r of cloned.bk07Records || []) {
    bk07Map.set(r.dedupKey, r);
  }
  for (const r of preview.bk07Records) {
    if (!bk07Map.has(r.dedupKey)) {
      bk07Map.set(r.dedupKey, r);
    }
  }
  cloned.bk07Records = Array.from(bk07Map.values());

  // 3. Tự tạo TVV mới (nếu agentCode chưa tồn tại trong BM/UM/PUM/TVV) và gán vào UM/PUM khớp theo TÊN NHÓM
  const existingCodeToTvv = new Map<string, AgentTVV>();
  for (const t of cloned.tvvs) {
    existingCodeToTvv.set(normalizeAgentCode(t.agentCode), t);
  }
  const existingManagerCodes = new Set<string>([
    normalizeAgentCode(cloned.bm.agentCode),
    ...cloned.ums.map((u) => normalizeAgentCode(u.agentCode)),
    ...cloned.pums.map((p) => normalizeAgentCode(p.agentCode)),
  ]);

  // Tìm ngày bắt đầu sớm nhất & tên nhóm cho mỗi mã đại lý từ dữ liệu nhập
  const metaByCode = new Map<
    string,
    { agentName: string; groupName: string; earliestDate: string }
  >();
  for (const r of cloned.bc02Records) {
    const code = normalizeAgentCode(r.agentCode);
    const cur = metaByCode.get(code);
    const d = r.submitDate || `${r.evalYear}-${pad2(r.evalMonth)}-01`;
    if (!cur) {
      metaByCode.set(code, {
        agentName: r.agentName || code,
        groupName: r.groupName || '',
        earliestDate: d,
      });
    } else {
      if (d && d < cur.earliestDate) cur.earliestDate = d;
      if (!cur.groupName && r.groupName) cur.groupName = r.groupName;
      if (cur.agentName === code && r.agentName) cur.agentName = r.agentName;
    }
  }
  for (const r of cloned.bk07Records) {
    const code = normalizeAgentCode(r.agentCode);
    const d = `${r.evalYear}-${pad2(r.evalMonth)}-01`;
    const cur = metaByCode.get(code);
    if (!cur) {
      metaByCode.set(code, {
        agentName: r.agentName || code,
        groupName: '',
        earliestDate: d,
      });
    } else {
      if (d < cur.earliestDate) cur.earliestDate = d;
      if (cur.agentName === code && r.agentName) cur.agentName = r.agentName;
    }
  }

  const findOrCreateTargetUm = (groupName: string, startDate: string): ManagerUM | null => {
    const cleanGroup = groupName.trim();
    if (!cleanGroup) return null;
    const normGroup = normalizeNameKey(cleanGroup);

    // Khớp UM hiện có theo tên đầy đủ hoặc tên nhóm đã chuẩn hóa
    const matchedUm = cloned.ums.find((u) => {
      const normUm = normalizeNameKey(u.name);
      return (
        normUm === normGroup ||
        (normUm.length >= 4 && (normGroup.includes(normUm) || normUm.includes(normGroup)))
      );
    });
    if (matchedUm) return matchedUm;

    // Tạo UM mới theo TÊN NHÓM và gắn vào Ban (bm.indirectUmIds)
    const newUm: ManagerUM = {
      id: generateId('um_imp'),
      name: cleanGroup,
      agentCode: `UM-${cloned.ums.length + 1}`,
      startDate,
      roleEffectiveDate: startDate,
      managerType: 'internal',
      pumIds: [],
      directTvvIds: [],
      personalContracts: [],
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
    cloned.ums.push(newUm);
    if (!cloned.bm.indirectUmIds.includes(newUm.id)) {
      cloned.bm.indirectUmIds.push(newUm.id);
    }
    return newUm;
  };

  for (const [code, meta] of metaByCode.entries()) {
    if (existingCodeToTvv.has(code) || existingManagerCodes.has(code)) continue;

    // Thử khớp PUM nếu groupName khớp tên PUM
    const normGroup = normalizeNameKey(meta.groupName);
    const matchedPum = normGroup
      ? cloned.pums.find((p) => {
          const np = normalizeNameKey(p.name);
          return np === normGroup || (np.length >= 4 && normGroup.includes(np));
        })
      : undefined;

    const targetUm = matchedPum ? null : findOrCreateTargetUm(meta.groupName, meta.earliestDate);
    const recruiterId = matchedPum?.id || targetUm?.id || cloned.bm.id;

    const newTvv: AgentTVV = {
      id: generateId('tvv_imp'),
      name: meta.agentName,
      agentCode: code,
      startDate: meta.earliestDate || `${cloned.settings.evalYear}-${pad2(cloned.settings.evalMonth)}-01`,
      recruiterId,
      completedAS1: true,
      activePrevMonth: false,
      isRehired: false,
      depositTarget: MAX_TVV_DEPOSIT,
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
    };

    cloned.tvvs.push(newTvv);
    existingCodeToTvv.set(code, newTvv);

    if (matchedPum) {
      matchedPum.tvvIds.push(newTvv.id);
    } else if (targetUm) {
      targetUm.directTvvIds.push(newTvv.id);
    } else {
      cloned.bm.directTvvIds.push(newTvv.id);
    }
  }

  // 4. Đồng bộ lịch sử & hợp đồng theo kỳ hiện tại (bao gồm REC-013, HH bình quân, prevMonthIP, Chặng, Quý)
  return syncStateWithImportedHistoryForPeriod(
    cloned,
    cloned.settings.evalYear,
    cloned.settings.evalMonth
  );
}

/**
 * Chuyển sang Dự báo tháng tiếp theo (T+1):
 * - Chốt lũy kế ký quỹ TVV (kết hợp cả thực tế BK07 REC-013 và mức cấn trừ kỳ hiện tại).
 * - Đẩy tổng IP kỳ hiện tại thành `prevMonthIP` và `activePrevMonth` (>= 3trđ).
 * - Cộng dồn vào `stagePriorIP` (nếu còn trong cùng Chặng 3T) và `quarterPriorFYP` / `quarterPriorFYC` (nếu cùng Quý).
 * - Đồng bộ BC02 nếu tháng T+1 đã có dữ liệu nhập.
 */
export function transitionToNextMonthForecast(state: SystemState): SystemState {
  const srcYear = state.settings.evalYear;
  const srcMonth = state.settings.evalMonth;
  const { year: dstYear, month: dstMonth } = stepPeriod(srcYear, srcMonth, 1);
  const sameQuarter =
    dstYear === srcYear && Math.floor((dstMonth - 1) / 3) === Math.floor((srcMonth - 1) / 3);

  const currEval = evaluateSystem(state);
  const summaries = computeTvvHistorySummaries(state);
  const cloned: SystemState = JSON.parse(JSON.stringify(state));

  const dstPeriod = getPeriodKey(dstYear, dstMonth);
  const hasBc02ForDst = (cloned.bc02Records || []).some(
    (r) => getPeriodKey(r.evalYear, r.evalMonth) === dstPeriod
  );

  cloned.tvvs = cloned.tvvs.map((tvv) => {
    const res = currEval.tvvMap[tvv.id];
    const summary = summaries[normalizeAgentCode(tvv.agentCode)];

    const depositPaidAfter = Math.min(
      MAX_TVV_DEPOSIT,
      Math.max(
        res?.depositPaidAfterClose ?? tvv.depositPaidPreviously,
        summary?.totalDepositPaidBK07 ?? 0
      )
    );

    const currIP = res?.totalIP ?? 0;
    const currFYP = res?.totalFYP ?? 0;
    const currFYC = res?.fyc ?? 0;

    const nextTenure = calcTenureMonth(tvv.startDate, dstYear, dstMonth);
    let nextStagePriorIP = 0;
    if (nextTenure >= 1 && nextTenure <= 12) {
      nextStagePriorIP = (nextTenure - 1) % 3 === 0 ? 0 : (tvv.stagePriorIP || 0) + currIP;
    }

    const priorHistory = tvv.contractHistory || [];
    const seenHistoryIds = new Set(priorHistory.map((c) => c.id));
    const archivedCurrent = tvv.contracts
      .filter((c) => !seenHistoryIds.has(c.id))
      .map((c) => ({ ...c, planStatus: 'issued' as const }));
    const nextHistory = [...priorHistory, ...archivedCurrent].slice(-120);

    return {
      ...tvv,
      depositPaidPreviously: depositPaidAfter,
      prevMonthIP: currIP,
      activePrevMonth: currIP >= 3_000_000,
      stagePriorIP: nextStagePriorIP,
      quarterPriorFYP: sameQuarter ? (tvv.quarterPriorFYP || 0) + currFYP : 0,
      quarterPriorFYC: sameQuarter ? (tvv.quarterPriorFYC || 0) + currFYC : 0,
      contractHistory: nextHistory,
      // Xóa HĐ tháng cũ để tránh tính trùng vào tháng dự báo mới (nếu tháng T+1 đã có BC02 sẽ nạp lại bên dưới)
      contracts: [],
    };
  });

  // Cập nhật lũy kế quý cho UM và BM
  cloned.ums = cloned.ums.map((um) => {
    const uRes = currEval.umMap[um.id];
    if (!uRes) return um;
    return {
      ...um,
      quarterPriorGroupFYP: sameQuarter ? (um.quarterPriorGroupFYP || 0) + uRes.groupTotalFYP : 0,
      quarterPriorGroupFYC: sameQuarter ? (um.quarterPriorGroupFYC || 0) + uRes.groupFycAdjusted : 0,
      quarterPriorActiveTurns: sameQuarter
        ? (um.quarterPriorActiveTurns || 0) + uRes.groupActiveCount
        : 0,
      quarterPriorDirectNewHDC: sameQuarter
        ? (um.quarterPriorDirectNewHDC || 0) + uRes.directRecruitedNewHdcCount
        : 0,
    };
  });

  const bmRes = currEval.bmResult;
  cloned.bm = {
    ...cloned.bm,
    quarterPriorDivisionFYP: sameQuarter
      ? (cloned.bm.quarterPriorDivisionFYP || 0) + bmRes.divisionTotalFYP
      : 0,
    stagePriorDivisionFYP:
      bmRes.roleMonth > 0 && bmRes.roleMonth % 3 === 0
        ? 0
        : (cloned.bm.stagePriorDivisionFYP || 0) + bmRes.divisionTotalFYP,
  };

  cloned.settings = {
    ...cloned.settings,
    evalYear: dstYear,
    evalMonth: dstMonth,
    lastClosedPeriod: getPeriodKey(srcYear, srcMonth),
  };

  if (hasBc02ForDst) {
    return syncStateWithImportedHistoryForPeriod(cloned, dstYear, dstMonth);
  }

  return cloned;
}

// ============================================================================
// 6. SINH TỆP MẪU BC02 / BK07 CHUẨN BVNT & QUẢN LÝ / XÓA LỊCH SỬ ĐÃ NẠP
// ============================================================================

/**
 * Sinh nội dung CSV mẫu Báo cáo Doanh thu ước tính (BC02) chuẩn 2 dòng tiêu đề BVNT (UTF-8 BOM):
 * bao gồm cả hợp đồng "Có hiệu lực" (số tiền ngoặc kép) và hồ sơ "Từ chối" để kiểm thử bộ lọc.
 */
export function generateSampleBc02Csv(evalYear = 2026, evalMonth = 11): string {
  const mm = pad2(evalMonth);
  const prev = stepPeriod(evalYear, evalMonth, -1);
  const pmm = pad2(prev.month);

  const rows = [
    ',,,,,,,,,,,,Số đo,Số đo,Số đo,Số đo',
    'TÊN NHÓM,MÃ ĐẠI LÝ,TÊN ĐẠI LÝ,SỐ GYC,SỐ HỢP ĐỒNG,BÊN MUA BẢO HIỂM (BMBH),NGƯỜI ĐƯỢC BẢO HIỂM,TÌNH TRẠNG HỒ SƠ,NGÀY THU,NGÀY PHÁT HÀNH,SẢN PHẨM CHÍNH,ĐỊNH KỲ NỘP PHÍ,STBH,IP,PHÍ HÓA ĐƠN,AFYP',
    `Nhóm Lê Thu Trà,D267659201,Lê Minh Đức,GYC-${evalYear}${mm}-001,HD-${evalYear}${mm}-001,Trần Hoàng Nam,Trần Hoàng Nam,Có hiệu lực,05/${mm}/${evalYear},12/${mm}/${evalYear},An Phát Cát Tường,Năm,"600,000,000","25,019,500","25,019,500","25,019,500"`,
    `Nhóm Lê Thu Trà,D267659201,Lê Minh Đức,GYC-${evalYear}${mm}-002,HD-${evalYear}${mm}-002,Lê Thị Hoa,Lê Thị Hoa,Có hiệu lực,18/${mm}/${evalYear},24/${mm}/${evalYear},An Khang Hạnh Phúc,Năm,"450,000,000","18,980,500","18,980,500","24,000,000"`,
    `Nhóm Lê Thu Trà,D267659201,Lê Minh Đức,GYC-${evalYear}${mm}-003,,Phạm Thanh Tùng,Phạm Thanh Tùng,Từ chối,19/${mm}/${evalYear},,An Phát Cát Tường,Năm,"300,000,000","15,000,000","15,000,000","15,000,000"`,
    `Nhóm Nguyễn Trung Đức,D267716926,Nguyễn Văn Cường,GYC-${prev.year}${pmm}-101,HD-${prev.year}${pmm}-101,Đỗ Minh Quân,Đỗ Minh Quân,Có hiệu lực,14/${pmm}/${prev.year},19/${pmm}/${prev.year},An Phát Cát Tường,Năm,"400,000,000","20,000,000","20,000,000","20,000,000"`,
  ];

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

/**
 * Sinh nội dung CSV mẫu Báo cáo Bảng lương đại lý (BK07) chuẩn 2 dòng tiêu đề BVNT (UTF-8 BOM):
 * gồm đầy đủ HH01, BH0.201, BH6.04-1, CNKH2012000-1, REC-013, HOLD2 và PAY-100.
 */
export function generateSampleBk07Csv(evalYear = 2026, evalMonth = 11): string {
  const mm = pad2(evalMonth);
  const payDateObj = stepPeriod(evalYear, evalMonth, 1);
  const payDate = `05/${pad2(payDateObj.month)}/${payDateObj.year}`;

  const rows = [
    ',,,,,,,,Số đo,Số tiền',
    'Tháng dữ liệu,Mã TVV,Tên TVV,Seq No,Nội dung,Diễn giải,Phương thức thanh toán,Ngày thanh toán,ID tham chiếu,Số tiền',
    `${mm}/${evalYear},D267659201,Lê Minh Đức,1,I. Hoa hồng,HH01 - Hoa hồng năm 1,Chuyển khoản,${payDate},REF-${evalYear}${mm}-HH01,"15,400,000"`,
    `${mm}/${evalYear},D267659201,Lê Minh Đức,2,II. Thù lao chính sách,BH0.201 - Thưởng Tháng TVV mới,Chuyển khoản,${payDate},REF-${evalYear}${mm}-BH0201,"3,000,000"`,
    `${mm}/${evalYear},D267659201,Lê Minh Đức,3,III. Thi đua/hỗ trợ -Tổng công ty,BH6.04-1 - Thưởng thi đua ngắn hạn,Chuyển khoản,${payDate},REF-${evalYear}${mm}-BH604,"4,000,000"`,
    `${mm}/${evalYear},D267659201,Lê Minh Đức,4,VII. Thực thu các khoản thu khác,REC-013 - Trích ký quỹ đại lý,Khấu trừ,${payDate},REF-${evalYear}${mm}-REC013,"-800,000"`,
    `${mm}/${evalYear},D267659201,Lê Minh Đức,5,IX. Thực nhận,PAY-100 - Thực chi ngân hàng,Chuyển khoản,${payDate},REF-${evalYear}${mm}-PAY100,"21,600,000"`,
    `${mm}/${evalYear},D267716926,Nguyễn Văn Cường,1,I. Hoa hồng,HH01 - Hoa hồng năm 1,Tạm giữ,${payDate},REF-${evalYear}${mm}-C-HH01,"6,500,000"`,
    `${mm}/${evalYear},D267716926,Nguyễn Văn Cường,2,VI. Thuế thực thu,CNKH2012000-1 - Thuế TNCN,Khấu trừ,${payDate},REF-${evalYear}${mm}-C-TAX,"-650,000"`,
    `${mm}/${evalYear},D267716926,Nguyễn Văn Cường,3,VIII. Chưa chi,HOLD2 - Tạm giữ chưa có STK ngân hàng,Tạm giữ,${payDate},REF-${evalYear}${mm}-C-HOLD2,"5,850,000"`,
  ];

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

/**
 * Xóa dữ liệu lịch sử BC02 / BK07 theo 1 kỳ (`YYYY-MM`) hoặc xóa toàn bộ,
 * gỡ các hợp đồng phát sinh từ BC02 bị xóa nhưng vẫn bảo toàn TVV/PUM/UM/BM/Memo và HĐ nhập tay.
 */
export function removeImportedHistoryFromState(
  state: SystemState,
  targetPeriod?: string
): SystemState {
  const cloned: SystemState = JSON.parse(JSON.stringify(state));

  const nextBc02 = targetPeriod
    ? (cloned.bc02Records || []).filter(
        (r) => getPeriodKey(r.evalYear, r.evalMonth) !== targetPeriod
      )
    : [];
  const nextBk07 = targetPeriod
    ? (cloned.bk07Records || []).filter((r) => r.dataMonth !== targetPeriod)
    : [];

  cloned.bc02Records = nextBc02;
  cloned.bk07Records = nextBk07;

  const remainingEffectiveGycSet = new Set(
    nextBc02
      .filter((r) => r.isEffective)
      .map((r) => r.gycNumber.trim().toUpperCase())
      .filter(Boolean)
  );

  const filterKeptContracts = (list: Contract[] | undefined): Contract[] =>
    (list || []).filter((c) => {
      const isImported = Boolean(c.gycNumber || c.sourceFile || c.id.startsWith('bc02_'));
      if (!isImported) return true;
      if (!targetPeriod) return false;
      const gycKey = (c.gycNumber || '').trim().toUpperCase();
      if (gycKey && !remainingEffectiveGycSet.has(gycKey)) return false;
      const parts = parseISODateParts(c.submitDate);
      if (parts && getPeriodKey(parts.year, parts.month) === targetPeriod) return false;
      return remainingEffectiveGycSet.size > 0;
    });

  cloned.tvvs = cloned.tvvs.map((tvv) => ({
    ...tvv,
    contracts: filterKeptContracts(tvv.contracts),
    contractHistory: filterKeptContracts(tvv.contractHistory),
    depositPaidPreviously: !targetPeriod ? 0 : tvv.depositPaidPreviously,
  }));

  cloned.pums = cloned.pums.map((p) => ({
    ...p,
    personalContracts: filterKeptContracts(p.personalContracts),
  }));

  cloned.ums = cloned.ums.map((u) => ({
    ...u,
    personalContracts: filterKeptContracts(u.personalContracts),
  }));

  if (nextBc02.length > 0 || nextBk07.length > 0) {
    return syncStateWithImportedHistoryForPeriod(
      cloned,
      cloned.settings.evalYear,
      cloned.settings.evalMonth
    );
  }

  return cloned;
}
