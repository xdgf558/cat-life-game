import { describe, expect, it } from 'vitest';
import {
  ALBUM, albumOpen, albumProgress, albumReqMet, balance, catOf, DEFAULT_AD_CONFIG, dayKeyOf, Game, isRainyDay,
  PHOTOS, photoProgress, placeNewFurniture, rollAlbumPhoto, sequenceRng, storeFurniture,
  type AlbumPhotoDef, type FurnitureId, type GameEvent, type GameState,
} from '../src/core';
import { freshState } from './helpers';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const def = (id: string) => ALBUM.find((p) => p.id === id)!;
/** 拥有并摆在默认位置（和买下时一样） */
function own(s: GameState, ...ids: FurnitureId[]): void {
  for (const id of ids) {
    s.home.furnitureOwned.push(id);
    placeNewFurniture(s, id);
  }
}

/** 原来那本 36 张都集齐的存档 */
function complete(now = at(2026, 11, 16)): GameState {
  const s = freshState(now);
  s.diary.photos = PHOTOS.map((p) => p.id);
  return s;
}

/** 让这一级别的随机数区间命中：区间按 梦幻 → 珍贵 → 温馨 排 */
function bandValue(tier: AlbumPhotoDef['tier']): number {
  const c = balance().album;
  if (tier === 'dream') return c.dream / 2;
  if (tier === 'season') return c.dream + c.season / 2;
  return c.dream + c.season + c.cozy / 2;
}

describe('珍藏相册：照片清单', () => {
  it('36 张：温馨 18、珍贵 12、梦幻 6，编号不重复，都有标题和提示', () => {
    expect(ALBUM).toHaveLength(36);
    expect(new Set(ALBUM.map((p) => p.id)).size).toBe(36);
    expect(ALBUM.filter((p) => p.tier === 'cozy')).toHaveLength(18);
    expect(ALBUM.filter((p) => p.tier === 'season')).toHaveLength(12);
    expect(ALBUM.filter((p) => p.tier === 'dream')).toHaveLength(6);
    for (const p of ALBUM) {
      expect(p.title, p.id).toBeTruthy();
      expect(p.hint, p.id).toBeTruthy();
    }
    // 梦幻照片都要小橘睡着（夜里、不饿）、心情好
    for (const p of ALBUM.filter((x) => x.tier === 'dream')) expect(p.req).toMatchObject({ asleep: true, happy: true });
  });
});

describe('珍藏相册：开放与抽取', () => {
  it('原来那本没集齐时不开放、不出照片；集齐后才开放', () => {
    const s = freshState();
    s.diary.photos = PHOTOS.slice(0, 35).map((p) => p.id);
    expect(albumOpen(s)).toBe(false);
    expect(rollAlbumPhoto(s, at(2026, 11, 16), sequenceRng([bandValue('cozy'), 0]))).toBeNull();
    s.diary.photos.push(PHOTOS[35]!.id);
    expect(albumOpen(s)).toBe(true);
  });

  it('随机数落在温馨区间：从条件对上的温馨照片里挑一张，记进 diary.photos；原来那本仍是 36 / 36', () => {
    const s = complete();
    const id = rollAlbumPhoto(s, at(2026, 11, 16), sequenceRng([bandValue('cozy'), 0]));
    expect(def(id!).tier).toBe('cozy');
    expect(s.diary.photos).toContain(id);
    expect(photoProgress(s)).toEqual({ got: 36, total: 36 });
    expect(albumProgress(s)).toEqual({ got: 1, total: 36 });
    expect(albumProgress(s, 'cozy')).toEqual({ got: 1, total: 18 });
  });

  it('落在某个级别的区间但这个级别没有可拍的：这次什么都不出；超出所有区间也不出', () => {
    const s = complete(at(2026, 11, 16, 12)); // 中午：梦幻要夜里
    expect(rollAlbumPhoto(s, at(2026, 11, 16, 12), sequenceRng([bandValue('dream'), 0]))).toBeNull();
    const c = balance().album;
    expect(rollAlbumPhoto(s, at(2026, 11, 16, 12), sequenceRng([c.dream + c.season + c.cozy + 0.01, 0]))).toBeNull();
    expect(albumProgress(s).got).toBe(0);
  });

  it('梦幻照片：夜里、心情好时才可能拍到', () => {
    const night = at(2026, 11, 16, 23);
    const s = complete(night);
    catOf(s).mood = 50;
    expect(rollAlbumPhoto(s, night, sequenceRng([bandValue('dream'), 0]))).toBeNull();
    catOf(s).mood = 95;
    const id = rollAlbumPhoto(s, night, sequenceRng([bandValue('dream'), 0]));
    expect(def(id!).tier).toBe('dream');
  });

  it('小橘夜里饿了会醒着喊饿：这时拍不到梦幻照片，喂饱睡着后才行', () => {
    const night = at(2026, 11, 16, 23);
    const s = complete(night);
    catOf(s).mood = 95;
    catOf(s).satiety = 1;
    expect(albumReqMet(s, def('photo_dream_01'), night)).toBe(false);
    expect(rollAlbumPhoto(s, night, sequenceRng([bandValue('dream'), 0]))).toBeNull();
    catOf(s).satiety = 80;
    expect(albumReqMet(s, def('photo_dream_01'), night)).toBe(true);
  });

  it('最后一张梦幻要集齐其余 35 张；新手教程期间不出', () => {
    const night = at(2026, 11, 16, 23);
    const s = complete(night);
    catOf(s).mood = 95;
    const last = def('photo_dream_06');
    expect(albumReqMet(s, last, night)).toBe(false);
    s.diary.photos.push(...ALBUM.filter((p) => p.id !== last.id).map((p) => p.id));
    expect(albumReqMet(s, last, night)).toBe(true);
    expect(rollAlbumPhoto(s, night, sequenceRng([bandValue('dream'), 0]))).toBe(last.id);
    const t = complete(night);
    t.tutorialActive = true;
    expect(rollAlbumPhoto(t, night, sequenceRng([bandValue('cozy'), 0]))).toBeNull();
  });
});

