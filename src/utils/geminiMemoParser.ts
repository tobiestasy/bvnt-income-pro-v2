import * as XLSX from 'xlsx';
import {
  DivisionDualConfig,
  ForceDevPerTvvConfig,
  HeritageMemoConfig,
  MemoConditionType,
  MemoProgram,
  MemoTargetRole,
  MemoTier,
  RecruitmentDriveConfig,
} from '../types/bvnt';
import { parseBvntMemoTextOffline } from './bvntMemoTextParser';
import { formatDateVN, formatMillion, generateId } from './format';
import { decodeXmlEntities, readZipTextEntries } from './zipReader';

/**
 * Hỗ trợ đọc và bóc tách File & Văn bản Công văn / Memo thưởng thêm ngắn hạn BVNT:
 * - JSON: nhập trực tiếp 100% offline
 * - Word (.docx) & Văn bản (.txt / Dán trực tiếp): trích xuất bảng biểu & đoạn văn hoàn toàn phía client,
 *   tự động phân tích thành MemoProgram bằng Bộ phân tích công văn BVNT 100% Offline hoặc Gemini AI
 * - PowerPoint (.pptx) & Excel (.xlsx/.xls): giải nén phía client -> phân tích Offline hoặc Gemini AI
 * - PDF / Ảnh (PNG, JPG, WEBP): gửi Gemini AI (nếu có API Key) hoặc tạo bản nháp mở Trình sửa trực quan.
 */

export interface MemoUploadItemDetail {
  memoId: string;
  fileName: string;
  extractedPreviewText?: string;
  detectedSummary?: string[];
  usedAI: boolean;
}

export interface MemoUploadResult {
  memos: MemoProgram[];
  extractedPreviewText?: string;
  detectedSummary?: string[];
  /** Chi tiết trích xuất theo từng Memo khi kéo-thả nhiều tệp cùng lúc */
  perMemoDetails?: MemoUploadItemDetail[];
  /** Danh sách lỗi của các tệp không đọc được (nếu có khi upload nhiều tệp) */
  errors?: string[];
  usedAI: boolean;
  message: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function normalizeTiers(rawTiers: unknown, fallbackDefault = true): MemoTier[] {
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) {
    return fallbackDefault
      ? [{ id: 'tier_1', minThreshold: 12_000_000, rewardType: 'fixed', rewardValue: 1_000_000 }]
      : [];
  }
  return rawTiers.map((item, idx) => {
    const t = (item || {}) as Partial<MemoTier>;
    return {
      id: t.id || `tier_${idx + 1}`,
      minThreshold: Number(t.minThreshold) || 0,
      rewardType:
        t.rewardType === 'percent_ip' || t.rewardType === 'gift' ? t.rewardType : 'fixed',
      rewardValue: Number(t.rewardValue) || 0,
      maxCap: t.maxCap ? Number(t.maxCap) : undefined,
      giftLabel: t.giftLabel ? String(t.giftLabel) : undefined,
    };
  });
}

function normalizeHeritageConfig(raw: unknown): HeritageMemoConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<HeritageMemoConfig>;
  const contractTiers = Array.isArray(obj.contractTiers)
    ? obj.contractTiers
        .map((t) => ({
          minIP: Number(t.minIP) || 0,
          baseBonus: Number(t.baseBonus) || 0,
          prevActiveBonus: Number(t.prevActiveBonus) || 0,
          newHireBonus: Number(t.newHireBonus) || 0,
        }))
        .filter((t) => t.minIP > 0)
    : [];
  const specialTiers = normalizeTiers(obj.specialTiers, false);
  if (contractTiers.length === 0 && specialTiers.length === 0) return undefined;
  return {
    prevMonthMinIP: Number(obj.prevMonthMinIP) || 12_000_000,
    contractTiers,
    specialTiers,
  };
}

function normalizeForceDevConfig(raw: unknown): ForceDevPerTvvConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<ForceDevPerTvvConfig>;
  const newHireTiers = Array.isArray(obj.newHireTiers)
    ? obj.newHireTiers
        .map((t) => ({
          minIP: Number(t.minIP) || 0,
          bonus: Number(t.bonus) || 0,
        }))
        .filter((t) => t.minIP > 0 && t.bonus > 0)
    : [];
  const peakIpTiers = normalizeTiers(obj.peakIpTiers, false);
  const anyTvvMinIP = obj.anyTvvMinIP ? Number(obj.anyTvvMinIP) : undefined;
  const anyTvvBonus = obj.anyTvvBonus ? Number(obj.anyTvvBonus) : undefined;
  if (newHireTiers.length === 0 && peakIpTiers.length === 0 && !anyTvvMinIP) return undefined;
  return {
    newHireTiers,
    anyTvvMinIP,
    anyTvvBonus,
    peakIpTiers,
  };
}

function normalizeDivisionDualConfig(raw: unknown): DivisionDualConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<DivisionDualConfig>;
  const forceTiers = Array.isArray(obj.forceTiers)
    ? obj.forceTiers
        .map((t) => ({
          minCount: Math.max(1, Math.floor(Number(t.minCount) || 0)),
          bonus: Number(t.bonus) || 0,
        }))
        .filter((t) => t.minCount > 0 && t.bonus > 0)
    : [];
  const peakIpTiers = normalizeTiers(obj.peakIpTiers, false);
  if (forceTiers.length === 0 && peakIpTiers.length === 0) return undefined;
  return {
    tvvMinIP: Number(obj.tvvMinIP) || 12_000_000,
    onlyNewHiredInMonth: obj.onlyNewHiredInMonth ?? true,
    includePumPersonal: obj.includePumPersonal ?? true,
    forceTiers,
    peakIpTiers,
  };
}

function normalizeRecruitmentDriveConfig(raw: unknown): RecruitmentDriveConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<RecruitmentDriveConfig>;
  return {
    minIP: Number(obj.minIP) || 15_000_000,
    requireAS1: obj.requireAS1 ?? true,
    codeBonusTvv: Number(obj.codeBonusTvv) || 0,
    codeBonusRecruiter: Number(obj.codeBonusRecruiter) || 0,
    sameMonthBonusTvv: Number(obj.sameMonthBonusTvv) || 0,
    sameMonthBonusRecruiter: Number(obj.sameMonthBonusRecruiter) || 0,
    cumulativeBonusTvv: Number(obj.cumulativeBonusTvv) || 0,
    cumulativeBonusRecruiter: Number(obj.cumulativeBonusRecruiter) || 0,
  };
}

