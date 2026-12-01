import { afterEach, describe, expect, it } from 'vitest';
import {
  activeFestivalAt, addFestivalProgress, defaultPlacement, placeNewFurniture, addXp, allTreasureCount, companionReport, albumOpen, balance, claimableSteps, claimFestivalStation, DEFAULT_AD_CONFIG,
  festivalDeltaFor, festivalOrderFor, festivalProgress, FESTIVALS, Game, loadSave, photoProgress, pickOfflineNote, placementOf,
  PHOTOS, resetBalance, SAVE_VERSION, seededRng, serialize, setFestivalOverride, syncFestival, treasureTimes, wageFor,
  type GameEvent, type GameState, type ItemId, type Rng,
} from '../src/core';
import { connectAnalytics } from '../src/app/analytics';
import { MemoryAnalytics } from '../src/platform/mock';
import { freshState } from './helpers';

afterEach(() => {
  resetBalance();
  setFestivalOverride(null);
});

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
/** 圣诞活动期间：2026-12-20 中午 */
const DEC20 = at(2026, 12, 20);
const DAY = 86_400_000;
const XMAS = FESTIVALS.find((f) => f.id === 'christmas')!;

function state(now = DEC20, level = 1): GameState {
  const s = freshState(now);
  if (level > 1) addXp(s.cats.xiaoju, balance().cat.levelXp[level - 1]!);
  return s;
}

function game(s: GameState, clock: { t: number }) {
  const events: GameEvent[] = [];
  const g = new Game(s, { now: () => clock.t, rng: seededRng(3), adConfig: () => DEFAULT_AD_CONFIG });
  g.on((e) => events.push(e));
  return { g, events };
}

function put(s: GameState, items: readonly ItemId[]) {
  s.board.cells.fill(null);
  items.forEach((it, i) => (s.board.cells[i] = it));
}

const fixed = (u: number): Rng => ({ next: () => u });

describe('节日日期窗口', () => {
  it('圣诞 12.18～1.3（含首尾，本地日期），跨年还是同一期', () => {
    expect(activeFestivalAt(at(2026, 12, 17, 23, 59))).toBeNull();
    for (const t of [at(2026, 12, 18, 0, 0), at(2026, 12, 25), at(2027, 1, 1), at(2027, 1, 3, 23, 59)]) {
      expect(activeFestivalAt(t)?.cycleKey).toBe('christmas:2026');
    }
    expect(activeFestivalAt(at(2027, 1, 4, 0, 0))).toBeNull();
    expect(activeFestivalAt(at(2027, 12, 18))?.cycleKey).toBe('christmas:2027');
    expect(activeFestivalAt(at(2026, 11, 30))).toBeNull();
  });

  it('浏览器预览 ?festival=christmas 不管日期都打开；不认识的不开', () => {
    setFestivalOverride('christmas');
    expect(activeFestivalAt(at(2026, 11, 30))?.cycleKey).toBe('christmas:2026');
    expect(activeFestivalAt(at(2026, 7, 1))?.cycleKey).toBe('christmas:2026');
    setFestivalOverride('nope' as never);
    expect(activeFestivalAt(at(2026, 11, 30))).toBeNull();
  });
});

