import { describe, expect, it } from 'vitest';
import {
  catOf,
  balance,
  bringHome,
  buyFurniture,
  placeNewFurniture,
  chainUnlocked,
  chainUnlockLevel,
  deliverOrder,
  orderItemsOnBoard,
  ensureOrders,
  feed,
  levelForXp,
  pet,
  playWithToy,
  rerollOrder,
  rollDay,
  seededRng,
  sequenceRng,
  settleNewFurniture,
  visitHome,
  wageFor,
  wishlistShortfall,
  MINUTE,
  HOUR,
} from '../src/core';
import { T0, fillBoard, freshState } from './helpers';

describe('订单', () => {
  it('工资 = 体力 × 2.5 取整到 5', () => {
    expect(wageFor(['cloth_4', 'cloth_3'])).toBe(30); // 文档里的例子
    expect(wageFor(['cloth_2'])).toBe(5);
    expect(wageFor(['cloth_2', 'cloth_3'])).toBe(15);
  });

  it('同时 3 张，首日只出布艺链、三到四级', () => {
    const s = freshState();
    ensureOrders(s, seededRng(1));
    expect(s.orders.active).toHaveLength(3);
    for (const o of s.orders.active) {
      expect(o.items.length).toBeGreaterThanOrEqual(1);
      expect(o.items.length).toBeLessThanOrEqual(2);
      for (const it of o.items) expect(it).toMatch(/^cloth_[34]$/); // 3 级前最高四级
    }
    // 首日只有两位顾客，第三张允许重复
    expect(new Set(s.orders.active.map((o) => o.customer)).size).toBe(2);
  });

  it('亲密度 3 级后订单最高要五级物品', () => {
    const s = freshState();
    catOf(s).level = 3;
    const levels = new Set<string>();
    for (let i = 0; i < 60; i++) {
      s.orders.active = [];
      ensureOrders(s, seededRng(i));
      for (const o of s.orders.active) for (const it of o.items) levels.add(it.split('_')[1]!);
    }
    expect([...levels].sort()).toEqual(['3', '4', '5']);
  });

  it('交货：扣物品、发工资、补新单、清掉对应的制作目标', () => {
    const s = freshState();
    s.orders.active = [{ id: 'o9', customer: 'ajian', items: ['cloth_3', 'cloth_4'], wage: 30 }];
    s.target = { id: 1, item: 'cloth_4', orderId: 'o9' };
    fillBoard(s, ['cloth_4', 'cloth_2']);
    expect(deliverOrder(s, 'o9', seededRng(2))).toEqual({ ok: false, reason: 'missingItems' });

    s.board.cells[5] = 'cloth_3';
    const r = deliverOrder(s, 'o9', seededRng(2));
    expect(r.ok).toBe(true);
    expect(s.coins).toBe(30);
    expect(s.board.cells.filter(Boolean)).toEqual(['cloth_2']);
    expect(s.orders.active).toHaveLength(1);
    expect(s.orders.active[0]!.id).not.toBe('o9');
    expect(s.target).toBeNull();
    expect(s.orders.completedTotal).toBe(1);
  });

  it('同一顾客交满一定数量送专属家具，只送一次', () => {
    const s = freshState();
    const n = balance().orders.giftEveryOrders;
    const gifts: (string | null)[] = [];
    for (let i = 0; i < n + 1; i++) {
      s.orders.active = [{ id: `x${i}`, customer: 'grandma', items: ['cloth_2'], wage: 5 }];
      s.board.cells[0] = 'cloth_2';
      const r = deliverOrder(s, `x${i}`, seededRng(i));
      gifts.push(r.ok ? r.gift : 'fail');
    }
    expect(gifts.filter(Boolean)).toEqual(['gift_grandma']);
    expect(gifts[n - 1]).toBe('gift_grandma');
    expect(s.home.furnitureOwned).toEqual(['gift_grandma']);
  });

  it('每天免费换 1 张', () => {
    const s = freshState();
    ensureOrders(s, seededRng(3));
    const id = s.orders.active[1]!.id;
    expect(rerollOrder(s, id, seededRng(4))).not.toBeNull();
    expect(rerollOrder(s, s.orders.active[0]!.id, seededRng(5))).toBeNull();
    rollDay(s, T0 + 24 * HOUR);
    expect(rerollOrder(s, s.orders.active[0]!.id, seededRng(5))).not.toBeNull();
  });
});

