import { describe, expect, it } from 'vitest';
import { AutoSaver, CORRUPT_BACKUP_KEY, loadLocal, SAVE_KEY } from '../src/app/persistence';
import { DEFAULT_AD_CONFIG, Game, SAVE_VERSION, seededRng, serialize } from '../src/core';
import { MemoryStorage } from '../src/platform/mock';
import { T0, freshState } from './helpers';

/** 可以切换「读失败」「写失败」的存储 */
class FlakyStorage extends MemoryStorage {
  failGet = false;
  failSet = false;
  override get(key: string) {
    if (this.failGet) throw new Error('read failed');
    return super.get(key);
  }
  override set(key: string, value: string) {
    if (this.failSet) throw new Error('storage full');
    super.set(key, value);
  }
}

const newGame = (state = freshState()) =>
  new Game(state, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });

describe('本地存档', () => {
  it('没有存档时开新档', () => {
    const r = loadLocal(new MemoryStorage(), T0);
    expect(r).toMatchObject({ kind: 'ready', isNew: true });
  });

  it('每次状态变化后写存档，重新读出来一致', () => {
    const storage = new MemoryStorage();
    const state = freshState();
    const game = newGame(state);
    new AutoSaver(game, storage);
    game.tapGenerator('cloth');

    const r = loadLocal(storage, T0);
    expect(r.kind).toBe('ready');
    if (r.kind === 'ready') {
      expect(r.isNew).toBe(false);
      expect(r.state.board.cells).toEqual(state.board.cells);
    }
  });

  it('存档损坏时备份原始内容再开新档', () => {
    const storage = new MemoryStorage();
    storage.set(SAVE_KEY, '{oops');
    expect(loadLocal(storage, T0)).toMatchObject({ kind: 'ready', isNew: true });
    expect(storage.get(CORRUPT_BACKUP_KEY)).toBe('{oops');
  });

  it('写入失败不抛出、不动旧存档；通知界面，重试成功后恢复', () => {
    const storage = new FlakyStorage();
    const old = serialize(freshState());
    storage.set(SAVE_KEY, old);
    const statuses: boolean[] = [];
    const game = newGame();
    const saver = new AutoSaver(game, storage, (failed) => statuses.push(failed));

    storage.failSet = true;
    expect(() => game.start()).not.toThrow(); // 启动时就会写档
    expect(() => game.tapGenerator('cloth')).not.toThrow();
    expect(saver.saveFailed).toBe(true);
    expect(statuses).toEqual([true]); // 连续失败只通知一次
    expect(storage.get(SAVE_KEY)).toBe(old);

    storage.failSet = false;
    expect(saver.save()).toBe(true);
    expect(saver.saveFailed).toBe(false);
    expect(statuses).toEqual([true, false]);
    expect(storage.get(SAVE_KEY)).toBe(serialize(game.state));
  });

  it('读存档出错时不开新档，免得覆盖原来的存档', () => {
    const storage = new FlakyStorage();
    storage.set(SAVE_KEY, serialize(freshState()));
    storage.failGet = true;
    expect(loadLocal(storage, T0).kind).toBe('storageError');
  });

  it('损坏的存档备份不成功时也不开新档', () => {
    const storage = new FlakyStorage();
    storage.set(SAVE_KEY, '{oops');
    storage.failSet = true;
    expect(loadLocal(storage, T0).kind).toBe('storageError');
    expect(storage.get(SAVE_KEY)).toBe('{oops');
  });

  it('存档来自更新版本时不读也不覆盖', () => {
    const storage = new MemoryStorage();
    const raw = serialize({ ...freshState(), version: SAVE_VERSION + 1 } as never);
    storage.set(SAVE_KEY, raw);
    expect(loadLocal(storage, T0)).toEqual({ kind: 'tooNew' });
    expect(storage.get(SAVE_KEY)).toBe(raw);
  });

  it('JSON 合法但结构损坏的存档：备份原始内容再开新档，不卡在启动页', () => {
    const broken = [
      { version: SAVE_VERSION, cats: 'oops' },
      { version: SAVE_VERSION, cats: { xiaoju: null } },
      { version: SAVE_VERSION, home: 5, diary: [] },
      { version: SAVE_VERSION, board: { cells: 'x', pending: 3 } },
      { version: 1.5 },
    ];
    for (const data of broken) {
      const storage = new MemoryStorage();
      const raw = JSON.stringify(data);
      storage.set(SAVE_KEY, raw);
      expect(() => loadLocal(storage, T0)).not.toThrow();
      const r = loadLocal(storage, T0);
      expect(r.kind).toBe('ready');
    }
  });
});

