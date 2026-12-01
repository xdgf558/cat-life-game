import {
  balance,
  claimableSteps,
  festivalProgress,
  seasonOf,
  furnitureDef,
  strayArrivalText,
  strayMetText,
  XUEQIU_BUBBLES,
  type DailyWish,
  type WishGoal,
  isCatOut,
  isHungry,
  itemName,
  outingUnlocked,
  MINUTE,
  pickCatBubble,
  PRIMARY_CAT,
  roomUnlocked,
  SECOND_CAT,
  TUTORIAL_TOY,
  xueqiuHangout,
  type CatBubbleMood,
  type CatId,
  type CatStage,
  type FurnitureId,
  type ItemId,
  type OutingArrival,
  type RoomId,
  type TutorialStep,
} from '../../core';
import { drawSeasonParticles, windowParticleKind } from '../overlays/seasonParticles';
import { adoptionLayout, adoptionShareReady, drawAdoptionCard, drawXueqiu, xueqiuKey, XIAOJU_MAX_X_WITH_XUEQIU, XUEQIU_ROOM, XUEQIU_SPOTS, type XueqiuPose } from '../xueqiu';
import { CAT_STAGE_SCALE, catImage, catImageKey, catKey, shownStage, walkFrames, type CatPose } from '../catArt';
import {
  applyCatMotion,
  catInteractFlip,
  catInteractMotion,
  drawCatInteract,
  eatInteractPose,
  IDENTITY_MOTION,
  interactSide,
  inverseCatPoint,
  playInteractPose,
  type CareAnimData,
  type CatBodyMotion,
} from '../catInteract';
import { maskHit } from '../hitMask';
import { ROOM_NAMES } from '../names';
import { drawItemIcon } from '../itemIcon';
import { ENTRANCE_BASKET, ROOMS, type CatSpot } from '../furniture';
import { arrivalLayout, drawArrival, type ArrivalLayout } from '../overlays/arrival';
import { BasketSheet } from './basketSheet';
import { drawRoomContents, roomViewRect } from '../roomView';
import { HUD_HEIGHT, hudRow, sceneFrame, topStack } from '../layout';
import type { IDisplay } from '../../platform/types';

/** 心愿便签上的说法：玩小布球、吃鱼干拼盘、被摸摸头 */
export function wishLabel(goal: WishGoal): string {
  if (goal.kind === 'pet') return '被摸摸头';
  return `${goal.kind === 'play' ? '玩' : '吃'}${itemName(goal.item)}`;
}

/** 点心愿便签时的说明 */
/** duo：雪球住进来了，任一只猫完成都算（亲密度加在做到的那只身上） */
export function wishHint(goal: WishGoal, bonus: number, duo = false): string {
  const who = duo ? '小橘或雪球' : '小橘';
  const tail = duo ? `，做到的那只亲密度 +${bonus}` : `，亲密度 +${bonus}`;
  if (goal.kind === 'pet') return `摸摸${who}就能完成${tail}`;
  const name = itemName(goal.item);
  return goal.kind === 'play'
    ? `去工作台做一个${name}，带回家陪${who}玩一次${tail}`
    : `去工作台做一份${name}，带回家喂${who}吃一次${tail}`;
}

/** 底部工具栏：一条纸面长条，左边日记、家具店，中间玩具零食，右边橙色的工作台 */
export const DOCK_H = 84;
const DOCK_BTN = 48;

export function homeDock(d: IDisplay, tutorial: boolean) {
  const dock = { x: 10, y: d.height - d.safeArea.bottom - 6 - DOCK_H, w: d.width - 20, h: DOCK_H };
  const workshop = { x: dock.x + dock.w - 8 - 62, y: dock.y + 6, w: 62, h: DOCK_H - 12 };
  let x = dock.x + 10;
  // 新手教程只用玩具栏和工作台
  const diary = tutorial ? null : { x, y: dock.y + 6, w: DOCK_BTN, h: DOCK_H - 12 };
  if (diary) x += DOCK_BTN + 6;
  const shop = tutorial ? null : { x, y: dock.y + 6, w: DOCK_BTN, h: DOCK_H - 12 };
  if (shop) x += DOCK_BTN + 6;
  const divider = tutorial ? null : x;
  if (divider !== null) x += 7;
  const tray = { x, y: dock.y + 4, w: workshop.x - 4 - x, h: DOCK_H - 8 };
  return { dock, diary, shop, divider, workshop, tray };
}

/** 顶部：左边小橘名片，右边相机和设置两个圆按钮（教程期间只有名片） */
const ROUND_BTN = 40;
const CARD_MAX_W = 218;

/**
 * 右上角从右往左：设置、布置（有家具时）、相机（能分享时）。
 * 节日活动期间，设置下面再挂一个节日入口（圆按钮 + 下面一行小字），不挤占名片的宽度
 */
export function homeTop(d: IDisplay, canShare: boolean, tutorial: boolean, canDecorate = false, festivalOn = false) {
  const hud = hudRow(d);
  const gap = 6;
  const settings = tutorial ? null : { x: hud.right - ROUND_BTN, y: hud.y, w: ROUND_BTN, h: ROUND_BTN };
  const festival = festivalOn && settings ? { x: settings.x, y: settings.y + ROUND_BTN + 8, w: ROUND_BTN, h: ROUND_BTN } : null;
  const decorate = canDecorate && settings ? { x: settings.x - ROUND_BTN - gap, y: hud.y, w: ROUND_BTN, h: ROUND_BTN } : null;
  const left = decorate ?? settings;
  const share = canShare && left ? { x: left.x - ROUND_BTN - gap, y: hud.y, w: ROUND_BTN, h: ROUND_BTN } : null;
  const right = share?.x ?? left?.x ?? hud.right + 8;
  return { hud, settings, decorate, share, festival, cardW: Math.min(CARD_MAX_W, right - 8 - hud.left) };
}

import { drawSceneBackground, type Scene, type SceneContext, type TutorialTarget } from '../scene';
import { Anims, easeOut, lerp, progress } from '../ui/anim';
import {
  card,
  center,
  COLORS,
  drawContain,
  fillRound,
  inside,
  pillButton,
  rectAround,
  text,
  wrapText,
  type Point,
  type Rect,
} from '../ui/draw';
import { DecorateMode, type DecorateFrame } from './decorateMode';
import { FestivalSheet } from './festivalSheet';
import { SettingsSheet } from './settingsSheet';
import { ShopSheet } from './shopSheet';

type TrayEntry = { kind: 'toy'; index: number; item: ItemId } | { kind: 'food'; index: number; item: ItemId };

type Button =
  | { kind: 'workshop' }
  | { kind: 'diary' }
  | { kind: 'shop' }
  | { kind: 'settings' }
  | { kind: 'festival' }
  | { kind: 'decorate' }
  | { kind: 'share' }
  | { kind: 'wish' }
  | { kind: 'hint' }
  | { kind: 'notePin' }
  | { kind: 'noteShare' }
  | { kind: 'noteClose' }
  | { kind: 'notePaper' }
  | { kind: 'basket' }
  | { kind: 'outLeft' }
  | { kind: 'outRight' }
  | { kind: 'outChip' }
  | { kind: 'outBox' }
  | { kind: 'recommend'; share: boolean }
  | { kind: 'room'; room: RoomId }
  | { kind: 'cat' }
  | { kind: 'stray' }
  | { kind: 'xueqiu' }
  | { kind: 'tray'; entry: number };

/** 点过门口的雪球：淡出多久、气泡停多久；住进来以后冷却中点它，开心多久 */
const STRAY_LEAVE_MS = 700;
const STRAY_BUBBLE_MS = 2200;
const XUEQIU_REACT_MS = 2200;
const CAT_NAMES: Record<CatId, string> = { xiaoju: '小橘', xueqiu: '雪球' };

/** 久别重逢：离开多久算久别、先愣多久、那句话停留多久（《外出与明信片设计文档》3.2） */
const REUNION_AWAY_MS = 6 * 60 * 60_000;
const REUNION_PAUSE_MS = 900;
const REUNION_LINE_MS = 2800;
const REUNION_LINES: readonly string[] = ['哼，终于想起回家啦', '装作不在意，其实尾巴已经翘起来了', '慢吞吞蹭过来靠在你脚边'];
/** 停在猫草、书架旁边时冒的一句 */
const FURNITURE_LINES: Partial<Record<FurnitureId, string>> = { plant: '偷偷闻了一下猫草', bookshelf: '在书架边伸了个懒腰' };
/** 在家里一直不操作时，多久告诉游戏一次「玩家还在家」 */
const PRESENCE_MS = 60_000;
const PLAY_MS = 1400;
const PET_MS = 1300;
const EAT_MS = 1600;
/** 走动：每秒走过画面宽度的多少、最短最长走多久、走路每帧多久、换房间时从多远走进来 */
const WALK_SPEED = 0.3;
const WALK_MIN_MS = 650;
const WALK_MAX_MS = 1500;
const WALK_FRAME_MS = 130;
const ROOM_ENTRY_DX = 0.15;
const MIN_SPOT_X = 0.3;
const MAX_SPOT_X = 0.66;
/** 站得越靠里（y 越小）画得越小一点，相对默认站位每差 0.1 约差 6% */
const DEPTH_SCALE = 0.6;
const MAX_DEPTH = 1.06;
/** 冷却中点小橘：气泡停留多久、最后多久淡出，小橘轻轻一弹多久 */
const BUBBLE_MS = 2200;
const BUBBLE_FADE_MS = 300;
const POKE_MS = 260;
/** 手指按在小橘身上：压扁多少、多久压到底；抬手后 Q 弹回正用多久 */
const SQUISH = 0.06;
const SQUISH_IN_MS = 90;
const SQUISH_OUT_MS = 380;
/** 摸成功时的「呼噜震动」：每隔多久轻震一下，一共几下 */
const PURR_GAP_MS = 120;
const PURR_TIMES = 3;
/** 呼噜震动晚了多久就不震了（切到后台又回来、画面卡住时） */
const PURR_LATE_MS = 200;
const SLOT = 54;
const SLOT_GAP = 4;
/** 心愿说明纸条停留多久、最后多久淡出 */
const HINT_MS = 4000;
const HINT_FADE_MS = 300;
const ROOM_LIST: readonly RoomId[] = ['livingroom', 'bedroom', 'entrance', 'balcony'];
/** 房间切换栏两边至少留多宽（左边是门边便利贴 12 + 38，再空 6） */
const TAB_SIDE = 58;

/** 玩具栏左右的内边距：格子从这里开始排，也按这个宽度裁切 */
const TRAY_PAD = 2;

/** 抚摸冷却中的提示：剩余时间向上取整到分钟，不足 1 分钟也显示 1 分钟 */
export function petCooldownText(msLeft: number): string {
  const minutes = Math.max(1, Math.ceil(msLeft / MINUTE));
  return `小橘刚被摸过，${minutes} 分钟后再来`;
}

/** 底栏里真正放格子、也是可见的那一段 */
export function trayInner(tray: Rect): Rect {
  return { x: tray.x + TRAY_PAD, y: tray.y, w: tray.w - TRAY_PAD * 2, h: tray.h };
}

export function traySlotAt(inner: Rect, i: number, scroll: number): Rect {
  return { x: inner.x + i * (SLOT + SLOT_GAP) - scroll, y: inner.y + 2, w: SLOT, h: inner.h - 4 };
}

/** 滚到最右时，最后一格的右边正好贴住可见区的右边 */
export function trayMaxScroll(inner: Rect, count: number): number {
  return Math.max(0, count * (SLOT + SLOT_GAP) - SLOT_GAP - inner.w);
}

/** 门口篮子的图还没下载完时画的棕色占位方块（点击也按它算） */
function basketPlaceholder(r: Rect): Rect {
  return { x: r.x + r.w * 0.2, y: r.y + r.h * 0.45, w: r.w * 0.6, h: r.h * 0.4 };
}

export class HomeScene implements Scene {
  private room: RoomId = 'livingroom';
  /** 小橘上次待的房间，和玩家正在看的房间分开记。 */
  private catRoom: RoomId | null = null;
  /** 小橘在每个房间站的地方，只在内存里，不进存档 */
  private spots = defaultSpots();
  /** 正在走：start 为 null 时在下一帧开始走 */
  private walk: { room: RoomId; from: CatSpot; to: CatSpot; start: number | null; ms: number } | null = null;
  private facingLeft = false;
  /** 上一帧的时间，触摸和教程提示按它算小橘的位置 */
  private clock = 0;
  /** 完成心愿的提示，等互动动画播完再弹 */
  private wishToast: string | null = null;
  private catAnim = new Anims<'play' | 'pet' | 'eat'>();
  private button: Button | null = null;
  private shop: ShopSheet | null = null;
  private settings: SettingsSheet | null = null;
  /** 节日集章面板 */
  private festivalSheet: FestivalSheet | null = null;
  /** 玩具和零食放不下时可以左右拖动 */
  private trayScroll = 0;
  private trayPress: { x0: number; scroll0: number; moved: boolean } | null = null;
  /** 冷却中点小橘冒的小气泡，只在内存里，不进存档 */
  private bubble: { text: string; until: number } | null = null;
  private lastBubbleText: string | null = null;
  /** 冒气泡时的轻轻一弹，不算在 busy 里，不挡后面的点击和教程提示 */
  private pokeStart = -Infinity;
  /** 点心愿时名片下面冒出的说明纸条 */
  private hint: { text: string; until: number } | null = null;
  /** 便利贴点开的纸条是否打开着 */
  private noteOpen = false;
  /** 门口小篮子的选择面板 */
  private basket: BasketSheet | null = null;
  /** 上一帧小橘画的是哪张图、有没有水平翻转、完整形变与外层按压 squish：点击按完整逆变换回原立绘轮廓判断 */
  private catDrawn: { key: string | undefined; flip: boolean; dy: number; motion: CatBodyMotion; squish: number } = { key: undefined, flip: false, dy: 0, motion: IDENTITY_MOTION, squish: 0 };
  /** 上一帧客厅里的雪球画的是哪张图和完整形变 */
  private xqDrawn: { key: string | undefined; flip: boolean; dy: number; motion: CatBodyMotion } = { key: undefined, flip: false, dy: 0, motion: IDENTITY_MOTION };
  /** 小橘出门时的纸条：打开、在问要不要摇零食袋、收起成小胶囊 */
  private outPaper: 'open' | 'confirm' | 'closed' = 'open';
  /** 「小橘自己溜回来了」出现的时间、矮屏滚动位置、手势按下状态，以及最近一次排版缓存（避免每帧和滑动时反复测量文字） */
  private arrivalStart: number | null = null;
  private arrivalScroll = 0;
  private arrivalPress: { start: Point; scroll0: number; moved: boolean; allowKeep: boolean; canScroll: boolean; maxScroll: number } | null = null;
  private arrivalCache: {
    arrival: OutingArrival;
    ctx: CanvasRenderingContext2D;
    w: number;
    h: number;
    top: number;
    bottom: number;
    layout: ArrivalLayout;
  } | null = null;
  /** 点过门口的雪球：在原地慢慢淡出，第一次头顶冒「盯……」 */
  private strayLeaving: { rect: Rect; start: number; pose: XueqiuPose; bubble: string | null } | null = null;
  /**
   * 住进来的雪球（《长线留存开发包》PR A2）：这次回家跟着小橘（'follow'）还是待在哪个房间；
   * 跟着时去不了门口，留在上一个房间（lastRoom）。站的地方、正在走、动作、头顶的话都只在内存里
   */
  private xq = {
    hangout: 'follow' as 'follow' | RoomId,
    lastRoom: XUEQIU_ROOM as RoomId,
    /** 睡着那一刻待的房间：夜里一直睡在这里，切房间不跟着搬 */
    sleepRoom: null as RoomId | null,
    spot: XUEQIU_SPOTS[0]!,
    walk: null as { room: RoomId; from: CatSpot; to: CatSpot; start: number | null; ms: number } | null,
    facingLeft: false,
    anim: new Anims<'play' | 'pet' | 'eat'>(),
    bubble: null as { text: string; until: number } | null,
    happyUntil: -Infinity,
    lastText: null as string | null,
  };
  /** 点过的那只猫：底部的食物、玩具给它（它不在这个房间时给在的那只），名片也显示它 */
  private selected: CatId = PRIMARY_CAT;
  /** 雪球入住纪念卡：start 是第一次画出来的时间（刚弹出 0.3 秒内的点击不算） */
  private adoptCard: { start: number | null } | null = null;
  private adoptPress: 'keep' | 'share' | null = null;
  /** 久别重逢：什么时候从「……」换成走过来、说哪句 */
  private reunion: { at: number | null; line: string; room: RoomId } | null = null;
  /** 手指按在小橘身上（压扁）、抬手后回弹 */
  private squish: { down: number; up: number | null; depth: number } | null = null;
  /** 呼噜震动还剩哪几下（什么时候震） */
  private purrAt: number[] = [];
  /** 上次告诉游戏「玩家还在家」的时间（游戏时钟） */
  private presenceAt = -Infinity;
  /** 推荐给好友的温柔提示（一辈子只出现一次，由 App 在情绪高点之后打开） */
  private recommend = false;
  /** 布置模式：开着时顶部、底部换成布置用的界面 */
  private decor: DecorateMode | null = null;
  /** 上一帧画出来的家具区域，布置时判断点到哪件 */
  private furnRects: readonly { id: FurnitureId; rect: Rect }[] = [];

