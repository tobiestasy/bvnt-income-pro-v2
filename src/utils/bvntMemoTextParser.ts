import {
  DivisionDualConfig,
  DivisionForceTier,
  ForceDevPerTvvConfig,
  ForceDevPerTvvTier,
  HeritageContractTier,
  HeritageMemoConfig,
  MemoConditionType,
  MemoProgram,
  MemoTargetRole,
  MemoTier,
  RecruitmentDriveConfig,
} from '../types/bvnt';
import { formatDateVN, formatMillion, formatShortVND, generateId } from './format';

/**
 * Bộ phân tích văn bản công văn thi đua Bảo Việt Nhân Thọ (BVNT) 100% Offline:
 * - Tự động bóc tách số công văn, tên chương trình, thời gian áp dụng, hạn phát hành HĐ (maxIssueDate),
 *   làm tròn ngàn đồng, trần thưởng tối đa, điều kiện PĐT/AFYP tối thiểu mỗi HĐ, đối tượng áp dụng.
 * - Nhận diện chính xác các cấu trúc công văn thực tế của BVNT (Nhấn ga khởi động, Tiếp đà về đích,
 *   Đồng lòng tạo kỳ tích TVV / TN+TB nhóm trực tiếp / TB, Tuyển dụng & Thúc đẩy TVVm, Thủ lĩnh dẫn đường...)
 *   và đọc ĐỘNG toàn bộ ngưỡng & mức thưởng từ nội dung văn bản (không hardcode số liệu Tháng 11),
 *   đảm bảo hoạt động chính xác cho Tháng 12/2026 và các năm tiếp theo.
 */

export interface OfflineParsedMemoResult {
  memo: MemoProgram;
  detectedSummary: string[];
  recognizedTemplate: string;
}

const TEMPLATE_LABELS: Record<string, string> = {
  heritage_dual: 'Giải HĐ Di sản + Thưởng Đặc biệt (TVV)',
  force_dev_group: 'PTLL theo từng TVV + QL Đỉnh cao nhóm (TN & TB QL nhóm trực tiếp)',
  division_dual: 'PTLL theo số TVTC/TTN mới toàn Ban + QL Đỉnh cao IP Ban (TB/BM)',
  recruitment_drive: 'Tuyển dụng & Thúc đẩy TVV mới (TVVm & NTD)',
  per_contract_afyp: 'Thưởng theo AFYP từng HĐ (% × PĐT/HĐ)',
  per_contract_ip: 'Thưởng theo PĐT (IP) từng HĐ',
  qualified_tvv_count: 'Thưởng theo số lượng TVV đạt chuẩn',
  total_ip: 'Thưởng theo Tổng IP/PĐT đạt được',
  gift_only: 'Chương trình Quà hiện vật / Chuyến đi',
};

function normalizeRawText(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[–—−]/g, '-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .trim();
}

function foldVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function normalizeYear(rawYear: number): number {
  if (rawYear >= 100) return rawYear;
  return 2000 + rawYear;
}

function buildIsoDate(year: number, month: number, day: number): string | null {
  const y = normalizeYear(year);
  if (y < 2020 || y > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const maxDay = lastDayOfMonth(y, month);
  const safeDay = Math.min(day, maxDay);
  return `${y}-${pad2(month)}-${pad2(safeDay)}`;
}

function parseNumberToken(token: string): number {
  const clean = token.trim();
  if (!clean) return NaN;
  // Phân cách hàng nghìn dạng 500.000 hoặc 1.800.000 hoặc 500,000
  if (/^\d{1,3}(?:\.\d{3})+$/.test(clean)) {
    return parseInt(clean.replace(/\./g, ''), 10);
  }
  if (/^\d{1,3}(?:,\d{3})+$/.test(clean)) {
    return parseInt(clean.replace(/,/g, ''), 10);
  }
  return parseFloat(clean.replace(',', '.'));
}

function multiplierFromUnit(unitFolded: string): number {
  const u = unitFolded.trim();
  if (!u) return 0;
  if (u === 'ty') return 1_000_000_000;
  if (u === 'trieu' || u === 'trd' || u === 'tr' || u === 'm') return 1_000_000;
  if (u === 'nghin' || u === 'ngan' || u === 'ngd' || u === 'k') return 1_000;
  if (u === 'dong' || u === 'd' || u === 'vnd') return 1;
  return 0;
}

const MONEY_UNIT_REGEX =
  /(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|ty|triệu\s*đồng|triệu|trieu\s*dong|trieu|trđ|trd|tr|nghìn\s*đồng|nghìn|nghin\s*dong|nghin|ngàn\s*đồng|ngàn|ngan\s*dong|ngan|ngđ|k|vnđ|vnd|đồng|dong|đ)(?=$|[\s.,;:)/+\-–—])|(\d{1,3}(?:[.,]\d{3})+)(?=$|[\s.,;:)/+\-–—])/gi;

/**
 * Phân tích một giá trị tiền tệ tiếng Việt sang VNĐ nguyên.
 */
function parseMoneyAmount(
  raw: string,
  defaultUnit: 'vnd' | 'million' = 'vnd',
  allowZero = false
): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  if (/%/.test(cleaned) && !/(triệu|trđ|trd|tr|nghìn|ngàn|đồng|vnđ|vnd|đ|k)/i.test(cleaned)) {
    return null;
  }

  // Trường hợp 0 đ / 0đ / không thưởng
  if (allowZero && /(?:^|\s)0\s*(?:đồng|đ|vnd|vnđ|tr|triệu|k)?(?:\s|$)/i.test(cleaned)) {
    return 0;
  }

  // 1. Có đơn vị tiền tệ rõ ràng hoặc số dạng 500.000 / 1.200.000
  const folded = foldVietnamese(cleaned);
  const explicitMatch =
    /(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(ty|trieu(?:\s*dong)?|trd|tr|nghin(?:\s*dong)?|ngan(?:\s*dong)?|ngd|k|vnd|dong|d)(?=$|[\s.,;:)/+\-])/.exec(
      folded
    );
  if (explicitMatch) {
    const num = parseNumberToken(explicitMatch[1]);
    const unitKey = explicitMatch[2].split(/\s+/)[0];
    const mult = multiplierFromUnit(unitKey);
    if (Number.isFinite(num) && mult > 0) {
      const val = Math.round(num * mult);
      if (val > 0 || (allowZero && val === 0)) return val;
    }
  }

  // 2. Số dạng 500.000 / 1.800.000 (phân cách hàng nghìn không kèm chữ đ)
  const groupedMatch = /(?:^|[^\d])(\d{1,3}(?:[.,]\d{3})+)(?:[^\d]|$)/.exec(cleaned);
  if (groupedMatch) {
    const num = parseNumberToken(groupedMatch[1]);
    if (Number.isFinite(num) && num >= 10_000) {
      return Math.round(num);
    }
  }

  // 3. Số trần (dùng khi bảng ghi ĐVT: triệu đồng) — loại bỏ nhãn thời gian/mục như "tháng 12", "T11", "năm 2026", "mức 1"
  const strippedForBare = folded.replace(
    /\b(?:thang\s*\d{1,2}|t\d{1,2}|nam\s*\d{4}|quy\s*\d|muc\s*\d{1,2}|bac\s*\d{1,2})\b/g,
    ' '
  );
  const bareMatch = /(?:^|[^\d])(\d+(?:[.,]\d+)?)(?:[^\d]|$)/.exec(strippedForBare);
  if (bareMatch) {
    const num = parseNumberToken(bareMatch[1]);
    if (!Number.isFinite(num)) return null;
    if (num === 0 && allowZero) return 0;
    if (num >= 100_000) return Math.round(num);
    if (defaultUnit === 'million' && num > 0 && num <= 50_000) {
      return Math.round(num * 1_000_000);
    }
  }

  return null;
}

/**
 * Phân tích ngưỡng tiền (hỗ trợ dạng khoảng: "10 - <20 triệu", "Từ 13 đến dưới 20 triệu đồng", ">= 80tr").
 * Nếu số đầu không có đơn vị nhưng số cuối có đơn vị (vd "10 - <20 triệu"), tự kế thừa đơn vị "triệu"!
 */
function parseThresholdMoney(
  raw: string,
  defaultUnit: 'vnd' | 'million' = 'vnd'
): number | null {
  const folded = foldVietnamese(raw).trim();
  if (!folded) return null;

  // Bắt dạng khoảng: [từ] X [đơn vị?] (- | đến | tới) [< | dưới] Y [đơn vị?]
  const rangeRegex =
    /(?:tu\s+|dat\s+|moc\s+|>=|>\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(ty|trieu|trd|tr|nghin|ngan|k|dong|d)?\s*(?:-|den(?:\s+duoi)?|toi(?:\s+duoi)?|~)\s*(?:duoi\s+|<\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(ty|trieu|trd|tr|nghin|ngan|k|dong|d)?/;
  const rm = rangeRegex.exec(folded);
  if (rm) {
    const startRaw = rm[1];
    const startUnit = rm[2] || rm[4] || '';
    const candidate = startUnit ? `${startRaw} ${startUnit}` : startRaw;
    return parseMoneyAmount(candidate, defaultUnit);
  }

  // Bắt dạng đơn: ">= 80 triệu", "Từ 600 trđ trở lên", "18tr"
  return parseMoneyAmount(raw, defaultUnit);
}

/**
 * Phân tích ngưỡng đếm số lượng TVV (vd ">= 4 TVV", "Từ 4 đến dưới 8 TVTC/TTN", "4 - <8", ">= 10").
 */
function parseThresholdCount(raw: string): number | null {
  const folded = foldVietnamese(raw)
    .replace(/\b(?:thang\s*\d{1,2}|t\d{1,2}|nam\s*\d{4}|quy\s*\d)\b/g, ' ')
    .trim();
  if (!folded) return null;
  // Loại bỏ các chuỗi tiền tệ (tr, triệu, đồng, %) để không nhầm 12tr thành 12 TVV
  if (/(trieu|trd|\d\s*tr\b|dong|vnd|nghin|ngan|\d\s*k\b|%)/.test(folded)) {
    // Vẫn có thể là câu như ">= 4 TVTC/TTN đạt >= 12tr" -> ưu tiên bắt số đi trước TVV/TVTC/TTN/người
    const explicitCount =
      /(?:tu\s+|>=|dat\s+)?(\d{1,2})\s*(?:(?:-|den(?:\s+duoi)?|toi(?:\s+duoi)?)\s*(?:duoi\s+|<\s*)?\d{1,2}\s*)?(?:tvv|tvvm|tvtc|ttn|nguoi|dai\s*ly|thanh\s*vien)/.exec(
        folded
      );
    if (explicitCount) {
      const n = parseInt(explicitCount[1], 10);
      return n >= 1 && n <= 100 ? n : null;
    }
    return null;
  }

  const m = /(?:tu\s+|>=|dat\s+)?(\d{1,2})(?:\s*(?:-|den|toi|<|tro\s+len|tvv|tvtc|ttn|nguoi|$))/.exec(
    folded
  );
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= 100 ? n : null;
}

/**
 * Phân tích phần thưởng (tỷ lệ % hoặc số tiền cố định VNĐ).
 */
function parseRewardToken(
  raw: string,
  defaultUnit: 'vnd' | 'million' = 'vnd'
): { rewardType: 'fixed' | 'percent_ip'; rewardValue: number } | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  const pctMatch = /(\d+(?:[.,]\d+)?)\s*%/.exec(cleaned);
  if (pctMatch) {
    const pct = parseFloat(pctMatch[1].replace(',', '.'));
    if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
      return { rewardType: 'percent_ip', rewardValue: pct };
    }
  }

  const money = parseMoneyAmount(cleaned, defaultUnit);
  if (money !== null && money > 0) {
    return { rewardType: 'fixed', rewardValue: money };
  }

  return null;
}

/**
 * Lấy danh sách tất cả các giá trị tiền tệ rõ ràng xuất hiện trong một đoạn chuỗi.
 */
function extractAllExplicitMoney(raw: string, allowZero = false): number[] {
  const results: number[] = [];
  const regex = new RegExp(MONEY_UNIT_REGEX.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = regex.exec(raw)) !== null) {
    const token = m[0];
    const parsed = parseMoneyAmount(token, 'vnd', allowZero);
    if (parsed !== null && (parsed > 0 || (allowZero && parsed === 0))) {
      results.push(parsed);
    }
  }
  return results;
}

