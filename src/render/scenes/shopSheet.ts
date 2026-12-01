import {
  furnitureLock, FURNITURE, nightSale, priceNow, ROOM_SKINS, seasonalTheme, themesUnlocked, themeUnlockLevel, unlocksAt,
  type FurnitureDef, type FurnitureId, type FurnitureLock, type FurnitureTheme, type RoomId, type RoomSkinDef, type RoomSkinId,
} from '../../core';
import { furnitureName, ROOM_NAMES } from '../names';
import { SKIN_STYLE } from '../roomSkins';
import type { SceneContext } from '../scene';
import { COLORS, drawContain, fillRound, inside, paperPanel, pillButton, text, type Point, type Rect } from '../ui/draw';

/** 家具店顶部的四个页签：日常家具、两套主题家具、墙地换色 */
export type ShopTab = FurnitureTheme | 'skin';
export const SHOP_TABS: readonly { id: ShopTab; label: string }[] = [
  { id: 'basic', label: '日常' }, { id: 'winter', label: '暖冬' }, { id: 'spring', label: '樱春' }, { id: 'skin', label: '墙地' },
];

type Target =
  | { kind: 'buy' | 'heart'; index: number }
  | { kind: 'tab'; tab: ShopTab }
  | { kind: 'close' | 'outside' | 'none' };

type ForSale = FurnitureDef & { price: number };
const FOR_SALE = FURNITURE.filter((f): f is ForSale => f.price !== null);
type Entry = { kind: 'furniture'; def: ForSale } | { kind: 'skin'; def: RoomSkinDef };

/** 按下时看到的价格和现在不一样（零点特价结束、22 点特价开始），这次不买，说清楚现在的价格 */
function priceChangedText(quote: number | null, price: number): string {
  const what = quote !== null && price < quote ? '夜间特价刚刚开始' : '夜间特价刚刚结束';
  return `${what}，现在是 ${price} 金币，再点一次就按这个价格买`;
}

/** 某个房间在亲密度几级开放（解锁表里找） */
function roomLevel(room: RoomId): number {
  for (let l = 1; l <= 10; l++) if (unlocksAt(l).some((u) => u.kind === 'room' && u.id === room)) return l;
  return 1;
}

/** 买不了的原因写在按钮上，后面带上价格（还没开放也能先看看要攒多少） */
function lockLabel(lock: FurnitureLock, price: number): string {
  if (lock.kind === 'theme') return `${lock.level} 级开放 · ${price}`;
  if (lock.kind === 'xueqiu') return `雪球 ${lock.level} 级 · ${price}`;
  return `${ROOM_NAMES[lock.room]} ${roomLevel(lock.room)} 级 · ${price}`;
}

/**
 * 家具店：顶部「日常 | 暖冬 | 樱春 | 墙地」四个页签，下面两列可上下拖动的列表。每件显示图、名字、价格和状态
 * （已摆好 / 没开放 / 买下 / 还差多少），家具右上角的心形是收藏目标。
 * 主题家具和墙地换色小橘 8 级开放，之前也能翻看；每晚 22:00～24:00 有 1～3 件打六折。
 * 买下家具后关闭，并把房间切到家具所在的房间，让玩家马上看到小橘去用它；买下或换上换色也关闭，马上看到效果。
 */
export class ShopSheet {
  private scroll = 0;
  private tab: ShopTab = 'basic';
  /** quote：玩家按下时屏幕上这件写的价格（上一帧画出来的）。松手时只按这个价格买，跨零点特价结束了就不买（不多扣） */
  private press: { start: Point; scroll0: number; moved: boolean; target: Target; quote: number | null } | null = null;
  /** 上一帧每件「买下 · 价格」按钮上画的价格：按下时用它，不重新读时钟（零点刚过、画面还没刷新时也不会多扣） */
  private drawnPrice = new Map<string, number>();

  /** Esc：关掉家具店（什么也没买） */
  escape(): void {
    this.ctx.audio?.playSound('tap');
    this.onClose(null);
  }

  /** 鼠标滚轮：家具列表上下滚 */
  wheel(dy: number): void {
    this.scroll = Math.max(0, Math.min(this.layout().maxScroll, this.scroll + dy));
  }

  constructor(
    private readonly ctx: SceneContext,
    private readonly onClose: (bought: FurnitureId | null) => void,
  ) {}

  /** 现在这个页签里的东西 */
  private entries(): Entry[] {
    if (this.tab === 'skin') return ROOM_SKINS.map((def) => ({ kind: 'skin', def }));
    return FOR_SALE.filter((f) => (f.theme ?? 'basic') === this.tab).map((def) => ({ kind: 'furniture', def }));
  }

