import type { IDisplay, ImageLike } from '../../platform/types';
import { AGE_RATING, HEALTH_ADVICE, PRIVACY_LINES } from '../compliance';
import { clamp01 } from '../ui/anim';
import { COLORS, drawContain, fillRound, FONT, overlaps, pillButton, text, wrapText, type Rect } from '../ui/draw';

/**
 * 启动封面（负责人 2026-11-27 的设计稿）：窗边小橘趴在摊开的日记本上，上面是手写标题，
 * 下面「翻开日记」按钮：加载时按钮位置是进度条「正在翻开日记… N%」，加载好变成按钮，点了才进游戏。
 * 左上角适龄提示、底部 4 句健康游戏忠告是提审要求，一直显示；「隐私说明」点开是一张说明卡。
 *
 * 背景（cover_bg）和标题（cover_title）在主包里最先加载；没到之前画奶油色底和文字标题。
 * 背景按屏幕铺满，上下位置让小橘和日记本（图里高度 35%～72%）落在标题和按钮之间。
 */

export const COVER_BG = 'cover_bg';
export const COVER_TITLE = 'cover_title';
/** 背景图里小橘和日记本的上下范围（按图高）：耳朵尖约 37.5%，日记本下沿约 72.5% */
const SUBJECT = { top: 0.375, bottom: 0.725 };
/** 小橘的下巴约在 53%：放不下整只猫和日记本时，至少保住耳朵到下巴 */
const FACE_BOTTOM = 0.53;
/** 封面背景原图的宽高（只用比例：构建时缩到 1080 宽，比例不变） */
export const COVER_SIZE = { width: 1242, height: 2688 };
/** 给小橘留的高度不到这么多时，「隐私说明」从按钮下面挪到左上角适龄提示下面 */
const SUBJECT_MIN = 110;
/** 标题图的宽高比（1983 × 793） */
const TITLE_RATIO = 793 / 1983;
const LINE_H = 20;
const BUTTON_H = 50;
const PRIVACY_H = 26;

export interface LoadingView {
  /** 0～1，画面上显示的进度（已经平滑过） */
  progress: number;
  /** 加载完了：显示「翻开日记」按钮 */
  ready: boolean;
  /** 手指按在按钮上 */
  pressed: boolean;
  /** 隐私说明卡开着：它的排版（打开时算好的）和往下拖了多少 */
  privacy: { layout: PrivacyLayout; scroll: number } | null;
  bg: ImageLike | undefined;
  title: ImageLike | undefined;
  now: number;
}