function normalizeConditionType(raw?: unknown): MemoConditionType {
  if (
    raw === 'per_contract_ip' ||
    raw === 'per_contract_afyp' ||
    raw === 'qualified_tvv_count' ||
    raw === 'gift_only' ||
    raw === 'total_ip'
  ) {
    return raw;
  }
  return 'total_ip';
}

function normalizeParsedMemo(raw: Partial<MemoProgram>, fileName: string): MemoProgram {
  const validTargets: MemoTargetRole[] = ['TVV', 'TVVm_MONTH', 'PUM', 'UM', 'BM'];
  const targets: MemoTargetRole[] = Array.isArray(raw.targets)
    ? raw.targets.filter((t): t is MemoTargetRole => validTargets.includes(t as MemoTargetRole))
    : ['TVV'];

  const heritageConfig = normalizeHeritageConfig(raw.heritageConfig);
  const forceDevPerTvvConfig = normalizeForceDevConfig(raw.forceDevPerTvvConfig);
  const divisionDualConfig = normalizeDivisionDualConfig(raw.divisionDualConfig);
  const recruitmentDriveConfig = normalizeRecruitmentDriveConfig(raw.recruitmentDriveConfig);

  const hasStructuredConfig = Boolean(
    heritageConfig || forceDevPerTvvConfig || divisionDualConfig || recruitmentDriveConfig
  );
  const tiers = normalizeTiers(raw.tiers, !hasStructuredConfig);

  return {
    id: raw.id || generateId('memo'),
    name: raw.name || `Chương trình từ ${fileName}`,
    docNumber: raw.docNumber || 'MEMO-NEW/2026',
    startDate: raw.startDate || '2026-11-01',
    endDate: raw.endDate || '2026-11-30',
    enabled: raw.enabled ?? true,
    description: raw.description || `Tải lên từ tệp ${fileName}`,
    targets: targets.length > 0 ? targets : ['TVV'],
    applicablePeriod: raw.applicablePeriod ? String(raw.applicablePeriod) : undefined,
    maxIssueDate: raw.maxIssueDate ? String(raw.maxIssueDate).slice(0, 10) : undefined,
    roundToThousand:
      raw.roundToThousand !== undefined && raw.roundToThousand !== null
        ? Boolean(raw.roundToThousand)
        : undefined,
    excludePersonalContracts:
      raw.excludePersonalContracts !== undefined && raw.excludePersonalContracts !== null
        ? Boolean(raw.excludePersonalContracts)
        : undefined,
    appliesToBmDirectGroup:
      raw.appliesToBmDirectGroup !== undefined && raw.appliesToBmDirectGroup !== null
        ? Boolean(raw.appliesToBmDirectGroup)
        : undefined,
    builtInKey: raw.builtInKey,
    conditionType: normalizeConditionType(raw.conditionType),
    filterByContractDate: Boolean(raw.filterByContractDate),
    minContractIP: raw.minContractIP ? Number(raw.minContractIP) : undefined,
    minContractAFYP: raw.minContractAFYP ? Number(raw.minContractAFYP) : undefined,
    onlyNewHiredInEvalMonth: Boolean(raw.onlyNewHiredInEvalMonth),
    minContractsPerTvv: raw.minContractsPerTvv
      ? Math.max(1, Math.floor(Number(raw.minContractsPerTvv)))
      : undefined,
    tvvMinIPForCount:
      raw.tvvMinIPForCount !== undefined && raw.tvvMinIPForCount !== null
        ? Math.max(0, Number(raw.tvvMinIPForCount))
        : undefined,
    maxCap: raw.maxCap ? Number(raw.maxCap) : undefined,
    tiers,
    heritageConfig,
    forceDevPerTvvConfig,
    divisionDualConfig,
    recruitmentDriveConfig,
    sourceFileName: fileName,
    apDungDonVi: raw.apDungDonVi ? String(raw.apDungDonVi).trim() : undefined,
    ghiChu: raw.ghiChu ? String(raw.ghiChu).trim() : undefined,
  };
}

function buildSummaryFromMemo(memo: MemoProgram): string[] {
  const summary: string[] = [];
  summary.push(`Số công văn: ${memo.docNumber}`);
  if (memo.apDungDonVi) {
    summary.push(`Đơn vị áp dụng: ${memo.apDungDonVi}`);
  }
  summary.push(`Thời gian áp dụng: ${formatDateVN(memo.startDate)} – ${formatDateVN(memo.endDate)}`);
  if (memo.maxIssueDate) {
    summary.push(`Hạn ngày phát hành HĐ: ${formatDateVN(memo.maxIssueDate)}`);
  }
  if (memo.roundToThousand) {
    summary.push('Làm tròn tiền thưởng đến hàng ngàn đồng (1.000 đ)');
  }
  if (memo.minContractIP) {
    summary.push(`ĐK tối thiểu/HĐ: PĐT (IP) >= ${formatMillion(memo.minContractIP, 0)}`);
  }
  if (memo.minContractAFYP) {
    summary.push(`ĐK tối thiểu/HĐ: AFYP >= ${formatMillion(memo.minContractAFYP, 0)}`);
  }
  if (memo.maxCap) {
    summary.push(`Trần thưởng tối đa: ${formatMillion(memo.maxCap, 0)}`);
  }
  if (memo.appliesToBmDirectGroup) {
    summary.push('Áp dụng cho cả Trưởng Ban trong vai trò quản lý nhóm trực tiếp');
  }
  if (memo.heritageConfig) {
    summary.push(
      `Cấu trúc Di sản + Đặc biệt: ${memo.heritageConfig.contractTiers.length} bậc HĐ Di sản & ${memo.heritageConfig.specialTiers.length} bậc Thưởng Đặc biệt`
    );
  } else if (memo.forceDevPerTvvConfig) {
    summary.push(
      `Cấu trúc TN/TB nhóm trực tiếp: ${memo.forceDevPerTvvConfig.newHireTiers.length} bậc TVVm + ${memo.forceDevPerTvvConfig.peakIpTiers.length} bậc QL Đỉnh cao`
    );
  } else if (memo.divisionDualConfig) {
    summary.push(
      `Cấu trúc TB toàn Ban: ${memo.divisionDualConfig.forceTiers.length} bậc PTLL + ${memo.divisionDualConfig.peakIpTiers.length} bậc QL Đỉnh cao Ban`
    );
  } else if (memo.recruitmentDriveConfig) {
    summary.push(
      `Cấu trúc Tuyển dụng TVVm: mốc IP >= ${formatMillion(memo.recruitmentDriveConfig.minIP, 0)}`
    );
  } else {
    summary.push(`Loại điều kiện: ${memo.conditionType} (${memo.tiers.length} bậc thưởng)`);
  }
  summary.push(`Đối tượng: ${memo.targets.join(', ')}`);
  return summary;
}

