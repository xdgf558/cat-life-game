import { balance } from './config';
import { CATS, CUSTOMERS, FURNITURE, photoDef, PRIMARY_CAT, SECOND_CAT, ROOM_SKINS, type CustomerId, type FurnitureId, type RoomSkinId } from './content';
import { defaultPlacement } from './layout';
import { albumPhoto } from './album';
import type { ItemId } from './items';
import { recoverPendingOnStartup } from './ledger';
import { FESTIVAL_IDS, festivalPhoto, isFestivalOrderId } from './festival';
import { emptyOutingSave, isTreasureId, NEIGHBOR_NOTES, type OutingArrival, type OutingSave, type OutingSpot } from './outing';
import { createCatState, createInitialState, rollDay, SAVE_VERSION, type CatState, type GameState } from './state';
import { storiesSeenFor, storyBackpayFor, weekKeyOf } from './stories';
import { dayKeyOf } from './day';
import { isRecord } from './util';

type Raw = Record<string, unknown>;

/**
 * 存档迁移：键是旧版本号，函数把这个版本的存档升级到下一版。
 * 改存档结构时：SAVE_VERSION 加一，在这里补一条迁移，并加上对应的测试。
 * 迁移只做结构变换；缺失的字段由读档时的默认值补齐。
 */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {
  /** v1 → v2：单只猫改为多只猫；首次反应、家具使用记录移到每只猫身上；增加 updatedAt */
  1: (raw) => {
    const cat = isRecord(raw.cat) ? raw.cat : {};
    const diary = isRecord(raw.diary) ? raw.diary : {};
    const home = isRecord(raw.home) ? raw.home : {};
    const { furnitureUsed, ...homeRest } = home;
    const { cat: _old, ...rest } = raw;
    return {
      ...rest,
      version: 2,
      updatedAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
      cats: {
        [PRIMARY_CAT]: {
          ...cat,
          id: PRIMARY_CAT,
          itemsTried: diary.itemsTried ?? [],
          furnitureUsed: furnitureUsed ?? [],
          flags: {
            toyWornOut: diary.toyWornOutSeen === true,
            hungry: diary.hungrySeen === true,
            fullBelly: diary.fullBellySeen === true,
          },
        },
      },
      home: homeRest,
      diary: { photos: Array.isArray(diary.photos) ? diary.photos : [] },
    };
  },
  /** v2 → v3：增加小橘今日心愿，老存档从没有心愿开始，第一次操作时生成 */
  2: (raw) => {
    const home = isRecord(raw.home) ? raw.home : {};
    return { ...raw, version: 3, home: { ...home, wish: null } };
  },
  /**
   * v3 → v4：家具可以自由摆放。老存档拥有的每件家具都按默认房间、默认位置摆好，
   * 老玩家更新后家里看起来和以前一模一样
   */
  3: (raw) => {
    const home = isRecord(raw.home) ? raw.home : {};
    const owned = (Array.isArray(home.furnitureOwned) ? home.furnitureOwned : [])
      .filter((id): id is FurnitureId => FURNITURE.some((f) => f.id === id));
    return { ...raw, version: 4, home: { ...home, layout: owned.map(defaultPlacement) } };
  },
  /** v4 → v5：记录照片第一次拍到的日期。老存档已经有的照片不补假日期（明信片上写「回忆里的某一天」） */
  4: (raw) => {
    const diary = isRecord(raw.diary) ? raw.diary : {};
    return { ...raw, version: 5, diary: { ...diary, photoDates: {} } };
  },
  /** v5 → v6：小橘自己溜出门、门口小篮子、藏宝盒。老存档从空篮子、在家、空藏宝盒开始，并补记离家时的饱腹和心情 */
  5: (raw) => {
    const home0 = isRecord(raw.home) ? raw.home : {};
    // 离家时刻：v5 只记了进家的时刻。取它和存档最后一次操作中较晚的那个——最后那次操作很可能就在家里
    // （喂猫、摸猫），不能把一直在家陪着的那段算成离家、凭空补出一趟出门；在工作台的话只是让它晚点出门
    const home = validTime(home0.lastVisitAt) && validTime(raw.updatedAt) && raw.updatedAt > home0.lastVisitAt
      ? { ...home0, lastVisitAt: raw.updatedAt }
      : home0;
    const cats = isRecord(raw.cats) ? raw.cats : {};
    const cat = isRecord(cats[PRIMARY_CAT]) ? cats[PRIMARY_CAT] : null;
    const base = emptyOutingSave();
    if (cat && validTime(home.lastVisitAt)) {
      const C = balance().cat;
      const dt = validTime(cat.updatedAt) ? home.lastVisitAt - cat.updatedAt : 0;
      if (typeof cat.satiety === 'number' && cat.satiety >= 0 && cat.satiety <= 100) {
        if (dt >= 0) base.awaySatiety = Math.max(0, Math.min(100, cat.satiety - dt * C.satietyDecayPerMs));
        // updatedAt 在 lastVisitAt 之后且已经掉到 0 时，不能往回推假饱腹
        else base.awaySatiety = cat.satiety <= 0 ? 0 : Math.min(100, cat.satiety - dt * C.satietyDecayPerMs);
      }
      if (typeof cat.mood === 'number' && cat.mood >= 0 && cat.mood <= 100) {
        if (dt >= 0) {
          const drift = dt * C.moodDriftPerMs;
          base.awayMood = cat.mood > C.moodBaseline
            ? Math.max(C.moodBaseline, cat.mood - drift)
            : Math.min(C.moodBaseline, cat.mood + drift);
        } else {
          const drift = -dt * C.moodDriftPerMs;
          base.awayMood = cat.mood === C.moodBaseline
            ? C.moodBaseline
            : cat.mood > C.moodBaseline
              ? Math.min(100, cat.mood + drift)
              : Math.max(0, cat.mood - drift);
        }
      }
    }
    return { ...raw, version: 6, home: { ...home, ...base } };
  },
  // v6 → v7：门口的流浪白猫雪球（《长线留存开发包》PR A）；猫只保留认识的、已经入住的
  6: (raw) => {
    const home = isRecord(raw.home) ? raw.home : {};
    return { ...raw, version: 7, home: { ...home, stray: null } };
  },
  // v7 → v8：墙地换色（《长线留存开发包》PR B）；原来的摆放、家具都不动
  7: (raw) => {
    const home = isRecord(raw.home) ? raw.home : {};
    return { ...raw, version: 8, home: { ...home, skinsOwned: ['skin_default'], activeSkin: 'skin_default' } };
  },
  // v8 → v9：第 4 条合成链「花草园艺」（PR C）。存档结构不变，升版本是为了让旧版本的游戏读到 garden_* 物品时
  // 提示「存档来自更新版本」，而不是读坏
  8: (raw) => ({ ...raw, version: 9 }),
  // v9 → v10：顾客连载小故事、周末邻里小委托（PR C2）。已经交满的节点算弹过：不连弹旧故事，
  // 在订单详情的「街坊小故事」里照样能看；已经交满 35 / 50 单的红包一次补发进金币，进游戏时提示一次
  9: (raw) => {
    const orders = isRecord(raw.orders) ? raw.orders : {};
    const progress = isRecord(orders.customerProgress) ? orders.customerProgress : {};
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    const p = { ajian: num(progress.ajian), grandma: num(progress.grandma), petshop: num(progress.petshop) };
    const backpay = storyBackpayFor(p);
    return {
      ...raw,
      version: 10,
      coins: num(raw.coins) + backpay,
      orders: {
        ...orders,
        storiesSeen: storiesSeenFor(p),
        storyBackpay: backpay,
        weekendOrder: null,
        weekendDoneWeek: null,
      },
    };
  },
  // v10 → v11：节日集章（圣诞节活动开发包）。老存档从没参加过开始
  10: (raw) => ({ ...raw, version: 11, festival: null, festivalCards: [] }),
};

