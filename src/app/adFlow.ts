import type { AdOffer, Game } from '../core';
import type { IAdPlayer, IAudio } from '../platform/types';

export type AdFlowResult =
  /** 看完，奖励已到账 */
  | 'granted'
  /** 中途关闭，没有奖励，次数不变 */
  | 'closed'
  /** 暂时没有广告或播放失败，次数不变，界面提示后回到正常玩法 */
  | 'unavailable';

/**
 * 「看广告领奖励」的完整流程，把平台播放和规则层的发奖账本接起来：
 * 先写 pending → 暂停音乐 → 播放 → 恢复音乐 → 看完发奖或取消。
 * 播放中游戏被杀掉时，记录保持 pending，下次读档统一改为 cancelled。
 */
export async function watchAd(
  game: Game,
  player: IAdPlayer,
  audio: IAudio,
  offer: AdOffer,
): Promise<AdFlowResult> {
  // 弹窗显示后广告失去了就绪：玩家确实点了「看」，统计记一次选择看和一次没播起来
  if (!player.isReady(offer.slot)) {
    game.noteAdUnplayable(offer);
    return 'unavailable';
  }
  const claimId = game.startAd(offer);
  if (!claimId) return 'unavailable';

  audio.pauseBgm();
  let result: Awaited<ReturnType<IAdPlayer['play']>>;
  try {
    result = await player.play(offer.slot);
  } catch {
    result = 'failed';
  } finally {
    audio.resumeBgm();
  }

  const granted = game.finishAd(claimId, result);
  if (granted) return 'granted';
  return result === 'closed' ? 'closed' : 'unavailable';
}
