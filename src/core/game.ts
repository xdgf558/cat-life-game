import {
  autoMaterialTarget,
  markMaterialOfferShown,
  markOfferShown,
  materialOffer,
  offerKey,
  quotaBlock,
  recordAccept,
  recordRefusal,
  wageOffer,
  wageOfferInvalidReason,
  wageOfferStillValid,
  type MaterialOffer,
  type WageOffer,
} from './ads';
import { interactStray, settleStray } from './adoption';
import { rollAlbumPhoto } from './album';
import * as board from './board';
import type { AdRemoteConfig, AdSlot, Unlock } from './config';
import { PRIMARY_CAT, SECOND_CAT, type CatId, type CustomerId, type FestivalId, type FurnitureId, type RoomId, type RoomSkinId } from './content';
import * as themes from './themes';
import { MINUTE, monotonicDayKey } from './day';
import { settleEnergy } from './energy';
import * as festival from './festival';
import * as home from './home';
import * as layout from './layout';
import { parseItem, type Chain, type ItemId } from './items';
import { cancelClaim, createPending, findClaim, grantOnce, isClaimed, pendingClaims } from './ledger';
import * as orders from './orders';
import { addXp, unlocksAt } from './progression';
import * as outing from './outing';
import type { OutingArrival, OutingSpot } from './outing';
import { balance } from './config';
import type { Rng } from './rng';
import type { StoryUnlock } from './stories';
import { createInitialState, rollDay, type GameState, type Order, type Reward, type WishGoal } from './state';
import { ensureDailyWish } from './wish';

/* ---------- 事件 ---------- */

/**
 * 每个指令执行后派发的事件。界面用它播放动画和提示，
 * 埋点模块订阅它上报（设计文档 5.1），存档模块订阅它触发保存。
 */
export type GameEvent =
  | { type: 'dayStarted'; dayKey: number }
  | { type: 'itemGenerated'; chain: Chain; item: ItemId; cell: number }
  | { type: 'itemsMerged'; item: ItemId; cell: number }
  | { type: 'itemSold'; item: ItemId; price: number }
  | { type: 'pendingClaimed'; item: ItemId }
  | { type: 'orderDelivered'; order: Order; wage: number }
  | { type: 'giftReceived'; customer: CustomerId; furniture: FurnitureId }
  /** 交满 10 / 20 / 35 / 50 单，弹顾客小故事（35、50 单的红包已经到账） */
  | { type: 'storyUnlocked'; story: StoryUnlock }
  | { type: 'orderRerolled'; oldId: string; order: Order }
  | { type: 'furnitureBought'; furniture: FurnitureId; price: number }
  | { type: 'broughtHome'; item: ItemId }
  | { type: 'catPlayed'; cat: CatId; item: ItemId; wornOut: boolean }
  | { type: 'catFed'; cat: CatId; item: ItemId }
  | { type: 'catPetted'; cat: CatId }
  | { type: 'furnitureFirstUse'; cat: CatId; furniture: FurnitureId }
  | { type: 'homeVisited'; offlineNote: string | null }
  /** 小橘自己溜出门了（回家时才知道，它可能已经回来了） */
  | { type: 'catDeparted'; spot: OutingSpot; packedItem: ItemId | null }
  /** 小橘自己溜回来了，叼着小物件（已记进藏宝盒） */
  | { type: 'catReturned'; arrival: OutingArrival }
  /** 摇零食袋把小橘叫回来了 */
  | { type: 'catRecalled' }
  /** 雪球来到门口（ate：吃掉了篮子里的什么） */
  | { type: 'strayArrived'; trust: number; ate: ItemId | null }
  /** 在门口点了雪球：信任到了几；adopted 为 true 时它住进来了 */
  | { type: 'strayMet'; trust: number; ate: ItemId | null; adopted: boolean }
  /** 门口小篮子换了东西（null 是空了） */
  | { type: 'basketChanged'; item: ItemId | null }
  | { type: 'photoTaken'; cat: CatId; photo: string }
  | { type: 'levelUp'; cat: CatId; level: number; unlocks: Unlock[] }
  /** 完成了小橘的今日心愿，派发在这次互动的照片和升级之前 */
  /** cat：完成心愿的那只猫（亲密度加在它身上） */
  | { type: 'wishCompleted'; cat: CatId; goal: WishGoal; bonusXp: number }
  | { type: 'tutorialFinished' }
  /** 领了节日集章的一站（completedAll：5 站都领完了，弹节日卡） */
  | { type: 'festivalClaimed'; festival: FestivalId; step: number; rewards: festival.GrantedReward[]; completedAll: boolean }
  | { type: 'adOffered'; offer: AdOffer }
  | { type: 'adRefused'; slot: AdSlot }
  | { type: 'adStarted'; slot: AdSlot; claimId: string }
  | { type: 'adGranted'; slot: AdSlot; claimId: string; reward: Reward }
  | { type: 'adCancelled'; slot: AdSlot; claimId: string; reason: AdPlayResult }
  /** 玩家点了「看广告」，但这时广告已经不可用（弹窗显示后广告失去就绪），没有开始播放、不占次数 */
  | { type: 'adUnplayable'; slot: AdSlot }
  /**
   * 每个会修改状态的指令执行完都会派发，且总是最后一个。
   * 存档模块只订阅这一个事件即可，不会漏存（包括移动物品、设置目标这类没有专门事件的修改）。
   */
  | { type: 'stateChanged' };

