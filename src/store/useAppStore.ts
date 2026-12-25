import { create } from 'zustand';
import {
  AgentTVV,
  AppSettings,
  BvntImportPreview,
  Contract,
  ManagerBM,
  ManagerPUM,
  ManagerUM,
  MemoProgram,
  SystemEvaluation,
  SystemState,
  TabId,
} from '../types/bvnt';
import { createSampleBanBinhState } from '../data/sampleBanBinh';
import {
  applyMemoPresetForMonth,
  mergeMissingPreloadedMemos,
} from '../data/preloadedMemos';
import {
  applyBvntReportsToState,
  removeImportedHistoryFromState,
  syncStateWithImportedHistoryForPeriod,
  transitionToNextMonthForecast,
} from '../utils/bvntReportParser';
import {
  adjustTvvIpForWhatIf,
  calcDefaultPremiumSplit,
  cloneStateForForecast,
  closeDepositPeriod,
  evaluateSystem,
  migrateSystemStateContracts,
  simulatePromotePumToUm,
} from '../utils/policyEngine';
import {
  addAgentToState,
  AddAgentInput,
  deleteManagerFromState,
  deleteTvvFromState,
} from '../utils/agentAdmin';
import {
  applyTvvRosterToState,
  parseTvvRosterExcelFile,
  syncCanonicalBanBinh36ToState,
  TvvRosterRow,
  TvvRosterSyncResult,
} from '../utils/tvvRosterParser';
import { formatMonthYearVN, generateId, getPeriodKey } from '../utils/format';

export const STORAGE_KEY = 'bvnt_income_pro_v2_state';
export const STORAGE_VERSION_KEY = 'bvnt_income_pro_v2_data_version';
export const DATA_VERSION = 3;

function loadInitialState(): SystemState {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(STORAGE_KEY);
      const savedVersion = Number(localStorage.getItem(STORAGE_VERSION_KEY) || '0');
      if (raw) {
        const parsed = JSON.parse(raw) as SystemState;
        if (
          parsed &&
          parsed.settings &&
          Array.isArray(parsed.tvvs) &&
          Array.isArray(parsed.pums) &&
          Array.isArray(parsed.ums) &&
          parsed.bm &&
          Array.isArray(parsed.memos)
        ) {
          const { memos: migratedMemos } = mergeMissingPreloadedMemos(
            parsed.memos,
            parsed.settings.evalMonth ?? 11
          );
          let migrated = migrateSystemStateContracts({
            ...parsed,
            memos: migratedMemos,
          });
          // Nâng DATA_VERSION: tự động xóa sạch dữ liệu BC02/BK07 cũ bị lỗi kỳ 2026-01 / 1.00E+13,
          // reset ký quỹ đã trích về 0 nhưng giữ nguyên 33 thành viên & Memo
          if (savedVersion < DATA_VERSION) {
            migrated = removeImportedHistoryFromState(migrated);
            localStorage.setItem(STORAGE_VERSION_KEY, String(DATA_VERSION));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          }
          return syncCanonicalBanBinh36ToState(migrated);
        }
      }
      localStorage.setItem(STORAGE_VERSION_KEY, String(DATA_VERSION));
    }
  } catch {
    // Bỏ qua lỗi đọc localStorage và nạp dữ liệu mặc định
  }
  return createSampleBanBinhState(11);
}

function persistState(state: SystemState): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      localStorage.setItem(STORAGE_VERSION_KEY, String(DATA_VERSION));
    }
  } catch {
    // Bỏ qua lỗi vượt dung lượng localStorage
  }
}

export interface AddPlannedContractInput {
  tvvId: string;
  ip: number;
  submitDate: string;
  customerName?: string;
  targetPeriod?: string; // YYYY-MM
}

interface AppStoreState {
  liveState: SystemState;
  whatIfState: SystemState | null;
  activeTab: TabId;
  sidebarExpanded: boolean;
  toast: string | null;

  // Derived helper getters (tính lại qua selector hoặc evaluateSystem)
  setActiveTab: (tab: TabId) => void;
  setSidebarExpanded: (expanded: boolean) => void;
  toggleSidebar: () => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Cập nhật cài đặt & kỳ xét
  updateSettings: (patch: Partial<AppSettings>) => void;
  setEvalPeriod: (year: number, month: number) => void;