describe('存档 v10 → v11', () => {
  it('老存档读进来没参加过节日，原来的家具、藏品、照片不变', () => {
    const s = state(at(2026, 11, 30));
    s.home.furnitureOwned.push('rug');
    s.home.treasures.tr_ginkgo = { count: 2, firstAt: at(2026, 11, 20), lastAt: at(2026, 11, 21) };
    s.diary.photos.push('photo_toy_01');
    const raw = JSON.parse(serialize(s)) as Record<string, unknown>;
    raw.version = 10;
    delete raw.festival;
    delete raw.festivalCards;
    const r = loadSave(JSON.stringify(raw), at(2026, 11, 30));
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(SAVE_VERSION).toBe(11);
    expect(r.migratedFrom).toBe(10);
    expect(r.state.festival).toBeNull();
    expect(r.state.festivalCards).toEqual([]);
    expect(r.state.home.furnitureOwned).toEqual(['rug']);
    expect(treasureTimes(r.state, 'tr_ginkgo')).toBe(2);
    expect(r.state.diary.photos).toEqual(['photo_toy_01']);
  });

  it('坏掉的节日进度读档时修好：数字不对归零、站号只留 1～5、委托不对去掉、认不出的这一期整个去掉', () => {
    const s = state();
    const raw = JSON.parse(serialize(s)) as Record<string, unknown>;
    raw.festival = {
      cycleKey: 'christmas:2026', points: -3, orders: 'x', pets: 2.7, feeds: NaN, interacts: 4,
      claimed: [1, 1, 9, 'a', 3], orderDoneDay: 'today', order: { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }, introShown: 1,
    };
    raw.festivalCards = ['christmas', 'christmas', 'easter'];
    let r = loadSave(JSON.stringify(raw), DEC20);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.festival).toEqual({
      cycleKey: 'christmas:2026', points: 0, orders: 0, pets: 2, feeds: 0, interacts: 4,
      claimed: [1, 3], orderDoneDay: null, order: null, introShown: false,
    });
    expect(r.state.festivalCards).toEqual(['christmas']);
    raw.festival = { cycleKey: 'easter:2026', points: 5 };
    r = loadSave(JSON.stringify(raw), DEC20);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.festival).toBeNull();
  });
});

describe('攒小姜饼', () => {
  it('平时的动作都给：普通单 6、圣诞委托 15、摸 3、喂 4、逗 4、心愿 10、外出回家 10，放篮子算一次互动', () => {
    const P = balance().festival.points;
    expect(P).toEqual({ order: 6, festivalOrder: 15, pet: 3, feed: 4, play: 4, wish: 10, outing: 10 });
    const order = { id: 'o3', customer: 'ajian' as const, items: ['cloth_3' as const], wage: 10 };
    expect(festivalDeltaFor({ type: 'orderDelivered', order })).toEqual({ points: 6, orders: 1 });
    expect(festivalDeltaFor({ type: 'orderDelivered', order: { ...order, id: 'w20261214' } })).toEqual({ points: 6, orders: 1 });
    expect(festivalDeltaFor({ type: 'orderDelivered', order: { ...order, id: 'x20261220' } })).toEqual({ points: 15, orders: 1 });
    expect(festivalDeltaFor({ type: 'catPetted' })).toEqual({ points: 3, pets: 1, interacts: 1 });
    expect(festivalDeltaFor({ type: 'catFed' })).toEqual({ points: 4, feeds: 1, interacts: 1 });
    expect(festivalDeltaFor({ type: 'catPlayed' })).toEqual({ points: 4, interacts: 1 });
    expect(festivalDeltaFor({ type: 'basketChanged', item: 'food_3' })).toEqual({ interacts: 1 });
    expect(festivalDeltaFor({ type: 'basketChanged', item: null })).toBeNull();
    expect(festivalDeltaFor({ type: 'wishCompleted' })).toEqual({ points: 10 });
    expect(festivalDeltaFor({ type: 'catReturned' })).toEqual({ points: 10 });
    expect(festivalDeltaFor({ type: 'itemsMerged' })).toBeNull();
  });

  it('Game 每条指令结束时按事件加：摸猫顺便完成心愿，一次加 3 + 10', () => {
    const s = state();
    const clock = { t: DEC20 };
    const { g } = game(s, clock);
    g.start();
    s.home.wish = { dayKey: s.dayKey, goal: { kind: 'pet' }, completed: false };
    expect(g.pet().ok).toBe(true);
    expect(s.festival).toMatchObject({ cycleKey: 'christmas:2026', points: 13, pets: 1, interacts: 1 });
    // 交一张普通单
    const o = s.orders.active[0]!;
    put(s, o.items);
    expect(g.deliverOrder(o.id).ok).toBe(true);
    expect(s.festival).toMatchObject({ points: 19, orders: 1 });
  });

  it('教程中、活动外都不加，也不出委托、入口没有能领的', () => {
    const s = state();
    s.tutorialActive = true;
    const clock = { t: DEC20 };
    const { g } = game(s, clock);
    g.pet();
    expect(s.festival).toBeNull();
    expect(claimableSteps(s, DEC20)).toEqual([]);
    expect(festivalProgress(s, DEC20)).toBeNull();

    const out = state(at(2026, 11, 30));
    const c2 = { t: at(2026, 11, 30) };
    game(out, c2).g.pet();
    expect(out.festival).toBeNull();
  });
});

