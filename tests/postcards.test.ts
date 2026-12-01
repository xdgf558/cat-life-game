import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addPhoto, ALBUM, dayKeyOf, isRainyDay, loadSave, OFFLINE_NOTE_DEFS, OFFLINE_NOTES, photoCaption, PHOTOS, pickOfflineNote,
  placeNewFurniture, playWithToy, SAVE_VERSION, sequenceRng, type GameState, type Rng,
} from '../src/core';
import {
  drawPostcardPoster, drawPostcardShare, formatPhotoDate, postcardMeta, postcardShareTitle,
} from '../src/render/postcards';
import type { ImageLike } from '../src/platform/types';
import { T0, freshState } from './helpers';

const HOUR = 3_600_000;
afterEach(() => vi.unstubAllGlobals());

/** 找一个下雨 / 不下雨的日子（按 dayKey 决定） */
function dayAt(rainy: boolean, hour: number): number {
  for (let d = 0; d < 60; d++) {
    const t = new Date(2026, 10, 16 + d, hour).getTime();
    if (isRainyDay(dayKeyOf(t)) === rainy) return t;
  }
  throw new Error('no day');
}

describe('雪球的照片转发标题', () => {
  it('《雨天窗影》《月下白猫》按照片归属写雪球；小橘的稀有照片照旧', () => {
    const s = freshState(T0);
    s.diary.photos.push('photo_xq_11', 'photo_xq_12', 'photo_daily_02');
    expect(postcardShareTitle(postcardMeta(s, 'photo_xq_11'))).toBe('我家雪球今天被我抓拍到了：雨天窗影');
    expect(postcardShareTitle(postcardMeta(s, 'photo_xq_12'))).toBe('我家雪球今天被我抓拍到了：月下白猫');
    expect(postcardShareTitle(postcardMeta(s, 'photo_daily_02'))).toBe('我家小橘今天被我抓拍到了：雨天看窗');
  });
});

describe('照片的拍摄日期（存档 v5）', () => {
  it('v4 存档升级到 v5：photoDates 为空（不补假日期），其余进度分毫不差', () => {
    const v4 = freshState() as unknown as Record<string, unknown> & { diary: Record<string, unknown> };
    v4.version = 4;
    v4.coins = 432;
    v4.diary = { photos: ['photo_toy_01', 'photo_daily_04'] };
    const r = loadSave(JSON.stringify(v4), T0 + HOUR);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.migratedFrom).toBe(4);
    expect(r.state.version).toBe(SAVE_VERSION);
    expect(r.state.diary).toEqual({ photos: ['photo_toy_01', 'photo_daily_04'], photoDates: {} });
    const { version: _a, diary: _b, ...rest } = r.state;
    const { version: _c, diary: _d, ...expected } = v4;
    expect(rest).toEqual(expected);
  });

  it('第一次拍到时记下时间；已有的照片不覆盖日期', () => {
    const s = freshState();
    s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    playWithToy(s, 0, T0 + HOUR);
    expect(s.diary.photos).toContain('photo_toy_01');
    expect(s.diary.photoDates.photo_toy_01).toBe(T0 + HOUR);
    addPhoto(s, 'photo_toy_01', T0 + 5 * HOUR);
    expect(s.diary.photoDates.photo_toy_01).toBe(T0 + HOUR);
    expect(s.diary.photos.filter((p) => p === 'photo_toy_01')).toHaveLength(1);
  });

  it('读档时去掉坏的日期和不在照片列表里的日期', () => {
    const s = freshState();
    s.diary.photos = ['photo_toy_01', 'photo_toy_02'];
    (s.diary as { photoDates: unknown }).photoDates = { photo_toy_01: T0, photo_toy_02: 'x', photo_toy_03: T0, photo_daily_01: -5 };
    const r = loadSave(JSON.stringify(s), T0 + HOUR);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.diary.photoDates).toEqual({ photo_toy_01: T0 });
    // 太大、换不成日期的时间（会显示成 NaN）也去掉
    s.diary.photoDates = { photo_toy_01: 1e20, photo_toy_02: T0 };
    const r2 = loadSave(JSON.stringify(s), T0 + HOUR);
    if (r2.kind !== 'ok') throw new Error(r2.kind);
    expect(r2.state.diary.photoDates).toEqual({ photo_toy_02: T0 });
  });

  it('明信片拿到坏掉的时间（没经过读档清理）也按「回忆里的某一天」，不出现 NaN', () => {
    const s = freshState();
    s.diary.photos = ['photo_toy_01'];
    s.diary.photoDates.photo_toy_01 = 1e20;
    const m = postcardMeta(s, 'photo_toy_01');
    expect(m.dateLine).toBe('回忆里的某一天');
    expect(JSON.stringify(m)).not.toContain('NaN');
  });
});

