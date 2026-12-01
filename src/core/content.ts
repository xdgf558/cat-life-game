import type { ItemId } from './items';

/* ---------- 家具 ---------- */

/** entrance：门口，6 级开放，小橘从这里自己溜出门；balcony：阳光阳台，8 级开放（《长线留存开发包》PR B） */
export type RoomId = 'livingroom' | 'bedroom' | 'entrance' | 'balcony';

/** 「暖冬茶室」「樱春阳台」两套主题家具，8 级开放 */
export type ThemeFurnitureId =
  | 'winter_kotatsu' | 'winter_heater' | 'winter_tea_tray' | 'winter_knit_bed'
  | 'winter_lamp' | 'winter_blanket_rack' | 'winter_fireplace_mat' | 'winter_fairy_lights'
  | 'spring_sakura_pot' | 'spring_rattan_chair' | 'spring_flower_rack' | 'spring_windchime'
  | 'spring_picnic_mat' | 'spring_tea_table' | 'spring_cloud_pillow' | 'spring_curtain';

/** 节日活动（core/festival.ts）。以后加春节、中秋就在这里加 */
export type FestivalId = 'christmas';

/** 节日限定家具：节日集章领到，不在家具店卖（圣诞节活动开发包） */
export type FestivalFurnitureId = 'xmas_stocking' | 'xmas_tree' | 'xmas_giftbed';

export type FurnitureId =
  | 'window_cushion' | 'cat_bed' | 'cardboard_box' | 'hammock'
  | 'tunnel' | 'food_bowl' | 'water_fountain' | 'wall_shelf'
  | 'rug' | 'plant' | 'bookshelf' | 'sofa_cover'
  | 'gift_ajian' | 'gift_grandma' | 'gift_petshop'
  | ThemeFurnitureId
  | FestivalFurnitureId;

/** basic：原来的日常家具和顾客赠送；winter / spring：8 级开放的主题家具 */
export type FurnitureTheme = 'basic' | 'winter' | 'spring';

export interface FurnitureDef {
  id: FurnitureId;
  name: string;
  room: RoomId;
  /** null 表示不在商店出售（顾客赠送） */
  price: number | null;
  /** 没写是 basic */
  theme?: Exclude<FurnitureTheme, 'basic'>;
  /** 还要雪球的亲密度到几级才能买（雪球住进来以前买不了） */
  xueqiuLevel?: number;
  /** 节日限定（price 为 null，只能在这个节日的集章里领到）；仓库里单独一类 */
  festival?: FestivalId;
}

/**
 * 价格按「第 1 天能买到窗边坐垫、首周买 6 至 8 件、其余留到第 2 周」设计。
 * 经济模拟（tests/economy.sim.test.ts）会检查这个节奏。
 */
