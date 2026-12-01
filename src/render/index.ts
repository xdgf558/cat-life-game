import {
  ADOPTION_CARD,
  balance,
  festivalPhoto,
  albumOpen, albumPhoto, albumTier, DAY_MILESTONES, dayKeyOf, furnitureDef, isHungry, itemName, placementOf, PRIMARY_CAT, isDayMilestone, isRarePhoto, milestonesReached, nextDayMilestone, noteShareTitle, isExtraPhoto, photoDef, PHOTOS, TUTORIAL_PHOTO, tutorialStep,
  CAT_STAGE_LEVELS, parseItem, backfillSeenDays, companionReport, daysTogether, reportOnly, FURNITURE, themesUnlocked, themeUnlockLevel, type AdOffer, type AdSlot, type FestivalId, type TutorialStep, type FurnitureId, type Game, type GameEvent, type MilestoneId, type RoomId,
} from '../core';
import type { SoundName } from '../platform/audioAssets';
import type { AnalyticsEvent, IAdPlayer, IAnalytics, IAudio, IDisplay, IShare, SaveAlbumResult, ShareCard, TouchPhase, TouchPoint } from '../platform/types';
import { watchAd, type AdFlowResult } from '../app/adFlow';
import { adSheetLayout, drawAdSheet, type AdSheet } from './overlays/adOffer';
import { ASSETS, assetPath } from './assetList';
import { BANNER_HEIGHT, BUBBLE_HEIGHT, topStack } from './layout';
import { unlockName } from './names';
import { Images } from './images';
import { ROOMS } from './furniture';
import { drawFestivalCardOverlay, festivalCardHit, festivalCardLayout, type FestivalCardHit, type FestivalCardView } from './overlays/festivalCard';
import { drawFestivalCard, drawFestivalPoster, festivalCardData, FESTIVAL_CARD_H, FESTIVAL_CARD_W, FESTIVAL_POSTER_H, FESTIVAL_POSTER_W } from './festivalCard';
import { drawMilestoneOverlay, hasReportLink, milestoneLayout, reportDays, reportLayout, type MilestoneCard } from './overlays/milestone';
import { drawCompanionReport, REPORT_SHARE, reportShareTitle } from './reportCard';
import { COVER_BG, COVER_TITLE, drawLoading, loadingLayout, privacyLayout, type PrivacyLayout } from './overlays/loading';
import { adoptionShareReady, drawAdoptionShare } from './xueqiu';
import { BOARD_POSTER, BOARD_SHARE, boardShareTitle, drawTreasureBoard } from './treasureBoard';
import { drawPostcardPoster, drawPostcardShare, POSTER_H, POSTER_W, postcardMeta, postcardShareTitle, SHARE_H, SHARE_W } from './postcards';
import { DREAM_INTRO_MS, drawAlbumFrame, drawDreamIntro } from './overlays/albumEffects';
import { TIER_COLORS } from './scenes/diary';
import { CARD_H, CARD_W, cardXueqiuImage, drawHomeCard, drawMilestoneCard, FALLBACK_IMAGE, growthCardReady, MILESTONE_CARDS } from './shareCards';
import type { Scene, SceneContext, SceneName, TutorialTarget } from './scene';
import { DiaryScene } from './scenes/diary';
import { HomeScene } from './scenes/home';
import { WorkshopScene } from './scenes/workshop';
import { clamp01, easeInOut, easeOutBack, lerp, progress } from './ui/anim';
import {
  card,
  COLORS,
  drawCover,
  fillRound,
  FONT,
  inside,
  overlaps,
  pillButton,
  roundRectPath,
  text,
  wrapText,
  type Point,
  type Rect,
} from './ui/draw';

/** 存档状态：写入失败时界面显示提示条，点击重试 */
export interface SaveState {
  readonly saveFailed: boolean;
  /** 别的标签页存过更新的进度：提示条改为提示刷新，点它时 save() 会刷新页面 */
  readonly staleTab?: boolean;
  save(): boolean;
}

export interface RenderOptions {
  audio?: IAudio;
  analytics?: IAnalytics;
  /** 分享；不传或不可用时照片卡片上不显示「分享」 */
  share?: IShare;
  /**
   * 加载画面至少显示多久（毫秒）。加载画面上有健康游戏忠告和适龄提示，
   * 图片很快就加载完时也停留一下，不要一闪而过。测试里传 0
   */
  minSplashMs?: number;
  /**
   * 加载完停在封面上，点「翻开日记」才进游戏（负责人定的新封面）。默认在 minSplashMs 大于 0 时开启；
   * 测试里 minSplashMs 为 0，直接进游戏
   */
  coverTap?: boolean;
  /**
   * 这次启动读档时没有存档、是全新的玩家（main.ts 传 loadLocal 的 isNew）。新手漏斗只从这样的设备开始记；
   * 不传时按教程还停在第一步判断（测试用）
   */
  newPlayer?: boolean;
  /** 已经弹过的纪念日卡（独立存储键，不进存档）。不传时只记在内存里 */
  seenMilestones?: SeenMilestones;
  /** 激励视频；不传时没有广告入口 */
  ads?: IAdPlayer;
  /** 界面上只做一次的记录（推荐提示弹过没有），独立存储键。不传时只记在内存里 */
  flags?: LocalFlags;
}

export interface LocalFlags {
  has(name: string): boolean;
  set(name: string): void;
  /** 去掉一条记录 */
  unset(name: string): void;
}

function memoryFlags(): LocalFlags {
  const set = new Set<string>();
  return { has: (name) => set.has(name), set: (name) => void set.add(name), unset: (name) => void set.delete(name) };
}

/** 加载完成后，画面上的进度从 0 走满最多用多久；超过多久一帧都没画就当作在后台、不再等 100% 那一帧 */
/** 新手教程的先后顺序，和每一步走完时报的事件名（tutorial_<名字>） */
const TUTORIAL_ORDER: readonly TutorialStep[] = ['meet', 'gather', 'merge', 'bringHome', 'play', 'finish', 'done'];
const TUTORIAL_EVENT: Record<TutorialStep, string> = {
  meet: 'meet', gather: 'gather', merge: 'merge', bringHome: 'bring_home', play: 'play', finish: 'finish', done: 'done',
};

/** 新手漏斗每一步报过没有的本地标记 */
const funnelKey = (step: string) => `tutorialFunnel.${step}`;

const FINISH_MS = 400;
const STALL_MS = 1000;

/** 没有音频时广告流程用的空实现 */
const SILENT_AUDIO: IAudio = {
  musicEnabled: false, soundEnabled: false, hapticsEnabled: false,
  setMusicEnabled: () => true, setSoundEnabled: () => true, setHapticsEnabled: () => true,
  unlock: () => {}, setMusic: () => {}, playSound: () => {}, vibrate: () => {}, pauseBgm: () => {}, resumeBgm: () => {},
};

/** 推荐提示：收集到第几张照片、亲密度升到几级时温柔提示一次 */
const RECOMMEND_PHOTOS = 5;
const RECOMMEND_LEVEL = 3;
const RECOMMEND_FLAG = 'recommendPrompted';
export const RECOMMEND_TITLE = '我在《养猫日记本》里养了一只小橘，来看看它吧';

export interface SeenMilestones {
  load(): string[];
  save(ids: readonly string[]): void;
  clear(): void;
}

function memorySeen(): SeenMilestones {
  let ids: string[] = [];
  return { load: () => [...ids], save: (next) => (ids = [...next]), clear: () => (ids = []) };
}

/** 开始渲染，图片加载完后返回。返回的 App 供测试驱动 */
export async function startRender(
  game: Game,
  display: IDisplay,
  saver: SaveState,
  options: RenderOptions = {},
): Promise<App> {
  const app = new App(game, display, saver, options);
  await app.start();
  return app;
}

interface PhotoCard {
  id: string;
  start: number;
  /** 刚拍到的新照片（有闪光、按钮是「收进日记」）；否则是在日记里查看 */
  fresh: boolean;
}

const TOAST_MS = 2400;
/** 提示淡入、淡出的时长 */
const TOAST_FADE_IN_MS = 200;
const TOAST_FADE_OUT_MS = 300;

const EVENT_SOUNDS: Partial<Record<GameEvent['type'], SoundName>> = {
  // 合成音由工作台自己播（连击时一次比一次高）
  itemGenerated: 'place', pendingClaimed: 'place', broughtHome: 'place',
  itemSold: 'coins', orderDelivered: 'coins', orderRerolled: 'tap', furnitureBought: 'purchase',
  catPlayed: 'catHappy', catFed: 'feed', catPetted: 'pet', levelUp: 'levelUp',
};

/**
 * 界面总管：场景切换、触摸分发、帧循环，以及盖在场景上面的几层：
 * 教程引导、照片卡片、提示文字、存档失败提示条。
 */
export class App implements SceneContext {
  readonly images = new Images();
  private scenes: Record<SceneName, Scene> & { home: HomeScene };
  private current: SceneName = 'workshop';
  private previous: SceneName = 'workshop';
  private now = 0;
  private loaded = false;
  private loadProgress = 0;
  /** 加载页上显示的进度（平滑过的） */
  private shownProgress = 0;
  /** 加载页最后画了一帧的时间（Date.now）：用来判断是不是切到后台不画了 */
  private lastLoadingFrameAt = 0;
  private finish: { from: number; start: number | null; done: () => void } | null = null;
  /** 新手漏斗：上一次看到的教程步骤（进游戏时才开始看，老玩家一直是 done，不会报） */
  private tutorialSeen: TutorialStep | null = null;
  /** 封面：加载好了、等玩家点「翻开日记」（点了调用它进游戏） */
  private coverEnter: (() => void) | null = null;
  /** 封面上按下的是哪里；隐私说明卡开着没有 */
  private coverPress: 'button' | 'privacy' | 'close' | 'scroll' | null = null;
  private coverPrivacy = false;
  /** 隐私说明卡的排版：打开时算一次，窗口、安全区变了再算（不每帧重新量字） */
  private privacyCache: { key: string; layout: PrivacyLayout } | null = null;
  /** 隐私说明正文往下拖了多少；正在拖的手指从哪开始 */
  private privacyScroll = 0;
  private privacyDrag: { y0: number; scroll0: number; moved: boolean } | null = null;
  /** 已经记过「广告没加载好」的入口（点位 + 订单与物品 / 目标编号 / 订单号），本次运行、这一份存档内不重复记 */
  private readonly unreadyNoted = new Set<string>();

