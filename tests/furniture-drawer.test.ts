import { describe, expect, it } from 'vitest';
import {
  addXp, balance, defaultPlacement, furnitureGroup, placementOf, placeThemeSet, seasonalTheme, storedByNewest, storeThemeSet,
  type FurnitureId,
} from '../src/core';
import { freshState } from './helpers';

const on = (month: number, day = 15) => new Date(2026, month - 1, day, 12).getTime();

function owning(ids: FurnitureId[], placed: FurnitureId[] = [], level = 5) {
  const s = freshState();
  addXp(s.cats.xiaoju, balance().cat.levelXp[level - 1]!);
  s.home.furnitureOwned = [...ids];
  s.home.layout = placed.map(defaultPlacement);
  return s;
}

describe('家具仓库分类与整套摆出（主题家具整理）', () => {
  it('家具分三类：日常（基础家具、礼物）、暖冬、樱春', () => {
    expect(furnitureGroup('rug')).toBe('basic');
    expect(furnitureGroup('gift_ajian')).toBe('basic');
    expect(furnitureGroup('winter_kotatsu')).toBe('winter');
    expect(furnitureGroup('spring_sakura_pot')).toBe('spring');
  });

  it('仓库新买的排在前面；按类过滤', () => {
    const s = owning(['rug', 'winter_heater', 'plant', 'winter_lamp'], ['plant']);
    expect(storedByNewest(s)).toEqual(['winter_lamp', 'winter_heater', 'rug']);
    expect(storedByNewest(s, 'winter')).toEqual(['winter_lamp', 'winter_heater']);
    expect(storedByNewest(s, 'basic')).toEqual(['rug']);
    expect(storedByNewest(s, 'spring')).toEqual([]);
  });

  it('整套摆出：这套收在仓库的都回默认位置，已经摆着的不动，房间没开放的（阳台串灯，8 级前）跳过；返回摆出了几件', () => {
    const s = owning(['winter_kotatsu', 'winter_heater', 'winter_fairy_lights', 'rug'], ['winter_kotatsu']);
    s.home.layout[0]!.x = 0.3;
    expect(placeThemeSet(s, 'winter')).toBe(1);
    expect(placementOf(s, 'winter_heater')).toMatchObject(defaultPlacement('winter_heater'));
    expect(placementOf(s, 'winter_kotatsu')!.x).toBe(0.3);
    expect(placementOf(s, 'winter_fairy_lights')).toBeUndefined();
    expect(placementOf(s, 'rug')).toBeUndefined();
    // 8 级开放阳台后，串灯也能摆出来
    const big = owning(['winter_fairy_lights'], [], 8);
    expect(placeThemeSet(big, 'winter')).toBe(1);
    expect(placementOf(big, 'winter_fairy_lights')!.room).toBe('balcony');
  });

  it('整套收起：只收这套主题摆着的，别的家具不动；返回收起了几件', () => {
    const s = owning(['winter_kotatsu', 'winter_heater', 'rug', 'spring_sakura_pot'], ['winter_kotatsu', 'winter_heater', 'rug']);
    expect(storeThemeSet(s, 'winter')).toBe(2);
    expect(s.home.layout.map((p) => p.id)).toEqual(['rug']);
    expect(storeThemeSet(s, 'spring')).toBe(0);
  });

  it('当季主题：12～2 月暖冬、3～5 月樱春，夏秋没有', () => {
    for (const m of [12, 1, 2]) expect(seasonalTheme(on(m))).toBe('winter');
    for (const m of [3, 4, 5]) expect(seasonalTheme(on(m))).toBe('spring');
    for (const m of [6, 7, 8, 9, 10, 11]) expect(seasonalTheme(on(m))).toBeNull();
  });
});