const ITEM_RE = /^(cloth|wood|food|garden)_[1-5]$/;
const SPOTS: readonly OutingSpot[] = ['garden', 'alley', 'workshop_ajian', 'shop_grandma', 'petshop_window'];
const validTime = (t: unknown): t is number => typeof t === 'number' && t > 0 && !Number.isNaN(new Date(t).getTime());
const validItem = (x: unknown): x is ItemId => typeof x === 'string' && ITEM_RE.test(x);

/** 外出这块：坏掉的篮子、外出状态、待打开的礼物去掉；藏宝盒只留认识的、次数是正整数的 */
/**
 * 邻居口信：顾客名必须是文案表自己的键（'constructor' 之类原型上的名字不算），
 * 正文必须是字符串且是这位顾客的原句；其他一律去掉，读档不会因此出错
 */
function cleanNeighborNote(v: unknown): OutingArrival['neighborNote'] {
  if (!isRecord(v) || typeof v.customer !== 'string' || typeof v.text !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(NEIGHBOR_NOTES, v.customer)) return null;
  const customer = v.customer as CustomerId;
  return NEIGHBOR_NOTES[customer].includes(v.text) ? { customer, text: v.text } : null;
}

function cleanOuting(state: GameState): void {
  const h = state.home as unknown as Record<string, unknown>;
  const b = h.basket;
  state.home.basket = isRecord(b) && validItem(b.item) && Number(b.item.slice(-1)) >= 3
    ? { item: b.item, ...(typeof b.usesLeft === 'number' && b.usesLeft > 0 ? { usesLeft: Math.floor(b.usesLeft) } : {}) }
    : null;
  const o = h.outing;
  state.home.outing = isRecord(o) && validTime(o.departAt) && validTime(o.returnAt) && o.returnAt >= o.departAt
    && (o.packedItem === null || validItem(o.packedItem)) && SPOTS.includes(o.spot as OutingSpot)
    ? { departAt: o.departAt, returnAt: o.returnAt, packedItem: o.packedItem as ItemId | null, spot: o.spot as OutingSpot }
    : null;
  // 待打开的礼物：藏品、时间、地点认识才保留；其余字段逐个检查，坏的去掉或回到默认（藏品早已记进藏宝盒）
  const a = h.pendingArrival;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
  state.home.pendingArrival = isRecord(a) && isTreasureId(a.treasure) && validTime(a.returnedAt) && SPOTS.includes(a.spot as OutingSpot)
    ? {
      returnedAt: a.returnedAt,
      spot: a.spot as OutingSpot,
      treasure: a.treasure,
      packedItem: validItem(a.packedItem) ? a.packedItem : null,
      isNewTreasure: a.isNewTreasure === true,
      count: Math.max(1, num(a.count)),
      bonusCoins: num(a.bonusCoins),
      bonusMood: num(a.bonusMood),
      bonusPhoto: typeof a.bonusPhoto === 'string' && state.diary.photos.includes(a.bonusPhoto) ? a.bonusPhoto : null,
      neighborNote: cleanNeighborNote(a.neighborNote),
    } satisfies OutingArrival
    : null;
  const sat = h.awaySatiety;
  state.home.awaySatiety = typeof sat === 'number' && sat >= 0 && sat <= 100 ? sat : null;
  const mood = h.awayMood;
  state.home.awayMood = typeof mood === 'number' && mood >= 0 && mood <= 100 ? mood : null;
  const day = Number(h.outingsDay);
  state.home.outingsDay = Number.isInteger(day) && day > 0 ? day : 0;
  const t = isRecord(h.treasures) ? h.treasures : {};
  const treasures: OutingSave['treasures'] = {};
  for (const [id, rec] of Object.entries(t)) {
    if (!isTreasureId(id) || !isRecord(rec)) continue;
    // 有这条记录就是叼回过：次数缺失、NaN、0、负数都补成 1（NaN 原样存下去会变成 null，下次读档就丢了这件）
    const n = Math.floor(Number(rec.count));
    const count = Number.isFinite(n) && n >= 1 ? n : 1;
    const firstAt = validTime(rec.firstAt) ? rec.firstAt : 0;
    // 最近一次叼回：没有（之前的存档）或早于第一次时，按第一次算
    treasures[id] = { count, firstAt, lastAt: validTime(rec.lastAt) && rec.lastAt >= firstAt ? rec.lastAt : firstAt };
  }
  state.home.treasures = treasures;
  const n = Number(h.outingsToday);
  state.home.outingsToday = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  state.home.recallUsedToday = h.recallUsedToday === true;
}