  // CRUD TVV / PUM / UM / BM / Memo
  addAgent: (input: AddAgentInput) => { ok: boolean; error?: string };
  addTvv: (tvv: AgentTVV) => void;
  updateTvv: (id: string, patch: Partial<AgentTVV>) => void;
  deleteTvv: (id: string) => void;
  addPum: (pum: ManagerPUM) => void;
  updatePum: (id: string, patch: Partial<ManagerPUM>) => void;
  addUm: (um: ManagerUM) => void;
  updateUm: (id: string, patch: Partial<ManagerUM>) => void;
  deleteManager: (role: 'PUM' | 'UM', id: string, mode: 'promote' | 'detach') => void;
  updateBm: (patch: Partial<ManagerBM>) => void;
  updateMemos: (memos: MemoProgram[]) => void;

  // Nhập nhanh hợp đồng dự kiến (từ Dashboard / Structure Drawer)
  addPlannedContract: (input: AddPlannedContractInput) => void;

  // Nghiệp vụ kỳ & báo cáo BC02/BK07 & Danh sách TVV.xlsx
  closeDepositPeriod: (tvvId?: string) => void;
  confirmImportReport: (preview: BvntImportPreview) => void;
  importTvvRosterExcel: (file: File) => Promise<TvvRosterSyncResult>;
  applyParsedTvvRoster: (rows: TvvRosterRow[], customMessage?: string) => TvvRosterSyncResult;
  transitionNextMonth: () => void;
  clearImportedHistory: (targetPeriod?: string) => void;
  applyQuickForecast: (nextState: SystemState) => void;

  // Nạp mẫu & Sao lưu JSON
  loadSampleBanBinh: () => void;
  importJsonState: (parsed: Partial<SystemState>, fileName: string) => void;

  // Chế độ What-If
  startWhatIf: (targetMonth: number) => void;
  exitWhatIf: () => void;
  applyWhatIf: () => void;
  whatIfAdjustTvvIp: (tvvId: string, newIpVnd: number) => void;
  whatIfPromotePum: (pumId: string) => void;
}

let toastTimer: number | null = null;

