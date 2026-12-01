import { balance } from './config';
import { PHOTOS, PRIMARY_CAT, type CustomerId, type FestivalId } from './content';
import { parseItem, type ItemId } from './items';
import { progressLevel } from './state';
import { unlockedCustomers } from './progression';
import { seededRng, pick, type Rng } from './rng';
import { dayKeyOf } from './day';
import { addPhoto, type GameState, type OwnedToy } from './state';
import { seasonOf, type Season } from './seasons';

/**
 * 小橘自己溜出门（《外出与明信片设计文档》PR B，亲密度 6 级「门口」开放后）：
 * - 玩家离开够久再回家时按条件和概率决定它有没有出过门；离开很久的直接按「已经自己回来了」结算，不让人扑空
 * - 回来必定叼回 1 件小物件（完全随机，篮子里放的东西只影响它偏爱去哪、更容易叼回哪类）
 * - 叼回的东西出发回来时就记进藏宝盒、发零花钱和心情，弹窗只是展示，杀进程也不会丢
 * - 门口小篮子：放 1 件 3～5 级食物或玩具，出门时揣走；没出门前可以原样取回（玩具保留剩余次数）
 * - 每天 1 次免费「摇摇零食袋」叫它回来（没有小礼物，揣走的东西不退）
 * 所有随机数都用按存档推出来的单独随机数，不消耗玩法的随机数，经济模拟的随机顺序不变。
 */

export type TreasureId =
  | 'tr_ginkgo' | 'tr_clover' | 'tr_daisy' | 'tr_pinecone' | 'tr_feather' | 'tr_pebble'
  | 'tr_button' | 'tr_marble' | 'tr_yarn' | 'tr_woodcurl' | 'tr_woodbell' | 'tr_cork'
  | 'tr_fishpaper' | 'tr_candywrap' | 'tr_coin' | 'tr_bellribbon' | 'tr_ticket' | 'tr_seashell'
  | SeasonTreasureId
  | FestivalTreasureId;

/** 节日限定藏品：只在节日集章里领到，外出不会叼回（圣诞节活动开发包） */
export type FestivalTreasureId = 'tr_xmas_mitten';

/** 四季拾遗（PR D）：每季 3 件，只在那个季节出门时可能叼回；错过了明年同季还能捡 */
export type SeasonTreasureId =
  | 'tr_sp_petal' | 'tr_sp_sprout' | 'tr_sp_kite'
  | 'tr_su_cicada' | 'tr_su_cap' | 'tr_su_shell'
  | 'tr_au_maple' | 'tr_au_acorn' | 'tr_au_chestnut'
  | 'tr_wi_bell' | 'tr_wi_wool' | 'tr_wi_citrus';

/** 去哪逛：巷口花坛、街巷屋檐、阿健木工坊、便利店奶奶门口、宠物店橱窗 */
export type OutingSpot = 'garden' | 'alley' | 'workshop_ajian' | 'shop_grandma' | 'petshop_window';

export type TreasureRarity = 'common' | 'rare' | 'legend';

export interface TreasureDef {
  id: TreasureId;
  name: string;
  rarity: TreasureRarity;
  /** 常在哪儿捡到；null 是传说级，只有篮子里放了 4～5 级东西时才可能 */
  spot: OutingSpot | null;
  first: string;
  repeat: string;
  /** 四季拾遗：只在这个季节出门时可能叼回 */
  season?: Season;
  /** 节日限定：外出不会叼回，只由这个节日的集章发 */
  festival?: FestivalId;
}

