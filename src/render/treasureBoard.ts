import { CARRIED_TREASURES, allTreasureCount, daysTogether, treasureTimes, type GameState, type TreasureDef } from '../core';
import type { Images } from './images';
import { drawTreasureIcon } from './overlays/arrival';
import { COLORS, fillRound, text } from './ui/draw';

/**
 * 「小橘的私房藏宝盒」晒图（《外出与明信片设计文档》3.3）：叼回 6 件以上才能晒，不发任何奖励。
 * - 600×800（3:4）存成海报
 * - 500×400（5:4）发给好友
 * 3×3 格子挑最稀有、最近叼回的 9 件，每格画藏品、名字和叼回次数
 */

export const BOARD_MIN = 6;
export const BOARD_POSTER = { w: 600, h: 800 };
export const BOARD_SHARE = { w: 500, h: 400 };
export const BOARD_COMMENT = '谁也不知道它每天出门到底在忙些什么。';

const RARITY_RANK = { legend: 0, rare: 1, common: 2 } as const;

/** 晒哪 9 件：传说 > 稀有 > 常见，同一级里先放最近一次叼回的（重复叼回也算） */
export function boardTreasures(state: GameState): TreasureDef[] {
  const last = (id: TreasureDef['id']) => {
    const r = state.home.treasures[id]!;
    return r.lastAt ?? r.firstAt;
  };
  // 四季拾遗也算（PR #58 审查）：和常驻藏品一起按稀有度、最近叼回排
  return CARRIED_TREASURES.filter((t) => treasureTimes(state, t.id) > 0)
    .sort((a, b) => RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity] || last(b.id) - last(a.id))
    .slice(0, 9);
}

export function boardShareTitle(state: GameState): string {
  return `小橘往家里叼回了 ${allTreasureCount(state)} 件宝贝，谁也不知道它每天出门在忙什么`;
}

export function drawTreasureBoard(ctx: CanvasRenderingContext2D, images: Images, state: GameState, now: number, w: number, h: number): void {
  ctx.fillStyle = '#fdf8ef';
  ctx.fillRect(0, 0, w, h);
  // 很淡的纸纹
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = COLORS.ink;
  for (let y = 7; y < h; y += 9) ctx.fillRect(0, y, w, 1);
  ctx.restore();
  const s = w / 600;
  const total = CARRIED_TREASURES.length;
  text(ctx, '小橘的私房藏宝盒', w / 2, h * 0.07, { size: Math.round(30 * s), bold: true });
  text(ctx, `相伴第 ${daysTogether(state.createdAt, now)} 天 · 已往家里叼回 ${allTreasureCount(state)} / ${total} 件宝贝`, w / 2, h * 0.07 + 34 * s, { size: Math.round(16 * s), color: COLORS.inkSoft });

  const top = h * 0.07 + 58 * s;
  const bottom = h - 56 * s;
  const side = 28 * s;
  const gap = 12 * s;
  const cw = (w - side * 2 - gap * 2) / 3;
  const ch = (bottom - top - gap * 2) / 3;
  boardTreasures(state).forEach((t, i) => {
    const x = side + (i % 3) * (cw + gap);
    const y = top + Math.floor(i / 3) * (ch + gap);
    fillRound(ctx, { x, y, w: cw, h: ch }, 14 * s, t.rarity === 'legend' ? '#fff3d6' : '#f6ead8');
    const icon = Math.min(cw * 0.62, ch - 34 * s);
    drawTreasureIcon(ctx, images, t.id, t.name, { x: x + (cw - icon) / 2, y: y + 8 * s, w: icon, h: icon });
    text(ctx, t.name, x + cw / 2, y + ch - 16 * s, { size: Math.round(([...t.name].length > 5 ? 14 : 16) * s), bold: true });
    const n = treasureTimes(state, t.id);
    const tag = { x: x + cw - 40 * s, y: y + 6 * s, w: 34 * s, h: 20 * s };
    fillRound(ctx, tag, 10 * s, COLORS.gold);
    text(ctx, `×${n}`, tag.x + tag.w / 2, tag.y + tag.h / 2, { size: Math.round(12 * s), bold: true });
  });
  text(ctx, BOARD_COMMENT, w / 2, h - 30 * s, { size: Math.round(15 * s), color: '#6b5649' });
  text(ctx, '养猫日记本', w - 16 * s, h - 10 * s, { size: Math.round(11 * s), color: '#9b8577', align: 'right' });
}
