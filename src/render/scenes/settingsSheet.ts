import { RELEASE_NOTES } from '../changelog';
import { AGE_RATING, APP_VERSION, HEALTH_ADVICE, PRIVACY_LINES } from '../compliance';
import type { SceneContext } from '../scene';

/** 隐私说明的行距、段距，从宽松到紧凑 */
const PRIVACY_SPACING = [{ lh: 14 * 1.55, gap: 8 }, { lh: 14 * 1.55, gap: 4 }, { lh: 20, gap: 4 }, { lh: 18.5, gap: 2 }] as const;

const FRIENDS_INTRO = '喜欢小橘的话，可以把养猫日记本推荐给好友。';
import { COLORS, fillRound, inside, paperPanel, paragraph, pillButton, text, wrapText, type Point, type Rect } from '../ui/draw';

type Page = 'menu' | 'audio' | 'friends' | 'changelog' | 'age' | 'privacy' | 'health' | 'reset';
type Detail = Exclude<Page, 'menu'>;

interface MenuRow {
  page: Detail;
  label: string;
  /** 行右边的小字（当前状态、版本号等） */
  value?: string;
  /** 「重新开始」这类要小心的，字是橙色 */
  danger?: boolean;
}
interface MenuGroup {
  title: string;
  rows: MenuRow[];
}

const TITLES: Record<Page, string> = {
  menu: '设置',
  audio: '音乐与音效',
  friends: '推荐给朋友',
  changelog: '版本说明',
  age: '适龄提示',
  privacy: '隐私说明',
  health: '健康游戏忠告',
  reset: '重新开始',
};

/** 一级页面：分组小标题高度、每行高度和间距 */
const GROUP_H = 28;
const ROW_H = 46;
const ROW_GAP = 6;
/** 拖动超过多少算拖动，不算点 */
const DRAG = 6;

type Hit =
  | { kind: 'row'; page: Detail }
  | { kind: 'close' | 'outside' | 'back' | 'confirm' | 'recommend' | 'music' | 'sound' | 'haptics' | 'panel' };

/**
 * 设置分两级：
 * - 一级页面是分组列表（声音 / 分享 / 关于 / 存档），每行点进去是二级页面；内容多了可以上下拖动，
 *   以后加新的设置项只要往分组里加一行
 * - 二级页面：音乐与音效、推荐给朋友、版本说明（最近 2 次更新）、适龄提示、隐私说明、健康游戏忠告、重新开始
 * 「重新开始」要在确认页再点一次才会清空进度。底部显示版本号。
 */
export class SettingsSheet {
  private page: Page = 'menu';
  private press: { hit: Hit | null; start: Point; scroll0: number; moved: boolean } | null = null;
  /** 一级列表、版本说明拖到哪了（从二级页面返回时一级列表保留原位置） */
  private menuScroll = 0;
  private pageScroll = 0;

  constructor(
    private readonly ctx: SceneContext,
    private readonly close: () => void,
  ) {}

  private groups(): MenuGroup[] {
    const audio = this.ctx.audio;
    const onOff = (on: boolean) => (on ? '开' : '关');
    return [
      { title: '声音', rows: [{ page: 'audio', label: '音乐与音效', value: `音乐${onOff(audio?.musicEnabled ?? true)} · 音效${onOff(audio?.soundEnabled ?? true)}` }] },
      ...(this.ctx.canShare ? [{ title: '分享', rows: [{ page: 'friends' as const, label: '推荐给朋友' }] }] : []),
      {
        title: '关于',
        rows: [
          { page: 'changelog', label: '版本说明', value: APP_VERSION },
          { page: 'age', label: '适龄提示', value: `${AGE_RATING.age}+` },
          { page: 'privacy', label: '隐私说明' },
          { page: 'health', label: '健康游戏忠告' },
        ],
      },
      { title: '存档', rows: [{ page: 'reset', label: '重新开始', danger: true }] },
    ];
  }

  /** 一级列表里每个分组标题和每一行（相对列表顶部的位置） */
  private menuItems() {
    const groups: { title: string; y: number }[] = [];
    const rows: { row: MenuRow; y: number }[] = [];
    let y = 0;
    for (const g of this.groups()) {
      groups.push({ title: g.title, y });
      y += GROUP_H;
      for (const row of g.rows) {
        rows.push({ row, y });
        y += ROW_H + ROW_GAP;
      }
      y += 4;
    }
    return { groups, rows, height: y };
  }

