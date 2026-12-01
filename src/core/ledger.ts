import type { AdSlot } from './config';
import { placeItem } from './board';
import type { Claim, GameState, Reward } from './state';

/** 账本只保留最近这么多条，避免存档无限增长 */
const LEDGER_KEEP = 50;
/** 已领取标识保留这么多条（每天最多领几次，足够覆盖很久） */
const CLAIMED_KEYS_KEEP = 200;

/**
 * 发奖账本（设计文档 3.7）：
 * 点击按钮先写 pending → 看完在同一次写入里改 granted、发奖、次数加一；
 * 未看完改 cancelled，次数不变。同一编号只生效一次。
 */
export function createPending(
  state: GameState,
  slot: AdSlot,
  reward: Reward,
  now: number,
  key: string,
): string {
  const id = `c${state.dayKey}-${state.ads.nextClaimSeq++}`;
  state.ads.ledger.push({
    id,
    key,
    slot,
    reward,
    status: 'pending',
    createdAt: now,
    dayKey: state.dayKey,
  });
  prune(state);
  return id;
}

export function findClaim(state: GameState, id: string): Claim | undefined {
  return state.ads.ledger.find((c) => c.id === id);
}

/** 这个对象的奖励是否已经领过 */
export function isClaimed(state: GameState, key: string): boolean {
  return state.ads.claimedKeys.includes(key);
}

/** 当前正在播放（pending）的领取记录 */
export function pendingClaims(state: GameState): Claim[] {
  return state.ads.ledger.filter((c) => c.status === 'pending');
}

/** 发奖。只有 pending 状态的记录能发，重复调用返回 false */
export function grantOnce(state: GameState, id: string): boolean {
  const claim = findClaim(state, id);
  if (!claim || claim.status !== 'pending') return false;
  if (isClaimed(state, claim.key)) {
    // 同一对象已经领过（理论上 startAd 已拦住），只取消，不重复发奖
    claim.status = 'cancelled';
    return false;
  }
  claim.status = 'granted';
  applyReward(state, claim.reward);
  state.ads.used[claim.slot] += 1;
  state.ads.claimedKeys.push(claim.key);
  if (state.ads.claimedKeys.length > CLAIMED_KEYS_KEEP) {
    state.ads.claimedKeys.splice(0, state.ads.claimedKeys.length - CLAIMED_KEYS_KEEP);
  }
  if (claim.reward.kind === 'materials' && claim.reward.orderId) {
    state.orders.materialAdOrderIds.push(claim.reward.orderId);
  }
  return true;
}

/** 取消。只有 pending 状态的记录能取消，次数不变 */
export function cancelClaim(state: GameState, id: string): boolean {
  const claim = findClaim(state, id);
  if (!claim || claim.status !== 'pending') return false;
  claim.status = 'cancelled';
  return true;
}

/**
 * 启动时调用：上次播放中被杀掉的记录统一改为 cancelled，不补发。
 * 返回被取消的条数。
 */
export function recoverPendingOnStartup(state: GameState): number {
  let n = 0;
  for (const c of state.ads.ledger) {
    if (c.status === 'pending') {
      c.status = 'cancelled';
      n++;
    }
  }
  return n;
}

function applyReward(state: GameState, reward: Reward): void {
  if (reward.kind === 'coins') {
    state.coins += reward.amount;
    return;
  }
  // 棋盘放不下的部分进待领取栏
  for (let i = 0; i < reward.count; i++) placeItem(state, reward.item);
}

function prune(state: GameState): void {
  const ledger = state.ads.ledger;
  if (ledger.length <= LEDGER_KEEP) return;
  // 优先删除已结束的旧记录，pending 一律保留
  const excess = ledger.length - LEDGER_KEEP;
  let removed = 0;
  state.ads.ledger = ledger.filter((c) => {
    if (removed < excess && c.status !== 'pending') {
      removed++;
      return false;
    }
    return true;
  });
}
