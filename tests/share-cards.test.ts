import { afterEach, expect, it, vi } from 'vitest';
import { configureBalance, milestonesReached, PHOTOS, resetBalance, type PhotoDef } from '../src/core';
import { freshState } from './helpers';

afterEach(() => { resetBalance(); vi.unstubAllGlobals(); });

it('日记里程碑按当前图鉴数量向上取半，满级按配置，旧档重复或停用的照片不重复计数', () => {
  const photos = PHOTOS as PhotoDef[];
  const rest = photos.splice(7);
  try {
    configureBalance({ cat: { maxLevel: 4 } });
    const state = freshState();
    state.diary.photos = [photos[0]!.id, 'old_photo', ...photos.slice(0, 3).map((p) => p.id)];
    expect(milestonesReached(state)).toEqual([]);
    state.diary.photos.push(photos[3]!.id);
    expect(milestonesReached(state)).toEqual(['diaryHalf']);
    state.diary.photos.push(...photos.slice(4).map((p) => p.id));
    state.cats.xiaoju.level = 4;
    // 4 级同时是少年猫的成长节点
    expect(milestonesReached(state)).toEqual(['diaryHalf', 'diaryFull', 'growJunior', 'maxLevel']);
  } finally {
    photos.push(...rest);
  }
});
