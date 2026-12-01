import { balance, type Unlock } from './config';
import { CUSTOMERS, type CustomerId, type RoomId } from './content';
import type { Chain } from './items';
import { progressLevel, type CatState, type GameState } from './state';

/** 某项内容在亲密度几级开放；解锁表里没有的视为不开放 */
function unlockLevel(kind: Unlock['kind'], id: string): number {
  const u = balance().unlocks.find((x) => x.kind === kind && x.id === id);
  return u ? u.level : Number.POSITIVE_INFINITY;
}

/** 合成链在亲密度几级开放，界面上「几级解锁」的提示用 */
export function chainUnlockLevel(chain: Chain): number {
  return unlockLevel('chain', chain);
}

export function chainUnlocked(state: GameState, chain: Chain): boolean {
  return progressLevel(state) >= unlockLevel('chain', chain);
}

export function roomUnlocked(state: GameState, room: RoomId): boolean {
  return progressLevel(state) >= unlockLevel('room', room);
}

export function unlockedCustomers(state: GameState): CustomerId[] {
  return CUSTOMERS.filter((c) => progressLevel(state) >= unlockLevel('customer', c.id)).map(
    (c) => c.id,
  );
}

/** 升到某一级时新开放的内容，用于界面提示 */
export function unlocksAt(level: number): Unlock[] {
  return balance().unlocks.filter((u) => u.level === level);
}

export function levelForXp(xp: number): number {
  const { levelXp, maxLevel } = balance().cat;
  let level = 1;
  for (let i = 0; i < levelXp.length; i++) if (xp >= levelXp[i]!) level = i + 1;
  return Math.min(level, maxLevel);
}

/**
 * 增加亲密度，返回升到了哪些新等级（可能一次升多级）。
 * 等级只升不降：门槛上调（或远程配置改门槛）后，老存档已经达到的等级和解锁的内容都保留，
 * 亲密度够到下一级的新门槛时再升。
 */
export function addXp(cat: CatState, amount: number): number[] {
  const before = cat.level;
  cat.xp += amount;
  cat.level = Math.max(before, levelForXp(cat.xp));
  const ups: number[] = [];
  for (let l = before + 1; l <= cat.level; l++) ups.push(l);
  return ups;
}

/* ---------- 小猫会长大 ---------- */

/** 成长阶段：小奶猫 → 少年猫 → 大橘，只由亲密度等级决定（不进存档，越常陪它越快长大） */
export type CatStage = 'kitten' | 'junior' | 'adult';

/** 各阶段从几级开始：1～3 级小奶猫，4～7 级少年猫，8～10 级大橘 */
export const CAT_STAGE_LEVELS: Readonly<Record<CatStage, number>> = { kitten: 1, junior: 4, adult: 8 };

export function catStageOf(level: number): CatStage {
  if (level >= CAT_STAGE_LEVELS.adult) return 'adult';
  if (level >= CAT_STAGE_LEVELS.junior) return 'junior';
  return 'kitten';
}
