import {
  albumPhoto, albumTier, dayKeyOf, festivalDef, festivalPhoto, daysTogether, isNightHour, isRainyDay, isExtraPhoto, isRarePhoto, photoCaption, photoDef, PHOTOS,
  type AlbumTier, type FestivalId, type GameState,
} from '../core';
import type { ImageLike } from '../platform/types';
import { COLORS, drawCover, fillRound, roundRectPath, text, wrapText, type Rect } from './ui/draw';

/**
 * 拍立得明信片（《外出与明信片设计文档》1.2 节）：
 * - drawPostcardShare：500×400（5:4），「发给好友」的转发卡片
 * - drawPostcardPoster：600×800（3:4），「存成明信片」存到相册
 * 照片、标题、留白日记、拍到的日期都按存档实时画，不加包体。邮戳上的天气图标用代码画（表情字符在部分安卓机画布上是方块）。
 */

export const SHARE_W = 500;
export const SHARE_H = 400;
export const POSTER_W = 600;
export const POSTER_H = 800;

export type PostcardWeather = 'sun' | 'rain' | 'moon';

export interface PostcardMeta {
  id: string;
  title: string;
  caption: string;
  /** 「2026.11.23 · 第 4 天」；v5 之前拍到的照片没有日期，是「回忆里的某一天」 */
  dateLine: string;
  /** 落款用的日期「2026.11.23」，没有日期为 null */
  date: string | null;
  /** 拍到那天是相伴第几天、那时的天气，没有日期为 null */
  day: number | null;
  weather: PostcardWeather | null;
  tier: AlbumTier | null;
  rare: boolean;
  /** 节日限定照片属于哪个节日（换节日相纸：圣诞是奶油底、松绿 / 莓红双色内框、雪花猫爪邮戳） */
  festival: FestivalId | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export function formatPhotoDate(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

export function postcardMeta(state: GameState, id: string): PostcardMeta {
  const def = photoDef(id);
  const album = albumPhoto(id);
  // 坏掉的时间（读档时已清理，这里再兜一层）按没有日期处理，不显示 NaN
  const raw = state.diary.photoDates[id];
  const at = typeof raw === 'number' && !Number.isNaN(new Date(raw).getTime()) ? raw : undefined;
  const day = at !== undefined ? daysTogether(state.createdAt, at) : null;
  const date = at !== undefined ? formatPhotoDate(at) : null;
  const weather: PostcardWeather | null = at === undefined ? null
    : isRainyDay(dayKeyOf(at)) ? 'rain' : isNightHour(new Date(at).getHours()) ? 'moon' : 'sun';
  return {
    id,
    title: def?.title ?? album?.title ?? festivalPhoto(id)?.title ?? '',
    caption: photoCaption(id),
    dateLine: date !== null ? `${date} · 第 ${day} 天` : '回忆里的某一天',
    date,
    day,
    weather,
    tier: album?.tier ?? null,
    rare: !!def && isRarePhoto(def),
    festival: festivalPhoto(id)?.festival ?? null,
  };
}

/**
 * 转发标题（铲屎官口吻）：
 * - 梦幻照片：一句固定的「半夜打开手机，不小心拍到了小橘的梦（★★★）」
 * - 稀有日常：「我家小橘今天被我抓拍到了：{标题}」
 * - 其余：「{留白日记}｜{标题}」；留白日记超过 18 字时不截半句、不带留白日记，
 *   改用照片名，原来那本是「小橘的日记：{标题}」，珍藏相册是「小橘的珍藏相册：{标题}（星级）」
 */
export function postcardShareTitle(m: PostcardMeta): string {
  if (m.tier === 'dream') return '半夜打开手机，不小心拍到了小橘的梦（★★★）';
  if (m.rare) return `我家${photoDef(m.id)?.cat === 'xueqiu' ? '雪球' : '小橘'}今天被我抓拍到了：${m.title}`;
  const caption = m.caption.replace(/[。！？…]+$/u, '');
  if (caption && [...caption].length <= 18) return `${caption}｜${m.title}`;
  if (isExtraPhoto(m.id)) return `雪球与小橘：${m.title}`;
  return m.tier ? `小橘的珍藏相册：${m.title}（${albumTier(m.tier).stars} ${albumTier(m.tier).name}）` : `小橘的日记：${m.title}`;
}

const PAPER = '#fdf8ef';
const DREAM_PAPER = '#fff9eb';
const GOLD = '#c9962f';
const CAPTION = '#6b5649';
const FAINT = '#9b8577';

/** 照片：带一圈暖棕细边当内阴影；照片还没加载好时画一块底色（调用方会先确认图片在） */
function photo(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, r: Rect): void {
  fillRound(ctx, { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 }, 3, 'rgba(120, 84, 58, 0.28)');
  if (img) drawCover(ctx, img, r);
  else fillRound(ctx, r, 2, '#f1d9bb');
}

/** 圣诞相纸的颜色：奶油底、松绿、莓红（低饱和，和圣诞家具一套） */
export const XMAS = { paper: '#fdf6ec', pine: '#5f8a6b', berry: '#b4535b' };

/** 圣诞拍立得：细的松绿外框 + 莓红内框，四角各一点小雪花 */
export function xmasFrame(ctx: CanvasRenderingContext2D, w: number, h: number, inset = 10): void {
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = XMAS.pine;
  ctx.beginPath();
  roundRectPath(ctx, { x: inset, y: inset, w: w - inset * 2, h: h - inset * 2 }, 8);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = XMAS.berry;
  ctx.beginPath();
  roundRectPath(ctx, { x: inset + 5, y: inset + 5, w: w - inset * 2 - 10, h: h - inset * 2 - 10 }, 6);
  ctx.stroke();
  ctx.restore();
  const c = inset + 14;
  for (const [x, y] of [[c, c], [w - c, c], [c, h - c], [w - c, h - c]] as const) snowflake(ctx, x, y, 5, XMAS.pine);
}

/** 六瓣小雪花（三根交叉的线，每根两头一个小叉） */
export function snowflake(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, width = 1.4): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.translate(x, y);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    for (const s of [-1, 1]) {
      ctx.moveTo(0, s * r * 0.55);
      ctx.lineTo(r * 0.3, s * r * 0.85);
      ctx.moveTo(0, s * r * 0.55);
      ctx.lineTo(-r * 0.3, s * r * 0.85);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** 雪花猫爪邮戳：莓红双圈，中间猫爪，上面一圈小雪花，下面 MERRY XMAS */
export function xmasStamp(ctx: CanvasRenderingContext2D, cx: number, cy: number, r = 40): void {
  const color = 'rgba(180, 83, 91, 0.85)';
  const k = r / 40;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.16);
  fillRound(ctx, { x: -r - 4, y: -r - 4, w: (r + 4) * 2, h: (r + 4) * 2 }, r + 4, 'rgba(253, 246, 236, 0.9)');
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4 * k;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.1 * k;
  ctx.beginPath();
  ctx.arc(0, 0, r - 6 * k, 0, Math.PI * 2);
  ctx.stroke();
  paw(ctx, 0, -5 * k, 26 * k, color);
  snowflake(ctx, -15 * k, -19 * k, 4 * k, XMAS.pine, 1.1 * k);
  snowflake(ctx, 15 * k, -19 * k, 4 * k, XMAS.pine, 1.1 * k);
  text(ctx, 'MERRY XMAS', 0, 19 * k, { size: Math.round(10 * k), bold: true, color });
  ctx.restore();
}

/** 纸底：普通暖白；珍贵照片加一圈细金边；梦幻照片淡金底、金边和几颗星芒；节日照片换节日相纸 */
function paper(ctx: CanvasRenderingContext2D, w: number, h: number, tier: AlbumTier | null, festival: FestivalId | null = null): void {
  if (festival) {
    ctx.fillStyle = XMAS.paper;
    ctx.fillRect(0, 0, w, h);
    xmasFrame(ctx, w, h);
    return;
  }
  ctx.fillStyle = tier === 'dream' ? DREAM_PAPER : PAPER;
  ctx.fillRect(0, 0, w, h);
  // 很淡的纸纹：几条横向细线
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = COLORS.ink;
  for (let y = 7; y < h; y += 9) ctx.fillRect(0, y, w, 1);
  ctx.restore();
  if (tier === 'dream' || tier === 'season') {
    ctx.save();
    ctx.strokeStyle = tier === 'dream' ? GOLD : 'rgba(201, 150, 47, 0.55)';
    ctx.lineWidth = tier === 'dream' ? 3 : 2;
    ctx.beginPath();
    roundRectPath(ctx, { x: 10, y: 10, w: w - 20, h: h - 20 }, 8);
    ctx.stroke();
    ctx.restore();
  }
  if (tier === 'dream') {
    for (const [x, y, s] of [[26, 26, 9], [w - 26, h - 26, 9], [w - 30, 30, 6], [30, h - 30, 6]] as const) star(ctx, x, y, s, GOLD);
  }
}

/** 四角星芒 */
function star(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y);
  ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y);
  ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
  ctx.restore();
}

