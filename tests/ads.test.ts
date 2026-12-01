import { describe, expect, it } from 'vitest';
import {
  catOf,
  DEFAULT_AD_CONFIG,
  cancelClaim,
  createPending,
  loadSave,
  grantOnce,
  markMaterialOfferShown,
  markOfferShown,
  materialGap,
  materialOffer,
  quotaBlock,
  recordAccept,
  recordRefusal,
  remainingForSlot,
  rollDay,
  serialize,
  setTarget,
  wageOffer,
  type AdRemoteConfig,
  type Order,
  HOUR,
  nearestFurniture,
  FURNITURE,
  autoMaterialTarget,
  Game,
  seededRng,
} from '../src/core';
import { T0, fillAll, fillBoard, freshState } from './helpers';

const CFG: AdRemoteConfig = { ...DEFAULT_AD_CONFIG, adEnabled: true };

/** 已过新手保护的存档 */
function veteran() {
  const s = freshState();
  s.orders.completedTotal = 2;
  return s;
}

const ORDER: Order = { id: 'o1', customer: 'ajian', items: ['cloth_3', 'cloth_4'], wage: 30 };

describe('频控', () => {
  it('adEnabled 关闭时所有入口消失', () => {
    expect(quotaBlock(veteran(), 'wage', DEFAULT_AD_CONFIG, T0)).toBe('disabled');
  });

  it('第 2 张订单完成前不出现入口', () => {
    const s = freshState();
    s.orders.completedTotal = 1;
    expect(quotaBlock(s, 'wage', CFG, T0)).toBe('newbie');
    s.orders.completedTotal = 2;
    expect(quotaBlock(s, 'wage', CFG, T0)).toBeNull();
  });

  it('每点位每天 2 次，总计 4 次', () => {
    const s = veteran();
    s.ads.used.wage = 2;
    expect(quotaBlock(s, 'wage', CFG, T0)).toBe('limit');
    expect(remainingForSlot(s, 'material', CFG)).toBe(2);
    const tight = { ...CFG, totalDailyLimit: 3 };
    expect(remainingForSlot(s, 'material', tight)).toBe(1);
  });

  it('两次入口至少间隔 90 秒', () => {
    const s = veteran();
    markOfferShown(s, T0);
    expect(quotaBlock(s, 'wage', CFG, T0 + 89_000)).toBe('interval');
    expect(quotaBlock(s, 'wage', CFG, T0 + 90_000)).toBeNull();
  });

  it('连续拒绝 3 次当天不再提示，看一次清零，第二天恢复', () => {
    const s = veteran();
    recordRefusal(s, 'wage', CFG);
    recordRefusal(s, 'wage', CFG);
    recordAccept(s, 'wage');
    recordRefusal(s, 'wage', CFG);
    recordRefusal(s, 'wage', CFG);
    expect(quotaBlock(s, 'wage', CFG, T0)).toBeNull();
    recordRefusal(s, 'wage', CFG);
    expect(quotaBlock(s, 'wage', CFG, T0)).toBe('refused');
    expect(quotaBlock(s, 'material', CFG, T0)).toBeNull();
    rollDay(s, T0 + 24 * HOUR);
    expect(quotaBlock(s, 'wage', CFG, T0 + 24 * HOUR)).toBeNull();
  });
});

describe('材料缺口', () => {
  it('按低于目标等级的同链物品计算，含待领取栏', () => {
    const s = veteran();
    expect(materialGap(s, 'cloth_4')).toBe(8);
    fillBoard(s, ['cloth_3', 'cloth_1', 'wood_3', 'cloth_2']);
    expect(materialGap(s, 'cloth_4')).toBe(1); // 4 + 1 + 2 = 7
    s.board.pending.push('cloth_1');
    expect(materialGap(s, 'cloth_4')).toBe(0);
  });

  it('已有目标物品时缺口为 0；更高级的物品拆不回来，不计入', () => {
    const s = veteran();
    fillBoard(s, ['cloth_5', 'cloth_2']);
    expect(materialGap(s, 'cloth_4')).toBe(6);
    s.board.cells[2] = 'cloth_4';
    expect(materialGap(s, 'cloth_4')).toBe(0);
  });
});

