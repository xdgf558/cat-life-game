import {
  clampPlacement, furnitureDef, furnitureGroup, furnitureLayer, placementOf, ROOM_BOUNDS, storedByNewest, storedFurniture,
  type FurnitureId, type FurnitureGroup, type PlacedFurniture, type RoomId,
} from '../../core';
import { keepInView, roomViewRect } from '../roomView';
import type { SceneContext } from '../scene';
import { card, COLORS, drawContain, fillRound, inside, pillButton, rectAround, text, type Point, type Rect } from '../ui/draw';

/** 布置模式用到的家里布局（由 HomeScene 每次传进来） */
export interface DecorateFrame {
  room: RoomId;
  /** 房间背景图在屏幕上的区域，家具坐标按它换算 */
  frame: Rect;
  /** 底部工具栏的位置：布置时换成仓库 */
  dock: Rect;
  /** 顶部那一行 */
  hud: { y: number; left: number; right: number };
  /** 仓库上沿以上、能放浮动按钮的最低位置（「客厅 / 卧室」开着时在它上面） */
  floor: number;
  /** 上一帧画出来的家具区域，按画的先后顺序（后画的在上面） */
  rects: readonly { id: FurnitureId; rect: Rect }[];
}

const SLOT = 54;
const SLOT_GAP = 6;
/** 仓库上面一行的分类小标签 */
const CHIP_H = 22;

/** 仓库的分类：全部、日常、暖冬、樱春、节日限定（暖冬、樱春、节日有这类家具才显示） */
type DrawerGroup = 'all' | FurnitureGroup;
const GROUP_NAMES: Record<DrawerGroup, string> = { all: '全部', basic: '日常', winter: '暖冬', spring: '樱春', festival: '圣诞' };
const THEME_SET_NAMES: Record<'winter' | 'spring', string> = { winter: '暖冬茶室', spring: '樱春阳台' };

/** 仓库这一行里的一格：一件收着的家具，或者选中主题时排在最前面的「整套摆出 / 整套收起」 */
type DrawerEntry = { kind: 'furniture'; id: FurnitureId } | { kind: 'set'; theme: 'winter' | 'spring'; action: 'place' | 'store' };
const RESET_ARM_MS = 3000;
const DRAG_START = 5;

/**
 * 布置模式：按住家具直接拖，松手就摆好；点一下家具出「翻转 / 收起」；
 * 底部仓库列出收起来的家具，点一件摆到当前房间中间；「恢复默认」要点两次。
 * 坐标都交给 game.placeFurniture 夹到可摆范围里，存档照常自动保存。
 */
export class DecorateMode {
  selected: FurnitureId | null = null;
  /** 正在拖：拖动时只改预览位置，松手才保存 */
  private drag: { id: FurnitureId; start: Point; from: { x: number; bottom: number }; moved: boolean; preview: { x: number; bottom: number } } | null = null;
  private drawerScroll = 0;
  private drawerPress: { x0: number; scroll0: number; moved: boolean; index: number | null } | null = null;
  private pressed: string | null = null;
  private resetArmedUntil = -Infinity;
  /** 仓库现在看哪一类（切房间时保留） */
  private group: DrawerGroup = 'all';

  constructor(private readonly ctx: SceneContext, private readonly exit: () => void) {}

  /** Esc：和点「完成」一样退出布置（摆放是实时保存的） */
  escape(): void {
    this.ctx.audio?.playSound('tap');
    this.exit();
  }

  private get state() {
    return this.ctx.game.state;
  }

  /** 先夹进房间的可摆范围，再挪进这台设备看得到、点得到的地方（避开大屏顶部裁切和「完成」按钮） */
  private reachable(id: FurnitureId, F: DecorateFrame, x: number, bottom: number): { x: number; bottom: number } {
    const pos = clampPlacement(id, F.room, x, bottom);
    const img = this.ctx.images.get(`furn_${id}`);
    if (!img) return pos;
    return keepInView(F.frame, { id, ...pos }, img, roomViewRect(this.ctx.display));
  }

