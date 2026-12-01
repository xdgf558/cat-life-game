import { afterEach, describe, expect, it } from 'vitest';
import {
  addXp, balance, buyFurniture, buyRoomSkin, configureBalance, createCatState, equipRoomSkin, FURNITURE, furnitureLock, Game,
  DEFAULT_AD_CONFIG, isNightSaleTime, loadSave, nearestFurniture, nightSale, photoProgress, PHOTOS, placeFurniture, priceNow,
  resetBalance, roomUnlocked, ROOM_SKINS, SAVE_VERSION, salePrice, seededRng, serialize, settleNewFurniture, THEME_GOODS, wageOffer, wishlistShortfall, xueqiuHangout,
  type FurnitureId, type GameState,
} from '../src/core';
import { ASSETS, assetsIn } from '../src/render/assetList';
import { freshState } from './helpers';

/** 2026-11-20 白天 15:00 */
const DAY = new Date(2026, 10, 20, 15, 0).getTime();
const at = (h: number, m = 0, d = 20) => new Date(2026, 10, d, h, m).getTime();

/** 小橘 level 级；xueqiu 给了就让雪球住进来，到那一级 */
function state(level: number, xueqiu?: number): GameState {
  const s = freshState(DAY);
  addXp(s.cats.xiaoju, level > 1 ? balance().cat.levelXp[level - 1]! : 0);
  if (xueqiu) {
    s.cats.xueqiu = createCatState('xueqiu', DAY);
    addXp(s.cats.xueqiu, xueqiu > 1 ? balance().cat.levelXp[xueqiu - 1]! : 0);
  }
  s.coins = 100_000;
  return s;
}

afterEach(() => resetBalance());

