import {
  ALBUM, ALBUM_TIERS, albumOpen, albumProgress, daysTogether, EXTRA_PHOTOS, isRarePhoto, outingUnlocked, PHOTOS, photoProgress,
  SECOND_CAT, allTreasureCount, treasureCount, treasureTimes, TREASURES, SEASON_TREASURES, SEASON_MONTHS, SEASON_NAMES, seasonTreasureCount, treasureDef, type TreasureDef, type AlbumPhotoDef, type AlbumTier, type PhotoDef, type TreasureId,
  type TreasureRarity, festivalDef, festivalProgress, FESTIVAL_PHOTOS, FESTIVAL_TREASURES, FESTIVALS, type FestivalId, type MilestoneId,
} from '../../core';
import { drawTreasureIcon } from '../overlays/arrival';
import { formatPhotoDate } from '../postcards';
import { BOARD_MIN, BOARD_POSTER, drawTreasureBoard } from '../treasureBoard';
import { MILESTONE_CARDS } from '../shareCards';
import { systemTop } from '../layout';
import type { Scene, SceneContext } from '../scene';
import { card, COLORS, drawCover, fillRound, inside, pillButton, text, wrapText, type Point, type Rect } from '../ui/draw';

const COLS = 3;
const GAP = 12;
const PAD = 16;
const BADGE_GAP = 8;
/** 珍藏相册每个级别前面的小标题高度 */
const SECTION_H = 30;

/** 珍藏相册三个级别的颜色：温馨暖棕、珍贵银蓝、梦幻金色 */
export const TIER_COLORS: Record<AlbumTier, string> = { cozy: COLORS.orangeDark, season: '#6f86a0', dream: '#c9962f' };

type Tab = 'diary' | 'duo' | 'album' | 'treasures' | 'festival';

/** 「节日」页里的一格：节日照片或节日藏品（y 是滚动内容里的位置） */
type FestivalItem =
  | { kind: 'section'; title: string; y: number }
  | { kind: 'photo'; id: string; title: string; festival: FestivalId; x: number; y: number }
  | { kind: 'treasure'; def: TreasureDef; x: number; y: number };

const RARITY_NAMES: Record<TreasureRarity, string> = { common: '常见', rare: '稀有', legend: '传说' };
/** 藏宝盒里的一格或「四季拾遗」小标题（y 是滚动内容里的位置） */
type TreasureItem =
  | { kind: 'section'; y: number }
  | { kind: 'treasure'; def: TreasureDef; x: number; y: number };

type AlbumItem =
  | { kind: 'section'; tier: AlbumTier; y: number }
  | { kind: 'photo'; def: AlbumPhotoDef; x: number; y: number };

/** 日记顶部的金色徽章：纪念卡，或者拿到过的节日卡 */
type DiaryBadge = { kind: 'milestone'; id: MilestoneId; label: string } | { kind: 'festival'; id: FestivalId; label: string };

export class DiaryScene implements Scene {
  private scroll = 0;
  private press: { start: Point; scroll0: number; moved: boolean } | null = null;
  private tab: Tab = 'diary';
  /** 藏宝盒里点开看的那一件 */
  private detail: TreasureId | null = null;
  /** 晒藏宝盒的预览开着 */
  private boardOpen = false;

  constructor(private readonly ctx: SceneContext) {}

  enter(): void {
    this.scroll = 0;
    this.detail = null;
    this.boardOpen = false;
  }

  reset(): void {
    this.scroll = 0;
    this.press = null;
    this.tab = 'diary';
    this.detail = null;
    this.boardOpen = false;
  }

  /**
   * 有哪些标签：雪球住进来了（或已经有它的照片）才有「雪球与小橘」；珍藏相册开放了（原来那本集齐）才有「珍藏」；
   * 门口开放了（6 级）或已经有藏品才有「藏宝盒」。只有日记一个时不显示标签
   */
  private tabs(): Tab[] {
    const s = this.ctx.game.state;
    const duo = !!s.cats[SECOND_CAT] || EXTRA_PHOTOS.some((p) => s.diary.photos.includes(p.id));
    return [
      'diary',
      ...(duo ? ['duo' as const] : []),
      ...(albumOpen(s) ? ['album' as const] : []),
      ...(outingUnlocked(s) || allTreasureCount(s) > 0 ? ['treasures' as const] : []),
      ...(this.festivalTab() ? ['festival' as const] : []),
    ];
  }

