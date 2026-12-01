import { balance } from './config';
import type { ItemId } from './items';
import { addXp, chainUnlocked } from './progression';
import { seededRng } from './rng';
import type { CatState, DailyWish, GameState, WishGoal } from './state';

/**
 * 今天能抽的心愿：只从已经开放的合成链里抽三、四级物品，不抽五级大件，免得太肝。
 * 小布球链一开始就有；厨房链（亲密度 2 级）开放后才会想吃东西；木工链（4 级）开放后才会想玩木头玩具。
 */
export function wishPool(state: GameState): WishGoal[] {
  const pool: WishGoal[] = [{ kind: 'pet' }, { kind: 'play', item: 'cloth_3' }, { kind: 'play', item: 'cloth_4' }];
  if (chainUnlocked(state, 'food')) pool.push({ kind: 'feed', item: 'food_3' }, { kind: 'feed', item: 'food_4' });
  if (chainUnlocked(state, 'wood')) pool.push({ kind: 'play', item: 'wood_3' }, { kind: 'play', item: 'wood_4' });
  return pool;
}

export function sameWish(a: WishGoal, b: WishGoal): boolean {
  return a.kind === b.kind && (a.kind === 'pet' || a.item === (b as { item: ItemId }).item);
}

/**
 * 今天的心愿：新手教程期间没有；同一天里多次调用结果相同；跨天换一个，尽量不和昨天重复。
 * 按日期确定性生成，同一天重进游戏不会变。没完成就换天也不扣任何东西。
 */
export function ensureDailyWish(state: GameState): DailyWish | null {
  if (state.tutorialActive) return null;
  const current = state.home.wish;
  if (current?.dayKey === state.dayKey) return current;
  const pool = wishPool(state);
  const fresh = current ? pool.filter((g) => !sameWish(g, current.goal)) : pool;
  const choices = fresh.length ? fresh : pool;
  const rng = seededRng(state.dayKey * 31 + 7);
  const goal = choices[Math.min(choices.length - 1, Math.floor(rng.next() * choices.length))]!;
  state.home.wish = { dayKey: state.dayKey, goal, completed: false };
  return state.home.wish;
}

/**
 * 喂食、逗玩、抚摸成功后调用：做的正是今天的心愿就标记完成，给做到的那只猫加亲密度
 * （雪球住进来以后，任一只猫完成都算，每天仍只有一个心愿）。
 * 返回加了多少亲密度和因此升的级；不匹配、已经完成时什么都不做。
 */
export function completeWish(
  state: GameState, cat: CatState, done: WishGoal,
): { bonusXp: number; levelUps: number[] } | null {
  const wish = state.home.wish;
  if (state.tutorialActive || !wish || wish.completed) return null;
  if (wish.dayKey !== state.dayKey || !sameWish(wish.goal, done)) return null;
  wish.completed = true;
  const bonusXp = balance().cat.wishBonusXp;
  return { bonusXp, levelUps: addXp(cat, bonusXp) };
}
