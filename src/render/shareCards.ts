import {
  DAY_MILESTONES, isGrowMilestone, PHOTOS, isHungry, photoProgress, placementOf, PRIMARY_CAT, SECOND_CAT,
  type CatStage, type FurnitureId, type GameState, type GrowMilestoneId, type MilestoneId, type RoomId, type SceneLight,
} from '../core';
import type { ImageLike } from '../platform/types';
import { CAT_STAGE_NAME, CAT_STAGE_SCALE, catImage, catKey, shownStage } from './catArt';
import { FURNITURE_SPOTS, ROOMS } from './furniture';
import type { Images } from './images';
import { maskBounds } from './hitMask';
import { drawRoomContents } from './roomView';
import { XIAOJU_MAX_X_WITH_XUEQIU, XUEQIU_ROOM, XUEQIU_SPOT, xueqiuKey } from './xueqiu';
import { COLORS, drawContain, drawCover, fillRound, text, wrapText, type Rect } from './ui/draw';

export const CARD_W = 500;
export const CARD_H = 400;
const HOME_ART_H = CARD_H - 64;
export const FALLBACK_IMAGE = 'images/photo_toy_01.jpg';

export const MILESTONE_CARDS = {
  diaryHalf: { title: '小橘的日记 · 上半本', shareTitle: '我和小橘的日记收集过半啦', badge: '半册' },
  diaryFull: { title: '小橘的日记 · 全部收齐', shareTitle: '我把小橘的日记全部收齐了', badge: '全册' },
  growJunior: { title: '小橘长大了 · 少年猫', shareTitle: '小橘从小奶猫长成少年猫啦', badge: '少年' },
  growAdult: { title: '小橘长大了 · 大橘', shareTitle: '小橘长成圆滚滚的大橘啦', badge: '大橘' },
  maxLevel: { title: '和小橘最亲近的人', shareTitle: '我和小橘的亲密度满级啦', badge: '挚友' },
  day7: { title: '相伴第一周', shareTitle: '我和小橘在一起满一周啦', badge: '7天' },
  day30: { title: '满月纪念', shareTitle: '我和小橘在一起整整一个月啦', badge: '30天' },
  day60: { title: '相伴两个月', shareTitle: '我和小橘在一起两个月啦', badge: '60天' },
  day100: { title: '百日相伴', shareTitle: '我和小橘在一起第 100 天啦', badge: '100天' },
} as const satisfies Record<MilestoneId, { title: string; shareTitle: string; badge: string }>;

/** 成长纪念卡：从哪个阶段长到哪个阶段，下面的寄语 */
const GROW_CARDS: Record<GrowMilestoneId, { from: CatStage; to: CatStage; caption: string }> = {
  growJunior: { from: 'kitten', to: 'junior', caption: '小橘从毛茸茸的小奶猫，长成精力满满的少年猫啦' },
  growAdult: { from: 'junior', to: 'adult', caption: '小橘长成圆滚滚的大橘啦，谢谢你一直陪着它' },
};

/**
 * 猫房名片上的雪球：没住进来、这会儿不在这个房间（here 没给时按它常待的客厅算）返回 null；
 * 在但立绘还没下载完返回 undefined；否则是要画的那张（和屏幕上一样，夜里画睡觉的样子）
 */
export function cardXueqiuImage(
  images: Images, state: GameState, room: RoomId, light: SceneLight, here = room === XUEQIU_ROOM,
): ImageLike | null | undefined {
  const key = cardXueqiuKey(images, state, room, light, here);
  return key ? images.get(key) : key === null ? null : undefined;
}

/** 同上，返回的是图的名字（按它的轮廓把雪球整只放进名片） */
function cardXueqiuKey(
  images: Images, state: GameState, room: RoomId, light: SceneLight, here = room === XUEQIU_ROOM,
): string | null | undefined {
  if (!here || !state.cats[SECOND_CAT]) return null;
  // 和屏幕上一样：先看饿不饿，再看是不是夜里在睡觉
  return xueqiuKey(images, isHungry(state.cats[SECOND_CAT]!) ? 'hungry' : light === 'night' ? 'sleep' : 'idle');
}

/** 名片上雪球要留出的边距 */
const CARD_XUEQIU_MARGIN = 4;

/**
 * 名片上雪球立绘的位置：脚底在 feetY、中心在 cx，再按它真正画出东西的范围挪进画面
 * （取景是对准小橘的，卧室里雪球站得高，整张图的上沿会出画；饿了趴着时尾巴伸得更开）
 */
