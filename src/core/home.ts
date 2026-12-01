import { balance } from './config';
import { dayKeyOf } from './day';
import {
  catPhotos,
  DUO_PHOTOS,
  OFFLINE_NOTE_DEFS,
  PHOTOS,
  PRIMARY_CAT,
  SECOND_CAT,
  photoCat,
  type CatId,
  type RoomId,
  type DailyCondition,
  type DuoCondition,
  type FurnitureId,
  type PhotoDef,
} from './content';
import { parseItem, type ItemId } from './items';
import { currentFestival, festivalNotesFor } from './festival';
import { placementOf } from './layout';
import { isCatOut, settleAway, type OutingHooks, type OutingSettle, type OutingState } from './outing';
import { addXp } from './progression';
import { pick, seededRng, type Rng } from './rng';
import { addPhoto, catOf, residentCats, type CatState, type GameState, type WishGoal } from './state';
import { completeWish, ensureDailyWish } from './wish';

/* ---------- 状态随时间变化 ---------- */

export function settleCat(cat: CatState, now: number): void {
  const C = balance().cat;
  const dt = Math.max(0, now - cat.updatedAt);
  cat.satiety = Math.max(0, cat.satiety - dt * C.satietyDecayPerMs);
  const drift = dt * C.moodDriftPerMs;
  if (cat.mood > C.moodBaseline) cat.mood = Math.max(C.moodBaseline, cat.mood - drift);
  else cat.mood = Math.min(C.moodBaseline, cat.mood + drift);
  cat.updatedAt = Math.max(cat.updatedAt, now);
}

/** 结算饱腹、心情、家具反应和照片的猫：住在家里的都算（小橘在前，雪球住进来以后在后） */
export function caredCats(state: GameState): CatState[] {
  return residentCats(state);
}

/** 结算所有猫；小橘出门在外（或回来了还没结算）时，在外面那段时间不算饿、心情不变 */
export function settleCats(state: GameState, now: number): void {
  const trip = state.home.outing;
  for (const cat of caredCats(state)) {
    if (trip && cat.id === PRIMARY_CAT) settleAroundTrip(cat, trip, now);
    else settleCat(cat, now);
  }
}

export function isHungry(cat: CatState): boolean {
  return cat.satiety < balance().cat.hungryBelow;
}

/* ---------- 日记 ---------- */

function triggerMet(cat: CatState, p: PhotoDef): boolean {
  const t = p.trigger;
  switch (t.kind) {
    case 'firstItem':
      return cat.itemsTried.includes(t.item);
    case 'firstFurniture':
      return cat.furnitureUsed.includes(t.furniture);
    case 'playCount':
      return cat.playCount >= t.count;
    case 'toyWornOut':
      return cat.flags.toyWornOut;
    case 'feedCount':
      return cat.feedCount >= t.count;
    case 'fullBelly':
      return cat.flags.fullBelly;
    case 'firstHungry':
      return cat.flags.hungry;
    case 'daily':
    case 'duo':
      return false; // 日常瞬间、双猫同框只在回家时随机出现
    case 'adopted':
      return true; // 住进来那一刻（只有雪球有这张）
    case 'petCount':
      return cat.petCount >= t.count;
    case 'anyFurniture':
      return t.furniture.some((f) => cat.furnitureUsed.includes(f));
  }
}

/** 解锁这只猫所有已满足条件的照片（日常瞬间除外），返回新解锁的编号 */
export function collectPhotos(state: GameState, cat: CatState, now: number): string[] {
  const fresh: string[] = [];
  for (const p of catPhotos(cat.id)) {
    if (photoCat(p) !== cat.id || state.diary.photos.includes(p.id)) continue;
    if (triggerMet(cat, p)) {
      addPhoto(state, p.id, now);
      fresh.push(p.id);
    }
  }
  return fresh;
}

export function photoProgress(state: GameState): { got: number; total: number } {
  const owned = new Set(state.diary.photos);
  return { got: PHOTOS.filter((p) => owned.has(p.id)).length, total: PHOTOS.length };
}