describe('阳光阳台与主题家具：8 级开放', () => {
  it('7 级：进不了阳台，买不了主题家具和换色；8 级都开放', () => {
    const s7 = state(7, 6);
    expect(roomUnlocked(s7, 'balcony')).toBe(false);
    expect(buyFurniture(s7, 'winter_heater', DAY)).toEqual({ ok: false, reason: 'themeLocked' });
    expect(buyFurniture(s7, 'spring_sakura_pot', DAY)).toEqual({ ok: false, reason: 'themeLocked' });
    expect(buyRoomSkin(s7, 'skin_mint', DAY)).toEqual({ ok: false, reason: 'themeLocked' });
    // 日常家具照旧
    expect(buyFurniture(s7, 'window_cushion', DAY).ok).toBe(true);
    const s8 = state(8, 6);
    expect(roomUnlocked(s8, 'balcony')).toBe(true);
    expect(buyFurniture(s8, 'winter_heater', DAY)).toEqual({ ok: true, furniture: 'winter_heater', price: 620 });
    expect(buyFurniture(s8, 'spring_sakura_pot', DAY).ok).toBe(true);
    expect(s8.home.layout.find((p) => p.id === 'spring_sakura_pot')?.room).toBe('balcony');
    expect(buyRoomSkin(s8, 'skin_mint', DAY).ok).toBe(true);
  });

  it('每套两件要雪球的亲密度：猫窝和野餐垫 3 级，被炉和摇椅 5 级；雪球还没住进来时也买不了', () => {
    const gated = FURNITURE.filter((f) => f.xueqiuLevel).map((f) => [f.id, f.xueqiuLevel]);
    expect(Object.fromEntries(gated)).toEqual({ winter_knit_bed: 3, winter_kotatsu: 5, spring_picnic_mat: 3, spring_rattan_chair: 5 });
    const none = state(8);
    expect(furnitureLock(none, 'winter_knit_bed')).toEqual({ kind: 'xueqiu', level: 3 });
    expect(buyFurniture(none, 'winter_knit_bed', DAY)).toEqual({ ok: false, reason: 'xueqiuLevel' });
    const two = state(8, 2);
    expect(buyFurniture(two, 'spring_picnic_mat', DAY)).toEqual({ ok: false, reason: 'xueqiuLevel' });
    const three = state(8, 3);
    expect(buyFurniture(three, 'spring_picnic_mat', DAY).ok).toBe(true);
    expect(buyFurniture(three, 'winter_kotatsu', DAY)).toEqual({ ok: false, reason: 'xueqiuLevel' });
    const five = state(8, 5);
    expect(buyFurniture(five, 'winter_kotatsu', DAY).ok).toBe(true);
    expect(buyFurniture(five, 'spring_rattan_chair', DAY).ok).toBe(true);
    // 小橘没到 8 级时，先说主题没开放
    expect(furnitureLock(state(7, 5), 'winter_kotatsu')).toEqual({ kind: 'theme', level: 8 });
  });

  it('两套主题家具 + 三种换色合计 13,200 金币（暖冬 5,200、樱春 5,600、换色 2,400）', () => {
    const sum = (theme: string) => FURNITURE.filter((f) => f.theme === theme).reduce((n, f) => n + f.price!, 0);
    expect(sum('winter')).toBe(5200);
    expect(sum('spring')).toBe(5600);
    expect(ROOM_SKINS.reduce((n, s) => n + s.price, 0)).toBe(2400);
    expect(THEME_GOODS).toHaveLength(19);
  });

  it('主题家具不加进原来那本日记（仍是 36 张），用了也不拍照、不加亲密度', () => {
    expect(PHOTOS).toHaveLength(36);
    expect(PHOTOS.some((p) => /winter_|spring_/.test(p.id))).toBe(false);
    const s = state(8);
    const xp = s.cats.xiaoju.xp;
    buyFurniture(s, 'winter_heater', DAY);
    const r = settleNewFurniture(s, DAY);
    expect(r[0]?.furnitureUsed).toEqual(['winter_heater']);
    expect(r[0]?.newPhotos).toEqual([]);
    expect(s.cats.xiaoju.xp).toBe(xp);
    expect(photoProgress(s).total).toBe(36);
  });

  it('所有家具都能摆进阳台（7 级时不行），主题家具也能摆回客厅', () => {
    const s7 = state(7);
    s7.home.furnitureOwned.push('plant');
    expect(placeFurniture(s7, 'plant', 'balcony', 0.5, 0.7)).toEqual({ ok: false, reason: 'roomLocked' });
    const s = state(8);
    s.home.furnitureOwned.push('plant', 'spring_windchime');
    expect(placeFurniture(s, 'plant', 'balcony', 0.5, 0.7).ok).toBe(true);
    const chime = placeFurniture(s, 'spring_windchime', 'livingroom', 0.5, 0.4);
    expect(chime.ok && chime.placed.room).toBe('livingroom');
  });

  it('收藏奖金推荐的家具：主题没开放、雪球亲密度不够的不推荐', () => {
    const s = state(7);
    s.coins = 0;
    s.home.furnitureOwned = FURNITURE.filter((f) => !f.theme && f.price !== null).map((f) => f.id);
    expect(nearestFurniture(s)).toBeNull();
    const s8 = state(8);
    s8.coins = 470;
    s8.home.furnitureOwned = FURNITURE.filter((f) => !f.theme && f.price !== null).map((f) => f.id);
    // 最便宜的风铃 460；雪球没住进来，3 级的野餐垫（540）也不会出现
    expect(nearestFurniture(s8)).toBe('spring_windchime');
  });

  it('8 级后雪球没跟着时也会待在阳台晒太阳', () => {
    configureBalance({ adoption: { followChance: 0 } });
    const s = state(8, 2);
    const rooms = new Set(Array.from({ length: 120 }, (_, i) => xueqiuHangout(s, DAY + i * 61_000)));
    expect(rooms).toEqual(new Set(['livingroom', 'bedroom', 'balcony']));
    expect(new Set(Array.from({ length: 120 }, (_, i) => xueqiuHangout(state(7, 2), DAY + i * 61_000)))).toEqual(new Set(['livingroom', 'bedroom']));
  });
});