/** 标签行：珍藏星级 / 稀有瞬间 / 节日限定 */
function tag(m: PostcardMeta): string | null {
  if (m.festival) return `${festivalDef(m.festival).badge}限定`;
  if (m.tier) {
    const t = albumTier(m.tier);
    return `珍藏相册 · ${t.stars} ${t.name}`;
  }
  return m.rare ? '✦ 稀有瞬间' : null;
}

/** 5:4 转发卡片：照片在上，下面标题、一行留白日记，右下角小字落款 */
export function drawPostcardShare(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, m: PostcardMeta): void {
  paper(ctx, SHARE_W, SHARE_H, m.tier, m.festival);
  photo(ctx, img, { x: (SHARE_W - 336) / 2, y: 22, w: 336, h: 252 });
  // 节日照片：右上角压一枚雪花猫爪邮戳（压住照片右上角一点）
  if (m.festival) xmasStamp(ctx, SHARE_W - 66, 58, 34);
  text(ctx, m.title, 36, 304, { size: 22, bold: true, align: 'left' });
  const t = tag(m);
  if (t) text(ctx, t, SHARE_W - 36, 304, { size: 13, bold: true, align: 'right', color: m.festival ? XMAS.berry : m.tier ? GOLD : COLORS.orangeDark });
  const lines = wrapText(ctx, m.caption, SHARE_W - 72, { size: 15 });
  lines.slice(0, 2).forEach((line, i, all) => {
    const last = i === all.length - 1 && lines.length > all.length;
    text(ctx, last ? `${line.slice(0, -1)}…` : line, 36, 334 + i * 21, { size: 15, align: 'left', color: CAPTION });
  });
  text(ctx, '养猫日记本', SHARE_W - 24, SHARE_H - 16, { size: 12, align: 'right', color: FAINT });
}

