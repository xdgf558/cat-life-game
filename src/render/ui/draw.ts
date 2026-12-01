import type { ImageLike } from '../../platform/types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

export const COLORS = {
  ink: '#684a37',
  inkSoft: '#9a7a62',
  paper: '#fffaf2',
  cream: '#f6ead8',
  orange: '#e8894a',
  orangeDark: '#c86a2e',
  gold: '#f2c14e',
  shadow: 'rgba(104, 74, 55, 0.18)',
};

export function inside(p: Point, r: Rect, pad = 0): boolean {
  return p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function center(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function rectAround(c: Point, w: number, h = w): Rect {
  return { x: c.x - w / 2, y: c.y - h / 2, w, h };
}

/** 圆角矩形路径。不用 ctx.roundRect：部分微信基础库没有这个接口 */
export function roundRectPath(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const rad = Math.min(radius, r.w / 2, r.h / 2);
  ctx.moveTo(r.x + rad, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  ctx.closePath();
}

export function fillRound(ctx: CanvasRenderingContext2D, r: Rect, radius: number, color: string): void {
  ctx.beginPath();
  roundRectPath(ctx, r, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

/** 卡片：带一点投影的圆角底板 */
export function card(ctx: CanvasRenderingContext2D, r: Rect, radius = 14, color = COLORS.paper): void {
  fillRound(ctx, { ...r, y: r.y + 3 }, radius, COLORS.shadow);
  fillRound(ctx, r, radius, color);
}

/** 九宫格只拉伸纸面和直边；从原图量出的外框去掉了透明留白，画面与点击区域对齐。 */
export function paperPanel(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, r: Rect, pixelRatio: number): void {
  if (!img) return card(ctx, r, 18);
  fillRound(ctx, { ...r, y: r.y + 3 }, 18, COLORS.shadow);
  const sx = [0.086, 0.27, 0.73, 0.913].map((n) => Math.round(img.width * n));
  const sy = [0.089, 0.27, 0.73, 0.922].map((n) => Math.round(img.height * n));
  const corner = Math.min(20, r.w / 2, r.h / 2);
  // 相邻两块共用整像素边界，避免半像素处的抗锯齿透出底色。
  const snap = (value: number) => Math.round(value * pixelRatio) / pixelRatio;
  const dx = [r.x, r.x + corner, r.x + r.w - corner, r.x + r.w].map(snap);
  const dy = [r.y, r.y + corner, r.y + r.h - corner, r.y + r.h].map(snap);
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      ctx.drawImage(img, sx[x]!, sy[y]!, sx[x + 1]! - sx[x]!, sy[y + 1]! - sy[y]!,
        dx[x]!, dy[y]!, dx[x + 1]! - dx[x]!, dy[y + 1]! - dy[y]!);
    }
  }
}

export interface TextStyle {
  size?: number;
  color?: string;
  align?: CanvasTextAlign;
  bold?: boolean;
  baseline?: CanvasTextBaseline;
}

export function text(ctx: CanvasRenderingContext2D, str: string, x: number, y: number, s: TextStyle = {}): void {
  ctx.font = `${s.bold ? '600 ' : ''}${s.size ?? 15}px ${FONT}`;
  ctx.fillStyle = s.color ?? COLORS.ink;
  ctx.textAlign = s.align ?? 'center';
  ctx.textBaseline = s.baseline ?? 'middle';
  ctx.fillText(str, x, y);
}

/** 按比例放进矩形里（不裁切），居中 */
export function drawContain(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, r: Rect): void {
  if (!img) return;
  const s = Math.min(r.w / img.width, r.h / img.height);
  const w = img.width * s;
  const h = img.height * s;
  ctx.drawImage(img, r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h);
}

/** 按比例铺满矩形（会裁切），居中 */
export function drawCover(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, r: Rect): void {
  if (!img) return;
  const s = Math.max(r.w / img.width, r.h / img.height);
  const sw = r.w / s;
  const sh = r.h / s;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, r.x, r.y, r.w, r.h);
}

/** 圆形图标按钮，下面带一行字 */
export function iconButton(
  ctx: CanvasRenderingContext2D,
  img: ImageLike | undefined,
  r: Rect,
  label: string,
  pressed = false,
): void {
  const c = center(r);
  const scale = pressed ? 0.92 : 1;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.arc(0, 2, r.w / 2, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.shadow;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, r.w / 2, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.paper;
  ctx.fill();
  drawContain(ctx, img, rectAround({ x: 0, y: 0 }, r.w * 0.68));
  ctx.restore();
  const labelY = r.y + r.h + 11;
  ctx.font = `600 12px ${FONT}`;
  const labelW = Math.ceil(ctx.measureText(label).width) + 12;
  fillRound(ctx, { x: c.x - labelW / 2, y: labelY - 8, w: labelW, h: 16 }, 8, 'rgba(255,250,242,0.92)');
  text(ctx, label, c.x, labelY, { size: 12, bold: true });
}

/** 文字按钮 */
/** 卡片底部的一行文字链接（「♡ 推荐这个小游戏」）：没有底色，橙色字，比按钮轻 */
export function linkButton(ctx: CanvasRenderingContext2D, r: Rect, label: string): void {
  text(ctx, label, r.x + r.w / 2, r.y + r.h / 2, { size: 14, bold: true, color: COLORS.orangeDark });
}

export function pillButton(ctx: CanvasRenderingContext2D, r: Rect, label: string, primary = true): void {
  fillRound(ctx, { ...r, y: r.y + 3 }, r.h / 2, primary ? COLORS.orangeDark : COLORS.shadow);
  fillRound(ctx, r, r.h / 2, primary ? COLORS.orange : COLORS.paper);
  text(ctx, label, r.x + r.w / 2, r.y + r.h / 2, { size: 15, bold: true, color: primary ? '#fff' : COLORS.ink });
}

/** 按宽度把一段文字拆成多行（中文逐字换行，英文和数字不在中间断开） */
export function wrapText(ctx: CanvasRenderingContext2D, str: string, maxWidth: number, s: TextStyle = {}): string[] {
  ctx.font = `${s.bold ? '600 ' : ''}${s.size ?? 15}px ${FONT}`;
  const tokens = str.match(/[A-Za-z0-9.+%]+|./gu) ?? [];
  const lines: string[] = [];
  let line = '';
  for (const t of tokens) {
    // 句号、逗号、右括号等不放在行首：宁可这一行略长一点
    const noLineStart = /^[。，、；：！？）」』”’…]/.test(t);
    if (line && !noLineStart && ctx.measureText(line + t).width > maxWidth) {
      lines.push(line);
      line = t.trimStart();
    } else {
      line += t;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** 画一段会自动换行的文字，返回画完后的 y（下一段从这里开始） */
export function paragraph(
  ctx: CanvasRenderingContext2D,
  str: string,
  x: number,
  y: number,
  maxWidth: number,
  s: TextStyle & { lineHeight?: number } = {},
): number {
  const lh = s.lineHeight ?? (s.size ?? 15) * 1.55;
  for (const line of wrapText(ctx, str, maxWidth, s)) {
    text(ctx, line, x, y + lh / 2, { ...s, align: s.align ?? 'left' });
    y += lh;
  }
  return y;
}