/* ---------- 互动 ---------- */

export interface Reaction {
  ok: true;
  cat: CatId;
  newPhotos: string[];
  xpGained: number;
  levelUps: number[];
  /** 这次互动顺便完成了今日心愿时额外加的亲密度，没完成为 0 */
  wishBonus: number;
}

export type InteractFail = { ok: false; reason: string };

/** 互动 +1 亲密度，每张新照片（首次反应）再 +5 */
function finish(state: GameState, cat: CatState, now: number): Reaction {
  const newPhotos = collectPhotos(state, cat, now);
  const C = balance().cat;
  const xp = C.xpPerInteraction + newPhotos.length * C.xpFirstReaction;
  return { ok: true, cat: cat.id, newPhotos, xpGained: xp, levelUps: addXp(cat, xp), wishBonus: 0 };
}

/** 互动结算完后看是不是今天的心愿：是的话再加心愿亲密度，升级一并算进去 */
function withWish<R extends Reaction>(state: GameState, cat: CatState, done: WishGoal, r: R): R {
  const w = completeWish(state, cat, done);
  if (!w) return r;
  return { ...r, xpGained: r.xpGained + w.bonusXp, levelUps: [...r.levelUps, ...w.levelUps], wishBonus: w.bonusXp };
}

function bumpMood(cat: CatState, amount: number) {
  cat.mood = Math.min(100, cat.mood + amount);
}

/** 在家互动后同步离家快照，避免刚喂完/摸完就强杀进程、没走 leaveHome 时仍留着旧饱腹或旧心情 */
function syncAwaySnapshot(state: GameState, cat: CatState): void {
  if (cat.id !== PRIMARY_CAT || state.home.lastVisitAt === null || state.home.outing) return;
  state.home.awaySatiety = cat.satiety;
  state.home.awayMood = cat.mood;
}

function markTried(cat: CatState, item: ItemId) {
  if (!cat.itemsTried.includes(item)) cat.itemsTried.push(item);
}

/** 把棋盘上三级及以上的物品带回家。玩具进玩具箱，食物进食物柜 */
export function bringHome(
  state: GameState,
  cellIndex: number,
): { ok: true; item: ItemId } | InteractFail {
  const item = state.board.cells[cellIndex];
  if (!item) return { ok: false, reason: 'empty' };
  const { chain, level } = parseItem(item);
  if (level < balance().cat.minUsableLevel) return { ok: false, reason: 'levelTooLow' };
  state.board.cells[cellIndex] = null;
  if (chain === 'food') state.home.food.push(item);
  else state.home.toys.push({ item, usesLeft: balance().cat.toyUses });
  return { ok: true, item };
}

/**
 * 用玩具逗猫。饿的时候不肯玩。玩到耐久用完后磨损消失。
 * 教程期间不看饥饿：厨房链还没开放，中途离开太久回来也不会卡住。
 */
export function playWithToy(
  state: GameState,
  toyIndex: number,
  now: number,
  catId?: CatId,
): (Reaction & { item: ItemId; wornOut: boolean }) | InteractFail {
  const cat = catOf(state, catId);
  if (cat.id === PRIMARY_CAT && isCatOut(state, now)) return { ok: false, reason: 'outing' };
  settleCat(cat, now);
  const toy = state.home.toys[toyIndex];
  if (!toy) return { ok: false, reason: 'noToy' };
  if (isHungry(cat) && !state.tutorialActive) return { ok: false, reason: 'hungry' };

  toy.usesLeft -= 1;
  const wornOut = toy.usesLeft <= 0;
  if (wornOut) {
    state.home.toys.splice(toyIndex, 1);
    cat.flags.toyWornOut = true;
  }
  markTried(cat, toy.item);
  cat.playCount += 1;
  bumpMood(cat, balance().cat.playMood);
  syncAwaySnapshot(state, cat);
  return withWish(state, cat, { kind: 'play', item: toy.item }, { ...finish(state, cat, now), item: toy.item, wornOut });
}

