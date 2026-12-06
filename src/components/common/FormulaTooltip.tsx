import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { FormulaNote } from '../../types/bvnt';

interface FormulaTooltipProps {
  note?: FormulaNote;
  className?: string;
}

interface PopoverCoords {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
}

/**
 * Nút "(i)" hiển thị công thức chi tiết và số công văn áp dụng khi di chuột hoặc bấm.
 * Dùng React Portal (position: fixed) + căn biên khung hình nên KHÔNG BAO GIỜ bị cắt bởi
 * overflow-hidden của bảng hay tràn mép màn hình điện thoại.
 */
export const FormulaTooltip: React.FC<FormulaTooltipProps> = ({ note, className = '' }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const tooltipW = Math.min(320, vw - 24);
    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' = spaceAbove >= 190 ? 'top' : 'bottom';

    const idealLeft = rect.left + rect.width / 2 - tooltipW / 2;
    const clampedLeft = Math.max(12, Math.min(vw - tooltipW - 12, idealLeft));
    const top = placement === 'top' ? rect.top - 8 : rect.bottom + 8;

    setCoords({ top, left: clampedLeft, placement });
  }, []);

  const handleOpen = () => {
    clearCloseTimer();
    updatePosition();
    setOpen(true);
  };

  const handleScheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 120);
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearCloseTimer();
        setOpen(false);
      }
    };
    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, updatePosition, clearCloseTimer]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  if (!note) return null;

  return (
    <span
      className={`relative inline-flex items-center ${className}`}
      onMouseEnter={handleOpen}
      onMouseLeave={handleScheduleClose}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            handleOpen();
          }
        }}
        aria-label={`Giải thích công thức ${note.title}`}
        className="inline-flex items-center justify-center rounded-full p-0.5 text-[#0072CE] hover:bg-[#E6F2FC] focus:outline-none focus:ring-2 focus:ring-[#0072CE]/30 transition"
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={handleScheduleClose}
            style={{
              position: 'fixed',
              left: coords.left,
              top: coords.top,
              transform: coords.placement === 'top' ? 'translateY(-100%)' : 'none',
              width: 'min(320px, calc(100vw - 24px))',
            }}
            className="z-[9999] rounded-xl border border-[#D4AF37]/40 bg-[#002850] p-3 text-left text-xs text-white shadow-elevated pointer-events-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-white/15 pb-1.5 mb-1.5">
              <span className="font-bold text-[#FDE68A] leading-snug">{note.title}</span>
              <span className="shrink-0 rounded bg-[#D4AF37]/20 border border-[#D4AF37]/40 px-1.5 py-0.5 text-[10px] font-semibold text-[#FDE68A]">
                {note.cvRef}
              </span>
            </div>
            <div className="mb-1.5 text-[11px] text-sky-200 leading-relaxed">
              <span className="font-semibold text-white">Công thức: </span>
              {note.formula}
            </div>
            <div className="rounded-lg bg-white/10 px-2 py-1.5 text-[11px] text-slate-100 leading-relaxed">
              <span className="font-semibold text-emerald-300">Thực tính: </span>
              {note.detail}
            </div>
          </div>,
          document.body
        )}
    </span>
  );
};
