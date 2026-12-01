import { afterEach, describe, expect, it } from 'vitest';
import {
  addXp, ALL_ITEMS, balance, bringHome, chainUnlocked, energyValue, generateOrder, itemName, loadSave, moveItem, outingRng,
  packBasket, resetBalance, SAVE_VERSION, seededRng, serialize, spotFor, tapGenerator, unlocksAt, wageFor, type GameState,
} from '../src/core';
import { freshState, T0 } from './helpers';

afterEach(() => resetBalance());

/** 小橘 level 级 */
function state(level: number): GameState {
  const s = freshState(T0);
  if (level > 1) addXp(s.cats.xiaoju, balance().cat.levelXp[level - 1]!);
  return s;
}

describe('花草园艺链：8 级开放', () => {
  it('5 级物品的名字；园艺和阳台一起在 8 级开放（升级提示一起说）', () => {
    expect([1, 2, 3, 4, 5].map((l) => itemName(`garden_${l}` as 'garden_1'))).toEqual(['花草种子', '嫩绿小芽', '薄荷小盆栽', '干花小香包', '阳光小花束']);
    expect(energyValue('garden_5')).toBe(16);
    expect(ALL_ITEMS).toHaveLength(20);
    expect(unlocksAt(8)).toEqual(expect.arrayContaining([{ level: 8, kind: 'chain', id: 'garden' }, { level: 8, kind: 'room', id: 'balcony' }]));
  });

  it('7 级点不了小花盆架、订单里没有园艺物品；8 级取出花草种子，两个合成嫩绿小芽', () => {
    const s7 = state(7);
    expect(chainUnlocked(s7, 'garden')).toBe(false);
    expect(tapGenerator(s7, 'garden', T0, seededRng(1))).toEqual({ ok: false, reason: 'locked' });
    for (let i = 0; i < 200; i++) expect(generateOrder(s7, seededRng(i)).items.some((it) => it.startsWith('garden_'))).toBe(false);
    const s = state(8);
    s.board.cells.fill(null);
    // 第一个随机数 0.99：不会直接出 2 级
    const a = tapGenerator(s, 'garden', T0, seededRng(5));
    const b = tapGenerator(s, 'garden', T0, seededRng(5));
    expect(a.ok && a.item).toBe('garden_1');
    expect(b.ok && b.item).toBe('garden_1');
    const from = s.board.cells.indexOf('garden_1');
    const to = s.board.cells.lastIndexOf('garden_1');
    expect(moveItem(s, from, to).kind).toBe('merged');
    expect(s.board.cells[to]).toBe('garden_2');
  });

  it('8 级后订单会要园艺物品（三到五级），工资照常按体力算', () => {
    const s = state(8);
    const garden = Array.from({ length: 300 }, (_, i) => generateOrder(s, seededRng(i))).filter((o) => o.items.some((it) => it.startsWith('garden_')));
    expect(garden.length).toBeGreaterThan(60);
    for (const o of garden) {
      for (const it of o.items) expect(Number(it.split('_')[1])).toBeGreaterThanOrEqual(3);
      expect(o.wage).toBe(wageFor(o.items));
    }
  });

  it('三级以上带回家当玩具（薄荷小盆栽、干花香包、阳光花束都能逗猫）；能放进门口小篮子', () => {
    const s = state(8);
    s.board.cells.fill(null);
    s.board.cells[0] = 'garden_3';
    s.board.cells[1] = 'garden_4';
    s.board.cells[2] = 'garden_2';
    expect(bringHome(s, 0).ok).toBe(true);
    expect(bringHome(s, 1).ok).toBe(true);
    expect(bringHome(s, 2)).toEqual({ ok: false, reason: 'levelTooLow' });
    expect(s.home.toys.map((t) => t.item)).toEqual(['garden_3', 'garden_4']);
    expect(s.home.food).toEqual([]);
    expect(packBasket(s, 'toy', 1)).toEqual({ ok: true, item: 'garden_4' });
  });

  it('篮子里放园艺物品，小橘出门一定去花坛（不消耗随机数，之后抽的藏品顺序不变）', () => {
    const s = state(8);
    for (let i = 0; i < 20; i++) {
      const rng = outingRng(s, i);
      expect(spotFor('garden_4', rng)).toBe('garden');
      expect(rng.next()).toBe(outingRng(s, i).next());
    }
  });
});

describe('存档 v8 → v9', () => {
  it('v8 存档升级到 v9，内容不变；棋盘、玩具、篮子里的园艺物品存档往返不丢', () => {
    const s = state(8);
    s.board.cells[3] = 'garden_2';
    s.home.toys.push({ item: 'garden_3', usesLeft: 3 });
    s.home.basket = { item: 'garden_4', source: 'toy', usesLeft: 3 } as unknown as GameState['home']['basket'];
    const raw = JSON.parse(serialize(s)) as Record<string, unknown>;
    raw.version = 8;
    const r = loadSave(JSON.stringify(raw), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(SAVE_VERSION).toBe(11);
    expect(r.migratedFrom).toBe(8);
    expect(r.state.board.cells[3]).toBe('garden_2');
    expect(r.state.home.toys).toContainEqual({ item: 'garden_3', usesLeft: 3 });
    expect(r.state.home.basket?.item).toBe('garden_4');
  });

  it('更新版本的存档（v12）不读，提示更新', () => {
    const raw = JSON.parse(serialize(state(8))) as Record<string, unknown>;
    raw.version = 12;
    expect(loadSave(JSON.stringify(raw), T0)).toEqual({ kind: 'tooNew', version: 12 });
  });
});

describe('图片没到时的占位（PR #54 审查）', () => {
  it('20 件物品的短名互不相同、最多 3 个字；4 个生成器的占位字也不同', async () => {
    const { GENERATOR_SHORT, itemShortName } = await import('../src/render/itemIcon');
    const shorts = ALL_ITEMS.map(itemShortName);
    expect(new Set(shorts).size).toBe(ALL_ITEMS.length);
    for (const s of shorts) expect([...s].length).toBeLessThanOrEqual(3);
    expect(new Set(Object.values(GENERATOR_SHORT)).size).toBe(4);
  });
});