  /** 「节日」页：节日正在进行（教程结束后），或者已经领到过节日照片、藏品 */
  private festivalTab(): boolean {
    const s = this.ctx.game.state;
    return !!festivalProgress(s, this.ctx.game.time)
      || FESTIVAL_PHOTOS.some((p) => s.diary.photos.includes(p.id))
      || FESTIVAL_TREASURES.some((t) => !!s.home.treasures[t.id]);
  }

  /** 「节日」页：每个节日一个小标题，下面照片，再下面藏品 */
  private festivalItems(slotW: number, slotH: number, treasureH: number): { items: FestivalItem[]; height: number } {
    const items: FestivalItem[] = [];
    let y = 0;
    for (const f of FESTIVALS) {
      items.push({ kind: 'section', title: `${f.badge} · ${f.name}`, y });
      y += SECTION_H;
      const photos = FESTIVAL_PHOTOS.filter((p) => p.festival === f.id);
      photos.forEach((p, i) => items.push({ kind: 'photo', id: p.id, title: p.title, festival: f.id, x: PAD + (i % COLS) * (slotW + GAP), y: y + Math.floor(i / COLS) * (slotH + GAP) }));
      y += Math.ceil(photos.length / COLS) * (slotH + GAP);
      const treasures = FESTIVAL_TREASURES.filter((t) => t.festival === f.id);
      treasures.forEach((def, i) => items.push({ kind: 'treasure', def, x: PAD + (i % COLS) * (slotW + GAP), y: y + Math.floor(i / COLS) * (treasureH + GAP) }));
      y += Math.ceil(treasures.length / COLS) * (treasureH + GAP) + 6;
    }
    return { items, height: y };
  }

  /** 照片格子这一页放哪些：「雪球与小橘」18 张，或原来那本 36 张 */
  private gridPhotos(): readonly PhotoDef[] {
    return this.current === 'duo' ? EXTRA_PHOTOS : PHOTOS;
  }

  private get current(): Tab {
    return this.tabs().includes(this.tab) ? this.tab : 'diary';
  }

  private get showAlbum(): boolean {
    return this.current === 'album';
  }

  private get showTreasures(): boolean {
    return this.current === 'treasures';
  }

  private tabName(tab: Tab, n: number): string {
    if (tab === 'diary') return n > 2 ? '日记' : '小橘的日记';
    if (tab === 'duo') return n > 2 ? '雪球' : '雪球与小橘';
    if (tab === 'album') return n > 2 ? '珍藏' : '珍藏相册';
    if (tab === 'festival') return '节日';
    return '藏宝盒';
  }

  private layout() {
    const d = this.ctx.display;
    const header = systemTop(d) + 6;
    const n = this.tabs().length;
    const tw = n > 3 ? Math.min(300, d.width - 24) : n > 2 ? 240 : 220;
    const tabs = n > 1 ? { x: d.width / 2 - tw / 2, y: header, w: tw, h: 32 } : null;
    // 纪念卡徽章，后面跟着拿到过的节日卡（「圣诞」，活动结束后也能点开重看）
    const ids: DiaryBadge[] = this.current === 'diary'
      ? [
        ...this.ctx.milestones.map((id): DiaryBadge => ({ kind: 'milestone', id, label: MILESTONE_CARDS[id].badge })),
        ...this.ctx.game.state.festivalCards.map((id): DiaryBadge => ({ kind: 'festival', id, label: festivalDef(id).badge })),
      ]
      : [];
    // 「100天」这类三四个字的徽章放宽成胶囊，其余保持 32 的圆形
    const widths = ids.map((b) => Math.max(32, [...b.label].length * 11 + 8));
    // 徽章多了一排放不下（窄屏上集齐 8 个）时折到第二排，每排居中
    const rows: number[][] = [];
    let used = Infinity;
    widths.forEach((w, i) => {
      if (used + BADGE_GAP + w > d.width - 32) {
        rows.push([i]);
        used = w;
      } else {
        rows[rows.length - 1]!.push(i);
        used += BADGE_GAP + w;
      }
    });
    const badges = rows.flatMap((row, r) => {
      const total = row.reduce((a, i) => a + widths[i]!, 0) + BADGE_GAP * (row.length - 1);
      let x = (d.width - total) / 2;
      return row.map((i) => {
        const rect = { x, y: header + 52 + r * 38, w: widths[i]!, h: 32 };
        x += rect.w + BADGE_GAP;
        return { badge: ids[i]!, r: rect };
      });
    });
    const top = header + 58 + rows.length * 38;
    // 藏宝盒里叼回 6 件以上、能分享时，「返回」左边多一个「晒晒藏宝盒」
    const by = d.height - d.safeArea.bottom - 58;
    // 晒藏宝盒按常驻 + 四季拾遗一共几件算门槛（PR #58 审查）
    const board = this.showTreasures && this.ctx.canShare && allTreasureCount(this.ctx.game.state) >= BOARD_MIN
      ? { x: d.width / 2 - 146, y: by, w: 140, h: 44 } : null;
    const back = board ? { x: d.width / 2 + 6, y: by, w: 140, h: 44 } : { x: d.width / 2 - 70, y: by, w: 140, h: 44 };
    const view = { x: 0, y: top, w: d.width, h: back.y - 12 - top };
    const slotW = (d.width - PAD * 2 - GAP * (COLS - 1)) / COLS;
    const photoH = slotW * 0.75;
    const slotH = photoH + 34;
    const album = this.albumItems(slotW, slotH);
    const treasureH = slotW + 30;
    const treasures = this.treasureItems(slotW, treasureH);
    const festival = this.festivalItems(slotW, slotH, treasureH);
    const contentH = this.showAlbum ? album.height
      : this.showTreasures ? treasures.height
        : this.current === 'festival' ? festival.height
          : Math.ceil(this.gridPhotos().length / COLS) * (slotH + GAP);
    return {
      tabs, badges, view, back, board, slotW, photoH, slotH, treasureH,
      album: album.items, treasures: treasures.items, festival: festival.items, maxScroll: Math.max(0, contentH - view.h),
    };
  }