  private layout() {
    const { width: W, height: H } = this.ctx.display;
    const w = Math.min(W - 32, 360);
    const tall = this.page === 'menu' || this.page === 'age' || this.page === 'changelog';
    const h = Math.min(H - 120, tall ? 540 : 400);
    const box = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    // 一级列表、版本说明的可视区域：标题栏下面，底部留出版本号
    const list = { x: box.x + 12, y: box.y + 50, w: w - 24, h: h - 50 - (this.page === 'menu' ? 40 : 16) };
    const step = 56;
    const row = (i: number): Rect => ({ x: box.x + 16, y: box.y + 60 + i * step, w: w - 32, h: step - 8 });
    return {
      box,
      list,
      row,
      close: { x: box.x + w - 44, y: box.y + 10, w: 34, h: 34 },
      back: { x: box.x + 10, y: box.y + 10, w: 60, h: 34 },
      cancel: { x: box.x + 16, y: box.y + h - 62, w: (w - 44) / 2, h: 46 },
      confirm: { x: box.x + 28 + (w - 44) / 2, y: box.y + h - 62, w: (w - 44) / 2, h: 46 },
    };
  }

  /**
   * 「推荐给朋友」页：上面是说明，底部一个「推荐给好友」按钮。
   * 很矮的窗口放不下说明时省掉说明（按钮上的字本身就说清楚了），不让按钮盖住字
   */
  private friendsLayout(L: ReturnType<SettingsSheet['layout']>) {
    const ctx = this.ctx.display.ctx;
    const maxW = L.box.w - 40;
    const textTop = L.box.y + 68;
    const introBottom = textTop + wrapText(ctx, FRIENDS_INTRO, maxW, { size: 15 }).length * 15 * 1.55;
    const options = [{ h: 46, intro: true }, { h: 42, intro: true }, { h: 40, intro: false }];
    const pick = options.find((o) => !o.intro || L.box.y + L.box.h - 16 - o.h >= introBottom + 8) ?? options[options.length - 1]!;
    const recommend: Rect = { x: L.box.x + 16, y: L.box.y + L.box.h - 16 - pick.h, w: L.box.w - 32, h: pick.h };
    return { textTop, intro: pick.intro, recommend };
  }

  /** 隐私说明折好的行（按正文宽度缓存，不每帧重新量字） */
  private privacyWrap: { maxW: number; lines: string[][] } | null = null;

  /**
   * 隐私说明的排版：按折行后的实际高度选行距，放得下就用原来的，放不下逐档收紧；
   * 最紧一档还放不下（327 × 327 这类矮屏）就在正文区里上下拖动、滚轮滚动，读得到最后一句（PR #59 复审）
   */
  private privacyLayout(L: ReturnType<SettingsSheet['layout']>) {
    const maxW = L.box.w - 40;
    if (this.privacyWrap?.maxW !== maxW) {
      const ctx = this.ctx.display.ctx;
      this.privacyWrap = { maxW, lines: PRIVACY_LINES.map((line) => wrapText(ctx, line, maxW, { size: 14 })) };
    }
    const lines = this.privacyWrap.lines;
    const height = (sp: { lh: number; gap: number }) => lines.reduce((h, l) => h + l.length * sp.lh + sp.gap, 0) - sp.gap;
    // 正文区：标题栏下面到面板底边（和原来一样从 box.y + 58 开始写）
    const view = { x: L.box.x + 12, y: L.box.y + 50, w: L.box.w - 24, h: L.box.h - 50 - 12 };
    const room = view.h - 8;
    const fit = PRIVACY_SPACING.find((sp) => height(sp) <= room) ?? PRIVACY_SPACING[PRIVACY_SPACING.length - 1]!;
    const total = height(fit);
    return { view, fit, lines, total, maxScroll: Math.max(0, total - room) };
  }

  private drawPrivacy(ctx: CanvasRenderingContext2D, L: ReturnType<SettingsSheet['layout']>): void {
    const P = this.privacyLayout(L);
    this.pageScroll = Math.min(this.pageScroll, P.maxScroll);
    ctx.save();
    ctx.beginPath();
    ctx.rect(P.view.x, P.view.y, P.view.w, P.view.h);
    ctx.clip();
    // paragraph 的第一行写在 y + lineHeight / 2：和原来一样
    let y = P.view.y + 8 - this.pageScroll;
    for (const para of P.lines) {
      for (const line of para) {
        const cy = y + P.fit.lh / 2;
        if (cy > P.view.y - P.fit.lh && cy < P.view.y + P.view.h + P.fit.lh) text(ctx, line, L.box.x + 20, cy, { size: 14, align: 'left' });
        y += P.fit.lh;
      }
      y += P.fit.gap;
    }
    ctx.restore();
    // 放不下时右边一条细滚动条，提示还能往下拖
    if (P.maxScroll > 0) {
      const barH = Math.max(24, P.view.h * P.view.h / (P.total + 8));
      const barY = P.view.y + (P.view.h - barH) * (this.pageScroll / P.maxScroll);
      fillRound(ctx, { x: L.box.x + L.box.w - 9, y: barY, w: 3, h: barH }, 1.5, 'rgba(104, 74, 55, 0.35)');
    }
  }

