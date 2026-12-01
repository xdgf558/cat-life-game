import { basketCandidate, itemName, type ItemId } from '../../core';
import type { SceneContext } from '../scene';
import { drawItemIcon } from '../itemIcon';
import { COLORS, drawContain, fillRound, inside, paperPanel, pillButton, text, wrapText, type Point, type Rect } from '../ui/draw';

const SLOT = 64;
const GAP = 10;

type Entry = { source: 'food' | 'toy'; index: number; item: ItemId; usesLeft?: number };
type Target = { kind: 'entry'; i: number } | { kind: 'unpack' | 'close' | 'outside' | 'none' };

/**
 * 门口小篮子：放一件 3～5 级食物或玩具，小橘下次溜出门会偷偷揣走。
 * 篮子里已经有东西时可以「取回」（玩具带着原来的剩余次数回玩具箱）；换一件时旧的自动放回去。
 * 不写死「放什么去哪」的说明，让玩家自己慢慢摸出规律。
 */
export class BasketSheet {
  private press: { target: Target; start: Point; scroll0: number; moved: boolean } | null = null;
  /** 物品多于三排时上下拖动 */
  private scroll = 0;

  constructor(private readonly ctx: SceneContext, private readonly onClose: () => void) {}

  /** Esc：关掉篮子 */
  escape(): void {
    this.ctx.audio?.playSound('tap');
    this.onClose();
  }

  /** 鼠标滚轮：物品格子上下滚 */
  wheel(dy: number): void {
    const L = this.layout();
    this.scroll = Math.max(0, Math.min(L.maxScroll, this.scroll + dy));
  }

  private entries(): Entry[] {
    const h = this.ctx.game.state.home;
    return [
      ...h.food.map((item, index) => ({ source: 'food' as const, index, item })).filter((e) => basketCandidate(e.item)),
      ...h.toys.map((t, index) => ({ source: 'toy' as const, index, item: t.item, usesLeft: t.usesLeft })).filter((e) => basketCandidate(e.item)),
    ];
  }