describe('夜间六折：22:00～24:00 每晚随机 1～3 件', () => {
  it('只在 22:00～23:59 打折，21:59 和 0:00 都是原价', () => {
    expect(isNightSaleTime(at(21, 59))).toBe(false);
    expect(isNightSaleTime(at(22, 0))).toBe(true);
    expect(isNightSaleTime(at(23, 59))).toBe(true);
    expect(isNightSaleTime(at(0, 0, 21))).toBe(false);
    expect(nightSale(at(21, 59))).toEqual([]);
    expect(nightSale(at(0, 0, 21))).toEqual([]);
  });

  it('同一晚反复进店都是同几件；每晚 1～3 件、不重复；60 个晚上 1、2、3 件都出现过，19 件都轮得到', () => {
    expect(nightSale(at(22, 1))).toEqual(nightSale(at(23, 58)));
    const counts = new Set<number>();
    const seen = new Set<string>();
    for (let d = 0; d < 60; d++) {
      const t = new Date(2026, 10, 1 + d, 22, 30).getTime();
      const sale = nightSale(t);
      expect(sale.length).toBeGreaterThanOrEqual(1);
      expect(sale.length).toBeLessThanOrEqual(3);
      expect(new Set(sale).size).toBe(sale.length);
      expect(sale.every((id) => THEME_GOODS.includes(id))).toBe(true);
      counts.add(sale.length);
      sale.forEach((id) => seen.add(id));
    }
    expect(counts).toEqual(new Set([1, 2, 3]));
    expect(seen.size).toBe(THEME_GOODS.length);
  });

  it('六折取整到 10：780 → 470，460 → 280，800 → 480；日常家具不打折', () => {
    expect(salePrice(780)).toBe(470);
    expect(salePrice(460)).toBe(280);
    expect(salePrice(800)).toBe(480);
    const night = at(22, 30);
    expect(priceNow('window_cushion', night)).toBe(120);
    for (const id of nightSale(night)) expect(priceNow(id, night)).toBe(salePrice(priceNow(id, DAY)));
  });

  it('夜里按折后价买下（家具和换色都是），过了 24 点恢复原价', () => {
    // 找一个打折的晚上：既有家具又有换色（各自按日期定）
    let night = 0;
    for (let d = 1; d < 400 && !night; d++) {
      const t = new Date(2026, 0, d, 22, 30).getTime();
      const sale = nightSale(t);
      if (sale.some((id) => id.startsWith('skin_')) && sale.some((id) => !id.startsWith('skin_'))) night = t;
    }
    expect(night).toBeGreaterThan(0);
    const sale = nightSale(night);
    const furn = sale.find((id) => !id.startsWith('skin_')) as FurnitureId;
    const skin = sale.find((id) => id.startsWith('skin_')) as 'skin_honey';
    const s = state(8, 5);
    const r = buyFurniture(s, furn, night);
    expect(r).toEqual({ ok: true, furniture: furn, price: salePrice(FURNITURE.find((f) => f.id === furn)!.price!) });
    const before = s.coins;
    expect(buyRoomSkin(s, skin, night)).toEqual({ ok: true, skin, price: 480 });
    expect(s.coins).toBe(before - 480);
    expect(priceNow(skin, night + 2 * 3_600_000)).toBe(800);
  });

  it('Game 按当前时间算价：22:30 买打折的那件扣折后价', () => {
    const night = at(22, 30);
    const id = nightSale(night).find((x) => !x.startsWith('skin_')) ?? null;
    const s = state(8, 5);
    const game = new Game(s, { now: () => night, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    if (id) {
      const before = s.coins;
      const r = game.buyFurniture(id as FurnitureId);
      expect(r.ok && r.price).toBe(priceNow(id, night));
      expect(s.coins).toBe(before - priceNow(id, night));
    } else {
      const skin = nightSale(night)[0] as 'skin_mint';
      expect(game.buyRoomSkin(skin)).toEqual({ ok: true, skin, price: 480 });
    }
  });
});

describe('墙地换色', () => {
  it('新存档用默认的；买下就换上，可以随时换回默认或别的已买的；没买的换不上', () => {
    const s = state(8);
    expect(s.home.skinsOwned).toEqual(['skin_default']);
    expect(s.home.activeSkin).toBe('skin_default');
    expect(equipRoomSkin(s, 'skin_honey')).toEqual({ ok: false, reason: 'notOwned' });
    expect(buyRoomSkin(s, 'skin_honey', DAY)).toEqual({ ok: true, skin: 'skin_honey', price: 800 });
    expect(s.home.activeSkin).toBe('skin_honey');
    expect(buyRoomSkin(s, 'skin_honey', DAY)).toEqual({ ok: false, reason: 'owned' });
    expect(equipRoomSkin(s, 'skin_default').ok).toBe(true);
    expect(s.home.activeSkin).toBe('skin_default');
    s.coins = 10;
    expect(buyRoomSkin(s, 'skin_sakura', DAY)).toEqual({ ok: false, reason: 'notEnoughCoins' });
  });
});

describe('存档 v7 → v8', () => {
  it('v7 存档升级后有默认换色，原来的家具和摆放都不动', () => {
    const s = state(6);
    s.home.furnitureOwned = ['window_cushion', 'cat_bed'];
    s.home.layout = [{ id: 'window_cushion', room: 'bedroom', x: 0.3, bottom: 0.7, flip: true }];
    const raw = JSON.parse(serialize(s)) as Record<string, any>;
    raw.version = 7;
    delete raw.home.skinsOwned;
    delete raw.home.activeSkin;
    const r = loadSave(JSON.stringify(raw), DAY);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBe(7);
    expect(r.state.version).toBe(SAVE_VERSION);
    expect(r.state.home.skinsOwned).toEqual(['skin_default']);
    expect(r.state.home.activeSkin).toBe('skin_default');
    expect(r.state.home.furnitureOwned).toEqual(['window_cushion', 'cat_bed']);
    expect(r.state.home.layout).toEqual([{ id: 'window_cushion', room: 'bedroom', x: 0.3, bottom: 0.7, flip: true }]);
  });

  it('读档清理换色：不认识的去掉，默认的补上，用着没买的换回默认', () => {
    const s = state(8);
    const raw = JSON.parse(serialize(s)) as Record<string, any>;
    raw.home.skinsOwned = ['skin_mint', 'skin_mint', 'skin_gold', 42];
    raw.home.activeSkin = 'skin_sakura';
    const r = loadSave(JSON.stringify(raw), DAY);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.skinsOwned).toEqual(['skin_default', 'skin_mint']);
    expect(r.state.home.activeSkin).toBe('skin_default');
    raw.home.activeSkin = 'skin_mint';
    const ok = loadSave(JSON.stringify(raw), DAY);
    expect(ok.kind === 'ok' && ok.state.home.activeSkin).toBe('skin_mint');
  });

  it('摆进阳台的主题家具存档往返不丢', () => {
    const s = state(8, 5);
    buyFurniture(s, 'spring_rattan_chair', DAY);
    const r = loadSave(serialize(s), DAY);
    expect(r.kind === 'ok' && r.state.home.layout.find((p) => p.id === 'spring_rattan_chair')?.room).toBe('balcony');
  });
});

describe('资源：themes 分包', () => {
  it('阳台三景、16 件主题家具、3 件换色挂饰都在 themes 分包；主包没有新增', () => {
    const themes = assetsIn('themes').map((a) => a.key).sort();
    expect(themes).toEqual([
      'bg_home_balcony', 'bg_home_balcony_night', 'bg_home_balcony_rain',
      ...FURNITURE.filter((f) => f.theme).map((f) => `furn_${f.id}`),
      'skin_deco_honey', 'skin_deco_mint', 'skin_deco_sakura',
      // PR C：园艺链（8 级）也在 themes 分包
      'gen_garden', 'item_garden_1', 'item_garden_2', 'item_garden_3', 'item_garden_4', 'item_garden_5',
    ].sort());
    expect(ASSETS.filter((a) => a.pkg === 'main').some((a) => /balcony|winter_|spring_|skin_deco/.test(a.key))).toBe(false);
    // 夜景、雨景按需解码（和其他房间的差分一样）
    expect(assetsIn('themes').filter((a) => /balcony_(night|rain)/.test(a.key)).every((a) => a.onDemand)).toBe(true);
  });
});

describe('PR #51 审查：价格一致、不承诺买不了的家具', () => {
  const CFG = { ...DEFAULT_AD_CONFIG, adEnabled: true };
  /** 风铃（460，六折 280）打折的某个晚上 22:30 */
  function chimeNight(): number {
    for (let d = 1; d < 800; d++) {
      const t = new Date(2026, 0, d, 22, 30).getTime();
      if (nightSale(t).includes('spring_windchime')) return t;
    }
    throw new Error('找不到风铃打折的晚上');
  }
  const veteran = (s: GameState) => { s.orders.completedTotal = 2; return s; };

  it('零点前按下、零点后松手：按下时看到 280，现在是 460，不买、不多扣', () => {
    const night = chimeNight();
    const s = state(8);
    s.coins = 1000;
    const midnight = new Date(night);
    midnight.setHours(24, 0, 0, 0);
    expect(buyFurniture(s, 'spring_windchime', midnight.getTime(), 280)).toEqual({ ok: false, reason: 'priceChanged', price: 460 });
    expect(s.coins).toBe(1000);
    expect(s.home.furnitureOwned).not.toContain('spring_windchime');
    // 价格没变就照常买
    expect(buyFurniture(s, 'spring_windchime', night, 280)).toEqual({ ok: true, furniture: 'spring_windchime', price: 280 });
    expect(s.coins).toBe(720);
    // 换色同理
    expect(buyRoomSkin(s, 'skin_mint', midnight.getTime(), 480)).toEqual({ ok: false, reason: 'priceChanged', price: 800 });
  });

  it('订单奖金按今晚的特价算：收藏风铃（特价 280），交 10 金币的小单再领一次刚好够买，奖金入口出现', () => {
    const night = chimeNight();
    const s = veteran(state(8));
    s.home.wishlist = 'spring_windchime';
    s.coins = 270;
    const offer = wageOffer(s, { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }, CFG, night);
    expect(offer).toMatchObject({ amount: 10, wishlistShortAfter: 0, furniture: 'spring_windchime', price: 280 });
  });

  it('交 20 金币的订单：差额按特价算，是 0 不是 180', () => {
    const night = chimeNight();
    const s = veteran(state(8));
    s.home.wishlist = 'spring_windchime';
    s.coins = 260;
    expect(wageOffer(s, { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 20 }, CFG, night))
      .toMatchObject({ wishlistShortAfter: 0, price: 280 });
    expect(wishlistShortfall(s, night)).toBe(20);
  });

  it('收藏了雪球亲密度不够的暖桌被炉：不算收藏目标，不承诺「看完就够买」，换成现在能买的家具', () => {
    const s = veteran(state(8));
    s.home.wishlist = 'winter_kotatsu';
    s.coins = 770;
    expect(wishlistShortfall(s, DAY)).toBeNull();
    // 小单：原来会因为「翻倍后正好够买被炉」给出入口
    expect(wageOffer(s, { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }, CFG, DAY)).toBeNull();
    const offer = wageOffer(s, { id: 'o2', customer: 'ajian', items: ['cloth_3'], wage: 30 }, CFG, DAY);
    expect(offer?.wishlistShortAfter).toBeNull();
    expect(offer?.furniture).not.toBe('winter_kotatsu');
    expect(furnitureLock(s, offer!.furniture!)).toBeNull();
    // 雪球到了 5 级：又算收藏目标
    s.cats.xueqiu = createCatState('xueqiu', DAY);
    addXp(s.cats.xueqiu, balance().cat.levelXp[4]!);
    expect(wishlistShortfall(s, DAY)).toBe(10);
  });
});
