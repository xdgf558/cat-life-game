import {
  balance,
  canDeliver,
  CUSTOMERS,
  findOrder,
  festivalOrderLine,
  festivalProgress,
  isFestivalOrderId,
  itemName,
  orderItemsOnBoard,
  parseItem,
  WEEKEND_LINES,
  type AdOffer,
  type CustomerId,
  type FurnitureId,
  type Order,
  type StoryUnlock,
} from '../../core';
import { storyLinkLabel } from './storyCard';
import { customerName, furnitureName } from '../names';
import type { SceneContext } from '../scene';
import { drawItemIcon } from '../itemIcon';
import { COLORS, drawContain, fillRound, inside, paperPanel, pillButton, rectAround, text, wrapText, type Point } from '../ui/draw';

const ROW = 52;
/** 「街坊小故事」那一行占的高度 */
const STORY_ROW = 24;

/** 交货成功后交给工作台处理的结果（工资提示、小故事卡、订单奖金） */
export interface Delivered {
  order: Order;
  wage: number;
  gift: FurnitureId | null;
  story: StoryUnlock | null;
}

export interface OrderSheetHooks {
  delivered(r: Delivered, offer: AdOffer | null): void;
  openStories(customer: CustomerId): void;
}

/**
 * 订单详情：顾客、好感进度、街坊小故事、要的物品（棋盘上有没有）、工资，交货和换一张。
 * 周末邻里小委托（id 以 w 开头）、街坊节日小委托（id 以 x 开头）也用它：不能换单，写着限定、没做完不扣东西
 */
export class OrderSheet {
  private pressed: 'deliver' | 'reroll' | 'stories' | null = null;

  constructor(
    private readonly ctx: SceneContext,
    readonly orderId: string,
    private readonly close: () => void,
    private readonly hooks: OrderSheetHooks | null = null,
  ) {}

  private get weekend(): boolean {
    return this.orderId.startsWith('w');
  }

  private get festival(): boolean {
    return isFestivalOrderId(this.orderId);
  }

  /** 周末委托、节日委托：不能换单，多一段说明 */
  private get special(): boolean {
    return this.weekend || this.festival;
  }

  private get order(): Order | undefined {
    const state = this.ctx.game.state;
    if (this.weekend) return state.orders.weekendOrder?.id === this.orderId ? state.orders.weekendOrder : undefined;
    if (this.festival) return state.festival?.order?.id === this.orderId ? state.festival.order : undefined;
    return findOrder(state, this.orderId);
  }

  /** 节日委托的说明：顾客的话 + 规则 */
  private festivalNote(order: Order): { line: string; rule: string; tag: string } | null {
    const fp = festivalProgress(this.ctx.game.state, this.ctx.game.time);
    if (!fp) return null;
    const def = fp.festival.def;
    const points = balance().festival.points.festivalOrder;
    return { line: festivalOrderLine(def, order), rule: `${def.badge}限定，交了 +${points} ${def.unit}${def.currency}；没做完明天换一单，不扣任何东西`, tag: `${def.badge}限定` };
  }

