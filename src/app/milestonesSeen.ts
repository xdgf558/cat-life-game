import type { IStorage } from '../platform/types';
import type { SeenMilestones } from '../render';

/** 已经弹过的纪念日卡，例如 ["day7"]。不是游戏进度，单独存，不进存档 */
export const MILESTONES_SEEN_KEY = 'milestones_seen';

/** 读写失败都不影响游戏：读不到当作没看过，写不进下次进家可能再弹一次 */
export function storageSeen(storage: IStorage): SeenMilestones {
  return {
    load() {
      try {
        const parsed: unknown = JSON.parse(storage.get(MILESTONES_SEEN_KEY) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
      } catch {
        return [];
      }
    },
    save(ids) {
      try {
        storage.set(MILESTONES_SEEN_KEY, JSON.stringify(ids));
      } catch (e) {
        console.warn('纪念日记录写入失败', e);
      }
    },
    clear() {
      try {
        storage.remove(MILESTONES_SEEN_KEY);
      } catch (e) {
        console.warn('纪念日记录清除失败', e);
      }
    },
  };
}