/**
 * Trích xuất văn bản từ file Excel (.xlsx) hoàn toàn offline bằng SheetJS.
 */
async function extractTextFromExcel(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const lines: string[] = [];
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false });
    const pipeLines = rows
      .map((row) =>
        (Array.isArray(row) ? row : [])
          .map((cell) => String(cell ?? '').trim())
          .filter((v, idx, arr) => v !== '' || idx < arr.length - 1)
          .join(' | ')
          .replace(/(?:\s*\|\s*)+$/, '')
          .trim()
      )
      .filter(Boolean);
    if (pipeLines.length > 0) {
      lines.push(`=== SHEET: ${sheetName} ===\n${pipeLines.join('\n')}`);
    }
  }
  return lines.join('\n\n').slice(0, 24_000);
}

// ============================================================================
// TRÍCH XUẤT XML POWERPOINT (.pptx) & WORD (.docx) PHÍA CLIENT
// ============================================================================

function extractTextFromSlideXml(xml: string): string {
  const paragraphs: string[] = [];
  const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gi;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRegex.exec(xml)) !== null) {
    const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi;
    const chunks: string[] = [];
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(pMatch[1])) !== null) {
      chunks.push(decodeXmlEntities(tMatch[1]));
    }
    const line = chunks.join('').trim();
    if (line) paragraphs.push(line);
  }
  if (paragraphs.length > 0) return paragraphs.join('\n');

  const fallbackChunks: string[] = [];
  const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi;
  let tMatch: RegExpExecArray | null;
  while ((tMatch = tRegex.exec(xml)) !== null) {
    const s = decodeXmlEntities(tMatch[1]).trim();
    if (s) fallbackChunks.push(s);
  }
  return fallbackChunks.join(' ');
}

/**
 * Giải nén và trích xuất toàn bộ nội dung chữ các slide từ file PowerPoint (.pptx)
 * hoàn toàn phía client (dùng chung bộ giải nén zipReader).
 */
export async function extractTextFromPptxArrayBuffer(buffer: ArrayBuffer): Promise<string> {
  const entries = await readZipTextEntries(buffer, (name) =>
    /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/i.test(name)
  );

  const slides: Array<{ order: number; kind: 'slide' | 'notes'; text: string }> = [];
  for (const entry of entries) {
    const slideMatch = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(entry.name);
    const notesMatch = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i.exec(entry.name);
    if (!slideMatch && !notesMatch) continue;

    const extracted = extractTextFromSlideXml(entry.text);
    if (extracted) {
      slides.push({
        order: Number(slideMatch ? slideMatch[1] : notesMatch![1]),
        kind: slideMatch ? 'slide' : 'notes',
        text: extracted,
      });
    }
  }

  slides.sort((a, b) =>
    a.order !== b.order ? a.order - b.order : a.kind === 'slide' ? -1 : 1
  );

  return slides
    .map((s) => `=== ${s.kind === 'slide' ? 'SLIDE' : 'GHI CHÚ SLIDE'} ${s.order} ===\n${s.text}`)
    .join('\n\n')
    .slice(0, 24_000);
}

/**
 * Tìm vị trí kết thúc của một thẻ XML có thể lồng nhau (ví dụ `<w:tbl>` lồng trong `<w:tbl>`).
 */
function findMatchingClosingTag(
  xml: string,
  tagName: string,
  openTagStart: number
): { contentStart: number; contentEnd: number; afterClose: number } | null {
  const openTagEnd = xml.indexOf('>', openTagStart);
  if (openTagEnd < 0) return null;

  // Thẻ tự đóng dạng <w:p/> hoặc <w:tbl/>
  if (xml[openTagEnd - 1] === '/') {
    return {
      contentStart: openTagEnd + 1,
      contentEnd: openTagEnd + 1,
      afterClose: openTagEnd + 1,
    };
  }

  const tagRegex = new RegExp(`<(\\/?)${tagName}\\b[^>]*?(\\/?)>`, 'gi');
  tagRegex.lastIndex = openTagEnd + 1;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(xml)) !== null) {
    const isClosing = m[1] === '/';
    const isSelfClosing = m[2] === '/';
    if (isSelfClosing) continue;
    if (isClosing) {
      depth -= 1;
      if (depth === 0) {
        return {
          contentStart: openTagEnd + 1,
          contentEnd: m.index,
          afterClose: m.index + m[0].length,
        };
      }
    } else {
      depth += 1;
    }
  }
  return null;
}

function extractParagraphTextFromWordXml(pInnerXml: string, joinBreakWith = '\n'): string {
  const tokenRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/gi;
  const chunks: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(pInnerXml)) !== null) {
    if (m[1] !== undefined) {
      chunks.push(decodeXmlEntities(m[1]));
    } else if (/^<w:tab/i.test(m[0])) {
      chunks.push(' ');
    } else {
      chunks.push(joinBreakWith);
    }
  }
  return chunks
    .join('')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n /g, '\n')
    .trim();
}