  /**
   * 排版：放得下时用原来的大小；矮屏上依次压缩（物品行变矮、头像变小、去掉「需要」、周末说明缩成两行小字，
   * 最后去掉周末说明），保证底部的「交货」一行一直在屏幕里（PR #55 审查：320×360 看不到按钮）
   */
  private layout() {
    const { width: W, height: H } = this.ctx.display;
    const n = this.order?.items.length ?? 1;
    const w = Math.min(W - 32, 360);
    const avail = H - 16;
    const specs = [
      { head: 100, avatar: 60, label: 16, slack: 12, row: ROW, wage: 40, noteLines: 3, noteSize: 12, noteLh: 17 },
      { head: 100, avatar: 60, label: 16, slack: 0, row: 44, wage: 36, noteLines: 3, noteSize: 12, noteLh: 17 },
      { head: 86, avatar: 48, label: 0, slack: 0, row: 42, wage: 32, noteLines: 2, noteSize: 11, noteLh: 15 },
      { head: 86, avatar: 48, label: 0, slack: 0, row: 42, wage: 32, noteLines: 0, noteSize: 11, noteLh: 15 },
    ];
    const heightOf = (sp: (typeof specs)[number]) => {
      const note = this.special && sp.noteLines > 0 ? sp.noteLines * sp.noteLh + 5 : 0;
      return sp.head + STORY_ROW + note + sp.label + sp.slack + n * sp.row + sp.wage + 72;
    };
    const spec = specs.find((sp) => heightOf(sp) <= avail) ?? specs[specs.length - 1]!;
    // 实在放不下（比 320×300 还矮）：面板按屏幕高度截断，按钮仍贴在面板底部
    const h = Math.min(heightOf(spec), avail);
    const box = { x: (W - w) / 2, y: Math.max(8, (H - h) / 2), w, h };
    const btnY = box.y + h - 64;
    const small = spec.avatar < 60;
    return {
      box,
      spec,
      note: this.special && spec.noteLines > 0 ? spec.noteLines * spec.noteLh + 5 : 0,
      nameY: box.y + (small ? 28 : 34),
      giftY: box.y + (small ? 48 : 60),
      stories: { x: box.x + 16 + spec.avatar + 8, y: box.y + (small ? 60 : 76), w: box.w - spec.avatar - 40, h: STORY_ROW + 4 },
      reroll: { x: box.x + 16, y: btnY, w: (w - 44) * 0.42, h: 46 },
      deliver: { x: box.x + 16 + (w - 44) * 0.42 + 12, y: btnY, w: (w - 44) * 0.58, h: 46 },
    };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const order = this.order;
    if (!order) return this.close();
    const { display, images, game } = this.ctx;
    const state = game.state;
    const L = this.layout();
    const { box } = L;

    ctx.fillStyle = 'rgba(40, 25, 15, 0.5)';
    ctx.fillRect(0, 0, display.width, display.height);
    paperPanel(ctx, images.get('ui_panel'), box, display.pixelRatio);

    // 顾客
    const a = L.spec.avatar;
    const avatar = { x: box.x + 16, y: box.y + 16, w: a, h: a };
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatar.x + a / 2, avatar.y + a / 2, a / 2, 0, Math.PI * 2);
    ctx.clip();
    fillRound(ctx, avatar, a / 2, '#f6e2c8');
    drawContain(ctx, images.get(`npc_${order.customer}`), avatar);
    ctx.restore();
    const fest = this.festival ? this.festivalNote(order) : null;
    const title = this.weekend ? `${customerName(order.customer)} · 周末小委托`
      : fest ? `${customerName(order.customer)} · ${fest.tag}` : customerName(order.customer);
    text(ctx, title, L.stories.x + 6, L.nameY, { size: 17, bold: true, align: 'left' });
    const def = CUSTOMERS.find((c) => c.id === order.customer)!;
    const every = balance().orders.giftEveryOrders;
    const done = state.orders.customerProgress[order.customer];
    const giftLine = state.home.furnitureOwned.includes(def.gift)
      ? `已经送过你「${furnitureName(def.gift)}」`
      : `再交 ${Math.max(0, every - done)} 单，送你「${furnitureName(def.gift)}」`;
    text(ctx, giftLine, L.stories.x + 6, L.giftY, { size: 12, color: COLORS.inkSoft, align: 'left' });
    // 街坊小故事：交满 10 / 20 / 35 / 50 单各一段，点开翻看
    if (this.pressed === 'stories') fillRound(ctx, L.stories, 10, '#fbe6cf');
    text(ctx, storyLinkLabel(state, order.customer), L.stories.x + 6, L.stories.y + L.stories.h / 2, { size: 12, bold: true, color: COLORS.orangeDark, align: 'left' });

    const sp = L.spec;
    let y = box.y + sp.head + STORY_ROW;
    if (L.note > 0) {
      (fest ? noteLines(ctx, fest.line, fest.rule, box.w - 32, sp.noteSize, sp.noteLines) : weekendNoteLines(ctx, order.customer, box.w - 32, sp.noteSize, sp.noteLines))
        .forEach((line, i) => text(ctx, line, box.x + 16, y + 2 + i * sp.noteLh, { size: sp.noteSize, color: '#7a4f1c', align: 'left' }));
      y += L.note;
    }

    // 要的物品
    if (sp.label > 0) {
      text(ctx, '需要', box.x + 16, y, { size: 13, color: COLORS.inkSoft, align: 'left' });
      y += sp.label;
    }
    const have = orderItemsOnBoard(state, order);
    order.items.forEach((item, i) => {
      const row = { x: box.x + 16, y, w: box.w - 32, h: sp.row - 6 };
      fillRound(ctx, row, 10, have[i] ? 'rgba(122, 176, 110, 0.16)' : 'rgba(104, 74, 55, 0.06)');
      drawItemIcon(ctx, images.get(`item_${item}`), item, rectAround({ x: row.x + 26, y: row.y + row.h / 2 }, Math.min(38, row.h - 2)));
      text(ctx, itemName(item), row.x + 54, row.y + row.h / 2, { size: 15, bold: true, align: 'left' });
      text(ctx, `${parseItem(item).level} 级`, row.x + 54 + ctx.measureText(itemName(item)).width + 6, row.y + row.h / 2, {
        size: 12,
        color: COLORS.inkSoft,
        align: 'left',
      });
      text(ctx, have[i] ? '棋盘上有 ✓' : '还没有', row.x + row.w - 12, row.y + row.h / 2, {
        size: 13,
        bold: have[i],
        color: have[i] ? '#4f8a43' : COLORS.inkSoft,
        align: 'right',
      });
      y += sp.row;
    });

    // 工资
    const wy = y + (sp.wage - 40) / 2;
    drawContain(ctx, images.get('ui_coin'), { x: box.x + 16, y: wy + 6, w: 24, h: 24 });
    text(ctx, `工资 ${order.wage}`, box.x + 46, wy + 18, { size: 15, bold: true, align: 'left' });

