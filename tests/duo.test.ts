import { afterEach, describe, expect, it } from 'vitest';
import {
  addXp, albumOpen, balance, configureBalance, defaultPlacement, DUO_PHOTOS, EXTRA_PHOTOS, feed, Game, interactStray, loadSave, pet,
  photoCaption, photoDef, photoProgress, playWithToy, progressLevel, resetBalance, seededRng, settleNewFurniture, visitHome,
  xueqiuHangout, DEFAULT_AD_CONFIG, PHOTOS, XUEQIU_PHOTOS, type GameState,
} from '../src/core';
import { freshState } from './helpers';

const HOUR = 3_600_000;
/** 晴天下午 3 点（白天、不是深夜） */
const T = new Date(2026, 10, 16, 15, 0).getTime();

/** 小橘 7 级、雪球刚住进来 */
function withXueqiu(now = T): GameState {
  const s = freshState(now);
  addXp(s.cats.xiaoju, balance().cat.levelXp[6]!);
  s.home.stray = { trust: 4, lastSeenAt: null, present: true, ate: null };
  interactStray(s, now);
  return s;
}

afterEach(() => resetBalance());

describe('雪球与小橘：18 张照片', () => {
  it('12 张雪球 + 6 张双猫，都有留白日记；不算进原来那本日记，也不影响珍藏相册的开放', () => {
    expect(XUEQIU_PHOTOS).toHaveLength(12);
    expect(DUO_PHOTOS).toHaveLength(6);
    expect(EXTRA_PHOTOS.every((p) => photoCaption(p.id).length > 0 && photoCaption(p.id).length <= 28)).toBe(true);
    expect(EXTRA_PHOTOS.every((p) => !PHOTOS.includes(p))).toBe(true);
    expect(photoDef('photo_duo_03')?.title).toBe('并排看窗外');
    const s = withXueqiu();
    s.diary.photos.push(...EXTRA_PHOTOS.map((p) => p.id));
    expect(photoProgress(s)).toEqual({ got: 0, total: 36 });
    s.diary.photos.push(...PHOTOS.slice(0, 35).map((p) => p.id));
    expect(albumOpen(s)).toBe(false);
  });
});