describe('珍藏相册：拍到条件', () => {
  it('家具：没摆不行，摆了才行（顾客赠礼也算）', () => {
    const s = complete();
    expect(albumReqMet(s, def('photo_cozy_02'), at(2026, 11, 16))).toBe(false);
    own(s, 'tunnel', 'gift_ajian');
    expect(albumReqMet(s, def('photo_cozy_02'), at(2026, 11, 16))).toBe(true);
    expect(albumReqMet(s, def('photo_cozy_12'), at(2026, 11, 16))).toBe(true);
  });

  it('收进仓库的家具拍不到：要摆出来才行；摆回去又能拍', () => {
    const s = complete();
    own(s, 'tunnel');
    storeFurniture(s, 'tunnel');
    expect(s.home.furnitureOwned).toContain('tunnel');
    expect(albumReqMet(s, def('photo_cozy_02'), at(2026, 11, 16))).toBe(false);
    // 回家抽到温馨级时也不会拍到它
    const night = at(2026, 11, 16);
    for (let i = 0; i < 20; i++) {
      const got = rollAlbumPhoto(s, night, sequenceRng([0.5, i / 20]));
      expect(got).not.toBe('photo_cozy_02');
    }
    placeNewFurniture(s, 'tunnel');
    expect(albumReqMet(s, def('photo_cozy_02'), at(2026, 11, 16))).toBe(true);

  });

  it('三份礼物的合影按「收到」算：收齐后把礼物收进仓库也照样能拍（设计原文）', () => {
    const s = complete();
    own(s, 'gift_ajian', 'gift_grandma', 'gift_petshop');
    expect(albumReqMet(s, def('photo_season_12'), at(2026, 11, 20))).toBe(true);
    storeFurniture(s, 'gift_grandma');
    storeFurniture(s, 'gift_petshop');
    expect(albumReqMet(s, def('photo_season_12'), at(2026, 11, 20))).toBe(true);
    // 没收齐还是不行
    const t = complete();
    own(t, 'gift_ajian', 'gift_grandma');
    expect(albumReqMet(t, def('photo_season_12'), at(2026, 11, 20))).toBe(false);
  });

  it('时段：白天、傍晚、清晨、夜里', () => {
    const s = complete();
    own(s, 'window_cushion');
    expect(albumReqMet(s, def('photo_cozy_01'), at(2026, 11, 16, 10))).toBe(true);
    expect(albumReqMet(s, def('photo_cozy_01'), at(2026, 11, 16, 20))).toBe(false);
    expect(albumReqMet(s, def('photo_cozy_15'), at(2026, 11, 16, 18))).toBe(true);
    expect(albumReqMet(s, def('photo_cozy_15'), at(2026, 11, 16, 16))).toBe(false);
    catOf(s).mood = 95;
    expect(albumReqMet(s, def('photo_season_08'), at(2026, 11, 16, 6))).toBe(true);
    expect(albumReqMet(s, def('photo_season_07'), at(2026, 11, 16, 23))).toBe(true);
    expect(albumReqMet(s, def('photo_season_07'), at(2026, 11, 16, 12))).toBe(false);
  });

  it('季节和节日按本地日期：春夏秋冬、圣诞前后、新年夜里', () => {
    const s = complete();
    expect(albumReqMet(s, def('photo_season_01'), at(2026, 4, 10, 10))).toBe(true);
    expect(albumReqMet(s, def('photo_season_01'), at(2026, 7, 10, 10))).toBe(false);
    expect(albumReqMet(s, def('photo_season_02'), at(2026, 7, 10))).toBe(true);
    expect(albumReqMet(s, def('photo_season_03'), at(2026, 10, 10))).toBe(true);
    expect(albumReqMet(s, def('photo_season_10'), at(2026, 12, 24))).toBe(true);
    expect(albumReqMet(s, def('photo_season_10'), at(2026, 12, 19))).toBe(false);
    expect(albumReqMet(s, def('photo_season_11'), at(2027, 1, 1, 23))).toBe(true);
    expect(albumReqMet(s, def('photo_season_11'), at(2027, 1, 1, 12))).toBe(false);
    expect(albumReqMet(s, def('photo_season_11'), at(2027, 1, 9, 23))).toBe(false);
  });

  it('雪天：冬天并且今天下雨（冬天画面里是雪）', () => {
    const s = complete();
    // 找冬天里一个下雨的日子和一个不下雨的日子
    let rainy = 0;
    let dry = 0;
    for (let d = 1; d <= 31 && (!rainy || !dry); d++) {
      const key = dayKeyOf(at(2026, 12, d));
      if (isRainyDay(key)) rainy ||= d;
      else dry ||= d;
    }
    s.dayKey = dayKeyOf(at(2026, 12, rainy));
    expect(albumReqMet(s, def('photo_season_04'), at(2026, 12, rainy))).toBe(true);
    s.dayKey = dayKeyOf(at(2026, 12, dry));
    expect(albumReqMet(s, def('photo_season_04'), at(2026, 12, dry))).toBe(false);
  });

  it('相伴满 30 天、收齐三份礼物、卧室开放', () => {
    const s = complete(at(2026, 11, 1));
    expect(albumReqMet(s, def('photo_season_09'), at(2026, 11, 20))).toBe(false);
    expect(albumReqMet(s, def('photo_season_09'), at(2026, 12, 1))).toBe(true);
    own(s, 'gift_ajian', 'gift_grandma');
    expect(albumReqMet(s, def('photo_season_12'), at(2026, 11, 20))).toBe(false);
    own(s, 'gift_petshop');
    expect(albumReqMet(s, def('photo_season_12'), at(2026, 11, 20))).toBe(true);
    expect(albumReqMet(s, def('photo_cozy_18'), at(2026, 11, 20))).toBe(false);
    catOf(s).level = 3;
    expect(albumReqMet(s, def('photo_cozy_18'), at(2026, 11, 20))).toBe(true);
  });
});

describe('珍藏相册：回家时拍到', () => {
  it('Game.visitHome 拍到时派发 photoTaken，只是收藏：不加亲密度、不发金币、不升级', () => {
    const now = at(2026, 11, 16, 12);
    const s = complete(now);
    s.home.lastVisitAt = now;
    const xp = catOf(s).xp;
    const coins = s.coins;
    // 第一个随机数给日常瞬间的判断（原来那本已集齐，不会出），第二个落在温馨区间，第三个挑照片
    const g = new Game(s, { now: () => now, rng: sequenceRng([0.99, bandValue('cozy'), 0]), adConfig: () => DEFAULT_AD_CONFIG });
    const events: GameEvent[] = [];
    g.on((e) => events.push(e));
    const v = g.visitHome();
    expect(v.albumPhoto).toBeTruthy();
    expect(def(v.albumPhoto!).tier).toBe('cozy');
    expect(events.filter((e) => e.type === 'photoTaken')).toEqual([{ type: 'photoTaken', cat: 'xiaoju', photo: v.albumPhoto }]);
    expect(events.some((e) => e.type === 'levelUp')).toBe(false);
    expect(catOf(s).xp).toBe(xp);
    expect(s.coins).toBe(coins);
  });
});