export const FURNITURE: readonly FurnitureDef[] = [
  { id: 'window_cushion', name: '窗边坐垫', room: 'livingroom', price: 120 },
  { id: 'cardboard_box', name: '纸箱', room: 'livingroom', price: 150 },
  { id: 'plant', name: '猫草盆栽', room: 'livingroom', price: 180 },
  { id: 'tunnel', name: '猫隧道', room: 'livingroom', price: 200 },
  { id: 'sofa_cover', name: '沙发毯', room: 'livingroom', price: 220 },
  { id: 'food_bowl', name: '双碗餐台', room: 'livingroom', price: 250 },
  { id: 'cat_bed', name: '圆形猫窝', room: 'bedroom', price: 280 },
  { id: 'rug', name: '毛绒地毯', room: 'bedroom', price: 320 },
  { id: 'hammock', name: '窗台吊床', room: 'bedroom', price: 380 },
  { id: 'water_fountain', name: '饮水机', room: 'livingroom', price: 450 },
  { id: 'bookshelf', name: '矮书架', room: 'bedroom', price: 520 },
  { id: 'wall_shelf', name: '墙面跳台', room: 'livingroom', price: 600 },
  { id: 'gift_ajian', name: '阿健的手工猫屋', room: 'livingroom', price: null },
  { id: 'gift_grandma', name: '奶奶的竹编坐垫', room: 'livingroom', price: null },
  { id: 'gift_petshop', name: '弹簧逗猫柱', room: 'bedroom', price: null },
  // 主题家具（《长线留存开发包》PR B）：小橘 8 级开放，没有首次使用照片（原来那本日记还是 36 张）。
  // 每套有两件还要雪球的亲密度
  { id: 'winter_kotatsu', name: '暖桌被炉', room: 'livingroom', price: 780, theme: 'winter', xueqiuLevel: 5 },
  { id: 'winter_heater', name: '复古小暖炉', room: 'livingroom', price: 620, theme: 'winter' },
  { id: 'winter_tea_tray', name: '热茶点心盘', room: 'livingroom', price: 480, theme: 'winter' },
  { id: 'winter_knit_bed', name: '粗毛线猫窝', room: 'bedroom', price: 680, theme: 'winter', xueqiuLevel: 3 },
  { id: 'winter_lamp', name: '纸灯笼落地灯', room: 'bedroom', price: 560, theme: 'winter' },
  { id: 'winter_blanket_rack', name: '格纹毛毯架', room: 'bedroom', price: 520, theme: 'winter' },
  { id: 'winter_fireplace_mat', name: '羊毛圆地毯', room: 'livingroom', price: 660, theme: 'winter' },
  { id: 'winter_fairy_lights', name: '暖黄串灯', room: 'balcony', price: 900, theme: 'winter' },
  { id: 'spring_sakura_pot', name: '迷你樱花盆景', room: 'balcony', price: 820, theme: 'spring' },
  { id: 'spring_rattan_chair', name: '藤编小摇椅', room: 'balcony', price: 950, theme: 'spring', xueqiuLevel: 5 },
  { id: 'spring_flower_rack', name: '三层木花架', room: 'balcony', price: 680, theme: 'spring' },
  { id: 'spring_windchime', name: '樱花风铃', room: 'balcony', price: 460, theme: 'spring' },
  { id: 'spring_picnic_mat', name: '格子野餐垫', room: 'balcony', price: 540, theme: 'spring', xueqiuLevel: 3 },
  { id: 'spring_tea_table', name: '玻璃圆茶几', room: 'livingroom', price: 720, theme: 'spring' },
  { id: 'spring_cloud_pillow', name: '云朵抱枕堆', room: 'bedroom', price: 650, theme: 'spring' },
  { id: 'spring_curtain', name: '薄纱蕾丝帘', room: 'bedroom', price: 780, theme: 'spring' },
  // 圣诞节限定（圣诞节活动开发包）：集章第 1、3、5 站领到，没有首次使用照片
  { id: 'xmas_stocking', name: '毛线圣诞袜壁挂', room: 'livingroom', price: null, festival: 'christmas' },
  { id: 'xmas_tree', name: '木星星小圣诞树', room: 'livingroom', price: null, festival: 'christmas' },
  { id: 'xmas_giftbed', name: '礼物盒猫窝', room: 'bedroom', price: null, festival: 'christmas' },
];

export function furnitureTheme(id: FurnitureId): FurnitureTheme {
  return furnitureDef(id).theme ?? 'basic';
}

/* ---------- 墙地换色 ---------- */

export type RoomSkinId = 'skin_default' | 'skin_honey' | 'skin_mint' | 'skin_sakura';

export interface RoomSkinDef {
  id: RoomSkinId;
  name: string;
  /** 0 是默认的，不用买 */
  price: number;
}

/** 墙地换色：全部房间一起换，叠一层很淡的颜色，墙上多挂一件小装饰（界面层画，见 render/roomSkins.ts） */
export const ROOM_SKINS: readonly RoomSkinDef[] = [
  { id: 'skin_default', name: '原木奶油', price: 0 },
  { id: 'skin_honey', name: '蜂蜜暖茶', price: 800 },
  { id: 'skin_mint', name: '青柠薄荷', price: 800 },
  { id: 'skin_sakura', name: '樱粉晨光', price: 800 },
];