  constructor(private readonly ctx: SceneContext, private readonly random: () => number = () => Math.random()) {
    ctx.game.on((e) => {
      // 雪球来到门口：告诉玩家去门口看看（吃掉了篮子里的什么也写清楚）
      if (e.type === 'strayArrived') ctx.toast(strayArrivalText(e.trust, e.ate ? itemName(e.ate) : null));
      if (e.type === 'wishCompleted') {
        this.wishToast = e.cat === PRIMARY_CAT ? `完成了小橘的今日心愿！亲密度 +${e.bonusXp}`
          : `完成了今日心愿！${CAT_NAMES[e.cat]}的亲密度 +${e.bonusXp}`;
        // 心愿已经完成：收起「去做一份……」的旧说明，免得以为还要再做一次
        this.hint = null;
      }
      // 跨天后心愿换了：收起昨天的说明，免得照着它用错物品
      if (e.type === 'dayStarted') this.hint = null;
    });
  }

  /** 今天的心愿（教程期间、还没生成、是昨天的时为 null） */
  private todayWish(): DailyWish | null {
    const wish = this.state.home.wish;
    return !this.state.tutorialActive && wish && wish.dayKey === this.state.dayKey ? wish : null;
  }

  get currentRoom(): RoomId { return this.room; }

  /** 小橘现在占的区域（上一帧的位置），测试用 */
  get catBounds(): Rect { return this.layout().cat; }

  private get state() {
    return this.ctx.game.state;
  }

  reset(): void {
    this.strayLeaving = null;
    this.resetXueqiu();
    this.selected = PRIMARY_CAT;
    this.adoptCard = null;
    this.adoptPress = null;
    this.room = 'livingroom';
    this.catRoom = null;
    this.spots = defaultSpots();
    this.walk = null;
    this.facingLeft = false;
    this.shop = null;
    this.settings = null;
    this.festivalSheet = null;
    this.button = null;
    this.trayScroll = 0;
    this.trayPress = null;
    this.bubble = null;
    this.squish = null;
    this.purrAt = [];
    this.pokeStart = -Infinity;
    this.hint = null;
    this.recommend = false;
    this.decor = null;
    this.noteOpen = false;
  }

  /** 正在布置小屋 */
  get decorating(): boolean {
    return !!this.decor;
  }

  /** 在工具栏上方冒出推荐提示 */
  showRecommend(): void {
    this.recommend = true;
  }

  /** 「推荐给好友」的小纸条、或者「今天的小纸条」正开着 */
  get recommending(): boolean {
    return this.recommend || this.noteOpen;
  }

  /** 家具店或设置开着：这时冒出的提示会被面板挡住 */
  private resetXueqiu(): void {
    this.xq = { ...this.xq, hangout: 'follow', lastRoom: XUEQIU_ROOM, sleepRoom: null, spot: XUEQIU_SPOTS[0]!, walk: null, facingLeft: false,
      anim: new Anims<'play' | 'pet' | 'eat'>(), bubble: null, happyUntil: -Infinity, lastText: null };
  }

  get sheetOpen(): boolean {
    return !!this.shop || !!this.settings || !!this.festivalSheet || !!this.decor || !!this.basket || !!this.state.home.pendingArrival || !!this.adoptCard;
  }

  enter(now: number): void {
    this.clock = now;
    this.strayLeaving = null;
    this.xq.bubble = null;
    this.xq.happyUntil = -Infinity;
    this.squish = null;
    this.purrAt = [];
    this.shop = null;
    this.settings = null;
    this.festivalSheet = null;
    this.bubble = null;
    this.hint = null;
    this.recommend = false;
    this.decor = null;
    this.noteOpen = false;
    this.basket = null;
    this.outPaper = 'open';
    if (!roomUnlocked(this.state, this.room)) this.room = 'livingroom';
    this.visit(now);
  }

  /** 在家里回到前台：补一次回家结算（不关掉开着的面板） */
  resume(now: number): void {
    this.clock = now;
    // 切后台前没震完的呼噜不补
    this.purrAt = [];
    this.visit(now);
  }

  private visit(now: number): void {
    const leftAt = this.state.home.lastVisitAt;
    // 告诉游戏每只猫在哪个房间：饿着守在客厅的小橘回家结算时不会用掉卧室的新家具（PR #65 复审）
    // 夜里睡着待在某个房间的（冷启动时小橘睡在卧室）也只用那个房间的新家具（PR #65 复审）
    // 雪球这次回家跟着小橘还是待在另一个房间：先定下来，结算家具和画面用同一个结果
    // （冷启动时默认是跟随，夜里会被当成和小橘一起睡在卧室，用掉卧室的新猫窝，PR #65 第四轮）
    if (this.state.cats[SECOND_CAT]) {
      this.xq.hangout = xueqiuHangout(this.state, this.ctx.game.time);
      this.xq.sleepRoom = null;
    }
    const where: Partial<Record<CatId, RoomId>> = {};
    const confined: CatId[] = [];
    if (!this.catOut) {
      where[PRIMARY_CAT] = this.stayRoom ?? this.catRoom ?? this.room;
      if (this.restingRoom) confined.push(PRIMARY_CAT);
    }
    const xqRoom = this.xueqiuRoom();
    if (xqRoom) {
      where[SECOND_CAT] = xqRoom;
      if (this.sleeping()) confined.push(SECOND_CAT);
    }
    const v = this.ctx.game.visitHome(where, confined);
    this.presenceAt = this.ctx.game.time;
    if (v.offlineNote) this.ctx.toast(`小橘${v.offlineNote}`);
    this.syncCatRoom(now);
    // 雪球：在这个房间的话换个地方站（跟随还是独处在结算前已经定了）
    if (this.state.cats[SECOND_CAT]) {
      // 跟随的雪球跟小橘实际所在的房间（小橘饿在门口时雪球留在上一间，不跑到玩家看的房间，PR #65 复审）
      const lead = this.xiaojuLeadRoom();
      if (this.xq.hangout === 'follow' && lead !== 'entrance' && !this.sleeping()) this.xq.lastRoom = lead;
      this.xueqiuArrive('enter');
    }
    this.reunion = null;
    // 久别重逢：离开 6 小时以上，小橘先在原地愣一下（「……」），0.9 秒后才慢悠悠走过来、冒一句傲娇的话
    const away = leftAt === null ? 0 : this.ctx.game.time - leftAt;
    if (away >= REUNION_AWAY_MS && this.canWander() && !this.catOut && this.catRoom === this.room) {
      this.stopWalk(now);
      // 「……」从下一次真正画出来、而且礼物卡已经收下时才开始算（切回前台时的时钟可能还停在切走那刻）
      this.bubble = null;
      this.reunion = { at: null, room: this.room, line: REUNION_LINES[Math.min(REUNION_LINES.length - 1, Math.floor(this.random() * REUNION_LINES.length))]! };
      return;
    }
    const line = this.arrive('enter');
    if (line) this.bubble = { text: line, until: now + BUBBLE_MS + 400 };
  }

  /* ---------- 走动 ---------- */

  /** 教程里、饿了、夜里睡着时小橘待在原地 */
  private canWander(): boolean {
    return !this.state.tutorialActive && !isHungry(this.state.cats[PRIMARY_CAT]) && !this.sleeping();
  }

  /**
   * 进家时走到这个房间里另一个站位；换房间时从左边走进来。
   * 教程、饥饿、夜间休息或互动动画期间都不开始走动。
   */
  private arrive(mode: 'enter' | 'room'): string | null {
    if (this.walk) this.spots[this.walk.room] = this.walk.to;
    this.walk = null;
    if (!this.canWander() || this.catAnim.busy(this.clock) || this.decor) return null;
    const room = this.room;
    const current = this.spots[room];
    // 进家时偏爱待在某些家具旁边；没有就随便挑一个站位
    const liked = mode === 'enter' ? this.likedSpot(room) : null;
    const to = liked?.spot ?? this.pickSpot(room, current);
    if (mode === 'room') this.startWalk(room, { x: to.x - ROOM_ENTRY_DX, y: to.y }, to);
    // 已经站在那儿（比如连着两次都挑中窗边坐垫）：不原地踏步
    else if (Math.hypot(to.x - current.x, to.y - current.y) > 0.005) this.startWalk(room, current, to);
    return liked?.line ?? null;
  }