// ============================================================================
// TRÍCH XUẤT METADATA CÔNG VĂN (SỐ CV, TÊN, NGÀY, HẠN PH, LÀM TRÒN, TRẦN, ĐK)
// ============================================================================

function extractDocNumber(text: string): string | null {
  // 1. "Số: 3177/BVNT-DAPTKKDM" hoặc "So: 3588/BVNT-DAPTKKDM" (hỗ trợ cả PDF không dấu)
  const soMatch =
    /\b(?:Số|So)\s*[:.]?\s*(?:CV\s*)?(\d{2,5}\s*\/\s*[A-ZĐ0-9\-]+)/i.exec(text);
  if (soMatch) {
    return `CV ${soMatch[1].replace(/\s+/g, '')}`;
  }

  // 2. "CV 3177/BVNT-DAPTKKDM", "Công văn số 3176/BVNT", "Cong van 3588/BVNT", "CV 2784"
  const cvMatch =
    /\b(?:Công\s*văn|Cong\s*van|CV|Quyết\s*định|Quyet\s*dinh|QĐ|QD|Thông\s*báo|Thong\s*bao|TB)\s*(?:(?:số|so)\s*)?[:.]?\s*(\d{2,5}(?:\s*\/\s*[A-ZĐ0-9\-]+)?)/i.exec(
      text
    );
  if (cvMatch) {
    const rawCode = cvMatch[1].replace(/\s+/g, '');
    return rawCode.includes('/') ? `CV ${rawCode}` : `CV ${rawCode}/BVNT`;
  }

  // 3. Mã chương trình dạng HTKD-T11/2026, HTKD-G2-T11/2026, KĐVV-T10/2026, MEMO-...
  const codeMatch = /\b((?:HTKD|KĐVV|KDVV|MEMO)(?:-[A-Z0-9]+)*(?:\/\d{4})?)\b/i.exec(text);
  if (codeMatch) {
    return codeMatch[1].toUpperCase();
  }

  return null;
}

function extractDateRange(text: string): { startDate: string; endDate: string } | null {
  const lines = text.split('\n').filter(Boolean);

  const rangeDateRegex =
    /(?:(?:từ|tu)\s+(?:(?:ngày|ngay)\s+)?)?(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?\s*(?:(?:đến|den)(?:\s+(?:hết|het))?(?:\s+(?:ngày|ngay))?|(?:tới|toi)(?:\s+(?:hết|het))?(?:\s+(?:ngày|ngay))?|-|~|\.\.)\s*(?:(?:ngày|ngay)\s+)?(\d{1,2})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{2,4})/i;
  const isoRangeRegex =
    /(\d{4}-\d{2}-\d{2})\s*(?:(?:đến|den)(?:\s+(?:hết|het))?|-|~|\.\.)\s*(\d{4}-\d{2}-\d{2})/i;

  const tryExtractFromLine = (line: string): { startDate: string; endDate: string } | null => {
    // Bỏ qua phần sau chữ "phát hành" / "phat hanh" để không lẫn hạn phát hành vào ngày áp dụng
    const beforeIssue = line.split(/(?:(?:phát|phat)\s*(?:hành|hanh)|(?:hạn|han)\s*(?:(?:ngày|ngay)\s*)?PH\b)/i)[0];
    const target = beforeIssue.trim() || line;

    const isoM = isoRangeRegex.exec(target);
    if (isoM) {
      return { startDate: isoM[1], endDate: isoM[2] };
    }

    const dm = rangeDateRegex.exec(target);
    if (dm) {
      const endYear = normalizeYear(parseInt(dm[6], 10));
      const endMonth = parseInt(dm[5], 10);
      const endDay = parseInt(dm[4], 10);
      const startMonth = parseInt(dm[2], 10);
      const startDay = parseInt(dm[1], 10);
      const startYear = dm[3]
        ? normalizeYear(parseInt(dm[3], 10))
        : startMonth > endMonth
        ? endYear - 1
        : endYear;
      const startDate = buildIsoDate(startYear, startMonth, startDay);
      const endDate = buildIsoDate(endYear, endMonth, endDay);
      if (startDate && endDate && startDate <= endDate) {
        return { startDate, endDate };
      }
    }
    return null;
  };

  // Ưu tiên 1: Dòng nói về thời gian áp dụng / ngày nộp / cấp mã / tiêu đề chương trình
  for (const line of lines) {
    const f = foldVietnamese(line);
    if (
      /(thoi\s*gian|ap\s*dung|hieu\s*luc|ngay\s*nop|hd\s*nop|nop\s*tu|cap\s*ma|chuong\s*trinh|thi\s*dua|tu\s*ngay)/.test(
        f
      )
    ) {
      const found = tryExtractFromLine(line);
      if (found) return found;
    }
  }

  // Ưu tiên 2: Bất kỳ dòng nào có khoảng ngày
  for (const line of lines) {
    const found = tryExtractFromLine(line);
    if (found) return found;
  }

  // Ưu tiên 3: Khoảng tháng "Tháng 10 - Tháng 11/2026" hoặc "T10-T11/2026"
  const monthRangeMatch =
    /(?:tháng|thang|T)\s*(\d{1,2})\s*(?:đến|den|-)\s*(?:tháng|thang|T)?\s*(\d{1,2})\s*(?:[\/.-]|(?:năm|nam)\s*)(\d{4})/i.exec(
      text
    );
  if (monthRangeMatch) {
    const m1 = parseInt(monthRangeMatch[1], 10);
    const m2 = parseInt(monthRangeMatch[2], 10);
    const y = parseInt(monthRangeMatch[3], 10);
    if (m1 >= 1 && m1 <= 12 && m2 >= m1 && m2 <= 12) {
      const startDate = buildIsoDate(y, m1, 1);
      const endDate = buildIsoDate(y, m2, lastDayOfMonth(y, m2));
      if (startDate && endDate) return { startDate, endDate };
    }
  }

  // Ưu tiên 4: Một tháng cụ thể "Tháng 12/2026" hoặc "Thang 12/2026"
  const singleMonthMatch = /(?:tháng|thang)\s*(\d{1,2})\s*(?:[\/.-]|(?:năm|nam)\s*)(\d{4})/i.exec(text);
  if (singleMonthMatch) {
    const m = parseInt(singleMonthMatch[1], 10);
    const y = parseInt(singleMonthMatch[2], 10);
    if (m >= 1 && m <= 12) {
      const startDate = buildIsoDate(y, m, 1);
      const endDate = buildIsoDate(y, m, lastDayOfMonth(y, m));
      if (startDate && endDate) return { startDate, endDate };
    }
  }

  return null;
}

function extractMaxIssueDate(text: string, endDate?: string): string | undefined {
  const endParts = endDate ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDate) : null;
  const refYear = endParts ? parseInt(endParts[1], 10) : 2026;
  const refMonth = endParts ? parseInt(endParts[2], 10) : 11;

  // ISO format
  const isoMatch =
    /(?:(?:phát|phat)\s*(?:hành|hanh)|(?:hạn|han)\s*(?:(?:ngày|ngay)\s*)?PH|\bPH\b)[^.\n\r;]{0,60}?(\d{4}-\d{2}-\d{2})/i.exec(
      text
    );
  if (isoMatch) return isoMatch[1];

  // DD/MM/YYYY hoặc DD/MM (hỗ trợ cả văn bản không dấu từ PDF)
  const vnRegex =
    /(?:(?:phát|phat)\s*(?:hành|hanh)|(?:hạn|han)\s*(?:(?:ngày|ngay)\s*)?(?:(?:phát|phat)\s*(?:hành|hanh)|PH)|\bPH\b)[^.\n\r;]{0,75}?(?:(?:đến|den)(?:\s+(?:hết|het))?|(?:trước|truoc)|(?:chậm|cham)\s*(?:nhất|nhat)|(?:muộn|muon)\s*(?:nhất|nhat)|(?:hạn|han)|<=|(?:tối|toi)\s*(?:đa|da)|:)?\s*(?:(?:ngày|ngay)\s*)?(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/gi;

  let m: RegExpExecArray | null;
  while ((m = vnRegex.exec(text)) !== null) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    if (day < 1 || day > 31 || month < 1 || month > 12) continue;
    const year = m[3]
      ? normalizeYear(parseInt(m[3], 10))
      : month < refMonth
      ? refYear + 1
      : refYear;
    const iso = buildIsoDate(year, month, day);
    if (iso) return iso;
  }

  return undefined;
}

function computeApplicablePeriod(startDate: string, endDate: string): string {
  const s = /^(\d{4})-(\d{2})/.exec(startDate);
  const e = /^(\d{4})-(\d{2})/.exec(endDate);
  if (!s || !e) return '';
  if (s[1] === e[1] && s[2] === e[2]) {
    return `${s[1]}-${s[2]}`;
  }
  if (s[1] === e[1]) {
    const m1 = parseInt(s[2], 10);
    const m2 = parseInt(e[2], 10);
    if (m1 === 10 && m2 === 12) return `${s[1]}-Q4`;
    if (m1 === 1 && m2 === 3) return `${s[1]}-Q1`;
    if (m1 === 4 && m2 === 6) return `${s[1]}-Q2`;
    if (m1 === 7 && m2 === 9) return `${s[1]}-Q3`;
    return `${s[1]}-${s[2]}..${e[2]}`;
  }
  return `${s[1]}-${s[2]}..${e[1]}-${e[2]}`;
}

function extractMaxCap(text: string): number | undefined {
  const capRegex =
    /(?:(?:tối|toi)\s*(?:đa|da)|(?:không|khong)\s*(?:(?:vượt|vuot)\s*)?(?:quá|qua)|(?:trần|tran)(?:\s*(?:thưởng|thuong))?|(?:mức|muc)\s*(?:thưởng|thuong)\s*(?:tối|toi)\s*(?:đa|da))\s*[:.]?\s*(?:(?:không|khong)\s*(?:(?:vượt|vuot)\s*)?(?:quá|qua)\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(tỷ|ty|triệu\s*đồng|triệu|trieu\s*dong|trieu|trđ|trd|tr|nghìn|nghin|ngàn|ngan|k|đồng|dong|vnđ|vnd|đ)?/gi;
  let m: RegExpExecArray | null;
  while ((m = capRegex.exec(text)) !== null) {
    if (!m[2] && !/[.,]\d{3}/.test(m[1])) continue;
    const candidate = m[2] ? `${m[1]} ${m[2]}` : m[1];
    const val = parseMoneyAmount(candidate, 'vnd');
    if (val !== null && val >= 1_000_000) {
      return val;
    }
  }
  return undefined;
}

function extractMinContractIP(text: string): number | undefined {
  const patterns = [
    /(?:PĐT|PDT|IP|phí\s*định\s*kỳ(?:\s*tính\s*thưởng)?|phi\s*dinh\s*ky|phí\s*tính\s*thưởng|phi\s*tinh\s*thuong)\s*(?:\/\s*(?:HĐ|HD|hợp\s*đồng|hop\s*dong)|(?:(?:của|cua)\s*)?(?:mỗi|moi|từng|tung|1)\s*(?:HĐ|HD|hợp\s*đồng|hop\s*dong))\s*(?:(?:đạt|dat)\s*)?(?:tối\s*thiểu|toi\s*thieu|từ|tu|>=|không\s*thấp\s*hơn|khong\s*thap\s*hon)\s*[:.]?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trieu\s*dong|trieu|trđ|trd|tr|nghìn|nghin|ngàn|ngan|k|đồng|dong|đ)?/i,
    /(?:HĐ|HD|hợp\s*đồng|hop\s*dong)[^.\n\r;]{0,40}?(?:(?:có|co)\s*)?(?:PĐT|PDT|IP)\s*(?:tối\s*thiểu|toi\s*thieu|từ|tu|>=)\s*[:.]?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trieu\s*dong|trieu|trđ|trd|tr|nghìn|nghin|ngàn|ngan|k|đồng|dong|đ)?/i,
    /(?:điều\s*kiện|dieu\s*kien|ĐK|DK)[^.\n\r;]{0,40}?(?:PĐT|PDT|IP)(?:\s*\/\s*(?:HĐ|HD))?\s*(?:tối\s*thiểu|toi\s*thieu|từ|tu|>=)\s*[:.]?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trieu\s*dong|trieu|trđ|trd|tr|nghìn|nghin|ngàn|ngan|k|đồng|dong|đ)?/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const candidate = m[2] ? `${m[1]} ${m[2]}` : m[1];
      const val = parseMoneyAmount(candidate, 'million');
      if (val !== null && val >= 1_000_000 && val <= 50_000_000) {
        return val;
      }
    }
  }
  return undefined;
}