export const TREASURES: readonly TreasureDef[] = [
  { id: 'tr_ginkgo', name: '银杏叶', rarity: 'common', spot: 'garden', first: '一片完整的金黄小扇子，叶柄上还留着小牙印。', repeat: '它又叼了一片回来，认真摆在了上一片旁边。' },
  { id: 'tr_clover', name: '四叶草', rarity: 'rare', spot: 'garden', first: '据说很难找的幸运草，它顺爪就拍回来了。', repeat: '好像知道你喜欢，又在草丛里翻出一片。' },
  { id: 'tr_daisy', name: '小雏菊', rarity: 'common', spot: 'garden', first: '花瓣沾了点晨露，被它一路护着没压扁。', repeat: '轻轻放在你鞋边，歪着头看你。' },
  { id: 'tr_pinecone', name: '小松果', rarity: 'common', spot: 'garden', first: '滚来滚去能玩半天，被它当成天然逗猫球。', repeat: '一路用爪子拍回来的，滚到了沙发脚下。' },
  { id: 'tr_feather', name: '麻雀羽毛', rarity: 'common', spot: 'alley', first: '灰扑扑的一小根，它盯着它咔咔叫了一路。', repeat: '尾巴得意地翘着，假装自己抓到过鸟。' },
  { id: 'tr_pebble', name: '亮晶晶鹅卵石', rarity: 'common', spot: 'alley', first: '被雨水冲得圆滑透亮，摸起来凉丝丝的。', repeat: '它觉得好看的石头，全都要运回家。' },
  { id: 'tr_button', name: '橘色旧纽扣', rarity: 'common', spot: 'alley', first: '和它毛色很像的一颗纽扣，不知从哪件外套掉的。', repeat: '放在地板上拨了两下，又推到你脚边。' },
  { id: 'tr_marble', name: '玻璃弹珠', rarity: 'rare', spot: 'alley', first: '里面裹着一缕蓝色花纹，在阳光下会发光。', repeat: '咕噜噜滚过客厅，它顺势追着跑了两圈。' },
  { id: 'tr_yarn', name: '半截红毛线', rarity: 'common', spot: 'alley', first: '绕在爪子上带回来的，一路上大概踩了三次。', repeat: '这次缠得更长了，差点把自己绊倒。' },
  { id: 'tr_woodcurl', name: '阿健的刨木花', rarity: 'common', spot: 'workshop_ajian', first: '卷成螺旋状的松木屑，带着淡淡木头香。', repeat: '身上也沾了一片木屑，一看又去阿健那儿监工了。' },
  { id: 'tr_woodbell', name: '小木铃铛', rarity: 'rare', spot: 'workshop_ajian', first: '阿健随手削的小木坠，晃起来声音闷闷的。', repeat: '用鼻子拱了拱木铃，听见响声满意地眯起眼。' },
  { id: 'tr_cork', name: '软木瓶塞', rarity: 'common', spot: 'workshop_ajian', first: '咬起来弹弹的，上面已经多了两排小牙印。', repeat: '在手里滚得飞快，是它最顺嘴的磨牙小玩意。' },
  { id: 'tr_fishpaper', name: '奶奶的鱼干纸袋', rarity: 'common', spot: 'shop_grandma', first: '便利店包小鱼干的油纸，还留着一点咸香。', repeat: '纸袋早就空了，但还是舍不得扔，一路叼了回来。' },
  { id: 'tr_candywrap', name: '玻璃糖纸', rarity: 'common', spot: 'shop_grandma', first: '举到灯下能透出暖橙色光晕的透明糖纸。', repeat: '揉起来沙沙响，它盯着声音发了会儿呆。' },
  { id: 'tr_coin', name: '亮闪闪硬币', rarity: 'rare', spot: 'shop_grandma', first: '巷口墙角捡到的一枚旧硬币，它觉得能换鱼干。', repeat: '又捡到一枚，啪嗒吐在你手心里。' },
  { id: 'tr_bellribbon', name: '宠物店小缎带', rarity: 'rare', spot: 'petshop_window', first: '店员给它系在脖子上的薄荷绿丝带，回家就自己挣脱了。', repeat: '这次换了个颜色回来，依然坚持不肯戴超过五分钟。' },
  { id: 'tr_ticket', name: '褪色公交票', rarity: 'rare', spot: 'alley', first: '飘在风里的旧车票，仿佛记录了一场没写目的地的小旅行。', repeat: '又捡到一张，大概打算下次坐车去更远的巷子。' },
  { id: 'tr_seashell', name: '迷你小白贝', rarity: 'legend', spot: null, first: '不知道从谁家花盆边捡来的小贝壳，凑近好像能听见风声。', repeat: '珍重地用前爪按在你手背边，尾巴尖轻轻摇晃。' },
];

