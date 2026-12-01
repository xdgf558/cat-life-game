/** 四条合成链：布艺（玩具盒）、木工（工具箱）、厨房（食材篮）、花草园艺（小花盆架，8 级开放） */
export type Chain = 'cloth' | 'wood' | 'food' | 'garden';
export const CHAINS: readonly Chain[] = ['cloth', 'wood', 'food', 'garden'];

export const MAX_LEVEL = 5;

/** 物品编号，形如 cloth_3 */
export type ItemId = `${Chain}_${1 | 2 | 3 | 4 | 5}`;

export interface ItemDef {
  id: ItemId;
  chain: Chain;
  level: number;
  name: string;
}

const NAMES: Record<Chain, readonly string[]> = {
  cloth: ['布条', '布结', '小布球', '流苏逗猫棒', '毛绒鱼抱枕'],
  wood: ['木片', '木条', '小木板', '猫抓板', '小猫爬架'],
  food: ['鱼干碎', '小鱼干', '鱼干拼盘', '热乎猫饭', '生日罐头蛋糕'],
  garden: ['花草种子', '嫩绿小芽', '薄荷小盆栽', '干花小香包', '阳光小花束'],
};

export function itemId(chain: Chain, level: number): ItemId {
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
    throw new Error(`invalid level ${level}`);
  }
  return `${chain}_${level}` as ItemId;
}

export function parseItem(id: ItemId): ItemDef {
  const [chain, lv] = id.split('_') as [Chain, string];
  const level = Number(lv);
  return { id, chain, level, name: NAMES[chain][level - 1]! };
}

export function itemName(id: ItemId): string {
  return parseItem(id).name;
}

/** 第 N 级物品约等于 2^(N-1) 点体力，也等于这么多个一级材料 */
export function energyValue(id: ItemId): number {
  return 2 ** (parseItem(id).level - 1);
}

/** 合成后的物品；已是最高级时返回 null */
export function nextLevel(id: ItemId): ItemId | null {
  const { chain, level } = parseItem(id);
  return level >= MAX_LEVEL ? null : itemId(chain, level + 1);
}

export const ALL_ITEMS: readonly ItemId[] = CHAINS.flatMap((c) =>
  [1, 2, 3, 4, 5].map((l) => itemId(c, l)),
);