describe('材料补给入口', () => {
  function ready() {
    const s = veteran();
    fillBoard(s, ['cloth_3', 'cloth_2']);
    setTarget(s, 'cloth_4', 'o1');
    s.energy = { current: 0, updatedAt: T0 };
    return s;
  }

  it('体力不足且缺口不超过 8 时出现，按缺口发放', () => {
    expect(materialOffer(ready(), CFG, T0)).toMatchObject({
      item: 'cloth_1',
      count: 2,
      orderId: 'o1',
    });
  });

  it('体力够补齐缺口时不出现', () => {
    const s = ready();
    s.energy.current = 2;
    expect(materialOffer(s, CFG, T0)).toBeNull();
  });

  it('没有目标、缺口超过 8 时不出现', () => {
    const s = ready();
    s.target = null;
    expect(materialOffer(s, CFG, T0)).toBeNull();
    setTarget(s, 'cloth_5');
    s.board.cells.fill(null);
    expect(materialGap(s, 'cloth_5')).toBe(16);
    expect(materialOffer(s, CFG, T0)).toBeNull();
  });

  it('同一个目标只提示一次，换目标后可以再提示', () => {
    const s = ready();
    const offer = materialOffer(s, CFG, T0)!;
    markMaterialOfferShown(s, offer, T0);
    expect(materialOffer(s, CFG, T0 + HOUR)).toBeNull();
    s.energy = { current: 0, updatedAt: T0 + HOUR };
    setTarget(s, 'cloth_4');
    expect(materialOffer(s, CFG, T0 + HOUR)).not.toBeNull();
  });
});

describe('发奖账本', () => {
  it('看完：发奖一次、次数加一；重复回调不重复发', () => {
    const s = veteran();
    const id = createPending(s, 'wage', { kind: 'coins', amount: 30 }, T0, 'test:1');
    expect(grantOnce(s, id)).toBe(true);
    expect(grantOnce(s, id)).toBe(false);
    expect(cancelClaim(s, id)).toBe(false);
    expect(s.coins).toBe(30);
    expect(s.ads.used.wage).toBe(1);
  });

  it('提前关闭：不发奖、次数不变', () => {
    const s = veteran();
    const id = createPending(s, 'wage', { kind: 'coins', amount: 30 }, T0, 'test:2');
    expect(cancelClaim(s, id)).toBe(true);
    expect(grantOnce(s, id)).toBe(false);
    expect(s.coins).toBe(0);
    expect(s.ads.used.wage).toBe(0);
  });

  it('棋盘满了，材料进待领取栏', () => {
    const s = veteran();
    fillAll(s, 'wood_1');
    const reward = { kind: 'materials', item: 'cloth_1', count: 3, orderId: null } as const;
    grantOnce(s, createPending(s, 'material', reward, T0, 'test:3'));
    expect(s.board.pending).toEqual(['cloth_1', 'cloth_1', 'cloth_1']);
  });

  it('播放中杀掉小游戏：重启后改为 cancelled，不发奖，棋盘完好', () => {
    const s = veteran();
    fillBoard(s, ['cloth_3']);
    const id = createPending(s, 'wage', { kind: 'coins', amount: 30 }, T0, 'test:4');
    const r = loadSave(serialize(s), T0 + 60_000);
    if (r.kind !== 'ok') throw new Error(r.kind);
    const loaded = r.state;
    expect(loaded.ads.ledger.find((c) => c.id === id)!.status).toBe('cancelled');
    expect(grantOnce(loaded, id)).toBe(false);
    expect(loaded.coins).toBe(0);
    expect(loaded.ads.used.wage).toBe(0);
    expect(loaded.board.cells[0]).toBe('cloth_3');
  });

  it('账本不会无限增长', () => {
    const s = veteran();
    for (let i = 0; i < 80; i++) {
      cancelClaim(s, createPending(s, 'wage', { kind: 'coins', amount: 1 }, T0, `test:${i}`));
    }
    expect(s.ads.ledger.length).toBeLessThanOrEqual(50);
  });
});

