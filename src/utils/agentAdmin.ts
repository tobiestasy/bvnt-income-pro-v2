import {
  AgentTVV,
  Contract,
  ManagerBM,
  ManagerPUM,
  ManagerType,
  ManagerUM,
  SystemState,
} from '../types/bvnt';
import { generateId, parseISODateParts } from './format';
import { MAX_TVV_DEPOSIT } from './policyEngine';

/**
 * Bộ hàm thuần quản trị hệ thống Đại lý đa cấp (TVV / PUM / UM / BM):
 * - Kiểm tra chống trùng mã đại lý trên toàn hệ thống.
 * - Truy vết chuỗi cấp quản lý (TVV -> PUM -> UM -> BM) và phát hiện trạng thái "Chưa gắn quản lý".
 * - Thêm mới đại lý và tự động liên kết vào tuyến dưới của Người tuyển dụng + các cấp quản lý bên trên.
 * - Xóa an toàn TVV hoặc Cấp quản lý (PUM / UM) theo 2 phương án: chuyển tuyến dưới lên CQL cấp trên trực tiếp hoặc tách về "Chưa gắn quản lý".
 */

function normCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase();
}

/**
 * Kiểm tra mã đại lý đã tồn tại trong hệ thống (TVV, PUM, UM hoặc BM) hay chưa.
 */
export function isAgentCodeTaken(
  state: SystemState,
  code: string,
  ignoreId?: string
): boolean {
  const target = normCode(code);
  if (!target) return false;

  if (state.bm.id !== ignoreId && normCode(state.bm.agentCode) === target) {
    return true;
  }
  if (state.ums.some((u) => u.id !== ignoreId && normCode(u.agentCode) === target)) {
    return true;
  }
  if (state.pums.some((p) => p.id !== ignoreId && normCode(p.agentCode) === target)) {
    return true;
  }
  if (state.tvvs.some((t) => t.id !== ignoreId && normCode(t.agentCode) === target)) {
    return true;
  }
  return false;
}

/**
 * Truy vết chuỗi cấp quản lý hiện tại của một TVV (PUM -> UM -> BM).
 */
export function resolveTvvManagerChain(
  state: SystemState,
  tvvId: string
): {
  pum?: ManagerPUM;
  um?: ManagerUM;
  bm: ManagerBM;
  groupLabel: string;
  isOrphan: boolean;
} {
  const pum = state.pums.find((p) => p.tvvIds.includes(tvvId));
  if (pum) {
    const parentUm = state.ums.find((u) => u.pumIds.includes(pum.id));
    if (parentUm) {
      return {
        pum,
        um: parentUm,
        bm: state.bm,
        groupLabel: parentUm.name,
        isOrphan: false,
      };
    }
    if (state.bm.directPumIds.includes(pum.id)) {
      return {
        pum,
        bm: state.bm,
        groupLabel: 'Nhóm trực tiếp BM',
        isOrphan: false,
      };
    }
    return {
      pum,
      bm: state.bm,
      groupLabel: `Nhóm PUM ${pum.name}`,
      isOrphan: false,
    };
  }

  const directUm = state.ums.find((u) => u.directTvvIds.includes(tvvId));
  if (directUm) {
    return {
      um: directUm,
      bm: state.bm,
      groupLabel: directUm.name,
      isOrphan: false,
    };
  }

  if (state.bm.directTvvIds.includes(tvvId)) {
    return {
      bm: state.bm,
      groupLabel: 'Nhóm trực tiếp BM',
      isOrphan: false,
    };
  }

  return {
    bm: state.bm,
    groupLabel: 'Chưa gắn quản lý',
    isOrphan: true,
  };
}

/**
 * Mô tả chuỗi nhóm UM / Ban BM sẽ quản lý khi chọn một Người tuyển dụng trực tiếp.
 */
