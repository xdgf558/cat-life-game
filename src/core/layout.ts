import { furnitureDef, type FurnitureId, type FurnitureTheme, type RoomId } from './content';

/** 仓库的分类：日常、暖冬、樱春，以及节日限定 */
export type FurnitureGroup = FurnitureTheme | 'festival';
import { roomUnlocked } from './progression';
import type { GameState, PlacedFurniture } from './state';

/**
 * 小屋自由摆放：每件家具摆在哪个房间、什么位置、有没有左右翻转。
 * 坐标是相对房间背景图的比例：x 是家具中心，bottom 是家具底边。
 * furnitureOwned 仍然是「有没有这件家具」的唯一依据；拥有但不在 layout 里的就是收在仓库里。
 */
export type FurnitureLayer = 'flat' | 'wall' | 'floor';

/**
 * 每件家具的默认位置（买下、收到时先摆在这里）和所属层：
 * flat 贴地（地毯）最先画；wall 挂在墙上、窗上；floor 按底边从远到近和小橘一起排前后。
 */
export const FURNITURE_PLACEMENT: Record<FurnitureId, { x: number; bottom: number; layer: FurnitureLayer }> = {
  // 客厅：左边大窗，中间小柜子和角落搁板，右边沙发。地板大约从 0.5 开始，0.86 以下被底部按钮挡住
  window_cushion: { x: 0.16, bottom: 0.63, layer: 'floor' },
  wall_shelf: { x: 0.72, bottom: 0.33, layer: 'wall' },
  sofa_cover: { x: 0.8, bottom: 0.6, layer: 'wall' },
  plant: { x: 0.07, bottom: 0.72, layer: 'floor' },
  gift_grandma: { x: 0.3, bottom: 0.63, layer: 'floor' },
  gift_ajian: { x: 0.68, bottom: 0.67, layer: 'floor' },
  cardboard_box: { x: 0.19, bottom: 0.79, layer: 'floor' },
  tunnel: { x: 0.78, bottom: 0.8, layer: 'floor' },
  food_bowl: { x: 0.3, bottom: 0.86, layer: 'floor' },
  water_fountain: { x: 0.68, bottom: 0.86, layer: 'floor' },
  // 卧室：左边床，右边窗户、书桌和书架
  hammock: { x: 0.8, bottom: 0.4, layer: 'wall' },
  rug: { x: 0.48, bottom: 0.87, layer: 'flat' },
  cat_bed: { x: 0.2, bottom: 0.75, layer: 'floor' },
  gift_petshop: { x: 0.77, bottom: 0.74, layer: 'floor' },
  bookshelf: { x: 0.8, bottom: 0.87, layer: 'floor' },
  // 主题家具（《长线留存开发包》PR B）。客厅：被炉在中间靠里，暖炉、茶几贴右边，茶盘在左下角
  winter_fireplace_mat: { x: 0.5, bottom: 0.85, layer: 'flat' },
  winter_kotatsu: { x: 0.42, bottom: 0.66, layer: 'floor' },
  winter_heater: { x: 0.9, bottom: 0.71, layer: 'floor' },
  winter_tea_tray: { x: 0.13, bottom: 0.86, layer: 'floor' },
  spring_tea_table: { x: 0.86, bottom: 0.77, layer: 'floor' },
  // 卧室：落地灯在床头左边，毛毯架在床尾，毛线猫窝在书桌前，抱枕在床尾前面，纱帘挂在右边窗户上沿
  winter_lamp: { x: 0.08, bottom: 0.7, layer: 'floor' },
  winter_blanket_rack: { x: 0.36, bottom: 0.68, layer: 'floor' },
  winter_knit_bed: { x: 0.62, bottom: 0.8, layer: 'floor' },
  // 不放在正中间最下面：那里被「客厅 / 卧室 / 门口 / 阳台」切换栏挡住
  spring_cloud_pillow: { x: 0.4, bottom: 0.8, layer: 'floor' },
  spring_curtain: { x: 0.72, bottom: 0.26, layer: 'wall' },
  // 阳台：中间那面空墙挂串灯和风铃，摇椅在玻璃门前，花架靠墙，樱花盆景在护栏边，野餐垫铺在地板中间
  winter_fairy_lights: { x: 0.45, bottom: 0.3, layer: 'wall' },
  spring_windchime: { x: 0.6, bottom: 0.46, layer: 'wall' },
  spring_rattan_chair: { x: 0.24, bottom: 0.72, layer: 'floor' },
  spring_flower_rack: { x: 0.56, bottom: 0.62, layer: 'floor' },
  spring_sakura_pot: { x: 0.84, bottom: 0.68, layer: 'floor' },
  spring_picnic_mat: { x: 0.5, bottom: 0.86, layer: 'flat' },
  // 圣诞节限定：袜子挂在客厅中间那面墙，小圣诞树站在沙发左边，礼物盒猫窝在卧室床尾
  xmas_stocking: { x: 0.71, bottom: 0.41, layer: 'wall' },
  xmas_tree: { x: 0.58, bottom: 0.64, layer: 'floor' },
  xmas_giftbed: { x: 0.5, bottom: 0.82, layer: 'floor' },
};

