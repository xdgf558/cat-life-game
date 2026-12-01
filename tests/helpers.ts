import { createInitialState, type GameState, type ItemId } from '../src/core';

/** 2026-11-16 12:00 本地时间 */
export const T0 = new Date(2026, 10, 16, 12, 0, 0).getTime();

/** 已结束教程的新存档 */
export function freshState(now = T0): GameState {
  const s = createInitialState(now);
  s.tutorialActive = false;
  return s;
}

/** 把指定物品依次放进棋盘前几格 */
export function fillBoard(s: GameState, items: ItemId[]): void {
  items.forEach((it, i) => (s.board.cells[i] = it));
}

/** 把棋盘填满某个物品 */
export function fillAll(s: GameState, item: ItemId): void {
  s.board.cells.fill(item);
}
