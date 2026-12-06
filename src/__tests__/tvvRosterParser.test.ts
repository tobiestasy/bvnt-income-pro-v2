import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import { evaluateSystem } from '../utils/policyEngine';
import {
  applyTvvRosterToState,
  parseTvvRosterArrayBuffer,
} from '../utils/tvvRosterParser';

describe('Danh sách 33 thành viên Ban Nguyễn Văn Bình & Import Danh sách TVV (.xlsx)', () => {
  it('Mẫu Ban Nguyễn Văn Bình có đủ 33 thành viên (1 BM, 2 UM, 3 PUM, 27 TVV), PUM Thủy có 2 TVV, và TVV trực tiếp Ngọc Bích dưới UM Đức hưởng 100% FYC', () => {
    const state = createSampleBanBinhState(11);
    const totalMembers = 1 + state.ums.length + state.pums.length + state.tvvs.length;
    expect(totalMembers).toBe(33);
    expect(state.ums).toHaveLength(2);
    expect(state.pums).toHaveLength(3);
    expect(state.tvvs).toHaveLength(27);

    // PUM Phạm Thị Thu Thủy (D269979582) dưới UM Lê Thu Trà quản lý 2 TVV
    const pumThuy = state.pums.find((p) => p.agentCode === 'D269979582')!;
    expect(pumThuy).toBeDefined();
    expect(pumThuy.startDate).toBe('2026-11-25');
    const umTra = state.ums.find((u) => u.agentCode === 'D263732298')!;
    expect(umTra.pumIds).toContain(pumThuy.id);
    const hoa = state.tvvs.find((t) => t.agentCode === 'D269981399')!;
    const trung = state.tvvs.find((t) => t.agentCode === 'D269981438')!;
    expect(pumThuy.tvvIds).toContain(hoa.id);
    expect(pumThuy.tvvIds).toContain(trung.id);

    // TVV trực tiếp Nguyễn Thị Ngọc Bích (D269950916) dưới UM Nguyễn Trung Đức -> 100% FYC
    const umDuc = state.ums.find((u) => u.agentCode === 'D263732263')!;
    const bich = state.tvvs.find((t) => t.agentCode === 'D269950916')!;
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

  it('Import file Excel Danh sách TVV (.xlsx) có tiêu đề cột F trống: cập nhật ngày/NTD giữ nguyên HĐ cũ và thêm mới TVV vào đúng nhánh', () => {
    const baseState = createSampleBanBinhState(11);
    const lanBefore = baseState.tvvs.find((t) => t.agentCode === 'D269904152')!;
    const lanContractsCount = lanBefore.contracts.length;

    // Tạo file Excel 11 cột A..K với tiêu đề cột F (index 5) để TRỐNG
    const aoa = [
      [
        'Trưởng Ban',
        'Trưởng Nhóm',
        'Mã TVV',
        'Tên TVV',
        'Ngày bắt đầu làm việc',
        '', // Cột F tiêu đề trống!
        'Ngày hiệu lực chức vụ',
        'Mã TVV tuyển dụng',
        'Tên TVV tuyển dụng',
        'Chức vụ TVV tuyển dụng',
        'ADO',
      ],
      [
        'Nguyễn Văn Bình',
        'Lê Thu Trà',
        'D269904152',
        'Cao Thị Lan',
        '12/10/2026',
        'Tư vấn tài chính',
        '12/10/2026',
        'D267662850',
        'Nguyễn Thị Ngọc',
        'Tiền trưởng nhóm',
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
    expect(syncRes.message).toBe('Đã thêm mới 1 nhân sự, cập nhật 1 nhân sự');

    // Cao Thị Lan vẫn giữ nguyên toàn bộ hợp đồng cũ
    const lanAfter = syncRes.state.tvvs.find((t) => t.agentCode === 'D269904152')!;
    expect(lanAfter.contracts).toHaveLength(lanContractsCount);

    // Trần Minh Anh được thêm mới và gắn đúng vào PUM Phạm Thị Thu Thủy
    const minhAnh = syncRes.state.tvvs.find((t) => t.agentCode === 'D269999001')!;
    const pumThuy = syncRes.state.pums.find((p) => p.agentCode === 'D269979582')!;
    expect(pumThuy.tvvIds).toContain(minhAnh.id);
  });
});