export function resolveRecruiterHierarchyLabel(
  state: SystemState,
  recruiterId: string
): string {
  if (!recruiterId) return 'Chưa gắn quản lý';

  const pum = state.pums.find((p) => p.id === recruiterId);
  if (pum) {
    const parentUm = state.ums.find((u) => u.pumIds.includes(pum.id));
    if (parentUm) {
      return `PUM ${pum.name} → Nhóm UM ${parentUm.name} → Ban ${state.bm.name}`;
    }
    return `PUM ${pum.name} → Nhóm trực tiếp BM → Ban ${state.bm.name}`;
  }

  const um = state.ums.find((u) => u.id === recruiterId);
  if (um) {
    return `Nhóm UM ${um.name} → Ban ${state.bm.name}`;
  }

  if (state.bm.id === recruiterId) {
    return `Nhóm trực tiếp BM ${state.bm.name} → Ban ${state.bm.name}`;
  }

  return 'Chưa gắn quản lý';
}

export interface AddAgentInput {
  role: 'TVV' | 'PUM' | 'UM';
  name: string;
  agentCode: string;
  startDate: string;
  managerType?: ManagerType;
  recruiterId: string;
  completedAS1?: boolean;
  depositPaidPreviously?: number;
  initialContracts?: Contract[];
}

/**
 * Thêm mới một Đại lý (TVV / PUM / UM) vào hệ thống và tự động liên kết đa cấp (PUM -> UM -> BM).
 */
