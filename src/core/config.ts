import type { CustomerId, RoomId } from './content';
import { MINUTE } from './day';
import type { Chain } from './items';
import { deepClone, deepMerge, type DeepPartial } from './util';

/**
 * 解锁表：亲密度到几级开放什么。所有解锁条件只在这里定义，
 * 规则判断和「解锁了新内容」的界面提示都读这张表。
 */
export type Unlock =
  | { level: number; kind: 'chain'; id: Chain }
  | { level: number; kind: 'room'; id: RoomId }
  | { level: number; kind: 'customer'; id: CustomerId };

/**
 * 首测数值。调数值只改这里；上线后可由远程配置按字段覆盖（见 configureBalance）。
 * 与设计文档不同的地方记录在 docs/数值调整记录.md。
 */
export const DEFAULT_BALANCE = {
  board: { cols: 6, rows: 7 },

  energy: {
    max: 30,
    regenIntervalMs: 2 * MINUTE,
  },

  generator: {
    cost: 1,
    /** 直接产出二级材料的概率 */
    level2Chance: 0.1,
  },

  unlocks: [
    { level: 1, kind: 'chain', id: 'cloth' },
    { level: 1, kind: 'room', id: 'livingroom' },
    { level: 1, kind: 'customer', id: 'ajian' },
    { level: 1, kind: 'customer', id: 'grandma' },
    { level: 2, kind: 'chain', id: 'food' },
    { level: 3, kind: 'room', id: 'bedroom' },
    { level: 3, kind: 'customer', id: 'petshop' },
    { level: 4, kind: 'chain', id: 'wood' },
    { level: 6, kind: 'room', id: 'entrance' },
    // 阳光阳台和两套主题家具、墙地换色一起开放（《长线留存开发包》PR B）
    { level: 8, kind: 'room', id: 'balcony' },
    // 第 4 条合成链「花草园艺」（《长线留存开发包》PR C）
    { level: 8, kind: 'chain', id: 'garden' },
  ] as Unlock[],

  orders: {
    activeCount: 3,
    minItems: 1,
    maxItems: 2,
    /** 订单要三到五级物品，一管体力约交 1 至 2 张 */
    minLevel: 3,
    maxLevel: 5,
    /** 亲密度达到这一级之前，订单最高只要四级物品，降低开局门槛 */
    fullLevelFromCatLevel: 3,
    /** 工资 = 所需体力 × 2.5，取整到 5 */
    wagePerEnergy: 2.5,
    wageRoundTo: 5,
    freeRerollsPerDay: 1,
    /** 每位顾客交满几单送一件专属家具 */
    giftEveryOrders: 20,
  },

  /** 出售价 = 物品体力值 × 2.5 的一半，至少 1 金币 */
  sellRatio: 0.5,

  cat: {
    /** 饱腹 0~100，满到空约 12 小时 */
    satietyDecayPerMs: 100 / (12 * 60 * MINUTE),
    hungryBelow: 20,
    /** 心情 0~100，向 50 缓慢回落 */
    moodBaseline: 50,
    moodDriftPerMs: 1 / (10 * MINUTE),
    rareMomentMoodAbove: 80,
    petCooldownMs: 5 * MINUTE,
    /** 玩具玩几次后磨损 */
    toyUses: 3,
    /** 三级及以上的物品才能给小橘用 */
    minUsableLevel: 3,
    /**
     * 喂食：按食物等级加饱腹和心情（下标 = 等级）。
     * 三级只是零食，按体力算最不划算，也不加心情；想让小橘吃饱开心要做四、五级。
     */
    feedSatiety: [0, 0, 0, 20, 50, 100],
    feedMood: [0, 0, 0, 0, 10, 25],
    playMood: 10,
    petMood: 5,
    furnitureMood: 15,
    xpPerInteraction: 1,
    xpFirstReaction: 5,
    /** 完成今日心愿额外加的亲密度。只加亲密度，不发金币、体力、材料 */
    wishBonusXp: 3,
    /** 达到每一级所需的累计亲密度，下标 0 对应 1 级 */
    levelXp: [0, 13, 66, 109, 172, 245, 328, 421, 524, 637],
    maxLevel: 10,
  },

  home: {
    /** 每次回家出现日常瞬间的概率；心情好时提高 */
    dailyMomentChance: 0.25,
    dailyMomentChanceHappy: 0.4,
    /** 离开多久以上，回家时会有一张小纸条 */
    offlineNoteAfterMs: 30 * MINUTE,
    rainyDayChance: 0.25,
  },

  /**
   * 珍藏相册（原来那本日记集齐后开放）：每次回家抽一次，随机数落在哪一段就抽哪个级别。
   * 条件对上了也只是这个概率，级别越高越难；只是收藏，不加亲密度。
   */
  album: {
    cozy: 0.12,
    season: 0.06,
    dream: 0.04,
  },

  /**
   * 门口偶遇第二只猫「雪球」（《长线留存开发包》PR A）：小橘 7 级起，雪球隔一阵来门口一次，
   * 点它一下信任 +1；信任满了（第 5 次）自己住进来。绝不用金币或广告换
   */
  adoption: {
    minLevel: 7,
    /** 雪球住进来后，回家时拍到一张双猫同框照片的概率（条件对上的才抽） */
    duoPhotoChance: 0.18,
    /** 回家时雪球跟着小橘待在玩家看的房间的概率；其余时候待在另一个房间（切房间像找猫） */
    followChance: 0.7,
    /** 两次来门口至少隔多久（从上次互动算） */
    visitCooldownMs: 4 * 60 * MINUTE,
    /** 互动几次后入住 */
    trustToAdopt: 5,
  },

  /**
   * 主题家具和墙地换色（《长线留存开发包》PR B）：平时原价；每晚 22:00～24:00 按日期随机挑 1～3 件打六折，
   * 同一晚反复进店都是这几件，过了 24 点就恢复原价
   */
  themes: {
    saleFromHour: 22,
    saleToHour: 24,
    saleMin: 1,
    saleMax: 3,
    saleRate: 0.6,
    /** 折后价取整到 10 金币 */
    saleRoundTo: 10,
  },

  /** 顾客连载小故事（长线留存 PR C2）：每位顾客交满这几单各有一段；35、50 单另送老朋友心意红包 */
  stories: {
    milestones: [10, 20, 35, 50],
    bonusCoins: { 35: 150, 50: 300 } as Record<number, number>,
  },

  /**
   * 周末邻里小委托：周六、周日（本地日期）小橘 7 级起每周 1 单，不占普通 3 张订单的位置。
   * 要 2 件四到五级物品，工资 = 标准工资 × 1.6 取整到 5；不出订单奖金广告；没做完周一自然收起、不扣任何东西
   */
  weekend: {
    level: 7,
    items: 2,
    minLevel: 4,
    maxLevel: 5,
    wageRate: 1.6,
  },

  /**
   * 节日集章（core/festival.ts，圣诞节活动开发包）：活动期内平时的动作顺手攒节日代币（圣诞是小姜饼），
   * 5 站全部累计、不连续签到。教程期间不算
   */
  festival: {
    points: { order: 6, festivalOrder: 15, pet: 3, feed: 4, play: 4, wish: 10, outing: 10 },
    /** 每天的街坊节日小委托：1～2 件 3～4 级物品，标准工资，不出订单奖金广告 */
    orderMinItems: 1,
    orderMaxItems: 2,
    orderMinLevel: 3,
    orderMaxLevel: 4,
    /** 来年返场，已经有的限定家具改发这么多金币 */
    ownedFurnitureCoins: 80,
    /** 活动期间回家小纸条有这么大的概率先从节日纸条里抽 */
    noteChance: 0.5,
  },

  /**
   * 小橘自己溜出门（《外出与明信片设计文档》PR B）。亲密度 6 级（「门口」开放）起，
   * 离开够久、白天、不饿、今天还没出满次数时按概率出门，过一会儿叼着小物件回来
   */
  outing: {
    minLevel: 6,
    minAwayMs: 90 * MINUTE,
    maxPerDay: 2,
    baseChance: 0.55,
    basketChance: 0.75,
    minDurationMs: 60 * MINUTE,
    maxDurationMs: 180 * MINUTE,
    /** 原来那本日记没集齐时，回来顺便拍到一张日常瞬间的概率（篮子里放了 4～5 级东西时高一点） */
    bonusPhotoChance: 0.2,
    bonusPhotoChanceHigh: 0.35,
    /** 重复叼回同一件时小橘心情 +5；捡到硬币给 5 金币 */
    repeatMoodBonus: 5,
    coinTreasureBonus: 5,
    /** 回来时附带一张邻居捎来的口信的概率（只是文字，不发奖励） */
    neighborNoteChance: 0.35,
    /** 四季拾遗（PR D）：回来时叼回当季拾遗的概率；篮子里放了园艺物品时更高；当季没捡到的那件权重 ×3 */
    seasonChance: 0.25,
    seasonChanceGarden: 0.5,
    seasonNewWeight: 3,
  },
};

