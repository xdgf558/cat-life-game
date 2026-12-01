import { balance } from './config';
import { CUSTOMERS, type CustomerId } from './content';
import { itemId, type ItemId } from './items';
import { chainUnlocked, unlockedCustomers } from './progression';
import { pick, randInt, seededRng } from './rng';
import { CHAINS } from './items';
import { progressLevel, type GameState, type Order } from './state';

/* ---------- 顾客连载小故事（长线留存 PR C2） ---------- */

/** 12 段小故事的原文（UX 设计 3.1），按 10 / 20 / 35 / 50 单排 */
export const CUSTOMER_STORIES: Record<CustomerId, readonly string[]> = {
  ajian: [
    '你做的布球和木板手感越来越好了！昨天小橘来我店门口蹲了一下午，好像在监工。',
    '特意照着小橘的身量打了个手工猫屋，边角全磨圆了，不扎毛。谢谢你一直照顾我这小工坊的生意。',
    '偷偷告诉你，巷口文创市集邀我去摆个宠物木工小摊。等筹备好了，招牌上就画小橘趴在刨花堆上的样子！',
    '木工小摊上周末开张大受欢迎，好多人都问招牌上的橘猫是不是真的。这一路多亏有你和小橘陪着。',
  ],
  grandma: [
    '孩子，你手真巧。小橘前两天来讨鱼干，吃饱了还替我看了一会儿柜台呢。',
    '这是我闲着没事亲手编的竹坐垫，凉快又结实。以后工作忙累了，就带小橘来奶奶店门口吹吹风。',
    '店里新来了只老打瞌睡的陶瓷招财猫，小橘每次路过都要和它大眼瞪小眼，真逗。',
    '人老了最怕屋里静悄悄的，现在整条街因为有你家猫咪晃来晃去，连买菜的邻居都爱聊上两句。真好呀。',
  ],
  petshop: [
    '你的手工猫玩具每次摆上货架半天就被抢空！客人都说自家猫玩得不肯松爪。',
    '把店里最受欢迎的弹簧逗猫柱留了一根给你家宝贝，祝它每天跑酷都能跳得高高的！',
    '最近在备考宠物营养师证书，啃书啃到头晕时，看看你寄来的手工猫饭配方就又有干劲了。',
    '好消息！营养师证书过啦！以后小橘和雪球要是挑食，随时来找我开定制食谱，永久免单！',
  ],
};

export interface StoryUnlock {
  customer: CustomerId;
  /** 第几单（10 / 20 / 35 / 50） */
  milestone: number;
  /** 第几段（0 开始） */
  index: number;
  /** 老朋友心意红包，没有是 0 */
  bonusCoins: number;
}

export const storyKey = (customer: CustomerId, milestone: number) => `${customer}:${milestone}`;

/** 这位顾客已经能看的几段（交满了几个节点） */
export function storiesUnlocked(state: GameState, customer: CustomerId): number {
  const done = state.orders.customerProgress[customer] ?? 0;
  return balance().stories.milestones.filter((m) => done >= m).length;
}

/** 下一段还要交几单；4 段都看过了是 null */
export function ordersToNextStory(state: GameState, customer: CustomerId): number | null {
  const done = state.orders.customerProgress[customer] ?? 0;
  const next = balance().stories.milestones.find((m) => done < m);
  return next === undefined ? null : next - done;
}

/** 交货后调用：刚好交满一个节点、还没弹过，就记下来、发红包，返回要弹的那段 */
export function claimStory(state: GameState, customer: CustomerId): StoryUnlock | null {
  const done = state.orders.customerProgress[customer] ?? 0;
  const ms = balance().stories.milestones;
  const index = ms.indexOf(done);
  if (index < 0) return null;
  const key = storyKey(customer, done);
  if (state.orders.storiesSeen.includes(key)) return null;
  state.orders.storiesSeen.push(key);
  const bonusCoins = balance().stories.bonusCoins[done] ?? 0;
  state.coins += bonusCoins;
  return { customer, milestone: done, index, bonusCoins };
}

/** 旧存档升级时补发的老朋友心意红包：每位顾客已经交满的 35 / 50 单各算一次 */
export function storyBackpayFor(progress: Partial<Record<CustomerId, number>>): number {
  let sum = 0;
  for (const c of CUSTOMERS) {
    const done = progress[c.id] ?? 0;
    for (const m of balance().stories.milestones) if (done >= m) sum += balance().stories.bonusCoins[m] ?? 0;
  }
  return sum;
}

/** 旧存档（v9 之前）升级时：已经交满的节点都算弹过，不连弹旧故事（红包另外补发，见 storyBackpayFor）；故事照样能在订单详情里重看 */
export function storiesSeenFor(progress: Partial<Record<CustomerId, number>>): string[] {
  const seen: string[] = [];
  for (const c of CUSTOMERS) {
    const done = progress[c.id] ?? 0;
    for (const m of balance().stories.milestones) if (done >= m) seen.push(storyKey(c.id, m));
  }
  return seen;
}

/* ---------- 周末邻里小委托 ---------- */

function dateOfDayKey(key: number): Date {
  return new Date(Math.floor(key / 10000), (Math.floor(key / 100) % 100) - 1, key % 100);
}

function keyOfDate(d: Date): number {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/** 日编号那天是不是周六或周日 */
export function isWeekendDay(dayKey: number): boolean {
  const w = dateOfDayKey(dayKey).getDay();
  return w === 0 || w === 6;
}

/** 这一周的编号：那周周一的日编号（如 20261123），可以比大小 */
export function weekKeyOf(dayKey: number): number {
  const d = dateOfDayKey(dayKey);
  const back = (d.getDay() + 6) % 7;
  return keyOfDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back));
}

/** 周末委托的说法：按顾客 */
export const WEEKEND_LINES: Record<CustomerId, string> = {
  ajian: '阿健周末去市集摆摊，想带几件好看的样品撑撑场面',
  grandma: '奶奶想在周末茶话会给街坊猫咪准备一份点心礼盒',
  petshop: '宠物店周末办领养日，店员想给小猫们备几份见面礼',
};

export function weekendWage(items: readonly ItemId[], wageFor: (items: readonly ItemId[]) => number): number {
  const round = balance().orders.wageRoundTo;
  return Math.max(round, Math.round((wageFor(items) * balance().weekend.wageRate) / round) * round);
}

/** 这周的委托：按周编号固定（同一周反复打开都是这一单），不动游戏的随机数 */
export function weekendOrderFor(state: GameState, week: number, wageFor: (items: readonly ItemId[]) => number): Order {
  const rng = seededRng(week);
  const W = balance().weekend;
  const customer = pick(rng, unlockedCustomers(state));
  const chains = CHAINS.filter((c) => chainUnlocked(state, c));
  const items: ItemId[] = [];
  for (let i = 0; i < W.items; i++) items.push(itemId(pick(rng, chains), randInt(rng, W.minLevel, W.maxLevel)));
  items.sort();
  return { id: `w${week}`, customer, items, wage: weekendWage(items, wageFor) };
}

/** 现在该不该有周末委托（周六日、7 级、教程结束、这周还没做） */
export function weekendWeek(state: GameState): number | null {
  if (state.tutorialActive || progressLevel(state) < balance().weekend.level) return null;
  if (!isWeekendDay(state.dayKey)) return null;
  const week = weekKeyOf(state.dayKey);
  const done = state.orders.weekendDoneWeek;
  if (done !== null && week <= done) return null;
  return week;
}
