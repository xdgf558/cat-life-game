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
});