describe('订单奖金入口', () => {
  it('与基础工资等额，有收藏目标时给出加领后的差额', () => {
    const s = veteran();
    s.coins = 60;
    s.home.wishlist = 'window_cushion'; // 120
    expect(wageOffer(s, ORDER, CFG, T0)).toEqual({
      slot: 'wage',
      orderId: 'o1',
      amount: 30,
      wishlistShortAfter: 30,
      furniture: 'window_cushion',
      price: 120,
    });
  });

  it('小单（工资低于 20）不出入口，除非翻倍后正好够买下收藏的家具', () => {
    const s = veteran();
    const small = { ...ORDER, wage: 15 };
    expect(wageOffer(s, small, CFG, T0)).toBeNull();
    s.coins = 105;
    s.home.wishlist = 'window_cushion'; // 120，还差 15
    expect(wageOffer(s, small, CFG, T0)).toMatchObject({ amount: 15, wishlistShortAfter: 0, furniture: 'window_cushion' });
    s.coins = 90; // 还差 30，翻倍也不够
    expect(wageOffer(s, small, CFG, T0)).toBeNull();
  });

  it('没收藏家具时，弹窗锚定已开放房间里最接近买得起、还没拥有的家具；家具买齐了就不锚定', () => {
    const s = veteran();
    s.coins = 140;
    expect(nearestFurniture(s)).toBe('window_cushion'); // 120，已经买得起
    s.home.furnitureOwned.push('window_cushion');
    expect(nearestFurniture(s)).toBe('cardboard_box'); // 150，差 10
    expect(wageOffer(s, ORDER, CFG, T0)).toMatchObject({ furniture: 'cardboard_box', wishlistShortAfter: null });
    // 卧室没开放：卧室的家具不算
    expect(nearestFurniture(s)).not.toBe('cat_bed');
    s.home.furnitureOwned = FURNITURE.map((f) => f.id);
    expect(nearestFurniture(s)).toBeNull();
    expect(wageOffer(s, ORDER, CFG, T0)?.furniture).toBeNull();
  });

  it('这张订单看过材料广告后，不再出现奖金入口', () => {
    const s = veteran();
    const reward = { kind: 'materials', item: 'cloth_1', count: 2, orderId: 'o1' } as const;
    grantOnce(s, createPending(s, 'material', reward, T0, 'test:6'));
    expect(wageOffer(s, ORDER, CFG, T0 + HOUR)).toBeNull();
    expect(wageOffer(s, { ...ORDER, id: 'o2' }, CFG, T0 + HOUR)).not.toBeNull();
  });
});