function extractMinContractAFYP(text: string): number | undefined {
  const patterns = [
    /AFYP\s*(?:\/\s*(?:HĐ|HD|hợp\s*đồng|hop\s*dong)|(?:(?:của|cua)\s*)?(?:mỗi|moi|từng|tung|1)\s*(?:HĐ|HD|hợp\s*đồng|hop\s*dong))?\s*(?:(?:đạt|dat)\s*)?(?:tối\s*thiểu|toi\s*thieu|từ|tu|>=)\s*[:.]?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trieu\s*dong|trieu|trđ|trd|tr|nghìn|nghin|ngàn|ngan|k|đồng|dong|đ)?/i,
    /(?:HĐ|HD|hợp\s*đồng|hop\s*dong)[^.\n\r;]{0,35}?AFYP\s*(?:tối\s*thiểu|toi\s*thieu|từ|tu|>=)\s*[:.]?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trieu\s*dong|trieu|trđ|trd|tr|nghìn|nghin|ngàn|ngan|k|đồng|dong|đ)?/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const candidate = m[2] ? `${m[1]} ${m[2]}` : m[1];
      const val = parseMoneyAmount(candidate, 'million');
      if (val !== null && val >= 1_000_000 && val <= 50_000_000) {
        return val;
      }
    }
  }
  return undefined;
}

function extractRoundToThousand(text: string): boolean {
  const f = foldVietnamese(text);
  return (
    /lam\s*tron[^.\n\r;]{0,45}?(?:ngan|nghin|1\.000|1,000|1000)/.test(f) ||
    /don\s*vi(?:\s*tinh)?\s*(?:ngan|nghin)\s*dong/.test(f)
  );
}

function extractExcludePersonalContracts(text: string): boolean {
  const f = foldVietnamese(text);
  return (
    /khong\s*tinh[^.\n\r;]{0,40}?(?:hop\s*dong|hd|doanh\s*so)\s*ca\s*nhan/.test(f) ||
    /loai\s*tru[^.\n\r;]{0,35}?(?:hop\s*dong|hd)\s*ca\s*nhan/.test(f)
  );
}

function extractAppliesToBmDirectGroup(text: string): boolean {
  const f = foldVietnamese(text);
  return (
    /(?:\btb\b|truong\s*ban|\bbm\b)[^.\n\r;]{0,60}?(?:nhom\s*truc\s*tiep|vai\s*tro\s*(?:quan\s*ly\s*)?(?:\btn\b|truong\s*nhom))/.test(
      f
    ) || /(?:\btn\b|truong\s*nhom)\s*(?:va|&|\/)\s*(?:\btb\b|truong\s*ban)\s*(?:quan\s*ly\s*|ql\s*)?nhom\s*truc\s*tiep/.test(
      f
    )
  );
}

function extractProgramName(text: string, fallbackName?: string): string {
  // 1. Dòng "V/v ..." trong công văn chính thức
  const vvMatch = /V\/v\s*[:.]?\s*([^\n\r]{6,130})/i.exec(text);
  if (vvMatch) {
    return vvMatch[1].replace(/[.;]+$/, '').trim();
  }

  // 2. Tên đặt trong ngoặc kép sau chữ "Chương trình"
  const quotedMatch =
    /Chương\s*trình(?:\s+(?:thi\s*đua|hỗ\s*trợ\s*kinh\s*doanh|thúc\s*đẩy|khen\s*thưởng))?\s*["“«']([^"”»'\n\r]{4,90})["”»']/i.exec(
      text
    );
  if (quotedMatch) {
    return quotedMatch[1].trim();
  }

  // 3. Dòng tiêu đề chứa "CHƯƠNG TRÌNH ..."
  const lines = text.split('\n').filter(Boolean);
  for (const line of lines.slice(0, 12)) {
    const f = foldVietnamese(line);
    if (line.includes(' | ')) continue;
    if (
      /^(cong hoa|doc lap|tong cong ty|bao viet nhan tho|so:|ha noi|tp\.|kinh gui|can cu)/.test(f)
    ) {
      continue;
    }
    if (/chuong\s*trinh|thi\s*dua|nhan\s*ga|tiep\s*da|dong\s*long|khoi\s*dong|thu\s*linh|tuyen\s*dung/.test(f)) {
      return line.replace(/^[#*\-\s]+/, '').slice(0, 110).trim();
    }
  }

  // 4. Dòng văn bản ý nghĩa đầu tiên (không phải header hành chính hoặc hàng bảng)
  for (const line of lines.slice(0, 8)) {
    const f = foldVietnamese(line);
    if (line.includes(' | ')) continue;
    if (line.length < 6) continue;
    if (
      /^(cong hoa|doc lap|tong cong ty|bao viet nhan tho|so:|ha noi|ngay\s+\d|===)/.test(f)
    ) {
      continue;
    }
    return line.replace(/^[#*\-\s]+/, '').slice(0, 110).trim();
  }

  return fallbackName?.trim() || 'Chương trình thi đua BVNT (Nhập tự động)';
}

// ============================================================================
// TRÍCH XUẤT BẢNG & BẬC THƯỞNG ĐỘNG (BẢNG DỌC, BẢNG NGANG, VĂN BẢN DÒNG/ĐOẠN)
// ============================================================================

function dedupeAndSortTiers(tiers: MemoTier[], maxCap?: number): MemoTier[] {
  const map = new Map<number, MemoTier>();
  for (const t of tiers) {
    if (!Number.isFinite(t.minThreshold) || t.minThreshold <= 0) continue;
    if (t.rewardType !== 'gift' && (!Number.isFinite(t.rewardValue) || t.rewardValue <= 0)) continue;
    const normalized: MemoTier = {
      ...t,
      maxCap:
        t.rewardType === 'percent_ip' && (t.maxCap ?? maxCap)
          ? t.maxCap ?? maxCap
          : t.maxCap,
    };
    map.set(t.minThreshold, normalized);
  }
  return Array.from(map.values())
    .sort((a, b) => a.minThreshold - b.minThreshold)
    .map((t, idx) => ({ ...t, id: `tier_${idx + 1}` }));
}

function headerImpliesMillion(headerText: string): boolean {
  const f = foldVietnamese(headerText);
  return /(trieu|trd|\(tr\)|don\s*vi\s*:\s*tr|dvt\s*:\s*tr|tr\/hd)/.test(f);
}

/**
 * Đọc bảng ngang (2 hàng liền kề có ` | `, hàng 1 là các mức ngưỡng, hàng 2 là mức thưởng tương ứng).
 */
function extractHorizontalTableTiers(
  lines: string[],
  isCountThreshold: boolean,
  defaultUnit: 'vnd' | 'million'
): MemoTier[] {
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].includes(' | ') || !lines[i + 1].includes(' | ')) continue;
    const rowA = lines[i].split(' | ').map((s) => s.trim());
    const rowB = lines[i + 1].split(' | ').map((s) => s.trim());
    if (rowA.length < 3 || rowB.length < 3) continue;

    const headA = foldVietnamese(rowA[0]);
    const headB = foldVietnamese(rowB[0]);
    const isThresholdRow = /(pdt|ip|afyp|doanh\s*so|muc|phi|so\s*luong|tvv|tvtc|chi\s*tieu)/.test(
      headA
    );
    const isRewardRow = /(thuong|ty\s*le|muc\s*thuong|giai|chiet\s*khau|%|tien)/.test(headB);
    if (!isThresholdRow || !isRewardRow) continue;

    const unitA: 'vnd' | 'million' =
      headerImpliesMillion(rowA[0]) || defaultUnit === 'million' ? 'million' : 'million';
    const unitB: 'vnd' | 'million' = headerImpliesMillion(rowB[0]) ? 'million' : 'vnd';

    const tiers: MemoTier[] = [];
    const cols = Math.min(rowA.length, rowB.length);
    for (let c = 1; c < cols; c++) {
      const threshold = isCountThreshold
        ? parseThresholdCount(rowA[c])
        : parseThresholdMoney(rowA[c], unitA);
      const reward = parseRewardToken(rowB[c], unitB);
      if (threshold !== null && reward) {
        tiers.push({
          id: `ht_${c}`,
          minThreshold: threshold,
          rewardType: reward.rewardType,
          rewardValue: reward.rewardValue,
        });
      }
    }
    if (tiers.length >= 2) {
      return tiers;
    }
  }
  return [];
}

/**
 * Đọc bảng dọc (` | ` phân cách cột): hỗ trợ cả bảng 2 cột (`Ngưỡng | Thưởng`) và 3 cột (`STT | Ngưỡng | Thưởng`).
 */
function extractVerticalTableTiers(
  lines: string[],
  isCountThreshold: boolean,
  sectionDefaultUnit: 'vnd' | 'million'
): MemoTier[] {
  const tiers: MemoTier[] = [];
  let thresholdUnit: 'vnd' | 'million' = sectionDefaultUnit;
  let rewardUnit: 'vnd' | 'million' = 'vnd';
  let hasSttCol = false;

  for (const line of lines) {
    if (!line.includes(' | ')) continue;
    const cells = line.split(' | ').map((s) => s.trim()).filter(Boolean);
    if (cells.length < 2) continue;

    const firstFold = foldVietnamese(cells[0]);
    const joinedFold = foldVietnamese(cells.join(' '));

    // Phát hiện hàng tiêu đề cột
    const isHeader =
      /^(stt|tt|muc|bac|nhom|chi\s*tieu|pdt|ip|afyp|doanh\s*so|so\s*luong)/.test(firstFold) &&
      /(thuong|ty\s*le|giai|muc\s*thuong|ket\s*qua)/.test(joinedFold);
    if (isHeader) {
      hasSttCol = /^(stt|tt)$/.test(firstFold);
      const threshHeader = hasSttCol && cells[1] ? cells[1] : cells[0];
      const rewardHeader = hasSttCol && cells[2] ? cells[2] : cells[1];
      if (headerImpliesMillion(threshHeader)) thresholdUnit = 'million';
      if (headerImpliesMillion(rewardHeader)) rewardUnit = 'million';
      continue;
    }

    // Xác định cặp ô (ngưỡng, thưởng)
    let threshCell = cells[0];
    let rewardCell = cells[1];

    const col0IsSmallIndex = /^\d{1,2}\.?$/.test(cells[0]);
    if (cells.length >= 3 && (hasSttCol || (col0IsSmallIndex && !isCountThreshold))) {
      threshCell = cells[1];
      rewardCell = cells[2];
    }

    // Trong bảng dọc, nếu ngưỡng có dạng "10 - <20" không ghi đơn vị -> suy ra triệu và nhớ cho các dòng sau (vd ">= 80")
    const threshFolded = foldVietnamese(threshCell);
    const looksLikeBareMillionRange = /^\s*(?:tu\s+|>=)?\d{1,4}\s*-\s*<?\s*\d{1,4}\s*$/.test(
      threshFolded
    );
    const looksLikeBareMillionOpen = /^\s*(?:tu\s+|>=|>)\s*\d{1,4}(?:[.,]\d+)?\s*(?:tro\s+len)?\s*$/.test(
      threshFolded
    );
    if (!isCountThreshold && looksLikeBareMillionRange) {
      thresholdUnit = 'million';
    }
    const effectiveThreshUnit: 'vnd' | 'million' =
      thresholdUnit === 'million' ||
      (!isCountThreshold && (looksLikeBareMillionRange || (tiers.length > 0 && looksLikeBareMillionOpen)))
        ? 'million'
        : thresholdUnit;

    const threshold = isCountThreshold
      ? parseThresholdCount(threshCell)
      : parseThresholdMoney(threshCell, effectiveThreshUnit);
    const reward = parseRewardToken(rewardCell, rewardUnit);

    if (threshold !== null && reward) {
      // Tránh lấy nhầm số tiền quá nhỏ (< 1tr) làm ngưỡng IP nếu đang ở chế độ tiền
      if (!isCountThreshold && threshold < 1_000_000) continue;
      tiers.push({
        id: `vt_${tiers.length + 1}`,
        minThreshold: threshold,
        rewardType: reward.rewardType,
        rewardValue: reward.rewardValue,
      });
    }
  }

  return tiers;
}

/**
 * Tách một đoạn văn xuôi thành các mệnh đề độc lập theo xuống dòng, dấu chấm phẩy `;`
 * và dấu chấm kết thúc câu `. ` (bao gồm sau năm như "20/12/2026. Xét theo...").
 * Bỏ số thứ tự đầu dòng dạng "1. " hoặc "2. " để không bị cắt lẻ, và giữ nguyên số hàng nghìn "1.800.000".
 */
function splitProseSentences(raw: string): string[] {
  const out: string[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.includes(' | ')) {
      out.push(trimmed);
      continue;
    }
    const withoutLeadingNumber = trimmed.replace(/^\d{1,2}\.\s+/, '');
    for (const part of withoutLeadingNumber.split(/(?:;+|\.\s+)/)) {
      const p = part.trim();
      if (p) out.push(p);
    }
  }
  return out;
}

