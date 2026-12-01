import { balance, CUSTOMER_STORIES, ordersToNextStory, storiesUnlocked, type CustomerId, type FurnitureId, type StoryUnlock } from '../../core';
import { customerName, furnitureName } from '../names';
import type { SceneContext } from '../scene';
import { COLORS, drawContain, fillRound, inside, paperPanel, pillButton, text, wrapText, type Point, type Rect } from '../ui/draw';

/**
 * 顾客小故事卡（长线留存 PR C2）。两种用法：
 * - 交满 10 / 20 / 35 / 50 单时弹出（fresh）：写着新解锁的这一段、红包和送的家具，按「收下」关掉；
 * - 订单详情里点「街坊小故事」翻看（review）：左右翻这位顾客的 4 段，没解锁的写还差几单。
 */
export class StoryCard {
  private index: number;
  private pressed: 'close' | 'prev' | 'next' | null = null;
  private readonly openedAt: number;
  /** 上一帧的排版（点按用；还没画过时为 null） */
  private last: ReturnType<StoryCard['layout']> | null = null;

  constructor(
    private readonly ctx: SceneContext,
    readonly customer: CustomerId,
    private readonly close: () => void,
    readonly fresh: (StoryUnlock & { gift: FurnitureId | null }) | null = null,
    now = 0,
  ) {
    this.index = fresh ? fresh.index : Math.max(0, storiesUnlocked(ctx.game.state, customer) - 1);
    this.openedAt = now;
  }

  private get unlocked(): number {
    return storiesUnlocked(this.ctx.game.state, this.customer);
  }

  /** 正文、附注（红包、家具或还差几单）按宽度换行；放不下时字号依次缩小 */
  layout(ctx: CanvasRenderingContext2D) {
    const { width: W, height: H } = this.ctx.display;
    const w = Math.min(W - 32, 340);
    const textW = w - 48;
    const locked = this.index >= this.unlocked;
    const body = locked ? '' : `“${CUSTOMER_STORIES[this.customer][this.index]}”`;
    const notes = this.notes();
    for (const [size, lh] of [[15, 23], [14, 20], [13, 18], [12, 16]] as const) {
      const lines = body ? wrapText(ctx, body, textW, { size }) : [];
      const noteLines = notes.flatMap((n) => wrapText(ctx, n, textW, { size: 12, bold: true }));
      const bodyH = Math.max(lines.length * lh, locked ? 44 : 0);
      const h = 96 + bodyH + 10 + noteLines.length * 18 + 16 + 46 + 20;
      if (h <= H - 24 || size === 12) {
        const box = { x: (W - w) / 2, y: Math.max(12, (H - h) / 2), w, h };
        const btnY = box.y + h - 20 - 46;
        const review = !this.fresh;
        return {
          box,
          size,
          lh,
          lines,
          noteLines,
          bodyY: box.y + 96,
          close: review ? { x: box.x + 70, y: btnY, w: w - 140, h: 46 } : { x: box.x + 40, y: btnY, w: w - 80, h: 46 },
          prev: review ? { x: box.x + 14, y: btnY, w: 48, h: 46 } : null,
          next: review ? { x: box.x + w - 62, y: btnY, w: 48, h: 46 } : null,
        };
      }
    }
    throw new Error('unreachable');
  }

  private notes(): string[] {
    const f = this.fresh;
    if (f) {
      const out: string[] = [];
      if (f.bonusCoins > 0) out.push(`老朋友心意红包 +${f.bonusCoins} 金币，已经到账`);
      if (f.gift) out.push(`送你「${furnitureName(f.gift)}」，已经放进家里`);
      return out;
    }
    if (this.index < this.unlocked) return [];
    const ms = balance().stories.milestones[this.index]!;
    const done = this.ctx.game.state.orders.customerProgress[this.customer] ?? 0;
    return [`交满 ${ms} 单解锁（还差 ${Math.max(0, ms - done)} 单）`];
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const { display, images } = this.ctx;
    const L = this.layout(ctx);
    this.last = L;
    const { box } = L;
    ctx.fillStyle = 'rgba(40, 25, 15, 0.55)';
    ctx.fillRect(0, 0, display.width, display.height);
    paperPanel(ctx, images.get('ui_panel'), box, display.pixelRatio);

    const avatar = { x: box.x + 20, y: box.y + 20, w: 56, h: 56 };
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatar.x + 28, avatar.y + 28, 28, 0, Math.PI * 2);
    ctx.clip();
    fillRound(ctx, avatar, 28, '#f6e2c8');
    drawContain(ctx, images.get(`npc_${this.customer}`), avatar);
    ctx.restore();
    const ms = balance().stories.milestones[this.index]!;
    text(ctx, this.fresh ? '新的街坊小故事' : `${customerName(this.customer)}的小故事`, box.x + 88, box.y + 36, { size: 17, bold: true, align: 'left' });
    const sub = this.fresh
      ? `${customerName(this.customer)} · 交满 ${ms} 单`
      : `第 ${this.index + 1} 段 / 共 ${CUSTOMER_STORIES[this.customer].length} 段`;
    text(ctx, sub, box.x + 88, box.y + 60, { size: 12, color: COLORS.inkSoft, align: 'left' });

