import {
  claimableSteps, festivalEndingSoon, festivalPhoto, festivalProgress, placementOf, treasureDef,
  type FestivalDef, type FestivalProgress, type FestivalReward, type FestivalStationDef, type GrantedReward,
} from '../../core';
import { customerName, furnitureName } from '../names';
import type { SceneContext } from '../scene';
import { COLORS, fillRound, inside, paperPanel, pillButton, text, wrapText, type Point, type Rect } from '../ui/draw';

type Target = { kind: 'claim'; step: number } | { kind: 'close' | 'card' | 'outside' | 'none' };

/** 盖章动画多长 */
const STAMP_MS = 420;

/** 面板各段的高度：放得下就用宽松的，矮屏（例如 320×360）整体收紧，保证 5 站、回礼的话和按钮都在面板和屏幕里 */
const ROOMY = { head: 92, msg: 62, foot: 60, rowMin: 44, closeH: 40, msgLines: 3, lineH: 16 };
const COMPACT = { head: 60, msg: 50, foot: 46, rowMin: 24, closeH: 34, msgLines: 3, lineH: 13 };

/** 这一站给什么（面板上一行小字） */
export function rewardLabel(r: FestivalReward): string {
  switch (r.kind) {
    case 'furniture':
      return furnitureName(r.id);
    case 'treasure':
      return treasureDef(r.id).name;
    case 'photo':
      return `照片「${festivalPhoto(r.id)?.title ?? ''}」`;
    case 'card':
      return '圣诞卡';
  }
}

/** 这一站还差什么：「摸猫 1/1 · 交单 0/1」，小姜饼写在最前面 */
export function stationProgressLabel(def: FestivalDef, p: FestivalProgress, s: FestivalStationDef): string {
  const r = s.req;
  const parts: string[] = [];
  const add = (name: string, have: number, need: number | undefined) => {
    if (need) parts.push(`${name} ${Math.min(have, need)}/${need}`);
  };
  add(def.currency, p.points, r.points);
  add('摸猫', p.pets, r.pets);
  add('喂饭', p.feeds, r.feeds);
  add('陪玩', p.interacts, r.interacts);
  add('交单', p.orders, r.orders);
  return parts.join(' · ');
}

/**
 * 节日集章面板《小橘的圣诞暖袜夜》：5 站从上到下，达成没领的亮起来，点「领取」盖一枚猫爪印章、当场发奖，
 * 下面显示这一站街坊（或小橘）说的话。全部累计、没有连续签到；没领完的明年再见。
 */
export class FestivalSheet {
  private press: Target | null = null;
  /** 最近领的那一站和领的时间（盖章动画、回礼的话） */
  private last: { step: number; at: number; rewards: GrantedReward[] } | null = null;

  constructor(private readonly ctx: SceneContext, private readonly onClose: () => void) {}

  escape(): void {
    this.ctx.audio?.playSound('tap');
    this.onClose();
  }

  private data() {
    return festivalProgress(this.ctx.game.state, this.ctx.game.time);
  }

  layout() {
    const { width: W, height: H, safeArea } = this.ctx.display;
    const w = Math.min(W - 24, 360);
    const avail = H - safeArea.top - safeArea.bottom - 16;
    const d = this.data();
    const n = d?.festival.def.stations.length ?? 5;
    // 5 站都领完、拿到了节日卡：「好了」左边多一个「重看圣诞卡」
    const hasCard = !!d && d.progress.claimed.length >= n && this.ctx.game.state.festivalCards.includes(d.festival.def.id);
    const compact = ROOMY.head + n * ROOMY.rowMin + ROOMY.msg + ROOMY.foot > avail;
    const S = compact ? COMPACT : ROOMY;
    const row = Math.max(S.rowMin, Math.min(60, (avail - S.head - S.msg - S.foot) / n));
    // 各段从上往下依次排，面板高度就是各段之和：不会出现面板截短了、里面的站和按钮叠在一起
    const h = S.head + n * row + S.msg + S.foot;
    // 安全区里实在放不下时，宁可压进安全区一点，也不让面板底部出屏
    const y = Math.max(4, Math.min(Math.max(safeArea.top + 8, (H - h) / 2), H - h - 4));
    const box = { x: (W - w) / 2, y, w, h };
    const rows = Array.from({ length: n }, (_, i): Rect => ({ x: box.x + 14, y: box.y + S.head + i * row, w: w - 28, h: row - 6 }));
    const message = { x: box.x + 16, y: box.y + S.head + n * row + 2, w: w - 32, h: S.msg - 8 };
    const closeY = message.y + message.h + (S.foot - S.closeH) / 2;
    return {
      box,
      rows,
      message,
      compact,
      S,
      claim: (r: Rect): Rect => {
        const ch = Math.min(32, r.h - 2);
        return { x: r.x + r.w - 70, y: r.y + (r.h - ch) / 2, w: 62, h: ch };
      },
      close: hasCard ? { x: box.x + w / 2 + 6, y: closeY, w: Math.min(140, w / 2 - 22), h: S.closeH }
        : { x: box.x + (w - 140) / 2, y: closeY, w: 140, h: S.closeH },
      card: hasCard ? { x: box.x + w / 2 - 6 - Math.min(140, w / 2 - 22), y: closeY, w: Math.min(140, w / 2 - 22), h: S.closeH } : null,
    };
  }