/**
 * Đọc các bậc thưởng dạng văn xuôi / gạch đầu dòng / liệt kê ngăn cách bằng dấu chấm phẩy hoặc dấu phẩy.
 */
function extractInlineTiers(
  sectionText: string,
  isCountThreshold: boolean,
  defaultUnit: 'vnd' | 'million'
): MemoTier[] {
  const tiers: MemoTier[] = [];
  // Tách thành từng phân đoạn độc lập theo xuống dòng, dấu chấm phẩy, hoặc dấu chấm kết thúc câu (kể cả sau năm như "20/12/2026. Xét theo...")
  const rawSegments = splitProseSentences(sectionText)
    .flatMap((seg) => {
      // Nếu dòng có nhãn tiêu đề phía trước (vd "Giải Phát triển lực lượng toàn Ban (...): >= 5 TVTC/TTN: 3tr" hoặc "Mức AFYP/HĐ: >=13tr (3%), >=20tr (4%)")
      // thì bỏ nhãn trước dấu : để bóc tách chính xác bậc đầu tiên
      let cleaned = seg.trim();
      const leadLabel = /^([^:]{2,140}):\s*(.+)$/.exec(cleaned);
      if (leadLabel) {
        const rightFold = foldVietnamese(leadLabel[2]);
        const leftFold = foldVietnamese(leadLabel[1]);
        const rightHasInnerTier = /(:|(?<![<>])=|->|→|\(\s*\d|thuong|nhan)/.test(rightFold);
        const leftIsHeading =
          /^(?:giai|thuong|xet\s*theo|bang|so\s*luong|phat\s*trien|quan\s*ly|chuong\s*trinh|dieu\s*kien|ptll|ql\s*dinh\s*cao)\b/.test(
            leftFold
          );
        const beforeIsThreshold = isCountThreshold
          ? parseThresholdCount(leadLabel[1]) !== null
          : parseThresholdMoney(leadLabel[1], 'vnd') !== null;
        if (rightHasInnerTier && (!beforeIsThreshold || leftIsHeading)) {
          cleaned = leadLabel[2].trim();
        }
      }
      // Nếu một dòng liệt kê nhiều mốc cách nhau bằng dấu phẩy + khoảng trắng dạng ">=100tr (3tr), >=200tr (5tr)" hoặc "13tr: 3%, 20tr: 4%"
      // Bắt buộc có ít nhất 1 khoảng trắng sau dấu phẩy (\s+) để KHÔNG bao giờ cắt nhầm số thập phân tiếng Việt như "3,5%" hay "1,5 triệu"!
      if (
        /(?:>=|từ|\d+\s*(?:tr|triệu|trđ|tvv|tvtc|ttn))[^,]{0,35}(?:\(|:|→|->|(?<![<>])=)[^;]{1,35},\s+(?:>=|từ|\d)/i.test(
          cleaned
        )
      ) {
        return cleaned.split(/,\s+(?=(?:>=|từ|\d))/i);
      }
      return [cleaned];
    })
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of rawSegments) {
    if (seg.includes(' | ')) continue;
    const folded = foldVietnamese(seg);

    // Bỏ qua các dòng nói về trần thưởng / hạn phát hành / điều kiện nền tối thiểu của HĐ
    if (
      /^(thoi\s*gian|han\s*phat\s*hanh|doi\s*tuong|luu\s*y|ghi\s*chu|dieu\s*kien\s*chung|muc\s*thuong\s*toi\s*da|thuong\s*toi\s*da)/.test(
        folded
      )
    ) {
      continue;
    }

    if (isCountThreshold) {
      // Loại bỏ điều kiện IP tối thiểu/TVV (vd "đạt IP >= 12tr:") và nhãn thời gian (T11/T12/Tháng 12/Năm 2026) trước khi bắt cặp (số TVV -> thưởng)
      const countScope = folded
        .replace(
          /(?:dat\s*)?(?:ip|pdt)\s*(?:>=|tu|toi\s*thieu)\s*\d+(?:[.,]\d+)?\s*(?:trieu|trd|tr|dong|d)/g,
          ' '
        )
        .replace(/\b(?:thang\s*\d{1,2}|t\d{1,2}|nam\s*\d{4}|quy\s*\d)\b/g, ' ');
      const countPair =
        /(?:tu\s+|>=|dat\s+)?(\d{1,2})\s*(?:(?:-|den(?:\s+duoi)?|toi(?:\s+duoi)?)\s*(?:duoi\s+|<\s*)?\d{1,2}\s*)?(?:tvv|tvvm|tvtc|ttn|nguoi|dai\s*ly|thanh\s*vien)?[^:;=(>\-]{0,35}?(?::|(?<![<>])=|->|→|\(|thuong(?:\s*ngay)?|nhan)\s*([^)]+)/i.exec(
          countScope
        );
      if (countPair) {
        const count = parseInt(countPair[1], 10);
        const reward = parseRewardToken(countPair[2], 'vnd');
        if (count >= 1 && count <= 100 && reward) {
          tiers.push({
            id: `ic_${tiers.length + 1}`,
            minThreshold: count,
            rewardType: reward.rewardType,
            rewardValue: reward.rewardValue,
          });
        }
      }
      continue;
    }

    // Chế độ tiền tệ (IP / AFYP): ưu tiên tách tại :, =>, ->, →, = (không khớp >= / <=), thưởng/nhận trước rồi mới tới dấu (
    const sepMatch =
      /^(.+?)(?:\s*(?::|=>|->|→|(?<![<>])=)\s*|\s+(?:thuong(?:\s+them|\s+ngay)?|nhan(?:\s+ngay)?|duoc\s+thuong)\s+)(.+)$/i.exec(
        folded
      ) || /^(.+?)\s*\(\s*([^)]+)\s*\)/.exec(folded);
    if (sepMatch) {
      const left = sepMatch[1].trim();
      const right = sepMatch[2].replace(/\)\s*$/, '').trim();
      const threshold = parseThresholdMoney(left, defaultUnit);
      const reward = parseRewardToken(right, 'vnd');
      if (threshold !== null && threshold >= 1_000_000 && reward) {
        tiers.push({
          id: `im_${tiers.length + 1}`,
          minThreshold: threshold,
          rewardType: reward.rewardType,
          rewardValue: reward.rewardValue,
        });
      }
    }
  }

  return tiers;
}

function extractTiersFromSection(
  sectionText: string,
  isCountThreshold: boolean,
  maxCap?: number
): MemoTier[] {
  const lines = sectionText.split('\n').filter(Boolean);
  const defaultUnit: 'vnd' | 'million' = headerImpliesMillion(sectionText) ? 'million' : 'vnd';

  // 1. Ưu tiên bảng ngang (2 hàng) nếu có >= 2 bậc
  const horizontal = extractHorizontalTableTiers(lines, isCountThreshold, defaultUnit);
  if (horizontal.length >= 2) {
    return dedupeAndSortTiers(horizontal, maxCap);
  }

  // 2. Tiếp theo bảng dọc (pipe-delimited)
  const vertical = extractVerticalTableTiers(lines, isCountThreshold, defaultUnit);
  if (vertical.length >= 1) {
    return dedupeAndSortTiers(vertical, maxCap);
  }

  // 3. Cuối cùng văn bản gạch đầu dòng / văn xuôi
  const inline = extractInlineTiers(sectionText, isCountThreshold, defaultUnit);
  return dedupeAndSortTiers(inline, maxCap);
}

// ============================================================================
// TRÍCH XUẤT 4 CẤU TRÚC CÔNG VĂN PHỨC HỢP BVNT (ĐỘNG 100%, KHÔNG HARDCODE T11)
// ============================================================================

