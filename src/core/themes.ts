import { balance } from './config';
import { FURNITURE, furnitureDef, ROOM_SKINS, roomSkinDef, type FurnitureId, type RoomId, type RoomSkinId } from './content';
import { dayKeyOf } from './day';
import { roomUnlocked } from './progression';
import { seededRng } from './rng';
import { seasonOf } from './seasons';
import { progressLevel, type GameState } from './state';

/**
 * 主题家具和墙地换色（《长线留存开发包》PR B）：和阳光阳台一起在小橘 8 级开放；
 * 部分主题家具还要雪球的亲密度；每晚 22:00～24:00 有 1～3 件打六折。
 */

/** 夜间特价能挑到的：16 件主题家具 + 3 种要买的换色 */
export type ThemeGoodId = FurnitureId | Exclude<RoomSkinId, 'skin_default'>;

export const THEME_GOODS: readonly ThemeGoodId[] = [
  ...FURNITURE.filter((f) => f.theme).map((f) => f.id),
  ...ROOM_SKINS.filter((s) => s.price > 0).map((s) => s.id as Exclude<RoomSkinId, 'skin_default'>),
];

function isSkin(id: ThemeGoodId): id is Exclude<RoomSkinId, 'skin_default'> {
  return id.startsWith('skin_');
}

/** 主题家具、换色在小橘几级开放（跟着阳台） */
export function themeUnlockLevel(): number {
  return balance().unlocks.find((u) => u.kind === 'room' && u.id === 'balcony')?.level ?? Number.POSITIVE_INFINITY;
}

export function themesUnlocked(state: GameState): boolean {
  return progressLevel(state) >= themeUnlockLevel();
}

/** 为什么还买不了（不看金币、不看有没有）；null 是能买 */
export type FurnitureLock =
  | { kind: 'room'; room: RoomId }
  | { kind: 'theme'; level: number }
  | { kind: 'xueqiu'; level: number };

export function furnitureLock(state: GameState, id: FurnitureId): FurnitureLock | null {
  const def = furnitureDef(id);
  if (def.theme && !themesUnlocked(state)) return { kind: 'theme', level: themeUnlockLevel() };
  if (!roomUnlocked(state, def.room)) return { kind: 'room', room: def.room };
  if (def.xueqiuLevel && (state.cats.xueqiu?.level ?? 0) < def.xueqiuLevel) return { kind: 'xueqiu', level: def.xueqiuLevel };
  return null;
}

/** 现在是不是夜间特价时段（本地时间） */
export function isNightSaleTime(now: number): boolean {
  const { saleFromHour, saleToHour } = balance().themes;
  const h = new Date(now).getHours();
  return h >= saleFromHour && h < saleToHour;
}

/**
 * 今晚打折的几件：按日期定（同一晚反复进店都一样，换一天换一批），不在特价时段返回空。
 * 从全部 19 件里挑，不看买没买过（买下一件不会换出另一件来）
 */
export function nightSale(now: number): ThemeGoodId[] {
  if (!isNightSaleTime(now)) return [];
  const { saleMin, saleMax } = balance().themes;
  const rng = seededRng(dayKeyOf(now) * 7919 + 11);
  const count = Math.min(THEME_GOODS.length, saleMin + Math.floor(rng.next() * (saleMax - saleMin + 1)));
  const pool = [...THEME_GOODS];
  const out: ThemeGoodId[] = [];
  while (out.length < count) out.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]!);
  return out;
}

function basePrice(id: ThemeGoodId): number {
  return isSkin(id) ? roomSkinDef(id).price : furnitureDef(id).price ?? 0;
}

/** 折后价：原价 × 六折，取整到 10 */
export function salePrice(price: number): number {
  const { saleRate, saleRoundTo } = balance().themes;
  return Math.round((price * saleRate) / saleRoundTo) * saleRoundTo;
}

/** 现在买要多少金币（家具和换色都用）：今晚打折的是折后价 */
export function priceNow(id: FurnitureId | RoomSkinId, now: number): number {
  const price = id.startsWith('skin_') ? roomSkinDef(id as RoomSkinId).price : furnitureDef(id as FurnitureId).price ?? 0;
  if (price <= 0) return price;
  return nightSale(now).includes(id as ThemeGoodId) ? salePrice(basePrice(id as ThemeGoodId)) : price;
}

export type SkinResult =
  | { ok: true; skin: RoomSkinId; price: number }
  | { ok: false; reason: 'owned' | 'themeLocked' | 'notEnoughCoins' | 'notOwned' }
  | { ok: false; reason: 'priceChanged'; price: number };

/** 买下一种墙地换色，买下就换上。quoted 是玩家按下时看到的价格，和现在不一样就不买（同 buyFurniture） */
export function buyRoomSkin(state: GameState, id: RoomSkinId, now: number, quoted: number | null = null): SkinResult {
  if (state.home.skinsOwned.includes(id)) return { ok: false, reason: 'owned' };
  if (!themesUnlocked(state)) return { ok: false, reason: 'themeLocked' };
  const price = priceNow(id, now);
  if (quoted !== null && quoted !== price) return { ok: false, reason: 'priceChanged', price };
  if (state.coins < price) return { ok: false, reason: 'notEnoughCoins' };
  state.coins -= price;
  state.home.skinsOwned.push(id);
  state.home.activeSkin = id;
  return { ok: true, skin: id, price };
}

/** 换上已经有的换色（默认的随时能换回去） */
export function equipRoomSkin(state: GameState, id: RoomSkinId): SkinResult {
  if (!state.home.skinsOwned.includes(id)) return { ok: false, reason: 'notOwned' };
  state.home.activeSkin = id;
  return { ok: true, skin: id, price: 0 };
}

/**
 * 现在是哪套主题的季节：12～2 月暖冬茶室、3～5 月樱春阳台；夏秋没有对应主题。
 * 家具店里给这一页标「当季」，全年照样都能买
 */
export function seasonalTheme(now: number): 'winter' | 'spring' | null {
  const s = seasonOf(now);
  return s === 'winter' ? 'winter' : s === 'spring' ? 'spring' : null;
}