  private photoQueue: string[] = [];
  private photo: PhotoCard | null = null;
  private reached: MilestoneId[];
  private milestoneQueue: MilestoneId[] = [];
  private milestone: MilestoneCard | null = null;
  /** 节日卡：领完最后一站排队弹一次（等照片卡收好），之后从日记徽章、集章面板重看 */
  private festivalCardQueue: FestivalId[] = [];
  private festivalCard: FestivalCardView | null = null;
  /** 节日卡上按下的是哪里：松手时还在同一个按钮上才算；刚弹出 0.3 秒内按下的不算 */
  private festivalCardPress: FestivalCardHit | null = null;
  /** 「看广告领奖励」的入口（材料补给、订单奖金） */
  private adSheet: AdSheet | null = null;
  /** 在广告弹窗上按下的是哪个按钮：松手时要还在同一个按钮上才算；弹出后 0.3 秒内按下的不算 */
  private adPress: 'watch' | 'skip' | null = null;
  private readonly seenStore: SeenMilestones;
  /** 已经弹过的纪念日，启动时读一次，之后在内存里维护 */
  private seenDays: string[];
  private readonly flags: LocalFlags;
  /** 这次游戏开始时的照片数和等级：从这里跨过门槛才算「情绪高点」，老玩家早就过了的不再提示 */
  private recommendBase: { photos: number; level: number };
  private recommendPending = false;
  /** 这一局已经弹过推荐提示：本地记录写不进去时也不会再弹 */
  private recommendShown = false;
  /** 这次打开游戏里最近一条回家小纸条和拿到它的那一天：只在当天有效（便利贴、分享标题），过了零点就不用 */
  private lastOfflineNote: { text: string; dayKey: number } | null = null;
  private toasts: { key: string; text: string; start: number | null; stillValid?: () => boolean }[] = [];

  /** 只跟踪一根手指；教程期间按在高亮区外的手势整段忽略 */
  private finger: number | null = null;
  /** 切到后台或（电脑上）最小化了 */
  private hidden = false;
  /** 这次手势最后的位置（手势中途弹出入口时用来取消场景里的按下） */
  private lastTouch: Point = { x: 0, y: 0 };
  /** 晚一点才弹的广告入口 */
  private laterOffer: { offer: AdOffer; context: { customer?: string }; at: number } | null = null;
  private swallow = false;
  private bannerPressed = false;
  private cardAtStart: PhotoCard | MilestoneCard | null = null;
  private milestonePress: 'keep' | 'share' | 'report' | 'panel' | 'outside' | null = null;
  /** 按下时照片卡已经完全出现：按下时还没出现的，这一整次按压都不算（按住等按钮出现再松手也不算） */
  private cardReadyAtStart = false;
  /** 照片卡：按下时在哪个按钮上，松手时还在同一个按钮上才算（从「关闭」滑到「存成明信片」松手不算） */
  private photoPress: 'button' | 'share' | 'save' | 'outside' | null = null;

  constructor(
    readonly game: Game,
    readonly display: IDisplay,
    private readonly saver: SaveState,
    private readonly options: RenderOptions = {},
  ) {
    this.reached = milestonesReached(game.state, game.time);
    this.seenStore = options.seenMilestones ?? memorySeen();
    // 老玩家看过百日卡：低于它的两个月一启动就补成看过并保存（从工作台直接进日记也有「60天」徽章，PR #58 复审）
    const loadedSeen = this.seenStore.load();
    this.seenDays = backfillSeenDays(game.state, game.time, loadedSeen);
    if (this.seenDays.length !== loadedSeen.length) this.seenStore.save(this.seenDays);
    this.flags = options.flags ?? memoryFlags();
    this.recommendBase = this.recommendStats();
    this.scenes = {
      workshop: new WorkshopScene(this),
      home: new HomeScene(this),
      diary: new DiaryScene(this),
    };
    options.share?.setDefault(() => {
      options.analytics?.track('share_room', {});
      const room = this.current === 'home' ? this.scenes.home.currentRoom : 'livingroom';
      return this.homeCard(room, '来看看我家小橘今天又做了什么');
    });
    game.on((e) => {
      // 新手漏斗：游戏状态一变（这次操作已经同步存档）就看教程走到了哪一步，不等下一帧——
      // 摸完小橘马上切后台退出，也照样记到「见到小橘」（PR #63 审查）
      if (e.type === 'stateChanged') this.trackTutorial();
      const sound = EVENT_SOUNDS[e.type];
      if (sound) this.audio?.playSound(sound);
      if (e.type === 'photoTaken') {
        this.photoQueue.push(e.photo);
        this.prepareAlbum();
      }
      // 升到 3 级就开始预下载成长立绘（不等拍照、切场景），到 4 级时少年猫已经准备好
      if (e.type === 'levelUp') this.prepareAlbum();
      if (e.type === 'photoTaken' || e.type === 'levelUp') {
        const reached = milestonesReached(game.state, game.time);
        // 纪念日不跟着拍照、升级弹，只在进家时按「已看」记录弹
        this.milestoneQueue.push(...reached.filter((id) => !this.reached.includes(id) && !isDayMilestone(id)));
        this.reached = reached;
      }
      if (e.type === 'festivalClaimed' && e.rewards.some((r) => r.kind === 'card')) this.festivalCardQueue.push(e.festival);
      if (e.type === 'dayStarted') this.lastOfflineNote = null;
      if (e.type === 'homeVisited' && e.offlineNote) this.lastOfflineNote = { text: e.offlineNote, dayKey: dayKeyOf(game.time) };
      if (e.type === 'photoTaken' || (e.type === 'levelUp' && e.cat === PRIMARY_CAT)) {
        const now = this.recommendStats();
        if ((this.recommendBase.photos < RECOMMEND_PHOTOS && now.photos >= RECOMMEND_PHOTOS)
          || (this.recommendBase.level < RECOMMEND_LEVEL && now.level >= RECOMMEND_LEVEL)) this.recommendPending = true;
      }
      // 雪球升级：只冒一句话，不解锁东西（解锁仍按小橘的亲密度）
      if (e.type === 'levelUp' && e.cat !== PRIMARY_CAT) {
        // 到了某件主题家具要的雪球亲密度：顺便说一声能买了（主题家具已经开放时）
        const gated = themesUnlocked(game.state) ? FURNITURE.filter((f) => f.xueqiuLevel === e.level).map((f) => f.name) : [];
        this.toast(gated.length > 0
          ? `雪球的亲密度升到 ${e.level} 级，能买${gated.join('、')}了`
          : `和雪球更亲近了，雪球的亲密度升到 ${e.level} 级`);
      }
      else if (e.type === 'levelUp') {
        const unlocked = e.unlocks.map(unlockName);
        this.toast(
          unlocked.length > 0
            ? `亲密度升到 ${e.level} 级，解锁了${unlocked.join('、')}`
            : `和小橘更亲近了，亲密度升到 ${e.level} 级`,
        );
      }
    });
  }

  async start(): Promise<void> {
    // 新手漏斗起点：全新存档的玩家打开了游戏（封面开始加载）。按读档结果认新玩家（旧版打开过、没摸猫就退出的不算，PR #63 审查）；
    // 记过这一步的设备才继续记后面的步骤（封面就退出、下次再来点「翻开日记」也记得到）
    if (this.options.newPlayer ?? tutorialStep(this.game.state) === 'meet') this.trackTutorialOnce('launch');
    const funnel = this.flags.has(funnelKey('launch'));
    this.display.onTouch((phase, touches) => this.onTouch(phase, touches));
    // 切到后台算离开家；在家里回到前台时补一次回家结算（小橘可能趁这段时间出门、回来）
    this.display.onKey?.((key) => this.onKey(key));
    this.display.onWheel?.((dy, p) => this.onWheel(dy, p));
    this.display.onVisibilityChange?.((visible) => {
      // 电脑上最小化时画面还在刷新：不画，家里「玩家还在家」的计时也就停了
      this.hidden = !visible;
      // 拖到一半切走：这次手势作废（拖着的东西放回去），之后迟到的松手也不算
      if (!visible && this.finger !== null) {
        if (!this.swallow && this.loaded) this.scenes[this.current].touch('cancel', this.lastTouch, this.now);
        this.finger = null;
        // 封面上按着按钮切走：回来不再画成按下的样子（PR #59 审查）
        this.coverPress = null;
        this.privacyDrag = null;
        this.swallow = false;
        this.cardAtStart = null;
        this.photoPress = null;
        this.milestonePress = null;
        this.festivalCardPress = null;
        this.bannerPressed = false;
      }
      if (!this.loaded) return;
      if (!visible) {
        if (this.current === 'home') this.game.leaveHome();
        return;
      }
      this.game.start();
      // 回到前台：加载失败的分包、背景图（阳台夜景和兜底的日景都失败过时）再试一次，不用先去工作台再回家
      this.images.retryFailed(this.display);
      if (this.current === 'home') this.scenes.home.resume(this.now);
    });
    const frame = (t: number) => {
      this.now = t;
      if (!this.hidden) this.draw();
      this.display.requestFrame(frame);
    };
    this.display.requestFrame(frame);
    const minSplash = this.options.minSplashMs ?? 1500;
    await Promise.all([
      this.images.loadMain(this.display, (p) => (this.loadProgress = p)),
      minSplash > 0 ? new Promise((r) => setTimeout(r, minSplash)) : null,
    ]);
    this.loadProgress = 1;
    // 测试里 minSplashMs 为 0：不等进度动画
    if (minSplash > 0) await this.finishLoading();
    // 新封面：停在「翻开日记」按钮上，点了才进游戏
    if (this.options.coverTap ?? minSplash > 0) await new Promise<void>((resolve) => (this.coverEnter = resolve));
    this.coverPrivacy = false;
    this.privacyCache = null;
    // 封面的背景和标题只在启动时用：进了游戏就放掉（两张约 10 MB 解码内存），之后也不再加载（PR #59 审查）
    this.images.release([COVER_BG, COVER_TITLE]);
    // 新玩家点了「翻开日记」进游戏；从这里开始看教程走到了哪一步（不在漏斗里的设备一直不看）
    if (funnel) {
      this.trackTutorialOnce('enter');
      this.tutorialSeen = tutorialStep(this.game.state);
    }
    this.loaded = true;
    this.prepareAlbum();
    // 新手第一步是在家里见小橘：一进游戏就在家
    if (tutorialStep(this.game.state) === 'meet') {
      this.current = 'home';
      this.audio?.setMusic('home');
    }
    this.scenes[this.current].enter?.(this.now);
    // 分包在后台下载，不等它：新手教程只用主包的图
    void this.images.loadSubpackages(this.display);
  }