  /** 藏宝盒：先是常驻 18 件，下面「四季拾遗」小标题，再按春夏秋冬每季一行 3 件（PR D） */
  private treasureItems(slotW: number, treasureH: number): { items: TreasureItem[]; height: number } {
    const items: TreasureItem[] = [];
    const place = (list: readonly TreasureDef[], y0: number) => list.forEach((def, i) =>
      items.push({ kind: 'treasure', def, x: PAD + (i % COLS) * (slotW + GAP), y: y0 + Math.floor(i / COLS) * (treasureH + GAP) }));
    place(TREASURES, 0);
    let y = Math.ceil(TREASURES.length / COLS) * (treasureH + GAP) + 4;
    items.push({ kind: 'section', y });
    y += SECTION_H;
    place(SEASON_TREASURES, y);
    y += Math.ceil(SEASON_TREASURES.length / COLS) * (treasureH + GAP);
    return { items, height: y };
  }

  /** 珍藏相册：每个级别一个小标题，下面三列照片 */
  private albumItems(slotW: number, slotH: number): { items: AlbumItem[]; height: number } {
    const items: AlbumItem[] = [];
    let y = 0;
    for (const { tier } of ALBUM_TIERS) {
      items.push({ kind: 'section', tier, y });
      y += SECTION_H;
      const list = ALBUM.filter((p) => p.tier === tier);
      list.forEach((def, i) => items.push({ kind: 'photo', def, x: PAD + (i % COLS) * (slotW + GAP), y: y + Math.floor(i / COLS) * (slotH + GAP) }));
      y += Math.ceil(list.length / COLS) * (slotH + GAP) + 6;
    }
    return { items, height: y };
  }

  private tabRect(tabs: Rect, tab: Tab): Rect {
    const list = this.tabs();
    const i = Math.max(0, list.indexOf(tab));
    const w = (tabs.w - 6) / list.length;
    return { x: tabs.x + 3 + i * w, y: tabs.y + 3, w, h: tabs.h - 6 };
  }

  private treasureSlot(L: ReturnType<DiaryScene['layout']>, item: { x: number; y: number }): Rect {
    return { x: item.x, y: L.view.y + item.y - this.scroll, w: L.slotW, h: L.treasureH };
  }

  private slot(L: ReturnType<DiaryScene['layout']>, i: number): Rect {
    return {
      x: PAD + (i % COLS) * (L.slotW + GAP),
      y: L.view.y + Math.floor(i / COLS) * (L.slotH + GAP) - this.scroll,
      w: L.slotW,
      h: L.slotH,
    };
  }