export function cardXueqiuRect(key: string | undefined, cx: number, feetY: number, w: number): Rect {
  const b = maskBounds(key) ?? { left: 0, top: 0, right: 1, bottom: 1 };
  const m = CARD_XUEQIU_MARGIN;
  let x = cx - w / 2;
  x = Math.min(x, CARD_W - m - w * b.right);
  x = Math.max(x, m - w * b.left);
  let y = feetY - w;
  y = Math.max(y, m - w * b.top);
  y = Math.min(y, HOME_ART_H - w * b.bottom);
  return { x, y, w, h: w };
}

export function drawHomeCard(
  ctx: CanvasRenderingContext2D, images: Images, state: GameState, room: RoomId, background: ImageLike, cat: ImageLike | null,
  light: SceneLight, featured?: FurnitureId, xueqiuHere = room === XUEQIU_ROOM,
): void {
  const h = CARD_W * background.height / background.width;
  const def = ROOMS[room];
  const feet = def.catFeet;
  const y = Math.min(0, Math.max(CARD_H - h, 250 - h * feet.y));
  let top = 0;
  if (featured) {
    // 按玩家实际摆的位置取景；没摆在这个房间就按默认位置
    const spot = FURNITURE_SPOTS[featured];
    const placed = placementOf(state, featured);
    const bottom = placed?.room === room ? placed.bottom : spot.bottom;
    const img = images.get(`furn_${featured}`);
    if (spot.layer === 'wall' && img) {
      // 将墙面家具的上沿纳入原本只对准小橘和地板的取景框。
      top = Math.min(0, y + h * bottom - CARD_W * spot.w * img.height / img.width - 12);
    }
  }
  const scale = HOME_ART_H / (HOME_ART_H - top);
  const w = CARD_W * scale;
  const frame = { x: (CARD_W - w) / 2, y: (y - top) * scale, w, h: h * scale };
  ctx.fillStyle = def.edge[background === images.get(def.image) ? 'day' : light];
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.drawImage(background, frame.x, frame.y, frame.w, frame.h);
  const feetY = frame.y + frame.h * feet.y;
  const side = frame.w * 0.44 * CAT_STAGE_SCALE[shownStage(images, state.cats[PRIMARY_CAT].level)];
  // 雪球住在客厅右边（和屏幕上一样，夜里睡觉），立绘没下载完就不画，不导出占位轮廓；小橘站在它左边
  const xqKey = cardXueqiuKey(images, state, room, light, xueqiuHere) ?? undefined;
  const xueqiu = xqKey ? images.get(xqKey) : undefined;
  const catX = xueqiu ? Math.min(feet.x, XIAOJU_MAX_X_WITH_XUEQIU) : feet.x;
  // 整只放进画面（不裁耳尖、尾巴尖）；挪过之后按实际的脚底和家具排前后
  const xqRect = cardXueqiuRect(xqKey, frame.x + frame.w * XUEQIU_SPOT.x, frame.y + frame.h * XUEQIU_SPOT.y, frame.w * 0.44 * 0.95);
  const others = xueqiu ? [{
    feetY: xqRect.y + xqRect.h,
    draw: () => drawContain(ctx, xueqiu, xqRect),
  }] : [];
  drawRoomContents(ctx, images, room, state.home.layout, frame, feetY, () => {
    if (!cat) return;
    drawContain(ctx, cat, { x: frame.x + frame.w * catX - side / 2, y: feetY - side, w: side, h: side });
  }, { others, skin: state.home.activeSkin });
  ctx.fillStyle = 'rgba(255,250,242,0.94)';
  ctx.fillRect(0, HOME_ART_H, CARD_W, CARD_H - HOME_ART_H);
  text(ctx, `♥ 小橘 · 亲密度 ${state.cats[PRIMARY_CAT].level} 级`, 20, 361, { size: 23, bold: true, align: 'left' });
  const count = photoProgress(state);
  text(ctx, `日记 ${count.got}/${count.total}`, CARD_W - 20, 359, { size: 20, bold: true, align: 'right' });
  text(ctx, '养猫日记本', CARD_W - 20, 386, { size: 13, color: COLORS.inkSoft, align: 'right' });
}