describe('5 站集章', () => {
  it('1 级新玩家：没达成领不了；领过不能再领；家具摆进房间，卧室没开放的收进仓库；藏品、照片、圣诞卡都到手', () => {
    const s = state();
    syncFestival(s, DEC20);
    expect(claimFestivalStation(s, DEC20, 1)).toMatchObject({ ok: false, reason: 'notReady' });
    addFestivalProgress(s, DEC20, { pets: 1, orders: 1 });
    expect(claimableSteps(s, DEC20)).toEqual([1]);
    const r1 = claimFestivalStation(s, DEC20, 1);
    expect(r1).toMatchObject({ ok: true, step: 1, completedAll: false });
    expect(placementOf(s, 'xmas_stocking')?.room).toBe('livingroom');
    expect(claimFestivalStation(s, DEC20, 1)).toMatchObject({ ok: false, reason: 'claimed' });
    expect(claimFestivalStation(s, DEC20, 9)).toMatchObject({ ok: false, reason: 'unknownStep' });

    addFestivalProgress(s, DEC20, { feeds: 2, orders: 2, interacts: 6, points: 100 });
    expect(claimableSteps(s, DEC20)).toEqual([2, 3, 4, 5]);
    for (const step of [2, 3, 4]) expect(claimFestivalStation(s, DEC20, step).ok).toBe(true);
    expect(treasureTimes(s, 'tr_xmas_mitten')).toBe(1);
    expect(placementOf(s, 'xmas_tree')?.room).toBe('livingroom');
    expect(s.diary.photos).toContain('photo_xmas_01');
    expect(s.diary.photoDates.photo_xmas_01).toBe(DEC20);
    const r5 = claimFestivalStation(s, DEC20, 5);
    expect(r5).toMatchObject({ ok: true, completedAll: true });
    // 1 级卧室还没开放：礼物盒猫窝先收进仓库
    expect(s.home.furnitureOwned).toContain('xmas_giftbed');
    expect(placementOf(s, 'xmas_giftbed')).toBeUndefined();
    expect(s.diary.photos).toContain('photo_xmas_02');
    expect(s.festivalCards).toEqual(['christmas']);
    expect(claimableSteps(s, DEC20)).toEqual([]);
    // 小手套是街坊送的：不算进「小橘叼回了几件」、月报的外出次数
    expect(allTreasureCount(s)).toBe(0);
    const labels = companionReport(s, 30).stats.map((x) => x.label);
    expect(labels).not.toContain('小橘自己溜出门巡逻');
    expect(labels).not.toContain('最常叼回来的宝贝');
  });

  it('不动原来那本日记和珍藏相册：两张圣诞照片不算进 36 张', () => {
    const s = state();
    const before = photoProgress(s);
    syncFestival(s, DEC20);
    addFestivalProgress(s, DEC20, { pets: 1, feeds: 2, orders: 3, interacts: 6, points: 100 });
    for (const step of [1, 2, 3, 4, 5]) claimFestivalStation(s, DEC20, step);
    expect(photoProgress(s)).toEqual(before);
    expect(PHOTOS.some((p) => p.id.startsWith('photo_xmas'))).toBe(false);
    expect(albumOpen(s)).toBe(false);
  });

  it('活动结束后领不了、入口没有红点；已经领到的都还在', () => {
    const s = state();
    syncFestival(s, DEC20);
    addFestivalProgress(s, DEC20, { pets: 1, orders: 1 });
    claimFestivalStation(s, DEC20, 1);
    const jan5 = at(2027, 1, 5);
    syncFestival(s, jan5);
    expect(claimFestivalStation(s, jan5, 2)).toMatchObject({ ok: false, reason: 'inactive' });
    expect(claimableSteps(s, jan5)).toEqual([]);
    expect(s.home.furnitureOwned).toContain('xmas_stocking');
    expect(s.festival?.order).toBeNull();
  });

  it('明年返场：新的一期从头攒；已经有的家具改发 80 金币，藏品记第 2 次', () => {
    const s = state(DEC20, 5);
    syncFestival(s, DEC20);
    addFestivalProgress(s, DEC20, { pets: 1, feeds: 2, orders: 3 });
    claimFestivalStation(s, DEC20, 1);
    claimFestivalStation(s, DEC20, 2);
    const next = at(2027, 12, 20);
    syncFestival(s, next);
    expect(s.festival).toMatchObject({ cycleKey: 'christmas:2027', points: 0, claimed: [] });
    addFestivalProgress(s, next, { pets: 1, feeds: 2, orders: 3 });
    const coins = s.coins;
    const r = claimFestivalStation(s, next, 1);
    expect(r.ok && r.rewards[0]).toEqual({ kind: 'furniture', id: 'xmas_stocking', coins: 80 });
    expect(s.coins).toBe(coins + 80);
    expect(s.home.furnitureOwned.filter((id) => id === 'xmas_stocking')).toHaveLength(1);
    claimFestivalStation(s, next, 2);
    expect(treasureTimes(s, 'tr_xmas_mitten')).toBe(2);
  });

  it('1 级号几天的日常就能拿满：每天摸 2 次、喂 1 次、心愿、交 2 单、圣诞委托 ≈ 47 块，3 天到 100', () => {
    const P = balance().festival.points;
    const perDay = 2 * P.pet + P.feed + P.wish + 2 * P.order + P.festivalOrder;
    expect(perDay).toBe(47);
    expect(Math.ceil(100 / perDay)).toBeLessThanOrEqual(3);
    // 不交单的佛系玩家：每天摸 3 次、喂 2 次、逗 2 次、心愿，5 天也够
    const lazy = 3 * P.pet + 2 * P.feed + 2 * P.play + P.wish;
    expect(lazy * 5).toBeGreaterThanOrEqual(100);
  });
});

