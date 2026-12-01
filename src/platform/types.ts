/**
 * 平台接口。游戏逻辑只依赖这些接口，启动时按运行环境选择实现：
 * - platform/web/：浏览器实现，所有 DOM / window 调用只出现在那里
 * - platform/mock/：本地假实现，单元测试和开发预览使用
 */
import type { AdPlayResult, AdSlot, RemoteConfig } from '../core';
import type { MusicTrack, SoundName } from './audioAssets';

/**
 * 激励视频播放器。只负责加载和播放，不管发奖和次数：
 * 发奖、去重、频控都在 core/ 的 Game 指令层完成。
 */
export interface IAdPlayer {
  /** 为每个点位创建广告实例并预加载。基础库不支持时什么都不做 */
  init(units: Record<AdSlot, string>): void;
  /** 广告是否已加载好。只有返回 true 时才显示入口 */
  isReady(slot: AdSlot): boolean;
  /**
   * 播放并等待玩家关闭。播放失败会自动重新加载再试一次，仍失败返回 'failed'。
   * 播放期间应暂停背景音乐（由调用方通过 IAudio 处理）。
   */
  play(slot: AdSlot): Promise<AdPlayResult>;
}

/** 本地键值存储（同步）。浏览器对应 localStorage */
export interface IStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** 云端存档。没有云开发时可用空实现 */
export interface ICloudSave {
  load(): Promise<string | null>;
  save(data: string): Promise<void>;
}

/** 远程配置。拉取失败时返回空对象，游戏使用默认值 */
export interface IRemoteConfig {
  fetch(): Promise<RemoteConfig>;
}

export type AnalyticsEvent =
  | 'order_complete' | 'home_interact' | 'photo_taken' | 'level_up'
  | 'share_room' | 'share_photo' | 'share_milestone' | 'share_report' | 'share_recommend' | 'save_postcard' | 'share_treasures' | 'share_adoption' | 'add_tip' | 'update_reminder'
  /** 评价与推荐组件：打开了（from 是从哪打开的）、玩家关掉时推荐了没有（result: yes / no / unknown） */
  | 'game_recommend_open' | 'game_recommend_close'
  /** 新手漏斗：新玩家打开游戏、点「翻开日记」、新手教程每走完一步（step 拼进事件名），每台设备每步只报一次 */
  | 'tutorial'
  | 'ad_offer' | 'ad_choice' | 'ad_reward' | 'ad_close' | 'ad_error'
  /** 该弹广告入口、但这个广告位的广告还没加载好（入口没出现，错过的机会；同一个入口只记一次） */
  | 'ad_unready'
  /** 节日集章：打开了面板、领了第几站（step）、交了街坊节日小委托 */
  | 'festival_open' | 'festival_claim' | 'festival_order' | 'festival_card_share';

/** 埋点上报 */
export interface IAnalytics {
  track(event: AnalyticsEvent, props: Record<string, unknown>): void;
}

/** 图片可用包内路径或生成的临时图片；未指定时微信截取当前画面。 */
export interface ShareCard {
  title: string;
  imageUrl?: string;
}

/** 分享 */
export interface IShare {
  /** 右上角菜单「转发」「分享到朋友圈」的卡片；传函数时，玩家点菜单才读取内容 */
  setDefault(card: ShareCard | (() => ShareCard)): void;
  /** 游戏里点「分享」：拉起转发给朋友 */
  share(card: ShareCard): void;
  /** 同步生成分享图；不支持导出或绘制失败时返回 null。 */
  renderImage(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): string | null;
  /**
   * 把 renderImage 生成的图片存到手机相册（「存成明信片」）。不支持时不提供这个方法，界面不显示按钮。
   * 玩家拒绝相册权限返回 denied：界面只柔和提示，不弹窗、不跳设置
   */
  saveToAlbum?(filePath: string): Promise<SaveAlbumResult>;
  /** 当前环境能不能分享（浏览器预览不能），不能时界面不显示分享按钮 */
  readonly available: boolean;
}

export type SaveAlbumResult = 'saved' | 'denied' | 'unsupported' | 'failed';