export type AdOffer = MaterialOffer | WageOffer;

/** 平台播放广告的结果：看完、中途关闭、播放失败 */
export type AdPlayResult = 'ended' | 'closed' | 'failed';

export function rewardFor(offer: AdOffer): Reward {
  return offer.slot === 'material'
    ? { kind: 'materials', item: offer.item, count: offer.count, orderId: offer.orderId }
    : { kind: 'coins', amount: offer.amount };
}

/* ---------- 指令层 ---------- */

export interface GameDeps {
  now(): number;
  rng: Rng;
  /**
   * 家里的随机事件（小纸条、日常瞬间、珍藏相册）用的随机数，和工作台分开：家里发生什么（小橘在不在家、
   * 拍没拍到照片）都不会改变工作台掉落。不传时和 rng 共用（测试里用来控制回家时拍到什么）
   */
  homeRng?: Rng;
  /** 当前广告配置（远程配置解析后的结果） */
  adConfig(): AdRemoteConfig;
}

type Listener = (e: GameEvent) => void;
export type SceneLight = 'day' | 'night' | 'rain';

/**
 * 游戏指令层：界面只调用这里的方法，不直接调用各个规则模块。
 * 每个指令都会先处理跨天、结算体力和猫的状态，执行后更新 updatedAt 并派发事件。
 * 这里仍然是纯逻辑：时间、随机数、广告配置由外部传入，不接触 wx 和画面。
 */
export class Game {
  private listeners = new Set<Listener>();
  private events: GameEvent[] = [];
  private now = 0;
  private sky?: { minute: number; savedDay: number; light: SceneLight };

  constructor(
    readonly state: GameState,
    private readonly deps: GameDeps,
  ) {}

  /** 当前时间（由外部传入的时钟），界面算「相伴第几天」时用 */
  get time(): number {
    return this.deps.now();
  }

  /** 和日常瞬间共用本地时段和游戏日期；停在同一场景也能跨时段，不必每帧计算天气。 */
  get sceneLight(): SceneLight {
    const now = this.deps.now();
    const minute = Math.floor(now / MINUTE);
    const savedDay = this.state.dayKey;
    if (this.sky?.minute !== minute || this.sky.savedDay !== savedDay) {
      const light = home.isNightHour(new Date(now).getHours()) ? 'night'
        : home.isRainyDay(monotonicDayKey(now, savedDay)) ? 'rain' : 'day';
      this.sky = { minute, savedDay, light };
    }
    return this.sky.light;
  }

  /** 订阅事件，返回取消订阅的函数 */
  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * 画面每帧调用：停在游戏里跨过 0 点时换到新的一天（今日心愿等跟着换），
   * 玩家先看到当天的心愿再动手，不会照着昨天的便签用掉物品。没跨天时什么都不做。
   */
  refreshDay(): void {
    if (monotonicDayKey(this.deps.now(), this.state.dayKey) !== this.state.dayKey) this.run(() => {});
  }