describe('留白日记', () => {
  it('72 张照片（原来那本 36 + 珍藏相册 36）每张都有留白日记，都在 28 字以内', () => {
    const ids = [...PHOTOS.map((p) => p.id), ...ALBUM.map((p) => p.id)];
    expect(ids).toHaveLength(72);
    for (const id of ids) {
      const c = photoCaption(id);
      expect(c.length, id).toBeGreaterThan(0);
      expect([...c].length, id).toBeLessThanOrEqual(28);
    }
    expect(photoCaption('photo_daily_04')).toBe('找了二十分钟，它一直坐在床边看着我。');
  });
});

describe('回家的小纸条（30 条）', () => {
  /** 记下用了几次随机数 */
  function counting(values: number[]): Rng & { calls: number } {
    const r = sequenceRng(values);
    const c = { calls: 0, next: () => (c.calls++, r.next()) };
    return c;
  }
  /** 游戏里存档的「今天」总是和 now 同一天（Game 每条指令先 rollDay），这里手动对齐 */
  const pickAt = (s: GameState, now: number, u: number) => {
    s.dayKey = dayKeyOf(now);
    return pickOfflineNote(s, now, sequenceRng([u]));
  };
  const every = (s: GameState, now: number) => new Set(Array.from({ length: 200 }, (_, i) => pickAt(s, now, i / 200)));

  it('30 条：平常 12 条（含原来 6 条）、雨天 6 条、深夜 6 条、家具 6 条', () => {
    expect(OFFLINE_NOTE_DEFS).toHaveLength(30);
    expect(OFFLINE_NOTES).toHaveLength(12);
    expect(OFFLINE_NOTE_DEFS.filter((n) => n.when === 'rain')).toHaveLength(6);
    expect(OFFLINE_NOTE_DEFS.filter((n) => n.when === 'night')).toHaveLength(6);
    expect(OFFLINE_NOTE_DEFS.filter((n) => n.furniture)).toHaveLength(6);
    expect(OFFLINE_NOTES.slice(0, 6)).toContain('对着冰箱叫了三声');
  });

  it('只用一次随机数（不打乱后面其他随机结果的顺序）', () => {
    const s = freshState();
    for (const now of [dayAt(true, 12), dayAt(false, 23), dayAt(false, 12)]) {
      const rng = counting([0.42, 0.9]);
      pickOfflineNote(s, now, rng);
      expect(rng.calls).toBe(1);
    }
  });

  it('雨天大多抽雨天的纸条，深夜大多抽深夜的；平常不会抽到它们', () => {
    const s = freshState();
    const rain = OFFLINE_NOTE_DEFS.filter((n) => n.when === 'rain').map((n) => n.text);
    const night = OFFLINE_NOTE_DEFS.filter((n) => n.when === 'night').map((n) => n.text);
    const rainy = [...every(s, dayAt(true, 12))];
    expect(rain.every((t) => rainy.includes(t))).toBe(true);
    const share = Array.from({ length: 200 }, (_, i) => pickAt(s, dayAt(true, 12), i / 200))
      .filter((t) => rain.includes(t)).length / 200;
    expect(share).toBeCloseTo(0.7, 1);
    expect(night.every((t) => every(s, dayAt(false, 23)).has(t))).toBe(true);
    const plain = every(s, dayAt(false, 12));
    expect([...rain, ...night].some((t) => plain.has(t))).toBe(false);
  });

  it('家具纸条：猫草摆在家里才会抽到；收在仓库或没买时不会', () => {
    const s = freshState();
    const plantNote = OFFLINE_NOTE_DEFS.find((n) => n.furniture === 'plant')!.text;
    const now = dayAt(false, 12);
    expect(every(s, now).has(plantNote)).toBe(false);
    s.home.furnitureOwned.push('plant');
    expect(every(s, now).has(plantNote)).toBe(false);
    placeNewFurniture(s, 'plant');
    expect(every(s, now).has(plantNote)).toBe(true);
  });
});

