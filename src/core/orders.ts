import { balance } from './config';
import { CUSTOMERS, furnitureDef, type CustomerId, type FurnitureId } from './content';
import { countOnBoard, takeFromBoard } from './board';
import { CHAINS, energyValue, itemId, type ItemId } from './items';
import { placeNewFurniture } from './layout';
import { chainUnlocked, roomUnlocked, unlockedCustomers } from './progression';
import { pick, randInt, type Rng } from './rng';
import { progressLevel, type GameState, type Order } from './state';
import { furnitureLock, priceNow } from './themes';
import { claimStory, weekendOrderFor, weekendWeek, type StoryUnlock } from './stories';


/** 工资 = 所需体力 × 2.5，取整到 5 金币，至少 5 */
export function wageFor(items: readonly ItemId[]): number {
  const energy = items.reduce((s, it) => s + energyValue(it), 0);
  const raw = energy * balance().orders.wagePerEnergy;
  return Math.max(balance().orders.wageRoundTo, Math.round(raw / balance().orders.wageRoundTo) * balance().orders.wageRoundTo);
}

export function generateOrder(state: GameState, rng: Rng): Order {
  const busy = new Set(state.orders.active.map((o) => o.customer));
  const all = unlockedCustomers(state);
  const free = all.filter((c) => !busy.has(c));
  const customer = pick(rng, free.length > 0 ? free : all);

  const chains = CHAINS.filter((c) => chainUnlocked(state, c));
  const count = randInt(rng, balance().orders.minItems, balance().orders.maxItems);
  const items: ItemId[] = [];
  const maxLevel = progressLevel(state) >= balance().orders.fullLevelFromCatLevel ? balance().orders.maxLevel : balance().orders.maxLevel - 1;
  for (let i = 0; i < count; i++) {
    items.push(itemId(pick(rng, chains), randInt(rng, balance().orders.minLevel, maxLevel)));
  }
  items.sort();
  return { id: `o${state.orders.nextId++}`, customer, items, wage: wageFor(items) };
}

/** 补满同时进行的订单 */
export function ensureOrders(state: GameState, rng: Rng): void {
  while (state.orders.active.length < balance().orders.activeCount) {
    state.orders.active.push(generateOrder(state, rng));
  }
}

export function findOrder(state: GameState, orderId: string): Order | undefined {
  return state.orders.active.find((o) => o.id === orderId);
}

/** 棋盘上的物品是否够交这张订单 */
export function canDeliver(state: GameState, order: Order): boolean {
  const have = countOnBoard(state);
  const need = new Map<ItemId, number>();
  for (const it of order.items) need.set(it, (need.get(it) ?? 0) + 1);
  for (const [it, n] of need) if ((have.get(it) ?? 0) < n) return false;
  return true;
}

/**
 * 订单里每一件物品棋盘上有没有（界面打勾用）。同一物品要两件时，棋盘上只有一件就只勾第一件
 */
export function orderItemsOnBoard(state: GameState, order: Order): boolean[] {
  const have = countOnBoard(state);
  return order.items.map((it) => {
    const n = have.get(it) ?? 0;
    if (n <= 0) return false;
    have.set(it, n - 1);
    return true;
  });
}

export type DeliverResult =
  | {
      ok: true;
      order: Order;
      wage: number;
      /** 本次交货解锁的顾客专属家具 */
      gift: FurnitureId | null;
      /** 刚好交满 10 / 20 / 35 / 50 单：要弹的顾客小故事（红包已经到账） */
      story: StoryUnlock | null;
      replacement: Order;
    }
  | { ok: false; reason: 'notFound' | 'missingItems' };

export function deliverOrder(state: GameState, orderId: string, rng: Rng): DeliverResult {
  const idx = state.orders.active.findIndex((o) => o.id === orderId);
  const order = state.orders.active[idx];
  if (!order) return { ok: false, reason: 'notFound' };
  if (!canDeliver(state, order)) return { ok: false, reason: 'missingItems' };

  for (const it of order.items) takeFromBoard(state, it);
  state.coins += order.wage;
  state.orders.completedTotal += 1;
  const gift = advanceCustomer(state, order.customer);
  const story = claimStory(state, order.customer);
  if (state.target?.orderId === order.id) state.target = null;

  state.orders.active.splice(idx, 1);
  const replacement = generateOrder(state, rng);
  state.orders.active.splice(idx, 0, replacement);
  return { ok: true, order, wage: order.wage, gift, story, replacement };
}

/* ---------- 周末邻里小委托 ---------- */

/**
 * 每次操作前调用（Game.run 里，跨天之后）：周末、7 级、这周没做时补上这周的委托（按周固定），
 * 其余时候收起。没做完就收起不扣任何东西
 */
export function syncWeekendOrder(state: GameState): void {
  const week = weekendWeek(state);
  if (week === null) {
    state.orders.weekendOrder = null;
    return;
  }
  if (state.orders.weekendOrder?.id !== `w${week}`) state.orders.weekendOrder = weekendOrderFor(state, week, wageFor);
}

export type WeekendDeliverResult =
  | { ok: true; order: Order; wage: number; gift: FurnitureId | null; story: StoryUnlock | null }
  | { ok: false; reason: 'notFound' | 'missingItems' };

