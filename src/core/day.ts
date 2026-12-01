/**
 * 自然日编号，形如 20261116，按设备本地时区 0 点切换。
 * 可比较大小：后一天的编号一定更大。
 */
export function dayKeyOf(now: number): number {
  const d = new Date(now);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/**
 * 日期不允许倒退：玩家把手机日期调回前一天时，仍视为记录里的那一天，
 * 这样当天次数不会被「恢复」。
 */
export function monotonicDayKey(now: number, lastDayKey: number): number {
  return Math.max(dayKeyOf(now), lastDayKey);
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** 把日编号换成那天 0 点的 UTC 时间戳，只用来算两个日编号之间差几天 */
function utcOfDayKey(key: number): number {
  return Date.UTC(Math.floor(key / 10000), Math.floor(key / 100) % 100 - 1, key % 100);
}

/**
 * 和小橘在一起的第几天：创建存档当天是第 1 天，每跨过一个本地 0 点加 1。
 * 中间几天没打开也照常增长；系统时间倒退到创建之前时最少为 1。
 */
export function daysTogether(createdAt: number, now: number): number {
  const diff = Math.round((utcOfDayKey(dayKeyOf(now)) - utcOfDayKey(dayKeyOf(createdAt))) / 86_400_000);
  return Math.max(1, diff + 1);
}
