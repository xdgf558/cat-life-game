import { itemName, treasureDef, type OutingArrival, type OutingSpot } from '../../core';
import type { IDisplay } from '../../platform/types';
import type { Images } from '../images';
import { COLORS, card, drawContain, fillRound, pillButton, roundRectPath, text, wrapText, type Rect } from '../ui/draw';

/** 小橘去逛的地方（弹窗里一行小字，不说规律） */
export const SPOT_NAMES: Record<OutingSpot, string> = {
  garden: '巷口的花坛',
  alley: '街巷的屋檐下',
  workshop_ajian: '阿健的木工坊',
  shop_grandma: '便利店奶奶门口',
  petshop_window: '宠物店的橱窗前',
};

/** 卡片里几块之间的间距（统一，免得有的挤有的空）；矮屏放不下时收紧 */
const GAP_NORMAL = 14;
const GAP_COMPACT = 8;
const DESC_LH = 19;
const NOTE_LH = 17;
const KEEP_W = 180;
const KEEP_H = 46;
const KEEP_BOTTOM = 18;
/** 标题与「今天去了…」留在卡片顶部固定不动，正文从其下方开始滚动 */
const VIEW_TOP_OFFSET = 66;
/** 矮屏需要滚动时，滚动区底边到「收进藏宝盒」按钮之间的留白（放「往上拖看更多」提示） */
const SCROLL_FOOTER_GAP = 16;

/** 这张卡片要写的东西：描述折几行、有没有「揣走了…」那行、口信折几行 */
function arrivalContent(ctx: CanvasRenderingContext2D, a: OutingArrival, w: number) {
  const t = treasureDef(a.treasure);
  const desc = wrapText(ctx, a.isNewTreasure ? t.first : t.repeat, w - 44, { size: 13 }).slice(0, 3);
  const extras = [
    a.packedItem ? `揣走了篮子里的${itemName(a.packedItem)}` : '',
    a.bonusMood ? `小橘心情 +${a.bonusMood}` : '',
    a.bonusCoins ? `+${a.bonusCoins} 金币` : '',
  ].filter(Boolean).join(' · ');
  const note = a.neighborNote ? wrapText(ctx, a.neighborNote.text, w - 28 - 74, { size: 12 }).slice(0, 4) : null;
  return { desc, extras, note };
}

/**
 * 按这次的内容从上往下排：标题、去了哪儿、藏品图（「新发现」角标伸出图的上沿，和上面那行字留开）、
 * 名字、描述（有几行占几行）、「揣走了…」、口信纸条、「收进藏宝盒」，块与块之间一样的间距。
 * 矮屏放不下时先把藏品图缩小并收紧间距；仍放不下时固定标题和底部「收进藏宝盒」按钮，
 * 中间正文区域裁切并允许上下滚动，避免按钮遮住邻居口信
 */
