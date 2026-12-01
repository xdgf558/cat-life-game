import type { CatStage, ItemId } from '../core';
import type { Images } from './images';
import { drawItemIcon } from './itemIcon';
import { clamp01, easeInOut, easeOut, easeOutBack, lerp } from './ui/anim';
import type { Point, Rect } from './ui/draw';

/** 喂食 / 逗玩动画启动时记下的道具信息：什么东西、从底部哪一格飞出来、落在猫哪一侧 */
export interface CareAnimData {
  item: ItemId;
  from: Point;
  /** +1 在猫右侧互动，-1 在猫左侧互动（贴近屏幕右边时自动换到左侧） */
  side: 1 | -1;
  /**
   * 喂食开始时是否已就绪走路立绘（true 用 walk、false 沿用端坐 idle）。
   * 整顿饭锁死开始时的姿势与摆碗锚点，避免进食中途分包到达导致已落地的碗跳位。
   */
  eatUseWalk?: boolean;
  /**
   * 互动开始时小橘实际显示的成长阶段（kitten / junior / adult）。
   * 整段进食或逗玩动画期间锁死立绘阶段与尺寸，避免中途 growth 分包下载完成导致小橘突然变大、饭碗或玩具跳位。
   */
  catStage?: CatStage;
}

/** 逗玩按玩具材质分 5 种演出风格 */
export type PlayStyle = 'ball' | 'teaser' | 'cuddle' | 'scratch' | 'garden';

/** 猫咪本帧的身体形变（以脚底为锚点：位移、挤压拉伸、倾斜角） */
export interface CatBodyMotion {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rot: number;
}

export const IDENTITY_MOTION: CatBodyMotion = { dx: 0, dy: 0, scaleX: 1, scaleY: 1, rot: 0 };

/** 480×480 立绘里猫脚底实际贴地的位置（距矩形底边约 16% 的留白） */
const FLOOR_INSET = 0.16;
/** play 立绘（朝右）伸出的前爪中心，在以脚底为原点的局部比例坐标 */
const PLAY_PAW_U = 0.27;
const PLAY_PAW_V = -0.55;
/** walk 立绘（朝右，小橘三阶段与雪球一致）嘴部位置，用于把俯身咬下对齐到食物上缘 */
export const EAT_MOUTH_U = 0.36;
export const EAT_MOUTH_V = -0.58;
/** 分包未下载完退回端坐立绘（cat_idle / cat_xueqiu_idle，正面居中）时的嘴部位置 */
export const EAT_IDLE_MOUTH_U = 0.01;
export const EAT_IDLE_MOUTH_V = -0.6;

/** 根据道具决定逗玩演出方式 */
export function playStyleOf(item?: ItemId): PlayStyle {
  switch (item) {
    case 'cloth_4': return 'teaser';
    case 'cloth_5': return 'cuddle';
    case 'wood_4':
    case 'wood_5': return 'scratch';
    case 'garden_3':
    case 'garden_4':
    case 'garden_5': return 'garden';
    default: return 'ball';
  }
}

/** 根据猫的站位决定道具落在哪一侧：靠右站的猫（如雪球）道具落在左边，避免贴出画外 */
export function interactSide(feetX: number, displayW: number): 1 | -1 {
  return feetX > displayW * 0.55 ? -1 : 1;
}

/**
 * 喂食互动立绘：原本的 eat 立绘自带一整碗满猫饭，和飞出来的道具叠在一起会出现两个碗。
 * 有道具演出时改为不含饭碗的立绘：前 82% 沿用本餐开始时锁定的 walk 或 idle 低头吃，吃完切 happy 满足一笑。
 */
export function eatInteractPose(p: number, data?: CareAnimData): 'eat' | 'walk' | 'idle' | 'happy' {
  if (!data) return 'eat';
  if (clamp01(p) >= 0.82) return 'happy';
  return data.eatUseWalk === false ? 'idle' : 'walk';
}

/** 逗玩互动立绘：全程保持 play 姿势，不在中途切换其他立绘以免轮廓与头位跳变 */
export function playInteractPose(_p: number, _data?: CareAnimData): 'play' {
  return 'play';
}

/**
 * 互动立绘是否需要水平翻转（walk / play 原图均朝右）：
 * - 吃东西前 82% 用 walk 时朝向食物（side < 0 时翻转朝左）；退回正面端坐或吃完切 happy 不翻转；
 * - 逗玩全程（含逗猫棒）面向道具所在侧（side < 0 时翻转朝左），中途不翻面也不换图，彻底消除换边跳位。
 */
export function catInteractFlip(kind: 'eat' | 'play', p: number, data?: CareAnimData, usingWalk = data?.eatUseWalk !== false): boolean {
  if (!data) return false;
  const t = clamp01(p);
  if (kind === 'eat') return t < 0.82 && usingWalk && data.side < 0;
  return data.side < 0;
}

/**
 * 计算猫在吃东西或玩玩具这一帧的身体运动（以脚底为锚点）：
 * 吃东西：前探低头 → 三口咬合咀嚼（带挤压拉伸）→ 吃完满足轻弹；
 * 玩玩具：按 5 种玩具风格做出蓄力压扁、弧线扑跳、抱枕蹭蹭、抓挠发力或闻薄荷摇摆。
 * 所有阶段边界均保持位置、转角与缩放连续，不出现相邻帧跳位。
 */
export function catInteractMotion(
  kind: 'eat' | 'play',
  p: number,
  r: Rect,
  data?: CareAnimData,
): CatBodyMotion {
  const t = clamp01(p);
  if (kind === 'eat') return eatMotion(t, r, data?.side ?? 1);
  // 没有传入道具（如直接触发 play）时在原地两连跳（0.25、0.75 达最高点），不凭空向不存在的道具侧移
  if (!data) {
    const hop = Math.abs(Math.sin(t * Math.PI * 2));
    return { dx: 0, dy: -hop * r.h * 0.18, scaleX: 1 - 0.06 * hop, scaleY: 1 + 0.08 * hop, rot: 0 };
  }
  return playMotion(playStyleOf(data.item), t, r, data.side, data.item === 'wood_5');
}

