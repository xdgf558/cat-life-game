import type { RoomId, SceneLight, Season } from '../../core';
import type { Rect } from '../ui/draw';

/**
 * 四季氛围轻粒子（长线留存开发包 PR D）：只用代码画，不要图。
 * 客厅只在窗户里飘、阳台只在右边敞开的那一块飘（都裁在开口里）；每帧按时间算位置，不存状态。
 * - 春天白天：几片淡粉樱花瓣
 * - 夏天夜里：几颗暖黄萤火虫
 * - 秋天白天：几片金黄银杏叶
 * - 冬天下雨：雨换成轻飘的雪花
 * - 节日（圣诞）期间：不管晴雨昼夜都飘雪，每三颗里有一颗换成原地一闪一闪的暖金小星星（总数不变）
 */

export type ParticleKind = 'petal' | 'firefly' | 'leaf' | 'snow' | 'xmas';

/** 节日期间窗边的粒子（盖过四季粒子）；没有节日时按季节 */
export function windowParticleKind(festivalOn: boolean, season: Season, light: SceneLight): ParticleKind | null {
  return festivalOn ? 'xmas' : seasonParticleKind(season, light);
}

/** 节日粒子里第 i 颗是不是小星星 */
export function isXmasStar(i: number): boolean {
  return i % 3 === 2;
}

export function seasonParticleKind(season: Season, light: SceneLight): ParticleKind | null {
  if (season === 'spring' && light === 'day') return 'petal';
  if (season === 'summer' && light === 'night') return 'firefly';
  if (season === 'autumn' && light === 'day') return 'leaf';
  if (season === 'winter' && light === 'rain') return 'snow';
  return null;
}

/** 在背景图上的区域（按背景图宽高的比例）；clip：裁在区域里（客厅的窗户） */
const AREAS: Partial<Record<RoomId, { x: number; y: number; w: number; h: number; count: number; clip: boolean }>> = {
  livingroom: { x: 0, y: 0.21, w: 0.255, h: 0.25, count: 6, clip: true },
  // 阳台：只在右边敞开那一块里面的天空和树：木檐下沿以下、栏杆和挂着的花盆以上，裁在这块里
  // （开口上沿、栏杆随透视倾斜，取开口内部保守的一块，不盖住木檐和花盆，PR #58 复审）
  balcony: { x: 0.74, y: 0.24, w: 0.25, h: 0.145, count: 6, clip: true },
};

/** 落下一趟的时长（毫秒） */
const PERIOD: Record<ParticleKind, number> = { petal: 9000, firefly: 6000, leaf: 8000, snow: 7000, xmas: 7000 };

export interface Particle {
  x: number;
  y: number;
  /** 大小（屏幕像素） */
  size: number;
  angle: number;
  alpha: number;
}