/**
 * 3:4 竖版明信片：照片 4:3 在上，右上角压一枚爪印邮戳（天气 + DAY N），
 * 下面宽宽的拍立得下巴：标题、最多两行留白日记、右下角日期落款
 */
export function drawPostcardPoster(ctx: CanvasRenderingContext2D, img: ImageLike | undefined, m: PostcardMeta): void {
  paper(ctx, POSTER_W, POSTER_H, m.tier, m.festival);
  const pr = { x: 40, y: 56, w: 520, h: 390 };
  photo(ctx, img, pr);
  if (m.festival) xmasStamp(ctx, pr.x + pr.w - 34, pr.y + 30);
  else stamp(ctx, pr.x + pr.w - 34, pr.y + 30, m);

  const left = 48;
  text(ctx, m.title, left, 506, { size: 26, bold: true, align: 'left' });
  const t = tag(m);
  if (t) text(ctx, t, left, 540, { size: 15, bold: true, align: 'left', color: m.festival ? XMAS.berry : m.tier ? GOLD : COLORS.orangeDark });
  const top = t ? 580 : 556;
  const lines = wrapText(ctx, m.caption, POSTER_W - left * 2, { size: 19 });
  lines.slice(0, 2).forEach((line, i, all) => {
    const last = i === all.length - 1 && lines.length > all.length;
    text(ctx, last ? `${line.slice(0, -1)}…` : line, left, top + i * 30, { size: 19, align: 'left', color: CAPTION });
  });
  text(ctx, `${m.date ?? '回忆里的某一天'} · 养猫日记本`, POSTER_W - left, POSTER_H - 52, { size: 15, align: 'right', color: FAINT });
}

/** 爪印邮戳：淡橘色双圈，中间天气图标，下面 DAY N；没有日期的老照片只画爪印 */
function stamp(ctx: CanvasRenderingContext2D, cx: number, cy: number, m: PostcardMeta): void {
  const color = 'rgba(200, 106, 46, 0.78)';
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.18);
  fillRound(ctx, { x: -46, y: -46, w: 92, h: 92 }, 46, 'rgba(253, 248, 239, 0.88)');
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, 36, 0, Math.PI * 2);
  ctx.stroke();
  if (m.weather) weatherIcon(ctx, 0, -12, m.weather, color);
  else paw(ctx, 0, -8, 30, color);
  if (m.day !== null) text(ctx, `DAY ${m.day}`, 0, 18, { size: 13, bold: true, color });
  else text(ctx, '回忆', 0, 20, { size: 12, bold: true, color });
  ctx.restore();
}

/** 天气小图标：太阳（圆 + 8 道光）、雨（云 + 3 滴）、月亮（月牙） */
function weatherIcon(ctx: CanvasRenderingContext2D, x: number, y: number, w: PostcardWeather, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  if (w === 'sun') {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10);
      ctx.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
      ctx.stroke();
    }
  } else if (w === 'rain') {
    for (const [dx, dy, r] of [[-6, -2, 6], [3, -5, 7], [9, 0, 5]] as const) {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(x - 12, y - 1, 26, 6);
    for (const dx of [-7, 0, 7]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + 9);
      ctx.lineTo(x + dx - 2, y + 14);
      ctx.stroke();
    }
  } else {
    // 月牙：外圆的右半边弧 + 内圆往回的弧
    ctx.beginPath();
    ctx.arc(x, y, 11, -Math.PI * 0.62, Math.PI * 0.62, false);
    ctx.arc(x + 5, y, 8.5, Math.PI * 0.55, -Math.PI * 0.55, true);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** 爪印：掌垫 + 4 个趾垫 */
function paw(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string): void {
  ctx.save();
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