function parseHeritageConfigFromText(
  text: string,
  maxCap?: number
): HeritageMemoConfig {
  const folded = foldVietnamese(text);
  // Tách phần Giải HĐ Di sản và phần Thưởng Đặc biệt
  const specialIdx = folded.search(/(?:thuong\s*dac\s*biet|giai\s*dac\s*biet|muc\s*2[^.\n]*dac\s*biet)/);
  const heritageSection = specialIdx > 0 ? text.slice(0, specialIdx) : text;
  const specialSection = specialIdx > 0 ? text.slice(specialIdx) : '';

  // 1. Ngưỡng IP tháng liền trước để hưởng thưởng duy trì (mặc định 12tr nếu văn bản không ghi số khác)
  let prevMonthMinIP = 12_000_000;
  const prevIpMatch =
    /(?:tháng\s*(?:liền\s*)?trước|tháng\s*\d{1,2}|T\d{1,2}|duy\s*trì)[^.\n\r|;]{0,50}?(?:IP|PĐT|phí)?\s*(?:>=|từ|đạt)\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trđ|trd|tr|đồng|đ)?/i.exec(
      heritageSection
    );
  if (prevIpMatch) {
    const val = parseMoneyAmount(
      prevIpMatch[2] ? `${prevIpMatch[1]} ${prevIpMatch[2]}` : prevIpMatch[1],
      'million'
    );
    if (val !== null && val >= 1_000_000) {
      prevMonthMinIP = val;
    }
  }

  // 2. Trích xuất bảng bậc Giải HĐ Di sản
  const contractTiers: HeritageContractTier[] = [];
  const hLines = heritageSection.split('\n').filter(Boolean);
  const hDefaultUnit: 'vnd' | 'million' = headerImpliesMillion(heritageSection) ? 'million' : 'vnd';

  // 2a. Bảng ngang nhiều hàng (hàng ngưỡng + hàng cơ bản + hàng duy trì + hàng TVVm mới)
  for (let i = 0; i < hLines.length - 1; i++) {
    if (!hLines[i].includes(' | ') || !hLines[i + 1].includes(' | ')) continue;
    const row0 = hLines[i].split(' | ').map((s) => s.trim());
    const row1 = hLines[i + 1].split(' | ').map((s) => s.trim());
    if (row0.length < 3 || row1.length < 3) continue;
    const f0 = foldVietnamese(row0[0]);
    const f1 = foldVietnamese(row1[0]);
    if (
      /(pdt|ip|hop\s*dong|hd|muc)/.test(f0) &&
      /(co\s*ban|thuong|di\s*san|muc\s*thuong)/.test(f1)
    ) {
      const row2 =
        i + 2 < hLines.length && hLines[i + 2].includes(' | ')
          ? hLines[i + 2].split(' | ').map((s) => s.trim())
          : null;
      const row3 =
        i + 3 < hLines.length && hLines[i + 3].includes(' | ')
          ? hLines[i + 3].split(' | ').map((s) => s.trim())
          : null;
      const u0: 'vnd' | 'million' = headerImpliesMillion(row0[0]) || hDefaultUnit === 'million' ? 'million' : 'million';
      const u1: 'vnd' | 'million' = headerImpliesMillion(row1[0]) ? 'million' : 'vnd';
      const u2: 'vnd' | 'million' = row2 && headerImpliesMillion(row2[0]) ? 'million' : 'vnd';
      const u3: 'vnd' | 'million' = row3 && headerImpliesMillion(row3[0]) ? 'million' : 'vnd';
      const cols = Math.min(row0.length, row1.length);
      for (let c = 1; c < cols; c++) {
        const minIP = parseThresholdMoney(row0[c], u0);
        const base = parseMoneyAmount(row1[c], u1);
        if (minIP && minIP >= 5_000_000 && base && base > 0) {
          const prevAdd = row2 && row2[c] ? parseMoneyAmount(row2[c], u2, true) ?? 0 : 0;
          const newAdd =
            row3 && row3[c]
              ? parseMoneyAmount(row3[c], u3, true) ?? prevAdd
              : prevAdd;
          contractTiers.push({
            minIP,
            baseBonus: base,
            prevActiveBonus: prevAdd,
            newHireBonus: newAdd,
          });
        }
      }
      if (contractTiers.length >= 2) break;
    }
  }

  // 2b. Bảng dọc (mỗi hàng: [STT?] | Ngưỡng PĐT/HĐ | Thưởng cơ bản | Thưởng duy trì | Thưởng TVVm)
  if (contractTiers.length === 0) {
    let colUnitThresh: 'vnd' | 'million' = hDefaultUnit;
    let colUnitBonus: 'vnd' | 'million' = 'vnd';
    let hasStt = false;
    for (const line of hLines) {
      if (!line.includes(' | ')) continue;
      const cells = line.split(' | ').map((s) => s.trim()).filter(Boolean);
      if (cells.length < 2) continue;
      const f0 = foldVietnamese(cells[0]);
      const fAll = foldVietnamese(cells.join(' '));
      if (
        /^(stt|tt|muc|pdt|ip|phi|hop\s*dong)/.test(f0) &&
        /(thuong|co\s*ban|duy\s*tri|nang\s*dong|di\s*san)/.test(fAll)
      ) {
        hasStt = /^(stt|tt)$/.test(f0);
        const tHead = hasStt && cells[1] ? cells[1] : cells[0];
        const bHead = hasStt && cells[2] ? cells[2] : cells[1];
        if (headerImpliesMillion(tHead)) colUnitThresh = 'million';
        if (headerImpliesMillion(bHead)) colUnitBonus = 'million';
        continue;
      }

      const startIdx = hasStt || (/^\d{1,2}\.?$/.test(cells[0]) && cells.length >= 3) ? 1 : 0;
      const threshCell = cells[startIdx];
      const baseCell = cells[startIdx + 1];
      if (!threshCell || !baseCell) continue;

      const threshFolded = foldVietnamese(threshCell);
      const isBareRange = /^\s*(?:tu\s+|>=)?\d{1,3}\s*-\s*<?\s*\d{1,3}\s*$/.test(threshFolded);
      const isBareOpen = /^\s*(?:tu\s+|>=|>)\s*\d{1,3}(?:[.,]\d+)?\s*(?:tro\s+len)?\s*$/.test(threshFolded);
      if (isBareRange) colUnitThresh = 'million';
      const tUnit: 'vnd' | 'million' =
        colUnitThresh === 'million' || isBareRange || (contractTiers.length > 0 && isBareOpen)
          ? 'million'
          : colUnitThresh;
      const minIP = parseThresholdMoney(threshCell, tUnit);
      const baseBonus = parseMoneyAmount(baseCell, colUnitBonus);
      if (minIP && minIP >= 5_000_000 && baseBonus && baseBonus > 0) {
        const prevCell = cells[startIdx + 2];
        const newCell = cells[startIdx + 3];
        const prevActiveBonus = prevCell ? parseMoneyAmount(prevCell, colUnitBonus, true) ?? 0 : 0;
        const newHireBonus = newCell
          ? parseMoneyAmount(newCell, colUnitBonus, true) ?? 0
          : prevActiveBonus;
        contractTiers.push({
          minIP,
          baseBonus,
          prevActiveBonus,
          newHireBonus,
        });
      }
    }
  }

  // 2c. Văn xuôi / tóm tắt (vd: ">=18tr (500k +500k nếu T10>=12tr +500k nếu vào làm T11); >=35tr (1,2tr+1tr+1tr)")
  if (contractTiers.length === 0) {
    const segments = heritageSection
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const seg of segments) {
      if (seg.includes(' | ')) continue;
      const m =
        /(?:>=|từ|HĐ\s*(?:từ|>=)?|mốc)\s*(\d+(?:[.,]\d+)?\s*(?:triệu|trđ|trd|tr|đồng|đ)?(?:\s*-\s*<?\s*\d+(?:[.,]\d+)?\s*(?:triệu|trđ|trd|tr)?)?)\s*(?::|\(|→|->|thưởng)\s*(.+)/i.exec(
          seg
        );
      if (!m) continue;
      const minIP = parseThresholdMoney(m[1], 'million');
      if (!minIP || minIP < 5_000_000) continue;
      // Loại bỏ mệnh đề điều kiện tháng trước (vd "nếu T10 >= 12tr", "duy trì T10 >= 12tr", "tháng trước >= 12 triệu") trước khi rút các mức thưởng
      const bonusPart = m[2]
        .replace(
          /(?:nếu|khi|T\d{1,2}|tháng\s*(?:liền\s*)?(?:trước|\d{1,2})|duy\s*trì)[^+,;)]{0,35}?(?:>=|từ|đạt)\s*\d+(?:[.,]\d+)?\s*(?:triệu|trđ|trd|tr|đồng|đ)/gi,
          ''
        );
      const amounts = extractAllExplicitMoney(bonusPart);
      if (amounts.length >= 1) {
        const baseBonus = amounts[0];
        const prevActiveBonus = amounts[1] ?? 0;
        const newHireBonus = amounts[2] ?? prevActiveBonus;
        contractTiers.push({
          minIP,
          baseBonus,
          prevActiveBonus,
          newHireBonus,
        });
      }
    }
  }

  // Khử trùng lặp & sắp xếp tăng dần
  const tierMap = new Map<number, HeritageContractTier>();
  for (const t of contractTiers) {
    tierMap.set(t.minIP, t);
  }
  const finalContractTiers = Array.from(tierMap.values()).sort((a, b) => a.minIP - b.minIP);

  // 3. Trích xuất bảng bậc Thưởng Đặc biệt
  const specialTiers = specialSection
    ? extractTiersFromSection(specialSection, false, maxCap)
    : [];

  return {
    prevMonthMinIP,
    contractTiers: finalContractTiers,
    specialTiers,
  };
}

function parseForceDevPerTvvConfigFromText(
  text: string,
  maxCap?: number
): ForceDevPerTvvConfig {
  const folded = foldVietnamese(text);
  const peakIdx = folded.search(/(?:quan\s*ly\s*dinh\s*cao|\bql\s*dinh\s*cao|giai\s*quan\s*ly)/);
  const forceSection = peakIdx > 0 ? text.slice(0, peakIdx) : text;
  const peakSection = peakIdx > 0 ? text.slice(peakIdx) : '';

  const newHireTiers: ForceDevPerTvvTier[] = [];
  let anyTvvMinIP: number | undefined;
  let anyTvvBonus: number | undefined;

  let lastSubject: 'newHire' | 'any' | null = null;
  // Tách thêm theo dấu chấm phẩy `;` và dấu chấm kết thúc câu `. ` trong dòng văn xuôi (giữ nguyên hàng bảng có ` | `)
  const chunks: string[] = splitProseSentences(forceSection);

  for (const chunk of chunks) {
    const f = foldVietnamese(chunk);
    const mentionsAny =
      /(tvv\s*(?:bat\s*ky|khac|hien\s*huu|con\s*lai|thuong|cu)|cac\s*tvv\s*khac)/.test(f);
    const mentionsNew =
      /(tvvm|tvv\s*moi|vao\s*lam(?:\s*trong)?\s*thang|cap\s*ma(?:\s*trong)?\s*thang|tuyen\s*moi)/.test(
        f
      );

    if (mentionsAny && !mentionsNew) {
      lastSubject = 'any';
    } else if (mentionsNew && !mentionsAny) {
      lastSubject = 'newHire';
    }

    // Trường hợp 1: Hàng bảng dọc (| Đối tượng | Ngưỡng IP | Mức thưởng | hoặc | Ngưỡng | Thưởng |)
    if (chunk.includes(' | ')) {
      const cells = chunk.split(' | ').map((s) => s.trim()).filter(Boolean);
      if (cells.length < 2) continue;
      if (/^(stt|tt|doi\s*tuong|hang\s*muc)/.test(foldVietnamese(cells[0])) && /(thuong|muc\s*thuong)/.test(f)) {
        continue;
      }
      // Tìm ô ngưỡng và ô thưởng từ phải sang trái
      const rewardCell = cells[cells.length - 1];
      const threshCell = cells[cells.length - 2];
      const minIP = parseThresholdMoney(threshCell, 'million') ?? parseThresholdMoney(chunk, 'million');
      const bonus = parseMoneyAmount(rewardCell, 'vnd');
      if (minIP && minIP >= 1_000_000 && bonus && bonus > 0) {
        if (mentionsAny || (!mentionsNew && lastSubject === 'any')) {
          anyTvvMinIP = minIP;
          anyTvvBonus = bonus;
        } else if (mentionsNew || lastSubject === 'newHire') {
          newHireTiers.push({ minIP, bonus });
        }
      }
      continue;
    }

    // Trường hợp 2: Dòng văn xuôi có thể chứa cả TVVm lẫn TVV bất kỳ hoặc nhiều bậc ngăn cách bởi dấu phẩy
    if (mentionsNew && mentionsAny) {
      const anyPos = f.search(/(?:tvv\s*(?:bat\s*ky|khac|hien\s*huu|con\s*lai)|cac\s*tvv\s*khac)/);
      const newPart = chunk.slice(0, anyPos);
      const anyPart = chunk.slice(anyPos);
      for (const t of extractInlineTiers(newPart, false, 'million')) {
        if (t.rewardType === 'fixed') {
          newHireTiers.push({ minIP: t.minThreshold, bonus: t.rewardValue });
        }
      }
      const anyTiers = extractInlineTiers(anyPart, false, 'million');
      if (anyTiers.length > 0 && anyTiers[0].rewardType === 'fixed') {
        anyTvvMinIP = anyTiers[0].minThreshold;
        anyTvvBonus = anyTiers[0].rewardValue;
      }
      continue;
    }

    const parsedInline = extractInlineTiers(chunk, false, 'million');
    for (const t of parsedInline) {
      if (t.rewardType !== 'fixed') continue;
      if (mentionsAny || (!mentionsNew && lastSubject === 'any')) {
        anyTvvMinIP = t.minThreshold;
        anyTvvBonus = t.rewardValue;
      } else if (mentionsNew || lastSubject === 'newHire') {
        newHireTiers.push({ minIP: t.minThreshold, bonus: t.rewardValue });
      }
    }
  }

  // Khử trùng lặp và sắp xếp giảm dần theo minIP cho newHireTiers
  const nhMap = new Map<number, number>();
  for (const t of newHireTiers) {
    nhMap.set(t.minIP, t.bonus);
  }
  const finalNewHireTiers: ForceDevPerTvvTier[] = Array.from(nhMap.entries())
    .map(([minIP, bonus]) => ({ minIP, bonus }))
    .sort((a, b) => b.minIP - a.minIP);

  const peakIpTiers = peakSection ? extractTiersFromSection(peakSection, false, maxCap) : [];

  return {
    newHireTiers: finalNewHireTiers,
    anyTvvMinIP,
    anyTvvBonus,
    peakIpTiers,
  };
}

function parseDivisionDualConfigFromText(
  text: string,
  maxCap?: number
): DivisionDualConfig {
  const folded = foldVietnamese(text);
  const peakIdx = folded.search(/(?:quan\s*ly\s*dinh\s*cao|\bql\s*dinh\s*cao|giai\s*quan\s*ly)/);
  const forceSection = peakIdx > 0 ? text.slice(0, peakIdx) : text;
  const peakSection = peakIdx > 0 ? text.slice(peakIdx) : '';

  // 1. Ngưỡng IP tối thiểu mỗi TVTC/TTN
  let tvvMinIP = 12_000_000;
  const ipMatch =
    /(?:IP|PĐT|phí|đạt)[^.\n\r|;]{0,25}?(?:>=|từ|tối\s*thiểu)\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trđ|trd|tr|đồng|đ)/i.exec(
      forceSection
    );
  if (ipMatch) {
    const val = parseMoneyAmount(`${ipMatch[1]} ${ipMatch[2]}`, 'million');
    if (val !== null && val >= 3_000_000 && val <= 100_000_000) {
      tvvMinIP = val;
    }
  }

  const fForce = foldVietnamese(forceSection);
  const onlyNewHiredInMonth =
    /(vao\s*lam(?:\s*trong)?\s*thang|tuyen\s*moi|cap\s*ma(?:\s*trong)?\s*thang|tvvm|vao\s*lam\s*t\d{1,2})/.test(
      fForce
    );
  const includePumPersonal =
    /(ttn|pum|tien\s*truong\s*nhom)/.test(fForce) ||
    !/khong\s*tinh[^.\n]{0,25}(?:ttn|pum)/.test(fForce);

  // 2. Bảng bậc số lượng TVTC/TTN đạt chuẩn
  const rawForceTiers = extractTiersFromSection(forceSection, true);
  const forceTiers: DivisionForceTier[] = rawForceTiers
    .filter((t) => t.rewardType === 'fixed' && t.minThreshold >= 1 && t.minThreshold <= 100)
    .map((t) => ({ minCount: t.minThreshold, bonus: t.rewardValue }))
    .sort((a, b) => a.minCount - b.minCount);

  // 3. Bảng bậc Giải Quản lý đỉnh cao IP Ban
  const peakIpTiers = peakSection ? extractTiersFromSection(peakSection, false, maxCap) : [];

  return {
    tvvMinIP,
    onlyNewHiredInMonth,
    includePumPersonal,
    forceTiers,
    peakIpTiers,
  };
}

