import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  DEFAULT_AD_CONFIG,
  Game,
  MINUTE,
  sequenceRng,
  tutorialStep,
  type GameEvent,
  type GameState,
} from '../src/core';
import { T0 } from './helpers';

function newGame(state: GameState, clock: { now: number }) {
  // 随机数全给 0：教程外这会让每次取料都产出二级，用来确认教程期间只产出一级
  return new Game(state, { now: () => clock.now, rng: sequenceRng([0]), adConfig: () => DEFAULT_AD_CONFIG });
}

describe('新手前三分钟', () => {
  it('4 次取料、3 次合成、带回家、逗玩，拍到「抱住小布球」后结束', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    const game = newGame(state, clock);
    const events: GameEvent['type'][] = [];
    game.on((e) => events.push(e.type));
    game.start();
    const energy = state.energy.current;

    // 先在家里见小橘，摸一下
    expect(tutorialStep(state)).toBe('meet');
    expect(game.pet()).toMatchObject({ ok: true });
    expect(tutorialStep(state)).toBe('gather');
    for (let i = 0; i < 4; i++) {
      const r = game.tapGenerator('cloth');
      expect(r).toMatchObject({ ok: true, item: 'cloth_1' });
      expect(tutorialStep(state)).toBe(i < 3 ? 'gather' : 'merge');
    }
    expect(state.energy.current).toBe(energy); // 教程期间不消耗体力

    expect(game.moveItem(0, 1)).toEqual({ kind: 'merged', item: 'cloth_2' });
    expect(game.moveItem(2, 3)).toEqual({ kind: 'merged', item: 'cloth_2' });
    expect(tutorialStep(state)).toBe('merge');
    expect(game.moveItem(1, 3)).toEqual({ kind: 'merged', item: 'cloth_3' });
    expect(tutorialStep(state)).toBe('bringHome');

    expect(game.bringHome(3)).toMatchObject({ ok: true, item: 'cloth_3' });
    expect(tutorialStep(state)).toBe('play');

    const play = game.playWithToy(0);
    expect(play).toMatchObject({ ok: true, newPhotos: ['photo_toy_01'] });
    expect(tutorialStep(state)).toBe('finish');

    game.finishTutorial();
    expect(tutorialStep(state)).toBe('done');
    expect(events).toContain('photoTaken');
    expect(events).toContain('tutorialFinished');
  });

  it('教程结束后取料恢复 10% 概率产出二级', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    state.tutorialActive = false;
    expect(newGame(state, clock).tapGenerator('cloth')).toMatchObject({ ok: true, item: 'cloth_2' });
  });

  it('中途离开很久，小橘饿了也照样陪玩，教程不会卡住', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    state.board.cells[0] = 'cloth_3';
    const game = newGame(state, clock);
    game.bringHome(0);

    clock.now = T0 + 10 * 60 * MINUTE;
    expect(game.playWithToy(0)).toMatchObject({ ok: true, newPhotos: ['photo_toy_01'] });
  });

  it('教程结束后，饿了仍然不肯玩', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    state.tutorialActive = false;
    state.home.toys.push({ item: 'cloth_3', usesLeft: 3 });
    clock.now = T0 + 10 * 60 * MINUTE;
    expect(newGame(state, clock).playWithToy(0)).toEqual({ ok: false, reason: 'hungry' });
  });

  it('教程期间回家不出现日常瞬间', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    const game = newGame(state, clock); // 随机数为 0：教程外回家必定出现日常瞬间
    expect(game.visitHome().cats[0]!.dailyMoment).toBeNull();
    expect(state.diary.photos).toEqual([]);

    state.tutorialActive = false;
    expect(game.visitHome().cats[0]!.dailyMoment).not.toBeNull();
  });

  it('教程期间离开 10 小时回家，不记「空碗守候」', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    const game = newGame(state, clock);
    clock.now = T0 + 10 * 60 * MINUTE;
    expect(game.visitHome().cats[0]!.hungry).toBe(false);
    expect(state.diary.photos).not.toContain('photo_food_06');
  });

  it('日记里已有其他照片（日常瞬间、空碗守候）时，教程不会提前结束', () => {
    const state = createInitialState(T0);
    state.diary.photos.push('photo_daily_04', 'photo_food_06');
    expect(tutorialStep(state)).toBe('meet');
    state.board.cells[0] = 'cloth_3';
    expect(tutorialStep(state)).toBe('bringHome');
  });

  it('合成过头做成逗猫棒并玩过，回到取料重新做小布球，不会卡住', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    state.board.cells[0] = 'cloth_4';
    const game = newGame(state, clock);
    game.bringHome(0);
    game.playWithToy(0);
    expect(state.diary.photos).toContain('photo_toy_02');
    // 已经开始做过东西了，不会退回「见小橘」
    expect(tutorialStep(state)).toBe('gather');

    state.board.cells[1] = 'cloth_3';
    expect(tutorialStep(state)).toBe('bringHome');
  });

  it('步骤从存档推出来：卖掉布条会退回取料，已有二级材料时直接合成', () => {
    const state = createInitialState(T0);
    state.board.cells[5] = 'cloth_2';
    state.board.cells[9] = 'cloth_1';
    expect(tutorialStep(state)).toBe('gather');
    state.board.cells[10] = 'cloth_1';
    expect(tutorialStep(state)).toBe('merge');
    state.board.cells[10] = null;
    expect(tutorialStep(state)).toBe('gather');
  });
});