    // 按钮
    if (this.special) {
      fillRound(ctx, L.reroll, L.reroll.h / 2, 'rgba(242, 193, 78, 0.22)');
      text(ctx, fest?.tag ?? '周末限定', L.reroll.x + L.reroll.w / 2, L.reroll.y + L.reroll.h / 2, { size: 14, color: '#7a4f1c' });
    } else {
      const rerollsLeft = balance().orders.freeRerollsPerDay - state.orders.rerollsUsedToday;
      pillButton(ctx, L.reroll, rerollsLeft > 0 ? `换一张（${rerollsLeft}）` : '今天换完了', false);
    }
    const ok = canDeliver(state, order);
    if (ok) pillButton(ctx, L.deliver, '交货');
    else {
      fillRound(ctx, L.deliver, L.deliver.h / 2, 'rgba(104, 74, 55, 0.12)');
      text(ctx, '东西还没齐', L.deliver.x + L.deliver.w / 2, L.deliver.y + L.deliver.h / 2, {
        size: 15,
        color: COLORS.inkSoft,
      });
    }
  }

  /** 点框外关闭；点按钮交货或换单 */
  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point): void {
    const L = this.layout();
    if (phase === 'start') {
      this.pressed = inside(p, L.deliver, 4) ? 'deliver' : inside(p, L.reroll, 4) ? 'reroll' : this.hooks && inside(p, L.stories) ? 'stories' : null;
      return;
    }
    if (phase !== 'end') return;
    const pressed = this.pressed;
    this.pressed = null;
    if (!inside(p, L.box)) {
      this.ctx.audio?.playSound('tap');
      return this.close();
    }
    const { game } = this.ctx;
    if (pressed === 'stories' && inside(p, L.stories, 4) && this.hooks) {
      this.ctx.audio?.playSound('tap');
      const order = this.order;
      if (order) this.hooks.openStories(order.customer);
      return;
    }
    if (pressed === 'deliver' && inside(p, L.deliver, 8)) {
      // 周末委托不出订单奖金广告（工资已经是 1.6 倍）
      let offer: AdOffer | null = null;
      let r: ReturnType<typeof game.deliverWeekendOrder>;
      // 只交玩家看到的那一单：跨周回到前台、画面还没刷新时点旧详情，委托已经换成新的一单，不能替它扣材料
      if (this.weekend) r = game.deliverWeekendOrder(this.orderId);
      else if (this.festival) r = game.deliverFestivalOrder(this.orderId);
      else {
        const d = game.deliverOrder(this.orderId);
        offer = d.bonusOffer;
        r = d;
      }
      if (!r.ok && r.reason === 'notFound') {
        this.close();
        if (this.weekend) this.ctx.toast('这张周末委托已经收起了');
        if (this.festival) this.ctx.toast('这张小委托已经换过了');
        return;
      }
      if (r.ok) {
        this.close();
        if (this.hooks) this.hooks.delivered(r, offer);
        else {
          this.ctx.toast(`交给${customerName(r.order.customer)}，工资 +${r.wage}`);
          if (r.gift) this.ctx.toast(`${customerName(r.order.customer)}送了你「${furnitureName(r.gift)}」，已经放进家里`);
          // 订单奖金：广告加载好、频控允许时才出现（基础工资已经到账）
          if (offer) this.ctx.offerAd(offer, { customer: customerName(r.order.customer) });
        }
      }
    } else if (pressed === 'reroll' && !this.special && inside(p, L.reroll, 8)) {
      const fresh = game.rerollOrder(this.orderId);
      if (fresh) {
        this.ctx.toast(`${customerName(fresh.customer)}换了一张新订单`);
        this.close();
      } else {
        this.ctx.toast('今天的免费换单用完了，明天再来');
      }
    }
  }
}

/** 周末委托详情里的说明文字（PR #55 复审：320×360 只有两行时规则那句被截断） */
export const WEEKEND_RULE = '周末限定，工资 ×1.6；没做完周一自然收起，不扣任何东西';

/**
 * 周末说明按行数排：放得下就「顾客的话 + 规则」；行数不够时只留规则（规则比顾客的话要紧），
 * 规则一句话保证完整显示
 */
export function weekendNoteLines(ctx: CanvasRenderingContext2D, customer: CustomerId, width: number, size: number, maxLines: number): string[] {
  return noteLines(ctx, `${WEEKEND_LINES[customer]}。`, WEEKEND_RULE, width, size, maxLines);
}

/** 顾客的话 + 规则：放不下时只留规则 */
function noteLines(ctx: CanvasRenderingContext2D, line: string, rule: string, width: number, size: number, maxLines: number): string[] {
  const full = wrapText(ctx, `${line}${rule}`, width, { size });
  if (full.length <= maxLines) return full;
  return wrapText(ctx, rule, width, { size }).slice(0, maxLines);
}
