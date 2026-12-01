import {
  balance,
  canDeliver,
  chainUnlocked,
  chainUnlockLevel,
  energyValue,
  energyView,
  festivalProgress,
  itemName,
  orderItemsOnBoard,
  parseItem,
  sellPrice,
  TUTORIAL_TOY,
  type Chain,
  type ItemId,
  type Order,
  type AdOffer,
  type TutorialStep,
} from '../../core';
import { bottomBar, part, WEEKEND_STRIP_GAP, WEEKEND_STRIP_HEIGHT, WORKSHOP_BG, workshopFrame, workshopHud, workshopPanel, type WorkshopHud } from '../layout';
import { CHAIN_ORDER, customerName, furnitureName, GENERATORS } from '../names';
import { drawSceneBackground, type Scene, type SceneContext, type TutorialTarget } from '../scene';
import { Anims, easeOut, easeOutBack, lerp, progress } from '../ui/anim';
import {
  card,
  center,
  COLORS,
  drawContain,
  fillRound,
  iconButton,
  inside,
  pillButton,
  rectAround,
  text,
  type Point,
  type Rect,
} from '../ui/draw';
import { OrderSheet, type Delivered } from './orderSheet';
import { StoryCard } from './storyCard';
import { drawGeneratorPlaceholder, drawItemIcon } from '../itemIcon';

/** 在订单卡上按住多久再松手算长按（打开详情，不直接交货） */
const LONG_PRESS_MS = 450;
/** 拖动超过这个距离才算拖，否则算点击 */
const DRAG_THRESHOLD = 8;
/** 拖着物品松手时，离「回家」按钮多近算放在它上面 */
const HOME_DROP_PAD = 10;
/** 点了「卖」之后多久内再点一次才算确认 */
const SELL_CONFIRM_MS = 2500;
/** 连续合成：上一次合成后多久内再合算连击；每连一次音调升高多少、最多升几次（1.0 → 1.06 → 1.12 → 1.18） */
const COMBO_MS = 5000;
const COMBO_RATE_STEP = 0.06;
const COMBO_MAX = 3;
/** 停手多久后提示一对能合成的物品；呼吸两下用多久 */
const IDLE_HINT_MS = 2500;
const HINT_BREATH_MS = 1200;
/** 直接交货：物品飞向订单卡多久；金币从订单卡飞进顶栏多久（物品飞到一半时出发）；订单奖金入口等金币飞完再弹 */
const DELIVER_FLY_MS = 450;
const COIN_FLY_START_MS = 300;
const COIN_FLY_MS = 450;
const DELIVER_OFFER_DELAY_MS = COIN_FLY_START_MS + COIN_FLY_MS;
/** 生成器直接出 2 级：飞行多久后落地、「幸运!」飘多久 */
const SPAWN_MS = 320;
const LUCKY_MS = 900;

type SpawnAnim = { kind: 'spawn'; chain: Chain; lucky: boolean };
type MergeAnim = { kind: 'merge'; level: number };

type Button =
  | { kind: 'gen'; chain: Chain }
  | { kind: 'home' }
  | { kind: 'diary' }
  | { kind: 'bring' }
  | { kind: 'sell' }
  | { kind: 'pending' }
  /** held：在卡片上按住 0.45 秒以上才松手——凑齐了也只打开详情（看街坊小故事），不直接交货 */
  | { kind: 'order'; index: number; held?: boolean }
  /** 订单栏上方的横条：周末邻里小委托、街坊节日小委托 */
  /** id：按下时横条上已经画出来的那一单（PR #55 复审：横条还没画就按下、画出来再松手，会误交） */
  | { kind: 'strip'; strip: StripKind; id: string; held?: boolean };

/** 订单栏上方的横条：周末委托在上，节日委托紧贴订单栏 */
type StripKind = 'weekend' | 'festival';

interface Press {
  from: number;
  start: Point;
  pos: Point;
  dragging: boolean;
}

type Layout = ReturnType<WorkshopScene['layout']>;

export class WorkshopScene implements Scene {
  private selected: number | null = null;
  private press: Press | null = null;
  private button: Button | null = null;
  private sellArmedUntil = 0;
  private sheet: OrderSheet | null = null;
  /** 顾客小故事卡：交满节点时弹出，或从订单详情里翻看；关掉后再做 afterStory（例如弹订单奖金） */
  private story: StoryCard | null = null;
  private afterStory: (() => void) | null = null;
  /** 上一帧横条上画的是哪几单（周末、节日委托）：点横条只交画出来的那一单（跨周、跨天回前台还没重画时不替新委托扣材料） */
  private shownStripIds: string[] = [];
  /** 按下按钮的时间（长按订单卡打开详情用） */
  private buttonAt = 0;
  /** 按下那一刻横条上画的委托（几单 id 连起来，没有横条为空串） */
  private pressStrip = '';
  private now = 0;
  private cellAnims = new Anims<number>();
  private genAnim = new Anims<Chain>();
  /** 订单卡弹一下（合出了它要的东西） */
  private cardBounce = new Anims<number>();
  /** 格子上闪一下小绿勾（合出了订单要的东西） */
  private checkAnims = new Anims<number>();
  /** 生成器直接出了 2 级：落地后头顶飘「幸运!」 */
  private luckyAnims = new Anims<number>();
  private luckyDingAt: number | null = null;
  /** 连续合成：连了几次（0 起）、上一次什么时候 */
  private combo = { count: 0, at: -Infinity };
  /** 直接交货的飞行动画：交掉的物品从哪些格子飞向哪张订单卡；金币之后飞进顶栏 */
  private deliverFx: { start: number; card: number; items: { item: ItemId; from: Point }[] } | null = null;
  /** 顶栏金币数字滚动 */
  private coinRoll: { from: number; gain: number; start: number } | null = null;
  /** 最后一次碰屏幕；停手够久时提示一对能合成的物品 */
  private lastTouchAt: number | null = null;
  private idleHint: { a: number; b: number; start: number } | null = null;
  /** 这次按下已经在按下时取过料了，抬手不再取 */
  private genFired = false;

  constructor(private readonly ctx: SceneContext) {
    ctx.game.on((e) => {
      if (e.type === 'itemGenerated' && e.cell >= 0) {
        const lucky = parseItem(e.item).level >= 2;
        this.cellAnims.play(e.cell, this.now, SPAWN_MS, { kind: 'spawn', chain: e.chain, lucky } satisfies SpawnAnim);
        // 「幸运!」跟着这件 2 级材料走：同一格新出的料不是幸运的，就把旧的标签停掉
        if (lucky) {
          this.luckyAnims.play(e.cell, this.now, SPAWN_MS + LUCKY_MS, e.item);
          this.luckyDingAt = this.now + SPAWN_MS;
        } else this.luckyAnims.stop(e.cell);
      }
      if (e.type === 'itemsMerged') this.onMerged(e.item, e.cell);
    });
  }

