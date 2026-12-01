import { describe, expect, it } from 'vitest';
import { addXp, balance, catStageOf, milestonesReached } from '../src/core';
import { CAT_STAGE_SCALE, catImage, catKey, shownStage, walkFrames } from '../src/render/catArt';
import { ASSETS, SUBPACKAGE_ORDER } from '../src/render/assetList';
import type { Images } from '../src/render/images';
import type { ImageLike } from '../src/platform/types';
import { freshState } from './helpers';

/** 只认 have 里这些图的假图片库 */
function fakeImages(have: string[]): Images {
  const set = new Set(have);
  return { get: (key: string) => (set.has(key) ? ({ width: 1, height: 1, path: key } as unknown as ImageLike) : undefined) } as unknown as Images;
}
const path = (img: ImageLike | undefined) => (img as { path?: string } | undefined)?.path;

describe('小猫会长大：阶段', () => {
  it('1～3 级小奶猫，4～7 级少年猫，8～10 级大橘', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(catStageOf)).toEqual([
      'kitten', 'kitten', 'kitten', 'junior', 'junior', 'junior', 'junior', 'adult', 'adult', 'adult',
    ]);
  });

  it('升到 4 级、8 级时分别达成 growJunior、growAdult（不进存档，按等级算）', () => {
    const s = freshState();
    const xpFor = (level: number) => balance().cat.levelXp[level - 1]!;
    addXp(s.cats.xiaoju, xpFor(4) - 1);
    expect(milestonesReached(s)).not.toContain('growJunior');
    addXp(s.cats.xiaoju, 1);
    expect(s.cats.xiaoju.level).toBe(4);
    expect(milestonesReached(s)).toEqual(['growJunior']);
    addXp(s.cats.xiaoju, xpFor(8) - xpFor(4));
    expect(s.cats.xiaoju.level).toBe(8);
    expect(milestonesReached(s)).toEqual(['growJunior', 'growAdult']);
    expect(JSON.stringify(s)).not.toContain('grow');
  });
});

describe('小猫会长大：取图和回退', () => {
  const growth = (stage: 'junior' | 'adult') =>
    ['idle', 'happy', 'hungry', 'sleep', 'pet', 'play', 'eat', 'walk', 'walk_1', 'walk_2', 'walk_3', 'walk_4'].map((p) => `cat_${stage}_${p}`);
  const kitten = ['cat_idle', 'cat_happy', 'cat_play', 'cat_pet', 'cat_walk', 'cat_walk_1', 'cat_walk_2', 'cat_walk_3', 'cat_walk_4', 'cat_sleep'];

  it('成长立绘没下载好时整只退回小奶猫；下载好后按等级画', () => {
    expect(shownStage(fakeImages(kitten), 5)).toBe('kitten');
    expect(shownStage(fakeImages([...kitten, ...growth('junior')]), 5)).toBe('junior');
    expect(shownStage(fakeImages([...kitten, ...growth('junior')]), 9)).toBe('kitten');
    expect(shownStage(fakeImages([...kitten, ...growth('junior'), ...growth('adult')]), 9)).toBe('adult');
    expect(shownStage(fakeImages([...kitten, ...growth('adult')]), 2)).toBe('kitten');
    // 这个阶段缺任何一张（例如抚摸图还没解码好）都先整只画小奶猫，摸的时候不会大橘、小奶猫来回变
    expect(shownStage(fakeImages([...kitten, ...growth('adult').filter((k) => k !== 'cat_adult_pet')]), 9)).toBe('kitten');
  });

  it('取图顺序：长大后是这个阶段的姿势 → 这个阶段的端坐（不混进小奶猫）；小奶猫是姿势 → 抚摸缺图用开心 → 端坐', () => {
    const all = fakeImages([...kitten, ...growth('junior')]);
    expect(path(catImage(all, 'junior', 'sleep'))).toBe('cat_junior_sleep');
    expect(path(catImage(fakeImages([...kitten, 'cat_junior_idle']), 'junior', 'sleep'))).toBe('cat_junior_idle');
    expect(path(catImage(fakeImages(kitten), 'kitten', 'pet'))).toBe('cat_pet');
    expect(path(catImage(fakeImages(['cat_idle', 'cat_happy']), 'junior', 'pet'))).toBe('cat_happy');
    expect(path(catImage(fakeImages(['cat_idle']), 'adult', 'eat'))).toBe('cat_idle');
    expect(catKey('kitten', 'walk_2')).toBe('cat_walk_2');
    expect(catKey('adult', 'walk_2')).toBe('cat_adult_walk_2');
  });

  it('走路 4 帧：这个阶段 4 帧齐了才逐帧播，缺一帧就滑过去', () => {
    expect(walkFrames(fakeImages([...kitten, ...growth('junior')]), 'junior')!.map(path)).toEqual(
      [1, 2, 3, 4].map((i) => `cat_junior_walk_${i}`));
    expect(walkFrames(fakeImages(growth('junior').filter((k) => k !== 'cat_junior_walk_3')), 'junior')).toBeNull();
    expect(walkFrames(fakeImages(kitten), 'kitten')!.map(path)).toEqual([1, 2, 3, 4].map((i) => `cat_walk_${i}`));
  });

  it('体型比例 1.00 / 1.08 / 1.15', () => {
    expect(CAT_STAGE_SCALE).toEqual({ kitten: 1, junior: 1.08, adult: 1.15 });
  });

  it('24 张成长立绘都放 growth 分包（不进主包），排在 content 后面、photos 前面', () => {
    const grown = ASSETS.filter((a) => /^cat_(junior|adult)_/.test(a.key));
    expect(grown).toHaveLength(24);
    expect(new Set(grown.map((a) => a.pkg))).toEqual(new Set(['growth']));
    expect(SUBPACKAGE_ORDER).toEqual(['content', 'growth', 'photos', 'second_cat', 'themes', 'album']);
  });
});
