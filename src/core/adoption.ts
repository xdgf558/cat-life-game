import { balance } from './config';
import { SECOND_CAT, type RoomId } from './content';
import { collectPhotos, isRainyDay } from './home';
import { parseItem, type ItemId } from './items';
import { roomUnlocked } from './progression';
import { pick, seededRng } from './rng';
import { addXp } from './progression';
import { createCatState, progressLevel, type GameState, type StrayState } from './state';

/**
 * 门口偶遇第二只猫「雪球」（《长线留存开发包》PR A）。
 *
 * 小橘 7 级起，雪球隔一阵（从上次互动起至少 4 小时）来门口一次，点它一下就算一次互动：
 * - 第 1 次：没有条件，探头偷看，点一下它就溜走（信任 0 → 1）
 * - 第 2～4 次：门口小篮子里放了食物才会来，吃掉那份食物后留在门口（信任 → 2、3、4）
 * - 第 5 次：放了食物，或者下雨天自己来躲雨，点它就住进来
 * 篮子里的食物和小橘出门揣走是「谁先到谁拿走」：回家时先结算小橘外出，篮子里还有食物雪球才吃。
 * 雪球只吃食物，不碰玩具。绝不用金币或广告换。
 */

/** 雪球会不会来门口：7 级、门口开了、教程结束、还没入住 */
export function strayUnlocked(state: GameState): boolean {
  return !state.tutorialActive
    && !state.cats[SECOND_CAT]
    && progressLevel(state) >= balance().adoption.minLevel
    && roomUnlocked(state, 'entrance');
}

/** 篮子里有没有雪球肯吃的东西（食物链，3～5 级） */
function basketFood(state: GameState): ItemId | null {
  const b = state.home.basket;
  return b && parseItem(b.item).chain === 'food' ? b.item : null;
}

export type StrayArrival = { trust: number; ate: ItemId | null };

/**
 * 回家时结算：隔够了、满足这一次的条件，雪球就来到门口（并吃掉篮子里的食物）。
 * 已经在门口等着的不会重复来。返回这次刚来的情况（没来返回 null）
 */
export function settleStray(state: GameState, now: number): StrayArrival | null {
  if (!strayUnlocked(state)) return null;
  const s: StrayState = state.home.stray ??= { trust: 0, lastSeenAt: null, present: false, ate: null };
  if (s.present) return null;
  if (s.lastSeenAt !== null && now - s.lastSeenAt < balance().adoption.visitCooldownMs) return null;
  const food = basketFood(state);
  const last = s.trust >= balance().adoption.trustToAdopt - 1;
  if (s.trust > 0 && !food && !(last && isRainyDay(state.dayKey))) return null;
  // 第一次只是偷看，不吃东西；之后有食物就吃掉（雨天自己来的那次篮子里有食物也照样吃）
  const ate = s.trust > 0 && food ? food : null;
  if (ate) state.home.basket = null;
  s.present = true;
  s.ate = ate;
  return { trust: s.trust, ate };
}

export type StrayInteract =
  /** adopted 时 newPhotos 是住进来这一刻拍到的「第一次进门」，levelUps 是雪球因此升的级 */
  | { ok: true; trust: number; ate: ItemId | null; adopted: boolean; newPhotos: string[]; levelUps: number[] }
  | { ok: false; reason: 'notHere' };

/** 在门口点雪球：信任 +1；满了就住进来（家里多一只猫） */
export function interactStray(state: GameState, now: number): StrayInteract {
  const s = state.home.stray;
  if (!s?.present || state.cats[SECOND_CAT]) return { ok: false, reason: 'notHere' };
  const ate = s.ate;
  s.trust += 1;
  s.present = false;
  s.ate = null;
  s.lastSeenAt = now;
  const adopted = s.trust >= balance().adoption.trustToAdopt;
  if (!adopted) return { ok: true, trust: s.trust, ate, adopted, newPhotos: [], levelUps: [] };
  const cat = createCatState(SECOND_CAT, now);
  state.cats[SECOND_CAT] = cat;
  // 住进来以后门口不再有流浪猫
  state.home.stray = null;
  // 「第一次进门」：和别的新照片一样 +5 亲密度
  const newPhotos = collectPhotos(state, cat, now);
  const levelUps = newPhotos.length ? addXp(cat, newPhotos.length * balance().cat.xpFirstReaction) : [];
  return { ok: true, trust: s.trust, ate, adopted, newPhotos, levelUps };
}

/**
 * 雪球住进来以后这次回家待在哪：多数时候（followChance）和小橘一起待在玩家看的房间（'follow'），
 * 其余时候待在客厅、卧室或阳台（8 级开放后，去晒太阳）里固定的一间，切房间像找猫。不去门口。
 * 按回家的时刻推随机数：同一次回家结果固定，不消耗玩法的随机数
 */
export function xueqiuHangout(state: GameState, visitAt: number): 'follow' | RoomId {
  const rng = seededRng(Math.floor(visitAt / 1000) * 40503 + 3);
  if (rng.next() < balance().adoption.followChance) return 'follow';
  const rooms = (['livingroom', 'bedroom', 'balcony'] as const).filter((r) => roomUnlocked(state, r));
  return rooms.length ? pick(rng, rooms) : 'livingroom';
}

/* ---------- 文案（《长线留存开发包》UX 1.2、1.3） ---------- */

/** 雪球来到门口时的提示（ate：吃掉了篮子里的什么的名字） */
export function strayArrivalText(trust: number, ateName: string | null): string {
  if (trust === 0) return '门口好像多了一只小白猫，正警惕地打量屋里。';
  if (ateName) return `门口的小白猫吃掉了篮子里的${ateName}，正在门口等你。`;
  return '下雨了，门口的小白猫跑来躲雨，正蹲在门口。';
}

/** 点了雪球之后的反应：第一次是气泡「盯……」加一句提示，之后是一句渐渐软化的话 */
export function strayMetText(trust: number, ateName: string | null): { bubble: string | null; toast: string } {
  if (trust <= 1) return { bubble: '盯……', toast: '听说在门口小篮子里放点吃的，它下次会多待一会儿。' };
  if (trust === 2) return { bubble: null, toast: `慢吞吞吃完了${ateName ?? '篮子里的东西'}，回头看了你一眼才走。` };
  if (trust === 3) return { bubble: null, toast: '吃完没有立刻跑，在门垫上坐着理了会儿毛。' };
  return { bubble: null, toast: '轻轻蹭了一下门口小篮子，好像记住你家的味道了。' };
}

/** 入住纪念卡 */
export const ADOPTION_CARD = {
  title: '家里多了一位新成员 · 雪球',
  text: '门口的小白猫今天没有走，自己钻进客厅找了个最暖和的角落躺下了。',
  keep: '欢迎回家',
} as const;

/** 住进来以后点雪球冒的话：平时 10 句、睡着 4 句、饿了 3 句（不加数值，只显性格） */
export const XUEQIU_BUBBLES = {
  normal: [
    '优雅地抬了抬下巴', '尾巴尖轻轻画了个圈', '瞥了你一眼，假装高冷', '悄悄往你这边挪了两厘米', '把前爪整齐并拢',
    '仔细舔干净白手套', '鼻子轻轻抽动了一下', '哼，看在鱼干的份上', '耳朵转过来听你说话', '眨了一下慢悠悠的蓝眼睛',
  ],
  sleep: ['团成一团白棉花糖', '轻轻呼噜着……', '把脸埋进了大尾巴里', '睡梦里胡子翘了翘'],
  hungry: ['端坐在空碗前默默施压', '清脆地短喵了一声', '用蓝眼睛直勾勾盯着你'],
} as const;
