import { balance } from './config';
import { takeFromBoard } from './board';
import { furnitureDef, type CustomerId, type FestivalId, type FurnitureId } from './content';
import { CHAINS, itemId, type ItemId } from './items';
import { defaultSpotTaken, placementOf, placeNewFurniture } from './layout';
import { advanceCustomer, canDeliver, wageFor } from './orders';
import type { TreasureId } from './outing';
import { chainUnlocked, roomUnlocked, unlockedCustomers } from './progression';
import { randInt, seededRng } from './rng';
import { dayKeyOf, monotonicDayKey } from './day';
import { addPhoto, type GameState, type Order } from './state';
import { claimStory, type StoryUnlock } from './stories';

/**
 * 节日集章（圣诞节活动开发包）：节日写成配置表，活动期内平时的动作顺手攒节日代币，5 站全部累计。
 * - 教程期间不显示、不累计；教程一结束 1 级也能拿满
 * - 领到的家具、藏品、照片、节日卡永久保留；没领完的明年再见
 * - 活动日期写死在包里（微信版的远程配置打包时就定了），浏览器预览可以用 ?festival=christmas 提前打开
 * 以后加春节、中秋：FestivalId 加一个、FESTIVALS 加一段、换 7 张图。
 */

export type FestivalReward =
  | { kind: 'furniture'; id: FurnitureId }
  | { kind: 'treasure'; id: TreasureId }
  | { kind: 'photo'; id: string }
  /** 节日卡（日记顶部徽章可以重看） */
  | { kind: 'card' };

/** 5 站的累计条件：写了的都要满足 */
export interface FestivalReq {
  points?: number;
  orders?: number;
  pets?: number;
  feeds?: number;
  /** 摸 + 喂 + 逗 + 放门口篮子 */
  interacts?: number;
}

export interface FestivalStationDef {
  step: number;
  title: string;
  req: FestivalReq;
  rewards: readonly FestivalReward[];
  /** 领奖时说话的是谁（cat 是小橘） */
  speaker: CustomerId | 'cat';
  message: string;
}

export interface FestivalPhotoDef {
  id: string;
  title: string;
  festival: FestivalId;
}

export interface FestivalDef {
  id: FestivalId;
  name: string;
  /** 入口图标下面的小字 */
  shortName: string;
  /** 节日代币叫什么，量词 */
  currency: string;
  unit: string;
  icon: string;
  /** 每年的日期窗口（含首尾，本地日期），可以跨年 */
  dates: { from: readonly [number, number]; to: readonly [number, number] };
  /** 日记徽章上的字 */
  badge: string;
  /** 活动期第一次回家的提示 */
  intro: string;
  offlineNotes: readonly { text: string; furniture?: FurnitureId }[];
  /** 街坊每天的节日小委托，按日期轮 */
  dailyOrders: readonly { customer: CustomerId; text: string }[];
  stations: readonly FestivalStationDef[];
  /** 领完最后一站送的节日卡（日记徽章可以重看）。正文里 {days} 换成相伴天数；duo 是雪球也住进来以后的那段 */
  card: { header: string; photo: string; solo: string; duo: string; signature: string; shareTitle: string };
}

