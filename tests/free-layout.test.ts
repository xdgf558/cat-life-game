import { describe, expect, it } from 'vitest';
import {
  balance, buyFurniture, catOf, clampPlacement, DEFAULT_AD_CONFIG, defaultPlacement, Game, placeFurniture,
  placementOf, resetRoomLayout, ROOM_BOUNDS, seededRng, storedFurniture, storeFurniture, toggleFurnitureFlip,
  type GameState,
} from '../src/core';
import { T0, freshState } from './helpers';

function withBedroom(s: GameState) {
  catOf(s).xp = balance().cat.levelXp[2]!;
  catOf(s).level = 3;
}

describe('自由摆放：规则', () => {
  it('买下家具：照旧摆到默认房间、默认位置', () => {
    const s = freshState();
    s.coins = 1000;
    buyFurniture(s, 'tunnel');
    expect(s.home.layout).toEqual([defaultPlacement('tunnel')]);
  });

  it('顾客送的专属家具也照旧摆到默认位置', () => {
    const s = freshState();
    s.orders.customerProgress.ajian = balance().orders.giftEveryOrders - 1;
    s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 }];
    s.board.cells[0] = 'cloth_3';
    const g = new Game(s, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    expect(g.deliverOrder('o1')).toMatchObject({ ok: true, gift: 'gift_ajian' });
    expect(placementOf(s, 'gift_ajian')).toEqual(defaultPlacement('gift_ajian'));
  });

  it('placeFurniture：没拥有的拒绝；房间没开放的拒绝；超出范围的坐标贴边', () => {
    const s = freshState();
    expect(placeFurniture(s, 'tunnel', 'livingroom', 0.5, 0.7)).toEqual({ ok: false, reason: 'notOwned' });
    s.home.furnitureOwned.push('tunnel', 'wall_shelf');
    expect(placeFurniture(s, 'tunnel', 'bedroom', 0.5, 0.7)).toEqual({ ok: false, reason: 'roomLocked' });
    const floor = ROOM_BOUNDS.livingroom.floor;
    expect(placeFurniture(s, 'tunnel', 'livingroom', -3, 5)).toMatchObject({ ok: true, placed: { x: floor.minX, bottom: floor.maxY } });
    // 墙上的家具只能在墙面范围
    const wall = ROOM_BOUNDS.livingroom.wall;
    expect(placeFurniture(s, 'wall_shelf', 'livingroom', 0.5, 0.95)).toMatchObject({ ok: true, placed: { x: 0.5, bottom: wall.maxY } });
    expect(clampPlacement('wall_shelf', 'livingroom', 0.5, Number.NaN)).toEqual({ x: 0.5, bottom: wall.minY });
  });

  it('跨房间：客厅的家具可以摆进已开放的卧室；同一件家具只会出现在一个地方', () => {
    const s = freshState();
    withBedroom(s);
    s.coins = 1000;
    buyFurniture(s, 'cardboard_box');
    expect(placeFurniture(s, 'cardboard_box', 'bedroom', 0.5, 0.75).ok).toBe(true);
    expect(s.home.layout.filter((p) => p.id === 'cardboard_box')).toEqual([{ id: 'cardboard_box', room: 'bedroom', x: 0.5, bottom: 0.75 }]);
  });

  it('翻转会保存，挪动后翻转状态不变；收起后进仓库、仍算拥有；再摆出来不翻转除非指定', () => {
    const s = freshState();
    s.coins = 1000;
    buyFurniture(s, 'plant');
    expect(toggleFurnitureFlip(s, 'plant')).toEqual({ ok: true, flip: true });
    placeFurniture(s, 'plant', 'livingroom', 0.4, 0.7);
    expect(placementOf(s, 'plant')?.flip).toBe(true);
    expect(toggleFurnitureFlip(s, 'plant')).toEqual({ ok: true, flip: false });
    expect(placementOf(s, 'plant')?.flip).toBeUndefined();
    expect(storeFurniture(s, 'plant')).toEqual({ ok: true });
    expect(s.home.furnitureOwned).toContain('plant');
    expect(storedFurniture(s)).toEqual(['plant']);
    expect(buyFurniture(s, 'plant')).toEqual({ ok: false, reason: 'owned' });
    expect(toggleFurnitureFlip(s, 'plant')).toEqual({ ok: false, reason: 'notPlaced' });
    placeFurniture(s, 'plant', 'livingroom', 0.4, 0.7, true);
    expect(placementOf(s, 'plant')?.flip).toBe(true);
  });

  it('恢复默认：这个房间原本的家具回到默认位置、不翻转（收起的也摆回来），搬进来的别房家具回自己房间', () => {
    const s = freshState();
    withBedroom(s);
    s.coins = 5000;
    for (const id of ['tunnel', 'plant', 'rug'] as const) buyFurniture(s, id);
    placeFurniture(s, 'tunnel', 'livingroom', 0.3, 0.6, true);
    storeFurniture(s, 'plant');
    placeFurniture(s, 'rug', 'livingroom', 0.5, 0.8);
    resetRoomLayout(s, 'livingroom');
    expect(placementOf(s, 'tunnel')).toEqual(defaultPlacement('tunnel'));
    expect(placementOf(s, 'plant')).toEqual(defaultPlacement('plant'));
    expect(placementOf(s, 'rug')).toEqual(defaultPlacement('rug'));
    expect(s.home.layout).toHaveLength(3);
  });

  it('Game 指令：摆放会存档（派发 stateChanged）', () => {
    const s = freshState();
    s.home.furnitureOwned.push('tunnel');
    const g = new Game(s, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const types: string[] = [];
    g.on((e) => types.push(e.type));
    g.placeFurniture('tunnel', 'livingroom', 0.4, 0.7);
    g.toggleFurnitureFlip('tunnel');
    g.storeFurniture('tunnel');
    g.resetRoomLayout('livingroom');
    expect(types.filter((t) => t === 'stateChanged')).toHaveLength(4);
    expect(placementOf(s, 'tunnel')).toEqual(defaultPlacement('tunnel'));
  });
});