export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }

/** 每个房间里每一层能摆的范围（x 是中心，y 是底边），拖到边上自动贴边，不会摆到画面外或墙里 */
export const ROOM_BOUNDS: Record<RoomId, Record<FurnitureLayer, Bounds>> = {
  livingroom: {
    flat: { minX: 0.14, maxX: 0.86, minY: 0.62, maxY: 0.88 },
    floor: { minX: 0.06, maxX: 0.92, minY: 0.56, maxY: 0.88 },
    wall: { minX: 0.1, maxX: 0.9, minY: 0.24, maxY: 0.68 },
  },
  bedroom: {
    flat: { minX: 0.14, maxX: 0.86, minY: 0.66, maxY: 0.88 },
    floor: { minX: 0.06, maxX: 0.92, minY: 0.6, maxY: 0.88 },
    wall: { minX: 0.1, maxX: 0.9, minY: 0.24, maxY: 0.68 },
  },
  // 门口：右边是入户门和地垫，墙面家具只能挂在门左边
  entrance: {
    flat: { minX: 0.14, maxX: 0.6, minY: 0.64, maxY: 0.88 },
    floor: { minX: 0.06, maxX: 0.9, minY: 0.6, maxY: 0.88 },
    wall: { minX: 0.1, maxX: 0.58, minY: 0.26, maxY: 0.5 },
  },
  // 阳台：左边玻璃门，右边护栏；墙和地板的交界线约在 0.55，墙面家具挂在中间那面墙和护栏上方
  balcony: {
    flat: { minX: 0.14, maxX: 0.86, minY: 0.64, maxY: 0.88 },
    floor: { minX: 0.06, maxX: 0.92, minY: 0.58, maxY: 0.88 },
    wall: { minX: 0.2, maxX: 0.8, minY: 0.22, maxY: 0.52 },
  },
};

export function furnitureLayer(id: FurnitureId): FurnitureLayer {
  return FURNITURE_PLACEMENT[id].layer;
}

/** 买下、收到时的默认摆法：默认房间、默认位置、不翻转 */
export function defaultPlacement(id: FurnitureId): PlacedFurniture {
  const p = FURNITURE_PLACEMENT[id];
  return { id, room: furnitureDef(id).room, x: p.x, bottom: p.bottom };
}

/** 夹到这一层在这个房间的可摆范围里 */
export function clampPlacement(id: FurnitureId, room: RoomId, x: number, bottom: number): { x: number; bottom: number } {
  const b = ROOM_BOUNDS[room][furnitureLayer(id)];
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
  return { x: clamp(x, b.minX, b.maxX), bottom: clamp(bottom, b.minY, b.maxY) };
}

export function placementOf(state: GameState, id: FurnitureId): PlacedFurniture | undefined {
  return state.home.layout.find((p) => p.id === id);
}

/** 收在仓库里的家具：拥有、但没摆出来 */
export function storedFurniture(state: GameState): FurnitureId[] {
  return state.home.furnitureOwned.filter((id) => !placementOf(state, id));
}

/** 家具属于哪一类：日常（基础家具、礼物）、暖冬、樱春、节日限定（仓库按这个分页） */
export function furnitureGroup(id: FurnitureId): FurnitureGroup {
  const def = furnitureDef(id);
  return def.festival ? 'festival' : def.theme ?? 'basic';
}

/** 仓库里的家具，新买的排在前面；给了 group 只要这一类 */
export function storedByNewest(state: GameState, group?: FurnitureGroup): FurnitureId[] {
  return storedFurniture(state).reverse().filter((id) => !group || furnitureGroup(id) === group);
}