/** 每颗粒子固定的随机数（只看编号） */
function rand(i: number, salt: number): number {
  const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** 这一帧每颗粒子的位置；房间不飘或没有这一季的粒子时返回空 */
export function seasonParticles(room: RoomId, frame: Rect, kind: ParticleKind | null, now: number): { area: Rect; clip: boolean; list: Particle[] } | null {
  const a = AREAS[room];
  if (!a || !kind) return null;
  const area = { x: frame.x + frame.w * a.x, y: frame.y + frame.h * a.y, w: frame.w * a.w, h: frame.h * a.h };
  const list: Particle[] = [];
  for (let i = 0; i < a.count; i++) {
    const period = PERIOD[kind] * (0.8 + 0.4 * rand(i, 1));
    const t = ((now / period) + rand(i, 2)) % 1;
    const phase = rand(i, 3) * Math.PI * 2;
    if (kind === 'xmas' && isXmasStar(i)) {
      // 小星星：停在窗户上半部分，轻轻一闪一闪
      list.push({
        x: area.x + area.w * (0.15 + 0.7 * rand(i, 4)),
        y: area.y + area.h * (0.12 + 0.45 * rand(i, 5)),
        size: frame.w * 0.007,
        angle: 0,
        alpha: 0.35 + 0.65 * Math.max(0, Math.sin(t * Math.PI * 2 * 2 + phase)),
      });
      continue;
    }
    if (kind === 'firefly') {
      // 萤火虫：在区域里慢慢绕圈，一明一暗
      const cx = area.x + area.w * (0.15 + 0.7 * rand(i, 4));
      const cy = area.y + area.h * (0.25 + 0.6 * rand(i, 5));
      list.push({
        x: cx + Math.sin(t * Math.PI * 2 + phase) * area.w * 0.08,
        y: cy + Math.cos(t * Math.PI * 4 + phase) * area.h * 0.05,
        size: frame.w * 0.005,
        angle: 0,
        alpha: 0.25 + 0.75 * Math.max(0, Math.sin(t * Math.PI * 2 * 1.5 + phase)),
      });
      continue;
    }
    // 花瓣、落叶、雪花：从上往下飘，左右轻轻摆；花瓣和叶子顺着风往左偏一点
    const snowy = kind === 'snow' || kind === 'xmas';
    const drift = snowy ? 0.04 : 0.18;
    const sway = snowy ? 0.03 : 0.05;
    const x0 = area.x + area.w * (0.1 + 0.9 * rand(i, 4));
    const fade = Math.min(1, t / 0.12, (1 - t) / 0.12);
    const base = snowy ? 0.004 + 0.003 * rand(i, 6) : kind === 'leaf' ? 0.014 : 0.012;
    list.push({
      x: x0 - area.w * drift * t + Math.sin(t * Math.PI * 3 + phase) * area.w * sway,
      y: area.y - area.h * 0.05 + area.h * 1.1 * t,
      size: frame.w * base,
      angle: phase + t * Math.PI * 2 * (kind === 'leaf' ? 1.2 : 0.8),
      alpha: Math.max(0, fade) * (snowy ? 0.9 : 0.8),
    });
  }
  return { area, clip: a.clip, list };
}

function petal(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.fillStyle = '#f7c3cf';
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.7, s * 0.7, 0, s);
  ctx.bezierCurveTo(-s * 0.7, s * 0.7, -s * 0.9, -s * 0.6, 0, -s);
  ctx.fill();
}

function leaf(ctx: CanvasRenderingContext2D, s: number): void {
  // 银杏叶：一把小扇子加一根叶柄
  ctx.fillStyle = '#f0c24f';
  ctx.beginPath();
  ctx.moveTo(0, s * 0.5);
  ctx.arc(0, s * 0.5, s, -Math.PI * 0.85, -Math.PI * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#c9952f';
  ctx.lineWidth = Math.max(0.6, s * 0.12);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.5);
  ctx.lineTo(0, s * 1.1);
  ctx.stroke();
}

export function drawSeasonParticles(ctx: CanvasRenderingContext2D, room: RoomId, frame: Rect, kind: ParticleKind | null, now: number): void {
  const p = seasonParticles(room, frame, kind, now);
  if (!p) return;
  ctx.save();
  if (p.clip) {
    ctx.beginPath();
    ctx.rect(p.area.x, p.area.y, p.area.w, p.area.h);
    ctx.clip();
  }
  p.list.forEach((q, i) => {
    if (q.alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = q.alpha;
    ctx.translate(q.x, q.y);
    if (kind === 'firefly') {
      ctx.fillStyle = 'rgba(255, 226, 120, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, q.size * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff2a8';
      ctx.beginPath();
      ctx.arc(0, 0, q.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'xmas' && isXmasStar(i)) {
      sparkle(ctx, q.size);
    } else if (kind === 'snow' || kind === 'xmas') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, q.size, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.rotate(q.angle);
      if (kind === 'petal') petal(ctx, q.size);
      else leaf(ctx, q.size);
    }
    ctx.restore();
  });
  ctx.restore();
}

/** 暖金小星星：四角星芒加一圈淡光 */
function sparkle(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.fillStyle = 'rgba(255, 214, 120, 0.3)';
  ctx.beginPath();
  ctx.arc(0, 0, s * 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd98a';
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.5);
  ctx.quadraticCurveTo(0, 0, s * 1.5, 0);
  ctx.quadraticCurveTo(0, 0, 0, s * 1.5);
  ctx.quadraticCurveTo(0, 0, -s * 1.5, 0);
  ctx.quadraticCurveTo(0, 0, 0, -s * 1.5);
  ctx.fill();
}
