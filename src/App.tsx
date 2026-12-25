import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { PayslipData } from './utils/exportPng';
import { exportSystemToExcel } from './utils/exportExcel';
import { formatMonthYearVN, getPeriodKey } from './utils/format';
import { useActiveEvaluation, useAppStore } from './store/useAppStore';
import { Sidebar } from './components/layout/Sidebar';
import { AddAgentModal } from './components/common/AddAgentModal';
import {
  ConfirmDeleteAgentModal,
  DeleteAgentTarget,
} from './components/common/ConfirmDeleteAgentModal';
import { ImportReportModal } from './components/common/ImportReportModal';
import {
  buildBmPayslip,
  buildPumPayslip,
  buildTvvPayslip,
  buildUmPayslip,
  PayslipModal,
} from './components/common/PayslipModal';
import { SettingsModal } from './components/common/SettingsModal';
import { DashboardTab } from './components/tabs/DashboardTab';
import { TvvTab } from './components/tabs/TvvTab';
import { PumTab } from './components/tabs/PumTab';
import { UmTab } from './components/tabs/UmTab';
import { BmTab } from './components/tabs/BmTab';
import { MemoTab } from './components/tabs/MemoTab';
import { StructureTab } from './components/tabs/StructureTab';
import { ReconciliationTab } from './components/tabs/ReconciliationTab';
import { VoiceAssistantWidget } from './components/voice/VoiceAssistantWidget';
import { SystemState } from './types/bvnt';

