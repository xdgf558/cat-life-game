import { isFestivalOrderId, type Game, type GameEvent } from '../core';
import type { IAnalytics } from '../platform/types';

/**
 * 把游戏事件转成设计文档 5.1 的埋点。只订阅 Game 的事件，
 * 不需要在界面代码里到处插埋点。返回取消订阅的函数。
 */
export function connectAnalytics(game: Game, analytics: IAnalytics, group?: string): () => void {
  return game.on((e: GameEvent) => {
    const base = group ? { group } : {};
    switch (e.type) {
      case 'orderDelivered':
        analytics.track('order_complete', {
          ...base,
          customer: e.order.customer,
          items: e.order.items,
          wage: e.wage,
        });
        // 街坊节日小委托另外记一次
        if (isFestivalOrderId(e.order.id)) analytics.track('festival_order', { ...base, customer: e.order.customer });
        break;
      case 'festivalClaimed':
        analytics.track('festival_claim', { ...base, festival: e.festival, step: e.step });
        break;
      case 'catPlayed':
      case 'catFed':
      case 'catPetted':
        analytics.track('home_interact', {
          ...base,
          cat: e.cat,
          kind: e.type,
          item: 'item' in e ? e.item : null,
        });
        break;
      case 'photoTaken':
        analytics.track('photo_taken', { ...base, cat: e.cat, photo: e.photo });
        break;
      case 'adOffered':
        analytics.track('ad_offer', {
          ...base,
          slot: e.offer.slot,
          gap: e.offer.slot === 'material' ? e.offer.count : null,
          amount: e.offer.slot === 'wage' ? e.offer.amount : null,
          hasWishlist: e.offer.slot === 'wage' ? e.offer.wishlistShortAfter !== null : null,
        });
        break;
      case 'adRefused':
        analytics.track('ad_choice', { ...base, slot: e.slot, watch: false });
        break;
      case 'adStarted':
        analytics.track('ad_choice', { ...base, slot: e.slot, watch: true, claimId: e.claimId });
        break;
      case 'adGranted':
        analytics.track('ad_reward', { ...base, slot: e.slot, claimId: e.claimId, reward: e.reward });
        break;
      case 'adCancelled':
        analytics.track('ad_close', { ...base, slot: e.slot, claimId: e.claimId, result: e.reason });
        break;
      case 'adUnplayable':
        // 点了「看」但广告已不可用：和正常流程一样记一次选择看，再记一次没播起来
        analytics.track('ad_choice', { ...base, slot: e.slot, watch: true, claimId: null });
        analytics.track('ad_close', { ...base, slot: e.slot, claimId: null, result: 'failed' });
        break;
      case 'levelUp':
        analytics.track('level_up', { ...base, cat: e.cat, level: e.level });
        break;
      default:
        break;
    }
  });
}