  /** 拖动中的家具用预览位置画 */
  layoutForDraw(): readonly PlacedFurniture[] {
    const d = this.drag;
    if (!d?.moved) return this.state.home.layout;
    return this.state.home.layout.map((p) => (p.id === d.id ? { ...p, ...d.preview } : p));
  }

  /** 拿在手里的家具：画大一点、带投影 */
  get lifted(): FurnitureId | undefined {
    return this.drag?.moved ? this.drag.id : undefined;
  }

  /** 切换房间时放下选中的家具；「恢复默认」的确认只对按下时的那个房间有效，一并取消 */
  roomChanged(): void {
    this.selected = null;
    this.drag = null;
    this.drawerScroll = 0;
    this.drawerPress = null;
    this.pressed = null;
    this.resetArmedUntil = -Infinity;
  }

  private layout(F: DecorateFrame) {
    const done = { x: F.hud.right - 76, y: F.hud.y, w: 76, h: 36 };
    const label = { x: F.hud.left, y: F.hud.y, w: 84, h: 36 };
    const reset = { x: F.dock.x + 10, y: F.dock.y + 12, w: 64, h: F.dock.h - 24 };
    // 仓库分两行：上面分类小标签，下面这一类的家具（左右拖动）
    const x0 = reset.x + reset.w + 8;
    const w0 = F.dock.x + F.dock.w - 10 - x0;
    const chipRow = { x: x0, y: F.dock.y + 6, w: w0, h: CHIP_H };
    const items = { x: x0, y: chipRow.y + CHIP_H + 4, w: w0, h: F.dock.y + F.dock.h - 6 - (chipRow.y + CHIP_H + 4) };
    const chips = this.chipRects(chipRow);
    const sel = this.selected ? F.rects.find((r) => r.id === this.selected)?.rect : undefined;
    let tools: { flip: Rect; store: Rect } | null = null;
    if (sel && !this.drag?.moved) {
      const w = 72;
      const h = 34;
      const cx = Math.max(F.hud.left + w + 3, Math.min(F.hud.right - w - 3, sel.x + sel.w / 2));
      // 放在家具下面；太靠下（会盖住仓库或「客厅 / 卧室」）就放到上面
      const below = sel.y + sel.h + 10;
      const y = below + h <= F.floor ? below : Math.max(F.hud.y + 84, sel.y - 10 - h);
      tools = { flip: { x: cx - w - 3, y, w, h }, store: { x: cx + 3, y, w, h } };
    }
    return { done, label, reset, items, chips, sel, tools };
  }

  /** 有哪些分类：全部、日常，以及拥有这套家具的主题（每类旁边写收着几件） */
  private groups(): DrawerGroup[] {
    const owned = this.state.home.furnitureOwned;
    return (['all', 'basic', 'winter', 'spring', 'festival'] as const).filter((g) =>
      g === 'all' || g === 'basic' || owned.some((id) => furnitureGroup(id) === g));
  }

  private chipLabel(g: DrawerGroup): string {
    return `${GROUP_NAMES[g]} ${storedByNewest(this.state, g === 'all' ? undefined : g).length}`;
  }

  /** 分类小标签一个挨一个排；放不下时一起变窄 */
  private chipRects(row: Rect): { group: DrawerGroup; r: Rect }[] {
    const groups = this.groups();
    const want = groups.map((g) => [...this.chipLabel(g)].length * 11 + 14);
    const gap = 4;
    const total = want.reduce((a, b) => a + b, 0) + gap * (groups.length - 1);
    const k = Math.min(1, row.w / total);
    let x = row.x;
    return groups.map((group, i) => {
      const r = { x, y: row.y, w: want[i]! * k, h: row.h };
      x += r.w + gap * k;
      return { group, r };
    });
  }

  /** 这一类在仓库里排哪些格子：主题页最前面是「整套摆出」（有收着的）或「整套收起」（都摆着） */
  private entries(): DrawerEntry[] {
    if (!this.groups().includes(this.group)) this.group = 'all';
    const g = this.group;
    const list: DrawerEntry[] = storedByNewest(this.state, g === 'all' ? undefined : g).map((id) => ({ kind: 'furniture', id }));
    if (g === 'winter' || g === 'spring') {
      const placed = this.state.home.layout.some((p) => furnitureGroup(p.id) === g);
      if (list.length) list.unshift({ kind: 'set', theme: g, action: 'place' });
      else if (placed) list.unshift({ kind: 'set', theme: g, action: 'store' });
    }
    return list;
  }