describe('订单打勾', () => {
  it('同一物品要两件、棋盘上只有一件时，只勾第一件', () => {
    const s = freshState();
    fillBoard(s, ['cloth_3', 'food_4']);
    const order = { id: 'o1', customer: 'ajian' as const, items: ['cloth_3', 'cloth_3', 'food_4'] as const, wage: 50 };
    expect(orderItemsOnBoard(s, { ...order, items: [...order.items] })).toEqual([true, false, true]);
  });

  it('合成链的解锁等级与解锁表一致', () => {
    expect([chainUnlockLevel('cloth'), chainUnlockLevel('food'), chainUnlockLevel('wood')]).toEqual([1, 2, 4]);
  });
});

describe('在家里买家具', () => {
  it('买下后马上结算：小橘当场用新家具、拍到家具照片；不出日常瞬间、不改回家时间', () => {
    const s = freshState();
    s.coins = 500;
    s.home.lastVisitAt = T0 - HOUR;
    expect(buyFurniture(s, 'window_cushion').ok).toBe(true);
    const r = settleNewFurniture(s, T0);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ furnitureUsed: ['window_cushion'], newPhotos: ['photo_furn_window_cushion'] });
    expect(s.diary.photos).toEqual(['photo_furn_window_cushion']);
    expect(s.home.lastVisitAt).toBe(T0 - HOUR);

    // 再调用一次什么都不发生；下次回家也不会重复触发这件家具
    expect(settleNewFurniture(s, T0)).toEqual([]);
    const v = visitHome(s, T0, sequenceRng([0.99]));
    expect(v.cats[0]!.furnitureUsed).toEqual([]);
  });
});

describe('家具店', () => {
  it('买家具扣金币，卧室家具要先解锁卧室', () => {
    const s = freshState();
    s.coins = 500;
    s.home.wishlist = 'window_cushion';
    expect(wishlistShortfall(s)).toBe(0);
    expect(buyFurniture(s, 'window_cushion')).toMatchObject({ ok: true, price: 120 });
    expect(s.coins).toBe(380);
    expect(s.home.wishlist).toBeNull();
    expect(buyFurniture(s, 'window_cushion')).toEqual({ ok: false, reason: 'owned' });
    expect(buyFurniture(s, 'cat_bed')).toEqual({ ok: false, reason: 'roomLocked' });
    s.coins = 100;
    expect(buyFurniture(s, 'gift_ajian')).toEqual({ ok: false, reason: 'notForSale' });
    expect(buyFurniture(s, 'cardboard_box')).toEqual({ ok: false, reason: 'notEnoughCoins' });
  });
});