  /** 这一页能往下拖多少（版本说明、隐私说明） */
  private pageMaxScroll(L: ReturnType<SettingsSheet['layout']>): number {
    if (this.page === 'changelog') return Math.max(0, this.changelogLines(L).height - L.list.h);
    if (this.page === 'privacy') return this.privacyLayout(L).maxScroll;
    return 0;
  }

  private menuMaxScroll(L: ReturnType<SettingsSheet['layout']>): number {
    return Math.max(0, this.menuItems().height - L.list.h);
  }

  /** 版本说明的内容（每条更新：标题行、每条说明折好的行） */
  private changelogLines(L: ReturnType<SettingsSheet['layout']>) {
    const ctx = this.ctx.display.ctx;
    const maxW = L.list.w - 28;
    const out: { text: string; y: number; kind: 'title' | 'item' | 'cont' }[] = [];
    let y = 8;
    RELEASE_NOTES.forEach((note, i) => {
      if (i > 0) y += 14;
      out.push({ text: `${note.date} 更新${note.version ? ` · 版本 ${note.version}` : ''}`, y, kind: 'title' });
      y += 28;
      for (const item of note.items) {
        wrapText(ctx, item, maxW, { size: 13 }).forEach((line, j) => {
          out.push({ text: line, y, kind: j === 0 ? 'item' : 'cont' });
          y += 20;
        });
        y += 4;
      }
    });
    return { lines: out, height: y + 8 };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const { display } = this.ctx;
    const L = this.layout();
    ctx.fillStyle = 'rgba(40, 25, 15, 0.5)';
    ctx.fillRect(0, 0, display.width, display.height);
    paperPanel(ctx, this.ctx.images.get('ui_panel'), L.box, display.pixelRatio);
    text(ctx, TITLES[this.page], L.box.x + L.box.w / 2, L.box.y + 27, { size: 17, bold: true });
    text(ctx, '×', L.close.x + L.close.w / 2, L.close.y + L.close.h / 2, { size: 24, color: COLORS.inkSoft });
    if (this.page !== 'menu') {
      text(ctx, '‹ 返回', L.back.x + 8, L.back.y + L.back.h / 2, { size: 14, color: COLORS.inkSoft, align: 'left' });
    }

    const x = L.box.x + 20;
    const maxW = L.box.w - 40;
    let y = L.box.y + 58;
    switch (this.page) {
      case 'menu':
        return this.drawMenu(ctx, L);
      case 'changelog':
        return this.drawChangelog(ctx, L);
      case 'audio': {
        const audio = this.ctx.audio;
        const controls = [
          { label: '背景音乐', enabled: audio?.musicEnabled ?? true },
          { label: '游戏音效', enabled: audio?.soundEnabled ?? true },
          { label: '震动', enabled: audio?.hapticsEnabled ?? true },
        ];
        controls.forEach((control, i) => {
          const r = L.row(i);
          fillRound(ctx, r, 12, 'rgba(104, 74, 55, 0.06)');
          text(ctx, control.label, r.x + 16, r.y + r.h / 2, { size: 15, align: 'left', bold: true });
          const toggle = { x: r.x + r.w - 76, y: r.y + (r.h - 30) / 2, w: 64, h: 30 };
          fillRound(ctx, toggle, 15, control.enabled ? COLORS.orange : '#dbd1c6');
          text(ctx, control.enabled ? '开启' : '关闭', toggle.x + 32, toggle.y + 15, { size: 13, color: control.enabled ? '#fff' : COLORS.inkSoft });
        });
        paragraph(ctx, '设置会自动保存。iPhone 处于静音模式时，游戏会保持安静。', x, L.row(2).y + L.row(2).h + 24, maxW, { size: 13, color: COLORS.inkSoft });
        return;
      }
      case 'age': {
        const badge = { x, y, w: 52, h: 30 };
        fillRound(ctx, badge, 6, AGE_RATING.color);
        text(ctx, `${AGE_RATING.age}+`, badge.x + badge.w / 2, badge.y + badge.h / 2, { size: 16, bold: true, color: '#fff' });
        y += 44;
        for (const line of AGE_RATING.lines) y = paragraph(ctx, line, x, y, maxW, { size: 13 }) + 6;
        return;
      }
      case 'privacy':
        return this.drawPrivacy(ctx, L);
      case 'health':
        y += 20;
        for (const line of HEALTH_ADVICE) {
          text(ctx, line, L.box.x + L.box.w / 2, y, { size: 15 });
          y += 34;
        }
        return;
      case 'friends': {
        const F = this.friendsLayout(L);
        if (F.intro) paragraph(ctx, FRIENDS_INTRO, x, F.textTop, maxW, { size: 15 });
        pillButton(ctx, F.recommend, '推荐给好友');
        return;
      }
      case 'reset':
        y = paragraph(ctx, '清空全部进度（金币、物品、家具、日记照片），从新手教程重新开始。', x, y + 10, maxW, { size: 15 });
        paragraph(ctx, '这一步不能撤销。', x, y + 8, maxW, { size: 15, bold: true, color: COLORS.orangeDark });
        pillButton(ctx, L.cancel, '取消', false);
        pillButton(ctx, L.confirm, '确认重新开始');
        return;
    }
  }