/**
 * 交周末委托：算这位顾客的单数（可能送家具、弹小故事），这周不再出；不出订单奖金广告。
 * expectedId：玩家看到的那一单；委托已经换了（跨周）或收起了就不交
 */
export function deliverWeekendOrder(state: GameState, expectedId: string | null = null): WeekendDeliverResult {
  const order = state.orders.weekendOrder;
  if (!order || (expectedId !== null && order.id !== expectedId)) return { ok: false, reason: 'notFound' };
  if (!canDeliver(state, order)) return { ok: false, reason: 'missingItems' };
  for (const it of order.items) takeFromBoard(state, it);
  state.coins += order.wage;
  state.orders.completedTotal += 1;
  const gift = advanceCustomer(state, order.customer);
  const story = claimStory(state, order.customer);
  if (state.target?.orderId === order.id) state.target = null;
  state.orders.weekendOrder = null;
  state.orders.weekendDoneWeek = Number(order.id.slice(1));
  return { ok: true, order, wage: order.wage, gift, story };
}

/** 这位顾客的单数 +1：交满送礼时送家具（节日小委托也算） */
export function advanceCustomer(state: GameState, customer: CustomerId): FurnitureId | null {
  const p = (state.orders.customerProgress[customer] += 1);
  const def = CUSTOMERS.find((c) => c.id === customer)!;
  if (p >= balance().orders.giftEveryOrders && !state.home.furnitureOwned.includes(def.gift)) {
    state.home.furnitureOwned.push(def.gift);
    placeNewFurniture(state, def.gift);
    return def.gift;
  }
  return null;
}

/** 每天免费换掉 1 张订单。返回新订单，次数用完时返回 null */
export function rerollOrder(state: GameState, orderId: string, rng: Rng): Order | null {
  if (state.orders.rerollsUsedToday >= balance().orders.freeRerollsPerDay) return null;
  return replaceOrder(state, orderId, rng, () => (state.orders.rerollsUsedToday += 1));
}

/** 不检查次数地换单，供以后「看广告再换一张」使用 */
export function replaceOrder(
  state: GameState,
  orderId: string,
  rng: Rng,
  onReplaced?: () => void,
): Order | null {
  const idx = state.orders.active.findIndex((o) => o.id === orderId);
  if (idx === -1) return null;
  state.orders.active.splice(idx, 1);
  const fresh = generateOrder(state, rng);
  state.orders.active.splice(idx, 0, fresh);
  if (state.target?.orderId === orderId) state.target = null;
  onReplaced?.();
  return fresh;
}

/* ---------- 制作目标 ---------- */

export function setTarget(state: GameState, item: ItemId, orderId: string | null = null): void {
  state.target = { id: state.nextTargetId++, item, orderId };
}

export function clearTarget(state: GameState): void {
  state.target = null;
}

/* ---------- 家具店 ---------- */

export type BuyResult =
  | { ok: true; furniture: FurnitureId; price: number }
  | { ok: false; reason: 'notForSale' | 'owned' | 'roomLocked' | 'themeLocked' | 'xueqiuLevel' | 'notEnoughCoins' }
  /** 按下时看到的价格和现在不一样（例如零点前按下、零点后松手，夜间特价已经结束）：不买，告诉玩家现在的价格 */
  | { ok: false; reason: 'priceChanged'; price: number };

/**
 * now：用来算夜间特价（主题家具 22:00～24:00 有几件打六折）；不传就按原价。
 * quoted：玩家按下时看到的价格；给了就只按这个价格买，现在的价格不一样就不买（绝不多扣）
 */
export function buyFurniture(state: GameState, id: FurnitureId, now: number | null = null, quoted: number | null = null): BuyResult {
  const def = furnitureDef(id);
  if (def.price === null) return { ok: false, reason: 'notForSale' };
  if (state.home.furnitureOwned.includes(id)) return { ok: false, reason: 'owned' };
  const lock = furnitureLock(state, id);
  if (lock) return { ok: false, reason: lock.kind === 'theme' ? 'themeLocked' : lock.kind === 'xueqiu' ? 'xueqiuLevel' : 'roomLocked' };
  const price = now === null ? def.price : priceNow(id, now);
  if (quoted !== null && quoted !== price) return { ok: false, reason: 'priceChanged', price };
  if (state.coins < price) return { ok: false, reason: 'notEnoughCoins' };
  state.coins -= price;
  state.home.furnitureOwned.push(id);
  placeNewFurniture(state, id);
  if (state.home.wishlist === id) state.home.wishlist = null;
  return { ok: true, furniture: id, price };
}

/**
 * 收藏目标还差多少金币（按 now 时的价格，夜间特价按折后价）；没有收藏目标、或收藏的现在还买不了
 * （主题没开放、雪球亲密度不够、房间没开放）时为 null：奖金弹窗不拿它说「看完就够买」
 */
export function wishlistShortfall(state: GameState, now: number | null = null): number | null {
  const id = state.home.wishlist;
  if (!id || furnitureLock(state, id)) return null;
  const price = now === null ? furnitureDef(id).price ?? 0 : priceNow(id, now);
  return Math.max(0, price - state.coins);
}