export const FESTIVALS: readonly FestivalDef[] = [
  {
    id: 'christmas',
    name: '小橘的圣诞暖袜夜',
    shortName: '暖袜夜',
    currency: '小姜饼',
    unit: '块',
    icon: 'ui_event_christmas',
    dates: { from: [12, 18], to: [1, 3] },
    badge: '圣诞',
    intro: '小橘好像在和街坊们偷偷准备圣诞惊喜，点右上角的圣诞袜看看吧。',
    offlineNotes: [
      { text: '把你的一只袜子拖到了圣诞树底下，好像在等人往里放礼物', furniture: 'xmas_tree' },
      { text: '对着树顶的小星星蹲了好久，最后忍住没扑', furniture: 'xmas_tree' },
      { text: '阿健托它带话：天冷了，小工坊的炉子一直烧着，路过进来暖暖手' },
      { text: '把一根红毛线拖到门口，绕成了一个歪歪扭扭的圈' },
      { text: '今天没有捣乱，只是安安静静趴在门垫上等你回来' },
    ],
    dailyOrders: [
      { customer: 'grandma', text: '想给巷口的街猫备一盒圣诞小点心，帮奶奶做一份吧？' },
      { customer: 'ajian', text: '给老街坊做了些木头小挂件当圣诞礼物，搭把手凑齐材料吧！' },
      { customer: 'petshop', text: '店里平安夜办个小茶话会，还差几样猫玩具和点心撑场子～' },
    ],
    stations: [
      {
        step: 1, title: '挂上圣诞袜', req: { pets: 1, orders: 1 },
        rewards: [{ kind: 'furniture', id: 'xmas_stocking' }],
        speaker: 'cat', message: '小橘踮起脚，把三只小袜子挨个闻了一遍，最小那只归它。',
      },
      {
        step: 2, title: '奶奶的小手套', req: { feeds: 2, orders: 3 },
        rewards: [{ kind: 'treasure', id: 'tr_xmas_mitten' }],
        speaker: 'grandma', message: '天冷了，手别冻着！织围巾剩的毛线，给你钩了只小手套，挂钥匙上正好。',
      },
      {
        step: 3, title: '搬来小圣诞树', req: { points: 40 },
        rewards: [{ kind: 'furniture', id: 'xmas_tree' }],
        speaker: 'ajian', message: '树顶那颗星星是我拿边角料刻的，磨了好几遍，猫碰着也不扎爪子。',
      },
      {
        step: 4, title: '袜子里的惊喜', req: { interacts: 6, points: 70 },
        rewards: [{ kind: 'photo', id: 'photo_xmas_01' }],
        speaker: 'cat', message: '它往你的袜子里塞了一条小鱼干，被你看见了，还假装在闻袜子。',
      },
      {
        step: 5, title: '谢谢你每天回家', req: { points: 100 },
        rewards: [{ kind: 'furniture', id: 'xmas_giftbed' }, { kind: 'photo', id: 'photo_xmas_02' }, { kind: 'card' }],
        speaker: 'petshop', message: '圣诞快乐！这一年看你把小橘照顾得圆滚滚的，整条街都跟着暖和。',
      },
    ],
    card: {
      header: '给最温柔的铲屎官 · 圣诞快乐',
      photo: 'photo_xmas_02',
      solo: '和你在一起的第 {days} 天。谢谢你每天都记得推开这扇门回来陪我，今年的圣诞袜里，有我给你留的小鱼干。',
      duo: '和你在一起的第 {days} 天。家里从小橘一只猫，变成了小橘和雪球一起等你回家。谢谢你给了我们这么暖的家。',
      signature: '—— 永远在门口等你的小橘（和阿健、奶奶、宠物店） · 养猫日记本',
      shareTitle: '圣诞快乐！小橘往我的圣诞袜里塞了一条小鱼干 🎄',
    },
  },
];

/** 节日限定照片：不进原来那本日记的 36 张，也不算珍藏相册的门槛 */
export const FESTIVAL_PHOTOS: readonly FestivalPhotoDef[] = [
  { id: 'photo_xmas_01', title: '袜子里的惊喜', festival: 'christmas' },
  { id: 'photo_xmas_02', title: '平安夜等你回家', festival: 'christmas' },
];

export const FESTIVAL_IDS: readonly FestivalId[] = FESTIVALS.map((f) => f.id);

export function festivalDef(id: FestivalId): FestivalDef {
  return FESTIVALS.find((f) => f.id === id)!;
}

export function festivalPhoto(id: string): FestivalPhotoDef | undefined {
  return FESTIVAL_PHOTOS.find((p) => p.id === id);
}

export function isFestivalPhoto(id: string): boolean {
  return !!festivalPhoto(id);
}

/* ---------- 日期窗口 ---------- */

/** 浏览器预览用：?festival=christmas 不管日期都打开（微信版恒为 null） */
let override: FestivalId | null = null;

export function setFestivalOverride(id: FestivalId | null): void {
  override = id && FESTIVAL_IDS.includes(id) ? id : null;
}

export interface ActiveFestival {
  def: FestivalDef;
  /** 这一期的编号，例如 'christmas:2026'；跨年的节日取开始那年 */
  cycleKey: string;
}

const md = (m: number, d: number) => m * 100 + d;

/** 这一天（日编号）在不在窗口里；在的话返回这一期开始的那一年 */
function cycleYear(def: FestivalDef, dayKey: number): number | null {
  const now = dayKey % 10000;
  const from = md(...def.dates.from);
  const to = md(...def.dates.to);
  const year = Math.floor(dayKey / 10000);
  if (from <= to) return now >= from && now <= to ? year : null;
  if (now >= from) return year;
  if (now <= to) return year - 1;
  return null;
}

