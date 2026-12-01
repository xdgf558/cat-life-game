import { describe, expect, it } from 'vitest';
import { festivalDef, type GameState } from '../src/core';
import {
  drawFestivalCard, drawFestivalLetter, drawFestivalPoster, festivalCardData, FESTIVAL_CARD_H, FESTIVAL_CARD_W, FESTIVAL_POSTER_H, FESTIVAL_POSTER_W,
} from '../src/render/festivalCard';
import { drawPostcardPoster, drawPostcardShare, POSTER_H, POSTER_W, postcardMeta, SHARE_H, SHARE_W, XMAS } from '../src/render/postcards';
import { isXmasStar, seasonParticles, windowParticleKind } from '../src/render/overlays/seasonParticles';
import type { ImageLike } from '../src/platform/types';
import { freshState } from './helpers';

const DAY = 86_400_000;
const DEC24 = new Date(2026, 11, 24, 20).getTime();
const IMG = { width: 1448, height: 1086 } as unknown as ImageLike;

/**
 * 记下写的字（位置、字号、对齐）和铺的底色。宽度按「汉字一个字号宽、字母数字 0.6 个」估，比真机略宽。
 * 邮戳里的 MERRY XMAS 是平移旋转后画的（坐标相对邮戳中心），不算在出界检查里
 */
const widthOf = (s: string, size: number) => [...s].reduce((w, c) => w + (/[\x20-\x7e]/.test(c) ? 0.6 : 1) * size, 0);

function recorder() {
  const texts: { text: string; x: number; y: number; size: number; align: string; width: number }[] = [];
  const fills: string[] = [];
  let font = '15px sans-serif';
  let align = 'center';
  const sizeOf = () => Number(/(\d+)px/.exec(font)?.[1] ?? 15);
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => {
      if (key === 'measureText') return (s: string) => ({ width: widthOf(s, sizeOf()) });
      if (key === 'fillText') return (t: string, x: number, y: number) =>
        texts.push({ text: t, x, y, size: sizeOf(), align, width: widthOf(t, sizeOf()) });
      if (key === 'fillRect') return () => fills.push(String(target.fillStyle));
      return key in target ? target[key] : () => {};
    },
    set: (target, key, value) => {
      if (key === 'font') font = String(value);
      if (key === 'textAlign') align = String(value);
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, fills };
}

/** 每一行字都在画布里（左右各留 8 像素） */
function expectInside(texts: ReturnType<typeof recorder>['texts'], w: number, h: number) {
  for (const t of texts) {
    if (t.text === 'MERRY XMAS') continue;
    const left = t.align === 'left' ? t.x : t.align === 'right' ? t.x - t.width : t.x - t.width / 2;
    expect(left, t.text).toBeGreaterThanOrEqual(8);
    expect(left + t.width, t.text).toBeLessThanOrEqual(w - 8);
    expect(t.y, t.text).toBeGreaterThan(0);
    expect(t.y, t.text).toBeLessThan(h);
  }
}

function withXueqiu(s: GameState): GameState {
  s.cats.xueqiu = { ...structuredClone(s.cats.xiaoju), id: 'xueqiu' } as typeof s.cats.xiaoju;
  return s;
}

