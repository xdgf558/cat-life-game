import { balance } from './config';
import { FURNITURE, furnitureDef, PRIMARY_CAT, type FurnitureId } from './content';
import { daysTogether } from './day';
import { isHungry, isNightHour, isRainyDay, photoProgress } from './home';
import { placementOf } from './layout';
import { roomUnlocked } from './progression';
import { pick, type Rng } from './rng';
import { addPhoto, type GameState } from './state';

/**
 * 珍藏相册：原来那本日记 36 张集齐后才开放的第二本相册。
 * 只是收藏：拍到不加亲密度、不发金币。照片编号和原来的日记一起记在 diary.photos 里，
 * 原来那本的收集进度只数 PHOTOS，所以两本互不影响，存档也不用改。
 */
export type AlbumTier = 'cozy' | 'season' | 'dream';

export const ALBUM_TIERS: readonly { tier: AlbumTier; name: string; stars: string }[] = [
  { tier: 'cozy', name: '温馨', stars: '★' },
  { tier: 'season', name: '珍贵', stars: '★★' },
  { tier: 'dream', name: '梦幻', stars: '★★★' },
];

/** 拍到的条件，写了的都要满足；什么都不写就是随时都可能遇到 */
export interface AlbumReq {
  /** 家里摆着这件家具（顾客送的也算） */
  furniture?: FurnitureId;
  /** 白天 7:00～17:00 */
  day?: true;
  /** 夜里 22:00～4:00 */
  night?: true;
  /** 小橘在睡觉：夜里并且不饿（饿了会醒着喊饿）。梦幻照片都要 */
  asleep?: true;
  /** 本地时间在 [from, to) 点之间 */
  hours?: readonly [number, number];
  /** 今天下雨（冬天画面里是雪） */
  rain?: true;
  /** 小橘心情好 */
  happy?: true;
  /** 月份（1～12） */
  months?: readonly number[];
  /** 某个月的几号到几号 */
  dates?: { month: number; from: number; to: number };
  /** 和小橘在一起至少多少天 */
  daysTogether?: number;
  /** 三位顾客的专属家具都收到了 */
  allGifts?: true;
  /** 卧室开放了 */
  bedroom?: true;
  /** 其余 35 张都拍到了（相册最后一张） */
  allOthers?: true;
}

export interface AlbumPhotoDef {
  id: string;
  tier: AlbumTier;
  title: string;
  req: AlbumReq;
  /** 日记里还没拍到时格子下面的小提示 */
  hint: string;
}

const furn = (n: number, furniture: FurnitureId, title: string, extra: AlbumReq = {}): AlbumPhotoDef => ({
  id: `photo_cozy_${String(n).padStart(2, '0')}`, tier: 'cozy', title, req: { furniture, ...extra },
  hint: `摆上${furnitureDef(furniture).name}`,
});
const cozy = (n: number, title: string, req: AlbumReq, hint: string): AlbumPhotoDef =>
  ({ id: `photo_cozy_${String(n).padStart(2, '0')}`, tier: 'cozy', title, req, hint });
const season = (n: number, title: string, req: AlbumReq, hint: string): AlbumPhotoDef =>
  ({ id: `photo_season_${String(n).padStart(2, '0')}`, tier: 'season', title, req, hint });
const dream = (n: number, title: string, req: AlbumReq = {}): AlbumPhotoDef =>
  ({ id: `photo_dream_${String(n).padStart(2, '0')}`, tier: 'dream', title, req: { asleep: true, happy: true, ...req }, hint: '小橘的梦' });

export const ALBUM: readonly AlbumPhotoDef[] = [
  furn(1, 'window_cushion', '坐垫上的午觉', { day: true }),
  furn(2, 'tunnel', '隧道里的屁股'),
  furn(3, 'plant', '偷吃猫草'),
  furn(4, 'sofa_cover', '踩奶时间'),
  furn(5, 'food_bowl', '碗里的倒影'),
  furn(6, 'water_fountain', '和水流较劲'),
  furn(7, 'wall_shelf', '高处的巡视'),
  furn(8, 'cat_bed', '甜甜圈猫'),
  furn(9, 'rug', '肚皮朝天'),
  furn(10, 'hammock', '吊床摇摇'),
  furn(11, 'bookshelf', '挤进书缝'),
  furn(12, 'gift_ajian', '猫屋门卫'),
  furn(13, 'gift_grandma', '竹垫香箱'),
  furn(14, 'gift_petshop', '被弹到了'),
  cozy(15, '傍晚的窗', { hours: [17, 19] }, '傍晚回家'),
  cozy(16, '追尾巴', {}, '随时可能遇到'),
  cozy(17, '购物袋探险', {}, '随时可能遇到'),
  cozy(18, '占领枕头', { bedroom: true }, '卧室开放后'),

  season(1, '接住春天', { months: [3, 4, 5], day: true }, '春天的白天'),
  season(2, '夏天的风', { months: [6, 7, 8] }, '夏天'),
  season(3, '抱着秋天', { months: [9, 10, 11] }, '秋天'),
  season(4, '第一场雪', { months: [12, 1, 2], rain: true }, '冬天下雪的日子'),
  season(5, '雨夜听雨', { night: true, rain: true, furniture: 'cat_bed' }, '雨夜，窝在猫窝里'),
  season(6, '雨后彩虹', { rain: true, day: true, happy: true }, '雨天的白天，心情好时'),
  season(7, '月光剪影', { night: true, happy: true }, '月夜，心情好时'),
  season(8, '晨雾里的哈欠', { hours: [5, 9], happy: true }, '清晨，心情好时'),
  season(9, '满月纪念', { daysTogether: 30 }, '相伴满 30 天后'),
  season(10, '圣诞彩灯', { dates: { month: 12, from: 20, to: 31 } }, '圣诞节前后'),
  season(11, '新年烟花', { dates: { month: 1, from: 1, to: 7 }, night: true }, '新年的夜里'),
  season(12, '三份礼物的合影', { allGifts: true }, '收齐三位顾客的礼物'),

  dream(1, '星河纸船'),
  dream(2, '月亮上的小鱼旗'),
  dream(3, '鲸鱼背上的云海'),
  dream(4, '樱花雨中飞翔'),
  dream(5, '水母舞会'),
  { ...dream(6, '极光下的约定', { allOthers: true }), hint: '集齐其余 35 张后的梦' },
];