/** 拍摄日期只留有效的时间戳；不在照片列表里的去掉 */
/**
 * 照片列表：列表里的照片只留字符串、去重，保持原顺序。
 * 列表完好时以列表为准（不在列表里的日期之后会被 cleanPhotoDates 去掉）；
 * 列表整个坏了（不是数组）或者其中有坏项（不是字符串）时，说明有照片可能丢在了坏项里，
 * 从原来的列表对象和拍摄日期里把认识、但不在列表里的照片找回来，按拍摄日期排在后面
 */
function cleanPhotos(state: GameState, rawPhotos: unknown, rawDates: unknown): void {
  const known = (id: unknown): id is string => typeof id === 'string' && !!(photoDef(id) || albumPhoto(id) || festivalPhoto(id));
  const dates = isRecord(rawDates) ? rawDates : {};
  const time = (id: string) => (typeof dates[id] === 'number' ? (dates[id] as number) : 0);
  const listed = Array.isArray(rawPhotos) ? rawPhotos.filter((p): p is string => typeof p === 'string') : [];
  const kept = new Set(listed);
  const damaged = !Array.isArray(rawPhotos) || listed.length !== rawPhotos.length;
  if (!damaged) {
    state.diary.photos = [...kept];
    return;
  }
  const extra = [...(isRecord(rawPhotos) ? Object.values(rawPhotos) : []), ...Object.keys(dates)].filter((id): id is string => known(id) && !kept.has(id));
  state.diary.photos = [...kept, ...[...new Set(extra)].sort((a, b) => time(a) - time(b))];
}