  /** 换行结果按文案、宽度、字号复用：面板静止时不再每帧逐字测量 */
  private wraps = new Map<string, string[]>();

  private wrap(ctx: CanvasRenderingContext2D, str: string, maxW: number, size: number): string[] {
    const key = `${size}|${Math.round(maxW)}|${str}`;
    let lines = this.wraps.get(key);
    if (!lines) {
      if (this.wraps.size > 48) this.wraps.clear();
      lines = wrapText(ctx, str, maxW, { size });
      this.wraps.set(key, lines);
    }
    return lines;
  }

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    const d = this.data();
    // 活动结束了（停在面板上跨过 1.4 零点）：关掉
    if (!d) return this.onClose();
    const { def } = d.festival;
    const p = d.progress;
    const { display, images } = this.ctx;
    const L = this.layout();
    ctx.fillStyle = 'rgba(40, 25, 15, 0.5)';
    ctx.fillRect(0, 0, display.width, display.height);
    paperPanel(ctx, images.get('ui_panel'), L.box, display.pixelRatio);
    const cx = L.box.x + L.box.w / 2;
    const c = L.compact;
    text(ctx, def.name, cx, L.box.y + (c ? 19 : 28), { size: c ? 16 : 18, bold: true });
    const [fm, fd] = def.dates.from;
    const [tm, td] = def.dates.to;
    text(ctx, `${fm}.${fd}～${tm}.${td} · 已有 ${p.points} ${def.unit}${def.currency}`, cx, L.box.y + (c ? 37 : 52), { size: c ? 12 : 13, bold: true, color: COLORS.orangeDark });
    const hint = festivalEndingSoon(d.festival, d.day) ? `没领完的，明年${def.badge}再见` : `平时交订单、摸猫、喂饭都会顺手攒${def.currency}`;
    text(ctx, hint, cx, L.box.y + (c ? 52 : 74), { size: c ? 10 : 11, color: COLORS.inkSoft });

    const ready = new Set(claimableSteps(this.ctx.game.state, this.ctx.game.time));
    def.stations.forEach((s, i) => {
      const r = L.rows[i]!;
      const claimed = p.claimed.includes(s.step);
      const can = ready.has(s.step);
      fillRound(ctx, r, 12, can ? '#fde3c4' : claimed ? 'rgba(122, 176, 110, 0.14)' : 'rgba(104, 74, 55, 0.06)');
      // 左边：站号小圆，领过的盖一枚猫爪印章
      const sd = Math.min(30, r.h);
      const stamp = { x: r.x + 8, y: r.y + r.h / 2 - sd / 2, w: sd, h: sd };
      if (claimed) this.drawStamp(ctx, stamp, this.last?.step === s.step ? (now - this.last.at) / STAMP_MS : 1);
      else {
        fillRound(ctx, stamp, sd / 2, can ? COLORS.orange : 'rgba(104, 74, 55, 0.15)');
        text(ctx, String(s.step), stamp.x + sd / 2, stamp.y + sd / 2, { size: sd < 26 ? 12 : 14, bold: true, color: can ? '#fff' : COLORS.inkSoft });
      }
      const tx = stamp.x + stamp.w + 10;
      const small = r.h < 48;
      const tiny = r.h < 34;
      const dy = tiny ? 7 : small ? 8 : 10;
      const gifts = s.rewards.map(rewardLabel).join(' + ');
      // 领过的写送了什么；达成了写「达成了！」；没达成写还差多少
      const sub = claimed ? gifts : can ? `达成了！送 ${gifts}` : `${stationProgressLabel(def, p, s)}　送 ${gifts}`;
      const maxW = r.w - (tx - r.x) - (claimed ? 50 : can ? 78 : 8);
      if (r.h < 24) {
        // 极矮的屏：站名和说明并成一行
        const one = this.wrap(ctx, `${s.title} · ${sub}`, maxW, 11)[0] ?? '';
        text(ctx, one, tx, r.y + r.h / 2, { size: 11, bold: true, align: 'left' });
      } else {
        text(ctx, s.title, tx, r.y + r.h / 2 - dy, { size: tiny ? 12 : small ? 13 : 14, bold: true, align: 'left' });
        const subSize = tiny ? 10 : 11;
        const line = this.wrap(ctx, sub, maxW, subSize)[0] ?? '';
        text(ctx, line, tx, r.y + r.h / 2 + dy, { size: subSize, color: COLORS.inkSoft, align: 'left' });
      }
      if (can) pillButton(ctx, L.claim(r), '领取');
      else if (claimed) text(ctx, '已领', r.x + r.w - 12, r.y + r.h / 2, { size: 12, bold: true, color: '#4f8a43', align: 'right' });
    });

