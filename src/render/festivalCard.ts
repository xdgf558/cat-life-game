import { daysTogether, festivalDef, residentCats, type FestivalId, type GameState } from '../core';
import type { ImageLike } from '../platform/types';
import { snowflake, XMAS, xmasFrame, xmasStamp } from './postcards';
import { COLORS, drawCover, fillRound, text, wrapText, type Rect } from './ui/draw';

/**
 * 节日卡（圣诞节活动开发包 PR B）：领完最后一站送的一张卡，日记顶部徽章可以重看。
 * - 500×400：「发给好友」的转发卡，也是游戏里弹出来看的那一张
 * - 600×820：竖版存图（代码写好；微信版等备案后跟「存成明信片」一起打开）
 * 主图是节日照片套节日拍立得，正文按存档实时写相伴天数、雪球在不在。全部代码画，不加图。
 */

export const FESTIVAL_CARD_W = 500;
export const FESTIVAL_CARD_H = 400;
export const FESTIVAL_POSTER_W = 600;
export const FESTIVAL_POSTER_H = 820;

export interface FestivalCardData {
  festival: FestivalId;
  header: string;
  photo: string;
  body: string;
  signature: string;
  shareTitle: string;
}

export function festivalCardData(state: GameState, now: number, id: FestivalId): FestivalCardData {
  const c = festivalDef(id).card;
  const days = daysTogether(state.createdAt, now);
  const duo = residentCats(state).length > 1;
  return {
    festival: id,
    header: c.header,
    photo: c.photo,
    body: (duo ? c.duo : c.solo).replace('{days}', String(days)),
    signature: c.signature,
    shareTitle: c.shareTitle,
  };
}

/** 换行结果按文案、宽度、字号复用：卡片开着时每帧都画，不每帧逐字测量 */
const wraps = new Map<string, string[]>();
function wrap(ctx: CanvasRenderingContext2D, str: string, maxW: number, size: number, bold = false): string[] {
  const key = `${size}|${bold ? 1 : 0}|${Math.round(maxW)}|${str}`;
  let lines = wraps.get(key);
  if (!lines) {
    if (wraps.size > 32) wraps.clear();
    lines = wrapText(ctx, str, maxW, { size, bold });
    wraps.set(key, lines);
  }
  return lines;
}

/** 最多 max 行，放不下时最后一行收成省略号（不会画出卡片） */
function lines(ctx: CanvasRenderingContext2D, str: string, maxW: number, size: number, max: number): string[] {
  const all = wrap(ctx, str, maxW, size);
  if (all.length <= max) return all;
  const kept = all.slice(0, max);
  kept[max - 1] = `${kept[max - 1]!.slice(0, -1)}…`;
  return kept;
}

/** 斜放的一张节日拍立得：白相纸、照片、下巴上一朵小雪花；照片没加载好时画一块暖色底 */
function polaroid(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, cx: number, cy: number, photoW: number, angle: number): void {
  const photoH = photoW * 0.75;
  const pad = photoW * 0.055;
  const chin = photoW * 0.17;
  const w = photoW + pad * 2;
  const h = photoH + pad + chin;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  fillRound(ctx, { x: -w / 2 + 2, y: -h / 2 + 4, w, h }, 4, 'rgba(104, 74, 55, 0.18)');
  fillRound(ctx, { x: -w / 2, y: -h / 2, w, h }, 4, '#fffdf8');
  const r = { x: -photoW / 2, y: -h / 2 + pad, w: photoW, h: photoH };
  if (img) drawCover(ctx, img, r);
  else fillRound(ctx, r, 2, '#f1d9bb');
  snowflake(ctx, w / 2 - chin * 0.55, h / 2 - chin * 0.5, chin * 0.22, XMAS.pine);
  ctx.restore();
}

/** 落款分两行：「—— 永远在门口等你的小橘（…）」和「养猫日记本」 */
function signature(s: string): [string, string] {
  const i = s.lastIndexOf(' · ');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 3)];
}