  private slot(items: Rect, i: number): Rect {
    return { x: items.x + i * (SLOT + SLOT_GAP) - this.drawerScroll, y: items.y, w: SLOT, h: items.h };
  }

  private maxScroll(items: Rect): number {
    const n = this.entries().length;
    return Math.max(0, n * (SLOT + SLOT_GAP) - SLOT_GAP - items.w);
  }

  /** 画在房间上面：拖动时的可摆范围、选中框、浮动按钮、顶部条和底部仓库 */
  draw(ctx: CanvasRenderingContext2D, F: DecorateFrame, now: number): void {
    const L = this.layout(F);
    const { images } = this.ctx;

    if (this.drag?.moved) {
      // 这件家具能摆的范围（中心和底边能到的地方）
      const b = ROOM_BOUNDS[F.room][furnitureLayer(this.drag.id)];
      const y0 = Math.max(roomViewRect(this.ctx.display).y, F.frame.y + F.frame.h * b.minY);
      const y1 = F.frame.y + F.frame.h * b.maxY;
      const r = { x: F.frame.x + F.frame.w * b.minX, y: y0, w: F.frame.w * (b.maxX - b.minX), h: Math.max(0, y1 - y0) };
      fillRound(ctx, r, 10, 'rgba(255, 250, 242, 0.16)');
      dashed(ctx, r, 'rgba(255, 250, 242, 0.85)');
    }
    if (L.sel) dashed(ctx, { x: L.sel.x - 4, y: L.sel.y - 4, w: L.sel.w + 8, h: L.sel.h + 8 }, COLORS.orange);
    if (L.tools) {
      pillButton(ctx, L.tools.flip, '⇄ 翻转', false);
      pillButton(ctx, L.tools.store, '收起', false);
    }

    // 顶部：布置中 + 完成
    card(ctx, L.label, L.label.h / 2, 'rgba(255, 250, 242, 0.96)');
    text(ctx, '布置中', L.label.x + L.label.w / 2, L.label.y + L.label.h / 2, { size: 14, bold: true, color: COLORS.orangeDark });
    pillButton(ctx, L.done, '完成');
    const tip = '按住家具拖动，点一下可以翻转或收起';
    const tipW = Math.min(F.hud.right - F.hud.left, [...tip].length * 12 + 24);
    const tipR = { x: (F.hud.left + F.hud.right - tipW) / 2, y: F.hud.y + 46, w: tipW, h: 26 };
    fillRound(ctx, tipR, 13, 'rgba(255, 250, 242, 0.9)');
    text(ctx, tip, tipR.x + tipR.w / 2, tipR.y + 13, { size: 12, color: COLORS.inkSoft });

    // 底部：仓库
    card(ctx, F.dock, 24, 'rgba(255, 250, 242, 0.97)');
    const armed = now < this.resetArmedUntil;
    fillRound(ctx, L.reset, 14, armed ? COLORS.orange : 'rgba(104, 74, 55, 0.08)');
    text(ctx, armed ? '再点一次' : '恢复', L.reset.x + L.reset.w / 2, L.reset.y + L.reset.h / 2 - 8, { size: 12, bold: true, color: armed ? '#fff' : COLORS.ink });
    text(ctx, armed ? '确认' : '默认', L.reset.x + L.reset.w / 2, L.reset.y + L.reset.h / 2 + 9, { size: 12, bold: true, color: armed ? '#fff' : COLORS.ink });
    // 分类小标签：选中的橙色
    for (const { group, r } of L.chips) {
      const on = group === this.group;
      fillRound(ctx, r, r.h / 2, on ? COLORS.orange : 'rgba(104, 74, 55, 0.08)');
      text(ctx, this.chipLabel(group), r.x + r.w / 2, r.y + r.h / 2, { size: 11, bold: true, color: on ? '#fff' : COLORS.ink });
    }
    const entries = this.entries();
    // 这一类变少了（恢复默认、整套收放、在别处摆出）：滚动位置收回到还看得见的地方，不留一片空白（PR #64 审查）
    this.drawerScroll = Math.min(this.drawerScroll, this.maxScroll(L.items));
    if (!entries.length) {
      const empty = storedFurniture(this.state).length ? '这一类都摆出来了' : '家具都摆出来了';
      text(ctx, empty, L.items.x + L.items.w / 2, L.items.y + L.items.h / 2, { size: 12, color: COLORS.inkSoft });
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.items.x, L.items.y, L.items.w, L.items.h);
    ctx.clip();
    entries.forEach((e, i) => {
      const s = this.slot(L.items, i);
      const pressed = this.drawerPress?.index === i && !this.drawerPress.moved;
      if (e.kind === 'set') {
        // 整套摆出 / 整套收起：橙色小卡片，两行字
        const r = { x: s.x + 2, y: s.y + 2, w: s.w - 4, h: s.h - 4 };
        fillRound(ctx, r, 10, pressed ? COLORS.orangeDark : COLORS.orange);
        text(ctx, '整套', r.x + r.w / 2, r.y + r.h / 2 - 8, { size: 12, bold: true, color: '#fff' });
        text(ctx, e.action === 'place' ? '摆出' : '收起', r.x + r.w / 2, r.y + r.h / 2 + 8, { size: 12, bold: true, color: '#fff' });
        return;
      }
      const icon = Math.min(34, s.h - 16);
      drawContain(ctx, images.get(`furn_${e.id}`), rectAround({ x: s.x + s.w / 2, y: s.y + icon / 2 + 1 }, pressed ? icon - 5 : icon));
      const name = furnitureDef(e.id).name;
      text(ctx, name, s.x + s.w / 2, s.y + s.h - 6, { size: [...name].length > 5 ? 8 : 9, bold: true });
    });
    ctx.restore();
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point, F: DecorateFrame, now: number): void {
    const L = this.layout(F);
    if (phase === 'start') {
      this.pressed = null;
      this.drag = null;
      this.drawerPress = null;
      if (inside(p, L.done, 4)) this.pressed = 'done';
      else if (L.tools && inside(p, L.tools.flip, 2)) this.pressed = 'flip';
      else if (L.tools && inside(p, L.tools.store, 2)) this.pressed = 'store';
      else if (inside(p, L.reset, 2)) this.pressed = 'reset';
      else if (L.chips.some((c) => inside(p, c.r, 2))) {
        this.pressed = `chip:${L.chips.find((c) => inside(p, c.r, 2))!.group}`;
      } else if (inside(p, F.dock)) {
        const n = this.entries().length;
        let index: number | null = null;
        for (let i = 0; i < n; i++) {
          const s = this.slot(L.items, i);
          if (inside(p, s) && p.x >= L.items.x && p.x <= L.items.x + L.items.w) index = i;
        }
        this.drawerPress = { x0: p.x, scroll0: this.drawerScroll, moved: false, index };
      } else {
        // 从上往下找点到的家具（后画的在上面）
        const hit = [...F.rects].reverse().find((r) => inside(p, r.rect));
        const placed = hit && placementOf(this.state, hit.id);
        if (hit && placed) {
          this.selected = hit.id;
          // 从画出来的位置开始拖（存档位置在这台设备上看不到时，画的是挪进屏幕的位置）
          const from = this.reachable(hit.id, F, placed.x, placed.bottom);
          this.drag = { id: hit.id, start: p, from, moved: false, preview: { ...from } };
        } else this.pressed = 'empty';
      }
      return;
    }
    if (phase === 'move') {
      const d = this.drag;
      if (d) {
        const dx = p.x - d.start.x;
        const dy = p.y - d.start.y;
        if (!d.moved && Math.hypot(dx, dy) > DRAG_START) d.moved = true;
        if (d.moved) d.preview = this.reachable(d.id, F, d.from.x + dx / F.frame.w, d.from.bottom + dy / F.frame.h);
      }
      const dp = this.drawerPress;
      if (dp && Math.abs(p.x - dp.x0) > 6) {
        dp.moved = true;
        this.drawerScroll = Math.max(0, Math.min(this.maxScroll(L.items), dp.scroll0 - (p.x - dp.x0)));
      }
      // 往上滑出仓库（滑到房间里）：这一下作废，松手不摆家具、不整套收放（PR #64 审查）
      if (dp && !inside(p, F.dock)) dp.moved = true;
      return;
    }
    const drag = this.drag;
    const dp = this.drawerPress;
    const pressed = this.pressed;
    this.drag = null;
    this.drawerPress = null;
    this.pressed = null;
    if (phase !== 'end') return;
    const { game } = this.ctx;
    if (drag) {
      if (drag.moved) {
        const placed = placementOf(this.state, drag.id);
        game.placeFurniture(drag.id, F.room, drag.preview.x, drag.preview.bottom, placed?.flip);
        this.ctx.audio?.playSound('place');
      }
      return;
    }
    if (dp) {
      // 按下和松开要在同一格上（滑出这一格、滑出仓库都不算）
      if (dp.moved || dp.index === null || !inside(p, this.slot(L.items, dp.index)) || !inside(p, L.items)) return;
      const entry = this.entries()[dp.index];
      if (!entry) return;
      if (entry.kind === 'set') {
        // 整套摆出：收着的都回各自房间的默认位置；整套收起：摆着的都收回仓库
        const name = THEME_SET_NAMES[entry.theme];
        if (entry.action === 'place') {
          const n = game.placeThemeSet(entry.theme);
          this.ctx.toast(n ? `${name} ${n} 件摆回了默认位置` : '这套家具的房间还没开放，暂时摆不出来');
          if (n) this.ctx.audio?.playSound('place');
        } else {
          const n = game.storeThemeSet(entry.theme);
          this.ctx.toast(`${name} ${n} 件收进了仓库`);
          this.ctx.audio?.playSound('tap');
        }
        this.selected = null;
        this.drawerScroll = 0;
        return;
      }
      const id = entry.id;
      // 摆到这个房间可摆范围的中间，并选中它，方便接着拖
      const b = ROOM_BOUNDS[F.room][furnitureLayer(id)];
      if (game.placeFurniture(id, F.room, (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2).ok) {
        this.selected = id;
        this.drawerScroll = Math.min(this.drawerScroll, this.maxScroll(L.items));
        this.ctx.audio?.playSound('place');
      }
      return;
    }
    // 按钮要按下和松开在同一个地方
    const still = (r: Rect | undefined, pad = 2) => !!r && inside(p, r, pad);
    switch (pressed) {
      case 'done':
        if (!still(L.done, 4)) return;
        this.ctx.audio?.playSound('tap');
        return this.exit();
      case 'flip':
        if (!this.selected || !still(L.tools?.flip)) return;
        game.toggleFurnitureFlip(this.selected);
        this.ctx.audio?.playSound('tap');
        return;
      case 'store':
        if (!this.selected || !still(L.tools?.store)) return;
        game.storeFurniture(this.selected);
        this.selected = null;
        this.ctx.audio?.playSound('tap');
        return;
      case 'reset':
        if (!still(L.reset)) return;
        this.ctx.audio?.playSound('tap');
        if (now < this.resetArmedUntil) {
          game.resetRoomLayout(F.room);
          this.selected = null;
          this.resetArmedUntil = -Infinity;
          this.ctx.toast('这个房间恢复成默认摆法了');
        } else this.resetArmedUntil = now + RESET_ARM_MS;
        return;
      case 'empty':
        this.selected = null;
        return;
    }
    // 分类小标签：按下和松开在同一个上
    if (pressed?.startsWith('chip:')) {
      const group = pressed.slice(5) as DrawerGroup;
      const chip = L.chips.find((c) => c.group === group);
      if (!chip || !still(chip.r)) return;
      this.group = group;
      this.drawerScroll = 0;
      this.ctx.audio?.playSound('tap');
    }
  }
}

/** 虚线框：微信画布支持 setLineDash，测试的假画布没有也没关系 */
function dashed(ctx: CanvasRenderingContext2D, r: Rect, color: string): void {
  ctx.save();
  ctx.setLineDash?.([6, 4]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