export function loadingLayout(display: IDisplay) {
  const { width: W, height: H, safeArea } = display;
  const badge = { x: 16, y: safeArea.top + 12, w: 48, h: 28 };
  const badgeBottom = badge.y + badge.h + 20;
  // 按钮一定要有（进游戏只能点它）。没有标题时小橘可以一直排到屏幕上沿（适龄提示在左上角，挡不着居中的小橘）
  const bw = Math.min(W - 64, 300);
  const top = safeArea.top + 12;
  // 健康游戏忠告：标题 + 4 行，最后一行离底部安全区 24。
  // 极矮的窗口（不放隐私入口也给小橘留不出 80 高）用紧凑排版：忠告行距 15、字小一号、离底 10，按钮矮一点，把地方让给小橘（PR #59 复审）
  const regularTop = H - safeArea.bottom - 24 - LINE_H * (HEALTH_ADVICE.length + 1);
  const compact = regularTop - 18 - BUTTON_H - top < 80;
  const lineH = compact ? 15 : LINE_H;
  const adviceTop = compact ? H - safeArea.bottom - 10 - lineH * (HEALTH_ADVICE.length + 1) : regularTop;
  const buttonH = compact ? 40 : BUTTON_H;
  const gap = compact ? 12 : 18;
  // 「隐私说明」放在按钮下面；给小橘留的高度不够时挪到左上角适龄提示下面那一列（和居中的小橘错开），一直能点开
  const showPrivacy = adviceTop - 22 - PRIVACY_H - 10 - buttonH - top >= SUBJECT_MIN;
  let privacy: Rect | null = showPrivacy ? { x: W / 2 - 50, y: adviceTop - 22 - PRIVACY_H, w: 100, h: PRIVACY_H } : null;
  const buttonBottom = privacy ? privacy.y - 10 : adviceTop - gap;
  const bh = Math.max(36, Math.min(buttonH, buttonBottom - 4));
  const button: Rect = { x: (W - bw) / 2, y: Math.max(4, buttonBottom - bh), w: bw, h: bh };
  const side = !showPrivacy;
  let sideBeside: Rect | null = null;
  if (side) {
    // 先放在「适龄提示」下面；那里碰到按钮（横着的矮窗口）就放在 8+ 标志右边同一行，按小橘的脸实际画在哪里避开（下面算好 focus 再定）
    const below = { x: badge.x - 4, y: badge.y + badge.h + 22, w: badge.w + 16, h: 26 };
    if (below.y + below.h <= button.y - 4) privacy = below;
    else sideBeside = { x: badge.x + badge.w + 8, y: badge.y + 1, w: 64, h: 26 };
  }
  // 标题：适龄提示下面；高度不超过屏幕的 11.5%，还要给小橘和日记本留出至少 120 高；放不下（或隐私入口挪到了左上）就不画
  const titleTop = badgeBottom;
  const maxTitleH = side ? 0 : Math.min(H * 0.115, button.y - 12 - 120 - titleTop);
  const tw = Math.min(W - 48, 330, maxTitleH / TITLE_RATIO);
  const title: Rect | null = tw >= 150 ? { x: (W - tw) / 2, y: titleTop, w: tw, h: tw * TITLE_RATIO } : null;
  // 小橘和日记本的中心对准标题和按钮之间（没有标题时从屏幕上沿算）
  const focusTop = title ? title.y + title.h : top;
  // floor：背景图至少要垫到按钮下沿（再往下是奶油色底，压着健康游戏忠告）；
  // tuck：标题图下半部是透明的，猫耳朵可以伸进去这么多（没有标题时贴着屏幕上沿，不能再往上）
  const focus = { top: focusTop, bottom: button.y, floor: button.y + button.h, tuck: title ? 24 : 0 };
  if (sideBeside && sideBeside.y + sideBeside.h <= button.y - 4) {
    // 8+ 右边的入口：只要不压小橘的脸（按背景实际的位置算，留 4 像素）就放；放不下时再试窄一点的
    const bg = coverRect(display, COVER_SIZE, focus);
    const face = { x: bg.x + bg.w * 0.36 - 4, y: bg.y + bg.h * SUBJECT.top - 4, w: bg.w * 0.28 + 8, h: bg.h * (FACE_BOTTOM - SUBJECT.top) + 8 };
    for (const w of [64, 56, 52]) {
      const r = { ...sideBeside, w };
      if (!overlaps(r, face) && r.x + r.w <= W - 8) {
        privacy = r;
        break;
      }
    }
  }
  return { badge, adviceTop, lineH, compact, privacy, privacySide: side, button, title, focus };
}

/**
 * 背景按宽高铺满屏幕，上下按小橘和日记本挪：
 * - 放得下时让它们落在标题和按钮之间、居中；
 * - 差一点放不下时先让整本日记本露在按钮上面，猫耳朵伸进标题图透明的下半部；
 * - 再放不下（方屏、横屏）就保住小橘的脸：耳朵贴着上沿，日记本可以压到按钮后面；
 * - 连脸都放不下（方形外屏、横着的矮窗口）就把背景缩小到脸正好放得下，两边和上面露出的地方画底色（drawLoading 里渐变接上）。
 * 铺满时上沿不露空、下沿至少垫到按钮下面，再往下露出的部分画奶油色
 */
export function coverRect(
  display: IDisplay, img: { width: number; height: number }, focus: { top: number; bottom: number; floor: number; tuck: number },
): Rect {
  const { width: W, height: H } = display;
  const cover = Math.max(W / img.width, H / img.height);
  const room = focus.bottom - 6 - (focus.top - 10 - focus.tuck);
  const faceFit = room / ((FACE_BOTTOM - SUBJECT.top) * img.height);
  // 脸放不下：缩小背景（不再铺满）；窗口小到按钮、忠告已经占满（连 24 高都留不出）就不缩了
  const s = room >= 24 ? Math.min(cover, faceFit) : cover;
  const w = img.width * s;
  const h = img.height * s;
  const minY = focus.top - 10 - SUBJECT.top * h;
  const maxY = focus.bottom - 6 - SUBJECT.bottom * h;
  const centered = (focus.top + focus.bottom) / 2 - ((SUBJECT.top + SUBJECT.bottom) / 2) * h;
  // 放得下整只猫和日记本：居中；差一点放不下：日记本下沿贴着按钮、耳朵伸进标题透明的下半部；
  // 再放不下：耳朵贴着能伸到的最上面（保脸），日记本压到按钮后面
  const y = minY <= maxY ? Math.min(maxY, Math.max(minY, centered)) : Math.max(maxY, minY - focus.tuck);
  if (s < cover) return { x: (W - w) / 2, y, w, h };
  return { x: (W - w) / 2, y: Math.min(0, Math.max(focus.floor - h, y)), w, h };
}