/** 默认是 null 的单个字段：类型不对就恢复成 null（制作目标、家具心愿单、上次摸猫和上次弹广告的时间） */
function cleanNullables(state: GameState): void {
  const t = state.target as unknown;
  const okTarget = isRecord(t) && typeof t.id === 'number' && Number.isInteger(t.id) && validItem(t.item)
    && (t.orderId === null || typeof t.orderId === 'string');
  state.target = okTarget ? { id: t.id as number, item: t.item as ItemId, orderId: t.orderId as string | null } : null;
  const wl = state.home.wishlist as unknown;
  state.home.wishlist = FURNITURE.some((f) => f.id === wl) ? (wl as FurnitureId) : null;
  if (!validTime(state.ads.lastOfferAt)) state.ads.lastOfferAt = null;
  for (const cat of Object.values(state.cats)) if (cat && !validTime(cat.lastPetAt)) cat.lastPetAt = null;
}

function cleanPhotoDates(state: GameState): void {
  const raw: unknown = state.diary.photoDates;
  const owned = new Set(state.diary.photos);
  const dates: Record<string, number> = {};
  if (isRecord(raw)) {
    for (const [id, t] of Object.entries(raw)) {
      // 还要是能换成日期的时间（太大的数 new Date 会变成 Invalid Date，明信片上就成了 NaN）
      if (owned.has(id) && typeof t === 'number' && t > 0 && !Number.isNaN(new Date(t).getTime())) dates[id] = t;
    }
  }
  state.diary.photoDates = dates;
}

/**
 * 去掉这个版本不认识的家具（下架的、被改坏的存档）：拥有列表和摆放都去重、只留认识的；
 * 否则仓库、房间按编号查家具时会找不到
 */
/**
 * 猫：只留认识的编号；小橘一定有；入住了的其他猫（雪球）缺的字段按新猫补齐，乱写的整只去掉
 */