function parseRecruitmentDriveConfigFromText(text: string): RecruitmentDriveConfig {
  const fAll = foldVietnamese(text);

  // 1. Ngưỡng IP đạt chuẩn
  let minIP = 15_000_000;
  const ipMatch =
    /(?:IP|PĐT|phí|đạt)[^.\n\r|;]{0,25}?(?:>=|từ|tối\s*thiểu)\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trđ|trd|tr|đồng|đ)/i.exec(
      text
    );
  if (ipMatch) {
    const val = parseMoneyAmount(`${ipMatch[1]} ${ipMatch[2]}`, 'million');
    if (val !== null && val >= 3_000_000 && val <= 100_000_000) {
      minIP = val;
    }
  }

  const requireAS1 = /(as1|dao\s*tao|khoa\s*hoc|nen\s*tang)/.test(fAll);

  let codeBonusTvv: number | undefined;
  let codeBonusRecruiter: number | undefined;
  let sameMonthBonusTvv: number | undefined;
  let sameMonthBonusRecruiter: number | undefined;
  let cumulativeBonusTvv: number | undefined;
  let cumulativeBonusRecruiter: number | undefined;

  // 2a. Đọc từ bảng ` | ` (hàng: Thưởng cấp mã | TVVm | NTD; Đạt ngay tháng cấp mã | ...; Đạt lũy kế 2 tháng | ...)
  const lines = text.split('\n').filter(Boolean);
  let tvvColIdx = 1;
  let ntdColIdx = 2;
  for (const line of lines) {
    if (!line.includes(' | ')) continue;
    const cells = line.split(' | ').map((s) => s.trim());
    if (cells.length < 2) continue;
    const rowFold = foldVietnamese(line);

    // Hàng tiêu đề cột xác định vị trí cột TVVm và NTD
    if (
      /(tvvm|tvv\s*moi)/.test(rowFold) &&
      /(ntd|nguoi\s*tuyen\s*dung)/.test(rowFold) &&
      !extractAllExplicitMoney(line).length
    ) {
      cells.forEach((c, idx) => {
        const cf = foldVietnamese(c);
        if (/(tvvm|tvv\s*moi)/.test(cf)) tvvColIdx = idx;
        if (/(ntd|nguoi\s*tuyen\s*dung)/.test(cf)) ntdColIdx = idx;
      });
      continue;
    }

    const label = foldVietnamese(cells[0]);
    const tvvVal = cells[tvvColIdx] !== undefined ? parseMoneyAmount(cells[tvvColIdx], 'vnd', true) : null;
    const ntdVal = cells[ntdColIdx] !== undefined ? parseMoneyAmount(cells[ntdColIdx], 'vnd', true) : null;

    if (/(luy\s*ke|2\s*thang|thang\s*thu\s*2|thang\s*lien\s*ke)/.test(label)) {
      if (tvvVal !== null) cumulativeBonusTvv = tvvVal;
      if (ntdVal !== null) cumulativeBonusRecruiter = ntdVal;
    } else if (/(ngay\s*thang|trong\s*thang|thang\s*dau|thang\s*1|\bt1\b)/.test(label)) {
      if (tvvVal !== null) sameMonthBonusTvv = tvvVal;
      if (ntdVal !== null) sameMonthBonusRecruiter = ntdVal;
    } else if (/cap\s*ma/.test(label)) {
      if (tvvVal !== null) codeBonusTvv = tvvVal;
      if (ntdVal !== null) codeBonusRecruiter = ntdVal;
    }
  }

  // 2b. Đọc từ văn xuôi / tóm tắt
  const extractPair = (clause: string): { tvv?: number; ntd?: number } => {
    const out: { tvv?: number; ntd?: number } = {};
    // Nếu có dấu ":" ngăn cách phần mô tả điều kiện với phần thưởng (vd "TVVm ... đạt IP >= 15tr: Cấp mã thưởng TVVm 500k & NTD 500k")
    const afterColon = clause.includes(':') ? clause.slice(clause.indexOf(':') + 1) : clause;
    // Loại bỏ mệnh đề điều kiện IP (>= 15tr) để không nhầm ngưỡng IP thành mức thưởng TVVm
    const cleanClause = afterColon.replace(
      /(?:đạt\s*)?(?:IP|PĐT|phí)?\s*(?:>=|từ)\s*\d+(?:[.,]\d+)?\s*(?:triệu\s*đồng|triệu|trđ|trd|tr|đồng|đ)/gi,
      ' '
    );
    const tvvM =
      /(?:TVVm|TVV\s*mới|TVV)\s*(?:nhận|thưởng|được|:|\+)?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trđ|trd|tr|nghìn\s*đồng|nghìn|ngàn|k|đồng|đ)/i.exec(
        cleanClause
      );
    if (tvvM) {
      const v = parseMoneyAmount(`${tvvM[1]} ${tvvM[2]}`, 'vnd', true);
      if (v !== null) out.tvv = v;
    }
    const ntdM =
      /(?:NTD|người\s*tuyển\s*dụng)\s*(?:nhận|thưởng|được|:|\+)?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(triệu\s*đồng|triệu|trđ|trd|tr|nghìn\s*đồng|nghìn|ngàn|k|đồng|đ)/i.exec(
        cleanClause
      );
    if (ntdM) {
      const v = parseMoneyAmount(`${ntdM[1]} ${ntdM[2]}`, 'vnd', true);
      if (v !== null) out.ntd = v;
    }
    return out;
  };

  if (codeBonusTvv === undefined || sameMonthBonusTvv === undefined || cumulativeBonusTvv === undefined) {
    const clauses = splitProseSentences(text);
    const compactMoneyUnit =
      '(\\d{1,3}(?:[.,]\\d{3})+|\\d+(?:[.,]\\d+)?)\\s*(?:triệu\\s*đồng|triệu|trđ|trd|tr|nghìn\\s*đồng|nghìn|ngàn|k|đồng|đ)';
    const compactTvvRegex = new RegExp(
      `(?:TVVm|TVV\\s*mới)\\s*[:.]?\\s*(${compactMoneyUnit})\\s*\\+\\s*(${compactMoneyUnit})(?:\\s*\\/\\s*lũy\\s*kế(?:\\s*2\\s*(?:tháng|T))?\\s*(${compactMoneyUnit})\\s*\\+\\s*(${compactMoneyUnit}))?`,
      'i'
    );
    const compactNtdRegex = new RegExp(
      `(?:NTD|người\\s*tuyển\\s*dụng)\\s*[:.]?\\s*(${compactMoneyUnit})\\s*\\+\\s*(${compactMoneyUnit})(?:\\s*\\/\\s*lũy\\s*kế(?:\\s*2\\s*(?:tháng|T))?\\s*(${compactMoneyUnit})\\s*\\+\\s*(${compactMoneyUnit}))?`,
      'i'
    );
    for (const clause of clauses) {
      if (clause.includes(' | ')) continue;
      const cf = foldVietnamese(clause);
      // Hỗ trợ dạng nén: "TVVm 500k+1tr / lũy kế 500k+500k; NTD 500k+500k / lũy kế 500k+0đ"
      const compactTvv = compactTvvRegex.exec(clause);
      if (compactTvv) {
        const c1 = parseMoneyAmount(compactTvv[1], 'vnd', true);
        const c2 = parseMoneyAmount(compactTvv[3], 'vnd', true);
        const c4 = compactTvv[7] ? parseMoneyAmount(compactTvv[7], 'vnd', true) : null;
        if (c1 !== null && codeBonusTvv === undefined) codeBonusTvv = c1;
        if (c2 !== null && sameMonthBonusTvv === undefined) sameMonthBonusTvv = c2;
        if (c4 !== null && cumulativeBonusTvv === undefined) cumulativeBonusTvv = c4;
      }
      const compactNtd = compactNtdRegex.exec(clause);
      if (compactNtd) {
        const n1 = parseMoneyAmount(compactNtd[1], 'vnd', true);
        const n2 = parseMoneyAmount(compactNtd[3], 'vnd', true);
        const n4 = compactNtd[7] ? parseMoneyAmount(compactNtd[7], 'vnd', true) : null;
        if (n1 !== null && codeBonusRecruiter === undefined) codeBonusRecruiter = n1;
        if (n2 !== null && sameMonthBonusRecruiter === undefined) sameMonthBonusRecruiter = n2;
        if (n4 !== null && cumulativeBonusRecruiter === undefined) cumulativeBonusRecruiter = n4;
      }

      const pair = extractPair(clause);
      if (/(luy\s*ke|2\s*thang|thang\s*thu\s*2)/.test(cf)) {
        if (pair.tvv !== undefined && cumulativeBonusTvv === undefined) {
          cumulativeBonusTvv = pair.tvv;
        }
        if (pair.ntd !== undefined && cumulativeBonusRecruiter === undefined) {
          cumulativeBonusRecruiter = pair.ntd;
        }
      } else if (/(ngay\s*thang|trong\s*thang\s*cap\s*ma|thang\s*dau|dat\s*ngay)/.test(cf)) {
        if (pair.tvv !== undefined && sameMonthBonusTvv === undefined) {
          sameMonthBonusTvv = pair.tvv;
        }
        if (pair.ntd !== undefined && sameMonthBonusRecruiter === undefined) {
          sameMonthBonusRecruiter = pair.ntd;
        }
      } else if (/cap\s*ma/.test(cf)) {
        if (pair.tvv !== undefined && codeBonusTvv === undefined) {
          codeBonusTvv = pair.tvv;
        }
        if (pair.ntd !== undefined && codeBonusRecruiter === undefined) {
          codeBonusRecruiter = pair.ntd;
        }
      }
    }
  }

  return {
    minIP,
    requireAS1,
    codeBonusTvv: codeBonusTvv ?? 500_000,
    codeBonusRecruiter: codeBonusRecruiter ?? 500_000,
    sameMonthBonusTvv: sameMonthBonusTvv ?? 1_000_000,
    sameMonthBonusRecruiter: sameMonthBonusRecruiter ?? 500_000,
    cumulativeBonusTvv: cumulativeBonusTvv ?? 500_000,
    cumulativeBonusRecruiter: cumulativeBonusRecruiter ?? 0,
  };
}

// ============================================================================
// NHẬN DIỆN ĐỐI TƯỢNG & MẪU CÔNG VĂN TỔNG QUÁT
// ============================================================================

function detectGenericTargets(text: string): MemoTargetRole[] {
  // Ưu tiên tìm dòng "Đối tượng áp dụng"
  const lines = text.split('\n');
  const targetLine = lines.find((l) => /doi\s*tuong(?:\s*ap\s*dung)?/i.test(foldVietnamese(l)));
  const scope = foldVietnamese(targetLine || lines.slice(0, 12).join(' '));

  const targets: MemoTargetRole[] = [];
  if (/(tvvm|tvv\s*moi\s*cap\s*ma|tvv\s*vao\s*lam\s*trong\s*thang)/.test(scope)) {
    targets.push('TVVm_MONTH');
  }
  if (/(\btvv\b|\btvtc\b|tu\s*van\s*vien|tu\s*van\s*tai\s*chinh)/.test(scope)) {
    targets.push('TVV');
  }
  if (/(\bpum\b|\bttn\b|tien\s*truong\s*nhom)/.test(scope)) {
    targets.push('PUM');
  }
  if (/(\bum\b|\btn\b|truong\s*nhom)/.test(scope)) {
    targets.push('UM');
  }
  if (/(\bbm\b|\btb\b|truong\s*ban)/.test(scope)) {
    targets.push('BM');
  }

  return targets.length > 0 ? targets : ['TVV'];
}