export type Balance = typeof DEFAULT_BALANCE;

let active: Balance = deepClone(DEFAULT_BALANCE);

/**
 * 当前生效的数值。规则代码在每次调用时读取，不在模块加载时缓存，
 * 这样远程配置和 A/B 分组下发的数值能立即生效。
 */
export function balance(): Balance {
  return active;
}

/** 在默认数值上覆盖部分字段。启动时用远程配置调用一次；数组整体替换 */
export function configureBalance(overrides: DeepPartial<Balance> | undefined): void {
  active = deepMerge(deepClone(DEFAULT_BALANCE), overrides);
}

/** 恢复默认数值（测试用） */
export function resetBalance(): void {
  active = deepClone(DEFAULT_BALANCE);
}

/* ---------- 广告远程配置 ---------- */

export type AdSlot = 'material' | 'wage';
export const AD_SLOTS: readonly AdSlot[] = ['material', 'wage'];

/**
 * 广告相关的远程配置。上线后从服务端下发，调整不需要发版。
 * 默认值对应设计文档 3.2 与 3.4。
 */
export interface AdRemoteConfig {
  adEnabled: boolean;
  perSlotDailyLimit: Record<AdSlot, number>;
  totalDailyLimit: number;
  minOfferIntervalMs: number;
  /** 完成几张订单之后才出现广告入口 */
  newbieOrdersRequired: number;
  /** 同一点位连续拒绝几次后，当天不再提示 */
  refusalLimit: number;
  /** 材料补给最多发几个一级材料，缺口超过时不显示入口 */
  materialMaxCount: number;
  /** 订单基础工资低于这个数时不出奖金入口（翻倍后正好够买心愿家具的除外），避免小单浪费次数 */
  wageMinAmount: number;
}

export const DEFAULT_AD_CONFIG: AdRemoteConfig = {
  adEnabled: false, // 阶段 0：流量主开通前关闭
  perSlotDailyLimit: { material: 2, wage: 2 },
  totalDailyLimit: 4,
  minOfferIntervalMs: 90_000,
  newbieOrdersRequired: 2,
  refusalLimit: 3,
  materialMaxCount: 8,
  wageMinAmount: 20,
};

/** 远程配置的完整形状：广告配置、数值覆盖、分组标签都可选 */
export interface RemoteConfig {
  ads?: Partial<AdRemoteConfig>;
  balance?: DeepPartial<Balance>;
  /** A/B 分组标签，随埋点上报 */
  group?: string;
}

export function resolveAdConfig(remote: RemoteConfig | undefined): AdRemoteConfig {
  return deepMerge(DEFAULT_AD_CONFIG, remote?.ads);
}