function eatMotion(t: number, r: Rect, side: 1 | -1): CatBodyMotion {
  // 0~0.18：食物抛落，猫迎过去低头悬在饭碗上方准备开吃
  if (t < 0.18) {
    const u = easeOut(t / 0.18);
    return {
      dx: 0,
      dy: 0,
      scaleX: 1 + 0.02 * Math.sin(u * Math.PI),
      scaleY: 1 - 0.02 * Math.sin(u * Math.PI),
      rot: side * 0.26 * u,
    };
  }
  // 0.18~0.82：悬在碗边三口啃咬（余弦钟形缓入缓出，咬下最深时总俯角 0.50 弧度准确落到食物上缘），末口自然回正到 rot=0
  if (t < 0.82) {
    const span = (t - 0.18) / 0.64;
    const local = span * 3;
    const u = local - Math.floor(local);
    // 平滑钟形（起止斜率为 0，u=0.28 达峰值 1.0）：既消除顿挫，又在食物上缘有自然停留感
    const bite = u < 0.56 ? (1 - Math.cos((u / 0.56) * Math.PI * 2)) / 2 : 0;
    const chew = u >= 0.56 ? Math.sin(((u - 0.56) / 0.44) * Math.PI * 2) * 0.35 : 0;
    // 最后 15% 内把基础俯角平缓收回到 0，便于 0.82 切到 happy 姿势时平滑衔接
    const baseBow = span > 0.85 ? 1 - easeInOut((span - 0.85) / 0.15) : 1;
    return {
      dx: -side * r.w * 0.04 * bite,
      dy: r.h * 0.03 * bite,
      scaleX: 1 + 0.06 * bite - 0.02 * chew,
      scaleY: 1 - 0.14 * bite + 0.025 * chew,
      rot: side * (0.26 * baseBow + 0.24 * bite - 0.02 * chew),
    };
  }
  // 0.82~1.0：吃完切 happy 满足轻弹一下
  const u = (t - 0.82) / 0.18;
  const hop = Math.sin(u * Math.PI);
  return {
    dx: 0,
    dy: -hop * r.h * 0.055,
    scaleX: 1 - 0.04 * hop,
    scaleY: 1 + 0.05 * hop,
    rot: 0,
  };
}