describe('街坊圣诞小委托', () => {
  it('每天 1 单，按日期固定；1～2 件 3～4 级物品，标准工资；只出现过的顾客', () => {
    const s = state();
    syncFestival(s, DEC20);
    const o = s.festival!.order!;
    expect(o.id).toBe('x20261220');
    expect(festivalOrderFor(s, XMAS, 20261220)).toEqual(o);
    expect(o.items.length).toBeGreaterThanOrEqual(1);
    expect(o.items.length).toBeLessThanOrEqual(2);
    for (const it of o.items) expect(Number(it.slice(-1))).toBeGreaterThanOrEqual(3);
    for (const it of o.items) expect(Number(it.slice(-1))).toBeLessThanOrEqual(4);
    expect(o.wage).toBe(wageFor(o.items));
    // 1 级只有阿健和奶奶
    for (let d = 18; d <= 31; d++) expect(['ajian', 'grandma']).toContain(festivalOrderFor(s, XMAS, 20261200 + d).customer);
    // 不占普通 3 张订单
    expect(s.orders.active.some((a) => a.id === o.id)).toBe(false);
  });

  it('交了今天不再出，跨天换新的；没做不扣东西；不出订单奖金广告；顾客单数照算', () => {
    const s = state();
    const clock = { t: DEC20 };
    const { g, events } = game(s, clock);
    g.start();
    const o = s.festival!.order!;
    put(s, o.items);
    const coins = s.coins;
    const before = s.orders.customerProgress[o.customer];
    const r = g.deliverFestivalOrder(o.id);
    expect(r.ok).toBe(true);
    expect('bonusOffer' in r).toBe(false);
    expect(s.coins).toBe(coins + o.wage);
    expect(s.orders.customerProgress[o.customer]).toBe(before + 1);
    expect(s.festival).toMatchObject({ points: 15, orders: 1, order: null, orderDoneDay: 20261220 });
    expect(events.some((e) => e.type === 'orderDelivered')).toBe(true);
    // 同一天再操作也不出
    g.start();
    expect(s.festival!.order).toBeNull();
    // 交过的那单再交不了
    expect(g.deliverFestivalOrder(o.id)).toMatchObject({ ok: false, reason: 'notFound' });
    clock.t = DEC20 + DAY;
    g.start();
    expect(s.festival!.order?.id).toBe('x20261221');
    // 跨天了，玩家看到的还是昨天那单：不交
    put(s, s.festival!.order!.items);
    expect(g.deliverFestivalOrder('x20261220')).toMatchObject({ ok: false, reason: 'notFound' });
    // 东西不够交不了
    s.board.cells.fill(null);
    expect(g.deliverFestivalOrder('x20261221')).toMatchObject({ ok: false, reason: 'missingItems' });
  });
});

