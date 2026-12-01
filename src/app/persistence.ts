import { createInitialState, loadSave, serialize, type Game, type GameState } from '../core';
import type { IStorage } from '../platform/types';

export const SAVE_KEY = 'save';
/** 存档损坏时把原始内容留在这里，方便排查，不直接丢掉 */
export const CORRUPT_BACKUP_KEY = 'save_corrupt_backup';

export type BootSave =
  | { kind: 'ready'; state: GameState; isNew: boolean }
  /** 存档来自更新版本的游戏，不能读也不能覆盖，界面提示玩家更新 */
  | { kind: 'tooNew' }
  /**
   * 读存档时存储本身出错。这时不能开新档：新档一写入就会覆盖掉原来的存档。
   * 界面提示后让玩家重试。
   */
  | { kind: 'storageError'; error: unknown };

/** 启动时读本地存档。没有存档或存档损坏时开新档 */
export function loadLocal(storage: IStorage, now: number): BootSave {
  let raw: string | null;
  try {
    raw = storage.get(SAVE_KEY);
  } catch (error) {
    return { kind: 'storageError', error };
  }
  const r = loadSave(raw, now);
  switch (r.kind) {
    case 'ok':
      return { kind: 'ready', state: r.state, isNew: false };
    case 'tooNew':
      return { kind: 'tooNew' };
    case 'corrupt':
      // 备份不成功就不开新档，免得损坏的原始内容被新档覆盖、无从排查
      try {
        if (raw) storage.set(CORRUPT_BACKUP_KEY, raw);
      } catch (error) {
        return { kind: 'storageError', error };
      }
      return { kind: 'ready', state: createInitialState(now), isNew: true };
    case 'empty':
      return { kind: 'ready', state: createInitialState(now), isNew: true };
  }
}

/**
 * 每次状态变化后写本地存档。写入失败（存储已满、权限问题等）时不抛出，
 * 游戏照常运行，通过 onStatus 通知界面显示「存档失败，点击重试」；
 * 下一次状态变化或玩家点重试时再写。写失败不会删除或改动已有的存档。
 */
export class AutoSaver {
  private failed = false;
  private readonly off: () => void;

  constructor(
    private readonly game: Game,
    private readonly storage: IStorage,
    private readonly onStatus: (failed: boolean) => void = () => {},
  ) {
    this.off = game.on((e) => {
      if (e.type === 'stateChanged') this.save();
    });
  }

  get saveFailed(): boolean {
    return this.failed;
  }

  /** 立即写一次，返回是否成功。界面的「重试」按钮调用它 */
  save(): boolean {
    try {
      this.storage.set(SAVE_KEY, serialize(this.game.state));
    } catch (e) {
      console.warn('存档写入失败', e);
      this.setFailed(true);
      return false;
    }
    this.setFailed(false);
    return true;
  }

  dispose(): void {
    this.off();
  }

  private setFailed(failed: boolean) {
    if (failed === this.failed) return;
    this.failed = failed;
    this.onStatus(failed);
  }
}
