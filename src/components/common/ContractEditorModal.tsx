import React, { useEffect, useState } from 'react';
import { Calculator, CheckCircle2, FileText, X } from 'lucide-react';
import { AppSettings, Contract } from '../../types/bvnt';
import { formatMillion, formatVND, generateId } from '../../utils/format';
import {
  calcDefaultPremiumSplit,
  DEFAULT_MAIN_CAP,
  DEFAULT_MAIN_RATE,
  DEFAULT_RIDER_RATE,
  ensureDefaultContractSplit,
  normalizeContractSplit,
} from '../../utils/policyEngine';
import { MoneyInput } from './MoneyInput';

export interface ContractEditorModalProps {
  open: boolean;
  tvvName: string;
  tvvCode: string;
  settings: AppSettings;
  initialContract?: Contract | null;
  targetPeriod?: string; // 'YYYY-MM'
  onClose: () => void;
  onSave: (contract: Contract) => void;
}

export const ContractEditorModal: React.FC<ContractEditorModalProps> = ({
  open,
  tvvName,
  tvvCode,
  settings,
  initialContract,
  targetPeriod,
  onClose,
  onSave,
}) => {
  const defaultPeriod =
    targetPeriod && /^\d{4}-\d{2}$/.test(targetPeriod)
      ? targetPeriod
      : `${settings.evalYear}-${String(settings.evalMonth).padStart(2, '0')}`;
  const defaultSubmit = `${defaultPeriod}-05`;
  const defaultIssue = `${defaultPeriod}-06`;

  const [policyHolder, setPolicyHolder] = useState('');
  const [insuredName, setInsuredName] = useState('');
  const [sameAsHolder, setSameAsHolder] = useState(true);
  const [gycNumber, setGycNumber] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [submitDate, setSubmitDate] = useState(defaultSubmit);
  const [issueDate, setIssueDate] = useState(defaultIssue);
  const [planStatus, setPlanStatus] = useState<'issued' | 'planned'>('issued');
  const [mainPremium, setMainPremium] = useState(10_000_000);
  const [mainRate, setMainRate] = useState(DEFAULT_MAIN_RATE);
  const [riderPremium, setRiderPremium] = useState(10_000_000);
  const [riderRate, setRiderRate] = useState(DEFAULT_RIDER_RATE);
  const [afypInput, setAfypInput] = useState(20_000_000);

  useEffect(() => {
    if (!open) return;
    if (initialContract) {
      const hasCustomSplit =
        initialContract.mainPremium !== undefined || initialContract.riderPremium !== undefined;
      const c = hasCustomSplit
        ? initialContract
        : ensureDefaultContractSplit(initialContract);
      const holder = c.customerName || '';
      const insured = c.insuredName || holder;
      setPolicyHolder(holder);
      setInsuredName(insured);
      setSameAsHolder(!c.insuredName || c.insuredName === c.customerName);
      setGycNumber(c.gycNumber || c.policyNumber || '');
      setPolicyNumber(c.policyNumber || '');
      setSubmitDate(c.submitDate || defaultSubmit);
      setIssueDate(c.issueDate || c.submitDate || defaultIssue);
      setPlanStatus(c.planStatus === 'planned' ? 'planned' : 'issued');

      const m = Math.max(0, c.mainPremium ?? 0);
      const r = Math.max(0, c.riderPremium ?? 0);
      setMainPremium(m);
      setRiderPremium(r);
      setMainRate(c.mainRate ?? DEFAULT_MAIN_RATE);
      setRiderRate(c.riderRate ?? DEFAULT_RIDER_RATE);
      setAfypInput(m + r > 0 ? m + r : c.ip || 0);
    } else {
      const rand = Math.floor(1000 + Math.random() * 9000);
      const split = calcDefaultPremiumSplit(20_000_000);
      setPolicyHolder('');
      setInsuredName('');
      setSameAsHolder(true);
      setGycNumber(`GYC-${defaultPeriod.replace('-', '')}-${rand}`);
      setPolicyNumber(`BV26-${rand}`);
      setSubmitDate(defaultSubmit);
      setIssueDate(defaultIssue);
      setPlanStatus('issued');
      setAfypInput(20_000_000);
      setMainPremium(split.mainPremium);
      setMainRate(split.mainRate);
      setRiderPremium(split.riderPremium);
      setRiderRate(split.riderRate);
    }
  }, [open, initialContract, defaultPeriod, defaultSubmit, defaultIssue]);

  if (!open) return null;

  const safeMain = Math.max(0, Math.round(mainPremium));
  const safeRider = Math.max(0, Math.round(riderPremium));
  const safeMainRate = Math.max(0, mainRate);
  const safeRiderRate = Math.max(0, riderRate);

  const totalIp = safeMain + safeRider;
  const mainFyc = Math.round((safeMain * safeMainRate) / 100);
  const riderFyc = Math.round((safeRider * safeRiderRate) / 100);
  const totalFyc = mainFyc + riderFyc;
  const effectiveAfyp = afypInput > 0 ? Math.max(afypInput, totalIp) : totalIp;
  const weightedAvgRate =
    effectiveAfyp > 0 ? Math.round((totalFyc / effectiveAfyp) * 10000) / 100 : 0;

  const handleAfypChange = (newAfyp: number) => {
    const cleanAfyp = Math.max(0, Math.round(newAfyp || 0));
    const split = calcDefaultPremiumSplit(cleanAfyp);
    setAfypInput(cleanAfyp);
    setMainPremium(split.mainPremium);
    setRiderPremium(split.riderPremium);
  };

  const handleMainChange = (newMain: number) => {
    const cleanMain = Math.max(0, Math.round(newMain || 0));
    setMainPremium(cleanMain);
    setAfypInput(cleanMain + safeRider);
  };

  const handleRiderChange = (newRider: number) => {
    const cleanRider = Math.max(0, Math.round(newRider || 0));
    setRiderPremium(cleanRider);
    setAfypInput(safeMain + cleanRider);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHolder = policyHolder.trim() || 'Khách hàng mới';
    const cleanInsured = sameAsHolder ? cleanHolder : insuredName.trim() || cleanHolder;
    const cleanPolicy = policyNumber.trim() || gycNumber.trim() || `BV26-${Date.now().toString().slice(-4)}`;
    const cleanGyc = gycNumber.trim() || cleanPolicy;

    const draft: Contract = normalizeContractSplit({
      ...(initialContract || { id: generateId('c') }),
      gycNumber: cleanGyc,
      policyNumber: cleanPolicy,
      customerName: cleanHolder,
      insuredName: cleanInsured,
      submitDate: submitDate || defaultSubmit,
      issueDate: issueDate || submitDate || defaultIssue,
      planStatus,
      mainPremium: safeMain,
      riderPremium: safeRider,
      mainRate: safeMainRate,
      riderRate: safeRiderRate,
      ip: totalIp,
      fyp: totalIp,
      afyp: effectiveAfyp,
      totalPremium: effectiveAfyp,
      commissionRate: weightedAvgRate,
    });

    onSave(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-5 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between bg-gradient-to-r from-[#002850] via-[#003B73] to-[#0057A3] px-5 py-4 text-white border-b-2 border-[#D4AF37] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D4AF37] text-[#002850]">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold leading-tight">
                {initialContract
                  ? 'Chỉnh sửa / Cập nhật Chi tiết Hợp đồng'
                  : 'Thêm Hợp đồng Khai thác mới'}
              </h3>
              <p className="text-[11px] text-sky-200 mt-0.5">
                TVV phụ trách: <strong>{tvvName}</strong> ({tvvCode}) • Tự động tính FYC tách SP
                chính ({DEFAULT_MAIN_RATE}%) &amp; SP bổ trợ ({DEFAULT_RIDER_RATE}%)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ hợp đồng"
            className="rounded-lg p-1.5 text-sky-200 hover:bg-white/15 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* 1. Thông tin BMBH & NĐBH */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#003B73] mb-1">
                Tên Bên mua bảo hiểm (BMBH) <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="VD: Nguyễn Văn An"
                value={policyHolder}
                onChange={(e) => {
                  setPolicyHolder(e.target.value);
                  if (sameAsHolder) setInsuredName(e.target.value);
                }}
                className="input-bvnt text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-[#003B73]">
                  Tên Người được bảo hiểm (NĐBH)
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sameAsHolder}
                    onChange={(e) => {
                      setSameAsHolder(e.target.checked);
                      if (e.target.checked) setInsuredName(policyHolder);
                    }}
                    className="rounded border-slate-300 text-[#0072CE]"
                  />
                  <span>Trùng BMBH</span>
                </label>
              </div>
              <input
                type="text"
                placeholder="VD: Nguyễn Bảo Ngọc"
                value={sameAsHolder ? policyHolder : insuredName}
                disabled={sameAsHolder}
                onChange={(e) => setInsuredName(e.target.value)}
                className="input-bvnt text-xs disabled:bg-slate-100"
              />
            </div>
          </div>

          {/* 2. Số GYC, Số HĐ, Ngày nộp, Ngày phát hành, Trạng thái */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Số GYC</label>
              <input
                type="text"
                value={gycNumber}
                onChange={(e) => setGycNumber(e.target.value)}
                placeholder="GYC-..."
                className="input-bvnt text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Số Hợp đồng
              </label>
              <input
                type="text"
                value={policyNumber}
                onChange={(e) => setPolicyNumber(e.target.value)}
                placeholder="BV26-..."
                className="input-bvnt text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Ngày nộp</label>
              <input
                type="date"
                required
                value={submitDate}
                onChange={(e) => setSubmitDate(e.target.value)}
                className="input-bvnt text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Ngày phát hành
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="input-bvnt text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#003B73] mb-1">
              Phân loại trạng thái hợp đồng
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label
                className={`flex items-center gap-2.5 rounded-xl border p-2.5 cursor-pointer text-xs transition ${
                  planStatus === 'issued'
                    ? 'border-emerald-500 bg-emerald-50/70 font-bold text-emerald-950'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="contract_plan_status"
                  checked={planStatus === 'issued'}
                  onChange={() => setPlanStatus('issued')}
                  className="text-emerald-600"
                />
                <span>Đã phát hành (Có hiệu lực)</span>
              </label>
              <label
                className={`flex items-center gap-2.5 rounded-xl border p-2.5 cursor-pointer text-xs transition ${
                  planStatus === 'planned'
                    ? 'border-amber-500 bg-amber-50/70 font-bold text-amber-950'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="contract_plan_status"
                  checked={planStatus === 'planned'}
                  onChange={() => setPlanStatus('planned')}
                  className="text-amber-600"
                />
                <span>Kế hoạch dự kiến tháng này (Tính vào dự báo)</span>
              </label>
            </div>
          </div>

          {/* 3. Khu vực nhập Tổng phí quy năm (AFYP) & Tách Phí SP chính (10tr / 30%) + SP bổ trợ (20%) */}
          <div className="rounded-2xl border-2 border-[#0072CE]/30 bg-[#F8FBFF] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#003B73] flex items-center gap-1.5">
                <Calculator className="w-4 h-4 text-[#0072CE]" />
                TÁCH PHÍ MẶC ĐỊNH: SP CHÍNH ({formatMillion(DEFAULT_MAIN_CAP, 0)} / 30%) &amp; SP BỔ TRỢ (20%)
              </span>
              <span className="text-[11px] text-slate-500">
                Đơn vị nhập: <strong>{settings.inputUnitMode === 'million' ? 'Triệu đồng' : 'VNĐ'}</strong>
              </span>
            </div>

            <div className="rounded-xl border border-sky-200 bg-white p-3">
              <label className="block text-xs font-extrabold text-[#003B73] mb-1">
                Tổng phí Hợp đồng (IP) — Tự động tách SP chính 10tr (30%) &amp; SP bổ trợ (20%)
              </label>
              <MoneyInput
                value={afypInput}
                unitMode={settings.inputUnitMode}
                onChange={handleAfypChange}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-bold text-[#003B73] mb-1">
                  1. Giá trị Phí Sản phẩm chính (mặc định tối đa 10tr)
                </label>
                <MoneyInput
                  value={mainPremium}
                  unitMode={settings.inputUnitMode}
                  onChange={handleMainChange}
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tỷ lệ HH SP chính (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  step={0.5}
                  value={mainRate}
                  onChange={(e) => setMainRate(Math.max(0, Number(e.target.value) || 0))}
                  className="input-bvnt text-xs font-mono text-right"
                />
              </div>
              <div className="sm:col-span-3 rounded-xl bg-white border border-slate-200 px-3 py-2 text-right">
                <div className="text-[10px] text-slate-500">HH SP chính ({safeMainRate}%)</div>
                <div className="font-mono text-xs font-extrabold text-[#003B73]">
                  {formatVND(mainFyc)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-bold text-[#003B73] mb-1">
                  2. Giá trị Phí Sản phẩm bổ trợ (AFYP - 10tr)
                </label>
                <MoneyInput
                  value={riderPremium}
                  unitMode={settings.inputUnitMode}
                  onChange={handleRiderChange}
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tỷ lệ HH SP bổ trợ (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  step={0.5}
                  value={riderRate}
                  onChange={(e) => setRiderRate(Math.max(0, Number(e.target.value) || 0))}
                  className="input-bvnt text-xs font-mono text-right"
                />
              </div>
              <div className="sm:col-span-3 rounded-xl bg-white border border-slate-200 px-3 py-2 text-right">
                <div className="text-[10px] text-slate-500">HH SP bổ trợ ({safeRiderRate}%)</div>
                <div className="font-mono text-xs font-extrabold text-[#0072CE]">
                  {formatVND(riderFyc)}
                </div>
              </div>
            </div>

            {/* Khối tổng kết công thức tự động */}
            <div className="rounded-xl bg-gradient-to-r from-[#002850] to-[#00498D] p-3 text-white space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-sky-200">Tổng phí HĐ (AFYP / IP):</span>
                <span className="font-mono font-bold">
                  {formatVND(effectiveAfyp)} ({formatMillion(effectiveAfyp)})
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-sky-200">Tỷ lệ HH bình quân (FYC / AFYP):</span>
                <span className="rounded bg-[#D4AF37] px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-[#002850]">
                  {weightedAvgRate.toLocaleString('vi-VN', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 2,
                  })}
                  %
                </span>
              </div>
              <div className="flex items-center justify-between text-sm pt-1 border-t border-white/20">
                <span className="font-bold text-[#FDE68A]">Tổng Hoa hồng HĐ (FYC):</span>
                <span className="font-mono font-extrabold text-[#FDE047]">
                  {formatVND(totalFyc)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={onClose} className="btn-outline text-xs">
              Hủy
            </button>
            <button
              type="submit"
              disabled={totalIp <= 0}
              className="btn-navy text-xs disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-[#FDE68A]" />
              {initialContract ? 'Lưu cập nhật Hợp đồng' : 'Thêm vào Danh sách Hợp đồng'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