  /* ---------- SceneContext ---------- */

  get audio(): IAudio | undefined { return this.options.audio; }
  /** 日记徽章：纪念日要等纪念卡弹过才出现 */
  get milestones(): readonly MilestoneId[] {
    // 纪念日只看「弹过」的记录：日期回拨后按天数已经不算达成，领过的徽章也照样保留
    const days = DAY_MILESTONES.map((m) => m.id).filter((id) => this.seenDays.includes(id));
    return [...this.reached.filter((id) => !isDayMilestone(id)), ...days];
  }

  go(scene: SceneName): void {
    if (scene === this.current) return;
    // 离开家：从这时起算玩家离开了多久（小橘可能趁这时溜出门）
    if (this.current === 'home') this.game.leaveHome();
    this.images.retryFailed(this.display);
    this.previous = this.current;
    this.current = scene;
    if (scene !== 'diary') this.audio?.setMusic(scene);
    this.audio?.playSound('tap');
    this.scenes[scene].enter?.(this.now);
  }

  back(): void {
    this.go(this.previous === 'diary' ? 'workshop' : this.previous);
  }

  /** 相同提示只保留最新文案，其他提示按顺序显示。 */
  toast(message: string, key = message, stillValid?: () => boolean): void {
    const existing = this.toasts.find((toast) => toast.key === key);
    if (!existing) {
      this.toasts.push({ key, text: message, start: null, stillValid });
      return;
    }
    existing.text = message;
    existing.stillValid = stillValid;
    // 只有这一条时才延长停留时间，保留淡入进度。
    if (this.toasts.length === 1 && this.milestoneQueue.length === 0 && existing.start !== null) {
      existing.start = Math.max(existing.start, this.now - TOAST_FADE_IN_MS);
    }
  }

  showPhoto(id: string): void {
    this.photo = { id, start: this.now, fresh: false };
    this.audio?.playSound('tap');
  }

  track(event: AnalyticsEvent, props: Record<string, unknown>): void {
    this.options.analytics?.track(event, props);
  }

  resetGame(): void {
    this.game.resetProgress();
    // 「错过的入口」按这一局游戏去重：重新开始后是新存档，旧记录清掉（同一份存档重启游戏后会重新记，按会话统计）
    this.unreadyNoted.clear();
    this.laterOffer = null;
    this.photoQueue = [];
    this.photo = null;
    this.milestone = null;
    this.milestoneQueue = [];
    this.festivalCard = null;
    this.festivalCardQueue = [];
    this.seenStore.clear();
    this.seenDays = [];
    // 推荐提示一辈子只弹一次，重新开始不清；从新存档重新计门槛
    this.recommendBase = this.recommendStats();
    this.recommendPending = false;
    this.reached = milestonesReached(this.game.state, this.game.time);
    this.lastOfflineNote = null;
    this.toasts = [];
    this.previous = 'workshop';
    // 新手教程从在家里见小橘开始
    this.current = 'home';
    this.audio?.setMusic('home');
    for (const scene of Object.values(this.scenes)) scene.reset?.();
    this.scenes.home.enter?.(this.now);
    this.toast('已经重新开始，先和小橘打个招呼吧');
  }

  get overlayOpen(): boolean {
    return !!this.adSheet || !!this.photo || !!this.milestone || !!this.festivalCard
      || this.photoQueue.length > 0 || this.milestoneQueue.length > 0 || this.festivalCardQueue.length > 0;
  }

  get canShare(): boolean {
    return !!this.options.share?.available;
  }

  get offlineNote(): string | null {
    const note = this.lastOfflineNote;
    if (!note) return null;
    // 微信可能在跨天后的第一帧之前读取分享标题，此时也要丢弃过期纸条。
    const today = dayKeyOf(this.game.time);
    if (today > note.dayKey) this.lastOfflineNote = null;
    return today === note.dayKey ? note.text : null;
  }

  /** 能「存成明信片」：平台提供了存图（浏览器里是下载图片），不要求能分享 */
  get canSavePostcard(): boolean {
    return typeof this.options.share?.saveToAlbum === 'function';
  }

  offerAdLater(offer: AdOffer, context: { customer?: string }, delayMs: number): void {
    // 已经有一个在等着弹（连着交了两单）：先交的那单优先，后来的不挤掉它（之后照频控间隔走）
    if (this.laterOffer) return;
    this.laterOffer = { offer, context, at: this.now + delayMs };
  }

  /** 到时间、手指不在屏幕上、没有别的卡片挡着时弹出；弹之前再按频控判断一次 */
  private pumpLaterOffer(): void {
    const later = this.laterOffer;
    if (!later || this.now < later.at || this.finger !== null) return;
    if (this.adSheet || this.photo || this.milestone || this.festivalCard) return;
    // 工作台正开着顾客小故事（刚交满节点弹的，或从订单详情翻看的）：等它关掉，再按频控判断（PR #55 审查）
    if (this.scenes[this.current].holdsOffers?.()) return;
    this.laterOffer = null;
    if (this.game.offerStillAllowed(later.offer)) this.offerAd(later.offer, later.context);
  }

  /**
   * 现在能不能弹这个广告入口。传了 offer 时：只因为广告还没加载好才弹不出来，记一次 ad_unready
   * （同一个入口只记一次：没体力时连点生成器不会重复记）
   */
  canOfferAd(slot: AdSlot, offer?: AdOffer): boolean {
    if (this.adSheet || this.photo || this.milestone || this.festivalCard) return false;
    const ready = !!this.options.ads?.isReady(slot);
    if (!ready && offer && this.options.ads) {
      // 材料补给：和真实入口一样，同一张订单的同一条合成链只算一个机会（「订单号 + 合成链」，PR #60 复审：
      // 同一张订单要小布球和流苏逗猫棒时，目标在两者之间换也只记一次）；弹不出时临时目标编号会被下一个机会复用，所以不按编号认。
      // 玩家自己选的目标没有订单号，按目标编号认。同一个机会连点只记一次
      const key = offer.slot === 'material'
        ? (offer.orderId ? `material:${offer.orderId}:${parseItem(offer.target).chain}` : `material:t${offer.targetId}`)
        : `wage:${offer.orderId}`;
      if (!this.unreadyNoted.has(key)) {
        this.unreadyNoted.add(key);
        this.options.analytics?.track('ad_unready', { slot });
      }
    }
    return ready;
  }

  offerAd(offer: AdOffer, context: { customer?: string } = {}): boolean {
    if (!this.canOfferAd(offer.slot, offer)) return false;
    // 手势进行中弹出（体力用完时按下生成器）：通知场景这次手势取消了，拖着的东西放回去、按钮松开
    if (this.finger !== null && !this.swallow) {
      this.scenes[this.current].touch('cancel', this.lastTouch, this.now);
      this.swallow = true;
    }
    this.game.offerShown(offer);
    this.adSheet = {
      offer, start: this.now, playing: false,
      hungry: isHungry(this.game.state.cats[PRIMARY_CAT]),
      customer: context.customer, coinsAfterWage: this.game.state.coins,
    };
    this.audio?.playSound('tap');
    return true;
  }

  /**
   * 小单奖金是靠「看完正好够买收藏的家具」给的：价格变了这个说法就不成立，收起入口（不播放、不占次数），说明原因。
   * 收起了返回 true
   */
  private dropStaleWageSheet(sheet: AdSheet): boolean {
    const reason = this.game.wageOfferInvalidReason(sheet.offer);
    if (!reason) return false;
    if (this.adSheet === sheet) this.adSheet = null;
    const o = sheet.offer;
    const name = o.slot === 'wage' && o.furniture ? furnitureDef(o.furniture).name : '想买的家具';
    this.toast(reason === 'affordable'
      ? `夜间特价开始了，现在的金币已经够买${name}，这次的奖金入口先收起来了`
      : '夜间特价已经结束，这次的奖金入口先收起来了');
    return true;
  }

