import { afterEach, describe, expect, it, vi } from 'vitest';
import { storageFlags, UI_FLAGS_KEY } from '../src/app/localFlags';
import { MemoryStorage } from '../src/platform/mock';

afterEach(() => vi.restoreAllMocks());

describe('界面上只做一次的记录（独立存储键）', () => {
  it('记在 ui_flags 里，坏数据当作没做过，写失败不抛出', () => {
    const storage = new MemoryStorage();
    const flags = storageFlags(storage);
    expect(flags.has('recommendPrompted')).toBe(false);
    flags.set('recommendPrompted');
    flags.set('recommendPrompted');
    expect(storage.get(UI_FLAGS_KEY)).toBe('["recommendPrompted"]');
    expect(storageFlags(storage).has('recommendPrompted')).toBe(true);
    storage.set(UI_FLAGS_KEY, '{oops');
    // 下次启动读到坏数据：当作没做过
    expect(storageFlags(storage).has('recommendPrompted')).toBe(false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = { get: () => null, set: () => { throw Error('full'); }, remove: () => {} };
    const memoryOnly = storageFlags(broken);
    expect(() => memoryOnly.set('x')).not.toThrow();
    // 写不进存储：这一局照样记得做过，下次启动（新实例）才会忘
    expect(memoryOnly.has('x')).toBe(true);
    expect(storageFlags(broken).has('x')).toBe(false);
  });
});
