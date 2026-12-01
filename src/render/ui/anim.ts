/** 动画用到的缓动和进度计算。时间统一用渲染循环的帧时间（毫秒） */

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** 回弹：0 → 1，中途略微超过 1 */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

/** 从 start 开始、持续 duration 的进度，0~1 */
export function progress(now: number, start: number, duration: number): number {
  return clamp01((now - start) / duration);
}

/** 按 key 记录的一次性动画（例如某个格子的合成动画），播完自动清掉 */
export class Anims<K> {
  private map = new Map<K, { start: number; duration: number; data?: unknown }>();

  play(key: K, now: number, duration: number, data?: unknown): void {
    this.map.set(key, { start: now, duration, data });
  }

  /** 正在播放时返回 0~1 的进度，否则返回 null */
  get(key: K, now: number): number | null {
    const a = this.map.get(key);
    if (!a) return null;
    const p = progress(now, a.start, a.duration);
    if (p >= 1) {
      this.map.delete(key);
      return null;
    }
    return p;
  }

  /** 提前停掉某个动画 */
  stop(key: K): void {
    this.map.delete(key);
  }

  data<T>(key: K): T | undefined {
    return this.map.get(key)?.data as T | undefined;
  }

  busy(now: number): boolean {
    for (const k of [...this.map.keys()]) this.get(k, now);
    return this.map.size > 0;
  }
}
