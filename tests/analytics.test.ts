import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SAVE_KEY } from '../src/app/persistence';
import { serialize, type Game } from '../src/core';
import { boot } from '../src/main';
import { createMockPlatform } from '../src/platform/mock';
import type { IDisplay, Platform } from '../src/platform/types';
import { freshState, T0 } from './helpers';

vi.mock('../src/render', () => ({ startRender: vi.fn() }));
beforeEach(() => { vi.setSystemTime(T0); });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function bootGame(platform: Platform): Promise<Game> {
  const display = { onTouch: vi.fn() } as unknown as IDisplay;
  return new Promise((ready) => boot(platform, display, ready));
}

function fixture() {
  const state = freshState();
  state.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }];
  state.orders.nextId = 2;
  state.board.cells[0] = 'cloth_3';
  state.home.toys.push({ item: 'cloth_3', usesLeft: 3 });
  state.home.food.push('food_3');
  state.cats.xiaoju.satiety = 50;
  state.cats.xiaoju.xp = 9;
  state.cats.xiaoju.itemsTried.push('food_3');
  state.diary.photos.push('photo_food_01');
  const platform = createMockPlatform();
  platform.storage.set(SAVE_KEY, serialize(state));
  const counted = new Set(['order_complete', 'home_interact', 'photo_taken']);
  const events = () => platform.analytics.events.map((e) => e.event).filter((e) => counted.has(e));
  return { start: () => bootGame(platform), events };
}

it('从启动配置读取分组并记录到本地调试事件', async () => {
  const platform = createMockPlatform({ group: 'B' });
  platform.storage.set(SAVE_KEY, serialize(freshState()));
  const game = await bootGame(platform);
  game.pet();
  expect(platform.analytics.events).toMatchObject([
    { event: 'home_interact', props: { group: 'B', kind: 'catPetted' } },
  ]);
});

it('成功交单、互动与收集新照片各计一次，重复交货、冷却与读档额外上报零次', async () => {
  const { start, events } = fixture();
  const game = await start();
  game.deliverOrder('o1');
  game.deliverOrder('o1');
  game.pet();
  game.pet();
  game.playWithToy(0);
  game.playWithToy(0);
  game.feed(0);
  game.feed(0);
  const resumed = await start();
  expect(resumed.state.diary.photos).toContain('photo_toy_01');
  expect(resumed.state.orders.completedTotal).toBe(1);
  expect(resumed.state.cats.xiaoju.level).toBe(2);
  expect(events()).toEqual(['order_complete', 'home_interact', 'home_interact', 'photo_taken', 'home_interact', 'home_interact']);
});

it('喂食同时解锁两张不同的照片时各计一次，再抚摸不会重算照片', async () => {
  const { start, events } = fixture();
  const game = await start();
  game.state.home.food = ['food_4'];
  game.state.cats.xiaoju.satiety = 70;
  game.feed(0);
  game.pet();
  expect(game.state.diary.photos).toEqual(expect.arrayContaining(['photo_food_02', 'photo_food_05']));
  expect(events()).toEqual(['home_interact', 'photo_taken', 'photo_taken', 'home_interact']);
});
