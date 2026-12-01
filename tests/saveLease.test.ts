import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoSaver, SAVE_KEY } from '../src/app/persistence';
import { DEFAULT_AD_CONFIG, Game, seededRng, serialize } from '../src/core';
import { MemoryStorage } from '../src/platform/mock';
import { SAVE_LEASE_KEY, SaveLease, type LeaseDeps } from '../src/platform/saveLease';
import { T0, freshState } from './helpers';

/** 浏览器不支持 Web Locks 时，多个标签页靠 localStorage 租约轮流写存档 */
describe('写存档租约（Web Locks 的后备）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  const deps = (id: string, renew = true): LeaseDeps => ({
    id,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    every: renew
      ? (ms, fn) => {
        const t = setInterval(fn, ms);
        return () => clearInterval(t);
      }
      : () => () => {}, // 模拟后台页面计时器被浏览器停掉
  });

  it('第一个页面拿到；第二个页面提示等待，前一个关掉后自动接上', async () => {
    const storage = new MemoryStorage();
    const a = new SaveLease(storage, deps('a'));
    let aDone = false;
    void a.acquire(() => {}).then(() => (aDone = true));
    await vi.advanceTimersByTimeAsync(1000);
    expect(aDone).toBe(true);
    expect(a.owns()).toBe(true);

    const b = new SaveLease(storage, deps('b'));
    let waiting = 0;
    let bDone = false;
    void b.acquire(() => waiting++).then(() => (bDone = true));
    await vi.advanceTimersByTimeAsync(60_000); // A 一直在续约
    expect(waiting).toBe(1);
    expect(bDone).toBe(false);
    expect(a.owns()).toBe(true);

    a.release();
    await vi.advanceTimersByTimeAsync(2000);
    expect(bDone).toBe(true);
    expect(b.owns()).toBe(true);
    expect(a.owns()).toBe(false);
  });

  it('两个页面同时抢：只有一个拿到', async () => {
    const storage = new MemoryStorage();
    const done: string[] = [];
    for (const id of ['a', 'b']) void new SaveLease(storage, deps(id)).acquire(() => {}).then(() => done.push(id));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(done).toHaveLength(1);
  });

  it('持有的页面停止续约（后台被放慢）：过期后被别的页面接走，旧页面的 AutoSaver 停写', async () => {
    const storage = new MemoryStorage();
    storage.set(SAVE_KEY, serialize(freshState()));
    const a = new SaveLease(storage, deps('a', false));
    await Promise.all([a.acquire(() => {}), vi.advanceTimersByTimeAsync(1000)]);
    const game = new Game(freshState(), { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const saver = new AutoSaver(game, storage, undefined, { lastRaw: storage.get(SAVE_KEY), owns: () => a.owns() });
    game.tapGenerator('cloth');
    expect(saver.saveFailed).toBe(false);

    const b = new SaveLease(storage, deps('b'));
    let bDone = false;
    void b.acquire(() => {}).then(() => (bDone = true));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(bDone).toBe(true);

    const before = storage.get(SAVE_KEY);
    game.tapGenerator('cloth');
    expect(saver.staleTab).toBe(true);
    expect(storage.get(SAVE_KEY)).toBe(before);
  });

  it('存储满了：不卡在等待；腾出空间后重新登记租约，存档能写进去', async () => {
    const storage = new MemoryStorage();
    storage.set(SAVE_KEY, serialize(freshState()));
    const realSet = storage.set.bind(storage);
    let full = true;
    storage.set = (k: string, v: string) => {
      if (full) throw new Error('full');
      realSet(k, v);
    };
    const lease = new SaveLease(storage, deps('a'));
    let done = false;
    void lease.acquire(() => {}).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(10);
    expect(done).toBe(true);

    const game = new Game(freshState(), { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const saver = new AutoSaver(game, storage, undefined, { lastRaw: storage.get(SAVE_KEY), owns: () => lease.owns() });
    game.tapGenerator('cloth');
    expect(saver.saveFailed).toBe(true);
    expect(saver.staleTab).toBe(false);

    full = false; // 玩家腾出了空间，点「重试」
    expect(saver.save()).toBe(true);
    expect(storage.get(SAVE_KEY)).toBe(serialize(game.state));
    expect(storage.get(SAVE_LEASE_KEY)).toContain('"id":"a"');
  });

  it('进入往返缓存时让出；回来时没人接手就重新登记，接着写', async () => {
    const storage = new MemoryStorage();
    const a = new SaveLease(storage, deps('a'));
    await Promise.all([a.acquire(() => {}), vi.advanceTimersByTimeAsync(1000)]);
    a.release(); // pagehide（进入往返缓存）
    expect(storage.get(SAVE_LEASE_KEY)).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000); // 在缓存里待了一阵
    expect(a.owns()).toBe(true);
    expect(storage.get(SAVE_LEASE_KEY)).toContain('"id":"a"');
  });

  it('在往返缓存里时被别的页面接走：回来后不能写', async () => {
    const storage = new MemoryStorage();
    const a = new SaveLease(storage, deps('a'));
    await Promise.all([a.acquire(() => {}), vi.advanceTimersByTimeAsync(1000)]);
    a.release();
    const b = new SaveLease(storage, deps('b'));
    await Promise.all([b.acquire(() => {}), vi.advanceTimersByTimeAsync(1000)]);
    expect(a.owns()).toBe(false);
    expect(b.owns()).toBe(true);
  });
});
