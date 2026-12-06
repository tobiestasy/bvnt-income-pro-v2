import React, { useState } from 'react';
import { Award, BellRing, ChevronDown, ChevronUp, Plus, Sparkles, TrendingUp } from 'lucide-react';
import { MilestoneReminder } from '../../types/bvnt';
import { formatMillion, formatVND } from '../../utils/format';

interface MilestoneReminderPanelProps {
  reminders: MilestoneReminder[];
  title?: string;
  subtitle?: string;
  showMemberBadge?: boolean;
  defaultLimit?: number;
  compact?: boolean;
  onQuickFillMilestone?: (reminder: MilestoneReminder) => void;
}

const PASTEL_STYLES = [
  {
    bg: 'bg-[#ECFDF5]',
    border: 'border-emerald-200/80',
    bar: 'bg-emerald-500',
    badge: 'bg-emerald-100 text-emerald-800',
    text: 'text-emerald-950',
  },
  {
    bg: 'bg-[#FFFBEB]',
    border: 'border-amber-200/80',
    bar: 'bg-[#E5B44B]',
    badge: 'bg-amber-100 text-amber-900',
    text: 'text-amber-950',
  },
  {
    bg: 'bg-[#EFF6FF]',
    border: 'border-blue-200/80',
    bar: 'bg-[#2563EB]',
    badge: 'bg-blue-100 text-blue-900',
    text: 'text-slate-900',
  },
];

export const MilestoneReminderPanel: React.FC<MilestoneReminderPanelProps> = ({
  reminders,
  title = 'Cảnh báo Cận mốc & Nhắc nhở Memo',
  subtitle = 'Tự động đối chiếu doanh số với Chính sách 2026 & Memo hiệu lực',
  showMemberBadge = false,
  defaultLimit = 5,
  compact = false,
  onQuickFillMilestone,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (reminders.length === 0) {
    return (
      <div className="bento-card p-4 bg-gradient-to-br from-[#ECFDF5] to-white border-emerald-200/70">
        <div className="flex items-center gap-2.5 text-emerald-900">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white shrink-0">
            <Award className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-sm font-extrabold">{title}</h4>
            <p className="text-xs text-emerald-700 mt-0.5">
              Xuất sắc! Đã chinh phục tối đa các mốc thưởng &amp; Memo hiện hành.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const visibleList = expanded ? reminders : reminders.slice(0, defaultLimit);
  const totalPotentialBonus = reminders.reduce((s, r) => s + (r.rewardEstimate || 0), 0);

  return (
    <div className="bento-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E5B44B] text-[#0B1B3B] shadow-xs">
            <BellRing className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h4 className="text-sm font-extrabold text-[#0B1B3B] truncate">{title}</h4>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#0B1B3B] px-2 py-0.5 text-[10px] font-bold text-[#E5B44B] tabular-nums">
                <TrendingUp className="h-3 w-3" />
                {reminders.length} mốc
              </span>
            </div>
            {subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
        </div>
      </div>

      {totalPotentialBonus > 0 && (
        <div className="flex items-center justify-between rounded-2xl bg-[#0B1B3B] px-3.5 py-2.5 text-white">
          <span className="text-[11px] font-semibold text-slate-300">
            Tổng thưởng tiềm năng mở khóa
          </span>
          <span className="text-sm font-extrabold text-[#E5B44B] tabular-nums">
            +{formatVND(totalPotentialBonus)}
          </span>
        </div>
      )}

      <div className={compact ? 'space-y-2.5' : 'grid grid-cols-1 md:grid-cols-2 gap-3'}>
        {visibleList.map((r, idx) => {
          const pct = r.target > 0 ? Math.min(100, Math.round((r.current / r.target) * 100)) : 0;
          const style = PASTEL_STYLES[idx % PASTEL_STYLES.length];
          const isHigh = r.severity === 'high';

          return (
            <div
              key={r.id}
              className={`rounded-2xl border p-3 transition-all ${style.bg} ${style.border}`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {showMemberBadge && (
                    <span className="rounded-lg bg-[#0B1B3B] px-2 py-0.5 text-[10px] font-bold text-white truncate max-w-[150px]">
                      {r.role}: {r.memberName}
                    </span>
                  )}
                  <span className={`rounded-lg px-1.5 py-0.5 text-[10px] font-bold ${style.badge}`}>
                    {r.source === 'memo' ? 'Memo' : 'Chính sách'}
                  </span>
                  {isHigh && (
                    <span className="inline-flex items-center gap-0.5 rounded-lg bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                      <Sparkles className="h-2.5 w-2.5" /> Sát mốc
                    </span>
                  )}
                </div>
                <span className="text-xs font-extrabold text-[#0B1B3B] tabular-nums shrink-0">
                  {pct}%
                </span>
              </div>

              <div className={`text-xs font-bold leading-snug mb-2 ${style.text}`}>
                {r.title}
              </div>

              {/* Thanh tiến độ */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/80 mb-2">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 truncate">{r.gapText}</div>
                  <div className="text-emerald-700 font-semibold truncate">{r.rewardText}</div>
                </div>
                {onQuickFillMilestone && r.role === 'TVV' && r.unit === 'vnd' && r.gap > 0 && (
                  <button
                    type="button"
                    onClick={() => onQuickFillMilestone(r)}
                    title={`Bù nhanh ${formatMillion(r.gap)} để đạt mốc cho ${r.memberName}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#0B1B3B] px-2.5 py-1.5 text-[11px] font-bold text-[#E5B44B] hover:bg-[#132954] transition"
                  >
                    <Plus className="h-3 w-3" />
                    Bù ngay
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {reminders.length > defaultLimit && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-xs font-bold text-[#0B1B3B] hover:bg-slate-100 transition"
        >
          {expanded ? (
            <>
              Thu gọn bớt <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              Xem thêm {reminders.length - defaultLimit} mốc khác <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      )}
    </div>
  );
};