  /** 主题页签上方的一行说明：没开放时的预告、今晚的特价，或者什么时候有特价 */
  private notice(): string | null {
    if (this.tab === 'basic') return null;
    const state = this.ctx.game.state;
    if (!themesUnlocked(state)) return `亲密度 ${themeUnlockLevel()} 级开放主题家具和墙地换色，先攒点金币吧`;
    if (this.saleIn(this.tab)) return '夜间六折：今晚 24 点前，标着「六折」的几件打六折';
    // 一直留着这一行：零点前后列表不上下跳（按着「买下」时按钮不会挪走）
    return '每晚 22:00～24:00 随机几件打六折';
  }

  /** 这个页签里有没有今晚打折的 */
  private saleIn(tab: ShopTab): boolean {
    if (!themesUnlocked(this.ctx.game.state)) return false;
    const sale = nightSale(this.ctx.game.time);
    if (tab === 'skin') return sale.some((id) => id.startsWith('skin_'));
    return sale.some((id) => !id.startsWith('skin_') && FURNITURE.find((f) => f.id === id)?.theme === tab);
  }

  private onSale(id: FurnitureId | RoomSkinId): boolean {
    return themesUnlocked(this.ctx.game.state) && (nightSale(this.ctx.game.time) as string[]).includes(id);
  }

  private layout() {
    const { width: W, height: H, safeArea } = this.ctx.display;
    const w = Math.min(W - 24, 380);
    const h = Math.min(H - safeArea.top - safeArea.bottom - 40, 640);
    const box = { x: (W - w) / 2, y: (H - h) / 2 + (safeArea.top - safeArea.bottom) / 2, w, h };
    const tabs = { x: box.x + 12, y: box.y + 50, w: w - 24, h: 32 };
    const noticeH = this.notice() ? 24 : 0;
    const top = tabs.y + tabs.h + 8 + noticeH;
    const list = { x: box.x + 12, y: top, w: w - 24, h: box.y + h - 12 - top };
    const tileW = (list.w - 10) / 2;
    const tileH = tileW * 0.62 + 74;
    const rows = Math.ceil(this.entries().length / 2);
    return {
      box,
      tabs,
      noticeY: tabs.y + tabs.h + 4 + noticeH / 2,
      list,
      close: { x: box.x + w - 44, y: box.y + 10, w: 34, h: 34 },
      tileW,
      tileH,
      maxScroll: Math.max(0, rows * (tileH + 10) - 10 - list.h),
    };
  }

  private tabRect(L: ReturnType<ShopSheet['layout']>, i: number): Rect {
    const w = (L.tabs.w - 6) / SHOP_TABS.length;
    return { x: L.tabs.x + 3 + i * w, y: L.tabs.y + 3, w, h: L.tabs.h - 6 };
  }

  private tile(L: ReturnType<ShopSheet['layout']>, i: number): Rect {
    return {
      x: L.list.x + (i % 2) * (L.tileW + 10),
      y: L.list.y + Math.floor(i / 2) * (L.tileH + 10) - this.scroll,
      w: L.tileW,
      h: L.tileH,
    };
  }

  private buyButton(t: Rect): Rect {
    return { x: t.x + 8, y: t.y + t.h - 38, w: t.w - 16, h: 30 };
  }

