import { AD_SLOTS, balance, type AdSlot } from './config';
import { CATS, PRIMARY_CAT, type CatId, type CustomerId, type FestivalId, type FurnitureId, type RoomId, type RoomSkinId } from './content';
import { dayKeyOf, monotonicDayKey } from './day';
import type { FestivalProgress } from './festival';
import type { ItemId } from './items';
import { emptyOutingSave, type OutingSave } from './outing';

export interface Order {
  id: string;
  customer: CustomerId;
  items: ItemId[];
  wage: number;
}

/** 玩家选定的「正在制作」目标，广告判断缺口依赖它 */
export interface CraftTarget {
  id: number;
  item: ItemId;
  /** 目标是为哪张订单做的，可为空 */
  orderId: string | null;
}

export type Reward =
  | { kind: 'materials'; item: ItemId; count: number; orderId: string | null }
  | { kind: 'coins'; amount: number };

export type ClaimStatus = 'pending' | 'granted' | 'cancelled';

export interface Claim {
  id: string;
  /**
   * 领取对象的标识，例如 wage:order:o12、material:target:3。
   * 同一个对象只能成功领取一次，防止同一份奖励被重复领取。
   */
  key: string;
  slot: AdSlot;
  reward: Reward;
  status: ClaimStatus;
  createdAt: number;
  dayKey: number;
}

export interface OwnedToy {
  item: ItemId;
  usesLeft: number;
}

/** 每只猫自己的状态。首次反应、家具首次使用都按猫分别记录 */
export interface CatState {
  id: CatId;
  satiety: number;
  mood: number;
  xp: number;
  level: number;
  updatedAt: number;
  lastPetAt: number | null;
  playCount: number;
  feedCount: number;
  /** 累计摸成功了几次（雪球「端庄揣手」要摸 3 次） */
  petCount: number;
  /** 已经给这只猫用过的物品，用于判断首次反应 */
  itemsTried: ItemId[];
  /** 这只猫已经用过的家具 */
  furnitureUsed: FurnitureId[];
  flags: {
    toyWornOut: boolean;
    hungry: boolean;
    fullBelly: boolean;
  };
}

/** 小橘今日心愿的内容：逗它玩某个玩具、喂某种食物，或者摸摸它 */
export type WishGoal =
  | { kind: 'play'; item: ItemId }
  | { kind: 'feed'; item: ItemId }
  | { kind: 'pet' };

export interface DailyWish {
  dayKey: number;
  goal: WishGoal;
  completed: boolean;
}

/** 摆在房间里的一件家具。坐标是相对房间背景图的比例：x 是中心，bottom 是底边 */
export interface PlacedFurniture {
  id: FurnitureId;
  room: RoomId;
  x: number;
  bottom: number;
  /** 左右镜像翻转 */
  flip?: boolean;
}

export const SAVE_VERSION = 11;

/** 门口的流浪白猫雪球（还没入住） */
export interface StrayState {
  /** 已经互动过几次：0 还没见过，1～4 一点点喂熟，到 adoption.trustToAdopt 就住进来 */
  trust: number;
  /** 上次在门口互动的时间（隔够 adoption.visitCooldownMs 才会再来） */
  lastSeenAt: number | null;
  /** 现在正蹲在门口等你 */
  present: boolean;
  /** 这次是吃了篮子里的什么才留下的；雨天自己来躲雨、第一次偷看时为 null */
  ate: ItemId | null;
}

/** 住在家里的猫：小橘一定有，其他猫入住后才有 */
export type Cats = { xiaoju: CatState } & Partial<Record<Exclude<CatId, 'xiaoju'>, CatState>>;

/** 住在家里的猫（按 CATS 的顺序） */
export function residentCats(state: Pick<GameState, 'cats'>): CatState[] {
  return CATS.map((c) => state.cats[c.id]).filter((c): c is CatState => !!c);
}

export interface GameState {
  version: typeof SAVE_VERSION;
  createdAt: number;
  /** 最后一次被操作修改的时间，云端存档冲突时以较新的为准 */
  updatedAt: number;
  /** 记录过的最大日期，日期不允许倒退 */
  dayKey: number;
  coins: number;
  /** 新手教程期间体力不消耗 */
  tutorialActive: boolean;

  energy: { current: number; updatedAt: number };

  board: { cells: (ItemId | null)[]; pending: ItemId[] };
  target: CraftTarget | null;
  nextTargetId: number;

  orders: {
    active: Order[];
    nextId: number;
    rerollsUsedToday: number;
    completedTotal: number;
    customerProgress: Record<CustomerId, number>;
    /** 看过材料广告的订单，交货时不再出现奖金入口 */
    materialAdOrderIds: string[];
    /** 已经弹过的顾客小故事，如 'ajian:10'（弹过就不再弹、红包不再发；能不能重看只看交了几单） */
    storiesSeen: string[];
    /** 这周末的邻里小委托（id 是 `w` + 这周一的日编号）；不是周末、没到 7 级、这周做完了是 null */
    weekendOrder: Order | null;
    /** 最近做完周末委托的那一周（周一的日编号，如 20261123） */
    weekendDoneWeek: number | null;
    /** 老存档升级时补发的老朋友心意红包（已经加进金币），界面提示一次后清零 */
    storyBackpay: number;
  };

  /** 已经住在家里的猫：小橘一直在；雪球正式入住后才有（没入住前不结算饱腹、不触发家具反应） */
  cats: Cats;