function extractTableLinesFromWordXml(tblInnerXml: string): string[] {
  const rows: string[] = [];
  let ptr = 0;

  while (ptr < tblInnerXml.length) {
    const trStart = tblInnerXml.slice(ptr).search(/<w:tr\b/i);
    if (trStart < 0) break;
    const absTrStart = ptr + trStart;
    const trBounds = findMatchingClosingTag(tblInnerXml, 'w:tr', absTrStart);
    if (!trBounds) break;

    const trInner = tblInnerXml.slice(trBounds.contentStart, trBounds.contentEnd);
    const cells: string[] = [];
    let cPtr = 0;

    while (cPtr < trInner.length) {
      const tcStart = trInner.slice(cPtr).search(/<w:tc\b/i);
      if (tcStart < 0) break;
      const absTcStart = cPtr + tcStart;
      const tcBounds = findMatchingClosingTag(trInner, 'w:tc', absTcStart);
      if (!tcBounds) break;

      const tcInner = trInner.slice(tcBounds.contentStart, tcBounds.contentEnd);
      const cellParts: string[] = [];
      let pPtr = 0;
      while (pPtr < tcInner.length) {
        const pStart = tcInner.slice(pPtr).search(/<w:p\b/i);
        if (pStart < 0) break;
        const absPStart = pPtr + pStart;
        const pBounds = findMatchingClosingTag(tcInner, 'w:p', absPStart);
        if (!pBounds) break;
        const txt = extractParagraphTextFromWordXml(
          tcInner.slice(pBounds.contentStart, pBounds.contentEnd),
          ' '
        );
        if (txt) cellParts.push(txt);
        pPtr = pBounds.afterClose;
      }

      cells.push(cellParts.join(' ').replace(/\s+/g, ' ').trim());
      cPtr = tcBounds.afterClose;
    }

    if (cells.some((c) => c.length > 0)) {
      rows.push(cells.join(' | '));
    }
    ptr = trBounds.afterClose;
  }

  return rows;
}

function extractStructuredTextFromWordXml(xml: string): string {
  const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i.exec(xml);
  const content = bodyMatch ? bodyMatch[1] : xml;

  const lines: string[] = [];
  let ptr = 0;

  while (ptr < content.length) {
    const rest = content.slice(ptr);
    const nextMatch = /<(w:tbl|w:p)(?=[\s>/])/i.exec(rest);
    if (!nextMatch) break;

    const tagName = nextMatch[1];
    const absStart = ptr + nextMatch.index;
    const bounds = findMatchingClosingTag(content, tagName, absStart);
    if (!bounds) {
      ptr = absStart + tagName.length + 1;
      continue;
    }

    const inner = content.slice(bounds.contentStart, bounds.contentEnd);
    if (tagName.toLowerCase() === 'w:tbl') {
      const tableLines = extractTableLinesFromWordXml(inner);
      if (tableLines.length > 0) {
        lines.push(...tableLines);
      }
    } else {
      const pText = extractParagraphTextFromWordXml(inner, '\n');
      if (pText) {
        lines.push(pText);
      }
    }

    ptr = bounds.afterClose;
  }

  if (lines.length > 0) {
    return lines.join('\n');
  }

  // Fallback nếu tệp XML không dùng <w:p>/<w:tbl> chuẩn
  const fallback: string[] = [];
  const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
  let tMatch: RegExpExecArray | null;
  while ((tMatch = tRegex.exec(xml)) !== null) {
    const s = decodeXmlEntities(tMatch[1]).trim();
    if (s) fallback.push(s);
  }
  return fallback.join(' ');
}

/**
 * Giải nén và trích xuất toàn bộ nội dung văn bản & bảng biểu từ tệp Microsoft Word (.docx)
 * hoàn toàn phía client: đọc `word/document.xml` (và header/footer nếu có), bảo toàn cấu trúc
 * bảng `<w:tbl>/<w:tr>/<w:tc>` ngăn cách bằng ` | ` và các đoạn văn `<w:p>`.
 */
export async function extractTextFromDocxArrayBuffer(buffer: ArrayBuffer): Promise<string> {
  const entries = await readZipTextEntries(buffer, (name) =>
    /^word\/(document|header\d*|footer\d*)\.xml$/i.test(name)
  );

  if (entries.length === 0) {
    throw new Error('Không tìm thấy tệp word/document.xml bên trong tài liệu Word (.docx).');
  }

  const headers = entries
    .filter((e) => /^word\/header\d*\.xml$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const mainDocs = entries.filter((e) => /^word\/document\.xml$/i.test(e.name));
  const footers = entries
    .filter((e) => /^word\/footer\d*\.xml$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  const sections: string[] = [];
  for (const entry of [...headers, ...mainDocs, ...footers]) {
    const extracted = extractStructuredTextFromWordXml(entry.text).trim();
    if (extracted) {
      sections.push(extracted);
    }
  }

  return sections.join('\n\n').slice(0, 24_000);
}

// ============================================================================
// TRÍCH XUẤT VĂN BẢN PDF OFFLINE QUA PDF.JS (CHẠY MƯỢT DEV / ELECTRON / SINGLEFILE / NODE)
// ============================================================================

interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
}

/**
 * Trích xuất toàn bộ văn bản từ tệp PDF hoàn toàn phía client bằng `pdfjs-dist` (Offline):
 * - Nạp trực tiếp `WorkerMessageHandler` vào `globalThis.pdfjsWorker` (in-thread fake worker)
 *   nên chạy ổn định 100% trong Vite Dev, Electron (`file://`), SingleFile Offline HTML và Vitest Node
 *   mà không bao giờ gặp lỗi thiếu tệp worker `.mjs`.
 * - Nhóm text theo tọa độ dòng (Y) & chèn ` | ` khi khoảng cách ngang giữa 2 cột bảng >= 24pt.
 */
export async function extractTextFromPdfArrayBuffer(buffer: ArrayBuffer): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const g = globalThis as Record<string, unknown>;
  if (!g.pdfjsWorker) {
    // @ts-expect-error pdfjs-dist/legacy/build/pdf.worker.mjs không cung cấp tệp khai báo kiểu .d.mts
    const workerMod = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    g.pdfjsWorker = workerMod;
  }

  // Tạo bản sao dữ liệu để tránh làm detach ArrayBuffer gốc của caller
  const dataCopy = new Uint8Array(buffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({
    data: dataCopy,
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const pageTexts: string[] = [];
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        const rawItems = (textContent.items || []) as PdfTextItemLike[];
        const lines: string[] = [];
        let currentLine = '';
        let prevY: number | null = null;
        let prevEndX: number | null = null;

        for (const item of rawItems) {
          const str = typeof item.str === 'string' ? item.str : '';
          const transform = Array.isArray(item.transform) ? item.transform : null;
          const x = transform && transform.length >= 6 ? Number(transform[4]) : null;
          const y = transform && transform.length >= 6 ? Number(transform[5]) : null;
          const width = typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0;

          if (!str) {
            if (item.hasEOL && currentLine.trim()) {
              lines.push(currentLine.trim());
              currentLine = '';
              prevY = null;
              prevEndX = null;
            }
            continue;
          }

          if (prevY !== null && y !== null && Math.abs(y - prevY) > 3) {
            if (currentLine.trim()) {
              lines.push(currentLine.trim());
            }
            currentLine = str;
            prevY = y;
            prevEndX = x !== null ? x + width : null;
          } else {
            if (!currentLine) {
              currentLine = str;
            } else if (x !== null && prevEndX !== null && x - prevEndX >= 24) {
              // Khoảng cách ngang rõ ràng giữa 2 cột trong bảng PDF
              currentLine = `${currentLine.trimEnd()} | ${str.trimStart()}`;
            } else if (
              !currentLine.endsWith(' ') &&
              !str.startsWith(' ') &&
              (x === null || prevEndX === null || x - prevEndX > 1.2)
            ) {
              currentLine += ` ${str}`;
            } else {
              currentLine += str;
            }
            if (y !== null) prevY = y;
            if (x !== null) prevEndX = x + width;
          }

          if (item.hasEOL) {
            if (currentLine.trim()) {
              lines.push(currentLine.trim());
            }
            currentLine = '';
            prevY = null;
            prevEndX = null;
          }
        }

        if (currentLine.trim()) {
          lines.push(currentLine.trim());
        }

        const pageText = lines.join('\n').trim();
        if (pageText) {
          pageTexts.push(pageText);
        }
      } finally {
        page.cleanup();
      }
    }

    return pageTexts.join('\n\n').slice(0, 24_000);
  } finally {
    await pdfDoc.cleanup();
    await loadingTask.destroy();
  }
}

