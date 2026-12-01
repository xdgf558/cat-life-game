import { afterEach, describe, expect, it } from 'vitest';
import {
  addXp, balance, configureBalance, NEIGHBOR_NOTES, pickNeighborNote, treasureCount, treasureTimes, dailyCandidates, dayKeyOf, DEFAULT_AD_CONFIG, isRainyDay, PHOTOS, feed, Game, isCatOut, loadSave, packBasket, pet, pickTreasure,
  playWithToy, recallCat, resetBalance, rollDay, SAVE_VERSION, seededRng, sequenceRng, TREASURE_IDS, TREASURES,
  unpackBasket, visitHome, type GameState, type Rng,
} from '../src/core';
import { TREASURE_IMAGE_IDS } from '../src/render/assetList';
import { freshState } from './helpers';

const MIN = 60_000;
const HOUR = 60 * MIN;
afterEach(() => resetBalance());

/** 某天几点（白天、不下雨与否不影响外出） */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, 16 + day, hour, minute).getTime();

/** 6 级、教程结束、吃饱的存档；上次回家在 lastVisit */
function level6(lastVisit: number): GameState {
  const s = freshState(at(0, 8));
  addXp(s.cats.xiaoju, balance().cat.levelXp[5]!);
  s.cats.xiaoju.satiety = 90;
  s.cats.xiaoju.updatedAt = lastVisit;
  s.home.lastVisitAt = lastVisit;
  s.dayKey = Number(new Date(lastVisit).toISOString().slice(0, 10).replace(/-/g, ''));
  rollDay(s, lastVisit);
  return s;
}
/** 记下用了几次随机数 */
function counting(seed = 7): Rng & { calls: number } {
  const r = seededRng(seed);
  const c = { calls: 0, next: () => (c.calls++, r.next()) };
  return c;
}
/** 一定会出门（概率 1）、在外面一定待 2 小时以上。configureBalance 每次都在默认数值上覆盖，其他要改的一起传 */
const alwaysOut = (outing: Record<string, number> = {}) =>
  configureBalance({ outing: { baseChance: 1, basketChance: 1, minDurationMs: 120 * MIN, maxDurationMs: 180 * MIN, ...outing } });

describe('外出：存档 v6', () => {
  it('v5 存档升级到 v6：空篮子、在家、空藏宝盒、今天没出过门', () => {
    const v5 = freshState() as unknown as Record<string, unknown> & { home: Record<string, unknown> };
    v5.version = 5;
    for (const k of ['basket', 'outing', 'pendingArrival', 'treasures', 'outingsToday', 'recallUsedToday']) delete v5.home[k];
    const r = loadSave(JSON.stringify(v5), at(0, 10));
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBe(5);
    expect(r.state.version).toBe(SAVE_VERSION);
    expect(r.state.home).toMatchObject({ basket: null, outing: null, pendingArrival: null, treasures: {}, outingsToday: 0, recallUsedToday: false });
  });

  it('读档清理：不认识的藏品、2 级的篮子、坏掉的外出状态都去掉；次数坏了的藏品补成 1 次', () => {
    const s = freshState();
    (s.home as unknown as Record<string, unknown>).treasures = { tr_ginkgo: { count: 2, firstAt: at(0, 9) }, tr_dragon: { count: 1, firstAt: 1 }, tr_clover: { count: 0 } };
    (s.home as unknown as Record<string, unknown>).basket = { item: 'food_2' };
    (s.home as unknown as Record<string, unknown>).outing = { departAt: 'x', returnAt: 5, packedItem: null, spot: 'moon' };
    const r = loadSave(JSON.stringify(s), at(0, 10));
    if (r.kind !== 'ok') throw new Error(r.kind);
    // 不认识的藏品去掉；有记录但次数坏了（0）的按叼回过 1 次保留（第四轮复审：不能让已收集的藏品丢掉）
    expect(r.state.home.treasures).toEqual({
      tr_ginkgo: { count: 2, firstAt: at(0, 9), lastAt: at(0, 9) },
      tr_clover: { count: 1, firstAt: 0, lastAt: 0 },
    });
    expect(r.state.home.basket).toBeNull();
    expect(r.state.home.outing).toBeNull();
  });

  it('18 件藏品：规则层和资源清单一致', () => {
    expect(TREASURE_IDS).toHaveLength(18);
    expect([...TREASURE_IMAGE_IDS]).toEqual([...TREASURE_IDS]);
    expect(TREASURES.filter((t) => t.rarity === 'legend').map((t) => t.id)).toEqual(['tr_seashell']);
  });
});

