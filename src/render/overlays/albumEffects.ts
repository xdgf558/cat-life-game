import type { AlbumTier } from '../../core';
import type { Rect } from '../ui/draw';

/**
 * 珍藏照片卡片上的动效，全部用程序画（不需要额外美术，也不用渐变，测试的假画布也能跑）：
 * - 珍贵：银色描边，一道斜向流光几秒扫过一次
 * - 梦幻：金色描边，四周星点轮流闪，细小的光粒从照片下方往上飘
 * 照片格子里的缩略图不画这些，只在打开照片时画。
 */
export const SHIMMER_MS = 2600;
const PARTICLES = 14;
const PARTICLE_MS = 4200;

export function drawAlbumFrame(ctx: CanvasRenderingContext2D, tier: AlbumTier, img: Rect, t: number): void {
  if (tier === 'cozy') return;
  if (tier === 'season') {
    shimmer(ctx, img, t);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#b9c6d3';
    ctx.strokeRect(img.x - 1.5, img.y - 1.5, img.w + 3, img.h + 3);
    return;
  }
  particles(ctx, img, t);
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(242, 193, 78, 0.35)';
  ctx.strokeRect(img.x - 3.5, img.y - 3.5, img.w + 7, img.h + 7);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#e6b94f';
  ctx.strokeRect(img.x - 1.5, img.y - 1.5, img.w + 3, img.h + 3);
  twinkles(ctx, img, t);
}

/** 一道斜向高光从左上扫到右下，扫完停一会儿 */
function shimmer(ctx: CanvasRenderingContext2D, img: Rect, t: number): void {
  const p = (t % SHIMMER_MS) / SHIMMER_MS;
  if (p > 0.6) return;
  const k = p / 0.6;
  const band = img.w * 0.16;
  const cx = img.x - img.w * 0.3 + k * img.w * 1.6;
  ctx.save();
  ctx.beginPath();
  ctx.rect(img.x, img.y, img.w, img.h);
  ctx.clip();
  for (const [w, alpha] of [[band, 0.16], [band * 0.55, 0.22]] as const) {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 + img.h * 0.4, img.y);
    ctx.lineTo(cx + w / 2 + img.h * 0.4, img.y);
    ctx.lineTo(cx + w / 2 - img.h * 0.4, img.y + img.h);
    ctx.lineTo(cx - w / 2 - img.h * 0.4, img.y + img.h);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.fill();
  }
  ctx.restore();
}

/** 光粒：位置由编号决定，循环往上飘，接近顶部时淡出 */
function particles(ctx: CanvasRenderingContext2D, img: Rect, t: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(img.x, img.y, img.w, img.h);
  ctx.clip();
  for (let i = 0; i < PARTICLES; i++) {
    const phase = (i * 0.618) % 1;
    const speed = 0.7 + ((i * 0.37) % 0.6);
    const k = (t / PARTICLE_MS * speed + phase) % 1;
    const x = img.x + ((i * 0.293 + 0.11) % 1) * img.w + Math.sin((t / 900) + i) * 6;
    const y = img.y + img.h * (1 - k);
    const alpha = Math.min(1, k * 4) * (1 - k) * 0.9;
    ctx.beginPath();
    ctx.arc(x, y, 1.4 + (i % 3) * 0.8, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 240, 190, ${alpha})`;
    ctx.fill();
  }
  ctx.restore();
}

/** 边框四角和四边中点外面的小四角星，一颗颗轮流闪 */
function twinkles(ctx: CanvasRenderingContext2D, img: Rect, t: number): void {
  const pts = [
    [img.x - 6, img.y - 6], [img.x + img.w / 2, img.y - 8], [img.x + img.w + 6, img.y - 6],
    [img.x + img.w + 8, img.y + img.h / 2], [img.x + img.w + 6, img.y + img.h + 6],
    [img.x + img.w / 2, img.y + img.h + 8], [img.x - 6, img.y + img.h + 6], [img.x - 8, img.y + img.h / 2],
  ];
  pts.forEach(([x, y], i) => {
    const a = Math.max(0, Math.sin(t / 380 + i * 1.7));
    if (a < 0.05) return;
    const s = 3 + a * 5;
    ctx.beginPath();
    ctx.moveTo(x!, y! - s);
    ctx.lineTo(x! + s * 0.28, y! - s * 0.28);
    ctx.lineTo(x! + s, y!);
    ctx.lineTo(x! + s * 0.28, y! + s * 0.28);
    ctx.lineTo(x!, y! + s);
    ctx.lineTo(x! - s * 0.28, y! + s * 0.28);
    ctx.lineTo(x! - s, y!);
    ctx.lineTo(x! - s * 0.28, y! - s * 0.28);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 226, 140, ${a})`;
    ctx.fill();
  });
}

/** 第一次拍到梦幻照片：先暗场，金光从中间一圈圈扩散开，再出照片 */
export const DREAM_INTRO_MS = 1000;

export function drawDreamIntro(ctx: CanvasRenderingContext2D, w: number, h: number, age: number): void {
  const k = Math.min(1, age / DREAM_INTRO_MS);
  ctx.fillStyle = `rgba(14, 10, 34, ${0.78 * Math.min(1, age / 200)})`;
  ctx.fillRect(0, 0, w, h);
  const maxR = Math.hypot(w, h) / 2;
  for (let ring = 5; ring >= 1; ring--) {
    const r = maxR * k * (ring / 5);
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.max(1, r), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 214, 120, ${0.1 * (1 - k * 0.6)})`;
    ctx.fill();
  }
  // 中心一点亮光
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 6 + 30 * Math.sin(k * Math.PI), 0, Math.PI * 2);
  ctx.fillStyle = `rgba(255, 246, 214, ${0.9 * (1 - k)})`;
  ctx.fill();
}
