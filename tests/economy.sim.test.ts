/**
 * 经济自检（设计文档 2.7）：不看任何广告的玩家，
 * 也要能在第 1 天买到第一件家具、第 7 天日记过半。
 *
 * 用一个简单的机器人玩家模拟：每天早 8 点、午 1 点、晚 10 点各回访一次，每次用完一管体力，
 * 优先做订单，同时给小橘做没玩过的玩具和食物，有钱就买最便宜的家具。
 * 机器人比真人笨（不会规划合成），所以能通过说明数值留有余量。
 */
import { describe, expect, it } from 'vitest';
import {
  catOf,
  type Chain,
  FURNITURE,
  PHOTOS,
  bringHome,
  buyFurniture,
  canDeliver,
  chainUnlocked,
  deliverOrder,
  energyValue,
  ensureOrders,
  feed,
  isHungry,
  materialGap,
  moveItem,
  nextLevel,
  parseItem,
  pet,
  playWithToy,
  rollDay,
  seededRng,
  sellItem,
  settleEnergy,
  tapGenerator,
  visitHome,
  type GameState,
  type ItemId,
  type Rng,
  MINUTE,
} from '../src/core';
import { freshState } from './helpers';

const CAT_GOALS: ItemId[] = [
  'cloth_3', 'food_3', 'wood_3', 'cloth_4', 'food_4', 'wood_4', 'cloth_5', 'food_5', 'wood_5',
];

/**
 * 给小橘做什么（真实玩家的优先级）：
 * 先保证有饭吃、有玩具玩，再去做没试过的新东西。
 */
function catGoal(s: GameState): ItemId | null {
  if (s.home.food.length === 0 && catOf(s).satiety < 60 && chainUnlocked(s, 'food')) return 'food_4';
  if (s.home.toys.length === 0) return 'cloth_3';
  return (
    CAT_GOALS.find(
      (it) =>
        chainUnlocked(s, parseItem(it).chain) &&
        !catOf(s).itemsTried.includes(it) &&
        !s.home.toys.some((t) => t.item === it) &&
        !s.home.food.includes(it),
    ) ?? null
  );
}

function needCounts(s: GameState): Map<ItemId, number> {
  const m = new Map<ItemId, number>();
  const goals = [...s.orders.active.flatMap((o) => o.items)];
  const g = catGoal(s);
  if (g) goals.push(g);
  for (const it of goals) m.set(it, (m.get(it) ?? 0) + 1);
  return m;
}

function useCatStuff(s: GameState, now: number) {
  while (s.home.food.length > 0 && (isHungry(catOf(s)) || catOf(s).satiety < 60)) feed(s, 0, now);
  for (let i = s.home.food.length - 1; i >= 0; i--) {
    if (!catOf(s).itemsTried.includes(s.home.food[i]!)) feed(s, i, now);
  }
  // 每个玩具每次回家玩 2 次
  for (let i = s.home.toys.length - 1; i >= 0; i--) {
    playWithToy(s, i, now);
    if (s.home.toys[i]) playWithToy(s, i, now);
  }
}