/** 常驻 18 件（藏宝盒「X / 18」只算它们） */
export const TREASURE_IDS: readonly TreasureId[] = TREASURES.map((t) => t.id);

const season = (id: SeasonTreasureId, name: string, s: Season, first: string, repeat: string): TreasureDef =>
  ({ id, name, rarity: 'common', spot: null, season: s, first, repeat });

/** 四季拾遗 12 件（长线留存开发包 PR D），按春夏秋冬排 */
export const SEASON_TREASURES: readonly TreasureDef[] = [
  season('tr_sp_petal', '樱花书签瓣', 'spring', '完整得像标本的一片粉樱，夹进日记里刚刚好。', '又接住一朵，轻轻放在上一朵旁边。'),
  season('tr_sp_sprout', '蒲公英绒球', 'spring', '轻轻吹一口气就会飞散的小白绒球，它一路屏息叼回来。', '这次到家时绒毛少了几根，鼻子上倒沾了不少。'),
  season('tr_sp_kite', '迷你风筝尾', 'spring', '公园草坪上飘落的一段彩色小布条，尾巴摇起来可带劲了。', '又追着风叼回一段，蝴蝶结还是三个颜色。'),
  season('tr_su_cicada', '透明蝉蜕', 'summer', '挂在树干上的小盔甲，它研究了一下午决定带给你看。', '又从树上请回来一只小盔甲，摆得整整齐齐。'),
  season('tr_su_cap', '橘子汽水盖', 'summer', '锯齿边亮晶晶的复古汽水盖，带着夏天的清甜味。', '叮的一声吐在地板上，又是一枚橘子汽水盖。'),
  season('tr_su_shell', '蓝玻璃海石', 'summer', '被磨得圆滚滚的淡蓝色玻璃片，像封住了一小块夏夜。', '又找到一片，对着光看了好久才肯放下。'),
  season('tr_au_maple', '小红枫叶', 'autumn', '红得发亮的五角小枫叶，刚好和橘毛配成一对。', '又叼回一片红叶，挑的还是最红的那片。'),
  season('tr_au_acorn', '戴帽小橡果', 'autumn', '圆滚滚戴着小草帽的橡果，拨一下能滚遍整个客厅。', '这颗的小帽子歪了一点，它觉得更好看。'),
  season('tr_au_chestnut', '油亮小板栗', 'autumn', '树下捡回来的棕色小栗子，泛着温暖的绸缎光泽。', '又捡回一颗，用爪子拨到了暖气片旁边。'),
  season('tr_wi_bell', '圣诞小金铃', 'winter', '不知从哪棵小树上掉下的铃铛，晃起来叮当清脆。', '一路叮叮当当地回来，全楼都知道它到家了。'),
  season('tr_wi_wool', '暖红毛绒球', 'winter', '围巾角掉下来的一颗软乎乎绒球，暖得像一小团火。', '又一颗绒球，它枕着睡了一会儿才交给你。'),
  season('tr_wi_citrus', '干橘片挂坠', 'winter', '烘焙店门口捡来的风干橙片，透着冬日阳光的柑橘香。', '又是一片干橘片，屋里的柑橘香更浓了。'),
];

export const SEASON_TREASURE_IDS: readonly TreasureId[] = SEASON_TREASURES.map((t) => t.id);

/** 节日限定藏品（藏宝盒「节日」小分区），不算进常驻的「X / 18」和四季拾遗的「X / 12」 */
export const FESTIVAL_TREASURES: readonly TreasureDef[] = [
  {
    id: 'tr_xmas_mitten', name: '奶奶织的小手套', rarity: 'rare', spot: null, festival: 'christmas',
    first: '奶奶用织围巾剩下的红毛线钩的，只有拇指大，挂在钥匙上刚好。',
    repeat: '奶奶又钩了一只，这下凑成一对了。',
  },
];