/** 5:4 转发卡：报头、左边斜放的拍立得、右边正文、右下落款 */
export function drawFestivalCard(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, d: FestivalCardData): void {
  const W = FESTIVAL_CARD_W;
  const H = FESTIVAL_CARD_H;
  ctx.fillStyle = XMAS.paper;
  ctx.fillRect(0, 0, W, H);
  xmasFrame(ctx, W, H);
  text(ctx, d.header, W / 2, 50, { size: 21, bold: true, color: XMAS.berry });
  polaroid(ctx, img, 140, 196, 196, -0.05);
  xmasStamp(ctx, 62, 286, 24);
  const x = 270;
  const body = lines(ctx, d.body, W - x - 34, 15, 7);
  const top = 196 - ((body.length - 1) * 23) / 2 - 8;
  body.forEach((ln, i) => text(ctx, ln, x, top + i * 23, { size: 15, align: 'left', color: '#6b5649' }));
  const [sig, brand] = signature(d.signature);
  const sigLines = lines(ctx, sig, W - 72, 12, 2);
  sigLines.forEach((ln, i) => text(ctx, ln, W - 34, 330 + i * 17 - (sigLines.length - 1) * 17, { size: 12, align: 'right', color: '#6b5649' }));
  if (brand) text(ctx, brand, W - 34, 352, { size: 12, align: 'right', color: '#9b8577' });
}

/** 3:4 竖版存图：报头、大拍立得、正文、落款 */
export function drawFestivalPoster(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, d: FestivalCardData): void {
  const W = FESTIVAL_POSTER_W;
  const H = FESTIVAL_POSTER_H;
  ctx.fillStyle = XMAS.paper;
  ctx.fillRect(0, 0, W, H);
  xmasFrame(ctx, W, H, 14);
  text(ctx, d.header, W / 2, 72, { size: 26, bold: true, color: XMAS.berry });
  polaroid(ctx, img, W / 2, 318, 440, -0.03);
  xmasStamp(ctx, W - 92, 136, 38);
  const body = lines(ctx, d.body, W - 128, 20, 4);
  body.forEach((ln, i) => text(ctx, ln, 64, 592 + i * 32, { size: 20, align: 'left', color: '#6b5649' }));
  const [sig, brand] = signature(d.signature);
  lines(ctx, sig, W - 128, 15, 2).forEach((ln, i) => text(ctx, ln, W - 64, 730 + i * 22, { size: 15, align: 'right', color: '#6b5649' }));
  if (brand) text(ctx, brand, W - 64, 772, { size: 15, align: 'right', color: COLORS.inkSoft });
}

/**
 * 读信：同一张卡的大字版（游戏里点卡面切换）。小屏上 5:4 卡面缩得很小时，正文、落款按屏幕字号重新排，
 * 放得下就用大字，放不下逐级缩小（不小于 12）；只在游戏里看，分享出去的还是卡面
 */
export function drawFestivalLetter(ctx: CanvasRenderingContext2D, d: FestivalCardData, r: Rect): void {
  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.fillStyle = XMAS.paper;
  ctx.fillRect(0, 0, r.w, r.h);
  xmasFrame(ctx, r.w, r.h, 6);
  const pad = 24;
  const [sig, brand] = signature(d.signature);
  // 换行时句末标点可以挤在行尾，多留一个字宽，不出纸
  const textW = (sz: number) => r.w - pad * 2 - sz;
  let size = Math.max(12, Math.min(18, Math.floor(r.w / 19)));
  for (; size > 12; size--) {
    const h = size * 1.6 + wrap(ctx, d.body, textW(size), size).length * size * 1.5 + wrap(ctx, sig, textW(size - 2), size - 2).length * size * 1.3 + size * 2.4;
    if (h <= r.h - pad * 1.2) break;
  }
  const head = Math.min(size + 1, Math.floor((r.w - pad * 2) / [...d.header].length));
  const body = lines(ctx, d.body, textW(size), size, 8);
  const sigLines = lines(ctx, sig, textW(size - 2), size - 2, 3);
  const total = head * 1.6 + body.length * size * 1.5 + sigLines.length * size * 1.3 + (brand ? size * 1.3 : 0) + size * 0.8;
  let y = Math.max(pad * 0.7, (r.h - total) / 2) + head / 2;
  text(ctx, d.header, r.w / 2, y, { size: head, bold: true, color: XMAS.berry });
  y += head * 0.8 + size * 0.95;
  for (const ln of body) {
    text(ctx, ln, pad, y, { size, align: 'left', color: '#6b5649' });
    y += size * 1.5;
  }
  y += size * 0.3;
  for (const ln of sigLines) {
    text(ctx, ln, r.w - pad, y, { size: size - 2, align: 'right', color: '#6b5649' });
    y += size * 1.3;
  }
  if (brand) text(ctx, brand, r.w - pad, y, { size: size - 2, align: 'right', color: '#9b8577' });
  ctx.restore();
}
