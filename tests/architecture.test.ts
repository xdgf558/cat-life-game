import { afterEach, describe, expect, it } from 'vitest';
import { watchAd } from '../src/app/adFlow';
import { connectAnalytics } from '../src/app/analytics';
import {
  DEFAULT_AD_CONFIG,
  Game,
  balance,
  catOf,
  chainUnlocked,
  configureBalance,
  createInitialState,
  defaultPlacement,
  furnitureDef,
  FURNITURE_PLACEMENT,
  type FurnitureId,
  loadSave,
  pickNewerSave,
  resetBalance,
  resolveAdConfig,
  roomUnlocked,
  SAVE_VERSION,
  seededRng,
  serialize,
  setTarget,
  type AdRemoteConfig,
  type GameEvent,
  type GameState,
  HOUR,
  storedFurniture,
} from '../src/core';
import { createMockPlatform } from '../src/platform/mock';
import { T0, fillBoard, freshState } from './helpers';

const pick = (p: { x: number; bottom: number }) => ({ x: p.x, bottom: p.bottom });

afterEach(() => resetBalance());

describe('数值可远程覆盖', () => {
  it('只覆盖下发的字段，其余保持默认', () => {
    configureBalance({ energy: { max: 50 }, orders: { wagePerEnergy: 3 } });
    expect(balance().energy.max).toBe(50);
    expect(balance().energy.regenIntervalMs).toBe(120_000);
    expect(createInitialState(T0).energy.current).toBe(50);
    resetBalance();
    expect(balance().energy.max).toBe(30);
  });

  it('解锁表可整体替换', () => {
    const s = freshState();
    expect(chainUnlocked(s, 'wood')).toBe(false);
    configureBalance({ unlocks: [{ level: 1, kind: 'chain', id: 'wood' }] });
    expect(chainUnlocked(s, 'wood')).toBe(true);
    expect(chainUnlocked(s, 'cloth')).toBe(false); // 数组整体替换，不是追加
  });

  it('广告配置按字段覆盖', () => {
    const cfg = resolveAdConfig({ ads: { adEnabled: true, totalDailyLimit: 6 } });
    expect(cfg.adEnabled).toBe(true);
    expect(cfg.totalDailyLimit).toBe(6);
    expect(cfg.perSlotDailyLimit).toEqual(DEFAULT_AD_CONFIG.perSlotDailyLimit);
  });
});