export const FESTIVAL_TREASURE_IDS: readonly TreasureId[] = FESTIVAL_TREASURES.map((t) => t.id);

/** 常驻 + 四季拾遗 + 节日限定，查名字、校验存档用 */
export const ALL_TREASURES: readonly TreasureDef[] = [...TREASURES, ...SEASON_TREASURES, ...FESTIVAL_TREASURES];
const ALL_TREASURE_IDS: readonly TreasureId[] = ALL_TREASURES.map((t) => t.id);

export function treasureDef(id: TreasureId): TreasureDef {
  return ALL_TREASURES.find((t) => t.id === id)!;
}

export function isTreasureId(id: unknown): id is TreasureId {
  return typeof id === 'string' && ALL_TREASURE_IDS.includes(id as TreasureId);
}

/** 某个季节的 3 件 */
export function seasonTreasures(s: Season): TreasureDef[] {
  return SEASON_TREASURES.filter((t) => t.season === s);
}

/**
 * 这次回来会不会叼回当季的拾遗：用单独的随机数（不动原来抽藏品、拍照片的顺序），
 * 篮子里放了园艺物品（花草、香包、花束）时更容易；当季还没捡到的那几件更容易被叼回来
 */
export function pickSeasonTreasure(state: GameState, o: OutingState): TreasureId | null {
  const O = balance().outing;
  // 盐值 23：和抽常驻藏品（7）、邻居口信（11）各用各的随机数，三件事互不牵连（PR #58 审查）
  const rng = outingRng(state, SEASON_SALT + Math.floor(o.returnAt / 1000));
  const garden = !!o.packedItem && parseItem(o.packedItem).chain === 'garden';
  if (rng.next() >= (garden ? O.seasonChanceGarden : O.seasonChance)) return null;
  const pool = seasonTreasures(seasonOf(o.returnAt))
    .map((t) => ({ id: t.id, w: treasureTimes(state, t.id) > 0 ? 1 : O.seasonNewWeight }));
  const total = pool.reduce((a, t) => a + t.w, 0);
  let u = rng.next() * total;
  for (const t of pool) {
    u -= t.w;
    if (u < 0) return t.id;
  }
  return pool[pool.length - 1]!.id;
}

/** 四季拾遗随机数的盐值（常驻藏品 7、邻居口信 11） */
export const SEASON_SALT = 23;

/** 常驻 + 四季拾遗一共捡到了几件：晒藏宝盒的门槛、展板和分享标题都按它算（日记里两个分区各自的 18 / 12 不变） */
export function allTreasureCount(state: GameState): number {
  return CARRIED_TREASURES.filter((t) => treasureTimes(state, t.id) > 0).length;
}

/** 小橘自己叼回来的：常驻 + 四季拾遗（节日限定是街坊送的，不算进晒藏宝盒的件数） */
export const CARRIED_TREASURES: readonly TreasureDef[] = [...TREASURES, ...SEASON_TREASURES];

/** 四季拾遗捡到了几件（不算进常驻的「X / 18」） */
export function seasonTreasureCount(state: GameState, s?: Season): number {
  return SEASON_TREASURES.filter((t) => (!s || t.season === s) && treasureTimes(state, t.id) > 0).length;
}

/** 门口小篮子里的东西；玩具记着剩余次数，取回时原样退回，不会刷新次数 */
export interface BasketItem {
  item: ItemId;
  usesLeft?: number;
}

export interface OutingState {
  departAt: number;
  returnAt: number;
  /** 出发时从篮子里揣走的东西 */
  packedItem: ItemId | null;
  spot: OutingSpot;
}