export function arrivalLayout(ctx: CanvasRenderingContext2D, display: IDisplay, a: OutingArrival) {
  const { width: W, height: H, safeArea } = display;
  const w = Math.min(W - 32, 330);
  const c = arrivalContent(ctx, a, w);
  const top = safeArea.top + 8;
  const bottom = H - safeArea.bottom - 8;
  const avail = Math.max(0, bottom - top);
  // 图上面：标题 30、去了哪儿 54；角标从图上沿往上伸 12，和小字之间再留 10
  const HEAD = 54 + 8 + 10 + 12;
  const nameH = 26 + 12;
  // 描述：第一行中心在 descY + 7，每行 19；占的高度就是这几行字
  const descH = c.desc.length ? 16 + (c.desc.length - 1) * DESC_LH : 0;
  const restWith = (gap: number) => {
    const extrasH = c.extras ? gap + 14 : 0;
    const noteH = c.note ? gap + Math.max(64, c.note.length * NOTE_LH + 28) : 0;
    return { extrasH, noteH, rest: HEAD + 6 + gap + nameH + descH + extrasH + noteH + gap + 6 + KEEP_H + KEEP_BOTTOM };
  };
  // 放得下 72 的图就用正常间距；放不下（矮屏）收紧间距、图最小缩到 56
  const normal = restWith(GAP_NORMAL);
  const compact = avail - normal.rest < 72;
  const GAP = compact ? GAP_COMPACT : GAP_NORMAL;
  const { extrasH, noteH, rest } = compact ? restWith(GAP_COMPACT) : normal;
  const art = Math.max(compact ? 56 : 72, Math.min(140, avail - rest));
  const fullH = rest + art;
  const overflow = fullH > avail;
  const h = overflow ? avail : fullH;
  const y = overflow ? top : Math.max(top, Math.min((H - h) / 2, bottom - h));
  const box = { x: (W - w) / 2, y, w, h };
  const keepY = Math.max(y + 8, y + h - KEEP_BOTTOM - KEEP_H);
  const keep = { x: box.x + (w - KEEP_W) / 2, y: keepY, w: KEEP_W, h: KEEP_H };
  const viewY = y + VIEW_TOP_OFFSET;
  const viewBottom = Math.max(viewY, keep.y - (overflow ? SCROLL_FOOTER_GAP : GAP + 6));
  const view = { x: box.x, y: viewY, w, h: viewBottom - viewY };
  const artY = y + HEAD;
  let cy = artY + art + 6 + GAP;
  const nameY = cy + 13;
  cy += nameH;
  const descY = cy;
  cy += descH;
  const extrasY = c.extras ? cy + GAP + 7 : null;
  cy += extrasH;
  const note = c.note ? { x: box.x + 14, y: cy + GAP, w: w - 28, h: noteH - GAP } : null;
  cy += noteH;
  // 滚到底时多留 2px 呼吸，口信纸条底边虚线不被裁掉
  const maxScroll = overflow ? Math.max(0, cy + 2 - viewBottom) : 0;
  return {
    box,
    view,
    maxScroll,
    content: c,
    sub: y + 54,
    art: { x: box.x + (w - art) / 2, y: artY, w: art, h: art },
    nameY,
    descY,
    extrasY,
    note,
    keep,
  };
}

export type ArrivalLayout = ReturnType<typeof arrivalLayout>;

/** 藏品图还没下载好时：暖色圆牌加名字第一个字 */
export function drawTreasureIcon(ctx: CanvasRenderingContext2D, images: Images, id: string, name: string, r: Rect): void {
  const img = images.get(id);
  if (img) return drawContain(ctx, img, r);
  const s = Math.min(r.w, r.h) * 0.8;
  fillRound(ctx, { x: r.x + (r.w - s) / 2, y: r.y + (r.h - s) / 2, w: s, h: s }, s / 2, '#f6dcb8');
  text(ctx, [...name][0] ?? '？', r.x + r.w / 2, r.y + r.h / 2, { size: Math.round(s * 0.42), bold: true, color: COLORS.orangeDark });
}

/**
 * 「小橘自己溜回来了」：叼回的小物件、第一次还是第几次、描述；重复叼回附心情 +5，硬币附 +5 金币。
 * 东西回来时已经记进藏宝盒，这张卡片只是展示，点「收进藏宝盒」关掉
 */
