import { FURNITURE_PLACEMENT, type FurnitureId, type FurnitureLayer, type RoomId, type SceneLight } from '../core';
import type { BackgroundKey } from './assetList';

/** 每件家具画多宽（占房间背景宽度的比例）。默认位置和层在 core/layout.ts 的 FURNITURE_PLACEMENT */
export const FURNITURE_WIDTH: Record<FurnitureId, number> = {
  window_cushion: 0.28, wall_shelf: 0.34, sofa_cover: 0.4, plant: 0.2, gift_grandma: 0.28, gift_ajian: 0.3,
  cardboard_box: 0.34, tunnel: 0.44, food_bowl: 0.3, water_fountain: 0.24,
  hammock: 0.4, rug: 0.72, cat_bed: 0.38, gift_petshop: 0.22, bookshelf: 0.38,
  // 主题家具：按图里实际画出东西的宽度，和原来的家具比例一致（被炉比猫窝大一圈，风铃很小）
  winter_kotatsu: 0.43, winter_heater: 0.26, winter_tea_tray: 0.26, winter_knit_bed: 0.38, winter_lamp: 0.32,
  winter_blanket_rack: 0.34, winter_fireplace_mat: 0.64, winter_fairy_lights: 0.5,
  spring_sakura_pot: 0.32, spring_rattan_chair: 0.38, spring_flower_rack: 0.36, spring_windchime: 0.22,
  spring_picnic_mat: 0.64, spring_tea_table: 0.3, spring_cloud_pillow: 0.34, spring_curtain: 0.42,
  // 圣诞节限定
  xmas_stocking: 0.28, xmas_tree: 0.3, xmas_giftbed: 0.31,
};

/**
 * 每件家具的默认位置（占背景图的比例）：x 是中心，bottom 是底边，w 是宽度。
 * layer：flat 是贴地的（地毯），最先画；wall 是挂在墙上、窗上的；floor 按底边从远到近画，
 * 和小橘一起排前后，底边更靠下的挡住更靠上的。玩家摆过的家具位置在存档的 home.layout 里
 */
export interface FurnitureSpot {
  x: number;
  bottom: number;
  w: number;
  layer: FurnitureLayer;
}

export const FURNITURE_SPOTS = Object.fromEntries(
  (Object.keys(FURNITURE_WIDTH) as FurnitureId[]).map((id) => [id, { ...FURNITURE_PLACEMENT[id], w: FURNITURE_WIDTH[id] }]),
) as Record<FurnitureId, FurnitureSpot>;

export interface CatSpot {
  x: number;
  y: number;
}

/**
 * 房间背景：图片、小橘站的位置、可以裁掉的天花板。
 * catFeet 是默认站位（新手教程、猫房名片都用它）；catSpots 是进家时小橘会走过去的地方，
 * 都在地板空处：x 留在 0.3～0.66，小橘整只都在画面里；y 在 0.66～0.82，不碰底栏。
 */
export const ROOMS: Record<RoomId, {
  image: BackgroundKey; catFeet: CatSpot; catSpots: readonly CatSpot[]; maxCropTop: number; edge: Record<SceneLight, string>;
}> = {
  livingroom: {
    image: 'bg_home_livingroom', catFeet: { x: 0.46, y: 0.74 }, maxCropTop: 0.25,
    // 窗边阳光里、沙发前、纸箱和碗之间
    catSpots: [
      { x: 0.46, y: 0.74 }, { x: 0.32, y: 0.7 }, { x: 0.62, y: 0.71 }, { x: 0.38, y: 0.79 }, { x: 0.56, y: 0.66 },
    ],
    edge: { day: '#e6b980', night: '#6e4d39', rain: '#beaa94' },
  },
  bedroom: {
    image: 'bg_home_bedroom', catFeet: { x: 0.45, y: 0.76 }, maxCropTop: 0.25,
    // 床尾、书桌前、地毯上
    catSpots: [
      { x: 0.45, y: 0.76 }, { x: 0.33, y: 0.69 }, { x: 0.57, y: 0.7 }, { x: 0.36, y: 0.82 }, { x: 0.52, y: 0.66 },
    ],
    edge: { day: '#e7c194', night: '#71533d', rain: '#c7b4a1' },
  },
  entrance: {
    image: 'bg_home_entrance', catFeet: { x: 0.4, y: 0.75 }, maxCropTop: 0.25,
    // 鞋柜前和地垫左边；显示时为地垫右侧的篮子留出整只猫的宽度
    catSpots: [
      { x: 0.4, y: 0.75 }, { x: 0.3, y: 0.7 }, { x: 0.62, y: 0.74 }, { x: 0.34, y: 0.81 }, { x: 0.58, y: 0.8 },
    ],
    edge: { day: '#efb67a', night: '#8a5c3c', rain: '#bfa38c' },
  },
  balcony: {
    image: 'bg_home_balcony', catFeet: { x: 0.46, y: 0.74 }, maxCropTop: 0.25,
    // 野餐垫上、花架前、玻璃门边
    catSpots: [
      { x: 0.46, y: 0.74 }, { x: 0.34, y: 0.69 }, { x: 0.6, y: 0.7 }, { x: 0.4, y: 0.8 }, { x: 0.55, y: 0.66 },
    ],
    edge: { day: '#f3bd78', night: '#7f5437', rain: '#bfae9e' },
  },
};

/** 门口小篮子画在门口地上的位置（占背景图的比例）：猫门下方，靠地垫右侧的外沿 */
export const ENTRANCE_BASKET = { x: 0.88, bottom: 0.64, w: 0.18 };