describe('回家小纸条', () => {
  it('活动期一半机会抽节日纸条（要圣诞树的那两条得摆着树）；活动外、教程中抽不到', () => {
    const s = state();
    const texts = XMAS.offlineNotes.map((n) => n.text);
    const free = XMAS.offlineNotes.filter((n) => !n.furniture).map((n) => n.text);
    for (const u of [0, 0.1, 0.2, 0.3, 0.45]) expect(free).toContain(pickOfflineNote(s, DEC20, fixed(u)));
    expect(texts).not.toContain(pickOfflineNote(s, DEC20, fixed(0.7)));
    s.home.furnitureOwned.push('xmas_tree');
    s.home.layout.push({ id: 'xmas_tree', room: 'livingroom', x: 0.5, bottom: 0.7 });
    expect(pickOfflineNote(s, DEC20, fixed(0))).toBe(texts[0]);
    // 活动外（游戏日期不倒退，所以换一个 11 月建的档）
    const nov = at(2026, 11, 30);
    const before = state(nov);
    for (const u of [0, 0.1, 0.3, 0.6, 0.9]) expect(texts).not.toContain(pickOfflineNote(before, nov, fixed(u)));
    s.tutorialActive = true;
    expect(texts).not.toContain(pickOfflineNote(s, DEC20, fixed(0)));
  });
});

describe('埋点', () => {
  it('领一站记 festival_claim（We 分析里按站拆开），交圣诞委托另记一次 festival_order', () => {
    const s = state();
    const clock = { t: DEC20 };
    const { g } = game(s, clock);
    const analytics = new MemoryAnalytics();
    connectAnalytics(g, analytics);
    g.start();
    addFestivalProgress(s, DEC20, { pets: 1, orders: 1 });
    expect(g.claimFestivalStation(1).ok).toBe(true);
    const o = s.festival!.order!;
    put(s, o.items);
    g.deliverFestivalOrder(o.id);
    const names = analytics.events.map((e) => e.event);
    expect(names).toContain('festival_claim');
    expect(names).toContain('festival_order');
    expect(analytics.events.find((e) => e.event === 'festival_claim')!.props).toMatchObject({ festival: 'christmas', step: 1 });
  });
});

