import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Briefcase,
  Building2,
  ChevronLeft,
  ChevronRight,
  DatabaseBackup,
  FileSpreadsheet,
  FileUp,
  LayoutDashboard,
  Network,
  Settings,
  Shield,
  Sparkles,
  TableProperties,
  UserCheck,
  Users,
} from 'lucide-react';
import { TabId } from '../../types/bvnt';
import { cn } from '../../lib/cn';

interface SidebarProps {
  activeTab: TabId;
  expanded: boolean;
  onSelectTab: (tab: TabId) => void;
  onToggleExpand: () => void;
  onOpenImportReport: () => void;
  onExportExcelOrZalo: () => void;
  onLoadSample: () => void;
  onOpenSettings: () => void;
  activeMemoCount: number;
  alertCount: number;
}

interface NavItem {
  id: TabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  expanded,
  onSelectTab,
  onToggleExpand,
  onOpenImportReport,
  onExportExcelOrZalo,
  onLoadSample,
  onOpenSettings,
  activeMemoCount,
  alertCount,
}) => {
  const prefersReduced = useReducedMotion();

  const navItems: NavItem[] = [
    {
      id: 'dashboard',
      label: 'Tổng quan & Dự báo',
      shortLabel: 'Tổng quan',
      icon: LayoutDashboard,
      badge: alertCount > 0 ? alertCount : undefined,
    },
    { id: 'tvv', label: 'Tư vấn viên (TVV)', shortLabel: 'TVV', icon: Users },
    { id: 'pum', label: 'Tiền Trưởng nhóm (PUM)', shortLabel: 'PUM', icon: UserCheck },
    { id: 'um', label: 'Trưởng nhóm (UM)', shortLabel: 'UM', icon: Briefcase },
    { id: 'bm', label: 'Trưởng ban (BM)', shortLabel: 'BM', icon: Building2 },
    {
      id: 'memo',
      label: 'Memo theo giai đoạn',
      shortLabel: 'Memo',
      icon: Sparkles,
      badge: activeMemoCount > 0 ? activeMemoCount : undefined,
    },
    { id: 'structure', label: 'Cấu trúc Ban (Sơ đồ cây)', shortLabel: 'Cấu trúc', icon: Network },
    {
      id: 'reconciliation',
      label: 'Dữ liệu chi tiết & Đối soát',
      shortLabel: 'Đối soát',
      icon: TableProperties,
    },
  ];

  return (
    <aside
      className={cn(
        'no-print relative z-30 flex h-[calc(100vh-24px)] shrink-0 flex-col justify-between rounded-[24px] bg-[#0B1B3B] text-white shadow-elevated transition-all duration-200 select-none',
        expanded ? 'w-[248px] px-3.5 py-4' : 'w-[76px] px-2.5 py-4'
      )}
    >
      {/* Logo & Nút mở rộng */}
      <div>
        <div
          className={cn(
            'flex items-center pb-4 mb-3 border-b border-white/10',
            expanded ? 'justify-between px-1' : 'flex-col gap-2.5'
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E5B44B] to-[#C9942A] text-[#0B1B3B] shadow-md">
              <Shield className="h-5 w-5 stroke-[2.2]" />
            </div>
            {expanded && (
              <div className="min-w-0">
                <div className="text-sm font-extrabold tracking-tight text-white truncate">
                  BVNT Income Pro
                </div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-[#E5B44B]">
                  Phiên bản V2 • 2026
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? 'Thu gọn thanh bên' : 'Mở rộng thanh bên'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white transition"
          >
            {expanded ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </div>

        {/* 8 Tab chính */}
        <nav className="space-y-1.5" aria-label="Điều hướng chính">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={!expanded ? item.label : undefined}
                className={cn(
                  'group relative flex w-full items-center rounded-2xl transition-colors duration-150',
                  expanded ? 'gap-3 px-3 py-2.5 text-left' : 'justify-center py-2.5',
                  isActive
                    ? 'text-[#0B1B3B]'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.07]'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 420, damping: 32 }
                    }
                    className="absolute inset-0 rounded-2xl bg-gradient-to-r from-[#E5B44B] to-[#F3CA6E] shadow-[0_0_20px_rgba(229,180,75,0.45)]"
                  />
                )}
                <span className="relative z-10 flex items-center justify-center shrink-0">
                  <Icon className="h-[19px] w-[19px] stroke-[1.9]" />
                </span>
                {expanded && (
                  <span className="relative z-10 flex-1 truncate text-[13px] font-bold">
                    {item.label}
                  </span>
                )}
                {item.badge !== undefined && (
                  <span
                    className={cn(
                      'relative z-10 flex items-center justify-center rounded-full text-[10px] font-extrabold tabular-nums',
                      expanded
                        ? 'px-2 py-0.5'
                        : 'absolute -top-0.5 right-1.5 h-4 min-w-[16px] px-1',
                      isActive
                        ? 'bg-[#0B1B3B] text-[#E5B44B]'
                        : 'bg-[#2563EB] text-white'
                    )}
                  >
                    {item.badge}
                  </span>
                )}

                {/* Tooltip khi thu gọn */}
                {!expanded && (
                  <span className="pointer-events-none absolute left-[calc(100%+12px)] z-50 whitespace-nowrap rounded-xl bg-[#0B1B3B] px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-elevated ring-1 ring-white/15 transition-opacity group-hover:opacity-100">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Cụm công cụ dưới cùng Sidebar */}
      <div className="pt-3 mt-3 border-t border-white/10 space-y-1.5">
        <SidebarActionBtn
          expanded={expanded}
          icon={FileUp}
          label="Nhập BC02 / BK07"
          accent="sky"
          onClick={onOpenImportReport}
        />
        <SidebarActionBtn
          expanded={expanded}
          icon={FileSpreadsheet}
          label="Xuất Excel / Phiếu Zalo"
          accent="emerald"
          onClick={onExportExcelOrZalo}
        />
        <SidebarActionBtn
          expanded={expanded}
          icon={DatabaseBackup}
          label="Nạp mẫu Ban Nguyễn Văn Bình"
          accent="gold"
          onClick={onLoadSample}
        />
        <SidebarActionBtn
          expanded={expanded}
          icon={Settings}
          label="Cài đặt hệ thống"
          accent="slate"
          onClick={onOpenSettings}
        />
      </div>
    </aside>
  );
};

interface SidebarActionBtnProps {
  expanded: boolean;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  accent: 'sky' | 'emerald' | 'gold' | 'slate';
  onClick: () => void;
}

const ACCENT_CLASSES: Record<SidebarActionBtnProps['accent'], string> = {
  sky: 'text-sky-300 hover:bg-sky-500/15 hover:text-sky-200',
  emerald: 'text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-200',
  gold: 'text-[#E5B44B] hover:bg-[#E5B44B]/15 hover:text-[#F5CC70]',
  slate: 'text-slate-300 hover:bg-white/10 hover:text-white',
};

const SidebarActionBtn: React.FC<SidebarActionBtnProps> = ({
  expanded,
  icon: Icon,
  label,
  accent,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={!expanded ? label : undefined}
    className={cn(
      'group relative flex w-full items-center rounded-2xl transition-colors',
      expanded ? 'gap-3 px-3 py-2 text-left' : 'justify-center py-2',
      ACCENT_CLASSES[accent]
    )}
  >
    <Icon className="h-[18px] w-[18px] shrink-0 stroke-[1.8]" />
    {expanded && <span className="truncate text-xs font-semibold">{label}</span>}
    {!expanded && (
      <span className="pointer-events-none absolute left-[calc(100%+12px)] z-50 whitespace-nowrap rounded-xl bg-[#0B1B3B] px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-elevated ring-1 ring-white/15 transition-opacity group-hover:opacity-100">
        {label}
      </span>
    )}
  </button>
);
