/**
 * Chuẩn hóa văn bản & số tiền VNĐ trước khi đọc bằng giọng nói Tiếng Việt (TTS).
 * - Loại bỏ Markdown, emoji, đường kẻ trang trí.
 * - Chuyển số tiền VNĐ (vd: 45.250.000 đ -> "45 triệu 250 nghìn đồng", 15,5 trđ -> "15 triệu 500 nghìn đồng").
 * - Chuyển từ viết tắt chuyên ngành BVNT sang tiếng Việt tự nhiên.
 */

/**
 * Đọc số tiền VNĐ sang chuỗi tiếng Việt tự nhiên cho TTS.
 * Ví dụ:
 * - 45_250_000 -> "45 triệu 250 nghìn đồng"
 * - 12_000_000 -> "12 triệu đồng"
 * - 1_250_500_000 -> "1 tỷ 250 triệu 500 nghìn đồng"
 * - 850_000 -> "850 nghìn đồng"
 * - -2_000_000 -> "âm 2 triệu đồng"
 */
export function vndNumberToVietnameseSpeech(amount: number): string {
  if (!Number.isFinite(amount)) return '0 đồng';
  const rounded = Math.round(amount);
  if (rounded === 0) return '0 đồng';

  const isNegative = rounded < 0;
  let absVal = Math.abs(rounded);

  const ty = Math.floor(absVal / 1_000_000_000);
  absVal %= 1_000_000_000;
  const trieu = Math.floor(absVal / 1_000_000);
  absVal %= 1_000_000;
  const nghin = Math.floor(absVal / 1_000);
  const donVi = absVal % 1_000;

  const parts: string[] = [];
  if (ty > 0) parts.push(`${ty} tỷ`);
  if (trieu > 0) parts.push(`${trieu} triệu`);
  if (nghin > 0) parts.push(`${nghin} nghìn`);
  if (donVi > 0 || parts.length === 0) parts.push(`${donVi}`);

  const body = `${parts.join(' ')} đồng`;
  return isNegative ? `âm ${body}` : body;
}

const ABBREVIATION_RULES: Array<[RegExp, string]> = [
  // Công văn kèm số hiệu (vd: CV 3177 -> công văn 3177)
  [/(?<![\p{L}\p{N}])CV\s+(\d{3,5})(?![\p{L}\p{N}])/giu, 'công văn $1'],
  [/(?<![\p{L}\p{N}])AFYP(?![\p{L}\p{N}])/giu, 'doanh số quy năm'],
  [/(?<![\p{L}\p{N}])FYP(?![\p{L}\p{N}])/giu, 'phí năm đầu'],
  [/(?<![\p{L}\p{N}])FYC(?![\p{L}\p{N}])/giu, 'hoa hồng năm đầu'],
  [/(?<![\p{L}\p{N}])TVVm(?![\p{L}\p{N}])/giu, 'tư vấn viên mới'],
  [/(?<![\p{L}\p{N}])TVTC(?![\p{L}\p{N}])/giu, 'tư vấn tài chính'],
  [/(?<![\p{L}\p{N}])TVV(?![\p{L}\p{N}])/giu, 'tư vấn viên'],
  [/(?<![\p{L}\p{N}])(PUM|TTN)(?![\p{L}\p{N}])/giu, 'trưởng nhóm tiềm năng'],
  [/(?<![\p{L}\p{N}])(UM|TN)(?![\p{L}\p{N}])/giu, 'trưởng nhóm'],
  [/(?<![\p{L}\p{N}])(BM|TB)(?![\p{L}\p{N}])/giu, 'trưởng ban'],
  [/(?<![\p{L}\p{N}])HĐC(?![\p{L}\p{N}])/giu, 'hoạt động chuẩn'],
  [/(?<![\p{L}\p{N}])HĐ(?![\p{L}\p{N}])/giu, 'hợp đồng'],
  [/(?<![\p{L}\p{N}])TNCN(?![\p{L}\p{N}])/giu, 'thu nhập cá nhân'],
  [/(?<![\p{L}\p{N}])PR15(?![\p{L}\p{N}])/giu, 'tỷ lệ duy trì 15 tháng'],
  [/(?<![\p{L}\p{N}])TLTP(?![\p{L}\p{N}])/giu, 'tỷ lệ thu phí'],
  [/(?<![\p{L}\p{N}])PTKD(?![\p{L}\p{N}])/giu, 'phát triển kinh doanh'],
  [/(?<![\p{L}\p{N}])IP(?![\p{L}\p{N}])/giu, 'phí tính thưởng'],
  [/(?<![\p{L}\p{N}])CV(?![\p{L}\p{N}])/giu, 'công văn'],
];

/**
 * Chuẩn hóa đoạn văn bản bất kỳ (Markdown, số tiền, emoji, viết tắt) sang văn bản đọc tự nhiên cho TTS.
 */
export function normalizeTextForSpeech(rawText: string): string {
  if (!rawText) return '';

  let text = String(rawText);

  // 1. Loại bỏ Markdown link [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // 2. Loại bỏ ký tự Markdown & trang trí
  text = text
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)\*(?=\S)/g, '$1')
    .replace(/(?<=\S)\*(\s|$)/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[━─═\-_]{3,}/g, ' ')
    .replace(/^\s*[•●▪◦]\s*/gm, '')
    .replace(/\s+\|\s+/g, ', ');

  // 3. Loại bỏ emoji Unicode
  text = text.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '');

  // 4. Chuyển chuỗi triệu viết tắt: "15,5 trđ", "50 tr", "20 triệu đồng"
  text = text.replace(
    /(-?\d+(?:[.,]\d+)?)\s*(?:trđ|trd|triệu\s*đồng|tr(?![\p{L}\p{N}]))/giu,
    (_match, numRaw: string) => {
      const normalized = numRaw.replace(',', '.');
      const val = parseFloat(normalized);
      if (!Number.isFinite(val)) return _match;
      return vndNumberToVietnameseSpeech(Math.round(val * 1_000_000));
    }
  );

  // 5. Chuyển chuỗi tiền VNĐ đầy đủ có phân cách hàng nghìn hoặc đơn vị đ/đồng/VNĐ/VND
  text = text.replace(
    /(-?\d{1,3}(?:[.,]\d{3})+|-?\d+)\s*(?:đồng|VNĐ|VND|đ)(?![\p{L}\p{N}])/giu,
    (_match, numRaw: string) => {
      const digitsOnly = numRaw.replace(/[.,]/g, '');
      const val = parseInt(digitsOnly, 10);
      if (!Number.isFinite(val)) return _match;
      return vndNumberToVietnameseSpeech(val);
    }
  );

  // 6. Chuyển phần trăm % sau số
  text = text.replace(/(\d+(?:[.,]\d+)?)\s*%/g, '$1 phần trăm');

  // 7. Chuyển từ viết tắt chuyên ngành sang tiếng Việt tự nhiên
  for (const [pattern, replacement] of ABBREVIATION_RULES) {
    text = text.replace(pattern, replacement);
  }

  // 8. Chuẩn hóa xuống dòng và dấu ngắt câu
  text = text
    .replace(/\r?\n+/g, '. ')
    .replace(/\s*\.\s*\./g, '.')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}