describe('养猫', () => {
  it('只有三级及以上的物品能带回家', () => {
    const s = freshState();
    fillBoard(s, ['cloth_2', 'cloth_3', 'food_4']);
    expect(bringHome(s, 0)).toEqual({ ok: false, reason: 'levelTooLow' });
    expect(bringHome(s, 1)).toEqual({ ok: true, item: 'cloth_3' });
    expect(bringHome(s, 2)).toEqual({ ok: true, item: 'food_4' });
    expect(s.home.toys).toEqual([{ item: 'cloth_3', usesLeft: balance().cat.toyUses }]);
    expect(s.home.food).toEqual(['food_4']);
  });

  it('首次玩新玩具：+1 互动 +5 首次反应，拍下照片', () => {
    const s = freshState();
    s.home.toys.push({ item: 'cloth_3', usesLeft: 5 });
    const r = playWithToy(s, 0, T0);
    expect(r).toMatchObject({ ok: true, newPhotos: ['photo_toy_01'], xpGained: 6 });
    const again = playWithToy(s, 0, T0 + MINUTE);
    expect(again).toMatchObject({ ok: true, newPhotos: [], xpGained: 1 });
  });

  it('玩 3 次后磨损，第一次玩坏有照片', () => {
    const s = freshState();
    s.home.toys.push({ item: 'cloth_3', usesLeft: balance().cat.toyUses });
    let last;
    for (let i = 0; i < balance().cat.toyUses; i++) last = playWithToy(s, 0, T0);
    expect(last).toMatchObject({ ok: true, wornOut: true });
    expect(s.home.toys).toHaveLength(0);
    expect(s.diary.photos).toContain('photo_toy_08');
  });

  it('饿的时候不肯玩', () => {
    const s = freshState();
    catOf(s).satiety = 10;
    s.home.toys.push({ item: 'cloth_3', usesLeft: 5 });
    expect(playWithToy(s, 0, T0)).toEqual({ ok: false, reason: 'hungry' });
    expect(s.home.toys[0]!.usesLeft).toBe(5);
  });

  it('饱腹约 12 小时从满到空', () => {
    const s = freshState();
    catOf(s).satiety = 100;
    s.home.toys.push({ item: 'cloth_3', usesLeft: 5 });
    expect(playWithToy(s, 0, T0 + 9 * HOUR).ok).toBe(true); // 剩 25
    expect(playWithToy(s, 0, T0 + 10 * HOUR)).toEqual({ ok: false, reason: 'hungry' }); // 剩 17
  });

  it('喂食消耗食物、加饱腹；吃到 100 有照片', () => {
    const s = freshState();
    catOf(s).satiety = 50;
    s.home.food.push('food_5');
    const r = feed(s, 0, T0);
    expect(r).toMatchObject({ ok: true, item: 'food_5' });
    expect(s.home.food).toHaveLength(0);
    expect(catOf(s).satiety).toBe(100);
    expect(s.diary.photos).toEqual(expect.arrayContaining(['photo_food_03', 'photo_food_05']));
  });

  it('高级食物更顶饱：三级是零食，不加心情', () => {
    const s = freshState();
    catOf(s).satiety = 0;
    s.home.food.push('food_3', 'food_4');
    const mood = catOf(s).mood;
    feed(s, 0, T0);
    expect(catOf(s).satiety).toBe(20);
    expect(catOf(s).mood).toBe(mood);
    feed(s, 0, T0);
    expect(catOf(s).satiety).toBe(70);
    expect(catOf(s).mood).toBe(mood + 10);
  });

  it('抚摸有 5 分钟冷却', () => {
    const s = freshState();
    expect(pet(s, T0).ok).toBe(true);
    expect(pet(s, T0 + 4 * MINUTE)).toEqual({ ok: false, reason: 'cooldown' });
    expect(pet(s, T0 + 5 * MINUTE).ok).toBe(true);
  });

  it('亲密度 2 级开放厨房链，4 级开放木工链', () => {
    const s = freshState();
    expect(chainUnlocked(s, 'food')).toBe(false);
    const L = balance().cat.levelXp;
    expect(levelForXp(L[1]! - 1)).toBe(1);
    expect(levelForXp(L[1]!)).toBe(2);
    expect(levelForXp(L[3]! - 1)).toBe(3);
    expect(levelForXp(L[3]!)).toBe(4);
    expect(levelForXp(9999)).toBe(balance().cat.maxLevel);
    s.home.toys.push({ item: 'cloth_3', usesLeft: 5 }, { item: 'cloth_4', usesLeft: 5 });
    playWithToy(s, 0, T0);
    playWithToy(s, 1, T0); // 6 + 6 = 12 xp，差一点到 2 级
    expect(catOf(s).level).toBe(1);
    expect(pet(s, T0)).toMatchObject({ ok: true, levelUps: [2] }); // 再摸一下到 13
    expect(chainUnlocked(s, 'food')).toBe(true);
    expect(chainUnlocked(s, 'wood')).toBe(false);
    catOf(s).xp = L[3]! - 7;
    playWithToy(s, 0, T0); // +1，仍是 3 级
    expect(chainUnlocked(s, 'wood')).toBe(false);
    s.home.toys.push({ item: 'cloth_5', usesLeft: 5 });
    expect(playWithToy(s, s.home.toys.length - 1, T0)).toMatchObject({ levelUps: [4] });
    expect(chainUnlocked(s, 'wood')).toBe(true);
  });
});