describe('圣诞卡（圣诞节活动开发包 PR B）', () => {
  it('正文按存档：只有小橘 / 雪球也在两套；天数是真实相伴天数；分享标题、落款照文案', () => {
    const s = freshState(DEC24);
    const solo = festivalCardData(s, DEC24, 'christmas');
    expect(solo.header).toBe('给最温柔的铲屎官 · 圣诞快乐');
    expect(solo.photo).toBe('photo_xmas_02');
    expect(solo.body).toBe('和你在一起的第 1 天。谢谢你每天都记得推开这扇门回来陪我，今年的圣诞袜里，有我给你留的小鱼干。');
    expect(solo.shareTitle).toBe('圣诞快乐！小橘往我的圣诞袜里塞了一条小鱼干 🎄');
    expect(solo.signature).toBe(festivalDef('christmas').card.signature);
    const old = withXueqiu(freshState(DEC24 - 399 * DAY));
    expect(festivalCardData(old, DEC24, 'christmas').body)
      .toBe('和你在一起的第 400 天。家里从小橘一只猫，变成了小橘和雪球一起等你回家。谢谢你给了我们这么暖的家。');
  });

  for (const [label, s, img] of [
    ['单猫 · 第 1 天 · 照片没加载', freshState(DEC24), undefined],
    ['双猫 · 第 400 天 · 照片在', withXueqiu(freshState(DEC24 - 399 * DAY)), IMG],
  ] as const) {
    it(`${label}：转发卡 500×400 和竖版 600×820 都不溢出，奶油底、报头、正文全文、落款都在`, () => {
      const data = festivalCardData(s, DEC24, 'christmas');
      for (const [draw, w, h] of [[drawFestivalCard, FESTIVAL_CARD_W, FESTIVAL_CARD_H], [drawFestivalPoster, FESTIVAL_POSTER_W, FESTIVAL_POSTER_H]] as const) {
        const r = recorder();
        draw(r.ctx, img, data);
        expect(r.fills[0]).toBe(XMAS.paper);
        const all = r.texts.map((t) => t.text).join('');
        expect(all).toContain(data.header);
        expect(all).toContain(data.body);
        expect(all).toContain('MERRY XMAS');
        expect(all).toContain('—— 永远在门口等你的小橘（和阿健、奶奶、宠物店）');
        expect(all).toContain('养猫日记本');
        expectInside(r.texts, w, h);
      }
    });
  }

  it('大字读信（PR #70 审查）：320 宽屏幕上的卡面区域里，正文不小于 13、落款不小于 11，全文都在、不出界', () => {
    for (const [w, h] of [[276, 221], [372, 298]] as const) {
      for (const s of [freshState(DEC24), withXueqiu(freshState(DEC24 - 399 * DAY))]) {
        const data = festivalCardData(s, DEC24, 'christmas');
        const r = recorder();
        drawFestivalLetter(r.ctx, data, { x: 0, y: 0, w, h });
        const body = r.texts.filter((t) => data.body.includes(t.text.replace(/…$/u, '')) && t.align === 'left');
        expect(body.map((t) => t.text).join('')).toBe(data.body);
        for (const t of body) expect(t.size).toBeGreaterThanOrEqual(13);
        const sig = r.texts.filter((t) => t.align === 'right');
        for (const t of sig) expect(t.size).toBeGreaterThanOrEqual(11);
        expect(sig.map((t) => t.text).join('')).toContain('（和阿健、奶奶、宠物店）');
        expectInside(r.texts, w, h);
        for (const t of r.texts) expect(t.y + t.size / 2).toBeLessThanOrEqual(h);
      }
    }
  });

  it('圣诞照片「发给好友」换圣诞拍立得：奶油底、MERRY XMAS 邮戳、「圣诞限定」；日常照片不变', () => {
    const s = freshState(DEC24);
    s.diary.photos.push('photo_xmas_01');
    s.diary.photoDates.photo_xmas_01 = DEC24;
    const xmas = postcardMeta(s, 'photo_xmas_01');
    expect(xmas.festival).toBe('christmas');
    for (const [draw, w, h] of [[drawPostcardShare, SHARE_W, SHARE_H], [drawPostcardPoster, POSTER_W, POSTER_H]] as const) {
      const r = recorder();
      draw(r.ctx, IMG, xmas);
      expect(r.fills[0]).toBe(XMAS.paper);
      const all = r.texts.map((t) => t.text);
      expect(all).toContain('MERRY XMAS');
      expect(all).toContain('圣诞限定');
      expect(all).toContain('袜子里的惊喜');
      expectInside(r.texts, w, h);
    }
    const daily = postcardMeta(s, 'photo_toy_01');
    expect(daily.festival).toBeNull();
    const r = recorder();
    drawPostcardShare(r.ctx, IMG, daily);
    expect(r.fills[0]).not.toBe(XMAS.paper);
    expect(r.texts.map((t) => t.text)).not.toContain('MERRY XMAS');
  });
});

describe('窗边雪花星星（圣诞节活动开发包 PR B）', () => {
  const frame = { x: 0, y: 0, w: 390, h: 845 };
  it('活动期间不管晴雨昼夜、什么季节都飘雪；活动外按四季', () => {
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      for (const light of ['day', 'night', 'rain'] as const) expect(windowParticleKind(true, season, light)).toBe('xmas');
    }
    expect(windowParticleKind(false, 'winter', 'day')).toBeNull();
    expect(windowParticleKind(false, 'winter', 'rain')).toBe('snow');
  });

  it('客厅窗户、阳台开口里飘，粒子数和冬天的雪一样多；三颗里一颗是原地闪的小星星', () => {
    for (const room of ['livingroom', 'balcony'] as const) {
      const snow = seasonParticles(room, frame, 'snow', 5000)!;
      const xmas = seasonParticles(room, frame, 'xmas', 5000)!;
      expect(xmas.list.length).toBe(snow.list.length);
      const stars = xmas.list.filter((_, i) => isXmasStar(i));
      expect(stars.length).toBeGreaterThan(0);
      expect(stars.length).toBeLessThan(xmas.list.length / 2);
      // 星星不往下落：隔 2 秒还在原地
      const later = seasonParticles(room, frame, 'xmas', 7000)!;
      xmas.list.forEach((q, i) => {
        if (isXmasStar(i)) expect(later.list[i]).toMatchObject({ x: q.x, y: q.y });
        expect(q.x).toBeGreaterThanOrEqual(xmas.area.x - xmas.area.w * 0.2);
        expect(q.x).toBeLessThanOrEqual(xmas.area.x + xmas.area.w * 1.2);
      });
    }
    expect(seasonParticles('bedroom', frame, 'xmas', 0)).toBeNull();
  });
});
