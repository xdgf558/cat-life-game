import type { IStorage } from './types';

export const SAVE_LEASE_KEY = 'catDiary:saveLease';

interface Lease {
  id: string;
  until: number;
}

export interface LeaseDeps {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** 每隔 ms 调用一次 fn，返回停止函数 */
  every: (ms: number, fn: () => void) => () => void;
  /** 这个页面的编号，随机生成 */
  id: string;
}

/**
 * 浏览器不支持 Web Locks 时的「写存档独占权」：在 localStorage 里登记一份租约。
 *
 * - 拿租约：没人持有或已过期时写上自己的编号，等 settleMs 再读一次，还是自己才算拿到
 *   （两个页面同时写时，后写的那个赢，先写的读回来发现不是自己，继续等）；
 * - 持有期间每 renewMs 续一次；页面关闭时 release 让出，别的页面马上能接上；
 * - 每次写档前用 owns() 确认租约还是自己的：后台页面计时器被浏览器放慢、租约过期被别的页面
 *   接走后，这个页面就停止写档，提示刷新，不会再覆盖新进度。
 */
export class SaveLease {
  private stopRenew: (() => void) | null = null;
  private acquiring: Promise<void> | null = null;

  constructor(
    private readonly storage: IStorage,
    private readonly deps: LeaseDeps,
    private readonly opts = { ttlMs: 8000, renewMs: 2000, settleMs: 400, pollMs: 1000 },
  ) {}

  acquire(onWaiting: () => void): Promise<void> {
    this.acquiring ??= this.run(onWaiting);
    return this.acquiring;
  }

  /** 租约还是不是这个页面的。读不到存储时返回 true：交给 AutoSaver 的写前检查兜底，免得把自己锁死 */
  owns(): boolean {
    try {
      return this.read()?.id === this.deps.id;
    } catch {
      return true;
    }
  }

  release(): void {
    this.stopRenew?.();
    this.stopRenew = null;
    try {
      if (this.read()?.id === this.deps.id) this.storage.remove(SAVE_LEASE_KEY);
    } catch {
      // 让不出去也没关系：租约到期后别的页面照样能拿到
    }
  }

  private async run(onWaiting: () => void): Promise<void> {
    let waited = false;
    for (;;) {
      const cur = this.readSafe();
      if (cur && cur.id !== this.deps.id && cur.until > this.deps.now()) {
        if (!waited) onWaiting();
        waited = true;
        await this.deps.sleep(this.opts.pollMs);
        continue;
      }
      // 写不进去（存储满了、被禁用）：不再等，直接往下走，写档失败交给 AutoSaver 提示
      if (!this.write()) break;
      await this.deps.sleep(this.opts.settleMs);
      if (this.owns()) break;
    }
    this.stopRenew = this.deps.every(this.opts.renewMs, () => {
      if (this.owns()) this.write();
    });
  }

  private write(): boolean {
    try {
      this.storage.set(SAVE_LEASE_KEY, JSON.stringify({ id: this.deps.id, until: this.deps.now() + this.opts.ttlMs }));
      return true;
    } catch {
      return false;
    }
  }

  private read(): Lease | null {
    const raw = this.storage.get(SAVE_LEASE_KEY);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as Partial<Lease>;
      return typeof v.id === 'string' && typeof v.until === 'number' ? { id: v.id, until: v.until } : null;
    } catch {
      return null;
    }
  }

  private readSafe(): Lease | null {
    try {
      return this.read();
    } catch {
      return null;
    }
  }
}