  private albumSlot(L: ReturnType<DiaryScene['layout']>, item: { x: number; y: number }): Rect {
    return { x: item.x, y: L.view.y + item.y - this.scroll, w: L.slotW, h: L.slotH };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const L = this.layout();
    const { display, game } = this.ctx;
    ctx.fillStyle = COLORS.cream;
    ctx.fillRect(0, 0, display.width, display.height);

    ctx.save();
    ctx.beginPath();
    ctx.rect(L.view.x, L.view.y, L.view.w, L.view.h);
    ctx.clip();
    if (this.showAlbum) this.drawAlbum(ctx, L);
    else if (this.showTreasures) this.drawTreasures(ctx, L);
    else if (this.current === 'festival') this.drawFestival(ctx, L);
    else this.drawDiary(ctx, L);
    ctx.restore();

    // 标题放在微信胶囊那一行下面，不被胶囊和「更多游戏」按钮挡住
    const top = systemTop(display) + 6;
    if (L.tabs) {
      card(ctx, L.tabs, 16);
      const list = this.tabs();
      for (const tab of list) {
        const t = this.tabRect(L.tabs, tab);
        const on = tab === this.current;
        if (on) fillRound(ctx, t, t.h / 2, COLORS.orange);
        text(ctx, this.tabName(tab, list.length), t.x + t.w / 2, t.y + t.h / 2, {
          size: 14, bold: true, color: on ? '#fff' : COLORS.ink,
        });
      }
    } else {
      text(ctx, '小橘的日记', display.width / 2, top + 16, { size: 20, bold: true });
    }
    if (this.showAlbum) {
      const all = albumProgress(game.state);
      text(ctx, `珍藏相册已收集 ${all.got} / ${all.total}`, display.width / 2, top + 44, { size: 13, color: COLORS.inkSoft });
    } else if (this.current === 'duo') {
      const got = EXTRA_PHOTOS.filter((p) => game.state.diary.photos.includes(p.id)).length;
      text(ctx, `雪球与小橘 · 已收集 ${got} / ${EXTRA_PHOTOS.length}`, display.width / 2, top + 44, { size: 13, color: COLORS.inkSoft });
    } else if (this.current === 'festival') {
      const ids = [...FESTIVAL_PHOTOS.map((p) => p.id)];
      const got = ids.filter((id) => game.state.diary.photos.includes(id)).length
        + FESTIVAL_TREASURES.filter((t) => !!game.state.home.treasures[t.id]).length;
      text(ctx, `节日限定 · 已收集 ${got} / ${ids.length + FESTIVAL_TREASURES.length}`, display.width / 2, top + 44, { size: 13, color: COLORS.inkSoft });
    } else if (this.showTreasures) {
      text(ctx, `小橘往家里叼回了 ${treasureCount(game.state)} / ${TREASURES.length} 件宝贝`, display.width / 2, top + 44, { size: 13, color: COLORS.inkSoft });
    } else {
      const count = photoProgress(game.state);
      const days = daysTogether(game.state.createdAt, game.time);
      text(ctx, `和小橘在一起的第 ${days} 天 · 已收集 ${count.got} / ${count.total}`, display.width / 2, top + 40, {
        size: 13, color: COLORS.inkSoft,
      });
    }
    for (const { badge, r } of L.badges) {
      fillRound(ctx, r, 16, COLORS.gold);
      text(ctx, badge.label, r.x + r.w / 2, r.y + 16, { size: 12, bold: true });
    }
    pillButton(ctx, L.back, '返回', false);
    if (L.board) pillButton(ctx, L.board, '晒晒藏宝盒');
    if (this.detail) this.drawDetail(ctx, this.detail);
    if (this.boardOpen) this.drawBoardPreview(ctx);
  }

  /** 晒藏宝盒的预览：3:4 海报缩小画在中间，下面「发给好友」「存成海报」（能存时）和「关闭」 */
  private boardLayout() {
    const d = this.ctx.display;
    const save = this.ctx.canSavePostcard;
    const n = save ? 3 : 2;
    const w = Math.min(d.width - 32, 340);
    const ph = Math.min((w - 24) * (BOARD_POSTER.h / BOARD_POSTER.w), d.height - d.safeArea.top - d.safeArea.bottom - 140);
    const pw = ph * (BOARD_POSTER.w / BOARD_POSTER.h);
    const h = ph + 24 + 60;
    const box = { x: (d.width - w) / 2, y: (d.height - h) / 2, w, h };
    const bw = (w - 24 - 8 * (n - 1)) / n;
    const slot = (i: number) => ({ x: box.x + 12 + i * (bw + 8), y: box.y + h - 56, w: bw, h: 44 });
    return {
      box,
      poster: { x: box.x + (w - pw) / 2, y: box.y + 12, w: pw, h: ph },
      share: slot(0),
      save: save ? slot(1) : null,
      close: slot(n - 1),
    };
  }

