import { ADOPTION_CARD, type RoomId } from '../core';
import type { IDisplay } from '../platform/types';
import type { Images } from './images';
import { card, COLORS, drawContain, fillRound, pillButton, text, wrapText, type Rect } from './ui/draw';

/**
 * 第二只猫雪球的绘制（《长线留存开发包》PR A1）：门口偷看、在篮子边吃东西、住进客厅以后，
 * 以及入住纪念卡和它的分享图。立绘在 second_cat 分包里，没下载完时画一个白猫轮廓占位。
 */

/** 猫房名片上雪球站的位置；屏幕上它在 XUEQIU_SPOTS 里挑一个站（同一个房间里小橘只在它左边走动） */
export const XUEQIU_SPOT = { x: 0.76, y: 0.7 };
/** 雪球在房间里会站的地方：都在右边，和小橘错开 */
export const XUEQIU_SPOTS: readonly { x: number; y: number }[] = [{ x: 0.76, y: 0.7 }, { x: 0.79, y: 0.67 }, { x: 0.73, y: 0.76 }];
export const XUEQIU_ROOM: RoomId = 'livingroom';
export const XIAOJU_MAX_X_WITH_XUEQIU = 0.5;

export type XueqiuPose = 'idle' | 'happy' | 'hungry' | 'sleep' | 'pet' | 'play' | 'eat' | 'walk' | `walk_${1 | 2 | 3 | 4}` | 'peek';

/** 这个姿势实际画哪张图：缺图用端坐；都没下载完返回 undefined（画占位轮廓） */
export function xueqiuKey(images: Images, pose: XueqiuPose): string | undefined {
  const key = `cat_xueqiu_${pose}`;
  return images.get(key) ? key : images.get('cat_xueqiu_idle') ? 'cat_xueqiu_idle' : undefined;
}

/** 画雪球：rect 是整张立绘的位置（和小橘一样，立绘脚底在画面下方约九成处） */
export function drawXueqiu(ctx: CanvasRenderingContext2D, images: Images, pose: XueqiuPose, r: Rect): void {
  const key = xueqiuKey(images, pose);
  if (key) return drawContain(ctx, images.get(key), r);
  // 分包还没下载完：奶油白的身体、圆脑袋、两只小耳朵
  const cx = r.x + r.w / 2;
  const feet = r.y + r.h * 0.89;
  ctx.save();
  ctx.fillStyle = '#fbf6ee';
  ctx.strokeStyle = 'rgba(120, 90, 70, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, feet - r.h * 0.2, r.w * 0.24, r.h * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, feet - r.h * 0.5, r.w * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * r.w * 0.06, feet - r.h * 0.64);
    ctx.lineTo(cx + side * r.w * 0.15, feet - r.h * 0.73);
    ctx.lineTo(cx + side * r.w * 0.16, feet - r.h * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** 入住纪念卡能不能分享：雪球的立绘下载好了才行（弱网时不导出白色轮廓占位图） */
export function adoptionShareReady(images: Images): boolean {
  return !!images.get('cat_xueqiu_happy');
}

/** 入住纪念卡的位置：中间一张纸卡，上面是开心的雪球，下面「欢迎回家」（能分享时旁边多一个「分享给好友」）。整张卡都留在安全区里 */
export function adoptionLayout(display: IDisplay, canShare: boolean) {
  const { width: W, height: H, safeArea } = display;
  const w = Math.min(W - 32, 330);
  const top = safeArea.top + 8;
  const bottom = H - safeArea.bottom - 8;
  const extra = 230;
  const art = Math.max(96, Math.min(170, bottom - top - extra));
  const h = art + extra;
  const box = { x: (W - w) / 2, y: Math.max(top, Math.min((H - h) / 2, bottom - h)), w, h };
  const btnY = box.y + h - 60;
  const keep = canShare
    ? { x: box.x + w / 2 + 6, y: btnY, w: w / 2 - 22, h: 44 }
    : { x: box.x + (w - 180) / 2, y: btnY, w: 180, h: 44 };
  const share = canShare ? { x: box.x + 16, y: btnY, w: w / 2 - 22, h: 44 } : null;
  return { box, art: { x: box.x + (w - art) / 2, y: box.y + 14, w: art, h: art }, keep, share };
}

export function drawAdoptionCard(
  ctx: CanvasRenderingContext2D, display: IDisplay, images: Images, appear: number, canShare: boolean,
): void {
  const L = adoptionLayout(display, canShare);
  ctx.fillStyle = `rgba(40, 25, 15, ${0.55 * Math.min(1, appear * 2)})`;
  ctx.fillRect(0, 0, display.width, display.height);
  ctx.save();
  ctx.globalAlpha = Math.min(1, appear * 1.5);
  card(ctx, L.box, 18, COLORS.paper);
  fillRound(ctx, { x: L.art.x - 10, y: L.art.y, w: L.art.w + 20, h: L.art.h }, 18, '#f3ece2');
  drawXueqiu(ctx, images, 'happy', L.art);
  const cx = L.box.x + L.box.w / 2;
  const titleY = L.art.y + L.art.h + 26;
  text(ctx, ADOPTION_CARD.title, cx, titleY, { size: 17, bold: true });
  wrapText(ctx, ADOPTION_CARD.text, L.box.w - 44, { size: 13 }).slice(0, 3)
    .forEach((line, i) => text(ctx, line, cx, titleY + 30 + i * 20, { size: 13, color: '#6b5649' }));
  if (L.share) {
    const ready = adoptionShareReady(images);
    if (!ready) ctx.globalAlpha *= 0.6;
    pillButton(ctx, L.share, ready ? '分享给好友' : '照片加载中…', false);
    if (!ready) ctx.globalAlpha /= 0.6;
  }
  pillButton(ctx, L.keep, ADOPTION_CARD.keep);
  ctx.restore();
}

/** 分享给好友的 5:4 卡片：纸色底、雪球、标题和一句话 */
export function drawAdoptionShare(ctx: CanvasRenderingContext2D, images: Images, w: number, h: number): void {
  ctx.fillStyle = '#fdf8ef';
  ctx.fillRect(0, 0, w, h);
  const art = h * 0.62;
  fillRound(ctx, { x: (w - art) / 2 - 12, y: h * 0.06, w: art + 24, h: art }, 24, '#f3ece2');
  drawXueqiu(ctx, images, 'happy', { x: (w - art) / 2, y: h * 0.06, w: art, h: art });
  text(ctx, ADOPTION_CARD.title, w / 2, h * 0.06 + art + 30, { size: Math.round(h * 0.06), bold: true });
  text(ctx, '门口的小白猫今天没有走，住进来了。', w / 2, h * 0.06 + art + 62, { size: Math.round(h * 0.04), color: '#6b5649' });
  text(ctx, '养猫日记本', w - 12, h - 10, { size: 11, color: '#9b8577', align: 'right' });
}
