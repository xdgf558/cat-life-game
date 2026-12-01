/**
 * 打包进游戏的图片清单。构建脚本（scripts/build.mjs）按这里把 art/raw/ 的原图
 * 缩小、压缩成 <分包目录>images/<key>.<format>；游戏运行时也按这里加载。
 *
 * 这个文件不能引用其他模块：构建脚本直接用 Node 运行它。
 *
 * 宽度按「在手机上显示的逻辑宽度 × 2」取。原图是水彩风格，2 倍图在 3 倍屏上也看不出模糊，
 * 内存和包体却只有 3 倍图的一半不到。
 */

/**
 * 图片分在这几个包里（音乐另有分包）：
 * - main：主包，启动和新手前三分钟要用的图。主包不能超过 4 MB
 * - content：卧室、家具、小橘的其他状态，以及工作台和两个房间的夜景、雨景
 * - growth：长大以后才用得到的图：小橘长大后的立绘（少年猫 4 级起、大橘 8 级起），
 *   以及 6 级开放的「门口」（背景、门口小篮子、18 件藏品）。新手用不到，3 级起才下载
 * - photos：日记照片（「抱住小布球」在主包，教程最后要用）
 * - second_cat：第二只猫雪球的立绘（7 级起在门口偶遇，小橘 6 级起才下载）
 * - themes：8 级开放的阳光阳台（背景和差分）、16 件主题家具、3 件换色挂饰、园艺链的生成器和 5 件物品（小橘 7 级起才下载）
 * - album：珍藏相册的 36 张照片（原来那本集齐后才用得到，最后下载）
 * 启动后先加载主包开始游戏，content、growth、photos、album 在后台依次下载。
 */
export type PackageName = 'main' | 'content' | 'growth' | 'photos' | 'second_cat' | 'themes' | 'album';

/** 每个包在小游戏工程里的目录。主包在根目录 */
export const PACKAGES: Record<PackageName, { root: string }> = {
  main: { root: '' },
  content: { root: 'content/' },
  growth: { root: 'growth/' },
  photos: { root: 'photos/' },
  second_cat: { root: 'second_cat/' },
  themes: { root: 'themes/' },
  album: { root: 'album/' },
};

/** 后台下载分包的顺序 */
export const SUBPACKAGE_ORDER: readonly Exclude<PackageName, 'main'>[] = ['content', 'growth', 'photos', 'second_cat', 'themes', 'album'];

/** 成长立绘：每个阶段和小奶猫一样的 8 个姿势，外加 4 帧走路 */
const CAT_POSES = ['idle', 'happy', 'hungry', 'sleep', 'pet', 'play', 'eat', 'walk', 'walk_1', 'walk_2', 'walk_3', 'walk_4'] as const;

export interface AssetSpec {
  key: string;
  /** 相对 art/raw/ 的原图路径 */
  src: string;
  /** 输出宽度（像素），高度按比例 */
  width: number;
  /** 背景和照片没有透明，用 jpg；其余保留透明用 png */
  format: 'png' | 'jpg';
  pkg: PackageName;
  /** 只在当前场景需要时解码，避免六张全屏背景都常驻内存 */
  onDemand?: true;
}

const bg = (key: string, pkg: PackageName): AssetSpec => ({ key, src: `backgrounds/${key}.png`, width: 750, format: 'jpg', pkg });
const BACKGROUNDS = ['bg_workshop', 'bg_home_livingroom', 'bg_home_bedroom', 'bg_home_entrance', 'bg_home_balcony'] as const;
export type BackgroundKey = (typeof BACKGROUNDS)[number];

/** 门口是 6 级才开放的场景，日景和差分都在 growth；阳台（8 级）都在 themes；其余场景的差分在 content */
export function backgroundPackage(base: BackgroundKey): PackageName {
  return base === 'bg_home_entrance' ? 'growth' : base === 'bg_home_balcony' ? 'themes' : 'content';
}

export function backgroundVariant(base: BackgroundKey, variant: 'night' | 'rain'): AssetSpec {
  return { ...bg(`${base}_${variant}`, backgroundPackage(base)), onDemand: true };
}