  /** 启动或回到前台时调用：补满订单 */
  start(): void {
    this.run(() => orders.ensureOrders(this.state, this.deps.rng));
  }

  /* ----- 工作台 ----- */

  tapGenerator(chain: Chain) {
    return this.run(() => {
      const r = board.tapGenerator(this.state, chain, this.now, this.deps.rng);
      if (r.ok) this.emit({ type: 'itemGenerated', chain, item: r.item, cell: r.cell });
      return r;
    });
  }

  moveItem(from: number, to: number) {
    return this.run(() => {
      const r = board.moveItem(this.state, from, to);
      if (r.kind === 'merged') this.emit({ type: 'itemsMerged', item: r.item, cell: to });
      return r;
    });
  }

  claimPending() {
    return this.run(() => {
      const item = board.claimPending(this.state);
      if (item) this.emit({ type: 'pendingClaimed', item });
      return item;
    });
  }

  sellItem(index: number) {
    return this.run(() => {
      const item = this.state.board.cells[index];
      const price = board.sellItem(this.state, index);
      if (item && price > 0) this.emit({ type: 'itemSold', item, price });
      return price;
    });
  }

  setTarget(item: ItemId, orderId: string | null = null) {
    return this.run(() => orders.setTarget(this.state, item, orderId));
  }

  clearTarget() {
    return this.run(() => orders.clearTarget(this.state));
  }

  /* ----- 订单 ----- */

  /** 交货。成功时附带订单奖金入口（若频控允许），由界面决定是否显示 */
  deliverOrder(orderId: string) {
    return this.run(() => {
      const r = orders.deliverOrder(this.state, orderId, this.deps.rng);
      if (!r.ok) return { ...r, bonusOffer: null };
      this.emit({ type: 'orderDelivered', order: r.order, wage: r.wage });
      if (r.gift) this.emit({ type: 'giftReceived', customer: r.order.customer, furniture: r.gift });
      if (r.story) this.emit({ type: 'storyUnlocked', story: r.story });
      const bonusOffer = wageOffer(this.state, r.order, this.deps.adConfig(), this.now);
      return { ...r, bonusOffer };
    });
  }

  /**
   * 交周末邻里小委托（工资 × 1.6，不出订单奖金广告）。expectedId 是玩家看到的那一单：
   * 先跨天、刷新这周的委托，再核对，换成新一周的委托时不交
   */
  deliverWeekendOrder(expectedId: string | null = null) {
    return this.run(() => {
      const r = orders.deliverWeekendOrder(this.state, expectedId);
      if (!r.ok) return r;
      this.emit({ type: 'orderDelivered', order: r.order, wage: r.wage });
      if (r.gift) this.emit({ type: 'giftReceived', customer: r.order.customer, furniture: r.gift });
      if (r.story) this.emit({ type: 'storyUnlocked', story: r.story });
      return r;
    });
  }

  /**
   * 交街坊节日小委托（标准工资 + 节日代币，不出订单奖金广告）。expectedId 是玩家看到的那一单：
   * 先跨天、刷新今天的委托，再核对，换成新一天的委托时不交
   */
  deliverFestivalOrder(expectedId: string | null = null) {
    return this.run(() => {
      const r = festival.deliverFestivalOrder(this.state, expectedId);
      if (!r.ok) return r;
      this.emit({ type: 'orderDelivered', order: r.order, wage: r.wage });
      if (r.gift) this.emit({ type: 'giftReceived', customer: r.order.customer, furniture: r.gift });
      if (r.story) this.emit({ type: 'storyUnlocked', story: r.story });
      return r;
    });
  }

  /* ----- 节日集章 ----- */

  /** 领节日集章的一站：没达成、领过、活动结束了都领不了 */
  claimFestivalStation(step: number) {
    return this.run(() => {
      const r = festival.claimFestivalStation(this.state, this.now, step);
      if (r.ok) {
        this.emit({ type: 'festivalClaimed', festival: r.festival, step, rewards: r.rewards, completedAll: r.completedAll });
        for (const g of r.rewards) if (g.kind === 'photo' && g.isNew) this.emit({ type: 'photoTaken', cat: PRIMARY_CAT, photo: g.id });
      }
      return r;
    });
  }