    let y = L.bodyY;
    if (L.lines.length) {
      L.lines.forEach((line, i) => text(ctx, line, box.x + 24, y + i * L.lh + L.lh / 2, { size: L.size, align: 'left' }));
      y += L.lines.length * L.lh;
    } else {
      // 还没解锁：一块浅底写「还没解锁」，下面写还差几单
      const r = { x: box.x + 24, y, w: box.w - 48, h: 44 };
      fillRound(ctx, r, 12, 'rgba(104, 74, 55, 0.07)');
      text(ctx, '还没解锁', r.x + r.w / 2, r.y + r.h / 2, { size: 14, color: COLORS.inkSoft });
      y += 44;
    }
    y += 10;
    L.noteLines.forEach((line, i) => text(ctx, line, box.x + 24, y + i * 18 + 9, { size: 12, bold: true, color: COLORS.orangeDark, align: 'left' }));

    pillButton(ctx, L.close, this.fresh ? '收下' : '关上', !!this.fresh);
    if (L.prev) arrow(ctx, L.prev, '‹', this.index > 0);
    if (L.next) arrow(ctx, L.next, '›', this.index < CUSTOMER_STORIES[this.customer].length - 1);
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point, now = Infinity): void {
    const L = this.last;
    if (!L) return;
    if (phase === 'start') {
      this.pressed = inside(p, L.close, 4) ? 'close' : L.prev && inside(p, L.prev, 4) ? 'prev' : L.next && inside(p, L.next, 4) ? 'next' : null;
      return;
    }
    if (phase !== 'end') return;
    const pressed = this.pressed;
    this.pressed = null;
    // 刚弹出的一小会儿不响应（交货时连点，不会一下子就关掉）
    if (this.fresh && now - this.openedAt < 300) return;
    if (pressed === 'prev' && L.prev && inside(p, L.prev, 8)) {
      this.index = Math.max(0, this.index - 1);
      this.ctx.audio?.playSound('tap');
      return;
    }
    if (pressed === 'next' && L.next && inside(p, L.next, 8)) {
      this.index = Math.min(CUSTOMER_STORIES[this.customer].length - 1, this.index + 1);
      this.ctx.audio?.playSound('tap');
      return;
    }
    // 回看时点框外也能关；刚弹出的那张要按「收下」
    if ((pressed === 'close' && inside(p, L.close, 8)) || (!this.fresh && !inside(p, L.box))) {
      this.ctx.audio?.playSound('tap');
      this.close();
    }
  }
}

function arrow(ctx: CanvasRenderingContext2D, r: Rect, label: string, enabled: boolean): void {
  fillRound(ctx, r, r.h / 2, enabled ? 'rgba(232, 137, 74, 0.16)' : 'rgba(104, 74, 55, 0.06)');
  text(ctx, label, r.x + r.w / 2, r.y + r.h / 2, { size: 24, bold: true, color: enabled ? COLORS.orangeDark : 'rgba(104, 74, 55, 0.3)' });
}

/** 订单详情里那一行的说法 */
export function storyLinkLabel(state: Parameters<typeof storiesUnlocked>[0], customer: CustomerId): string {
  const n = storiesUnlocked(state, customer);
  const total = CUSTOMER_STORIES[customer].length;
  const next = ordersToNextStory(state, customer);
  return next === null ? `街坊小故事 ${n}/${total} ›` : `街坊小故事 ${n}/${total} · 再交 ${next} 单 ›`;
}