export function addAgentToState(
  state: SystemState,
  input: AddAgentInput
): { state: SystemState; error?: string; newId?: string } {
  const cleanName = (input.name || '').trim();
  const cleanCode = normCode(input.agentCode);
  const cleanDate = (input.startDate || '').trim();

  if (!cleanName) {
    return { state, error: 'Vui lòng nhập Họ và tên đại lý.' };
  }
  if (!cleanCode) {
    return { state, error: 'Vui lòng nhập Mã đại lý.' };
  }
  if (isAgentCodeTaken(state, cleanCode)) {
    return {
      state,
      error: `Mã đại lý "${cleanCode}" đã tồn tại trong hệ thống. Vui lòng kiểm tra lại!`,
    };
  }
  if (!parseISODateParts(cleanDate)) {
    return { state, error: 'Ngày bắt đầu làm việc không hợp lệ (định dạng YYYY-MM-DD).' };
  }

  const cloned: SystemState = JSON.parse(JSON.stringify(state));
  const recruiterId = input.recruiterId || cloned.bm.id;

  if (input.role === 'TVV') {
    const newId = generateId('tvv');
    const paidPrev = Math.min(
      MAX_TVV_DEPOSIT,
      Math.max(0, Math.round(input.depositPaidPreviously ?? 0))
    );
    const newTvv: AgentTVV = {
      id: newId,
      name: cleanName,
      agentCode: cleanCode,
      startDate: cleanDate,
      recruiterId,
      completedAS1: input.completedAS1 ?? true,
      activePrevMonth: false,
      isRehired: false,
      depositTarget: MAX_TVV_DEPOSIT,
      depositPaidPreviously: paidPrev,
      contracts: input.initialContracts ? [...input.initialContracts] : [],
      contractHistory: [],
      prevMonthIP: 0,
      stagePriorIP: 0,
      quarterPriorFYP: 0,
      quarterPriorFYC: 0,
      pr15Quarter: 100,
      tltpQuarter: 100,
      quarterCollectedPremium: 0,
      quartersAchievedInYear: 0,
      annualFyp2026: 0,
      activeInQ4: true,
    };

    cloned.tvvs = [newTvv, ...cloned.tvvs];

    // Liên kết tức thì vào tuyến dưới của Người tuyển dụng (PUM -> UM -> BM)
    const targetPum = cloned.pums.find((p) => p.id === recruiterId);
    const targetUm = cloned.ums.find((u) => u.id === recruiterId);

    if (targetPum) {
      if (!targetPum.tvvIds.includes(newId)) {
        targetPum.tvvIds.push(newId);
      }
      // Đảm bảo PUM đã gắn vào UM cha hoặc nhóm trực tiếp BM
      const hasParentUm = cloned.ums.some((u) => u.pumIds.includes(targetPum.id));
      if (!hasParentUm && !cloned.bm.directPumIds.includes(targetPum.id)) {
        const recUm = cloned.ums.find((u) => u.id === targetPum.recruiterId);
        if (recUm) {
          recUm.pumIds.push(targetPum.id);
        } else {
          cloned.bm.directPumIds.push(targetPum.id);
        }
      }
    } else if (targetUm) {
      if (!targetUm.directTvvIds.includes(newId)) {
        targetUm.directTvvIds.push(newId);
      }
      if (!cloned.bm.indirectUmIds.includes(targetUm.id)) {
        cloned.bm.indirectUmIds.push(targetUm.id);
      }
    } else if (recruiterId === cloned.bm.id) {
      if (!cloned.bm.directTvvIds.includes(newId)) {
        cloned.bm.directTvvIds.push(newId);
      }
    }

    return { state: cloned, newId };
  }

  if (input.role === 'PUM') {
    const newId = generateId('pum');
    const targetUm =
      cloned.ums.find((u) => u.id === recruiterId) ||
      cloned.ums.find((u) => u.pumIds.includes(recruiterId));
    const effectiveRecruiterId = targetUm ? targetUm.id : cloned.bm.id;

    const newPum: ManagerPUM = {
      id: newId,
      name: cleanName,
      agentCode: cleanCode,
      startDate: cleanDate,
      roleEffectiveDate: cleanDate,
      managerType: input.managerType ?? 'internal',
      recruiterId: effectiveRecruiterId,
      tvvIds: [],
      personalContracts: [],
      priorRecruitedTVVm: 0,
      prior2MonthsFypTVVm: 0,
    };

    cloned.pums.push(newPum);
    if (targetUm) {
      if (!targetUm.pumIds.includes(newId)) {
        targetUm.pumIds.push(newId);
      }
      if (!cloned.bm.indirectUmIds.includes(targetUm.id)) {
        cloned.bm.indirectUmIds.push(targetUm.id);
      }
    } else {
      if (!cloned.bm.directPumIds.includes(newId)) {
        cloned.bm.directPumIds.push(newId);
      }
    }

    return { state: cloned, newId };
  }

  // role === 'UM'
  const newId = generateId('um');
  const newUm: ManagerUM = {
    id: newId,
    name: cleanName,
    agentCode: cleanCode,
    startDate: cleanDate,
    roleEffectiveDate: cleanDate,
    managerType: input.managerType ?? 'internal',
    pumIds: [],
    directTvvIds: [],
    personalContracts: [],
    pr15Group: 100,
    tltpQuarterGroup: 100,
    quarterCollectedPremiumGroup: 0,
    quarterPriorGroupFYP: 0,
    quarterPriorGroupFYC: 0,
    quarterPriorActiveTurns: 0,
    quarterPriorDirectNewHDC: 0,
    newlyPromotedInQuarter: true,
    quartersAchievedInYear: 0,
    annualGroupFYP: 0,
    pumTenureAtPromotion: 3,
    isHonorMonth: false,
    spunOffUms: [],
  };

  cloned.ums.push(newUm);
  if (!cloned.bm.indirectUmIds.includes(newId)) {
    cloned.bm.indirectUmIds.push(newId);
  }
  return { state: cloned, newId };
}

/**
 * Xóa một Tư vấn viên (TVV) và tự động gỡ khỏi mọi nhóm PUM / UM / BM bên trên.
 */
export function deleteTvvFromState(state: SystemState, tvvId: string): SystemState {
  const cloned: SystemState = JSON.parse(JSON.stringify(state));
  cloned.tvvs = cloned.tvvs.filter((t) => t.id !== tvvId);
  cloned.pums = cloned.pums.map((p) => ({
    ...p,
    tvvIds: p.tvvIds.filter((x) => x !== tvvId),
  }));
  cloned.ums = cloned.ums.map((u) => ({
    ...u,
    directTvvIds: u.directTvvIds.filter((x) => x !== tvvId),
  }));
  cloned.bm = {
    ...cloned.bm,
    directTvvIds: cloned.bm.directTvvIds.filter((x) => x !== tvvId),
  };
  return cloned;
}