export function roomSkinDef(id: RoomSkinId): RoomSkinDef {
  const def = ROOM_SKINS.find((s) => s.id === id);
  if (!def) throw new Error(`unknown skin ${id}`);
  return def;
}

export function furnitureDef(id: FurnitureId): FurnitureDef {
  const def = FURNITURE.find((f) => f.id === id);
  if (!def) throw new Error(`unknown furniture ${id}`);
  return def;
}

/* ---------- 顾客 ---------- */

export type CustomerId = 'ajian' | 'grandma' | 'petshop';

/** 顾客在亲密度几级出现，见 config.ts 的解锁表 */
export interface CustomerDef {
  id: CustomerId;
  name: string;
  gift: FurnitureId;
}

export const CUSTOMERS: readonly CustomerDef[] = [
  { id: 'ajian', name: '阿健', gift: 'gift_ajian' },
  { id: 'grandma', name: '便利店奶奶', gift: 'gift_grandma' },
  { id: 'petshop', name: '宠物店店员', gift: 'gift_petshop' },
];

/* ---------- 猫 ---------- */

/**
 * 猫的编号。首版只有小橘；阶段 3 加第二只猫时在这里加一项，
 * 存档结构已经按「多只猫」设计，不需要再改存档。
 */
export type CatId = 'xiaoju' | 'xueqiu';

export interface CatDef {
  id: CatId;
  name: string;
}

export const CATS: readonly CatDef[] = [
  { id: 'xiaoju', name: '小橘' },
  // 第二只猫：7 级起在门口偶遇，喂熟后自己住进来（core/adoption.ts）。没入住前存档里没有它
  { id: 'xueqiu', name: '雪球' },
];

/** 第二只猫 */
export const SECOND_CAT = 'xueqiu' satisfies CatId;

/** 主猫：亲密度决定解锁进度 */
export const PRIMARY_CAT = 'xiaoju' satisfies CatId;

/* ---------- 日记照片（36 张） ---------- */

export type PhotoCategory = 'toy' | 'furniture' | 'food' | 'daily' | 'xueqiu' | 'duo';

export type DailyCondition =
  | 'any'
  | 'morning' // 5:00~9:00
  | 'night' // 22:00~4:00
  | 'rain'
  | 'happy' // 心情高于阈值
  | 'toyCollector'; // 已拍到至少 5 张玩具照片

export type PhotoTrigger =
  /** 第一次把某个物品给小橘（玩具逗玩或喂食） */
  | { kind: 'firstItem'; item: ItemId }
  /** 小橘第一次使用某件家具 */
  | { kind: 'firstFurniture'; furniture: FurnitureId }
  /** 累计逗玩次数 */
  | { kind: 'playCount'; count: number }
  /** 第一次把玩具玩坏 */
  | { kind: 'toyWornOut' }
  /** 累计喂食次数 */
  | { kind: 'feedCount'; count: number }
  /** 喂食后饱腹达到 100 */
  | { kind: 'fullBelly' }
  /** 回家时小橘第一次处于饥饿状态 */
  | { kind: 'firstHungry' }
  /** 日常瞬间，回家时按条件随机出现 */
  | { kind: 'daily'; condition: DailyCondition }
  /** 雪球住进来的那一刻 */
  | { kind: 'adopted' }
  /** 累计摸了几次 */
  | { kind: 'petCount'; count: number }
  /** 第一次用这几件家具里的任意一件 */
  | { kind: 'anyFurniture'; furniture: readonly FurnitureId[] }
  /** 两只猫同框：回家时按条件随机出现（不属于哪一只猫） */
  | { kind: 'duo'; condition: DuoCondition };

/** 双猫同框照片的条件（《长线留存开发包》UX 1.4） */
export type DuoCondition =
  | 'box' // 家里摆着纸箱
  | 'bothLevel3' // 两只猫亲密度都到 3 级
  | 'daytime' // 白天
  | 'sunnySpot' // 晴天白天，摆着窗边坐垫或毛绒地毯
  | 'bothPlayed5' // 两只猫都被逗玩过至少 5 次
  | 'afterOuting'; // 小橘刚出门回来

