import { describe, expect, it } from 'vitest';
import {
  balance,
  claimPending,
  dayKeyOf,
  energyValue,
  energyView,
  itemName,
  monotonicDayKey,
  moveItem,
  msToNextEnergy,
  nextLevel,
  placeItem,
  rollDay,
  sellItem,
  sellPrice,
  sequenceRng,
  settleEnergy,
  spendEnergy,
  tapGenerator,
  MINUTE,
} from '../src/core';
import { T0, fillAll, fillBoard, freshState } from './helpers';

describe('物品', () => {
  it('名字、体力值、升级', () => {
    expect(itemName('cloth_4')).toBe('流苏逗猫棒');
    expect(energyValue('cloth_1')).toBe(1);
    expect(energyValue('wood_5')).toBe(16);
    expect(nextLevel('food_2')).toBe('food_3');
    expect(nextLevel('food_5')).toBeNull();
  });
});

describe('日期', () => {
  it('后一天的编号更大', () => {
    expect(dayKeyOf(T0)).toBe(20261116);
    expect(dayKeyOf(T0 + 12 * 60 * MINUTE)).toBe(20261117);
  });

  it('日期倒退时保持记录里的那一天', () => {
    expect(monotonicDayKey(T0 - 24 * 60 * MINUTE, 20261116)).toBe(20261116);
  });

  it('跨零点重置每日次数，调回前一天不恢复', () => {
    const s = freshState();
    s.ads.used.wage = 2;
    s.orders.rerollsUsedToday = 1;
    const nextDay = new Date(2026, 10, 17, 0, 1).getTime();
    expect(rollDay(s, nextDay)).toBe(true);
    expect(s.ads.used.wage).toBe(0);
    expect(s.orders.rerollsUsedToday).toBe(0);

    s.ads.used.wage = 2;
    expect(rollDay(s, T0)).toBe(false); // 手机日期调回 16 日
    expect(s.ads.used.wage).toBe(2);
  });
});

describe('体力显示', () => {
  it('energyView 算出当前体力和下一点的倒计时，不改存档', () => {
    const s = freshState();
    s.energy = { current: 10, updatedAt: T0 };
    const before = JSON.stringify(s);
    expect(energyView(s, T0 + 5 * MINUTE)).toEqual({ current: 12, msToNext: 1 * MINUTE });
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('体力', () => {
  it('每 2 分钟恢复 1 点，上限 30', () => {
    const s = freshState();
    s.energy = { current: 0, updatedAt: T0 };
    expect(settleEnergy(s, T0 + 5 * MINUTE)).toBe(2);
    expect(msToNextEnergy(s, T0 + 5 * MINUTE)).toBe(1 * MINUTE);
    expect(settleEnergy(s, T0 + 600 * MINUTE)).toBe(balance().energy.max);
  });

  it('从空到满 60 分钟', () => {
    const s = freshState();
    s.energy = { current: 0, updatedAt: T0 };
    expect(settleEnergy(s, T0 + 59 * MINUTE)).toBe(29);
    expect(settleEnergy(s, T0 + 60 * MINUTE)).toBe(30);
  });

  it('满体力时消耗，恢复从消耗时刻起算', () => {
    const s = freshState(T0);
    expect(spendEnergy(s, 1, T0 + 30 * MINUTE)).toBe(true);
    expect(settleEnergy(s, T0 + 31 * MINUTE)).toBe(29);
    expect(settleEnergy(s, T0 + 32 * MINUTE)).toBe(30);
  });

  it('不够时不扣；教程期间不消耗', () => {
    const s = freshState();
    s.energy = { current: 1, updatedAt: T0 };
    expect(spendEnergy(s, 2, T0)).toBe(false);
    expect(s.energy.current).toBe(1);
    s.tutorialActive = true;
    expect(spendEnergy(s, 5, T0)).toBe(true);
    expect(s.energy.current).toBe(1);
  });

  it('时间倒退不会多恢复', () => {
    const s = freshState();
    s.energy = { current: 10, updatedAt: T0 };
    expect(settleEnergy(s, T0 - 60 * MINUTE)).toBe(10);
    expect(settleEnergy(s, T0 - 58 * MINUTE)).toBe(11);
  });
});

describe('棋盘', () => {
  it('相同物品合成高一级，满级时交换', () => {
    const s = freshState();
    fillBoard(s, ['cloth_1', 'cloth_1', 'cloth_5', 'cloth_5', 'wood_2']);
    expect(moveItem(s, 0, 1)).toEqual({ kind: 'merged', item: 'cloth_2' });
    expect(s.board.cells[0]).toBeNull();
    expect(moveItem(s, 2, 3)).toEqual({ kind: 'swapped' });
    expect(moveItem(s, 1, 4)).toEqual({ kind: 'swapped' });
    expect(moveItem(s, 4, 10)).toEqual({ kind: 'moved' });
    expect(moveItem(s, 0, 1)).toEqual({ kind: 'invalid' }); // 空格拖不动
  });

  it('棋盘满了进待领取栏，腾出格子后取出', () => {
    const s = freshState();
    fillAll(s, 'wood_1');
    expect(placeItem(s, 'cloth_2')).toBe(-1);
    expect(s.board.pending).toEqual(['cloth_2']);
    expect(claimPending(s)).toBeNull();
    s.board.cells[7] = null;
    expect(claimPending(s)).toBe('cloth_2');
    expect(s.board.cells[7]).toBe('cloth_2');
  });

  it('半价出售', () => {
    const s = freshState();
    fillBoard(s, ['cloth_4']);
    expect(sellPrice('cloth_1')).toBe(1);
    expect(sellItem(s, 0)).toBe(10); // 8 体力 × 2.5 ÷ 2
    expect(s.coins).toBe(10);
    expect(sellItem(s, 0)).toBe(0);
  });
});

describe('生成器', () => {
  it('消耗 1 体力产出一级材料，10% 概率二级', () => {
    const s = freshState();
    const r1 = tapGenerator(s, 'cloth', T0, sequenceRng([0.5]));
    expect(r1).toMatchObject({ ok: true, item: 'cloth_1', cell: 0 });
    const r2 = tapGenerator(s, 'cloth', T0, sequenceRng([0.05]));
    expect(r2).toMatchObject({ ok: true, item: 'cloth_2', cell: 1 });
    expect(s.energy.current).toBe(28);
  });

  it('未解锁的链不能用，没体力不能用', () => {
    const s = freshState();
    expect(tapGenerator(s, 'wood', T0, sequenceRng([0.5]))).toEqual({ ok: false, reason: 'locked' });
    s.energy.current = 0;
    expect(tapGenerator(s, 'cloth', T0, sequenceRng([0.5]))).toEqual({
      ok: false,
      reason: 'noEnergy',
    });
  });
});
