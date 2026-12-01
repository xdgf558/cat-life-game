import { describe, expect, it, vi } from 'vitest';
import { daysTogether, milestonesReached, nextDayMilestone } from '../src/core';
import { MILESTONES_SEEN_KEY, storageSeen } from '../src/app/milestonesSeen';
import { MemoryStorage } from '../src/platform/mock';
import { freshState } from './helpers';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('和小橘在一起的第几天', () => {
  it('创建当天是第 1 天，跨过 0 点就是第 2 天', () => {
    expect(daysTogether(at(2026, 11, 16, 8), at(2026, 11, 16, 23, 59))).toBe(1);
    expect(daysTogether(at(2026, 11, 16, 23, 59), at(2026, 11, 17, 0, 1))).toBe(2);
  });

  it('跨月、跨年、闰年二月都按自然日算', () => {
    expect(daysTogether(at(2026, 10, 31), at(2026, 11, 1))).toBe(2);
    expect(daysTogether(at(2026, 12, 31, 23), at(2027, 1, 1, 1))).toBe(2);
    expect(daysTogether(at(2028, 2, 28), at(2028, 3, 1))).toBe(3);
    expect(daysTogether(at(2026, 1, 1), at(2026, 4, 10))).toBe(100);
  });

  it('系统时间倒退到创建之前时最少是第 1 天', () => {
    expect(daysTogether(at(2026, 11, 16), at(2026, 11, 10))).toBe(1);
    expect(daysTogether(at(2026, 11, 16), at(2026, 11, 16, 1))).toBe(1);
  });
});

describe('相伴纪念日', () => {
  const state = freshState(at(2026, 1, 1, 9));
  const dayN = (n: number) => at(2026, 1, n, 20);

  it('第 6 天没有，第 7 天有一周；第 30 天有一周和满月；第 60 天多了两个月（PR D）；第 100 天四个都有', () => {
    const days = (n: number) => milestonesReached(state, n <= 31 ? dayN(n) : at(2026, 1, 1) + (n - 1) * 86_400_000)
      .filter((id) => id.startsWith('day'));
    expect(days(6)).toEqual([]);
    expect(days(7)).toEqual(['day7']);
    expect(days(30)).toEqual(['day7', 'day30']);
    expect(days(59)).toEqual(['day7', 'day30']);
    expect(days(60)).toEqual(['day7', 'day30', 'day60']);
    expect(days(100)).toEqual(['day7', 'day30', 'day60', 'day100']);
  });

  it('不传 now 时按存档最后修改时间算，原来的调用不变', () => {
    const s = freshState(at(2026, 1, 1));
    s.updatedAt = dayN(8);
    expect(milestonesReached(s)).toEqual(['day7']);
  });

  it('一次跨过多个节点只弹最高的一张，其余记为看过；看过的不再弹', () => {
    expect(nextDayMilestone(state, dayN(3), [])).toEqual({ show: null, seen: [] });
    const day40 = at(2026, 2, 9, 20);
    expect(nextDayMilestone(state, day40, [])).toEqual({ show: 'day30', seen: ['day7', 'day30'] });
    expect(nextDayMilestone(state, day40, ['day7', 'day30']).show).toBeNull();
    expect(nextDayMilestone(state, dayN(8), ['day7']).show).toBeNull();
    // 看过第一周、第 30 天回来：只弹满月
    expect(nextDayMilestone(state, dayN(30), ['day7'])).toEqual({ show: 'day30', seen: ['day7', 'day30'] });
  });
});

describe('已弹纪念日记录（独立存储键）', () => {
  it('读写、清空都用 milestones_seen，坏数据当作没看过', () => {
    const storage = new MemoryStorage();
    const seen = storageSeen(storage);
    expect(seen.load()).toEqual([]);
    seen.save(['day7', 'day30']);
    expect(storage.get(MILESTONES_SEEN_KEY)).toBe('["day7","day30"]');
    expect(storageSeen(storage).load()).toEqual(['day7', 'day30']);
    seen.clear();
    expect(storage.get(MILESTONES_SEEN_KEY)).toBeNull();
    storage.set(MILESTONES_SEEN_KEY, '{oops');
    expect(seen.load()).toEqual([]);
    storage.set(MILESTONES_SEEN_KEY, '["day7", 3, null]');
    expect(seen.load()).toEqual(['day7']);
  });

  it('存储出错时不抛出，游戏照常', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = { get: () => { throw Error('x'); }, set: () => { throw Error('x'); }, remove: () => { throw Error('x'); } };
    const seen = storageSeen(broken);
    expect(seen.load()).toEqual([]);
    expect(() => seen.save(['day7'])).not.toThrow();
    expect(() => seen.clear()).not.toThrow();
  });
});
