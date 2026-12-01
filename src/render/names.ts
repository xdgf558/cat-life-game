import { CUSTOMERS, furnitureDef, type Chain, type CustomerId, type FurnitureId, type RoomId, type Unlock } from '../core';

/** 每条合成链的生成器：图片和名字 */
export const GENERATORS: Record<Chain, { image: string; name: string }> = {
  cloth: { image: 'gen_toybox', name: '玩具盒' },
  food: { image: 'gen_foodbasket', name: '食材篮' },
  wood: { image: 'gen_toolbox', name: '工具箱' },
  garden: { image: 'gen_garden', name: '小花盆架' },
};

/** 工作台底部生成器的顺序；园艺（8 级开放）开放前不显示，开放后排在最后 */
export const CHAIN_ORDER: readonly Chain[] = ['cloth', 'food', 'wood', 'garden'];

export const ROOM_NAMES: Record<RoomId, string> = { livingroom: '客厅', bedroom: '卧室', entrance: '门口', balcony: '阳台' };

export function customerName(id: CustomerId): string {
  return CUSTOMERS.find((c) => c.id === id)?.name ?? id;
}

export function furnitureName(id: FurnitureId): string {
  return furnitureDef(id).name;
}

/** 解锁内容的说法，用于升级提示 */
export function unlockName(u: Unlock): string {
  switch (u.kind) {
    case 'chain':
      return `${GENERATORS[u.id].name}`;
    case 'room':
      // 阳台和两套主题家具、墙地换色一起开放
      return u.id === 'balcony' ? '阳光阳台、主题家具和墙地换色' : `${ROOM_NAMES[u.id]}`;
    case 'customer':
      return `新顾客${customerName(u.id)}`;
  }
}
