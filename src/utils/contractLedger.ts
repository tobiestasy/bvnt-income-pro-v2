import { Contract, LedgerRow, SystemState } from '../types/bvnt';
import { resolveTvvManagerChain } from './agentAdmin';
import { getPeriodKey, parseISODateParts } from './format';
import {
  calcContractFyc,
  calcDefaultPremiumSplit,
  DEFAULT_MAIN_RATE,
  DEFAULT_RIDER_RATE,
  hasPremiumSplit,
} from './policyEngine';

/**
 * Bộ sổ cái Hợp đồng & Danh sách Khách hàng theo từng tháng:
 * - Hợp nhất HĐ kỳ đang xét (`contracts`), HĐ lịch sử các tháng trước (`contractHistory`) và bản ghi `bc02Records`.
 * - Hỗ trợ lọc theo Tháng (`YYYY-MM` hoặc `all`), Nhóm UM, TVV phụ trách, Trạng thái (`issued` / `planned` / `cancelled`)
 *   và tìm kiếm nhanh không dấu theo Tên BMBH, Tên NĐBH, Số GYC, Số HĐ, Tên/Mã TVV.
 */

export function foldViText(raw: string): string {
  return String(raw || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function inferContractPeriod(c: Contract, fallbackPeriod: string): string {
  const submitParts = parseISODateParts(c.submitDate);
  if (submitParts) {
    return getPeriodKey(submitParts.year, submitParts.month);
  }
  const issueParts = c.issueDate ? parseISODateParts(c.issueDate) : null;
  if (issueParts) {
    return getPeriodKey(issueParts.year, issueParts.month);
  }
  return fallbackPeriod;
}

function convertContractToLedgerRow(
  c: Contract,
  source: 'current' | 'history',
  tvvId: string,
  agentCode: string,
  agentName: string,
  groupName: string,
  fallbackPeriod: string
): LedgerRow {
  const period = inferContractPeriod(c, fallbackPeriod);
  const ip = Math.max(
    0,
    Math.round(
      c.ip > 0
        ? c.ip
        : hasPremiumSplit(c)
          ? (c.mainPremium ?? 0) + (c.riderPremium ?? 0)
          : c.fyp || 0
    )
  );
  const customSplit = hasPremiumSplit(c) && (c.mainPremium ?? 0) + (c.riderPremium ?? 0) > 0;
  const defaultSplit = calcDefaultPremiumSplit(ip);
  const mainPremium = customSplit ? Math.max(0, c.mainPremium ?? 0) : defaultSplit.mainPremium;
  const riderPremium = customSplit ? Math.max(0, c.riderPremium ?? 0) : defaultSplit.riderPremium;
  const mainRate = customSplit ? Math.max(0, c.mainRate ?? DEFAULT_MAIN_RATE) : DEFAULT_MAIN_RATE;
  const riderRate = customSplit ? Math.max(0, c.riderRate ?? DEFAULT_RIDER_RATE) : DEFAULT_RIDER_RATE;
  const afyp = Math.max(ip, Math.max(0, c.afyp || 0));

  let status: 'issued' | 'planned' | 'cancelled' = 'issued';
  if (c.status && c.status.trim().toLowerCase() !== 'có hiệu lực') {
    status = 'cancelled';
  } else if (c.planStatus === 'planned') {
    status = 'planned';
  }

  const fyc =
    status === 'cancelled'
      ? 0
      : customSplit
        ? calcContractFyc(c)
        : defaultSplit.fyc;
  const avgRate =
    status === 'cancelled'
      ? 0
      : afyp > 0
        ? Math.round((fyc / afyp) * 10000) / 100
        : defaultSplit.avgRate;

  const holder = (c.customerName || 'Khách hàng').trim();
  const insured = (c.insuredName || holder).trim();
  const gyc = (c.gycNumber || c.policyNumber || c.id).trim();
  const policyNo = (c.policyNumber || c.gycNumber || c.id).trim();

  return {
    key: `${source}_${tvvId}_${c.id}`,
    period,
    tvvId,
    agentCode,
    agentName,
    groupName,
    contractId: c.id,
    gycNumber: gyc,
    policyNumber: policyNo,
    policyHolder: holder,
    insuredName: insured,
    submitDate: c.submitDate || `${period}-01`,
    issueDate: c.issueDate || c.submitDate || `${period}-01`,
    mainPremium,
    riderPremium,
    mainRate,
    riderRate,
    ip,
    afyp,
    fyc,
    avgRate,
    status,
    source,
    editable: true,
  };
}

/**
 * Xây dựng toàn bộ sổ cái hợp đồng các tháng của 1 Tư vấn viên (`tvvId`).
 */
export function buildTvvLedger(state: SystemState, tvvId: string): LedgerRow[] {
  const tvv = state.tvvs.find((t) => t.id === tvvId);
  if (!tvv) return [];

  const chain = resolveTvvManagerChain(state, tvv.id);
  const groupName = chain.groupLabel;
  const currentPeriod = getPeriodKey(state.settings.evalYear, state.settings.evalMonth);

  const rows: LedgerRow[] = [];
  const seenContractIds = new Set<string>();
  const seenGycSet = new Set<string>();

  for (const c of tvv.contracts) {
    seenContractIds.add(c.id);
    if (c.gycNumber) seenGycSet.add(c.gycNumber.trim().toUpperCase());
    if (c.policyNumber) seenGycSet.add(c.policyNumber.trim().toUpperCase());
    rows.push(
      convertContractToLedgerRow(
        c,
        'current',
        tvv.id,
        tvv.agentCode,
        tvv.name,
        groupName,
        currentPeriod
      )
    );
  }

  for (const c of tvv.contractHistory || []) {
    if (seenContractIds.has(c.id)) continue;
    seenContractIds.add(c.id);
    if (c.gycNumber) seenGycSet.add(c.gycNumber.trim().toUpperCase());
    if (c.policyNumber) seenGycSet.add(c.policyNumber.trim().toUpperCase());
    rows.push(
      convertContractToLedgerRow(
        c,
        'history',
        tvv.id,
        tvv.agentCode,
        tvv.name,
        groupName,
        currentPeriod
      )
    );
  }

  const normTvvCode = tvv.agentCode.trim().toUpperCase();
  for (const r of state.bc02Records || []) {
    if (r.agentCode.trim().toUpperCase() !== normTvvCode) continue;
    const gycKey = r.gycNumber.trim().toUpperCase();
    if (gycKey && seenGycSet.has(gycKey)) continue;
    if (gycKey) seenGycSet.add(gycKey);

    const period = getPeriodKey(r.evalYear, r.evalMonth);
    const holder = (r.policyHolder || r.insuredName || 'Khách hàng BC02').trim();
    const insured = (r.insuredName || holder).trim();
    const afyp = Math.max(r.ip, r.afyp || 0);
    const split = calcDefaultPremiumSplit(r.ip);
    const fyc = r.isEffective ? split.fyc : 0;

    rows.push({
      key: `bc02_${tvv.id}_${r.gycNumber}`,
      period,
      tvvId: tvv.id,
      agentCode: tvv.agentCode,
      agentName: tvv.name,
      groupName: r.groupName || groupName,
      gycNumber: r.gycNumber,
      policyNumber: r.policyNumber || r.gycNumber,
      policyHolder: holder,
      insuredName: insured,
      submitDate: r.submitDate,
      issueDate: r.issueDate || r.submitDate,
      mainPremium: split.mainPremium,
      riderPremium: split.riderPremium,
      mainRate: split.mainRate,
      riderRate: split.riderRate,
      ip: r.ip,
      afyp,
      fyc,
      avgRate: r.isEffective ? split.avgRate : 0,
      status: r.isEffective ? 'issued' : 'cancelled',
      source: 'bc02',
      editable: false,
    });
  }

  return rows.sort((a, b) => {
    const pCmp = b.period.localeCompare(a.period);
    if (pCmp !== 0) return pCmp;
    return a.submitDate.localeCompare(b.submitDate);
  });
}

/**
 * Xây dựng sổ cái toàn bộ Hợp đồng & Khách hàng của cả Ban (tất cả TVV + bản ghi BC02).
 */
export function buildBanLedger(state: SystemState): LedgerRow[] {
  const allRows: LedgerRow[] = [];
  const knownCodes = new Set<string>();

  for (const tvv of state.tvvs) {
    knownCodes.add(tvv.agentCode.trim().toUpperCase());
    allRows.push(...buildTvvLedger(state, tvv.id));
  }

  // Bổ sung các bản ghi BC02 có mã đại lý không còn nằm trong danh sách state.tvvs (nếu có)
  for (const r of state.bc02Records || []) {
    const code = r.agentCode.trim().toUpperCase();
    if (knownCodes.has(code)) continue;
    const period = getPeriodKey(r.evalYear, r.evalMonth);
    const holder = (r.policyHolder || r.insuredName || 'Khách hàng BC02').trim();
    const insured = (r.insuredName || holder).trim();
    allRows.push({
      key: `bc02_orphan_${r.gycNumber}`,
      period,
      agentCode: code,
      agentName: r.agentName || code,
      groupName: r.groupName || 'Chưa gắn quản lý',
      gycNumber: r.gycNumber,
      policyNumber: r.policyNumber || r.gycNumber,
      policyHolder: holder,
      insuredName: insured,
      submitDate: r.submitDate,
      issueDate: r.issueDate || r.submitDate,
      mainPremium: r.ip,
      riderPremium: 0,
      mainRate: 30,
      riderRate: 20,
      ip: r.ip,
      afyp: Math.max(r.ip, r.afyp || 0),
      fyc: r.isEffective ? Math.round(r.ip * 0.3) : 0,
      avgRate: r.isEffective && r.ip > 0 ? 30 : 0,
      status: r.isEffective ? 'issued' : 'cancelled',
      source: 'bc02',
      editable: false,
    });
  }

  return allRows.sort((a, b) => {
    const pCmp = b.period.localeCompare(a.period);
    if (pCmp !== 0) return pCmp;
    return a.submitDate.localeCompare(b.submitDate);
  });
}

export interface LedgerPeriodSummary {
  period: string;
  count: number;
  ip: number;
  fyc: number;
  plannedCount: number;
  cancelledCount: number;
}

/**
 * Tổng hợp doanh số, số HĐ hiệu lực/kế hoạch và hoa hồng FYC theo từng kỳ tháng (`YYYY-MM`), sắp xếp tăng dần.
 */
export function summarizeLedgerByPeriod(rows: LedgerRow[]): LedgerPeriodSummary[] {
  const map = new Map<string, LedgerPeriodSummary>();

  for (const r of rows) {
    let bucket = map.get(r.period);
    if (!bucket) {
      bucket = {
        period: r.period,
        count: 0,
        ip: 0,
        fyc: 0,
        plannedCount: 0,
        cancelledCount: 0,
      };
      map.set(r.period, bucket);
    }

    if (r.status === 'cancelled') {
      bucket.cancelledCount += 1;
    } else {
      bucket.count += 1;
      bucket.ip += r.ip;
      bucket.fyc += r.fyc;
      if (r.status === 'planned') {
        bucket.plannedCount += 1;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.period.localeCompare(b.period));
}

export interface LedgerFilterOptions {
  period?: string;
  umGroup?: string;
  tvvId?: string;
  status?: 'all' | 'issued' | 'planned' | 'cancelled';
  query?: string;
}

/**
 * Lọc danh sách sổ cái theo Tháng, Nhóm UM, TVV phụ trách, Trạng thái và từ khóa tìm kiếm không dấu.
 */
export function filterLedger(rows: LedgerRow[], opts: LedgerFilterOptions): LedgerRow[] {
  const periodFilter = opts.period && opts.period !== 'all' ? opts.period : null;
  const groupFilter = opts.umGroup && opts.umGroup !== 'all' ? opts.umGroup : null;
  const tvvFilter = opts.tvvId && opts.tvvId !== 'all' ? opts.tvvId : null;
  const statusFilter = opts.status && opts.status !== 'all' ? opts.status : null;
  const qFold = opts.query ? foldViText(opts.query) : '';

  return rows.filter((r) => {
    if (periodFilter && r.period !== periodFilter) return false;
    if (groupFilter && r.groupName !== groupFilter) return false;
    if (tvvFilter && r.tvvId !== tvvFilter) return false;
    if (statusFilter && r.status !== statusFilter) return false;
    if (qFold) {
      const haystack = foldViText(
        `${r.policyHolder} ${r.insuredName} ${r.gycNumber} ${r.policyNumber} ${r.agentName} ${r.agentCode} ${r.groupName}`
      );
      if (!haystack.includes(qFold)) return false;
    }
    return true;
  });
}