function cleanCats(state: GameState, now: number): void {
  const raw = state.cats as unknown as Record<string, unknown>;
  const cats: Record<string, CatState> = { xiaoju: state.cats.xiaoju };
  for (const c of CATS) {
    if (c.id === PRIMARY_CAT) continue;
    const v = raw[c.id];
    if (isRecord(v)) cats[c.id] = { ...mergeShape(createCatState(c.id, now), v), id: c.id };
  }
  for (const cat of Object.values(cats)) {
    cat.level = Math.max(1, Math.floor(cat.level));
    cat.xp = Math.max(0, cat.xp);
  }
  state.cats = cats as GameState['cats'];
}

/** 小故事记录只留认识的「顾客:节点」；周末委托字段不对就去掉（周末会按这周重新生成） */
function cleanStoriesAndWeekend(state: GameState): void {
  const o = state.orders as unknown as Record<string, unknown>;
  const known = new Set(storiesSeenFor({ ajian: Infinity, grandma: Infinity, petshop: Infinity }));
  o.storiesSeen = Array.isArray(o.storiesSeen) ? [...new Set(o.storiesSeen.filter((k): k is string => typeof k === 'string' && known.has(k)))] : [];
  const w = o.weekendOrder;
  const okOrder = isRecord(w) && typeof w.id === 'string' && /^w\d{8}$/.test(w.id) && validWeek(Number(w.id.slice(1)))
    && CUSTOMERS.some((c) => c.id === w.customer)
    && Array.isArray(w.items) && w.items.length > 0 && w.items.every(validItem)
    && typeof w.wage === 'number' && Number.isFinite(w.wage) && w.wage > 0;
  if (!okOrder) o.weekendOrder = null;
  const d = o.weekendDoneWeek;
  if (!validWeek(d)) o.weekendDoneWeek = null;
  // 补发提示只是一句话（金币早已到账）：不是正整数就不提示
  const b = o.storyBackpay;
  if (!(typeof b === 'number' && Number.isInteger(b) && b > 0 && b <= 1350)) o.storyBackpay = 0;
}

/**
 * 周编号必须是真实存在的某个周一的日编号（20261340 这种月份、日期越界的会被 Date 进位成别的日子，
 * 留着会让 week <= done 一直挡住之后的周末，PR #55 审查）
 */
function validWeek(d: unknown): d is number {
  return typeof d === 'number' && Number.isInteger(d) && d >= 19700101 && d <= 99991231 && weekKeyOf(d) === d && dayKeyOf(dayStart(d)) === d;
}

function dayStart(key: number): number {
  return new Date(Math.floor(key / 10000), (Math.floor(key / 100) % 100) - 1, key % 100).getTime();
}

/**
 * 工作台、订单、玩具、食物、今日心愿：逐个元素检查，不认识的物品和字段不对的记录去掉；
 * 棋盘格数不对时按当前尺寸补齐，多出来的物品放进待领取栏，不丢
 */
function cleanBoardAndHome(state: GameState): void {
  const { cols, rows } = balance().board;
  const size = cols * rows;
  const cells = state.board.cells.map((c) => (validItem(c) ? c : null));
  const pending = state.board.pending.filter(validItem);
  pending.push(...cells.slice(size).filter((c): c is ItemId => c !== null));
  state.board.cells = [...cells.slice(0, size), ...Array<ItemId | null>(Math.max(0, size - cells.length)).fill(null)];
  state.board.pending = pending;

  state.orders.active = state.orders.active.filter((o) => isRecord(o) && typeof o.id === 'string'
    && CUSTOMERS.some((c) => c.id === o.customer)
    && Array.isArray(o.items) && o.items.length > 0 && o.items.every(validItem)
    && typeof o.wage === 'number' && Number.isFinite(o.wage) && o.wage > 0);

  const home = state.home;
  home.food = home.food.filter(validItem);
  home.toys = home.toys.filter((t) => isRecord(t) && validItem(t.item) && typeof t.usesLeft === 'number' && Number.isFinite(t.usesLeft) && t.usesLeft > 0);
  const w = home.wish as unknown;
  const g = isRecord(w) ? w.goal : null;
  const okGoal = isRecord(g) && (g.kind === 'pet' || ((g.kind === 'play' || g.kind === 'feed') && validItem(g.item)));
  if (!(isRecord(w) && okGoal && typeof w.dayKey === 'number' && Number.isInteger(w.dayKey) && typeof w.completed === 'boolean')) home.wish = null;
}