  /** 看广告：先写 pending → 暂停音乐 → 播放 → 恢复音乐 → 看完发奖或取消（app/adFlow.ts） */
  private async playAd(sheet: AdSheet): Promise<void> {
    const ads = this.options.ads;
    if (!ads || sheet.playing) return;
    // 小单奖金是靠「看完正好够买收藏的家具」给的：弹窗开着跨过零点、特价结束了，看完也不够买，就收起入口（不占次数）
    if (this.dropStaleWageSheet(sheet)) return;
    sheet.playing = true;
    let result: AdFlowResult;
    try {
      result = await watchAd(this.game, ads, this.audio ?? SILENT_AUDIO, sheet.offer);
    } catch {
      result = 'unavailable';
    }
    if (this.adSheet === sheet) this.adSheet = null;
    const o = sheet.offer;
    if (result === 'granted') {
      if (o.slot === 'material') {
        const full = this.game.state.board.pending.length > 0;
        this.toast(`领到 ${o.count} 个${itemName(o.item)}${full ? '，棋盘满了的放进了待领取' : ''}`);
      } else this.toast(`又领到 ${o.amount} 金币`);
      this.audio?.playSound(o.slot === 'wage' ? 'coins' : 'place');
    } else if (result === 'closed') this.toast('没有看完，这次没有奖励');
    else this.toast('暂时没有广告，稍后再试');
  }

  private touchAdSheet(phase: TouchPhase, p: Point): void {
    const sheet = this.adSheet;
    if (!sheet || sheet.playing) return;
    const L = adSheetLayout(this.display);
    const at = inside(p, L.watch, 4) ? 'watch' : inside(p, L.skip, 4) ? 'skip' : null;
    if (phase === 'start') {
      // 刚弹出的一小会儿按下的不算（连点误触：弹窗出现前就按下去的那一下），按住到 0.3 秒后再松开也不算
      this.adPress = this.now - sheet.start < 300 ? null : at;
      return;
    }
    const pressed = this.adPress;
    this.adPress = null;
    // 按下和松开要在同一个按钮上：从「不看」滑到「看广告」松手不算
    if (phase !== 'end' || !pressed || pressed !== at) return;
    if (pressed === 'watch') {
      this.audio?.playSound('tap');
      void this.playAd(sheet);
    } else {
      this.audio?.playSound('tap');
      this.game.refuseAd(sheet.offer.slot);
      this.adSheet = null;
    }
  }

  recommendToFriends(): void {
    if (!this.canShare) return;
    const room = this.current === 'home' ? this.scenes.home.currentRoom : 'livingroom';
    this.options.share?.share({ ...this.homeCard(room, RECOMMEND_TITLE), title: RECOMMEND_TITLE });
    this.options.analytics?.track('share_recommend', {});
  }

  private recommendStats(): { photos: number; level: number } {
    const s = this.game.state;
    return { photos: new Set(s.diary.photos).size, level: s.cats[PRIMARY_CAT].level };
  }

  private homeCard(room: RoomId, fallbackTitle: string, featured?: FurnitureId): ShareCard {
    const note = this.offlineNote;
    const title = note ? noteShareTitle(note) : fallbackTitle;
    const light = this.game.sceneLight;
    const background = this.images.peekBackground(ROOMS[room].image, light);
    const cat = this.scenes.home.cardCatImage(room);
    // 小橘不在这个房间、只剩雪球时，雪球的立绘没下载完就不导出（不然是一张空房间）
    const xueqiuHere = this.scenes.home.xueqiuIn(room);
    const catsReady = cat !== undefined && !(cat === null && cardXueqiuImage(this.images, this.game.state, room, light, xueqiuHere) === undefined);
    if (featured && (!background || !catsReady || !this.images.get(`furn_${featured}`))) {
      const closeUp = this.photoImagePath(`photo_furn_${featured}`);
      if (closeUp) return { title, imageUrl: closeUp };
    }
    const image = this.loaded && background && catsReady
      ? this.options.share?.renderImage(CARD_W, CARD_H, (ctx) =>
        drawHomeCard(ctx, this.images, this.game.state, room, background, cat, light, featured, xueqiuHere))
      : null;
    return { title, imageUrl: image ?? FALLBACK_IMAGE };
  }

  shareHome(room: RoomId, featured?: FurnitureId): void {
    if (!this.canShare) return;
    this.options.share?.share(this.homeCard(room, '来看看我家小橘的小窝', featured));
    this.options.analytics?.track('share_room', {});
  }

  /** 打开节日卡（日记徽章、集章面板「重看圣诞卡」）；没拿到过的不开 */
  openFestivalCard(id: FestivalId): void {
    if (!this.game.state.festivalCards.includes(id)) return;
    this.festivalCardQueue = this.festivalCardQueue.filter((q) => q !== id);
    this.festivalCard = { id, start: this.now, reading: false };
    this.audio?.playSound('tap');
  }

  /** 节日卡的主图（节日照片）加载好了没有：没好时「发给好友」变灰，点了只提示，不发、不记（PR #70 审查） */
  private festivalCardReady(id: FestivalId): boolean {
    return !!this.images.get(festivalCardData(this.game.state, this.game.time, id).photo);
  }

  /** 节日卡「发给好友」：5:4 卡片，主图没加载好时先不发；导出失败用照片原图或兜底图。不发任何奖励 */
  private shareFestivalCard(id: FestivalId): void {
    const share = this.options.share;
    if (!share?.available) return;
    const data = festivalCardData(this.game.state, this.game.time, id);
    const img = this.images.get(data.photo);
    if (!img) {
      this.images.retryFailed(this.display);
      return this.toast('照片还在加载，稍等一下再发');
    }
    const image = share.renderImage(FESTIVAL_CARD_W, FESTIVAL_CARD_H, (ctx) => drawFestivalCard(ctx, img, data));
    share.share({ title: data.shareTitle, imageUrl: image ?? this.photoImagePath(data.photo) ?? FALLBACK_IMAGE });
    this.options.analytics?.track('festival_card_share', { festival: id });
  }

  /** 节日卡竖版存图（和「存成明信片」一起：微信版等备案后再打开） */
  private async saveFestivalCard(id: FestivalId): Promise<void> {
    const data = festivalCardData(this.game.state, this.game.time, id);
    const img = this.images.get(data.photo);
    if (!img) return this.toast('照片还在加载，稍等一下再存');
    await this.saveDrawn(FESTIVAL_POSTER_W, FESTIVAL_POSTER_H, (ctx) => drawFestivalPoster(ctx, img, data), '圣诞卡');
  }

  private touchFestivalCard(phase: TouchPhase, p: Point): void {
    const view = this.festivalCard;
    if (!view) return;
    const at = festivalCardHit(p, festivalCardLayout(this.display, this.canShare, this.canSavePostcard));
    if (phase === 'start') {
      this.festivalCardPress = this.now - view.start < 300 ? null : at;
      return;
    }
    const pressed = this.festivalCardPress;
    this.festivalCardPress = null;
    if (phase !== 'end' || !pressed || pressed !== at) return;
    if (at === 'keep' || at === 'outside') {
      this.festivalCard = null;
      this.audio?.playSound('tap');
    } else if (at === 'read') {
      // 点卡面（或小屏上的「读信 ›」）：在卡面和大字读信之间切换
      this.festivalCard = { ...view, reading: !view.reading };
      this.audio?.playSound('tap');
    } else if (at === 'share') this.shareFestivalCard(view.id);
    else if (at === 'save') void this.saveFestivalCard(view.id);
  }

  openMilestone(id: MilestoneId, fresh = false): void {
    if (!this.milestones.includes(id)) return;
    this.milestoneQueue = this.milestoneQueue.filter((queued) => queued !== id);
    this.milestone = { id, start: this.now, date: new Date(), fresh, report: reportOnly(id) };
    if (fresh) this.audio?.playSound('photo');
  }

  /**
   * 点在纪念卡的哪里。按钮位置固定（按平台能不能分享排，不随立绘加载变化）；
   * 「分享」暂时不能用（成长立绘还没到）时算点在卡面上，不触发分享
   */
  private milestoneHit(p: Point, view: MilestoneCard): 'keep' | 'share' | 'report' | 'panel' | 'outside' {
    const { panel, keep, share, report } = view.report ? reportLayout(this.display, this.canShare)
      : milestoneLayout(this.display, this.canShare, hasReportLink(view.id));
    if (inside(p, keep, 3)) return 'keep';
    if (report && inside(p, report, 2)) return 'report';
    if (share && inside(p, share, 3)) return this.milestoneShareable(view) ? 'share' : 'panel';
    return inside(p, panel) ? 'panel' : 'outside';
  }

  /** 纪念卡现在能不能分享：成长卡两边的立绘都加载好才行，免得导出两只一样的小奶猫 */
  private milestoneShareable(view: MilestoneCard): boolean {
    return this.canShare && growthCardReady(this.images, view.id);
  }

  private shareMilestone(view: MilestoneCard): void {
    const share = this.options.share;
    if (!share?.available || !this.milestoneShareable(view)) return;
    if (view.report) {
      // 相伴月报：横版 5:4 发给好友（存成海报等备案通过后再开）
      const days = reportDays(view.id);
      const image = share.renderImage(REPORT_SHARE.w, REPORT_SHARE.h, (ctx) =>
        drawCompanionReport(ctx, this.images, this.game.state, days, view.date, REPORT_SHARE.w, REPORT_SHARE.h));
      const daysNow = daysTogether(this.game.state.createdAt, this.game.time);
      share.share({ title: reportShareTitle(companionReport(this.game.state, days), daysNow), imageUrl: image ?? FALLBACK_IMAGE });
      this.options.analytics?.track('share_report', { days });
      return;
    }
    const image = share.renderImage(CARD_W, CARD_H, (ctx) =>
      drawMilestoneCard(ctx, this.images, this.game.state, view.id, view.date, { x: 0, y: 0, w: CARD_W, h: CARD_H }));
    share.share({ title: MILESTONE_CARDS[view.id].shareTitle, imageUrl: image ?? FALLBACK_IMAGE });
    this.options.analytics?.track('share_milestone', {});
  }