/** 音频设置单独保存，不改变玩家进度存档。设置返回 false 表示只在本次游戏生效。 */
export interface IAudio {
  readonly musicEnabled: boolean;
  readonly soundEnabled: boolean;
  /** 震动（微信真机上的轻触觉反馈），和音乐、音效分开开关 */
  readonly hapticsEnabled: boolean;
  setMusicEnabled(enabled: boolean): boolean;
  setSoundEnabled(enabled: boolean): boolean;
  setHapticsEnabled(enabled: boolean): boolean;
  /** 按下时尝试播放，只在抬手才授予音频权限的浏览器可以在同一次手势内重试。 */
  unlock(phase?: 'start' | 'end'): void;
  setMusic(track: MusicTrack): void;
  /** rate：播放速度（音调跟着变），1 是原速；不支持变速的环境按原速播 */
  playSound(sound: SoundName, rate?: number): void;
  /** 极轻的一下震动；关了震动、在后台或广告期间不震 */
  vibrate(): void;
  /** 广告期间暂停，恢复时仍遵守静音、后台和音频中断状态。 */
  pauseBgm(): void;
  resumeBgm(): void;
}

/* ---------- 画面 ---------- */

/** 浏览器 Image 和测试替身都满足的部分 */
export type ImageLike = CanvasImageSource & { readonly width: number; readonly height: number };

export interface TouchPoint {
  /** 同一根手指在按下到抬起之间保持不变 */
  id: number;
  /** 逻辑像素，以画布左上角为原点 */
  x: number;
  y: number;
}

export type TouchPhase = 'start' | 'move' | 'end' | 'cancel';

/**
 * 画面与输入。render/ 只通过它画图和收触摸，不直接调用 document、window。
 * 所有尺寸都是逻辑像素；画布实际像素 = 逻辑像素 × pixelRatio。
 */
export interface IDisplay {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  /** 刘海、状态栏、底部横条占用的高度，界面按钮要避开 */
  readonly safeArea: { top: number; bottom: number };
  /** 已按 pixelRatio 缩放好的 2D 上下文，直接用逻辑像素绘制 */
  readonly ctx: CanvasRenderingContext2D;
  /** 加载打包进游戏的图片，path 相对游戏根目录，如 images/bg_workshop.jpg */
  loadImage(path: string): Promise<ImageLike>;
  /**
   * 下载一个分包（微信 wx.loadSubpackage）。完成后分包里的图片才能用 loadImage 加载。
   * 不支持分包的环境（浏览器、旧基础库）直接完成。失败时 reject，由调用方重试
   */
  loadSubpackage(name: string): Promise<void>;
  onTouch(handler: (phase: TouchPhase, touches: TouchPoint[]) => void): void;
  /** 下一帧回调，参数为毫秒时间戳 */
  requestFrame(cb: (t: number) => void): void;
  /** 切到后台（false）/ 回到前台（true）。电脑上最小化也算切到后台。不支持的环境不提供 */
  onVisibilityChange?(handler: (visible: boolean) => void): void;
  /** 电脑上的键盘按下（Web 规范的 KeyboardEvent.key，例如 Escape、Enter、空格）。手机上不提供 */
  onKey?(handler: (key: string) => void): void;
  /** 电脑上的鼠标滚轮：dy 正数是往下滚；p 是鼠标位置（逻辑像素）。手机上不提供 */
  onWheel?(handler: (dy: number, p: { x: number; y: number }) => void): void;
}

/** 一套平台实现 */
export interface Platform {
  ads: IAdPlayer;
  storage: IStorage;
  cloud: ICloudSave;
  remoteConfig: IRemoteConfig;
  analytics: IAnalytics;
  audio: IAudio;
  share: IShare;
  /** 重新加载整个游戏（浏览器里是刷新页面）。别的标签页存过更新的进度时用 */
  reload?(): void;
  /**
   * 拿到「写存档」的独占权后 resolve，之后一直持有到页面关闭。同一个浏览器里只有一个页面能拿到，
   * 别的页面在等待时调用 onWaiting，等前一个页面关掉后自动拿到。重复调用返回同一个 Promise。
   * 不提供时（测试、不支持的浏览器）直接写，靠 AutoSaver 写前检查兜底。
   */
  acquireSaveLock?(onWaiting: () => void): Promise<void>;
  /**
   * 这个页面现在还持有写存档的独占权吗。Web Locks 拿到后一直持有，总是 true；
   * 退回 localStorage 租约时，租约过期被别的页面接走后返回 false，AutoSaver 据此停写
   */
  ownsSave?(): boolean;
}