describe('雪球与小橘：点哪只照顾哪只', () => {
  it('摸雪球只给雪球加亲密度、只让雪球进冷却；摸 3 次拍到「端庄揣手」', () => {
    const s = withXueqiu();
    const xj = { ...s.cats.xiaoju };
    let now = T;
    for (let i = 0; i < 3; i++) {
      const r = pet(s, now, 'xueqiu');
      expect(r.ok, `第 ${i + 1} 次`).toBe(true);
      now += balance().cat.petCooldownMs;
    }
    expect(s.cats.xueqiu!.petCount).toBe(3);
    expect(s.diary.photos).toContain('photo_xq_02');
    expect(s.cats.xiaoju.xp).toBe(xj.xp);
    expect(s.cats.xiaoju.lastPetAt).toBe(xj.lastPetAt);
    // 雪球刚摸过，小橘照样能摸
    expect(pet(s, now - balance().cat.petCooldownMs + 1000, 'xueqiu').ok).toBe(false);
    expect(pet(s, now - balance().cat.petCooldownMs + 1000).ok).toBe(true);
  });

  it('喂雪球、逗雪球：用的是同一个食物柜和玩具箱，亲密度和首次照片只算雪球；解锁进度仍按小橘', () => {
    const s = withXueqiu();
    s.home.food = ['food_3', 'food_4'];
    s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    s.cats.xueqiu!.satiety = 40;
    const xjXp = s.cats.xiaoju.xp;
    const fed = feed(s, 0, T, 'xueqiu');
    expect(fed.ok && fed.newPhotos).toEqual(['photo_xq_03']);
    expect(s.home.food).toEqual(['food_4']);
    expect(s.cats.xueqiu!.satiety).toBeGreaterThan(40);
    const played = playWithToy(s, 0, T, 'xueqiu');
    expect(played.ok && played.newPhotos).toEqual(['photo_xq_06']);
    expect(s.home.toys[0]?.usesLeft).toBe(2);
    expect(s.cats.xiaoju.xp).toBe(xjXp);
    // 小橘没吃过鱼干拼盘：它自己的「鱼干拼盘」照片还没有
    expect(s.diary.photos).not.toContain('photo_food_01');
    expect(progressLevel(s)).toBe(7);
  });

  it('雪球饿了不肯玩', () => {
    const s = withXueqiu();
    s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    s.cats.xueqiu!.satiety = 5;
    expect(playWithToy(s, 0, T, 'xueqiu')).toEqual({ ok: false, reason: 'hungry' });
  });

  it('今日心愿任一只猫完成都算，亲密度加在做到的那只身上；每天仍只有一个', () => {
    const s = withXueqiu();
    let now = T;
    const game = new Game(s, { now: () => now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const events: unknown[] = [];
    game.on((e) => { if (e.type === 'wishCompleted') events.push(e); });
    game.visitHome();
    s.home.wish = { dayKey: s.dayKey, goal: { kind: 'pet' }, completed: false };
    const before = { xj: s.cats.xiaoju.xp, xq: s.cats.xueqiu!.xp };
    const r = game.pet('xueqiu');
    expect(r.ok && r.wishBonus).toBe(balance().cat.wishBonusXp);
    expect(s.cats.xueqiu!.xp).toBeGreaterThanOrEqual(before.xq + balance().cat.wishBonusXp);
    expect(events).toEqual([{ type: 'wishCompleted', cat: 'xueqiu', goal: { kind: 'pet' }, bonusXp: balance().cat.wishBonusXp }]);
    now += 1000;
    const again = game.pet();
    expect(again.ok && again.wishBonus).toBe(0);
    expect(s.cats.xiaoju.xp).toBe(before.xj + balance().cat.xpPerInteraction);
  });

  it('雪球也会去用新家具：第一次用猫窝拍到「白云枕头」', () => {
    const s = withXueqiu();
    s.home.furnitureOwned.push('cat_bed');
    s.home.layout.push(defaultPlacement('cat_bed'));
    const r = settleNewFurniture(s, T);
    expect(r.map((x) => x.cat)).toEqual(['xiaoju', 'xueqiu']);
    expect(s.diary.photos).toContain('photo_xq_08');
    expect(s.diary.photos).toContain('photo_furn_cat_bed');
  });
});

describe('雪球与小橘：双猫同框', () => {
  const always = () => configureBalance({ adoption: { duoPhotoChance: 1 } });
  function placed(s: GameState, id: Parameters<typeof defaultPlacement>[0]) {
    s.home.furnitureOwned.push(id);
    s.home.layout.push(defaultPlacement(id));
    s.cats.xiaoju.furnitureUsed.push(id);
    s.cats.xueqiu?.furnitureUsed.push(id);
  }

  it('雪球住进来之前绝不出现双猫照片', () => {
    always();
    const s = freshState(T);
    addXp(s.cats.xiaoju, balance().cat.levelXp[6]!);
    placed(s, 'cardboard_box');
    for (let i = 0; i < 20; i++) expect(visitHome(s, T + i * HOUR, seededRng(i)).duoPhoto).toBeNull();
    expect(s.diary.photos.some((id) => id.startsWith('photo_duo_'))).toBe(false);
  });

  it('条件对上就能拍到：摆着纸箱 →「挤进一个纸箱」，记日期，+5 亲密度记在雪球身上', () => {
    always();
    const s = withXueqiu();
    s.dayKey = 20261116;
    placed(s, 'cardboard_box');
    // 晚上 8 点：不是白天，只有纸箱这张对得上
    const now = new Date(2026, 10, 16, 20, 0).getTime();
    const xq = s.cats.xueqiu!.xp;
    const v = visitHome(s, now, seededRng(3));
    expect(v.duoPhoto).toBe('photo_duo_01');
    expect(s.diary.photoDates.photo_duo_01).toBe(now);
    expect(v.cats.find((c) => c.cat === 'xueqiu')?.newPhotos).toContain('photo_duo_01');
    expect(s.cats.xueqiu!.xp).toBeGreaterThanOrEqual(xq + balance().cat.xpFirstReaction);
  });

  it('小橘溜出门在外：不拍双猫照片；刚回来（礼物卡还没收）能拍到「门口双人组」', () => {
    always();
    const s = withXueqiu();
    const night = new Date(2026, 10, 16, 20, 0).getTime();
    s.home.outing = { departAt: night - HOUR, returnAt: night + HOUR, packedItem: null, spot: 'garden' };
    expect(visitHome(s, night, seededRng(1)).duoPhoto).toBeNull();
    s.home.outing = null;
    s.home.pendingArrival = { item: null, spot: 'garden', returnedAt: night - 60_000 } as unknown as GameState['home']['pendingArrival'];
    expect(visitHome(s, night + 2 * HOUR, seededRng(1)).duoPhoto).toBe('photo_duo_06');
  });

  it('概率不中、或条件都对不上时不拍', () => {
    const s = withXueqiu();
    placed(s, 'cardboard_box');
    configureBalance({ adoption: { duoPhotoChance: 0 } });
    expect(visitHome(s, T, seededRng(1)).duoPhoto).toBeNull();
    always();
    const t = withXueqiu();
    // 晚上、没纸箱、两只都没到 3 级、没逗够、小橘没出门：一张都对不上
    expect(visitHome(t, new Date(2026, 10, 16, 20, 0).getTime(), seededRng(1)).duoPhoto).toBeNull();
  });
});

describe('雪球与小橘：待在哪个房间、存档', () => {
  it('每次回家按时刻决定：多数时候跟着小橘，其余待在客厅或卧室；同一刻结果固定', () => {
    const s = withXueqiu();
    const picks = Array.from({ length: 200 }, (_, i) => xueqiuHangout(s, T + i * 61_000));
    const follow = picks.filter((p) => p === 'follow').length;
    expect(follow).toBeGreaterThan(110);
    expect(follow).toBeLessThan(170);
    expect(picks.every((p) => p === 'follow' || p === 'livingroom' || p === 'bedroom')).toBe(true);
    expect(xueqiuHangout(s, T)).toBe(xueqiuHangout(s, T));
    configureBalance({ adoption: { followChance: 0 } });
    expect(xueqiuHangout(s, T)).not.toBe('follow');
  });

  it('老存档里的雪球没有摸的次数：读档补 0', () => {
    const s = withXueqiu();
    const raw = JSON.parse(JSON.stringify(s)) as Record<string, any>;
    delete raw.cats.xueqiu.petCount;
    delete raw.cats.xiaoju.petCount;
    const r = loadSave(JSON.stringify(raw), T);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.cats.xueqiu?.petCount).toBe(0);
    expect(r.state.cats.xiaoju.petCount).toBe(0);
  });
});