  /**
   * 分享用的照片路径：图片所在的包已经下载好就给包里的原图路径（珍藏照片还在解码、画面显示「加载中」时也一样），
   * 分包还没下载时返回 undefined，微信截当前画面
   */
  private photoImagePath(id: string): string | undefined {
    const spec = ASSETS.find((a) => a.key === id);
    if (!spec) return undefined;
    const ready = this.images.get(id) || spec.pkg === 'main' || this.images.packageStatus(spec.pkg) === 'ready';
    return ready ? assetPath(spec) : undefined;
  }

  /** 分享一张照片：标题带照片名，图片用照片本身（照片分包还没下载完时不带图，微信截当前画面） */
  private sharePhoto(id: string): void {
    const share = this.options.share;
    if (!share) return;
    const photo = photoDef(id);
    if (!photo && !albumPhoto(id) && !festivalPhoto(id)) return;
    if (photo?.trigger.kind === 'firstFurniture') {
      const id = photo.trigger.furniture;
      // 晒家具：按它现在摆在哪个房间取景（收在仓库里就用默认房间）
      return this.shareHome(placementOf(this.game.state, id)?.room ?? furnitureDef(id).room, id);
    }
    // 其余照片：5:4 拍立得卡片；照片还没加载好或导出失败时用照片原图（分包没下载就不带图）
    const meta = postcardMeta(this.game.state, id);
    const img = this.images.get(id);
    const card = img ? share.renderImage(SHARE_W, SHARE_H, (ctx) => drawPostcardShare(ctx, img, meta)) : null;
    share.share({ title: postcardShareTitle(meta), imageUrl: card ?? this.photoImagePath(id) });
    this.options.analytics?.track('share_photo', {});
  }

  private savingPostcard = false;

  /** 存成 3:4 明信片到相册；结果用暖色纸条提示，拒绝权限时不弹窗、不跳设置 */
  /** 晒藏宝盒：5:4 卡片发给好友（导出失败就不带图），不发任何奖励 */
  shareTreasures(): void {
    const share = this.options.share;
    if (!share) return;
    const state = this.game.state;
    const image = share.renderImage(BOARD_SHARE.w, BOARD_SHARE.h, (ctx) => drawTreasureBoard(ctx, this.images, state, this.game.time, BOARD_SHARE.w, BOARD_SHARE.h));
    share.share({ title: boardShareTitle(state), imageUrl: image ?? undefined });
    this.options.analytics?.track('share_treasures', {});
  }

  shareAdoption(): void {
    const share = this.options.share;
    if (!share) return;
    // 雪球的立绘在 second_cat 分包：弱网还没下载完就先不分享，免得发出去一张白色轮廓占位图
    if (!adoptionShareReady(this.images)) return;
    const image = share.renderImage(BOARD_SHARE.w, BOARD_SHARE.h, (ctx) => drawAdoptionShare(ctx, this.images, BOARD_SHARE.w, BOARD_SHARE.h));
    share.share({ title: ADOPTION_CARD.title, imageUrl: image ?? undefined });
    this.options.analytics?.track('share_adoption', {});
  }

  /** 存藏宝盒海报（3:4）到相册 */
  async saveTreasures(): Promise<void> {
    const state = this.game.state;
    await this.saveDrawn(BOARD_POSTER.w, BOARD_POSTER.h, (ctx) => drawTreasureBoard(ctx, this.images, state, this.game.time, BOARD_POSTER.w, BOARD_POSTER.h), '藏宝盒海报');
  }

  /** 画一张图存到相册；结果用暖色纸条提示，拒绝权限时不弹窗、不跳设置 */
  private async saveDrawn(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, name: string): Promise<boolean> {
    const share = this.options.share;
    if (!share?.saveToAlbum || this.savingPostcard) return false;
    const path = share.renderImage(w, h, draw);
    if (!path) {
      this.toast(`${name}没做成，稍后再试试`);
      return false;
    }
    this.savingPostcard = true;
    let result: SaveAlbumResult = 'failed';
    try {
      result = await share.saveToAlbum(path);
    } catch {
      result = 'failed';
    } finally {
      this.savingPostcard = false;
    }
    if (result === 'saved') this.toast(`${name}已保存，可以发给朋友晒晒啦`);
    else if (result === 'denied') this.toast('没有相册权限，下次想存图时可以在右上角设置里打开哦');
    else this.toast(`${name}没存成功，稍后再试试`);
    return result === 'saved';
  }

  private async savePostcard(id: string): Promise<void> {
    if (!this.options.share?.saveToAlbum || this.savingPostcard) return;
    const img = this.images.get(id);
    if (!img) return this.toast('照片还在加载，稍等一下再存');
    const meta = postcardMeta(this.game.state, id);
    if (await this.saveDrawn(POSTER_W, POSTER_H, (ctx) => drawPostcardPoster(ctx, img, meta), '明信片')) {
      this.options.analytics?.track('save_postcard', {});
    }
  }

  /* ---------- 帧 ---------- */

  private draw(): void {
    if (!this.loaded) return this.drawLoading();
    this.game.refreshDay();
    const scene = this.scenes[this.current];
    scene.draw(this.display.ctx, this.now);
    this.trackTutorial();

    this.pumpCards(scene);
    this.pumpLaterOffer();
    // 老存档升级补发的老朋友心意红包（金币已经到账）：教程结束后提示一次
    if (!this.game.state.tutorialActive && this.game.state.orders.storyBackpay > 0) {
      this.toast(`街坊们补上了老朋友心意红包 +${this.game.takeStoryBackpay()} 金币`);
    }
    // 小单奖金弹窗开着时价格变了（22 点特价开始已经够买、零点特价结束看完也不够）：不等玩家点，直接收起
    if (this.adSheet && !this.adSheet.playing) this.dropStaleWageSheet(this.adSheet);
    if (this.adSheet) drawAdSheet(this.display.ctx, this, this.adSheet);
    else if (this.photo) this.drawPhoto(this.photo);
    else if (this.festivalCard) drawFestivalCardOverlay(this, this.festivalCard, this.now, this.canSavePostcard, this.festivalCardReady(this.festivalCard.id));
    else if (this.milestone) drawMilestoneOverlay(this, this.milestone, this.now, this.milestoneShareable(this.milestone));
    else {
      const target = this.tutorialTarget();
      if (target) this.drawTutorial(target);
    }
    this.drawToast();
    if (this.saver.saveFailed) this.drawBanner();
  }

  /** 新照片排队弹出：等场景里的动画（小橘在玩）播完再出现 */
  private pumpCards(scene: Scene): void {
    // 广告入口开着时，新照片、纪念卡先排队
    if (this.photo || this.milestone || this.adSheet || this.festivalCard) return;
    // 拍到照片后还没点「收进日记」就退出了游戏：重新进来时再弹一次
    if (this.photoQueue.length === 0 && tutorialStep(this.game.state) === 'finish') {
      this.photoQueue.push(TUTORIAL_PHOTO);
    }
    if (scene.busy?.(this.now)) return;
    const photo = this.photoQueue.shift();
    if (photo) {
      this.photo = { id: photo, start: this.now, fresh: true };
      // 梦幻照片第一次拍到用更隆重的音效
      this.audio?.playSound(albumPhoto(photo)?.tier === 'dream' ? 'levelUp' : 'photo');
    } else if (this.festivalCardQueue.length > 0) {
      // 节日卡：同一次领奖的照片收好以后接着弹（不等提示纸条；手指按着时等抬手）
      if (this.finger === null) this.openFestivalCard(this.festivalCardQueue[0]!);
    } else if (this.toasts.length === 0 && this.milestoneQueue.length > 0) {
      this.openMilestone(this.milestoneQueue[0]!, true);
    } else if (this.toasts.length === 0 && this.current === 'home' && !this.game.state.tutorialActive) {
      if (!this.openDayMilestone()) this.openRecommend();
    }
  }

  /**
   * 情绪高点之后、回到家里没有别的卡片和提示时，温柔提示一次推荐给好友（不能分享的环境不提示）。
   * 家具店或设置开着时先不弹、也不记，等面板关了、纸条真能看到时再弹出并记下。
   */
  private openRecommend(): void {
    if (!this.recommendPending || this.scenes.home.sheetOpen) return;
    this.recommendPending = false;
    if (!this.canShare || this.recommendShown || this.flags.has(RECOMMEND_FLAG)) return;
    this.recommendShown = true;
    this.flags.set(RECOMMEND_FLAG);
    this.scenes.home.showRecommend();
  }

  /**
   * 纪念日卡不提前排队：只在人在家里、没有提示和别的卡片挡着时才弹，弹出的同时才记为看过。
   * 小纸条还在显示时退出游戏或回工作台，下次进家照样会弹。
   * 跨过多个节点只弹最高的一张，其余一起记为看过。
   */
  private openDayMilestone(): boolean {
    const now = this.game.time;
    const next = nextDayMilestone(this.game.state, now, this.seenDays);
    // 没有要弹的、但已看列表变了（老玩家看过百日卡，新加的两个月直接记为看过）：静默记下，日记里就有「60天」徽章（PR #58 审查）
    if (!next.show) {
      if (next.seen.length !== this.seenDays.length || next.seen.some((id) => !this.seenDays.includes(id))) {
        this.seenDays = next.seen;
        this.seenStore.save(next.seen);
      }
      return false;
    }
    this.seenDays = next.seen;
    this.seenStore.save(next.seen);
    this.reached = milestonesReached(this.game.state, now);
    this.openMilestone(next.show, true);
    return true;
  }

  private tutorialTarget(): TutorialTarget | null {
    const step = tutorialStep(this.game.state);
    if (step === 'done' || step === 'finish') return null;
    return this.scenes[this.current].tutorialTarget?.(step, this.now) ?? null;
  }