export interface PhotoDef {
  id: string;
  category: PhotoCategory;
  title: string;
  trigger: PhotoTrigger;
  /** 这张照片属于哪只猫，默认主猫。第二只猫有自己的一套照片 */
  cat?: CatId;
}

export function photoCat(p: PhotoDef): CatId {
  return p.cat ?? PRIMARY_CAT;
}

export function isRarePhoto(p: PhotoDef): boolean {
  return p.trigger.kind === 'daily' && p.trigger.condition !== 'any';
}

const toy = (id: string, title: string, trigger: PhotoTrigger): PhotoDef =>
  ({ id, category: 'toy', title, trigger });
const food = (id: string, title: string, trigger: PhotoTrigger): PhotoDef =>
  ({ id, category: 'food', title, trigger });
const daily = (id: string, title: string, condition: DailyCondition): PhotoDef =>
  ({ id, category: 'daily', title, trigger: { kind: 'daily', condition } });

/**
 * 原来那本日记的 36 张（只有小橘）。收集进度、珍藏相册的开放门槛只数这里，
 * 雪球和双猫同框的 18 张在 EXTRA_PHOTOS，单独一组「雪球与小橘」。
 */
export const PHOTOS: readonly PhotoDef[] = [
  toy('photo_toy_01', '抱住小布球', { kind: 'firstItem', item: 'cloth_3' }),
  toy('photo_toy_02', '飞扑逗猫棒', { kind: 'firstItem', item: 'cloth_4' }),
  toy('photo_toy_03', '埋进鱼抱枕', { kind: 'firstItem', item: 'cloth_5' }),
  toy('photo_toy_04', '推着小木板', { kind: 'firstItem', item: 'wood_3' }),
  toy('photo_toy_05', '专注磨爪', { kind: 'firstItem', item: 'wood_4' }),
  toy('photo_toy_06', '爬架之王', { kind: 'firstItem', item: 'wood_5' }),
  toy('photo_toy_07', '叼着战利品', { kind: 'playCount', count: 10 }),
  toy('photo_toy_08', '玩坏了？', { kind: 'toyWornOut' }),

  // 编号用家具名，调价格或顺序不会打乱照片编号
  ...FURNITURE.filter((f) => f.price !== null && !f.theme).map((f): PhotoDef => ({
    id: `photo_furn_${f.id}`,
    category: 'furniture',
    title: `第一次用${f.name}`,
    trigger: { kind: 'firstFurniture', furniture: f.id },
  })),

  food('photo_food_01', '鱼干拼盘', { kind: 'firstItem', item: 'food_3' }),
  food('photo_food_02', '热乎乎的猫饭', { kind: 'firstItem', item: 'food_4' }),
  food('photo_food_03', '生日快乐', { kind: 'firstItem', item: 'food_5' }),
  food('photo_food_04', '还要一碗', { kind: 'feedCount', count: 5 }),
  food('photo_food_05', '吃撑了', { kind: 'fullBelly' }),
  food('photo_food_06', '空碗守候', { kind: 'firstHungry' }),

  daily('photo_daily_01', '清晨伸懒腰', 'morning'),
  daily('photo_daily_02', '雨天看窗', 'rain'),
  daily('photo_daily_03', '深夜跑酷', 'night'),
  daily('photo_daily_04', '拖鞋失踪案', 'any'),
  daily('photo_daily_05', '纸箱里的耳朵', 'any'),
  daily('photo_daily_06', '对鸟咔咔', 'any'),
  daily('photo_daily_07', '光斑打滚', 'happy'),
  daily('photo_daily_08', '洗脸时间', 'any'),
  daily('photo_daily_09', '推笔下桌', 'any'),
  daily('photo_daily_10', '玩具大集合', 'toyCollector'),
];

const xq = (n: number, title: string, trigger: PhotoTrigger): PhotoDef =>
  ({ id: `photo_xq_${String(n).padStart(2, '0')}`, category: 'xueqiu', title, trigger, cat: 'xueqiu' });
