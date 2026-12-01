import type { IStorage } from '../platform/types';
import type { LocalFlags } from '../render';

/** 界面上「只做一次」的记录，例如推荐提示弹过没有。不是游戏进度，单独存，不进存档，重新开始也不清 */
export const UI_FLAGS_KEY = 'ui_flags';

/**
 * 读写失败都不影响游戏：读不到当作没做过。启动时读一次存储，之后查询只看内存
 * （有些提示每帧都要问一次，不能每帧同步读微信存储）；写入时同时写存储，
 * 写不进存储时这一局照样算做过，最多下次启动再提示一次。
 */
export function storageFlags(storage: IStorage): LocalFlags {
  const read = (): string[] => {
    try {
      const parsed: unknown = JSON.parse(storage.get(UI_FLAGS_KEY) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  };
  const memory = new Set<string>(read());
  return {
    has: (name) => memory.has(name),
    set(name) {
      if (memory.has(name)) return;
      memory.add(name);
      try {
        // 写之前再读一次，不覆盖别处（另一个窗口、旧版本）刚写进去的记录
        const flags = read();
        if (!flags.includes(name)) storage.set(UI_FLAGS_KEY, JSON.stringify([...flags, name]));
      } catch (e) {
        console.warn('界面记录写入失败', e);
      }
    },
    unset(name) {
      if (!memory.has(name)) return;
      memory.delete(name);
      try {
        const flags = read();
        if (flags.includes(name)) storage.set(UI_FLAGS_KEY, JSON.stringify(flags.filter((f) => f !== name)));
      } catch (e) {
        console.warn('界面记录写入失败', e);
      }
    },
  };
}