  /**
   * 启动加载页（overlays/loading.ts）：进度平滑地追上实际进度（差一点点时直接到 1，5 个爪印全亮）；
   * 加载完成后（finishLoading）匀速走满再进游戏。小橘加载到了再淡入
   */
  private drawLoading(): void {
    const finish = this.finish;
    if (finish) {
      finish.start ??= this.now;
      this.shownProgress = Math.min(1, finish.from + (this.now - finish.start) / FINISH_MS);
    } else {
      this.shownProgress += (this.loadProgress - this.shownProgress) * 0.2;
      if (this.loadProgress - this.shownProgress < 0.005) this.shownProgress = this.loadProgress;
    }
    drawLoading(this.display.ctx, this.display, {
      progress: this.shownProgress, ready: !!this.coverEnter, pressed: this.coverPress === 'button' && !!this.coverEnter,
      privacy: this.coverPrivacy ? { layout: this.privacyLayout(), scroll: this.privacyScroll } : null,
      bg: this.images.get(COVER_BG), title: this.images.get(COVER_TITLE), now: this.now,
    });
    this.lastLoadingFrameAt = Date.now();
    // 100% 这一帧已经画出来了，下一帧进游戏
    if (finish && this.shownProgress >= 1) finish.done();
  }

  /**
   * 加载完了：画面上的进度还没到 100% 就用最多 FINISH_MS 走满，画出 100% 那一帧（数字和 5 个爪印都到头）再进游戏。
   * 前台偶尔掉几帧也照样等这一帧；只有超过 STALL_MS 一帧都没画（切到后台不画了）才不等，免得卡在加载页
   */
  private async finishLoading(): Promise<void> {
    const from = this.shownProgress;
    if (from >= 1) return;
    await new Promise<void>((resolve) => {
      this.finish = { from, start: null, done: resolve };
      this.lastLoadingFrameAt = Date.now();
      const check = setInterval(() => {
        if (!this.finish) return clearInterval(check);
        if (Date.now() - this.lastLoadingFrameAt > STALL_MS) resolve();
      }, 100);
    });
    this.finish = null;
  }

  private drawTutorial(t: TutorialTarget): void {
    const { ctx, width: W, height: H } = this.display;
    const hole = { x: t.rect.x - 6, y: t.rect.y - 6, w: t.rect.w + 12, h: t.rect.h + 12 };

    // 四周压暗，只露出要点的地方。不用 evenodd 挖洞，兼容旧基础库
    ctx.fillStyle = 'rgba(40, 25, 15, 0.42)';
    ctx.fillRect(0, 0, W, hole.y);
    ctx.fillRect(0, hole.y + hole.h, W, H - hole.y - hole.h);
    ctx.fillRect(0, hole.y, hole.x, hole.h);
    ctx.fillRect(hole.x + hole.w, hole.y, W - hole.x - hole.w, hole.h);

    // 呼吸的高亮框
    const k = (this.now % 1400) / 1400;
    const grow = 2 + k * 8;
    ctx.beginPath();
    roundRectPath(ctx, { x: hole.x - grow, y: hole.y - grow, w: hole.w + grow * 2, h: hole.h + grow * 2 }, 14);
    ctx.strokeStyle = `rgba(255, 220, 150, ${1 - k})`;
    ctx.lineWidth = 3;
    ctx.stroke();

    if (t.drag) this.drawDragHint(t.drag[0], t.drag[1]);
    else this.drawTapHint(t.rect);

    // 说明文字放在安全区下方
    ctx.font = `600 15px sans-serif`;
    const w = Math.min(W - 40, ctx.measureText(t.text).width + 40);
    const bubble = { x: (W - w) / 2, y: topStack(this.display).bubble, w, h: BUBBLE_HEIGHT };
    // 挡住要点的地方时挪到它下面
    if (overlaps(bubble, hole)) bubble.y = hole.y + hole.h + 16;
    card(ctx, bubble, 21);
    text(ctx, t.text, W / 2, bubble.y + 21, { size: 15, bold: true });
  }

  /** 圆点靠近目标右下角，整个圆点都落在可点击区域内。 */
  private drawTapHint(r: Rect): void {
    const { ctx } = this.display;
    const k = (this.now % 1100) / 1100;
    const press = k < 0.3 ? 1 - k / 0.3 : 0;
    const radius = 10;
    const inset = radius + 2; // 给描边留出空间
    const x = r.x + r.w - inset;
    const y = r.y + r.h - inset - press * 4;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = COLORS.orange;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  /** 拖动提示：圆点从 a 移到 b，循环播放 */
  private drawDragHint(a: Point, b: Point): void {
    const { ctx } = this.display;
    const k = (this.now % 1800) / 1800;
    const t = easeInOut(clamp01((k - 0.15) / 0.6));
    const alpha = k > 0.85 ? (1 - k) / 0.15 : 1;
    const p = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.6 * alpha})`;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.92 * alpha})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(232, 137, 74, ${alpha})`;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  /**
   * 延后的分包：珍藏相册开放了（原来那本集齐）才下载 album；小橘 3 级起（快长成少年猫）才预下载 growth，
   * 低等级玩家先下日记照片
   */
  private prepareAlbum(): void {
    if (albumOpen(this.game.state)) this.images.enablePackage(this.display, 'album');
    if (this.game.state.cats[PRIMARY_CAT].level >= CAT_STAGE_LEVELS.junior - 1) this.images.enablePackage(this.display, 'growth');
    // 雪球 7 级起在门口出现：6 级就开始下载；已经住进来的（老存档、换机）也要
    if (this.game.state.cats[PRIMARY_CAT].level >= balance().adoption.minLevel - 1 || this.game.state.cats.xueqiu) {
      this.images.enablePackage(this.display, 'second_cat');
    }
    // 阳台和主题家具 8 级开放：7 级就开始下载
    if (this.game.state.cats[PRIMARY_CAT].level >= themeUnlockLevel() - 1) this.images.enablePackage(this.display, 'themes');
  }

  /** 照片卡片已经完全出现，可以点按钮了 */
  private photoReady(p: PhotoCard): boolean {
    if (!p.fresh) return true;
    const delay = albumPhoto(p.id)?.tier === 'dream' ? DREAM_INTRO_MS : 250;
    return this.now >= p.start + delay + 380;
  }

  private photoLayout(p: PhotoCard) {
    const { width: W, height: H, safeArea } = this.display;
    const def = photoDef(p.id);
    const album = albumPhoto(p.id);
    const showBadge = (def !== undefined && isRarePhoto(def)) || !!album;
    const badgeSpace = showBadge ? 24 : 0;
    const buttons = 1 + (this.canShare ? 1 : 0) + (this.canSavePostcard ? 1 : 0);
    // 三个按钮时卡片放宽一点，320 宽上「存成明信片」也放得下
    const w = buttons === 3 ? Math.min(W - 24, 360) : Math.min(W * 0.84, 360);
    // 从照片底部往下依次排（相对照片底边）：标题中心 26（有角标再 +24）→ 新照片的一行说明 22 →
    // 两行留白日记（每行 18）→ 日期中心 → 按钮。卡片高度由最后的按钮决定，日期不会被按钮盖住
    const subH = p.fresh ? 22 : 0;
    const titleOff = 26 + badgeSpace;
    const captionOff = titleOff + 18 + subH;
    const dateOff = captionOff + 2 * 18 + 12;
    const buttonOff = dateOff + 6 + 14;
    const detailsH = 12 + buttonOff + 44 + 16;
    const inset = Math.max(12, safeArea.top, safeArea.bottom);
    const imgH = Math.max(1, Math.min((w - 24) * 0.75, H - 2 * inset - detailsH));
    const imgW = imgH / 0.75;
    const h = imgH + detailsH;
    const r = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    const img = { x: (W - imgW) / 2, y: r.y + 12, w: imgW, h: imgH };
    const base = img.y + img.h;
    const by = base + buttonOff;
    // 按钮一排：「发给好友 / 晒晒我家」「存成明信片」、主按钮在最右；只有主按钮时居中
    const gap = 8;
    const bw = (w - 32 - gap * (buttons - 1)) / buttons;
    const slot = (i: number) => ({ x: r.x + 16 + i * (bw + gap), y: by, w: bw, h: 44 });
    const titleY = base + titleOff;
    return {
      card: r,
      img,
      title: def?.title ?? album?.title ?? festivalPhoto(p.id)?.title ?? '',
      tier: album?.tier ?? null,
      shareLabel: def?.trigger.kind === 'firstFurniture' ? '晒晒我家' : '发给好友',
      titleY,
      subY: titleY + 22,
      captionY: base + captionOff,
      dateY: base + dateOff,
      badge: showBadge ? { x: W / 2 - (album ? 48 : 44), y: img.y + img.h + 10, w: album ? 96 : 88, h: 20 } : null,
      button: buttons === 1 ? { x: W / 2 - 80, y: by, w: 160, h: 44 } : slot(buttons - 1),
      share: this.canShare ? slot(0) : null,
      save: this.canSavePostcard ? slot(this.canShare ? 1 : 0) : null,
    };
  }

  /** 点在照片卡的哪个按钮上；卡面其他地方算 outside（重看时点空白处关闭） */
  private photoHit(p: Point, card: PhotoCard): 'button' | 'share' | 'save' | 'outside' {
    const { button, share, save } = this.photoLayout(card);
    if (inside(p, button, 4)) return 'button';
    if (share && inside(p, share, 4)) return 'share';
    if (save && inside(p, save, 4)) return 'save';
    return 'outside';
  }