function playMotion(style: PlayStyle, t: number, r: Rect, side: 1 | -1, isTower: boolean): CatBodyMotion {
  switch (style) {
    case 'ball': {
      // 0~0.16 伏低蓄力压扁，收尾平滑保持至起跳瞬间
      if (t < 0.16) {
        const u = easeInOut(t / 0.16);
        return { dx: -side * r.w * 0.04 * u, dy: 0, scaleX: 1 + 0.09 * u, scaleY: 1 - 0.11 * u, rot: -side * 0.05 * u };
      }
      // 0.16~0.56 第一扑：从蓄力态连续弹起，朝球弧线跃起拍击，落地微压扁
      if (t < 0.56) {
        const u = (t - 0.16) / 0.4;
        const arc = Math.sin(u * Math.PI);
        const takeoff = u < 0.22 ? 1 - easeOut(u / 0.22) : 0;
        const land = u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI) : 0;
        const lunge = u < 0.55 ? easeOut(u / 0.55) : 1 - 0.45 * easeInOut((u - 0.55) / 0.45);
        return {
          dx: side * r.w * (-0.04 + 0.2 * lunge),
          dy: -arc * r.h * 0.17,
          scaleX: 1 + 0.09 * takeoff - 0.07 * arc + 0.08 * land,
          scaleY: 1 - 0.11 * takeoff + 0.09 * arc - 0.09 * land,
          rot: side * (-0.05 * takeoff + 0.1 * arc - 0.03 * land),
        };
      }
      // 0.56~0.90 第二扑：从第一扑落点（dx = 0.07*r.w）连续再扑一次
      if (t < 0.9) {
        const u = (t - 0.56) / 0.34;
        const arc = Math.sin(u * Math.PI);
        const land = u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI) : 0;
        const lunge = u < 0.5 ? lerp(0.07, 0.18, easeOut(u / 0.5)) : lerp(0.18, 0.04, easeInOut((u - 0.5) / 0.5));
        return {
          dx: side * r.w * lunge,
          dy: -arc * r.h * 0.14,
          scaleX: 1 - 0.06 * arc + 0.07 * land,
          scaleY: 1 + 0.07 * arc - 0.08 * land,
          rot: side * 0.09 * arc,
        };
      }
      // 0.90~1.0 轻松回正
      const u = easeOut((t - 0.9) / 0.1);
      return { dx: side * r.w * 0.04 * (1 - u), dy: 0, scaleX: 1, scaleY: 1, rot: 0 };
    }

    case 'teaser': {
      // 0~0.18 抬头盯棒 + 压低蓄力
      if (t < 0.18) {
        const u = easeInOut(t / 0.18);
        return { dx: 0, dy: 0, scaleX: 1 + 0.08 * u, scaleY: 1 - 0.1 * u, rot: side * 0.04 * u };
      }
      // 0.18~0.54 第一扑：面向同侧轻跃拍棒（从蓄力态平滑起跳）
      if (t < 0.54) {
        const u = (t - 0.18) / 0.36;
        const arc = Math.sin(u * Math.PI);
        const takeoff = u < 0.22 ? 1 - easeOut(u / 0.22) : 0;
        const land = u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI) : 0;
        return {
          dx: side * r.w * 0.08 * arc,
          dy: -arc * r.h * 0.18,
          scaleX: 1 + 0.08 * takeoff - 0.06 * arc + 0.07 * land,
          scaleY: 1 - 0.1 * takeoff + 0.08 * arc - 0.08 * land,
          rot: side * (0.04 * takeoff + 0.08 * arc),
        };
      }
      // 0.54~0.90 第二扑：棒子挑得更高，猫不翻面顺势再蓄力跳得更高去拍，全程轮廓完全连续
      if (t < 0.9) {
        const u = (t - 0.54) / 0.36;
        const arc = Math.sin(u * Math.PI);
        const land = u > 0.8 ? Math.sin(((u - 0.8) / 0.2) * Math.PI) : 0;
        return {
          dx: side * r.w * 0.12 * arc,
          dy: -arc * r.h * 0.26,
          scaleX: 1 - 0.08 * arc + 0.07 * land,
          scaleY: 1 + 0.11 * arc - 0.08 * land,
          rot: side * 0.1 * arc,
        };
      }
      const u = (t - 0.9) / 0.1;
      const settle = Math.sin(u * Math.PI) * 0.04;
      return { dx: 0, dy: 0, scaleX: 1 + settle, scaleY: 1 - settle, rot: 0 };
    }

    case 'cuddle': {
      // 0~0.16 扑向抱枕（落定时回到无倾角、无压扁，与摇摆段起点连续）
      if (t < 0.16) {
        const u = t / 0.16;
        const arc = Math.sin(u * Math.PI);
        return {
          dx: side * r.w * 0.1 * easeOut(u),
          dy: -arc * r.h * 0.08,
          scaleX: 1 + 0.05 * arc,
          scaleY: 1 - 0.06 * arc,
          rot: side * 0.08 * arc,
        };
      }
      // 0.16~0.86 抱紧抱枕快乐左右打滚蹭蹭（sin(5π)=0，起止均为 0）
      if (t < 0.86) {
        const u = (t - 0.16) / 0.7;
        const rock = Math.sin(u * Math.PI * 5);
        const squash = Math.abs(rock);
        return {
          dx: side * r.w * 0.1 + rock * r.w * 0.045,
          dy: -squash * r.h * 0.03,
          scaleX: 1 + 0.06 * squash,
          scaleY: 1 - 0.06 * squash,
          rot: rock * 0.13,
        };
      }
      const u = easeOut((t - 0.86) / 0.14);
      return { dx: side * r.w * 0.1 * (1 - u), dy: -Math.sin(u * Math.PI) * r.h * 0.04, scaleX: 1, scaleY: 1, rot: 0 };
    }

    case 'scratch': {
      // 0~0.14 凑到猫抓板 / 爬架前（落定到 rot=0.05、无压扁，与抓挠段起点一致）
      if (t < 0.14) {
        const u = easeOut(t / 0.14);
        const dip = Math.sin(u * Math.PI);
        return { dx: side * r.w * 0.08 * u, dy: 0, scaleX: 1 + 0.04 * dip, scaleY: 1 - 0.04 * dip, rot: side * 0.05 * u };
      }
      // 爬架第 3 拍（[0.50, 0.68]，正好对齐 4 拍边界）穿插一次得意跳高
      if (isTower && t >= 0.5 && t < 0.68) {
        const u = (t - 0.5) / 0.18;
        const hop = Math.sin(u * Math.PI);
        return {
          dx: side * r.w * (0.08 + 0.08 * hop),
          dy: -hop * r.h * 0.22,
          scaleX: 1 - 0.06 * hop,
          scaleY: 1 + 0.08 * hop,
          rot: side * 0.05,
        };
      }
      // 0.14~0.86 抓挠发力节奏（4 下，每拍 0.18，边界处 swipe=0）
      if (t < 0.86) {
        const local = ((t - 0.14) / 0.72) * 4;
        const u = local - Math.floor(local);
        const swipe = Math.sin(u * Math.PI);
        return {
          dx: side * r.w * (0.08 + 0.045 * swipe),
          dy: -swipe * r.h * 0.025,
          scaleX: 1 + 0.06 * swipe,
          scaleY: 1 - 0.07 * swipe,
          rot: side * (0.05 + 0.08 * swipe),
        };
      }
      const u = easeOut((t - 0.86) / 0.14);
      return { dx: side * r.w * 0.08 * (1 - u), dy: 0, scaleX: 1, scaleY: 1, rot: side * 0.05 * (1 - u) };
    }

    case 'garden': {
      // 0~0.28 凑近嗅闻两下（u=1 时 sniff=0，基础前倾平滑收到 0）
      if (t < 0.28) {
        const u = t / 0.28;
        const sniff = Math.sin(u * Math.PI * 2);
        const approach = easeOut(u);
        return {
          dx: side * r.w * (0.06 * approach + 0.02 * Math.max(0, sniff)),
          dy: 0,
          scaleX: 1 + 0.03 * Math.abs(sniff),
          scaleY: 1 - 0.03 * Math.abs(sniff),
          rot: side * (0.06 * Math.sin(u * Math.PI) + 0.04 * sniff),
        };
      }
      // 0.28~0.88 闻到猫薄荷/香草后惬意摇摆：偶数半周期（4π）配首尾淡入淡出包络，边界处精确归零无跳位
      if (t < 0.88) {
        const u = (t - 0.28) / 0.6;
        const env = Math.min(1, u / 0.15, (1 - u) / 0.22);
        const sway = Math.sin(u * Math.PI * 4) * easeInOut(env);
        const bounce = Math.abs(sway);
        return {
          dx: side * r.w * 0.06 + sway * r.w * 0.05,
          dy: -bounce * r.h * 0.05,
          scaleX: 1 - 0.03 * bounce,
          scaleY: 1 + 0.04 * bounce,
          rot: sway * 0.15,
        };
      }
      const u = easeOut((t - 0.88) / 0.12);
      return { dx: side * r.w * 0.06 * (1 - u), dy: 0, scaleX: 1, scaleY: 1, rot: 0 };
    }
  }
  return IDENTITY_MOTION;
}