  /** 活动期第一次回家的提示出过了（每期一次） */
  markFestivalIntro() {
    return this.run(() => {
      if (this.state.festival) this.state.festival.introShown = true;
    });
  }

  /** 老存档升级补发的红包：返回金额并清零（界面提示一次）；没有是 0 */
  takeStoryBackpay(): number {
    const n = this.state.orders.storyBackpay;
    if (n <= 0) return 0;
    this.run(() => (this.state.orders.storyBackpay = 0));
    return n;
  }

  rerollOrder(orderId: string) {
    return this.run(() => {
      const fresh = orders.rerollOrder(this.state, orderId, this.deps.rng);
      if (fresh) this.emit({ type: 'orderRerolled', oldId: orderId, order: fresh });
      return fresh;
    });
  }

  /* ----- 家具店 ----- */

  /** quoted：玩家按下「买下」时看到的价格（跨零点时特价结束了就不买，不多扣） */
  buyFurniture(id: FurnitureId, quoted: number | null = null) {
    return this.run(() => {
      const r = orders.buyFurniture(this.state, id, this.time, quoted);
      if (r.ok) this.emit({ type: 'furnitureBought', furniture: id, price: r.price });
      return r;
    });
  }

  /** 墙地换色：买下就换上 */
  buyRoomSkin(id: RoomSkinId, quoted: number | null = null) {
    return this.run(() => themes.buyRoomSkin(this.state, id, this.time, quoted));
  }

  equipRoomSkin(id: RoomSkinId) {
    return this.run(() => themes.equipRoomSkin(this.state, id));
  }

  setWishlist(id: FurnitureId | null) {
    return this.run(() => {
      this.state.home.wishlist = id;
    });
  }

  /* ----- 家 ----- */

  bringHome(cellIndex: number) {
    return this.run(() => {
      const r = home.bringHome(this.state, cellIndex);
      if (r.ok) this.emit({ type: 'broughtHome', item: r.item });
      return r;
    });
  }

  playWithToy(toyIndex: number, cat: CatId = PRIMARY_CAT) {
    return this.run(() => {
      const r = home.playWithToy(this.state, toyIndex, this.now, cat);
      if (r.ok) {
        this.emit({ type: 'catPlayed', cat, item: r.item, wornOut: r.wornOut });
        if (r.wishBonus) this.emit({ type: 'wishCompleted', cat, goal: { kind: 'play', item: r.item }, bonusXp: r.wishBonus });
        this.emitReaction(cat, r.newPhotos, r.levelUps);
      }
      return r;
    });
  }

  feed(foodIndex: number, cat: CatId = PRIMARY_CAT) {
    return this.run(() => {
      const r = home.feed(this.state, foodIndex, this.now, cat);
      if (r.ok) {
        this.emit({ type: 'catFed', cat, item: r.item });
        if (r.wishBonus) this.emit({ type: 'wishCompleted', cat, goal: { kind: 'feed', item: r.item }, bonusXp: r.wishBonus });
        this.emitReaction(cat, r.newPhotos, r.levelUps);
      }
      return r;
    });
  }

  /** 距离下次能抚摸还要多少毫秒，0 表示现在就能摸 */
  petCooldownLeft(cat: CatId = PRIMARY_CAT): number {
    const state = this.state.cats[cat];
    return state ? home.petCooldownLeft(state, this.deps.now()) : 0;
  }

  pet(cat: CatId = PRIMARY_CAT) {
    return this.run(() => {
      const r = home.pet(this.state, this.now, cat);
      if (r.ok) {
        this.emit({ type: 'catPetted', cat });
        if (r.wishBonus) this.emit({ type: 'wishCompleted', cat, goal: { kind: 'pet' }, bonusXp: r.wishBonus });
        this.emitReaction(cat, r.newPhotos, r.levelUps);
      }
      return r;
    });
  }

  /** 玩家在不在家里看着（在家时小橘不会当着面溜出门） */
  private atHome = false;

  private settleOuting(): void {
    const r = outing.settleAway(this.state, this.now, home.outingHooks(this.state));
    if (r.departed) this.emit({ type: 'catDeparted', spot: r.departed.spot, packedItem: r.departed.packedItem });
    if (r.arrived) this.emit({ type: 'catReturned', arrival: r.arrived });
  }