describe('存档', () => {
  it('空、损坏、无版本号', () => {
    expect(loadSave(null, T0).kind).toBe('empty');
    expect(loadSave('{oops', T0).kind).toBe('corrupt');
    expect(loadSave('{"coins":3}', T0).kind).toBe('corrupt');
  });

  it('来自更新版本的存档不覆盖，提示更新', () => {
    expect(loadSave('{"version":99}', T0)).toEqual({ kind: 'tooNew', version: 99 });
  });

  it('当前版本缺字段时用默认值补齐', () => {
    const raw = JSON.parse(serialize(veteran()));
    delete raw.cats.xiaoju.flags;
    delete raw.ads.offeredMaterialKeys;
    const r = loadSave(JSON.stringify(raw), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBeNull();
    expect(catOf(r.state).flags.fullBelly).toBe(false);
    expect(r.state.ads.offeredMaterialKeys).toEqual([]);
  });
});

describe('材料补给：自动找目标', () => {
  it('体力用完时点生成器：从订单里找这条链上缺 1～8 个材料的物品，缺得最少的优先；缺太多、没订单时不找', () => {
    const s = veteran();
    s.orders.active = [
      { id: 'a', customer: 'ajian', items: ['cloth_4'], wage: 20 },
      { id: 'b', customer: 'grandma', items: ['cloth_3', 'food_3'], wage: 30 },
    ];
    s.board.cells.fill(null);
    s.board.cells[0] = 'cloth_2';
    // cloth_3 要 4 个布条，有一个 cloth_2（2 个）→ 缺 2；cloth_4 缺 6
    expect(autoMaterialTarget(s, 'cloth', CFG)).toEqual({ item: 'cloth_3', orderId: 'b' });
    expect(autoMaterialTarget(s, 'wood', CFG)).toBeNull();
    s.orders.active = [{ id: 'c', customer: 'ajian', items: ['cloth_5'], wage: 40 }];
    expect(autoMaterialTarget(s, 'cloth', CFG)).toBeNull(); // 缺 14 个，超过 8
  });
});

describe('材料补给：Game.materialOfferFor', () => {
  /** 体力用完、订单里有一件缺 4 个布条的小布球；now 可以往后拨 */
  function setup() {
    const s = veteran();
    s.board.cells.fill(null);
    s.orders.active = [{ id: 'a', customer: 'ajian', items: ['cloth_3'], wage: 30 }];
    s.energy = { current: 0, updatedAt: T0 };
    const clock = { now: T0 };
    const game = new Game(s, { now: () => clock.now, rng: seededRng(1), adConfig: () => CFG });
    return { s, game, clock };
  }

  it('入口显示不出来（广告没加载好）时，玩家原来的目标和编号都不动', () => {
    const { s, game } = setup();
    setTarget(s, 'cloth_5'); // 缺 14 个，超过上限，本身没有入口
    const before = { target: { ...s.target! }, next: s.nextTargetId };
    expect(game.materialOfferFor('cloth', () => false)).toBeNull();
    expect(s.target).toEqual(before.target);
    expect(s.nextTargetId).toBe(before.next);
    // 能显示时才换成自动找到的目标
    const offer = game.materialOfferFor('cloth', () => true);
    expect(offer).toMatchObject({ target: 'cloth_3', orderId: 'a', count: 4 });
    expect(s.target).toMatchObject({ item: 'cloth_3', orderId: 'a' });
  });

  it('当前目标在这条链上、能补给但显示不出来：同样不算提示过', () => {
    const { s, game } = setup();
    setTarget(s, 'cloth_3', 'a');
    const id = s.target!.id;
    expect(game.materialOfferFor('cloth', () => false)).toBeNull();
    expect(s.ads.offeredTargetIds).not.toContain(id);
    expect(game.materialOfferFor('cloth')).toMatchObject({ targetId: id });
  });

  it('同一订单的同一物品提示过、拒绝过：过了间隔再点生成器不会当成新目标再弹', () => {
    const { s, game, clock } = setup();
    const offer = game.materialOfferFor('cloth')!;
    expect(offer).not.toBeNull();
    game.offerShown(offer);
    game.refuseAd('material');
    const id = s.target!.id;
    clock.now = T0 + 10 * 60_000;
    s.energy = { current: 0, updatedAt: clock.now };
    expect(game.materialOfferFor('cloth')).toBeNull();
    expect(s.target!.id).toBe(id);
    expect(s.ads.refusals.material).toBe(1);
  });

  it('拒绝玩具盒补给后，切到食材篮再过冷却切回玩具盒：同一订单不会第二次弹出', () => {
    const { s, game, clock } = setup();
    catOf(s).level = 2; // 解锁厨房链
    s.orders.active = [
      { id: 'a', customer: 'ajian', items: ['cloth_3'], wage: 30 },
      { id: 'b', customer: 'grandma', items: ['food_3'], wage: 30 },
    ];
    // 1. 点玩具盒 → 拒绝小布球补给
    const clothOffer = game.materialOfferFor('cloth')!;
    expect(clothOffer).toMatchObject({ target: 'cloth_3', orderId: 'a', count: 4 });
    game.offerShown(clothOffer);
    game.refuseAd('material');
    // 2. 过冷却切到食材篮 → 触发并拒绝鱼干拼盘补给（此时 state.target 被切到 food_3）
    clock.now = T0 + 10 * 60_000;
    s.energy = { current: 0, updatedAt: clock.now };
    const foodOffer = game.materialOfferFor('food')!;
    expect(foodOffer).toMatchObject({ target: 'food_3', orderId: 'b', count: 4 });
    game.offerShown(foodOffer);
    game.refuseAd('material');
    // 3. 再过冷却切回玩具盒 → 同一订单 a 不能再弹出「还差 4 个布条」
    clock.now = T0 + 20 * 60_000;
    s.energy = { current: 0, updatedAt: clock.now };
    const targetBefore = { ...s.target! };
    expect(game.materialOfferFor('cloth')).toBeNull();
    expect(s.target).toEqual(targetBefore);
    // 跨天后清空已提示记录，次日可正常重新提示
    clock.now = T0 + 24 * HOUR;
    s.energy = { current: 0, updatedAt: clock.now };
    expect(game.materialOfferFor('cloth')).toMatchObject({ target: 'cloth_3', orderId: 'a', count: 4 });
  });
});
