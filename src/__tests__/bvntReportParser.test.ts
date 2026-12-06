import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildBmPayslip, buildTvvPayslip, buildUmPayslip } from '../components/common/PayslipModal';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import { SystemState } from '../types/bvnt';
import {
  applyBvntReportsToState,
  buildBvntImportPreview,
  computeTvvHistorySummaries,
  extractBk07ItemCode,
  generateSampleBc02Csv,
  generateSampleBk07Csv,
  parseBc02File,
  parseBc02Text,
  parseBk07File,
  parseBk07Text,
  parseCsvText,
  parseReportDate,
  parseReportNumber,
  previewBvntReports,
  removeImportedHistoryFromState,
  syncStateWithImportedHistoryForPeriod,
  transitionToNextMonthForecast,
} from '../utils/bvntReportParser';
import { parseBvntMemoTextOffline } from '../utils/bvntMemoTextParser';
import { buildPayslipPngFileName, sanitizeFileNameSegment } from '../utils/exportPng';
import {
  extractTextFromPdfArrayBuffer,
  processUploadedMemoFiles,
} from '../utils/geminiMemoParser';
import { adjustTvvIpForWhatIf, evaluateSystem } from '../utils/policyEngine';
import { buildBanZaloSummaryText } from '../utils/zaloSummary';
import { readZipTextEntries } from '../utils/zipReader';
import { computeCrc32, createStoredZipBytes } from '../utils/zipWriter';

/**
 * Tạo tệp PDF 1.4 hợp lệ nhỏ gọn trong bộ nhớ (đúng bảng xref & stream văn bản)
 * để kiểm chứng trích xuất văn bản PDF hoàn toàn Offline qua `pdfjs-dist` (không lỗi worker).
 */
function buildMinimalPdfBuffer(lines: string[]): ArrayBuffer {
  const escapePdfText = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  const streamCommands = [
    'BT',
    '/F1 11 Tf',
    '40 760 Td',
    '16 TL',
    ...lines.map((line, idx) =>
      idx === 0 ? `(${escapePdfText(line)}) Tj` : `T* (${escapePdfText(line)}) Tj`
    ),
    'ET',
  ].join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamCommands.length} >>\nstream\n${streamCommands}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new TextEncoder().encode(pdf);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/** Tạo tệp Excel (.xlsx) trong bộ nhớ từ mảng dòng để kiểm chứng luồng nhập File `.xlsx` */
function createFakeXlsxFile(name: string, rows: unknown[][]): File {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | Uint8Array;
  const buf =
    out instanceof ArrayBuffer
      ? out
      : out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  return {
    name,
    arrayBuffer: async () => buf,
    text: async () => '',
  } as unknown as File;
}

/** Tạo File giả lập `.csv` / `.pdf` cho môi trường test Vitest */
function createFakeBinaryFile(name: string, buf: ArrayBuffer, textContent = ''): File {
  return {
    name,
    arrayBuffer: async () => buf,
    text: async () => textContent,
  } as unknown as File;
}