/** 自己溜回来、等玩家打开的小礼物（永不过期）。东西在回来时已经记进藏宝盒 */
export interface OutingArrival {
  returnedAt: number;
  spot: OutingSpot;
  packedItem: ItemId | null;
  treasure: TreasureId;
  isNewTreasure: boolean;
  /** 第几次叼回这件（第一次是 1） */
  count: number;
  /** 捡到硬币的零花钱（只有硬币是 5，其余 0） */
  bonusCoins: number;
  /** 重复叼回时的心情加成（第一次是 0） */
  bonusMood: number;
  /** 顺便拍到的日常瞬间（可选） */
  bonusPhoto: string | null;
  /** 邻居捎来的口信（PR C 再做，现在总是 null） */
  neighborNote: { customer: CustomerId; text: string } | null;
}

export interface TreasureRecord {
  count: number;
  firstAt: number;
  /** 最近一次叼回（晒藏宝盒按它排「最近」）；之前的存档没有，按 firstAt 算 */
  lastAt?: number;
}

/** 外出这块存档（home 里），v6 起有 */
export interface OutingSave {
  basket: BasketItem | null;
  outing: OutingState | null;
  pendingArrival: OutingArrival | null;
  treasures: Partial<Record<TreasureId, TreasureRecord>>;
  /** outingsDay 那天出了几次门（按出门的实际日期算，不按玩家回来的日期） */
  outingsToday: number;
  outingsDay: number;
  recallUsedToday: boolean;
  /** 玩家离开家（lastVisitAt）那会儿小橘的饱腹和心情：推算它出门时饿不饿、补回提前结算过的外出期间状态用 */
  awaySatiety: number | null;
  awayMood: number | null;
}

export function emptyOutingSave(): OutingSave {
  return { basket: null, outing: null, pendingArrival: null, treasures: {}, outingsToday: 0, outingsDay: 0, recallUsedToday: false, awaySatiety: null, awayMood: null };
}

/** 外出功能开没开：教程结束、到了 6 级 */
export function outingUnlocked(state: GameState): boolean {
  return !state.tutorialActive && progressLevel(state) >= balance().outing.minLevel;
}

/** 小橘现在在不在外面。改小系统时间（now 在出发前）也算在外面，可以摇零食袋叫回 */
export function isCatOut(state: GameState, now: number): boolean {
  const o = state.home.outing;
  return !!o && now < o.returnAt;
}