  private drawPhoto(p: PhotoCard): void {
    const { ctx, width: W, height: H } = this.display;
    const L = this.photoLayout(p);
    const age = this.now - p.start;
    const intro = p.fresh && L.tier === 'dream';
    const delay = intro ? DREAM_INTRO_MS : p.fresh ? 250 : 0;
    const appear = progress(this.now, p.start + delay, 380);

    if (intro) drawDreamIntro(ctx, W, H, age);
    else {
      ctx.fillStyle = `rgba(40, 25, 15, ${0.55 * clamp01(age / 250)})`;
      ctx.fillRect(0, 0, W, H);
    }

    if (appear > 0) {
      const s = lerp(0.85, 1, easeOutBack(appear));
      ctx.save();
      ctx.globalAlpha = clamp01(appear * 2);
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      ctx.rotate((1 - appear) * -0.06);
      ctx.translate(-W / 2, -H / 2);
      card(ctx, L.card, 6, '#ffffff');
      // 珍藏相册和「雪球与小橘」的照片不随分包一起解码，看到哪张加载哪张
      const img = L.tier || isExtraPhoto(p.id) ? this.images.ensure(this.display, p.id) : this.images.get(p.id);
      if (img) drawCover(ctx, img, L.img);
      else {
        // 照片分包还在下载：先画占位，下载好后下一帧自动换成照片
        fillRound(ctx, L.img, 2, '#f1d9bb');
        text(ctx, '照片加载中…', W / 2, L.img.y + L.img.h / 2, { size: 13, color: COLORS.inkSoft });
      }
      // 珍藏照片的动效：日记里重看也播
      if (L.tier) drawAlbumFrame(ctx, L.tier, L.img, this.now - p.start);
      if (L.badge && L.tier) {
        fillRound(ctx, L.badge, 10, TIER_COLORS[L.tier]);
        const t = albumTier(L.tier);
        text(ctx, `${t.stars} ${t.name}`, W / 2, L.badge.y + L.badge.h / 2, { size: 12, bold: true, color: '#fff' });
      } else if (L.badge) {
        fillRound(ctx, L.badge, 10, COLORS.gold);
        text(ctx, '✦ 稀有瞬间', W / 2, L.badge.y + L.badge.h / 2, { size: 12, bold: true, color: COLORS.ink });
      }
      text(ctx, L.title, W / 2, L.titleY, { size: 18, bold: true });
      if (p.fresh) {
        const sub = L.tier === 'dream' ? '小橘做了一个美梦' : L.tier === 'season' ? '很少有人拍到这一幕'
          : L.tier ? '珍藏相册新的一页' : L.badge ? '很少有人拍到这一幕' : isExtraPhoto(p.id) ? '雪球与小橘新的一页'
          : festivalPhoto(p.id) ? '节日限定的一页' : '新的一页日记';
        text(ctx, sub, W / 2, L.subY, { size: 12, color: COLORS.inkSoft });
      }
      // 留白日记（最多两行）和第一次拍到的日期
      const meta = postcardMeta(this.game.state, p.id);
      wrapText(ctx, meta.caption, L.card.w - 32, { size: 13 }).slice(0, 2)
        .forEach((line, i) => text(ctx, line, W / 2, L.captionY + 9 + i * 18, { size: 13, color: '#6b5649' }));
      text(ctx, meta.dateLine, W / 2, L.dateY, { size: 11, color: '#9b8577' });
      pillButton(ctx, L.button, p.fresh ? (L.tier ? '收进相册' : '收进日记') : '关闭');
      if (L.share) pillButton(ctx, L.share, L.shareLabel, false);
      if (L.save) pillButton(ctx, L.save, '存成明信片', false);
      ctx.restore();
    }

    // 拍照的闪光（梦幻照片用金光开场代替）
    if (p.fresh && !intro && age < 300) {
      ctx.fillStyle = `rgba(255, 255, 255, ${1 - age / 300})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /**
   * 电脑上的快捷键：Esc 关掉最上面的东西（广告入口算「不看」、照片和纪念卡收下、场景里的面板关掉，
   * 日记里没有可关的就返回）；空格、回车点卡片的主按钮。手指（鼠标）按着时不响应
   */
  private onKey(key: string): void {
    if (this.hidden || this.finger !== null) return;
    const esc = key === 'Escape';
    const ok = key === 'Enter' || key === ' ';
    if (!esc && !ok) return;
    // 封面：Esc / 回车关掉隐私说明；回车、空格点「翻开日记」（加载好了才行）
    if (!this.loaded) {
      // 按键也是玩家的手势：和点屏幕一样先解锁音频，进游戏才有音乐和确认音（PR #59 审查）
      this.audio?.unlock('start');
      this.audio?.unlock('end');
      if (this.coverPrivacy) this.coverAction('close');
      else if (ok && this.coverEnter) this.coverAction('button');
      return;
    }
    const sheet = this.adSheet;
    if (sheet) {
      // 只有 Esc 能关掉广告入口（算「不看」）；回车不会帮玩家去看广告
      if (esc && !sheet.playing && this.now - sheet.start >= 300) {
        this.audio?.playSound('tap');
        this.game.refuseAd(sheet.offer.slot);
        this.adSheet = null;
      }
      return;
    }
    if (this.photo) {
      if (this.photoReady(this.photo)) this.closePhoto();
      return;
    }
    if (this.festivalCard) {
      // 回车、Esc 都是「收好」（不会替玩家点「发给好友」）；刚弹出 0.3 秒内不算
      if (this.now - this.festivalCard.start < 300) return;
      this.festivalCard = null;
      this.audio?.playSound('tap');
      return;
    }
    if (this.milestone) {
      // 和点按钮一样：刚弹出 0.3 秒内不算（防连按误触）
      if (this.now - this.milestone.start < 300) return;
      // 从纪念卡展开的月报：回车、Esc 和点「返回」一样回到纪念卡（PR #58 审查）；60 天只有月报，直接收好
      if (this.milestone.report && !reportOnly(this.milestone.id)) {
        this.milestone = { ...this.milestone, report: false };
        this.audio?.playSound('tap');
        return;
      }
      this.milestone = null;
      this.audio?.playSound('tap');
      return;
    }
    const scene = this.scenes[this.current];
    if (esc) {
      if (scene.escape?.(this.now)) return;
      if (this.current === 'diary') this.back();
      return;
    }
    scene.confirm?.(this.now);
  }

  /** 电脑上的鼠标滚轮：卡片、广告入口开着时不滚后面 */
  private onWheel(dy: number, p: Point): void {
    // 封面上的隐私说明放不下时，滚轮也能往下看
    if (!this.loaded && !this.hidden && this.coverPrivacy && this.finger === null) {
      this.privacyScroll = Math.max(0, Math.min(this.privacyLayout().maxScroll, this.privacyScroll + dy));
      return;
    }
    // 按着鼠标时不滚：按着一张照片滚一行再松手，会点开另一张
    if (!this.loaded || this.hidden || this.finger !== null || this.adSheet || this.photo || this.milestone || this.festivalCard) return;
    this.scenes[this.current].wheel?.(dy, p);
  }

  private closePhoto(): void {
    const p = this.photo;
    if (!p) return;
    this.photo = null;
    this.audio?.playSound('tap');
    if (p.fresh && tutorialStep(this.game.state) === 'finish' && p.id === TUTORIAL_PHOTO) {
      this.game.finishTutorial();
      this.toast('日记本开放啦，以后拍到的照片都收在这里');
    }
  }

  private drawToast(): void {
    let head = this.toasts[0];
    // 轮到显示时已经不成立的提示（例如猫已经喂饱了的位置提示）：跳过
    while (head && head.start === null && head.stillValid && !head.stillValid()) {
      this.toasts.shift();
      head = this.toasts[0];
    }
    if (!head) return;
    if (head.start === null) head.start = this.now;
    const age = this.now - head.start;
    if (age > TOAST_MS) {
      this.toasts.shift();
      return;
    }
    const { ctx, width: W } = this.display;
    const alpha = Math.min(1, age / TOAST_FADE_IN_MS, (TOAST_MS - age) / TOAST_FADE_OUT_MS);
    // 一行放不下时换行（窄屏上的心愿说明这类长提示），每多一行高 20
    const lines = wrapText(ctx, head.text, W - 40 - 36, { size: 14 });
    ctx.font = `14px ${FONT}`;
    const w = Math.min(W - 40, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 36);
    // 默认放在顶部说明文字下面：那里是背景的装饰区，不会挡住要点的东西
    const y = this.scenes[this.current].toastY?.() ?? topStack(this.display).toast;
    const r = { x: (W - w) / 2, y, w, h: 40 + (lines.length - 1) * 20 };
    ctx.save();
    ctx.globalAlpha = alpha;
    // 暖色纸条，和名片、工具栏同一套纸面
    fillRound(ctx, { ...r, y: r.y + 3 }, 20, COLORS.shadow);
    fillRound(ctx, r, 20, 'rgba(255, 250, 242, 0.97)');
    lines.forEach((line, i) => text(ctx, line, W / 2, r.y + 20 + i * 20, { size: 14, color: COLORS.ink }));
    ctx.restore();
  }

  private bannerRect(): Rect {
    const { width: W } = this.display;
    // 在教程说明和提示文字的下面，不互相遮挡
    return { x: 16, y: topStack(this.display).banner, w: W - 32, h: BANNER_HEIGHT };
  }

  private drawBanner(): void {
    const { ctx } = this.display;
    const r = this.bannerRect();
    fillRound(ctx, r, 12, 'rgba(120, 60, 40, 0.94)');
    const label = this.saver.staleTab ? '别的页面存了更新的进度，点这里刷新' : '进度没有保存成功，点这里重试';
    text(ctx, label, r.x + r.w / 2, r.y + r.h / 2, { size: 14, color: '#fff8ee' });
  }

  /* ---------- 新手漏斗 ---------- */

  /** 这一步在这台设备上报过没有：每步只报一次（中途退出再打开、重新开始都不重复报） */
  private trackTutorialOnce(step: string): void {
    const key = funnelKey(step);
    if (this.flags.has(key)) return;
    this.flags.set(key);
    this.options.analytics?.track('tutorial', { step });
  }

  /**
   * 新手教程往前走了几步就报几步「走完了」：见小橘（摸了它）、取料、合成、带回家、逗玩拍照、看完照片结束教程。
   * 一下跨过几步（例如一次合成直接做出小布球）时中间的也补上。
   * 只记走到过的最远一步：往回退（合成过头做成逗猫棒、玩具被玩掉）不降下来，再走回去也不补报之前就完成的步骤（PR #63 审查）
   */
  private trackTutorial(): void {
    if (this.tutorialSeen === null || this.tutorialSeen === 'done') return;
    const step = tutorialStep(this.game.state);
    const from = TUTORIAL_ORDER.indexOf(this.tutorialSeen);
    const to = TUTORIAL_ORDER.indexOf(step);
    if (to <= from) return;
    for (let i = from; i < to; i++) this.trackTutorialOnce(TUTORIAL_EVENT[TUTORIAL_ORDER[i]!]);
    this.tutorialSeen = step;
  }

  /* ---------- 触摸 ---------- */

  /** 隐私说明卡的排版（缓存，窗口或安全区变了才重算） */
  private privacyLayout(): PrivacyLayout {
    const d = this.display;
    const key = `${d.width}x${d.height}:${d.safeArea.top}:${d.safeArea.bottom}`;
    if (this.privacyCache?.key !== key) {
      this.privacyCache = { key, layout: privacyLayout(d.ctx, d) };
      this.privacyScroll = Math.min(this.privacyScroll, this.privacyCache.layout.maxScroll);
    }
    return this.privacyCache.layout;
  }

  /**
   * 封面上点在哪里：隐私说明卡开着时只有「知道了」、卡外面和正文区（拖动）；
   * 「翻开日记」只有按下时已经加载好才算按钮（PR #59 审查：按在进度条上、等出现按钮再松手不进游戏）
   */
  private coverHit(p: Point): 'button' | 'privacy' | 'close' | 'scroll' | null {
    if (this.coverPrivacy) {
      const P = this.privacyLayout();
      if (inside(p, P.close, 4) || !inside(p, P.box)) return 'close';
      return P.maxScroll > 0 && inside(p, P.text) ? 'scroll' : null;
    }
    const L = loadingLayout(this.display);
    // 先看落在看得见的按钮、入口里面的；都不在再分外围放大的热区（入口紧挨着按钮时，点入口下沿不会被按钮的热区抢走，PR #59 复审）
    if (this.coverEnter && inside(p, L.button)) return 'button';
    if (L.privacy && inside(p, L.privacy)) return 'privacy';
    if (this.coverEnter && inside(p, L.button, 6)) return 'button';
    if (L.privacy && inside(p, L.privacy, 8)) return 'privacy';
    return null;
  }

  /** 封面上的手指：按下和松开在同一处才算；「翻开日记」加载好了才能点 */
  private touchCover(phase: TouchPhase, touches: TouchPoint[]): void {
    const t = touches.find((x) => this.finger === null || x.id === this.finger);
    if (!t) return;
    const p = { x: t.x, y: t.y };
    if (phase === 'start') {
      if (this.finger !== null) return;
      this.audio?.unlock('start');
      this.finger = t.id;
      this.coverPress = this.coverHit(p);
      this.privacyDrag = this.coverPress === 'scroll' ? { y0: p.y, scroll0: this.privacyScroll, moved: false } : null;
      return;
    }
    if (t.id !== this.finger) return;
    if (phase === 'move') {
      // 隐私说明正文放不下：按住正文上下拖
      const drag = this.privacyDrag;
      if (drag) {
        if (Math.abs(p.y - drag.y0) > 4) drag.moved = true;
        this.privacyScroll = Math.max(0, Math.min(this.privacyLayout().maxScroll, drag.scroll0 - (p.y - drag.y0)));
      }
      return;
    }
    this.finger = null;
    const pressed = this.coverPress;
    this.coverPress = null;
    this.privacyDrag = null;
    if (phase !== 'end') return;
    this.audio?.unlock('end');
    if (!pressed || pressed === 'scroll' || this.coverHit(p) !== pressed) return;
    this.coverAction(pressed);
  }

  private coverAction(action: 'button' | 'privacy' | 'close'): void {
    if (action === 'privacy') {
      this.coverPrivacy = true;
      this.privacyScroll = 0;
      this.audio?.playSound('tap');
    } else if (action === 'close') {
      this.coverPrivacy = false;
      this.audio?.playSound('tap');
    } else if (this.coverEnter) {
      const enter = this.coverEnter;
      this.coverEnter = null;
      this.audio?.playSound('tap');
      enter();
    }
  }

  private onTouch(phase: TouchPhase, touches: TouchPoint[]): void {
    if (!this.loaded && !this.hidden) return this.touchCover(phase, touches);
    if (!this.loaded || this.hidden) return;
    const t = touches.find((x) => this.finger === null || x.id === this.finger);
    if (!t) return;
    const p = { x: t.x, y: t.y };
    if (this.finger === null || t.id === this.finger) this.lastTouch = p;
    // 节日卡开着时整段手势都交给它（和广告入口一样）；存档失败的重试条画在卡片上面，按在重试条上的整次手势归重试条，
    // 卡片留着（PR #70 审查）
    if (this.festivalCard && !this.adSheet) {
      if (phase === 'start') {
        if (this.finger !== null) return;
        this.audio?.unlock('start');
        this.finger = t.id;
        this.bannerPressed = this.saver.saveFailed && inside(p, this.bannerRect());
        if (this.bannerPressed) this.festivalCardPress = null;
        else this.touchFestivalCard(phase, p);
      } else if (t.id === this.finger && (phase === 'end' || phase === 'cancel')) {
        this.finger = null;
        if (phase === 'end') this.audio?.unlock('end');
        if (this.bannerPressed) {
          this.bannerPressed = false;
          if (phase === 'end' && inside(p, this.bannerRect())) this.saver.save();
          return;
        }
        this.touchFestivalCard(phase, p);
      }
      return;
    }
    // 广告入口开着时整段手势都交给它，不会点到后面的棋盘
    if (this.adSheet) {
      if (phase === 'start') {
        if (this.finger !== null) return;
        this.finger = t.id;
        this.touchAdSheet(phase, p);
      } else if (t.id === this.finger && (phase === 'end' || phase === 'cancel')) {
        this.finger = null;
        this.touchAdSheet(phase, p);
      }
      return;
    }

    if (phase === 'start') {
      if (this.finger !== null) return;
      this.audio?.unlock('start');
      this.finger = t.id;
      this.bannerPressed = this.saver.saveFailed && inside(p, this.bannerRect());
      // 照片卡片打开时，整段手势都交给卡片
      this.cardAtStart = this.photo ?? this.milestone;
      this.cardReadyAtStart = !this.photo || this.photoReady(this.photo);
      this.photoPress = this.photo ? this.photoHit(p, this.photo) : null;
      // 纪念卡：记下按在哪个按钮上、那时「分享」能不能用；松手时只响应按下时就可用的同一个按钮
      this.milestonePress = this.milestone ? this.milestoneHit(p, this.milestone) : null;
      const target = this.cardAtStart ? null : this.tutorialTarget();
      this.swallow = this.bannerPressed || !!this.cardAtStart || (!!target && !inside(p, target.rect, 8));
    } else if (t.id !== this.finger) {
      return;
    } else if (phase === 'end') {
      this.audio?.unlock('end');
    }

    if (!this.swallow) {
      // 长按过程中可能刚好弹出新卡片，取消已经按下的场景按钮。
      if (!this.cardAtStart && (this.photo || this.milestone || this.festivalCard)) {
        this.scenes[this.current].touch('cancel', p, this.now);
        this.swallow = true;
      } else this.scenes[this.current].touch(phase, p, this.now);
    }

    if (phase === 'end' || phase === 'cancel') {
      this.finger = null;
      // 只处理手势开始时就已经打开的卡片。这次抬手里场景刚打开的卡片（日记里点照片）不能马上关掉
      const card = this.photo === this.cardAtStart ? this.photo : null;
      const milestone = this.milestone === this.cardAtStart ? this.milestone : null;
      if (phase === 'end') {
        if (this.bannerPressed && inside(p, this.bannerRect())) this.saver.save();
        else if (card) {
          // 卡片还没完全出来（梦幻照片的金光开场、新照片弹出途中）时不接按钮；按下时还没出来的也不算
          if (!this.cardReadyAtStart || !this.photoReady(card)) return;
          const at = this.photoHit(p, card);
          if (at !== this.photoPress) return;
          if (at === 'button') this.closePhoto();
          else if (at === 'share') this.sharePhoto(card.id);
          else if (at === 'save') void this.savePostcard(card.id);
          else if (at === 'outside' && !card.fresh) this.closePhoto();
        } else if (milestone) {
          const pressed = this.milestonePress;
          const released = this.milestoneHit(p, milestone);
          if (pressed === released) {
            if (released === 'keep' && milestone.report && !reportOnly(milestone.id)) {
              // 从纪念卡展开的月报：「返回」回到纪念卡
              this.milestone = { ...milestone, report: false };
              this.audio?.playSound('tap');
            } else if (released === 'keep' || (released === 'outside' && !milestone.fresh)) {
              this.milestone = null;
              this.audio?.playSound('tap');
            } else if (released === 'report') {
              this.milestone = { ...milestone, report: true };
              this.audio?.playSound('tap');
            } else if (released === 'share') this.shareMilestone(milestone);
          }
        }
      }
      this.cardAtStart = null;
      this.photoPress = null;
      this.milestonePress = null;
      this.bannerPressed = false;
      this.swallow = false;
    }
  }
}