/**
 * Đếm số lượng nhân sự tuyến dưới và số hợp đồng liên quan của một CQL (PUM hoặc UM) trước khi xóa.
 */
export function countManagerDependents(
  state: SystemState,
  role: 'PUM' | 'UM',
  id: string
): {
  tvvCount: number;
  pumCount: number;
  contractCount: number;
  parentLabel: string;
} {
  const tvvById = new Map(state.tvvs.map((t) => [t.id, t]));
  const pumById = new Map(state.pums.map((p) => [p.id, p]));

  if (role === 'PUM') {
    const pum = pumById.get(id);
    if (!pum) {
      return { tvvCount: 0, pumCount: 0, contractCount: 0, parentLabel: `BM ${state.bm.name}` };
    }
    const validTvvs = Array.from(new Set(pum.tvvIds))
      .map((tid) => tvvById.get(tid))
      .filter((x): x is AgentTVV => Boolean(x));
    const tvvContracts = validTvvs.reduce(
      (s, t) => s + t.contracts.length + (t.contractHistory?.length || 0),
      0
    );
    const parentUm = state.ums.find((u) => u.pumIds.includes(id));
    const parentLabel = parentUm
      ? `UM ${parentUm.name} (${parentUm.agentCode})`
      : `BM ${state.bm.name} (Nhóm trực tiếp)`;
    return {
      tvvCount: validTvvs.length,
      pumCount: 0,
      contractCount: (pum.personalContracts?.length || 0) + tvvContracts,
      parentLabel,
    };
  }

  const um = state.ums.find((u) => u.id === id);
  if (!um) {
    return { tvvCount: 0, pumCount: 0, contractCount: 0, parentLabel: `BM ${state.bm.name}` };
  }
  const childPums = Array.from(new Set(um.pumIds))
    .map((pid) => pumById.get(pid))
    .filter((x): x is ManagerPUM => Boolean(x));
  const allTvvIdSet = new Set<string>(um.directTvvIds.filter((tid) => tvvById.has(tid)));
  for (const cp of childPums) {
    for (const tid of cp.tvvIds) {
      if (tvvById.has(tid)) allTvvIdSet.add(tid);
    }
  }
  let contractCount = um.personalContracts?.length || 0;
  for (const cp of childPums) {
    contractCount += cp.personalContracts?.length || 0;
  }
  for (const tid of allTvvIdSet) {
    const t = tvvById.get(tid);
    if (t) contractCount += t.contracts.length + (t.contractHistory?.length || 0);
  }
  return {
    tvvCount: allTvvIdSet.size,
    pumCount: childPums.length,
    contractCount,
    parentLabel: `BM ${state.bm.name} (Nhóm trực tiếp)`,
  };
}

/**
 * Xóa an toàn một Cấp quản lý (PUM hoặc UM):
 * - `mode === 'promote'`: Tự động chuyển toàn bộ tuyến dưới lên CQL cấp trên trực tiếp.
 * - `mode === 'detach'`: Chuyển tuyến dưới về trạng thái "Chưa gắn quản lý" (không xóa bất kỳ TVV/PUM tuyến dưới nào).
 */
