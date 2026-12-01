import type { IDisplay } from '../platform/types';
import type { Rect } from './ui/draw';

/** 背景图的宽高比（高 / 宽），所有场景背景都是 1080×2340 */
const BG_RATIO = 13 / 6;

/**
 * 场景背景放在屏幕上的位置。规则：
 * 1. 背景底边贴住屏幕底边，宽度尽量铺满屏幕；
 * 2. 屏幕比背景矮时（iPhone SE 这类 16:9 的短屏、平板），从顶部裁掉装饰区，
 *    但最多裁 maxCropTop（占背景高度的比例），再矮就缩小背景、两边留出底色；
 * 3. 屏幕比背景高时（20:9 的安卓长屏），放大到铺满高度，两边略微裁掉一点。
 */
export function sceneFrame(display: IDisplay, maxCropTop: number): Rect {
  const { width: W, height: H } = display;
  let w = Math.min(W, H / ((1 - maxCropTop) * BG_RATIO));
  if (w * BG_RATIO < H) w = H / BG_RATIO;
  const h = w * BG_RATIO;
  return { x: (W - w) / 2, y: H - h, w, h };
}

/** 背景里某个按比例给出的区域，换算成屏幕坐标 */
export function part(frame: Rect, left: number, top: number, right: number, bottom: number): Rect {
  return {
    x: frame.x + frame.w * left,
    y: frame.y + frame.h * top,
    w: frame.w * (right - left),
    h: frame.h * (bottom - top),
  };
}

/** 工作台背景（bg_workshop）里的位置，从原图实测 */
export const WORKSHOP_BG = {
  /** 顶部的窗户和工具架可以裁掉，垫子不能；再多裁，垫子上方就放不下状态栏和物品信息卡（tests/layout.test.ts） */
  maxCropTop: 0.28,
  mat: { left: 0.06, top: 0.3834, right: 0.94, bottom: 0.8209 },
  /** 桌子下沿，下面是放按钮的区域 */
  tableBottom: 0.876,
  /** 背景边缘的底色，屏幕比背景宽时用来填两边 */
  edge: { day: '#fdd5a5', night: '#d0944c', rain: '#f1c99d' },
};

/**
 * 垫子上方的一行面板：平时是订单栏，选中物品时换成物品信息卡。
 * 高 PANEL_HEIGHT，下沿离垫子 PANEL_GAP。
 */
export const PANEL_HEIGHT = 60;
export const PANEL_GAP = 8;

/** 周末邻里小委托：订单栏上方的一条暖金色横条（高、和订单栏的间距）。只在周末出现，短屏上为它让出位置 */
export const WEEKEND_STRIP_HEIGHT = 32;
export const WEEKEND_STRIP_GAP = 6;

/** 垫子上方面板的位置 */
export function workshopPanel(display: IDisplay, matTop: number): Rect {
  return { x: 14, y: matTop - PANEL_GAP - PANEL_HEIGHT, w: display.width - 28, h: PANEL_HEIGHT };
}

/**
 * 工作台背景的位置。在 sceneFrame 的基础上，保证垫子上方放得下「状态栏 + 面板」；
 * 放不下时（短屏、平板）把背景缩小一点让垫子下移，两边露出底色。
 */
export function workshopFrame(display: IDisplay, extraTop = 0): Rect {
  const f = sceneFrame(display, WORKSHOP_BG.maxCropTop);
  const minMatTop = hudRow(display).y + HUD_HEIGHT + STACK_GAP + extraTop + PANEL_HEIGHT + PANEL_GAP;
  if (f.y + f.h * WORKSHOP_BG.mat.top >= minMatTop) return f;
  const h = (display.height - minMatTop) / (1 - WORKSHOP_BG.mat.top);
  const w = h / BG_RATIO;
  return { x: (display.width - w) / 2, y: display.height - h, w, h };
}

/** 顶部状态栏（体力、金币、亲密度）的高度 */
export const HUD_HEIGHT = 34;
/** 教程说明、提示文字、存档失败提示条的高度 */
export const BUBBLE_HEIGHT = 42;
export const TOAST_HEIGHT = 40;
export const BANNER_HEIGHT = 40;
const STACK_GAP = 8;

/** 屏幕顶部被系统占用到哪里（刘海、状态栏），之下才能画游戏界面 */
export function systemTop(display: IDisplay): number {
  return display.safeArea.top;
}

/** 顶部从上到下依次排：状态栏 → 教程说明 → 提示文字 → 存档失败提示条，互不遮挡 */
export function topStack(display: IDisplay) {
  const hud = systemTop(display) + 6;
  const bubble = hud + HUD_HEIGHT + STACK_GAP;
  const toast = bubble + BUBBLE_HEIGHT + STACK_GAP;
  const banner = toast + TOAST_HEIGHT + STACK_GAP;
  return { hud, bubble, toast, banner, bottom: banner + BANNER_HEIGHT };
}

/** 顶部状态栏的位置：在系统占用的区域下面，左右铺满 */
export function hudRow(display: IDisplay): { y: number; left: number; right: number } {
  return { y: topStack(display).hud, left: 14, right: display.width - 14 };
}

/** 工作台状态栏的宽度：体力栏（图标 + 30/30 + 恢复倒计时）、金币栏，以及空间不够时能缩到的最小宽度 */
export const WORKSHOP_HUD = {
  energy: 118,
  /** 去掉恢复倒计时后的体力栏宽度 */
  energyCompact: 92,
  coins: 104,
  /** 图标加四位数 */
  coinsMin: 80,
  gap: 8,
};

export interface WorkshopHud {
  energy: { x: number; y: number; w: number; h: number };
  coins: { x: number; y: number; w: number; h: number };
  /** 空间不够时不显示体力恢复倒计时 */
  showCountdown: boolean;
  /** 体力栏和金币栏中间放「待领取」的位置；放不下（至少 54 宽）时为 null */
  pending: { x: number; y: number; w: number; h: number } | null;
}

/**
 * 工作台顶部的体力栏（靠左）和金币栏（靠右）。空间不够时，
 * 先把金币栏缩到最小宽度，仍不够再去掉体力栏的倒计时，保证两块不重叠。
 */
export function workshopHud(display: IDisplay): WorkshopHud {
  const { y, left, right } = hudRow(display);
  const S = WORKSHOP_HUD;
  const avail = right - left - S.gap;
  const showCountdown = avail >= S.energy + S.coinsMin;
  const energyW = showCountdown ? S.energy : S.energyCompact;
  const coinsW = Math.max(S.coinsMin, Math.min(S.coins, avail - energyW));
  const gapLeft = left + energyW + S.gap;
  const gapRight = right - coinsW - S.gap;
  const pendingW = Math.min(110, gapRight - gapLeft);
  return {
    energy: { x: left, y, w: energyW, h: HUD_HEIGHT },
    coins: { x: right - coinsW, y, w: coinsW, h: HUD_HEIGHT },
    showCountdown,
    pending:
      pendingW >= 54
        ? { x: (gapLeft + gapRight) / 2 - pendingW / 2, y, w: pendingW, h: HUD_HEIGHT }
        : null,
  };
}

/** 底部按钮区：从 top 到屏幕底部安全区之上 */
export function bottomBar(display: IDisplay, top: number): Rect {
  const bottom = display.height - display.safeArea.bottom - 6;
  const y = Math.min(top, bottom - 64);
  return { x: 0, y, w: display.width, h: bottom - y };
}
