import { describe, expect, it } from 'vitest';
import type { IDisplay } from '../src/platform/types';
import {
  BANNER_HEIGHT,
  BUBBLE_HEIGHT,
  bottomBar,
  HUD_HEIGHT,
  hudRow,
  part,
  sceneFrame,
  systemTop,
  TOAST_HEIGHT,
  topStack,
  WORKSHOP_BG,
  WORKSHOP_HUD,
  workshopFrame,
  workshopHud,
  workshopPanel,
} from '../src/render/layout';
import { ROOMS } from '../src/render/furniture';

/** 常见屏幕（逻辑像素）和安全区 */
const SCREENS: [string, number, number, number, number][] = [
  ['iPhone 14', 390, 844, 47, 34],
  ['iPhone 12/13 Pro', 390, 844, 47, 34],
  ['iPhone SE', 375, 667, 20, 0],
  ['iPhone SE 一代', 320, 568, 20, 0],
  ['iPhone 14 Pro Max', 430, 932, 59, 34],
  ['安卓 20:9', 360, 800, 28, 0],
  ['安卓 18:9', 360, 720, 24, 0],
  ['iPad', 768, 1024, 24, 20],
];

const display = (width: number, height: number, top: number, bottom: number) =>
  ({
    width,
    height,
    pixelRatio: 2,
    safeArea: { top, bottom },
  }) as unknown as IDisplay;

describe.each(SCREENS)('%s 的布局', (_name, W, H, top, bottom) => {
  const d = display(W, H, top, bottom);
  const safeTop = top;

  it('背景盖住整个高度，底边贴住屏幕底边', () => {
    const f = sceneFrame(d, WORKSHOP_BG.maxCropTop);
    expect(f.y).toBeLessThanOrEqual(0);
    expect(f.y + f.h).toBeCloseTo(H);
  });

  it('游戏界面全在安全区下沿以下（刘海、状态栏不挡界面）', () => {
    expect(systemTop(d)).toBe(safeTop);
    const s = topStack(d);
    expect(s.hud).toBeGreaterThanOrEqual(safeTop);
    expect(hudRow(d)).toMatchObject({ left: 14, right: W - 14 });
  });

  it('顶部依次排：状态栏 → 教程说明 → 提示文字 → 存档失败提示条，互不重叠', () => {
    const s = topStack(d);
    expect(s.hud + HUD_HEIGHT).toBeLessThanOrEqual(s.bubble);
    expect(s.bubble + BUBBLE_HEIGHT).toBeLessThanOrEqual(s.toast);
    expect(s.toast + TOAST_HEIGHT).toBeLessThanOrEqual(s.banner);
    expect(s.bottom).toBe(s.banner + BANNER_HEIGHT);
  });

  it('工作台：垫子完整可见，上方放得下状态栏和面板（订单栏 / 物品信息卡），下方放得下按钮', () => {
    const f = workshopFrame(d);
    expect(f.y + f.h).toBeCloseTo(H);
    const m = WORKSHOP_BG.mat;
    const mat = part(f, m.left, m.top, m.right, m.bottom);
    expect(mat.x).toBeGreaterThanOrEqual(0);
    expect(mat.x + mat.w).toBeLessThanOrEqual(W);
    const panel = workshopPanel(d, mat.y);
    expect(panel.y).toBeGreaterThanOrEqual(hudRow(d).y + HUD_HEIGHT + 8);
    expect(panel.y + panel.h).toBeLessThanOrEqual(mat.y);
    const bar = bottomBar(d, mat.y + mat.h + f.h * 0.012);
    expect(bar.y).toBeGreaterThanOrEqual(mat.y + mat.h);
    expect(bar.h).toBeGreaterThanOrEqual(64);
    // 每格至少 44pt；短屏为了让出顶部，背景缩小了一点：iPhone SE 50pt，320pt 宽的一代 SE 40pt
    expect(Math.min(mat.w / 6, mat.h / 7)).toBeGreaterThanOrEqual(W <= 320 ? 40 : 44);
  });

  it('工作台：体力栏、待领取、金币栏互不重叠，宽度不小于最小值', () => {
    const { energy, coins, pending } = workshopHud(d);
    expect(pending).not.toBeNull();
    expect(energy.x + energy.w).toBeLessThanOrEqual(pending!.x);
    expect(pending!.x + pending!.w).toBeLessThanOrEqual(coins.x);
    expect(energy.x + energy.w + WORKSHOP_HUD.gap).toBeLessThanOrEqual(coins.x);
    expect(coins.x + coins.w).toBeLessThanOrEqual(W - 14);
    expect(energy.y).toBeGreaterThanOrEqual(safeTop);
    expect(energy.w).toBeGreaterThanOrEqual(WORKSHOP_HUD.energyCompact);
    expect(coins.w).toBeGreaterThanOrEqual(WORKSHOP_HUD.coinsMin);
  });

  it.each(Object.entries(ROOMS))('家（%s）：小橘站在地板上，且在屏幕内', (_room, def) => {
    const f = sceneFrame(d, def.maxCropTop);
    const feetY = f.y + f.h * def.catFeet.y;
    expect(feetY).toBeGreaterThan(top + 200);
    expect(feetY).toBeLessThan(H);
  });
});

describe('工作台状态栏的宽度取舍', () => {
  const at = (w: number) => workshopHud(display(w, 568, 20, 0));

  it('320pt 宽：状态栏完整宽度并显示倒计时', () => {
    const h = at(320);
    expect(h.showCountdown).toBe(true);
    expect([h.energy.w, h.coins.w]).toEqual([WORKSHOP_HUD.energy, WORKSHOP_HUD.coins]);
  });

  it('更窄时先缩金币栏，仍不够再去掉倒计时，两块之间始终留 8pt', () => {
    const h = at(220);
    expect(h.showCountdown).toBe(false);
    expect(h.energy.w).toBe(WORKSHOP_HUD.energyCompact);
    expect(h.coins.x - (h.energy.x + h.energy.w)).toBeGreaterThanOrEqual(WORKSHOP_HUD.gap);
  });
});
