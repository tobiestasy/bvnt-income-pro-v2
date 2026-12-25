import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import { evaluateSystem } from '../utils/policyEngine';
import {
  applyTvvRosterToState,
  buildRosterDiffPreview,
  parseTvvRosterArrayBuffer,
  parseTvvRosterFileBuffer,
} from '../utils/tvvRosterParser';

describe('Danh sách 36 thành viên Ban Nguyễn Văn Bình & Import APM01 / Danh sách TVV (.xlsx/.csv)', () => {
  it('Mẫu Ban Nguyễn Văn Bình có đủ 36 thành viên (1 BM, 3 UM, 2 PUM, 30 TVV), đúng ngày BĐLV/HLCV và cơ cấu 3 nhóm UM + TVV trực tiếp BM', () => {
    const state = createSampleBanBinhState(11);
    const totalMembers = 1 + state.ums.length + state.pums.length + state.tvvs.length;
    expect(totalMembers).toBe(36);
    expect(state.ums).toHaveLength(3);
    expect(state.pums).toHaveLength(2);
    expect(state.tvvs).toHaveLength(30);

    // BM Nguyễn Văn Bình: BĐLV 19/07/2026, HLCV 01/08/2026
    expect(state.bm.agentCode).toBe('D263732219');
    expect(state.bm.startDate).toBe('2026-07-19');
    expect(state.bm.roleEffectiveDate).toBe('2026-08-01');

    // TVV trực tiếp BM Bình: Nguyễn Phương Anh (D269951818)
    const phuongAnh = state.tvvs.find((t) => t.agentCode === 'D269951818')!;
    expect(phuongAnh).toBeDefined();
    expect(state.bm.directTvvIds).toContain(phuongAnh.id);

    // UM Nguyễn Thị Ngọc (D267662850) thăng chức UM hiệu lực 01/12/2026, quản lý trực tiếp 18 TVV & đã gỡ khỏi um_duc.pumIds
    const umNgoc = state.ums.find((u) => u.agentCode === 'D267662850')!;
    const umDuc = state.ums.find((u) => u.agentCode === 'D263732263')!;
    expect(umNgoc).toBeDefined();
    expect(umNgoc.roleEffectiveDate).toBe('2026-12-01');
    expect(umNgoc.directTvvIds).toHaveLength(18);
    expect(umDuc.pumIds).not.toContain(umNgoc.id);

    // PUM Lê Thu Quỳnh (7 TVV, gồm Đinh Thị Thanh Ngân D261111333) & PUM Thủy (3 TVV, gồm Lê Thị Hồng Nhung D269989305)
    const pumQuynh = state.pums.find((p) => p.agentCode === 'D267680004')!;
    const pumThuy = state.pums.find((p) => p.agentCode === 'D269979582')!;
    const ngan = state.tvvs.find((t) => t.agentCode === 'D261111333')!;
    const nhung = state.tvvs.find((t) => t.agentCode === 'D269989305')!;
    expect(pumQuynh.tvvIds).toHaveLength(7);
    expect(pumQuynh.tvvIds).toContain(ngan.id);
    expect(pumThuy.tvvIds).toHaveLength(3);
    expect(pumThuy.tvvIds).toContain(nhung.id);

    // TVV trực tiếp Nguyễn Thị Ngọc Bích (D269950916) dưới UM Nguyễn Trung Đức -> 100% FYC
    const bich = state.tvvs.find((t) => t.agentCode === 'D269950916')!;
    expect(umDuc.directTvvIds).toHaveLength(1);
    expect(umDuc.directTvvIds).toContain(bich.id);
    expect(bich.recruiterId).toBe(umDuc.id);

    const stateWithBichContract = {
      ...state,
      tvvs: state.tvvs.map((t) =>
        t.id === bich.id
          ? {
              ...t,
              contracts: [
                {
                  id: 'c_bich_1',
                  ip: 20_000_000,
                  fyp: 20_000_000,
                  afyp: 20_000_000,
                  commissionRate: 25,
                  totalPremium: 20_000_000,
                  submitDate: '2026-11-20',
                  issueDate: '2026-11-21',
                  planStatus: 'issued' as const,
                },
              ],
            }
          : t
      ),
    };
    const ev = evaluateSystem(stateWithBichContract);
    const bichRow = ev.umMap[umDuc.id].memberRows.find(
      (r) => r.tvvResult.tvv.agentCode === 'D269950916'
    )!;
    expect(bichRow.fycRatio).toBe(1);
    expect(bichRow.recognizedFYC).toBe(bichRow.tvvResult.fyc);
  });

  it('Tương thích ngược file Excel 11 cột có tiêu đề cột F trống: cập nhật giữ nguyên HĐ cũ và thêm mới TVV vào đúng nhánh', () => {
    const baseState = createSampleBanBinhState(11);
    const lanBefore = baseState.tvvs.find((t) => t.agentCode === 'D269904152')!;
    const lanContractsCount = lanBefore.contracts.length;

    const aoa = [
      [
        'Trưởng Ban',
        'Trưởng Nhóm',
        'Mã TVV',
        'Tên TVV',
        'Ngày bắt đầu làm việc',
        '',
        'Ngày hiệu lực chức vụ',
        'Mã TVV tuyển dụng',
        'Tên TVV tuyển dụng',
        'Chức vụ TVV tuyển dụng',
        'ADO',
      ],
      [
        'Nguyễn Văn Bình',
        'Nguyễn Thị Ngọc',
        'D269904152',
        'Cao Thị Lan',
        '12/10/2026',
        'Tư vấn tài chính',
        '12/10/2026',
        'D267662850',
        'Nguyễn Thị Ngọc',
        'Trưởng nhóm',
        'Nguyễn Thị Thu Hiền (L2609038590)',
      ],
      [
        'Nguyễn Văn Bình',
        'Lê Thu Trà',
        'D269999001',
        'Trần Minh Anh',
        '28/11/2026',
        'Tư vấn tài chính',
        '28/11/2026',
        'D269979582',
        'Phạm Thị Thu Thủy',
        'Tiền trưởng nhóm',
        'Nguyễn Thị Thu Hiền (L2609038590)',
      ],
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsedRows = parseTvvRosterArrayBuffer(out);
    expect(parsedRows).toHaveLength(2);
    expect(parsedRows[0].role).toBe('TVV');
    expect(parsedRows[1].startDate).toBe('2026-11-28');

    const syncRes = applyTvvRosterToState(baseState, parsedRows);
    expect(syncRes.addedCount).toBe(1);
    expect(syncRes.updatedCount).toBe(1);

    const lanAfter = syncRes.state.tvvs.find((t) => t.agentCode === 'D269904152')!;
    expect(lanAfter.contracts).toHaveLength(lanContractsCount);

    const minhAnh = syncRes.state.tvvs.find((t) => t.agentCode === 'D269999001')!;
    const pumThuy = syncRes.state.pums.find((p) => p.agentCode === 'D269979582')!;
    expect(pumThuy.tvvIds).toContain(minhAnh.id);
  });

  it('Đọc chuẩn file APM01 (2 dòng tiêu đề liên tiếp, nhiều Ban): tự chọn Ban Nguyễn Văn Bình, tính Diff Preview (thăng chức PUM -> UM, thêm mới, ngừng hoạt động) & bảo toàn HĐ/BC02', () => {
    const baseState = createSampleBanBinhState(11);
    const quynhContractsBefore =
      baseState.pums.find((p) => p.agentCode === 'D267680004')?.personalContracts.length ?? 0;
    const headerRow = [
      'Ban',
      'Nhóm',
      'Mã TVV',
      'Tên TVV',
      'Ngày bắt đầu làm việc',
      'Trạng thái TVV',
      'Chức vụ TVV',
      'Ngày hiệu lực chức vụ',
      'Mã TVV tuyển dụng',
      'Tên TVV tuyển dụng',
      'Chức vụ TVV tuyển dụng',
      'ADO',
    ];

    const aoa = [
      headerRow,
      headerRow, // Dòng tiêu đề lặp thứ 2 chuẩn APM01
      [
        'Nguyễn Văn Bình',
        'Lê Thu Quỳnh',
        'D267680004',
        'Lê Thu Quỳnh',
        '16/09/2026',
        'Đang hoạt động',
        'Trưởng nhóm', // Thăng chức PUM -> UM!
        '01/12/2026',
        'D263732298',
        'Lê Thu Trà',
        'Trưởng nhóm',
        'Nguyễn Thị Thu Hiền (L2609038590)',
      ],
      [
        'Nguyễn Văn Bình',
        'Lê Thu Quỳnh',
        'D269999888',
        'Hoàng Gia Bảo',
        '20/12/2026',
        'Đang hoạt động',
        'Tư vấn tài chính',
        '20/12/2026',
        'D267680004',
        'Lê Thu Quỳnh',
        'Trưởng nhóm',
        'Nguyễn Thị Thu Hiền (L2609038590)',
      ],
      [
        'Nguyễn Văn Bình',
        'Nguyễn Thị Ngọc',
        'D267685489',
        'Doãn Trung Quyết',
        '16/09/2026',
        'Ngừng hoạt động',
        'Tư vấn tài chính',
        '16/09/2026',
        'D267662850',
        'Nguyễn Thị Ngọc',
        'Trưởng nhóm',
        'Nguyễn Thị Thu Hiền (L2609038590)',
      ],
      [
        'Trần Văn Khác',
        'Nhóm Khác',
        'D268888111',
        'Người Ban Khác',
        '01/10/2026',
        'Đang hoạt động',
        'Tư vấn tài chính',
        '01/10/2026',
        'D268888000',
        'Trần Văn Khác',
        'Trưởng ban',
        'ADO Khác',
      ],
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'APM01 Agent Detail Information');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = parseTvvRosterFileBuffer(buf, 'APM01_Dec2026.xlsx');
    expect(parsed.format).toBe('apm01');
    expect(parsed.sheetName).toBe('APM01 Agent Detail Information');
    expect(parsed.allRows).toHaveLength(4);
    expect(parsed.divisions).toEqual(['Nguyễn Văn Bình', 'Trần Văn Khác']);
    expect(parsed.defaultDivision).toBe('Nguyễn Văn Bình');

    const diff = buildRosterDiffPreview(baseState, parsed, parsed.defaultDivision);
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0].agentCode).toBe('D269999888');
    expect(diff.changed).toHaveLength(1);
    expect(diff.changed[0].oldRole).toBe('PUM');
    expect(diff.changed[0].newRole).toBe('UM');
    expect(diff.inactiveOrLeft.some((x) => x.agentCode === 'D267685489')).toBe(true);

    const applied = applyTvvRosterToState(baseState, diff.rowsToApply);
    const quynhUm = applied.state.ums.find((u) => u.agentCode === 'D267680004');
    expect(quynhUm).toBeDefined();
    expect(applied.state.pums.some((p) => p.agentCode === 'D267680004')).toBe(false);
    expect(quynhUm!.personalContracts).toHaveLength(quynhContractsBefore);
    expect(applied.state.memos).toHaveLength(baseState.memos.length);
  });

  it('Hỗ trợ đọc tệp CSV UTF-8 có dấu tiếng Việt', () => {
    const csv = [
      'Ban,Nhóm,Mã TVV,Tên TVV,Ngày bắt đầu làm việc,Trạng thái TVV,Chức vụ TVV,Ngày hiệu lực chức vụ,Mã TVV tuyển dụng,Tên TVV tuyển dụng,Chức vụ TVV tuyển dụng,ADO',
      'Nguyễn Văn Bình,Lê Thu Trà,D269999777,Phạm Minh Khôi,15/12/2026,Đang hoạt động,Tư vấn tài chính,15/12/2026,D267680004,Lê Thu Quỳnh,Tiền trưởng nhóm,Nguyễn Thị Thu Hiền (L2609038590)',
    ].join('\n');
    const buf = new TextEncoder().encode(csv).buffer;
    const parsed = parseTvvRosterFileBuffer(buf, 'APM01.csv');
    expect(parsed.format).toBe('csv');
    expect(parsed.allRows).toHaveLength(1);
    expect(parsed.allRows[0].agentName).toBe('Phạm Minh Khôi');
  });
});