/** 喂食，食物用掉即消失 */
export function feed(
  state: GameState,
  foodIndex: number,
  now: number,
  catId?: CatId,
): (Reaction & { item: ItemId }) | InteractFail {
  const cat = catOf(state, catId);
  if (cat.id === PRIMARY_CAT && isCatOut(state, now)) return { ok: false, reason: 'outing' };
  settleCat(cat, now);
  const item = state.home.food[foodIndex];
  if (!item) return { ok: false, reason: 'noFood' };
  const { level } = parseItem(item);
  const C = balance().cat;

  state.home.food.splice(foodIndex, 1);
  cat.satiety = Math.min(100, cat.satiety + (C.feedSatiety[level] ?? 0));
  bumpMood(cat, C.feedMood[level] ?? 0);
  if (cat.satiety >= 100) cat.flags.fullBelly = true;
  markTried(cat, item);
  cat.feedCount += 1;
  syncAwaySnapshot(state, cat);
  return withWish(state, cat, { kind: 'feed', item }, { ...finish(state, cat, now), item });
}

/** 抚摸：免费，有冷却 */
export function pet(state: GameState, now: number, catId?: CatId): Reaction | InteractFail {
  const cat = catOf(state, catId);
  // 小橘自己溜出门了：等它回来（或摇零食袋叫它回来）
  if (cat.id === PRIMARY_CAT && isCatOut(state, now)) return { ok: false, reason: 'outing' };
  settleCat(cat, now);
  if (petCooldownLeft(cat, now) > 0) return { ok: false, reason: 'cooldown' };
  cat.lastPetAt = now;
  cat.petCount += 1;
  bumpMood(cat, balance().cat.petMood);
  syncAwaySnapshot(state, cat);
  return withWish(state, cat, { kind: 'pet' }, finish(state, cat, now));
}

export function petCooldownLeft(cat: CatState, now: number): number {
  const last = cat.lastPetAt;
  if (last === null || now < last) return 0;
  return Math.max(0, balance().cat.petCooldownMs - (now - last));
}

/* ---------- 回家 ---------- */

export function isRainyDay(dayKey: number): boolean {
  return seededRng(dayKey * 2654435761).next() < balance().home.rainyDayChance;
}

export function isNightHour(hour: number): boolean {
  return hour >= 22 || hour < 4;
}

/** dayKey：按哪一天判断下雨（默认今天；小橘自己回来时按它回来的那天） */
function dailyConditionMet(
  state: GameState,
  cat: CatState,
  cond: DailyCondition,
  now: number,
  dayKey?: number,
): boolean {
  const hour = new Date(now).getHours();
  switch (cond) {
    case 'any':
      return true;
    case 'morning':
      return hour >= 5 && hour < 9;
    case 'night':
      return isNightHour(hour);
    case 'rain':
      return isRainyDay(dayKey ?? state.dayKey);
    case 'happy':
      return cat.mood >= balance().cat.rareMomentMoodAbove;
    case 'toyCollector':
      return (
        PHOTOS.filter(
          (p) => p.category === 'toy' && photoCat(p) === cat.id && state.diary.photos.includes(p.id),
        ).length >= 5
      );
  }
}

export interface CatVisit {
  cat: CatId;
  /** 这只猫第一次用了哪些家具 */
  furnitureUsed: FurnitureId[];
  /** 遇到的日常瞬间照片编号 */
  dailyMoment: string | null;
  newPhotos: string[];
  xpGained: number;
  levelUps: number[];
  hungry: boolean;
}

export interface HomeVisit {
  /** 离开较久时的小纸条（小橘出门在外时没有，换成门边的纸条） */
  offlineNote: string | null;
  cats: CatVisit[];
  /** 这次回家拍到的双猫同框照片（亲密度 +5 记在雪球身上，见 CatVisit） */
  duoPhoto: string | null;
  /** 这次回家前它溜出了门（可能已经自己回来了）、刚好回来了、现在还在外面 */
  outing: OutingSettle & { out: boolean };
}

