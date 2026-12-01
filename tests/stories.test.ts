import { afterEach, describe, expect, it } from 'vitest';
import {
  addXp, balance, CUSTOMER_STORIES, DEFAULT_AD_CONFIG, deliverOrder, Game, isWeekendDay, loadSave, resetBalance, SAVE_VERSION,
  seededRng, serialize, storiesUnlocked, ordersToNextStory, wageFor, weekKeyOf, type GameEvent, type GameState, type ItemId,
} from '../src/core';
import { freshState, T0 } from './helpers';

afterEach(() => resetBalance());

const DAY = 86_400_000;
/** T0 是 2026-11-16 周一中午 */
const SAT = T0 + 5 * DAY;
const SUN = T0 + 6 * DAY;
const NEXT_MON = T0 + 7 * DAY;
const NEXT_SAT = T0 + 12 * DAY;

function state(level: number): GameState {
  const s = freshState(T0);
  if (level > 1) addXp(s.cats.xiaoju, balance().cat.levelXp[level - 1]!);
  return s;
}

function put(s: GameState, items: readonly ItemId[]) {
  s.board.cells.fill(null);
  items.forEach((it, i) => (s.board.cells[i] = it));
}

/** 交一张阿健的单（一件布球） */
function deliverAjian(s: GameState) {
  s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }];
  put(s, ['cloth_3']);
  const r = deliverOrder(s, 'o1', seededRng(1));
  if (!r.ok) throw new Error(r.reason);
  return r;
}

function game(s: GameState, at: { t: number }) {
  const events: GameEvent[] = [];
  const g = new Game(s, { now: () => at.t, rng: seededRng(3), adConfig: () => DEFAULT_AD_CONFIG });
  g.on((e) => events.push(e));
  return { g, events };
}

describe('顾客连载小故事（PR C2）', () => {
  it('3 位顾客各 4 段，都是 UX 文档里的原文', () => {
    expect(Object.values(CUSTOMER_STORIES).map((l) => l.length)).toEqual([4, 4, 4]);
    expect(CUSTOMER_STORIES.ajian[0]).toBe('你做的布球和木板手感越来越好了！昨天小橘来我店门口蹲了一下午，好像在监工。');
    expect(CUSTOMER_STORIES.petshop[3]).toContain('永久免单');
  });

  it('交满 10 / 20 / 35 / 50 单各弹一次；35 单送 150、50 单送 300 金币，其余不送', () => {
    const s = state(5);
    const got: [number, number][] = [];
    for (let n = 1; n <= 55; n++) {
      const before = s.coins;
      const r = deliverAjian(s);
      if (r.story) {
        got.push([r.story.milestone, r.story.bonusCoins]);
        expect(r.story.customer).toBe('ajian');
        expect(s.coins - before).toBe(10 + r.story.bonusCoins);
      } else expect(s.coins - before).toBe(10);
    }
    expect(got).toEqual([[10, 0], [20, 0], [35, 150], [50, 300]]);
    expect(s.orders.storiesSeen).toEqual(['ajian:10', 'ajian:20', 'ajian:35', 'ajian:50']);
    // 20 单的专属家具照旧只送一次
    expect(s.home.furnitureOwned.filter((f) => f === 'gift_ajian')).toHaveLength(1);
  });

  it('同一个节点不会弹第二次、红包不重发（例如单数被改回去再交）', () => {
    const s = state(5);
    s.orders.customerProgress.ajian = 34;
    expect(deliverAjian(s).story?.milestone).toBe(35);
    s.orders.customerProgress.ajian = 34;
    const before = s.coins;
    expect(deliverAjian(s).story).toBeNull();
    expect(s.coins - before).toBe(10);
  });

  it('能看几段、下一段还差几单', () => {
    const s = state(5);
    expect([storiesUnlocked(s, 'grandma'), ordersToNextStory(s, 'grandma')]).toEqual([0, 10]);
    s.orders.customerProgress.grandma = 36;
    expect([storiesUnlocked(s, 'grandma'), ordersToNextStory(s, 'grandma')]).toEqual([3, 14]);
    s.orders.customerProgress.grandma = 80;
    expect([storiesUnlocked(s, 'grandma'), ordersToNextStory(s, 'grandma')]).toEqual([4, null]);
  });

  it('Game 交货时派发 storyUnlocked', () => {
    const s = state(5);
    s.orders.customerProgress.ajian = 9;
    s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }];
    put(s, ['cloth_3']);
    const at = { t: T0 };
    const { g, events } = game(s, at);
    const r = g.deliverOrder('o1');
    expect(r.ok && r.story?.milestone).toBe(10);
    expect(events).toContainEqual({ type: 'storyUnlocked', story: { customer: 'ajian', milestone: 10, index: 0, bonusCoins: 0 } });
  });
});