/** 把猫咪互动的位移、倾斜、挤压拉伸和水平翻转应用到当前坐标系（以脚底为原点） */
export function applyCatMotion(ctx: CanvasRenderingContext2D, feet: Point, m: CatBodyMotion, flip = false): void {
  ctx.translate(feet.x + m.dx, feet.y + m.dy);
  if (m.rot !== 0) ctx.rotate(m.rot);
  if (m.scaleX !== 1 || m.scaleY !== 1 || flip) ctx.scale(flip ? -m.scaleX : m.scaleX, m.scaleY);
}

/**
 * 与 drawCat / applyCatMotion 对应的正向映射（含可选外层按压 squish）：
 * 把以脚底为原点的局部比例点映射到画布坐标。
 */
export function mapCatPoint(localU: number, localV: number, r: Rect, m: CatBodyMotion, flip = false, squish = 0): Point {
  const fx = r.x + r.w / 2;
  const fy = r.y + r.h;
  const sx = (flip ? -localU : localU) * r.w * m.scaleX;
  const sy = localV * r.h * m.scaleY;
  const c = Math.cos(m.rot);
  const s = Math.sin(m.rot);
  let x = fx + m.dx + sx * c - sy * s;
  let y = fy + m.dy + sx * s + sy * c;
  if (squish !== 0) {
    x = fx + (x - fx) * (1 + squish * 0.7);
    y = fy + (y - fy) * (1 - squish);
  }
  return { x, y };
}

/**
 * 与 drawCat（外层按压 squish + 内层互动形变 applyCatMotion）严格互逆的点变换：
 * 先撤销外层按压缩放，再撤销内层平移/旋转/缩放，还原回原立绘 r 坐标系后交由 maskHit 判定。
 */
export function inverseCatPoint(p: Point, r: Rect, m: CatBodyMotion, squish = 0): Point {
  const fx = r.x + r.w / 2;
  const fy = r.y + r.h;
  let px = p.x;
  let py = p.y;
  if (squish !== 0) {
    px = fx + (px - fx) / (1 + squish * 0.7);
    py = fy + (py - fy) / (1 - squish);
  }
  if (m.dx === 0 && m.dy === 0 && m.rot === 0 && m.scaleX === 1 && m.scaleY === 1) return { x: px, y: py };
  const tx = px - (fx + m.dx);
  const ty = py - (fy + m.dy);
  const c = Math.cos(-m.rot);
  const s = Math.sin(-m.rot);
  const rx = tx * c - ty * s;
  const ry = tx * s + ty * c;
  return {
    x: fx + rx / (m.scaleX || 1),
    y: fy + ry / (m.scaleY || 1),
  };
}

/** 拍击瞬间前爪在屏幕上的实际位置（用于校准球和逗猫棒落点） */
export function playPawPoint(t: number, r: Rect, data: CareAnimData): Point {
  const m = catInteractMotion('play', t, r, data);
  const flip = catInteractFlip('play', t, data);
  return mapCatPoint(PLAY_PAW_U, PLAY_PAW_V, r, m, flip);
}

/** 进食低头瞬间嘴部在屏幕上的实际位置（usingWalk=false 时按退回的端坐立绘嘴部计算） */
export function eatMouthPoint(t: number, r: Rect, data: CareAnimData, usingWalk = true): Point {
  const m = catInteractMotion('eat', t, r, data);
  const flip = catInteractFlip('eat', t, data, usingWalk);
  const u = usingWalk ? EAT_MOUTH_U : EAT_IDLE_MOUTH_U;
  const v = usingWalk ? EAT_MOUTH_V : EAT_IDLE_MOUTH_V;
  return mapCatPoint(u, v, r, m, flip);
}

/** 进食阶段食物图标落地后的中心位置与尺寸（按实际绘制立绘的嘴部坐标校准，分包未就绪时同样贴近猫嘴） */
export function eatFoodAnchor(r: Rect, displayW: number, data: CareAnimData, usingWalk = true): { x: number; y: number; size: number; floorY: number } {
  const size = Math.max(36, Math.min(54, r.w * 0.34));
  // 取第一口低头最深处（u = 0.28，bite = 1.0）的嘴部位置，让三次咬下时嘴部直接落到食物上缘
  const peakT = 0.18 + (0.28 / 3) * 0.64;
  const mouth = eatMouthPoint(peakT, r, data, usingWalk);
  const x = clampPropX(mouth.x - data.side * size * 0.04, size, displayW);
  const y = mouth.y + size * 0.12;
  const floorY = y + size * 0.36;
  return { x, y, size, floorY };
}

/**
 * 画喂食或逗玩的道具与特效（放在猫身体绘制之后，使地面道具、碎屑、逗猫棒、爱心都清楚可见）
 * usingWalk：进食时是否画到了走路立绘（分包未下载完退回端坐立绘时传 false，按端坐嘴部摆碗）
 */
export function drawCatInteract(
  ctx: CanvasRenderingContext2D,
  images: Images,
  kind: 'eat' | 'play',
  p: number,
  r: Rect,
  displayW: number,
  data?: CareAnimData,
  usingWalk = true,
): void {
  if (!data) return;
  const t = clamp01(p);
  const feet = { x: r.x + r.w / 2, y: r.y + r.h };
  const propSize = Math.max(36, Math.min(54, r.w * 0.34));
  if (kind === 'eat') drawEatScene(ctx, images, t, r, feet, propSize, displayW, data, usingWalk);
  else drawPlayScene(ctx, images, t, r, feet, propSize, displayW, data);
}

