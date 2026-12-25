import { describe, expect, it } from 'vitest';
import {
  normalizeTextForSpeech,
  vndNumberToVietnameseSpeech,
} from '../utils/voiceTextNormalizer';

describe('voiceTextNormalizer', () => {
  it('chuyển đổi chính xác các số tiền VNĐ sang tiếng Việt tự nhiên', () => {
    expect(vndNumberToVietnameseSpeech(45_250_000)).toBe('45 triệu 250 nghìn đồng');
    expect(vndNumberToVietnameseSpeech(12_000_000)).toBe('12 triệu đồng');
    expect(vndNumberToVietnameseSpeech(1_250_500_000)).toBe('1 tỷ 250 triệu 500 nghìn đồng');
    expect(vndNumberToVietnameseSpeech(850_000)).toBe('850 nghìn đồng');
    expect(vndNumberToVietnameseSpeech(45_250_500)).toBe('45 triệu 250 nghìn 500 đồng');
    expect(vndNumberToVietnameseSpeech(-2_000_000)).toBe('âm 2 triệu đồng');
    expect(vndNumberToVietnameseSpeech(0)).toBe('0 đồng');
  });

  it('loại bỏ Markdown và emoji nhưng giữ nguyên nội dung chính', () => {
    const raw = `### 📊 **Báo cáo tháng 11**\n• Thực lĩnh 🎉: **45.250.000 đ** (tăng 10%)`;
    const normalized = normalizeTextForSpeech(raw);
    expect(normalized).not.toContain('#');
    expect(normalized).not.toContain('**');
    expect(normalized).not.toContain('📊');
    expect(normalized).not.toContain('🎉');
    expect(normalized).toContain('45 triệu 250 nghìn đồng');
    expect(normalized).toContain('10 phần trăm');
  });

  it('chuyển đổi chính xác các từ viết tắt chuyên ngành BVNT và số tiền triệu viết tắt', () => {
    const raw =
      'TVV đạt AFYP 15,5 trđ với 2 HĐ và đạt HĐC. PUM, UM, BM đều hưởng theo CV 3177, trừ thuế TNCN 10%.';
    const normalized = normalizeTextForSpeech(raw);

    expect(normalized).toContain('tư vấn viên đạt doanh số quy năm 15 triệu 500 nghìn đồng');
    expect(normalized).toContain('2 hợp đồng');
    expect(normalized).toContain('hoạt động chuẩn');
    expect(normalized).toContain('trưởng nhóm tiềm năng');
    expect(normalized).toContain('trưởng nhóm');
    expect(normalized).toContain('trưởng ban');
    expect(normalized).toContain('công văn 3177');
    expect(normalized).toContain('thu nhập cá nhân 10 phần trăm');
  });
});