describe('存档 v9 → v10', () => {
  function v9(edit: (raw: Record<string, unknown>) => void) {
    const raw = JSON.parse(serialize(state(8))) as Record<string, unknown>;
    raw.version = 9;
    const o = raw.orders as Record<string, unknown>;
    delete o.storiesSeen;
    delete o.weekendOrder;
    delete o.weekendDoneWeek;
    edit(raw);
    const r = loadSave(JSON.stringify(raw), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    return r;
  }

  it('老玩家已经交满的节点都算弹过：不连弹旧故事、不重复送家具；已经交满 35 单的红包补发；下一个节点照常弹', () => {
    const r = v9((raw) => {
      raw.coins = 40;
      const o = raw.orders as { customerProgress: Record<string, number> };
      o.customerProgress = { ajian: 37, grandma: 34, petshop: 3 };
      (raw.home as { furnitureOwned: string[] }).furnitureOwned.push('gift_ajian', 'gift_grandma');
    });
    expect(SAVE_VERSION).toBe(11);
    expect(r.migratedFrom).toBe(9);
    const s = r.state;
    expect(s.orders.storiesSeen).toEqual(['ajian:10', 'ajian:20', 'ajian:35', 'grandma:10', 'grandma:20']);
    expect(s.orders.weekendOrder).toBeNull();
    expect(s.orders.weekendDoneWeek).toBeNull();
    // 阿健交满过 35 单：补 150；奶奶 34 单还没到
    expect(s.coins).toBe(40 + 150);
    expect(s.orders.storyBackpay).toBe(150);
    // 阿健 38 单：没有故事
    expect(deliverAjian(s).story).toBeNull();
    // 奶奶 35 单：弹第 3 段、送 150
    s.orders.active = [{ id: 'o9', customer: 'grandma', items: ['food_3'], wage: 10 }];
    put(s, ['food_3']);
    const before = s.coins;
    const d = deliverOrder(s, 'o9', seededRng(1));
    expect(d.ok && d.story).toEqual({ customer: 'grandma', milestone: 35, index: 2, bonusCoins: 150 });
    expect(d.ok && d.gift).toBeNull();
    expect(s.coins - before).toBe(160);
  });

  it('PR #55 审查：完成周编号不是真实的周一（20261340、周二）时读档清掉，之后的周末照常出委托；真实的周一保留', () => {
    for (const [bad, kept] of [[20261340, null], [20261117, null], [20260231, null], [20261116, 20261116]] as const) {
      const raw = JSON.parse(serialize(state(8))) as Record<string, unknown>;
      (raw.orders as Record<string, unknown>).weekendDoneWeek = bad;
      (raw.orders as Record<string, unknown>).weekendOrder = { id: `w${bad}`, customer: 'ajian', items: ['cloth_4', 'wood_5'], wage: 100 };
      const r = loadSave(JSON.stringify(raw), T0);
      if (r.kind !== 'ok') throw new Error(r.kind);
      expect(r.state.orders.weekendDoneWeek, String(bad)).toBe(kept);
      expect(r.state.orders.weekendOrder?.id ?? null, String(bad)).toBe(kept === null ? null : `w${kept}`);
    }
    const raw = JSON.parse(serialize(state(8))) as Record<string, unknown>;
    (raw.orders as Record<string, unknown>).weekendDoneWeek = 20261340;
    const r = loadSave(JSON.stringify(raw), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    const { g } = game(r.state, { t: SAT });
    g.start();
    expect(r.state.orders.weekendOrder?.id).toBe('w20261116');
  });

  it('补发红包：交满 50 单的顾客补 150 + 300；三位都满 50 单补 1350；都没到 35 单不补', () => {
    const cases: [Record<string, number>, number][] = [
      [{ ajian: 60, grandma: 0, petshop: 50 }, 900],
      [{ ajian: 50, grandma: 99, petshop: 51 }, 1350],
      [{ ajian: 34, grandma: 20, petshop: 0 }, 0],
    ];
    for (const [progress, pay] of cases) {
      const r = v9((raw) => {
        raw.coins = 7;
        (raw.orders as { customerProgress: Record<string, number> }).customerProgress = progress as Record<string, number>;
      });
      expect(r.state.coins, JSON.stringify(progress)).toBe(7 + pay);
      expect(r.state.orders.storyBackpay).toBe(pay);
    }
  });

  it('补发只在 v9 → v10 升级时发一次：v10 存档读档不再补，坏掉的提示金额去掉', () => {
    const s = state(8);
    s.orders.customerProgress = { ajian: 60, grandma: 60, petshop: 60 };
    s.coins = 5;
    const r = loadSave(serialize(s), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.coins).toBe(5);
    expect(r.state.orders.storyBackpay).toBe(0);
    for (const bad of [-5, 1.5, 99999, 'x']) {
      const raw = JSON.parse(serialize(s)) as Record<string, unknown>;
      (raw.orders as Record<string, unknown>).storyBackpay = bad;
      const b = loadSave(JSON.stringify(raw), T0);
      if (b.kind !== 'ok') throw new Error(b.kind);
      expect(b.state.orders.storyBackpay, String(bad)).toBe(0);
    }
  });

  it('坏掉的小故事记录、周末委托读档时去掉', () => {
    const raw = JSON.parse(serialize(state(8))) as Record<string, unknown>;
    const o = raw.orders as Record<string, unknown>;
    o.storiesSeen = ['ajian:10', 'ajian:10', 'ajian:11', 'constructor:10', 3];
    o.weekendOrder = { id: 'w20261116', customer: 'nobody', items: ['cloth_4'], wage: 50 };
    o.weekendDoneWeek = 'x';
    const r = loadSave(JSON.stringify(raw), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.orders.storiesSeen).toEqual(['ajian:10']);
    expect(r.state.orders.weekendOrder).toBeNull();
    expect(r.state.orders.weekendDoneWeek).toBeNull();
  });
});

describe('周末邻里小委托（PR C2）', () => {
  it('周编号是那周周一；周六、周日是周末', () => {
    expect([20261116, 20261121, 20261122].map(weekKeyOf)).toEqual([20261116, 20261116, 20261116]);
    expect(weekKeyOf(20261123)).toBe(20261123);
    expect(weekKeyOf(20270103)).toBe(20261228);
    expect([20261120, 20261121, 20261122, 20261123].map(isWeekendDay)).toEqual([false, true, true, false]);
  });

  it('周六 7 级出 1 单：2 件四到五级物品，工资 = 标准工资 × 1.6 取整到 5；不占普通 3 张订单', () => {
    const s = state(7);
    const at = { t: SAT };
    const { g } = game(s, at);
    g.start();
    const w = s.orders.weekendOrder!;
    expect(w.id).toBe('w20261116');
    expect(w.items).toHaveLength(2);
    for (const it of w.items) expect(Number(it.split('_')[1])).toBeGreaterThanOrEqual(4);
    expect(w.wage).toBe(Math.round((wageFor(w.items) * 1.6) / 5) * 5);
    expect(s.orders.active).toHaveLength(3);
    // 周日再打开还是这一单
    at.t = SUN;
    g.start();
    expect(s.orders.weekendOrder).toEqual(w);
  });

  it('6 级、工作日、教程没结束时没有周末委托', () => {
    const low = state(6);
    game(low, { t: SAT }).g.start();
    expect(low.orders.weekendOrder).toBeNull();
    const weekday = state(7);
    game(weekday, { t: T0 + 4 * DAY }).g.start();
    expect(weekday.orders.weekendOrder).toBeNull();
    const tut = state(7);
    tut.tutorialActive = true;
    game(tut, { t: SAT }).g.start();
    expect(tut.orders.weekendOrder).toBeNull();
  });

  it('交了：工资到账、算顾客单数、这周末不再出；下周六出新的一单。不出订单奖金广告', () => {
    const s = state(7);
    const at = { t: SAT };
    const { g, events } = game(s, at);
    g.start();
    const w = s.orders.weekendOrder!;
    put(s, w.items);
    const coins = s.coins;
    const progress = s.orders.customerProgress[w.customer];
    const r = g.deliverWeekendOrder();
    expect(r.ok).toBe(true);
    expect(r).not.toHaveProperty('bonusOffer');
    expect(events.some((e) => e.type === 'adOffered')).toBe(false);
    expect(s.coins - coins).toBe(w.wage);
    expect(s.orders.customerProgress[w.customer]).toBe(progress + 1);
    expect(s.orders.weekendDoneWeek).toBe(20261116);
    expect(s.orders.weekendOrder).toBeNull();
    at.t = SUN;
    g.start();
    expect(s.orders.weekendOrder).toBeNull();
    at.t = NEXT_SAT;
    g.start();
    expect(s.orders.weekendOrder?.id).toBe('w20261123');
  });

  it('PR #55 审查：跨周后按旧的那一单交（玩家看到的是上周的委托）：不交、不扣材料、新一周不算做完', () => {
    const s = state(7);
    const at = { t: SAT };
    const { g } = game(s, at);
    g.start();
    const old = s.orders.weekendOrder!;
    at.t = NEXT_SAT;
    g.start();
    const fresh = s.orders.weekendOrder!;
    expect(fresh.id).not.toBe(old.id);
    put(s, fresh.items);
    const board = [...s.board.cells];
    const coins = s.coins;
    expect(g.deliverWeekendOrder(old.id)).toEqual({ ok: false, reason: 'notFound' });
    expect(s.board.cells).toEqual(board);
    expect(s.coins).toBe(coins);
    expect(s.orders.weekendDoneWeek).toBeNull();
    expect(s.orders.weekendOrder).toEqual(fresh);
    // 按看到的新一单交就可以
    expect(g.deliverWeekendOrder(fresh.id).ok).toBe(true);
  });

  it('东西不齐交不了', () => {
    const s = state(7);
    const { g } = game(s, { t: SAT });
    g.start();
    s.board.cells.fill(null);
    expect(g.deliverWeekendOrder()).toEqual({ ok: false, reason: 'missingItems' });
  });

  it('没做完：周一自然收起，不扣金币、不扣亲密度', () => {
    const s = state(7);
    const at = { t: SAT };
    const { g } = game(s, at);
    g.start();
    expect(s.orders.weekendOrder).not.toBeNull();
    const coins = s.coins;
    const xp = s.cats.xiaoju.xp;
    at.t = NEXT_MON;
    g.start();
    expect(s.orders.weekendOrder).toBeNull();
    expect(s.orders.weekendDoneWeek).toBeNull();
    expect(s.coins).toBe(coins);
    expect(s.cats.xiaoju.xp).toBe(xp);
  });

  it('周末交满节点也弹小故事', () => {
    const s = state(7);
    const { g } = game(s, { t: SAT });
    g.start();
    const w = s.orders.weekendOrder!;
    s.orders.customerProgress[w.customer] = 9;
    put(s, w.items);
    const r = g.deliverWeekendOrder();
    expect(r.ok && r.story?.milestone).toBe(10);
  });
});