/** 新家具：猫会自己去用（收在仓库里的用不到，等摆出来再用）。返回这只猫第一次用的家具 */
function useNewFurniture(state: GameState, cat: CatState, room?: RoomId): FurnitureId[] {
  // 给了房间：只用这个房间里摆着的（猫碰得到的）；别的房间的等它到了再用
  const fresh = state.home.furnitureOwned.filter((f) => {
    const p = placementOf(state, f);
    return !cat.furnitureUsed.includes(f) && !!p && (!room || p.room === room);
  });
  for (const f of fresh) {
    cat.furnitureUsed.push(f);
    bumpMood(cat, balance().cat.furnitureMood);
  }
  return fresh;
}

export interface FurnitureReaction {
  cat: CatId;
  furnitureUsed: FurnitureId[];
  newPhotos: string[];
  xpGained: number;
  levelUps: number[];
}

/**
 * 在家里买下家具后马上调用：小橘当场去用新家具，拍到家具照片。
 * 只处理家具，不出日常瞬间、不留小纸条、不更新回家时间，不能用来刷随机照片。
 */
export function settleNewFurniture(state: GameState, now: number, rooms?: Partial<Record<CatId, RoomId>>): FurnitureReaction[] {
  const out: FurnitureReaction[] = [];
  for (const cat of caredCats(state)) {
    // 给了每只猫在哪个房间：不在任何房间的（出门、还没出现）这次不用；在的只用那个房间的家具（PR #65 审查）
    const room = rooms ? rooms[cat.id] : undefined;
    if (rooms && !room) continue;
    // 小橘出门在外：家具照样买下摆好，第一次用、拍照、亲密度等它回来再说
    if (cat.id === PRIMARY_CAT && isCatOut(state, now)) continue;
    const trip = cat.id === PRIMARY_CAT ? state.home.outing : null;
    if (trip) settleAroundTrip(cat, trip, now);
    else settleCat(cat, now);
    const furnitureUsed = useNewFurniture(state, cat, room);
    if (furnitureUsed.length === 0) continue;
    syncAwaySnapshot(state, cat);
    const newPhotos = collectPhotos(state, cat, now);
    const xp = newPhotos.length * balance().cat.xpFirstReaction;
    out.push({ cat: cat.id, furnitureUsed, newPhotos, xpGained: xp, levelUps: xp > 0 ? addXp(cat, xp) : [] });
  }
  return out;
}

/**
 * 回家的小纸条：雨天、深夜时 70% 从专属的纸条里抽，其余从平常的和「家里摆着的家具」的纸条里抽。
 * 只用一次随机数（和原来抽 6 条时一样），不打乱后面其他随机结果的顺序
 */
export function pickOfflineNote(state: GameState, now: number, rng: Rng): string {
  const when = isRainyDay(state.dayKey) ? 'rain' : isNightHour(new Date(now).getHours()) ? 'night' : null;
  const special = when ? OFFLINE_NOTE_DEFS.filter((n) => n.when === when) : [];
  const usual = OFFLINE_NOTE_DEFS.filter((n) => !n.when && (!n.furniture || !!placementOf(state, n.furniture)));
  let u = rng.next();
  // 节日期间（教程结束后）先有一半机会抽节日纸条；还是这一个随机数，换算回 0～1 再走原来的抽法
  const fest = state.tutorialActive ? null : currentFestival(state, now);
  const festNotes = fest ? festivalNotesFor(state, fest.def) : [];
  if (festNotes.length) {
    const F = balance().festival.noteChance;
    if (u < F) return festNotes[Math.floor((u / F) * festNotes.length)]!;
    u = (u - F) / (1 - F);
  }
  const SPECIAL = 0.7;
  if (special.length && u < SPECIAL) return special[Math.floor((u / SPECIAL) * special.length)]!.text;
  const v = special.length ? (u - SPECIAL) / (1 - SPECIAL) : u;
  return usual[Math.min(usual.length - 1, Math.floor(v * usual.length))]!.text;
}