  private drawBoardPreview(ctx: CanvasRenderingContext2D): void {
    const { display, images, game } = this.ctx;
    const B = this.boardLayout();
    ctx.fillStyle = 'rgba(40, 25, 15, 0.55)';
    ctx.fillRect(0, 0, display.width, display.height);
    card(ctx, B.box, 18, COLORS.paper);
    ctx.save();
    ctx.translate(B.poster.x, B.poster.y);
    ctx.scale(B.poster.w / BOARD_POSTER.w, B.poster.h / BOARD_POSTER.h);
    ctx.beginPath();
    ctx.rect(0, 0, BOARD_POSTER.w, BOARD_POSTER.h);
    ctx.clip();
    drawTreasureBoard(ctx, images, game.state, game.time, BOARD_POSTER.w, BOARD_POSTER.h);
    ctx.restore();
    pillButton(ctx, B.share, '发给好友');
    if (B.save) pillButton(ctx, B.save, '存成海报', false);
    pillButton(ctx, B.close, '关闭', false);
  }

  /** 藏宝盒：三列，叼回过的画图、名字和次数，没叼回过的是淡淡的「？」 */
  private drawTreasures(ctx: CanvasRenderingContext2D, L: ReturnType<DiaryScene['layout']>): void {
    const { game } = this.ctx;
    for (const item of L.treasures) {
      if (item.kind === 'section') {
        const y = L.view.y + item.y - this.scroll + SECTION_H / 2;
        if (y < L.view.y - SECTION_H || y > L.view.y + L.view.h + SECTION_H) continue;
        text(ctx, '四季拾遗', PAD, y, { size: 15, bold: true, align: 'left', color: COLORS.orangeDark });
        text(ctx, `${seasonTreasureCount(game.state)} / ${SEASON_TREASURES.length}`, this.ctx.display.width - PAD, y, { size: 13, align: 'right', color: COLORS.inkSoft });
        continue;
      }
      this.drawTreasureSlot(ctx, L, item);
    }
  }

  /** 藏宝盒的一格：叼回过（领到过）的画图、名字和次数，没有的是淡淡的「？」和哪里能拿到 */
  private drawTreasureSlot(ctx: CanvasRenderingContext2D, L: ReturnType<DiaryScene['layout']>, item: { def: TreasureDef; x: number; y: number }): void {
    const { images, game } = this.ctx;
    const t = item.def;
    const r = this.treasureSlot(L, item);
    if (r.y + r.h < L.view.y || r.y > L.view.y + L.view.h) return;
    const rec = game.state.home.treasures[t.id];
    const art = { x: r.x + 10, y: r.y + 8, w: r.w - 20, h: r.w - 20 };
    if (rec) {
      card(ctx, r, 8, t.rarity === 'legend' ? '#fff8e6' : COLORS.paper);
      drawTreasureIcon(ctx, images, t.id, t.name, art);
      text(ctx, t.name, r.x + r.w / 2, r.y + r.w + 4, { size: [...t.name].length > 5 ? 11 : 12, bold: true });
      const tag = { x: r.x + r.w - 34, y: r.y + 6, w: 28, h: 16 };
      fillRound(ctx, tag, 8, COLORS.gold);
      text(ctx, `×${treasureTimes(game.state, t.id)}`, tag.x + tag.w / 2, tag.y + 8, { size: 10, bold: true });
    } else {
      fillRound(ctx, r, 8, 'rgba(255, 250, 242, 0.55)');
      fillRound(ctx, art, 10, 'rgba(104, 74, 55, 0.07)');
      text(ctx, '？', art.x + art.w / 2, art.y + art.h / 2, { size: 24, color: 'rgba(104, 74, 55, 0.25)' });
      // 四季拾遗没捡到的：写哪个季节能捡（错过了明年同季还有）；节日限定写哪个节日
      const hint = t.season ? `${SEASON_NAMES[t.season]}限定` : t.festival ? `${festivalDef(t.festival).badge}限定` : '？';
      text(ctx, hint, r.x + r.w / 2, r.y + r.w + 4, { size: 12, color: 'rgba(104, 74, 55, 0.45)' });
    }
  }

  private detailLayout() {
    const d = this.ctx.display;
    const w = Math.min(d.width - 40, 320);
    const h = 360;
    return { box: { x: (d.width - w) / 2, y: (d.height - h) / 2, w, h } };
  }