// ============================================================================
// GEMINI AI PARSER (CẬP NHẬT ĐẦY ĐỦ SCHEMA MỚI)
// ============================================================================

/**
 * Gọi Gemini API để bóc tách nội dung Word / PDF / Ảnh / Excel / PPTX / Văn bản thành quy tắc Memo JSON.
 */
async function callGeminiToParseMemo(
  apiKey: string,
  model: string,
  fileName: string,
  payload: { mimeType: string; base64Data?: string; plainText?: string }
): Promise<MemoProgram> {
  const systemPrompt = `Bạn là chuyên gia phân tích chính sách thi đua đại lý Bảo Việt Nhân Thọ (BVNT).
Hãy đọc tài liệu công văn thi đua ngắn hạn (Memo) đính kèm và trích xuất thành DUY NHẤT 1 JSON object hợp lệ (không bọc markdown) theo đúng cấu trúc TypeScript sau:
{
  "name": "Tên chương trình thi đua",
  "docNumber": "Số công văn (vd: CV 3177/BVNT-DAPTKKDM, HTKD-T11/2026)",
  "apDungDonVi": "Đơn vị áp dụng nếu công văn nêu rõ (vd: 05 TTKD Cầu Kiệu 1, Cầu Kiệu 2...), hoặc null",
  "ghiChu": "Ghi chú ngắn gọn nếu có, hoặc null",
  "startDate": "YYYY-MM-DD",
  "endDate": "YYYY-MM-DD",
  "applicablePeriod": "YYYY-MM hoặc YYYY-Q4 hoặc YYYY-MM..MM (tùy chọn)",
  "maxIssueDate": "YYYY-MM-DD (hạn ngày phát hành HĐ nếu công văn quy định, hoặc null)",
  "roundToThousand": boolean (true nếu công văn quy định làm tròn tiền thưởng đến đơn vị ngàn đồng),
  "excludePersonalContracts": boolean (true nếu không tính HĐ cá nhân của TN/TB),
  "appliesToBmDirectGroup": boolean (true nếu áp dụng cho cả TB/BM trong vai trò quản lý nhóm trực tiếp),
  "description": "Tóm tắt ngắn gọn điều kiện và mức thưởng bằng tiếng Việt",
  "targets": ["TVV" | "TVVm_MONTH" | "PUM" | "UM" | "BM"],
  "conditionType": "total_ip" | "per_contract_ip" | "per_contract_afyp" | "qualified_tvv_count" | "gift_only",
  "filterByContractDate": boolean,
  "minContractIP": number (VNĐ — PĐT/IP tối thiểu mỗi HĐ, vd 6000000, hoặc null),
  "minContractAFYP": number (VNĐ — AFYP tối thiểu mỗi HĐ, hoặc null),
  "onlyNewHiredInEvalMonth": boolean,
  "minContractsPerTvv": number (số HĐ đạt chuẩn tối thiểu mỗi TVV nếu qualified_tvv_count, hoặc null),
  "tvvMinIPForCount": number (VNĐ, 0 nếu không yêu cầu ngưỡng tổng IP/TVV khi đếm theo số HĐ),
  "maxCap": number (VNĐ trần thưởng tối đa, vd 100000000, hoặc null),
  "tiers": [
    {
      "minThreshold": number (VNĐ nếu tính theo IP hoặc AFYP, hoặc số lượng TVV nếu qualified_tvv_count),
      "rewardType": "fixed" | "percent_ip" | "gift",
      "rewardValue": number (VNĐ nếu fixed, hoặc số phần trăm ví dụ 6 hoặc 3.5 nếu percent_ip, 0 nếu gift),
      "maxCap": number (hoặc null),
      "giftLabel": "Mô tả quà hiện vật/chuyến đi nếu có"
    }
  ],
  "heritageConfig": {
    "prevMonthMinIP": number (vd 12000000),
    "contractTiers": [{ "minIP": number, "baseBonus": number, "prevActiveBonus": number, "newHireBonus": number }],
    "specialTiers": [{ "minThreshold": number, "rewardType": "percent_ip" | "fixed", "rewardValue": number, "maxCap": number }]
  } (CHỈ điền khi công văn có cấu trúc Giải HĐ Di sản + Thưởng Đặc biệt TVV, nếu không để null),
  "forceDevPerTvvConfig": {
    "newHireTiers": [{ "minIP": number, "bonus": number }],
    "anyTvvMinIP": number,
    "anyTvvBonus": number,
    "peakIpTiers": [{ "minThreshold": number, "rewardType": "fixed" | "percent_ip", "rewardValue": number, "maxCap": number }]
  } (CHỈ điền khi công văn có cấu trúc Giải PTLL theo từng TVV + QL Đỉnh cao cho TN & TB QL nhóm trực tiếp, nếu không để null),
  "divisionDualConfig": {
    "tvvMinIP": number,
    "onlyNewHiredInMonth": boolean,
    "includePumPersonal": boolean,
    "forceTiers": [{ "minCount": number, "bonus": number }],
    "peakIpTiers": [{ "minThreshold": number, "rewardType": "fixed" | "percent_ip", "rewardValue": number, "maxCap": number }]
  } (CHỈ điền khi công văn có cấu trúc Giải PTLL theo số TVTC/TTN mới toàn Ban + QL Đỉnh cao IP Ban cho TB/BM, nếu không để null),
  "recruitmentDriveConfig": {
    "minIP": number,
    "requireAS1": boolean,
    "codeBonusTvv": number,
    "codeBonusRecruiter": number,
    "sameMonthBonusTvv": number,
    "sameMonthBonusRecruiter": number,
    "cumulativeBonusTvv": number,
    "cumulativeBonusRecruiter": number
  } (CHỈ điền khi công văn có cấu trúc Tuyển dụng & Thúc đẩy TVVm thưởng cấp mã + đạt ngay/lũy kế 2T cho TVVm & NTD, nếu không để null)
}
Lưu ý quan trọng:
- Dùng "per_contract_afyp" khi bậc xét theo AFYP/HĐ nhưng mức thưởng tính theo % × PĐT (IP)/HĐ (như Tiếp đà về đích).
- Mọi số tiền PHẢI quy đổi ra đơn vị VNĐ nguyên (ví dụ 15 triệu -> 15000000, 1,8 triệu -> 1800000, 500 nghìn -> 500000).
- Đọc chính xác các con số từ văn bản được cung cấp, KHÔNG tự ý điền số của tháng khác.`;

  const parts: Array<Record<string, unknown>> = [{ text: systemPrompt }];
  if (payload.plainText) {
    parts.push({ text: `Nội dung tài liệu (${fileName}):\n${payload.plainText}` });
  } else if (payload.base64Data) {
    parts.push({
      inlineData: {
        mimeType: payload.mimeType,
        data: payload.base64Data,
      },
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model || 'gemini-2.5-flash'
  )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API lỗi (${response.status}): ${errText.slice(0, 240)}`);
  }

  const json = await response.json();
  const rawText: string =
    json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned) as Partial<MemoProgram>;
  return normalizeParsedMemo(parsed, fileName);
}

// ============================================================================
// PHÂN TÍCH VĂN BẢN CÔNG VĂN DÁN TRỰC TIẾP (OFFLINE HOẶC GEMINI AI)
// ============================================================================

/**
 * Phân tích văn bản công văn BVNT dán trực tiếp (từ Word, PDF, Zalo, Email...)
 * thành đối tượng `MemoProgram` hoàn chỉnh.
 * - Có `geminiApiKey`: gửi Gemini AI bóc tách theo schema đầy đủ.
 * - Không có `geminiApiKey` (100% Offline): chạy `parseBvntMemoTextOffline` nhận diện tự động.
 */
export async function parsePastedMemoText(
  rawText: string,
  geminiApiKey: string,
  geminiModel: string,
  sourceLabel = 'Văn bản công văn dán trực tiếp'
): Promise<MemoUploadResult> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Vui lòng dán nội dung văn bản công văn thi đua trước khi phân tích.');
  }

  if (geminiApiKey.trim()) {
    const memo = await callGeminiToParseMemo(geminiApiKey, geminiModel, sourceLabel, {
      mimeType: 'text/plain',
      plainText: trimmed.slice(0, 24_000),
    });
    return {
      memos: [memo],
      extractedPreviewText: trimmed,
      detectedSummary: buildSummaryFromMemo(memo),
      usedAI: true,
      message: `Gemini AI đã bóc tách tự động quy tắc từ "${sourceLabel}". Vui lòng kiểm tra lại và bấm Lưu.`,
    };
  }

  const offline = parseBvntMemoTextOffline(trimmed, sourceLabel);
  const memo = normalizeParsedMemo(offline.memo, sourceLabel);
  return {
    memos: [memo],
    extractedPreviewText: trimmed,
    detectedSummary: offline.detectedSummary,
    usedAI: false,
    message: `Bộ phân tích Offline đã nhận diện tự động công văn "${memo.name}" (${memo.docNumber}). Vui lòng kiểm tra nhanh các mốc thưởng và bấm Lưu!`,
  };
}

// ============================================================================
// XỬ LÝ FILE UPLOAD (DOCX, TXT, PPTX, XLSX, JSON, PDF, ẢNH)
// ============================================================================

/**
 * Xử lý file Memo người dùng tải lên (DOCX, TXT, PDF, Ảnh PNG/JPG/WEBP, PPTX, XLSX, JSON).
 */
export async function processUploadedMemoFile(
  file: File,
  geminiApiKey: string,
  geminiModel: string
): Promise<MemoUploadResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const baseFileName = file.name.replace(/\.[^.]+$/, '');

  // 1. File JSON — Nhập trực tiếp 100% offline
  if (ext === 'json') {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const memos = arr.map((item) => normalizeParsedMemo(item, file.name));
    return {
      memos,
      detectedSummary: memos.length === 1 ? buildSummaryFromMemo(memos[0]) : undefined,
      usedAI: false,
      message: `Đã nhập thành công ${memos.length} chương trình từ tệp JSON (${file.name}).`,
    };
  }

  // 2. File Word (.docx) — Giải nén word/document.xml bảo toàn bảng biểu -> AI hoặc Offline BVNT Parser
  if (ext === 'docx') {
    const buf = await file.arrayBuffer();
    const docText = await extractTextFromDocxArrayBuffer(buf);
    if (!docText.trim()) {
      throw new Error(
        `Không tìm thấy nội dung chữ trong tệp Word "${file.name}" (tài liệu có thể chỉ chứa ảnh chụp). Hãy dán nội dung văn bản hoặc xuất PDF/PNG kèm Gemini API Key.`
      );
    }
    if (geminiApiKey.trim()) {
      const memo = await callGeminiToParseMemo(geminiApiKey, geminiModel, file.name, {
        mimeType: 'text/plain',
        plainText: docText,
      });
      return {
        memos: [memo],
        extractedPreviewText: docText,
        detectedSummary: buildSummaryFromMemo(memo),
        usedAI: true,
        message: `Gemini AI đã đọc tệp Word "${file.name}" và bóc tách quy tắc thành công. Vui lòng kiểm tra và bấm Lưu.`,
      };
    }
    const offline = parseBvntMemoTextOffline(docText, baseFileName);
    const memo = normalizeParsedMemo(offline.memo, file.name);
    return {
      memos: [memo],
      extractedPreviewText: docText,
      detectedSummary: offline.detectedSummary,
      usedAI: false,
      message: `Đã đọc tệp Word "${file.name}" và tự động bóc tách quy tắc BVNT (100% Offline). Hãy rà soát bảng thưởng và bấm Lưu!`,
    };
  }

  // 3. File văn bản thuần (.txt)
  if (ext === 'txt') {
    const text = await file.text();
    return parsePastedMemoText(text, geminiApiKey, geminiModel, file.name);
  }

  // 4. File Excel (.xlsx / .xls)
  if (ext === 'xlsx' || ext === 'xls') {
    const textPreview = await extractTextFromExcel(file);
    if (geminiApiKey.trim()) {
      const memo = await callGeminiToParseMemo(geminiApiKey, geminiModel, file.name, {
        mimeType: 'text/plain',
        plainText: textPreview,
      });
      return {
        memos: [memo],
        extractedPreviewText: textPreview,
        detectedSummary: buildSummaryFromMemo(memo),
        usedAI: true,
        message: `AI đã bóc tách tự động quy tắc từ file Excel "${file.name}". Vui lòng kiểm tra lại và bấm Lưu.`,
      };
    }
    const offline = parseBvntMemoTextOffline(textPreview, baseFileName);
    const memo = normalizeParsedMemo(offline.memo, file.name);
    return {
      memos: [memo],
      extractedPreviewText: textPreview,
      detectedSummary: offline.detectedSummary,
      usedAI: false,
      message: `Đã đọc tệp Excel "${file.name}" và phân tích tự động (chế độ Offline). Hãy kiểm tra lại bảng thưởng và bấm Lưu.`,
    };
  }

  // 5. File PowerPoint (.pptx) — Giải nén XML slide phía client -> AI hoặc Offline BVNT Parser
  if (ext === 'pptx') {
    const buf = await file.arrayBuffer();
    const slideText = await extractTextFromPptxArrayBuffer(buf);
    if (!slideText.trim()) {
      throw new Error(
        `Không tìm thấy nội dung chữ trong tệp PowerPoint "${file.name}" (slide có thể chỉ chứa ảnh chụp). Hãy xuất slide sang PDF/PNG rồi tải lên.`
      );
    }
    if (geminiApiKey.trim()) {
      const memo = await callGeminiToParseMemo(geminiApiKey, geminiModel, file.name, {
        mimeType: 'text/plain',
        plainText: slideText,
      });
      return {
        memos: [memo],
        extractedPreviewText: slideText,
        detectedSummary: buildSummaryFromMemo(memo),
        usedAI: true,
        message: `AI đã đọc nội dung slide PowerPoint "${file.name}" và bóc tách thành quy tắc JSON. Vui lòng kiểm tra và bấm Lưu.`,
      };
    }
    const offline = parseBvntMemoTextOffline(slideText, baseFileName);
    const memo = normalizeParsedMemo(offline.memo, file.name);
    return {
      memos: [memo],
      extractedPreviewText: slideText,
      detectedSummary: offline.detectedSummary,
      usedAI: false,
      message: `Đã trích xuất slide từ "${file.name}" và phân tích quy tắc BVNT (chế độ Offline). Hãy kiểm tra lại và bấm Lưu.`,
    };
  }

  // 6. File PDF / Ảnh (PNG, JPG, JPEG, WEBP)
  const isImage = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
  const isPdf = ext === 'pdf';

  if (!isImage && !isPdf) {
    throw new Error(
      `Định dạng .${ext} chưa được hỗ trợ. Vui lòng chọn Word (.docx), Văn bản (.txt), PDF, Ảnh (PNG/JPG), PowerPoint (.pptx), Excel (.xlsx) hoặc JSON.`
    );
  }

  if (geminiApiKey.trim()) {
    const buf = await file.arrayBuffer();
    const base64Data = arrayBufferToBase64(buf);
    const mimeMap: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
    };
    const memo = await callGeminiToParseMemo(geminiApiKey, geminiModel, file.name, {
      mimeType: mimeMap[ext] || file.type || 'application/octet-stream',
      base64Data,
    });
    return {
      memos: [memo],
      detectedSummary: buildSummaryFromMemo(memo),
      usedAI: true,
      message: `Gemini AI đã bóc tách thành công tệp "${file.name}". Hãy kiểm tra quy tắc và bấm Lưu.`,
    };
  }

  // Chế độ Offline cho tệp PDF: đọc text trực tiếp bằng pdfjs-dist -> tự động bóc tách quy tắc BVNT Offline!
  if (isPdf) {
    try {
      const buf = await file.arrayBuffer();
      const pdfText = await extractTextFromPdfArrayBuffer(buf);
      if (pdfText.trim()) {
        const offline = parseBvntMemoTextOffline(pdfText, baseFileName);
        const memo = normalizeParsedMemo(offline.memo, file.name);
        return {
          memos: [memo],
          extractedPreviewText: pdfText,
          detectedSummary: offline.detectedSummary,
          perMemoDetails: [
            {
              memoId: memo.id,
              fileName: file.name,
              extractedPreviewText: pdfText,
              detectedSummary: offline.detectedSummary,
              usedAI: false,
            },
          ],
          usedAI: false,
          message: `Đã đọc tệp PDF "${file.name}" bằng PDF.js Offline và tự động bóc tách quy tắc BVNT. Vui lòng rà soát bảng thưởng và bấm Lưu!`,
        };
      }
      // PDF dạng ảnh scan không có lớp text
      const scanDraft = normalizeParsedMemo(
        {
          name: baseFileName,
          description: `Tệp PDF "${file.name}" là bản scan dạng hình ảnh (không có lớp chữ). Hãy nhập Gemini API Key để AI đọc OCR tự động, hoặc điền quy tắc trực tiếp bên dưới.`,
        },
        file.name
      );
      return {
        memos: [scanDraft],
        perMemoDetails: [
          {
            memoId: scanDraft.id,
            fileName: file.name,
            usedAI: false,
          },
        ],
        usedAI: false,
        message: `Tệp PDF "${file.name}" là ảnh scan (không có văn bản nhúng). Hãy nhập Gemini API Key để AI đọc tự động hoặc chỉnh quy tắc trực tiếp bên dưới.`,
      };
    } catch (pdfErr) {
      const errMsg = pdfErr instanceof Error ? pdfErr.message : 'Lỗi đọc PDF';
      const fallbackDraft = normalizeParsedMemo(
        {
          name: baseFileName,
          description: `Không thể trích xuất văn bản tự động từ PDF "${file.name}" (${errMsg}). Bạn có thể nhập quy tắc trực tiếp hoặc dùng Gemini API Key.`,
        },
        file.name
      );
      return {
        memos: [fallbackDraft],
        errors: [`${file.name}: ${errMsg}`],
        usedAI: false,
        message: `Đã mở bản nháp cho "${file.name}" (lỗi đọc PDF Offline: ${errMsg}). Bạn có thể chỉnh trực tiếp hoặc dán nội dung công văn.`,
      };
    }
  }

  // Chế độ Offline cho tệp Ảnh (không có API Key) -> tạo bản nháp sẵn tên file & mở Trình tạo/sửa trực quan
  const draft = normalizeParsedMemo(
    {
      name: baseFileName,
      description: `Tải lên từ ảnh "${file.name}". Nhập điều kiện & mức thưởng trực tiếp bên dưới (chế độ 100% Offline), dùng nút "Dán văn bản công văn" để tự bóc tách Offline, hoặc cấu hình Gemini API Key để AI đọc Ảnh tự động.`,
    },
    file.name
  );
  return {
    memos: [draft],
    perMemoDetails: [
      {
        memoId: draft.id,
        fileName: file.name,
        usedAI: false,
      },
    ],
    usedAI: false,
    message: `Đã tiếp nhận ảnh "${file.name}" ở chế độ Offline. Mở trình biên tập quy tắc để nhập hoặc cấu hình Gemini API Key để AI OCR tự động!`,
  };
}

/**
 * Xử lý kéo-thả / tải lên NHIỀU tệp công văn cùng lúc (PDF, Ảnh, DOCX, PPTX, XLSX, TXT, JSON).
 * Tệp nào lỗi sẽ được ghi nhận vào `errors` mà không làm gián đoạn các tệp hợp lệ khác.
 */
export async function processUploadedMemoFiles(
  files: File[],
  geminiApiKey: string,
  geminiModel: string
): Promise<MemoUploadResult> {
  if (!files || files.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 01 tệp công văn để tải lên.');
  }

  if (files.length === 1) {
    const single = await processUploadedMemoFile(files[0], geminiApiKey, geminiModel);
    if (!single.perMemoDetails && single.memos.length > 0) {
      single.perMemoDetails = single.memos.map((m) => ({
        memoId: m.id,
        fileName: files[0].name,
        extractedPreviewText: single.extractedPreviewText,
        detectedSummary: single.detectedSummary,
        usedAI: single.usedAI,
      }));
    }
    return single;
  }

  const allMemos: MemoProgram[] = [];
  const perMemoDetails: MemoUploadItemDetail[] = [];
  const previewBlocks: string[] = [];
  const summaryLines: string[] = [];
  const errors: string[] = [];
  let anyUsedAI = false;

  for (const file of files) {
    try {
      const res = await processUploadedMemoFile(file, geminiApiKey, geminiModel);
      if (res.usedAI) anyUsedAI = true;
      if (res.errors && res.errors.length > 0) {
        errors.push(...res.errors);
      }
      if (res.extractedPreviewText) {
        previewBlocks.push(`=== TỆP: ${file.name} ===\n${res.extractedPreviewText}`);
      }
      if (res.detectedSummary && res.detectedSummary.length > 0) {
        summaryLines.push(`[${file.name}] ${res.detectedSummary.slice(0, 3).join(' • ')}`);
      }
      for (const m of res.memos) {
        allMemos.push(m);
        perMemoDetails.push({
          memoId: m.id,
          fileName: file.name,
          extractedPreviewText: res.extractedPreviewText,
          detectedSummary: res.detectedSummary,
          usedAI: res.usedAI,
        });
      }
    } catch (err) {
      errors.push(`${file.name}: ${err instanceof Error ? err.message : 'Lỗi không xác định'}`);
    }
  }

  if (allMemos.length === 0 && errors.length > 0) {
    throw new Error(`Không thể đọc tệp công văn: ${errors.join(' | ')}`);
  }

  const errNote = errors.length > 0 ? ` (${errors.length} tệp lỗi cần kiểm tra)` : '';
  return {
    memos: allMemos,
    extractedPreviewText: previewBlocks.length > 0 ? previewBlocks.join('\n\n') : undefined,
    detectedSummary: summaryLines.length > 0 ? summaryLines : undefined,
    perMemoDetails,
    errors: errors.length > 0 ? errors : undefined,
    usedAI: anyUsedAI,
    message: `Đã xử lý ${files.length} tệp → bóc tách thành công ${allMemos.length} chương trình Memo${errNote}. Vui lòng kiểm tra & xác nhận từng quy tắc trước khi lưu!`,
  };
}
