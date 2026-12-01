import { energyValue, parseItem } from './items';
import { catOf, type GameState } from './state';

/**
 * 新手前三分钟（设计文档 2.8）的当前步骤。不单独存档，每次从游戏状态推出来，
 * 中途退出再进来也能接着走：
 * - meet：一进游戏先在家里见到小橘，摸摸它
 * - gather：点玩具盒取布条，直到棋盘上的布条、布结够合成一个小布球
 * - merge：把布条两两合成，直到做出小布球
 * - bringHome：把小布球带回家
 * - play：用小布球逗小橘，拍下第一张照片
 * - finish：拍到了「抱住小布球」，看完照片后由界面调用 Game.finishTutorial()
 * - done：教程已结束
 */
export type TutorialStep = 'meet' | 'gather' | 'merge' | 'bringHome' | 'play' | 'finish' | 'done';

/** 教程要做的玩具，以及用它逗小橘拍到的照片 */
export const TUTORIAL_TOY = 'cloth_3';
export const TUTORIAL_PHOTO = 'photo_toy_01';

/** 合成一个小布球需要的一级材料数 */
const TOY_COST = energyValue(TUTORIAL_TOY);

export function tutorialStep(state: GameState): TutorialStep {
  if (!state.tutorialActive) return 'done';
  // 只认教程照片：回家遇到的日常瞬间、饿着等你的「空碗守候」都不算
  if (state.diary.photos.includes(TUTORIAL_PHOTO)) return 'finish';
  if (state.home.toys.some((t) => t.item === TUTORIAL_TOY)) return 'play';

  // 合成过头（做成了逗猫棒）时不算数，回到取料重新做一个小布球，教程不会卡住
  let value = 0;
  let started = state.board.pending.length > 0;
  for (const item of state.board.cells) {
    if (item === TUTORIAL_TOY) return 'bringHome';
    if (!item) continue;
    started = true;
    const { chain, level } = parseItem(item);
    if (chain === 'cloth' && level < parseItem(TUTORIAL_TOY).level) value += energyValue(item);
  }
  if (value >= TOY_COST) return 'merge';
  return started || hasMetCat(state) ? 'gather' : 'meet';
}

/**
 * 是否已经和小橘打过交道：摸过、逗过或喂过，或者家里已经有玩具、零食。
 * 只看已有的状态，不加存档字段：更新前已经开始教程的存档（包括合成过头、把逗猫棒玩掉了的）
 * 直接接着做，不会被拉回「见小橘」
 */
function hasMetCat(state: GameState): boolean {
  const cat = catOf(state);
  return cat.lastPetAt !== null || cat.playCount > 0 || cat.feedCount > 0
    || state.home.toys.length > 0 || state.home.food.length > 0;
}