/** 某一天（日编号）正在进行的节日，没有是 null */
export function activeFestivalOnDay(dayKey: number): ActiveFestival | null {
  for (const def of FESTIVALS) {
    let year = cycleYear(def, dayKey);
    if (year === null && override === def.id) {
      // 提前打开：按「下一次」这个节日算一期（跨年节日在年初时算上一年开始的那期）
      year = dayKey % 10000 <= md(...def.dates.to) && md(...def.dates.from) > md(...def.dates.to)
        ? Math.floor(dayKey / 10000) - 1 : Math.floor(dayKey / 10000);
    }
    if (year !== null) return { def, cycleKey: `${def.id}:${year}` };
  }
  return null;
}

/** 按设备本地日期（只给不碰存档的地方用，例如测试；带存档的都用 currentFestival） */
export function activeFestivalAt(now: number): ActiveFestival | null {
  return activeFestivalOnDay(dayKeyOf(now));
}

/**
 * 游戏日期：和跨天结算同一个不倒退的日编号。手机日期往回调时仍算记录里的那一天，
 * 活动开关、这一期是哪年、今天的小委托都按它，回拨不会清空进度、也不会在活动外再出委托
 */
export function festivalDayOf(state: GameState, now: number): number {
  return monotonicDayKey(now, state.dayKey);
}

/** 按游戏日期正在进行的节日 */
export function currentFestival(state: GameState, now: number): ActiveFestival | null {
  return activeFestivalOnDay(festivalDayOf(state, now));
}

const cycleYearOf = (cycleKey: string): number => Number(cycleKey.split(':')[1]);

/** 活动最后 3 天（面板上写「没领完的，明年再见」）；dayKey 是游戏日期 */
export function festivalEndingSoon(f: ActiveFestival, dayKey: number): boolean {
  const year = cycleYearOf(f.cycleKey);
  const [m, d] = f.def.dates.to;
  const crosses = md(...f.def.dates.from) > md(m, d);
  const end = Date.UTC(crosses ? year + 1 : year, m - 1, d + 1);
  const today = Date.UTC(Math.floor(dayKey / 10000), Math.floor(dayKey / 100) % 100 - 1, dayKey % 100);
  return end - today <= 3 * 86_400_000;
}

/* ---------- 进度 ---------- */

export interface FestivalProgress {
  cycleKey: string;
  points: number;
  orders: number;
  pets: number;
  feeds: number;
  interacts: number;
  /** 已经领过的站 */
  claimed: number[];
  /** 今天的节日小委托做完的那天（日编号） */
  orderDoneDay: number | null;
  /** 今天的节日小委托（id 是 `x` + 日编号），做完了或活动没开时是 null */
  order: Order | null;
  /** 活动期第一次回家的提示出过了 */
  introShown: boolean;
}

export function emptyFestivalProgress(cycleKey: string): FestivalProgress {
  return { cycleKey, points: 0, orders: 0, pets: 0, feeds: 0, interacts: 0, claimed: [], orderDoneDay: null, order: null, introShown: false };
}

/**
 * 每次操作前调用（Game.run 里，跨天之后）：活动开着就保证进度是这一期的、今天的小委托在；
 * 活动没开就收起小委托（已经攒的进度留着，明年开新的一期时重新开始）。教程期间什么都不做
 */
export function syncFestival(state: GameState, now: number): ActiveFestival | null {
  const day = festivalDayOf(state, now);
  const f = activeFestivalOnDay(day);
  // 存档里已经是更晚的一期（理论上游戏日期不倒退，不会发生）：不覆盖，按活动没开处理
  const stale = !!f && !!state.festival && state.festival.cycleKey !== f.cycleKey
    && cycleYearOf(state.festival.cycleKey) > cycleYearOf(f.cycleKey);
  if (!f || stale) {
    if (state.festival) state.festival.order = null;
    return null;
  }
  if (state.tutorialActive) return null;
  if (state.festival?.cycleKey !== f.cycleKey) state.festival = emptyFestivalProgress(f.cycleKey);
  const p = state.festival;
  if (p.orderDoneDay === day) p.order = null;
  else if (p.order?.id !== `x${day}`) p.order = festivalOrderFor(state, f.def, day);
  return f;
}