  /** 离开家（去工作台、切到后台）：从这时起算玩家离开了多久 */
  leaveHome() {
    return this.run(() => {
      if (!this.atHome) return;
      this.markPresence();
      this.atHome = false;
    });
  }

  /**
   * 玩家还在家里看着：刷新「离家时刻」和离家快照。家里每条指令结束时都会刷新，
   * 家里一直不操作时由界面每分钟调一次。这样游戏意外关闭（没走切后台的回调）再打开，
   * 也不会把一直在家陪着小橘的那段时间算成离家、凭空补出一趟出门
   */
  stayHome() {
    return this.run(() => undefined);
  }

  /** 记下此刻玩家还在家：离家时刻、离家时的饱腹和心情（指令开头已结算到现在） */
  private markPresence(): void {
    this.state.home.lastVisitAt = this.now;
    this.state.home.awaySatiety = this.state.cats[PRIMARY_CAT].satiety;
    this.state.home.awayMood = this.state.cats[PRIMARY_CAT].mood;
  }

  /** where：每只猫在哪个房间；饿着的、confined 里（睡着待着不动）的只用那个房间的新家具 */
  visitHome(where?: Partial<Record<CatId, RoomId>>, confined: readonly CatId[] = []) {
    return this.run(() => {
      this.atHome = true;
      const homeRng = this.deps.homeRng ?? this.deps.rng;
      const v = home.visitHome(this.state, this.now, homeRng, where, confined);
      if (v.outing.departed) this.emit({ type: 'catDeparted', spot: v.outing.departed.spot, packedItem: v.outing.departed.packedItem });
      if (v.outing.arrived) this.emit({ type: 'catReturned', arrival: v.outing.arrived });
      this.emit({ type: 'homeVisited', offlineNote: v.offlineNote });
      // 门口的雪球：小橘出门揣走篮子已经先结算过了，篮子里还有食物它才吃
      this.settleStray();
      for (const c of v.cats) {
        for (const f of c.furnitureUsed) this.emit({ type: 'furnitureFirstUse', cat: c.cat, furniture: f });
        this.emitReaction(c.cat, c.newPhotos, c.levelUps);
      }
      // 珍藏相册：只是收藏，不加亲密度，所以不走 emitReaction 的升级结算。小橘在外面时不拍（照样抽一次随机数）
      // 小橘在外面时不拍
      const albumPhoto = v.outing.out ? null : rollAlbumPhoto(this.state, this.now, homeRng);
      if (albumPhoto) this.emit({ type: 'photoTaken', cat: PRIMARY_CAT, photo: albumPhoto });
      return { ...v, albumPhoto };
    });
  }

  /* ----- 门口的雪球 ----- */

  private settleStray() {
    const stray = settleStray(this.state, this.now);
    if (stray) this.emit({ type: 'strayArrived', trust: stray.trust, ate: stray.ate });
    return stray;
  }

  /** 人在家里走到门口时也看一眼：刚放好食物、隔够了时间，雪球这会儿就来（不用等下次回家） */
  checkStray() {
    return this.run(() => this.settleStray());
  }

  /** 在门口点雪球：信任 +1，满了就住进来 */
  meetStray() {
    return this.run(() => {
      const r = interactStray(this.state, this.now);
      if (r.ok) {
        this.emit({ type: 'strayMet', trust: r.trust, ate: r.ate, adopted: r.adopted });
        this.emitReaction(SECOND_CAT, r.newPhotos, r.levelUps);
      }
      return r;
    });
  }

  /* ----- 小橘自己溜出门 ----- */

  /** 在家里待着时到了它回来的时间：结算回来（叼回的东西记进藏宝盒、出现小礼物） */
  checkOuting() {
    // 指令开头已经按到点结算了回来（run 里的 settleOuting），这里返回结果
    return this.run(() => (this.state.home.outing ? null : this.state.home.pendingArrival));
  }