describe('回家', () => {
  it('收在仓库里的新家具小橘用不到：不拍照、不加心情；摆出来后下次回家才用', () => {
    const s = freshState();
    s.home.furnitureOwned.push('window_cushion');
    const mood = s.cats.xiaoju.mood;
    const stored = visitHome(s, T0, sequenceRng([0.99]));
    expect(stored.cats[0]?.furnitureUsed ?? []).toEqual([]);
    expect(s.diary.photos).not.toContain('photo_furn_window_cushion');
    expect(s.cats.xiaoju.furnitureUsed).not.toContain('window_cushion');
    expect(s.cats.xiaoju.mood).toBeLessThanOrEqual(mood);
    placeNewFurniture(s, 'window_cushion');
    const placed = visitHome(s, T0 + 2 * HOUR, sequenceRng([0, 0.99]));
    expect(placed.cats[0]!.furnitureUsed).toEqual(['window_cushion']);
    expect(placed.cats[0]!.newPhotos).toContain('photo_furn_window_cushion');
  });

  it('新家具首次使用拍照；离开半小时以上有小纸条', () => {
    const s = freshState();
    s.home.furnitureOwned.push('window_cushion');
    placeNewFurniture(s, 'window_cushion');
    const first = visitHome(s, T0, sequenceRng([0.99]));
    expect(first.cats[0]!.furnitureUsed).toEqual(['window_cushion']);
    expect(first.cats[0]!.newPhotos).toEqual(['photo_furn_window_cushion']);
    expect(first.offlineNote).toBeNull(); // 第一次回家没有纸条

    const soon = visitHome(s, T0 + 10 * MINUTE, sequenceRng([0.99]));
    expect(soon.offlineNote).toBeNull();
    expect(soon.cats[0]!.furnitureUsed).toEqual([]);

    const later = visitHome(s, T0 + 2 * HOUR, sequenceRng([0, 0.99]));
    expect(later.offlineNote).not.toBeNull();
  });

  it('日常瞬间按条件出现：中午不会出现清晨和深夜的照片', () => {
    const s = freshState();
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const v = visitHome(s, T0 + i * MINUTE, seededRng(i));
      const m = v.cats[0]!.dailyMoment;
      if (m) seen.add(m);
    }
    expect(seen.size).toBeGreaterThan(0);
    expect(seen.has('photo_daily_01')).toBe(false);
    expect(seen.has('photo_daily_03')).toBe(false);
  });

  it('清晨回家可能遇到伸懒腰', () => {
    const s = freshState();
    s.diary.photos = ['photo_daily_04', 'photo_daily_05', 'photo_daily_06', 'photo_daily_08', 'photo_daily_09'];
    const morning = new Date(2026, 10, 16, 7, 0).getTime();
    const v = visitHome(s, morning, sequenceRng([0, 0]));
    expect(v.cats[0]!.dailyMoment).toBe('photo_daily_01');
  });

  it('饿着回家第一次有「空碗守候」', () => {
    const s = freshState();
    catOf(s).satiety = 5;
    const v = visitHome(s, T0, sequenceRng([0.99]));
    expect(v.cats[0]!.hungry).toBe(true);
    expect(v.cats[0]!.newPhotos).toContain('photo_food_06');
  });
});