describe('外出：什么时候溜出门', () => {
  it('5 级、教程中不出门；6 级才可能', () => {
    alwaysOut();
    const low = level6(at(0, 8));
    low.cats.xiaoju.level = 5;
    low.cats.xiaoju.xp = balance().cat.levelXp[4]!;
    expect(visitHome(low, at(0, 12), seededRng(1)).outing.departed).toBeNull();
    const tut = level6(at(0, 8));
    tut.tutorialActive = true;
    expect(visitHome(tut, at(0, 12), seededRng(1)).outing.departed).toBeNull();
    expect(visitHome(level6(at(0, 8)), at(0, 12), seededRng(1)).outing.departed).not.toBeNull();
  });

  it('离开不到 90 分钟、出门时刻在深夜、出门那会儿饿着都不出门（按出门时刻判断，不按回家时刻）', () => {
    alwaysOut();
    expect(visitHome(level6(at(0, 10)), at(0, 11, 20), seededRng(1)).outing.departed).toBeNull();
    // 21:30 离开：出门时刻 22:54 是深夜
    expect(visitHome(level6(at(0, 21, 30)), at(1, 1), seededRng(1)).outing.departed).toBeNull();
    // 19:00 离开、23:00 回家：出门时刻 20:30 不是深夜，照样出门
    expect(visitHome(level6(at(0, 19)), at(0, 23), seededRng(1)).outing.departed).not.toBeNull();
    const hungry = level6(at(0, 8));
    hungry.cats.xiaoju.satiety = 5;
    expect(visitHome(hungry, at(0, 12), seededRng(1)).outing.departed).toBeNull();
  });

  it('刚好碰上它在外面：空房（isCatOut），不能摸、喂、玩；不抽日常瞬间、不拍照', () => {
    alwaysOut();
    const s = level6(at(0, 10));
    s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    s.home.food = ['food_3'];
    const now = at(0, 11, 45); // 离开 105 分钟：出门在 10:42，至少 2 小时后才回
    const v = visitHome(s, now, seededRng(1));
    expect(v.outing.departed).not.toBeNull();
    expect(v.outing.out).toBe(true);
    expect(isCatOut(s, now)).toBe(true);
    expect(v.offlineNote).toBeNull();
    expect(v.cats[0]!.newPhotos).toEqual([]);
    expect(pet(s, now)).toEqual({ ok: false, reason: 'outing' });
    expect(feed(s, 0, now)).toEqual({ ok: false, reason: 'outing' });
    expect(playWithToy(s, 0, now)).toEqual({ ok: false, reason: 'outing' });
  });

  it('离开很久：直接按「已经自己回来了」结算，叼回的东西已经在藏宝盒里，不让人扑空', () => {
    alwaysOut();
    const s = level6(at(0, 8));
    const v = visitHome(s, at(0, 18), seededRng(1));
    expect(v.outing.departed).not.toBeNull();
    expect(v.outing.arrived).not.toBeNull();
    expect(v.outing.out).toBe(false);
    expect(s.home.outing).toBeNull();
    const a = s.home.pendingArrival!;
    expect(a.isNewTreasure).toBe(true);
    expect(s.home.treasures[a.treasure]).toEqual({ count: 1, firstAt: a.returnedAt, lastAt: a.returnedAt });
  });

  it('一天最多出门 2 次，按出门那天计数（新的一天单独计）；有礼物没打开时不会再出门', () => {
    alwaysOut();
    const s = level6(at(0, 6));
    visitHome(s, at(0, 11), seededRng(1));
    expect(s.home.outingsToday).toBe(1);
    s.home.pendingArrival = null;
    visitHome(s, at(0, 16), seededRng(1));
    expect(s.home.outingsToday).toBe(2);
    s.home.pendingArrival = null;
    visitHome(s, at(0, 21), seededRng(1));
    expect(s.home.outingsToday).toBe(2);
    rollDay(s, at(1, 8));
    // 隔了一夜饿了就不出门：先喂饱
    s.cats.xiaoju.satiety = 90;
    s.cats.xiaoju.updatedAt = at(1, 8);
    s.home.lastVisitAt = at(1, 8);
    s.home.awaySatiety = 90;
    visitHome(s, at(1, 12), seededRng(1));
    expect(s.home.outingsDay).toBe(Number(`2026111${7}`));
    expect(s.home.outingsToday).toBe(1);
    // 礼物还没打开：不再出门，礼物一直在
    visitHome(s, at(1, 17), seededRng(1));
    expect(s.home.outingsToday).toBe(1);
    expect(s.home.pendingArrival).not.toBeNull();
  });

  it('礼物永不过期：7 天后回家还在', () => {
    alwaysOut();
    const s = level6(at(0, 8));
    visitHome(s, at(0, 18), seededRng(1));
    const a = s.home.pendingArrival;
    for (let d = 1; d <= 7; d++) {
      rollDay(s, at(d, 12));
      visitHome(s, at(d, 12), seededRng(d));
    }
    expect(s.home.pendingArrival).toEqual(a);
  });

  it('外出不会饿：出门那段时间饱腹不变，只算在家的时间', () => {
    alwaysOut();
    const s = level6(at(0, 8));
    const stay = level6(at(0, 8));
    alwaysOut({ minLevel: 99 });
    visitHome(stay, at(0, 18), seededRng(1));
    alwaysOut();
    visitHome(s, at(0, 18), seededRng(1));
    expect(s.home.pendingArrival).not.toBeNull();
    expect(s.cats.xiaoju.satiety).toBeGreaterThan(stay.cats.xiaoju.satiety + 5);
  });

  it('Game 里也一样：出门前吃饱就会出门（不用回家时的饱腹判断）；出门那段时间不算饿', () => {
    alwaysOut();
    const s = level6(at(0, 8));
    const stay = level6(at(0, 8));
    const now = at(0, 17);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    expect(s.home.pendingArrival).not.toBeNull();
    alwaysOut({ minLevel: 99 });
    new Game(stay, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG }).visitHome();
    expect(s.cats.xiaoju.satiety).toBeGreaterThan(stay.cats.xiaoju.satiety + 5);
    // 之后的指令开头结算也不会把出门那段补扣回来
    const after = s.cats.xiaoju.satiety;
    game.pet();
    expect(s.cats.xiaoju.satiety).toBeCloseTo(after, 5);
  });

  it('外出用单独的随机数：出没出门，玩法的随机数都用同样多次', () => {
    alwaysOut();
    const a = counting();
    visitHome(level6(at(0, 8)), at(0, 18), a);
    alwaysOut({ minLevel: 99 });
    const b = counting();
    visitHome(level6(at(0, 8)), at(0, 18), b);
    expect(a.calls).toBe(b.calls);
  });
});