describe('PR #69 审查修复', () => {
  it('手机日期回拨到上一年再调回来：集章进度不清空（按不倒退的游戏日期）', () => {
    const t27 = at(2027, 12, 20);
    const s = state(t27);
    const clock = { t: t27 };
    const { g } = game(s, clock);
    g.start();
    addFestivalProgress(s, t27, { pets: 1, feeds: 2, orders: 3, points: 100 });
    for (const step of [1, 2, 3]) expect(g.claimFestivalStation(step).ok).toBe(true);
    clock.t = at(2026, 12, 20);
    g.start();
    expect(s.festival).toMatchObject({ cycleKey: 'christmas:2027', points: 100, claimed: [1, 2, 3] });
    // 回拨期间重新读档也一样
    const loaded = loadSave(serialize(s), clock.t);
    if (loaded.kind !== 'ok') throw new Error(loaded.kind);
    const re = game(loaded.state, clock);
    re.g.start();
    clock.t = t27 + 60_000;
    re.g.start();
    expect(re.g.state.festival).toMatchObject({ cycleKey: 'christmas:2027', points: 100, claimed: [1, 2, 3] });
  });

  it('1.3 交了当天委托，进 1.4 再调回 1.3：不再出委托，也交不了', () => {
    const jan3 = at(2027, 1, 3);
    const s = state(jan3);
    const clock = { t: jan3 };
    const { g } = game(s, clock);
    g.start();
    const o = s.festival!.order!;
    put(s, o.items);
    expect(g.deliverFestivalOrder(o.id).ok).toBe(true);
    clock.t = at(2027, 1, 4);
    g.start();
    expect(s.festival!.order).toBeNull();
    clock.t = jan3 + 3_600_000;
    g.start();
    expect(s.festival!.order).toBeNull();
    expect(festivalProgress(s, clock.t)).toBeNull();
    put(s, festivalOrderFor(s, XMAS, 20270104).items);
    const coins = s.coins;
    expect(g.deliverFestivalOrder('x20270104').ok).toBe(false);
    expect(s.coins).toBe(coins);
  });

  it('返场再领第 4、5 站：已有的两张照片不再当新照片（不发 photoTaken），领取本身照常记录', () => {
    const s = state();
    const clock = { t: DEC20 };
    const { g, events } = game(s, clock);
    g.start();
    addFestivalProgress(s, DEC20, { pets: 1, feeds: 2, orders: 3, interacts: 6, points: 100 });
    for (const step of [1, 2, 3, 4, 5]) g.claimFestivalStation(step);
    expect(events.filter((e) => e.type === 'photoTaken')).toHaveLength(2);
    const dates = { ...s.diary.photoDates };
    const photos = s.diary.photos.length;
    clock.t = at(2027, 12, 20);
    g.start();
    addFestivalProgress(s, clock.t, { pets: 1, feeds: 2, orders: 3, interacts: 6, points: 100 });
    events.length = 0;
    for (const step of [4, 5]) {
      const r = g.claimFestivalStation(step);
      expect(r.ok && r.rewards.find((x) => x.kind === 'photo')).toMatchObject({ isNew: false });
    }
    expect(events.filter((e) => e.type === 'photoTaken')).toHaveLength(0);
    expect(events.filter((e) => e.type === 'festivalClaimed')).toHaveLength(2);
    expect(s.diary.photos).toHaveLength(photos);
    expect(s.diary.photoDates).toEqual(dates);
  });

  it('活动期收下第一张照片结束教程：同一条指令里就有入口进度和今天的委托', () => {
    const s = state();
    s.tutorialActive = true;
    const clock = { t: DEC20 };
    const { g } = game(s, clock);
    g.start();
    expect(festivalProgress(s, DEC20)).toBeNull();
    g.finishTutorial();
    expect(festivalProgress(s, DEC20)).not.toBeNull();
    expect(s.festival!.order?.id).toBe('x20261220');
  });
});

describe('复审：节日家具自动摆放', () => {
  it('卧室默认位置已有粗毛线猫窝或云朵抱枕堆：礼物盒猫窝收进仓库，不挡原来的；位置空着照常摆出', () => {
    for (const other of ['winter_knit_bed', 'spring_cloud_pillow', null] as const) {
      const s = state(DEC20, 8);
      if (other) {
        s.home.furnitureOwned.push(other);
        placeNewFurniture(s, other);
      }
      syncFestival(s, DEC20);
      addFestivalProgress(s, DEC20, { points: 100 });
      expect(claimFestivalStation(s, DEC20, 5).ok).toBe(true);
      expect(s.home.furnitureOwned).toContain('xmas_giftbed');
      if (other) {
        expect(placementOf(s, 'xmas_giftbed')).toBeUndefined();
        expect(placementOf(s, other)).toMatchObject(defaultPlacement(other));
      } else expect(placementOf(s, 'xmas_giftbed')?.room).toBe('bedroom');
    }
  });
});