export function deleteManagerFromState(
  state: SystemState,
  role: 'PUM' | 'UM',
  id: string,
  mode: 'promote' | 'detach' = 'promote'
): SystemState {
  const cloned: SystemState = JSON.parse(JSON.stringify(state));

  if (role === 'PUM') {
    const pum = cloned.pums.find((p) => p.id === id);
    if (!pum) return cloned;

    const parentUm = cloned.ums.find((u) => u.pumIds.includes(id));
    const childTvvIds = Array.from(new Set(pum.tvvIds));

    // Gỡ PUM khỏi danh sách pums, ums[].pumIds và bm.directPumIds
    cloned.pums = cloned.pums.filter((p) => p.id !== id);
    cloned.ums = cloned.ums.map((u) => ({
      ...u,
      pumIds: u.pumIds.filter((pid) => pid !== id),
    }));
    cloned.bm.directPumIds = cloned.bm.directPumIds.filter((pid) => pid !== id);

    if (mode === 'promote') {
      const upperManagerId = parentUm ? parentUm.id : cloned.bm.id;
      if (parentUm) {
        const targetUm = cloned.ums.find((u) => u.id === parentUm.id);
        if (targetUm) {
          targetUm.directTvvIds = Array.from(
            new Set([...targetUm.directTvvIds, ...childTvvIds])
          );
        }
      } else {
        cloned.bm.directTvvIds = Array.from(
          new Set([...cloned.bm.directTvvIds, ...childTvvIds])
        );
      }
      cloned.tvvs = cloned.tvvs.map((t) =>
        t.recruiterId === id ? { ...t, recruiterId: upperManagerId } : t
      );
    } else {
      // mode === 'detach': tách các TVV này về trạng thái "Chưa gắn quản lý"
      const childSet = new Set(childTvvIds);
      cloned.ums = cloned.ums.map((u) => ({
        ...u,
        directTvvIds: u.directTvvIds.filter((tid) => !childSet.has(tid)),
      }));
      cloned.bm.directTvvIds = cloned.bm.directTvvIds.filter((tid) => !childSet.has(tid));
      cloned.tvvs = cloned.tvvs.map((t) =>
        childSet.has(t.id) || t.recruiterId === id ? { ...t, recruiterId: '' } : t
      );
    }

    return cloned;
  }

  // role === 'UM'
  const um = cloned.ums.find((u) => u.id === id);
  if (!um) return cloned;

  const childPumIds = Array.from(new Set(um.pumIds));
  const childDirectTvvIds = Array.from(new Set(um.directTvvIds));

  // Gỡ UM khỏi ums, bm.indirectUmIds và spunOffUms liên kết động
  cloned.ums = cloned.ums
    .filter((u) => u.id !== id)
    .map((u) => ({
      ...u,
      spunOffUms: (u.spunOffUms || []).filter((sp) => sp.linkedUmId !== id),
    }));
  cloned.bm.indirectUmIds = cloned.bm.indirectUmIds.filter((uid) => uid !== id);
  if (cloned.bm.directGroupConfig?.spunOffUms) {
    cloned.bm.directGroupConfig = {
      ...cloned.bm.directGroupConfig,
      spunOffUms: cloned.bm.directGroupConfig.spunOffUms.filter((sp) => sp.linkedUmId !== id),
    };
  }

  if (mode === 'promote') {
    cloned.bm.directPumIds = Array.from(
      new Set([...cloned.bm.directPumIds, ...childPumIds])
    );
    cloned.bm.directTvvIds = Array.from(
      new Set([...cloned.bm.directTvvIds, ...childDirectTvvIds])
    );
    cloned.pums = cloned.pums.map((p) =>
      p.recruiterId === id ? { ...p, recruiterId: cloned.bm.id } : p
    );
    cloned.tvvs = cloned.tvvs.map((t) =>
      t.recruiterId === id ? { ...t, recruiterId: cloned.bm.id } : t
    );
  } else {
    // mode === 'detach': để các PUM và TVV trực tiếp của UM này ở trạng thái "Chưa gắn quản lý"
    const directTvvSet = new Set(childDirectTvvIds);
    const childPumSet = new Set(childPumIds);
    cloned.bm.directPumIds = cloned.bm.directPumIds.filter((pid) => !childPumSet.has(pid));
    cloned.bm.directTvvIds = cloned.bm.directTvvIds.filter((tid) => !directTvvSet.has(tid));
    cloned.pums = cloned.pums.map((p) =>
      childPumSet.has(p.id) || p.recruiterId === id ? { ...p, recruiterId: undefined } : p
    );
    cloned.tvvs = cloned.tvvs.map((t) =>
      directTvvSet.has(t.id) || t.recruiterId === id ? { ...t, recruiterId: '' } : t
    );
  }

  return cloned;
}