describe('BVNT Income Pro 2026 — Parser Báo cáo thực tế BC02 / BK07 & PDF Offline (pdfjs-dist)', () => {
  // ==========================================================================
  // 1. PARSER CSV RFC-4180, SỐ TIỀN, NGÀY THÁNG & BC02 (CSV UTF-8-BOM + XLSX)
  // ==========================================================================
  it('Parser BC02: đọc đúng 2 dòng header (CSV UTF-8-BOM có dấu ngoặc kép tiền tệ & XLSX), chỉ tính "Có hiệu lực", tách hồ sơ hủy, chống trùng SỐ GYC, tự tạo TVV & gán UM, suy ra lịch sử T-1 / Chặng / Quý', async () => {
    // Kiểm chứng hàm tiện ích nền tảng
    expect(parseReportNumber('"25,019,500"'.replace(/"/g, ''))).toBe(25_019_500);
    expect(parseReportNumber('-1,200,000')).toBe(-1_200_000);
    expect(parseReportNumber('(800,000)')).toBe(-800_000);
    expect(parseReportDate('15/10/2026')).toBe('2026-10-15');
    expect(parseReportDate('2026-11-05')).toBe('2026-11-05');
    expect(parseCsvText('\uFEFF"A,1","25,019,500",Normal')[0]).toEqual([
      'A,1',
      '25,019,500',
      'Normal',
    ]);

    // CSV BC02 chuẩn 2 dòng header có UTF-8 BOM (\uFEFF), dấu ngoặc kép tiền tệ, ngày DD/MM/YYYY
    // Gồm dữ liệu 3 tháng T9, T10, T11 cho TVV cũ đã có mã (D267659201 - Lê Minh Đức) & TVV mới chưa có mã trong 2 nhóm:
    // - TVV mới 1 (D269988801) thuộc "Lê Thu Trà" (khớp UM có sẵn!)
    // - TVV mới 2 (D269988802) thuộc "Nhóm Hoàng Minh Khang" (tự tạo UM mới gắn vào bm.indirectUmIds!)
    // Kèm 2 hồ sơ không hiệu lực ("YCBH hết hiệu lực" & "Từ chối") và 1 dòng trùng SỐ GYC!
    const bc02Csv =
      '\uFEFF' +
      [
        ',,,,,,,,,,,,Số đo,Số đo,Số đo,Số đo',
        'TÊN NHÓM,MÃ ĐẠI LÝ,TÊN ĐẠI LÝ,SỐ GYC,SỐ HỢP ĐỒNG,BÊN MUA BẢO HIỂM (BMBH),NGƯỜI ĐƯỢC BẢO HIỂM,TÌNH TRẠNG HỒ SƠ,NGÀY THU,NGÀY PHÁT HÀNH,SẢN PHẨM CHÍNH,ĐỊNH KỲ NỘP PHÍ,STBH,IP,PHÍ HÓA ĐƠN,AFYP',
        // T9/2026 cho TVV mới 1 (Chặng 1 bắt đầu T9)
        'Lê Thu Trà,D269988801,Trần Văn Mới,GYC-2026-0901,HD-0901,Nguyễn An,Nguyễn An,Có hiệu lực,10/09/2026,15/09/2026,An Phát Cát Tường,Năm,"500,000,000","20,000,000","20,000,000","20,000,000"',
        // T10/2026 cho TVV mới 1 (IP = 25,019,500 >= 12tr -> activePrevMonth=true, prevMonthIP=25,019,500, quarterPriorFYP=25,019,500)
        'Lê Thu Trà,D269988801,Trần Văn Mới,GYC-2026-1001,HD-1001,Phạm Bình,Phạm Bình,Có hiệu lực,12/10/2026,18/10/2026,An Phát Cát Tường,Năm,"600,000,000","25,019,500","25,019,500","30,000,000"',
        // Hồ sơ KHÔNG hiệu lực trong T11 của TVV mới 1 -> KHÔNG được cộng doanh số!
        'Lê Thu Trà,D269988801,Trần Văn Mới,GYC-2026-1101-HUY,,Lê Cương,Lê Cương,YCBH hết hiệu lực,05/11/2026,,An Phát Cát Tường,Năm,"400,000,000","18,000,000","18,000,000","18,000,000"',
        'Lê Thu Trà,D269988801,Trần Văn Mới,GYC-2026-1102-TC,,Đỗ Dũng,Đỗ Dũng,Từ chối,08/11/2026,,An Khang Hạnh Phúc,Năm,"300,000,000","15,000,000","15,000,000","15,000,000"',
        // HĐ Có hiệu lực T11 cho TVV mới 1
        'Lê Thu Trà,D269988801,Trần Văn Mới,GYC-2026-1103,HD-1103,Vũ Em,Vũ Em,Có hiệu lực,17/11/2026,25/11/2026,An Phát Cát Tường,Nửa năm,"500,000,000","15,000,000","15,000,000","30,000,000"',
        // Dòng TRÙNG SỐ GYC-2026-1103 ngay trong cùng file -> phải bị bỏ qua!
        'Lê Thu Trà,D269988801,Trần Văn Mới,GYC-2026-1103,HD-1103,Vũ Em,Vũ Em,Có hiệu lực,17/11/2026,25/11/2026,An Phát Cát Tường,Nửa năm,"500,000,000","15,000,000","15,000,000","30,000,000"',
        // TVV mới 2 thuộc nhóm UM chưa tồn tại -> phải tự tạo UM mới và gắn vào bm.indirectUmIds
        'Nhóm Hoàng Minh Khang,D269988802,Đinh Thị Nhung,GYC-2026-1009,HD-1009,Trịnh Gia,Trịnh Gia,Có hiệu lực,20/10/2026,24/10/2026,An Phát Cát Tường,Năm,"200,000,000","2,500,000","2,500,000","2,500,000"',
        'Nhóm Hoàng Minh Khang,D269988802,Đinh Thị Nhung,GYC-2026-1109,HD-1109,Hoàng Hải,Hoàng Hải,Có hiệu lực,11/11/2026,18/11/2026,An Phát Cát Tường,Năm,"350,000,000","14,000,000","14,000,000","14,000,000"',
      ].join('\r\n');

    const parsedCsv = parseBc02Text(bc02Csv, 'BC02_T9_T11_2026.csv');
    expect(parsedCsv.errors).toHaveLength(0);
    expect(parsedCsv.duplicateCount).toBe(1);
    expect(parsedCsv.records).toHaveLength(7);
    expect(parsedCsv.records.filter((r) => r.isEffective)).toHaveLength(5);
    expect(parsedCsv.records.filter((r) => !r.isEffective)).toHaveLength(2);

    // Kiểm tra đọc BC02 định dạng Excel (.xlsx) 2 dòng header cho TVV đã tồn tại (Lê Minh Đức - D267659201)
    const bc02XlsxRows: unknown[][] = [
      ['', '', '', '', '', '', '', '', '', '', '', '', 'Số đo', 'Số đo', 'Số đo', 'Số đo'],
      [
        'TÊN NHÓM',
        'MÃ ĐẠI LÝ',
        'TÊN ĐẠI LÝ',
        'SỐ GYC',
        'SỐ HỢP ĐỒNG',
        'BÊN MUA BẢO HIỂM (BMBH)',
        'NGƯỜI ĐƯỢC BẢO HIỂM',
        'TÌNH TRẠNG HỒ SƠ',
        'NGÀY THU',
        'NGÀY PHÁT HÀNH',
        'SẢN PHẨM CHÍNH',
        'ĐỊNH KỲ NỘP PHÍ',
        'STBH',
        'IP',
        'PHÍ HÓA ĐƠN',
        'AFYP',
      ],
      [
        'Lê Thu Trà',
        'D267659201',
        'Lê Minh Đức',
        'GYC-2026-1199',
        'HD-1199',
        'Khách Excel',
        'Khách Excel',
        'Có hiệu lực',
        '04/11/2026',
        '12/11/2026',
        'An Phát Cát Tường',
        'Năm',
        500_000_000,
        22_000_000,
        22_000_000,
        22_000_000,
      ],
    ];
    const xlsxFile = createFakeXlsxFile('BC02_T11_2026.xlsx', bc02XlsxRows);
    const parsedXlsx = await parseBc02File(xlsxFile);
    expect(parsedXlsx.errors).toHaveLength(0);
    expect(parsedXlsx.records).toHaveLength(1);
    expect(parsedXlsx.records[0].ip).toBe(22_000_000);
    expect(parsedXlsx.records[0].submitDate).toBe('2026-11-04');

    // Xem trước & Áp dụng đồng bộ vào mẫu Ban Bình (đang ở Tháng 11/2026)
    const baseState = createSampleBanBinhState(11);
    const preview1 = buildBvntImportPreview([parsedCsv, parsedXlsx], [], baseState);
    expect(preview1.effectiveContractsCount).toBe(6);
    expect(preview1.rejectedContractsCount).toBe(2);
    expect(preview1.duplicateRowsSkipped).toBe(1);
    expect(preview1.matchedTvvCount).toBe(1); // D267659201 khớp sẵn
    expect(preview1.newTvvsDetected).toHaveLength(2); // D269988801 & D269988802

    const syncedState = applyBvntReportsToState(baseState, preview1);
    // TVV mới 1 phải được tạo mới & gán vào UM Lê Thu Trà (um_tra)
    const tvvMoi1 = syncedState.tvvs.find((t) => t.agentCode === 'D269988801')!;
    expect(tvvMoi1).toBeDefined();
    expect(syncedState.ums.find((u) => u.id === 'um_tra')?.directTvvIds).toContain(tvvMoi1.id);
    // Chỉ có 1 HĐ "Có hiệu lực" trong T11 (15tr, AFYP 30tr) — 2 hồ sơ hủy/từ chối bị loại hoàn toàn!
    expect(tvvMoi1.contracts).toHaveLength(1);
    expect(tvvMoi1.contracts[0].ip).toBe(15_000_000);
    expect(tvvMoi1.contracts[0].afyp).toBe(30_000_000);
    // Suy ra chuẩn lịch sử T-1 (T10 = 25,019,500 >= 12tr), Chặng 3T (T9 20tr + T10 25,019,500 = 45,019,500), Quý Q4 (T10 = 25,019,500)
    expect(tvvMoi1.activePrevMonth).toBe(true);
    expect(tvvMoi1.prevMonthIP).toBe(25_019_500);
    expect(tvvMoi1.stagePriorIP).toBe(45_019_500);
    expect(tvvMoi1.quarterPriorFYP).toBe(25_019_500);

    // TVV mới 2 (T10 chỉ có 2,5tr < 3tr -> activePrevMonth = false) & tự tạo UM mới "Nhóm Hoàng Minh Khang" gắn vào BM
    const tvvMoi2 = syncedState.tvvs.find((t) => t.agentCode === 'D269988802')!;
    expect(tvvMoi2).toBeDefined();
    expect(tvvMoi2.activePrevMonth).toBe(false);
    expect(tvvMoi2.prevMonthIP).toBe(2_500_000);
    const newUm = syncedState.ums.find((u) => u.name === 'Nhóm Hoàng Minh Khang');
    expect(newUm).toBeDefined();
    expect(newUm?.directTvvIds).toContain(tvvMoi2.id);
    expect(syncedState.bm.indirectUmIds).toContain(newUm!.id);

    // Chuyển tháng đang xét về T10 -> quarterPriorFYP về 0 (đầu quý Q4), HĐ tự đồng bộ đúng HĐ T10!
    const octSynced = syncStateWithImportedHistoryForPeriod(syncedState, 2026, 10);
    const tvvMoi1Oct = octSynced.tvvs.find((t) => t.agentCode === 'D269988801')!;
    expect(tvvMoi1Oct.contracts).toHaveLength(1);
    expect(tvvMoi1Oct.contracts[0].ip).toBe(25_019_500);
    expect(tvvMoi1Oct.prevMonthIP).toBe(20_000_000);
    expect(tvvMoi1Oct.quarterPriorFYP).toBe(0);

    // Nạp LẠI chính file BC02 đó lần thứ 2 -> KHÔNG cộng trùng (0 bản ghi mới, toàn bộ 7 dòng đều skipped!)
    const previewReimport = buildBvntImportPreview([parsedCsv], [], syncedState);
    expect(previewReimport.bc02Records).toHaveLength(0);
    expect(previewReimport.duplicateRowsSkipped).toBe(8); // 1 trùng nội bộ + 7 trùng với state đã có
    const reapplied = applyBvntReportsToState(syncedState, previewReimport);
    expect(reapplied.bc02Records?.length).toBe(syncedState.bc02Records?.length);
  });

  // ==========================================================================
  // 2. PARSER BK07 (2 DÒNG HEADER, REC-013 CỘNG DỒN 2 THÁNG, HOLD2, CHỐNG TRÙNG, HH01/IP)
  // ==========================================================================
  it('Parser BK07: đọc đúng 2 dòng header, cộng dồn REC-013 qua 2 tháng (1,2tr + 800k = 2tr -> T11 trừ 0đ), phát hiện HOLD2 > 0, chống trùng (Tháng+Mã TVV+ID tham chiếu) và tính tỷ lệ HH bình quân HH01/IP', async () => {
    expect(extractBk07ItemCode('I. Hoa hồng', 'HH01 - Hoa hồng khai thác')).toBe('HH01');
    expect(extractBk07ItemCode('II. Thù lao chính sách', 'BH0.201 - Thưởng TVVm')).toBe('BH0.201');
    expect(extractBk07ItemCode('III. Thi đua/hỗ trợ -Tổng công ty', 'BH6.04-1 - Khởi động')).toBe('BH6.04-1');
    expect(extractBk07ItemCode('VI. Thuế thực thu', 'CNKH2012000-1 - Thuế TNCN')).toBe('CNKH2012000-1');
    expect(extractBk07ItemCode('VII. Ký quỹ đại lý', 'REC-013 - Trích ký quỹ')).toBe('REC-013');
    expect(extractBk07ItemCode('VIII. Chưa chi - chưa có STK', 'HOLD2 - Tạm giữ chưa có STK')).toBe('HOLD2');
    expect(extractBk07ItemCode('IX. Thực nhận', 'PAY-100 - Chuyển khoản')).toBe('PAY-100');

    // BC02 T10 để kiểm chứng tính tỷ lệ HH bình quân (HH01 / IP):
    // - D267716926 (Nguyễn Văn Cường): IP T10 = 20,000,000; HH01 T10 = 6,500,000 => 32.5%!
    // - D269904856 (Nguyễn Tiến Dũng): IP T10 = 16,000,000; HH01 T10 = 4,800,000 => 30%!
    const bc02OctCsv = [
      ',,,,,,,,,,,,Số đo,Số đo,Số đo,Số đo',
      'TÊN NHÓM,MÃ ĐẠI LÝ,TÊN ĐẠI LÝ,SỐ GYC,SỐ HỢP ĐỒNG,BÊN MUA BẢO HIỂM (BMBH),NGƯỜI ĐƯỢC BẢO HIỂM,TÌNH TRẠNG HỒ SƠ,NGÀY THU,NGÀY PHÁT HÀNH,SẢN PHẨM CHÍNH,ĐỊNH KỲ NỘP PHÍ,STBH,IP,PHÍ HÓA ĐƠN,AFYP',
      'Nguyễn Trung Đức,D267716926,Nguyễn Văn Cường,GYC-C-1001,HD-C1001,KH A,KH A,Có hiệu lực,10/10/2026,15/10/2026,An Phát,Năm,"400,000,000","20,000,000","20,000,000","20,000,000"',
      'Nguyễn Trung Đức,D269904856,Nguyễn Tiến Dũng,GYC-D-1001,HD-D1001,KH B,KH B,Có hiệu lực,12/10/2026,16/10/2026,An Phát,Năm,"300,000,000","16,000,000","16,000,000","16,000,000"',
    ].join('\n');

    // BK07 chuẩn 2 dòng header (có UTF-8 BOM):
    // - Nguyễn Văn Cường (D267716926): T9 REC-013 = -1,200,000 + T10 REC-013 = -800,000 => Tổng = 2,000,000 (ĐỦ KÝ QUỸ!)
    //   + T10 HH01 = 6,500,000 (tỷ lệ HH bình quân = 6,5tr / 20tr = 32.5%) + T10 HOLD2 = 5,700,000 (chưa có STK!)
    // - Nguyễn Tiến Dũng (D269904856): T10 REC-013 = -1,200,000 (chưa đủ 2tr, còn thiếu 800k!) + T10 HH01 = 4,800,000 (30%)
    // - Cố tình lặp lại dòng REC-013 T10 của Cường cùng (Tháng + Mã TVV + ID tham chiếu REF-C-10-KQ) để test chống trùng!
    const bk07Csv =
      '\uFEFF' +
      [
        ',,,,,,,,Số đo,Số tiền',
        'Tháng dữ liệu,Mã TVV,Tên TVV,Seq No,Nội dung,Diễn giải,Phương thức thanh toán,Ngày thanh toán,ID tham chiếu,Số tiền',
        '09/2026,D267716926,Nguyễn Văn Cường,1,VII. Ký quỹ đại lý,REC-013 Trích ký quỹ đợt 1,Khấu trừ,05/10/2026,REF-C-09-KQ,"-1,200,000"',
        '10/2026,D267716926,Nguyễn Văn Cường,1,I. Hoa hồng,HH01 Hoa hồng khai thác,Chuyển khoản,05/11/2026,REF-C-10-HH,"6,500,000"',
        '10/2026,D267716926,Nguyễn Văn Cường,2,VII. Ký quỹ đại lý,REC-013 Trích ký quỹ đợt 2,Khấu trừ,05/11/2026,REF-C-10-KQ,"-800,000"',
        // Dòng trùng lặp (Tháng 10/2026 + D267716926 + REF-C-10-KQ) -> phải bị bỏ qua!
        '10/2026,D267716926,Nguyễn Văn Cường,2,VII. Ký quỹ đại lý,REC-013 Trích ký quỹ đợt 2,Khấu trừ,05/11/2026,REF-C-10-KQ,"-800,000"',
        '10/2026,D267716926,Nguyễn Văn Cường,3,VIII. Chưa chi - chưa có STK,HOLD2 Treo lương thiếu STK ngân hàng,Tạm giữ,05/11/2026,REF-C-10-H2,"5,700,000"',
        '10/2026,D269904856,Nguyễn Tiến Dũng,1,I. Hoa hồng,HH01 Hoa hồng khai thác,Chuyển khoản,05/11/2026,REF-D-10-HH,"4,800,000"',
        '10/2026,D269904856,Nguyễn Tiến Dũng,2,VII. Ký quỹ đại lý,REC-013 Trích ký quỹ,Khấu trừ,05/11/2026,REF-D-10-KQ,"-1,200,000"',
        '10/2026,D269904856,Nguyễn Tiến Dũng,3,IX. Thực nhận,PAY-100 Thực chi ngân hàng,Chuyển khoản,05/11/2026,REF-D-10-PAY,"3,600,000"',
      ].join('\n');

    const parsedBk07 = parseBk07Text(bk07Csv, 'BK07_T9_T10_2026.csv');
    expect(parsedBk07.errors).toHaveLength(0);
    expect(parsedBk07.duplicateCount).toBe(1);
    expect(parsedBk07.records).toHaveLength(7);

    // Kiểm tra thêm nạp BK07 từ tệp Excel (.xlsx) qua previewBvntReports
    const bk07XlsxRows: unknown[][] = [
      ['', '', '', '', '', '', '', '', 'Số đo', 'Số tiền'],
      [
        'Tháng dữ liệu',
        'Mã TVV',
        'Tên TVV',
        'Seq No',
        'Nội dung',
        'Diễn giải',
        'Phương thức thanh toán',
        'Ngày thanh toán',
        'ID tham chiếu',
        'Số tiền',
      ],
      [
        '10/2026',
        'D267717341',
        'Phạm Ngọc Ánh',
        '1',
        'VIII. Chưa chi - chưa có STK',
        'HOLD2 Chưa cung cấp STK',
        'Tạm giữ',
        '05/11/2026',
        'REF-A-10-H2',
        2_700_000,
      ],
    ];
    const bk07XlsxFile = createFakeXlsxFile('BK07_Hold_T10.xlsx', bk07XlsxRows);
    const parsedBk07Xlsx = await parseBk07File(bk07XlsxFile);
    expect(parsedBk07Xlsx.records).toHaveLength(1);
    expect(parsedBk07Xlsx.records[0].itemCode).toBe('HOLD2');

    // Khởi tạo state T11 mà cả Cường & Dũng đều đang có depositPaidPreviously = 0 trước khi nhập BK07
    const baseState: SystemState = createSampleBanBinhState(11);
    baseState.tvvs = baseState.tvvs.map((t) =>
      t.agentCode === 'D267716926' || t.agentCode === 'D269904856'
        ? { ...t, depositPaidPreviously: 0 }
        : t
    );

    const preview = await previewBvntReports(
      [createFakeBinaryFile('BC02_T10.csv', new ArrayBuffer(0), bc02OctCsv)],
      [
        createFakeBinaryFile('BK07_T9_T10.csv', new ArrayBuffer(0), bk07Csv),
        bk07XlsxFile,
      ],
      baseState
    );

    // Tổng REC-013 mới đọc = 1,2tr + 800k (Cường) + 1,2tr (Dũng) = 3,2tr (dòng trùng 800k đã bị loại!)
    expect(preview.totalRec013Amount).toBe(3_200_000);
    expect(preview.duplicateRowsSkipped).toBe(1);

    const applied = applyBvntReportsToState(baseState, preview);
    const summaries = computeTvvHistorySummaries(applied);
    expect(summaries['D267716926'].totalDepositPaidBK07).toBe(2_000_000);
    expect(summaries['D267716926'].isDepositCompleted).toBe(true);
    expect(summaries['D269904856'].totalDepositPaidBK07).toBe(1_200_000);
    expect(summaries['D269904856'].isDepositCompleted).toBe(false);

    // Chạy evaluateSystem ở Tháng 11:
    // - Nguyễn Văn Cường đã đóng đủ 1,2tr (T9) + 800k (T10) = 2tr -> T11 cấn trừ ký quỹ 0 đ & isDepositCompleted = true!
    // - Nguyễn Tiến Dũng mới đóng 1,2tr (T10) -> T11 chỉ bị cấn trừ nốt 800k!
    const evalNov = evaluateSystem(applied);
    const resCuong = evalNov.tvvMap['tvv_nvcuong'];
    const resDung = evalNov.tvvMap['tvv_ntdung'];

    expect(resCuong.tvv.depositPaidPreviously).toBe(2_000_000);
    expect(resCuong.isDepositCompleted).toBe(true);
    expect(resCuong.depositRemainingBefore).toBe(0);
    expect(resCuong.depositDeductedThisPeriod).toBe(0);
    expect(resCuong.netIncome).toBe(resCuong.grossTotal);

    expect(resDung.tvv.depositPaidPreviously).toBe(1_200_000);
    expect(resDung.isDepositCompleted).toBe(false);
    expect(resDung.depositRemainingBefore).toBe(800_000);
    expect(resDung.depositDeductedThisPeriod).toBe(800_000);
    expect(resDung.netIncome).toBe(resDung.grossTotal - 800_000);

    // Chống trùng lặp khi nạp lại cùng BK07 vào state đã áp dụng
    const reimportBk07 = buildBvntImportPreview([], [parsedBk07], applied);
    expect(reimportBk07.bk07Records).toHaveLength(0);
    expect(reimportBk07.duplicateRowsSkipped).toBe(8);

    // Kiểm chứng chuyển sang Dự báo tháng tiếp theo (T11 -> T12/2026)
    const forecastDec = transitionToNextMonthForecast(applied);
    expect(forecastDec.settings.evalYear).toBe(2026);
    expect(forecastDec.settings.evalMonth).toBe(12);
    expect(forecastDec.settings.lastClosedPeriod).toBe('2026-11');
    const dungDec = forecastDec.tvvs.find((t) => t.id === 'tvv_ntdung')!;
    // Dũng đã bị trích nốt 800k trong T11 -> sang T12 đã đủ 2tr ký quỹ!
    expect(dungDec.depositPaidPreviously).toBe(2_000_000);
    expect(dungDec.prevMonthIP).toBe(resDung.totalIP);
    expect(dungDec.activePrevMonth).toBe(true);
    expect(dungDec.contracts).toHaveLength(0);
  });

  // ==========================================================================
  // 3. ĐỌC PDF OFFLINE BẰNG `pdfjs-dist` (KHÔNG LỖI WORKER) & MULTI-FILE UPLOAD
  // ==========================================================================
  it('Đọc PDF Offline bằng pdfjs-dist (extractTextFromPdfArrayBuffer) không lỗi worker + trích xuất apDungDonVi + multi-file upload', async () => {
    const pdfLines = [
      'So: 3888/BVNT-DAPTKKDM',
      'V/v Chuong trinh Nhan ga khoi dong Thang 12/2026',
      'Ap dung don vi: 05 TTKD Cau Kieu 1, Cau Kieu 2, Vinh Hoi 1, Tay Do 1, Thang Long 1.',
      'Thoi gian ap dung: 03/12/2026 - 08/12/2026, phat hanh den het 20/12/2026.',
      'Doi tuong ap dung: TVV. Muc thuong toi da 100 trieu dong.',
      'Xet theo PDT/HD: >= 10tr: 500k; >= 20tr: 1tr; >= 30tr: 1,8tr; >= 50tr: 6%.',
    ];
    const pdfBuf = buildMinimalPdfBuffer(pdfLines);

    // 1. Trích xuất văn bản trực tiếp từ ArrayBuffer PDF bằng pdfjs-dist (không cần worker file rời)
    const extractedText = await extractTextFromPdfArrayBuffer(pdfBuf);
    expect(extractedText).toContain('3888/BVNT-DAPTKKDM');
    expect(extractedText).toContain('03/12/2026 - 08/12/2026');
    expect(extractedText).toContain('20/12/2026');
    expect(extractedText).toContain('Cau Kieu 1');

    // 2. Bóc tách Offline từ text PDF sang MemoProgram hoàn chỉnh (gồm apDungDonVi)
    const parsedOffline = parseBvntMemoTextOffline(extractedText, 'CV_3888_T12.pdf');
    expect(parsedOffline.memo.docNumber).toBe('CV 3888/BVNT-DAPTKKDM');
    expect(parsedOffline.memo.startDate).toBe('2026-12-03');
    expect(parsedOffline.memo.endDate).toBe('2026-12-08');
    expect(parsedOffline.memo.maxIssueDate).toBe('2026-12-20');
    expect(parsedOffline.memo.conditionType).toBe('per_contract_ip');
    expect(parsedOffline.memo.apDungDonVi).toContain('Cau Kieu 1');
    expect(parsedOffline.memo.tiers.map((t) => [t.minThreshold, t.rewardValue])).toEqual([
      [10_000_000, 500_000],
      [20_000_000, 1_000_000],
      [30_000_000, 1_800_000],
      [50_000_000, 6],
    ]);

    // 3. Kiểm chứng kéo-thả nhiều file cùng lúc qua processUploadedMemoFiles (1 PDF + 1 TXT)
    const pdfFile = createFakeBinaryFile('CV_3888_T12.pdf', pdfBuf);
    const txtContent =
      'Số: 3889/BVNT-DAPTKKDM\nChương trình Tiếp đà về đích Tháng 12\nĐơn vị áp dụng: 05 TTKD Cầu Kiệu 1, Cầu Kiệu 2, Vĩnh Hội 1, Tây Đô 1, Thăng Long 1.\nHĐ nộp từ 16/12/2026 đến 21/12/2026, phát hành đến hết 04/01/2027. Điều kiện PĐT/HĐ >= 6tr.\nMức AFYP/HĐ: >= 13tr: 3%; >= 30tr: 5%; >= 70tr: 8%.';
    const txtFile = createFakeBinaryFile('CV_3889_T12.txt', new ArrayBuffer(0), txtContent);

    const multiResult = await processUploadedMemoFiles([pdfFile, txtFile], '', 'gemini-2.5-flash');
    expect(multiResult.usedAI).toBe(false);
    expect(multiResult.errors ?? []).toHaveLength(0);
    expect(multiResult.memos).toHaveLength(2);
    expect(multiResult.perMemoDetails).toHaveLength(2);
    expect(multiResult.memos[0].docNumber).toBe('CV 3888/BVNT-DAPTKKDM');
    expect(multiResult.memos[1].docNumber).toBe('CV 3889/BVNT-DAPTKKDM');
    expect(multiResult.memos[1].conditionType).toBe('per_contract_afyp');
    expect(multiResult.memos[1].apDungDonVi).toContain('Cầu Kiệu 1');
  });

  // ==========================================================================
  // 4. SAMPLE CSV ROUND-TRIP & XÓA LỊCH SỬ BC02/BK07 AN TOÀN
  // ==========================================================================
  it('Sample BC02/BK07 round-trip (lọc Có hiệu lực, REC-013, HOLD2, HH BQ) & removeImportedHistoryFromState bảo toàn TVV/Memo/HĐ nhập tay', () => {
    const sampleBc02 = generateSampleBc02Csv(2026, 11);
    const sampleBk07 = generateSampleBk07Csv(2026, 11);

    const parsedBc02 = parseBc02Text(sampleBc02, 'Mau_BC02_2026_11.csv');
    const parsedBk07 = parseBk07Text(sampleBk07, 'Mau_BK07_2026_11.csv');
    expect(parsedBc02.errors).toHaveLength(0);
    expect(parsedBk07.errors).toHaveLength(0);
    expect(parsedBc02.records.filter((r) => r.isEffective)).toHaveLength(3);
    expect(parsedBc02.records.filter((r) => !r.isEffective)).toHaveLength(1);

    // Giữ nguyên 1 HĐ nhập tay trên TVV Lê Minh Đức để kiểm chứng không bị mất khi xóa lịch sử
    const baseState = createSampleBanBinhState(11);
    const manualContractId = 'manual_keep_123';
    baseState.tvvs = baseState.tvvs.map((t) =>
      t.agentCode === 'D267659201'
        ? {
            ...t,
            contracts: [
              {
                id: manualContractId,
                customerName: 'Khách Nhập Tay',
                ip: 12_000_000,
                fyp: 12_000_000,
                afyp: 12_000_000,
                commissionRate: 35,
                totalPremium: 12_000_000,
                submitDate: '2026-11-01',
                issueDate: '2026-11-02',
              },
            ],
          }
        : t
    );

    const preview = buildBvntImportPreview([parsedBc02], [parsedBk07], baseState);
    expect(preview.effectiveContractsCount).toBe(3);
    expect(preview.rejectedContractsCount).toBe(1);
    expect(preview.totalRec013Amount).toBe(800_000);

    const applied = applyBvntReportsToState(baseState, preview);
    const ducAfterApply = applied.tvvs.find((t) => t.agentCode === 'D267659201')!;
    // Có 2 HĐ từ BC02 T11 + 1 HĐ nhập tay
    expect(ducAfterApply.contracts).toHaveLength(3);

    // Xóa riêng kỳ 2026-10 -> giữ nguyên kỳ 2026-11
    const removedOct = removeImportedHistoryFromState(applied, '2026-10');
    expect(removedOct.bc02Records?.some((r) => r.evalMonth === 10)).toBe(false);
    expect(removedOct.bc02Records?.some((r) => r.evalMonth === 11)).toBe(true);
    expect(removedOct.tvvs.find((t) => t.agentCode === 'D267659201')?.contracts).toHaveLength(3);

    // Xóa toàn bộ lịch sử -> gỡ sạch BC02/BK07 & HĐ BC02, nhưng giữ nguyên TVV, Memo & HĐ nhập tay!
    const clearedAll = removeImportedHistoryFromState(removedOct);
    expect(clearedAll.bc02Records).toHaveLength(0);
    expect(clearedAll.bk07Records).toHaveLength(0);
    expect(clearedAll.tvvs.length).toBe(applied.tvvs.length);
    expect(clearedAll.memos.length).toBe(applied.memos.length);
    const ducAfterClear = clearedAll.tvvs.find((t) => t.agentCode === 'D267659201')!;
    expect(ducAfterClear.contracts.map((c) => c.id)).toEqual([manualContractId]);
  });

  // ==========================================================================
  // 5. ZIP WRITER KHÉP KÍN, TÁCH DÒNG MEMO TRÊN PHIẾU ZALO, SANITIZE TÊN & WHAT-IF
  // ==========================================================================
  it('createStoredZipBytes giải nén khép kín (UTF-8 & CRC-32) + Tách dòng Memo trên Phiếu + sanitizeFileNameSegment + Bản tin Zalo + What-If gợi ý HH', async () => {
    // 1. Kiểm chứng ZIP Writer giải nén ngược bằng readZipTextEntries
    const sampleJsonText = JSON.stringify({ ok: true, ten: 'Lê Minh Đức', net: 21_200_000 });
    const sampleTxt = 'Báo cáo Phiếu Zalo — Bảo Việt Nhân Thọ 2026';
    const pngStub = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

    const zipBytes = createStoredZipBytes([
      { name: 'Phiếu_Lê_Minh_Đức.txt', data: new TextEncoder().encode(sampleTxt) },
      { name: 'Phieu_Thu_Nhap_Le_Minh_Duc.json', data: new TextEncoder().encode(sampleJsonText) },
      { name: 'Phieu_Thu_Nhap_Le_Minh_Duc.png', data: pngStub },
    ]);

    // Kiểm tra chữ ký EOCD ở 22 byte cuối & CRC-32
    const tailView = new DataView(zipBytes.buffer, zipBytes.byteOffset + zipBytes.byteLength - 22, 22);
    expect(tailView.getUint32(0, true)).toBe(0x06054b50);
    expect(tailView.getUint16(10, true)).toBe(3);
    expect(computeCrc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);

    const zipAb = zipBytes.buffer.slice(
      zipBytes.byteOffset,
      zipBytes.byteOffset + zipBytes.byteLength
    );
    const extracted = await readZipTextEntries(zipAb, (n) => !n.endsWith('.png'));
    expect(extracted).toHaveLength(2);
    expect(extracted[0].name).toBe('Phiếu_Lê_Minh_Đức.txt');
    expect(extracted[0].text).toBe(sampleTxt);
    expect(JSON.parse(extracted[1].text)).toEqual({
      ok: true,
      ten: 'Lê Minh Đức',
      net: 21_200_000,
    });

    // 2. Kiểm chứng sanitizeFileNameSegment không lỗi chữ Đ/đ
    expect(sanitizeFileNameSegment('Lê Minh Đức')).toBe('Le_Minh_Duc');
    expect(sanitizeFileNameSegment('Đinh Xuân Tùng')).toBe('Dinh_Xuan_Tung');

    // 3. Kiểm chứng tách bạch từng dòng Memo trên Phiếu Zalo (TVV, UM, BM) + Bản tin Zalo
    const state = createSampleBanBinhState(11);
    const evalRes = evaluateSystem(state);

    const ducTvvRes = evalRes.tvvMap['tvv_lmduc']!;
    expect(ducTvvRes.memoAwards.filter((a) => a.cashAmount > 0).length).toBeGreaterThanOrEqual(2);
    const ducPayslip = buildTvvPayslip(ducTvvRes, 'Tháng 11/2026', false, false);
    expect(buildPayslipPngFileName(ducPayslip)).toBe('Phieu_Thu_Nhap_Le_Minh_Duc_D267659201.png');

    const ducMemoItems = ducPayslip.items.filter((it) => it.label.startsWith('5.'));
    expect(ducMemoItems.length).toBe(ducTvvRes.memoAwards.filter((a) => a.cashAmount > 0).length);
    expect(ducMemoItems.reduce((s, it) => s + it.amount, 0)).toBe(ducTvvRes.memoCashTotal);

    const traUmRes = evalRes.umMap['um_tra']!;
    const traPayslip = buildUmPayslip(traUmRes, 'Tháng 11/2026', false, false);
    const traMemoItems = traPayslip.items.filter((it) => it.label.startsWith('6.'));
    expect(traMemoItems.reduce((s, it) => s + it.amount, 0)).toBe(traUmRes.memoCashTotal);

    const bmPayslip = buildBmPayslip(evalRes.bmResult, 'Tháng 11/2026', false, false);
    const bmMemoItems = bmPayslip.items.filter((it) => it.label.startsWith('6.'));
    expect(bmMemoItems.reduce((s, it) => s + it.amount, 0)).toBe(evalRes.bmResult.memoCashTotal);

    // 4. Bản tin Zalo gọn đẹp, không chứa NaN / undefined / Infinity
    const summaryText = buildBanZaloSummaryText(state, evalRes);
    expect(summaryText).toContain('BÁO CÁO DỰ BÁO THU NHẬP');
    expect(summaryText).toContain('NGUYỄN VĂN BÌNH');
    expect(summaryText).toContain('Lê Minh Đức');
    expect(summaryText).not.toMatch(/\bNaN\b|\bundefined\b|\bInfinity\b/);

    // 5. adjustTvvIpForWhatIf tạo HĐ mới cho TVV chưa có HĐ theo tỷ lệ tách phí mặc định
    const modifiedState: SystemState = JSON.parse(JSON.stringify(state));
    modifiedState.tvvs = modifiedState.tvvs.map((t) =>
      t.id === 'tvv_lmduc' ? { ...t, contracts: [] } : t
    );
    const afterSlider = adjustTvvIpForWhatIf(modifiedState, 'tvv_lmduc', 20_000_000);
    const ducSlider = afterSlider.tvvs.find((t) => t.id === 'tvv_lmduc')!;
    expect(ducSlider.contracts).toHaveLength(1);
    expect(ducSlider.contracts[0].commissionRate).toBe(25);
  });

  it('Chuẩn hóa Excel BC02 & BK07 (.xlsx): chỉ đọc Sheet 1, giữ 14 chữ số Số HĐ (raw: false), lấy tháng BC02 theo NGÀY PHÁT HÀNH, parse BK07 "Tháng 10 2026"/"Tháng 11 2026", lọc dòng cha -1/-2, xóa sạch giữ nguyên 33 nhân sự', async () => {
    // 1. Tạo file BC02 .xlsx có 2 sheet (Sheet1 dữ liệu + Sheet2 Phụ lục) + chân trang "Thông tin kỹ thuật"
    const wbBc02 = XLSX.utils.book_new();
    const wsBc02Main = XLSX.utils.aoa_to_sheet([
      ['', '', '', '', '', '', '', '', '', '', '', 'Số đo', 'STBH', 'IP', 'PHÍ HÓA ĐƠN', 'AFYP'],
      [
        'TÊN NHÓM',
        'MÃ ĐẠI LÝ',
        'TÊN ĐẠI LÝ',
        'SỐ GYC',
        'SỐ HỢP ĐỒNG',
        'BÊN MUA BẢO HIỂM (BMBH)',
        'NGƯỜI ĐƯỢC BẢO HIỂM',
        'TÌNH TRẠNG HỒ SƠ',
        'NGÀY THU',
        'NGÀY PHÁT HÀNH',
        'SẢN PHẨM CHÍNH',
        'ĐỊNH KỲ NỘP PHÍ',
        '',
        '',
        '',
        '',
      ],
      [
        'Lê Thu Trà',
        'D267659201',
        'Lê Minh Đức',
        'A26008080666',
        '10000018651460',
        'Phạm Anh Dũng',
        'Phạm Lâm Anh',
        'Có hiệu lực',
        '29/09/2026',
        '02/10/2026', // Ngày phát hành sang T10 -> phải tính vào 2026-10!
        'BV-NCUVL08',
        'Năm',
        '300,000,000',
        '25,019,500',
        '25,012,100',
        '25,019,500',
      ],
      [
        'Lê Thu Trà',
        'D269979582',
        'Phạm Thị Thu Thủy',
        'A26009513082',
        '10000018885402',
        'Đinh Bảo Minh',
        'Đinh Bảo Minh',
        'Có hiệu lực',
        '27/11/2026',
        '27/11/2026',
        'BV-NCUVL08',
        'Năm',
        '500,000,000',
        '13,000,400',
        '13,000,400',
        '13,000,400',
      ],
      ['Thông tin kỹ thuật', ''],
      ['Collection Date', 'Tháng 10, 2026'],
    ]);
    const wsBc02Appendix = XLSX.utils.aoa_to_sheet([
      ['Phụ lục không được đọc'],
      ['Lê Thu Trà', 'D267659201', 'Lê Minh Đức', 'GYC-PHULUC', '99999999999999', 'X', 'X', 'Có hiệu lực', '01/11/2026', '01/11/2026', 'X', 'Năm', '100', '999,000,000', '999,000,000', '999,000,000'],
    ]);
    XLSX.utils.book_append_sheet(wbBc02, wsBc02Main, 'BC02');
    XLSX.utils.book_append_sheet(wbBc02, wsBc02Appendix, 'Phụ lục');
    const bc02Buf = XLSX.write(wbBc02, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const bc02File = createFakeBinaryFile('BC02_Test.xlsx', bc02Buf);

    const parsedBc02 = await parseBc02File(bc02File);
    expect(parsedBc02.errors).toEqual([]);
    expect(parsedBc02.records).toHaveLength(2); // Không đọc sheet Phụ lục & dừng trước Thông tin kỹ thuật
    expect(parsedBc02.records[0].policyNumber).toBe('10000018651460');
    expect(parsedBc02.records[0].evalYear).toBe(2026);
    expect(parsedBc02.records[0].evalMonth).toBe(10); // Lấy theo NGÀY PHÁT HÀNH 02/10/2026
    expect(parsedBc02.records[1].evalMonth).toBe(11);

    // 2. Tạo file BK07 .xlsx với "Tháng 10 2026" & "Tháng 11 2026", có dòng tổng hợp -1 / -2 và cùng Payroll Approval-PAYAPP-63
    const wbBk07 = XLSX.utils.book_new();
    const wsBk07 = XLSX.utils.aoa_to_sheet([
      ['', '', '', '', '', '', '', '', 'Số đo', 'Số tiền'],
      ['Tháng dữ liệu', 'Mã TVV', 'Tên TVV', 'Seq No', 'Nội dung', 'Diễn giải', 'Phương thức thanh toán', 'Ngày thanh toán', 'ID tham chiếu', ''],
      ['Tháng 10 2026', 'D267705269', 'Lê Yến Ngọc', '202610-70-1', 'VII. Thực thu các khoản thu khác', '', '', '', '', '1,800,000'],
      ['Tháng 10 2026', 'D267705269', 'Lê Yến Ngọc', '202610-70-3', 'REC-013 - Ký quỹ đại lý', 'Thu ky quy dai ly', 'Chuyển khoản', '09/10/2026', 'Payroll Approval-PAYAPP-56', '1,800,000'],
      ['Tháng 11 2026', 'D267705269', 'Lê Yến Ngọc', '202611-10-1', 'I. Hoa hồng', '', '', '', '', '22,506,404'],
      ['Tháng 11 2026', 'D267705269', 'Lê Yến Ngọc', '202611-11-3', 'HH01 - Hoa hồng khai thác', 'Hoa hong khai thac', 'Chuyển khoản', '11/11/2026', 'Payroll Approval-PAYAPP-63', '22,506,404'],
      ['Tháng 11 2026', 'D267705269', 'Lê Yến Ngọc', '202611-70-3', 'REC-013 - Ký quỹ đại lý', 'Thu ky quy dai ly', 'Chuyển khoản', '11/11/2026', 'Payroll Approval-PAYAPP-63', '200,000'],
      ['Tháng 11 2026', 'D267705269', 'Lê Yến Ngọc', '202611-90-3', 'PAY-100 - Thực nhận', 'So tien thuc nhan', 'Chuyển khoản', '11/11/2026', 'Payroll Approval-PAYAPP-63', '34,157,557'],
      ['Thông tin kỹ thuật', ''],
    ]);
    XLSX.utils.book_append_sheet(wbBk07, wsBk07, 'BK07');
    const bk07Buf = XLSX.write(wbBk07, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const bk07File = createFakeBinaryFile('BK07_Test.xlsx', bk07Buf);

    const parsedBk07 = await parseBk07File(bk07File);
    expect(parsedBk07.errors).toEqual([]);
    expect(parsedBk07.records).toHaveLength(4); // Đã bỏ 2 dòng tổng hợp -1, giữ đủ 4 dòng -3
    expect(parsedBk07.records[0].dataMonth).toBe('2026-10');
    expect(parsedBk07.records[1].dataMonth).toBe('2026-11');

    // Áp dụng vào state 33 thành viên: PUM Thủy nhận HĐ cá nhân 13.000.400đ, TVV Lê Yến Ngọc đủ 2tr ký quỹ (1.8tr + 200k)
    const base33 = createSampleBanBinhState(11);
    const preview = await previewBvntReports([bc02File], [bk07File], base33);
    const synced = applyBvntReportsToState(base33, preview);
    expect(1 + synced.ums.length + synced.pums.length + synced.tvvs.length).toBe(33); // Không tạo trùng PUM Thủy thành TVV!
    const pumThuy = synced.pums.find((p) => p.agentCode === 'D269979582')!;
    expect(pumThuy.personalContracts).toHaveLength(1);
    expect(pumThuy.personalContracts[0].ip).toBe(13_000_400);

    const ngoc = synced.tvvs.find((t) => t.agentCode === 'D267705269')!;
    expect(ngoc.depositPaidPreviously).toBe(2_000_000);

    // Xóa toàn bộ BC02/BK07: reset ký quỹ về 0đ, xóa HĐ BC02, giữ nguyên 33 thành viên & 13 Memo
    const cleared = removeImportedHistoryFromState(synced);
    expect(cleared.bc02Records).toEqual([]);
    expect(cleared.bk07Records).toEqual([]);
    expect(1 + cleared.ums.length + cleared.pums.length + cleared.tvvs.length).toBe(33);
    expect(cleared.memos).toHaveLength(13);
    expect(cleared.tvvs.every((t) => t.depositPaidPreviously === 0)).toBe(true);
    expect(cleared.pums.find((p) => p.agentCode === 'D269979582')!.personalContracts).toHaveLength(0);
  });
});