  /** 合成：连击升调 + 轻震；按合出的等级给不同的动画；合出订单要的东西时格子闪绿勾、订单卡弹一下 */
  private onMerged(item: ItemId, cell: number): void {
    const now = this.now;
    const count = now - this.combo.at <= COMBO_MS ? Math.min(COMBO_MAX, this.combo.count + 1) : 0;
    this.combo = { count, at: now };
    this.ctx.audio?.playSound('merge', 1 + COMBO_RATE_STEP * count);
    this.ctx.audio?.vibrate();
    const level = parseItem(item).level;
    this.cellAnims.play(cell, now, level >= 4 ? 520 : level === 3 ? 420 : 320, { kind: 'merge', level } satisfies MergeAnim);
    if (this.tutorial) return;
    const k = this.state.orders.active.findIndex((o) => o.items.includes(item));
    if (k >= 0) {
      this.checkAnims.play(cell, now, 700);
      this.cardBounce.play(k, now, 420);
    }
  }

  private get state() {
    return this.ctx.game.state;
  }

  enter(now?: number): void {
    this.selected = null;
    this.sheet = null;
    this.deliverFx = null;
    this.coinRoll = null;
    this.idleHint = null;
    this.lastTouchAt = now ?? null;
  }

  reset(): void {
    this.selected = null;
    this.sheet = null;
    this.story = null;
    this.afterStory = null;
    this.press = null;
    this.button = null;
    this.sellArmedUntil = 0;
    this.deliverFx = null;
    this.coinRoll = null;
    this.idleHint = null;
    this.combo = { count: 0, at: -Infinity };
  }

  private layout() {
    const d = this.ctx.display;
    // 周末邻里小委托、街坊节日小委托：订单栏上方各一条横条，短屏上背景让出它们的高度
    const stripKinds = this.strips().map((x) => x.kind);
    const frame = workshopFrame(d, stripKinds.length * (WEEKEND_STRIP_HEIGHT + WEEKEND_STRIP_GAP));
    const m = WORKSHOP_BG.mat;
    const mat = part(frame, m.left, m.top, m.right, m.bottom);
    const { cols, rows } = balance().board;
    const cell = Math.min(mat.w / cols, mat.h / rows);
    const grid = {
      x: mat.x + (mat.w - cell * cols) / 2,
      y: mat.y + (mat.h - cell * rows) / 2,
      w: cell * cols,
      h: cell * rows,
      cell,
      cols,
    };
    // 生成器可以压在桌子前沿上，按钮区从垫子下沿稍下方开始
    const bar = bottomBar(d, mat.y + mat.h + frame.h * 0.012);
    const cy = bar.y + (bar.h - 16) / 2;
    const side = 48;
    // 左右各留一个圆按钮（日记、回家），中间是生成器：8 级前三个，园艺开放后四个，按屏宽平分（点击区至少 44）
    const sideX = 14 + side / 2;
    const shown = this.shownChains();
    const genSlot = (d.width - 2 * (sideX + side / 2 + 6)) / shown.length;
    const genSize = Math.max(44, Math.min(72, genSlot - 10, bar.h - 22));
    const gens: Partial<Record<Chain, Rect>> = {};
    shown.forEach((c, i) => {
      gens[c] = rectAround({ x: sideX + side / 2 + 6 + genSlot * (i + 0.5), y: cy }, genSize);
    });
    const panel = workshopPanel(d, mat.y);
    // 从下往上排：最后一条紧贴订单栏
    const strips = stripKinds.map((kind, i) => ({
      kind,
      r: { x: panel.x, y: panel.y - (stripKinds.length - i) * (WEEKEND_STRIP_GAP + WEEKEND_STRIP_HEIGHT), w: panel.w, h: WEEKEND_STRIP_HEIGHT },
    }));
    return {
      frame,
      grid,
      gens,
      strips,
      /** 周末委托横条、节日委托横条的位置（没有是 null） */
      weekend: strips.find((x) => x.kind === 'weekend')?.r ?? null,
      festival: strips.find((x) => x.kind === 'festival')?.r ?? null,
      diary: rectAround({ x: sideX, y: cy - 4 }, side),
      home: rectAround({ x: d.width - sideX, y: cy - 4 }, side),
      hud: workshopHud(d),
      panel,
    };
  }

  /**
   * 点到哪个生成器：先看按钮本身；落在按钮外面时，每个按钮最多往外扩 4，
   * 且不超过和邻居间距的一半（窄屏 4 个生成器只隔 2，扩 4 会互相盖住、点到左边那个）
   */
  private genAt(p: Point, L: Layout): Chain | null {
    const shown = this.shownChains();
    for (const chain of shown) if (inside(p, L.gens[chain]!)) return chain;
    const rects = shown.map((c) => L.gens[c]!);
    const gap = rects.length > 1 ? rects[1]!.x - (rects[0]!.x + rects[0]!.w) : 8;
    const pad = Math.max(0, Math.min(4, gap / 2));
    for (const chain of shown) if (inside(p, L.gens[chain]!, pad)) return chain;
    return null;
  }

  /** 这周末的邻里小委托（教程期间不显示） */
  private weekendOrder(): Order | null {
    return this.tutorial ? null : this.state.orders.weekendOrder;
  }

  /** 今天的街坊节日小委托（活动期、教程结束后才有；做完了是 null） */
  private festivalOrder(): Order | null {
    return festivalProgress(this.state, this.ctx.game.time)?.progress.order ?? null;
  }

  private stripOrder(kind: StripKind): Order | null {
    return kind === 'weekend' ? this.weekendOrder() : this.festivalOrder();
  }

  /** 现在要画的横条（存档里的） */
  private strips(): { kind: StripKind; order: Order }[] {
    return (['weekend', 'festival'] as const).flatMap((kind) => {
      const order = this.stripOrder(kind);
      return order ? [{ kind, order }] : [];
    });
  }

  private stripKey(): string {
    return this.strips().map((x) => x.order.id).join('|');
  }

  /** 底部显示哪几个生成器：原来三个一直显示（没开放的画「N 级」），园艺开放了才出现 */
  private shownChains(): Chain[] {
    return CHAIN_ORDER.filter((c) => c !== 'garden' || chainUnlocked(this.state, c));
  }

  private cellRect(grid: Layout['grid'], i: number): Rect {
    return {
      x: grid.x + (i % grid.cols) * grid.cell,
      y: grid.y + Math.floor(i / grid.cols) * grid.cell,
      w: grid.cell,
      h: grid.cell,
    };
  }

  private cellAt(p: Point): number {
    const { grid } = this.layout();
    if (!inside(p, grid)) return -1;
    const c = Math.floor((p.x - grid.x) / grid.cell);
    const r = Math.floor((p.y - grid.y) / grid.cell);
    const i = r * grid.cols + c;
    return i < this.state.board.cells.length ? i : -1;
  }