describe('读档试跑', () => {
  it('试跑出错的存档：备份原始内容后开新档，下次启动正常', () => {
    const storage = new MemoryStorage();
    const raw = serialize(freshState());
    storage.set(SAVE_KEY, raw);
    const boom = () => { throw new Error('boom'); };
    expect(loadLocal(storage, T0, boom)).toMatchObject({ kind: 'ready', isNew: true });
    expect(storage.get(CORRUPT_BACKUP_KEY)).toBe(raw);
  });

  it('试跑在副本上进行，不改动读出来的状态', () => {
    const storage = new MemoryStorage();
    storage.set(SAVE_KEY, serialize(freshState()));
    const r = loadLocal(storage, T0, (s) => { s.coins = 999; });
    expect(r).toMatchObject({ kind: 'ready', isNew: false });
    if (r.kind === 'ready') expect(r.state.coins).toBe(0);
  });
});

describe('多个标签页共用一份存档', () => {
  it('别的页面存过更新的进度后，旧页面不再写档，提示条点了刷新页面', () => {
    const storage = new MemoryStorage();
    storage.set(SAVE_KEY, serialize(freshState()));
    const loadA = loadLocal(storage, T0);
    const loadB = loadLocal(storage, T0);
    if (loadA.kind !== 'ready' || loadB.kind !== 'ready') throw new Error('load failed');

    const gameA = newGame(loadA.state);
    const gameB = newGame(loadB.state);
    let reloads = 0;
    const statusesB: boolean[] = [];
    const saverA = new AutoSaver(gameA, storage, undefined, { lastRaw: loadA.raw });
    const saverB = new AutoSaver(gameB, storage, (f) => statusesB.push(f), { lastRaw: loadB.raw, reload: () => reloads++ });

    gameA.tapGenerator('cloth'); // A 存了新进度
    const newer = storage.get(SAVE_KEY);
    expect(saverA.saveFailed).toBe(false);

    gameB.tapGenerator('cloth'); // B 还停在旧进度：不能覆盖
    expect(storage.get(SAVE_KEY)).toBe(newer);
    expect(saverB.staleTab).toBe(true);
    expect(saverB.saveFailed).toBe(true);
    expect(statusesB).toEqual([true]);

    gameB.tapGenerator('cloth'); // 冲突后照常操作工作台：不写、也不刷新页面
    gameB.tapGenerator('cloth');
    expect(reloads).toBe(0);
    expect(storage.get(SAVE_KEY)).toBe(newer);

    expect(saverB.save()).toBe(false); // 点提示条：刷新，不写
    expect(reloads).toBe(1);
    expect(storage.get(SAVE_KEY)).toBe(newer);

    gameA.tapGenerator('cloth'); // A 照常写
    expect(storage.get(SAVE_KEY)).toBe(serialize(gameA.state));
  });

  it('两个页面都是新玩家：先存的那边为准', () => {
    const storage = new MemoryStorage();
    const a = loadLocal(storage, T0);
    const b = loadLocal(storage, T0);
    if (a.kind !== 'ready' || b.kind !== 'ready') throw new Error('load failed');
    const gameA = newGame(a.state);
    const gameB = newGame(b.state);
    new AutoSaver(gameA, storage, undefined, { lastRaw: a.raw });
    const saverB = new AutoSaver(gameB, storage, undefined, { lastRaw: b.raw });
    gameA.tapGenerator('cloth');
    const saved = storage.get(SAVE_KEY);
    gameB.tapGenerator('cloth');
    expect(saverB.staleTab).toBe(true);
    expect(storage.get(SAVE_KEY)).toBe(saved);
  });

  it('损坏的存档开新档后，第一次写档能覆盖损坏内容', () => {
    const storage = new MemoryStorage();
    storage.set(SAVE_KEY, '{oops');
    const r = loadLocal(storage, T0);
    if (r.kind !== 'ready') throw new Error('load failed');
    const game = newGame(r.state);
    const saver = new AutoSaver(game, storage, undefined, { lastRaw: r.raw });
    game.tapGenerator('cloth');
    expect(saver.saveFailed).toBe(false);
    expect(storage.get(SAVE_KEY)).toBe(serialize(game.state));
  });
});
