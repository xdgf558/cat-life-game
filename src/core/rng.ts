/** 可注入的随机数源，返回 [0, 1)。测试时用固定种子，保证结果可复现 */
export interface Rng {
  next(): number;
}

/** mulberry32：体积小、分布够用的种子随机数 */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** 按顺序返回给定值，用完后循环。单元测试里精确控制随机结果用 */
export function sequenceRng(values: readonly number[]): Rng {
  let i = 0;
  return { next: () => values[i++ % values.length]! };
}

export function randInt(rng: Rng, min: number, maxInclusive: number): number {
  return min + Math.floor(rng.next() * (maxInclusive - min + 1));
}

export function pick<T>(rng: Rng, list: readonly T[]): T {
  if (list.length === 0) throw new Error('pick from empty list');
  return list[Math.floor(rng.next() * list.length)]!;
}