  private get tutorial(): boolean {
    return this.state.tutorialActive;
  }

  private selectedItem(): ItemId | null {
    return this.selected === null ? null : (this.state.board.cells[this.selected] ?? null);
  }

  private usable(item: ItemId): boolean {
    return parseItem(item).level >= balance().cat.minUsableLevel;
  }

  /* ----- 面板：选中物品时是信息卡，否则是订单栏（教程期间不显示订单） ----- */

  private bringButton(panel: Rect): Rect {
    return { x: panel.x + panel.w - 100, y: panel.y + 10, w: 90, h: panel.h - 20 };
  }

  private sellButton(panel: Rect, item: ItemId): Rect {
    const right = this.usable(item) ? this.bringButton(panel).x - 8 : panel.x + panel.w - 10;
    return { x: right - 84, y: panel.y + 10, w: 84, h: panel.h - 20 };
  }

  private orderCard(panel: Rect, i: number): Rect {
    const n = balance().orders.activeCount;
    const w = (panel.w - 8 * (n - 1)) / n;
    return { x: panel.x + i * (w + 8), y: panel.y, w, h: panel.h };
  }

  /** 订单卡左边的顾客头像（点它打开详情） */
  private orderFace(card: Rect): Rect {
    return { x: card.x + 6, y: card.y + card.h / 2 - 16, w: 32, h: 32 };
  }

  private weekendFace(strip: Rect): Rect {
    return { x: strip.x + 5, y: strip.y + strip.h / 2 - 12, w: 24, h: 24 };
  }

  private showOrders(): boolean {
    return !this.tutorial && this.selectedItem() === null && !this.press?.dragging;
  }

  /* ---------- 绘制 ---------- */

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    this.now = now;
    const L = this.layout();
    drawSceneBackground(ctx, this.ctx, 'bg_workshop', L.frame, WORKSHOP_BG.edge);

