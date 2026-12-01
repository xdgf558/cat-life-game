import { SPRITE_MASKS } from './spriteMasks';
import type { Rect } from './ui/draw';

const GRID = 32;

/**
 * 点在一张立绘真正画出东西的地方了吗（scripts/masks.mjs 生成的 32×32 轮廓）。
 * r 是 drawContain 画这张图用的矩形；flip 是水平翻转着画的（小橘往左走）；
 * loose 时周围一格有东西也算（给手指留余量，只在各自的真实轮廓都没点中时用）。
 * 没有这张图的轮廓时返回 null，调用方按原来的矩形判断。
 */
export function maskHit(key: string | undefined, r: Rect, p: { x: number; y: number }, flip = false, loose = false): boolean | null {
  const mask = key ? SPRITE_MASKS[key] : undefined;
  if (!mask) return null;
  const [iw, ih, rows] = mask;
  // 和 drawContain 一样：等比缩放、居中
  const s = Math.min(r.w / iw, r.h / ih);
  const w = iw * s;
  const h = ih * s;
  let u = (p.x - (r.x + (r.w - w) / 2)) / w;
  const v = (p.y - (r.y + (r.h - h) / 2)) / h;
  if (flip) u = 1 - u;
  const row = Math.floor(v * GRID);
  const col = Math.floor(u * GRID);
  const pad = loose ? 1 : 0;
  for (let y = row - pad; y <= row + pad; y++) {
    if (y < 0 || y >= GRID) continue;
    const n = parseInt(rows.slice(y * 8, y * 8 + 8), 16);
    for (let x = col - pad; x <= col + pad; x++) {
      if (x >= 0 && x < GRID && ((n >>> (GRID - 1 - x)) & 1) === 1) return true;
    }
  }
  return false;
}

/**
 * 立绘里真正画出东西的范围（按整张图的比例，0～1；向外取整到格子边，只会偏大不会偏小）。
 * 名片上用它把整只猫放进画面，不裁到耳尖、尾巴尖。没有轮廓时返回 null。
 */
export function maskBounds(key: string | undefined): { left: number; top: number; right: number; bottom: number } | null {
  const mask = key ? SPRITE_MASKS[key] : undefined;
  if (!mask) return null;
  const rows = mask[2];
  let left = GRID, top = GRID, right = -1, bottom = -1;
  for (let y = 0; y < GRID; y++) {
    const n = parseInt(rows.slice(y * 8, y * 8 + 8), 16);
    if (n === 0) continue;
    top = Math.min(top, y);
    bottom = y;
    for (let x = 0; x < GRID; x++) {
      if (((n >>> (GRID - 1 - x)) & 1) === 1) { left = Math.min(left, x); right = Math.max(right, x); }
    }
  }
  if (bottom < 0) return null;
  return { left: left / GRID, top: top / GRID, right: (right + 1) / GRID, bottom: (bottom + 1) / GRID };
}
