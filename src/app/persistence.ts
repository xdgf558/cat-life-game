import { createInitialState, loadSave, serialize, type Game, type GameState } from '../core';
import type { IStorage } from '../platform/types';

export const SAVE_KEY = 'save';
/** 存档损坏时把原始内容留在这里，方便排查，不直接丢掉 */
export const CORRUPT_BACKUP_KEY = 'save_corrupt_backup';

export type BootSave =
  /** raw：读档时存储里原样的内容，交给 AutoSaver 判断之后有没有被别的标签页改过 */
  | { kind: 'ready'; state: GameState; isNew: boolean; raw: string | null }
  /** 存档来自更新版本的游戏，不能读也不能覆盖，界面提示玩家更新 */
  | { kind: 'tooNew' }
  /**
   * 读存档时存储本身出错。这时不能开新档：新档一写入就会覆盖掉原来的存档。
   * 界面提示后让玩家重试。
   */
  | { kind: 'storageError'; error: unknown };

/**
 * 启动时读本地存档。没有存档或存档损坏时开新档。
 * probe：拿读出来的存档（副本）试跑一下游戏，抛异常就同样当作损坏处理（备份后开新档），
 * 免得读档时没查出来的坏数据让每次启动都失败
 */
export function loadLocal(storage: IStorage, now: number, probe?: (state: GameState) => void): BootSave {
  let raw: string | null;
  try {
    raw = storage.get(SAVE_KEY);
  } catch (error) {
    return { kind: 'storageError', error };
  }
  let r = loadSave(raw, now);
  if (r.kind === 'ok' && probe) {
    try {
      probe(JSON.parse(serialize(r.state)) as GameState);
    } catch (e) {
      console.warn('存档试跑失败，按损坏处理', e);
      r = { kind: 'corrupt' };
    }
  }
  switch (r.kind) {
    case 'ok':
      return { kind: 'ready', state: r.state, isNew: false, raw };
    case 'tooNew':
      return { kind: 'tooNew' };
    case 'corrupt':
      // 备份不成功就不开新档，免得损坏的原始内容被新档覆盖、无从排查
      try {
        if (raw) storage.set(CORRUPT_BACKUP_KEY, raw);
      } catch (error) {
        return { kind: 'storageError', error };
      }
      return { kind: 'ready', state: createInitialState(now), isNew: true, raw };
    case 'empty':
      return { kind: 'ready', state: createInitialState(now), isNew: true, raw };
  }
}

/**
 * 每次状态变化后写本地存档。写入失败（存储已满、权限问题等）时不抛出，
 * 游戏照常运行，通过 onStatus 通知界面显示「存档失败，点击重试」；
 * 下一次状态变化或玩家点重试时再写。写失败不会删除或改动已有的存档。
 *
 * 同一个浏览器开着两个标签页时，两边共用一份存档。每次写之前先看存储里的内容还是不是
 * 这个页面上次读到或写进去的那份；不是的话说明别的页面存过更新的进度，这个页面就停止写档
 * （staleTab），界面提示刷新，点提示条时调用 reload，免得旧页面把新进度覆盖掉。
 */
export class AutoSaver {
  private failed = false;
  private stale = false;
  private lastRaw: string | null;
  private readonly off: () => void;

  constructor(
    private readonly game: Game,
    private readonly storage: IStorage,
    private readonly onStatus: (failed: boolean) => void = () => {},
    options: { lastRaw?: string | null; reload?: () => void; owns?: () => boolean } = {},
  ) {
    this.reload = options.reload;
    this.owns = options.owns ?? (() => true);
    this.lastRaw = options.lastRaw !== undefined ? options.lastRaw : readOrNull(storage);
    this.off = game.on((e) => {
      // 自动存档只写不刷新：发现冲突后静默停写，刷新只由玩家点提示条触发
      if (e.type === 'stateChanged') this.write();
    });
  }

  private readonly reload: (() => void) | undefined;
  /** 这个页面还持有写存档的独占权吗（见 Platform.ownsSave）。丢了就和发现冲突一样停写 */
  private readonly owns: () => boolean;

  /** 写档失败，或者别的标签页存过更新的进度：界面都显示提示条 */
  get saveFailed(): boolean {
    return this.failed || this.stale;
  }

  /** 别的标签页存过更新的进度，这个页面已停止写档，需要刷新 */
  get staleTab(): boolean {
    return this.stale;
  }

  /**
   * 立即写一次，返回是否成功。界面的提示条调用它：写失败时是重试；
   * 已经发现别的页面有更新的进度时不写，改为刷新页面。
   */
  save(): boolean {
    if (this.stale) {
      this.reload?.();
      return false;
    }
    return this.write();
  }

  private write(): boolean {
    if (this.stale) return false;
    try {
      if (!this.owns() || this.storage.get(SAVE_KEY) !== this.lastRaw) {
        this.stale = true;
        this.onStatus(true);
        return false;
      }
      const raw = serialize(this.game.state);
      this.storage.set(SAVE_KEY, raw);
      this.lastRaw = raw;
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
    if (!this.stale) this.onStatus(failed);
  }
}

function readOrNull(storage: IStorage): string | null {
  try {
    return storage.get(SAVE_KEY);
  } catch {
    return null;
  }
}
