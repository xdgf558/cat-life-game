import type { FestivalId } from '../../core';
import type { IDisplay } from '../../platform/types';
import { drawFestivalCard, drawFestivalLetter, festivalCardData, FESTIVAL_CARD_H, FESTIVAL_CARD_W } from '../festivalCard';
import type { SceneContext } from '../scene';
import { easeOutBack, progress } from '../ui/anim';
import { card, COLORS, inside, linkButton, pillButton, type Point } from '../ui/draw';

/** 弹在最上面的节日卡：领完最后一站自动弹一次，之后从日记徽章、集章面板「重看圣诞卡」打开 */
export interface FestivalCardView {
  id: FestivalId;
  start: number;
  /** 正在看大字读信（点卡面切换） */
  reading: boolean;
}

export type FestivalCardHit = 'keep' | 'share' | 'save' | 'read' | 'panel' | 'outside';

/** 卡面缩到原来的这个比例以下时，下面多一行「读信 ›」（卡面上的正文太小，PR #70 审查） */
const READ_LINK_SCALE = 0.8;
const READ_ROW = 30;

/** 「存成图片」那一行多占的高度（只有能存相册的平台才有；微信版等备案后再开） */
const SAVE_ROW = 36;

/** 卡面 5:4 尽量放大，下面「发给好友」（能分享时）和「收好」，能存相册时再多一行「存成图片」 */
export function festivalCardLayout(display: IDisplay, canShare: boolean, canSave: boolean) {
  const { width, height, safeArea } = display;
  const top = safeArea.top + 12;
  const available = height - safeArea.bottom - 12 - top;
  const base = 70 + (canSave ? SAVE_ROW : 0);
  // 先按没有「读信」那一行算卡面；缩到 0.8 以下就加上这一行再算一次
  const fit = (extra: number) => Math.min(380, width - 28, Math.max(100, (available - extra) / 0.8));
  const small = (fit(base) - 8) / FESTIVAL_CARD_W < READ_LINK_SCALE;
  const extra = base + (small ? READ_ROW : 0);
  const w = fit(extra);
  const h = w * 0.8 + extra;
  const panel = { x: (width - w) / 2, y: top + Math.max(0, (available - h) / 2), w, h };
  const art = { x: panel.x + 4, y: panel.y + 4, w: w - 8, h: (w - 8) * 0.8 };
  const read = small ? { x: panel.x + 12, y: art.y + art.h + 2, w: w - 24, h: READ_ROW - 4 } : null;
  const by = art.y + art.h + 14 + (small ? READ_ROW : 0);
  const bw = (w - 36) / 2;
  const keep = { x: canShare ? width / 2 + 4 : (width - bw) / 2, y: by, w: bw, h: 44 };
  const share = canShare ? { x: width / 2 - bw - 4, y: by, w: bw, h: 44 } : null;
  const save = canSave ? { x: panel.x + 12, y: panel.y + h - SAVE_ROW - 4, w: w - 24, h: 32 } : null;
  return { panel, art, keep, share, save, read };
}

export function festivalCardHit(p: Point, L: ReturnType<typeof festivalCardLayout>): FestivalCardHit {
  if (inside(p, L.keep, 3)) return 'keep';
  if (L.share && inside(p, L.share, 3)) return 'share';
  if (L.save && inside(p, L.save, 2)) return 'save';
  // 点卡面本身或「读信 ›」：卡面和大字读信来回切换
  if ((L.read && inside(p, L.read, 2)) || inside(p, L.art)) return 'read';
  return inside(p, L.panel) ? 'panel' : 'outside';
}

/** shareReady：主图加载好了才能发（没好时「发给好友」画成灰色） */
export function drawFestivalCardOverlay(scene: SceneContext, view: FestivalCardView, now: number, canSave: boolean, shareReady = true): void {
  const { display, images, game, canShare } = scene;
  const { ctx, width, height } = display;
  const L = festivalCardLayout(display, canShare, canSave);
  ctx.fillStyle = 'rgba(40,25,15,0.55)';
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  const scale = 0.91 + 0.09 * easeOutBack(progress(now, view.start, 300));
  ctx.translate(width / 2, L.panel.y + L.panel.h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, -L.panel.y - L.panel.h / 2);
  card(ctx, L.panel, 12, COLORS.paper);
  const data = festivalCardData(game.state, game.time, view.id);
  if (view.reading) drawFestivalLetter(ctx, data, L.art);
  else {
    ctx.save();
    ctx.translate(L.art.x, L.art.y);
    ctx.scale(L.art.w / FESTIVAL_CARD_W, L.art.h / FESTIVAL_CARD_H);
    drawFestivalCard(ctx, images.get(data.photo), data);
    ctx.restore();
  }
  if (L.read) linkButton(ctx, L.read, view.reading ? '看卡片 ›' : '读信 ›');
  if (L.share) {
    ctx.save();
    if (!shareReady) ctx.globalAlpha = 0.4;
    pillButton(ctx, L.share, '发给好友', false);
    ctx.restore();
  }
  pillButton(ctx, L.keep, '收好');
  if (L.save) linkButton(ctx, L.save, '存成图片 ›');
  ctx.restore();
}