/** 屏幕和导出图都用同一张 5:4 纪念卡，按钮只画在屏幕上。 */
export function drawMilestoneCard(
  ctx: CanvasRenderingContext2D, images: Images, state: GameState, id: MilestoneId, date: Date, area: Rect,
): void {
  ctx.save();
  ctx.translate(area.x, area.y);
  ctx.scale(area.w / 320, area.h / 256);
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, 320, 256);
  text(ctx, MILESTONE_CARDS[id].title, 160, 23, { size: 21, bold: true });
  text(ctx, `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`, 160, 46, { size: 12, color: COLORS.inkSoft });
  if (isGrowMilestone(id)) {
    drawGrowth(ctx, images, id);
    ctx.restore();
    return;
  }
  // 只拼原来那本日记的照片：珍藏相册的照片不会混进「全册」等纪念卡
  const diary = new Set(PHOTOS.map((p) => p.id));
  const photos = [...new Set(state.diary.photos)].filter((key) => diary.has(key))
    .map((key) => images.get(key)).filter((img): img is ImageLike => !!img).slice(-4);
  if (!photos.length) {
    const cat = catImage(images, shownStage(images, state.cats[PRIMARY_CAT].level), 'idle');
    if (cat) drawContain(ctx, cat, { x: 92, y: 72, w: 136, h: 136 });
    else text(ctx, '♥', 160, 140, { size: 44, color: COLORS.orange });
  }
  const cols = Math.min(2, photos.length);
  const rows = Math.ceil(photos.length / 2);
  const w = photos.length === 1 ? 184 : 104;
  const h = photos.length === 1 ? 138 : 73;
  const gap = 8;
  photos.forEach((img, i) => {
    const x = (320 - (cols * w + (cols - 1) * gap)) / 2 + (i % 2) * (w + gap);
    const y = 140 - (rows * h + (rows - 1) * gap) / 2 + Math.floor(i / 2) * (h + gap);
    fillRound(ctx, { x: x - 2, y: y - 2, w: w + 4, h: h + 4 }, 3, '#e5d2b8');
    drawCover(ctx, img, { x, y, w, h });
  });
  const days = DAY_MILESTONES.find((m) => m.id === id)?.days;
  const progress = id === 'maxLevel' ? `亲密度 ${state.cats[PRIMARY_CAT].level} 级 · `
    : days ? `已经相伴 ${days} 天 · ` : '';
  const count = photoProgress(state);
  text(ctx, `${progress}已收集 ${count.got} / ${count.total} 张`, 160, 236, { size: 15, bold: true });
  ctx.restore();
}

/** 成长纪念卡两边要画的端坐立绘都加载好了吗（没好时卡上画「加载中」，不能分享） */
export function growthCardReady(images: Images, id: MilestoneId): boolean {
  if (!isGrowMilestone(id)) return true;
  const g = GROW_CARDS[id];
  return !!images.get(catKey(g.from, 'idle')) && !!images.get(catKey(g.to, 'idle'));
}

/**
 * 成长纪念卡的画面（320 × 256 坐标）：左边旧阶段、右边新阶段的端坐立绘，脚底对齐、
 * 新的按体型比例画大一点，中间橙色箭头，下面写阶段名和寄语。
 * 每边只画那个阶段自己的立绘，不拿小奶猫顶替；还没加载好的一边写「加载中…」
 */
function drawGrowth(ctx: CanvasRenderingContext2D, images: Images, id: GrowMilestoneId): void {
  const g = GROW_CARDS[id];
  const feetY = 186;
  const big = 124;
  const sides = { from: big * CAT_STAGE_SCALE[g.from] / CAT_STAGE_SCALE[g.to], to: big };
  fillRound(ctx, { x: 18, y: 60, w: 284, h: 150 }, 14, '#f6ead8');
  for (const [key, cx] of [['from', 86], ['to', 234]] as const) {
    const side = sides[key];
    const img = images.get(catKey(g[key], 'idle'));
    if (img) drawContain(ctx, img, { x: cx - side / 2, y: feetY - side, w: side, h: side });
    else text(ctx, '加载中…', cx, feetY - 50, { size: 13, color: COLORS.inkSoft });
    text(ctx, CAT_STAGE_NAME[g[key]], cx, 199, { size: 12, bold: true, color: COLORS.inkSoft });
  }
  text(ctx, '→', 160, 128, { size: 34, bold: true, color: COLORS.orange });
  wrapText(ctx, g.caption, 290, { size: 14, bold: true }).slice(0, 2)
    .forEach((line, i, lines) => text(ctx, line, 160, (lines.length === 1 ? 232 : 224) + i * 19, { size: 14, bold: true }));
}