/** 这一期的进度：活动没开、教程中、还没开始这一期时是 null（只读，不改存档） */
export function festivalProgress(state: GameState, now: number): { festival: ActiveFestival; progress: FestivalProgress; day: number } | null {
  const day = festivalDayOf(state, now);
  const f = activeFestivalOnDay(day);
  if (!f || state.tutorialActive || state.festival?.cycleKey !== f.cycleKey) return null;
  return { festival: f, progress: state.festival, day };
}

export type FestivalDelta = Partial<Pick<FestivalProgress, 'points' | 'orders' | 'pets' | 'feeds' | 'interacts'>>;

/** 加进度（活动没开、教程中不加） */
export function addFestivalProgress(state: GameState, now: number, delta: FestivalDelta): void {
  const fp = festivalProgress(state, now);
  if (!fp) return;
  const p = fp.progress;
  p.points += delta.points ?? 0;
  p.orders += delta.orders ?? 0;
  p.pets += delta.pets ?? 0;
  p.feeds += delta.feeds ?? 0;
  p.interacts += delta.interacts ?? 0;
}

/** 平时的动作给多少节日代币、算几次（Game 在每条指令结束时按事件统一加） */
export type FestivalSourceEvent =
  | { type: 'orderDelivered'; order: Order }
  | { type: 'catPetted' }
  | { type: 'catFed' }
  | { type: 'catPlayed' }
  | { type: 'basketChanged'; item: ItemId | null }
  | { type: 'wishCompleted' }
  | { type: 'catReturned' };

export function festivalDeltaFor(e: { type: string } | FestivalSourceEvent): FestivalDelta | null {
  const P = balance().festival.points;
  const ev = e as FestivalSourceEvent;
  switch (ev.type) {
    case 'orderDelivered':
      return { points: isFestivalOrderId(ev.order.id) ? P.festivalOrder : P.order, orders: 1 };
    case 'catPetted':
      return { points: P.pet, pets: 1, interacts: 1 };
    case 'catFed':
      return { points: P.feed, feeds: 1, interacts: 1 };
    case 'catPlayed':
      return { points: P.play, interacts: 1 };
    case 'basketChanged':
      return ev.item ? { interacts: 1 } : null;
    case 'wishCompleted':
      return { points: P.wish };
    case 'catReturned':
      return { points: P.outing };
    default:
      return null;
  }
}

/** 这一站的条件都满足了吗 */
export function stationReady(p: FestivalProgress, s: FestivalStationDef): boolean {
  const r = s.req;
  return p.points >= (r.points ?? 0) && p.orders >= (r.orders ?? 0) && p.pets >= (r.pets ?? 0)
    && p.feeds >= (r.feeds ?? 0) && p.interacts >= (r.interacts ?? 0);
}

/** 达成了还没领的站（入口上的小红点） */
export function claimableSteps(state: GameState, now: number): number[] {
  const fp = festivalProgress(state, now);
  if (!fp) return [];
  return fp.festival.def.stations.filter((s) => !fp.progress.claimed.includes(s.step) && stationReady(fp.progress, s)).map((s) => s.step);
}

/** 领到的一件东西；已经有的限定家具改发金币（来年返场） */
export type GrantedReward = FestivalReward & { coins?: number; isNew?: boolean };

export type ClaimResult =
  | { ok: true; festival: FestivalId; step: number; station: FestivalStationDef; rewards: GrantedReward[]; completedAll: boolean }
  | { ok: false; reason: 'inactive' | 'unknownStep' | 'claimed' | 'notReady' };

/** 领一站的奖励：盖章、发奖（家具摆进房间，房间没开放就收进仓库） */
export function claimFestivalStation(state: GameState, now: number, step: number): ClaimResult {
  const fp = festivalProgress(state, now);
  if (!fp) return { ok: false, reason: 'inactive' };
  const { def } = fp.festival;
  const p = fp.progress;
  const station = def.stations.find((s) => s.step === step);
  if (!station) return { ok: false, reason: 'unknownStep' };
  if (p.claimed.includes(step)) return { ok: false, reason: 'claimed' };
  if (!stationReady(p, station)) return { ok: false, reason: 'notReady' };
  p.claimed.push(step);
  const rewards = station.rewards.map((r) => grant(state, def.id, r, now));
  const completedAll = def.stations.every((s) => p.claimed.includes(s.step));
  return { ok: true, festival: def.id, step, station, rewards, completedAll };
}

