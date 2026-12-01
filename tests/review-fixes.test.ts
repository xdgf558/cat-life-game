/**
 * PR #1 审查发现的问题的回归测试。
 */
import { describe, expect, it } from 'vitest';
import { watchAd } from '../src/app/adFlow';
import {
  DEFAULT_AD_CONFIG,
  Game,
  loadSave,
  seededRng,
  serialize,
  setTarget,
  type GameEvent,
  type GameState,
} from '../src/core';
import { MockAdPlayer, MockAudio } from '../src/platform/mock';
import { T0, fillBoard, freshState } from './helpers';

function setup(state: GameState) {
  const cfg = { ...DEFAULT_AD_CONFIG, adEnabled: true };
  const game = new Game(state, { now: () => T0, rng: seededRng(1), adConfig: () => cfg });
  const events: GameEvent[] = [];
  game.on((e) => events.push(e));
  /** 模拟「收到事件就存档」 */
  let saved = serialize(state);
  game.on((e) => {
    if (e.type === 'stateChanged') saved = serialize(state);
  });
  return { game, events, saved: () => saved };
}

/** 播放要等外部放行的假广告，用来制造「两次播放同时进行」 */
class GatedAdPlayer extends MockAdPlayer {
  private gates: (() => void)[] = [];
  constructor() {
    super();
    (this as unknown as { wait: () => Promise<void> }).wait = () =>
      new Promise<void>((r) => this.gates.push(r));
  }
  releaseAll() {
    this.gates.splice(0).forEach((r) => r());
  }
}

const tick = () => Promise.resolve().then(() => Promise.resolve());

describe('问题 1：所有修改都要通知存档', () => {
  it.each([
    ['移动', (g: Game) => g.moveItem(0, 5)],
    ['交换', (g: Game) => g.moveItem(0, 1)],
    ['设置目标', (g: Game) => g.setTarget('cloth_4')],
    ['清除目标', (g: Game) => g.clearTarget()],
    ['设置心愿单', (g: Game) => g.setWishlist('window_cushion')],
  ])('%s 后派发 stateChanged，按事件存档后读档一致', (_name, act) => {
    const s = freshState();
    fillBoard(s, ['cloth_1', 'cloth_2']);
    const { game, events, saved } = setup(s);
    act(game);
    expect(events[events.length - 1]?.type).toBe('stateChanged');
    const r = loadSave(saved(), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.board.cells).toEqual(s.board.cells);
    expect(r.state.target?.item ?? null).toBe(s.target?.item ?? null);
    expect(r.state.home.wishlist).toBe(s.home.wishlist);
  });

  it('只查询不修改的调用不派发 stateChanged', () => {
    const { game, events } = setup(freshState());
    game.peekMaterialOffer();
    expect(events).toEqual([]);
  });
});

describe('问题 2：同一订单的奖金只能领一次', () => {
  it('同一个 bonusOffer 连续看两次，只发一次奖', async () => {
    const s = freshState();
    s.orders.completedTotal = 2;
    s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 30 }];
    fillBoard(s, ['cloth_3']);
    const { game } = setup(s);
    const offer = game.deliverOrder('o1').bonusOffer!;
    expect(offer).not.toBeNull();
    const ads = new MockAdPlayer();
    const audio = new MockAudio();
    expect(await watchAd(game, ads, audio, offer)).toBe('granted');
    expect(await watchAd(game, ads, audio, offer)).toBe('unavailable');
    expect(s.coins).toBe(60); // 工资 30 + 奖金 30
    expect(s.ads.used.wage).toBe(1);
  });

  it('领过的订单奖金在读档后仍然记得', async () => {
    const s = freshState();
    s.orders.completedTotal = 2;
    s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 30 }];
    fillBoard(s, ['cloth_3']);
    const { game } = setup(s);
    const offer = game.deliverOrder('o1').bonusOffer!;
    await watchAd(game, new MockAdPlayer(), new MockAudio(), offer);
    const r = loadSave(serialize(s), T0);
    if (r.kind !== 'ok') throw new Error(r.kind);
    const again = setup(r.state).game;
    expect(again.startAd(offer)).toBeNull();
  });

  it('中途关闭后可以再看一次', async () => {
    const s = freshState();
    s.orders.completedTotal = 2;
    s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 30 }];
    fillBoard(s, ['cloth_3']);
    const { game } = setup(s);
    const offer = game.deliverOrder('o1').bonusOffer!;
    const ads = new MockAdPlayer();
    ads.outcome = 'closed';
    expect(await watchAd(game, ads, new MockAudio(), offer)).toBe('closed');
    ads.outcome = 'ended';
    expect(await watchAd(game, ads, new MockAudio(), offer)).toBe('granted');
    expect(s.coins).toBe(60);
  });

  it('同一个材料补给目标也只能领一次', async () => {
    const s = freshState();
    s.orders.completedTotal = 2;
    fillBoard(s, ['cloth_3', 'cloth_2']);
    setTarget(s, 'cloth_4');
    s.energy = { current: 0, updatedAt: T0 };
    const { game } = setup(s);
    const offer = game.peekMaterialOffer()!;
    const ads = new MockAdPlayer();
    expect(await watchAd(game, ads, new MockAudio(), offer)).toBe('granted');
    expect(await watchAd(game, ads, new MockAudio(), offer)).toBe('unavailable');
    expect(s.board.cells.filter((c) => c === 'cloth_1')).toHaveLength(2);
  });
});

describe('问题 3：并发启动广告不能突破每日上限', () => {
  it('已领 1 次、上限 2 次时并发看两次，最多累计 2 次', async () => {
    const s = freshState();
    s.orders.completedTotal = 2;
    s.ads.used.wage = 1;
    const { game } = setup(s);
    const ads = new GatedAdPlayer();
    const audio = new MockAudio();
    const offerA = { slot: 'wage' as const, orderId: 'a', amount: 10, wishlistShortAfter: null, furniture: null };
    const offerB = { slot: 'wage' as const, orderId: 'b', amount: 10, wishlistShortAfter: null, furniture: null };
    const pa = watchAd(game, ads, audio, offerA);
    const pb = watchAd(game, ads, audio, offerB);
    await tick();
    ads.releaseAll();
    const results = await Promise.all([pa, pb]);
    expect(results.filter((r) => r === 'granted')).toHaveLength(1);
    expect(s.ads.used.wage).toBe(2);
  });

  it('播放中的领取占用额度：上限内也不允许同时开第二个广告', () => {
    const s = freshState();
    s.orders.completedTotal = 2;
    const { game } = setup(s);
    const first = game.startAd({ slot: 'wage', orderId: 'a', amount: 10, wishlistShortAfter: null, furniture: null });
    expect(first).not.toBeNull();
    expect(game.startAd({ slot: 'wage', orderId: 'b', amount: 10, wishlistShortAfter: null, furniture: null })).toBeNull();
    expect(
      game.startAd({ slot: 'material', targetId: 1, target: 'cloth_4', orderId: null, item: 'cloth_1', count: 2 }),
    ).toBeNull();
    game.finishAd(first!, 'closed');
    expect(game.startAd({ slot: 'wage', orderId: 'b', amount: 10, wishlistShortAfter: null, furniture: null })).not.toBeNull();
  });
});
