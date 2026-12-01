import type { AdOffer, AdSlot, FestivalId, Game, MilestoneId, RoomId, SceneLight, TutorialStep } from '../core';
import type { AnalyticsEvent, IAudio, IDisplay } from '../platform/types';
import type { BackgroundKey } from './assetList';
import type { Images } from './images';
import type { Point, Rect } from './ui/draw';

export type SceneName = 'workshop' | 'home' | 'diary';

/** 场景能用到的公共能力，由 App 提供 */
export interface SceneContext {
  readonly game: Game;
  readonly images: Images;
  readonly display: IDisplay;
  readonly audio?: IAudio;
  readonly canShare: boolean;
  /** 整个画面上盖着（或排着队要弹）照片、纪念卡、广告说明：场景里的小演出先等着 */
  readonly overlayOpen: boolean;
  readonly milestones: readonly MilestoneId[];
  shareHome(room: RoomId): void;
  /** 能「存成明信片 / 海报」（微信版等隐私条款补好后才打开） */
  readonly canSavePostcard: boolean;
  /** 晒藏宝盒：5:4 卡片发给好友 / 3:4 海报存到相册 */
  shareTreasures(): void;
  /** 雪球入住纪念卡「分享给好友」：5:4 卡片，不发奖励 */
  shareAdoption(): void;
  saveTreasures(): Promise<void>;
  /** 这次打开游戏里最近一条回家小纸条（不进存档）；家里的便利贴点开重看，转发时它是分享标题 */
  readonly offlineNote: string | null;
  openMilestone(id: MilestoneId): void;
  /** 打开节日卡（日记徽章、集章面板「重看圣诞卡」）；没拿到过的不开 */
  openFestivalCard(id: FestivalId): void;
  go(scene: SceneName): void;
  /** 回到上一个场景（日记的「返回」） */
  back(): void;
  /**
   * 倒计时等会变化的文案可共用一个 key，更新已显示或排队的提示。
   * stillValid：排队的提示轮到显示时再判断一次，不成立就跳过（例如位置提示：猫已经喂饱了）
   */
  toast(message: string, key?: string, stillValid?: () => boolean): void;
  /** 在日记里查看一张已拍到的照片 */
  showPhoto(id: string): void;
  /**
   * 显示「看广告领奖励」的入口。广告没加载好、已经有一个入口开着时不显示，返回 false，
   * 界面照常走原来的提示（例如体力用完的倒计时）
   */
  offerAd(offer: AdOffer, context?: { customer?: string }): boolean;
  /**
   * 过 delayMs 再弹广告入口（交货后等金币飞完）。由 App 弹，离开工作台也照样弹；
   * 手指按着屏幕时等抬手；真正弹出前再按频控判断一次，不够间隔就不弹
   */
  offerAdLater(offer: AdOffer, context: { customer?: string }, delayMs: number): void;
  /** 这个点位现在能弹出广告入口吗（广告已加载好、没有别的弹窗挡着） */
  /** 传了 offer 时：只因为广告没加载好弹不出来，记一次「错过的入口」 */
  canOfferAd(slot: AdSlot, offer?: AdOffer): boolean;
  /** 把游戏推荐给好友：拉起分享，卡片是当前房间的猫房名片 */
  recommendToFriends(): void;
  /** 设置里的「重新开始」：清空进度、关掉所有弹窗，回到家里从见小橘开始新手教程 */
  resetGame(): void;
  /** 埋点（只有界面上才知道的事，例如打开了节日集章面板）；没有统计时不传 */
  track?(event: AnalyticsEvent, props: Record<string, unknown>): void;
}

/**
 * 场景背景和宽屏两侧的底色一起切换；棋盘、家具和触控始终共用原来的 frame。
 * 返回实际画出来的光照（夜景、雨景没到时是 day），背景还没下载好时返回 null
 */
export function drawSceneBackground(
  ctx: CanvasRenderingContext2D, scene: SceneContext, base: BackgroundKey, frame: Rect, edge: Record<SceneLight, string>,
): SceneLight | null {
  const { display, game, images } = scene;
  const light = game.sceneLight;
  const img = images.getBackground(display, base, light);
  // 实际画出来的是哪种光：夜景、雨景还没到或加载失败时退回日景
  const shown: SceneLight = !img || img === images.get(base) ? 'day' : light;
  ctx.fillStyle = edge[shown];
  ctx.fillRect(0, 0, display.width, display.height);
  if (!img) return null;
  ctx.drawImage(img, frame.x, frame.y, frame.w, frame.h);
  return shown;
}

/** 教程要玩家点的地方。drag 给出时显示「从这里拖到那里」的手势提示 */
export interface TutorialTarget {
  rect: Rect;
  text: string;
  drag?: [Point, Point];
}

export interface Scene {
  /** 切换到这个场景时调用，时间与 draw 使用同一个帧时钟 */
  enter?(now: number): void;
  /** 重新开始时调用：清掉场景自己记的选中项、弹窗、滚动位置 */
  reset?(): void;
  draw(ctx: CanvasRenderingContext2D, now: number): void;
  /** 一根手指的触摸。教程期间点在高亮区以外的手势不会传进来 */
  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point, now: number): void;
  /** 还有动画在播（例如小橘正在玩），照片卡片等播完再弹出 */
  busy?(now: number): boolean;
  /** 场景里正开着要玩家读完的卡片（工作台的顾客小故事）：排队的订单奖金等它关掉再弹 */
  holdsOffers?(): boolean;
  /** 提示文字的位置（上边缘 y）。不提供时放在顶部说明文字下面 */
  toastY?(): number;
  /** 当前教程步骤在这个场景里要玩家点哪里；返回 null 表示这一步不在这个场景 */
  tutorialTarget?(step: TutorialStep, now: number): TutorialTarget | null;
  /** 电脑上按 Esc：关掉场景里最上面的面板，关了返回 true；没有可关的返回 false */
  escape?(now: number): boolean;
  /** 电脑上按空格或回车：点最上面那张卡片的主按钮（只做不会出错的，例如「收进藏宝盒」） */
  confirm?(now: number): boolean;
  /** 电脑上的鼠标滚轮：dy 正数是往下滚 */
  wheel?(dy: number, p: Point): void;
}
