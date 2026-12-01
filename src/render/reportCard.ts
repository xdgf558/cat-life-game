import { companionReport, PRIMARY_CAT, type CompanionReport, type GameState } from '../core';
import { catImage, shownStage } from './catArt';
import type { Images } from './images';
import { drawTreasureIcon } from './overlays/arrival';
import { COLORS, drawContain, fillRound, FONT, text, wrapText, type Rect } from './ui/draw';
import { xueqiuKey } from './xueqiu';

/**
 * 相伴月报（长线留存开发包 PR D）的手绘小报：
 * - 屏幕上竖版（3:4），报头、两只猫的立绘、四格统计、结语
 * - 发给好友用横版 500×400（5:4，和纪念卡一样），没有立绘
 * 只用代码画，不需要新图；立绘、藏品图没加载好时不画立绘、藏品画首字占位
 */

export const REPORT_SHARE = { w: 500, h: 400 };
/** 屏幕上竖版的宽高比 */
export const REPORT_PORTRAIT_RATIO = 4 / 3;

/** 纸上的设计坐标：竖版 300×400，横版 500×400 */
const PORTRAIT = { w: 300, h: 400 };
const LANDSCAPE = { w: 500, h: 400 };

const ISSUE_NAMES: Record<number, string> = { 30: '满月', 60: '两个月', 100: '百日' };

/**
 * 发给好友的标题：正好在这个纪念日发是「相伴第 N 天」；过了这天回看旧特刊是「回看……特刊」
 * （月报的数字是截至今天的累计，PR #58 审查）
 */
export function reportShareTitle(report: CompanionReport, daysNow: number): string {
  const who = report.duo ? '小橘、雪球和我' : '我和小橘';
  if (daysNow > report.days) return `回看${who}的相伴${ISSUE_NAMES[report.days] ?? `第 ${report.days} 天`}特刊`;
  return `${who}相伴第 ${report.days} 天，翻翻我们的小家月报`;
}

/** 放得下就用 size，放不下一点点缩小（最小 minSize） */
function fitSize(ctx: CanvasRenderingContext2D, str: string, maxWidth: number, size: number, minSize: number, bold = true): number {
  for (let s = size; s > minSize; s--) {
    ctx.font = `${bold ? '600 ' : ''}${s}px ${FONT}`;
    if (ctx.measureText(str).width <= maxWidth) return s;
  }
  return minSize;
}

function paper(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#fdf8ef';
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = COLORS.ink;
  for (let y = 7; y < h; y += 9) ctx.fillRect(0, y, w, 1);
  ctx.restore();
}

/** 报头下面的双横线 */
function rule(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  ctx.fillStyle = 'rgba(104, 74, 55, 0.35)';
  ctx.fillRect(x, y, w, 1.5);
  ctx.fillRect(x, y + 4, w, 0.8);
}

/** 一格统计：浅色圆角底、角上一枚小红印章，小字说明在上、大字数值在下；最常叼回的宝贝在左边画它的图 */
function stat(ctx: CanvasRenderingContext2D, images: Images, s: CompanionReport['stats'][number], r: Rect, big: number): void {
  fillRound(ctx, r, 10, '#f6ead8');
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = '#c8553d';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(r.x + r.w - 12, r.y + 12, 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  const icon = s.treasure ? Math.min(r.h - 16, r.w * 0.3) : 0;
  if (s.treasure) drawTreasureIcon(ctx, images, s.treasure, s.value, { x: r.x + 8, y: r.y + (r.h - icon) / 2, w: icon, h: icon });
  const x = r.x + (icon ? icon + 14 : 12);
  const w = r.x + r.w - 10 - x;
  const label = fitSize(ctx, s.label, w - 10, Math.round(big * 0.6), 8, false);
  text(ctx, s.label, x, r.y + r.h * 0.34, { size: label, color: COLORS.inkSoft, align: 'left' });
  const size = fitSize(ctx, s.value, w, big, 10);
  text(ctx, s.value, x, r.y + r.h * 0.68, { size, bold: true, color: COLORS.orangeDark, align: 'left' });
}

function closing(ctx: CanvasRenderingContext2D, str: string, cx: number, y: number, w: number, size: number): void {
  const lines = wrapText(ctx, str, w, { size }).slice(0, 2);
  lines.forEach((line, i) => text(ctx, line, cx, y + (i - (lines.length - 1) / 2) * (size + 5), { size, color: '#6b5649' }));
}

/**
 * 画一张月报，铺满 w × h：宽大于高时画横版（发给好友），否则竖版（屏幕上看）。
 * date 是报头上写的日期（弹出这张月报的那天）
 */
export function drawCompanionReport(
  ctx: CanvasRenderingContext2D, images: Images, state: GameState, days: number, date: Date, w: number, h: number,
): void {
  const report = companionReport(state, days);
  const landscape = w > h;
  const D = landscape ? LANDSCAPE : PORTRAIT;
  ctx.save();
  ctx.scale(w / D.w, h / D.h);
  paper(ctx, D.w, D.h);
  // 数字是截至今天的累计（回看旧特刊时也是今天的数），报头写明
  const dateText = `截至 ${date.getFullYear()}.${date.getMonth() + 1}.${date.getDate()} 累计`;
  const titleSize = fitSize(ctx, report.title, D.w - 32, landscape ? 24 : 19, 12);
  text(ctx, report.title, D.w / 2, landscape ? 34 : 28, { size: titleSize, bold: true });
  text(ctx, `第 ${days} 天特刊 · ${dateText}`, D.w / 2, landscape ? 60 : 50, { size: landscape ? 12 : 10, color: COLORS.inkSoft });
  rule(ctx, 16, landscape ? 72 : 60, D.w - 32);

  let top: number;
  if (landscape) top = 88;
  else {
    // 竖版：报头下面画小橘（雪球住进来了就并排画两只），脚底对齐
    const feet = 170;
    const cat = catImage(images, shownStage(images, state.cats[PRIMARY_CAT].level), 'idle');
    const xq = report.duo ? xueqiuKey(images, 'idle') : undefined;
    const side = 100;
    if (cat) drawContain(ctx, cat, { x: D.w / 2 - side / 2 - (xq ? 50 : 0), y: feet - side, w: side, h: side });
    if (xq) drawContain(ctx, images.get(xq), { x: D.w / 2 - side / 2 + 50, y: feet - side * 0.95, w: side * 0.95, h: side * 0.95 });
    if (!cat && !xq) text(ctx, '♥', D.w / 2, 120, { size: 40, color: COLORS.orange });
    top = 182;
  }
  const gap = landscape ? 14 : 10;
  const side = landscape ? 20 : 14;
  const cw = (D.w - side * 2 - gap) / 2;
  const ch = landscape ? 100 : 72;
  report.stats.forEach((s, i) => {
    const r = { x: side + (i % 2) * (cw + gap), y: top + Math.floor(i / 2) * (ch + gap), w: cw, h: ch };
    stat(ctx, images, s, r, landscape ? 24 : 17);
  });
  const end = top + ch * 2 + gap;
  closing(ctx, report.closing, D.w / 2, end + (landscape ? 34 : 30), D.w - 40, landscape ? 14 : 11);
  text(ctx, '养猫日记本', D.w - 14, D.h - 12, { size: landscape ? 11 : 9, color: '#9b8577', align: 'right' });
  ctx.restore();
}