/**
 * 玩家回到家时调用：结算状态、家具首次使用、小纸条和日常瞬间。
 * 教程期间不出现日常瞬间，也不记「饿着等你」：前三分钟只拍「抱住小布球」，不被随机照片打断。
 */
/** 小橘现在能拍到的、还没拍到的日常瞬间（自己溜回来时顺便拍一张用） */
export function dailyCandidates(state: GameState, at: number): string[] {
  const cat = state.cats[PRIMARY_CAT];
  return catPhotos(cat.id).filter((p) => p.trigger.kind === 'daily' && photoCat(p) === cat.id
    && !state.diary.photos.includes(p.id) && dailyConditionMet(state, cat, p.trigger.condition, at, dayKeyOf(at))).map((p) => p.id);
}

/**
 * where：每只猫在哪个房间（界面上记着的）。饿着的猫守在那个房间等饭，回家时只用那个房间里的新家具
 * （PR #65 复审：饿在客厅时回家、回前台，不会提前用掉卧室的新猫窝）；不饿的照旧用家里所有新家具（离家时它到处逛过）。
 * confined：界面上待着不动的猫（夜里睡在某个房间）：不饿也只用那个房间的新家具（夜里重开游戏不会用掉客厅的新纸箱）
 */
export function visitHome(
  state: GameState, now: number, rng: Rng, where?: Partial<Record<CatId, RoomId>>, confined: readonly CatId[] = [],
): HomeVisit {
  const H = balance().home;
  const C = balance().cat;
  const last = state.home.lastVisitAt;
  // 先看玩家不在家时小橘有没有自己出门、回来（用单独的随机数，不消耗 rng；Game 在指令开头已经结算过的，这里不会重复）
  const settled = settleAway(state, now, outingHooks(state));
  const out = isCatOut(state, now);
  // 小橘在外面时没有「它在家做了什么」的纸条（门边有它出门的纸条）；仍然抽一次随机数，后面的随机顺序不变
  const note = last !== null && now - last >= H.offlineNoteAfterMs ? pickOfflineNote(state, now, rng) : null;
  const offlineNote = out ? null : note;
  state.home.lastVisitAt = now;
  ensureDailyWish(state);

  const cats: CatVisit[] = [];
  for (const cat of caredCats(state)) {
    // 外出不会饿：出门那段时间的饱腹和心情不变
    const trip = cat.id === PRIMARY_CAT ? state.home.outing : null;
    if (trip) settleAroundTrip(cat, trip, now);
    else settleCat(cat, now);
    if (cat.id === PRIMARY_CAT && out) {
      // 在外面：不用新家具、不拍照、不记「饿着等你」、不抽日常瞬间
      cats.push({ cat: cat.id, furnitureUsed: [], dailyMoment: null, newPhotos: [], xpGained: 0, levelUps: [], hungry: false });
      continue;
    }
    cats.push(catPhotoPass(state, cat, now, rng, where?.[cat.id], confined.includes(cat.id)));
  }
  const duoPhoto = rollDuoPhoto(state, now, out, !!settled.arrived || !!state.home.pendingArrival);
  if (duoPhoto) {
    // 记在雪球这次回家的结算里：+5 亲密度，照片事件只发一次
    const xq = cats.find((c) => c.cat === SECOND_CAT)!;
    const levelUps = addXp(catOf(state, SECOND_CAT), C.xpFirstReaction);
    xq.newPhotos.push(duoPhoto);
    xq.xpGained += C.xpFirstReaction;
    xq.levelUps.push(...levelUps);
  }
  // 离家时刻先按这次回家算（Game.leaveHome 会在真正离开时再记一次）
  state.home.awaySatiety = state.cats[PRIMARY_CAT].satiety;
  state.home.awayMood = state.cats[PRIMARY_CAT].mood;
  return { offlineNote, cats, duoPhoto, outing: { ...settled, out } };
}