  /** 点开一件藏品：大图、名字、稀有度、叼回几次、描述、第一次叼回的日子；点哪里都关掉 */
  private drawDetail(ctx: CanvasRenderingContext2D, id: TreasureId): void {
    const { display, images, game } = this.ctx;
    const t = treasureDef(id);
    const rec = game.state.home.treasures[id];
    const { box } = this.detailLayout();
    ctx.fillStyle = 'rgba(40, 25, 15, 0.55)';
    ctx.fillRect(0, 0, display.width, display.height);
    card(ctx, box, 18, COLORS.paper);
    const cx = box.x + box.w / 2;
    drawTreasureIcon(ctx, images, id, t.name, { x: cx - 70, y: box.y + 22, w: 140, h: 140 });
    text(ctx, t.name, cx, box.y + 186, { size: 18, bold: true });
    const kind = t.season ? `四季拾遗 · ${SEASON_NAMES[t.season]}（${SEASON_MONTHS[t.season]}）`
      : t.festival ? `${festivalDef(t.festival).badge}限定 · 街坊送的` : RARITY_NAMES[t.rarity];
    // 节日限定是街坊送的，不是小橘叼回来的
    const verb = t.festival ? '收到' : '叼回';
    text(ctx, `${kind} · 已${verb} ${treasureTimes(game.state, id)} 次`, cx, box.y + 210, { size: 12, color: COLORS.inkSoft });
    wrapText(ctx, t.first, box.w - 44, { size: 13 }).slice(0, 3)
      .forEach((line, i) => text(ctx, line, cx, box.y + 240 + i * 19, { size: 13, color: '#6b5649' }));
    if (rec?.firstAt) text(ctx, `第一次${verb}：${formatPhotoDate(rec.firstAt)}`, cx, box.y + box.h - 24, { size: 11, color: '#9b8577' });
  }

  private drawDiary(ctx: CanvasRenderingContext2D, L: ReturnType<DiaryScene['layout']>): void {
    const { images } = this.ctx;
    const got = new Set(this.ctx.game.state.diary.photos);
    const extra = this.current === 'duo';
    this.gridPhotos().forEach((p, i) => {
      const r = this.slot(L, i);
      if (r.y + r.h < L.view.y || r.y > L.view.y + L.view.h) return;
      const photo = { x: r.x + 6, y: r.y + 6, w: r.w - 12, h: L.photoH - 12 };
      if (got.has(p.id)) {
        card(ctx, r, 6);
        // 「雪球与小橘」的照片不随分包一起解码：只加载看得到的格子
        const img = extra ? images.ensure(this.ctx.display, p.id) : images.get(p.id);
        if (img) drawCover(ctx, img, photo);
        else {
          // 照片分包还在下载：先画占位
          fillRound(ctx, photo, 4, '#f1d9bb');
          text(ctx, '加载中', photo.x + photo.w / 2, photo.y + photo.h / 2, { size: 12, color: COLORS.inkSoft });
        }
        if (isRarePhoto(p)) {
          const mark = { x: photo.x + photo.w - 21, y: photo.y + 3, w: 18, h: 18 };
          fillRound(ctx, mark, 9, COLORS.ink);
          text(ctx, '✦', mark.x + 9, mark.y + 9, { size: 14, color: COLORS.gold });
        }
        text(ctx, p.title, r.x + r.w / 2, r.y + L.photoH + 10, { size: 12, bold: true });
      } else {
        fillRound(ctx, r, 6, 'rgba(255, 250, 242, 0.55)');
        fillRound(ctx, photo, 4, 'rgba(104, 74, 55, 0.07)');
        text(ctx, '？', photo.x + photo.w / 2, photo.y + photo.h / 2, { size: 22, color: 'rgba(104, 74, 55, 0.25)' });
        text(ctx, '还没拍到', r.x + r.w / 2, r.y + L.photoH + 10, { size: 12, color: 'rgba(104, 74, 55, 0.35)' });
      }
    });
  }