function detectTemplate(
  text: string,
  appliesToBmDirectGroup: boolean
):
  | 'heritage_dual'
  | 'force_dev_group'
  | 'division_dual'
  | 'recruitment_drive'
  | 'per_contract_afyp'
  | 'per_contract_ip'
  | 'qualified_tvv_count'
  | 'total_ip'
  | 'gift_only' {
  const f = foldVietnamese(text);

  // 1. Giải HĐ Di sản + Thưởng Đặc biệt (TVV — CV 3177, CV 2856, T12+)
  if (
    (/di\s*san/.test(f) && /(dac\s*biet|duy\s*tri|nang\s*dong|hop\s*dong)/.test(f)) ||
    (/thuong\s*dac\s*biet/.test(f) && /(thang\s*lien\s*truoc|duy\s*tri)/.test(f))
  ) {
    return 'heritage_dual';
  }

  // 2 & 3. Đồng lòng tạo kỳ tích Cấp Quản lý (PTLL + QL Đỉnh cao): phân biệt TN/Nhóm trực tiếp vs TB/Toàn Ban
  if (/(phat\s*trien\s*luc\s*luong|\bptll\b)/.test(f) && /(quan\s*ly\s*dinh\s*cao|\bql\s*dinh\s*cao)/.test(f)) {
    const hasCountForceTiers =
      /(?:>=|tu\s+)\d{1,2}\s*(?:(?:-|den(?:\s+duoi)?)\s*<?\s*\d{1,2}\s*)?(?:tvtc|tvv|ttn|nguoi)/.test(f) &&
      /(ip\s*ban|toan\s*ban|truong\s*ban|\bbm\b|\btb\b)/.test(f);
    const isDirectGroupRole =
      appliesToBmDirectGroup ||
      /(truong\s*nhom|\btn\b|\bum\b|ip\s*nhom|nhom\s*truc\s*tiep|tvv\s*bat\s*ky|tvv\s*khac|moi\s*tvv)/.test(f);

    if (hasCountForceTiers && !isDirectGroupRole) {
      return 'division_dual';
    }
    if (isDirectGroupRole) {
      return 'force_dev_group';
    }
    return 'division_dual';
  }

  // 4. Tuyển dụng & Thúc đẩy TVVm (CV 2784 & các đợt tuyển dụng T12/2027 — nhận diện cả bản tóm tắt không ghi chữ "cấp mã")
  const hasRecruiterSignal = /(tuyen\s*dung|nguoi\s*tuyen\s*dung|\bntd\b)/.test(f);
  const hasNewTvvSignal = /(tvvm|tvv\s*moi)/.test(f);
  if (
    hasRecruiterSignal &&
    ((/cap\s*ma/.test(f) && /(luy\s*ke|thuc\s*day|ngay\s*thang\s*cap\s*ma)/.test(f)) ||
      (hasNewTvvSignal && /(\bntd\b|nguoi\s*tuyen\s*dung)/.test(f) && /luy\s*ke/.test(f)))
  ) {
    return 'recruitment_drive';
  }

  // 5. Đếm số TVV đạt chuẩn cho Quản lý (vd Thủ lĩnh dẫn đường CV 2775 / bản T12)
  if (
    /(thu\s*linh\s*dan\s*duong|so\s*(?:luong\s*)?tvv\s*dat\s*chuan)/.test(f) ||
    (/(truong\s*nhom|\btn\b|\bum\b|truong\s*ban|\bbm\b)/.test(f) &&
      /(?:>=|tu\s+)?\d+\s*(?:hd|hop\s*dong)\s*chuan/.test(f) &&
      /\b\d\s*tvv\b/.test(f))
  ) {
    return 'qualified_tvv_count';
  }

  // 6. Xét bậc theo AFYP từng HĐ, tính % × PĐT/HĐ (Tiếp đà về đích & công văn tương tự)
  if (
    /(afyp\s*\/\s*hd|afyp\s*(?:tung|moi)\s*(?:hd|hop\s*dong)|theo\s*afyp|muc\s*afyp|tiep\s*da\s*ve\s*dich)/.test(
      f
    )
  ) {
    return 'per_contract_afyp';
  }

  // 7. Xét bậc theo PĐT/IP từng HĐ (Nhấn ga khởi động & công văn tương tự)
  if (
    /(pdt\s*\/\s*hd|ip\s*\/\s*hd|(?:pdt|ip)\s*(?:tung|moi)\s*(?:hd|hop\s*dong)|theo\s*(?:tung|moi)\s*(?:hd|hop\s*dong)|tren\s*moi\s*(?:hd|hop\s*dong)|nhan\s*ga\s*khoi\s*dong)/.test(
      f
    )
  ) {
    return 'per_contract_ip';
  }

  // 8. Chỉ có quà hiện vật / chuyến đi
  if (
    /(ve\s*du\s*lich|cap\s*da|mu\s*bao\s*hiem|vali|qua\s*tang\s*hien\s*vat)/.test(f) &&
    !/\d+\s*%/.test(f) &&
    extractAllExplicitMoney(text).length === 0
  ) {
    return 'gift_only';
  }

  return 'total_ip';
}

function extractApDungDonVi(text: string): string | undefined {
  // 1. Dòng ghi tường minh "Đơn vị áp dụng:", "Don vi ap dung:", "Phạm vi áp dụng:", "Áp dụng tại:"
  const explicitMatch =
    /(?:Đơn\s*vị\s*áp\s*dụng|Don\s*vi\s*ap\s*dung|Phạm\s*vi\s*áp\s*dụng|Pham\s*vi\s*ap\s*dung|Áp\s*dụng\s*(?:tại|cho\s*(?:các\s*)?đơn\s*vị)|Ap\s*dung\s*(?:tai|cho\s*(?:cac\s*)?don\s*vi))\s*[:.]?\s*([^\n\r;]{4,180})/i.exec(
      text
    );
  if (explicitMatch) {
    return explicitMatch[1].replace(/[.;]+$/, '').trim();
  }

  // 2. Cụm số lượng TTKD cụ thể (vd: "05 TTKD Cầu Kiệu 1, Cầu Kiệu 2, Vĩnh Hội 1, Tây Đô 1, Thăng Long 1")
  const ttkdListMatch = /(\d{1,2}\s*TTKD[^\n\r;]{2,160})/i.exec(text);
  if (ttkdListMatch) {
    return ttkdListMatch[1].replace(/[.;]+$/, '').trim();
  }

  // 3. Dòng "Kính gửi:" / "Kinh gui:" nếu nhắc tới TTKD / Dự án / Công ty thành viên
  const kinhGuiMatch = /(?:Kính\s*gửi|Kinh\s*gui)\s*[:.]?\s*([^\n\r;]{4,180})/i.exec(text);
  if (
    kinhGuiMatch &&
    /(?:TTKD|Dự\s*án|Du\s*an|Công\s*ty|Cong\s*ty|Chi\s*nhánh|Chi\s*nhanh|Đơn\s*vị|Don\s*vi)/i.test(
      kinhGuiMatch[1]
    )
  ) {
    return kinhGuiMatch[1].replace(/[.;]+$/, '').trim();
  }

  return undefined;
}

// ============================================================================
// HÀM XUẤT CHÍNH: parseBvntMemoTextOffline
// ============================================================================

/**
 * Phân tích văn bản công văn BVNT tiếng Việt hoàn toàn Offline thành cấu trúc `MemoProgram` JSON
 * sẵn sàng áp dụng tính thưởng ngay (tương thích 100% với memoEngine).
 */