describe('门口小篮子', () => {
  it('只能放 3～5 级；玩具取回时剩余次数不变（不刷次数）；换一件时旧的自动放回', () => {
    const s = level6(at(0, 8));
    s.home.food = ['food_2', 'food_3'];
    s.home.toys = [{ item: 'cloth_4', usesLeft: 1 }];
    expect(packBasket(s, 'food', 0)).toEqual({ ok: false, reason: 'tooLow' });
    expect(packBasket(s, 'toy', 0)).toEqual({ ok: true, item: 'cloth_4' });
    expect(s.home.toys).toEqual([]);
    expect(unpackBasket(s)).toEqual({ ok: true, item: 'cloth_4' });
    expect(s.home.toys).toEqual([{ item: 'cloth_4', usesLeft: 1 }]);
    packBasket(s, 'toy', 0);
    expect(packBasket(s, 'food', 1)).toEqual({ ok: true, item: 'food_3' });
    expect(s.home.basket).toEqual({ item: 'food_3' });
    expect(s.home.toys).toEqual([{ item: 'cloth_4', usesLeft: 1 }]);
    expect(s.home.food).toEqual(['food_2']);
  });

  it('5 级时还不能放；出门时揣走篮子里的东西', () => {
    const low = level6(at(0, 8));
    low.cats.xiaoju.level = 5;
    low.home.food = ['food_3'];
    expect(packBasket(low, 'food', 0)).toEqual({ ok: false, reason: 'locked' });
    alwaysOut();
    const s = level6(at(0, 8));
    s.home.food = ['food_4'];
    packBasket(s, 'food', 0);
    visitHome(s, at(0, 18), seededRng(1));
    expect(s.home.basket).toBeNull();
    expect(s.home.pendingArrival!.packedItem).toBe('food_4');
  });

  it('传说级小白贝只有篮子里放了 4～5 级的东西才可能叼回', () => {
    const draws = (packed: 'food_3' | 'food_5' | null) => new Set(Array.from({ length: 300 }, (_, i) => pickTreasure('garden', packed, sequenceRng([i / 300]))));
    expect(draws(null).has('tr_seashell')).toBe(false);
    expect(draws('food_3').has('tr_seashell')).toBe(false);
    expect(draws('food_5').has('tr_seashell')).toBe(true);
  });
});

describe('叼回来的东西', () => {
  it('重复叼回：次数 +1、第一次的日期不变、心情 +5；硬币给 5 金币', () => {
    alwaysOut();
    const s = level6(at(0, 6));
    visitHome(s, at(0, 16), seededRng(1));
    const first = s.home.pendingArrival!;
    s.home.pendingArrival = null;
    s.home.treasures = { [first.treasure]: { count: 3, firstAt: 123 } };
    s.home.outingsToday = 0;
    const mood = s.cats.xiaoju.mood;
    // 把离家时刻拨回早上：离家时的饱腹、心情和小橘的状态也要一起拨回早上（不能沿用下午的饱腹）
    s.home.lastVisitAt = at(0, 6);
    s.cats.xiaoju.satiety = 90;
    s.cats.xiaoju.updatedAt = at(0, 6);
    s.home.awaySatiety = 90;
    s.home.awayMood = s.cats.xiaoju.mood;
    visitHome(s, at(0, 16), seededRng(1));
    const again = s.home.pendingArrival!;
    expect(again.treasure).toBe(first.treasure);
    expect(again).toMatchObject({ isNewTreasure: false, count: 4, bonusMood: 5 });
    // 第一次的日期不变，最近一次叼回记成这次
    expect(s.home.treasures[first.treasure]).toEqual({ count: 4, firstAt: 123, lastAt: again.returnedAt });
    expect(s.cats.xiaoju.mood).toBeGreaterThanOrEqual(Math.min(100, mood));
  });

  it('捡到硬币：+5 金币', () => {
    alwaysOut();
    for (let seed = 0; seed < 400; seed++) {
      const s = level6(at(0, 6) + seed * 1000);
      const coins = s.coins;
      visitHome(s, at(0, 16), seededRng(1));
      if (s.home.pendingArrival?.treasure !== 'tr_coin') continue;
      expect(s.coins).toBe(coins + 5);
      expect(s.home.pendingArrival.bonusCoins).toBe(5);
      return;
    }
    throw new Error('400 次都没叼回硬币');
  });
});