export function drawArrival(
  ctx: CanvasRenderingContext2D,
  display: IDisplay,
  images: Images,
  a: OutingArrival,
  appear: number,
  scroll = 0,
  cached?: ArrivalLayout,
): void {
  const L = cached ?? arrivalLayout(ctx, display, a);
  const t = treasureDef(a.treasure);
  ctx.fillStyle = `rgba(40, 25, 15, ${0.55 * Math.min(1, appear * 2)})`;
  ctx.fillRect(0, 0, display.width, display.height);
  ctx.save();
  ctx.globalAlpha = Math.min(1, appear * 1.5);
  card(ctx, L.box, 18, COLORS.paper);
  const cx = L.box.x + L.box.w / 2;
  text(ctx, '小橘自己溜回来了', cx, L.box.y + 30, { size: 18, bold: true });
  text(ctx, `今天去了${SPOT_NAMES[a.spot]}`, cx, L.sub, { size: 12, color: COLORS.inkSoft });

  const clipped = L.maxScroll > 0;
  const off = clipped ? Math.max(0, Math.min(L.maxScroll, scroll)) : 0;
  const visible = (topY: number, bottomY: number) => !clipped || (bottomY > L.view.y && topY < L.view.y + L.view.h);

  if (clipped) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.view.x, L.view.y, L.view.w, L.view.h);
    ctx.clip();
  }

  const artY = L.art.y - off;
  if (visible(artY - 12, artY + L.art.h + 6)) {
    fillRound(ctx, { x: L.art.x - 10, y: artY - 6, w: L.art.w + 20, h: L.art.h + 12 }, 18, '#f6ead8');
    drawTreasureIcon(ctx, images, a.treasure, t.name, { ...L.art, y: artY });
    const tag = a.isNewTreasure ? '新发现' : `已叼回第 ${a.count} 次`;
    const tagW = a.isNewTreasure ? 60 : 96;
    if (visible(artY - 12, artY + 10)) {
      fillRound(ctx, { x: L.art.x + L.art.w - tagW + 16, y: artY - 12, w: tagW, h: 22 }, 11, a.isNewTreasure ? COLORS.orange : COLORS.gold);
      text(ctx, tag, L.art.x + L.art.w - tagW / 2 + 16, artY - 1, { size: 12, bold: true, color: a.isNewTreasure ? '#fff' : COLORS.ink });
    }
  }
  const nameY = L.nameY - off;
  if (visible(nameY - 9, nameY + 9)) text(ctx, t.name, cx, nameY, { size: 17, bold: true });
  L.content.desc.forEach((line, i) => {
    const ly = L.descY + 7 + i * DESC_LH - off;
    if (visible(ly - 7, ly + 7)) text(ctx, line, cx, ly, { size: 13, color: '#6b5649' });
  });
  if (L.content.extras && L.extrasY !== null) {
    const ey = L.extrasY - off;
    if (visible(ey - 7, ey + 7)) text(ctx, L.content.extras, cx, ey, { size: 12, color: COLORS.orangeDark });
  }
  // 邻居捎来的口信：浅木色虚线纸条，左边是邻居的头像
  if (a.neighborNote && L.note && L.content.note) {
    const n = { ...L.note, y: L.note.y - off };
    if (visible(n.y, n.y + n.h)) {
      fillRound(ctx, n, 10, '#f7ead6');
      ctx.save();
      ctx.setLineDash?.([5, 4]);
      ctx.strokeStyle = 'rgba(176, 132, 88, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      roundRectPath(ctx, n, 10);
      ctx.stroke();
      ctx.restore();
      drawContain(ctx, images.get(`npc_${a.neighborNote.customer}`), { x: n.x + 8, y: n.y + (n.h - 48) / 2, w: 48, h: 48 });
      L.content.note.forEach((line, i, all) => {
        const ly = n.y + n.h / 2 + (i - (all.length - 1) / 2) * NOTE_LH;
        if (visible(ly - 6, ly + 6)) text(ctx, line, n.x + 64, ly, { size: 12, align: 'left', color: '#6b5649' });
      });
    }
  }

  if (clipped) {
    ctx.restore();
    // 矮屏滚动条与底部提示，告知玩家还能往下滑看口信
    const contentH = L.view.h + L.maxScroll;
    const barH = Math.max(24, (L.view.h * L.view.h) / contentH);
    const barY = L.view.y + (L.view.h - barH) * (off / L.maxScroll);
    fillRound(ctx, { x: L.box.x + L.box.w - 8, y: barY, w: 3, h: barH }, 1.5, 'rgba(104, 74, 55, 0.35)');
    if (off < L.maxScroll) {
      text(ctx, '︾ 往上拖看更多', cx, L.view.y + L.view.h + (L.keep.y - (L.view.y + L.view.h)) / 2, { size: 10, color: COLORS.inkSoft });
    }
  }

  pillButton(ctx, L.keep, '收进藏宝盒');
  ctx.restore();
}