/** 小橘的藏宝盒 18 件（和 core/outing.ts 的 TREASURE_IDS 一致，tests/assets.test.ts 检查） */
export const TREASURE_IMAGE_IDS = [
  'tr_ginkgo', 'tr_clover', 'tr_daisy', 'tr_pinecone', 'tr_feather', 'tr_pebble',
  'tr_button', 'tr_marble', 'tr_yarn', 'tr_woodcurl', 'tr_woodbell', 'tr_cork',
  'tr_fishpaper', 'tr_candywrap', 'tr_coin', 'tr_bellribbon', 'tr_ticket', 'tr_seashell',
] as const;

/** 四季拾遗 12 件（和 core/outing.ts 的 SEASON_TREASURE_IDS 一致，tests/assets.test.ts 检查） */
export const SEASON_TREASURE_IMAGE_IDS = [
  'tr_sp_petal', 'tr_sp_sprout', 'tr_sp_kite', 'tr_su_cicada', 'tr_su_cap', 'tr_su_shell',
  'tr_au_maple', 'tr_au_acorn', 'tr_au_chestnut', 'tr_wi_bell', 'tr_wi_wool', 'tr_wi_citrus',
] as const;
const png = (folder: string, key: string, width: number, pkg: PackageName): AssetSpec => ({
  key,
  src: `${folder}/${key}.png`,
  width,
  format: 'png',
  pkg,
});
const photo = (key: string, pkg: PackageName = 'photos'): AssetSpec => ({
  key,
  src: `photos/${key}.png`,
  width: 640,
  format: 'jpg',
  pkg,
});
const items = (chain: string): AssetSpec[] =>
  [1, 2, 3, 4, 5].map((l) => png('items', `item_${chain}_${l}`, 160, 'main'));

/** 家具编号。这个文件不能引用其他模块，所以和 core/content.ts 各写一份，tests/assets.test.ts 检查两边一致 */
export const FURNITURE_IDS = [
  'window_cushion', 'cat_bed', 'cardboard_box', 'hammock', 'tunnel', 'food_bowl', 'water_fountain',
  'wall_shelf', 'rug', 'plant', 'bookshelf', 'sofa_cover', 'gift_ajian', 'gift_grandma', 'gift_petshop',
] as const;

/** 主题家具编号（8 级开放，在 themes 分包），和 core/content.ts 里带 theme 的家具一致（有测试） */
export const THEME_FURNITURE_IDS = [
  'winter_kotatsu', 'winter_heater', 'winter_tea_tray', 'winter_knit_bed',
  'winter_lamp', 'winter_blanket_rack', 'winter_fireplace_mat', 'winter_fairy_lights',
  'spring_sakura_pot', 'spring_rattan_chair', 'spring_flower_rack', 'spring_windchime',
  'spring_picnic_mat', 'spring_tea_table', 'spring_cloud_pillow', 'spring_curtain',
] as const;

/**
 * 节日限定（圣诞节活动开发包）：家具、藏品、入口图标在 content 分包（1 级也能参加），照片在 photos 分包。
 * 和 core 里带 festival 的家具、藏品、FESTIVAL_PHOTOS 一致（有测试）
 */
export const FESTIVAL_FURNITURE_IDS = ['xmas_stocking', 'xmas_tree', 'xmas_giftbed'] as const;
export const FESTIVAL_TREASURE_IMAGE_IDS = ['tr_xmas_mitten'] as const;
export const FESTIVAL_PHOTO_IDS = ['photo_xmas_01', 'photo_xmas_02'] as const;
export const FESTIVAL_ICONS = ['ui_event_christmas'] as const;

/** 墙地换色挂在墙上的小装饰（默认的没有） */
export const SKIN_DECO_IDS = ['honey', 'mint', 'sakura'] as const;

const nn = (n: number) => String(n).padStart(2, '0');

/** 36 张日记照片的编号，和 core/content.ts 的 PHOTOS 一致（有测试） */
export const PHOTO_IDS: readonly string[] = [
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `photo_toy_${nn(n)}`),
  ...FURNITURE_IDS.filter((id) => !id.startsWith('gift_')).map((id) => `photo_furn_${id}`),
  ...[1, 2, 3, 4, 5, 6].map((n) => `photo_food_${nn(n)}`),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `photo_daily_${nn(n)}`),
];