describe('摇摇零食袋', () => {
  it('在外面时叫回来：马上在家、没有礼物、揣走的不退；同一天第二次不行，跨天又能用', () => {
    alwaysOut();
    const s = level6(at(0, 10));
    s.home.food = ['food_3'];
    packBasket(s, 'food', 0);
    const now = at(0, 11, 45);
    visitHome(s, now, seededRng(1));
    expect(isCatOut(s, now)).toBe(true);
    expect(recallCat(s, now)).toEqual({ ok: true });
    expect(isCatOut(s, now)).toBe(false);
    expect(s.home.pendingArrival).toBeNull();
    expect(s.home.basket).toBeNull();
    expect(s.home.food).toEqual([]);
    expect(recallCat(s, now)).toEqual({ ok: false, reason: 'notOut' });
    s.home.outing = { departAt: now, returnAt: now + HOUR, packedItem: null, spot: 'garden' };
    expect(recallCat(s, now + MIN)).toEqual({ ok: false, reason: 'usedToday' });
    rollDay(s, at(1, 9));
    expect(recallCat(s, now + MIN)).toEqual({ ok: true });
  });

  it('Game：叫回后能摸；打开礼物时顺便拍到的照片这时才弹出', () => {
    alwaysOut();
    const s = level6(at(0, 10));
    let now = at(0, 11, 45);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const events: string[] = [];
    const photos: string[] = [];
    game.on((e) => {
      events.push(e.type);
      if (e.type === 'photoTaken') photos.push(e.photo);
    });
    game.visitHome();
    expect(events).toContain('catDeparted');
    expect(game.pet()).toEqual({ ok: false, reason: 'outing' });
    expect(game.recallCat()).toEqual({ ok: true });
    expect(events).toContain('catRecalled');
    expect(game.pet().ok).toBe(true);
    // 第二天：离开很久，直接回来了；顺便拍照的概率调成 1
    alwaysOut({ bonusPhotoChance: 1, bonusPhotoChanceHigh: 1 });
    now = at(1, 18);
    s.home.lastVisitAt = at(1, 8);
    events.length = 0;
    game.visitHome();
    expect(events).toContain('catReturned');
    const a = s.home.pendingArrival!;
    expect(a.bonusPhoto).not.toBeNull();
    expect(s.diary.photos).toContain(a.bonusPhoto);
    // 回家时可能照常拍到别的日常瞬间；顺便拍到的这张要等打开礼物才弹出
    expect(photos).not.toContain(a.bonusPhoto);
    game.claimArrival();
    expect(s.home.pendingArrival).toBeNull();
    expect(photos.filter((p) => p === a.bonusPhoto)).toHaveLength(1);
  });

  it('Game.checkOuting：待在家里到了回来的时间就结算回来', () => {
    alwaysOut();
    const s = level6(at(0, 10));
    let now = at(0, 11, 45);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    expect(game.checkOuting()).toBeNull();
    now = s.home.outing!.returnAt + 1;
    expect(game.checkOuting()).not.toBeNull();
    expect(s.home.outing).toBeNull();
    expect(s.home.pendingArrival).not.toBeNull();
  });
});

describe('外出：审查修复回归', () => {
  it('重新打开游戏：先结算离开期间的外出，再扣在家的饱腹（启动时先跑别的指令也不会漏掉这趟外出）', () => {
    alwaysOut();
    const s = level6(at(0, 8));
    const now = at(0, 17);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.start(); // 启动时补订单，指令开头会先结算猫
    game.visitHome();
    expect(s.home.pendingArrival).not.toBeNull();
    expect(s.cats.xiaoju.satiety).toBeGreaterThan(20);
  });

  it('在家切到后台、两小时后回到前台：离家从切后台时算，补一次回家结算；同一趟只发一次礼物', () => {
    alwaysOut();
    const s = level6(at(0, 9));
    let now = at(0, 10);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    expect(isCatOut(s, now)).toBe(false);
    game.leaveHome(); // 切到后台
    now = at(0, 12);
    game.visitHome(); // 回到前台补结算
    expect(isCatOut(s, now)).toBe(true);
    // 在家里待着（不离开）不会再出门；到点回来只发一次
    now = s.home.outing!.returnAt + 1000;
    game.visitHome();
    game.visitHome();
    game.pet();
    expect(Object.values(s.home.treasures).reduce((a, t) => a + (t?.count ?? 0), 0)).toBe(1);
  });

  it('跨天：出门按出门那天计数、按出门时刻判断深夜（前一天出满 2 次，第二天早上登录不会补出前一晚的门）', () => {
    alwaysOut();
    // 前一天 18:00 离开，前一天已经出过 2 次：出门时刻 19:30 属于前一天，不再出
    const a = level6(at(0, 18));
    a.home.outingsDay = Number('20261116');
    a.home.outingsToday = 2;
    rollDay(a, at(1, 9));
    expect(visitHome(a, at(1, 9), seededRng(1)).outing.departed).toBeNull();
    expect(a.home.outingsToday).toBe(2);
    // 前一天 21:30 离开、第二天 04:05 登录：出门时刻 22:54 是深夜，不出
    const b = level6(at(0, 21, 30));
    rollDay(b, at(1, 4, 5));
    expect(visitHome(b, at(1, 4, 5), seededRng(1)).outing.departed).toBeNull();
    expect(b.home.outingsDay).toBe(0);
  });

  it('小橘在外面时买家具：照常买下摆好，但第一次用、拍照、亲密度等它回来', () => {
    alwaysOut();
    const s = level6(at(0, 10));
    s.coins = 1000;
    let now = at(0, 11, 45);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    expect(isCatOut(s, now)).toBe(true);
    const xp = s.cats.xiaoju.xp;
    expect(game.buyFurniture('window_cushion').ok).toBe(true);
    expect(game.settleNewFurniture()).toEqual([]);
    expect(s.diary.photos).not.toContain('photo_furn_window_cushion');
    expect(s.cats.xiaoju.xp).toBe(xp);
    game.recallCat();
    now += 1000;
    game.settleNewFurniture();
    expect(s.diary.photos).toContain('photo_furn_window_cushion');
  });

  it('外出不改变工作台的随机结果：家里的随机事件用独立的随机数，工作台那串一次都不用，下一次掉落一样', () => {
    // 30 个种子：在家时日常瞬间有的抽中、有的没抽中
    const build = (out: boolean, seed: number) => {
      const s = level6(at(0, 11, 50));
      s.home.lastVisitAt = at(0, 11, 50);
      if (out) s.home.outing = { departAt: at(0, 11), returnAt: at(0, 14), packedItem: null, spot: 'garden' };
      const rng = counting(seed);
      const game = new Game(s, { now: () => at(0, 12), rng, homeRng: seededRng(1000 + seed), adConfig: () => DEFAULT_AD_CONFIG });
      game.visitHome();
      return { used: rng.calls, next: game.tapGenerator('cloth') };
    };
    for (let seed = 1; seed <= 30; seed++) {
      const a = build(true, seed);
      const b = build(false, seed);
      expect(a.used, `seed ${seed}`).toBe(0);
      expect(b.used, `seed ${seed}`).toBe(0);
      expect(a.next, `seed ${seed}`).toEqual(b.next);
    }
  });

  it('待打开的礼物里携带物品编号坏了：读档时去掉这一项，礼物和藏宝盒保留', () => {
    const s = freshState();
    s.home.treasures = { tr_ginkgo: { count: 1, firstAt: at(0, 9) } };
    (s.home as unknown as Record<string, unknown>).pendingArrival = {
      returnedAt: at(0, 9), spot: 'garden', packedItem: 'pizza_9', treasure: 'tr_ginkgo', isNewTreasure: true,
      count: 'x', bonusCoins: -3, bonusMood: 5, bonusPhoto: 'photo_nope', neighborNote: { customer: 'x' },
    };
    const r = loadSave(JSON.stringify(s), at(0, 10));
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.pendingArrival).toEqual({
      returnedAt: at(0, 9), spot: 'garden', packedItem: null, treasure: 'tr_ginkgo', isNewTreasure: true,
      count: 1, bonusCoins: 0, bonusMood: 5, bonusPhoto: null, neighborNote: null,
    });
    expect(r.state.home.treasures).toEqual({ tr_ginkgo: { count: 1, firstAt: at(0, 9), lastAt: at(0, 9) } });
  });
});