/** 一次游玩：用完体力，交订单，给小橘用新东西，买家具 */
function session(s: GameState, now: number, rng: Rng, stats: Stats) {
  rollDay(s, now);
  ensureOrders(s, rng);
  settleEnergy(s, now);

  for (let guard = 0; guard < 2000; guard++) {
    // 1. 能交的订单先交
    const ready = s.orders.active.find((o) => canDeliver(s, o));
    if (ready) {
      const r = deliverOrder(s, ready.id, rng);
      if (r.ok) {
        stats.wages += r.wage;
        stats.orderEnergy += r.order.items.reduce((a, it) => a + energyValue(it), 0);
      }
      continue;
    }
    // 2. 做好的猫咪目标带回家
    const goal = catGoal(s);
    const gi = goal ? s.board.cells.indexOf(goal) : -1;
    if (gi !== -1) {
      bringHome(s, gi);
      stats.catEnergy += energyValue(goal!);
      continue;
    }
    // 3. 合成多余的低级物品
    const need = needCounts(s);
    const maxNeed = new Map<string, number>();
    for (const it of need.keys()) {
      const { chain, level } = parseItem(it);
      maxNeed.set(chain, Math.max(maxNeed.get(chain) ?? 0, level));
    }
    let merged = false;
    const cells = s.board.cells;
    for (let a = 0; a < cells.length && !merged; a++) {
      const it = cells[a];
      if (!it || !nextLevel(it)) continue;
      const { chain, level } = parseItem(it);
      if (level >= (maxNeed.get(chain) ?? 0)) continue;
      const count = cells.filter((c) => c === it).length;
      const surplus = count - (need.get(it) ?? 0);
      const up = nextLevel(it)!;
      const upMissing = cells.filter((c) => c === up).length < (need.get(up) ?? 0);
      // 有富余就合；或者高一级正缺、而手上有两个时也合
      if (!(surplus >= 2 || (count >= 2 && upMissing))) continue;
      const b = cells.findIndex((c, j) => j !== a && c === it);
      moveItem(s, a, b);
      merged = true;
    }
    if (merged) continue;
    // 4. 棋盘快满时卖掉没用的物品
    if (cells.filter((c) => c === null).length < 2) {
      const junk = cells
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c && !need.has(c))
        .sort((x, y) => energyValue(x.c!) - energyValue(y.c!))[0];
      if (junk) {
        sellItem(s, junk.i);
        continue;
      }
    }
    // 5. 去缺得最少的那条链取料
    let best: { chain: Chain; gap: number } | null = null;
    for (const [it, n] of need) {
      if (cells.filter((c) => c === it).length >= n) continue;
      const chain = parseItem(it).chain;
      if (!chainUnlocked(s, chain)) continue;
      // 缺口为 0 说明材料被别的订单占着，仍需取料
      const gap = Math.max(1, materialGap(s, it));
      if (!best || gap < best.gap) best = { chain, gap };
    }
    if (!best) break;
    if (!tapGenerator(s, best.chain, now, rng).ok) break;
    stats.taps += 1;
  }

  // 回家：用新东西，买最便宜买得起的家具
  visitHome(s, now + MINUTE, rng);
  pet(s, now + MINUTE);
  useCatStuff(s, now + MINUTE);
  const shop = FURNITURE.filter((f) => f.price !== null).sort((a, b) => a.price! - b.price!);
  for (const f of shop) if (buyFurniture(s, f.id).ok) stats.bought += 1;
}

interface Stats {
  wages: number;
  bought: number;
  taps: number;
  orderEnergy: number;
  catEnergy: number;
}

interface DayLog {
  day: number;
  wages: number;
  bought: number;
  gifts: number;
  photos: number;
  level: number;
  xp: number;
}

function simulate(days: number, seed: number) {
  const s = freshState(new Date(2026, 10, 16, 8, 0).getTime());
  const rng = seededRng(seed);
  const stats: Stats = { wages: 0, bought: 0, taps: 0, orderEnergy: 0, catEnergy: 0 };
  const log: DayLog[] = [];
  for (let d = 0; d < days; d++) {
    const wagesBefore = stats.wages;
    for (const h of [8, 13, 22]) session(s, new Date(2026, 10, 16 + d, h, 0).getTime(), rng, stats);
    log.push({
      day: d + 1,
      wages: stats.wages - wagesBefore,
      bought: stats.bought,
      gifts: s.home.furnitureOwned.length - stats.bought,
      photos: s.diary.photos.length,
      level: catOf(s).level,
      xp: catOf(s).xp,
    });
  }
  return { s, log, stats };
}

/** 不引入 Node 类型，避免 core 被意外允许使用 Node 接口 */
const g = globalThis as {
  process?: { env?: Record<string, string> };
  console?: { log(...args: unknown[]): void };
};
const SIM_LOG = Boolean(g.process?.env?.SIM_LOG);

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 第一次满足条件的是第几天，7 天内没满足返回 99 */
const firstDay = (log: DayLog[], ok: (d: DayLog) => boolean) => log.find(ok)?.day ?? 99;