  /** 一级页面：分组小标题 + 每行（名字、右边的状态、›），底部版本号 */
  private drawMenu(ctx: CanvasRenderingContext2D, L: ReturnType<SettingsSheet['layout']>): void {
    this.menuScroll = Math.min(this.menuScroll, this.menuMaxScroll(L));
    const items = this.menuItems();
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.list.x, L.list.y, L.list.w, L.list.h);
    ctx.clip();
    for (const g of items.groups) {
      const gy = L.list.y + g.y - this.menuScroll + GROUP_H / 2 + 2;
      text(ctx, g.title, L.list.x + 8, gy, { size: 12, bold: true, color: COLORS.inkSoft, align: 'left' });
    }
    const pressed = this.press && !this.press.moved && this.press.hit?.kind === 'row' ? this.press.hit.page : null;
    for (const { row, y } of items.rows) {
      const r = this.rowRect(L, y);
      if (r.y + r.h < L.list.y || r.y > L.list.y + L.list.h) continue;
      fillRound(ctx, r, 12, pressed === row.page ? '#fbe6cf' : 'rgba(104, 74, 55, 0.06)');
      text(ctx, row.label, r.x + 14, r.y + r.h / 2, { size: 15, bold: true, align: 'left', color: row.danger ? COLORS.orangeDark : COLORS.ink });
      text(ctx, '›', r.x + r.w - 14, r.y + r.h / 2, { size: 18, color: COLORS.inkSoft, align: 'right' });
      if (row.value) text(ctx, row.value, r.x + r.w - 32, r.y + r.h / 2, { size: 12, color: COLORS.inkSoft, align: 'right' });
    }
    ctx.restore();
    text(ctx, `养猫日记本 · 版本 ${APP_VERSION}`, L.box.x + L.box.w / 2, L.box.y + L.box.h - 22, { size: 12, color: COLORS.inkSoft });
  }

  /** 一级列表里的一行在屏幕上的位置（y 相对列表顶部，已减去拖动） */
  private rowRect(L: ReturnType<SettingsSheet['layout']>, y: number): Rect {
    return { x: L.list.x + 2, y: L.list.y + y - this.menuScroll, w: L.list.w - 4, h: ROW_H };
  }

  /** 版本说明：最近 2 次更新，新的在前；长了可以上下拖动 */
  private drawChangelog(ctx: CanvasRenderingContext2D, L: ReturnType<SettingsSheet['layout']>): void {
    const { lines, height } = this.changelogLines(L);
    this.pageScroll = Math.min(this.pageScroll, Math.max(0, height - L.list.h));
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.list.x, L.list.y, L.list.w, L.list.h);
    ctx.clip();
    for (const line of lines) {
      const ly = L.list.y + line.y - this.pageScroll;
      if (ly < L.list.y - 30 || ly > L.list.y + L.list.h + 30) continue;
      if (line.kind === 'title') {
        fillRound(ctx, { x: L.list.x + 4, y: ly, w: L.list.w - 8, h: 24 }, 12, 'rgba(232, 137, 74, 0.14)');
        text(ctx, line.text, L.list.x + 16, ly + 12, { size: 13, bold: true, color: COLORS.orangeDark, align: 'left' });
      } else {
        if (line.kind === 'item') text(ctx, '·', L.list.x + 12, ly + 10, { size: 16, bold: true, color: COLORS.orange, align: 'left' });
        text(ctx, line.text, L.list.x + 24, ly + 10, { size: 13, align: 'left' });
      }
    }
    ctx.restore();
  }

  private hit(p: Point): Hit | null {
    const L = this.layout();
    if (!inside(p, L.box)) return { kind: 'outside' };
    if (inside(p, L.close, 6)) return { kind: 'close' };
    if (this.page !== 'menu' && inside(p, L.back, 6)) return { kind: 'back' };
    if (this.page === 'menu') {
      if (!inside(p, L.list)) return { kind: 'panel' };
      for (const { row, y } of this.menuItems().rows) if (inside(p, this.rowRect(L, y))) return { kind: 'row', page: row.page };
      return { kind: 'panel' };
    }
    if (this.page === 'friends') {
      const F = this.friendsLayout(L);
      if (inside(p, F.recommend, 4)) return { kind: 'recommend' };
    }
    if (this.page === 'reset') {
      if (inside(p, L.cancel, 4)) return { kind: 'back' };
      if (inside(p, L.confirm, 4)) return { kind: 'confirm' };
    }
    if (this.page === 'audio') {
      if (inside(p, L.row(0))) return { kind: 'music' };
      if (inside(p, L.row(1))) return { kind: 'sound' };
      if (inside(p, L.row(2))) return { kind: 'haptics' };
    }
    return { kind: 'panel' };
  }

  /** Esc：二级页面回到一级，一级页面关掉 */
  escape(): void {
    this.ctx.audio?.playSound('tap');
    if (this.page !== 'menu') this.page = 'menu';
    else this.close();
  }

  /** 鼠标滚轮：一级列表、版本说明、隐私说明上下滚 */
  wheel(dy: number): void {
    const L = this.layout();
    if (this.page === 'menu') this.menuScroll = Math.max(0, Math.min(this.menuMaxScroll(L), this.menuScroll + dy));
    else this.pageScroll = Math.max(0, Math.min(this.pageMaxScroll(L), this.pageScroll + dy));
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point): void {
    if (phase === 'start') {
      this.press = { hit: this.hit(p), start: p, scroll0: this.page === 'menu' ? this.menuScroll : this.pageScroll, moved: false };
      return;
    }
    const press = this.press;
    if (!press) return;
    if (phase === 'move') {
      const dy = p.y - press.start.y;
      if (Math.hypot(p.x - press.start.x, dy) > DRAG) press.moved = true;
      if (!press.moved) return;
      // 一级列表、版本说明、隐私说明：按住上下拖动
      const L = this.layout();
      if (this.page === 'menu') this.menuScroll = Math.max(0, Math.min(this.menuMaxScroll(L), press.scroll0 - dy));
      else this.pageScroll = Math.max(0, Math.min(this.pageMaxScroll(L), press.scroll0 - dy));
      return;
    }
    this.press = null;
    if (phase !== 'end' || press.moved || !press.hit) return;
    // 抬手时再看一次总位移：最后一次移动可能只报了几像素，抬手时其实已经划过去了（快速划过「确认重新开始」不能算点）
    if (Math.hypot(p.x - press.start.x, p.y - press.start.y) > DRAG) return;
    // 按下和松开要落在同一个地方
    const hit = this.hit(p);
    if (!hit || JSON.stringify(hit) !== JSON.stringify(press.hit)) return;
    if (hit.kind === 'panel') return;
    if (hit.kind === 'music' || hit.kind === 'sound' || hit.kind === 'haptics') {
      const audio = this.ctx.audio;
      if (!audio) return;
      const saved = hit.kind === 'music' ? audio.setMusicEnabled(!audio.musicEnabled)
        : hit.kind === 'sound' ? audio.setSoundEnabled(!audio.soundEnabled)
          : audio.setHapticsEnabled(!audio.hapticsEnabled);
      if (!saved) this.ctx.toast('声音设置未保存成功，本次仍会生效');
      audio.playSound('tap');
      // 打开震动时轻轻震一下，让玩家知道是什么感觉
      if (hit.kind === 'haptics') audio.vibrate();
      return;
    }
    this.ctx.audio?.playSound('tap');
    if (hit.kind === 'outside' || hit.kind === 'close') return this.close();
    if (hit.kind === 'back') {
      this.page = 'menu';
      return;
    }
    if (hit.kind === 'confirm') {
      this.close();
      this.ctx.resetGame();
      return;
    }
    if (hit.kind === 'recommend') return this.ctx.recommendToFriends();
    if (hit.kind === 'row') {
      this.page = hit.page;
      this.pageScroll = 0;
    }
  }
}