  home: {
    /** 玩具和食物是家里共用的，哪只猫都能用 */
    toys: OwnedToy[];
    food: ItemId[];
    furnitureOwned: FurnitureId[];
    /** 摆在房间里的家具。拥有但不在这里的，就是收在仓库里 */
    layout: PlacedFurniture[];
    lastVisitAt: number | null;
    /** 收藏目标：玩家想买的家具，用于奖金文案的「还差 X 金币」 */
    wishlist: FurnitureId | null;
    /** 小橘今日心愿。教程结束后每天第一次操作时生成，没完成也不扣任何东西 */
    wish: DailyWish | null;
    /** 门口的流浪白猫「雪球」：7 级前、入住后都是 null（core/adoption.ts），v7 起有 */
    stray: StrayState | null;
    /** 买过的墙地换色（默认的一直有），v8 起有 */
    skinsOwned: RoomSkinId[];
    /** 现在用的换色，全部房间一起换 */
    activeSkin: RoomSkinId;
  } & OutingSave;

  /**
   * 节日集章这一期的进度（core/festival.ts，v11 起有）：还没参加过是 null；跨到新的一期时重新开始。
   * 领到的家具、藏品、照片照常记在 home、diary 里，活动结束也不删
   */
  festival: FestivalProgress | null;
  /** 拿到过节日卡的节日：日记顶部的徽章，活动结束后也能重看（v11 起有） */
  festivalCards: FestivalId[];

  diary: {
    /** 已拍到的照片编号（照片本身带有所属的猫） */
    photos: string[];
    /** 照片第一次拍到的时间（毫秒），用于详情和明信片落款；v5 之前拍到的照片没有记录，不补假日期 */
    photoDates: Record<string, number>;
  };

  ads: {
    used: Record<AdSlot, number>;
    refusals: Record<AdSlot, number>;
    disabledToday: AdSlot[];
    lastOfferAt: number | null;
    /** 已提示过材料补给的制作目标编号（同一目标只提示一次） */
    offeredTargetIds: number[];
    /** 已提示过材料补给的「订单:合成链」，切到别的生成器再切回来也不会对同一订单重复弹 */
    offeredMaterialKeys: string[];
    ledger: Claim[];
    nextClaimSeq: number;
    /** 已成功领取过的对象标识（见 Claim.key），独立于账本保存，账本清理后仍能防重复 */
    claimedKeys: string[];
  };
}

const perSlot = (v: number) =>
  Object.fromEntries(AD_SLOTS.map((s) => [s, v])) as Record<AdSlot, number>;

export function createCatState(id: CatId, now: number): CatState {
  return {
    id,
    satiety: 80,
    mood: balance().cat.moodBaseline,
    xp: 0,
    level: 1,
    updatedAt: now,
    lastPetAt: null,
    playCount: 0,
    feedCount: 0,
    petCount: 0,
    itemsTried: [],
    furnitureUsed: [],
    flags: { toyWornOut: false, hungry: false, fullBelly: false },
  };
}

export function createInitialState(now: number): GameState {
  const { cols, rows } = balance().board;
  return {
    version: SAVE_VERSION,
    createdAt: now,
    updatedAt: now,
    dayKey: dayKeyOf(now),
    coins: 0,
    tutorialActive: true,
    energy: { current: balance().energy.max, updatedAt: now },
    board: { cells: Array<ItemId | null>(cols * rows).fill(null), pending: [] },
    target: null,
    nextTargetId: 1,
    orders: {
      active: [],
      nextId: 1,
      rerollsUsedToday: 0,
      completedTotal: 0,
      customerProgress: { ajian: 0, grandma: 0, petshop: 0 },
      materialAdOrderIds: [],
      storiesSeen: [],
      weekendOrder: null,
      weekendDoneWeek: null,
      storyBackpay: 0,
    },
    cats: { xiaoju: createCatState('xiaoju', now) },
    home: {
      toys: [],
      food: [],
      furnitureOwned: [],
      layout: [],
      lastVisitAt: null,
      wishlist: null,
      wish: null,
      stray: null,
      skinsOwned: ['skin_default'],
      activeSkin: 'skin_default',
      ...emptyOutingSave(),
    },
    festival: null,
    festivalCards: [],
    diary: { photos: [], photoDates: {} },
    ads: {
      used: perSlot(0),
      refusals: perSlot(0),
      disabledToday: [],
      lastOfferAt: null,
      offeredTargetIds: [],
      offeredMaterialKeys: [],
      ledger: [],
      nextClaimSeq: 1,
      claimedKeys: [],
    },
  };
}

/** 取某只猫的状态，默认主猫 */
export function catOf(state: GameState, id: CatId = PRIMARY_CAT): CatState {
  const cat = state.cats[id];
  if (!cat) throw new Error(`unknown cat ${id}`);
  return cat;
}

/** 主猫的亲密度等级，决定解锁进度 */
export function progressLevel(state: GameState): number {
  return catOf(state).level;
}

/**
 * 跨天时重置每日计数。每次处理玩家操作前调用（Game 指令层会自动调用）。
 * 日期倒退时不重置，次数不会恢复。返回是否换了一天。
 */
export function rollDay(state: GameState, now: number): boolean {
  const key = monotonicDayKey(now, state.dayKey);
  if (key === state.dayKey) return false;
  state.dayKey = key;
  state.orders.rerollsUsedToday = 0;
  state.ads.used = perSlot(0);
  state.ads.refusals = perSlot(0);
  state.ads.disabledToday = [];
  state.ads.offeredTargetIds = [];
  state.ads.offeredMaterialKeys = [];
  // 出门次数按出门那天记（outingsDay），这里不清零；摇零食袋每天 1 次
  state.home.recallUsedToday = false;
  return true;
}

/** 记下一张新拍到的照片和拍到的时间（已经有的不重复记、不改日期） */
export function addPhoto(state: GameState, id: string, now: number): void {
  if (!state.diary.photos.includes(id)) state.diary.photos.push(id);
  if (state.diary.photoDates[id] === undefined) state.diary.photoDates[id] = now;
}
