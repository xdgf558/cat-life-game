import { describe, expect, it } from 'vitest';
import { TREASURES, treasureCount, treasureTimes, type GameState } from '../src/core';
import { BOARD_POSTER, BOARD_SHARE, boardShareTitle, boardTreasures, drawTreasureBoard } from '../src/render/treasureBoard';
import type { Images } from '../src/render/images';
import { freshState, T0 } from './helpers';

function withTreasures(n: number): GameState {
  const s = freshState();
  TREASURES.slice(0, n).forEach((t, i) => (s.home.treasures[t.id] = { count: 1 + (i % 3), firstAt: T0 + i * 1000 }));
  return s;
}
function fakeCtx() {
  const texts: string[] = [];
  const drawn: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => {
      if (k === 'fillText') return (s: string) => texts.push(s);
      if (k === 'drawImage') return (img: { key: string }) => drawn.push(img.key);
      if (k === 'measureText') return (s: string) => ({ width: s.length * 14 });
      return typeof k === 'string' && k in t ? t[k] : () => {};
    },
    set: (t, k, v) => (typeof k === 'string' && (t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, drawn };
}
const images = { get: (key: string) => ({ key, width: 10, height: 10 }) } as unknown as Images;

describe('藏宝盒晒图', () => {
  it('挑 9 件：传说 > 稀有 > 常见，同一级里先放最近叼回的', () => {
    const s = withTreasures(18);
    const picked = boardTreasures(s);
    expect(picked).toHaveLength(9);
    expect(picked[0]!.rarity).toBe('legend');
    const rank = { legend: 0, rare: 1, common: 2 };
    for (let i = 1; i < picked.length; i++) expect(rank[picked[i - 1]!.rarity]).toBeLessThanOrEqual(rank[picked[i]!.rarity]);
    expect(boardTreasures(withTreasures(4))).toHaveLength(4);
  });

  it('第二轮复审：重复叼回的老藏品按最近一次叼回排，能挤进九宫格', () => {
    const s = freshState();
    const commons = TREASURES.filter((t) => t.rarity === 'common');
    expect(commons.length).toBeGreaterThan(9);
    commons.forEach((t, i) => (s.home.treasures[t.id] = { count: 1, firstAt: T0 + (i + 1) * 1000 }));
    const old = commons[0]!;
    expect(boardTreasures(s).map((t) => t.id)).not.toContain(old.id);
    s.home.treasures[old.id] = { count: 2, firstAt: T0 + 1000, lastAt: T0 + 99_000 };
    expect(boardTreasures(s)[0]!.id).toBe(old.id);
  });

  it('第三轮复审：藏品次数坏了（缺失、NaN、0）也按 1 次算，角标不出现 ×NaN', () => {
    const s = freshState();
    s.home.treasures = {
      tr_ginkgo: { firstAt: T0 } as unknown as { count: number; firstAt: number },
      tr_woodcurl: { count: Number.NaN, firstAt: T0 },
      tr_feather: { count: 3, firstAt: T0 },
    };
    expect(treasureTimes(s, 'tr_ginkgo')).toBe(1);
    expect(treasureTimes(s, 'tr_woodcurl')).toBe(1);
    expect(treasureTimes(s, 'tr_feather')).toBe(3);
    expect(treasureTimes(s, 'tr_coin')).toBe(0);
    expect(treasureCount(s)).toBe(3);
    const { ctx, texts } = fakeCtx();
    drawTreasureBoard(ctx, images, s, T0, BOARD_POSTER.w, BOARD_POSTER.h);
    expect(texts.filter((t) => t.startsWith('×')).sort()).toEqual(['×1', '×1', '×3']);
  });

  it('海报和转发卡都能画：标题、相伴天数和叼回件数、每件的名字和次数、一句评语，不发奖励', () => {
    const s = withTreasures(7);
    for (const size of [BOARD_POSTER, BOARD_SHARE]) {
      const { ctx, texts, drawn } = fakeCtx();
      expect(() => drawTreasureBoard(ctx, images, s, T0, size.w, size.h)).not.toThrow();
      expect(texts).toContain('小橘的私房藏宝盒');
      expect(texts.some((t) => /^相伴第 \d+ 天 · 已往家里叼回 7 \/ 30 件宝贝$/.test(t))).toBe(true);
      expect(texts).toContain('谁也不知道它每天出门到底在忙些什么。');
      expect(drawn).toHaveLength(7);
      expect(texts.filter((t) => /^×\d$/.test(t))).toHaveLength(7);
    }
    expect(boardShareTitle(s)).toBe('小橘往家里叼回了 7 件宝贝，谁也不知道它每天出门在忙什么');
  });
});