/** 双猫同框的条件对不对得上 */
function duoConditionMet(state: GameState, cond: DuoCondition, now: number, justBack: boolean): boolean {
  const xiaoju = state.cats[PRIMARY_CAT];
  const xueqiu = state.cats[SECOND_CAT]!;
  const hour = new Date(now).getHours();
  const daytime = hour >= 7 && hour < 18;
  switch (cond) {
    case 'box':
      return !!placementOf(state, 'cardboard_box');
    case 'bothLevel3':
      return xiaoju.level >= 3 && xueqiu.level >= 3;
    case 'daytime':
      return daytime;
    case 'sunnySpot':
      return daytime && !isRainyDay(state.dayKey) && (!!placementOf(state, 'window_cushion') || !!placementOf(state, 'rug'));
    case 'bothPlayed5':
      return xiaoju.playCount >= 5 && xueqiu.playCount >= 5;
    case 'afterOuting':
      return justBack;
  }
}

/**
 * 回家时抽双猫同框：雪球住进来了、小橘在家（「门口双人组」要它刚回来）、不在教程里，
 * 按概率抽一张条件对上、还没拍到的。用回家时刻单独推的随机数，不打乱原来回家抽签的顺序
 */
function rollDuoPhoto(state: GameState, now: number, out: boolean, justBack: boolean): string | null {
  if (!state.cats[SECOND_CAT] || out || state.tutorialActive) return null;
  const rng = seededRng(Math.floor(now / 1000) * 2654435761 + 17);
  if (rng.next() >= balance().adoption.duoPhotoChance) return null;
  const candidates = DUO_PHOTOS.filter((p) => p.trigger.kind === 'duo' && !state.diary.photos.includes(p.id)
    && duoConditionMet(state, p.trigger.condition, now, justBack));
  if (!candidates.length) return null;
  const id = pick(rng, candidates).id;
  addPhoto(state, id, now);
  return id;
}

/** 回家时这只猫：用新家具、记「饿着等你」、拍到满足条件的照片、抽日常瞬间、加亲密度 */
function catPhotoPass(state: GameState, cat: CatState, now: number, rng: Rng, room?: RoomId, confined = false): CatVisit {
  const C = balance().cat;
  const tutorial = state.tutorialActive;
  const hungry = isHungry(cat) && !tutorial;
  // 饿着守在一个房间、或者睡在一个房间（confined）：只用那个房间的新家具
  const furnitureUsed = useNewFurniture(state, cat, hungry || confined ? room : undefined);
  if (hungry) cat.flags.hungry = true;
  const newPhotos = collectPhotos(state, cat, now);
  // 日常瞬间：心情好时更容易出现
  const dailyMoment = tutorial ? null : dailyMomentDraw(state, cat, now, rng);
  if (dailyMoment) {
    addPhoto(state, dailyMoment, now);
    newPhotos.push(dailyMoment);
  }
  const xp = newPhotos.length * C.xpFirstReaction;
  const levelUps = xp > 0 ? addXp(cat, xp) : [];
  return { cat: cat.id, furnitureUsed, dailyMoment, newPhotos, xpGained: xp, levelUps, hungry };
}

/** 回家时抽日常瞬间：心情好时更容易出现。只抽不记（调用方决定记不记），随机数用法固定 */
function dailyMomentDraw(state: GameState, cat: CatState, now: number, rng: Rng): string | null {
  const H = balance().home;
  const chance = cat.mood >= balance().cat.rareMomentMoodAbove ? H.dailyMomentChanceHappy : H.dailyMomentChance;
  if (rng.next() >= chance) return null;
  const candidates = catPhotos(cat.id).filter((p) => p.trigger.kind === 'daily' && photoCat(p) === cat.id
    && !state.diary.photos.includes(p.id) && dailyConditionMet(state, cat, p.trigger.condition, now));
  return candidates.length > 0 ? pick(rng, candidates).id : null;
}