/** 按宽度缩小字号，最大 max；比 min 还小就返回 0（不画） */
export function fitSize(ctx: CanvasRenderingContext2D, str: string, maxW: number, max: number, min: number, bold = false): number {
  ctx.font = `${bold ? '600 ' : ''}100px ${FONT}`;
  const per100 = ctx.measureText(str).width || [...str].length * 100;
  const size = Math.min(max, Math.floor((maxW / per100) * 100));
  return size >= min ? size : 0;
}

export interface PrivacyLayout {
  box: Rect;
  close: Rect;
  /** 正文区：放不下时在这块里上下拖动，不会被「知道了」挡住 */
  text: Rect;
  size: number;
  lines: string[][];
  /** 正文总高；超出正文区多少（0 表示放得下，不用拖） */
  contentH: number;
  maxScroll: number;
}

/** 正文一行的行高和段间距 */
const lineH = (size: number) => size + 6;
const PARA_GAP = 8;
const PRIVACY_TITLE_H = 50;
const PRIVACY_FOOT_H = 64;

/**
 * 隐私说明卡：标题、5 段说明、「知道了」。字从 13 号缩到 11 号还放不下就停在 11 号、正文区可以上下拖。
 * 和窗口、安全区、固定文案有关，App 在打开时（和窗口变了时）算一次，画和点都用这一份
 */
export function privacyLayout(ctx: CanvasRenderingContext2D, display: IDisplay): PrivacyLayout {
  const { width: W, height: H, safeArea } = display;
  const w = Math.min(W - 32, 360);
  const top = safeArea.top + 12;
  const avail = Math.max(PRIVACY_TITLE_H + PRIVACY_FOOT_H + 40, H - safeArea.bottom - 12 - top);
  const measure = (size: number) => {
    const lines = PRIVACY_LINES.map((p) => wrapText(ctx, p, w - 36, { size }));
    return { size, lines, contentH: lines.reduce((a, l) => a + l.length * lineH(size) + PARA_GAP, 0) - PARA_GAP };
  };
  let m = measure(13);
  for (let size = 12; size >= 11 && PRIVACY_TITLE_H + m.contentH + PRIVACY_FOOT_H > avail; size--) m = measure(size);
  const h = Math.min(avail, PRIVACY_TITLE_H + m.contentH + PRIVACY_FOOT_H);
  const box = { x: (W - w) / 2, y: top + Math.max(0, (avail - h) / 2), w, h };
  const text = { x: box.x + 18, y: box.y + PRIVACY_TITLE_H, w: w - 36, h: h - PRIVACY_TITLE_H - PRIVACY_FOOT_H };
  const close = { x: W / 2 - 60, y: box.y + box.h - 56, w: 120, h: 42 };
  return { box, close, text, size: m.size, lines: m.lines, contentH: m.contentH, maxScroll: Math.max(0, m.contentH - text.h) };
}

