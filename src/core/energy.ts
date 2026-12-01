import { balance } from './config';
import type { GameState } from './state';

/** 按经过的时间结算自然恢复。时间倒退时不恢复，只重置计时起点 */
export function settleEnergy(state: GameState, now: number): number {
  const { max, regenIntervalMs } = balance().energy;
  const e = state.energy;
  if (now < e.updatedAt) {
    e.updatedAt = now;
    return e.current;
  }
  if (e.current >= max) {
    e.updatedAt = now;
    return e.current;
  }
  const ticks = Math.floor((now - e.updatedAt) / regenIntervalMs);
  if (ticks > 0) {
    e.current = Math.min(max, e.current + ticks);
    e.updatedAt = e.current >= max ? now : e.updatedAt + ticks * regenIntervalMs;
  }
  return e.current;
}

/** 距离下一点体力恢复还有多少毫秒；已满时为 0 */
export function msToNextEnergy(state: GameState, now: number): number {
  const { max, regenIntervalMs } = balance().energy;
  settleEnergy(state, now);
  if (state.energy.current >= max) return 0;
  return regenIntervalMs - (now - state.energy.updatedAt);
}

/** 界面显示用：某一时刻的体力和距离下一点恢复的毫秒数（已满为 0）。不修改存档 */
export function energyView(state: GameState, now: number): { current: number; msToNext: number } {
  const copy = { ...state, energy: { ...state.energy } };
  return { current: settleEnergy(copy, now), msToNext: msToNextEnergy(copy, now) };
}

/** 消耗体力。教程期间不消耗。体力不够时返回 false，不扣 */
export function spendEnergy(state: GameState, amount: number, now: number): boolean {
  if (state.tutorialActive) return true;
  settleEnergy(state, now);
  const { max } = balance().energy;
  if (state.energy.current < amount) return false;
  // 从满体力开始消耗时，恢复计时从此刻起算
  if (state.energy.current >= max) state.energy.updatedAt = now;
  state.energy.current -= amount;
  return true;
}