function applyActiveUpdate(
  get: () => AppStoreState,
  set: (partial: Partial<AppStoreState>) => void,
  updater: (prev: SystemState) => SystemState
) {
  const { whatIfState, liveState } = get();
  if (whatIfState !== null) {
    set({ whatIfState: updater(whatIfState) });
  } else {
    const next = updater(liveState);
    persistState(next);
    set({ liveState: next });
  }
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  liveState: loadInitialState(),
  whatIfState: null,
  activeTab: 'dashboard',
  sidebarExpanded: false,
  toast: null,

  setActiveTab: (tab) => set({ activeTab: tab }),
  setSidebarExpanded: (expanded) => set({ sidebarExpanded: expanded }),
  toggleSidebar: () => set((s) => ({ sidebarExpanded: !s.sidebarExpanded })),

  showToast: (msg) => {
    if (typeof window !== 'undefined' && toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    set({ toast: msg });
    if (typeof window !== 'undefined') {
      toastTimer = window.setTimeout(() => {
        set({ toast: null });
        toastTimer = null;
      }, 3600);
    }
  },

  clearToast: () => set({ toast: null }),

  updateSettings: (patch) => {
    applyActiveUpdate(get, set, (prev) => {
      const nextSettings: AppSettings = { ...prev.settings, ...patch };
      const periodChanged =
        (patch.evalMonth !== undefined && patch.evalMonth !== prev.settings.evalMonth) ||
        (patch.evalYear !== undefined && patch.evalYear !== prev.settings.evalYear);

      if (!periodChanged) {
        return { ...prev, settings: nextSettings };
      }

      const nextMemos = applyMemoPresetForMonth(
        prev.memos,
        nextSettings.evalYear,
        nextSettings.evalMonth
      );
      let nextState: SystemState = {
        ...prev,
        settings: nextSettings,
        memos: nextMemos,
      };

      const hasImported =
        (prev.bc02Records && prev.bc02Records.length > 0) ||
        (prev.bk07Records && prev.bk07Records.length > 0);
      if (hasImported) {
        nextState = syncStateWithImportedHistoryForPeriod(
          nextState,
          nextSettings.evalYear,
          nextSettings.evalMonth
        );
      }
      return nextState;
    });
    get().showToast('Đã cập nhật & tính lại thu nhập toàn Ban');
  },

  setEvalPeriod: (year, month) => {
    get().updateSettings({ evalYear: year, evalMonth: month });
  },

  addAgent: (input) => {
    try {
      let resultError: string | undefined;
      applyActiveUpdate(get, set, (prev) => {
        const res = addAgentToState(prev, input);
        if (res.error) {
          resultError = res.error;
          return prev;
        }
        return res.state;
      });
      if (resultError) {
        get().showToast(resultError);
        return { ok: false, error: resultError };
      }
      const roleLabel =
        input.role === 'TVV'
          ? 'Tư vấn viên (TVV)'
          : input.role === 'PUM'
            ? 'Tiền Trưởng nhóm (PUM)'
            : 'Trưởng nhóm (UM)';
      get().showToast(`Đã thêm ${roleLabel} "${input.name}" (${input.agentCode.toUpperCase()})`);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi thêm đại lý mới.';
      get().showToast(msg);
      return { ok: false, error: msg };
    }
  },

  addTvv: (tvv) => {
    applyActiveUpdate(get, set, (prev) => ({ ...prev, tvvs: [tvv, ...prev.tvvs] }));
    get().showToast(`Đã thêm TVV "${tvv.name}".`);
  },

  updateTvv: (id, patch) => {
    applyActiveUpdate(get, set, (prev) => ({
      ...prev,
      tvvs: prev.tvvs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  },

  deleteTvv: (id) => {
    const active = get().whatIfState ?? get().liveState;
    const targetTvv = active.tvvs.find((t) => t.id === id);
    applyActiveUpdate(get, set, (prev) => deleteTvvFromState(prev, id));
    get().showToast(
      `Đã xóa TVV "${targetTvv?.name || id}" và tự động tính lại toàn bộ hệ thống.`
    );
  },

  addPum: (pum) => {
    applyActiveUpdate(get, set, (prev) => ({ ...prev, pums: [...prev.pums, pum] }));
    get().showToast(`Đã thêm PUM "${pum.name}".`);
  },

  updatePum: (id, patch) => {
    applyActiveUpdate(get, set, (prev) => ({
      ...prev,
      pums: prev.pums.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  },

  addUm: (um) => {
    applyActiveUpdate(get, set, (prev) => ({
      ...prev,
      ums: [...prev.ums, um],
      bm: { ...prev.bm, indirectUmIds: Array.from(new Set([...prev.bm.indirectUmIds, um.id])) },
    }));
    get().showToast(`Đã thêm UM "${um.name}".`);
  },

  updateUm: (id, patch) => {
    applyActiveUpdate(get, set, (prev) => ({
      ...prev,
      ums: prev.ums.map((u) => (u.id === id ? { ...u, ...patch } : u)),
    }));
  },

  deleteManager: (role, id, mode) => {
    const active = get().whatIfState ?? get().liveState;
    const targetName =
      role === 'PUM'
        ? active.pums.find((p) => p.id === id)?.name
        : active.ums.find((u) => u.id === id)?.name;
    applyActiveUpdate(get, set, (prev) => deleteManagerFromState(prev, role, id, mode));
    get().showToast(
      `Đã xóa ${role} "${targetName || id}" (${
        mode === 'promote'
          ? 'đã chuyển tuyến dưới lên CQL cấp trên trực tiếp'
          : 'đã chuyển tuyến dưới về trạng thái Chưa gắn quản lý'
      }).`
    );
  },

  updateBm: (patch) => {
    applyActiveUpdate(get, set, (prev) => ({ ...prev, bm: { ...prev.bm, ...patch } }));
  },

  updateMemos: (memos) => {
    applyActiveUpdate(get, set, (prev) => ({ ...prev, memos }));
  },

  addPlannedContract: ({ tvvId, ip, submitDate, customerName, targetPeriod }) => {
    const safeIp = Math.max(0, Math.round(ip || 0));
    if (safeIp <= 0) return;

    const active = get().whatIfState ?? get().liveState;
    const evalPeriod = getPeriodKey(active.settings.evalYear, active.settings.evalMonth);
    const period = targetPeriod || evalPeriod;
    const split = calcDefaultPremiumSplit(safeIp);
    const rand = Math.floor(1000 + Math.random() * 9000);
    const periodTag = period.replace('-', '');
    const cleanName = (customerName || '').trim() || `KH Dự kiến T${period.slice(5, 7)}`;

    const newContract: Contract = {
      id: generateId('plan'),
      gycNumber: `GYC-DK-${periodTag}-${rand}`,
      policyNumber: `DK-${periodTag}-${rand}`,
      customerName: cleanName,
      insuredName: cleanName,
      mainPremium: split.mainPremium,
      riderPremium: split.riderPremium,
      mainRate: split.mainRate,
      riderRate: split.riderRate,
      ip: safeIp,
      fyp: safeIp,
      afyp: safeIp,
      totalPremium: safeIp,
      commissionRate: split.avgRate,
      submitDate: submitDate || `${period}-10`,
      issueDate: submitDate || `${period}-10`,
      planStatus: 'planned',
    };

    applyActiveUpdate(get, set, (prev) => ({
      ...prev,
      tvvs: prev.tvvs.map((t) => {
        if (t.id !== tvvId) return t;
        if (period === evalPeriod) {
          return { ...t, contracts: [...t.contracts, newContract] };
        }
        return {
          ...t,
          contractHistory: [...(t.contractHistory || []), newContract],
        };
      }),
    }));

    const tvv = active.tvvs.find((t) => t.id === tvvId);
    get().showToast(
      `Đã thêm HĐ dự kiến ${(safeIp / 1_000_000).toFixed(1)} trđ cho ${tvv?.name || 'TVV'}!`
    );
  },

  closeDepositPeriod: (tvvId) => {
    const active = get().whatIfState ?? get().liveState;
    const periodLabel = formatMonthYearVN(active.settings.evalYear, active.settings.evalMonth);
    applyActiveUpdate(get, set, (prev) => closeDepositPeriod(prev, tvvId));
    get().showToast(
      tvvId
        ? 'Đã chốt kỳ Ký quỹ cho TVV — tự động cập nhật số đã trích lũy kế!'
        : `Đã chốt kỳ Ký quỹ toàn Ban cho ${periodLabel}!`
    );
  },

  confirmImportReport: (preview) => {
    const next = applyBvntReportsToState(get().liveState, preview);
    persistState(next);
    set({ whatIfState: null, liveState: next });
    get().showToast(
      `Đã đồng bộ ${preview.effectiveContractsCount} HĐ hiệu lực BC02, ${preview.bk07Records.length} dòng BK07${
        preview.newTvvsDetected.length > 0
          ? `, tự tạo ${preview.newTvvsDetected.length} TVV mới`
          : ''
      }`
    );
  },

  transitionNextMonth: () => {
    applyActiveUpdate(get, set, (prev) => {
      const transitioned = transitionToNextMonthForecast(prev);
      const nextMemos = applyMemoPresetForMonth(
        transitioned.memos,
        transitioned.settings.evalYear,
        transitioned.settings.evalMonth
      );
      return { ...transitioned, memos: nextMemos };
    });
    const nextActive = get().whatIfState ?? get().liveState;
    const nextLabel = formatMonthYearVN(nextActive.settings.evalYear, nextActive.settings.evalMonth);
    get().showToast(`Đã chuyển sang kỳ Dự báo ${nextLabel}!`);
  },

  clearImportedHistory: (targetPeriod) => {
    applyActiveUpdate(get, set, (prev) => removeImportedHistoryFromState(prev, targetPeriod));
    get().showToast(
      targetPeriod
        ? `Đã xóa lịch sử BC02 & BK07 của kỳ ${targetPeriod}.`
        : 'Đã xóa sạch toàn bộ dữ liệu BC02 / BK07 và đặt lại ký quỹ về 0 đ (giữ nguyên 36 nhân sự & Memo).'
    );
  },

  applyQuickForecast: (nextState) => {
    persistState(nextState);
    set({ whatIfState: null, liveState: nextState });
    get().showToast(
      `Đã áp dụng Kế hoạch Dự báo Tháng ${String(nextState.settings.evalMonth).padStart(
        2,
        '0'
      )}/${nextState.settings.evalYear}!`
    );
  },

  loadSampleBanBinh: () => {
    const sample = createSampleBanBinhState(11);
    persistState(sample);
    set({ whatIfState: null, liveState: sample });
    get().showToast(
      'Đã nạp dữ liệu mẫu Ban Nguyễn Văn Bình (36 thành viên) — cập nhật 21/12/2026 & trọn bộ Memo!'
    );
  },

  importTvvRosterExcel: async (file) => {
    const rows = await parseTvvRosterExcelFile(file);
    return get().applyParsedTvvRoster(rows);
  },

  applyParsedTvvRoster: (rows, customMessage) => {
    const current = get().whatIfState ?? get().liveState;
    const result = applyTvvRosterToState(current, rows);
    if (get().whatIfState !== null) {
      set({ whatIfState: result.state });
    } else {
      persistState(result.state);
      set({ liveState: result.state });
    }
    get().showToast(customMessage || result.message);
    return result;
  },

  importJsonState: (parsed, fileName) => {
    const fallback = createSampleBanBinhState(11);
    const mergedSettings: AppSettings = { ...fallback.settings, ...parsed.settings };
    const { memos: migratedMemos } = mergeMissingPreloadedMemos(
      parsed.memos || [],
      mergedSettings.evalMonth
    );
    const merged: SystemState = migrateSystemStateContracts({
      settings: mergedSettings,
      tvvs: parsed.tvvs || [],
      pums: parsed.pums || [],
      ums: parsed.ums || [],
      bm: { ...fallback.bm, ...parsed.bm },
      memos: migratedMemos,
      bc02Records: Array.isArray(parsed.bc02Records) ? parsed.bc02Records : [],
      bk07Records: Array.isArray(parsed.bk07Records) ? parsed.bk07Records : [],
    });
    persistState(merged);
    set({ whatIfState: null, liveState: merged });
    get().showToast(`Đã khôi phục dữ liệu từ tệp "${fileName}".`);
  },

  startWhatIf: (targetMonth) => {
    const { liveState } = get();
    const cloned = cloneStateForForecast(liveState, liveState.settings.evalYear, targetMonth);
    const nextMemos = applyMemoPresetForMonth(
      cloned.memos,
      cloned.settings.evalYear,
      cloned.settings.evalMonth
    );
    set({ whatIfState: { ...cloned, memos: nextMemos } });
    get().showToast(
      `Đã mở Kịch bản What-If cho Tháng ${String(targetMonth).padStart(2, '0')}/${
        liveState.settings.evalYear
      }.`
    );
  },

  exitWhatIf: () => {
    set({ whatIfState: null });
    get().showToast('Đã thoát chế độ What-If và khôi phục dữ liệu gốc.');
  },

  applyWhatIf: () => {
    const { whatIfState } = get();
    if (!whatIfState) return;
    persistState(whatIfState);
    set({ liveState: whatIfState, whatIfState: null });
    get().showToast('Đã áp dụng kịch bản What-If vào dữ liệu chính!');
  },

  whatIfAdjustTvvIp: (tvvId, newIpVnd) => {
    set((s) => ({
      whatIfState: s.whatIfState ? adjustTvvIpForWhatIf(s.whatIfState, tvvId, newIpVnd) : null,
    }));
  },

  whatIfPromotePum: (pumId) => {
    set((s) => ({
      whatIfState: s.whatIfState ? simulatePromotePumToUm(s.whatIfState, pumId) : null,
    }));
    get().showToast('Đã giả lập thăng tiến PUM lên UM!');
  },
}));

/** Helper tính evaluation từ state hiện hành */
export function useActiveEvaluation(): {
  activeState: SystemState;
  evaluation: SystemEvaluation;
  baselineEvaluation?: SystemEvaluation;
  isWhatIfMode: boolean;
} {
  const liveState = useAppStore((s) => s.liveState);
  const whatIfState = useAppStore((s) => s.whatIfState);
  const isWhatIfMode = whatIfState !== null;
  const activeState = whatIfState ?? liveState;
  const evaluation = evaluateSystem(activeState);
  const baselineEvaluation = isWhatIfMode ? evaluateSystem(liveState) : undefined;
  return { activeState, evaluation, baselineEvaluation, isWhatIfMode };
}