/**
 * 整套摆出：这套主题里收在仓库的家具都摆回各自房间的默认位置（房间还没开放的跳过）。返回摆出了几件
 * 已经摆着的不动（玩家挪过的位置保留）
 */
export function placeThemeSet(state: GameState, theme: Exclude<FurnitureTheme, 'basic'>): number {
  let n = 0;
  for (const id of storedFurniture(state)) {
    if (furnitureGroup(id) !== theme) continue;
    const d = defaultPlacement(id);
    if (placeFurniture(state, id, d.room, d.x, d.bottom).ok) n++;
  }
  return n;
}

/** 整套收起：这套主题摆着的家具都收回仓库。返回收起了几件 */
export function storeThemeSet(state: GameState, theme: Exclude<FurnitureTheme, 'basic'>): number {
  const ids = state.home.layout.filter((p) => furnitureGroup(p.id) === theme).map((p) => p.id);
  state.home.layout = state.home.layout.filter((p) => furnitureGroup(p.id) !== theme);
  return ids.length;
}

/** 买下或收到新家具：照旧摆到默认房间的默认位置，小橘马上会去用、拍照 */
/**
 * 默认位置有没有被别的落地家具占着（同一房间、底边和中心都很近）。
 * 节日送的家具自动摆放前先看一眼：占着就先收进仓库，不压住玩家已经摆好的东西
 */
export function defaultSpotTaken(state: GameState, id: FurnitureId): boolean {
  if (furnitureLayer(id) !== 'floor') return false;
  const me = defaultPlacement(id);
  return state.home.layout.some((p) => p.id !== id && p.room === me.room && furnitureLayer(p.id) === 'floor'
    && Math.abs(p.x - me.x) < 0.2 && Math.abs(p.bottom - me.bottom) < 0.12);
}

export function placeNewFurniture(state: GameState, id: FurnitureId): void {
  if (!placementOf(state, id)) state.home.layout.push(defaultPlacement(id));
}

export type LayoutFail = { ok: false; reason: 'notOwned' | 'roomLocked' | 'notPlaced' };

/** 摆到某个房间的某个位置（已经摆着的就挪过去）。坐标超出范围自动贴边 */
export function placeFurniture(
  state: GameState, id: FurnitureId, room: RoomId, x: number, bottom: number, flip?: boolean,
): { ok: true; placed: PlacedFurniture } | LayoutFail {
  if (!state.home.furnitureOwned.includes(id)) return { ok: false, reason: 'notOwned' };
  if (!roomUnlocked(state, room)) return { ok: false, reason: 'roomLocked' };
  const pos = clampPlacement(id, room, x, bottom);
  const old = placementOf(state, id);
  const placed: PlacedFurniture = { id, room, ...pos };
  const f = flip ?? old?.flip;
  if (f) placed.flip = true;
  // 挪动的家具放到最后：同一层同一高度时后摆的画在上面
  state.home.layout = [...state.home.layout.filter((p) => p.id !== id), placed];
  return { ok: true, placed };
}

export function toggleFurnitureFlip(state: GameState, id: FurnitureId): { ok: true; flip: boolean } | LayoutFail {
  const p = placementOf(state, id);
  if (!p) return { ok: false, reason: 'notPlaced' };
  if (p.flip) delete p.flip;
  else p.flip = true;
  return { ok: true, flip: !!p.flip };
}

/** 收回仓库：从房间里拿走，但仍然拥有（商店里仍是「已摆好」，不会重复买） */
export function storeFurniture(state: GameState, id: FurnitureId): { ok: true } | LayoutFail {
  if (!placementOf(state, id)) return { ok: false, reason: 'notPlaced' };
  state.home.layout = state.home.layout.filter((p) => p.id !== id);
  return { ok: true };
}

/**
 * 恢复默认：让这个房间回到默认的样子。原本属于这个房间、已经拥有的家具（包括收在仓库或搬去别的房间的）
 * 都回到默认位置、不翻转；从别的房间搬过来的家具回到它们自己房间的默认位置。
 */
export function resetRoomLayout(state: GameState, room: RoomId): { ok: true } {
  const affected = state.home.furnitureOwned.filter((id) =>
    furnitureDef(id).room === room || placementOf(state, id)?.room === room);
  state.home.layout = [
    ...state.home.layout.filter((p) => !affected.includes(p.id)),
    ...affected.map(defaultPlacement),
  ];
  return { ok: true };
}