  private heart(t: Rect): Rect {
    return { x: t.x + t.w - 32, y: t.y + 4, w: 28, h: 28 };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const { display, images, game } = this.ctx;
    const state = game.state;
    const L = this.layout();
    ctx.fillStyle = 'rgba(40, 25, 15, 0.5)';
    ctx.fillRect(0, 0, display.width, display.height);
    paperPanel(ctx, images.get('ui_panel'), L.box, display.pixelRatio);
    text(ctx, '家具店', L.box.x + 18, L.box.y + 30, { size: 18, bold: true, align: 'left' });
    drawContain(ctx, images.get('ui_coin'), { x: L.box.x + 86, y: L.box.y + 19, w: 22, h: 22 });
    text(ctx, String(state.coins), L.box.x + 112, L.box.y + 30, { size: 15, bold: true, align: 'left' });
    text(ctx, '×', L.close.x + L.close.w / 2, L.close.y + L.close.h / 2, { size: 24, color: COLORS.inkSoft });

    fillRound(ctx, L.tabs, L.tabs.h / 2, 'rgba(104, 74, 55, 0.08)');
    SHOP_TABS.forEach((tab, i) => {
      const r = this.tabRect(L, i);
      const on = tab.id === this.tab;
      if (on) fillRound(ctx, r, r.h / 2, COLORS.orange);
      // 当季主题（12～2 月暖冬、3～5 月樱春）：页签名字右边一个小「当季」，全年照样都能买
      if (tab.id === seasonalTheme(this.ctx.game.time)) {
        const cx = r.x + r.w / 2;
        text(ctx, tab.label, cx - 12, r.y + r.h / 2, { size: 13, bold: true, color: on ? '#fff' : COLORS.ink });
        text(ctx, '当季', cx + 15, r.y + r.h / 2 + 1, { size: 10, bold: true, color: on ? '#fff3e0' : COLORS.orangeDark });
      } else text(ctx, tab.label, r.x + r.w / 2, r.y + r.h / 2, { size: 13, bold: true, color: on ? '#fff' : COLORS.ink });
      // 今晚有特价的页签右上角一个小红点
      if (!on && this.saleIn(tab.id)) {
        ctx.beginPath();
        ctx.arc(r.x + r.w - 10, r.y + 6, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#e8574a';
        ctx.fill();
      }
    });
    const notice = this.notice();
    if (notice) text(ctx, notice, L.box.x + L.box.w / 2, L.noticeY, { size: 12, color: COLORS.inkSoft });

    ctx.save();
    ctx.beginPath();
    ctx.rect(L.list.x - 2, L.list.y, L.list.w + 4, L.list.h);
    ctx.clip();
    this.entries().forEach((e, i) => {
      const t = this.tile(L, i);
      if (t.y + t.h < L.list.y || t.y > L.list.y + L.list.h) return;
      if (e.kind === 'furniture') this.drawFurniture(ctx, L, e.def, t);
      else this.drawSkin(ctx, L, e.def, t);
    });
    ctx.restore();
  }

  private drawFurniture(ctx: CanvasRenderingContext2D, L: ReturnType<ShopSheet['layout']>, f: ForSale, t: Rect): void {
    const { images, game } = this.ctx;
    const state = game.state;
    const owned = state.home.furnitureOwned.includes(f.id);
    fillRound(ctx, t, 12, owned ? 'rgba(122, 176, 110, 0.12)' : 'rgba(104, 74, 55, 0.06)');
    const pic = { x: t.x + 10, y: t.y + 8, w: t.w - 20, h: L.tileW * 0.62 - 6 };
    // 主题家具在 themes 分包：还没下载时（7 级前）打开这一页就开始下载，下载完下一帧画出来
    const img = images.ensure(this.ctx.display, `furn_${f.id}`);
    // 家具图在分包里，还在下载时先显示文字
    if (img) drawContain(ctx, img, pic);
    else text(ctx, '加载中', pic.x + pic.w / 2, pic.y + pic.h / 2, { size: 12, color: COLORS.inkSoft });
    const nameY = t.y + L.tileW * 0.62 + 12;
    text(ctx, f.name, t.x + 10, nameY, { size: 14, bold: true, align: 'left' });
    if (f.room !== 'livingroom') {
      text(ctx, ROOM_NAMES[f.room], t.x + t.w - 10, nameY, { size: 11, color: COLORS.inkSoft, align: 'right' });
    }
    if (!owned) {
      const wish = state.home.wishlist === f.id;
      const h = this.heart(t);
      text(ctx, wish ? '♥' : '♡', h.x + h.w / 2, h.y + h.h / 2, {
        size: 20,
        color: wish ? '#e86f8a' : 'rgba(104, 74, 55, 0.35)',
      });
      if (this.onSale(f.id)) this.drawSaleTag(ctx, t, f.price);
    }
    if (owned) return this.grey(ctx, t, '已摆好 ✓');
    const lock = furnitureLock(state, f.id);
    if (lock) return this.grey(ctx, t, lockLabel(lock, priceNow(f.id, game.time)));
    this.priceButton(ctx, t, f.id, priceNow(f.id, game.time));
  }

  private drawSkin(ctx: CanvasRenderingContext2D, L: ReturnType<ShopSheet['layout']>, s: RoomSkinDef, t: Rect): void {
    const { images, game } = this.ctx;
    const state = game.state;
    const owned = state.home.skinsOwned.includes(s.id);
    const active = state.home.activeSkin === s.id;
    fillRound(ctx, t, 12, active ? 'rgba(122, 176, 110, 0.12)' : 'rgba(104, 74, 55, 0.06)');
    // 色卡：这套换色的颜色，上面是墙上挂的小装饰
    const pic = { x: t.x + 10, y: t.y + 8, w: t.w - 20, h: L.tileW * 0.62 - 6 };
    const style = SKIN_STYLE[s.id];
    fillRound(ctx, pic, 10, style.swatch);
    const deco = style.deco ? images.ensure(this.ctx.display, style.deco) : undefined;
    if (deco) drawContain(ctx, deco, { x: pic.x + 6, y: pic.y + 4, w: pic.w - 12, h: pic.h - 8 });
    else if (style.deco) text(ctx, '加载中', pic.x + pic.w / 2, pic.y + pic.h / 2, { size: 12, color: COLORS.inkSoft });
    text(ctx, s.name, t.x + 10, t.y + L.tileW * 0.62 + 12, { size: 14, bold: true, align: 'left' });
    if (!owned && this.onSale(s.id)) this.drawSaleTag(ctx, t, s.price);
    const b = this.buyButton(t);
    if (active) return this.grey(ctx, t, '正在用 ✓');
    if (owned) return pillButton(ctx, b, '换上');
    if (!themesUnlocked(state)) return this.grey(ctx, t, `${themeUnlockLevel()} 级开放 · ${s.price}`);
    this.priceButton(ctx, t, s.id, priceNow(s.id, game.time));
  }

  /** 左上角「六折」小标签，下面是划掉的原价 */
  private drawSaleTag(ctx: CanvasRenderingContext2D, t: Rect, price: number): void {
    const tag = { x: t.x + 6, y: t.y + 6, w: 44, h: 20 };
    fillRound(ctx, tag, 10, '#e8574a');
    text(ctx, '六折', tag.x + tag.w / 2, tag.y + tag.h / 2, { size: 11, bold: true, color: '#fff' });
    const label = `原价 ${price}`;
    const y = tag.y + tag.h + 10;
    text(ctx, label, tag.x + 2, y, { size: 10, color: COLORS.inkSoft, align: 'left' });
    const w = ctx.measureText?.(label).width ?? label.length * 6;
    ctx.fillStyle = COLORS.inkSoft;
    ctx.fillRect(tag.x + 2, y, w, 1);
  }

  private grey(ctx: CanvasRenderingContext2D, t: Rect, label: string): void {
    const b = this.buyButton(t);
    fillRound(ctx, b, b.h / 2, 'rgba(104, 74, 55, 0.1)');
    text(ctx, label, b.x + b.w / 2, b.y + b.h / 2, { size: 13, color: COLORS.inkSoft });
  }

  private priceButton(ctx: CanvasRenderingContext2D, t: Rect, id: string, price: number): void {
    this.drawnPrice.set(id, price);
    const coins = this.ctx.game.state.coins;
    if (coins >= price) return pillButton(ctx, this.buyButton(t), `买下 · ${price}`);
    this.grey(ctx, t, `${price} · 还差 ${price - coins}`);
  }

  /** 按在哪里：页签、某件的「买下」或心形、关闭按钮、框外，或者别处 */
  private hit(p: Point, L: ReturnType<ShopSheet['layout']>): Target {
    if (!inside(p, L.box)) return { kind: 'outside' };
    if (inside(p, L.close, 6)) return { kind: 'close' };
    for (let i = 0; i < SHOP_TABS.length; i++) if (inside(p, this.tabRect(L, i), 2)) return { kind: 'tab', tab: SHOP_TABS[i]!.id };
    if (!inside(p, L.list)) return { kind: 'none' };
    const state = this.ctx.game.state;
    const entries = this.entries();
    for (let i = 0; i < entries.length; i++) {
      const t = this.tile(L, i);
      if (!inside(p, t)) continue;
      const e = entries[i]!;
      if (e.kind === 'skin') {
        if (state.home.activeSkin === e.def.id) return { kind: 'none' };
        return inside(p, this.buyButton(t), 4) ? { kind: 'buy', index: i } : { kind: 'none' };
      }
      if (state.home.furnitureOwned.includes(e.def.id)) return { kind: 'none' };
      if (inside(p, this.heart(t), 4)) return { kind: 'heart', index: i };
      if (inside(p, this.buyButton(t), 4)) return { kind: 'buy', index: i };
      return { kind: 'none' };
    }
    return { kind: 'none' };
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point): void {
    const L = this.layout();
    if (phase === 'start') {
      const target = this.hit(p, L);
      const entry = target.kind === 'buy' ? this.entries()[target.index] : undefined;
      const quote = entry ? this.drawnPrice.get(entry.def.id) ?? priceNow(entry.def.id, this.ctx.game.time) : null;
      this.press = { start: p, scroll0: this.scroll, moved: false, target, quote };
      return;
    }
    const press = this.press;
    if (!press) return;
    if (phase === 'move') {
      // 任何方向移动超过 6pt 都算拖动，不再当作点击（横着滑过按钮不会误买）
      if (Math.hypot(p.x - press.start.x, p.y - press.start.y) > 6) press.moved = true;
      if (press.moved) this.scroll = Math.max(0, Math.min(L.maxScroll, press.scroll0 - (p.y - press.start.y)));
      return;
    }
    this.press = null;
    if (phase !== 'end' || press.moved) return;
    // 按下和松开必须落在同一个目标上
    const target = this.hit(p, L);
    if (JSON.stringify(target) !== JSON.stringify(press.target)) return;
    if (target.kind === 'outside' || target.kind === 'close') {
      this.ctx.audio?.playSound('tap');
      return this.onClose(null);
    }
    if (target.kind === 'tab') return this.switchTab(target.tab);
    const entry = 'index' in target ? this.entries()[target.index] : undefined;
    if (!entry) return;
    if (entry.kind === 'skin') return this.buySkin(entry.def, press.quote);
    if (target.kind === 'heart') return this.toggleWish(entry.def);
    if (target.kind === 'buy') return this.buy(entry.def, press.quote);
  }

  private switchTab(tab: ShopTab): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.scroll = 0;
    this.ctx.audio?.playSound('tap');
  }