  /** 打开「小橘自己溜回来了」：顺便拍到的日常瞬间这时才弹出（排在礼物后面） */
  claimArrival() {
    return this.run(() => {
      const a = outing.claimArrival(this.state);
      if (a?.bonusPhoto) {
        const cat = this.state.cats[PRIMARY_CAT];
        // 和回家拍到日常瞬间一样，第一次反应 +5 亲密度
        this.emitReaction(PRIMARY_CAT, [a.bonusPhoto], addXp(cat, balance().cat.xpFirstReaction));
      }
      return a;
    });
  }

  packBasket(source: 'food' | 'toy', index: number) {
    return this.run(() => {
      const r = outing.packBasket(this.state, source, index);
      if (r.ok) this.emit({ type: 'basketChanged', item: r.item });
      return r;
    });
  }

  unpackBasket() {
    return this.run(() => {
      const r = outing.unpackBasket(this.state);
      if (r.ok) this.emit({ type: 'basketChanged', item: null });
      return r;
    });
  }

  /** 摇摇零食袋：每天 1 次免费把它叫回来（出门这段时间不算饿） */
  recallCat() {
    return this.run(() => {
      const o = this.state.home.outing;
      const r = outing.recallCat(this.state, this.now);
      if (r.ok && o) {
        home.settleAroundTrip(this.state.cats[PRIMARY_CAT], { ...o, returnAt: this.now }, this.now);
        this.emit({ type: 'catRecalled' });
      }
      return r;
    });
  }

  /* ----- 布置小屋 ----- */

  /** 把家具摆到某个房间的某个位置（拖动松手、从仓库拿出来都用它）。坐标超出范围自动贴边 */
  placeFurniture(id: FurnitureId, room: RoomId, x: number, bottom: number, flip?: boolean) {
    return this.run(() => layout.placeFurniture(this.state, id, room, x, bottom, flip));
  }

  toggleFurnitureFlip(id: FurnitureId) {
    return this.run(() => layout.toggleFurnitureFlip(this.state, id));
  }

  /** 收回仓库 */
  /** 布置模式「整套摆出」：这套主题收在仓库里的都摆回默认位置，返回摆出了几件 */
  placeThemeSet(theme: 'winter' | 'spring'): number {
    return this.run(() => layout.placeThemeSet(this.state, theme));
  }

  /** 布置模式「整套收起」：这套主题摆着的都收回仓库，返回收起了几件 */
  storeThemeSet(theme: 'winter' | 'spring'): number {
    return this.run(() => layout.storeThemeSet(this.state, theme));
  }

  storeFurniture(id: FurnitureId) {
    return this.run(() => layout.storeFurniture(this.state, id));
  }

  /** 这个房间恢复默认摆法 */
  resetRoomLayout(room: RoomId) {
    return this.run(() => layout.resetRoomLayout(this.state, room));
  }

  /**
   * 在家里买下家具后调用：小橘当场去用新家具（照片、亲密度照常结算）。
   * rooms 给出每只猫现在在哪个房间时，只用它那个房间里的家具（饿着守在客厅时不去用卧室的新猫窝）
   */
  settleNewFurniture(rooms?: Partial<Record<CatId, RoomId>>) {
    return this.run(() => {
      const r = home.settleNewFurniture(this.state, this.now, rooms);
      for (const c of r) {
        for (const f of c.furnitureUsed) this.emit({ type: 'furnitureFirstUse', cat: c.cat, furniture: f });
        this.emitReaction(c.cat, c.newPhotos, c.levelUps);
      }
      return r;
    });
  }

  /**
   * 重新开始：清空全部进度，回到新手教程。原地替换存档内容（state 对象不变），
   * 界面和存档模块照常拿到 stateChanged，新的空档会写入本地存档覆盖旧的。
   */
  resetProgress() {
    return this.run(() => {
      const fresh = createInitialState(this.now);
      for (const key of Object.keys(this.state)) delete (this.state as unknown as Record<string, unknown>)[key];
      Object.assign(this.state, fresh);
      orders.ensureOrders(this.state, this.deps.rng);
    });
  }

  finishTutorial() {
    return this.run(() => {
      if (!this.state.tutorialActive) return;
      this.state.tutorialActive = false;
      // 教程一结束就有今日心愿，回家就能看到
      ensureDailyWish(this.state);
      // 节日也是：收下第一张照片就有入口、提示和今天的小委托，不用等下一次操作
      festival.syncFestival(this.state, this.now);
      this.emit({ type: 'tutorialFinished' });
    });
  }