function grant(state: GameState, festival: FestivalId, r: FestivalReward, now: number): GrantedReward {
  switch (r.kind) {
    case 'furniture': {
      if (state.home.furnitureOwned.includes(r.id)) {
        const coins = balance().festival.ownedFurnitureCoins;
        state.coins += coins;
        return { ...r, coins };
      }
      state.home.furnitureOwned.push(r.id);
      // 默认房间还没开放（1 级时卧室没开）就先收进仓库，布置模式里能拿出来摆到客厅
      // 默认位置已经摆着别的落地家具（例如卧室的粗毛线猫窝、云朵抱枕堆）也收进仓库，不挡住原来的
      if (roomUnlocked(state, furnitureDef(r.id).room) && !defaultSpotTaken(state, r.id)) placeNewFurniture(state, r.id);
      return r;
    }
    case 'treasure': {
      const rec = state.home.treasures[r.id];
      const count = (rec ? Math.max(1, Math.floor(Number(rec.count)) || 1) : 0) + 1;
      state.home.treasures[r.id] = { count, firstAt: rec?.firstAt ?? now, lastAt: now };
      return r;
    }
    case 'photo': {
      // 返场再领：照片已经在相册里，不算新照片（不再弹「拍到了」、不记 photo_taken）
      const isNew = !state.diary.photos.includes(r.id);
      addPhoto(state, r.id, now);
      return { ...r, isNew };
    }
    case 'card':
      if (!state.festivalCards.includes(festival)) state.festivalCards.push(festival);
      return r;
  }
}

/** 现在能抽到的节日纸条：要某件家具的，那件得摆着 */
export function festivalNotesFor(state: GameState, def: FestivalDef): string[] {
  return def.offlineNotes.filter((n) => !n.furniture || !!placementOf(state, n.furniture)).map((n) => n.text);
}

/* ---------- 街坊节日小委托 ---------- */

export function isFestivalOrderId(id: string): boolean {
  return /^x\d{8}$/.test(id);
}

/** 今天这单节日小委托的说法 */
export function festivalOrderLine(def: FestivalDef, order: Order): string {
  return def.dailyOrders.find((d) => d.customer === order.customer)?.text ?? def.dailyOrders[0]!.text;
}

/**
 * 某天的节日小委托：按日编号固定（同一天反复打开都是这一单），不动游戏的随机数。
 * 顾客按日期轮（只轮已经出现的顾客），要 1～2 件 3～4 级物品，标准工资
 */
export function festivalOrderFor(state: GameState, def: FestivalDef, dayKey: number): Order {
  const F = balance().festival;
  const rng = seededRng(dayKey * 31 + 17);
  const unlocked = new Set(unlockedCustomers(state));
  const pool = def.dailyOrders.filter((d) => unlocked.has(d.customer));
  const lines = pool.length ? pool : def.dailyOrders;
  const customer = lines[dayKey % lines.length]!.customer;
  const chains = CHAINS.filter((c) => chainUnlocked(state, c));
  const items: ItemId[] = [];
  const n = randInt(rng, F.orderMinItems, F.orderMaxItems);
  for (let i = 0; i < n; i++) items.push(itemId(chains[randInt(rng, 0, chains.length - 1)]!, randInt(rng, F.orderMinLevel, F.orderMaxLevel)));
  items.sort();
  return { id: `x${dayKey}`, customer, items, wage: wageFor(items) };
}

export type FestivalOrderResult =
  | { ok: true; order: Order; wage: number; gift: FurnitureId | null; story: StoryUnlock | null }
  | { ok: false; reason: 'notFound' | 'missingItems' };

/**
 * 交节日小委托：标准工资，算这位顾客的单数（可能送家具、弹小故事），今天不再出；不出订单奖金广告。
 * expectedId：玩家看到的那一单；跨天换了、活动结束收起了就不交
 */
export function deliverFestivalOrder(state: GameState, expectedId: string | null = null): FestivalOrderResult {
  const p = state.festival;
  const order = p?.order;
  if (!p || !order || (expectedId !== null && order.id !== expectedId)) return { ok: false, reason: 'notFound' };
  if (!canDeliver(state, order)) return { ok: false, reason: 'missingItems' };
  for (const it of order.items) takeFromBoard(state, it);
  state.coins += order.wage;
  state.orders.completedTotal += 1;
  const gift = advanceCustomer(state, order.customer);
  const story = claimStory(state, order.customer);
  if (state.target?.orderId === order.id) state.target = null;
  p.order = null;
  p.orderDoneDay = Number(order.id.slice(1));
  return { ok: true, order, wage: order.wage, gift, story };
}