  private toggleWish(f: FurnitureDef): void {
    const { game } = this.ctx;
    const wish = game.state.home.wishlist === f.id;
    game.setWishlist(wish ? null : f.id);
    this.ctx.audio?.playSound('tap');
    if (!wish) this.ctx.toast(`把${f.name}设为想买的家具了`);
  }

  private buy(f: ForSale, quote: number | null): void {
    const { game } = this.ctx;
    const price = priceNow(f.id, game.time);
    const r = game.buyFurniture(f.id, quote);
    if (r.ok) {
      this.ctx.toast(`买下了${furnitureName(f.id)}，摆进了${ROOM_NAMES[f.room]}`);
      this.onClose(f.id);
    } else if (r.reason === 'priceChanged') {
      this.ctx.toast(priceChangedText(quote, r.price));
    } else if (r.reason === 'notEnoughCoins') {
      this.ctx.toast(`还差 ${price - game.state.coins} 金币，去工作台接几单吧`);
    } else if (r.reason === 'themeLocked') {
      this.ctx.toast(`主题家具要亲密度 ${themeUnlockLevel()} 级才开放`);
    } else if (r.reason === 'xueqiuLevel') {
      const lock = furnitureLock(game.state, f.id);
      const level = lock?.kind === 'xueqiu' ? lock.level : f.xueqiuLevel;
      this.ctx.toast(game.state.cats.xueqiu
        ? `要雪球的亲密度到 ${level} 级才能买，多陪陪雪球吧`
        : `要等雪球住进来，亲密度到 ${level} 级才能买`);
    } else if (r.reason === 'roomLocked') {
      this.ctx.toast(`${ROOM_NAMES[f.room]}要亲密度 ${roomLevel(f.room)} 级才开放`);
    }
  }