export function albumPhoto(id: string): AlbumPhotoDef | undefined {
  return ALBUM.find((p) => p.id === id);
}

export function albumTier(tier: AlbumTier): (typeof ALBUM_TIERS)[number] {
  return ALBUM_TIERS.find((t) => t.tier === tier)!;
}

/** 原来那本日记 36 张集齐，珍藏相册才开放 */
export function albumOpen(state: GameState): boolean {
  const { got, total } = photoProgress(state);
  return got === total;
}

export function albumProgress(state: GameState, tier?: AlbumTier): { got: number; total: number } {
  const owned = new Set(state.diary.photos);
  const list = ALBUM.filter((p) => !tier || p.tier === tier);
  return { got: list.filter((p) => owned.has(p.id)).length, total: list.length };
}

// 三位顾客送的家具（节日限定家具也不卖，但不算「三份礼物」）
const GIFTS = FURNITURE.filter((f) => f.price === null && !f.festival).map((f) => f.id);

export function albumReqMet(state: GameState, p: AlbumPhotoDef, now: number): boolean {
  const r = p.req;
  const date = new Date(now);
  const hour = date.getHours();
  const month = date.getMonth() + 1;
  // 照片里要拍到家具：必须摆在家里，收进仓库的不算
  const placed = (id: FurnitureId) => !!placementOf(state, id);
  if (r.furniture && !placed(r.furniture)) return false;
  if (r.day && !(hour >= 7 && hour < 17)) return false;
  if (r.night && !isNightHour(hour)) return false;
  if (r.asleep && (!isNightHour(hour) || isHungry(state.cats[PRIMARY_CAT]))) return false;
  if (r.hours && !(hour >= r.hours[0] && hour < r.hours[1])) return false;
  if (r.rain && !isRainyDay(state.dayKey)) return false;
  if (r.happy && state.cats[PRIMARY_CAT].mood < balance().cat.rareMomentMoodAbove) return false;
  if (r.months && !r.months.includes(month)) return false;
  if (r.dates && !(month === r.dates.month && date.getDate() >= r.dates.from && date.getDate() <= r.dates.to)) return false;
  if (r.daysTogether && daysTogether(state.createdAt, now) < r.daysTogether) return false;
  // 三份礼物的合影：设计原文是「三位顾客的专属家具都收到后」，按收到算，收进仓库也不影响
  if (r.allGifts && !GIFTS.every((g) => state.home.furnitureOwned.includes(g))) return false;
  if (r.bedroom && !roomUnlocked(state, 'bedroom')) return false;
  if (r.allOthers && !ALBUM.every((q) => q.id === p.id || state.diary.photos.includes(q.id))) return false;
  return true;
}

/**
 * 回家时抽珍藏照片：每次最多一张。一次随机数落在哪个级别的区间就抽哪个级别
 * （梦幻 / 珍贵 / 温馨各占 balance().album 里的一段），这个级别里条件对上、还没拍到的随机挑一张；
 * 这个级别没有可拍的就这次什么都不出，级别越高越难。新手教程期间和原来那本没集齐时不出。
 */
export function rollAlbumPhoto(state: GameState, now: number, rng: Rng): string | null {
  if (state.tutorialActive || !albumOpen(state)) return null;
  const owned = new Set(state.diary.photos);
  const chance = balance().album;
  const roll = rng.next();
  let from = 0;
  for (const tier of ['dream', 'season', 'cozy'] as const) {
    const to = from + chance[tier];
    if (roll >= from && roll < to) {
      const list = ALBUM.filter((p) => p.tier === tier && !owned.has(p.id) && albumReqMet(state, p, now));
      if (!list.length) return null;
      const id = pick(rng, list).id;
      addPhoto(state, id, now);
      return id;
    }
    from = to;
  }
  return null;
}
