import { AD_SLOTS, type AdRemoteConfig, type AdSlot } from './config';
import { settleEnergy } from './energy';
import { FURNITURE, furnitureDef, type FurnitureId } from './content';
import { itemId, parseItem, energyValue, type Chain, type ItemId } from './items';
import { wishlistShortfall } from './orders';
import { isClaimed, pendingClaims } from './ledger';
import { chainUnlocked } from './progression';
import { furnitureLock, priceNow } from './themes';
import type { GameState, Order } from './state';

/* ---------- 全局频控（设计文档 3.4） ---------- */

/**
 * 今天这个点位还能领几次。正在播放（pending）的领取也占用额度，
 * 这样同时发起多次播放也不会突破上限。
 */
export function remainingForSlot(state: GameState, slot: AdSlot, cfg: AdRemoteConfig): number {
  const pending = pendingClaims(state);
  const usedOf = (k: AdSlot) =>
    state.ads.used[k] + pending.filter((c) => c.slot === k).length;
  const totalUsed = AD_SLOTS.reduce((s, k) => s + usedOf(k), 0);
  return Math.max(
    0,
    Math.min(cfg.perSlotDailyLimit[slot] - usedOf(slot), cfg.totalDailyLimit - totalUsed),
  );
}

/** 领取对象的标识：同一张订单的奖金、同一个制作目标的补给，都只能领一次 */
export function offerKey(offer: MaterialOffer | WageOffer): string {
  return offer.slot === 'material' ? `material:target:${offer.targetId}` : `wage:order:${offer.orderId}`;
}

export type QuotaBlock =
  | 'disabled'
  | 'newbie'
  | 'limit'
  | 'refused'
  | 'interval';

/** 频控是否允许出现这个点位的入口。返回 null 表示允许，否则返回原因 */
export function quotaBlock(
  state: GameState,
  slot: AdSlot,
  cfg: AdRemoteConfig,
  now: number,
): QuotaBlock | null {
  if (!cfg.adEnabled) return 'disabled';
  if (state.orders.completedTotal < cfg.newbieOrdersRequired) return 'newbie';
  if (remainingForSlot(state, slot, cfg) <= 0) return 'limit';
  if (state.ads.disabledToday.includes(slot)) return 'refused';
  const last = state.ads.lastOfferAt;
  if (last !== null && now >= last && now - last < cfg.minOfferIntervalMs) return 'interval';
  return null;
}

/** 入口真正显示给玩家时调用，用于计算两次入口的最小间隔 */
export function markOfferShown(state: GameState, now: number): void {
  state.ads.lastOfferAt = now;
}

/** 玩家选择不看。同一点位连续拒绝达到上限后，当天不再提示 */
export function recordRefusal(state: GameState, slot: AdSlot, cfg: AdRemoteConfig): void {
  state.ads.refusals[slot] += 1;
  if (state.ads.refusals[slot] >= cfg.refusalLimit && !state.ads.disabledToday.includes(slot)) {
    state.ads.disabledToday.push(slot);
  }
}

/** 玩家选择观看，连续拒绝计数清零 */
export function recordAccept(state: GameState, slot: AdSlot): void {
  state.ads.refusals[slot] = 0;
}

/* ---------- 材料补给 ---------- */

/**
 * 做出目标物品还缺多少个一级材料。
 * 同一条链上低于目标等级的物品（棋盘和待领取栏）都可以合上去。
 * 已经有目标物品时缺口为 0；更高级的物品拆不回来，不计入。
 */
export function materialGap(state: GameState, target: ItemId): number {
  const { chain, level } = parseItem(target);
  let units = 0;
  for (const it of [...state.board.cells, ...state.board.pending]) {
    if (!it) continue;
    if (it === target) return 0;
    const d = parseItem(it);
    if (d.chain !== chain || d.level > level) continue;
    units += energyValue(it);
  }
  return Math.max(0, energyValue(target) - units);
}

export interface MaterialOffer {
  slot: 'material';
  targetId: number;
  target: ItemId;
  orderId: string | null;
  /** 发放的一级材料 */
  item: ItemId;
  count: number;
}

function materialOrderKey(orderId: string, chain: Chain): string {
  return `${orderId}:${chain}`;
}

/**
 * 是否给出材料补给入口：已选定目标、体力不够补齐缺口、
 * 缺口不超过上限、这个目标还没提示过、频控允许。
 */
export function materialOffer(
  state: GameState,
  cfg: AdRemoteConfig,
  now: number,
): MaterialOffer | null {
  const t = state.target;
  if (!t) return null;
  const { chain } = parseItem(t.item);
  if (!chainUnlocked(state, chain)) return null;
  if (state.ads.offeredTargetIds.includes(t.id)) return null;
  if (t.orderId && state.ads.offeredMaterialKeys.includes(materialOrderKey(t.orderId, chain))) return null;
  if (isClaimed(state, `material:target:${t.id}`)) return null;
  const gap = materialGap(state, t.item);
  if (gap <= 0 || gap > cfg.materialMaxCount) return null;
  if (state.tutorialActive || settleEnergy(state, now) >= gap) return null;
  if (quotaBlock(state, 'material', cfg, now)) return null;
  return {
    slot: 'material',
    targetId: t.id,
    target: t.item,
    orderId: t.orderId,
    item: itemId(chain, 1),
    count: gap,
  };
}