    this.lastTouchAt ??= now;
    if (this.luckyDingAt !== null && now >= this.luckyDingAt) {
      this.luckyDingAt = null;
      this.ctx.audio?.playSound('photo', 1.2);
    }
    this.drawBoard(ctx, L, now);
    this.drawButtons(ctx, L, now);
    this.drawHud(ctx, L.hud, now);
    if (this.showOrders()) this.drawOrders(ctx, L.panel, now);
    else this.drawAction(ctx, L.panel, now);
    // 每帧都记下这一帧画了哪几单：委托交完或到期收起后要清掉，否则按下时以为画面没刷新、一直吞掉点击（PR #55 复审 P1）
    this.shownStripIds = [];
    for (const strip of L.strips) this.drawStrip(ctx, strip.kind, strip.r, now);
    this.drawDeliverFx(ctx, L, now);
    this.sheet?.draw(ctx);
    this.story?.draw(ctx);
  }

  /**
   * 周末邻里小委托、街坊节日小委托：暖金色横条（节日的偏奶油红），左边标题和顾客，右边要的物品和工资；
   * 凑齐了描橙边、轻轻呼吸
   */
  private drawStrip(ctx: CanvasRenderingContext2D, kind: StripKind, r: Rect, now: number): void {
    const order = this.stripOrder(kind);
    if (!order) return;
    this.shownStripIds.push(order.id);
    const { images } = this.ctx;
    const ready = canDeliver(this.state, order);
    const pressed = this.button?.kind === 'strip' && this.button.strip === kind;
    const fest = kind === 'festival' ? festivalProgress(this.state, this.ctx.game.time)?.festival.def : null;
    fillRound(ctx, r, r.h / 2, fest ? (pressed ? '#f2c3b0' : '#f8d6c6') : pressed ? '#f3cf7f' : '#f8dc96');
    if (ready) {
      ctx.save();
      ctx.globalAlpha = 0.6 + 0.4 * (0.5 - 0.5 * Math.cos((now / 1100) * Math.PI * 2));
      ctx.strokeStyle = COLORS.orange;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
      ctx.restore();
    }
    const cy = r.y + r.h / 2;
    const face = this.weekendFace(r);
    ctx.save();
    ctx.beginPath();
    ctx.arc(face.x + 12, face.y + 12, 12, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#f6e2c8';
    ctx.fillRect(face.x, face.y, face.w, face.h);
    drawContain(ctx, images.get(`npc_${order.customer}`), face);
    ctx.restore();
    const title = fest ? `${fest.badge}小委托 +${balance().festival.points.festivalOrder}${fest.currency}` : '周末邻里小委托';
    text(ctx, title, face.x + face.w + 6, cy, { size: 12, bold: true, align: 'left', color: fest ? '#8a3f2c' : '#7a4f1c' });
    // 右边：工资（×1.6）
    const wage = String(order.wage);
    text(ctx, wage, r.x + r.w - 10, cy, { size: 13, bold: true, align: 'right', color: ready ? COLORS.orangeDark : COLORS.ink });
    const wageW = ctx.measureText(wage).width;
    drawContain(ctx, images.get('ui_coin'), { x: r.x + r.w - 10 - wageW - 17, y: cy - 8, w: 16, h: 16 });
    // 中间偏右：要的物品
    const have = orderItemsOnBoard(this.state, order);
    const size = 24;
    const right = r.x + r.w - 10 - wageW - 22;
    order.items.forEach((item, k) => {
      const box = { x: right - (order.items.length - k) * (size + 2), y: cy - size / 2, w: size, h: size };
      ctx.save();
      if (!have[k]) ctx.globalAlpha = 0.7;
      drawItemIcon(ctx, this.ctx.images.get(`item_${item}`), item, box);
      ctx.restore();
      if (have[k]) {
        ctx.beginPath();
        ctx.arc(box.x + box.w - 3, box.y + box.h - 3, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#6aa85c';
        ctx.fill();
      }
    });
  }

  /**
   * 交货之后：工资提示；交满节点时弹小故事卡（20 单的家具写在卡上，不再单独提示），
   * 订单奖金入口等小故事关掉后再弹，免得两个弹窗叠在一起
   */
  private afterDeliver(r: Delivered, offer: AdOffer | null, delayMs: number): void {
    const who = customerName(r.order.customer);
    this.ctx.toast(`交给${who}，工资 +${r.wage}`);
    const showOffer = offer ? () => this.ctx.offerAdLater(offer, { customer: who }, delayMs) : null;
    if (r.story) {
      this.story = new StoryCard(this.ctx, r.order.customer, () => this.closeStory(), { ...r.story, gift: r.gift }, this.now);
      this.afterStory = offer ? () => this.ctx.offerAdLater(offer, { customer: who }, 300) : null;
      this.ctx.audio?.playSound('photo');
      return;
    }
    if (r.gift) this.ctx.toast(`${who}送了你「${furnitureName(r.gift)}」，已经放进家里`);
    showOffer?.();
  }

  /** 故事卡或订单详情开着：稍后的奖金先等着（PR #55 复审：从详情翻看故事、关上后奖金立刻盖住详情） */
  holdsOffers(): boolean {
    return this.story !== null || this.sheet !== null;
  }

  private closeStory(): void {
    this.story = null;
    const next = this.afterStory;
    this.afterStory = null;
    next?.();
  }

  private openSheet(orderId: string): void {
    this.sheet = new OrderSheet(this.ctx, orderId, () => (this.sheet = null), {
      delivered: (r, offer) => this.afterDeliver(r, offer, 0),
      openStories: (customer) => (this.story = new StoryCard(this.ctx, customer, () => this.closeStory(), null, this.now)),
    });
  }

  /** 直接交货：交掉的物品飞向订单卡，接着几枚金币从订单卡飞进顶栏 */
  private drawDeliverFx(ctx: CanvasRenderingContext2D, L: Layout, now: number): void {
    const fx = this.deliverFx;
    if (!fx) return;
    const t = now - fx.start;
    if (t >= COIN_FLY_START_MS + COIN_FLY_MS + 5 * 60) {
      this.deliverFx = null;
      return;
    }
    const card = center(this.orderCard(L.panel, fx.card));
    const fly = progress(now, fx.start, DELIVER_FLY_MS);
    if (fly < 1) {
      fx.items.forEach(({ item, from }, k) => {
        const p = easeOut(Math.max(0, Math.min(1, fly * 1.15 - k * 0.08)));
        const c = { x: lerp(from.x, card.x, p), y: lerp(from.y, card.y, p) - Math.sin(Math.PI * p) * 30 };
        ctx.save();
        ctx.globalAlpha = 1 - p * 0.4;
        this.drawItem(ctx, item, rectAround(c, L.grid.cell), lerp(1, 0.45, p));
        ctx.restore();
      });
    }
    const coin = L.hud.coins;
    const to = { x: coin.x + 18, y: coin.y + 17 };
    const img = this.ctx.images.get('ui_coin');
    for (let k = 0; k < 5; k++) {
      const p = progress(now, fx.start + COIN_FLY_START_MS + k * 60, COIN_FLY_MS);
      if (p <= 0 || p >= 1) continue;
      const e = easeOut(p);
      const c = { x: lerp(card.x + (k - 2) * 8, to.x, e), y: lerp(card.y, to.y, e) - Math.sin(Math.PI * e) * 40 };
      drawContain(ctx, img, rectAround(c, lerp(22, 16, e)));
    }
  }

  private drawItem(ctx: CanvasRenderingContext2D, item: ItemId, r: Rect, scale = 1): void {
    const c = center(r);
    const size = r.w * 0.86 * scale;
    // 没有物品图时画链的底色 + 短名 + 等级代替
    drawItemIcon(ctx, this.ctx.images.get(`item_${item}`), item, rectAround(c, size));
  }

  private drawBoard(ctx: CanvasRenderingContext2D, L: Layout, now: number): void {
    const cells = this.state.board.cells;
    const dragging = this.press?.dragging ? this.press : null;
    const dragItem = dragging ? cells[dragging.from] : null;
    const hint = this.idleHintAt(now);

    cells.forEach((item, i) => {
      const r = this.cellRect(L.grid, i);
      const inner = { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 };
      const mergeable = dragItem && item === dragItem && i !== dragging!.from && parseItem(item).level < 5;
      ctx.fillStyle = mergeable ? 'rgba(232, 137, 74, 0.28)' : 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(inner.x, inner.y, inner.w, inner.h);
      ctx.strokeStyle = 'rgba(160, 112, 72, 0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(inner.x, inner.y, inner.w, inner.h);
      if (i === this.selected && !dragging) {
        ctx.strokeStyle = COLORS.orange;
        ctx.lineWidth = 3;
        ctx.strokeRect(inner.x + 1, inner.y + 1, inner.w - 2, inner.h - 2);
      }
      if (!item || (dragging && i === dragging.from)) return;

      const p = this.cellAnims.get(i, now);
      const anim = this.cellAnims.data<SpawnAnim | MergeAnim>(i);
      if (p !== null && anim?.kind === 'spawn') {
        // 从对应的生成器飞到格子里；直接出了 2 级时身后拖一串金色小星点
        // 园艺生成器还没出现时（不会发生：没开放取不了料）退回玩具盒的位置
        const from = center(L.gens[anim.chain] ?? L.gens.cloth!);
        const to = center(r);
        const at = (t: number) => ({ x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t) - Math.sin(Math.PI * t) * 40 });
        const t = easeOut(p);
        if (anim.lucky) {
          for (let k = 1; k <= 5; k++) {
            const tk = Math.max(0, t - k * 0.07);
            const d = at(tk);
            ctx.beginPath();
            ctx.arc(d.x, d.y, 3.2 - k * 0.45, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 200, 80, ${0.9 - k * 0.15})`;
            ctx.fill();
          }
        }
        this.drawItem(ctx, item, rectAround(at(t), r.w), lerp(0.5, 1, t));
      } else if (p !== null && anim?.kind === 'merge') {
        this.drawMerge(ctx, item, r, p, anim.level);
      } else {
        const breath = hint && (i === hint.a || i === hint.b) ? hint.scale : 1;
        this.drawItem(ctx, item, r, breath);
      }
      // 合出了订单要的东西：格子右上角闪一下小绿勾
      const check = this.checkAnims.get(i, now);
      if (check !== null) {
        const c = { x: r.x + r.w - 10, y: r.y + 10 };
        ctx.save();
        ctx.globalAlpha = check < 0.7 ? 1 : (1 - check) / 0.3;
        const s = lerp(0.4, 1, easeOutBack(Math.min(1, check * 3)));
        ctx.beginPath();
        ctx.arc(c.x, c.y, 8 * s, 0, Math.PI * 2);
        ctx.fillStyle = '#6aa85c';
        ctx.fill();
        text(ctx, '✓', c.x, c.y, { size: Math.round(11 * s), bold: true, color: '#fff' });
        ctx.restore();
      }
      // 直接出了 2 级：落地后头顶飘一个暖金色的「幸运!」
      // 只在那件幸运材料还在这格、而且就是它时才画（被挪走、合掉、换了别的东西都不画）
      const lucky = this.luckyAnims.data<ItemId>(i) === item ? this.luckyAnims.get(i, now) : null;
      if (lucky !== null) {
        const q = (lucky * (SPAWN_MS + LUCKY_MS) - SPAWN_MS) / LUCKY_MS;
        if (q > 0) {
          ctx.save();
          ctx.globalAlpha = q < 0.6 ? 1 : (1 - q) / 0.4;
          text(ctx, '幸运!', r.x + r.w / 2, r.y - 4 - easeOut(q) * 16, { size: 13, bold: true, color: '#e0a02a' });
          ctx.restore();
        }
      }
    });

    if (dragging && dragItem) {
      this.drawItem(ctx, dragItem, rectAround(dragging.pos, L.grid.cell), 1.15);
    }
  }

  /**
   * 合成动画按合出的等级分档：2 级小波纹；3 级再迸出几颗暖色星花；4、5 级大弹跳 + 暖金闪光
   */
  private drawMerge(ctx: CanvasRenderingContext2D, item: ItemId, r: Rect, p: number, level: number): void {
    const c = center(r);
    if (level >= 4) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, r.w * (0.35 + 0.55 * easeOut(p)), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 216, 120, ${0.5 * (1 - p)})`;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(c.x, c.y, r.w * (0.3 + (level >= 4 ? 0.7 : 0.5) * p), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 214, 120, ${1 - p})`;
    ctx.lineWidth = level >= 4 ? 5 : 4;
    ctx.stroke();
    if (level >= 3) {
      const n = level >= 4 ? 8 : 6;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + Math.PI / n;
        const d = r.w * (0.2 + 0.55 * easeOut(p));
        const size = (level >= 4 ? 4.5 : 3.5) * (1 - p * 0.7);
        ctx.save();
        ctx.translate(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d);
        ctx.rotate(p * Math.PI);
        ctx.fillStyle = k % 2 ? `rgba(255, 170, 90, ${1 - p})` : `rgba(255, 210, 110, ${1 - p})`;
        ctx.beginPath();
        // 四角小星花
        for (let j = 0; j < 8; j++) {
          const rr = j % 2 ? size * 0.4 : size;
          const aj = (j / 8) * Math.PI * 2;
          if (j === 0) ctx.moveTo(Math.cos(aj) * rr, Math.sin(aj) * rr);
          else ctx.lineTo(Math.cos(aj) * rr, Math.sin(aj) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    // 4、5 级弹得更高
    const scale = level >= 4 ? lerp(0.5, 1, easeOutBack(p)) * (1 + 0.16 * Math.sin(Math.PI * Math.min(1, p * 1.4)))
      : lerp(0.6, 1, easeOutBack(p));
    this.drawItem(ctx, item, r, scale);
  }

  /**
   * 停手 2.5 秒：挑一对能合成的相同物品，一起轻轻呼吸两下（只一次，碰一下屏幕重新计时）。
   * 教程里、开着订单面板、按着东西时不提示
   */
  private idleHintAt(now: number): { a: number; b: number; scale: number } | null {
    if (this.tutorial || this.sheet || this.press || this.lastTouchAt === null) return null;
    if (now - this.lastTouchAt < IDLE_HINT_MS) return null;
    const cells = this.state.board.cells;
    let h = this.idleHint;
    if (h && (!cells[h.a] || cells[h.a] !== cells[h.b])) h = null;
    if (!h) {
      if (this.idleHint) return null;
      const pair = mergeablePair(cells);
      if (!pair) return null;
      h = this.idleHint = { a: pair[0], b: pair[1], start: now };
    }
    const p = progress(now, h.start, HINT_BREATH_MS);
    if (p >= 1) return null;
    return { a: h.a, b: h.b, scale: 1 + 0.07 * (0.5 - 0.5 * Math.cos(p * Math.PI * 4)) };
  }

  private pressing(kind: Button['kind'], chain?: Chain): boolean {
    const b = this.button;
    return !!b && b.kind === kind && (chain === undefined || (b.kind === 'gen' && b.chain === chain));
  }

  private drawButtons(ctx: CanvasRenderingContext2D, L: Layout, now: number): void {
    const { images } = this.ctx;
    if (!this.tutorial) iconButton(ctx, images.get('ui_diary'), L.diary, '日记', this.pressing('diary'));
    // 拖着物品经过「回家」：能带回家的亮橙色圈，不够级的灰色圈
    const drag = this.press?.dragging ? this.press : null;
    const dragItem = drag ? this.state.board.cells[drag.from] : null;
    const overHome = !!drag && !!dragItem && inside(drag.pos, L.home, HOME_DROP_PAD);
    if (overHome) {
      const c = center(L.home);
      ctx.beginPath();
      ctx.arc(c.x, c.y, L.home.w * 0.62, 0, Math.PI * 2);
      ctx.fillStyle = this.usable(dragItem!) ? 'rgba(232, 137, 74, 0.35)' : 'rgba(120, 110, 100, 0.25)';
      ctx.fill();
    }
    iconButton(ctx, images.get('ui_home'), L.home, '回家', this.pressing('home') || overHome);

    for (const chain of this.shownChains()) {
      const r = L.gens[chain]!;
      const unlocked = chainUnlocked(this.state, chain);
      const p = this.genAnim.get(chain, now);
      const squash = p === null ? 1 : 1 - Math.sin(Math.PI * p) * 0.12;
      const c = center(r);
      ctx.save();
      if (!unlocked) ctx.globalAlpha = 0.45;
      ctx.translate(c.x, c.y + r.h / 2);
      ctx.scale(2 - squash, squash);
      const genImg = images.get(GENERATORS[chain].image);
      drawContain(ctx, genImg, { x: -r.w / 2, y: -r.h, w: r.w, h: r.h });
      ctx.restore();
      // 图还没到（园艺图在 themes 分包里）：同一个位置画「园艺」占位，空白处不会悄悄扣体力
      if (!genImg) {
        ctx.save();
        if (!unlocked) ctx.globalAlpha = 0.45;
        drawGeneratorPlaceholder(ctx, chain, r);
        ctx.restore();
      }
      if (!unlocked) {
        const tag = { x: c.x - 22, y: r.y + r.h - 18, w: 44, h: 20 };
        fillRound(ctx, tag, 10, 'rgba(60, 40, 28, 0.78)');
        text(ctx, `${chainUnlockLevel(chain)} 级`, c.x, tag.y + 10, { size: 11, bold: true, color: '#fff8ee' });
      }
    }
  }

  private drawHud(ctx: CanvasRenderingContext2D, hud: WorkshopHud, now: number): void {
    const { images } = this.ctx;
    const energy = energyView(this.state, Date.now());
    const { max } = balance().energy;
    const e = hud.energy;
    card(ctx, e, 17);
    drawContain(ctx, images.get('ui_energy'), { x: e.x + 4, y: e.y + 3, w: 28, h: 28 });
    text(ctx, `${energy.current}/${max}`, e.x + 38, e.y + 17, { size: 15, bold: true, align: 'left' });
    if (hud.showCountdown && energy.msToNext > 0 && !this.tutorial) {
      const s = Math.ceil(energy.msToNext / 1000);
      text(ctx, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, e.x + e.w - 8, e.y + 17, {
        size: 11,
        color: COLORS.inkSoft,
        align: 'right',
      });
    }
    // 金币在右边；窄屏上会缩窄，不会盖住体力栏（见 layout.ts 的 workshopHud）
    const c = hud.coins;
    card(ctx, c, 17);
    drawContain(ctx, images.get('ui_coin'), { x: c.x + 4, y: c.y + 3, w: 28, h: 28 });
    // 交货后金币飞到时数字滚上去，旁边飘一个「+工资」
    let coins = this.state.coins;
    const roll = this.coinRoll;
    if (roll) {
      const p = progress(now, roll.start, 600);
      if (p >= 1) this.coinRoll = null;
      else {
        coins = Math.round(lerp(this.state.coins - roll.gain, this.state.coins, now < roll.start ? 0 : easeOut(p)));
        if (now >= roll.start) {
          ctx.save();
          ctx.globalAlpha = 1 - p;
          text(ctx, `+${roll.gain}`, c.x + c.w - 10, c.y - 6 - p * 14, { size: 13, bold: true, color: COLORS.orangeDark, align: 'right' });
          ctx.restore();
        }
      }
    }
    const pulse = roll && now >= roll.start ? 1 + 0.12 * Math.sin(Math.PI * progress(now, roll.start, 300)) : 1;
    text(ctx, String(coins), c.x + 38, c.y + 17, { size: Math.round(15 * pulse), bold: true, align: 'left' });

    // 待领取：棋盘放满时取出的物品先放在这里
    const n = this.state.board.pending.length;
    if (n > 0 && hud.pending) {
      const r = hud.pending;
      card(ctx, r, 17, this.pressing('pending') ? '#fbe6cf' : COLORS.paper);
      drawContain(ctx, images.get('ui_pending'), { x: r.x + 4, y: r.y + 3, w: 28, h: 28 });
      text(ctx, r.w >= 96 ? `待领取 ${n}` : String(n), r.x + 36, r.y + 17, { size: 13, bold: true, align: 'left' });
    }
  }

  private drawOrders(ctx: CanvasRenderingContext2D, panel: Rect, now: number): void {
    this.state.orders.active.forEach((order, i) => {
      const r = this.orderCard(panel, i);
      const ready = canDeliver(this.state, order);
      // 凑齐了：卡片轻轻呼吸，点一下就交；合出它要的东西时「duang」地弹一下
      let s = ready ? 1 + 0.025 * (0.5 - 0.5 * Math.cos((now / 1100) * Math.PI * 2)) : 1;
      const b = this.cardBounce.get(i, now);
      if (b !== null) s *= 1 + 0.1 * Math.sin(Math.PI * b) * (1 - b * 0.4);
      const c = center(r);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(s, s);
      ctx.translate(-c.x, -c.y);
      this.drawOrderCard(ctx, order, i, r, ready);
      ctx.restore();
    });
  }

  private drawOrderCard(ctx: CanvasRenderingContext2D, order: Order, i: number, r: Rect, ready: boolean): void {
    const { images } = this.ctx;
    {
      const pressed = this.button?.kind === 'order' && this.button.index === i;
      card(ctx, r, 12, pressed ? '#fbe6cf' : COLORS.paper);
      if (ready) {
        ctx.beginPath();
        // 能交货：橙色描边
        ctx.strokeStyle = COLORS.orange;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
      }
      // 左边：顾客头像
      const face = this.orderFace(r);
      ctx.save();
      ctx.beginPath();
      ctx.arc(face.x + 16, face.y + 16, 16, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#f6e2c8';
      ctx.fillRect(face.x, face.y, face.w, face.h);
      drawContain(ctx, images.get(`npc_${order.customer}`), face);
      ctx.restore();
      // 右上：工资；能交货时变成橙色
      const wageColor = ready ? COLORS.orangeDark : COLORS.ink;
      text(ctx, String(order.wage), r.x + r.w - 8, r.y + 14, { size: 13, bold: true, align: 'right', color: wageColor });
      const wageW = ctx.measureText(String(order.wage)).width;
      drawContain(ctx, images.get('ui_coin'), { x: r.x + r.w - 8 - wageW - 17, y: r.y + 6, w: 15, h: 15 });
      // 右下：要的物品，棋盘上有的打勾
      this.drawOrderItems(ctx, order, { x: face.x + face.w + 4, y: r.y + 24, w: r.w - face.w - 18, h: 30 });
    }
  }

  private drawOrderItems(ctx: CanvasRenderingContext2D, order: Order, r: Rect): void {
    const have = orderItemsOnBoard(this.state, order);
    const size = Math.min(r.h, (r.w - 4) / Math.max(1, order.items.length));
    order.items.forEach((item, k) => {
      const box = { x: r.x + k * (size + 4), y: r.y + (r.h - size) / 2, w: size, h: size };
      ctx.save();
      if (!have[k]) ctx.globalAlpha = 0.7;
      drawItemIcon(ctx, this.ctx.images.get(`item_${item}`), item, box);
      ctx.restore();
      if (have[k]) {
        ctx.beginPath();
        ctx.arc(box.x + box.w - 3, box.y + box.h - 4, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#6aa85c';
        ctx.fill();
        text(ctx, '✓', box.x + box.w - 3, box.y + box.h - 4, { size: 9, bold: true, color: '#fff' });
      }
    });
  }

  private drawAction(ctx: CanvasRenderingContext2D, panel: Rect, now: number): void {
    const item = this.selectedItem();
    if (!item || this.press?.dragging) return;
    const { level } = parseItem(item);
    card(ctx, panel, 16);
    const iconSize = panel.w >= 340 ? 40 : 0;
    if (iconSize) drawItemIcon(ctx, this.ctx.images.get(`item_${item}`), item, { x: panel.x + 10, y: panel.y + 10, w: 40, h: 40 });
    const x = panel.x + 14 + iconSize;
    text(ctx, itemName(item), x, panel.y + 22, { size: 15, bold: true, align: 'left' });
    const wish = this.state.home.wish;
    const wished = !this.tutorial && !!wish && !wish.completed && wish.dayKey === this.state.dayKey
      && wish.goal.kind !== 'pet' && wish.goal.item === item;
    const sub = wished ? `${level} 级 · ✦ 小橘今日心愿`
      : this.usable(item) ? `${level} 级 · 可以给小橘` : `${level} 级 · 合成到 3 级能带回家`;
    text(ctx, sub, x, panel.y + 42, { size: 11, color: wished ? COLORS.orangeDark : COLORS.inkSoft, align: 'left', bold: wished });
    if (!this.tutorial) {
      const armed = now < this.sellArmedUntil;
      pillButton(ctx, this.sellButton(panel, item), armed ? '确认卖出' : `卖 ${sellPrice(item)}`, false);
    }
    if (this.usable(item)) pillButton(ctx, this.bringButton(panel), '带回家');
  }

  /* ---------- 触摸 ---------- */

  private hitButton(p: Point, L: Layout): Button | null {
    const item = this.selectedItem();
    if (item && !this.press?.dragging) {
      if (this.usable(item) && inside(p, this.bringButton(L.panel), 4)) return { kind: 'bring' };
      if (!this.tutorial && inside(p, this.sellButton(L.panel, item), 4)) return { kind: 'sell' };
    }
    const gen = this.genAt(p, L);
    if (gen) return { kind: 'gen', chain: gen };
    // 横条只有真正画到屏幕上之后才能点：存档里刚出现、这一帧还没画的委托不算
    for (const strip of L.strips) {
      const order = this.stripOrder(strip.kind);
      if (order && this.shownStripIds.includes(order.id) && inside(p, strip.r, 2)) return { kind: 'strip', strip: strip.kind, id: order.id };
    }
    if (inside(p, L.home, 8)) return { kind: 'home' };
    if (!this.tutorial && inside(p, L.diary, 8)) return { kind: 'diary' };
    if (this.state.board.pending.length > 0 && L.hud.pending && inside(p, L.hud.pending, 4)) return { kind: 'pending' };
    if (this.showOrders()) {
      for (let i = 0; i < this.state.orders.active.length; i++) {
        if (inside(p, this.orderCard(L.panel, i))) return { kind: 'order', index: i };
      }
    }
    return null;
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point, now: number): void {
    this.now = now;
    // 碰了屏幕：停手提示重新计时
    this.lastTouchAt = now;
    this.idleHint = null;
    if (this.story) return this.story.touch(phase, p, now);
    if (this.sheet) return this.sheet.touch(phase, p);
    const L = this.layout();
    if (phase === 'start') {
      this.press = null;
      this.genFired = false;
      // 记下按下时屏幕上画的是不是带横条的排版：松手前横条出现或收起（整块往下 / 往上挪了），这一下作废
      this.pressStrip = this.shownStripIds.join('|');
      this.button = null;
      // 存档里横条已经出现或收起、这一帧还没重画：按的位置和画面对不上，这一下不算
      if (this.pressStrip !== this.stripKey()) return;
      this.button = this.hitButton(p, L);
      this.buttonAt = now;
      // 生成器按下就出料，不等抬手：连点不漏、没有延迟
      if (this.button?.kind === 'gen') {
        this.genFired = true;
        this.act(this.button, now);
      }
      if (this.button) return;
      const i = this.cellAt(p);
      if (i >= 0 && this.state.board.cells[i]) this.press = { from: i, start: p, pos: p, dragging: false };
      else if (!inside(p, L.panel)) this.selected = null;
      return;
    }

    if (phase === 'move') {
      if (!this.press) return;
      this.press.pos = p;
      if (Math.hypot(p.x - this.press.start.x, p.y - this.press.start.y) > DRAG_THRESHOLD) {
        this.press.dragging = true;
        this.selected = null;
      }
      return;
    }

    if (phase === 'cancel') {
      this.press = null;
      this.button = null;
      return;
    }

    // end：在同一个按钮上抬手才算点击（生成器已经在按下时取过料了）
    const button = this.button;
    this.button = null;
    if (this.pressStrip !== this.shownStripIds.join('|') || this.pressStrip !== this.stripKey()) {
      this.press = null;
      if (button?.kind !== 'gen') return;
    }
    if (button) {
      if (button.kind === 'gen' && this.genFired) return;
      const hit = this.hitButton(p, L);
      if (hit && JSON.stringify(hit) === JSON.stringify(button)) {
        // 长按订单卡（或周末横条）再松手：打开详情，凑齐了也不直接交（想重读街坊小故事时不用先交出材料）
        const held = now - this.buttonAt >= LONG_PRESS_MS && (button.kind === 'order' || button.kind === 'strip');
        this.act(held ? { ...button, held: true } : button, now);
      }
      return;
    }
    const press = this.press;
    this.press = null;
    if (!press) return;
    if (press.dragging) {
      // 拖到「回家」按钮上：3～5 级直接带回家；不够级的弹回原位并提示
      if (inside(p, L.home, HOME_DROP_PAD)) {
        const item = this.state.board.cells[press.from];
        if (!item) return;
        if (!this.usable(item)) {
          this.ctx.toast(`合成到 ${balance().cat.minUsableLevel} 级才能带回家`);
          return;
        }
        this.luckyAnims.stop(press.from);
        const r = this.ctx.game.bringHome(press.from);
        if (r.ok) {
          if (this.selected === press.from) this.selected = null;
          this.ctx.toast(`${itemName(r.item)}带回家了`);
        }
        return;
      }
      const to = this.cellAt(p);
      if (to >= 0 && to !== press.from) {
        // 「幸运!」只属于原地那件幸运材料：挪走、换位、合掉都停掉（不然同级的普通材料挪进来也会冒）
        this.luckyAnims.stop(press.from);
        this.luckyAnims.stop(to);
        const r = this.ctx.game.moveItem(press.from, to);
        if (r.kind === 'moved' || r.kind === 'swapped') this.ctx.audio?.playSound('place');
      }
    } else {
      this.selected = this.selected === press.from ? null : press.from;
      this.sellArmedUntil = 0;
      this.ctx.audio?.playSound('tap');
    }
  }

  private act(button: Button, now: number): void {
    const { game } = this.ctx;
    switch (button.kind) {
      case 'gen': {
        const { chain } = button;
        if (!chainUnlocked(this.state, chain)) {
          this.ctx.toast(`和小橘的亲密度到 ${chainUnlockLevel(chain)} 级，就能用${GENERATORS[chain].name}了`);
          return;
        }
        this.genAnim.play(chain, now, 180);
        const r = game.tapGenerator(chain);
        if (!r.ok && r.reason === 'noEnergy') {
          // 体力用完：能补齐一个订单物品时先给材料补给入口（广告加载好才出现），否则照常提示倒计时
          // 入口确定能显示才会换目标；广告没加载好时玩家原来的目标不动
          const offer = game.materialOfferFor(chain, (o) => this.ctx.canOfferAd(o.slot, o));
          if (offer && this.ctx.offerAd(offer)) return;
          const s = Math.ceil(energyView(this.state, Date.now()).msToNext / 1000);
          this.ctx.toast(`体力用完了，${Math.floor(s / 60)} 分 ${s % 60} 秒后恢复 1 点`, 'noEnergy');
        } else if (r.ok && r.cell < 0) {
          this.ctx.toast('棋盘放满了，新取的材料先放进待领取');
        }
        return;
      }
      case 'bring': {
        const i = this.selected;
        if (i === null) return;
        this.luckyAnims.stop(i);
        const r = game.bringHome(i);
        if (r.ok) {
          this.selected = null;
          this.ctx.toast(`${itemName(r.item)}带回家了`);
        }
        return;
      }
      case 'sell': {
        const i = this.selected;
        if (i === null) return;
        // 第一次点只是「准备卖」，再点一次才卖，防止误卖高级物品
        if (now >= this.sellArmedUntil) {
          this.sellArmedUntil = now + SELL_CONFIRM_MS;
          this.ctx.audio?.playSound('tap');
          return;
        }
        const item = this.state.board.cells[i];
        this.luckyAnims.stop(i);
        const price = game.sellItem(i);
        if (item && price > 0) this.ctx.toast(`卖掉了${itemName(item)}，+${price} 金币`);
        this.selected = null;
        this.sellArmedUntil = 0;
        return;
      }
      case 'pending': {
        const item = game.claimPending();
        if (!item) this.ctx.toast('棋盘满了，先合成或卖掉一些');
        return;
      }
      case 'order': {
        const order = this.state.orders.active[button.index];
        if (!order) return;
        // 凑齐了：点一下直接交货；没凑齐、或长按才打开详情（看要什么、换一张、翻街坊小故事）
        if (!button.held && canDeliver(this.state, order)) return this.deliverNow(button.index, now);
        this.openSheet(order.id);
        this.ctx.audio?.playSound('tap');
        return;
      }
      case 'strip': {
        const order = this.stripOrder(button.strip);
        // 横条上画的已经不是这一单（跨周、跨天换了新委托、还没重画）：这一下不算，等画面刷新
        if (!order || order.id !== button.id || !this.shownStripIds.includes(order.id)) return;
        // 和普通订单一样：凑齐了点一下直接交，没凑齐或长按打开详情
        if (!button.held && canDeliver(this.state, order)) {
          const r = button.strip === 'weekend' ? this.ctx.game.deliverWeekendOrder(order.id) : this.ctx.game.deliverFestivalOrder(order.id);
          if (!r.ok) return;
          this.ctx.audio?.vibrate();
          this.coinRoll = { from: this.state.coins - r.wage - (r.story?.bonusCoins ?? 0), gain: r.wage + (r.story?.bonusCoins ?? 0), start: now };
          this.afterDeliver(r, null, 0);
          return;
        }
        this.openSheet(order.id);
        this.ctx.audio?.playSound('tap');
        return;
      }
      case 'home':
        this.selected = null;
        this.ctx.go('home');
        return;
      case 'diary':
        this.ctx.go('diary');
        return;
    }
  }

  /** 直接交货：记下交掉的物品在哪些格子（和 takeFromBoard 一样取第一件），交货后播飞行动画、金币滚动 */
  private deliverNow(index: number, now: number): void {
    const order = this.state.orders.active[index];
    if (!order) return;
    const L = this.layout();
    const cells = [...this.state.board.cells];
    const items: { item: ItemId; from: Point }[] = [];
    for (const it of order.items) {
      const i = cells.indexOf(it);
      if (i < 0) break;
      cells[i] = null;
      items.push({ item: it, from: center(this.cellRect(L.grid, i)) });
    }
    const used = [...this.state.board.cells].map((c, i) => (c !== cells[i] ? i : -1)).filter((i) => i >= 0);
    used.forEach((i) => this.luckyAnims.stop(i));
    const r = this.ctx.game.deliverOrder(order.id);
    if (!r.ok) return;
    this.ctx.audio?.vibrate();
    this.deliverFx = { start: now, card: index, items };
    const gain = r.wage + (r.story?.bonusCoins ?? 0);
    this.coinRoll = { from: this.state.coins - gain, gain, start: now + COIN_FLY_START_MS + COIN_FLY_MS - 120 };
    // 订单奖金：广告加载好、频控允许时才出现（基础工资已经到账），等金币飞完再弹
    this.afterDeliver(r, r.bonusOffer, DELIVER_OFFER_DELAY_MS);
  }

  /* ---------- 教程 ---------- */

  /** Esc：关掉订单详情，没有就取消选中的物品 */
  escape(): boolean {
    if (this.story) {
      this.closeStory();
      this.ctx.audio?.playSound('tap');
      return true;
    }
    if (this.sheet) {
      this.sheet = null;
      this.ctx.audio?.playSound('tap');
      return true;
    }
    if (this.selected !== null) {
      this.selected = null;
      this.sellArmedUntil = 0;
      return true;
    }
    return false;
  }

  tutorialTarget(step: TutorialStep): TutorialTarget | null {
    const L = this.layout();
    const cells = this.state.board.cells;
    switch (step) {
      case 'gather': {
        const got = cells.reduce((s, it) => {
          if (!it) return s;
          const { chain, level } = parseItem(it);
          return chain === 'cloth' && level < 3 ? s + energyValue(it) : s;
        }, 0);
        return { rect: L.gens.cloth!, text: `点玩具盒，取出布条（${got}/${energyValue(TUTORIAL_TOY)}）` };
      }
      case 'merge': {
        // 找一对能合成的布艺材料，提示从一个拖到另一个
        let pair: [number, number] | null = null;
        for (let a = 0; a < cells.length && !pair; a++) {
          const it = cells[a];
          if (!it || parseItem(it).chain !== 'cloth' || parseItem(it).level >= 3) continue;
          const b = cells.findIndex((x, j) => j > a && x === it);
          if (b >= 0) pair = [a, b];
        }
        return {
          rect: L.grid,
          text: '把两个一样的拖到一起，合成更高级的',
          drag: pair ? [center(this.cellRect(L.grid, pair[0])), center(this.cellRect(L.grid, pair[1]))] : undefined,
        };
      }
      case 'bringHome': {
        if (this.selectedItem() === TUTORIAL_TOY) {
          return { rect: this.bringButton(L.panel), text: '点「带回家」，给小橘玩' };
        }
        const i = cells.indexOf(TUTORIAL_TOY);
        if (i < 0) return null;
        return { rect: this.cellRect(L.grid, i), text: '做出小布球了！点一下它' };
      }
      case 'play':
        return { rect: L.home, text: '回家，用小布球逗逗小橘' };
      case 'meet':
        // 正常是一进游戏就在家里；万一停在工作台，引导先回家见小橘，不会没有提示
        return { rect: L.home, text: '先回家看看小橘吧' };
      default:
        return null;
    }
  }
}

/** 棋盘上一对能合成的相同物品（没满级）；优先挑离得最近的一对 */
export function mergeablePair(cells: readonly (ItemId | null)[]): [number, number] | null {
  let best: [number, number] | null = null;
  let bestD = Infinity;
  const cols = balance().board.cols;
  for (let a = 0; a < cells.length; a++) {
    const it = cells[a];
    if (!it || parseItem(it).level >= 5) continue;
    for (let b = a + 1; b < cells.length; b++) {
      if (cells[b] !== it) continue;
      const d = Math.abs((a % cols) - (b % cols)) + Math.abs(Math.floor(a / cols) - Math.floor(b / cols));
      if (d < bestD) {
        bestD = d;
        best = [a, b];
      }
    }
  }
  return best;
}