describe('存档迁移', () => {
  /** 按 v1 结构手写的老存档（上一版代码存出来的样子） */
  function v1Save() {
    const s = createInitialState(T0) as unknown as Record<string, unknown>;
    const { cats: _c, updatedAt: _u, ...rest } = s;
    return JSON.stringify({
      ...rest,
      version: 1,
      coins: 321,
      cat: {
        satiety: 40, mood: 70, xp: 66, level: 3, updatedAt: T0,
        lastPetAt: null, playCount: 12, feedCount: 4,
      },
      home: {
        toys: [{ item: 'cloth_3', usesLeft: 2 }], food: [], furnitureOwned: ['window_cushion'],
        furnitureUsed: ['window_cushion'], lastVisitAt: T0, wishlist: null,
      },
      diary: {
        photos: ['photo_toy_01'], itemsTried: ['cloth_3'],
        toyWornOutSeen: true, hungrySeen: false, fullBellySeen: false,
      },
    });
  }

  it('v1 单只猫存档逐级升级到最新版，进度不丢', () => {
    const r = loadSave(v1Save(), T0 + HOUR);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBe(1);
    const s = r.state;
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.home.wish).toBeNull();
    expect(s.coins).toBe(321);
    const cat = catOf(s);
    expect(cat).toMatchObject({ level: 3, xp: 66, playCount: 12, satiety: 40 });
    expect(cat.itemsTried).toEqual(['cloth_3']);
    expect(cat.furnitureUsed).toEqual(['window_cushion']);
    expect(cat.flags).toEqual({ toyWornOut: true, hungry: false, fullBelly: false });
    // v4 → v5：老照片没有拍摄日期，不补假日期
    expect(s.diary).toEqual({ photos: ['photo_toy_01'], photoDates: {} });
    expect(s.home.toys).toEqual([{ item: 'cloth_3', usesLeft: 2 }]);
    expect('furnitureUsed' in s.home).toBe(false);
    expect('cat' in s).toBe(false);
  });

  it('v2 存档逐级升级：v3 没有今日心愿，v4 家具按默认位置摆好，其余进度分毫不差', () => {
    const v2 = freshState() as unknown as Record<string, unknown> & { home: Record<string, unknown> };
    v2.version = 2;
    v2.coins = 456;
    const { wish: _w, layout: _l, ...home } = v2.home;
    v2.home = { ...home, toys: [{ item: 'cloth_4', usesLeft: 1 }], furnitureOwned: ['rug'], wishlist: 'plant' };
    const r = loadSave(JSON.stringify(v2), T0 + HOUR);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBe(2);
    const { version, home: { wish, layout, ...restHome }, ...rest } = r.state;
    expect(version).toBe(SAVE_VERSION);
    expect(wish).toBeNull();
    expect(layout).toEqual([defaultPlacement('rug')]);
    const { version: _v, home: _h, ...expected } = v2;
    expect(rest).toEqual(expected);
    expect(restHome).toEqual(v2.home);
  });

  it('v3 存档升级到 v4：拥有的每件家具都按默认房间、默认位置摆好，老玩家家里看起来不变；其余进度分毫不差', () => {
    const v3 = freshState() as unknown as Record<string, unknown> & { home: Record<string, unknown> };
    v3.version = 3;
    v3.coins = 789;
    const { layout: _l, ...home } = v3.home;
    const owned = ['window_cushion', 'wall_shelf', 'rug', 'gift_petshop'];
    v3.home = { ...home, furnitureOwned: owned, wish: { dayKey: 20261116, goal: { kind: 'pet' }, completed: true } };
    const r = loadSave(JSON.stringify(v3), T0 + HOUR);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBe(3);
    const { version, home: { layout, ...restHome }, ...rest } = r.state;
    expect(version).toBe(SAVE_VERSION);
    expect(layout).toEqual(owned.map((id) => ({ id, room: furnitureDef(id as FurnitureId).room, ...pick(FURNITURE_PLACEMENT[id as FurnitureId]) })));
    const { version: _v, home: _h, ...expected } = v3;
    expect(rest).toEqual(expected);
    expect(restHome).toEqual(v3.home);
    // 存档里有不认识的家具编号（比如以后删掉的）时跳过，不出错
    const odd = { ...v3, home: { ...v3.home, furnitureOwned: ['rug', 'unknown_thing'] } };
    const r2 = loadSave(JSON.stringify(odd), T0 + HOUR);
    if (r2.kind !== 'ok') throw new Error(r2.kind);
    expect(r2.state.home.layout.map((p) => p.id)).toEqual(['rug']);
    // 拥有列表里也去掉，仓库、布置里不会出现查不到的家具
    expect(r2.state.home.furnitureOwned).toEqual(['rug']);
    expect(storedFurniture(r2.state)).toEqual([]);
  });

  it('v4 存档里有不认识、重复或没拥有的家具：读档时去掉，其余摆放保留', () => {
    const s = freshState();
    s.home.furnitureOwned = ['rug', 'unknown_thing' as FurnitureId, 'rug', 'plant'];
    s.home.layout = [
      { id: 'rug', room: 'livingroom', x: 0.3, bottom: 0.9, flip: true },
      { id: 'unknown_thing' as FurnitureId, room: 'livingroom', x: 0.5, bottom: 0.8 },
      { id: 'rug', room: 'livingroom', x: 0.6, bottom: 0.9 },
      { id: 'tunnel', room: 'livingroom', x: 0.5, bottom: 0.8 },
    ];
    s.cats.xiaoju.furnitureUsed = ['rug', 'unknown_thing' as FurnitureId];
    const r = loadSave(JSON.stringify(s), T0 + HOUR);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.furnitureOwned).toEqual(['rug', 'plant']);
    expect(r.state.home.layout).toEqual([{ id: 'rug', room: 'livingroom', x: 0.3, bottom: 0.9, flip: true }]);
    expect(storedFurniture(r.state)).toEqual(['plant']);
    expect(r.state.cats.xiaoju.furnitureUsed).toEqual(['rug']);
  });

  it('门槛上调后读入老存档：已经达到的等级不降，卧室仍开放；摸猫、存档重进后都一样', () => {
    // 旧门槛下 60 点就是 3 级（卧室开放），新门槛 3 级要更多
    const v2 = freshState() as unknown as Record<string, unknown> & { home: Record<string, unknown> };
    v2.version = 2;
    const { wish: _w, ...home } = v2.home;
    v2.home = home;
    const old = (v2.cats as Record<string, { xp: number; level: number }>).xiaoju!;
    old.xp = 60;
    old.level = 3;
    expect(balance().cat.levelXp[2]!).toBeGreaterThan(60);
    const r = loadSave(JSON.stringify(v2), T0 + HOUR);
    if (r.kind !== 'ok') throw new Error(r.kind);
    const s = r.state;
    const g = new Game(s, { now: () => T0 + HOUR, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const events: GameEvent[] = [];
    g.on((e) => events.push(e));
    const pet = g.pet();
    expect(pet.ok && pet.levelUps).toEqual([]);
    expect(catOf(s)).toMatchObject({ level: 3 });
    expect(catOf(s).xp).toBeGreaterThan(60);
    expect(chainUnlocked(s, 'food')).toBe(true);
    expect(roomUnlocked(s, 'bedroom')).toBe(true);
    expect(events.some((e) => e.type === 'levelUp')).toBe(false);
    const again = loadSave(serialize(s), T0 + 2 * HOUR);
    if (again.kind !== 'ok') throw new Error(again.kind);
    expect(catOf(again.state).level).toBe(3);
    expect(roomUnlocked(again.state, 'bedroom')).toBe(true);
    // 亲密度够到新门槛时照常升到 4 级
    catOf(again.state).xp = balance().cat.levelXp[3]! - 1;
    const g2 = new Game(again.state, { now: () => T0 + 3 * HOUR, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    expect(g2.pet()).toMatchObject({ ok: true, levelUps: [4] });
  });

  it('本地和云端存档取较新的一份', () => {
    const a = freshState();
    const b = freshState();
    b.updatedAt = a.updatedAt + 1;
    expect(pickNewerSave(a, b)).toBe(b);
    expect(pickNewerSave(a, null)).toBe(a);
    expect(pickNewerSave(null, null)).toBeNull();
  });
});

describe('Game 指令层', () => {
  function setup(state: GameState = freshState(), ads: Partial<AdRemoteConfig> = {}) {
    let now = T0;
    const cfg = { ...DEFAULT_AD_CONFIG, adEnabled: true, ...ads };
    const game = new Game(state, { now: () => now, rng: seededRng(7), adConfig: () => cfg });
    const events: GameEvent[] = [];
    game.on((e) => events.push(e));
    return { game, events, advance: (ms: number) => (now += ms), cfg };
  }

  it('每个指令自动处理跨天并派发事件', () => {
    const { game, events, advance } = setup();
    game.start();
    advance(24 * HOUR);
    game.tapGenerator('cloth');
    expect(events.map((e) => e.type)).toEqual([
      'stateChanged', // start()
      'dayStarted',
      'itemGenerated',
      'stateChanged',
    ]);
    expect(game.state.updatedAt).toBe(T0 + 24 * HOUR);
  });

  it('升级事件附带新开放的内容', () => {
    const s = freshState();
    catOf(s).xp = 9;
    s.home.toys.push({ item: 'cloth_3', usesLeft: 3 });
    const { game, events } = setup(s);
    game.playWithToy(0);
    const up = events.find((e) => e.type === 'levelUp');
    expect(up).toEqual({
      type: 'levelUp',
      cat: 'xiaoju',
      level: 2,
      unlocks: [{ level: 2, kind: 'chain', id: 'food' }],
    });
    expect(events.filter((e) => e.type === 'photoTaken')).toHaveLength(1);
  });

  it('交货时附带奖金入口；新手期没有', () => {
    const s = freshState();
    s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }];
    fillBoard(s, ['cloth_3']);
    const { game } = setup(s);
    expect(game.deliverOrder('o1')).toMatchObject({ ok: true, bonusOffer: null });

    s.orders.completedTotal = 2;
    s.orders.active = [{ id: 'o2', customer: 'ajian', items: ['cloth_3'], wage: 20 }];
    fillBoard(s, ['cloth_3']);
    expect(game.deliverOrder('o2').bonusOffer).toMatchObject({ slot: 'wage', amount: 20 });
  });
});

