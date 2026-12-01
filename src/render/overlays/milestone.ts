import { DAY_MILESTONES, REPORT_MILESTONES, reportOnly, type DayMilestoneId, type MilestoneId } from '../../core';
import type { IDisplay } from '../../platform/types';
import type { SceneContext } from '../scene';
import { drawMilestoneCard } from '../shareCards';
import { drawCompanionReport, REPORT_PORTRAIT_RATIO } from '../reportCard';
import { easeOutBack, progress } from '../ui/anim';
import { card, COLORS, linkButton, pillButton } from '../ui/draw';

/** 「看看这个月 ›」那一行多占的高度（满月、百日卡，PR D） */
const REPORT_ROW = 34;

export interface MilestoneCard {
  id: MilestoneId;
  start: number;
  date: Date;
  fresh: boolean;
  /** 正在看相伴月报（满月、百日卡点「看看这个月」展开；60 天只有月报） */
  report: boolean;
}

/** 这张纪念卡下面有没有「看看这个月 ›」：满月、百日卡 */
export function hasReportLink(id: MilestoneId): boolean {
  return REPORT_MILESTONES.includes(id as DayMilestoneId) && !reportOnly(id);
}

export function reportLinkLabel(id: MilestoneId): string {
  return id === 'day100' ? '看看这一百天 ›' : '看看这个月 ›';
}

export function reportDays(id: MilestoneId): number {
  return DAY_MILESTONES.find((m) => m.id === id)?.days ?? 30;
}

/**
 * 相伴月报页：竖版小报（3:4）尽量放大，下面「发给好友」（能分享时）和「返回」/「收好」
 */
export function reportLayout(display: IDisplay, canShare: boolean) {
  const { width, height, safeArea } = display;
  const top = safeArea.top + 12;
  const available = height - safeArea.bottom - 12 - top;
  const artH = Math.max(120, Math.min(560, available - 70 - 8, (width - 28 - 8) * REPORT_PORTRAIT_RATIO));
  const artW = artH / REPORT_PORTRAIT_RATIO;
  const w = artW + 8;
  const h = artH + 8 + 62;
  const panel = { x: (width - w) / 2, y: top + Math.max(0, (available - h) / 2), w, h };
  const art = { x: panel.x + 4, y: panel.y + 4, w: artW, h: artH };
  const by = panel.y + h - 56;
  const bw = Math.min(150, (w - 36) / 2);
  const keep = { x: canShare ? width / 2 + 4 : (width - bw) / 2, y: by, w: bw, h: 44 };
  const share = canShare ? { x: width / 2 - bw - 4, y: by, w: bw, h: 44 } : null;
  return { panel, art, keep, share, report: null };
}

export function milestoneLayout(display: IDisplay, canShare: boolean, reportLink = false) {
  const { width, height, safeArea } = display;
  const top = safeArea.top + 12;
  const available = height - safeArea.bottom - 12 - top;
  const reportRow = reportLink ? REPORT_ROW : 0;
  const extra = 70 + reportRow;
  const w = Math.min(360, width - 28, Math.max(100, (available - extra) / 0.8));
  const h = w * 0.8 + extra;
  const panel = { x: (width - w) / 2, y: top + (available - h) / 2, w, h };
  const art = { x: panel.x + 4, y: panel.y + 4, w: w - 8, h: (w - 8) * 0.8 };
  const by = panel.y + h - 56;
  const bw = (w - 36) / 2;
  const keep = { x: canShare ? width / 2 + 4 : (width - bw) / 2, y: by, w: bw, h: 44 };
  const share = canShare ? { x: width / 2 - bw - 4, y: by, w: bw, h: 44 } : null;
  const report = reportLink ? { x: panel.x + 12, y: art.y + art.h + 2, w: w - 24, h: 30 } : null;
  return { panel, art, keep, share, report };
}

/**
 * shareEnabled：这张卡现在能不能分享（成长卡的立绘没加载好时不能）。
 * 按钮位置只看平台能不能分享，不随加载变化；暂时不能分享时「分享」画成灰色
 */
export function drawMilestoneOverlay(scene: SceneContext, view: MilestoneCard, now: number, shareEnabled = true): void {
  const { display, images, game, canShare } = scene;
  const { ctx, width, height } = display;
  const L = view.report ? reportLayout(display, canShare) : milestoneLayout(display, canShare, hasReportLink(view.id));
  ctx.fillStyle = 'rgba(40,25,15,0.55)';
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  const scale = 0.91 + 0.09 * easeOutBack(progress(now, view.start, 300));
  ctx.translate(width / 2, L.panel.y + L.panel.h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, -L.panel.y - L.panel.h / 2);
  card(ctx, L.panel, 12, COLORS.paper);
  if (view.report) {
    ctx.save();
    ctx.translate(L.art.x, L.art.y);
    drawCompanionReport(ctx, images, game.state, reportDays(view.id), view.date, L.art.w, L.art.h);
    ctx.restore();
  } else drawMilestoneCard(ctx, images, game.state, view.id, view.date, L.art);
  if (L.report) linkButton(ctx, L.report, reportLinkLabel(view.id));
  if (L.share) {
    ctx.save();
    if (!shareEnabled) ctx.globalAlpha = 0.4;
    pillButton(ctx, L.share, view.report ? '发给好友' : '分享', false);
    ctx.restore();
  }
  // 从纪念卡展开的月报：「返回」回到纪念卡；60 天只有月报：「收好」
  pillButton(ctx, L.keep, view.report && !reportOnly(view.id) ? '返回' : '收好');
  ctx.restore();
}