export function parseBvntMemoTextOffline(
  rawText: string,
  fallbackName?: string
): OfflineParsedMemoResult {
  const text = normalizeRawText(rawText);
  const detectedSummary: string[] = [];

  const appliesToBmDirectGroup = extractAppliesToBmDirectGroup(text);
  const excludePersonalContracts = extractExcludePersonalContracts(text);
  const roundToThousand = extractRoundToThousand(text);
  const apDungDonVi = extractApDungDonVi(text);
  const recognizedTemplate = detectTemplate(text, appliesToBmDirectGroup);

  detectedSummary.push(
    `Mẫu nhận diện: ${TEMPLATE_LABELS[recognizedTemplate] || recognizedTemplate}`
  );

  // Ngày áp dụng & Hạn phát hành
  const dateRange = extractDateRange(text);
  const startDate = dateRange?.startDate || '2026-11-01';
  const endDate = dateRange?.endDate || '2026-11-30';
  const applicablePeriod = computeApplicablePeriod(startDate, endDate);
  const maxIssueDate = extractMaxIssueDate(text, endDate);

  // Số công văn & Tên chương trình
  const docNumber =
    extractDocNumber(text) ||
    `MEMO-${applicablePeriod ? `T${applicablePeriod.slice(5, 7)}/${applicablePeriod.slice(0, 4)}` : '2026'}`;
  const name = extractProgramName(text, fallbackName);
  const maxCap = extractMaxCap(text);

  detectedSummary.push(`Số công văn: ${docNumber}`);
  if (apDungDonVi) {
    detectedSummary.push(`Đơn vị áp dụng: ${apDungDonVi}`);
  }
  detectedSummary.push(`Thời gian áp dụng: ${formatDateVN(startDate)} – ${formatDateVN(endDate)}`);
  if (maxIssueDate) {
    detectedSummary.push(`Hạn ngày phát hành HĐ: ${formatDateVN(maxIssueDate)}`);
  }
  if (roundToThousand) {
    detectedSummary.push('Làm tròn tiền thưởng đến hàng ngàn đồng (1.000 đ)');
  }
  if (maxCap) {
    detectedSummary.push(`Trần thưởng tối đa: ${formatMillion(maxCap, 0)}`);
  }

  // Khởi tạo đối tượng MemoProgram cơ sở
  const baseMemo: MemoProgram = {
    id: generateId('memo'),
    name,
    docNumber,
    startDate,
    endDate,
    enabled: true,
    description: '',
    targets: ['TVV'],
    applicablePeriod: applicablePeriod || undefined,
    maxIssueDate,
    roundToThousand: roundToThousand || undefined,
    excludePersonalContracts: excludePersonalContracts || undefined,
    appliesToBmDirectGroup: appliesToBmDirectGroup || undefined,
    apDungDonVi,
    conditionType: 'total_ip',
    filterByContractDate: recognizedTemplate !== 'recruitment_drive',
    maxCap,
    tiers: [],
  };

  // Xử lý từng loại mẫu công văn
  if (recognizedTemplate === 'heritage_dual') {
    const heritageConfig = parseHeritageConfigFromText(text, maxCap);
    baseMemo.targets = ['TVV'];
    baseMemo.conditionType = 'per_contract_ip';
    baseMemo.filterByContractDate = true;
    baseMemo.heritageConfig = heritageConfig;
    baseMemo.tiers = heritageConfig.contractTiers.map((t, idx) => ({
      id: `h_${idx + 1}`,
      minThreshold: t.minIP,
      rewardType: 'fixed',
      rewardValue: t.baseBonus,
    }));

    const ctSummary = heritageConfig.contractTiers
      .map(
        (t) =>
          `>=${formatMillion(t.minIP, 0)} (${formatShortVND(t.baseBonus)}+${formatShortVND(
            t.prevActiveBonus
          )}+${formatShortVND(t.newHireBonus)})`
      )
      .join(', ');
    const spSummary = heritageConfig.specialTiers
      .map(
        (s) =>
          `>=${formatMillion(s.minThreshold, 0)}: ${
            s.rewardType === 'percent_ip' ? `${s.rewardValue}%` : formatShortVND(s.rewardValue)
          }`
      )
      .join(', ');

    if (ctSummary) {
      detectedSummary.push(
        `Giải HĐ Di sản (${heritageConfig.contractTiers.length} bậc, ĐK duy trì tháng trước >= ${formatMillion(
          heritageConfig.prevMonthMinIP,
          0
        )}): ${ctSummary}`
      );
    }
    if (spSummary) {
      detectedSummary.push(`Thưởng Đặc biệt (${heritageConfig.specialTiers.length} bậc): ${spSummary}`);
    }
    baseMemo.description = `Giải HĐ Di sản (${ctSummary || 'theo công văn'}). Thưởng Đặc biệt: ${
      spSummary || 'theo công văn'
    }.`;
  } else if (recognizedTemplate === 'force_dev_group') {
    const forceDevConfig = parseForceDevPerTvvConfigFromText(text, maxCap);
    baseMemo.targets = appliesToBmDirectGroup ? ['UM', 'BM'] : ['UM'];
    baseMemo.conditionType = 'total_ip';
    baseMemo.filterByContractDate = true;
    baseMemo.excludePersonalContracts = excludePersonalContracts || true;
    baseMemo.appliesToBmDirectGroup = appliesToBmDirectGroup;
    baseMemo.forceDevPerTvvConfig = forceDevConfig;
    baseMemo.tiers = forceDevConfig.peakIpTiers;

    if (appliesToBmDirectGroup) {
      detectedSummary.push('Áp dụng cho cả Trưởng nhóm (TN/UM) và Trưởng ban (TB/BM) QL nhóm trực tiếp');
    }
    if (baseMemo.excludePersonalContracts) {
      detectedSummary.push('Loại trừ HĐ bán hàng cá nhân của TN/TB');
    }
    const nhSummary = forceDevConfig.newHireTiers
      .map((t) => `TVVm >=${formatMillion(t.minIP, 0)}: ${formatShortVND(t.bonus)}`)
      .join(', ');
    const anyPart =
      forceDevConfig.anyTvvMinIP && forceDevConfig.anyTvvBonus
        ? `; TVV khác >=${formatMillion(forceDevConfig.anyTvvMinIP, 0)}: ${formatShortVND(
            forceDevConfig.anyTvvBonus
          )}`
        : '';
    if (nhSummary || anyPart) {
      detectedSummary.push(`Giải PTLL từng TVV: ${nhSummary}${anyPart}`);
    }
    const pkSummary = forceDevConfig.peakIpTiers
      .map(
        (t) =>
          `>=${formatMillion(t.minThreshold, 0)}: ${
            t.rewardType === 'percent_ip' ? `${t.rewardValue}%` : formatShortVND(t.rewardValue)
          }`
      )
      .join(', ');
    if (pkSummary) {
      detectedSummary.push(`Giải QL Đỉnh cao nhóm (${forceDevConfig.peakIpTiers.length} bậc): ${pkSummary}`);
    }
    baseMemo.description = `Giải PTLL (${nhSummary}${anyPart}). Giải QL Đỉnh cao: ${pkSummary}.`;
  } else if (recognizedTemplate === 'division_dual') {
    const divisionConfig = parseDivisionDualConfigFromText(text, maxCap);
    baseMemo.targets = ['BM'];
    baseMemo.conditionType = 'total_ip';
    baseMemo.filterByContractDate = true;
    baseMemo.divisionDualConfig = divisionConfig;
    baseMemo.tiers = divisionConfig.peakIpTiers;

    const ftSummary = divisionConfig.forceTiers
      .map((t) => `>=${t.minCount} TVV: ${formatShortVND(t.bonus)}`)
      .join(', ');
    const pkSummary = divisionConfig.peakIpTiers
      .map(
        (t) =>
          `>=${formatMillion(t.minThreshold, 0)}: ${
            t.rewardType === 'percent_ip' ? `${t.rewardValue}%` : formatShortVND(t.rewardValue)
          }`
      )
      .join(', ');
    if (ftSummary) {
      detectedSummary.push(
        `Giải PTLL Ban (TVTC/TTN >= ${formatMillion(divisionConfig.tvvMinIP, 0)}): ${ftSummary}`
      );
    }
    if (pkSummary) {
      detectedSummary.push(`Giải QL Đỉnh cao Ban (${divisionConfig.peakIpTiers.length} bậc): ${pkSummary}`);
    }
    baseMemo.description = `Giải PTLL toàn Ban (${ftSummary}). Giải QL Đỉnh cao Ban: ${pkSummary}.`;
  } else if (recognizedTemplate === 'recruitment_drive') {
    const recruitConfig = parseRecruitmentDriveConfigFromText(text);
    baseMemo.targets = ['TVVm_MONTH', 'PUM', 'UM', 'BM'];
    baseMemo.conditionType = 'total_ip';
    baseMemo.onlyNewHiredInEvalMonth = true;
    baseMemo.filterByContractDate = false;
    baseMemo.recruitmentDriveConfig = recruitConfig;
    baseMemo.tiers = [
      {
        id: 'tier_1',
        minThreshold: recruitConfig.minIP,
        rewardType: 'fixed',
        rewardValue: recruitConfig.codeBonusTvv + recruitConfig.sameMonthBonusTvv,
      },
    ];

    detectedSummary.push(
      `Điều kiện TVVm: IP >= ${formatMillion(recruitConfig.minIP, 0)}${
        recruitConfig.requireAS1 ? ' + hoàn thành đào tạo nền tảng AS1.i.1' : ''
      }`
    );
    detectedSummary.push(
      `Thưởng cấp mã: TVVm ${formatShortVND(recruitConfig.codeBonusTvv)}, NTD ${formatShortVND(
        recruitConfig.codeBonusRecruiter
      )}`
    );
    detectedSummary.push(
      `Đạt ngay tháng cấp mã: TVVm +${formatShortVND(
        recruitConfig.sameMonthBonusTvv
      )}, NTD +${formatShortVND(recruitConfig.sameMonthBonusRecruiter)}`
    );
    detectedSummary.push(
      `Đạt lũy kế 2 tháng: TVVm +${formatShortVND(
        recruitConfig.cumulativeBonusTvv
      )}, NTD +${formatShortVND(recruitConfig.cumulativeBonusRecruiter)}`
    );
    baseMemo.description = `TVVm đạt IP >= ${formatMillion(
      recruitConfig.minIP,
      0
    )}: Cấp mã (TVVm ${formatShortVND(recruitConfig.codeBonusTvv)} / NTD ${formatShortVND(
      recruitConfig.codeBonusRecruiter
    )}); Đạt ngay T1 (+${formatShortVND(recruitConfig.sameMonthBonusTvv)} / +${formatShortVND(
      recruitConfig.sameMonthBonusRecruiter
    )}); Lũy kế 2T (+${formatShortVND(recruitConfig.cumulativeBonusTvv)} / +${formatShortVND(
      recruitConfig.cumulativeBonusRecruiter
    )}).`;
  } else if (recognizedTemplate === 'per_contract_afyp') {
    const minContractIP = extractMinContractIP(text);
    const tiers = extractTiersFromSection(text, false, maxCap);
    baseMemo.targets = detectGenericTargets(text);
    baseMemo.conditionType = 'per_contract_afyp';
    baseMemo.filterByContractDate = true;
    baseMemo.minContractIP = minContractIP;
    baseMemo.tiers = tiers;

    if (minContractIP) {
      detectedSummary.push(`Điều kiện tối thiểu/HĐ: PĐT (IP) >= ${formatMillion(minContractIP, 0)}`);
    }
    const tierDesc = tiers
      .map(
        (t) =>
          `AFYP >= ${formatMillion(t.minThreshold, 0)}: ${
            t.rewardType === 'percent_ip' ? `${t.rewardValue}% × PĐT/HĐ` : formatShortVND(t.rewardValue)
          }`
      )
      .join(', ');
    if (tierDesc) {
      detectedSummary.push(`Đã trích xuất ${tiers.length} bậc thưởng AFYP/HĐ: ${tierDesc}`);
    }
    baseMemo.description = `Xét theo AFYP/HĐ (${
      minContractIP ? `ĐK PĐT/HĐ >= ${formatMillion(minContractIP, 0)}, ` : ''
    }${tierDesc || 'theo bảng thưởng'}).`;
  } else if (recognizedTemplate === 'qualified_tvv_count') {
    const minContractAFYP = extractMinContractAFYP(text);
    const minContractIP = extractMinContractIP(text);
    const minContractsMatch = /(?:>=|từ|tối\s*thiểu)\s*(\d{1,2})\s*(?:HĐ|hợp\s*đồng)/i.exec(text);
    const minContractsPerTvv = minContractsMatch ? Math.max(1, parseInt(minContractsMatch[1], 10)) : 1;
    const tiers = extractTiersFromSection(text, true, maxCap);
    baseMemo.targets = detectGenericTargets(text);
    if (!baseMemo.targets.some((t) => t === 'UM' || t === 'BM' || t === 'PUM')) {
      baseMemo.targets = ['UM', 'BM'];
    }
    baseMemo.conditionType = 'qualified_tvv_count';
    baseMemo.minContractAFYP = minContractAFYP;
    baseMemo.minContractIP = minContractIP;
    baseMemo.minContractsPerTvv = minContractsPerTvv;
    baseMemo.tvvMinIPForCount = minContractsPerTvv > 1 ? 0 : 12_000_000;
    baseMemo.tiers = tiers;

    const tierDesc = tiers
      .map((t) => `>= ${t.minThreshold} TVV: ${formatShortVND(t.rewardValue)}`)
      .join(', ');
    if (tierDesc) {
      detectedSummary.push(`Đã trích xuất ${tiers.length} bậc theo số TVV đạt chuẩn: ${tierDesc}`);
    }
    baseMemo.description = `Thưởng theo số lượng TVV đạt chuẩn (${tierDesc || 'theo công văn'}).`;
  } else {
    // per_contract_ip | total_ip | gift_only
    const conditionType: MemoConditionType =
      recognizedTemplate === 'per_contract_ip'
        ? 'per_contract_ip'
        : recognizedTemplate === 'gift_only'
        ? 'gift_only'
        : 'total_ip';
    const minContractIP = extractMinContractIP(text);
    const minContractAFYP = extractMinContractAFYP(text);
    const tiers = conditionType === 'gift_only' ? [] : extractTiersFromSection(text, false, maxCap);

    baseMemo.targets = detectGenericTargets(text);
    baseMemo.conditionType = conditionType;
    baseMemo.filterByContractDate = Boolean(dateRange);
    // Với per_contract_ip, chỉ gán minContractIP nếu nhỏ hơn bậc thấp nhất (tránh lọc trùng với bậc 1)
    if (
      minContractIP &&
      (conditionType !== 'per_contract_ip' ||
        tiers.length === 0 ||
        minContractIP < tiers[0].minThreshold)
    ) {
      baseMemo.minContractIP = minContractIP;
      detectedSummary.push(`Điều kiện tối thiểu/HĐ: PĐT (IP) >= ${formatMillion(minContractIP, 0)}`);
    }
    if (minContractAFYP) {
      baseMemo.minContractAFYP = minContractAFYP;
      detectedSummary.push(`Điều kiện tối thiểu/HĐ: AFYP >= ${formatMillion(minContractAFYP, 0)}`);
    }
    baseMemo.tiers =
      tiers.length > 0
        ? tiers
        : conditionType === 'gift_only'
        ? [
            {
              id: 'tier_1',
              minThreshold: 12_000_000,
              rewardType: 'gift',
              rewardValue: 0,
              giftLabel: 'Quà hiện vật thi đua (kiểm tra theo công văn)',
            },
          ]
        : [{ id: 'tier_1', minThreshold: 12_000_000, rewardType: 'fixed', rewardValue: 1_000_000 }];

    if (tiers.length > 0) {
      const tierDesc = tiers
        .map(
          (t) =>
            `>= ${formatMillion(t.minThreshold, 0)}: ${
              t.rewardType === 'percent_ip' ? `${t.rewardValue}%` : formatShortVND(t.rewardValue)
            }`
        )
        .join(', ');
      detectedSummary.push(`Đã trích xuất ${tiers.length} bậc thưởng: ${tierDesc}`);
      baseMemo.description = `${
        conditionType === 'per_contract_ip' ? 'Thưởng theo PĐT/HĐ' : 'Thưởng theo Tổng IP'
      }: ${tierDesc}.`;
    } else {
      detectedSummary.push(
        'Chưa tìm thấy bảng số bậc thưởng rõ ràng trong văn bản — đã tạo bản nháp để bạn tinh chỉnh trực quan.'
      );
      baseMemo.description = text.slice(0, 320);
    }
  }

  detectedSummary.push(`Đối tượng áp dụng: ${baseMemo.targets.join(', ')}`);

  return {
    memo: baseMemo,
    detectedSummary,
    recognizedTemplate,
  };
}