describe('外出：复审修复回归', () => {
  it('原来那本只差最后一张日常瞬间：连续回家两次（第一次可能凑齐、第二次抽珍藏相册），在家和在外面后面的工作台掉落都一样', () => {
    const daily = PHOTOS.filter((p) => p.trigger.kind === 'daily');
    const missing = daily.find((p) => {
      const s = level6(at(0, 11, 50));
      s.diary.photos = PHOTOS.filter((q) => q.id !== p.id).map((q) => q.id);
      return dailyCandidates(s, at(0, 12)).includes(p.id);
    })!;
    expect(missing).toBeDefined();
    const build = (out: boolean, seed: number) => {
      const s = level6(at(0, 11, 50));
      s.cats.xiaoju.mood = 100;
      s.diary.photos = PHOTOS.filter((q) => q.id !== missing.id).map((q) => q.id);
      if (out) s.home.outing = { departAt: at(0, 11), returnAt: at(0, 14), packedItem: null, spot: 'garden' };
      let now = at(0, 12);
      const game = new Game(s, { now: () => now, rng: seededRng(seed), homeRng: seededRng(5000 + seed), adConfig: () => DEFAULT_AD_CONFIG });
      game.visitHome();
      const first = game.tapGenerator('cloth');
      game.leaveHome();
      now = at(0, 12, 1);
      game.visitHome();
      const second = game.tapGenerator('cloth');
      return { completed: s.diary.photos.includes(missing.id), drops: [first, second] };
    };
    let sawComplete = false;
    for (let seed = 1; seed <= 40; seed++) {
      const a = build(true, seed);
      const b = build(false, seed);
      if (b.completed) sawComplete = true;
      expect(a.completed).toBe(false);
      expect(a.drops, `seed ${seed}`).toEqual(b.drops);
    }
    expect(sawComplete).toBe(true);
  });

  it('出门时刻只由离家时刻决定：夜里点一下工作台、还是第二天早上才回家，结果一样', () => {
    alwaysOut();
    let gifts = 0;
    for (let k = 0; k < 30; k++) {
      const leave = at(0, 20, 50) + k * 7_000;
      const run = (clickAt: number | null) => {
        const s = level6(leave);
        s.home.food = ['food_3'];
        s.home.basket = { item: 'food_4' };
        let now = clickAt ?? at(1, 7);
        const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
        if (clickAt !== null) game.tapGenerator('cloth');
        now = at(1, 7);
        game.visitHome();
        return { gift: s.home.pendingArrival?.treasure ?? null, basket: s.home.basket, count: s.home.outingsToday };
      };
      const clicked = run(at(0, 22, 21));
      const direct = run(null);
      expect(clicked, `leave +${k * 7}s`).toEqual(direct);
      if (direct.gift) gifts += 1;
    }
    expect(gifts).toBeGreaterThan(0);
  });
});