  /**
   * 家具偏爱站位：雨天 60% 待在纸箱、猫窝旁；晴天白天 60% 待在窗边坐垫、吊床旁；
   * 摆了猫草、书架的 20% 停在旁边并冒一句话。站位夹在原来的安全范围里（x 0.3～0.66，y 0.66～0.82），
   * 不挡底栏和名片；这个房间没摆对应家具时照旧随机
   */
  private likedSpot(room: RoomId): { spot: CatSpot; line: string | null } | null {
    const placed = this.state.home.layout.filter((p) => p.room === room);
    const near = (ids: readonly FurnitureId[]) => placed.filter((p) => ids.includes(p.id));
    const pickOne = <T,>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(this.random() * list.length))]!;
    const spotBy = (p: { x: number; bottom: number }): CatSpot => ({
      x: Math.max(MIN_SPOT_X, Math.min(MAX_SPOT_X, p.x)),
      y: Math.max(0.66, Math.min(0.82, p.bottom + 0.05)),
    });
    const light = this.ctx.game.sceneLight;
    const cozy = light === 'rain' ? near(['cardboard_box', 'cat_bed']) : light === 'day' ? near(['window_cushion', 'hammock']) : [];
    if (cozy.length && this.random() < 0.6) return { spot: spotBy(pickOne(cozy)), line: null };
    const curious = near(['plant', 'bookshelf']);
    if (curious.length && this.random() < 0.2) {
      const p = pickOne(curious);
      return { spot: spotBy(p), line: FURNITURE_LINES[p.id] ?? null };
    }
    return null;
  }

  /** 随机挑一个和现在不同的站位 */
  private pickSpot(room: RoomId, current: CatSpot): CatSpot {
    const choices = ROOMS[room].catSpots.filter((s) => Math.hypot(s.x - current.x, s.y - current.y) > 0.06);
    if (!choices.length) return current;
    return choices[Math.min(choices.length - 1, Math.floor(this.random() * choices.length))]!;
  }

  private startWalk(room: RoomId, from: CatSpot, to: CatSpot): void {
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const ms = Math.max(WALK_MIN_MS, Math.min(WALK_MAX_MS, (dist / WALK_SPEED) * 1000));
    if (Math.abs(to.x - from.x) > 0.01) this.facingLeft = to.x < from.x;
    this.walk = { room, from, to, start: null, ms };
  }

  /** 走路的进度 0~1，没在走时为 null */
  private walkProgress(now: number): number | null {
    const w = this.walk;
    if (!w || w.room !== this.room) return null;
    if (w.start === null) w.start = now;
    const t = progress(now, w.start, w.ms);
    if (t < 1) return t;
    this.spots[w.room] = w.to;
    this.walk = null;
    return null;
  }

  /** 小橘现在脚底的位置（占房间背景的比例）。教程里固定在默认站位，引导框才对得准 */
  private catSpot(now: number): CatSpot {
    if (this.state.tutorialActive) return ROOMS[this.room].catFeet;
    const t = this.walkProgress(now);
    const w = this.walk;
    if (t === null || !w) return this.spots[this.room];
    return { x: lerp(w.from.x, w.to.x, t), y: lerp(w.from.y, w.to.y, t) };
  }

  /** 摸、逗、喂的时候停在原地 */
  private stopWalk(now: number): void {
    if (!this.walk || this.walk.room !== this.room) return;
    this.spots[this.room] = this.catSpot(now);
    this.walk = null;
  }

  private trayEntries(): TrayEntry[] {
    return [
      ...this.state.home.toys.map((t, index) => ({ kind: 'toy' as const, index, item: t.item })),
      ...this.state.home.food.map((item, index) => ({ kind: 'food' as const, index, item })),
    ];
  }

  private layout(now = this.clock) {
    const d = this.ctx.display;
    const tutorial = this.state.tutorialActive;
    const roomDef = ROOMS[this.room];
    const frame = sceneFrame(d, roomDef.maxCropTop);
    const D = homeDock(d, tutorial);
    const top = homeTop(d, this.ctx.canShare, tutorial, this.state.home.furnitureOwned.length > 0, !!festivalProgress(this.state, this.ctx.game.time));
    // 「客厅 / 卧室 / 门口 / 阳台」：开放了几个房间就几格，每格 70；
    // 窄屏上四格放不下时收窄，两边给门边便利贴（左边，12 + 38）留出位置
    const n = this.tabRooms().length;
    const cellW = Math.min(70, Math.floor((d.width - 2 * TAB_SIDE) / Math.max(1, n)));
    const tabs = { x: d.width / 2 - (cellW * n) / 2, y: D.dock.y - 10 - 34, w: cellW * n, h: 34 };
    const spot = this.catSpot(now);
    const depth = Math.max(0.9, Math.min(MAX_DEPTH, 1 + (spot.y - roomDef.catFeet.y) * DEPTH_SCALE));
    // 长大后以脚底为准画大一点（少年猫 1.08×、大橘 1.15×），点小橘、头顶气泡都跟着这个区域
    let baseW = Math.min(frame.w * 0.5, d.width * 0.55);
    const basket = this.room === 'entrance' && outingUnlocked(this.state) ? this.basketLayout(frame, tabs) : null;
    // 雪球住进客厅以后待在右边：小橘在这个房间里只在它左边走动，不叠在一起
    const xqHere = this.xueqiuHere();
    let feetX = frame.x + frame.w * (xqHere ? Math.min(spot.x, XIAOJU_MAX_X_WITH_XUEQIU) : spot.x);
    if (basket) {
      // 把整条路线（包括从左侧进门和去家具旁）映射到篮子左边，预留成猫按压、回弹的宽度。
      const left = Math.max(0, frame.x) + 4;
      const right = Math.min(basket.image.x, basket.tag.x) - 8;
      const widestPose = MAX_DEPTH * CAT_STAGE_SCALE.adult * 1.1;
      // 窄长屏上给走动至少留出两成地面，避免大橘只能原地踏步。
      baseW = Math.min(baseW, (right - left) * 0.8 / widestPose);
      const half = baseW * widestPose / 2;
      const entryX = MIN_SPOT_X - ROOM_ENTRY_DX;
      feetX = lerp(left + half, right - half, (spot.x - entryX) / (MAX_SPOT_X - entryX));
    }
    const catW = baseW * depth * CAT_STAGE_SCALE[this.catStage(now)];
    // 脚底不踩到「客厅 / 卧室」和工具栏上
    const floor = (this.showTabs() ? tabs.y : D.dock.y) - 6;
    const feetY = Math.min(frame.y + frame.h * spot.y, floor);
    const cat = { x: feetX - catW / 2, y: feetY - catW, w: catW, h: catW };
    const card = this.cardRect(top);
    const wish = this.todayWish() && !tutorial ? { x: card.x + 6, y: card.y + 72, w: card.w - 12, h: 36 } : null;
    return {
      frame, ...D, cat, ...top, card, wish, tabs, hint: this.hintRect(card), recommend: this.recommendLayout(tabs, D.dock),
      ...this.noteLayout(tabs, D.dock),
      ...this.outLayout(tabs, D.dock),
      basket: this.decor ? null : basket,
      stray: this.decor ? null : this.strayRect(frame, basket),
      xueqiu: xqHere ? this.xueqiuRect(frame, baseW, floor, now) : null,
    };
  }

  /**
   * 雪球现在在哪个房间（还没住进来是 null）。跟着小橘时在玩家看的房间，但不去门口（留在上一个房间）；
   * 夜里跟着小橘一起睡；没跟着时一直待在这次回家定下的那间，切房间像找猫
   */
  private xueqiuRoom(): RoomId | null {
    if (!this.state.cats[SECOND_CAT]) return null;
    if (this.xq.hangout !== 'follow') return this.xq.hangout;
    if (!this.sleeping()) {
      this.xq.sleepRoom = null;
      // 跟着小橘：小橘在家就跟它实际所在的房间（它饿着守在客厅时雪球也留在客厅，PR #65 审查）；小橘出门了就陪着玩家。
      // 不管是点房间标签、布置里切的、还是买了家具自动过去的，醒着跟进去的房间都记下来，去门口时留在这里
      const lead = this.xiaojuLeadRoom();
      if (lead !== 'entrance') this.xq.lastRoom = lead;
      return this.xq.lastRoom;
    }
    // 睡着了：定在睡着那一刻的房间，之后切房间也不搬。小橘在家就和它睡在一起（它睡在门口时雪球留在原处）；
    // 小橘出门了，雪球就在自己待着的那间睡，不会一到 22:00 从客厅消失、跑去卧室
    if (this.xq.sleepRoom === null) {
      const bed = this.catOut ? null : this.restingRoom;
      this.xq.sleepRoom = bed && bed !== 'entrance' ? bed : this.xq.lastRoom;
    }
    return this.xq.sleepRoom;
  }

  /** 雪球就在现在看的这个房间 */
  private xueqiuHere(): boolean {
    return this.xueqiuRoom() === this.room;
  }

  /** 猫房名片上画不画雪球：它这会儿在不在那个房间 */
  xueqiuIn(room: RoomId): boolean {
    return this.xueqiuRoom() === room;
  }

  /** 雪球饿了、夜里睡着、教程里不走动 */
  private xueqiuCanWander(): boolean {
    const xq = this.state.cats[SECOND_CAT];
    return !!xq && !this.state.tutorialActive && !isHungry(xq) && !this.sleeping();
  }

  /**
   * 雪球换个地方站：回家时从原地走过去；跟着走进新房间时从右边走进来。
   * 不在这个房间、不能走动、正在做动作、布置时不动（正在走的那段直接走完）
   */
  private xueqiuArrive(mode: 'enter' | 'room'): void {
    const x = this.xq;
    if (x.walk) x.spot = x.walk.to;
    x.walk = null;
    if (!this.xueqiuHere() || !this.xueqiuCanWander() || x.anim.busy(this.clock) || this.decor) return;
    const choices = XUEQIU_SPOTS.filter((s) => Math.hypot(s.x - x.spot.x, s.y - x.spot.y) > 0.02);
    const to = choices[Math.min(choices.length - 1, Math.floor(this.random() * choices.length))] ?? x.spot;
    const from = mode === 'room' ? { x: to.x + ROOM_ENTRY_DX, y: to.y } : x.spot;
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    if (dist < 0.005) return;
    x.facingLeft = to.x < from.x;
    x.walk = { room: this.room, from, to, start: null, ms: Math.max(WALK_MIN_MS, Math.min(WALK_MAX_MS, (dist / WALK_SPEED) * 1000)) };
  }

  /** 雪球走路的进度 0~1，没在走时为 null */
  private xueqiuWalkProgress(now: number): number | null {
    const w = this.xq.walk;
    if (!w || w.room !== this.room) return null;
    if (w.start === null) w.start = now;
    const t = progress(now, w.start, w.ms);
    if (t < 1) return t;
    this.xq.spot = w.to;
    this.xq.walk = null;
    return null;
  }

  /** 雪球现在脚底的位置 */
  private xueqiuSpot(now: number): CatSpot {
    const t = this.xueqiuWalkProgress(now);
    const w = this.xq.walk;
    if (t === null || !w) return this.xq.spot;
    return { x: lerp(w.from.x, w.to.x, t), y: lerp(w.from.y, w.to.y, t) };
  }

  /** 雪球被摸、逗、喂时停在原地 */
  private xueqiuStop(now: number): void {
    if (!this.xq.walk) return;
    this.xq.spot = this.xueqiuSpot(now);
    this.xq.walk = null;
  }

  /** 门口的雪球：第一次贴着画面右边探头偷看；之后蹲在篮子左边（吃东西或躲雨） */
  private strayRect(frame: Rect, basket: ReturnType<HomeScene['basketLayout']> | null): Rect | null {
    const s = this.state.home.stray;
    if (this.room !== 'entrance' || !s?.present || !basket) return null;
    const feet = basket.tag.y + 2;
    if (s.trust === 0) {
      const w = basket.image.w * 2.6;
      const right = Math.min(this.ctx.display.width, frame.x + frame.w);
      return { x: right - w, y: feet - w * 0.99, w, h: w };
    }
    const w = basket.image.w * 2.3;
    return { x: basket.image.x - w * 0.55, y: feet - w * 0.89, w, h: w };
  }

  /** 住进来的雪球：房间右边，站得越靠里画得越小一点；整只基本在屏幕里 */
  private xueqiuRect(frame: Rect, baseW: number, floor: number, now: number): Rect {
    const spot = this.xueqiuSpot(now);
    const depth = Math.max(0.9, Math.min(MAX_DEPTH, 1 + (spot.y - XUEQIU_SPOTS[0]!.y) * DEPTH_SCALE));
    const w = baseW * 0.95 * depth;
    const feetY = Math.min(frame.y + frame.h * spot.y, floor);
    const x = Math.min(frame.x + frame.w * spot.x - w / 2, this.ctx.display.width - w * 0.85);
    return { x, y: feetY - w, w, h: w };
  }

  /** 雪球（门口的、客厅的）只认身体中间那块：立绘四周有不少透明边 */
  private static body(r: Rect): Rect {
    return { x: r.x + r.w * 0.2, y: r.y + r.h * 0.25, w: r.w * 0.6, h: r.h * 0.65 };
  }

  private basketLayout(frame: Rect, tabs: Rect) {
    const width = this.ctx.display.width;
    const w = Math.min(frame.w * ENTRANCE_BASKET.w, width * 0.2);
    const tagW = 68, tagH = 20;
    const cx = Math.min(frame.x + frame.w * ENTRANCE_BASKET.x, width - 8 - Math.max(w, tagW) / 2);
    const tagY = Math.min(frame.y + frame.h * ENTRANCE_BASKET.bottom, tabs.y - 8 - Math.max(tagH, w * 0.14));
    return {
      image: { x: cx - w / 2, y: tagY - w * 0.86, w, h: w },
      tag: { x: cx - tagW / 2, y: tagY, w: tagW, h: tagH },
    };
  }

  private outText(): string {
    if (this.outPaper === 'confirm') return '摇响零食袋把小橘叫回来？叫回来就没有散步小礼物哦';
    const packed = this.state.home.outing?.packedItem;
    return `窗纱被顶开了一道缝，小橘自己溜出去逛了。晚点再来看看吧。${packed ? `门口篮子里的${itemName(packed)}不见了。` : ''}`;
  }

  /**
   * 小橘出门时的纸条：「客厅 / 卧室 / 门口」上方，可以收起成右边的小胶囊。
   * 左边按钮是「摇摇零食袋」（今天还没用过才有），点了先问一句，再点「叫它回来」
   */
  private outLayout(tabs: Rect, dock: Rect) {
    const none = { outBox: null, outChip: null };
    if (!this.catOut || this.decor || this.state.tutorialActive) return none;
    const d = this.ctx.display;
    const rowY = this.showTabs() ? tabs.y : dock.y - 10 - 34;
    // 收起后的小胶囊放在切换栏上方右边，不盖住「门口」
    if (this.outPaper === 'closed') return { outBox: null, outChip: { x: d.width - 12 - 104, y: rowY - 10 - 34, w: 104, h: 34 } };
    const w = Math.min(d.width - 28, 320);
    const lines = wrapText(d.ctx, this.outText(), w - 32, { size: 14 });
    const h = 22 + lines.length * 20 + 60;
    const box = { x: (d.width - w) / 2, y: rowY - 10 - h, w, h };
    const bw = (w - 36) / 2;
    const canRecall = !this.state.home.recallUsedToday;
    const leftLabel = this.outPaper === 'confirm' ? '叫它回来' : canRecall ? '摇摇零食袋' : null;
    const rightLabel = this.outPaper === 'confirm' ? '再等等' : '收起';
    const left = leftLabel ? { x: box.x + 12, y: box.y + h - 50, w: bw, h: 40 } : null;
    const right = left ? { x: box.x + 24 + bw, y: box.y + h - 50, w: bw, h: 40 } : { x: box.x + (w - bw) / 2, y: box.y + h - 50, w: bw, h: 40 };
    return { outBox: { box, lines, left, right, leftLabel, rightLabel }, outChip: null };
  }

  /**
   * 门边便利贴：「客厅 / 卧室」那一行的左边（没有这一行时在工具栏上方左边），点开在它上面弹一张纸条，
   * 可以「转发这句话」。这次打开游戏还没有纸条、新手教程、布置时不显示
   */
  private noteLayout(tabs: Rect, dock: Rect) {
    const note = this.ctx.offlineNote;
    if (!note || this.state.tutorialActive || this.decor) return { notePin: null, notePaper: null };
    const d = this.ctx.display;
    const size = 38;
    const rowY = this.showTabs() ? tabs.y + tabs.h / 2 - size / 2 : dock.y - 10 - size;
    const notePin = { x: Math.max(12, dock.x + 4), y: rowY, w: size, h: size };
    if (!this.noteOpen) return { notePin, notePaper: null };
    const w = Math.min(d.width - 28, 300);
    const lines = wrapText(d.ctx, `小橘${note}`, w - 32, { size: 14 });
    const h = 34 + lines.length * 20 + 56;
    const box = { x: (d.width - w) / 2, y: rowY - 10 - h, w, h };
    const bw = (w - 36) / 2;
    const share = this.ctx.canShare ? { x: box.x + 12, y: box.y + h - 50, w: bw, h: 40 } : null;
    const close = share ? { x: box.x + 24 + bw, y: box.y + h - 50, w: bw, h: 40 } : { x: box.x + (w - bw) / 2, y: box.y + h - 50, w: bw, h: 40 };
    return { notePin, notePaper: { box, lines, share, close } };
  }

  /** 小橘名片：教程期间是一行胶囊；之后多一行升级进度，有心愿时再多一行心愿 */
  private cardRect(top: ReturnType<typeof homeTop>): Rect {
    const h = this.state.tutorialActive ? HUD_HEIGHT : this.todayWish() ? 114 : 70;
    return { x: top.hud.left, y: top.hud.y, w: top.cardW, h };
  }

  /** 推荐提示：工具栏（和「客厅 / 卧室」）上方的一张纸条，一句话加两个按钮，不挡名片 */
  private recommendLayout(tabs: Rect, dock: Rect) {
    if (!this.recommend) return null;
    const d = this.ctx.display;
    const w = Math.min(d.width - 28, 340);
    const h = 96;
    const bottom = (this.showTabs() ? tabs.y : dock.y) - 10;
    const box = { x: (d.width - w) / 2, y: bottom - h, w, h };
    const bw = (w - 36) / 2;
    return {
      box,
      later: { x: box.x + 12, y: box.y + h - 50, w: bw, h: 40 },
      share: { x: box.x + 24 + bw, y: box.y + h - 50, w: bw, h: 40 },
    };
  }

  private hintLines(w: number): string[] {
    if (!this.hint) return [];
    return wrapText(this.ctx.display.ctx, this.hint.text, w - 24, { size: 12 });
  }

  private hintRect(card: Rect): Rect | null {
    if (!this.hint || this.clock >= this.hint.until) return null;
    const w = Math.min(262, this.ctx.display.width - 28);
    return { x: card.x, y: card.y + card.h + 10, w, h: this.hintLines(w).length * 18 + 18 };
  }

  /** 名片（和说明纸条）占了顶部，提示文字排在它们下面 */
  toastY(): number {
    if (this.state.tutorialActive) return topStack(this.ctx.display).toast;
    const L = this.layout();
    const bottom = L.hint ? L.hint.y + L.hint.h : L.card.y + L.card.h;
    return bottom + 8;
  }

  /** 切换栏里有哪些房间（开放了的） */
  private tabRooms(): RoomId[] {
    return ROOM_LIST.filter((room) => roomUnlocked(this.state, room));
  }

  private tabRect(tabs: Rect, room: RoomId): Rect {
    const rooms = this.tabRooms();
    const i = Math.max(0, rooms.indexOf(room));
    const w = (tabs.w - 6) / rooms.length;
    return { x: tabs.x + 3 + i * w, y: tabs.y + 3, w, h: tabs.h - 6 };
  }

  private showTabs(): boolean {
    return !this.state.tutorialActive && roomUnlocked(this.state, 'bedroom');
  }

  /** 第 i 格（tray 是整个底栏，格子排在 trayInner 里） */
  private traySlot(tray: Rect, i: number): Rect {
    return traySlotAt(trayInner(tray), i, this.trayScroll);
  }

  private maxTrayScroll(tray: Rect): number {
    return trayMaxScroll(trayInner(tray), this.trayEntries().length);
  }

  /** 小橘在做动作、或「小橘自己溜回来了」开着时，新照片、纪念卡先排队（礼物排在照片前面） */
  /* ---------- 电脑上的键盘、滚轮 ---------- */

  /** Esc：先收下礼物卡，再依次关设置、家具店、篮子、布置、小纸条、推荐纸条 */
  escape(now: number): boolean {
    if (this.adoptCard) return this.adoptByKey(now);
    if (this.state.home.pendingArrival && !this.decor) return this.claimByKey(now);
    if (this.settings) return this.settings.escape(), true;
    if (this.festivalSheet) return this.festivalSheet.escape(), true;
    if (this.shop) return this.shop.escape(), true;
    if (this.basket) return this.basket.escape(), true;
    if (this.decor) return this.decor.escape(), true;
    if (this.noteOpen || this.recommend) {
      this.noteOpen = false;
      this.recommend = false;
      this.ctx.audio?.playSound('tap');
      return true;
    }
    return false;
  }

  /** 空格、回车：只用来收下「小橘自己溜回来了」的礼物卡 */
  confirm(now: number): boolean {
    if (this.adoptCard) return this.adoptByKey(now);
    // 礼物卡盖在家具店、设置、篮子上面（只有布置模式在它上面）
    if (this.state.home.pendingArrival && !this.decor) return this.claimByKey(now);
    return false;
  }

  /** 和点「欢迎回家」一样；刚弹出 0.3 秒内不算 */
  private adoptByKey(now: number): boolean {
    if (now - (this.adoptCard?.start ?? now) < 300) return true;
    this.ctx.audio?.playSound('tap');
    this.closeAdoptCard(now);
    return true;
  }

  /** 复用同一张礼物卡在相同画布尺寸下的排版，避免每帧或触摸滑动时反复调用 measureText */
  private arrivalLayoutFor(a: OutingArrival): ArrivalLayout {
    const { display } = this.ctx;
    const { width: w, height: h, safeArea, ctx } = display;
    const c = this.arrivalCache;
    if (c && c.arrival === a && c.ctx === ctx && c.w === w && c.h === h && c.top === safeArea.top && c.bottom === safeArea.bottom) {
      return c.layout;
    }
    if (c && c.arrival !== a) {
      this.arrivalScroll = 0;
      this.arrivalPress = null;
      this.arrivalStart = null;
    }
    const layout = arrivalLayout(ctx, display, a);
    this.arrivalCache = { arrival: a, ctx, w, h, top: safeArea.top, bottom: safeArea.bottom, layout };
    this.arrivalScroll = Math.max(0, Math.min(layout.maxScroll, this.arrivalScroll));
    return layout;
  }

  /** 和点「收进藏宝盒」一样；刚弹出 0.3 秒内不算（防连按误触） */
  private claimByKey(now: number): boolean {
    if (now - (this.arrivalStart ?? now) < 300) return true;
    this.arrivalPress = null;
    this.arrivalScroll = 0;
    this.arrivalCache = null;
    this.ctx.audio?.playSound('photo');
    this.ctx.game.claimArrival();
    return true;
  }

  wheel(dy: number): void {
    // 礼物卡盖着时不滚后面的列表；矮屏正文放不下时用滚轮上下滚动礼物卡正文
    const arrival = this.state.home.pendingArrival;
    if (arrival && !this.decor) {
      const L = this.arrivalLayoutFor(arrival);
      if (L.maxScroll > 0) this.arrivalScroll = Math.max(0, Math.min(L.maxScroll, this.arrivalScroll + dy));
      return;
    }
    if (this.settings) this.settings.wheel(dy);
    else if (this.shop) this.shop.wheel(dy);
    else if (this.basket) this.basket.wheel(dy);
  }

  /** 猫在做动作、礼物卡或雪球入住纪念卡开着时，新照片、纪念卡先排队（入住拍到的「第一次进门」等「欢迎回家」之后再弹） */
  busy(now: number): boolean {
    return this.catAnim.busy(now) || this.xq.anim.busy(now) || !!this.state.home.pendingArrival || !!this.adoptCard;
  }

  /* ---------- 绘制 ---------- */

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    this.clock = now;
    // 在家里一直不操作：每分钟告诉游戏一次「玩家还在家」，游戏意外关闭再打开时不会把这段算成离家
    const t = this.ctx.game.time;
    if (t - this.presenceAt >= PRESENCE_MS) {
      this.presenceAt = t;
      this.ctx.game.stayHome();
    }
    // 呼噜震动：摸成功后每隔 120 毫秒轻震一下
    // 晚了太多的（切到后台又回来）直接丢掉，不在回来时补震
    while (this.purrAt.length && now >= this.purrAt[0]!) {
      const at = this.purrAt.shift()!;
      if (now - at <= PURR_LATE_MS) this.ctx.audio?.vibrate();
    }
    // 久别重逢：礼物卡、照片、纪念卡、家具店、设置、篮子、便利贴……任何东西盖着画面时先等着；
    // 愣到一半又弹出东西，也先停下，关掉之后重新愣 0.9 秒，再慢悠悠走过来冒一句话
    if (this.reunion) {
      const covered = this.sheetOpen || this.noteOpen || this.ctx.overlayOpen;
      if (covered && this.reunion.at !== null) {
        this.reunion.at = null;
        if (this.bubble?.text === '……') this.bubble = null;
      } else if (!covered && this.reunion.at === null) {
        this.reunion.at = now + REUNION_PAUSE_MS;
        this.bubble = { text: '……', until: this.reunion.at };
      }
    }
    if (this.reunion && this.reunion.at !== null && now >= this.reunion.at) {
      const { line, room } = this.reunion;
      this.reunion = null;
      // 还在原来的房间、没在走：从原地走向房间里的另一个站位（不用家具偏好那句话，说重逢这句）。
      // 愣着的时候玩家切了房间，小橘已经跟着走进新房间了，只冒这句话，不再打断它正在走的路
      if (room === this.room && !this.walk) this.arrive('enter');
      this.bubble = { text: line, until: now + REUNION_LINE_MS };
    }
    // 待在家里时到了小橘回来的时间：结算回来，弹出它叼回来的东西
    const trip = this.state.home.outing;
    if (trip && this.ctx.game.time >= trip.returnAt) {
      this.ctx.game.checkOuting();
      this.outPaper = 'open';
      this.syncCatRoom(now);
      this.arrive('enter');
      // 它不在时买的家具：现在回来了才去用、拍照（只用它所在房间的）
      this.settleFurnitureHere();
    }
    this.syncCatRoom(now);
    const L = this.layout(now);
    const { images, display } = this.ctx;
    const roomDef = ROOMS[this.room];
    const shownLight = drawSceneBackground(ctx, this.ctx, roomDef.image, L.frame, roomDef.edge);
    const ready = shownLight !== null;
    // 卧室的图在分包里，刚开放时可能还在下载
    if (!ready) text(ctx, '房间布置中…', display.width / 2, display.height * 0.4, { size: 15, color: COLORS.inkSoft });
    // 四季氛围粒子（PR D）：客厅窗外、阳台敞开的那边，画在家具和猫后面；
    // 按实际画出来的光照（夜景、雨景加载失败退回日景时，不在晴天的图上画萤火虫和雪花）
    // 节日期间（圣诞）：晴天也飘雪，夹几颗暖金小星星
    else {
      const festivalOn = !!festivalProgress(this.state, this.ctx.game.time);
      drawSeasonParticles(ctx, this.room, L.frame, windowParticleKind(festivalOn, seasonOf(this.ctx.game.time), shownLight), now);
    }

    const decor = this.decor;
    // 两只猫各按自己的脚底和家具排前后（雪球站得更靠前时画在小橘前面）
    const xqDraw = L.xueqiu ? [{
      feetY: L.xueqiu.y + L.xueqiu.h,
      draw: () => {
        ctx.save();
        if (decor) ctx.globalAlpha = 0.75;
        this.drawResidentXueqiu(ctx, L.xueqiu!, now);
        ctx.restore();
      },
    }] : [];
    this.furnRects = drawRoomContents(ctx, images, this.room, decor ? decor.layoutForDraw() : this.state.home.layout, L.frame,
      L.cat.y + L.cat.h, () => {
        if (this.catRoom !== this.room) return;
        // 布置时小橘半透明，方便看清身后的家具
        ctx.save();
        if (decor) ctx.globalAlpha = 0.75;
        this.drawCat(ctx, L.cat, now);
        ctx.restore();
      }, { lifted: decor?.lifted, view: roomViewRect(display), others: xqDraw, skin: ready ? this.state.home.activeSkin : undefined });
    // 雪球头顶的话在两只猫和家具都画完后再画，不被前面的小橘尾巴、家具挡住
    const xb = this.xq.bubble;
    if (xb && now >= xb.until) this.xq.bubble = null;
    else if (xb && L.xueqiu && !decor) this.drawSmallBubble(ctx, xb.text, { ...L.xueqiu, x: L.xueqiu.x + this.xqDrawn.motion.dx, y: L.xueqiu.y + this.xqDrawn.motion.dy }, Math.min(1, (xb.until - now) / BUBBLE_FADE_MS));
    // 门口的雪球画在篮子后面（篮子挡住它的一点点身子，像凑在篮子边）
    if (L.stray) {
      const s = this.state.home.stray!;
      drawXueqiu(ctx, images, s.trust === 0 ? 'peek' : s.ate ? 'eat' : 'idle', L.stray);
    }
    this.drawStrayLeaving(ctx, now);
    if (L.basket) this.drawBasket(ctx, L.basket.image, L.basket.tag);
    if (decor) {
      this.drawTabs(ctx, L.tabs);
      decor.draw(ctx, this.decorFrame(L), now);
    } else {
      this.drawDock(ctx, L);
      this.drawTabs(ctx, L.tabs);
      this.drawCard(ctx, L);
      this.drawTopButtons(ctx, L);
      this.drawHint(ctx, L.hint, now);
      this.drawRecommend(ctx, L.recommend);
      this.drawOut(ctx, L);
      this.drawNote(ctx, L);
    }
    if (this.wishToast && !this.catAnim.busy(now) && !this.xq.anim.busy(now)) {
      this.ctx.toast(this.wishToast);
      this.wishToast = null;
    }
    // 节日活动期第一次回到家：底部暖色纸条提一句入口在哪（每期一次，不弹窗）
    if (!this.sheetOpen && !this.ctx.overlayOpen) {
      const fest = festivalProgress(this.state, this.ctx.game.time);
      if (fest && !fest.progress.introShown) {
        this.ctx.game.markFestivalIntro();
        this.ctx.toast(fest.festival.def.intro);
      }
    }
    this.shop?.draw(ctx);
    this.settings?.draw(ctx);
    this.festivalSheet?.draw(ctx, now);
    this.basket?.draw(ctx);
    const arrival = this.state.home.pendingArrival;
    if (arrival && !decor) {
      const L = this.arrivalLayoutFor(arrival);
      this.arrivalStart ??= now;
      drawArrival(ctx, display, images, arrival, Math.min(1, (now - this.arrivalStart) / 300), this.arrivalScroll, L);
    } else {
      this.arrivalStart = null;
      this.arrivalScroll = 0;
      this.arrivalPress = null;
      this.arrivalCache = null;
    }
    if (this.adoptCard) {
      this.adoptCard.start ??= now;
      drawAdoptionCard(ctx, display, images, Math.min(1, (now - this.adoptCard.start) / 300), this.ctx.canShare);
    }
  }

  /**
   * 住进来的雪球：被摸、逗、喂时做动作，走路时逐帧走，平时饿了等在原地、夜里睡觉、冷却中点它开心一下。
   * 记下这一帧画的是哪张、有没有翻转、跳起多高，点击按它判断
   */
  private drawResidentXueqiu(ctx: CanvasRenderingContext2D, r: Rect, now: number): void {
    const { images } = this.ctx;
    const a = this.xq.anim;
    const play = a.get('play', now);
    const pet = a.get('pet', now);
    const eat = a.get('eat', now);
    const walk = play === null && pet === null && eat === null ? this.xueqiuWalkProgress(now) : null;
    const feet = { x: r.x + r.w / 2, y: r.y + r.h };
    const interactKind = play !== null ? 'play' : eat !== null ? 'eat' : null;
    const interactP = play ?? eat;
    const interactData = interactKind ? a.data<CareAnimData>(interactKind) : undefined;
    const motion = interactKind && interactP !== null ? catInteractMotion(interactKind, interactP, r, interactData) : null;
    let pose: XueqiuPose;
    let dy = 0;
    let flip = false;
    let usingWalk = true;
    if (play !== null) {
      pose = playInteractPose(play, interactData);
      flip = catInteractFlip('play', play, interactData);
    } else if (eat !== null) {
      pose = eatInteractPose(eat, interactData);
      usingWalk = interactData?.eatUseWalk ?? !!xueqiuKey(images, pose)?.endsWith('_walk');
      flip = catInteractFlip('eat', eat, interactData, usingWalk);
    } else if (pet !== null) pose = 'pet';
    else if (walk !== null) {
      // 4 帧都在才逐帧走，否则用一张走路图滑过去；走路图朝右，往左走时水平翻转
      const i = Math.floor((now - (this.xq.walk?.start ?? now)) / WALK_FRAME_MS) % 4;
      const frames = ([1, 2, 3, 4] as const).every((k) => images.get(`cat_xueqiu_walk_${k}`));
      pose = frames ? `walk_${(i + 1) as 1 | 2 | 3 | 4}` : 'walk';
      dy = -(i % 2) * 0.012 * r.h;
      flip = this.xq.facingLeft;
    } else {
      const hungry = isHungry(this.state.cats[SECOND_CAT]!) && !this.state.tutorialActive;
      pose = hungry ? 'hungry' : this.sleeping() ? 'sleep' : now < this.xq.happyUntil ? 'happy' : 'idle';
    }
    const drawnMotion = motion ?? (dy === 0 ? IDENTITY_MOTION : { ...IDENTITY_MOTION, dy });
    this.xqDrawn = { key: xueqiuKey(images, pose), flip, dy: drawnMotion.dy, motion: drawnMotion };
    ctx.save();
    if (motion) {
      applyCatMotion(ctx, feet, motion, flip);
      drawXueqiu(ctx, images, pose, { x: -r.w / 2, y: -r.h, w: r.w, h: r.h });
    } else {
      if (flip) {
        ctx.translate(r.x + r.w / 2, 0);
        ctx.scale(-1, 1);
        ctx.translate(-(r.x + r.w / 2), 0);
      }
      drawXueqiu(ctx, images, pose, { ...r, y: r.y + dy });
    }
    ctx.restore();
    if (interactKind && interactP !== null) {
      drawCatInteract(ctx, images, interactKind, interactP, r, this.ctx.display.width, interactData, usingWalk);
    }
    if (pet !== null) this.drawHearts(ctx, feet, r, pet);
  }

  /** 摸成功时头顶飘起三颗心 */
  private drawHearts(ctx: CanvasRenderingContext2D, feet: Point, r: Rect, t0: number): void {
    for (let k = 0; k < 3; k++) {
      const t = easeOut(Math.min(1, t0 * 1.3 - k * 0.12));
      if (t <= 0) continue;
      text(ctx, '♥', feet.x + (k - 1) * r.w * 0.18, r.y + r.h * 0.2 - t * 40, { size: 22, color: `rgba(246, 138, 160, ${1 - t})` });
    }
  }

  /** 点过门口的雪球：在原地淡出，第一次头顶冒「盯……」 */
  private drawStrayLeaving(ctx: CanvasRenderingContext2D, now: number): void {
    const s = this.strayLeaving;
    if (!s || this.room !== 'entrance') return;
    const t = now - s.start;
    if (t >= Math.max(STRAY_LEAVE_MS, s.bubble ? STRAY_BUBBLE_MS : 0)) {
      this.strayLeaving = null;
      return;
    }
    if (t < STRAY_LEAVE_MS) {
      ctx.save();
      ctx.globalAlpha = 1 - t / STRAY_LEAVE_MS;
      drawXueqiu(ctx, this.ctx.images, s.pose, s.rect);
      ctx.restore();
    }
    if (s.bubble) this.drawSmallBubble(ctx, s.bubble, s.rect, Math.min(1, (STRAY_BUBBLE_MS - t) / BUBBLE_FADE_MS));
  }

  /** 雪球头顶的小气泡：夹在屏幕里 */
  private drawSmallBubble(ctx: CanvasRenderingContext2D, line: string, r: Rect, alpha: number): void {
    const w = Math.max(96, [...line].length * 13 + 28);
    const x = Math.max(8, Math.min(this.ctx.display.width - w - 8, r.x + r.w / 2 - w / 2));
    const b = { x, y: Math.max(8, r.y + r.h * 0.12), w, h: 34 };
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    card(ctx, b, 17);
    text(ctx, line, b.x + b.w / 2, b.y + 17, { size: 13 });
    ctx.restore();
  }

  /** 门口小篮子：空的 / 装好了的（装好了的在篮口露出放进去的东西），下面一个小标签 */
  /** 门口篮子画的是哪张图（没下载完返回 undefined，画占位） */
  private basketKey(): string | undefined {
    const key = this.state.home.basket ? 'ui_basket_full' : 'ui_basket_empty';
    return this.ctx.images.get(key) ? key : undefined;
  }

  private drawBasket(ctx: CanvasRenderingContext2D, r: Rect, tag: Rect): void {
    const { images } = this.ctx;
    const b = this.state.home.basket;
    const img = images.get(b ? 'ui_basket_full' : 'ui_basket_empty');
    if (img) drawContain(ctx, img, r);
    else fillRound(ctx, basketPlaceholder(r), 10, '#d9a86c');
    if (b) drawItemIcon(ctx, images.get(`item_${b.item}`), b.item, { x: r.x + r.w * 0.3, y: r.y + r.h * 0.08, w: r.w * 0.4, h: r.w * 0.4 });
    fillRound(ctx, tag, 10, 'rgba(255, 250, 242, 0.9)');
    text(ctx, '门口篮子', tag.x + tag.w / 2, tag.y + tag.h / 2, { size: 11, bold: true, color: COLORS.inkSoft });
  }

  /** 小橘出门时的纸条或收起后的小胶囊 */
  private drawOut(ctx: CanvasRenderingContext2D, L: ReturnType<HomeScene['layout']>): void {
    if (L.outChip) {
      card(ctx, L.outChip, 17, 'rgba(255, 243, 226, 0.96)');
      text(ctx, '小橘出门了', L.outChip.x + L.outChip.w / 2, L.outChip.y + L.outChip.h / 2, { size: 13, bold: true, color: COLORS.orangeDark });
      return;
    }
    const P = L.outBox;
    if (!P) return;
    card(ctx, P.box, 18, '#fff3e2');
    P.lines.forEach((line, i) => text(ctx, line, P.box.x + P.box.w / 2, P.box.y + 22 + i * 20, { size: 14 }));
    if (P.left && P.leftLabel) pillButton(ctx, P.left, P.leftLabel, this.outPaper === 'confirm');
    pillButton(ctx, P.right, P.rightLabel, false);
  }

  /** 正在进食或逗玩时沿用开场锁定的成长阶段，避免中途 growth 分包到达导致小橘突然变大与道具跳位 */
  private lockedCatStage(now: number): CatStage | undefined {
    if (this.catAnim.get('eat', now) !== null) return this.catAnim.data<CareAnimData>('eat')?.catStage;
    if (this.catAnim.get('play', now) !== null) return this.catAnim.data<CareAnimData>('play')?.catStage;
    return undefined;
  }

  /** 现在画哪个成长阶段：互动动画期间沿用开场阶段，否则成长立绘的分包没到时退回小奶猫 */
  private catStage(now = this.clock): CatStage {
    return this.lockedCatStage(now) ?? shownStage(this.ctx.images, this.state.cats[PRIMARY_CAT].level);
  }

  /** 分包的姿势未到时，使用已经能画出的表情（见 catArt.catImage 的回退顺序） */
  private catImage(pose: CatPose, now = this.clock) {
    return catImage(this.ctx.images, this.catStage(now), pose);
  }

  /** drawCat 用：取立绘的同时记下画的是哪张，点击按它的轮廓判断 */
  private drawnCatImage(pose: CatPose, now = this.clock) {
    const stage = this.catStage(now);
    this.catDrawn = { key: catImageKey(this.ctx.images, stage, pose), flip: false, dy: 0, motion: IDENTITY_MOTION, squish: 0 };
    return catImage(this.ctx.images, stage, pose);
  }

  private sleeping(): boolean {
    return !this.state.tutorialActive && this.ctx.game.sceneLight === 'night';
  }

  /** 看着小橘入睡就留在原房间；首次夜里回家时优先睡卧室，没解锁则睡客厅。 */
  private get restingRoom(): RoomId | null {
    if (!this.sleeping()) return null;
    return this.catRoom ?? (roomUnlocked(this.state, 'bedroom') ? 'bedroom' : 'livingroom');
  }

  /**
   * 饿了的小橘守在原来的房间等饭，不跟着换房间（饿了不走动：以前直接出现在新房间，看起来像瞬移）。
   * 刚进家时还没在哪个房间，就在玩家进的这个房间
   */
  private get hungryRoom(): RoomId | null {
    if (this.state.tutorialActive || !isHungry(this.state.cats[PRIMARY_CAT])) return null;
    return this.catRoom ?? this.room;
  }

  /** 小橘待着不动的房间：夜里睡觉、饿着等饭（睡觉优先）；null 表示跟着玩家走 */
  private get stayRoom(): RoomId | null {
    return this.restingRoom ?? this.hungryRoom;
  }

  /** 醒着跟随的雪球跟哪个房间：小橘在家时跟小橘（饿着守在哪就在哪），小橘出门时跟玩家 */
  private xiaojuLeadRoom(): RoomId {
    return (!this.catOut && this.hungryRoom) || this.room;
  }

  /**
   * 每只猫现在在哪个房间（新家具的第一次使用只在这里结算）：小橘出门时没有它；
   * 雪球按它自己的房间（没住进来没有它）
   */
  private catRooms(): Partial<Record<CatId, RoomId>> {
    const rooms: Partial<Record<CatId, RoomId>> = {};
    if (!this.catOut) rooms[PRIMARY_CAT] = this.stayRoom ?? this.room;
    const xq = this.xueqiuRoom();
    if (xq) rooms[SECOND_CAT] = xq;
    return rooms;
  }

  /**
   * 换到小橘不在的房间（它饿着在别处等饭）：托盘里有东西时提示文字被挤掉了，弹一句告诉玩家它在哪（PR #65 审查）
   */
  private hintCatAway(): void {
    const away = !this.catOut && this.hungryRoom && this.hungryRoom !== this.room ? this.awayHint : null;
    if (away && this.trayEntries().length > 0) this.toastAway();
  }

  /**
   * 弹「小橘在哪」的提示。排在别的提示后面时，轮到它才再看一眼：已经喂饱、或者玩家回到小橘身边了就不显示
   * （进房间时弹的、在空房间点食物弹的都走这里，PR #65 复审）
   */
  private toastAway(): void {
    const away = this.awayHint;
    if (away) this.ctx.toast(away, away, () => this.awayHint === away);
  }

  private syncCatRoom(now: number): void {
    // 小橘自己溜出门了：哪个房间都没有它
    if (this.catOut) {
      this.catRoom = null;
      this.stopWalk(now);
      return;
    }
    const stay = this.stayRoom;
    this.catRoom = stay ?? this.room;
    if (stay) this.stopWalk(now);
  }

  /** 小橘现在在不在外面 */
  get catOut(): boolean {
    return isCatOut(this.state, this.ctx.game.time);
  }

  private get awayHint(): string | null {
    if (this.catOut) return '小橘溜出门玩啦，等它回来再给它吧';
    if (!this.catRoom || this.catRoom === this.room) return null;
    return this.restingRoom ? `小橘在${ROOM_NAMES[this.catRoom]}休息` : `小橘饿着肚子在${ROOM_NAMES[this.catRoom]}等你`;
  }

  /** 名片沿用房间里的小橘；null 表示房间里没猫，undefined 表示立绘还没加载。 */
  cardCatImage(room: RoomId) {
    if (this.catOut) return null;
    const resting = this.restingRoom;
    if (resting && resting !== room) return null;
    if (resting) return this.catImage(isHungry(this.state.cats[PRIMARY_CAT]) ? 'hungry' : 'sleep');
    // 饿着在别的房间等饭：这个房间的名片上没有它
    const hungry = this.hungryRoom;
    if (hungry && hungry !== room) return null;
    return this.catImage('idle');
  }

  /** 饿了优先于睡觉，与 drawCat 选立绘的顺序一致 */
  private bubbleMood(): CatBubbleMood {
    if (isHungry(this.state.cats[PRIMARY_CAT])) return 'hungry';
    return this.sleeping() ? 'sleep' : 'normal';
  }

  private drawCat(ctx: CanvasRenderingContext2D, r: Rect, now: number): void {
    const play = this.catAnim.get('play', now);
    const pet = this.catAnim.get('pet', now);
    const eat = this.catAnim.get('eat', now);
    const feet = { x: r.x + r.w / 2, y: r.y + r.h };
    const cat = this.state.cats[PRIMARY_CAT];
    const hungry = isHungry(cat) && !this.state.tutorialActive;
    const walking = this.walkProgress(now) !== null && play === null && eat === null && pet === null;

    const body = { x: -r.w / 2, y: -r.h, w: r.w, h: r.h };
    ctx.save();
    // 果冻手感：按住时以脚底为准压扁 6%（变矮变宽），抬手后 Q 弹几下回正
    const sq = this.squishAmount(now);
    if (sq !== 0) {
      ctx.translate(feet.x, feet.y);
      ctx.scale(1 + sq * 0.7, 1 - sq);
      ctx.translate(-feet.x, -feet.y);
    }
    let eatUsingWalk = true;
    if (play !== null) {
      const data = this.catAnim.data<CareAnimData>('play');
      const m = catInteractMotion('play', play, r, data);
      const pose = playInteractPose(play, data);
      const flip = catInteractFlip('play', play, data);
      applyCatMotion(ctx, feet, m, flip);
      drawContain(ctx, this.drawnCatImage(pose, now), body);
      // 记下完整形变与朝向：点击按逆变换判断实际画出来的轮廓
      this.catDrawn.flip = flip;
      this.catDrawn.dy = m.dy;
      this.catDrawn.motion = m;
    } else if (eat !== null) {
      const data = this.catAnim.data<CareAnimData>('eat');
      const m = catInteractMotion('eat', eat, r, data);
      const pose = eatInteractPose(eat, data);
      eatUsingWalk = data?.eatUseWalk ?? !!catImageKey(this.ctx.images, this.catStage(now), pose)?.endsWith('_walk');
      const flip = catInteractFlip('eat', eat, data, eatUsingWalk);
      applyCatMotion(ctx, feet, m, flip);
      drawContain(ctx, this.drawnCatImage(pose, now), body);
      this.catDrawn.flip = flip;
      this.catDrawn.dy = m.dy;
      this.catDrawn.motion = m;
    } else if (pet !== null) {
      const bounce = Math.sin(pet * Math.PI * 3) * (1 - pet) * 0.04;
      const m: CatBodyMotion = { dx: 0, dy: 0, scaleX: 1 + bounce, scaleY: 1 - bounce, rot: 0 };
      applyCatMotion(ctx, feet, m);
      drawContain(ctx, this.drawnCatImage('pet', now), body);
      this.catDrawn.dy = 0;
      this.catDrawn.motion = m;
    } else if (walking) {
      // 有 4 帧走路图就逐帧播，经过帧身体略高；分包没到时用一张 cat_walk 一颠一颠滑过去
      const elapsed = now - (this.walk?.start ?? now);
      const stage = this.catStage(now);
      const frames = walkFrames(this.ctx.images, stage);
      const i = Math.floor(elapsed / WALK_FRAME_MS) % 4;
      const frame = frames?.[i];
      const bob = frame ? (i % 2) * 0.012 : Math.abs(Math.sin((elapsed / (WALK_MIN_MS / 2)) * Math.PI)) * 0.015;
      const m: CatBodyMotion = { ...IDENTITY_MOTION, dy: -bob * r.h };
      ctx.translate(feet.x, feet.y - bob * r.h);
      if (this.facingLeft) ctx.scale(-1, 1);
      drawContain(ctx, frame ?? this.drawnCatImage('walk', now), body);
      if (frame) this.catDrawn = { key: catKey(stage, `walk_${(i + 1) as 1 | 2 | 3 | 4}`), flip: false, dy: 0, motion: IDENTITY_MOTION, squish: 0 };
      this.catDrawn.flip = this.facingLeft;
      this.catDrawn.dy = m.dy;
      this.catDrawn.motion = m;
    } else {
      // 呼吸：身体轻微起伏
      const breath = Math.sin(now / 700) * 0.012;
      // 冷却中被点：以脚底为准轻轻弹一下（约 3%）
      const poke = progress(now, this.pokeStart, POKE_MS);
      const pop = poke < 1 ? Math.sin(poke * Math.PI) * 0.03 : 0;
      const m: CatBodyMotion = { dx: 0, dy: 0, scaleX: (1 - breath / 2) * (1 + pop), scaleY: (1 + breath) * (1 + pop), rot: 0 };
      applyCatMotion(ctx, feet, m);
      const pose = hungry ? 'hungry' : this.sleeping() ? 'sleep'
        : cat.mood >= balance().cat.rareMomentMoodAbove ? 'happy' : 'idle';
      drawContain(ctx, this.drawnCatImage(pose, now), body);
      this.catDrawn.dy = 0;
      this.catDrawn.motion = m;
    }
    this.catDrawn.squish = sq;
    ctx.restore();

    if (play !== null) {
      drawCatInteract(ctx, this.ctx.images, 'play', play, r, this.ctx.display.width, this.catAnim.data<CareAnimData>('play'));
    } else if (eat !== null) {
      drawCatInteract(ctx, this.ctx.images, 'eat', eat, r, this.ctx.display.width, this.catAnim.data<CareAnimData>('eat'), eatUsingWalk);
    }

    if (pet !== null) {
      for (let k = 0; k < 3; k++) {
        const t = easeOut(Math.min(1, pet * 1.3 - k * 0.12));
        if (t <= 0) continue;
        text(ctx, '♥', feet.x + (k - 1) * r.w * 0.18, r.y + r.h * 0.2 - t * 40, {
          size: 22,
          color: `rgba(246, 138, 160, ${1 - t})`,
        });
      }
    }

    const shown = this.bubble && now < this.bubble.until ? this.bubble : null;
    if (!shown) this.bubble = null;
    // 小反应气泡在抚摸动画里也照画；它临时盖住「肚子饿了……」，结束后常驻的那句自己回来
    const idle = play === null && pet === null && eat === null;
    const line = shown?.text ?? (idle && hungry ? '肚子饿了……' : null);
    if (!line) return;
    const w = Math.max(128, [...line].length * 13 + 28);
    const L = this.layout(now);
    const below = (L.hint ? L.hint.y + L.hint.h : L.card.y + L.card.h) + 6;
    // 小橘从屏幕边上进来时，气泡夹在屏幕里，不裁掉台词开头
    const bubble = { x: Math.max(8, Math.min(this.ctx.display.width - w - 8, feet.x - w / 2)), y: Math.max(r.y - 8, below), w, h: 34 };
    ctx.save();
    if (shown) ctx.globalAlpha = Math.min(1, (shown.until - now) / BUBBLE_FADE_MS);
    card(ctx, bubble, 17);
    text(ctx, line, bubble.x + bubble.w / 2, bubble.y + 17, { size: 13 });
    ctx.restore();
  }

  /** 小橘名片：等级、升级进度、今日心愿 */
  private drawCard(ctx: CanvasRenderingContext2D, L: ReturnType<HomeScene['layout']>): void {
    const { images } = this.ctx;
    // 名片和底部的食物、玩具给的是同一只：这个房间里现在照顾的那只；两只都不在时显示点过的那只
    const shown = this.careTarget() ?? (this.selected === SECOND_CAT && this.state.cats[SECOND_CAT] ? SECOND_CAT : PRIMARY_CAT);
    const cat = this.state.cats[shown]!;
    const name = CAT_NAMES[shown];
    const r = L.card;
    if (this.state.tutorialActive) {
      card(ctx, r, r.h / 2);
      drawContain(ctx, images.get('ui_heart'), { x: r.x + 6, y: r.y + 5, w: 24, h: 24 });
      text(ctx, `小橘 · 亲密度 ${cat.level} 级`, r.x + 34, r.y + r.h / 2, { size: 13, bold: true, align: 'left' });
      return;
    }
    card(ctx, r, 18, 'rgba(255, 250, 242, 0.96)');
    drawContain(ctx, images.get('ui_heart'), { x: r.x + 12, y: r.y + 10, w: 22, h: 22 });
    const showName = r.w >= 190;
    // 窄屏放不下名字：两只猫都在家时把名字并进标签（「雪球 8 级」），给东西前看得出是哪只
    const level = !showName && this.state.cats[SECOND_CAT] ? `${name} ${cat.level} 级` : `亲密度 ${cat.level} 级`;
    if (showName) text(ctx, name, r.x + 40, r.y + 21, { size: 15, bold: true, align: 'left' });
    const chipX = r.x + (showName ? 76 : 40);
    const chip = { x: chipX, y: r.y + 12, w: [...level].length * 11 + 10, h: 18 };
    fillRound(ctx, chip, 9, COLORS.orange);
    text(ctx, level, chip.x + chip.w / 2, chip.y + 9, { size: 11, bold: true, color: '#fff' });

    // 升级进度：等级只升不降，老存档的亲密度可能还没到本级新门槛，进度从 0 算
    const { levelXp, maxLevel } = balance().cat;
    const max = cat.level >= maxLevel;
    const from = levelXp[cat.level - 1] ?? 0;
    const to = levelXp[cat.level] ?? from;
    const frac = max ? 1 : Math.max(0, Math.min(1, (cat.xp - from) / Math.max(1, to - from)));
    const bar = { x: r.x + 12, y: r.y + 40, w: r.w - 24, h: 5 };
    fillRound(ctx, bar, 2.5, 'rgba(104, 74, 55, 0.12)');
    if (frac > 0) fillRound(ctx, { ...bar, w: Math.max(5, bar.w * frac) }, 2.5, COLORS.orange);
    const need = Math.max(1, to - cat.xp);
    const caption = max ? `已经是和${name}最亲近的人`
      : r.w >= 180 ? `再攒 ${need} 点亲密度升 ${cat.level + 1} 级` : `还差 ${need} 点升 ${cat.level + 1} 级`;
    text(ctx, caption, r.x + 12, r.y + 56, { size: 10, color: COLORS.inkSoft, align: 'left' });

    const wish = this.todayWish();
    if (!wish || !L.wish) return;
    // 虚线分隔
    ctx.fillStyle = 'rgba(104, 74, 55, 0.25)';
    for (let x = r.x + 12; x < r.x + r.w - 12; x += 7) ctx.fillRect(x, r.y + 68, 4, 1);
    const w = L.wish;
    if (this.button?.kind === 'wish') fillRound(ctx, w, 10, '#fbe6cf');
    const iconBox = { x: w.x + 6, y: w.y + 5, w: 26, h: 26 };
    if (wish.goal.kind === 'pet') drawContain(ctx, images.get('ui_heart'), iconBox);
    else drawItemIcon(ctx, images.get(`item_${wish.goal.item}`), wish.goal.item, iconBox);
    text(ctx, wish.completed ? '今日心愿 · 已完成' : '今日心愿', w.x + 38, w.y + 10, { size: 10, color: COLORS.inkSoft, align: 'left' });
    text(ctx, wishLabel(wish.goal), w.x + 38, w.y + 26, { size: 14, bold: true, align: 'left', color: wish.completed ? '#4f7a45' : COLORS.ink });
    const c = { x: w.x + w.w - 16, y: w.y + w.h / 2 };
    ctx.beginPath();
    ctx.arc(c.x, c.y, 10, 0, Math.PI * 2);
    if (wish.completed) {
      ctx.fillStyle = '#6f9a62';
      ctx.fill();
      text(ctx, '✓', c.x, c.y, { size: 12, bold: true, color: '#fff' });
    } else {
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.orange;
      ctx.stroke();
    }
  }

  private decorFrame(L: ReturnType<HomeScene['layout']>): DecorateFrame {
    return {
      room: this.room, frame: L.frame, dock: L.dock, hud: L.hud,
      floor: (this.showTabs() ? L.tabs.y : L.dock.y) - 6, rects: this.furnRects,
    };
  }

  private drawTopButtons(ctx: CanvasRenderingContext2D, L: ReturnType<HomeScene['layout']>): void {
    const round = (r: Rect, pressed: boolean) => card(ctx, r, r.h / 2, pressed ? '#fbe6cf' : 'rgba(255, 250, 242, 0.96)');
    if (L.decorate) {
      round(L.decorate, this.button?.kind === 'decorate');
      text(ctx, '布置', L.decorate.x + L.decorate.w / 2, L.decorate.y + L.decorate.h / 2, { size: 12, bold: true, color: COLORS.orangeDark });
    }
    if (L.settings) {
      round(L.settings, this.button?.kind === 'settings');
      text(ctx, '⚙', L.settings.x + L.settings.w / 2, L.settings.y + L.settings.h / 2, { size: 20, color: COLORS.inkSoft });
    }
    if (L.share) {
      round(L.share, this.button?.kind === 'share');
      const icon = this.ctx.images.get('ui_camera');
      if (icon) drawContain(ctx, icon, rectAround(center(L.share), 26));
      else text(ctx, '晒', L.share.x + L.share.w / 2, L.share.y + L.share.h / 2, { size: 14 });
    }
    const fest = L.festival ? festivalProgress(this.state, this.ctx.game.time) : null;
    if (L.festival && fest) {
      round(L.festival, this.button?.kind === 'festival');
      const icon = this.ctx.images.get(fest.festival.def.icon);
      if (icon) drawContain(ctx, icon, rectAround(center(L.festival), 30));
      else drawStockingIcon(ctx, rectAround(center(L.festival), 26));
      // 下面一行小字：暖袜夜
      const label = { x: L.festival.x - 8, y: L.festival.y + L.festival.h + 1, w: L.festival.w + 16, h: 15 };
      fillRound(ctx, label, 7.5, 'rgba(255, 250, 242, 0.9)');
      text(ctx, fest.festival.def.shortName, label.x + label.w / 2, label.y + label.h / 2, { size: 10, bold: true, color: '#8a3f2c' });
      // 有能领的站：右上角暖橙小圆点
      if (claimableSteps(this.state, this.ctx.game.time).length > 0) {
        ctx.beginPath();
        ctx.arc(L.festival.x + L.festival.w - 4, L.festival.y + 5, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.orange;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
    }
  }

  /** 点心愿后名片下面的说明纸条，最后一点时间淡出 */
  private drawHint(ctx: CanvasRenderingContext2D, r: Rect | null, now: number): void {
    if (!this.hint) return;
    if (!r) {
      this.hint = null;
      return;
    }
    ctx.save();
    ctx.globalAlpha = Math.min(1, (this.hint.until - now) / HINT_FADE_MS);
    fillRound(ctx, { ...r, y: r.y + 2 }, 14, COLORS.shadow);
    // 指向心愿的小三角
    ctx.beginPath();
    ctx.moveTo(r.x + 20, r.y + 1);
    ctx.lineTo(r.x + 28, r.y - 7);
    ctx.lineTo(r.x + 36, r.y + 1);
    ctx.fillStyle = '#fff3e2';
    ctx.fill();
    fillRound(ctx, r, 14, '#fff3e2');
    this.hintLines(r.w).forEach((line, i) => text(ctx, line, r.x + 12, r.y + 18 + i * 18, { size: 12, align: 'left' }));
    ctx.restore();
  }

  /** 便利贴图标（暖黄方纸、薄荷绿胶带、橘色爪印，代码画）和点开后的纸条 */
  private drawNote(ctx: CanvasRenderingContext2D, L: ReturnType<HomeScene['layout']>): void {
    const pin = L.notePin;
    if (!pin) return;
    const pinImg = this.ctx.images.get('ui_note_pin');
    if (pinImg) drawContain(ctx, pinImg, pin);
    else this.drawNotePinShape(ctx, pin);
    this.drawNotePaper(ctx, L);
  }

  /** 便利贴图还没下载好时用代码画 */
  private drawNotePinShape(ctx: CanvasRenderingContext2D, pin: Rect): void {
    ctx.save();
    ctx.translate(pin.x + pin.w / 2, pin.y + pin.h / 2);
    ctx.rotate(-0.12);
    const s = pin.w * 0.72;
    fillRound(ctx, { x: -s / 2, y: -s / 2 + 2, w: s, h: s }, 4, COLORS.shadow);
    fillRound(ctx, { x: -s / 2, y: -s / 2, w: s, h: s }, 4, '#ffe7a3');
    ctx.fillStyle = 'rgba(150, 205, 180, 0.9)';
    ctx.fillRect(-s * 0.22, -s / 2 - 4, s * 0.44, 8);
    // 小爪印
    ctx.fillStyle = COLORS.orange;
    ctx.beginPath();
    ctx.arc(0, s * 0.1, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
    for (const [dx, dy] of [[-0.17, -0.08], [-0.06, -0.18], [0.06, -0.18], [0.17, -0.08]] as const) {
      ctx.beginPath();
      ctx.arc(dx * s, dy * s, s * 0.055, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawNotePaper(ctx: CanvasRenderingContext2D, L: ReturnType<HomeScene['layout']>): void {
    const P = L.notePaper;
    if (!P) return;
    card(ctx, P.box, 18, '#fff3e2');
    text(ctx, '今天的小纸条', P.box.x + P.box.w / 2, P.box.y + 20, { size: 12, bold: true, color: COLORS.inkSoft });
    P.lines.forEach((line, i) => text(ctx, line, P.box.x + P.box.w / 2, P.box.y + 44 + i * 20, { size: 14 }));
    if (P.share) pillButton(ctx, P.share, '转发这句话', false);
    pillButton(ctx, P.close, '收起');
  }

  private drawRecommend(ctx: CanvasRenderingContext2D, R: ReturnType<HomeScene['recommendLayout']>): void {
    if (!R) return;
    card(ctx, R.box, 18, 'rgba(255, 250, 242, 0.97)');
    text(ctx, '喜欢小橘的话，可以推荐给好友哦', R.box.x + R.box.w / 2, R.box.y + 24, { size: 14, bold: true });
    pillButton(ctx, R.later, '下次再说', false);
    pillButton(ctx, R.share, '推荐给好友');
  }

  private drawTabs(ctx: CanvasRenderingContext2D, tabs: Rect): void {
    if (!this.showTabs()) return;
    card(ctx, tabs, 17, 'rgba(255, 250, 242, 0.94)');
    for (const room of this.tabRooms()) {
      const t = this.tabRect(tabs, room);
      if (room === this.room) fillRound(ctx, t, t.h / 2, COLORS.orange);
      text(ctx, ROOM_NAMES[room], t.x + t.w / 2, t.y + t.h / 2, {
        size: 13,
        bold: true,
        color: room === this.room ? '#fff' : COLORS.ink,
      });
    }
  }

  /** 底部工具栏 */
  private drawDock(ctx: CanvasRenderingContext2D, L: ReturnType<HomeScene['layout']>): void {
    const { images } = this.ctx;
    card(ctx, L.dock, 24, 'rgba(255, 250, 242, 0.97)');
    const dockButton = (r: Rect, img: string, label: string, pressed: boolean) => {
      drawContain(ctx, images.get(img), rectAround({ x: r.x + r.w / 2, y: r.y + 22 }, pressed ? 32 : 36));
      text(ctx, label, r.x + r.w / 2, r.y + 54, { size: 11, bold: true });
    };
    if (L.diary) dockButton(L.diary, 'ui_diary', '日记', this.button?.kind === 'diary');
    if (L.shop) dockButton(L.shop, 'ui_shop', '家具店', this.button?.kind === 'shop');
    if (L.divider !== null) {
      ctx.fillStyle = 'rgba(104, 74, 55, 0.15)';
      ctx.fillRect(L.divider, L.dock.y + 16, 1, L.dock.h - 32);
    }
    // 工作台：橙色圆形主按钮
    const w = L.workshop;
    const c = { x: w.x + w.w / 2, y: w.y + 24 };
    const radius = this.button?.kind === 'workshop' ? 23 : 25;
    ctx.beginPath();
    ctx.arc(c.x, c.y + 2, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(200, 106, 46, 0.35)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.orange;
    ctx.fill();
    drawContain(ctx, images.get('gen_toybox'), rectAround(c, 36));
    text(ctx, '工作台', c.x, w.y + 60, { size: 11, bold: true });
    this.drawTray(ctx, L.tray);
  }

  private drawTray(ctx: CanvasRenderingContext2D, tray: Rect): void {
    const { images } = this.ctx;
    const entries = this.trayEntries();
    if (entries.length === 0) {
      // 有能照顾的猫（比如小橘出门、雪球在家）就提示去做；一只都不在才说等它回来
      const away = this.careTarget() ? null : this.awayHint;
      const lines = wrapText(ctx, away ?? '做个三级以上的玩具或零食带回来', tray.w - 8, { size: 11 });
      lines.forEach((line, i) => text(ctx, line, tray.x + tray.w / 2, tray.y + tray.h / 2 + (i - (lines.length - 1) / 2) * 15, {
        size: 11,
        color: COLORS.inkSoft,
      }));
      return;
    }
    ctx.save();
    ctx.beginPath();
    const inner = trayInner(tray);
    ctx.rect(inner.x, tray.y, inner.w, tray.h);
    ctx.clip();
    const uses = balance().cat.toyUses;
    const wish = this.todayWish();
    entries.forEach((e, i) => {
      const slot = this.traySlot(tray, i);
      const pressed = this.button?.kind === 'tray' && this.button.entry === i;
      const goal = wish && !wish.completed ? wish.goal : null;
      const wished = !!goal && goal.kind === (e.kind === 'toy' ? 'play' : 'feed') && 'item' in goal && goal.item === e.item;
      if (wished) fillRound(ctx, slot, 12, '#fff0dd');
      drawItemIcon(ctx, images.get(`item_${e.item}`), e.item, rectAround({ x: slot.x + slot.w / 2, y: slot.y + 22 }, pressed ? 34 : 38));
      const name = itemName(e.item);
      text(ctx, name, slot.x + slot.w / 2, slot.y + 48, {
        size: [...name].length > 5 ? 9 : 10,
        bold: wished,
        color: wished ? COLORS.orangeDark : COLORS.ink,
      });
      if (e.kind === 'toy') {
        // 玩具剩余次数：几个小圆点
        const left = this.state.home.toys[e.index]?.usesLeft ?? 0;
        for (let k = 0; k < uses; k++) {
          ctx.beginPath();
          ctx.arc(slot.x + slot.w / 2 + (k - (uses - 1) / 2) * 8, slot.y + 60, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = k < left ? COLORS.orange : 'rgba(104, 74, 55, 0.18)';
          ctx.fill();
        }
      } else {
        text(ctx, '零食', slot.x + slot.w / 2, slot.y + 60, { size: 9, color: COLORS.inkSoft });
      }
      if (wished) {
        // 玩具和零食都一样：右上角一个「✦ 心愿」小标签，玩具的次数圆点照旧
        const tag = { x: slot.x + slot.w - 34, y: slot.y, w: 34, h: 14 };
        fillRound(ctx, tag, 7, COLORS.orange);
        text(ctx, '✦ 心愿', tag.x + tag.w / 2, tag.y + 7, { size: 8, bold: true, color: '#fff' });
      }
    });
    ctx.restore();
  }

  /* ---------- 触摸 ---------- */

  private hit(p: Point): Button | null {
    const L = this.layout();
    // 纸条和便签图标都画在心愿说明上方，先处理上层的点击。
    if (L.notePaper) {
      if (L.notePaper.share && inside(p, L.notePaper.share, 2)) return { kind: 'noteShare' };
      if (inside(p, L.notePaper.close, 2)) return { kind: 'noteClose' };
      if (inside(p, L.notePaper.box)) return { kind: 'notePaper' };
    }
    if (L.notePin && inside(p, L.notePin, 3)) return { kind: 'notePin' };
    if (L.outBox) {
      if (L.outBox.left && inside(p, L.outBox.left, 2)) return { kind: 'outLeft' };
      if (inside(p, L.outBox.right, 2)) return { kind: 'outRight' };
      if (inside(p, L.outBox.box)) return { kind: 'outBox' };
    }
    if (L.outChip && inside(p, L.outChip, 2)) return { kind: 'outChip' };
    if (L.hint && inside(p, L.hint, 2)) return { kind: 'hint' };
    if (L.recommend) {
      if (inside(p, L.recommend.share, 2)) return { kind: 'recommend', share: true };
      if (inside(p, L.recommend.later, 2)) return { kind: 'recommend', share: false };
      // 纸条空白处接住点击，不穿透到后面
      if (inside(p, L.recommend.box)) return null;
    }
    if (inside(p, L.workshop, 2)) return { kind: 'workshop' };
    if (!this.state.tutorialActive) {
      if (L.diary && inside(p, L.diary, 2)) return { kind: 'diary' };
      if (L.shop && inside(p, L.shop, 2)) return { kind: 'shop' };
      if (L.settings && inside(p, L.settings, 4)) return { kind: 'settings' };
      if (L.festival && inside(p, { ...L.festival, h: L.festival.h + 16 }, 3)) return { kind: 'festival' };
      if (L.decorate && inside(p, L.decorate, 3)) return { kind: 'decorate' };
      if (L.share && inside(p, L.share, 4)) return { kind: 'share' };
      if (L.wish && inside(p, L.wish, 2)) return { kind: 'wish' };
      if (this.showTabs()) {
        for (const room of this.tabRooms()) if (inside(p, this.tabRect(L.tabs, room), 2)) return { kind: 'room', room };
      }
    }
    if (inside(p, L.tray)) {
      const n = this.trayEntries().length;
      const inner = trayInner(L.tray);
      for (let i = 0; i < n; i++) {
        // 只认可见部分：被裁掉的半格点不到
        const slot = this.traySlot(L.tray, i);
        if (inside(p, slot, 4) && p.x >= inner.x && p.x <= inner.x + inner.w) return { kind: 'tray', entry: i };
      }
      return null;
    }
    return this.hitCats(p, L);
  }

  /**
   * 猫和门口篮子：立绘会叠在一起，按画面上从前到后、各自真正画出东西的地方判断
   * （scripts/masks.mjs 生成的轮廓），透明边不抢点击。
   * 画的顺序：门口是 小橘 → 雪球 → 篮子（篮子最前）；客厅是 雪球 → 小橘（小橘在前）。
   * 先按各自的真实轮廓从前到后比一遍；都没点中再把轮廓放宽一格比一遍（手指偏一点也能点到），
   * 这样放宽的一格不会抢走另一只猫清楚露出来的鼻尖。最后才按原来的矩形兜底。
   * 小橘按这一帧实际画的位置判断（跳起来扑玩具、走路一颠一颠），不按站在地上的位置。
   * 图还没下载完、画的是占位时（篮子的棕色方块、雪球的白色轮廓），按占位实际画的地方算。
   */
  private hitCats(p: Point, L: ReturnType<HomeScene['layout']>): Button | null {
    const catHere = this.catRoom === this.room;
    const b = L.basket;
    const s = this.state.home.stray;
    const strayKey = L.stray ? xueqiuKey(this.ctx.images, s?.trust === 0 ? 'peek' : s?.ate ? 'eat' : 'idle') : undefined;
    const catP = inverseCatPoint(p, L.cat, this.catDrawn.motion, this.catDrawn.squish);
    // 雪球也按这一帧完整变换的逆变换还原触摸点（扑玩具平移、旋转、缩放、翻转都精确对齐）
    const xqP = L.xueqiu ? inverseCatPoint(p, L.xueqiu, this.xqDrawn.motion) : null;
    const basketItem = b && this.state.home.basket
      ? { x: b.image.x + b.image.w * 0.3, y: b.image.y + b.image.h * 0.08, w: b.image.w * 0.4, h: b.image.w * 0.4 } : null;
    for (const loose of [false, true]) {
      // 篮子：篮身、篮里那件东西、标签。点到就是开篮子，绝不算点雪球（第 5 次点雪球会让它住进来）
      if (b) {
        const body = maskHit(this.basketKey(), b.image, p, false, loose) ?? (!loose && inside(p, basketPlaceholder(b.image), 4));
        if (body || (!loose && ((basketItem && inside(p, basketItem)) || inside(p, b.tag, 4)))) return { kind: 'basket' };
      }
      // 门口的雪球在篮子后面：露出来的部分（比如吃东西时的眼睛）都能点
      if (L.stray && (maskHit(strayKey, L.stray, p, false, loose) ?? (!loose && inside(p, HomeScene.body(L.stray))))) return { kind: 'stray' };
      // 两只猫：画在前面的先判断（脚底更靠下的在前，一样高时小橘在前），点到它身上（包括盖在另一只身上的前爪、尾巴）就是它
      const hitXiaoju = () => catHere && maskHit(this.catDrawn.key, L.cat, catP, this.catDrawn.flip, loose);
      const hitXueqiu = () => !!L.xueqiu && !!xqP && (maskHit(this.xqDrawn.key, L.xueqiu, xqP, this.xqDrawn.flip, loose) ?? (!loose && inside(xqP, HomeScene.body(L.xueqiu))));
      const xueqiuFront = !!L.xueqiu && L.xueqiu.y + L.xueqiu.h > L.cat.y + L.cat.h;
      for (const who of xueqiuFront ? ['xueqiu', 'cat'] as const : ['cat', 'xueqiu'] as const) {
        if (who === 'cat' ? hitXiaoju() : hitXueqiu()) return { kind: who };
      }
    }
    // 兜底：原来的矩形（同样用逆变换后的点）
    if (b && inside(p, b.image, 4)) return { kind: 'basket' };
    if (catHere && inside(catP, L.cat)) return { kind: 'cat' };
    if (L.xueqiu && xqP && inside(xqP, HomeScene.body(L.xueqiu))) return { kind: 'xueqiu' };
    return null;
  }

  touch(phase: 'start' | 'move' | 'end' | 'cancel', p: Point, now: number): void {
    this.syncCatRoom(now);
    // 雪球入住纪念卡开着：整段手势都给它；按下和松开在同一个按钮上才算，刚出现 0.3 秒内按下的不算
    if (this.adoptCard) {
      const C = adoptionLayout(this.ctx.display, this.ctx.canShare);
      // 雪球立绘还没下载完时「分享」按钮显示加载中，点了不算
      const at = (q: Point) => (inside(q, C.keep, 4) ? 'keep'
        : C.share && inside(q, C.share, 4) && adoptionShareReady(this.ctx.images) ? 'share' : null);
      if (phase === 'start') this.adoptPress = now - (this.adoptCard.start ?? now) >= 300 ? at(p) : null;
      else if (phase === 'end' && this.adoptPress && at(p) === this.adoptPress) {
        const pressed = this.adoptPress;
        this.adoptPress = null;
        this.ctx.audio?.playSound('tap');
        if (pressed === 'share') this.ctx.shareAdoption();
        else this.closeAdoptCard(now);
      } else if (phase !== 'move') this.adoptPress = null;
      return;
    }
    // 「小橘自己溜回来了」开着：整段手势都给它；矮屏正文放不下时可上下拖动，按下和松开都在「收进藏宝盒」上才收下（刚出现 0.3 秒内按下的不算）
    if (this.state.home.pendingArrival && !this.decor) {
      if (phase === 'cancel') {
        this.arrivalPress = null;
        return;
      }
      if (phase === 'move') {
        const press = this.arrivalPress;
        if (!press || !press.canScroll) return;
        const dy = p.y - press.start.y;
        if (!press.moved && Math.abs(dy) > 6) press.moved = true;
        if (press.moved) this.arrivalScroll = Math.max(0, Math.min(press.maxScroll, press.scroll0 - dy));
        return;
      }
      const L = this.arrivalLayoutFor(this.state.home.pendingArrival);
      if (phase === 'start') {
        this.arrivalPress = {
          start: p,
          scroll0: this.arrivalScroll,
          moved: false,
          allowKeep: inside(p, L.keep, 4) && now - (this.arrivalStart ?? now) >= 300,
          canScroll: L.maxScroll > 0 && inside(p, L.box),
          maxScroll: L.maxScroll,
        };
        return;
      }
      const press = this.arrivalPress;
      this.arrivalPress = null;
      if (phase === 'end' && press && !press.moved && press.allowKeep && inside(p, L.keep, 4)) {
        this.arrivalScroll = 0;
        this.arrivalCache = null;
        this.ctx.audio?.playSound('photo');
        this.ctx.game.claimArrival();
      }
      return;
    }
    if (this.settings) return this.settings.touch(phase, p);
    if (this.festivalSheet) return this.festivalSheet.touch(phase, p, now);
    if (this.shop) return this.shop.touch(phase, p);
    if (this.basket) return this.basket.touch(phase, p);
    const L = this.layout();
    if (this.decor) return this.touchDecorating(phase, p, now, L);
    if (phase === 'start') {
      this.button = this.hit(p);
      this.trayPress = inside(p, L.tray) ? { x0: p.x, scroll0: this.trayScroll, moved: false } : null;
      if (this.button?.kind === 'cat') this.squish = { down: now, up: null, depth: 0 };
      return;
    }
    // 抬手（或手势被取消）：从按到的深度开始回弹
    if ((phase === 'end' || phase === 'cancel') && this.squish && this.squish.up === null) {
      this.squish.depth = this.squishAmount(now);
      this.squish.up = now;
    }
    if (phase === 'move') {
      const tp = this.trayPress;
      if (tp && Math.abs(p.x - tp.x0) > 6) {
        tp.moved = true;
        this.button = null;
        this.trayScroll = Math.max(0, Math.min(this.maxTrayScroll(L.tray), tp.scroll0 - (p.x - tp.x0)));
      }
      return;
    }
    const pressed = this.button;
    this.button = null;
    this.trayPress = null;
    if (phase !== 'end' || !pressed) return;
    const hit = this.hit(p);
    if (!hit || JSON.stringify(hit) !== JSON.stringify(pressed)) return;
    this.act(pressed, now);
  }

  /** 布置时：「客厅 / 卧室」照常切换（跨房间摆放），其余交给布置模式 */
  private touchDecorating(phase: 'start' | 'move' | 'end' | 'cancel', p: Point, now: number, L: ReturnType<HomeScene['layout']>): void {
    const tabAt = (q: Point) => (this.showTabs() ? this.tabRooms().find((room) => inside(q, this.tabRect(L.tabs, room), 2)) : undefined);
    if (phase === 'start' && tabAt(p)) {
      this.button = { kind: 'room', room: tabAt(p)! };
      return;
    }
    if (this.button?.kind === 'room') {
      const pressed = this.button;
      if (phase === 'move') return;
      this.button = null;
      if (phase === 'end' && tabAt(p) === pressed.room && pressed.room !== this.room) {
        this.room = pressed.room;
        this.decor?.roomChanged();
        this.ctx.audio?.playSound('tap');
      }
      return;
    }
    this.decor?.touch(phase, p, this.decorFrame(L), now);
  }

  private act(b: Button, now: number): void {
    const { game } = this.ctx;
    switch (b.kind) {
      case 'stray': {
        const rect = this.layout(now).stray;
        const s = this.state.home.stray;
        const pose: XueqiuPose = s?.trust === 0 ? 'peek' : s?.ate ? 'eat' : 'idle';
        const r = game.meetStray();
        if (!r.ok || !rect) return;
        const t = strayMetText(r.trust, r.ate ? itemName(r.ate) : null);
        this.strayLeaving = { rect, start: now, pose, bubble: r.adopted ? null : t.bubble };
        this.ctx.audio?.playSound('catHappy');
        if (r.adopted) this.adoptCard = { start: null };
        else this.ctx.toast(t.toast);
        return;
      }
      case 'xueqiu': {
        // 点了雪球：之后底部的食物、玩具给它。能摸就摸（和小橘一样有 5 分钟冷却），冷却中冒一句话
        this.selected = SECOND_CAT;
        if (this.xq.anim.busy(now) && game.petCooldownLeft(SECOND_CAT) === 0) return;
        const r = game.pet(SECOND_CAT);
        if (r.ok) {
          this.xq.bubble = null;
          this.xueqiuStop(now);
          this.xq.anim.play('pet', now, PET_MS);
          this.purrAt = Array.from({ length: PURR_TIMES }, (_, k) => now + k * PURR_GAP_MS);
          return;
        }
        const night = this.sleeping();
        const hungry = isHungry(this.state.cats[SECOND_CAT]!);
        const lines = hungry ? XUEQIU_BUBBLES.hungry : night ? XUEQIU_BUBBLES.sleep : XUEQIU_BUBBLES.normal;
        const pool = lines.filter((l) => l !== this.xq.lastText);
        const text = pool[Math.min(pool.length - 1, Math.floor(this.random() * pool.length))]!;
        this.xq.lastText = text;
        this.xq.bubble = { text, until: now + XUEQIU_REACT_MS };
        // 睡着、饿着时不换开心的样子
        if (!night && !hungry) this.xq.happyUntil = now + XUEQIU_REACT_MS;
        this.ctx.audio?.playSound(night || hungry ? 'tap' : 'catHappy');
        return;
      }
      case 'workshop':
        return this.ctx.go('workshop');
      case 'diary':
        return this.ctx.go('diary');
      case 'hint':
        this.hint = null;
        return;
      case 'notePin':
        this.ctx.audio?.playSound('tap');
        this.noteOpen = !this.noteOpen;
        return;
      case 'noteShare':
        this.ctx.audio?.playSound('tap');
        // 猫房名片配这句纸条当标题（App.homeCard）
        return this.ctx.shareHome(this.room);
      case 'noteClose':
        this.ctx.audio?.playSound('tap');
        this.noteOpen = false;
        return;
      case 'notePaper':
      case 'outBox':
        return;
      case 'basket':
        this.ctx.audio?.playSound('tap');
        this.basket = new BasketSheet(this.ctx, () => {
          this.basket = null;
          // 收起篮子：刚放进去的食物可能正好把雪球引来
          if (this.room === 'entrance') this.ctx.game.checkStray();
        });
        return;
      case 'outChip':
        this.ctx.audio?.playSound('tap');
        this.outPaper = 'open';
        return;
      case 'outRight':
        this.ctx.audio?.playSound('tap');
        this.outPaper = this.outPaper === 'confirm' ? 'open' : 'closed';
        return;
      case 'outLeft': {
        this.ctx.audio?.playSound('tap');
        if (this.outPaper !== 'confirm') {
          this.outPaper = 'confirm';
          return;
        }
        // 摇摇零食袋：它马上跑回家，有点不情愿
        if (!game.recallCat().ok) return;
        this.settleFurnitureHere();
        this.outPaper = 'open';
        this.syncCatRoom(now);
        this.arrive('enter');
        this.bubble = { text: '本来还想再逛一会儿的……', until: now + BUBBLE_MS + 600 };
        return;
      }
      case 'recommend':
        this.recommend = false;
        this.ctx.audio?.playSound('tap');
        if (b.share) this.ctx.recommendToFriends();
        return;
      case 'wish': {
        const wish = this.todayWish();
        if (!wish) return;
        this.ctx.audio?.playSound('tap');
        // 再点一次收起
        if (this.hint && now < this.hint.until) {
          this.hint = null;
          return;
        }
        const msg = wish.completed ? '今天的心愿完成啦，明天再来看看小橘想要什么'
          : wishHint(wish.goal, balance().cat.wishBonusXp, !!this.state.cats[SECOND_CAT]);
        this.hint = { text: msg, until: now + HINT_MS };
        return;
      }
      case 'share':
        this.ctx.audio?.playSound('tap');
        return this.ctx.shareHome(this.room);
      case 'shop':
        this.shop = new ShopSheet(this.ctx, (bought) => this.closeShop(bought));
        this.ctx.audio?.playSound('tap');
        return;
      case 'settings':
        this.settings = new SettingsSheet(this.ctx, () => (this.settings = null));
        this.ctx.audio?.playSound('tap');
        return;
      case 'festival':
        if (!festivalProgress(this.state, this.ctx.game.time)) return;
        this.festivalSheet = new FestivalSheet(this.ctx, () => (this.festivalSheet = null));
        this.ctx.track?.('festival_open', { festival: festivalProgress(this.state, this.ctx.game.time)!.festival.def.id });
        this.ctx.audio?.playSound('tap');
        return;
      case 'decorate':
        // 进入布置：小橘停下来，心愿说明和推荐纸条先收起
        this.stopWalk(now);
        this.hint = null;
        this.recommend = false;
        // 退出布置时：布置里换到的房间，猫跟进来了，那里还没用过的新家具当场去用（PR #65 复审）
        this.decor = new DecorateMode(this.ctx, () => {
          this.decor = null;
          this.settleFurnitureHere();
        });
        this.ctx.audio?.playSound('tap');
        return;
      case 'room':
        if (b.room === this.room) return;
        // 先记下雪球醒着时待的房间（布置、买家具切过去的也算），再换房间
        const xqBefore = this.xueqiuRoom();
        this.room = b.room;
        this.arrive('room');
        // 雪球跟着小橘：一起走进新房间（不去门口）
        // 睡着的不跟（xueqiuRoom 把它定在睡着的房间）；小橘饿着留在原房间时雪球也不跟玩家走（PR #65 审查）
        // 本来就在这个房间（玩家单独出去又回来）的雪球不再从右边走进来（PR #65 复审）
        if (this.xq.hangout === 'follow' && b.room !== 'entrance' && this.state.cats[SECOND_CAT] && !this.sleeping()
          && this.xiaojuLeadRoom() === b.room && xqBefore !== b.room) {
          this.xq.lastRoom = b.room;
          this.xueqiuArrive('room');
        }
        // 走到门口时看一眼：刚放了食物、隔够了时间，雪球这会儿就会来
        if (b.room === 'entrance') this.ctx.game.checkStray();
        // 猫跟进了这个房间：之前买的、摆在这里还没用过的家具，现在当场去用
        this.settleFurnitureHere();
        this.hintCatAway();
        this.ctx.audio?.playSound('tap');
        return;
      case 'cat': {
        this.selected = PRIMARY_CAT;
        // 动画播放中只放行冷却里的小反应：刚摸完紧接着连点也要有气泡，
        // 但不能打断逗玩、喂食，也不在教程里多弹提示
        if (this.catAnim.busy(now) && (this.state.tutorialActive || game.petCooldownLeft() === 0)) return;
        const r = game.pet();
        if (r.ok) {
          this.bubble = null;
          this.stopWalk(now);
          this.catAnim.play('pet', now, PET_MS);
          // 手机在掌心像揣了只打呼噜的小猫：3 下极轻的震动
          this.purrAt = Array.from({ length: PURR_TIMES }, (_, k) => now + k * PURR_GAP_MS);
        } else if (this.state.tutorialActive) {
          this.ctx.toast(petCooldownText(game.petCooldownLeft()), 'petCooldown');
        } else {
          this.showBubble(now);
        }
        return;
      }
      case 'tray':
        return this.useTrayEntry(b.entry, now);
    }
  }

  /** 收下入住纪念卡：回到客厅看看住进来的雪球 */
  private closeAdoptCard(now: number): void {
    this.adoptCard = null;
    // 刚住进来：这次就跟着小橘
    this.xq.hangout = 'follow';
    this.xq.lastRoom = XUEQIU_ROOM;
    if (this.room !== XUEQIU_ROOM) {
      this.room = XUEQIU_ROOM;
      this.syncCatRoom(now);
      this.arrive('room');
      this.xueqiuArrive('room');
    }
  }

  /** 现在压扁了多少（0 是原样，正数是变矮）；回弹时会略微反弹成负数 */
  private squishAmount(now: number): number {
    const s = this.squish;
    if (!s) return 0;
    // 按着的时候弹出了别的东西、抬手没传到这里：手指已经不在小橘上了，照样回弹
    if (s.up === null && this.button?.kind !== 'cat') {
      s.depth = SQUISH * easeOut(Math.min(1, (now - s.down) / SQUISH_IN_MS));
      s.up = now;
    }
    if (s.up === null) return SQUISH * easeOut(Math.min(1, (now - s.down) / SQUISH_IN_MS));
    const t = (now - s.up) / SQUISH_OUT_MS;
    if (t >= 1) {
      this.squish = null;
      return 0;
    }
    // 衰减的弹簧：压扁 → 略微拉高 → 回正
    return s.depth * (1 - t) * Math.cos(t * Math.PI * 2.5);
  }

  /** 连点时直接换一句、重新计时，不排队 */
  private showBubble(now: number): void {
    const text = pickCatBubble(this.bubbleMood(), this.lastBubbleText, this.random);
    this.lastBubbleText = text;
    this.bubble = { text, until: now + BUBBLE_MS };
    this.pokeStart = now;
    this.ctx.audio?.playSound('tap');
  }

  private closeShop(bought: FurnitureId | null): void {
    this.shop = null;
    if (!bought) return;
    // 切到家具所在的房间，小橘当场去用（拍到照片会自动弹出）
    const room = furnitureDef(bought).room;
    if (room !== this.room) {
      this.room = room;
      this.arrive('room');
    }
    // 只有在那个房间的猫才去用（小橘饿着守在客厅时，不会当场用掉卧室的新猫窝，PR #65 审查）
    this.settleFurnitureHere();
    this.hintCatAway();
  }

  /** 每只猫用它所在房间里还没用过的新家具（没有要结算的就不动存档） */
  private settleFurnitureHere(): void {
    const rooms = this.catRooms();
    const pending = (Object.entries(rooms) as [CatId, RoomId][]).some(([id, room]) => {
      const cat = this.state.cats[id];
      return !!cat && this.state.home.layout.some((p) => p.room === room && !cat.furnitureUsed.includes(p.id));
    });
    if (pending) this.ctx.game.settleNewFurniture(rooms);
  }

  /**
   * 底部的食物、玩具给谁：点过的那只在这个房间就给它；不在的话给在这个房间的那只；
   * 两只都不在（小橘出门、在别的房间休息，雪球也不在）时是 null
   */
  private careTarget(): CatId | null {
    const xiaojuHere = !this.catOut && this.catRoom === this.room;
    const xueqiuHere = this.xueqiuHere();
    if (this.selected === SECOND_CAT && xueqiuHere) return SECOND_CAT;
    if (xiaojuHere) return PRIMARY_CAT;
    return xueqiuHere ? SECOND_CAT : null;
  }

  private useTrayEntry(i: number, now: number): void {
    const target = this.careTarget();
    if (!target) {
      this.toastAway();
      return;
    }
    const xueqiu = target === SECOND_CAT;
    const anim = xueqiu ? this.xq.anim : this.catAnim;
    if (anim.busy(now)) return;
    const e = this.trayEntries()[i];
    if (!e) return;
    const L = this.layout(now);
    const slotCenter = center(this.traySlot(L.tray, i));
    const from = {
      x: Math.max(L.tray.x + 16, Math.min(L.tray.x + L.tray.w - 16, slotCenter.x)),
      y: slotCenter.y,
    };
    const catRect = xueqiu ? (L.xueqiu ?? L.cat) : L.cat;
    // 锁住互动开始时小橘实际显示的成长阶段，避免中途 growth 分包到达导致小橘突然变大与道具跳位
    const catStage = xueqiu ? undefined : this.catStage(now);
    const careData: CareAnimData = {
      item: e.item,
      from,
      side: interactSide(catRect.x + catRect.w / 2, this.ctx.display.width),
      ...(catStage ? { catStage } : {}),
    };
    const { game } = this.ctx;
    this.selected = target;
    if (e.kind === 'toy') {
      const r = game.playWithToy(e.index, target);
      if (!r.ok) {
        this.ctx.toast(r.reason === 'hungry' ? `${CAT_NAMES[target]}饿了，不肯玩。先喂点吃的吧` : '这个玩具不见了');
        return;
      }
      this.startCare(target, 'play', now, careData);
      // 园艺物品各有一句专属反应（猫薄荷让猫晕乎乎的）
      const garden = gardenPlayLine(r.item, CAT_NAMES[target]);
      if (garden) this.ctx.toast(garden);
      if (r.wornOut) this.ctx.toast(`${itemName(r.item)}玩坏了，再做一个吧`);
    } else {
      const r = game.feed(e.index, target);
      if (!r.ok) return;
      // 锁住本餐开始时是否已有走路立绘，避免进食中途分包到达导致已落地的碗跳位
      const eatUseWalk = xueqiu
        ? !!xueqiuKey(this.ctx.images, 'walk')?.endsWith('_walk')
        : !!catImageKey(this.ctx.images, catStage!, 'walk')?.endsWith('_walk');
      this.startCare(target, 'eat', now, { ...careData, eatUseWalk });
    }
    this.trayScroll = Math.min(this.trayScroll, this.maxTrayScroll(this.layout().tray));
  }

  /** 逗、喂成功：这只猫停下来做动作，收起它头顶的话 */
  private startCare(cat: CatId, kind: 'play' | 'eat', now: number, data?: CareAnimData): void {
    const ms = kind === 'play' ? PLAY_MS : EAT_MS;
    if (cat === SECOND_CAT) {
      this.xq.bubble = null;
      this.xueqiuStop(now);
      this.xq.anim.play(kind, now, ms, data);
      return;
    }
    this.bubble = null;
    this.stopWalk(now);
    this.catAnim.play(kind, now, ms, data);
  }

  /* ---------- 教程 ---------- */

  tutorialTarget(step: TutorialStep, now: number): TutorialTarget | null {
    const L = this.layout();
    // 小橘在动（摸摸、玩）的时候不盖引导，等动画播完再提示下一步
    if (this.catAnim.busy(now)) return null;
    if (step === 'meet') return { rect: L.cat, text: '这是小橘，摸摸它吧' };
    if (step === 'play') {
      const i = this.trayEntries().findIndex((e) => e.kind === 'toy' && e.item === TUTORIAL_TOY);
      return i < 0 ? null : { rect: this.traySlot(L.tray, i), text: '点小布球，逗小橘玩' };
    }
    if (step === 'gather' || step === 'merge' || step === 'bringHome') {
      return { rect: L.workshop, text: '去工作台，给小橘做个小布球吧' };
    }
    return null;
  }
}

/** 用园艺物品逗猫时的一句话（3～5 级能带回家）；不是园艺物品返回 null */
export function gardenPlayLine(item: ItemId, name: string): string | null {
  switch (item) {
    case 'garden_3': return `闻到猫薄荷，${name}晕乎乎地打了个滚`;
    case 'garden_4': return `${name}凑过去闻了闻干花香包，打了个小喷嚏`;
    case 'garden_5': return `${name}从花束里叼出一片薄荷叶，得意地看着你`;
    default: return null;
  }
}

function defaultSpots(): Record<RoomId, CatSpot> {
  return { livingroom: ROOMS.livingroom.catFeet, bedroom: ROOMS.bedroom.catFeet, entrance: ROOMS.entrance.catFeet, balcony: ROOMS.balcony.catFeet };
}

/** 节日入口图标还没下载好时：代码画一只红色针织圣诞袜 */
function drawStockingIcon(ctx: CanvasRenderingContext2D, r: Rect): void {
  const u = r.w / 26;
  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.fillStyle = '#c45656';
  ctx.beginPath();
  ctx.moveTo(8 * u, 6 * u);
  ctx.lineTo(17 * u, 6 * u);
  ctx.lineTo(17 * u, 16 * u);
  ctx.quadraticCurveTo(17 * u, 24 * u, 9 * u, 24 * u);
  ctx.quadraticCurveTo(3 * u, 24 * u, 3 * u, 19.5 * u);
  ctx.quadraticCurveTo(3 * u, 16 * u, 8 * u, 15 * u);
  ctx.closePath();
  ctx.fill();
  fillRound(ctx, { x: 6.5 * u, y: 2 * u, w: 12 * u, h: 5 * u }, 2 * u, '#faf0e0');
  ctx.restore();
}