export function drawLoading(ctx: CanvasRenderingContext2D, display: IDisplay, view: LoadingView): void {
  const { width: W, height: H } = display;
  const L = loadingLayout(display);
  ctx.fillStyle = COLORS.cream;
  ctx.fillRect(0, 0, W, H);
  if (view.bg) {
    const r = coverRect(display, view.bg, L.focus);
    drawContain(ctx, view.bg, r);
    // 背景缩小过、两边或上面露出底色：在图的边上渐变接上，看不出边
    edgeFade(ctx, r, W);
    // 背景往上挪过、底下露出奶油色：在图的下沿渐变接上，看不出边
    const bottom = r.y + r.h;
    if (bottom < H) {
      const g = ctx.createLinearGradient?.(0, bottom - 48, 0, bottom);
      if (g) {
        g.addColorStop(0, 'rgba(253, 246, 236, 0)');
        g.addColorStop(1, COLORS.cream);
        ctx.fillStyle = g;
        ctx.fillRect(0, bottom - 48, W, 48);
      }
      ctx.fillStyle = COLORS.cream;
      ctx.fillRect(0, bottom, W, H - bottom);
    }
  }

  // 隐私说明、忠告压在桌面和地板上：从按钮中线往下铺一层渐浓的奶油色，字看得清（不刷白上面的日记本）
  const fadeTop = L.button.y + L.button.h / 2;
  const grad = ctx.createLinearGradient?.(0, fadeTop, 0, H);
  if (grad) {
    grad.addColorStop(0, 'rgba(253, 246, 236, 0)');
    grad.addColorStop(0.35, 'rgba(253, 246, 236, 0.78)');
    grad.addColorStop(1, 'rgba(253, 246, 236, 0.94)');
    ctx.fillStyle = grad;
  } else ctx.fillStyle = 'rgba(253, 246, 236, 0.85)';
  ctx.fillRect(0, fadeTop, W, H - fadeTop);

  // 标题：图到了画图，没到先写字
  if (L.title) {
    if (view.title) drawContain(ctx, view.title, L.title);
    else {
      const size = fitSize(ctx, '养猫日记本', L.title.w, 34, 16, true);
      if (size) text(ctx, '养猫日记本', W / 2, L.title.y + L.title.h * 0.4, { size, bold: true, color: '#6b3f24' });
      text(ctx, '和小橘的每一天', W / 2, L.title.y + L.title.h * 0.82, { size: 13, color: COLORS.inkSoft });
    }
  }

  drawButton(ctx, L.button, view);
  if (L.privacy) {
    // 左上角那一列的是小一号的字（给居中的小橘让地方）
    const p = L.privacy;
    const size = L.privacySide ? 12 : 14;
    if (L.privacySide) fillRound(ctx, p, 8, 'rgba(255, 250, 242, 0.8)');
    text(ctx, '隐私说明', p.x + p.w / 2, p.y + p.h / 2, { size, bold: true, color: '#6b3f24' });
    ctx.fillStyle = '#6b3f24';
    ctx.fillRect(p.x + p.w / 2 - size * 2, p.y + p.h / 2 + size * 0.7, size * 4, 1.2);
  }

  // 左上角：适龄提示标志
  const badge = L.badge;
  fillRound(ctx, badge, 6, AGE_RATING.color);
  text(ctx, `${AGE_RATING.age}+`, badge.x + badge.w / 2, badge.y + badge.h / 2, { size: 15, bold: true, color: '#fff' });
  text(ctx, '适龄提示', badge.x + badge.w / 2, badge.y + badge.h + 12, { size: 11, color: COLORS.inkSoft });

  // 底部：健康游戏忠告
  let y = L.adviceTop;
  text(ctx, '健康游戏忠告', W / 2, y, { size: L.compact ? 12 : 13, bold: true, color: COLORS.inkSoft });
  for (const line of HEALTH_ADVICE) {
    y += L.lineH;
    text(ctx, line, W / 2, y, { size: L.compact ? 11 : 12, color: COLORS.inkSoft });
  }

  if (view.privacy) drawPrivacy(ctx, display, view.privacy.layout, view.privacy.scroll);
}

/** 加载中：浅色胶囊里一条橙色进度和「正在翻开日记… N%」；加载好：橙色「翻开日记」按钮，左边一个小爪印，轻轻呼吸 */
function drawButton(ctx: CanvasRenderingContext2D, r: Rect, view: LoadingView): void {
  const radius = r.h / 2;
  if (!view.ready) {
    fillRound(ctx, r, radius, 'rgba(255, 250, 242, 0.92)');
    const p = clamp01(view.progress);
    if (p > 0) {
      const w = Math.max(r.h, r.w * p);
      fillRound(ctx, { x: r.x, y: r.y, w, h: r.h }, radius, 'rgba(240, 140, 64, 0.35)');
    }
    // 向下取整：只有真的走满才显示 100%
    text(ctx, `正在翻开日记… ${Math.floor(p * 100)}%`, r.x + r.w / 2, r.y + r.h / 2, { size: 15, bold: true, color: '#8a5432' });
    return;
  }
  const breath = view.pressed ? 0 : (Math.sin(view.now / 600) + 1) / 2;
  const grow = 2 * breath;
  const b = { x: r.x - grow, y: r.y - grow / 2, w: r.w + grow * 2, h: r.h + grow };
  fillRound(ctx, { ...b, y: b.y + 4 }, radius, '#c25e22');
  fillRound(ctx, view.pressed ? { ...b, y: b.y + 2 } : b, radius, view.pressed ? '#d86a28' : COLORS.orange);
  const size = Math.min(24, r.h * 0.46);
  const cy = b.y + b.h / 2 + (view.pressed ? 2 : 0);
  ctx.font = `600 ${size}px ${FONT}`;
  const tw = ctx.measureText('翻开日记').width || size * 4;
  const pawSize = size * 1.1;
  const total = pawSize + 12 + tw;
  const x0 = b.x + (b.w - total) / 2;
  paw(ctx, x0 + pawSize / 2, cy, pawSize, '#fff5e6', 1);
  text(ctx, '翻开日记', x0 + pawSize + 12, cy, { size, bold: true, color: '#fff8ee', align: 'left' });
}