  /* ----- 广告（只做规则；播放由平台层负责，见 app/adFlow.ts） ----- */

  /** 当前是否有材料补给入口。只查询，不改变状态 */
  peekMaterialOffer(): MaterialOffer | null {
    return this.run(() => materialOffer(this.state, this.deps.adConfig(), this.now), false);
  }

  /**
   * 体力用完时点了某个生成器：当前目标在这条链上就用它，否则自动找一个订单物品当目标，
   * 再看有没有材料补给入口。没有入口时不改动原来的目标
   */
  materialOfferFor(chain: Chain, canShow: (offer: MaterialOffer) => boolean = () => true): MaterialOffer | null {
    return this.run(() => {
      const cfg = this.deps.adConfig();
      const current = this.state.target;
      if (current && parseItem(current.item).chain === chain) {
        const offer = materialOffer(this.state, cfg, this.now);
        if (offer) return canShow(offer) ? offer : null;
      }
      const auto = autoMaterialTarget(this.state, chain, cfg);
      if (!auto) return null;
      // 自动找到的就是当前目标（同一物品、同一订单）：沿用原来的编号，提示过、拒绝过的不会再当成新目标弹出
      if (current && current.item === auto.item && current.orderId === auto.orderId) return null;
      const nextId = this.state.nextTargetId;
      orders.setTarget(this.state, auto.item, auto.orderId);
      const offer = materialOffer(this.state, cfg, this.now);
      if (offer && canShow(offer)) return offer;
      // 没有入口可显示（广告没加载好、有弹窗挡着等）：玩家原来的目标和编号都不动
      this.state.target = current;
      this.state.nextTargetId = nextId;
      return null;
    });
  }

  /**
   * 晚一点才弹的入口（交货后等金币飞完）真正弹出前再判断一次：这期间可能已经弹过别的入口（间隔不够）、
   * 用完了次数，或者这张订单的奖金已经领过
   */
  offerStillAllowed(offer: AdOffer): boolean {
    // 不在 run() 里：用时钟的当前时间（this.now 只在 run() 里更新，停在同一天时可能是很久以前的）
    if (quotaBlock(this.state, offer.slot, this.deps.adConfig(), this.time)) return false;
    if (offer.slot === 'wage' && isClaimed(this.state, `wage:order:${offer.orderId}`)) return false;
    if (offer.slot === 'wage' && !this.wageOfferStillValid(offer)) return false;
    return true;
  }

  /** 小单的奖金入口按现在的价格还成立吗（跨零点特价结束时可能不成立了），见 core/ads.ts */
  wageOfferStillValid(offer: AdOffer): boolean {
    return offer.slot !== 'wage' || wageOfferStillValid(this.state, offer, this.deps.adConfig(), this.time);
  }

  /** 小单奖金入口不成立的原因（降价后已经够买 / 涨价后看完也不够），成立时为 null */
  wageOfferInvalidReason(offer: AdOffer): 'affordable' | 'priceUp' | null {
    return offer.slot !== 'wage' ? null : wageOfferInvalidReason(this.state, offer, this.deps.adConfig(), this.time);
  }

  /** 入口真正显示给玩家时调用：记录间隔，材料补给的目标只提示一次 */
  offerShown(offer: AdOffer) {
    return this.run(() => {
      if (offer.slot === 'material') markMaterialOfferShown(this.state, offer, this.now);
      else markOfferShown(this.state, this.now);
      this.emit({ type: 'adOffered', offer });
    });
  }

  /** 玩家选择不看 */
  refuseAd(slot: AdSlot) {
    return this.run(() => {
      recordRefusal(this.state, slot, this.deps.adConfig());
      this.emit({ type: 'adRefused', slot });
    });
  }