describe('拍立得明信片', () => {
  const img = { width: 400, height: 300 } as unknown as ImageLike;
  /** 只记 fillText 的假画布，measureText 按每字 字号 宽 */
  function fakeCtx() {
    const texts: string[] = [];
    const c = new Proxy({ font: '15px x' } as Record<string, unknown>, {
      get: (t, k) => {
        if (k === 'fillText') return (s: string) => texts.push(s);
        if (k === 'measureText') return (s: string) => ({ width: [...s].length * Number(/(\d+)px/.exec(String(t.font))![1]) });
        return typeof k === 'string' && k in t ? t[k] : () => {};
      },
      set: (t, k, v) => (typeof k === 'string' && (t[k] = v), true),
    }) as unknown as CanvasRenderingContext2D;
    return { c, texts };
  }

  it('有日期：「2026.11.23 · 第 N 天」、DAY N、天气；没有日期（老照片）：「回忆里的某一天」', () => {
    const s = freshState(new Date(2026, 10, 16, 9).getTime());
    s.diary.photos = ['photo_toy_01', 'photo_daily_04'];
    const rainNoon = dayAt(true, 12);
    s.diary.photoDates.photo_toy_01 = rainNoon;
    const m = postcardMeta(s, 'photo_toy_01');
    expect(m.dateLine).toMatch(/^\d{4}\.\d{2}\.\d{2} · 第 \d+ 天$/);
    expect(m.date).toBe(formatPhotoDate(rainNoon));
    expect(m.weather).toBe('rain');
    expect(postcardMeta(s, 'photo_daily_04')).toMatchObject({ dateLine: '回忆里的某一天', date: null, day: null, weather: null });
    s.diary.photoDates.photo_daily_04 = dayAt(false, 23);
    expect(postcardMeta(s, 'photo_daily_04').weather).toBe('moon');
    s.diary.photoDates.photo_daily_04 = dayAt(false, 10);
    expect(postcardMeta(s, 'photo_daily_04').weather).toBe('sun');
    expect(formatPhotoDate(new Date(2026, 10, 23, 8).getTime())).toBe('2026.11.23');
  });

  it('转发标题：梦幻固定一句；稀有「被我抓拍到了」；留白日记 ≤ 18 字「留白｜标题」，太长只用标题', () => {
    const s = freshState();
    expect(postcardShareTitle(postcardMeta(s, 'photo_dream_01'))).toBe('半夜打开手机，不小心拍到了小橘的梦（★★★）');
    expect(postcardShareTitle(postcardMeta(s, 'photo_daily_03'))).toBe('我家小橘今天被我抓拍到了：深夜跑酷');
    expect(postcardShareTitle(postcardMeta(s, 'photo_daily_04'))).toBe('找了二十分钟，它一直坐在床边看着我｜拖鞋失踪案');
    // 「钻进去半天没动静，突然从另一头探出半个脑袋。」21 字
    expect(postcardShareTitle(postcardMeta(s, 'photo_furn_tunnel'))).toBe('小橘的日记：第一次用猫隧道');
    expect(postcardShareTitle(postcardMeta(s, 'photo_season_02'))).toBe('小橘的珍藏相册：夏天的风（★★ 珍贵）');
  });

  it.each(['photo_toy_01', 'photo_daily_03', 'photo_season_02', 'photo_dream_06'])('%s：有日期、没日期、没图都能画出转发卡和明信片，不抛错', (id) => {
    const s = freshState();
    s.diary.photos = [id];
    for (const dated of [true, false]) {
      if (dated) s.diary.photoDates[id] = dayAt(false, 10);
      else delete s.diary.photoDates[id];
      const m = postcardMeta(s, id);
      for (const picture of [img, undefined]) {
        const a = fakeCtx();
        expect(() => drawPostcardShare(a.c, picture, m)).not.toThrow();
        expect(a.texts).toContain(m.title);
        expect(a.texts).toContain('养猫日记本');
        const b = fakeCtx();
        expect(() => drawPostcardPoster(b.c, picture, m)).not.toThrow();
        expect(b.texts).toContain(m.title);
        expect(b.texts).toContain(`${dated ? formatPhotoDate(dayAt(false, 10)) : '回忆里的某一天'} · 养猫日记本`);
        expect(b.texts).toContain(dated ? `DAY ${m.day}` : '回忆');
        // 留白日记最多两行，拼起来是整句（放不下才省略）
        expect(b.texts.filter((t) => m.caption.startsWith(t.replace(/…$/, '')) || m.caption.includes(t)).length).toBeGreaterThan(0);
      }
    }
  });
});
