import { parseItem, type Chain, type ItemId } from '../core';
import type { ImageLike } from '../platform/types';
import { center, drawContain, fillRound, text, type Rect } from './ui/draw';

/**
 * 图片还没加载到（例如 8 级的园艺图在 themes 分包里，弱网时要等一会）时画的占位：
 * 链的底色 + 物品短名 + 等级，篮子候选格、订单材料格、托盘里都能分清是什么。
 */
export const ITEM_SHORT: Record<Chain, readonly string[]> = {
  cloth: ['布条', '布结', '布球', '逗猫棒', '抱枕'],
  wood: ['木片', '木条', '木板', '猫抓板', '爬架'],
  food: ['鱼干碎', '小鱼干', '拼盘', '猫饭', '蛋糕'],
  garden: ['种子', '小芽', '盆栽', '香包', '花束'],
};

export const CHAIN_TINT: Record<Chain, string> = {
  cloth: '#f4cbd0',
  wood: '#e6cba5',
  food: '#f6c9a0',
  garden: '#c9e3bf',
};

/** 生成器图片没到时的占位字（和按钮在同一个点击区） */
export const GENERATOR_SHORT: Record<Chain, string> = { cloth: '布艺', food: '食材', wood: '木工', garden: '园艺' };

export function itemShortName(item: ItemId): string {
  const { chain, level } = parseItem(item);
  return ITEM_SHORT[chain][level - 1]!;
}

function fitSize(label: string, w: number, max: number): number {
  return Math.max(7, Math.min(max, (w * 0.86) / [...label].length));
}

/** 有图画图；没图画占位。返回是否画的是占位 */
export function drawItemIcon(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, item: ItemId, r: Rect): boolean {
  if (img) {
    drawContain(ctx, img, r);
    return false;
  }
  const s = Math.min(r.w, r.h);
  const box = { x: r.x + (r.w - s) / 2 + s * 0.06, y: r.y + (r.h - s) / 2 + s * 0.06, w: s * 0.88, h: s * 0.88 };
  const { chain, level } = parseItem(item);
  fillRound(ctx, box, box.w * 0.24, CHAIN_TINT[chain]);
  const c = center(box);
  const label = itemShortName(item);
  text(ctx, label, c.x, c.y - box.h * 0.08, { size: fitSize(label, box.w, box.h * 0.34), bold: true });
  text(ctx, `${level}级`, c.x, c.y + box.h * 0.26, { size: Math.max(7, box.h * 0.2) });
  return true;
}

/** 生成器图片没到时：同一个位置画一个带「园艺」等字的圆角块 */
export function drawGeneratorPlaceholder(ctx: CanvasRenderingContext2D, chain: Chain, r: Rect): void {
  const box = { x: r.x + r.w * 0.06, y: r.y + r.h * 0.1, w: r.w * 0.88, h: r.h * 0.8 };
  fillRound(ctx, box, box.h * 0.26, CHAIN_TINT[chain]);
  const label = GENERATOR_SHORT[chain];
  const c = center(box);
  text(ctx, label, c.x, c.y, { size: fitSize(label, box.w, box.h * 0.36), bold: true });
}