function drawPrivacy(ctx: CanvasRenderingContext2D, display: IDisplay, P: PrivacyLayout, scroll: number): void {
  const { width: W, height: H } = display;
  ctx.fillStyle = 'rgba(40, 25, 15, 0.55)';
  ctx.fillRect(0, 0, W, H);
  fillRound(ctx, P.box, 16, COLORS.paper);
  text(ctx, '隐私说明', W / 2, P.box.y + 30, { size: 17, bold: true });
  // 正文裁在正文区里，按拖动的距离往上挪
  const off = Math.max(0, Math.min(P.maxScroll, scroll));
  ctx.save();
  ctx.beginPath();
  ctx.rect(P.text.x - 2, P.text.y, P.text.w + 4, P.text.h);
  ctx.clip();
  let y = P.text.y - off;
  for (const para of P.lines) {
    for (const line of para) {
      if (y + lineH(P.size) > P.text.y - 2 && y < P.text.y + P.text.h + 2) {
        text(ctx, line, P.text.x, y + lineH(P.size) / 2, { size: P.size, color: '#5e4636', align: 'left' });
      }
      y += lineH(P.size);
    }
    y += PARA_GAP;
  }
  ctx.restore();
  // 放不下时右边一条细滚动条，提示还能往下拖
  if (P.maxScroll > 0) {
    const barH = Math.max(24, P.text.h * P.text.h / P.contentH);
    const barY = P.text.y + (P.text.h - barH) * (off / P.maxScroll);
    fillRound(ctx, { x: P.box.x + P.box.w - 8, y: barY, w: 3, h: barH }, 1.5, 'rgba(104, 74, 55, 0.35)');
  }
  pillButton(ctx, P.close, '知道了');
}

/** 背景没铺满时，在图露出的左右、上边各画一道底色渐变，接上奶油色底 */
function edgeFade(ctx: CanvasRenderingContext2D, r: Rect, W: number): void {
  const F = 36;
  const band = (x0: number, y0: number, x1: number, y1: number, rect: Rect) => {
    const g = ctx.createLinearGradient?.(x0, y0, x1, y1);
    if (!g) return;
    g.addColorStop(0, COLORS.cream);
    g.addColorStop(1, 'rgba(246, 234, 216, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  };
  if (r.x > 0) {
    band(r.x, 0, r.x + F, 0, { x: r.x, y: r.y, w: F, h: r.h });
    band(r.x + r.w, 0, r.x + r.w - F, 0, { x: r.x + r.w - F, y: r.y, w: F, h: r.h });
  }
  if (r.y > 0) band(0, r.y, 0, r.y + F, { x: Math.max(0, r.x), y: r.y, w: Math.min(W, r.w), h: F });
}

/** 一个猫爪印：掌垫 + 4 个趾垫，size 是整体宽高 */
function paw(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string, alpha: number): void {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (ctx.ellipse) ctx.ellipse(cx, cy + size * 0.15, size * 0.19, size * 0.16, 0, 0, Math.PI * 2);
  else ctx.arc(cx, cy + size * 0.15, size * 0.175, 0, Math.PI * 2);
  ctx.fill();
  for (const [dx, dy] of [[-0.233, -0.083], [-0.083, -0.225], [0.083, -0.225], [0.233, -0.083]] as const) {
    ctx.beginPath();
    ctx.arc(cx + dx * size, cy + dy * size, size * 0.083, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