describe('外出：第三轮复审回归', () => {
  it('雨天回来：顺便拍照按回来那天的天气判断，夜里点不点工作台、第二天几点回家，结果都一样', () => {
    alwaysOut({ bonusPhotoChance: 1, bonusPhotoChanceHigh: 1 });
    // 找一个下雨、第二天不下雨的日子
    let d = 0;
    while (!(isRainyDay(dayKeyOf(at(d, 12))) && !isRainyDay(dayKeyOf(at(d + 1, 12))))) d += 1;
    const rainPhoto = PHOTOS.find((p) => p.trigger.kind === 'daily' && p.trigger.condition === 'rain')!;
    const run = (clickAt: number | null) => {
      const s = level6(at(d, 16));
      // 只差雨天那张，其余日常瞬间都拍过了
      s.diary.photos = PHOTOS.filter((p) => p.id !== rainPhoto.id).map((p) => p.id);
      s.home.outing = { departAt: at(d, 17), returnAt: at(d, 20, 7), packedItem: null, spot: 'garden' };
      let now = clickAt ?? at(d + 1, 7);
      const game = new Game(s, { now: () => now, rng: seededRng(1), homeRng: seededRng(2), adConfig: () => DEFAULT_AD_CONFIG });
      if (clickAt !== null) game.tapGenerator('cloth');
      now = at(d + 1, 7);
      game.visitHome();
      return s.home.pendingArrival?.bonusPhoto ?? null;
    };
    const clicked = run(at(d, 22, 21));
    const direct = run(null);
    expect(clicked).toBe(rainPhoto.id);
    expect(direct).toBe(rainPhoto.id);
  });

  it('离家时饱腹只有 10：推算出门那会儿是饿的，不出门、篮子里的食物还在；夜里点不点工作台都一样', () => {
    alwaysOut();
    const run = (clickAt: number | null) => {
      const s = level6(at(0, 20, 50));
      s.cats.xiaoju.satiety = 10;
      s.home.awaySatiety = 10;
      s.home.basket = { item: 'food_4' };
      let now = clickAt ?? at(1, 7);
      const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
      if (clickAt !== null) game.tapGenerator('cloth');
      now = at(1, 7);
      game.visitHome();
      return { gift: s.home.pendingArrival, basket: s.home.basket };
    };
    for (const r of [run(at(0, 22, 21)), run(null)]) {
      expect(r.gift).toBeNull();
      expect(r.basket).toEqual({ item: 'food_4' });
    }
  });

  it('Game.leaveHome 记下离家时的饱腹和心情', () => {
    const s = level6(at(0, 9));
    let now = at(0, 10);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    s.cats.xiaoju.satiety = 55;
    s.cats.xiaoju.mood = 84;
    now = at(0, 10, 1);
    game.leaveHome();
    expect(s.home.awaySatiety).toBeCloseTo(s.cats.xiaoju.satiety, 5);
    expect(s.home.awayMood).toBeCloseTo(s.cats.xiaoju.mood, 5);
    expect(s.home.lastVisitAt).toBe(now);
  });

  it('夜间离家未满 90 分钟时点一次工作台，次早仍拿到同一张《光斑打滚》且日记集齐 36 张', () => {
    alwaysOut({ bonusPhotoChance: 1, bonusPhotoChanceHigh: 1 });
    const happyPhoto = PHOTOS.find((p) => p.trigger.kind === 'daily' && p.trigger.condition === 'happy')!;
    // 20:50 离家，心情 86：出门在 21:17～21:50 之间（出门时心情仍 >= 80），而 22:10（离家 80 分钟）若未冻结心情会掉到 78 < 80
    const leave = at(0, 20, 50);
    const run = (clickAt: number | null, withSnapshot: boolean) => {
      const s = level6(leave);
      s.cats.xiaoju.mood = 86;
      if (withSnapshot) {
        s.home.awaySatiety = 90;
        s.home.awayMood = 86;
      }
      // 日记已有 35 张，只差《光斑打滚》
      s.diary.photos = PHOTOS.filter((p) => p.id !== happyPhoto.id).map((p) => p.id);
      let now = clickAt ?? at(1, 7);
      const game = new Game(s, { now: () => now, rng: seededRng(1), homeRng: seededRng(2), adConfig: () => DEFAULT_AD_CONFIG });
      if (clickAt !== null) {
        game.tapGenerator('cloth');
        // 确认 22:10 提前结算确实把心情拉到了 80 以下（若出门时不还原心情就会漏掉《光斑打滚》）
        expect(s.cats.xiaoju.mood).toBeLessThan(balance().cat.rareMomentMoodAbove);
      }
      now = at(1, 7);
      game.visitHome();
      return {
        treasure: s.home.pendingArrival?.treasure ?? null,
        bonusPhoto: s.home.pendingArrival?.bonusPhoto ?? null,
        photos: s.diary.photos.length,
        mood: Math.round(s.cats.xiaoju.mood * 1000) / 1000,
        satiety: Math.round(s.cats.xiaoju.satiety * 1000) / 1000,
      };
    };
    const direct = run(null, true);
    expect(direct.bonusPhoto).toBe(happyPhoto.id);
    expect(direct.photos).toBe(PHOTOS.length);
    // 22:10（离家 80 分钟 < 90 分钟）点一次工作台，不管存档有没有预填离家快照，次早结果都和直接等到 07:00 完全一致
    expect(run(at(0, 22, 10), true)).toEqual(direct);
    expect(run(at(0, 22, 10), false)).toEqual(direct);
  });

  it('v5 老存档首次升级到 v6：饱腹 10、整夜未喂食，次早启动并首次回家不会出门，外出次数为 0', () => {
    alwaysOut();
    const makeV5 = (updatedAt: number, satiety: number) => {
      const s = level6(at(0, 20, 50));
      s.cats.xiaoju.satiety = satiety;
      s.cats.xiaoju.updatedAt = updatedAt;
      s.home.food = ['food_4'];
      const v5 = JSON.parse(JSON.stringify(s)) as Record<string, unknown> & { home: Record<string, unknown> };
      v5.version = 5;
      for (const k of ['basket', 'outing', 'pendingArrival', 'treasures', 'outingsToday', 'outingsDay', 'recallUsedToday', 'awaySatiety', 'awayMood']) {
        delete v5.home[k];
      }
      return JSON.stringify(v5);
    };

    for (const [updatedAt, satiety] of [
      [at(0, 20, 50), 10], // 离家时就是饱腹 10
      [at(0, 21, 10), 10], // 在 v5 工作台玩到 21:10 剩饱腹 10
      [at(0, 21, 10), 0],  // 在 v5 已经饿到 0
    ] as const) {
      const loaded = loadSave(makeV5(updatedAt, satiety), at(1, 7));
      if (loaded.kind !== 'ok') throw new Error(loaded.kind);
      expect(loaded.migratedFrom).toBe(5);
      expect(loaded.state.home.awaySatiety).not.toBeNull();
      const game = new Game(loaded.state, { now: () => at(1, 7), rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
      // 启动时先结算（工作台），再首次回家
      game.start();
      game.visitHome();
      expect(loaded.state.home.outingsToday).toBe(0);
      expect(loaded.state.home.outing).toBeNull();
      expect(loaded.state.home.pendingArrival).toBeNull();
      expect(loaded.state.home.treasures).toEqual({});
    }
  });
});

describe('外出：第五轮复审回归', () => {
  it('一直在家陪着、19:35 喂完猫、游戏意外关闭（没走切后台）19:36 再打开：不会凭空多出一趟外出和礼物', () => {
    alwaysOut();
    const s = level6(at(0, 18, 3));
    let now = at(0, 18, 3);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    s.home.food = ['food_3'];
    now = at(0, 19, 35);
    expect(game.feed(0).ok).toBe(true);
    // 意外关闭：没有 leaveHome。重新打开是一个新的 Game（不在家），按存档结算
    now = at(0, 19, 36);
    const reopened = new Game(JSON.parse(JSON.stringify(s)), { now: () => now, rng: seededRng(2), adConfig: () => DEFAULT_AD_CONFIG });
    reopened.start();
    reopened.visitHome();
    expect(reopened.state.home.pendingArrival).toBeNull();
    expect(reopened.state.home.outing).toBeNull();
    expect(reopened.state.home.outingsToday).toBe(0);
  });

  it('一直在家不操作：每分钟的「还在家」也刷新离家时刻', () => {
    alwaysOut();
    const s = level6(at(0, 18));
    let now = at(0, 18);
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.visitHome();
    for (let m = 1; m <= 95; m++) {
      now = at(0, 18) + m * 60_000;
      game.stayHome();
    }
    expect(s.home.lastVisitAt).toBe(now);
    const reopened = new Game(JSON.parse(JSON.stringify(s)), { now: () => now + 60_000, rng: seededRng(2), adConfig: () => DEFAULT_AD_CONFIG });
    reopened.visitHome();
    expect(reopened.state.home.pendingArrival).toBeNull();
    expect(reopened.state.home.outingsToday).toBe(0);
  });

  it('同样经历的 v5 存档升级：离家时刻取进家和最后一次操作中较晚的，不凭空补出外出', () => {
    alwaysOut();
    const s = level6(at(0, 18, 3));
    s.home.lastVisitAt = at(0, 18, 3);
    s.updatedAt = at(0, 19, 35);
    s.cats.xiaoju.updatedAt = at(0, 19, 35);
    s.cats.xiaoju.satiety = 80;
    const v5 = JSON.parse(JSON.stringify(s)) as Record<string, unknown> & { home: Record<string, unknown> };
    v5.version = 5;
    for (const k of ['basket', 'outing', 'pendingArrival', 'treasures', 'outingsToday', 'outingsDay', 'recallUsedToday', 'awaySatiety', 'awayMood']) delete v5.home[k];
    const r = loadSave(JSON.stringify(v5), at(0, 19, 36));
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.lastVisitAt).toBe(at(0, 19, 35));
    const game = new Game(r.state, { now: () => at(0, 19, 36), rng: seededRng(2), adConfig: () => DEFAULT_AD_CONFIG });
    game.start();
    game.visitHome();
    expect(r.state.home.pendingArrival).toBeNull();
    expect(r.state.home.outingsToday).toBe(0);
  });
});

describe('PR C：邻居捎口信', () => {
  const trip = (spot: 'garden' | 'workshop_ajian' | 'shop_grandma' | 'petshop_window', returnAt = at(0, 15)) =>
    ({ departAt: at(0, 13), returnAt, packedItem: null, spot });

  it('35% 附带口信（概率可调）；去了谁那儿优先是谁；同一份存档结果固定', () => {
    alwaysOut({ neighborNoteChance: 1 });
    const s = level6(at(0, 12));
    expect(pickNeighborNote(s, trip('workshop_ajian'))?.customer).toBe('ajian');
    expect(pickNeighborNote(s, trip('shop_grandma'))?.customer).toBe('grandma');
    expect(pickNeighborNote(s, trip('petshop_window'))?.customer).toBe('petshop');
    const note = pickNeighborNote(s, trip('garden'))!;
    expect(NEIGHBOR_NOTES[note.customer]).toContain(note.text);
    expect(pickNeighborNote(s, trip('garden'))).toEqual(note);
    alwaysOut({ neighborNoteChance: 0 });
    expect(pickNeighborNote(s, trip('workshop_ajian'))).toBeNull();
    // 默认 35%：一百次不同的回家时刻里大约三分之一有口信
    resetBalance();
    const hits = Array.from({ length: 200 }, (_, i) => pickNeighborNote(s, trip('garden', at(0, 15) + i * 60_000))).filter(Boolean).length;
    expect(hits / 200).toBeGreaterThan(0.2);
    expect(hits / 200).toBeLessThan(0.5);
  });

  it('宠物店店员 3 级才认识：1～2 级时口信不会来自宠物店，去了宠物店橱窗也一样', () => {
    alwaysOut({ neighborNoteChance: 1 });
    const s = freshState();
    expect(s.cats.xiaoju.level).toBeLessThan(3);
    for (let i = 0; i < 60; i++) {
      const n = pickNeighborNote(s, trip('petshop_window', at(0, 15) + i * 60_000));
      expect(n?.customer).not.toBe('petshop');
    }
  });

  it('回来时口信写进礼物；读档时保留认识的口信，乱写的去掉', () => {
    alwaysOut({ neighborNoteChance: 1 });
    const s = level6(at(0, 8));
    visitHome(s, at(0, 18), seededRng(1));
    const a = s.home.pendingArrival!;
    expect(a.neighborNote).not.toBeNull();
    const ok = loadSave(JSON.stringify(s), at(0, 19));
    if (ok.kind !== 'ok') throw new Error(ok.kind);
    expect(ok.state.home.pendingArrival!.neighborNote).toEqual(a.neighborNote);
    (s.home.pendingArrival as unknown as Record<string, unknown>).neighborNote = { customer: 'ajian', text: '我编的' };
    const bad = loadSave(JSON.stringify(s), at(0, 19));
    if (bad.kind !== 'ok') throw new Error(bad.kind);
    expect(bad.state.home.pendingArrival!.neighborNote).toBeNull();
  });
});

describe('PR C 第二轮复审', () => {
  it('异常口信读档：数组正文、原型上的顾客名都去掉，不会读档出错', () => {
    alwaysOut({ neighborNoteChance: 1 });
    const s = level6(at(0, 8));
    visitHome(s, at(0, 18), seededRng(1));
    const note = s.home.pendingArrival!.neighborNote!;
    const bad: unknown[] = [
      { customer: note.customer, text: [note.text] },
      { customer: 'constructor', text: note.text },
      { customer: '__proto__', text: note.text },
      { customer: 'toString', text: 'x' },
      { customer: 'hasOwnProperty', text: note.text },
      'ajian', 42, [note],
    ];
    for (const v of bad) {
      (s.home.pendingArrival as unknown as Record<string, unknown>).neighborNote = v;
      const r = loadSave(JSON.stringify(s), at(0, 19));
      if (r.kind !== 'ok') throw new Error(`${JSON.stringify(v)}: ${r.kind}`);
      expect(r.state.home.pendingArrival!.neighborNote, JSON.stringify(v)).toBeNull();
    }
  });

  it('藏品记下最近一次叼回；之前没有这一项的存档按第一次算', () => {
    alwaysOut();
    const s = level6(at(0, 8));
    visitHome(s, at(0, 18), seededRng(1));
    const id = s.home.pendingArrival!.treasure;
    const rec = s.home.treasures[id]!;
    expect(rec.lastAt).toBe(s.home.pendingArrival!.returnedAt);
    delete (rec as { lastAt?: number }).lastAt;
    const r = loadSave(JSON.stringify(s), at(0, 19));
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.treasures[id]!.lastAt).toBe(rec.firstAt);
  });
});

