import { describe, expect, it } from 'vitest';
import {
  balance,
  catOf,
  DEFAULT_AD_CONFIG,
  ensureDailyWish,
  Game,
  HOUR,
  levelForXp,
  rollDay,
  sequenceRng,
  wishPool,
  type GameEvent,
  type GameState,
  type WishGoal,
} from '../src/core';
import { T0, freshState } from './helpers';

const DAY = 24 * HOUR;

/** 把小橘的亲密度调到某一级（解锁跟着等级走） */
function atLevel(s: GameState, level: number) {
  const cat = catOf(s);
  cat.xp = balance().cat.levelXp[level - 1]!;
  cat.level = levelForXp(cat.xp);
}

function game(s: GameState, clock = { now: T0 }) {
  const events: GameEvent[] = [];
  // 随机数给 0.99：回家不出日常瞬间，亲密度只来自这里测的互动
  const g = new Game(s, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
  g.on((e) => events.push(e));
  return { g, events, clock };
}

function setWish(s: GameState, goal: WishGoal) {
  s.home.wish = { dayKey: s.dayKey, goal, completed: false };
}

const items = (pool: WishGoal[]) => pool.map((g) => (g.kind === 'pet' ? 'pet' : `${g.kind}:${g.item}`)).sort();

describe('今日心愿：抽什么', () => {
  it('只从已开放的合成链里抽三、四级物品，绝不抽五级', () => {
    const s = freshState();
    expect(items(wishPool(s))).toEqual(['pet', 'play:cloth_3', 'play:cloth_4']);
    atLevel(s, 2);
    expect(items(wishPool(s))).toEqual(['feed:food_3', 'feed:food_4', 'pet', 'play:cloth_3', 'play:cloth_4']);
    atLevel(s, 4);
    expect(items(wishPool(s))).toEqual([
      'feed:food_3', 'feed:food_4', 'pet', 'play:cloth_3', 'play:cloth_4', 'play:wood_3', 'play:wood_4',
    ]);
    atLevel(s, 10);
    expect(wishPool(s).some((g) => g.kind !== 'pet' && g.item.endsWith('_5'))).toBe(false);
  });

  it('新手教程期间没有心愿，教程一结束就有', () => {
    const s = freshState();
    s.tutorialActive = true;
    expect(ensureDailyWish(s)).toBeNull();
    const { g } = game(s);
    g.visitHome();
    expect(s.home.wish).toBeNull();
    g.finishTutorial();
    expect(s.home.wish).toMatchObject({ dayKey: s.dayKey, completed: false });
  });

  it('同一天里多次调用、重进游戏都是同一个；跨天换一个，不和昨天重复', () => {
    const s = freshState();
    atLevel(s, 4);
    const first = ensureDailyWish(s)!;
    expect(ensureDailyWish(s)).toBe(first);
    const again = freshState();
    atLevel(again, 4);
    expect(ensureDailyWish(again)!.goal).toEqual(first.goal);

    let previous = first.goal;
    const seen = new Set<string>();
    for (let d = 1; d <= 60; d++) {
      rollDay(s, T0 + d * DAY);
      const w = ensureDailyWish(s)!;
      expect(w.dayKey).toBe(s.dayKey);
      expect(w.completed).toBe(false);
      expect(w.goal).not.toEqual(previous);
      previous = w.goal;
      seen.add(items([w.goal])[0]!);
    }
    // 两个月里池子里的每一种都出现过
    expect(seen.size).toBe(wishPool(s).length);
  });

  it('没完成就换天：不扣任何东西，也不提昨天', () => {
    const s = freshState();
    s.diary.photos.push('photo_food_06'); // 隔天回来小橘饿了：「空碗守候」早就拍过，不额外加亲密度
    const { g, events, clock } = game(s);
    g.visitHome();
    const before = { coins: s.coins, xp: catOf(s).xp, mood: catOf(s).mood };
    expect(s.home.wish?.completed).toBe(false);
    clock.now = T0 + DAY;
    g.visitHome();
    expect(s.home.wish?.dayKey).toBe(s.dayKey);
    expect(s.home.wish?.completed).toBe(false);
    expect(s.coins).toBe(before.coins);
    expect(catOf(s).xp).toBe(before.xp);
    expect(events.some((e) => e.type === 'wishCompleted')).toBe(false);
  });
});

describe('今日心愿：完成', () => {
  const bonus = () => balance().cat.wishBonusXp;

  it('摸一次就完成：多加心愿亲密度、派发事件；同一天再摸不再发奖，不发金币', () => {
    const s = freshState();
    setWish(s, { kind: 'pet' });
    const { g, events, clock } = game(s);
    const xp = catOf(s).xp;
    const coins = s.coins;
    const r = g.pet();
    if (!r.ok) throw new Error('pet');
    expect(r.wishBonus).toBe(bonus());
    expect(s.home.wish?.completed).toBe(true);
    expect(catOf(s).xp).toBe(xp + balance().cat.xpPerInteraction + bonus());
    expect(events.filter((e) => e.type === 'wishCompleted')).toEqual([{ type: 'wishCompleted', cat: 'xiaoju', goal: { kind: 'pet' }, bonusXp: bonus() }]);
    clock.now += balance().cat.petCooldownMs;
    const again = g.pet();
    expect(again.ok && again.wishBonus).toBe(0);
    expect(events.filter((e) => e.type === 'wishCompleted')).toHaveLength(1);
    expect(s.coins).toBe(coins);
  });

  it('逗玩对应的玩具才算：别的玩具不算；玩坏的那一次也算', () => {
    const s = freshState();
    setWish(s, { kind: 'play', item: 'cloth_4' });
    s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }, { item: 'cloth_4', usesLeft: 1 }];
    const { g } = game(s);
    const other = g.playWithToy(0);
    expect(other.ok && other.wishBonus).toBe(0);
    expect(s.home.wish?.completed).toBe(false);
    const hit = g.playWithToy(1);
    expect(hit.ok && hit.wornOut).toBe(true);
    expect(hit.ok && hit.wishBonus).toBe(bonus());
    expect(s.home.wish?.completed).toBe(true);
  });

  it('喂对应的食物才算；完成的事件排在这次的照片和升级之前', () => {
    const s = freshState();
    atLevel(s, 2);
    // 差一点升 3 级：心愿的亲密度刚好把它推过去
    catOf(s).xp = balance().cat.levelXp[2]! - balance().cat.xpPerInteraction - 1;
    catOf(s).itemsTried.push('food_4');
    setWish(s, { kind: 'feed', item: 'food_4' });
    s.home.food = ['food_3', 'food_4'];
    s.diary.photos.push('photo_food_02', 'photo_food_05', 'photo_food_01');
    const { g, events } = game(s);
    const r = g.feed(1);
    expect(r.ok && r.wishBonus).toBe(bonus());
    const types = events.map((e) => e.type).filter((t) => t !== 'stateChanged');
    expect(types).toEqual(['catFed', 'wishCompleted', 'levelUp']);
    expect(catOf(s).level).toBe(3);
  });

  it('昨天的心愿过了 0 点就不能再完成，换成今天的', () => {
    const s = freshState();
    setWish(s, { kind: 'pet' });
    const yesterday = s.home.wish!;
    const { g, clock } = game(s);
    clock.now = T0 + DAY;
    const r = g.pet();
    expect(yesterday.completed).toBe(false);
    expect(s.home.wish).not.toBe(yesterday);
    expect(s.home.wish?.dayKey).toBe(s.dayKey);
    // 今天的心愿如果正好是摸摸，这次就算今天的
    expect(r.ok && r.wishBonus).toBe(s.home.wish?.goal.kind === 'pet' ? bonus() : 0);
  });
});