const duo = (n: number, title: string, condition: DuoCondition): PhotoDef =>
  ({ id: `photo_duo_${String(n).padStart(2, '0')}`, category: 'duo', title, trigger: { kind: 'duo', condition } });

/** 雪球自己的 12 张（《长线留存开发包》UX 1.4） */
export const XUEQIU_PHOTOS: readonly PhotoDef[] = [
  xq(1, '第一次进门', { kind: 'adopted' }),
  xq(2, '端庄揣手', { kind: 'petCount', count: 3 }),
  xq(3, '优雅吃鱼干', { kind: 'firstItem', item: 'food_3' }),
  xq(4, '破功的猫饭', { kind: 'firstItem', item: 'food_4' }),
  xq(5, '奶油小蛋糕', { kind: 'firstItem', item: 'food_5' }),
  xq(6, '试探小布球', { kind: 'firstItem', item: 'cloth_3' }),
  xq(7, '空中芭蕾', { kind: 'firstItem', item: 'cloth_4' }),
  xq(8, '白云枕头', { kind: 'anyFurniture', furniture: ['cat_bed', 'window_cushion'] }),
  xq(9, '高处女王', { kind: 'anyFurniture', furniture: ['wall_shelf', 'bookshelf'] }),
  xq(10, '认真理毛', { kind: 'daily', condition: 'any' }),
  xq(11, '雨天窗影', { kind: 'daily', condition: 'rain' }),
  xq(12, '月下白猫', { kind: 'daily', condition: 'night' }),
];

/** 两只猫同框的 6 张 */
export const DUO_PHOTOS: readonly PhotoDef[] = [
  duo(1, '挤进一个纸箱', 'box'),
  duo(2, '互相舔毛', 'bothLevel3'),
  duo(3, '并排看窗外', 'daytime'),
  duo(4, '共享暖太阳', 'sunnySpot'),
  duo(5, '逗猫棒争夺战', 'bothPlayed5'),
  duo(6, '门口双人组', 'afterOuting'),
];

/** 「雪球与小橘」这一组 18 张：不算进原来那本日记的进度 */
export const EXTRA_PHOTOS: readonly PhotoDef[] = [...XUEQIU_PHOTOS, ...DUO_PHOTOS];

/** 按编号找照片（原来的 36 张和「雪球与小橘」18 张；珍藏相册在 album.ts） */
export function photoDef(id: string): PhotoDef | undefined {
  return PHOTOS.find((p) => p.id === id) ?? EXTRA_PHOTOS.find((p) => p.id === id);
}

/** 是不是「雪球与小橘」那 18 张 */
export function isExtraPhoto(id: string): boolean {
  return EXTRA_PHOTOS.some((p) => p.id === id);
}

/** 这只猫自己的照片（双猫同框的不算在哪一只身上） */
export function catPhotos(cat: CatId): readonly PhotoDef[] {
  return cat === PRIMARY_CAT ? PHOTOS : XUEQIU_PHOTOS.filter((p) => photoCat(p) === cat);
}

/** 离线时小橘留下的小纸条。分享标题会把「你」换成「我」，新增文案要避免「迷你」这类固定词。 */
/**
 * 回家的小纸条（30 条）：雨天、深夜各有专属；摆着某件家具时混入它的专属纸条（home.pickOfflineNote）
 */
export interface OfflineNoteDef {
  text: string;
  /** 只在雨天 / 深夜优先抽；不写就是平常 */
  when?: 'rain' | 'night';
  /** 家里摆着这件家具时才会抽到 */
  furniture?: FurnitureId;
}

