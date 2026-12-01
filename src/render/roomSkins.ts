import type { RoomId, RoomSkinId } from '../core';

/**
 * 墙地换色（《长线留存开发包》PR B）：不重画房间背景，在背景上叠一层很淡的颜色，
 * 墙上多挂一件小装饰（themes 分包的 skin_deco_*，没下载完时只叠颜色）。四个房间一起换。
 */
export const SKIN_STYLE: Record<RoomSkinId, { tint: string | null; deco: string | null; swatch: string }> = {
  skin_default: { tint: null, deco: null, swatch: '#f3dcb8' },
  skin_honey: { tint: 'rgba(214, 138, 58, 0.11)', deco: 'skin_deco_honey', swatch: '#e9b878' },
  skin_mint: { tint: 'rgba(118, 196, 156, 0.10)', deco: 'skin_deco_mint', swatch: '#bfe0c6' },
  skin_sakura: { tint: 'rgba(240, 150, 172, 0.10)', deco: 'skin_deco_sakura', swatch: '#f4c9d2' },
};

/**
 * 小装饰挂在每个房间墙上的哪儿（占背景图的比例：x 是中心，bottom 是底边，w 是宽度）：
 * 都是原来背景里空着的墙面，挂在墙面家具后面（墙面家具摆到这里会盖住它）
 */
export const SKIN_DECO_SPOTS: Record<RoomId, { x: number; bottom: number; w: number }> = {
  livingroom: { x: 0.68, bottom: 0.31, w: 0.2 },
  bedroom: { x: 0.2, bottom: 0.25, w: 0.18 },
  entrance: { x: 0.46, bottom: 0.36, w: 0.16 },
  balcony: { x: 0.36, bottom: 0.47, w: 0.18 },
};