export const App: React.FC = () => {
  const prefersReduced = useReducedMotion();
  const {
    activeTab,
    sidebarExpanded,
    toast,
    setActiveTab,
    toggleSidebar,
    showToast,
    updateSettings,
    addAgent,
    addTvv,
    updateTvv,
    deleteTvv,
    addPum,
    updatePum,
    addUm,
    updateUm,
    deleteManager,
    updateBm,
    updateMemos,
    closeDepositPeriod,
    confirmImportReport,
    loadSampleBanBinh,
    importJsonState,
  } = useAppStore();

  const { activeState, evaluation, baselineEvaluation, isWhatIfMode } = useActiveEvaluation();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [payslipData, setPayslipData] = useState<PayslipData | null>(null);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(null);
  const [addAgentModal, setAddAgentModal] = useState<{
    open: boolean;
    presetRole?: 'TVV' | 'PUM' | 'UM';
    presetRecruiterId?: string;
  }>({ open: false });
  const [deleteAgentTarget, setDeleteAgentTarget] = useState<DeleteAgentTarget | null>(null);

  const periodLabel = useMemo(
    () => formatMonthYearVN(activeState.settings.evalYear, activeState.settings.evalMonth),
    [activeState.settings.evalYear, activeState.settings.evalMonth]
  );

  const activeMemoCount = useMemo(
    () => activeState.memos.filter((m) => m.enabled).length,
    [activeState.memos]
  );

  const handleOpenAddAgent = (
    presetRole: 'TVV' | 'PUM' | 'UM' = 'TVV',
    presetRecruiterId?: string
  ) => {
    setAddAgentModal({ open: true, presetRole, presetRecruiterId });
  };

  const handleExportExcel = () => {
    exportSystemToExcel(activeState, evaluation);
    showToast('Đã xuất báo cáo Excel (.xlsx) đa trang cho toàn Ban!');
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(activeState, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BVNT_Income_Pro_V2_Backup_${getPeriodKey(
      activeState.settings.evalYear,
      activeState.settings.evalMonth
    )}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Đã xuất tệp sao lưu JSON thành công.');
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<SystemState>;
      if (
        !parsed ||
        !parsed.settings ||
        !Array.isArray(parsed.tvvs) ||
        !Array.isArray(parsed.pums) ||
        !Array.isArray(parsed.ums) ||
        !parsed.bm ||
        !Array.isArray(parsed.memos)
      ) {
        throw new Error(
          'Cấu trúc tệp JSON sao lưu không hợp lệ (thiếu settings / tvvs / pums / ums / bm / memos).'
        );
      }
      importJsonState(parsed, file.name);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi đọc tệp JSON sao lưu.');
    }
  };

  return (
    <div
      className={`min-h-screen flex bg-[#EEF4FB] p-3 gap-4 ${
        payslipData ? 'has-active-payslip' : ''
      }`}
    >
      {/* Thanh Icon Sidebar dọc mảnh kiểu iPadOS bên trái */}
      <div className="sticky top-3 h-[calc(100vh-24px)] shrink-0">
        <Sidebar
          activeTab={activeTab}
          expanded={sidebarExpanded}
          onSelectTab={setActiveTab}
          onToggleExpand={toggleSidebar}
          onOpenImportReport={() => setImportModalOpen(true)}
          onExportExcelOrZalo={handleExportExcel}
          onLoadSample={loadSampleBanBinh}
          onOpenSettings={() => setSettingsOpen(true)}
          activeMemoCount={activeMemoCount}
          alertCount={evaluation.alerts.length}
        />
      </div>

      {/* Khu vực nội dung chính */}
      <main className="flex-1 min-w-0 max-w-[1600px] mx-auto pb-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {activeTab === 'dashboard' && (
              <DashboardTab
                state={activeState}
                evaluation={evaluation}
                baselineEvaluation={baselineEvaluation}
                isWhatIfMode={isWhatIfMode}
                onOpenBmPayslip={(r) =>
                  setPayslipData(
                    buildBmPayslip(
                      r,
                      periodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
                onOpenUmPayslip={(r) =>
                  setPayslipData(
                    buildUmPayslip(
                      r,
                      periodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
                onOpenPumPayslip={(r) => setPayslipData(buildPumPayslip(r, periodLabel))}
                onOpenTvvPayslip={(r) =>
                  setPayslipData(
                    buildTvvPayslip(
                      r,
                      periodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
              />
            )}

            {activeTab === 'tvv' && (
              <TvvTab
                state={activeState}
                tvvs={activeState.tvvs}
                tvvMap={evaluation.tvvMap}
                pums={activeState.pums}
                ums={activeState.ums}
                bm={activeState.bm}
                memos={activeState.memos}
                bc02Records={activeState.bc02Records}
                bk07Records={activeState.bk07Records}
                settings={activeState.settings}
                onUpdateSettings={updateSettings}
                onAddTvv={addTvv}
                onOpenAddAgent={handleOpenAddAgent}
                onUpdateTvv={(id, patch) => {
                  updateTvv(id, patch);
                  showToast('Đã cập nhật & tính lại thu nhập TVV');
                }}
                onDeleteTvv={(id) => setDeleteAgentTarget({ role: 'TVV', id })}
                onCloseDepositPeriod={closeDepositPeriod}
                onOpenPayslip={(r) =>
                  setPayslipData(
                    buildTvvPayslip(
                      r,
                      periodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
              />
            )}

            {activeTab === 'pum' && (
              <PumTab
                pums={activeState.pums}
                pumMap={evaluation.pumMap}
                tvvs={activeState.tvvs}
                tvvMap={evaluation.tvvMap}
                ums={activeState.ums}
                bm={activeState.bm}
                settings={activeState.settings}
                onAddPum={addPum}
                onOpenAddAgent={handleOpenAddAgent}
                onUpdatePum={(id, patch) => {
                  updatePum(id, patch);
                  showToast('Đã cập nhật & tính lại thu nhập PUM');
                }}
                onDeletePum={(id) => setDeleteAgentTarget({ role: 'PUM', id })}
                onDeleteTvv={(id) => setDeleteAgentTarget({ role: 'TVV', id })}
                onOpenPayslip={(r) => setPayslipData(buildPumPayslip(r, periodLabel))}
              />
            )}

            {activeTab === 'um' && (
              <UmTab
                ums={activeState.ums}
                umMap={evaluation.umMap}
                pums={activeState.pums}
                pumMap={evaluation.pumMap}
                tvvs={activeState.tvvs}
                tvvMap={evaluation.tvvMap}
                memos={activeState.memos}
                settings={activeState.settings}
                onUpdateSettings={updateSettings}
                onAddUm={addUm}
                onOpenAddAgent={handleOpenAddAgent}
                onUpdateUm={(id, patch) => {
                  updateUm(id, patch);
                  showToast('Đã cập nhật & tính lại thu nhập UM');
                }}
                onDeleteUm={(id) => setDeleteAgentTarget({ role: 'UM', id })}
                onDeletePum={(id) => setDeleteAgentTarget({ role: 'PUM', id })}
                onDeleteTvv={(id) => setDeleteAgentTarget({ role: 'TVV', id })}
                onOpenPayslip={(r) =>
                  setPayslipData(
                    buildUmPayslip(
                      r,
                      periodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
              />
            )}

            {activeTab === 'bm' && (
              <BmTab
                bm={activeState.bm}
                bmResult={evaluation.bmResult}
                ums={activeState.ums}
                umMap={evaluation.umMap}
                pums={activeState.pums}
                tvvs={activeState.tvvs}
                memos={activeState.memos}
                settings={activeState.settings}
                onUpdateSettings={updateSettings}
                onUpdateBm={(patch) => {
                  updateBm(patch);
                  showToast('Đã cập nhật & tính lại thu nhập Trưởng ban');
                }}
                onOpenAddAgent={handleOpenAddAgent}
                onDeleteUm={(id) => setDeleteAgentTarget({ role: 'UM', id })}
                onDeletePum={(id) => setDeleteAgentTarget({ role: 'PUM', id })}
                onDeleteTvv={(id) => setDeleteAgentTarget({ role: 'TVV', id })}
                onOpenPayslip={(r) =>
                  setPayslipData(
                    buildBmPayslip(
                      r,
                      periodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
              />
            )}

            {activeTab === 'memo' && (
              <MemoTab
                memos={activeState.memos}
                evaluation={evaluation}
                settings={activeState.settings}
                onUpdateMemos={updateMemos}
                onUpdateSettings={updateSettings}
                onOpenSettings={() => setSettingsOpen(true)}
                pendingUploadFiles={pendingUploadFiles}
                onConsumedPendingUpload={() => setPendingUploadFiles(null)}
              />
            )}

            {activeTab === 'structure' && (
              <StructureTab
                state={activeState}
                onUpdateTvv={updateTvv}
                onShowToast={showToast}
                onOpenBmPayslip={(r, customPeriodLabel) =>
                  setPayslipData(
                    buildBmPayslip(
                      r,
                      customPeriodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
                onOpenUmPayslip={(r, customPeriodLabel) =>
                  setPayslipData(
                    buildUmPayslip(
                      r,
                      customPeriodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
                onOpenPumPayslip={(r, customPeriodLabel) =>
                  setPayslipData(buildPumPayslip(r, customPeriodLabel))
                }
                onOpenTvvPayslip={(r, customPeriodLabel) =>
                  setPayslipData(
                    buildTvvPayslip(
                      r,
                      customPeriodLabel,
                      activeState.settings.includeQuarterly,
                      activeState.settings.includeAnnual
                    )
                  )
                }
              />
            )}

            {activeTab === 'reconciliation' && (
              <ReconciliationTab state={activeState} evaluation={evaluation} />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Modals */}
      <AddAgentModal
        open={addAgentModal.open}
        state={activeState}
        presetRole={addAgentModal.presetRole}
        presetRecruiterId={addAgentModal.presetRecruiterId}
        onClose={() => setAddAgentModal({ open: false })}
        onSubmit={(input) => {
          const res = addAgent(input);
          if (res.ok) setAddAgentModal({ open: false });
        }}
      />

      <ConfirmDeleteAgentModal
        target={deleteAgentTarget}
        state={activeState}
        onClose={() => setDeleteAgentTarget(null)}
        onConfirmDeleteTvv={(tvvId) => {
          deleteTvv(tvvId);
          setDeleteAgentTarget(null);
        }}
        onConfirmDeleteManager={(role, id, mode) => {
          deleteManager(role, id, mode);
          setDeleteAgentTarget(null);
        }}
      />

      <ImportReportModal
        open={importModalOpen}
        currentState={activeState}
        onClose={() => setImportModalOpen(false)}
        onConfirmImport={confirmImportReport}
      />

      <PayslipModal data={payslipData} onClose={() => setPayslipData(null)} />

      <SettingsModal
        open={settingsOpen}
        settings={activeState.settings}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={updateSettings}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
        onLoadSample={loadSampleBanBinh}
      />

      {/* Trợ lý Giọng nói 2 chiều nổi ở góc dưới bên phải */}
      <VoiceAssistantWidget state={activeState} onOpenSettings={() => setSettingsOpen(true)} />

      {/* Toast thông báo */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
            transition={{ duration: 0.2 }}
            className="no-print pointer-events-none fixed bottom-24 right-5 z-50 max-w-md rounded-2xl bg-[#0B1B3B] border border-[#E5B44B] px-4 py-3 text-xs font-semibold text-white shadow-elevated"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default App;
