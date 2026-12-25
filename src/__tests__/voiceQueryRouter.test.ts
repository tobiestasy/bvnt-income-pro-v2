import { describe, expect, it, vi } from 'vitest';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import { computeBanIncomeBreakdown } from '../utils/memberIncomeBreakdown';
import {
  extractPeriodFromQuery,
  extractWhatIfNumbers,
  routeVoiceQuery,
  routeVoiceQueryLocal,
} from '../utils/voiceQueryRouter';

describe('voiceQueryRouter', () => {
  it('nhận diện đúng tháng và con số giả lập trong câu hỏi tiếng Việt', () => {
    const state = createSampleBanBinhState(11);
    expect(extractPeriodFromQuery('Tháng 10 thu nhập thế nào?', state)).toBe('2026-10');
    expect(extractPeriodFromQuery('Tổng quan tháng 11/2026', state)).toBe('2026-11');
    expect(extractPeriodFromQuery('Tháng này thế nào?', state)).toBe('2026-11');

    const w1 = extractWhatIfNumbers('Nếu tháng này làm 50 triệu doanh số và 3 hợp đồng');
    expect(w1.afyp).toBe(50_000_000);
    expect(w1.contracts).toBe(3);
    expect(w1.isAdditive).toBe(false);

    const w2 = extractWhatIfNumbers('Nếu làm thêm 25,5 triệu và 2 HĐ');
    expect(w2.afyp).toBe(25_500_000);
    expect(w2.contracts).toBe(2);
    expect(w2.isAdditive).toBe(true);
  });

  it('nhóm (1): trả lời chính xác thu nhập theo Tên, Mã TVV và theo Tháng', () => {
    const state = createSampleBanBinhState(11);
    const expectedNov = computeBanIncomeBreakdown(state, { period: '2026-11', mode: 'actual' });
    const duc = expectedNov.members.find((m) => m.agentCode === 'D267659201')!;

    const resByName = routeVoiceQueryLocal('Tháng 11 Lê Minh Đức thực lĩnh bao nhiêu?', state);
    expect(resByName).not.toBeNull();
    expect(resByName!.intent).toBe('member_income');
    expect(resByName!.period).toBe('2026-11');
    expect(resByName!.cards.some((c) => c.label.includes('Thực lĩnh'))).toBe(true);
    expect(resByName!.displayText).toContain(duc.name);

    const resByCode = routeVoiceQueryLocal('Thu nhập mã D263732219 tháng 11', state);
    expect(resByCode).not.toBeNull();
    expect(resByCode!.intent).toBe('member_income');
    expect(resByCode!.displayText).toContain('Nguyễn Văn Bình');
  });

  it('nhóm (2) & (5): tổng quan toàn Ban và Top doanh số / thu nhập cao nhất', () => {
    const state = createSampleBanBinhState(11);

    const overview = routeVoiceQueryLocal('Tổng thu nhập toàn Ban tháng 11 là bao nhiêu?', state);
    expect(overview).not.toBeNull();
    expect(overview!.intent).toBe('ban_overview');
    expect(overview!.cards).toHaveLength(4);
    expect(overview!.spokenText).not.toContain('**');

    const topSales = routeVoiceQueryLocal('Ai có doanh số cao nhất tháng 11?', state);
    expect(topSales).not.toBeNull();
    expect(topSales!.intent).toBe('top_ranking');
    expect(topSales!.cards.length).toBeGreaterThan(0);
  });

  it('nhóm (3): hỏi tiến độ mốc thưởng & khoảng cách còn thiếu', () => {
    const state = createSampleBanBinhState(11);

    const banMilestones = routeVoiceQueryLocal(
      'Các mốc thưởng nào toàn Ban đang gần đạt nhất?',
      state
    );
    expect(banMilestones).not.toBeNull();
    expect(banMilestones!.intent).toBe('milestones');

    const memberMilestone = routeVoiceQueryLocal(
      'Lê Minh Đức còn thiếu bao nhiêu để lên mốc thưởng?',
      state
    );
    expect(memberMilestone).not.toBeNull();
    expect(memberMilestone!.intent).toBe('milestones');
  });

  it('nhóm (4): giả lập What-If độc lập và giả lập cộng thêm cho thành viên không làm đổi state gốc', () => {
    const state = createSampleBanBinhState(11);
    const snapshot = JSON.stringify(state);

    const standalone = routeVoiceQueryLocal(
      'Nếu tháng này làm 50 triệu doanh số và 3 hợp đồng thì thực lĩnh bao nhiêu?',
      state
    );
    expect(standalone).not.toBeNull();
    expect(standalone!.intent).toBe('what_if');
    expect(standalone!.cards).toHaveLength(4);
    expect(standalone!.spokenText).toContain('triệu');

    const forMember = routeVoiceQueryLocal(
      'Nếu Lê Minh Đức làm thêm 30 triệu và 2 hợp đồng thì thực lĩnh bao nhiêu?',
      state
    );
    expect(forMember).not.toBeNull();
    expect(forMember!.intent).toBe('what_if');
    expect(forMember!.displayText).toContain('Lê Minh Đức');

    // Không mutate state gốc
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('nhóm (6): fallback Gemini API khi có Key và trả help_fallback khi chưa có Key', async () => {
    const stateNoKey = createSampleBanBinhState(11);
    stateNoKey.settings.geminiApiKey = '';

    const helpRes = await routeVoiceQuery('Hôm nay thời tiết thế nào?', stateNoKey);
    expect(helpRes.intent).toBe('help_fallback');
    expect(helpRes.usedGemini).toBeFalsy();

    const stateWithKey = createSampleBanBinhState(11);
    stateWithKey.settings.geminiApiKey = 'test-fake-key';
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: 'Trong tháng 11, Ban có 33 thành viên đang hoạt động ổn định.' }],
            },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const aiRes = await routeVoiceQuery(
      'Nhận xét ngắn gọn về cơ cấu nhân sự tháng 11 giúp tôi',
      stateWithKey,
      { fetchImpl: mockFetch }
    );
    expect(aiRes.intent).toBe('gemini_fallback');
    expect(aiRes.usedGemini).toBe(true);
    expect(aiRes.displayText).toContain('33 thành viên');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
