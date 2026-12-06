import React, { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  widthClass?: string;
  children: React.ReactNode;
}

/**
 * Ngăn trượt phải (Slide-over Drawer) mượt mà với Framer Motion,
 * tự động hỗ trợ phím Escape và `prefers-reduced-motion`.
 */
export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-xl',
  children,
}) => {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0B1B3B]/45 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={prefersReduced ? { opacity: 0 } : { x: '100%' }}
            animate={prefersReduced ? { opacity: 1 } : { x: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { x: '100%' }}
            transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
            className={`relative z-10 flex h-full w-full ${widthClass} flex-col bg-[#EEF4FB] shadow-elevated`}
          >
            <div className="flex items-start justify-between gap-3 bg-[#0B1B3B] px-6 py-4 text-white">
              <div className="min-w-0">
                <div className="text-base font-extrabold tracking-tight text-white truncate">
                  {title}
                </div>
                {subtitle && (
                  <div className="mt-0.5 text-xs text-slate-300 truncate">{subtitle}</div>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng ngăn trượt"
                className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
