import { balance } from './config';
import { PRIMARY_CAT } from './content';
import { daysTogether } from './day';
import { photoProgress } from './home';
import { CAT_STAGE_LEVELS } from './progression';
import type { GameState } from './state';

/** day60：相伴两个月，不单独做纪念卡，进家时直接弹相伴月报（PR D） */
export type DayMilestoneId = 'day7' | 'day30' | 'day60' | 'day100';
/** growJunior / growAdult：小橘长成少年猫（4 级）、大橘（8 级）的成长纪念卡 */
export type GrowMilestoneId = 'growJunior' | 'growAdult';
export type MilestoneId = 'diaryHalf' | 'diaryFull' | GrowMilestoneId | 'maxLevel' | DayMilestoneId;

export function isGrowMilestone(id: MilestoneId): id is GrowMilestoneId {
  return id === 'growJunior' || id === 'growAdult';
}

/** 相伴纪念日，从小到大排列 */
export const DAY_MILESTONES: readonly { id: DayMilestoneId; days: number }[] = [
  { id: 'day7', days: 7 },
  { id: 'day30', days: 30 },
  { id: 'day60', days: 60 },
  { id: 'day100', days: 100 },
];

export function isDayMilestone(id: MilestoneId): id is DayMilestoneId {
  return DAY_MILESTONES.some((m) => m.id === id);
}

/** now 默认取存档最后修改的时间；界面传当前时间，纪念日才会随日子增长 */
export function milestonesReached(state: GameState, now: number = state.updatedAt): MilestoneId[] {
  const { got, total } = photoProgress(state);
  const result: MilestoneId[] = [];
  if (got > 0 && got >= Math.ceil(total / 2)) result.push('diaryHalf');
  if (got > 0 && got === total) result.push('diaryFull');
  const level = state.cats[PRIMARY_CAT].level;
  if (level >= CAT_STAGE_LEVELS.junior) result.push('growJunior');
  if (level >= CAT_STAGE_LEVELS.adult) result.push('growAdult');
  if (level >= balance().cat.maxLevel) result.push('maxLevel');
  const days = daysTogether(state.createdAt, now);
  for (const m of DAY_MILESTONES) if (days >= m.days) result.push(m.id);
  return result;
}

/**
 * 读入已看记录时补齐：比已经看过的最高节点还低、也已经达成的纪念日直接算看过（PR D 新加的 60 天：
 * 看过百日卡的老玩家一启动就有「60天」徽章，不用等回家）。新达成的纪念卡不在这里，照旧回家时弹
 */
export function backfillSeenDays(state: GameState, now: number, seen: readonly string[]): string[] {
  const order = DAY_MILESTONES.map((m) => m.id);
  const highest = Math.max(-1, ...order.filter((id) => seen.includes(id)).map((id) => order.indexOf(id)));
  const reached = milestonesReached(state, now).filter(isDayMilestone);
  const lower = reached.filter((id) => order.indexOf(id) < highest);
  // 按纪念日先后排（和 nextDayMilestone 的已看列表一样）；不认识的旧记录原样留着
  return [...order.filter((id) => seen.includes(id) || lower.includes(id)), ...seen.filter((id) => !order.includes(id as DayMilestoneId))];
}

/** 带相伴月报的纪念日：满月、两个月（只有月报）、百日 */
export const REPORT_MILESTONES: readonly DayMilestoneId[] = ['day30', 'day60', 'day100'];

/** 只有月报、没有纪念卡的纪念日 */
export function reportOnly(id: MilestoneId): boolean {
  return id === 'day60';
}

/**
 * 该弹哪张纪念日卡。seen 是已经弹过的纪念日（独立存储，不进存档）。
 * 一次跨过多个节点（第 3 天退出、第 40 天回来）只弹最高的那张，其余直接算看过，
 * 之后都能从日记徽章重看。返回要弹的卡和弹完后的「已看」列表。
 * 比已经看过的最高节点还低的不再补弹（PR D 新加的 60 天：已经看过百日卡的老玩家不会倒回去弹两个月）。
 */
export function nextDayMilestone(
  state: GameState, now: number, seen: readonly string[],
): { show: DayMilestoneId | null; seen: DayMilestoneId[] } {
  const reached = milestonesReached(state, now).filter(isDayMilestone);
  const order = DAY_MILESTONES.map((m) => m.id);
  const highestSeen = Math.max(-1, ...order.filter((id) => seen.includes(id)).map((id) => order.indexOf(id)));
  const fresh = reached.filter((id) => !seen.includes(id) && order.indexOf(id) > highestSeen);
  const kept = DAY_MILESTONES.map((m) => m.id).filter((id) => seen.includes(id) || reached.includes(id));
  return { show: fresh[fresh.length - 1] ?? null, seen: kept };
}