export const OFFLINE_NOTE_DEFS: readonly OfflineNoteDef[] = [
  { text: '把你的拖鞋推到了沙发底下' },
  { text: '在窗台上看了一下午的鸟' },
  { text: '偷偷睡在了你的枕头上' },
  { text: '把一根毛线拖到了门口等你' },
  { text: '在纸箱里打了个盹' },
  { text: '对着冰箱叫了三声' },
  { text: '追着墙上的一小块反光跑了两圈' },
  { text: '把桌面上的橡皮擦拨进了地板缝' },
  { text: '在门口蹲了一会儿，听见脚步声才竖起耳朵' },
  { text: '自己跟自己玩了一局躲猫猫' },
  { text: '对着镜子里的橘猫对峙了十秒钟' },
  { text: '慢悠悠理完了全身的毛，顺便掉了一小撮在沙发上' },
  { text: '趴在玻璃边数了好久的雨点', when: 'rain' },
  { text: '听见窗外打雷，把尾巴严严实实裹在了身上', when: 'rain' },
  { text: '在屋檐滴水声里睡了个沉沉的回笼觉', when: 'rain' },
  { text: '对着窗外潮湿的空气嗅了半天，决定今天不出远门', when: 'rain' },
  { text: '找了家里最暖和的角落团成一团', when: 'rain' },
  { text: '隔着玻璃伸爪子拍了一道滑下来的水痕', when: 'rain' },
  { text: '趁天黑在客厅练习了一次无声短跑', when: 'night' },
  { text: '借着月光在床边巡逻了两圈', when: 'night' },
  { text: '把你踢掉的被角踩平了一小块', when: 'night' },
  { text: '半夜起来喝了口水，顺便检查了猫碗有没有自己变满', when: 'night' },
  { text: '在安静的夜里发出了很轻很轻的呼噜声', when: 'night' },
  { text: '窗外路灯亮着，它窝在光影边打了个哈欠', when: 'night' },
  { text: '趁你不注意，偷偷又啃了两口猫草', furniture: 'plant' },
  { text: '把窗边坐垫晒得热乎乎的，还留了个浅浅的猫坑', furniture: 'window_cushion' },
  { text: '从矮书架里挑了一本书当枕头', furniture: 'bookshelf' },
  { text: '蹲在饮水机前研究了半天水是怎么冒出来的', furniture: 'water_fountain' },
  { text: '在沙发毯上踩了五分钟奶，满意得眯起眼睛', furniture: 'sofa_cover' },
  { text: '钻进猫隧道里躲了半天，以为你找不到它', furniture: 'tunnel' },
];

/** 平常（不分天气、时段、家具）的纸条 */
export const OFFLINE_NOTES: readonly string[] = OFFLINE_NOTE_DEFS.filter((n) => !n.when && !n.furniture).map((n) => n.text);

export function noteShareTitle(note: string): string {
  return '我家小橘今天' + note.replace(/你/g, '我');
}

/* ---------- 抚摸冷却中的小反应 ---------- */

/** 冷却中点小橘时头顶冒的小气泡。只是反应，不加心情、亲密度，也不改冷却 */
export const CAT_BUBBLES_NORMAL: readonly string[] = [
  '喵？', '尾巴甩了甩', '假装没看见你', '打了个大哈欠', '歪着头看你',
  '蹭了蹭地板', '舔了舔爪子', '耳朵转了一下', '发出轻微呼噜声', '眨了眨慢眼睛',
];
export const CAT_BUBBLES_SLEEP: readonly string[] = [
  '呼噜……', '梦里蹬了下腿', '把尾巴裹紧了', '耳朵轻轻抖了一下',
];
export const CAT_BUBBLES_HUNGRY: readonly string[] = [
  '咕噜……饿了', '盯着猫碗看', '喵～想吃饭',
];

export type CatBubbleMood = 'normal' | 'sleep' | 'hungry';

const BUBBLE_POOLS: Record<CatBubbleMood, readonly string[]> = {
  normal: CAT_BUBBLES_NORMAL,
  sleep: CAT_BUBBLES_SLEEP,
  hungry: CAT_BUBBLES_HUNGRY,
};

/** 从对应的池子里随机抽一句，池子不止一句时不和上一句重复。random 返回 [0, 1) */
export function pickCatBubble(mood: CatBubbleMood, last: string | null, random: () => number): string {
  const pool = BUBBLE_POOLS[mood];
  const choices = pool.length > 1 ? pool.filter((s) => s !== last) : pool;
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))]!;
}