  /** 「节日」页：领到的照片、藏品画出来，没领到的写「X限定」（明年这个节日还能领） */
  private drawFestival(ctx: CanvasRenderingContext2D, L: ReturnType<DiaryScene['layout']>): void {
    const { images, game } = this.ctx;
    const got = new Set(game.state.diary.photos);
    for (const item of L.festival) {
      if (item.kind === 'section') {
        const y = L.view.y + item.y - this.scroll + SECTION_H / 2;
        if (y < L.view.y - SECTION_H || y > L.view.y + L.view.h + SECTION_H) continue;
        text(ctx, item.title, PAD, y, { size: 15, bold: true, align: 'left', color: COLORS.orangeDark });
        continue;
      }
      if (item.kind === 'photo') {
        const r = this.albumSlot(L, item);
        if (r.y + r.h < L.view.y || r.y > L.view.y + L.view.h) continue;
        const photo = { x: r.x + 6, y: r.y + 6, w: r.w - 12, h: L.photoH - 12 };
        if (got.has(item.id)) {
          card(ctx, r, 6);
          const img = images.get(item.id);
          if (img) drawCover(ctx, img, photo);
          else {
            fillRound(ctx, photo, 4, '#f1d9bb');
            text(ctx, '加载中', photo.x + photo.w / 2, photo.y + photo.h / 2, { size: 12, color: COLORS.inkSoft });
          }
          text(ctx, item.title, r.x + r.w / 2, r.y + L.photoH + 10, { size: [...item.title].length > 6 ? 11 : 12, bold: true });
        } else {
          fillRound(ctx, r, 6, 'rgba(255, 250, 242, 0.55)');
          fillRound(ctx, photo, 4, 'rgba(104, 74, 55, 0.07)');
          text(ctx, '？', photo.x + photo.w / 2, photo.y + photo.h / 2, { size: 22, color: 'rgba(104, 74, 55, 0.25)' });
          text(ctx, `${festivalDef(item.festival).badge}限定`, r.x + r.w / 2, r.y + L.photoH + 10, { size: 12, color: 'rgba(104, 74, 55, 0.35)' });
        }
        continue;
      }
      this.drawTreasureSlot(ctx, L, item);
    }
  }

  /** 珍藏相册：格子里只放静态的星级角标，免得一屏几十张同时闪 */
  private drawAlbum(ctx: CanvasRenderingContext2D, L: ReturnType<DiaryScene['layout']>): void {
    const { images, game } = this.ctx;
    const got = new Set(game.state.diary.photos);
    for (const item of L.album) {
      if (item.kind === 'section') {
        const y = L.view.y + item.y - this.scroll + SECTION_H / 2;
        if (y < L.view.y - SECTION_H || y > L.view.y + L.view.h + SECTION_H) continue;
        const t = ALBUM_TIERS.find((x) => x.tier === item.tier)!;
        const p = albumProgress(game.state, item.tier);
        text(ctx, `${t.stars} ${t.name}`, PAD, y, { size: 15, bold: true, align: 'left', color: TIER_COLORS[item.tier] });
        text(ctx, `${p.got} / ${p.total}`, this.ctx.display.width - PAD, y, { size: 13, align: 'right', color: COLORS.inkSoft });
        continue;
      }
      const r = this.albumSlot(L, item);
      if (r.y + r.h < L.view.y || r.y > L.view.y + L.view.h) continue;
      const photo = { x: r.x + 6, y: r.y + 6, w: r.w - 12, h: L.photoH - 12 };
      const tier = item.def.tier;
      if (got.has(item.def.id)) {
        card(ctx, r, 6, tier === 'dream' ? '#fff8e6' : tier === 'season' ? '#f6f8fb' : COLORS.paper);
        // 只加载看得到的格子；失败的离开日记再回来会重试
        const img = images.ensure(this.ctx.display, item.def.id);
        if (img) drawCover(ctx, img, photo);
        else {
          fillRound(ctx, photo, 4, '#f1d9bb');
          text(ctx, '加载中', photo.x + photo.w / 2, photo.y + photo.h / 2, { size: 12, color: COLORS.inkSoft });
        }
        const stars = ALBUM_TIERS.find((x) => x.tier === tier)!.stars;
        const tag = { x: photo.x + 3, y: photo.y + 3, w: stars.length * 9 + 8, h: 15 };
        fillRound(ctx, tag, 7.5, TIER_COLORS[tier]);
        text(ctx, stars, tag.x + tag.w / 2, tag.y + 7.5, { size: 9, bold: true, color: '#fff' });
        text(ctx, item.def.title, r.x + r.w / 2, r.y + L.photoH + 10, { size: [...item.def.title].length > 6 ? 11 : 12, bold: true });
      } else {
        fillRound(ctx, r, 6, 'rgba(255, 250, 242, 0.55)');
        fillRound(ctx, photo, 4, 'rgba(104, 74, 55, 0.07)');
        text(ctx, '？', photo.x + photo.w / 2, photo.y + photo.h / 2, { size: 22, color: 'rgba(104, 74, 55, 0.25)' });
        // 还没拍到：写一句怎么才能遇到
        text(ctx, item.def.hint, r.x + r.w / 2, r.y + L.photoH + 10, {
          size: [...item.def.hint].length > 7 ? 9 : 11, color: 'rgba(104, 74, 55, 0.5)',
        });
      }
    }
  }

  /** 顶部是照片格子，提示文字放到「返回」按钮上方 */
  toastY(): number {
    return this.layout().back.y - 52;
  }