/**
 * 在玩家离家后、第一次结算猫之前补齐离家快照（兼容没走 leaveHome 的存档或测试状态）。
 * 有了这个快照，即使离家不到 90 分钟时在工作台结算过猫，后面真出门时也能从离家那刻精确重算饱腹和心情
 */
export function captureAwaySnapshot(state: GameState): void {
  const h = state.home;
  if (h.lastVisitAt === null || h.outing) return;
  const cat = state.cats[PRIMARY_CAT];
  if (cat.updatedAt > h.lastVisitAt) return;
  const dt = h.lastVisitAt - cat.updatedAt;
  const C = balance().cat;
  if (h.awaySatiety === null) {
    h.awaySatiety = Math.max(0, Math.min(100, cat.satiety - dt * C.satietyDecayPerMs));
  }
  if (h.awayMood === null) {
    const drift = dt * C.moodDriftPerMs;
    h.awayMood = cat.mood > C.moodBaseline
      ? Math.max(C.moodBaseline, cat.mood - drift)
      : Math.min(C.moodBaseline, cat.mood + drift);
  }
}

/**
 * 小橘在玩家离家后某个时刻的饱腹：从离家时记下的饱腹往后推（离家后没人喂它，只会往下掉）。
 * 没记下时按上次结算的饱腹推；已经掉到 0 时绝不往回推假饱腹
 */
export function satietyAt(state: GameState, cat: CatState, t: number): number {
  const decay = balance().cat.satietyDecayPerMs;
  const base = state.home.awaySatiety;
  const last = state.home.lastVisitAt;
  if (base !== null && last !== null) return Math.max(0, Math.min(100, base - Math.max(0, t - last) * decay));
  if (t < cat.updatedAt && cat.satiety <= 0) return 0;
  return Math.max(0, Math.min(100, cat.satiety - (t - cat.updatedAt) * decay));
}

/** 外出结算要用的猫状态（outing.ts 不直接依赖 home.ts） */
export function outingHooks(state: GameState): OutingHooks {
  const cat = state.cats[PRIMARY_CAT];
  return {
    isNight: isNightHour,
    satietyAt: (t) => satietyAt(state, cat, t),
    settleTrip: (trip, until, depart) => {
      // 刚决定出门、而玩家在离家不到 90 分钟时在工作台已经结算过猫：
      // 离家期间没人互动过，直接从离家快照按真实出门/回来时间重算，饱腹和心情都精确还原
      if (depart && cat.updatedAt > trip.departAt) {
        const h = state.home;
        if (h.lastVisitAt !== null && h.awaySatiety !== null && h.awayMood !== null) {
          cat.satiety = h.awaySatiety;
          cat.mood = h.awayMood;
          cat.updatedAt = h.lastVisitAt;
        } else {
          const C = balance().cat;
          const ms = Math.min(cat.updatedAt, trip.returnAt) - trip.departAt;
          cat.satiety = Math.min(100, cat.satiety + ms * C.satietyDecayPerMs);
          if (cat.mood !== C.moodBaseline) {
            const drift = ms * C.moodDriftPerMs;
            cat.mood = cat.mood > C.moodBaseline
              ? Math.min(100, cat.mood + drift)
              : Math.max(0, cat.mood - drift);
          }
        }
      }
      settleAroundTrip(cat, trip, until);
    },
    dailyCandidates: (at) => dailyCandidates(state, at),
  };
}

/** 出门这段时间不算饿、心情不变：先结算到出门，跳过在外面的时间（到回来或现在为止），再结算到现在 */
export function settleAroundTrip(cat: CatState, trip: OutingState, now: number): void {
  settleCat(cat, Math.min(now, Math.max(cat.updatedAt, trip.departAt)));
  cat.updatedAt = Math.max(cat.updatedAt, Math.min(now, trip.returnAt));
  settleCat(cat, now);
}