/** 门口的雪球：入住了、没到 7 级前是 null；字段不对的去掉或改成合理值 */
function cleanStray(state: GameState): void {
  const s = (state.home as unknown as Record<string, unknown>).stray;
  if (!isRecord(s) || state.cats[SECOND_CAT]) {
    state.home.stray = null;
    return;
  }
  const trust = Math.floor(Number(s.trust));
  const ate = validItem(s.ate) && s.ate.startsWith('food_') ? s.ate : null;
  state.home.stray = {
    trust: Number.isFinite(trust) ? Math.max(0, Math.min(balance().adoption.trustToAdopt - 1, trust)) : 0,
    lastSeenAt: validTime(s.lastSeenAt) ? s.lastSeenAt : null,
    present: s.present === true,
    ate,
  };
}

function dropUnknownFurniture(state: GameState): void {
  const known = (id: unknown): id is FurnitureId => FURNITURE.some((f) => f.id === id);
  const home = state.home;
  home.furnitureOwned = [...new Set((Array.isArray(home.furnitureOwned) ? home.furnitureOwned : []).filter(known))];
  const seen = new Set<FurnitureId>();
  home.layout = (Array.isArray(home.layout) ? home.layout : []).filter((p) => {
    if (!isRecord(p) || !known(p.id) || !home.furnitureOwned.includes(p.id) || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
  for (const cat of Object.values(state.cats)) {
    if (Array.isArray(cat.furnitureUsed)) cat.furnitureUsed = cat.furnitureUsed.filter(known);
  }
}

/** 换色只留认识的，默认的一直有；用着的没买过（或不认识）就换回默认 */
function cleanSkins(state: GameState): void {
  const home = state.home;
  const known = (id: unknown): id is RoomSkinId => ROOM_SKINS.some((s) => s.id === id);
  home.skinsOwned = [...new Set(['skin_default' as const, ...(Array.isArray(home.skinsOwned) ? home.skinsOwned : []).filter(known)])];
  if (!known(home.activeSkin) || !home.skinsOwned.includes(home.activeSkin)) home.activeSkin = 'skin_default';
}

/**
 * 节日进度：字段不对的改成合理值；这一期的编号认不出来就整个去掉（下次活动期操作时重新开始）。
 * 已经领到的东西记在 home / diary 里，不受影响
 */
function cleanFestival(state: GameState): void {
  const raw = state as unknown as Record<string, unknown>;
  const cards = raw.festivalCards;
  state.festivalCards = Array.isArray(cards) ? [...new Set(cards.filter((c) => FESTIVAL_IDS.includes(c as never)))] as GameState['festivalCards'] : [];
  const f = raw.festival;
  const m = isRecord(f) && typeof f.cycleKey === 'string' ? /^([a-z_]+):(\d{4})$/.exec(f.cycleKey) : null;
  if (!isRecord(f) || !m || !FESTIVAL_IDS.includes(m[1] as never)) {
    state.festival = null;
    return;
  }
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const o = f.order;
  const okOrder = isRecord(o) && typeof o.id === 'string' && isFestivalOrderId(o.id)
    && CUSTOMERS.some((c) => c.id === o.customer)
    && Array.isArray(o.items) && o.items.length > 0 && o.items.every(validItem)
    && typeof o.wage === 'number' && Number.isFinite(o.wage) && o.wage > 0;
  const done = f.orderDoneDay;
  state.festival = {
    cycleKey: f.cycleKey as string,
    points: count(f.points),
    orders: count(f.orders),
    pets: count(f.pets),
    feeds: count(f.feeds),
    interacts: count(f.interacts),
    claimed: Array.isArray(f.claimed) ? [...new Set(f.claimed.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 5))] : [],
    orderDoneDay: typeof done === 'number' && Number.isInteger(done) && done >= 19700101 && done <= 99991231 ? done : null,
    order: okOrder ? { id: o.id as string, customer: o.customer as CustomerId, items: [...(o.items as ItemId[])], wage: o.wage as number } : null,
    introShown: f.introShown === true,
  };
}

/**
 * 用默认值补齐存档，同时按默认值的类型过滤：存档里类型不对的字段（该是对象却是数字、
 * 该是数组却是字符串、该是数字却是 null 或无穷大）丢掉，用默认值。
 * 默认值是 null 的字段（可选对象）不知道该是什么类型，原样保留，交给后面的 clean* 检查。
 */
function mergeShape<T>(base: T, over: unknown): T {
  if (over === undefined || base === null) return (over === undefined ? base : over) as T;
  if (Array.isArray(base)) return (Array.isArray(over) ? over : base) as T;
  if (isRecord(base)) {
    if (!isRecord(over)) return base;
    const out: Record<string, unknown> = { ...base };
    for (const [k, v] of Object.entries(over)) out[k] = k in base ? mergeShape(base[k], v) : v;
    return out as T;
  }
  if (typeof over !== typeof base) return base;
  if (typeof over === 'number' && !Number.isFinite(over)) return base;
  return over as T;
}

export type LoadResult =
  | { kind: 'ok'; state: GameState; migratedFrom: number | null }
  /** 没有存档，新玩家 */
  | { kind: 'empty' }
  /** 数据损坏，无法读取 */
  | { kind: 'corrupt' }
  /** 存档来自更新版本的游戏（比如换机后装了旧版本）。不能覆盖，应提示玩家更新 */
  | { kind: 'tooNew'; version: number };

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

/**
 * 读档：解析、按版本逐级迁移、用默认值补齐缺失字段，
 * 再把上次播放中被杀掉的广告记录改为 cancelled，并处理跨天。
 */
export function loadSave(raw: string | null | undefined, now: number): LoadResult {
  if (!raw) return { kind: 'empty' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { kind: 'corrupt' };
  }
  if (!isRecord(data) || typeof data.version !== 'number') return { kind: 'corrupt' };
  if (data.version > SAVE_VERSION) return { kind: 'tooNew', version: data.version };

  const from = data.version;
  // JSON 合法但结构不对（字段类型错了、被手动改过）时，迁移和清理可能抛异常。
  // 当作损坏处理：调用方会备份原始内容再开新档，不会卡在启动页
  try {
    let cur: Raw = data;
    while ((cur.version as number) < SAVE_VERSION) {
      const step = MIGRATIONS[cur.version as number];
      if (!step) return { kind: 'corrupt' };
      cur = step(cur);
    }

    const rawDiary = isRecord(cur.diary) ? cur.diary : {};
    const state = mergeShape(createInitialState(now), cur) as GameState;
    cleanCats(state, now);
    cleanPhotos(state, rawDiary.photos, rawDiary.photoDates);
    cleanNullables(state);
    cleanBoardAndHome(state);
    dropUnknownFurniture(state);
    cleanSkins(state);
    cleanPhotoDates(state);
    cleanOuting(state);
    cleanStray(state);
    cleanStoriesAndWeekend(state);
    cleanFestival(state);
    recoverPendingOnStartup(state);
    rollDay(state, now);
    return { kind: 'ok', state, migratedFrom: from === SAVE_VERSION ? null : from };
  } catch {
    return { kind: 'corrupt' };
  }
}

/**
 * 本地存档和云端存档二选一：以最后修改时间较新的为准（设计文档风险表第 6 条）。
 * 任一方为空时返回另一方。
 */
export function pickNewerSave(a: GameState | null, b: GameState | null): GameState | null {
  if (!a) return b;
  if (!b) return a;
  return b.updatedAt > a.updatedAt ? b : a;
}
