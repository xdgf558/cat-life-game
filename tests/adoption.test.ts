import { afterEach, describe, expect, it } from 'vitest';
import {
  addXp, balance, configureBalance, photoProgress, resetBalance, Game, interactStray, isRainyDay, loadSave, progressLevel, settleCats, settleStray, strayUnlocked,
  DEFAULT_AD_CONFIG, seededRng, type GameState,
} from '../src/core';
import { freshState } from './helpers';

const HOUR = 3_600_000;
const T = new Date(2026, 10, 16, 9, 0).getTime();

function atLevel(level: number, now = T): GameState {
  const s = freshState(now);
  addXp(s.cats.xiaoju, balance().cat.levelXp[level - 1]!);
  return s;
}
/** 找一个下雨 / 不下雨的日子 */
function dayKey(rainy: boolean): number {
  for (let d = 1; d <= 28; d++) {
    const k = 20261100 + d;
    if (isRainyDay(k) === rainy) return k;
  }
  throw new Error('no day');
}

afterEach(() => resetBalance());

describe('雪球：门口偶遇与收编', () => {
  it('6 级不来；7 级起第一次直接探头偷看，不吃篮子里的东西', () => {
    const six = atLevel(6);
    six.home.basket = { item: 'food_3' };
    expect(strayUnlocked(six)).toBe(false);
    expect(settleStray(six, T)).toBeNull();
    const s = atLevel(7);
    expect(progressLevel(s)).toBe(7);
    s.home.basket = { item: 'food_3' };
    expect(settleStray(s, T)).toEqual({ trust: 0, ate: null });
    expect(s.home.stray).toMatchObject({ trust: 0, present: true, ate: null });
    expect(s.home.basket).toEqual({ item: 'food_3' });
    // 已经在门口等着：不会重复来
    expect(settleStray(s, T + HOUR)).toBeNull();
  });

  it('新手教程里、门口没开时不来', () => {
    const s = atLevel(7);
    s.tutorialActive = true;
    expect(settleStray(s, T)).toBeNull();
  });

  it('点它一下信任 +1 后离开；4 小时内不会再来', () => {
    const s = atLevel(7);
    settleStray(s, T);
    expect(interactStray(s, T)).toEqual({ ok: true, trust: 1, ate: null, adopted: false, newPhotos: [], levelUps: [] });
    expect(s.home.stray).toMatchObject({ trust: 1, present: false, lastSeenAt: T });
    expect(interactStray(s, T)).toEqual({ ok: false, reason: 'notHere' });
    s.home.basket = { item: 'food_4' };
    expect(settleStray(s, T + 3 * HOUR)).toBeNull();
    expect(settleStray(s, T + 4 * HOUR)).toEqual({ trust: 1, ate: 'food_4' });
    expect(s.home.basket).toBeNull();
  });

  it('第 2～4 次要篮子里有食物：空篮子、放玩具都不来，玩具不会被吃', () => {
    const s = atLevel(7);
    s.dayKey = dayKey(false);
    s.home.stray = { trust: 2, lastSeenAt: T - 5 * HOUR, present: false, ate: null };
    expect(settleStray(s, T)).toBeNull();
    s.home.basket = { item: 'cloth_3', usesLeft: 3 };
    expect(settleStray(s, T)).toBeNull();
    expect(s.home.basket).toEqual({ item: 'cloth_3', usesLeft: 3 });
    s.home.basket = { item: 'food_5' };
    expect(settleStray(s, T)).toEqual({ trust: 2, ate: 'food_5' });
  });

  it('第 5 次：下雨天篮子空着也会自己来躲雨；点它就住进来，门口不再有流浪猫', () => {
    const s = atLevel(7);
    s.home.stray = { trust: 4, lastSeenAt: T - 5 * HOUR, present: false, ate: null };
    s.dayKey = dayKey(false);
    expect(settleStray(s, T)).toBeNull();
    s.dayKey = dayKey(true);
    expect(settleStray(s, T)).toEqual({ trust: 4, ate: null });
    const r = interactStray(s, T);
    // 住进来那一刻拍到「第一次进门」，记下日期，+5 亲密度
    expect(r).toEqual({ ok: true, trust: 5, ate: null, adopted: true, newPhotos: ['photo_xq_01'], levelUps: [] });
    expect(s.cats.xueqiu).toMatchObject({ id: 'xueqiu', level: 1, xp: balance().cat.xpFirstReaction });
    expect(s.diary.photos).toContain('photo_xq_01');
    expect(s.diary.photoDates.photo_xq_01).toBe(T);
    // 不算进原来那本日记的进度
    expect(photoProgress(s).got).toBe(0);
    expect(s.home.stray).toBeNull();
    expect(strayUnlocked(s)).toBe(false);
    expect(settleStray(s, T + 10 * HOUR)).toBeNull();
    // 解锁进度仍按小橘算
    expect(progressLevel(s)).toBe(7);
  });

  it('整个流程走 Game：回家时来、点它，最后住进来；事件依次发出', () => {
    // 这条只看雪球：小橘不出门（不然它会先揣走篮子里的食物）
    configureBalance({ outing: { baseChance: 0, basketChance: 0 } });
    const s = atLevel(7);
    s.home.lastVisitAt = T - 10 * 60_000;
    s.dayKey = dayKey(false);
    let now = T;
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const events: string[] = [];
    game.on((e) => {
      if (e.type === 'strayArrived' || e.type === 'strayMet') events.push(`${e.type}:${e.trust}${e.type === 'strayMet' && e.adopted ? ':adopted' : ''}`);
    });
    for (let i = 0; i < 5; i++) {
      s.home.basket = { item: 'food_3' };
      game.visitHome();
      expect(game.meetStray().ok, `第 ${i + 1} 次`).toBe(true);
      now += 5 * HOUR;
    }
    expect(events).toEqual([
      'strayArrived:0', 'strayMet:1', 'strayArrived:1', 'strayMet:2', 'strayArrived:2', 'strayMet:3',
      'strayArrived:3', 'strayMet:4', 'strayArrived:4', 'strayMet:5:adopted',
    ]);
    expect(s.cats.xueqiu).toBeDefined();
  });

  it('篮子谁先到谁拿走：小橘出门先揣走了篮子里的食物，雪球这次就不来', () => {
    configureBalance({ outing: { baseChance: 1, basketChance: 1 } });
    // 晴天下午回家，上午 10 点离开：小橘白天出得了门
    const k = dayKey(false);
    const now = new Date(Math.floor(k / 10000), (Math.floor(k / 100) % 100) - 1, k % 100, 16, 0).getTime();
    const s = atLevel(7, now - 6 * HOUR);
    s.home.stray = { trust: 2, lastSeenAt: now - 10 * HOUR, present: false, ate: null };
    s.home.basket = { item: 'food_3' };
    s.home.lastVisitAt = now - 6 * HOUR;
    s.cats.xiaoju.satiety = 95;
    s.cats.xiaoju.updatedAt = now - 6 * HOUR;
    s.home.awaySatiety = 95;
    s.home.awayMood = s.cats.xiaoju.mood;
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    expect(s.home.outing?.packedItem ?? s.home.pendingArrival?.packedItem).toBe('food_3');
    expect(s.home.stray).toMatchObject({ trust: 2, present: false });
  });

  it('住进来以后两只猫都照顾：雪球也会饿', () => {
    const s = atLevel(7);
    s.home.stray = { trust: 4, lastSeenAt: null, present: true, ate: 'food_3' };
    interactStray(s, T);
    settleCats(s, T + 24 * HOUR);
    expect(s.cats.xueqiu!.satiety).toBeLessThan(80);
    expect(s.cats.xiaoju.satiety).toBeLessThan(80);
  });
});