  /** 墙地换色：有的就换上，没有的买下（买下就换上），都关掉商店马上看效果 */
  private buySkin(s: RoomSkinDef, quote: number | null): void {
    const { game } = this.ctx;
    const state = game.state;
    if (state.home.skinsOwned.includes(s.id)) {
      if (game.equipRoomSkin(s.id).ok) {
        this.ctx.audio?.playSound('tap');
        this.ctx.toast(`家里换成了${s.name}`);
        this.onClose(null);
      }
      return;
    }
    const price = priceNow(s.id, game.time);
    const r = game.buyRoomSkin(s.id, quote);
    if (r.ok) {
      this.ctx.toast(`买下了${s.name}，家里四个房间一起换好了`);
      this.onClose(null);
    } else if (r.reason === 'priceChanged') {
      this.ctx.toast(priceChangedText(quote, r.price));
    } else if (r.reason === 'notEnoughCoins') {
      this.ctx.toast(`还差 ${price - state.coins} 金币，去工作台接几单吧`);
    } else if (r.reason === 'themeLocked') {
      this.ctx.toast(`墙地换色要亲密度 ${themeUnlockLevel()} 级才开放`);
    }
  }

  /** 测试用：当前页签 */
  get currentTab(): ShopTab {
    return this.tab;
  }
}