describe('先见小橘', () => {
  it('新存档第一步是见小橘，摸过之后去取料', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    expect(tutorialStep(state)).toBe('meet');
    newGame(state, clock).pet();
    expect(tutorialStep(state)).toBe('gather');
  });

  it('更新前就开始了教程的存档不会被拉回见小橘：棋盘或待领取里已有东西就接着做', () => {
    const onBoard = createInitialState(T0);
    onBoard.board.cells[3] = 'cloth_1';
    expect(tutorialStep(onBoard)).toBe('gather');

    const pending = createInitialState(T0);
    pending.board.pending.push('cloth_1');
    expect(tutorialStep(pending)).toBe('gather');

    const toy = createInitialState(T0);
    toy.home.toys.push({ item: 'cloth_3', usesLeft: 3 });
    expect(tutorialStep(toy)).toBe('play');

    // 合成过头做成逗猫棒、已经玩掉了：棋盘和家里都空了，但逗过小橘
    const played = createInitialState(T0);
    played.cats.xiaoju.playCount = 1;
    expect(tutorialStep(played)).toBe('gather');

    const food = createInitialState(T0);
    food.home.food.push('food_3');
    expect(tutorialStep(food)).toBe('gather');
  });

  it('教程结束后不再出现见小橘', () => {
    const state = createInitialState(T0);
    state.tutorialActive = false;
    expect(tutorialStep(state)).toBe('done');
  });
});

describe('重新开始', () => {
  it('清空全部进度回到教程，state 还是同一个对象，并通知存档', () => {
    const clock = { now: T0 };
    const state = createInitialState(T0);
    state.tutorialActive = false;
    state.coins = 999;
    state.diary.photos.push('photo_toy_01');
    state.home.furnitureOwned.push('rug');
    const game = newGame(state, clock);
    const events: GameEvent['type'][] = [];
    game.on((e) => events.push(e.type));

    game.resetProgress();
    expect(game.state).toBe(state);
    expect(state.tutorialActive).toBe(true);
    expect(state.coins).toBe(0);
    expect(state.diary.photos).toEqual([]);
    expect(state.home.furnitureOwned).toEqual([]);
    expect(state.orders.active).toHaveLength(3);
    expect(tutorialStep(state)).toBe('meet');
    expect(events).toContain('stateChanged');
  });
});