function clampPropX(x: number, propSize: number, displayW: number): number {
  const pad = propSize * 0.55 + 8;
  return Math.max(pad, Math.min(displayW - pad, x));
}

function drawEatScene(
  ctx: CanvasRenderingContext2D,
  images: Images,
  t: number,
  r: Rect,
  feet: Point,
  size: number,
  displayW: number,
  data: CareAnimData,
  usingWalk: boolean,
): void {
  // 直接以实际绘制立绘俯身咬下最深时的嘴部位置校准食物中心，使三次咬下猫嘴都能落到食物上缘
  const anchor = eatFoodAnchor(r, displayW, data, usingWalk);
  const floorY = anchor.floorY;
  const targetX = anchor.x;
  const targetY = anchor.y;
  const img = images.get(`item_${data.item}`);

  // 食物剩余比例：三口依次缩小并吃光
  let scale = 1;
  let sx = 1;
  let sy = 1;
  let x = targetX;
  let y = targetY;
  let rot = 0;
  let alpha = 1;
  let shadowAlpha = 0.18;

  if (t < 0.18) {
    // 抛物线飞到猫嘴前的地面
    const u = t / 0.18;
    const e = easeOut(u);
    x = lerp(data.from.x, targetX, e);
    y = lerp(data.from.y, targetY, e) - Math.sin(u * Math.PI) * 58;
    rot = lerp(-data.side * 0.28, 0, e);
    scale = lerp(0.85, 1, e);
    shadowAlpha = 0.18 * e;
  } else if (t < 0.82) {
    // 落地余震
    if (t < 0.25) {
      const b = Math.sin(((t - 0.18) / 0.07) * Math.PI);
      sx = 1 + 0.16 * b;
      sy = 1 - 0.16 * b;
    }
    const local = ((t - 0.18) / 0.64) * 3;
    const biteIdx = Math.min(2, Math.floor(local));
    const u = local - biteIdx;
    const sizes = [1, 0.74, 0.46, 0] as const;
    const fromS = sizes[biteIdx]!;
    const toS = sizes[biteIdx + 1]!;
    // u ∈ [0.30, 0.56] 这一口把食物咬小，伴随轻震
    if (u < 0.3) scale = fromS;
    else if (u < 0.56) {
      const k = easeOut((u - 0.3) / 0.26);
      scale = lerp(fromS, toS, k);
      const jolt = Math.sin(k * Math.PI);
      sx = 1 + 0.14 * jolt;
      sy = 1 - 0.12 * jolt;
      rot = data.side * 0.12 * jolt;
    } else scale = toS;
    if (scale <= 0.03) alpha = 0;
    shadowAlpha = 0.18 * scale;
  } else {
    alpha = 0;
    shadowAlpha = 0;
  }

  // 地面软影
  if (shadowAlpha > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(95, 65, 45, ${shadowAlpha})`;
    ctx.beginPath();
    ctx.ellipse(targetX, floorY + 2, size * 0.44 * Math.max(0.35, scale), size * 0.13 * Math.max(0.35, scale), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 画食物本身
  if (alpha > 0.01 && scale > 0.03) {
    drawTransformedItem(ctx, img, data.item, x, y, size * scale, sx, sy, rot, alpha);
  }

  // 热乎猫饭：袅袅白色热气
  if (data.item === 'food_4' && t >= 0.16 && t < 0.72) {
    const fade = Math.min(1, (t - 0.16) / 0.1) * Math.min(1, (0.72 - t) / 0.16);
    drawSteam(ctx, targetX, targetY - size * 0.35, t, fade);
  }

  // 三口咬下瞬间的碎屑与小星花
  const crumbColors = data.item === 'food_5'
    ? ['#f7a6b9', '#ffd166', '#fff2d6']
    : data.item === 'food_4'
      ? ['#f4c98e', '#eb8a5c', '#fff3dc']
      : ['#e6a24c', '#d47a34', '#f7d694'];
  for (let b = 0; b < 3; b++) {
    const biteAt = 0.18 + ((b + 0.32) / 3) * 0.64;
    const bt = (t - biteAt) / 0.24;
    if (bt > 0 && bt < 1) {
      drawCrumbs(ctx, targetX, targetY - size * 0.05, bt, b, crumbColors);
      if (data.item === 'food_5') drawSparkle(ctx, targetX + (b - 1) * 18, targetY - 14 - bt * 24, 6 * (1 - bt * 0.4), `rgba(255, 198, 72, ${1 - bt})`);
    }
  }

  // 吃完后的满足小爱心与闪光
  if (t >= 0.78) {
    const ht = easeOut((t - 0.78) / 0.22);
    const fade = 1 - Math.max(0, (ht - 0.55) / 0.45);
    drawMiniHeart(ctx, feet.x + data.side * r.w * 0.14, r.y + r.h * 0.22 - ht * 28, 7.5, `rgba(246, 138, 160, ${fade})`);
    drawMiniHeart(ctx, feet.x - data.side * r.w * 0.16, r.y + r.h * 0.3 - ht * 22, 5.5, `rgba(246, 138, 160, ${fade * 0.85})`);
    drawSparkle(ctx, feet.x + data.side * r.w * 0.24, r.y + r.h * 0.14 - ht * 16, 6, `rgba(255, 200, 80, ${fade})`);
  }
}

function drawPlayScene(
  ctx: CanvasRenderingContext2D,
  images: Images,
  t: number,
  r: Rect,
  feet: Point,
  size: number,
  displayW: number,
  data: CareAnimData,
): void {
  const style = playStyleOf(data.item);
  const img = images.get(`item_${data.item}`);
  const s = data.side;
  const floorY = feet.y - r.h * FLOOR_INSET;

  if (style === 'ball') {
    // 以两次拍击瞬间前爪的实际位置校准球轨：球弹起到前爪处被准确拍飞再弹回
    const paw1 = playPawPoint(0.32, r, data);
    const paw2 = playPawPoint(0.68, r, data);
    const hit1X = clampPropX(paw1.x + s * size * 0.12, size, displayW);
    const hit2X = clampPropX(paw2.x + s * size * 0.12, size, displayW);
    const hit1Y = Math.min(floorY - size * 0.45, paw1.y + size * 0.1);
    const hit2Y = Math.min(floorY - size * 0.45, paw2.y + size * 0.1);
    const farX = clampPropX(hit1X + s * r.w * 0.32, size, displayW);
    const groundY = floorY - size * 0.38;

    let x = hit1X;
    let y = groundY;
    let rot = 0;
    let sx = 1;
    let sy = 1;
    let alpha = 1;

    if (t < 0.16) {
      // 从托盘抛落到猫前方的地面
      const u = t / 0.16;
      const e = easeOut(u);
      x = lerp(data.from.x, hit1X, e);
      y = lerp(data.from.y, groundY, e) - Math.sin(u * Math.PI) * 56;
      rot = s * u * 3.2;
    } else if (t < 0.32) {
      // 触地轻压后弹起，正好在 t=0.32 升到猫伸出的前爪位置
      const u = (t - 0.16) / 0.16;
      x = hit1X;
      y = lerp(groundY, hit1Y, easeOut(u));
      rot = s * (3.2 + u * 2.2);
      if (u < 0.25) {
        const sq = Math.sin((u / 0.25) * Math.PI);
        sx = 1 + 0.16 * sq;
        sy = 1 - 0.16 * sq;
      }
    } else if (t < 0.68) {
      // t=0.32 被前爪拍飞到远处落地，再弹回第二次拍击点 paw2
      const u = (t - 0.32) / 0.36;
      if (u < 0.55) {
        const k = u / 0.55;
        x = lerp(hit1X, farX, easeOut(k));
        y = lerp(hit1Y, groundY, k * k) - Math.sin(k * Math.PI) * 20;
      } else {
        const k = (u - 0.55) / 0.45;
        x = lerp(farX, hit2X, easeInOut(k));
        y = lerp(groundY, hit2Y, easeOut(k));
      }
      rot = s * (5.4 + u * 7.5);
      if (u < 0.14) {
        const hit = Math.sin((u / 0.14) * Math.PI);
        sx = 1 - 0.18 * hit;
        sy = 1 + 0.18 * hit;
      }
    } else {
      // t=0.68 第二次拍飞弹落并柔和淡出
      const u = (t - 0.68) / 0.32;
      x = lerp(hit2X, farX, easeOut(Math.min(1, u * 1.15)));
      y = lerp(hit2Y, groundY, Math.min(1, u * 1.15) ** 2) - Math.sin(Math.min(1, u) * Math.PI) * 16;
      rot = s * (12.9 + u * 6.5);
      alpha = t > 0.86 ? 1 - (t - 0.86) / 0.14 : 1;
    }

    // 地面投影
    const hAbove = Math.max(0, groundY - y);
    const shScale = Math.max(0.4, 1 - hAbove / 120);
    ctx.save();
    ctx.fillStyle = `rgba(95, 65, 45, ${0.18 * alpha * shScale})`;
    ctx.beginPath();
    ctx.ellipse(x, floorY + 2, size * 0.38 * shScale, size * 0.12 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawTransformedItem(ctx, img, data.item, x, y, size, sx, sy, rot, alpha);

    // 两次拍中瞬间的星花就在前爪拍击点爆发 + 落地轻尘
    for (const [hitAt, hx, hy] of [[0.32, hit1X, hit1Y], [0.68, hit2X, hit2Y]] as const) {
      const ht = (t - hitAt) / 0.22;
      if (ht > 0 && ht < 1) {
        drawHitBurst(ctx, hx, hy, ht, s);
        drawDustPuffs(ctx, feet.x + s * r.w * 0.1, floorY, ht, s);
      }
    }
    return;
  }

  if (style === 'teaser') {
    // 逗猫棒在猫面向的一侧由低到高挑逗：第一扑拍中后棒子被拍甩挑高，第二扑跳得更高再次拍中
    const paw1 = playPawPoint(0.36, r, data);
    const paw2 = playPawPoint(0.72, r, data);
    const p1X = clampPropX(paw1.x + s * size * 0.08, size, displayW);
    const p2X = clampPropX(paw2.x + s * size * 0.1, size, displayW);
    const p1Y = paw1.y + size * 0.04;
    const p2Y = paw2.y + size * 0.02;
    const enter = t < 0.16 ? easeOutBack(t / 0.16) : 1;
    const exit = t > 0.88 ? 1 - (t - 0.88) / 0.12 : 1;
    // 0.44~0.64 随第一扑拍击顺势挑高到第二扑拍点
    const liftFrac = t < 0.44 ? 0 : t < 0.64 ? easeInOut((t - 0.44) / 0.2) : 1;
    const sway = Math.sin(t * Math.PI * 5) * 8;
    const targetX = lerp(p1X, p2X, liftFrac) + sway;
    const targetY = lerp(p1Y, p2Y, liftFrac) + Math.cos(t * Math.PI * 5) * 4;
    const hit1 = t > 0.35 && t < 0.51 ? Math.sin(((t - 0.35) / 0.16) * Math.PI) : 0;
    const hit2 = t > 0.71 && t < 0.87 ? Math.sin(((t - 0.71) / 0.16) * Math.PI) : 0;
    const x = clampPropX(lerp(data.from.x, targetX, Math.min(1, enter)) + s * (hit1 * 16 + hit2 * 18), size, displayW);
    const y = lerp(data.from.y, targetY, Math.min(1, enter)) - (hit1 * 14 + hit2 * 18);
    const rot = -s * 0.15 + sway * 0.012 + s * (hit1 * 0.4 + hit2 * 0.45);
    const alpha = Math.max(0, Math.min(1, exit));

    // 画一条柔和弧线连接同侧斜上方，随逗猫棒连续摆动
    ctx.save();
    ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = '#b9885b';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + s * 42, Math.max(12, y - 58));
    ctx.quadraticCurveTo(x + s * 22, y - 28, x + s * 6, y - 6);
    ctx.stroke();
    ctx.restore();

    drawTransformedItem(ctx, img, data.item, x, y, size * 1.05, 1, 1, rot, alpha);

    for (const hitAt of [0.35, 0.71]) {
      const ht = (t - hitAt) / 0.22;
      if (ht > 0 && ht < 1) drawHitBurst(ctx, x, y + 6, ht, s);
    }
    return;
  }

  if (style === 'cuddle') {
    // 毛绒鱼抱枕飞落到怀前，跟着猫一起左右蹭蹭摇摆并冒爱心
    const holdX = clampPropX(feet.x + s * r.w * 0.24, size, displayW);
    const holdY = floorY - r.h * 0.18;
    let x = holdX;
    let y = holdY;
    let rot = 0;
    let sx = 1;
    let sy = 1;
    let alpha = 1;

    if (t < 0.16) {
      const u = t / 0.16;
      const e = easeOut(u);
      x = lerp(data.from.x, holdX, e);
      y = lerp(data.from.y, holdY, e) - Math.sin(u * Math.PI) * 52;
      rot = lerp(-s * 0.4, 0, e);
    } else if (t < 0.86) {
      const u = (t - 0.16) / 0.7;
      const rock = Math.sin(u * Math.PI * 5);
      x = holdX + rock * r.w * 0.05;
      y = holdY - Math.abs(rock) * 4;
      rot = rock * 0.26;
      sx = 1 + 0.08 * Math.abs(rock);
      sy = 1 - 0.08 * Math.abs(rock);
    } else {
      alpha = 1 - (t - 0.86) / 0.14;
    }

    drawTransformedItem(ctx, img, data.item, x, y, size * 1.05, sx, sy, rot, alpha);

    // 蹭蹭时飘出三颗柔粉小爱心
    for (let k = 0; k < 3; k++) {
      const start = 0.22 + k * 0.2;
      const ht = (t - start) / 0.34;
      if (ht > 0 && ht < 1) {
        const e = easeOut(ht);
        const hx = holdX + (k - 1) * 16 + Math.sin(ht * Math.PI * 2) * 5;
        const hy = holdY - 14 - e * 36;
        drawMiniHeart(ctx, hx, hy, 6.5 - k * 0.6, `rgba(246, 138, 160, ${1 - ht})`);
      }
    }
    return;
  }

  if (style === 'scratch') {
    // 猫抓板 / 小猫爬架稳落在身前，抓挠时轻抖 + 划出 3 道抓痕弧光与木屑
    const targetX = clampPropX(feet.x + s * r.w * 0.34, size, displayW);
    const targetY = floorY - size * 0.38;
    let x = targetX;
    let y = targetY;
    let sx = 1;
    let sy = 1;
    let rot = 0;
    let alpha = 1;

    if (t < 0.14) {
      const u = t / 0.14;
      const e = easeOut(u);
      x = lerp(data.from.x, targetX, e);
      y = lerp(data.from.y, targetY, e) - Math.sin(u * Math.PI) * 48;
    } else if (t < 0.86) {
      const local = ((t - 0.14) / 0.72) * 4;
      const u = local - Math.floor(local);
      const shake = Math.sin(u * Math.PI);
      x = targetX + s * shake * 3;
      sx = 1 + 0.08 * shake;
      sy = 1 - 0.08 * shake;
      rot = s * 0.06 * shake;
    } else {
      alpha = 1 - (t - 0.86) / 0.14;
    }

    ctx.save();
    ctx.fillStyle = `rgba(95, 65, 45, ${0.16 * alpha})`;
    ctx.beginPath();
    ctx.ellipse(targetX, floorY + 2, size * 0.44, size * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawTransformedItem(ctx, img, data.item, x, y, size * 1.05, sx, sy, rot, alpha);

    // 4 下抓挠的爪痕弧线与木屑
    for (let k = 0; k < 4; k++) {
      const at = 0.14 + (k / 4) * 0.72;
      const kt = (t - at) / 0.18;
      if (kt > 0 && kt < 1) {
        drawScratchMarks(ctx, targetX, targetY - 4, kt, s);
        drawCrumbs(ctx, targetX, targetY, kt, k, ['#e6cba5', '#cfa36e', '#f5e2c4']);
      }
    }
    return;
  }

  // 'garden'：薄荷小盆栽 / 干花小香包 / 阳光小花束
  const targetX = clampPropX(feet.x + s * r.w * 0.34, size, displayW);
  const targetY = floorY - size * 0.38;
  let x = targetX;
  let y = targetY;
  let rot = 0;
  let alpha = 1;

  if (t < 0.16) {
    const u = t / 0.16;
    const e = easeOut(u);
    x = lerp(data.from.x, targetX, e);
    y = lerp(data.from.y, targetY, e) - Math.sin(u * Math.PI) * 48;
  } else if (t < 0.88) {
    rot = Math.sin(t * Math.PI * 4) * 0.06;
  } else {
    alpha = 1 - (t - 0.88) / 0.12;
  }

  ctx.save();
  ctx.fillStyle = `rgba(95, 65, 45, ${0.15 * alpha})`;
  ctx.beginPath();
  ctx.ellipse(targetX, floorY + 2, size * 0.4, size * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawTransformedItem(ctx, img, data.item, x, y, size, 1, 1, rot, alpha);

  // 飘散的薄荷叶 / 花瓣 + 小星光
  const leafColors = data.item === 'garden_3'
    ? ['#7ec482', '#9fd99f', '#66b06b']
    : data.item === 'garden_4'
      ? ['#e6a8c2', '#d7b5e8', '#f5d28c']
      : ['#ffd166', '#f7a6b9', '#9fd99f'];
  for (let k = 0; k < 5; k++) {
    const start = 0.16 + k * 0.12;
    const pt = (t - start) / 0.44;
    if (pt > 0 && pt < 1) {
      const e = easeOut(pt);
      const px = lerp(targetX, feet.x + (k - 2) * 16, e) + Math.sin(pt * Math.PI * 2.5 + k) * 9;
      const py = targetY - 8 - e * (r.h * 0.55);
      drawLeaf(ctx, px, py, 4.5, pt * 3 + k, leafColors[k % leafColors.length]!, 1 - pt);
    }
  }
}

function drawTransformedItem(
  ctx: CanvasRenderingContext2D,
  img: ReturnType<Images['get']>,
  item: ItemId,
  x: number,
  y: number,
  size: number,
  sx: number,
  sy: number,
  rot: number,
  alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  if (rot !== 0) ctx.rotate(rot);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  drawItemIcon(ctx, img, item, { x: -size / 2, y: -size / 2, w: size, h: size });
  ctx.restore();
}

/** 咀嚼 / 抓挠溅出的小碎屑 */
function drawCrumbs(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, seed: number, colors: readonly string[]): void {
  ctx.save();
  const alpha = 1 - t;
  for (let i = 0; i < 4; i++) {
    const angle = -Math.PI * (0.18 + ((i + (seed % 2) * 0.35) / 4) * 0.64);
    const speed = 22 + ((i * 7 + seed * 5) % 14);
    const px = cx + Math.cos(angle) * speed * t;
    const py = cy + Math.sin(angle) * speed * t + 28 * t * t;
    const rad = (2.2 + (i % 2) * 0.9) * (1 - t * 0.4);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colors[(i + seed) % colors.length]!;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 拍中玩具瞬间迸出的闪亮星花 */
function drawHitBurst(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, side: 1 | -1): void {
  const e = easeOut(t);
  const alpha = 1 - t;
  drawSparkle(ctx, cx + side * 14 * e, cy - 16 * e, 7 * (1 - t * 0.3), `rgba(255, 204, 78, ${alpha})`);
  drawSparkle(ctx, cx - side * 10 * e, cy - 10 * e, 5 * (1 - t * 0.3), `rgba(255, 166, 107, ${alpha})`);
  ctx.save();
  ctx.fillStyle = `rgba(255, 232, 160, ${alpha})`;
  for (let i = 0; i < 3; i++) {
    const ang = -Math.PI * 0.25 - i * 0.85;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * 20 * e, cy + Math.sin(ang) * 18 * e, 2.2 * (1 - t * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 扑跳落地时的两团轻尘 */
function drawDustPuffs(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, side: 1 | -1): void {
  const e = easeOut(t);
  ctx.save();
  ctx.fillStyle = `rgba(220, 204, 184, ${0.55 * (1 - t)})`;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + dir * (6 + 14 * e) - side * 4, cy - 4 * e, 3.5 + 3 * e, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 热乎猫饭上方升起的两缕白色热气 */
function drawSteam(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, alpha: number): void {
  ctx.save();
  ctx.strokeStyle = `rgba(255, 250, 242, ${0.72 * alpha})`;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (const offset of [-7, 7]) {
    const phase = t * 10 + offset;
    const rise = ((t * 2.2 + (offset > 0 ? 0.5 : 0)) % 1) * 12;
    ctx.beginPath();
    ctx.moveTo(cx + offset, cy - rise);
    ctx.quadraticCurveTo(cx + offset + Math.sin(phase) * 4, cy - 8 - rise, cx + offset - Math.sin(phase) * 3, cy - 16 - rise);
    ctx.stroke();
  }
  ctx.restore();
}

/** 猫抓板上的三道俏皮抓痕弧光 */
function drawScratchMarks(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, side: 1 | -1): void {
  const alpha = Math.sin(t * Math.PI) * 0.85;
  ctx.save();
  ctx.strokeStyle = `rgba(255, 248, 232, ${alpha})`;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    const ox = cx + i * 7;
    const oy = cy + i * 3;
    ctx.beginPath();
    ctx.moveTo(ox - side * 8, oy - 9);
    ctx.quadraticCurveTo(ox, oy - 2, ox + side * 8, oy + 9);
    ctx.stroke();
  }
  ctx.restore();
}

/** 四角星闪光 */
function drawSparkle(ctx: CanvasRenderingContext2D, cx: number, cy: number, rad: number, color: string): void {
  if (rad <= 0.5) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - rad);
  ctx.quadraticCurveTo(cx + rad * 0.18, cy - rad * 0.18, cx + rad, cy);
  ctx.quadraticCurveTo(cx + rad * 0.18, cy + rad * 0.18, cx, cy + rad);
  ctx.quadraticCurveTo(cx - rad * 0.18, cy + rad * 0.18, cx - rad, cy);
  ctx.quadraticCurveTo(cx - rad * 0.18, cy - rad * 0.18, cx, cy - rad);
  ctx.fill();
  ctx.restore();
}

/** 矢量小爱心（不走 fillText，清晰圆润） */
function drawMiniHeart(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s, -s * 0.3, -s * 0.9, -s, 0, -s * 0.4);
  ctx.bezierCurveTo(s * 0.9, -s, s, -s * 0.3, 0, s * 0.35);
  ctx.fill();
  ctx.restore();
}

/** 飘落的小绿叶 / 花瓣 */
function drawLeaf(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, rot: number, color: string, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, 0, s, s * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
