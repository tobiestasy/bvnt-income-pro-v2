import React, { useMemo } from 'react';
import { CalendarDays, Flag, Sparkles } from 'lucide-react';
import { MemoProgram } from '../../types/bvnt';
import { cn } from '../../lib/cn';

interface MiniMonthCalendarProps {
  year: number;
  month: number;
  memos: MemoProgram[];
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/**
 * Lịch tháng thu gọn trên cột phải Dashboard:
 * - Đánh dấu hạn phát hành HĐ (ngày 05 hàng tháng)
 * - Đánh dấu hạn nộp hồ sơ thăng tiến (ngày 15 hàng tháng)
 * - Đánh dấu ngày chốt Memo giai đoạn trong tháng đang xét
 */
export const MiniMonthCalendar: React.FC<MiniMonthCalendarProps> = ({
  year,
  month,
  memos,
}) => {
  const today = new Date();
  const isCurrentRealMonth =
    today.getFullYear() === year && today.getMonth() + 1 === month;
  const todayDay = isCurrentRealMonth ? today.getDate() : -1;

  const { cells, memoEndDays } = useMemo(() => {
    const daysInMonth = new Date(year, month, 0).getDate();
    // Chuyển getDay() (0=CN..6=T7) sang (0=T2..6=CN)
    const firstJsDay = new Date(year, month - 1, 1).getDay();
    const startOffset = (firstJsDay + 6) % 7;

    const grid: Array<number | null> = [];
    for (let i = 0; i < startOffset; i++) grid.push(null);
    for (let d = 1; d <= daysInMonth; d++) grid.push(d);
    while (grid.length % 7 !== 0) grid.push(null);

    const mm = String(month).padStart(2, '0');
    const prefix = `${year}-${mm}-`;
    const memoDays = new Set<number>();
    for (const m of memos) {
      if (!m.enabled) continue;
      if (m.endDate && m.endDate.startsWith(prefix)) {
        const d = Number(m.endDate.slice(8, 10));
        if (d >= 1 && d <= daysInMonth) memoDays.add(d);
      }
      if (m.maxIssueDate && m.maxIssueDate.startsWith(prefix)) {
        const d = Number(m.maxIssueDate.slice(8, 10));
        if (d >= 1 && d <= daysInMonth) memoDays.add(d);
      }
    }
    return { cells: grid, memoEndDays: memoDays };
  }, [year, month, memos]);

  return (
    <div className="bento-card p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0B1B3B] text-[#E5B44B]">
            <CalendarDays className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1B3B]">
              Lịch Mốc Tháng {String(month).padStart(2, '0')}/{year}
            </h3>
            <p className="text-[11px] text-slate-500">Hạn phát hành, thăng tiến &amp; Memo</p>
          </div>
        </div>
      </div>

      {/* Header thứ */}
      <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
        {WEEKDAYS.map((w) => (
          <div key={w} className="text-[10px] font-bold uppercase text-slate-400 py-0.5">
            {w}
          </div>
        ))}
      </div>

      {/* Lưới ngày */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {cells.map((day, idx) => {
          if (day === null) {
            return <div key={`empty-${idx}`} className="h-7" />;
          }
          const isIssueDeadline = day === 5;
          const isPromoDeadline = day === 15;
          const isMemoDeadline = memoEndDays.has(day);
          const isToday = day === todayDay;

          return (
            <div
              key={day}
              title={
                isIssueDeadline
                  ? 'Ngày 05: Hạn phát hành HĐ tính thưởng'
                  : isPromoDeadline
                    ? 'Ngày 15: Hạn nộp hồ sơ thăng tiến (CV 3686)'
                    : isMemoDeadline
                      ? `Ngày ${day}: Mốc chốt Memo giai đoạn`
                      : undefined
              }
              className={cn(
                'relative flex h-7 items-center justify-center rounded-lg text-xs font-semibold tabular-nums transition-colors',
                isToday && 'ring-2 ring-[#2563EB] ring-offset-1',
                isIssueDeadline
                  ? 'bg-emerald-100 text-emerald-800 font-extrabold'
                  : isPromoDeadline
                    ? 'bg-amber-100 text-amber-900 font-extrabold'
                    : isMemoDeadline
                      ? 'bg-blue-100 text-[#0B1B3B] font-extrabold'
                      : 'text-slate-700 hover:bg-slate-100'
              )}
            >
              {day}
              {(isIssueDeadline || isPromoDeadline || isMemoDeadline) && (
                <span
                  className={cn(
                    'absolute bottom-0.5 h-1 w-1 rounded-full',
                    isIssueDeadline
                      ? 'bg-emerald-600'
                      : isPromoDeadline
                        ? 'bg-amber-600'
                        : 'bg-[#2563EB]'
                  )}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Chú thích 3 mốc */}
      <div className="mt-3 pt-2.5 border-t border-slate-100 grid grid-cols-1 gap-1.5 text-[11px]">
        <div className="flex items-center justify-between text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            <span>Hạn phát hành HĐ tháng</span>
          </span>
          <span className="font-bold text-emerald-700 tabular-nums">Ngày 05</span>
        </div>
        <div className="flex items-center justify-between text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Flag className="h-3 w-3 text-amber-600" />
            <span>Hạn nộp hồ sơ thăng tiến</span>
          </span>
          <span className="font-bold text-amber-800 tabular-nums">Ngày 15</span>
        </div>
        <div className="flex items-center justify-between text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-[#2563EB]" />
            <span>Mốc chốt Memo giai đoạn</span>
          </span>
          <span className="font-bold text-[#2563EB] tabular-nums">
            {memoEndDays.size > 0
              ? Array.from(memoEndDays)
                  .sort((a, b) => a - b)
                  .map((d) => String(d).padStart(2, '0'))
                  .join(', ')
              : 'Cuối tháng'}
          </span>
        </div>
      </div>
    </div>
  );
};
