/**
 * Các hàm tiện ích định dạng tiền tệ VNĐ, triệu đồng (trđ), ngày tháng và thâm niên
 * chuẩn Bảo Việt Nhân Thọ 2026.
 */

export function formatVND(amount: number, withUnit = true): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = safe.toLocaleString('vi-VN');
  return withUnit ? `${formatted} đ` : formatted;
}

export function formatMillion(amount: number, decimals = 1, withUnit = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const millions = safe / 1_000_000;
  const formatted = millions.toLocaleString('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return withUnit ? `${formatted} trđ` : formatted;
}

export function formatShortVND(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(safe) >= 1_000_000_000) {
    return `${(safe / 1_000_000_000).toLocaleString('vi-VN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} tỷ`;
  }
  if (Math.abs(safe) >= 1_000_000) {
    return formatMillion(safe, 1, true);
  }
  if (Math.abs(safe) >= 1_000) {
    return `${Math.round(safe / 1_000).toLocaleString('vi-VN')}k`;
  }
  return formatVND(safe);
}

export function formatPercent(ratio: number, decimals = 1): string {
  const pct = (Number.isFinite(ratio) ? ratio : 0) * 100;
  return `${pct.toLocaleString('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function formatDateVN(isoDate?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatMonthYearVN(year: number, month: number): string {
  return `Tháng ${String(month).padStart(2, '0')}/${year}`;
}

export function getPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Phân tích chuỗi YYYY-MM-DD thành { year, month, day } an toàn múi giờ.
 */
export function parseISODateParts(isoDate: string): { year: number; month: number; day: number } | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

/**
 * Tính Tháng thâm niên / Tháng chức vụ theo quy ước BVNT:
 * Tháng có ngày bắt đầu làm việc / ngày hiệu lực được tính là Tháng thứ 1.
 * Nếu ngày bắt đầu sau kỳ đang xét -> trả về 0.
 */
export function calcTenureMonth(startDate: string, evalYear: number, evalMonth: number): number {
  const parts = parseISODateParts(startDate);
  if (!parts) return 0;
  const diff = (evalYear - parts.year) * 12 + (evalMonth - parts.month) + 1;
  return diff >= 1 ? diff : 0;
}

/**
 * Số ngày nằm giữa 2 mốc YYYY-MM-DD (bao gồm cả 2 đầu mút), dùng UTC tránh sai lệch DST.
 */
export function diffDaysInclusive(startISO: string, endISO: string): number {
  const s = parseISODateParts(startISO);
  const e = parseISODateParts(endISO);
  if (!s || !e) return 0;
  const startMs = Date.UTC(s.year, s.month - 1, s.day);
  const endMs = Date.UTC(e.year, e.month - 1, e.day);
  if (endMs < startMs) return 0;
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

/**
 * Lấy ngày đầu quý và cuối quý (YYYY-MM-DD) ứng với kỳ đang xét.
 */
export function getQuarterBounds(evalYear: number, evalMonth: number): {
  quarter: 1 | 2 | 3 | 4;
  startISO: string;
  endISO: string;
  daysInQuarter: number;
} {
  const quarter = (Math.floor((evalMonth - 1) / 3) + 1) as 1 | 2 | 3 | 4;
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = quarter * 3;
  const lastDayOfEndMonth = new Date(Date.UTC(evalYear, endMonth, 0)).getUTCDate();
  const startISO = `${evalYear}-${String(startMonth).padStart(2, '0')}-01`;
  const endISO = `${evalYear}-${String(endMonth).padStart(2, '0')}-${String(lastDayOfEndMonth).padStart(2, '0')}`;
  const daysInQuarter = diffDaysInclusive(startISO, endISO);
  return { quarter, startISO, endISO, daysInQuarter };
}

/**
 * Kiểm tra chuỗi ngày YYYY-MM-DD có nằm trong đoạn [startISO, endISO] hay không.
 */
export function isDateInRange(dateISO: string, startISO: string, endISO: string): boolean {
  if (!dateISO) return false;
  const d = dateISO.slice(0, 10);
  if (startISO && d < startISO.slice(0, 10)) return false;
  if (endISO && d > endISO.slice(0, 10)) return false;
  return true;
}

/**
 * Chuyển đổi giá trị nhập nhanh sang VNĐ (hỗ trợ cả chế độ triệu đồng và VNĐ).
 */
export function parseMoneyInput(raw: string, unitMode: 'million' | 'vnd'): number {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned) return 0;

  // Cho phép người dùng gõ hậu tố "tr", "trđ", "trd" hoặc "m" bất kể chế độ hiện tại
  if (
    cleaned.endsWith('tr') ||
    cleaned.endsWith('trđ') ||
    cleaned.endsWith('trd') ||
    cleaned.endsWith('m')
  ) {
    const numStr = cleaned.replace(/(trđ|trd|tr|m)$/g, '').replace(',', '.');
    const val = parseFloat(numStr);
    return Number.isFinite(val) ? Math.round(val * 1_000_000) : 0;
  }
  if (cleaned.endsWith('k')) {
    const numStr = cleaned.replace(/k$/g, '').replace(',', '.');
    const val = parseFloat(numStr);
    return Number.isFinite(val) ? Math.round(val * 1_000) : 0;
  }

  if (unitMode === 'million') {
    const normalized = cleaned.replace(',', '.');
    const val = parseFloat(normalized);
    return Number.isFinite(val) ? Math.round(val * 1_000_000) : 0;
  }

  // Chế độ VNĐ: bỏ dấu chấm/phẩy phân cách hàng nghìn
  const normalized = cleaned.replace(/[.,]/g, '');
  const val = parseInt(normalized, 10);
  return Number.isFinite(val) ? val : 0;
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