  layout() {
    const { width: W, height: H, safeArea } = this.ctx.display;
    const w = Math.min(W - 24, 360);
    const cols = Math.max(3, Math.floor((w - 32 + GAP) / (SLOT + GAP)));
    const n = Math.max(1, this.entries().length);
    const rows = Math.min(3, Math.ceil(n / cols));
    const h = 58 + 44 + 76 + 30 + rows * (SLOT + GAP) + 60;
    const box = { x: (W - w) / 2, y: Math.max(safeArea.top + 8, (H - h) / 2), w, h };
    const current = { x: box.x + 16, y: box.y + 102, w: w - 32, h: 64 };
    const gridX = box.x + (w - (cols * SLOT + (cols - 1) * GAP)) / 2;
    const gridY = current.y + current.h + 40;
    // 物品格子的可视区域（最多三排）；多了上下拖动，每一件都能选到
    const view = { x: box.x + 8, y: gridY - 4, w: w - 16, h: rows * (SLOT + GAP) + 4 };
    const contentH = Math.ceil(this.entries().length / cols) * (SLOT + GAP);
    return {
      view,
      maxScroll: Math.max(0, contentH - rows * (SLOT + GAP)),
      box,
      cols,
      current,
      unpack: { x: current.x + current.w - 76, y: current.y + 14, w: 68, h: 36 },
      gridY,
      slot: (i: number): Rect => ({ x: gridX + (i % cols) * (SLOT + GAP), y: gridY + Math.floor(i / cols) * (SLOT + GAP) - this.scroll, w: SLOT, h: SLOT }),
      close: { x: box.x + (w - 140) / 2, y: box.y + h - 54, w: 140, h: 42 },
    };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const { display, images, game } = this.ctx;
    const L = this.layout();
    ctx.fillStyle = 'rgba(40, 25, 15, 0.5)';
    ctx.fillRect(0, 0, display.width, display.height);
    paperPanel(ctx, images.get('ui_panel'), L.box, display.pixelRatio);
    const cx = L.box.x + L.box.w / 2;
    text(ctx, '门口小篮子', cx, L.box.y + 30, { size: 18, bold: true });
    wrapText(ctx, '放一件 3～5 级食物或玩具，小橘下次溜出门会偷偷揣走', L.box.w - 40, { size: 12 }).slice(0, 2)
      .forEach((line, i) => text(ctx, line, cx, L.box.y + 58 + i * 17, { size: 12, color: COLORS.inkSoft }));

    // 篮子里现在有什么
    const basket = game.state.home.basket;
    fillRound(ctx, L.current, 14, 'rgba(104, 74, 55, 0.07)');
    const icon = { x: L.current.x + 8, y: L.current.y + 6, w: 52, h: 52 };
    drawContain(ctx, images.get(basket ? 'ui_basket_full' : 'ui_basket_empty'), icon);
    if (basket) {
      drawItemIcon(ctx, images.get(`item_${basket.item}`), basket.item, { x: icon.x + 26, y: icon.y + 22, w: 30, h: 30 });
      text(ctx, `篮子里：${itemName(basket.item)}`, icon.x + icon.w + 10, L.current.y + L.current.h / 2, { size: 14, bold: true, align: 'left' });
      pillButton(ctx, L.unpack, '取回', false);
    } else {
      text(ctx, '篮子还空着', icon.x + icon.w + 10, L.current.y + L.current.h / 2, { size: 14, color: COLORS.inkSoft, align: 'left' });
    }

    const list = this.entries();
    this.scroll = Math.min(this.scroll, L.maxScroll);
    text(ctx, list.length ? '点一件放进篮子（玩具放进去会被它带走）' : '家里还没有 3 级以上的食物或玩具', cx, L.gridY - 18, { size: 12, color: COLORS.inkSoft });
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.view.x, L.view.y, L.view.w, L.view.h);
    ctx.clip();
    list.forEach((e, i) => {
      const r = L.slot(i);
      if (r.y + r.h < L.view.y || r.y > L.view.y + L.view.h) return;
      fillRound(ctx, r, 12, COLORS.paper);
      drawItemIcon(ctx, images.get(`item_${e.item}`), e.item, { x: r.x + 8, y: r.y + 6, w: r.w - 16, h: r.h - 16 });
      if (e.usesLeft !== undefined) text(ctx, `×${e.usesLeft}`, r.x + r.w - 6, r.y + r.h - 9, { size: 11, bold: true, align: 'right', color: COLORS.inkSoft });
    });
    ctx.restore();
    // 下面还有：可视区底边一道淡淡的提示
    if (this.scroll < L.maxScroll) text(ctx, '︾ 往上拖看更多', cx, L.view.y + L.view.h + 8, { size: 10, color: COLORS.inkSoft });
    pillButton(ctx, L.close, '好了');
  }

  private hit(p: Point): Target {
    const L = this.layout();
    if (inside(p, L.close, 2)) return { kind: 'close' };
    if (this.ctx.game.state.home.basket && inside(p, L.unpack, 2)) return { kind: 'unpack' };
    const n = this.entries().length;
    if (inside(p, L.view)) for (let i = 0; i < n; i++) if (inside(p, L.slot(i), 2)) return { kind: 'entry', i };
    return inside(p, L.box) ? { kind: 'none' } : { kind: 'outside' };
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point): void {
    if (phase === 'start') {
      this.press = { target: this.hit(p), start: p, scroll0: this.scroll, moved: false };
      return;
    }
    const press = this.press;
    if (phase === 'move') {
      if (!press) return;
      const dy = p.y - press.start.y;
      if (Math.hypot(p.x - press.start.x, dy) > 6) press.moved = true;
      // 在物品格子里拖：上下滚动
      if (press.moved && inside(press.start, this.layout().view)) {
        this.scroll = Math.max(0, Math.min(this.layout().maxScroll, press.scroll0 - dy));
      }
      return;
    }
    this.press = null;
    if (phase !== 'end' || !press || press.moved) return;
    const t = this.hit(p);
    if (JSON.stringify(t) !== JSON.stringify(press.target)) return;
    const { game, audio } = this.ctx;
    if (t.kind === 'close' || t.kind === 'outside') {
      audio?.playSound('tap');
      return this.onClose();
    }
    if (t.kind === 'unpack') {
      const r = game.unpackBasket();
      if (r.ok) {
        audio?.playSound('tap');
        this.ctx.toast(`${itemName(r.item)}放回家里了`);
      }
      return;
    }
    if (t.kind === 'entry') {
      const e = this.entries()[t.i];
      if (!e) return;
      const r = game.packBasket(e.source, e.index);
      if (r.ok) {
        audio?.playSound('place');
        this.ctx.toast(`把${itemName(r.item)}放进门口篮子了`);
      }
    }
  }
}
