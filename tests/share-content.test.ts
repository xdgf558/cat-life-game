import { afterEach, expect, it, vi } from 'vitest';
import { isRarePhoto, noteShareTitle, OFFLINE_NOTES, PHOTOS } from '../src/core';
import type { ShareCard } from '../src/platform/types';

afterEach(() => vi.unstubAllGlobals());

it.each(OFFLINE_NOTES)('用玩家的口吻分享小纸条「%s」', (note) => {
  const title = noteShareTitle(note);
  expect(title).toBe('我家小橘今天' + note.replace(/你/g, '我'));
  expect(title).not.toContain('你');
});

it('36 张日记照片中，只有这 5 个有条件的日常瞬间标为稀有', () => {
  expect(PHOTOS.filter(isRarePhoto).map((p) => p.title)).toEqual([
    '清晨伸懒腰', '雨天看窗', '深夜跑酷', '光斑打滚', '玩具大集合',
  ]);
  expect(PHOTOS.filter((p) => !isRarePhoto(p))).toHaveLength(31);
});