/** 按存档推一个单独的随机数（只看上次回家时间和今天第几次），不消耗玩法的随机数 */
export function outingRng(state: GameState, salt: number): Rng {
  const last = state.home.lastVisitAt ?? 0;
  const seed = (Math.floor(last / 1000) ^ Math.imul(state.home.outingsToday + 1, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
  return seededRng(seed);
}

/** 篮子里的东西决定偏爱去哪：食物去奶奶门口 / 宠物店 / 巷口，布艺去花坛，木工去阿健那儿，园艺（香包、花束等）一定去花坛 */
export function spotFor(item: ItemId | null, rng: Rng): OutingSpot {
  if (!item) return pick(rng, ['garden', 'alley', 'workshop_ajian', 'shop_grandma', 'petshop_window'] as const);
  const { chain } = parseItem(item);
  if (chain === 'food') return pick(rng, ['shop_grandma', 'petshop_window', 'alley'] as const);
  if (chain === 'cloth') return pick(rng, ['garden', 'garden', 'alley'] as const);
  // 不消耗随机数：放园艺物品的篮子之后抽到的藏品顺序和原来一样
  if (chain === 'garden') return 'garden';
  return pick(rng, ['workshop_ajian', 'workshop_ajian', 'alley'] as const);
}

const RARITY_WEIGHT: Record<TreasureRarity, number> = { common: 6, rare: 2, legend: 1 };

/**
 * 叼回什么：完全随机，常见的多、稀有的少；去的地方常见的东西权重 ×3；
 * 传说级小白贝只有篮子里放了 4～5 级东西时才可能
 */
export function pickTreasure(spot: OutingSpot, packed: ItemId | null, rng: Rng): TreasureId {
  const high = !!packed && parseItem(packed).level >= 4;
  const pool = TREASURES.filter((t) => t.rarity !== 'legend' || high)
    .map((t) => ({ id: t.id, w: RARITY_WEIGHT[t.rarity] * (t.spot === spot ? 3 : 1) }));
  const total = pool.reduce((a, t) => a + t.w, 0);
  let u = rng.next() * total;
  for (const t of pool) {
    u -= t.w;
    if (u < 0) return t.id;
  }
  return pool[pool.length - 1]!.id;
}

/** 原来那本日记集齐了没有（集齐后不再顺便拍日常瞬间，交给珍藏相册） */
function diaryComplete(state: GameState): boolean {
  return PHOTOS.every((p) => state.diary.photos.includes(p.id));
}

/**
 * 回来：叼回的东西马上记进藏宝盒，发零花钱和心情，顺便可能拍到一张日常瞬间；
 * 生成待打开的礼物（pendingArrival），清掉外出状态
 */
export function arrive(
  state: GameState, o: OutingState, now: number,
  dailyCandidates: (at: number) => string[],
): OutingArrival {
  const O = balance().outing;
  const rng = outingRng(state, 7 + Math.floor(o.returnAt / 1000));
  // 先照旧抽常驻藏品（随机数顺序不变，后面拍照片、口信不受影响），当季拾遗另用一份随机数，抽中就换成它
  const regular = pickTreasure(o.spot, o.packedItem, rng);
  const treasure = pickSeasonTreasure(state, o) ?? regular;
  const rec = state.home.treasures[treasure];
  const isNew = !rec;
  const count = treasureTimes(state, treasure) + 1;
  state.home.treasures[treasure] = { count, firstAt: rec?.firstAt ?? o.returnAt, lastAt: o.returnAt };
  const bonusCoins = treasure === 'tr_coin' ? O.coinTreasureBonus : 0;
  state.coins += bonusCoins;
  const cat = state.cats[PRIMARY_CAT];
  const bonusMood = isNew ? 0 : O.repeatMoodBonus;
  cat.mood = Math.min(100, cat.mood + bonusMood);
  let bonusPhoto: string | null = null;
  const high = !!o.packedItem && parseItem(o.packedItem).level >= 4;
  if (!diaryComplete(state) && rng.next() < (high ? O.bonusPhotoChanceHigh : O.bonusPhotoChance)) {
    const list = dailyCandidates(o.returnAt);
    if (list.length) {
      bonusPhoto = pick(rng, list);
      addPhoto(state, bonusPhoto, o.returnAt);
    }
  }
  const arrival: OutingArrival = {
    returnedAt: o.returnAt, spot: o.spot, packedItem: o.packedItem, treasure, isNewTreasure: isNew, count,
    bonusCoins, bonusMood, bonusPhoto, neighborNote: pickNeighborNote(state, o),
  };
  state.home.outing = null;
  state.home.pendingArrival = arrival;
  void now;
  return arrival;
}

/** 邻居捎来的口信（《外出与明信片设计文档》3.1），只是文字，不发奖励 */
export const NEIGHBOR_NOTES: Readonly<Record<CustomerId, readonly string[]>> = {
  ajian: [
    '刚才小橘蹲在我木工坊门口看了半小时刨木花，顺手给它揉了揉下巴。——阿健',
    '你的橘猫今天来巡视工地了，验收完还睡了一觉才走。——阿健',
    '帮它从木屑堆里捡出了尾巴，毛上可能还有点松木香。——阿健',
  ],
  grandma: [
    '这小家伙又来门口晒太阳啦，乖得很，我给它留了半条小鱼干。——奶奶',
    '今天风有点大，小橘在店门口纸箱里躲了半小时才回家。——奶奶',
    '它对着店里的招财猫看了一会儿，最后还是觉得自己更神气。——奶奶',
  ],
  petshop: [
    '小橘隔着橱窗和店里的新逗猫棒对望了十分钟！——宠物店',
    '路过的时候给它顺了把毛，手感越来越圆润啦。——宠物店',
    '它把脑袋贴在玻璃上哈气，店里的猫全都围过来看它。——宠物店',
  ],
};

/** 去的地方对应的邻居：去了谁那儿，优先是谁捎来口信 */
const SPOT_NEIGHBOR: Partial<Record<OutingSpot, CustomerId>> = {
  workshop_ajian: 'ajian', shop_grandma: 'grandma', petshop_window: 'petshop',
};

/**
 * 回来时有 35% 附带一张邻居捎来的口信：只从已经认识的顾客里挑（宠物店店员 3 级才认识），
 * 去了哪位邻居那儿就优先是谁。用单独的一串外出随机数，不影响叼回什么、顺便拍照
 */
export function pickNeighborNote(state: GameState, o: OutingState): { customer: CustomerId; text: string } | null {
  const rng = outingRng(state, 11 + Math.floor(o.returnAt / 1000));
  if (rng.next() >= balance().outing.neighborNoteChance) return null;
  const known = unlockedCustomers(state);
  if (!known.length) return null;
  const preferred = SPOT_NEIGHBOR[o.spot];
  const customer = preferred && known.includes(preferred) ? preferred : pick(rng, known);
  return { customer, text: pick(rng, NEIGHBOR_NOTES[customer]) };
}

export interface OutingSettle {
  /** 这次结算时它出了门（可能已经回来了） */
  departed: OutingState | null;
  /** 这次结算时它刚好回来了 */
  arrived: OutingArrival | null;
}

/** 结算外出时要用到的、和猫状态有关的东西（由 home.ts 提供，避免循环引用） */
export interface OutingHooks {
  isNight(hour: number): boolean;
  /** 小橘在某个时刻的饱腹（按上次结算往前或往后推） */
  satietyAt(t: number): number;
  /** 出门那段时间不算饿，把小橘结算到 until：depart 表示刚决定出门（之前已经扣掉的那段要补回来） */
  settleTrip(trip: OutingState, until: number, depart: boolean): void;
  dailyCandidates(at: number): string[];
}

/**
 * 玩家不在家期间（在工作台、切到后台、关掉游戏）的外出结算，每条指令开头和回家时都调用；结果只由存档决定，调多少次都一样：
 * - 在外面、到了回来的时间：结算回来
 * - 在家、没有待打开的礼物：看玩家离开后它有没有出门。出门时刻 = 离开后不久；
 *   深夜、那天已经出满次数、出门那会儿饿着都不出门（都按出门的实际时间算）。离开很久的直接按已经回来结算
 */
export function settleAway(state: GameState, now: number, hooks: OutingHooks): OutingSettle {
  const O = balance().outing;
  const h = state.home;
  if (h.outing) {
    if (now < h.outing.returnAt) return { departed: null, arrived: null };
    const o = h.outing;
    // 先把小橘结算到它回来的那一刻：顺便拍照的条件（天气、心情）按回来时判断，什么时候结算结果都一样
    hooks.settleTrip(o, o.returnAt, false);
    return { departed: null, arrived: arrive(state, o, now, hooks.dailyCandidates) };
  }
  if (h.pendingArrival || !outingUnlocked(state)) return { departed: null, arrived: null };
  const last = h.lastVisitAt;
  if (last === null || now - last < O.minAwayMs) return { departed: null, arrived: null };
  // 玩家走后不久它就溜出去了：出不出门、几点出门只由存档决定（离家时刻 + 一段固定的随机延迟），
  // 什么时候结算（夜里点了一下工作台、还是第二天早上才回家）结果都一样
  const rng = outingRng(state, 1);
  const roll = rng.next();
  const departAt = last + O.minAwayMs * (0.3 + 0.7 * rng.next());
  if (hooks.isNight(new Date(departAt).getHours())) return { departed: null, arrived: null };
  const day = dayKeyOf(departAt);
  const count = h.outingsDay === day ? h.outingsToday : 0;
  if (count >= O.maxPerDay || hooks.satietyAt(departAt) < balance().cat.hungryBelow) return { departed: null, arrived: null };
  if (roll >= (h.basket ? O.basketChance : O.baseChance)) return { departed: null, arrived: null };
  const duration = O.minDurationMs + Math.floor(rng.next() * (O.maxDurationMs - O.minDurationMs + 1));
  const packedItem = h.basket?.item ?? null;
  h.basket = null;
  const o: OutingState = { departAt, returnAt: departAt + duration, packedItem, spot: spotFor(packedItem, rng) };
  h.outingsDay = day;
  h.outingsToday = count + 1;
  h.outing = o;
  hooks.settleTrip(o, Math.min(now, o.returnAt), true);
  // 离开很久：它早就自己回来了，正蹲在门边守着叼回来的东西
  if (now >= o.returnAt) return { departed: o, arrived: arrive(state, o, now, hooks.dailyCandidates) };
  return { departed: o, arrived: null };
}

/** 门口篮子能放的：3～5 级食物或玩具 */
export function basketCandidate(item: ItemId): boolean {
  return parseItem(item).level >= 3;
}

export type BasketFail = { ok: false; reason: 'locked' | 'notFound' | 'tooLow' | 'empty' };

/** 放一件进篮子；篮子里原来有东西就先原样退回 */
export function packBasket(state: GameState, source: 'food' | 'toy', index: number): { ok: true; item: ItemId } | BasketFail {
  if (!outingUnlocked(state)) return { ok: false, reason: 'locked' };
  const h = state.home;
  let picked: BasketItem;
  if (source === 'food') {
    const item = h.food[index];
    if (!item) return { ok: false, reason: 'notFound' };
    if (!basketCandidate(item)) return { ok: false, reason: 'tooLow' };
    h.food.splice(index, 1);
    picked = { item };
  } else {
    const toy = h.toys[index];
    if (!toy) return { ok: false, reason: 'notFound' };
    if (!basketCandidate(toy.item)) return { ok: false, reason: 'tooLow' };
    h.toys.splice(index, 1);
    picked = { item: toy.item, usesLeft: toy.usesLeft };
  }
  if (h.basket) returnToHome(state, h.basket);
  h.basket = picked;
  return { ok: true, item: picked.item };
}

function returnToHome(state: GameState, b: BasketItem): void {
  if (parseItem(b.item).chain === 'food') state.home.food.push(b.item);
  else {
    const toy: OwnedToy = { item: b.item, usesLeft: b.usesLeft ?? balance().cat.toyUses };
    state.home.toys.push(toy);
  }
}

/** 取回篮子里的东西（它还没揣走时）：食物回食物柜，玩具带着原来的剩余次数回玩具箱 */
export function unpackBasket(state: GameState): { ok: true; item: ItemId } | BasketFail {
  const b = state.home.basket;
  if (!b) return { ok: false, reason: 'empty' };
  returnToHome(state, b);
  state.home.basket = null;
  return { ok: true, item: b.item };
}

/** 摇摇零食袋：每天 1 次，把在外面的小橘叫回来；没有小礼物，揣走的东西不退 */
export function recallCat(state: GameState, now: number): { ok: true } | { ok: false; reason: 'notOut' | 'usedToday' } {
  if (!isCatOut(state, now)) return { ok: false, reason: 'notOut' };
  if (state.home.recallUsedToday) return { ok: false, reason: 'usedToday' };
  state.home.outing = null;
  state.home.recallUsedToday = true;
  return { ok: true };
}

/** 打开了「小橘自己溜回来了」：清掉待打开的礼物（东西早已记进藏宝盒） */
export function claimArrival(state: GameState): OutingArrival | null {
  const a = state.home.pendingArrival;
  state.home.pendingArrival = null;
  return a;
}

/** 某件藏品叼回过几次：没有记录是 0；有记录但次数坏了（不是正整数）按 1 次算 */
export function treasureTimes(state: GameState, id: TreasureId): number {
  const rec = state.home.treasures[id];
  if (!rec) return 0;
  const n = Math.floor(Number(rec.count));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export function treasureCount(state: GameState): number {
  return TREASURE_IDS.filter((id) => treasureTimes(state, id) > 0).length;
}
