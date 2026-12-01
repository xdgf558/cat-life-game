import { catStageOf, type CatStage } from '../core';
import type { ImageLike } from '../platform/types';
import type { Images } from './images';

/** 小橘的姿势：每个成长阶段都有同样的 8 张立绘，外加 4 帧走路 */
export type CatPose = 'idle' | 'play' | 'happy' | 'eat' | 'hungry' | 'pet' | 'walk' | 'sleep';

/** 以脚底为准放大：少年猫 1.08×，大橘 1.15×（成长立绘本身和小奶猫占画布的比例差不多） */
export const CAT_STAGE_SCALE: Readonly<Record<CatStage, number>> = { kitten: 1, junior: 1.08, adult: 1.15 };

export const CAT_STAGE_NAME: Readonly<Record<CatStage, string>> = { kitten: '小奶猫', junior: '少年猫', adult: '大橘' };

export function catKey(stage: CatStage, pose: CatPose | `walk_${1 | 2 | 3 | 4}`): string {
  return stage === 'kitten' ? `cat_${pose}` : `cat_${stage}_${pose}`;
}

const STAGE_POSES = ['idle', 'happy', 'hungry', 'sleep', 'pet', 'play', 'eat', 'walk', 'walk_1', 'walk_2', 'walk_3', 'walk_4'] as const;

/** 这个成长阶段的 12 张图都加载好了吗（小奶猫的图在主包和 content，按原来的逐张回退，算一直可用） */
export function stageReady(images: Images, stage: CatStage): boolean {
  return stage === 'kitten' || STAGE_POSES.every((pose) => images.get(catKey(stage, pose)));
}

/**
 * 实际画哪个阶段：成长立绘在 growth 分包里，这个阶段的全部姿势都加载好之前整只画小奶猫；
 * 一旦切过去，所有姿势都是这个阶段的，不会摸一下又变回小奶猫
 */
export function shownStage(images: Images, level: number): CatStage {
  const stage = catStageOf(level);
  return stageReady(images, stage) ? stage : 'kitten';
}

/**
 * 取立绘。小奶猫：这个姿势 → 抚摸缺图用开心 → 端坐。
 * 长大后：这个阶段的姿势 → 这个阶段的端坐（不混进小奶猫的图）→ 小奶猫的回退
 */
export function catImage(images: Images, stage: CatStage, pose: CatPose): ImageLike | undefined {
  const key = catImageKey(images, stage, pose);
  return key ? images.get(key) : undefined;
}

/** catImage 实际取的是哪张图（点击轮廓按它查） */
export function catImageKey(images: Images, stage: CatStage, pose: CatPose): string | undefined {
  const has = (key: string) => (images.get(key) ? key : undefined);
  const kitten = () => has(catKey('kitten', pose)) ?? (pose === 'pet' ? has('cat_happy') : undefined) ?? has('cat_idle');
  if (stage === 'kitten') return kitten();
  return has(catKey(stage, pose)) ?? has(catKey(stage, 'idle')) ?? kitten();
}

/** 走路 4 帧：这个阶段 4 帧都在才逐帧播；否则用小奶猫的 4 帧（阶段退回时）或返回 null（滑过去） */
export function walkFrames(images: Images, stage: CatStage): ImageLike[] | null {
  const get = (s: CatStage) => {
    const frames = ([1, 2, 3, 4] as const).map((i) => images.get(catKey(s, `walk_${i}`)));
    return frames.every(Boolean) ? (frames as ImageLike[]) : null;
  };
  return stage === 'kitten' ? get('kitten') : get(stage);
}
