import { balance } from './config';
import { spendEnergy } from './energy';
import { energyValue, itemId, nextLevel, type Chain, type ItemId } from './items';
import { chainUnlocked } from './progression';
import type { Rng } from './rng';
import type { GameState } from './state';

/** 物品放进第一个空格；棋盘满了进待领取栏，不会丢失。返回格子下标，进待领取栏时为 -1 */
export function placeItem(state: GameState, item: ItemId): number {
  const idx = state.board.cells.indexOf(null);
  if (idx === -1) {
    state.board.pending.push(item);
    return -1;
  }
  state.board.cells[idx] = item;
  return idx;
}

export type MoveResult =
  | { kind: 'moved' }
  | { kind: 'merged'; item: ItemId }
  | { kind: 'swapped' }
  | { kind: 'invalid' };

/** 拖动：目标为空则移动；相同物品且未满级则合成；否则交换位置 */
export function moveItem(state: GameState, from: number, to: number): MoveResult {
  const cells = state.board.cells;
  if (from === to || !inRange(cells, from) || !inRange(cells, to)) return { kind: 'invalid' };
  const a = cells[from];
  const b = cells[to];
  if (!a) return { kind: 'invalid' };
  if (!b) {
    cells[to] = a;
    cells[from] = null;
    return { kind: 'moved' };
  }
  const merged = a === b ? nextLevel(a) : null;
  if (merged) {
    cells[to] = merged;
    cells[from] = null;
    return { kind: 'merged', item: merged };
  }
  cells[to] = a;
  cells[from] = b;
  return { kind: 'swapped' };
}

/** 从待领取栏取出最早的一件放到空格。没有空格或栏为空时返回 null */
export function claimPending(state: GameState): ItemId | null {
  const idx = state.board.cells.indexOf(null);
  if (idx === -1 || state.board.pending.length === 0) return null;
  const item = state.board.pending.shift()!;
  state.board.cells[idx] = item;
  return item;
}

export function sellPrice(item: ItemId): number {
  const full = energyValue(item) * balance().orders.wagePerEnergy;
  return Math.max(1, Math.floor(full * balance().sellRatio));
}

/** 卖掉一格里的物品，返回得到的金币；空格返回 0 */
export function sellItem(state: GameState, index: number): number {
  const item = state.board.cells[index];
  if (!item) return 0;
  const price = sellPrice(item);
  state.board.cells[index] = null;
  state.coins += price;
  return price;
}

export type GeneratorResult =
  | { ok: true; item: ItemId; cell: number }
  | { ok: false; reason: 'locked' | 'noEnergy' };

/**
 * 点击生成器：消耗 1 体力，产出 1 个一级材料，10% 概率直接产出二级。
 * 教程期间只产出一级，保证正好是「4 次取料、3 次合成」。
 */
export function tapGenerator(
  state: GameState,
  chain: Chain,
  now: number,
  rng: Rng,
): GeneratorResult {
  if (!chainUnlocked(state, chain)) return { ok: false, reason: 'locked' };
  if (!spendEnergy(state, balance().generator.cost, now)) return { ok: false, reason: 'noEnergy' };
  const level =
    !state.tutorialActive && rng.next() < balance().generator.level2Chance ? 2 : 1;
  const item = itemId(chain, level);
  return { ok: true, item, cell: placeItem(state, item) };
}

/** 统计棋盘上（不含待领取栏）每种物品的数量 */
export function countOnBoard(state: GameState): Map<ItemId, number> {
  const m = new Map<ItemId, number>();
  for (const c of state.board.cells) if (c) m.set(c, (m.get(c) ?? 0) + 1);
  return m;
}

/** 取走棋盘上的一件指定物品，返回是否成功 */
export function takeFromBoard(state: GameState, item: ItemId): boolean {
  const idx = state.board.cells.indexOf(item);
  if (idx === -1) return false;
  state.board.cells[idx] = null;
  return true;
}

function inRange(arr: unknown[], i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < arr.length;
}