/**
 * 体力用完时点某个生成器：自动找一个这条链上、补 1～上限个一级材料就能做出来的订单物品
 * （缺口最小的优先，跳过已经提示过这条链补给的订单），不要求玩家提前手动设目标。找不到返回 null
 */
export function autoMaterialTarget(
  state: GameState, chain: Chain, cfg: AdRemoteConfig,
): { item: ItemId; orderId: string } | null {
  if (!chainUnlocked(state, chain)) return null;
  let best: { item: ItemId; orderId: string; gap: number } | null = null;
  for (const order of state.orders.active) {
    if (state.ads.offeredMaterialKeys.includes(materialOrderKey(order.id, chain))) continue;
    for (const item of order.items) {
      if (parseItem(item).chain !== chain) continue;
      const gap = materialGap(state, item);
      if (gap < 1 || gap > cfg.materialMaxCount) continue;
      if (!best || gap < best.gap) best = { item, orderId: order.id, gap };
    }
  }
  return best && { item: best.item, orderId: best.orderId };
}

/** 材料补给入口显示时调用：同一目标和同一订单的同链补给只提示一次，并开始计间隔 */
export function markMaterialOfferShown(state: GameState, offer: MaterialOffer, now: number): void {
  if (!state.ads.offeredTargetIds.includes(offer.targetId)) state.ads.offeredTargetIds.push(offer.targetId);
  if (offer.orderId) {
    const key = materialOrderKey(offer.orderId, parseItem(offer.target).chain);
    if (!state.ads.offeredMaterialKeys.includes(key)) state.ads.offeredMaterialKeys.push(key);
  }
  markOfferShown(state, now);
}

/* ---------- 订单奖金 ---------- */

export interface WageOffer {
  slot: 'wage';
  orderId: string;
  amount: number;
  /** 有收藏目标（而且现在能买）时，加领之后还差多少金币；没有为 null */
  wishlistShortAfter: number | null;
  /**
   * 弹窗里展示的目标家具：收藏的那件（现在能买的话）；否则是现在能买、最接近买得起、还没拥有的那件。
   * 都没有（家具买齐了、剩下的都还没开放）为 null
   */
  furniture: FurnitureId | null;
  /** 这件家具现在的价格（夜间特价按折后价），弹窗按它算「还差多少」，和商店、上面的判断是同一个数 */
  price?: number | null;
}

/** 没收藏家具时，弹窗锚定现在能买（房间、主题、雪球亲密度都够）、还差得最少、还没拥有的家具（按 now 时的价格） */
export function nearestFurniture(state: GameState, now: number | null = null): FurnitureId | null {
  const price = (id: FurnitureId) => (now === null ? furnitureDef(id).price! : priceNow(id, now));
  const candidates = FURNITURE.filter((f) => f.price !== null && !state.home.furnitureOwned.includes(f.id) && !furnitureLock(state, f.id))
    .sort((a, b) => Math.max(0, price(a.id) - state.coins) - Math.max(0, price(b.id) - state.coins) || price(a.id) - price(b.id));
  return candidates[0]?.id ?? null;
}

/**
 * 奖金入口真正弹出、玩家点「看广告」前再核对一次：工资低于门槛的小单是靠「看完正好够买收藏的家具」才给的入口，
 * 按现在的价格（例如零点后夜间特价结束了）看完已经不够买，就不再给（不承诺过期的折扣）。普通订单不受影响
 */
export function wageOfferStillValid(state: GameState, offer: WageOffer, cfg: AdRemoteConfig, now: number): boolean {
  return wageOfferInvalidReason(state, offer, cfg, now) === null;
}

/**
 * 小单奖金入口为什么不成立了：affordable 是降价了（22 点特价开始）、现在的金币已经够买，不用看广告；
 * priceUp 是涨价了（零点特价结束）或收藏变了，看完也不够买。成立时为 null
 */
export function wageOfferInvalidReason(
  state: GameState, offer: WageOffer, cfg: AdRemoteConfig, now: number,
): 'affordable' | 'priceUp' | null {
  // 只重判当初靠「看完正好够买」例外给出的小单（wishlistShortAfter 为 0）
  if (offer.amount >= cfg.wageMinAmount || offer.wishlistShortAfter !== 0) return null;
  const short = wishlistShortfall(state, now);
  if (short === 0) return 'affordable';
  return short !== null && short <= offer.amount ? null : 'priceUp';
}

/** 订单交货后是否给出奖金入口。看过材料广告的订单不再给 */
export function wageOffer(
  state: GameState,
  order: Order,
  cfg: AdRemoteConfig,
  now: number,
): WageOffer | null {
  if (state.orders.materialAdOrderIds.includes(order.id)) return null;
  if (isClaimed(state, `wage:order:${order.id}`)) return null;
  if (quotaBlock(state, 'wage', cfg, now)) return null;
  // 收藏的家具现在买不了（主题没开放、雪球亲密度不够）时不算收藏目标，不承诺「看完就够买」
  const short = wishlistShortfall(state, now);
  const after = short === null ? null : Math.max(0, short - order.wage);
  // 小单不出入口，除非翻倍后正好够买下收藏的家具
  if (order.wage < cfg.wageMinAmount && !(short !== null && short > 0 && after === 0)) return null;
  const furniture = short !== null ? state.home.wishlist : nearestFurniture(state, now);
  return {
    slot: 'wage',
    orderId: order.id,
    amount: order.wage,
    wishlistShortAfter: after,
    furniture,
    price: furniture ? priceNow(furniture, now) : null,
  };
}