  /**
   * 玩家点了「看广告」：先写一条 pending 领取记录，返回领取编号。以下情况返回 null：
   * - 广告已关闭、次数用完（正在播放的也占用次数）
   * - 已经有一个广告在播放（同一时间只播一个）
   * - 这份奖励已经领过（同一张订单的奖金、同一个目标的补给只能领一次）
   * 间隔限制只管入口出现，不拦截已显示入口的点击。
   */
  startAd(offer: AdOffer): string | null {
    return this.run(() => {
      if (pendingClaims(this.state).length > 0) return null;
      const key = offerKey(offer);
      if (isClaimed(this.state, key)) return null;
      // 小单入口按现在的价格不成立了（特价过期）：不开始播放，不占次数
      if (offer.slot === 'wage' && !wageOfferStillValid(this.state, offer, this.deps.adConfig(), this.now)) return null;
      const block = quotaBlock(this.state, offer.slot, this.deps.adConfig(), this.now);
      if (block && block !== 'interval') return null;
      recordAccept(this.state, offer.slot);
      const claimId = createPending(this.state, offer.slot, rewardFor(offer), this.now, key);
      this.emit({ type: 'adStarted', slot: offer.slot, claimId });
      return claimId;
    });
  }

  /**
   * 玩家点了「看广告」但广告这时不可用（没开始播放、不写领取记录、不占次数）：只发一个事件，
   * 统计里记成一次「选择看」和一次「没播起来」，不漏掉玩家的观看意愿（PR #60 审查）
   */
  noteAdUnplayable(offer: AdOffer): void {
    this.run(() => this.emit({ type: 'adUnplayable', slot: offer.slot }));
  }

  /** 广告播放结束：看完则发奖（同一编号只发一次），否则取消，次数不变 */
  finishAd(claimId: string, result: AdPlayResult): boolean {
    return this.run(() => {
      const claim = findClaim(this.state, claimId);
      if (!claim) return false;
      if (result === 'ended') {
        const ok = grantOnce(this.state, claimId);
        if (ok) this.emit({ type: 'adGranted', slot: claim.slot, claimId, reward: claim.reward });
        return ok;
      }
      if (cancelClaim(this.state, claimId)) {
        this.emit({ type: 'adCancelled', slot: claim.slot, claimId, reason: result });
      }
      return false;
    });
  }

  /* ----- 内部 ----- */

  private emit(e: GameEvent) {
    this.events.push(e);
  }

  private emitReaction(cat: CatId, photos: string[], levelUps: number[]) {
    for (const photo of photos) this.emit({ type: 'photoTaken', cat, photo });
    for (const level of levelUps) {
      this.emit({ type: 'levelUp', cat, level, unlocks: cat === PRIMARY_CAT ? unlocksAt(level) : [] });
    }
  }

  /**
   * 所有指令的统一入口：跨天、结算、执行、记录修改时间、派发事件。
   * mutates 为 false 的只读查询不更新修改时间，也不派发 stateChanged。
   */
  private run<T>(action: () => T, mutates = true): T {
    this.now = this.deps.now();
    this.events = [];
    if (rollDay(this.state, this.now)) this.emit({ type: 'dayStarted', dayKey: this.state.dayKey });
    // 教程结束后的第一次操作、每天的第一次操作都在这里生成今日心愿
    ensureDailyWish(this.state);
    orders.syncWeekendOrder(this.state);
    festival.syncFestival(this.state, this.now);
    settleEnergy(this.state, this.now);
    // 玩家不在家时（工作台、切到后台、刚打开游戏）先结算小橘的外出：出门按出门那会儿的状态判断，
    // 回来了就记下叼回的东西。在家时只结算到点回来（checkOuting）
    if (!this.atHome || (this.state.home.outing && this.now >= this.state.home.outing.returnAt)) this.settleOuting();
    if (!this.atHome) home.captureAwaySnapshot(this.state);
    home.settleCats(this.state, this.now);
    const result = action();
    // 节日集章：这条指令里发生的交单、摸、喂、逗、放篮子、心愿、外出回家，顺手攒节日代币（教程中、活动外不算）
    for (const e of this.events) {
      const delta = festival.festivalDeltaFor(e);
      if (delta) festival.addFestivalProgress(this.state, this.now, delta);
    }
    // 在家里做的每件事都说明玩家还在家
    if (mutates && this.atHome) this.markPresence();
    if (mutates) {
      this.state.updatedAt = Math.max(this.state.updatedAt, this.now);
      this.emit({ type: 'stateChanged' });
    }
    const events = this.events;
    this.events = [];
    for (const e of events) for (const fn of this.listeners) fn(e);
    return result;
  }
}