describe('雪球：存档', () => {
  it('v6 存档升到 v7：stray 为 null，猫只有小橘，其他数据不动', () => {
    const s = atLevel(7);
    const raw = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
    raw.version = 6;
    delete (raw.home as Record<string, unknown>).stray;
    const r = loadSave(JSON.stringify(raw), T);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBe(6);
    expect(r.state.home.stray).toBeNull();
    expect(Object.keys(r.state.cats)).toEqual(['xiaoju']);
    expect(r.state.cats.xiaoju.level).toBe(7);
  });

  it('读档清理：认识的雪球缺字段补齐，乱写的去掉；不认识的猫去掉；stray 字段改成合理值', () => {
    const s = atLevel(7);
    const raw = JSON.parse(JSON.stringify(s)) as Record<string, any>;
    raw.cats.xueqiu = { level: 2, xp: 20 };
    raw.cats.mimi = { level: 9 };
    let r = loadSave(JSON.stringify(raw), T);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(Object.keys(r.state.cats).sort()).toEqual(['xiaoju', 'xueqiu']);
    expect(r.state.cats.xueqiu).toMatchObject({ id: 'xueqiu', level: 2, xp: 20, satiety: 80, itemsTried: [] });
    // 入住了就没有门口的流浪猫
    raw.home.stray = { trust: 2, present: true };
    r = loadSave(JSON.stringify(raw), T);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.stray).toBeNull();

    raw.cats.xueqiu = 'oops';
    raw.home.stray = { trust: 99, lastSeenAt: 'x', present: 'yes', ate: 'cloth_3' };
    r = loadSave(JSON.stringify(raw), T);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.cats.xueqiu).toBeUndefined();
    expect(r.state.home.stray).toEqual({ trust: 4, lastSeenAt: null, present: false, ate: null });
    raw.home.stray = { trust: -3, lastSeenAt: T, present: true, ate: 'food_4' };
    r = loadSave(JSON.stringify(raw), T);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.stray).toEqual({ trust: 0, lastSeenAt: T, present: true, ate: 'food_4' });
  });
});