describe('广告流程（假广告）', () => {
  function ready() {
    const s = freshState();
    s.orders.completedTotal = 2;
    fillBoard(s, ['cloth_3', 'cloth_2']);
    setTarget(s, 'cloth_4');
    s.energy = { current: 0, updatedAt: T0 };
    const cfg = { ...DEFAULT_AD_CONFIG, adEnabled: true };
    const game = new Game(s, { now: () => T0, rng: seededRng(1), adConfig: () => cfg });
    const p = createMockPlatform();
    connectAnalytics(game, p.analytics, 'B');
    return { s, game, p };
  }

  it('看完：材料到账，次数加一，音乐恢复，埋点完整', async () => {
    const { s, game, p } = ready();
    const offer = game.peekMaterialOffer()!;
    expect(offer).toMatchObject({ item: 'cloth_1', count: 2 });
    game.offerShown(offer);
    expect(await watchAd(game, p.ads, p.audio, offer)).toBe('granted');
    expect(s.board.cells.filter((c) => c === 'cloth_1')).toHaveLength(2);
    expect(s.ads.used.material).toBe(1);
    expect(p.audio.playing).toBe(true);
    expect(p.analytics.events.map((e) => e.event)).toEqual(['ad_offer', 'ad_choice', 'ad_reward']);
    expect(p.analytics.events[0]!.props.group).toBe('B');
  });

  it('中途关闭：不发奖、次数不变', async () => {
    const { s, game, p } = ready();
    p.ads.outcome = 'closed';
    const offer = game.peekMaterialOffer()!;
    expect(await watchAd(game, p.ads, p.audio, offer)).toBe('closed');
    expect(s.board.cells.filter((c) => c === 'cloth_1')).toHaveLength(0);
    expect(s.ads.used.material).toBe(0);
    expect(s.ads.ledger[0]!.status).toBe('cancelled');
  });

  it('没有广告：不播放、不写记录', async () => {
    const { s, game, p } = ready();
    p.ads.outcome = 'noAd';
    const offer = game.peekMaterialOffer()!;
    expect(await watchAd(game, p.ads, p.audio, offer)).toBe('unavailable');
    expect(p.ads.plays).toBe(0);
    expect(s.ads.ledger).toHaveLength(0);
  });

  it('播放失败：次数不变，音乐恢复', async () => {
    const { s, game, p } = ready();
    p.ads.outcome = 'failed';
    const offer = game.peekMaterialOffer()!;
    expect(await watchAd(game, p.ads, p.audio, offer)).toBe('unavailable');
    expect(s.ads.used.material).toBe(0);
    expect(p.audio.playing).toBe(true);
  });

  it('PR #60 审查：弹窗显示后广告失去就绪，玩家再点「看」：两个点位都记一次选择看、一次没播起来；不写记录、不占次数', async () => {
    // 材料补给
    const m = ready();
    const offer = m.game.peekMaterialOffer()!;
    m.game.offerShown(offer);
    m.p.ads.outcome = 'noAd';
    expect(await watchAd(m.game, m.p.ads, m.p.audio, offer)).toBe('unavailable');
    expect(m.p.analytics.events.map((e) => e.event)).toEqual(['ad_offer', 'ad_choice', 'ad_close']);
    expect(m.p.analytics.events[1]!.props).toMatchObject({ slot: 'material', watch: true });
    expect(m.p.analytics.events[2]!.props).toMatchObject({ slot: 'material', result: 'failed' });
    expect(m.s.ads.ledger).toHaveLength(0);
    expect(m.s.ads.used.material).toBe(0);
    // 订单奖金
    const s = freshState();
    s.orders.completedTotal = 2;
    s.orders.active = [{ id: 'o2', customer: 'ajian', items: ['cloth_3'], wage: 20 }];
    fillBoard(s, ['cloth_3']);
    const cfg = { ...DEFAULT_AD_CONFIG, adEnabled: true };
    const game = new Game(s, { now: () => T0, rng: seededRng(1), adConfig: () => cfg });
    const p = createMockPlatform();
    connectAnalytics(game, p.analytics);
    const wage = game.deliverOrder('o2').bonusOffer!;
    game.offerShown(wage);
    p.ads.outcome = 'noAd';
    expect(await watchAd(game, p.ads, p.audio, wage)).toBe('unavailable');
    const ads = p.analytics.events.filter((e) => e.event.startsWith('ad_'));
    expect(ads.map((e) => e.event)).toEqual(['ad_offer', 'ad_choice', 'ad_close']);
    expect(ads[1]!.props).toMatchObject({ slot: 'wage', watch: true });
    expect(ads[2]!.props).toMatchObject({ slot: 'wage', result: 'failed' });
    expect(s.ads.used.wage).toBe(0);
  });

  it('PR #60 审查：正常看完只记一次选择看（不会因为补的事件多记）；播放失败也只记一次', async () => {
    const ok = ready();
    const offer = ok.game.peekMaterialOffer()!;
    await watchAd(ok.game, ok.p.ads, ok.p.audio, offer);
    expect(ok.p.analytics.events.filter((e) => e.event === 'ad_choice')).toHaveLength(1);
    expect(ok.p.analytics.events.filter((e) => e.event === 'ad_close')).toHaveLength(0);
    const bad = ready();
    bad.p.ads.outcome = 'failed';
    await watchAd(bad.game, bad.p.ads, bad.p.audio, bad.game.peekMaterialOffer()!);
    expect(bad.p.analytics.events.filter((e) => e.event === 'ad_choice')).toHaveLength(1);
    expect(bad.p.analytics.events.filter((e) => e.event === 'ad_close')).toHaveLength(1);
  });

  it('重复回调只发一次奖', async () => {
    const { s, game } = ready();
    const offer = game.peekMaterialOffer()!;
    const id = game.startAd(offer)!;
    expect(game.finishAd(id, 'ended')).toBe(true);
    expect(game.finishAd(id, 'ended')).toBe(false);
    expect(s.ads.used.material).toBe(1);
  });

  it('播放中被杀掉：重启后取消，不补发', () => {
    const { s, game } = ready();
    game.startAd(game.peekMaterialOffer()!);
    const r = loadSave(serialize(s), T0 + 1000);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.ads.ledger[0]!.status).toBe('cancelled');
    expect(r.state.ads.used.material).toBe(0);
  });

  it('广告总开关关闭时点了也不会开始', () => {
    const s = freshState();
    s.orders.completedTotal = 2;
    const game = new Game(s, {
      now: () => T0,
      rng: seededRng(1),
      adConfig: () => DEFAULT_AD_CONFIG,
    });
    expect(game.startAd({ slot: 'wage', orderId: 'o1', amount: 10, wishlistShortAfter: null, furniture: null })).toBeNull();
  });
});
