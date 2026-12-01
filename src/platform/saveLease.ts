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
 * - 持有期间每 renewMs 续一次；页面关闭或进入往返缓存时 release 让出，别的页面马上能接上；
 * - 每次写档前用 owns() 确认：租约是自己的，或者自己拿到过、而现在没人持有有效租约
 *   （从往返缓存回来、存储满了没登记上、后台计时器被放慢过期了没人接），就重新登记接着写；
 *   被别的页面接走了才返回 false，这个页面停止写档、提示刷新，不会覆盖新进度。
 *   别的页面接走后又关掉的情况，AutoSaver 写前比对存档内容还会再拦一次。
 */
export class SaveLease {
  private acquiring: Promise<void> | null = null;
  /** acquire 走完了：这个页面是写存档的那一个（除非之后被别的页面接走） */
  private held = false;

  constructor(
    private readonly storage: IStorage,
    private readonly deps: LeaseDeps,
    private readonly opts = { ttlMs: 8000, renewMs: 2000, settleMs: 400, pollMs: 1000 },
  ) {}

  acquire(onWaiting: () => void): Promise<void> {
    this.acquiring ??= this.run(onWaiting);
    return this.acquiring;
  }

  /**
   * 这个页面现在能不能写存档（见类说明）。读不到存储时返回 true：交给 AutoSaver 的写前检查兜底，免得把自己锁死
   */
  owns(): boolean {
    let cur: Lease | null;
    try {
      cur = this.read();
    } catch {
      return true;
    }
    if (cur?.id === this.deps.id) return true;
    if (this.held && (!cur || cur.until <= this.deps.now())) {
      this.write();
      return true;
    }
    return false;
  }

  /** 页面关闭或进入往返缓存时让出。之后从缓存回来，没人接手的话 owns() 会重新登记 */
  release(): void {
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
      let mine: boolean;
      try {
        mine = this.read()?.id === this.deps.id;
      } catch {
        mine = true; // 读不了存储：不在这里卡住，交给 AutoSaver 处理
      }
      if (mine) break;
    }
    this.held = true;
    this.deps.every(this.opts.renewMs, () => {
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