describe('PR C 第四轮复审', () => {
  it('已收集藏品的次数坏了：读档时补成 1，存档再读不丢，再叼回一次变成 2', () => {
    for (const bad of [undefined, null, 'x', 0, -2, Number.NaN]) {
      const s = level6(at(0, 8));
      s.home.treasures = { tr_ginkgo: { count: bad, firstAt: at(0, 7) } as unknown as { count: number; firstAt: number } };
      const r1 = loadSave(JSON.stringify(s), at(0, 9));
      if (r1.kind !== 'ok') throw new Error(r1.kind);
      expect(r1.state.home.treasures.tr_ginkgo?.count, String(bad)).toBe(1);
      expect(treasureCount(r1.state)).toBe(1);
      // 自动保存后重新进游戏：还在，还是 1 次
      const r2 = loadSave(JSON.stringify(r1.state), at(0, 10));
      if (r2.kind !== 'ok') throw new Error(r2.kind);
      expect(r2.state.home.treasures.tr_ginkgo).toMatchObject({ count: 1, firstAt: at(0, 7) });
    }
  });

  it('次数坏了的记录再叼回同一件：按 1 次往上加成 2 次，不会变成 NaN', () => {
    // 这里只看常驻藏品的次数（四季拾遗会优先叼回还没捡到的，两份存档抽到的不一样）
    alwaysOut({ seasonChance: 0, seasonChanceGarden: 0 });
    // 同一份存档回家时叼回什么是固定的：先试一遍看会叼回哪件，再把这件的次数弄坏重来
    const probe = level6(at(0, 8));
    visitHome(probe, at(0, 18), seededRng(1));
    const id = probe.home.pendingArrival!.treasure;
    const s = level6(at(0, 8));
    s.home.treasures = { [id]: { count: Number.NaN, firstAt: at(0, 7) } };
    visitHome(s, at(0, 18), seededRng(1));
    expect(s.home.pendingArrival).toMatchObject({ treasure: id, isNewTreasure: false, count: 2 });
    expect(s.home.treasures[id]).toMatchObject({ count: 2, firstAt: at(0, 7) });
  });
});