  /** Esc：先关晒图预览、藏品大图；都没开时返回 false，由 App 返回上一个场景 */
  escape(): boolean {
    if (this.boardOpen || this.detail) {
      this.boardOpen = false;
      this.detail = null;
      this.ctx.audio?.playSound('tap');
      return true;
    }
    return false;
  }

  /** 鼠标滚轮：上下滚照片、相册、藏宝盒（预览、大图开着时不滚） */
  wheel(dy: number): void {
    if (this.boardOpen || this.detail) return;
    this.scroll = Math.max(0, Math.min(this.layout().maxScroll, this.scroll + dy));
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point): void {
    const L = this.layout();
    if (phase === 'start') {
      this.press = { start: p, scroll0: this.scroll, moved: false };
      return;
    }
    const press = this.press;
    if (!press) return;
    if (phase === 'move') {
      const dy = p.y - press.start.y;
      // 任何方向移动超过 6pt 都算拖动，不再当作点击
      if (Math.hypot(p.x - press.start.x, dy) > 6) press.moved = true;
      // 晒图预览、藏品大图开着时，背后的列表不跟着滚
      if (press.moved && !this.boardOpen && !this.detail) this.scroll = Math.max(0, Math.min(L.maxScroll, press.scroll0 - dy));
      return;
    }
    this.press = null;
    // 抬手时再看一次总位移：最后一次移动可能只报了几像素，抬手时其实已经划过去了
    if (phase !== 'end' || press.moved || Math.hypot(p.x - press.start.x, p.y - press.start.y) > 6) return;
    // 晒藏宝盒的预览开着：只认它的三个按钮，按下和松开在同一个按钮上
    if (this.boardOpen) {
      const B = this.boardLayout();
      const on = (r: Rect | null) => !!r && inside(press.start, r, 3) && inside(p, r, 3);
      if (on(B.share)) {
        this.ctx.audio?.playSound('tap');
        this.ctx.shareTreasures();
      } else if (on(B.save)) {
        this.ctx.audio?.playSound('tap');
        void this.ctx.saveTreasures();
      } else if (on(B.close)) {
        this.ctx.audio?.playSound('tap');
        this.boardOpen = false;
      }
      return;
    }
    // 藏品大图开着：点哪里都关掉
    if (this.detail) {
      this.detail = null;
      this.ctx.audio?.playSound('tap');
      return;
    }
    if (inside(p, L.back, 6)) return this.ctx.back();
    if (L.board && inside(press.start, L.board, 4) && inside(p, L.board, 4)) {
      this.ctx.audio?.playSound('tap');
      this.boardOpen = true;
      return;
    }
    if (L.tabs) {
      for (const tab of this.tabs()) {
        if (inside(p, this.tabRect(L.tabs, tab), 2)) {
          if (tab === this.current) return;
          this.tab = tab;
          this.scroll = 0;
          this.ctx.audio?.playSound('tap');
          return;
        }
      }
    }
    const hit = L.badges.find(({ r }) => inside(press.start, r, 3) && inside(p, r, 3));
    if (hit) {
      const b = hit.badge;
      if (b.kind === 'festival') return this.ctx.openFestivalCard(b.id);
      this.ctx.audio?.playSound('tap');
      return this.ctx.openMilestone(b.id);
    }
    if (!inside(p, L.view)) return;
    const got = this.ctx.game.state.diary.photos;
    if (this.showTreasures) {
      for (const item of L.treasures) {
        if (item.kind !== 'treasure') continue;
        if (this.ctx.game.state.home.treasures[item.def.id] && inside(p, this.treasureSlot(L, item))) {
          this.detail = item.def.id;
          this.ctx.audio?.playSound('tap');
        }
      }
      return;
    }
    if (this.current === 'festival') {
      for (const item of L.festival) {
        if (item.kind === 'photo' && got.includes(item.id) && inside(p, this.albumSlot(L, item))) return this.ctx.showPhoto(item.id);
        if (item.kind === 'treasure' && this.ctx.game.state.home.treasures[item.def.id] && inside(p, this.treasureSlot(L, item))) {
          this.detail = item.def.id;
          this.ctx.audio?.playSound('tap');
          return;
        }
      }
      return;
    }
    if (this.showAlbum) {
      for (const item of L.album) {
        if (item.kind === 'photo' && got.includes(item.def.id) && inside(p, this.albumSlot(L, item))) return this.ctx.showPhoto(item.def.id);
      }
      return;
    }
    this.gridPhotos().forEach((photo, i) => {
      if (got.includes(photo.id) && inside(p, this.slot(L, i))) this.ctx.showPhoto(photo.id);
    });
  }
}