/**
 * 节奏目标来自设计文档 2.6 与 2.7。机器人先保证小橘有饭有玩具，
 * 其余体力做订单，接近设计假设的「七成体力用于订单」。
 */
describe('经济自检：不看广告的玩家（20 个随机种子）', () => {
  const runs = Array.from({ length: 20 }, (_, i) => ({ seed: i + 1, ...simulate(7, i + 1) }));
  const day = (n: number) => runs.map((r) => r.log[n - 1]!);

  // SIM_LOG=1 npm test 时打印每天的数据，用于调数值
  if (SIM_LOG) {
    for (const r of runs) {
      g.console?.log(
        `seed ${r.seed}`,
        `订单用体力${r.stats.orderEnergy} 给猫${r.stats.catEnergy} 喂${catOf(r.s).feedCount} 玩${catOf(r.s).playCount} 饱腹${Math.round(catOf(r.s).satiety)}`,
        r.log
          .map((d) => `D${d.day} 工资${d.wages} 买${d.bought}送${d.gifts} 照片${d.photos} Lv${d.level}/${d.xp}`)
          .join(' | '),
      );
    }
  }

  it('第 1 天能买到第一件家具（窗边坐垫），但不会一下买好几件', () => {
    for (const d of day(1)) {
      expect(d.bought).toBeGreaterThanOrEqual(1);
      expect(d.bought).toBeLessThanOrEqual(2);
    }
  });

  it('首周买 6 至 8 件家具', () => {
    const bought = day(7).map((d) => d.bought);
    expect(mean(bought)).toBeGreaterThanOrEqual(6);
    expect(mean(bought)).toBeLessThanOrEqual(8);
    for (const b of bought) expect(b).toBeLessThanOrEqual(9);
  });

  it('第 7 天日记过半，但不会提前收集完', () => {
    const photos = day(7).map((d) => d.photos);
    expect(mean(photos)).toBeGreaterThanOrEqual(PHOTOS.length / 2);
    expect(mean(photos)).toBeLessThanOrEqual(PHOTOS.length * 0.7);
    for (const p of photos) expect(p).toBeGreaterThanOrEqual(15);
  });

  it('解锁节奏：第 1 天开放厨房链，木工链不早于第 3 天', () => {
    for (const r of runs) {
      expect(firstDay(r.log, (d) => d.level >= 2)).toBe(1);
      expect(firstDay(r.log, (d) => d.level >= 4)).toBeGreaterThanOrEqual(3);
    }
    const lv4 = runs.map((r) => firstDay(r.log, (d) => d.level >= 4));
    expect(mean(lv4)).toBeGreaterThanOrEqual(3.5);
  });

  it('顾客专属家具不早于第 3 天', () => {
    for (const r of runs) expect(firstDay(r.log, (d) => d.gifts > 0)).toBeGreaterThanOrEqual(3);
  });

  it('每日工资在 160 至 210 之间', () => {
    const wages = runs.flatMap((r) => r.log.map((d) => d.wages));
    expect(mean(wages)).toBeGreaterThanOrEqual(160);
    expect(mean(wages)).toBeLessThanOrEqual(210);
  });

  it('约四分之一以上的体力花在小橘身上（打工为了养猫）', () => {
    const order = runs.reduce((a, r) => a + r.stats.orderEnergy, 0);
    const cat = runs.reduce((a, r) => a + r.stats.catEnergy, 0);
    expect(cat / (order + cat)).toBeGreaterThanOrEqual(0.2);
  });

  it('不看广告也能一直养得起：小橘每天都有得吃有得玩', () => {
    for (const r of runs) {
      expect(catOf(r.s).feedCount).toBeGreaterThanOrEqual(7);
      expect(catOf(r.s).playCount).toBeGreaterThanOrEqual(14);
    }
  });
});