/** 珍藏相册 36 张照片的编号，和 core/album.ts 的 ALBUM 一致（有测试） */
export const ALBUM_PHOTO_IDS: readonly string[] = [
  ...Array.from({ length: 18 }, (_, i) => `photo_cozy_${nn(i + 1)}`),
  ...Array.from({ length: 12 }, (_, i) => `photo_season_${nn(i + 1)}`),
  ...Array.from({ length: 6 }, (_, i) => `photo_dream_${nn(i + 1)}`),
];

/** 「雪球与小橘」18 张照片的编号，和 core/content.ts 的 EXTRA_PHOTOS 一致（有测试） */
export const EXTRA_PHOTO_IDS: readonly string[] = [
  ...Array.from({ length: 12 }, (_, i) => `photo_xq_${nn(i + 1)}`),
  ...Array.from({ length: 6 }, (_, i) => `photo_duo_${nn(i + 1)}`),
];

/** 教程最后拍到的照片，必须在主包 */
const MAIN_PHOTO = 'photo_toy_01';

export const ASSETS: readonly AssetSpec[] = [
  // 主包：启动封面（背景 1080 宽 JPG、透明底标题），最先加载
  { key: 'cover_bg', src: 'ui/cover_bg.png', width: 1080, format: 'jpg', pkg: 'main' },
  png('ui', 'cover_title', 750, 'main'),
  // 主包：工作台、客厅、三个生成器、全部物品、顾客、新手要用的小橘和界面图标
  bg('bg_workshop', 'main'),
  bg('bg_home_livingroom', 'main'),
  png('generators', 'gen_toybox', 240, 'main'),
  png('generators', 'gen_foodbasket', 240, 'main'),
  png('generators', 'gen_toolbox', 240, 'main'),
  ...items('cloth'),
  ...items('food'),
  ...items('wood'),
  png('npc', 'npc_ajian', 128, 'main'),
  png('npc', 'npc_grandma', 128, 'main'),
  png('npc', 'npc_petshop', 128, 'main'),
  png('cat', 'cat_idle', 480, 'main'),
  png('cat', 'cat_play', 480, 'main'),
  png('cat', 'cat_happy', 480, 'main'),
  // 新手第一步就要摸小橘，抚摸的立绘放主包，不等分包下载
  png('cat', 'cat_pet', 480, 'main'),
  photo(MAIN_PHOTO, 'main'),
  png('ui', 'ui_coin', 96, 'main'),
  png('ui', 'ui_energy', 96, 'main'),
  png('ui', 'ui_heart', 96, 'main'),
  png('ui', 'ui_diary', 128, 'main'),
  png('ui', 'ui_home', 128, 'main'),
  png('ui', 'ui_camera', 128, 'main'),
  png('ui', 'ui_pending', 96, 'main'),

  // content：分包没到时工作台、客厅仍可使用主包日景
  bg('bg_home_bedroom', 'content'),
  ...BACKGROUNDS.map((base) => backgroundVariant(base, 'night')),
  ...BACKGROUNDS.map((base) => backgroundVariant(base, 'rain')),
  png('ui', 'ui_shop', 96, 'content'),
  png('ui', 'ui_panel', 480, 'content'),
  // 客厅的门边便利贴（所有等级都用，没下载完时用代码画的）
  png('ui', 'ui_note_pin', 96, 'content'),
  png('cat', 'cat_walk', 480, 'content'),
  // 走路 4 帧，没下载完时用上面的 cat_walk 滑过去
  ...[1, 2, 3, 4].map((i) => png('cat', `cat_walk_${i}`, 480, 'content')),
  png('cat', 'cat_sleep', 480, 'content'),
  png('cat', 'cat_eat', 480, 'content'),
  png('cat', 'cat_hungry', 480, 'content'),
  ...FURNITURE_IDS.map((id) => png('furniture', `furn_${id}`, 280, 'content')),
  // 节日限定：入口图标、家具、藏品（没下载完时入口画代码红袜子，家具、藏品画占位）
  ...FESTIVAL_ICONS.map((id) => png('ui', id, 96, 'content')),
  ...FESTIVAL_FURNITURE_IDS.map((id) => png('furniture', `furn_${id}`, 280, 'content')),
  ...FESTIVAL_TREASURE_IMAGE_IDS.map((id) => png('treasures', id, 160, 'content')),

  // growth：门口（6 级开放）的背景、门口小篮子、藏品。没下载完时门口画「房间布置中…」，藏品画占位
  bg('bg_home_entrance', 'growth'),
  png('ui', 'ui_basket_empty', 160, 'growth'),
  png('ui', 'ui_basket_full', 160, 'growth'),
  ...TREASURE_IMAGE_IDS.map((id) => png('treasures', id, 160, 'growth')),
  // 四季拾遗 12 件（PR D）：和常驻藏品放一起，160 宽很小
  ...SEASON_TREASURE_IMAGE_IDS.map((id) => png('treasures', id, 160, 'growth')),

  // growth：少年猫、大橘。没下载完时整只小橘退回小奶猫的立绘
  ...(['junior', 'adult'] as const).flatMap((stage) => CAT_POSES.map((pose) => png('cat', `cat_${stage}_${pose}`, 480, 'growth'))),

  // second_cat：雪球的 8 个姿势、4 帧走路，以及第一次在门口探头偷看。没下载完时门口和客厅画白猫轮廓占位
  ...CAT_POSES.map((pose) => png('cat', `cat_xueqiu_${pose}`, 480, 'second_cat')),
  png('cat', 'cat_xueqiu_peek', 480, 'second_cat'),
  // 「雪球与小橘」18 张照片：和珍藏相册一样，看到哪张加载哪张
  ...EXTRA_PHOTO_IDS.map((id): AssetSpec => ({ ...photo(id, 'second_cat'), onDemand: true })),

  // themes：阳光阳台（8 级开放，日景 + 夜景、雨景差分）、主题家具、换色挂饰。没下载完时阳台画「房间布置中…」，
  // 商店里的主题家具显示「加载中」
  // 阳台日景也按需解码：7 级就下载 themes 分包（商店预览），8 级进了阳台才解码这张约 4.6 MB 的大图
  { ...bg('bg_home_balcony', 'themes'), onDemand: true },
  ...THEME_FURNITURE_IDS.map((id) => png('furniture', `furn_${id}`, 280, 'themes')),
  ...SKIN_DECO_IDS.map((id) => png('furniture', `skin_deco_${id}`, 200, 'themes')),
  // 第 4 条合成链「花草园艺」（8 级开放）：小花盆架和 1～5 级物品。没下载完时生成器先不画，物品画带等级的圆片
  png('generators', 'gen_garden', 240, 'themes'),
  ...[1, 2, 3, 4, 5].map((l) => png('items', `item_garden_${l}`, 160, 'themes')),

  // photos：其余 35 张日记照片
  ...PHOTO_IDS.filter((id) => id !== MAIN_PHOTO).map((id) => photo(id)),
  // 节日限定照片
  ...FESTIVAL_PHOTO_IDS.map((id) => photo(id)),

  // album：珍藏相册。原来那本集齐才下载，下载后也不一次解码，打开哪张加载哪张
  ...ALBUM_PHOTO_IDS.map((id): AssetSpec => ({ ...photo(id, 'album'), onDemand: true })),
];

export function assetsIn(pkg: PackageName): AssetSpec[] {
  return ASSETS.filter((a) => a.pkg === pkg);
}

/**
 * 小游戏工程里某个文件属于哪个包（构建脚本统计体积用）。rel 是相对工程根目录的路径；
 * Windows 上 path.relative 返回反斜杠，先统一成斜杠再判断
 */
export function packageOfFile(rel: string): PackageName {
  const p = rel.replace(/\\/g, '/');
  for (const name of SUBPACKAGE_ORDER) if (p.startsWith(PACKAGES[name].root)) return name;
  return 'main';
}

export function assetPath(a: AssetSpec): string {
  return `${PACKAGES[a.pkg].root}images/${a.key}.${a.format}`;
}