    // 回礼的话：刚领的那一站；没领过时是一句开场
    const shown = this.last ? def.stations.find((s) => s.step === this.last!.step) : null;
    fillRound(ctx, L.message, 10, 'rgba(255, 250, 242, 0.8)');
    const who = shown ? (shown.speaker === 'cat' ? '' : `${customerName(shown.speaker)}：`) : '';
    const say = shown ? `${who}${shown.message}` : p.claimed.length >= def.stations.length
      ? `5 站都领完啦。${def.badge}快乐！` : '达成一站就点「领取」，盖一枚猫爪印章。';
    const msgSize = c ? 11 : 12;
    this.wrap(ctx, say, L.message.w - 16, msgSize).slice(0, L.S.msgLines)
      .forEach((ln, i, all) => text(ctx, ln, L.message.x + L.message.w / 2, L.message.y + L.message.h / 2 + (i - (all.length - 1) / 2) * L.S.lineH, { size: msgSize, color: '#6b5649' }));
    if (L.card) pillButton(ctx, L.card, `重看${def.badge}卡`);
    pillButton(ctx, L.close, '好了', false);
  }

  /** 暖橙猫爪印章：领的那一下从大缩到原样 */
  private drawStamp(ctx: CanvasRenderingContext2D, r: Rect, t: number): void {
    const k = t >= 1 ? 1 : 1 + 0.6 * (1 - Math.max(0, t));
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    ctx.save();
    ctx.globalAlpha = Math.min(1, 0.3 + Math.max(0, t));
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.rotate(-0.18);
    ctx.fillStyle = COLORS.orange;
    ctx.beginPath();
    ctx.ellipse(0, 4, 8, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [x, y] of [[-8, -5], [-3, -9], [3, -9], [8, -5]] as const) {
      ctx.beginPath();
      ctx.ellipse(x, y, 2.8, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = COLORS.orange;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private hit(pt: Point): Target {
    const d = this.data();
    const L = this.layout();
    if (inside(pt, L.close, 2)) return { kind: 'close' };
    if (L.card && inside(pt, L.card, 2)) return { kind: 'card' };
    if (d) {
      const ready = new Set(claimableSteps(this.ctx.game.state, this.ctx.game.time));
      for (let i = 0; i < L.rows.length; i++) {
        const s = d.festival.def.stations[i];
        if (s && ready.has(s.step) && inside(pt, L.claim(L.rows[i]!), 4)) return { kind: 'claim', step: s.step };
      }
    }
    return inside(pt, L.box) ? { kind: 'none' } : { kind: 'outside' };
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', pt: Point, now: number): void {
    if (phase === 'start') {
      this.press = this.hit(pt);
      return;
    }
    if (phase === 'move') return;
    const press = this.press;
    this.press = null;
    if (phase !== 'end' || !press) return;
    const t = this.hit(pt);
    if (JSON.stringify(t) !== JSON.stringify(press)) return;
    if (t.kind === 'close' || t.kind === 'outside') {
      this.ctx.audio?.playSound('tap');
      return this.onClose();
    }
    if (t.kind === 'card') {
      const d = this.data();
      if (d) this.ctx.openFestivalCard(d.festival.def.id);
      return;
    }
    if (t.kind !== 'claim') return;
    const { game } = this.ctx;
    const r = game.claimFestivalStation(t.step);
    if (!r.ok) return;
    this.ctx.audio?.playSound('place');
    this.ctx.audio?.vibrate();
    this.last = { step: t.step, at: now, rewards: r.rewards };
    for (const g of r.rewards) {
      if (g.kind === 'furniture' && g.coins) this.ctx.toast(`「${furnitureName(g.id)}」家里已经有了，换成 ${g.coins} 金币`);
      else if (g.kind === 'furniture' && !placementOf(game.state, g.id)) this.ctx.toast(`「${furnitureName(g.id)}」收进仓库了，点「布置」就能摆出来`);
      else if (g.kind === 'furniture') this.ctx.toast(`「${furnitureName(g.id)}」已经摆进家里`);
      else if (g.kind === 'treasure') this.ctx.toast(`「${treasureDef(g.id).name}」收进日记的「节日」页了`);
    }
  }
}

/** 节日集章入口有没有能领的（小红点） */
export function festivalHasClaimable(ctx: SceneContext): boolean {
  return claimableSteps(ctx.game.state, ctx.game.time).length > 0;
}
