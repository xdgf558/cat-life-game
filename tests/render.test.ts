/**
 * 用假的画面驱动真实的界面代码：记录每帧画了哪些文字，模拟触摸，检查界面行为。
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { addXp, balance, xueqiuHangout, FURNITURE, nightSale, ROOM_SKINS, salePrice, XUEQIU_BUBBLES, dayKeyOf, NEIGHBOR_NOTES, noteShareTitle, TREASURES, treasureDef, CAT_BUBBLES_HUNGRY, defaultPlacement, itemName, loadSave, serialize, placementOf, ROOM_BOUNDS, type FurnitureId, type WishGoal, CAT_BUBBLES_NORMAL, CAT_BUBBLES_SLEEP, configureBalance, createInitialState, DEFAULT_AD_CONFIG, Game, PHOTOS, pickCatBubble, resetBalance, seededRng, sequenceRng } from '../src/core';
import type { IDisplay, ImageLike, TouchPhase, TouchPoint } from '../src/platform/types';
import { MemoryAnalytics, MemoryStorage, MockAdPlayer, MockAudio, MockShare } from '../src/platform/mock';
import { storageFlags, UI_FLAGS_KEY } from '../src/app/localFlags';
import { ASSETS } from '../src/render/assetList';
import { maskBounds, maskHit } from '../src/render/hitMask';
import { MILESTONES_SEEN_KEY, storageSeen } from '../src/app/milestonesSeen';
import { CARD_H, CARD_W, drawHomeCard, drawMilestoneCard } from '../src/render/shareCards';
import { COVER_SIZE, coverRect, drawLoading, loadingLayout, privacyLayout } from '../src/render/overlays/loading';
import { Images } from '../src/render/images';
import { RECOMMEND_TITLE, startRender } from '../src/render';
import { AGE_RATING, HEALTH_ADVICE, PRIVACY_LINES } from '../src/render/compliance';
import { RELEASE_NOTES } from '../src/render/changelog';
import { adCopy } from '../src/render/overlays/adOffer';
import { arrivalLayout } from '../src/render/overlays/arrival';
import { catInteractFlip, catInteractMotion, eatFoodAnchor, eatInteractPose, eatMouthPoint, interactSide, inverseCatPoint, mapCatPoint, playInteractPose, playPawPoint, playStyleOf } from '../src/render/catInteract';
import { milestoneLayout } from '../src/render/overlays/milestone';
import { adoptionLayout } from '../src/render/xueqiu';
import { FURNITURE_SPOTS, ROOMS } from '../src/render/furniture';
import { drawRoomContents, furnitureRect, keepInView, roomViewRect } from '../src/render/roomView';
import { inside, paperPanel, wrapText, type Rect } from '../src/render/ui/draw';
import { gardenPlayLine, homeDock, homeTop, petCooldownText, trayInner, trayMaxScroll, traySlotAt, wishHint, wishLabel } from '../src/render/scenes/home';
import { bottomBar, hudRow, part, sceneFrame, topStack, WORKSHOP_BG, workshopFrame, workshopHud, workshopPanel } from '../src/render/layout';
import { T0, freshState } from './helpers';

const W = 390;
const H = 844;
const SAFE_TOP = 47;

function fakeDisplay(width = W, height = H) {
  const labels: { text: string; x: number; y: number }[] = [];
  let backgroundFill: string | undefined;
  /** 每帧画过的图（按加载时的路径） */
  const drawn: string[] = [];
  /** 每帧画图、写字的先后顺序（「img:路径」「text:文字」） */
  const order: string[] = [];
  let frameCb: ((t: number) => void) | null = null;
  let touchCb: ((phase: TouchPhase, touches: TouchPoint[]) => void) | null = null;
  let visibleCb: ((visible: boolean) => void) | null = null;
  let keyCb: ((key: string) => void) | null = null;
  let wheelCb: ((dy: number, p: { x: number; y: number }) => void) | null = null;
  let t = 0;
  // 分包默认立即下载完成；holdSubpackages() 之后要等 releaseSubpackages() 才完成
  let release: () => void = () => {};
  let subpackage: Promise<void> = Promise.resolve();
  // 只记录测试会用到的画布操作。
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => {
      if (key === 'fillText') return (text: string, x: number, y: number) => (order.push(`text:${text}`), labels.push({ text, x, y }));
      if (key === 'fillRect') return (x: number, y: number, w: number, h: number) => {
        if (x === 0 && y === 0 && w === width && h === height) backgroundFill ??= target.fillStyle as string;
      };
      if (key === 'drawImage') return (img: { path?: string }) => img.path && (order.push(`img:${img.path}`), drawn.push(img.path));
      if (key === 'measureText') return (s: string) => ({ width: s.length * 14 });
      return key in target ? target[key] : () => {};
    },
    set: (target, key, value) => ((target[key] = value), true),
  }) as unknown as CanvasRenderingContext2D;

  const display: IDisplay = {
    width,
    height,
    pixelRatio: 3,
    safeArea: { top: SAFE_TOP, bottom: 34 },
    ctx,
    loadImage: async (path: string) => ({ width: 100, height: 100, path }) as unknown as ImageLike,
    loadSubpackage: () => subpackage,
    onTouch: (fn) => (touchCb = fn),
    requestFrame: (cb) => (frameCb = cb),
    onVisibilityChange: (fn) => (visibleCb = fn),
    onKey: (fn) => (keyCb = fn),
    onWheel: (fn) => (wheelCb = fn),
  };

  function tap(x: number, y: number) {
    touchCb?.('start', [{ id: 1, x, y }]);
    touchCb?.('end', [{ id: 1, x, y }]);
  }
  return {
    display,
    labels,
    /** 上一帧画过的图的路径 */
    drawnImages: () => [...drawn],
    /** 上一帧画图、写字的先后顺序 */
    drawOrder: () => [...order],
    backgroundFill: () => backgroundFill,
    /** 过 dt 毫秒后画一帧，返回这一帧画出的文字 */
    frame(dt = 16): string[] {
      labels.length = 0;
      drawn.length = 0;
      order.length = 0;
      backgroundFill = undefined;
      t += dt;
      frameCb?.(t);
      return labels.map((label) => label.text);
    },
    tap,
    touch(phase: TouchPhase, x: number, y: number) {
      touchCb?.(phase, [{ id: 1, x, y }]);
    },
    tapLabel(text: string) {
      const label = labels.find((l) => l.text === text);
      if (!label) throw new Error(`画面上找不到「${text}」`);
      tap(label.x, label.y);
    },
    /** 切到后台（false）/ 回到前台（true） */
    /** 电脑上按一个键（Escape、Enter、' '） */
    key(k: string) {
      keyCb?.(k);
    },
    /** 电脑上滚一下滚轮（dy 正数往下） */
    wheel(dy: number, x = width / 2, y = height / 2) {
      wheelCb?.(dy, { x, y });
    },
    setVisible(visible: boolean) {
      visibleCb?.(visible);
    },
    holdSubpackages() {
      subpackage = new Promise((r) => (release = r));
    },
    releaseSubpackages() {
      release();
    },
    /** 按下后依次经过这些点，在最后一个点松开 */
    swipe(...points: { x: number; y: number }[]) {
      const [first, ...rest] = points;
      touchCb?.('start', [{ id: 1, ...first! }]);
      for (const p of rest) touchCb?.('move', [{ id: 1, ...p }]);
      const last = rest[rest.length - 1] ?? first!;
      touchCb?.('end', [{ id: 1, ...last }]);
    },
  };
}

async function setup() {
  const state = freshState(); // 教程已结束
  state.diary.photos.push('photo_toy_01');
  const game = new Game(state, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
  const d = fakeDisplay();
  const audio = new MockAudio();
  const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio });
  return { app, d, audio };
}

/** 日记第一格照片的中心（与 render/scenes/diary.ts 的布局一致：标题在胶囊下沿下面，格子再往下 64） */
function firstDiarySlot() {
  const slotW = (W - 16 * 2 - 12 * 2) / 3;
  const capBottom = SAFE_TOP + 4 + 32;
  return { x: 16 + slotW / 2, y: capBottom + 64 + (slotW * 0.75) / 2 };
}

describe('新照片卡片', () => {
  it('拍到「抱住小布球」后点「收进日记」，卡片关闭、教程结束', async () => {
    const state = freshState();
    state.tutorialActive = true;
    state.diary.photos.push('photo_toy_01'); // 拍到了还没收进日记
    const game = new Game(state, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0 });

    d.frame(); // 这一帧弹出卡片，先闪光，250ms 后卡片出现
    const card = d.frame(700);
    expect(card).toContain('收进日记');
    expect(card).toContain('新的一页日记');
    expect(card).not.toContain('✦ 稀有瞬间');
    d.tap(W / 2, 100); // 点卡片以外：新照片不会被误关
    expect(d.frame()).toContain('收进日记');

    d.tapLabel('收进日记');
    expect(d.frame()).not.toContain('收进日记');
    expect(state.tutorialActive).toBe(false);
  });
});

describe('日记', () => {
  it('点已拍到的照片打开大图，大图保持打开，直到再点一下', async () => {
    const { app, d, audio } = await setup();
    app.go('diary');
    expect(d.frame()).toContain('小橘的日记');

    const slot = firstDiarySlot();
    d.tap(slot.x, slot.y);
    expect(d.frame()).toContain('关闭');
    expect(d.frame()).toContain('关闭'); // 下一帧仍然打开

    d.tap(W / 2, 100); // 点任意位置关闭
    expect(d.frame()).not.toContain('关闭');
    expect(audio.sounds).toEqual(['tap', 'tap']);
  });

  it('没拍到的格子点了不打开', async () => {
    const { app, d } = await setup();
    app.go('diary');
    d.frame();
    const slot = firstDiarySlot();
    const slotW = (W - 16 * 2 - 12 * 2) / 3;
    d.tap(slot.x + slotW + 12, slot.y);
    expect(d.frame()).not.toContain('关闭');
  });
});

describe('工作台', () => {
  const display = fakeDisplay().display;
  const frame = workshopFrame(display);
  const m = WORKSHOP_BG.mat;
  const mat = part(frame, m.left, m.top, m.right, m.bottom);
  const panel = workshopPanel(display, mat.y);
  const cell = Math.min(mat.w / 6, mat.h / 7);
  const gridX = mat.x + (mat.w - cell * 6) / 2;
  const gridY = mat.y + (mat.h - cell * 7) / 2;
  const cellCenter = (i: number) => ({ x: gridX + ((i % 6) + 0.5) * cell, y: gridY + (Math.floor(i / 6) + 0.5) * cell });
  /** 订单详情的「交货」按钮（与 render/scenes/orderSheet.ts 的布局一致） */
  const deliverButton = (items: number) => {
    const w = Math.min(W - 32, 360);
    // 128 + 「街坊小故事」一行 24 + 每件物品 52 + 工资 40 + 按钮 72
    const h = 128 + 24 + items * 52 + 40 + 72;
    return { x: (W - w) / 2 + 16 + (w - 44) * 0.42 + 12 + 20, y: (H - h) / 2 + h - 64 + 23 };
  };

  async function workshop(setupState: (s: ReturnType<typeof freshState>) => void, now = () => T0) {
    const state = freshState();
    state.orders.active = [
      { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 },
      { id: 'o2', customer: 'grandma', items: ['cloth_4'], wage: 20 },
      { id: 'o3', customer: 'ajian', items: ['cloth_3', 'cloth_3'], wage: 20 },
    ];
    state.orders.nextId = 4;
    setupState(state);
    const game = new Game(state, { now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const audio = new MockAudio();
    await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio });
    d.frame();
    return { state, d, audio };
  }

  it('选中的物品正是小橘今日心愿：信息卡写「✦ 小橘今日心愿」；完成后、别的物品不写', async () => {
    const { state, d } = await workshop((s) => {
      s.board.cells[0] = 'cloth_4';
      s.board.cells[1] = 'cloth_3';
      s.home.wish = { dayKey: s.dayKey, goal: { kind: 'play', item: 'cloth_4' }, completed: false };
    });
    const c0 = cellCenter(0);
    d.tap(c0.x, c0.y);
    expect(d.frame()).toContain('4 级 · ✦ 小橘今日心愿');
    const c1 = cellCenter(1);
    d.tap(c1.x, c1.y);
    const other = d.frame();
    expect(other).toContain('3 级 · 可以给小橘');
    expect(other.some((t) => t.includes('今日心愿'))).toBe(false);
    state.home.wish!.completed = true;
    d.tap(c0.x, c0.y);
    expect(d.frame()).toContain('4 级 · 可以给小橘');
  });

  it('体力用完后跨秒点击玩具盒，只显示最新倒计时，停手后旧提示不会再出现', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(T0);
      const { d } = await workshop((s) => { s.energy.current = 0; }, Date.now);
      const bar = bottomBar(display, mat.y + mat.h + frame.h * 0.012);
      const toyBox = { x: 68 + (W - 136) / 6, y: bar.y + (bar.h - 16) / 2 };
      for (let second = 0; second <= 4; second++) {
        vi.setSystemTime(T0 + second * 1000);
        d.frame(1000);
        d.tap(toyBox.x, toyBox.y);
        const left = balance().energy.regenIntervalMs / 1000 - second;
        expect(d.frame()).toContain(`体力用完了，${Math.floor(left / 60)} 分 ${left % 60} 秒后恢复 1 点`);
      }
      d.frame(2500);
      expect(d.frame().some((label) => label.startsWith('体力用完了'))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  /** 能看激励视频的工作台：广告打开、新手保护已过（交过 2 张订单） */
  async function adWorkshop(setupState: (s: ReturnType<typeof freshState>) => void, ads = new MockAdPlayer(), enabled = true, clock = { now: T0 }) {
    const state = freshState(clock.now);
    state.orders.active = [
      { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 30 },
      { id: 'o2', customer: 'grandma', items: ['cloth_4'], wage: 20 },
      { id: 'o3', customer: 'ajian', items: ['cloth_3', 'cloth_3'], wage: 20 },
    ];
    state.orders.nextId = 4;
    state.orders.completedTotal = 2;
    setupState(state);
    const cfg = { ...DEFAULT_AD_CONFIG, adEnabled: enabled };
    const game = new Game(state, { now: () => clock.now, rng: seededRng(1), adConfig: () => cfg });
    const d = fakeDisplay();
    const audio = new MockAudio();
    const analytics = new MemoryAnalytics();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio, ads, analytics });
    d.frame();
    return { state, d, audio, ads, analytics, app };
  }
  const toyBox = () => {
    const bar = bottomBar(display, mat.y + mat.h + frame.h * 0.012);
    return { x: 68 + (W - 136) / 6, y: bar.y + (bar.h - 16) / 2 };
  };
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

  it('体力用完点玩具盒：能补齐订单里的小布球时弹出材料补给，看完领到布条，次数加一', async () => {
    const { state, d, ads } = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }));
    d.tap(toyBox().x, toyBox().y);
    const sheet = d.frame(400);
    for (const t of ['小布球：已完成 0/4', '还差 4 个布条', '看完广告领 4 个布条，马上就能合成小布球', '看广告领 4 个布条', '先回家陪小橘']) {
      expect(sheet.join('|')).toContain(t);
    }
    expect(sheet.some((t) => t.startsWith('体力用完了'))).toBe(false);
    // 弹窗开着时点后面的棋盘没有反应
    d.tap(cellCenter(0).x, cellCenter(0).y);
    d.tapLabel('看广告领 4 个布条');
    expect(d.frame()).toContain('广告加载中…');
    await flush();
    const after = d.frame();
    expect(ads.plays).toBe(1);
    expect(state.board.cells.filter((c) => c === 'cloth_1')).toHaveLength(4);
    expect(state.ads.used.material).toBe(1);
    expect(after.join('')).toContain('领到 4 个布条');
    expect(after).not.toContain('看广告领 4 个布条');
  });

  it('在「先回家陪小橘」上按下、滑到「看广告」再松手：不启动广告，也不算拒绝', async () => {
    const { state, d, ads } = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }));
    d.tap(toyBox().x, toyBox().y);
    d.frame(400);
    const skip = d.labels.find((l) => l.text === '先回家陪小橘')!;
    const watch = d.labels.find((l) => l.text === '看广告领 4 个布条')!;
    d.swipe({ x: skip.x, y: skip.y }, { x: watch.x, y: (skip.y + watch.y) / 2 }, { x: watch.x, y: watch.y });
    d.frame();
    expect(ads.plays).toBe(0);
    expect(state.ads.refusals.material).toBe(0);
    expect(d.frame()).toContain('看广告领 4 个布条');
    // 反过来从「看广告」滑到「不看」也不算
    d.swipe({ x: watch.x, y: watch.y }, { x: skip.x, y: skip.y });
    expect(state.ads.refusals.material).toBe(0);
    expect(d.frame()).toContain('先回家陪小橘');
  });

  it('材料补给：中途关闭没有奖励、次数不变；选「先回家陪小橘」记一次拒绝', async () => {
    const ads = new MockAdPlayer();
    ads.outcome = 'closed';
    const { state, d } = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }), ads);
    d.tap(toyBox().x, toyBox().y);
    d.frame(400);
    d.tapLabel('看广告领 4 个布条');
    await flush();
    expect(d.frame().join('')).toContain('没有看完，这次没有奖励');
    expect(state.board.cells.filter((c) => c === 'cloth_1')).toHaveLength(0);
    expect(state.ads.used.material).toBe(0);

    const refuse = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }));
    refuse.d.tap(toyBox().x, toyBox().y);
    refuse.d.frame(400);
    refuse.d.tapLabel('先回家陪小橘');
    expect(refuse.d.frame()).not.toContain('先回家陪小橘');
    expect(refuse.state.ads.refusals.material).toBe(1);
    expect(refuse.ads.plays).toBe(0);
  });

  it('广告没加载好时入口弹不出来：记一次「错过的入口」ad_unready（材料补给），连点玩具盒不重复记；广告关闭时不记', async () => {
    const noAd = new MockAdPlayer();
    noAd.outcome = 'noAd';
    const env = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }), noAd);
    for (let i = 0; i < 3; i++) {
      env.d.tap(toyBox().x, toyBox().y);
      env.d.frame(400);
    }
    const unready = env.analytics.events.filter((e) => e.event === 'ad_unready');
    expect(unready).toHaveLength(1);
    expect(unready[0]!.props).toMatchObject({ slot: 'material' });
    expect(env.d.frame()).not.toContain('先回家陪小橘');
    // 广告关闭（adEnabled=false）：根本不该弹入口，不算错过
    const off = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }), new MockAdPlayer(), false);
    off.d.tap(toyBox().x, toyBox().y);
    off.d.frame(400);
    expect(off.analytics.events.some((e) => e.event === 'ad_unready')).toBe(false);
    // 广告加载好了：正常弹入口，不记 ad_unready
    const ok = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }));
    ok.d.tap(toyBox().x, toyBox().y);
    expect(ok.d.frame(400)).toContain('先回家陪小橘');
    expect(ok.analytics.events.some((e) => e.event === 'ad_unready')).toBe(false);
  });

  it('PR #60 审查：广告没加载好时依次点玩具盒、食材篮、工具箱，三张不同订单各记一次「错过的入口」；同一个生成器连点不重复记', async () => {
    const noAd = new MockAdPlayer();
    noAd.outcome = 'noAd';
    const env = await adWorkshop((s) => {
      // 5 级：玩具盒、食材篮（2 级）、工具箱（4 级）都开放了
      addXp(s.cats.xiaoju, balance().cat.levelXp[4]!);
      s.energy = { current: 0, updatedAt: T0 };
      s.orders.active = [
        { id: 'o40', customer: 'ajian', items: ['cloth_3'], wage: 30 },
        { id: 'o41', customer: 'grandma', items: ['food_3'], wage: 20 },
        { id: 'o42', customer: 'ajian', items: ['wood_3'], wage: 20 },
      ];
    }, noAd);
    const gen = (i: number) => ({ x: 68 + (W - 136) * (2 * i + 1) / 6, y: toyBox().y });
    for (const i of [0, 0, 1, 1, 2, 2, 0]) {
      env.d.tap(gen(i).x, gen(i).y);
      env.d.frame(400);
    }
    const unready = env.analytics.events.filter((e) => e.event === 'ad_unready');
    expect(unready).toHaveLength(3);
    for (const e of unready) expect(e.props).toMatchObject({ slot: 'material' });
  });

  it('PR #60 复审：同一张订单要小布球和流苏逗猫棒（同一条链），目标在两者之间换：「错过的入口」也只记一次（和真实入口一样按订单 + 合成链）', async () => {
    const noAd = new MockAdPlayer();
    noAd.outcome = 'noAd';
    const env = await adWorkshop((s) => {
      s.energy = { current: 0, updatedAt: T0 };
      s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3', 'cloth_4'], wage: 40 }];
      // 棋盘上有小布球和布条：小布球已经有了，自动目标是流苏逗猫棒（还差 2 个布条）
      s.board.cells.fill(null);
      s.board.cells[0] = 'cloth_3';
      s.board.cells[1] = 'cloth_2';
    }, noAd);
    env.d.tap(toyBox().x, toyBox().y);
    env.d.frame(400);
    // 把小布球带回家：自动目标换成小布球（同一张订单、同一条链）
    env.state.board.cells[0] = null;
    env.d.frame();
    env.d.tap(toyBox().x, toyBox().y);
    env.d.frame(400);
    expect(env.analytics.events.filter((e) => e.event === 'ad_unready')).toHaveLength(1);
  });

  it('PR #60 审查：「重新开始」后是新存档，同一个机会重新记「错过的入口」', async () => {
    const noAd = new MockAdPlayer();
    noAd.outcome = 'noAd';
    const setup = (s: ReturnType<typeof freshState>) => {
      s.energy = { current: 0, updatedAt: T0 };
      s.orders.completedTotal = 2;
      s.tutorialActive = false;
      s.orders.active = [{ id: 'o2', customer: 'ajian', items: ['cloth_3'], wage: 30 }];
    };
    const env = await adWorkshop(setup, noAd);
    env.d.tap(toyBox().x, toyBox().y);
    env.d.frame(400);
    expect(env.analytics.events.filter((e) => e.event === 'ad_unready')).toHaveLength(1);
    env.app.resetGame();
    const game = (env.app as unknown as { game: Game }).game;
    setup(game.state);
    game.state.board.cells.fill(null);
    env.app.go('workshop');
    env.d.frame();
    env.d.tap(toyBox().x, toyBox().y);
    env.d.frame(400);
    expect(env.analytics.events.filter((e) => e.event === 'ad_unready')).toHaveLength(2);
  });

  it('广告没加载好、广告关闭（adEnabled=false）时不弹入口，照常提示体力倒计时', async () => {
    const noAd = new MockAdPlayer();
    noAd.outcome = 'noAd';
    for (const env of [await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }), noAd),
      await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }), new MockAdPlayer(), false)]) {
      const before = { target: env.state.target, next: env.state.nextTargetId };
      env.d.tap(toyBox().x, toyBox().y);
      const f = env.d.frame(400);
      expect(f).not.toContain('先回家陪小橘');
      expect(f.some((t) => t.startsWith('体力用完了'))).toBe(true);
      // 没有入口时不会悄悄换掉玩家的目标
      expect(env.state.target).toEqual(before.target);
      expect(env.state.nextTargetId).toBe(before.next);
      expect(env.state.ads.offeredTargetIds).toEqual([]);
    }
  });

  it('弹窗刚出现 0.3 秒内按下、过了 0.3 秒才松手：不算点按钮', async () => {
    const { state, d, ads } = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }));
    d.tap(toyBox().x, toyBox().y);
    d.frame();
    const watch = d.labels.find((l) => l.text === '看广告领 4 个布条')!;
    d.touch('start', watch.x, watch.y);
    d.frame(500);
    d.touch('end', watch.x, watch.y);
    d.frame();
    expect(ads.plays).toBe(0);
    const skip = d.labels.find((l) => l.text === '先回家陪小橘')!;
    d.touch('start', skip.x, skip.y);
    d.frame(10);
    d.touch('end', skip.x, skip.y);
    expect(state.ads.refusals.material).toBe(1);
  });

  it('交货后弹出订单奖金：展示目标家具的金币进度，看完再领一份工资', async () => {
    const { state, d } = await adWorkshop((s) => {
      s.board.cells[0] = 'cloth_3';
      s.coins = 50;
    });
    // 凑齐的订单点一下直接交货；订单奖金入口等金币飞完（约 0.75 秒）再弹
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    expect(d.frame(400).join('|')).not.toContain('收工回家');
    const sheet = d.frame(400).join('|');
    expect(state.coins).toBe(80);
    for (const t of ['阿健的订单已完成，工资 30 金币已到账', '窗边坐垫：80 → 110 / 120 金币', '看完还差 10 金币就能买窗边坐垫', '看广告再领 30 金币', '收工回家']) {
      expect(sheet).toContain(t);
    }
    // 入口刚出现 0.3 秒内的点击不算（防误触），等一下再点
    d.frame(400);
    d.tapLabel('看广告再领 30 金币');
    await flush();
    expect(state.coins).toBe(110);
    // 排在「交给阿健，工资 +30」后面
    const seen: string[] = [];
    for (let t = 0; t < 4; t++) seen.push(...d.frame(1000));
    expect(seen.join('')).toContain('又领到 30 金币');
  });

  it('金币已高于目标家具售价时，订单奖金弹窗显示真实余额变化（如 200 → 230 / 120）而非倒退', async () => {
    const { state, d } = await adWorkshop((s) => {
      s.board.cells[0] = 'cloth_3';
      s.coins = 170; // 交单 +30 后为 200，高于窗边坐垫售价 120
    });
    // 凑齐的订单点一下直接交货；订单奖金入口等金币飞完（约 0.75 秒）再弹
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    expect(d.frame(400).join('|')).not.toContain('收工回家');
    const sheet = d.frame(400).join('|');
    expect(state.coins).toBe(200);
    expect(sheet).toContain('窗边坐垫：200 → 230 / 120 金币');
    expect(sheet).toContain('已经够买窗边坐垫了，看完再多领 30 金币');
    expect(sheet).not.toContain('200 → 120');
    // 入口刚出现 0.3 秒内的点击不算（防误触），等一下再点
    d.frame(400);
    d.tapLabel('看广告再领 30 金币');
    await flush();
    expect(state.coins).toBe(230);
  });

  it('交单后原本不够、看完广告超过家具售价时，余额如实显示且提示够买', async () => {
    const { d } = await adWorkshop((s) => {
      s.board.cells[0] = 'cloth_3';
      s.coins = 70; // 交单 +30 后为 100，再领 30 为 130 > 120
    });
    // 凑齐的订单点一下直接交货；订单奖金入口等金币飞完（约 0.75 秒）再弹
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    expect(d.frame(400).join('|')).not.toContain('收工回家');
    const sheet = d.frame(400).join('|');
    expect(sheet).toContain('窗边坐垫：100 → 130 / 120 金币');
    expect(sheet).toContain('看完就够买下窗边坐垫了');
  });

  /** 樱花风铃（460，六折 280）打折的某个晚上，h:m:s.ms */
  function chimeNightAt(h: number, m: number, sec: number, ms: number): number {
    for (let day = 1; day < 800; day++) {
      // 按这一天晚上 22:30 的特价找（21:59 还没开始打折）
      if (nightSale(new Date(2026, 0, day, 22, 30).getTime()).includes('spring_windchime')) return new Date(2026, 0, day, h, m, sec, ms).getTime();
    }
    throw new Error('找不到风铃打折的晚上');
  }
  /** 小橘 8 级、收藏了风铃，第一张订单工资 wage */
  const chimeSetup = (coins: number, wage: number) => (s: ReturnType<typeof freshState>) => {
    addXp(s.cats.xiaoju, balance().cat.levelXp[7]!);
    s.coins = coins;
    s.home.wishlist = 'spring_windchime';
    s.orders.active[0] = { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage };
    s.board.cells[0] = 'cloth_3';
  };

  it('PR #51 二审：23:59:59.7 交 10 金币小单（看完正好够买特价风铃），金币飞完时已过零点：特价结束，不弹奖金、不占次数', async () => {
    const clock = { now: chimeNightAt(23, 59, 59, 700) };
    const { state, d, ads } = await adWorkshop(chimeSetup(260, 10), new MockAdPlayer(), true, clock);
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    expect(state.coins).toBe(270);
    clock.now += 800;
    const seen: string[] = [];
    for (let t = 0; t < 1500; t += 100) seen.push(...d.frame(100));
    expect(seen.join('|')).not.toContain('看广告再领 10 金币');
    expect(ads.plays).toBe(0);
    expect(state.ads.used.wage).toBe(0);
  });

  it('PR #51 二审：小单奖金弹窗开着跨过零点：不等玩家点，弹窗自己收起，不播放、不占次数', async () => {
    const clock = { now: chimeNightAt(23, 59, 50, 0) };
    const { state, d, ads } = await adWorkshop(chimeSetup(260, 10), new MockAdPlayer(), true, clock);
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    const open: string[] = [];
    for (let t = 0; t < 1500; t += 100) open.push(...d.frame(100));
    // 特价写明到今晚 24 点
    // 较长时折行，拼起来看
    expect(open.join('')).toContain('看完就够买下樱花风铃了（夜间特价到今晚');
    clock.now += 15_000; // 过了零点
    // 提示排在「交给阿健，工资 +10」后面
    const seen: string[] = [];
    for (let t = 0; t < 5000; t += 100) seen.push(...d.frame(100));
    expect(seen.join('|')).not.toContain('看广告再领 10 金币');
    expect(seen.join('')).toContain('夜间特价已经结束，这次的奖金入口先收起来了');
    expect(ads.plays).toBe(0);
    expect(state.ads.used.wage).toBe(0);
  });

  it('PR #51 三审：21:59 小单奖金弹窗开着，22:00 特价开始、现在的金币已经够买：弹窗自己收起，说明已经够买，不提示「暂时没有广告」', async () => {
    const clock = { now: chimeNightAt(21, 59, 50, 0) };
    // 原价 460：余额 440 + 工资 10 = 450，再领 10 正好够；22 点降到 280，已经够买
    const { state, d, ads } = await adWorkshop(chimeSetup(440, 10), new MockAdPlayer(), true, clock);
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    const open: string[] = [];
    for (let t = 0; t < 1500; t += 100) open.push(...d.frame(100));
    expect(open.join('')).toContain('看完就够买下樱花风铃了');
    expect(open.join('')).not.toContain('夜间特价到今晚 24 点');
    clock.now += 15_000; // 22:00:05
    const seen: string[] = [];
    for (let t = 0; t < 5000; t += 100) seen.push(...d.frame(100));
    expect(seen.join('|')).not.toContain('看广告再领 10 金币');
    expect(seen.join('')).toContain('夜间特价开始了，现在的金币已经够买樱花风铃，这次的奖金入口先收起来了');
    expect(seen.join('')).not.toContain('暂时没有广告');
    expect(ads.plays).toBe(0);
    expect(state.ads.used.wage).toBe(0);
  });

  it('PR #51 二审：30 金币的普通订单弹窗跨过零点：照常能看，文案改按原价（看完还差多少）', async () => {
    const clock = { now: chimeNightAt(23, 59, 50, 0) };
    const { state, d, ads } = await adWorkshop(chimeSetup(220, 30), new MockAdPlayer(), true, clock);
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    const open: string[] = [];
    for (let t = 0; t < 1500; t += 100) open.push(...d.frame(100));
    expect(open.join('|')).toContain('看完就够买下樱花风铃了');
    clock.now += 15_000;
    expect(d.frame(400).join('|')).toContain('看完还差 180 金币就能买樱花风铃');
    d.tapLabel('看广告再领 30 金币');
    await flush();
    d.frame();
    expect(ads.plays).toBe(1);
    expect(state.coins).toBe(280);
  });

  it('复审回归：交货后马上回家，金币飞完时「看广告再领」照样弹出（在家里）', async () => {
    const { state, d, app } = await adWorkshop((s) => (s.board.cells[0] = 'cloth_3'));
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    expect(state.coins).toBe(30);
    d.frame(100);
    app.go('home');
    const homeFrame = d.frame(400);
    expect(homeFrame).toContain('家具店');
    expect(homeFrame.join('|')).not.toContain('看广告再领 30 金币');
    expect(d.frame(400).join('|')).toContain('看广告再领 30 金币');
  });

  it('复审回归：交货后拖着物品不松手，入口等抬手再弹；松手后物品落定、订单栏回来', async () => {
    const { state, d } = await adWorkshop((s) => {
      s.board.cells[0] = 'cloth_3';
      s.board.cells[1] = 'wood_1';
    });
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    const from = cellCenter(1);
    const to = cellCenter(8);
    d.touch('start', from.x, from.y);
    d.touch('move', from.x + 20, from.y + 20);
    d.touch('move', to.x, to.y);
    // 金币早就飞完了，手指还按着：先不弹
    for (let t = 0; t < 1200; t += 100) expect(d.frame(100).join('|')).not.toContain('看广告再领');
    d.touch('end', to.x, to.y);
    expect(state.board.cells[8]).toBe('wood_1');
    const f = d.frame(16).join('|');
    expect(f).toContain('看广告再领 30 金币');
    d.frame(400);
    d.tapLabel('收工回家');
    // 订单栏回来了（不是「拖着物品」的状态）
    const after = d.frame();
    expect(after.join('|')).not.toContain('看广告再领');
    expect(after).toContain('20');
  });

  it('复审回归：交货后马上点玩具盒弹出材料补给，之后订单奖金不再紧跟着弹（两次入口要隔够间隔）', async () => {
    const { state, d } = await adWorkshop((s) => {
      s.board.cells[0] = 'cloth_3';
      s.energy = { current: 0, updatedAt: T0 };
    });
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    expect(state.orders.completedTotal).toBe(3);
    d.frame(16);
    d.tap(toyBox().x, toyBox().y);
    const mat = d.frame(400).join('|');
    expect(mat).toContain('先回家陪小橘');
    d.tapLabel('先回家陪小橘');
    for (let t = 0; t < 2000; t += 200) expect(d.frame(200).join('|')).not.toContain('看广告再领');
  });

  it('体力用完时按下玩具盒、入口在手势中途弹出：工作台里的这次按下被取消，不会卡住', async () => {
    const { d, app } = await adWorkshop((s) => (s.energy = { current: 0, updatedAt: T0 }));
    const ws = (app as unknown as { scenes: { workshop: { button: unknown; press: unknown } } }).scenes.workshop;
    d.touch('start', toyBox().x, toyBox().y);
    expect(d.frame(16).join('|')).toContain('先回家陪小橘');
    expect(ws.button).toBeNull();
    expect(ws.press).toBeNull();
    d.touch('end', toyBox().x, toyBox().y);
    d.frame(400);
    d.tapLabel('先回家陪小橘');
    // 关掉后棋盘正常：再按一次玩具盒照常响应（这次只提示体力倒计时，不会再弹入口）
    d.tap(toyBox().x, toyBox().y);
    expect(d.frame().join('|')).toMatch(/体力用完了|先回家陪小橘/);
  });

  it('第二轮复审：连着交两单，弹出的是先交那单的奖金（30），后一单（20）不挤掉它', async () => {
    const { state, d } = await adWorkshop((s) => {
      s.board.cells[0] = 'cloth_3';
      s.board.cells[1] = 'cloth_4';
    });
    const card = (i: number) => {
      const w = (panel.w - 16) / 3;
      return { x: panel.x + i * (w + 8) + 20, y: panel.y + panel.h / 2 };
    };
    d.tap(card(0).x, card(0).y);
    d.frame(120);
    d.tap(card(1).x, card(1).y);
    expect(state.orders.completedTotal).toBe(4);
    const f = [...d.frame(400), ...d.frame(400)].join('|');
    expect(f).toContain('看广告再领 30 金币');
    expect(f).not.toContain('看广告再领 20 金币');
  });

  it('工资低于 20 的小单交货后不弹奖金入口', async () => {
    const { state, d } = await adWorkshop((s) => {
      s.board.cells[0] = 'cloth_3';
      s.orders.active[0]!.wage = 10;
    });
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    d.frame();
    const btn = deliverButton(1);
    d.tap(btn.x, btn.y);
    expect(state.orders.completedTotal).toBe(3);
    expect(d.frame(400)).not.toContain('收工回家');
  });

  it('凑齐的订单点一下直接交货：不弹详情，拿到工资，订单换成新的', async () => {
    const { state, d, audio } = await workshop((s) => (s.board.cells[0] = 'cloth_3'));
    const card0 = { x: panel.x + 20, y: panel.y + panel.h / 2 };
    d.tap(card0.x, card0.y);
    const f = d.frame();
    expect(f.some((t) => t.startsWith('换一张'))).toBe(false);
    expect(state.coins).toBe(10);
    expect(state.board.cells[0]).toBeNull();
    expect(state.orders.active.map((o) => o.id)).not.toContain('o1');
    expect(state.orders.active).toHaveLength(3);
    expect(audio.sounds).toEqual(['coins']);
    expect(audio.vibrations).toBe(1);
  });

  it('没凑齐的订单照常打开详情，可以看要什么、换一张', async () => {
    const { d } = await workshop(() => {});
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    const f = d.frame();
    expect(f.some((t) => t.startsWith('换一张'))).toBe(true);
    expect(f).toContain('东西还没齐');
  });

  it('点订单框外关闭和成功换单各响一次', async () => {
    const { d, audio, state } = await workshop(() => {});
    const open = () => d.tap(panel.x + 20, panel.y + panel.h / 2);
    open();
    d.tap(2, 2);
    open();
    const reroll = d.frame().find((label) => label.startsWith('换一张'));
    expect(reroll).toBeDefined();
    d.tapLabel(reroll!);
    expect(state.orders.rerollsUsedToday).toBe(1);
    expect(audio.sounds).toEqual(['tap', 'tap', 'tap', 'tap']);
  });

  it('东西不齐时详情里显示「东西还没齐」，点了不交货', async () => {
    const { state, d } = await workshop(() => {});
    d.tap(panel.x + 20, panel.y + panel.h / 2);
    expect(d.frame()).toContain('东西还没齐');
    const btn = deliverButton(1);
    d.tap(btn.x, btn.y);
    expect(state.coins).toBe(0);
  });

  it('卖出要点两次：第一次变成「确认卖出」，第二次才卖', async () => {
    const { state, d } = await workshop((s) => (s.board.cells[7] = 'food_1'));
    const c = cellCenter(7);
    d.tap(c.x, c.y);
    expect(d.frame()).toContain('卖 1');
    // 「卖」按钮：一级物品没有「带回家」，靠右
    const sell = { x: panel.x + panel.w - 10 - 42, y: panel.y + panel.h / 2 };
    d.tap(sell.x, sell.y);
    expect(d.frame()).toContain('确认卖出');
    expect(state.board.cells[7]).toBe('food_1');
    d.tap(sell.x, sell.y);
    d.frame();
    expect(state.board.cells[7]).toBeNull();
    expect(state.coins).toBe(1);
  });

  it('待领取：点状态栏中间的「待领取」放回棋盘', async () => {
    const { state, d } = await workshop((s) => (s.board.pending = ['cloth_2']));
    expect(d.frame()).toContain('待领取 1');
    const hud = workshopHud(display);
    d.tap(hud.pending!.x + 20, hud.pending!.y + 17);
    expect(state.board.pending).toEqual([]);
    expect(state.board.cells).toContain('cloth_2');
  });

  it('没解锁的生成器点了不产出，并显示几级解锁', async () => {
    const { state, d } = await workshop(() => {});
    expect(d.frame()).toContain('4 级');
    // 三个生成器从左到右：玩具盒、食材篮、工具箱；工具箱 4 级解锁
    const side = 48;
    const sideX = 14 + side / 2;
    const slot = (W - 2 * (sideX + side / 2 + 6)) / 3;
    const bar = bottomBar(display, mat.y + mat.h + frame.h * 0.012);
    d.tap(sideX + side / 2 + 6 + slot * 2.5, bar.y + (bar.h - 16) / 2);
    expect(state.board.cells.filter(Boolean)).toEqual([]);
  });
});

describe('场景背景和小橘立绘', () => {
  afterEach(() => resetBalance());

  it.each([
    ['day', 12, 0, '#fdd5a5'],
    ['rain', 12, 1, '#f1c99d'],
    ['night', 22, 1, '#d0944c'],
  ] as const)('%s 时宽屏三个场景的图片和留边同步，分包未到时保留日景', async (light, hour, rainChance, workshopEdge) => {
    configureBalance({ home: { rainyDayChance: rainChance } });
    const suffix = light === 'day' ? '' : `_${light}`;
    const now = new Date(2026, 10, 18, hour).getTime();
    const state = freshState(now);
    state.cats.xiaoju.level = 3;
    const game = new Game(state, { now: () => now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(768, 600);
    expect(workshopFrame(d.display).x).toBeGreaterThan(0);
    d.holdSubpackages();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0 });
    d.frame();
    expect(d.drawnImages()).toContain('images/bg_workshop.jpg');
    expect(d.backgroundFill()).toBe(WORKSHOP_BG.edge.day);
    app.go('home');
    d.frame();
    expect(d.drawnImages()).toContain('images/bg_home_livingroom.jpg');
    expect(d.backgroundFill()).toBe(ROOMS.livingroom.edge.day);
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    const check = async (base: string, edge: string, dayPkg = '') => {
      d.frame();
      await Promise.resolve(); // 当前场景的差分异步解码
      d.frame();
      expect(d.drawnImages()).toContain(`${suffix ? 'content/' : dayPkg}images/${base}${suffix}.jpg`);
      expect(d.backgroundFill()).toBe(edge);
    };
    await check('bg_home_livingroom', ROOMS.livingroom.edge[light]);
    d.tapLabel('卧室');
    await check('bg_home_bedroom', ROOMS.bedroom.edge[light], 'content/');
    app.go('workshop');
    await check('bg_workshop', workshopEdge);
  });

  it('在客厅入睡后留在客厅，天亮后恢复跟随；夜里仍可在原房间摸猫、看到饥饿姿势', async () => {
    let now = new Date(2026, 10, 18, 21, 59, 59).getTime();
    const state = freshState(now);
    state.cats.xiaoju.level = 3;
    const game = new Game(state, { now: () => now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0 });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame();
    d.frame(1600); // 白天进家先走到另一个站位，走完才是待机
    expect(d.drawnImages()).toContain('images/cat_idle.png');
    now += 1000;
    d.frame();
    expect(d.drawnImages()).toContain('content/images/cat_sleep.png');
    d.tapLabel('卧室');
    d.frame();
    expect(d.drawnImages().filter((p) => p.includes('/cat_'))).toEqual([]);
    d.tapLabel('客厅');
    d.frame();
    expect(d.drawnImages()).toContain('content/images/cat_sleep.png');
    expect(d.drawnImages().some((p) => p.includes('cat_walk'))).toBe(false);
    const r = (app as unknown as { scenes: { home: { catBounds: Rect } } }).scenes.home.catBounds;
    d.tap(r.x + r.w / 2, r.y + r.h / 2);
    d.frame();
    expect(d.drawnImages()).toContain('images/cat_pet.png');
    d.frame(1500);
    expect(d.drawnImages()).toContain('content/images/cat_sleep.png');
    state.cats.xiaoju.satiety = 1;
    expect(d.frame()).toContain('肚子饿了……');
    expect(d.drawnImages()).toContain('content/images/cat_hungry.png');
    state.cats.xiaoju.satiety = 80;
    now = new Date(2026, 10, 19, 3, 59, 59).getTime();
    d.frame();
    expect(d.drawnImages()).toContain('content/images/cat_sleep.png');
    d.tapLabel('卧室');
    d.frame();
    expect(d.drawnImages().filter((p) => p.includes('/cat_'))).toEqual([]);
    now += 1000;
    d.frame();
    expect(d.drawnImages()).toContain('images/cat_idle.png');
  });
});

describe('家', () => {
  const display = fakeDisplay().display;
  const hud = hudRow(display);
  /** 底部工具栏里的「家具店」（与 render/scenes/home.ts 的 homeDock 一致） */
  const dockShop = homeDock(display, false).shop!;
  const shopButton = { x: dockShop.x + dockShop.w / 2, y: dockShop.y + dockShop.h / 2 };
  /** 家具店第 i 件的「买下」按钮（与 render/scenes/shopSheet.ts 的布局一致） */
  const buyButton = (i: number) => {
    const w = Math.min(W - 24, 380);
    const h = Math.min(H - SAFE_TOP - 34 - 40, 640);
    const y = (H - h) / 2 + (SAFE_TOP - 34) / 2;
    const tileW = (w - 24 - 10) / 2;
    const tileH = tileW * 0.62 + 74;
    const x = (W - w) / 2 + 12 + (i % 2) * (tileW + 10);
    // 标题下面是「日常 | 暖冬 | 樱春 | 墙地」页签（50 + 32 + 8），日常页签没有说明行
    const ty = y + 90 + Math.floor(i / 2) * (tileH + 10);
    return { x: x + tileW / 2, y: ty + tileH - 23 };
  };
  /** 底部玩具和零食第 i 格（与 render/scenes/home.ts 的 homeDock 一致） */
  const traySlot = (i: number) => {
    const slot = traySlotAt(trayInner(homeDock(display, false).tray), i, 0);
    return { x: slot.x + slot.w / 2, y: slot.y + slot.h / 2 };
  };

  async function home(setupState: (s: ReturnType<typeof freshState>) => void, width = W, now = () => T0, canShare = true) {
    const state = freshState();
    state.home.lastVisitAt = T0; // 刚回过家：不出小纸条
    setupState(state);
    // 随机数给 0.99：回家不出日常瞬间
    const game = new Game(state, { now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(width);
    const audio = new MockAudio();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio, share: new MockShare(canShare) });
    app.go('home');
    d.frame();
    return { state, d, audio };
  }

  it('家具心愿收藏、取消和手动关店各响一次', async () => {
    const { state, d, audio } = await home(() => {});
    d.tap(shopButton.x, shopButton.y);
    d.frame();
    d.tapLabel('♡');
    expect(state.home.wishlist).toBe('window_cushion');
    d.frame();
    d.tapLabel('♥');
    expect(state.home.wishlist).toBeNull();
    d.tapLabel('×');
    expect(audio.sounds).toEqual(['tap', 'tap', 'tap', 'tap']);
  });

  it.each([[320, true], [320, false], [390, true]] as const)('%ipt（能分享 %s）满级：名片写「亲密度 10 级」和「已经是和小橘最亲近的人」，放得下才写名字，不碰右边按钮', async (width, canShare) => {
    const { d } = await home((s) => { addXp(s.cats.xiaoju, balance().cat.levelXp[balance().cat.maxLevel - 1]!); }, width, () => T0, canShare);
    const f = d.frame();
    expect(f).toContain('亲密度 10 级');
    expect(f).toContain('已经是和小橘最亲近的人');
    const top = homeTop(d.display, canShare, false);
    expect(f.includes('小橘')).toBe(top.cardW >= 190);
    expect(top.hud.left + top.cardW).toBeLessThanOrEqual((top.share ?? top.settings)!.x - 8);
    expect(top.cardW).toBeGreaterThanOrEqual(150);
  });

  it('名片写升级进度：还差多少亲密度升下一级', async () => {
    const L = balance().cat.levelXp;
    const { d } = await home((s) => {
      s.cats.xiaoju.xp = L[2]! + 5;
      s.cats.xiaoju.level = 3;
    });
    expect(d.frame()).toContain(`再攒 ${L[3]! - L[2]! - 5} 点亲密度升 4 级`);
  });

  it('家具店买下第一件：扣金币、摆进家里，小橘当场去用并拍到照片', async () => {
    const { state, d } = await home((s) => (s.coins = 300));
    d.tap(shopButton.x, shopButton.y);
    expect(d.frame()).toContain('家具店');
    const b = buyButton(0);
    d.tap(b.x, b.y);
    d.frame();
    expect(state.coins).toBe(180);
    expect(state.home.furnitureOwned).toEqual(['window_cushion']);
    expect(state.diary.photos).toContain('photo_furn_window_cushion');
    expect(d.frame(700)).toContain('第一次用窗边坐垫');
  });

  it('从一件的「买下」横着滑到另一件的「买下」再松手，不会买', async () => {
    const { state, d } = await home((s) => (s.coins = 500));
    d.tap(shopButton.x, shopButton.y);
    d.frame();
    const a = buyButton(0);
    const b = buyButton(1);
    d.swipe(a, { x: (a.x + b.x) / 2, y: a.y }, b);
    d.frame();
    expect(state.home.furnitureOwned).toEqual([]);
    expect(state.coins).toBe(500);
  });

  it('按住「买下」拖开再拖回来松手，也不会买', async () => {
    const { state, d } = await home((s) => (s.coins = 500));
    d.tap(shopButton.x, shopButton.y);
    d.frame();
    const a = buyButton(0);
    d.swipe(a, { x: a.x + 40, y: a.y }, a);
    expect(state.home.furnitureOwned).toEqual([]);
  });

  it('家具图所在的分包还没下载完时，家具店显示「加载中」，下载完后显示图片', async () => {
    const d = fakeDisplay();
    d.holdSubpackages();
    const state = freshState();
    state.home.lastVisitAt = T0;
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0 });
    app.go('home');
    d.frame();
    d.tap(shopButton.x, shopButton.y);
    expect(d.frame()).toContain('加载中');
    expect(d.drawnImages()).not.toContain('content/images/ui_panel.png');

    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    expect(d.frame()).not.toContain('加载中');
    expect(d.drawnImages()).toContain('content/images/ui_panel.png');
  });

  it.each([
    ['饿了', 'cat_hungry'],
    // 喂食互动改为不含饭碗的 cat_walk（同样在 content 分包里，未到时退回待机图）
    ['吃饭', 'cat_walk'],
  ])('分包没下载完时，%s的小橘用待机图代替，不会消失', async (_label, missing) => {
    const d = fakeDisplay();
    d.holdSubpackages();
    const state = freshState();
    state.home.lastVisitAt = T0;
    state.cats.xiaoju.satiety = missing === 'cat_hungry' ? 5 : 30;
    state.home.food = ['food_4', 'food_4'];
    if (missing === 'cat_walk') state.diary.photos = ['photo_food_02'];
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0 });
    app.go('home');
    d.frame();
    if (missing === 'cat_walk') {
      const slot = traySlot(0);
      d.tap(slot.x, slot.y); // 喂食，进入吃饭动画
    }
    d.frame(100);
    expect(d.drawnImages()).toContain('images/cat_idle.png');
    expect(d.drawnImages().some((p) => p.includes(missing))).toBe(false);

    // 分包下载完后：饥饿姿势立即换图；正在吃的那顿锁住姿势不让已落地的碗跳位，下一顿用新加载的 cat_walk
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    d.frame(16);
    if (missing === 'cat_walk') {
      expect(d.drawnImages()).toContain('images/cat_idle.png');
      d.frame(1600);
      const slot = traySlot(0);
      d.tap(slot.x, slot.y);
      d.frame(100);
    }
    expect(d.drawnImages()).toContain(`content/images/${missing}.png`);
  });

  it('金币不够时显示还差多少，点了不买', async () => {
    const { state, d } = await home((s) => (s.coins = 100));
    d.tap(shopButton.x, shopButton.y);
    expect(d.frame()).toContain('120 · 还差 20');
    const b = buyButton(0);
    d.tap(b.x, b.y);
    expect(state.home.furnitureOwned).toEqual([]);
    expect(state.coins).toBe(100);
  });

  it('点零食喂小橘：食物用掉，饱腹增加', async () => {
    const { state, d } = await home((s) => {
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
      s.home.food = ['food_4'];
      s.cats.xiaoju.satiety = 30;
    });
    const slot = traySlot(1); // 第 0 格是玩具，第 1 格是零食
    d.tap(slot.x, slot.y);
    expect(state.home.food).toEqual([]);
    expect(state.cats.xiaoju.satiety).toBe(80);
  });

  it('玩具和零食栏：滚到最右时最后一格完整露出，滚到最左时第一格贴住左边', () => {
    for (const w of [320, 390]) {
      const tray = { x: 74, y: 0, w: w - 148, h: 68 };
      const inner = trayInner(tray);
      for (let n = 1; n <= 12; n++) {
        const max = trayMaxScroll(inner, n);
        const last = traySlotAt(inner, n - 1, max);
        expect(last.x + last.w).toBeLessThanOrEqual(inner.x + inner.w + 1e-9);
        if (max > 0) expect(last.x + last.w).toBeCloseTo(inner.x + inner.w);
        expect(traySlotAt(inner, 0, 0).x).toBe(inner.x);
      }
    }
  });

  it('卧室开放后才出现「客厅 / 卧室」切换', async () => {
    const locked = await home(() => {});
    expect(locked.d.frame()).not.toContain('卧室');
    const open = await home((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]!; // 3 级：卧室开放
      s.cats.xiaoju.level = 3;
    });
    expect(open.d.frame()).toContain('卧室');
    open.d.tapLabel('客厅');
    expect(open.audio.sounds).toEqual([]);
    open.d.tapLabel('卧室');
    open.d.tapLabel('卧室');
    expect(open.audio.sounds).toEqual(['tap']);
  });

  /** 画面上出现的、来自某个气泡池的文字 */
  const bubbleIn = (frame: string[], pool: readonly string[]) => frame.filter((t) => pool.includes(t));
  const CAT_TAP = { x: W / 2, y: H * 0.64 };

  it('第一次摸小橘照常加心情和亲密度、播放抚摸，不冒冷却气泡', async () => {
    const { state, d } = await home(() => {});
    const { mood, xp } = state.cats.xiaoju;
    d.tap(CAT_TAP.x, CAT_TAP.y);
    const f = d.frame();
    expect(d.drawnImages()).toContain('images/cat_pet.png');
    expect(state.cats.xiaoju.mood).toBeGreaterThan(mood);
    expect(state.cats.xiaoju.xp).toBeGreaterThan(xp);
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    expect(bubbleIn(f, [...CAT_BUBBLES_NORMAL, ...CAT_BUBBLES_SLEEP, ...CAT_BUBBLES_HUNGRY])).toEqual([]);
  });

  it('冷却中连点小橘 10 次：不弹提示，头顶气泡即时换一句、不排队、相邻不重复，停手 2.3 秒后消失', async () => {
    const lastPetAt = T0 - 60_000;
    const { state, d, audio } = await home((s) => (s.cats.xiaoju.lastPetAt = lastPetAt));
    const before = { ...state.cats.xiaoju };
    let last: string | null = null;
    for (let i = 0; i < 10; i++) {
      d.tap(CAT_TAP.x, CAT_TAP.y);
      const f = d.frame(100);
      expect(f.some((t) => t.startsWith('小橘刚被摸过'))).toBe(false);
      const shown = bubbleIn(f, CAT_BUBBLES_NORMAL);
      expect(shown).toHaveLength(1);
      expect(shown[0]).not.toBe(last);
      last = shown[0]!;
    }
    // 只是反应：心情、亲密度、冷却都不动
    expect(state.cats.xiaoju.mood).toBe(before.mood);
    expect(state.cats.xiaoju.xp).toBe(before.xp);
    expect(state.cats.xiaoju.lastPetAt).toBe(lastPetAt);
    expect(audio.sounds).toEqual(Array(10).fill('tap'));
    expect(d.drawnImages()).not.toContain('images/cat_pet.png');
    // 最后一次点完 2.2 秒内还在，过了就没了
    expect(bubbleIn(d.frame(2000), CAT_BUBBLES_NORMAL)).toEqual([last]);
    expect(bubbleIn(d.frame(200), CAT_BUBBLES_NORMAL)).toEqual([]);
  });

  it('刚摸完、抚摸动画还没播完时连点：每 100 毫秒一次，10 次都冒气泡，不重新抚摸', async () => {
    const { state, d, audio } = await home(() => {});
    d.tap(CAT_TAP.x, CAT_TAP.y);
    d.frame();
    expect(d.drawnImages()).toContain('images/cat_pet.png');
    const { mood, xp } = state.cats.xiaoju;
    let last: string | null = null;
    for (let i = 0; i < 10; i++) {
      d.tap(CAT_TAP.x, CAT_TAP.y);
      const f = d.frame(100);
      const shown = bubbleIn(f, CAT_BUBBLES_NORMAL);
      expect(shown, `第 ${i + 1} 次`).toHaveLength(1);
      expect(shown[0]).not.toBe(last);
      last = shown[0]!;
    }
    // 前几次点击时抚摸动画还在播，爱心和气泡同时在
    expect(state.cats.xiaoju.mood).toBe(mood);
    expect(state.cats.xiaoju.xp).toBe(xp);
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    expect(audio.sounds.filter((s) => s === 'tap')).toHaveLength(10);
  });

  it('逗玩动画中点小橘：冷却已过就不打断逗玩、不抚摸', async () => {
    const { state, d } = await home((s) => s.home.toys.push({ item: 'cloth_3', usesLeft: 3 }));
    const toy = traySlot(0);
    d.tap(toy.x, toy.y);
    d.frame();
    expect(d.drawnImages()).toContain('images/cat_play.png');
    d.tap(CAT_TAP.x, CAT_TAP.y);
    const f = d.frame(100);
    expect(state.cats.xiaoju.lastPetAt).toBeNull();
    expect(d.drawnImages()).toContain('images/cat_play.png');
    expect(bubbleIn(f, CAT_BUBBLES_NORMAL)).toEqual([]);
  });

  it('夜里小橘睡着时点它：用睡觉的气泡，不吵醒', async () => {
    const night = new Date(2026, 10, 16, 23, 0, 0).getTime();
    const { state, d } = await home((s) => {
      s.home.lastVisitAt = night;
      // 一直在家：没饿着，也就不是饥饿气泡
      s.cats.xiaoju.updatedAt = night;
      s.cats.xiaoju.lastPetAt = night - 60_000;
    }, W, () => night);
    d.tap(CAT_TAP.x, CAT_TAP.y);
    const f = d.frame();
    expect(bubbleIn(f, CAT_BUBBLES_SLEEP)).toHaveLength(1);
    expect(bubbleIn(f, CAT_BUBBLES_NORMAL)).toEqual([]);
    expect(d.drawnImages().some((p) => p.endsWith('cat_sleep.png'))).toBe(true);
    expect(state.cats.xiaoju.lastPetAt).toBe(night - 60_000);
  });

  it('饿了时点它：临时换成撒娇的话，2.3 秒后恢复「肚子饿了……」', async () => {
    const { d } = await home((s) => {
      s.cats.xiaoju.lastPetAt = T0 - 60_000;
      s.cats.xiaoju.satiety = 1;
      s.diary.photos.push('photo_food_06'); // 「空碗守候」早就拍过，不弹照片卡挡住点击
    });
    expect(d.frame()).toContain('肚子饿了……');
    d.tap(CAT_TAP.x, CAT_TAP.y);
    const f = d.frame();
    expect(bubbleIn(f, CAT_BUBBLES_HUNGRY)).toHaveLength(1);
    expect(f).not.toContain('肚子饿了……');
    d.frame(2300);
    const after = d.frame();
    expect(after).toContain('肚子饿了……');
    expect(bubbleIn(after, CAT_BUBBLES_HUNGRY)).toEqual([]);
  });

  it('新手教程里摸小橘不冒随机气泡', async () => {
    const { d } = await home((s) => (s.tutorialActive = true));
    d.tap(CAT_TAP.x, CAT_TAP.y);
    const f = d.frame();
    expect(bubbleIn(f, [...CAT_BUBBLES_NORMAL, ...CAT_BUBBLES_SLEEP, ...CAT_BUBBLES_HUNGRY])).toEqual([]);
  });

  it('气泡抽签：从对应的池子里抽，池子不止一句时不和上一句重复', () => {
    expect(CAT_BUBBLES_NORMAL.length).toBeGreaterThanOrEqual(10);
    expect(CAT_BUBBLES_SLEEP).toHaveLength(4);
    expect(CAT_BUBBLES_HUNGRY).toHaveLength(3);
    for (const r of [0, 0.5, 0.999999]) {
      expect(CAT_BUBBLES_SLEEP).toContain(pickCatBubble('sleep', null, () => r));
      expect(pickCatBubble('hungry', '咕噜……饿了', () => r)).not.toBe('咕噜……饿了');
      expect(pickCatBubble('normal', '喵？', () => r)).not.toBe('喵？');
    }
  });

  it('抚摸冷却提示显示还要等几分钟：向上取整，不足 1 分钟按 1 分钟', () => {
    expect(petCooldownText(5 * 60_000)).toBe('小橘刚被摸过，5 分钟后再来');
    expect(petCooldownText(2 * 60_000 + 1)).toBe('小橘刚被摸过，3 分钟后再来');
    expect(petCooldownText(3 * 60_000)).toBe('小橘刚被摸过，3 分钟后再来');
    expect(petCooldownText(10_000)).toBe('小橘刚被摸过，1 分钟后再来');
    expect(petCooldownText(0)).toBe('小橘刚被摸过，1 分钟后再来');
  });

  it('不同的提示仍按顺序逐条显示', async () => {
    const { app, d } = await setup();
    app.toast('第一条');
    app.toast('第二条');
    app.toast('第一条'); // 和正在排队的重复，不再排一遍
    expect(d.frame()).toContain('第一条');
    for (let i = 0; i < 2; i++) {
      d.frame(1000);
      app.toast('第一条'); // 第二条已经在等，此时连点不能阻止它按时出现
    }
    d.frame(500);
    expect(d.frame()).toContain('第二条');
    d.frame(2500);
    expect(d.frame()).not.toContain('第一条');
  });
});

describe('提审要求', () => {
  it('启动封面显示健康游戏忠告（完整 4 句）和适龄提示，至少停留 minSplashMs', async () => {
    const d = fakeDisplay();
    const game = new Game(freshState(), { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const t0 = Date.now();
    const started = startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 200, coverTap: false });
    const loading = d.frame();
    expect(loading).toContain('健康游戏忠告');
    for (const line of HEALTH_ADVICE) expect(loading).toContain(line);
    expect(loading).toContain(`${AGE_RATING.age}+`);
    expect(loading).toContain('适龄提示');
    await started;
    expect(Date.now() - t0).toBeGreaterThanOrEqual(190);
  });
});

describe('启动封面（翻开日记）', () => {
  const saver = { saveFailed: false, save: () => true };
  const newGame = () => new Game(freshState(), { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
  /** 一帧一帧画，直到出现「翻开日记」按钮（加载好了） */
  async function untilReady(d: ReturnType<typeof fakeDisplay>, seen: string[] = []) {
    for (let i = 0; i < 400; i++) {
      const f = d.frame(16);
      const s = f.find((t) => t.startsWith('正在翻开日记'));
      if (s) seen.push(s);
      if (f.includes('翻开日记')) return f;
      await new Promise((r) => setTimeout(r, 4));
    }
    throw new Error('一直没出现「翻开日记」');
  }

  it('加载时按钮位置是「正在翻开日记… N%」，背景和标题图最先加载；加载好变成「翻开日记」，点了才进游戏', async () => {
    const d = fakeDisplay();
    const order: string[] = [];
    const load = d.display.loadImage;
    d.display.loadImage = async (p: string) => (order.push(p), load(p));
    let done = false;
    const started = startRender(newGame(), d.display, saver, { minSplashMs: 30 }).then((app) => ((done = true), app));
    const first = d.frame();
    expect(first.some((t) => /^正在翻开日记… \d+%$/.test(t))).toBe(true);
    expect(first).not.toContain('翻开日记');
    expect(first).toContain('隐私说明');
    // 标题图没到之前先写字
    expect(first).toContain('养猫日记本');
    expect(order.slice(0, 2).sort()).toEqual(['images/cover_bg.jpg', 'images/cover_title.png']);
    // 加载中点按钮的位置：不进游戏
    const L = loadingLayout(d.display);
    d.tap(L.button.x + L.button.w / 2, L.button.y + L.button.h / 2);
    const ready = await untilReady(d);
    expect(ready).not.toContain('养猫日记本'); // 换成了标题图
    expect(d.drawnImages()).toContain('images/cover_bg.jpg');
    expect(d.drawnImages()).toContain('images/cover_title.png');
    for (const line of HEALTH_ADVICE) expect(ready).toContain(line);
    // 停在封面上等玩家点
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5));
    expect(done).toBe(false);
    expect(d.frame()).toContain('翻开日记');
    d.tapLabel('翻开日记');
    await started;
    expect(done).toBe(true);
    expect(d.frame()).not.toContain('翻开日记');
  });

  it('按在按钮上、挪到按钮外面再松手：不进游戏；电脑上按回车也能翻开', async () => {
    const d = fakeDisplay();
    let done = false;
    const started = startRender(newGame(), d.display, saver, { minSplashMs: 30 }).then(() => (done = true));
    await untilReady(d);
    const L = loadingLayout(d.display);
    d.touch('start', L.button.x + 20, L.button.y + 20);
    d.touch('move', L.button.x + 20, L.button.y - 80);
    d.touch('end', L.button.x + 20, L.button.y - 80);
    await new Promise((r) => setTimeout(r, 10));
    expect(done).toBe(false);
    d.key('Enter');
    await started;
    expect(done).toBe(true);
  });

  it('「隐私说明」点开是说明卡（5 段都在），「知道了」或回车关上；卡开着时回车不会进游戏', async () => {
    const d = fakeDisplay();
    let done = false;
    const started = startRender(newGame(), d.display, saver, { minSplashMs: 30 }).then(() => (done = true));
    await untilReady(d);
    d.tapLabel('隐私说明');
    const card = d.frame().join('');
    for (const p of PRIVACY_LINES) expect(card).toContain(p);
    d.tapLabel('知道了');
    expect(d.frame().join('')).not.toContain(PRIVACY_LINES[0]!);
    d.tapLabel('隐私说明');
    expect(d.frame().join('')).toContain(PRIVACY_LINES[0]!);
    d.key('Enter');
    expect(d.frame().join('')).not.toContain(PRIVACY_LINES[0]!);
    await new Promise((r) => setTimeout(r, 10));
    expect(done).toBe(false);
    d.tapLabel('翻开日记');
    await started;
  });

  it.each([[320, 480], [320, 568], [375, 667], [390, 844], [768, 1024], [400, 240], [320, 300]])('%i × %i：按钮在屏幕里、在健康忠告上面；隐私说明在两者之间；标题在适龄提示下面；小橘的脸在屏幕里、按钮上面', (w, h) => {
    const d = fakeDisplay(w, h);
    const L = loadingLayout(d.display);
    expect(L.button.x).toBeGreaterThanOrEqual(16);
    expect(L.button.x + L.button.w).toBeLessThanOrEqual(w - 16);
    expect(L.button.y).toBeGreaterThanOrEqual(0);
    expect(L.button.h).toBeGreaterThanOrEqual(36);
    expect(L.button.y + L.button.h).toBeLessThanOrEqual(L.adviceTop - 10);
    if (L.privacy && !L.privacySide) {
      expect(L.privacy.y).toBeGreaterThanOrEqual(L.button.y + L.button.h);
      expect(L.privacy.y + L.privacy.h).toBeLessThanOrEqual(L.adviceTop - 10);
    }
    if (L.privacy && L.privacySide) {
      // 挪到左上角：在适龄提示下面，或在 8+ 标志右边同一行；都在按钮上面
      expect(L.privacy.y >= L.badge.y + L.badge.h + 14 || L.privacy.x >= L.badge.x + L.badge.w).toBe(true);
      expect(L.privacy.y + L.privacy.h).toBeLessThanOrEqual(L.button.y);
    }
    if (L.title) {
      expect(L.title.y).toBeGreaterThanOrEqual(L.badge.y + L.badge.h + 20);
      expect(L.title.y + L.title.h).toBeLessThanOrEqual(L.button.y - 120);
      expect(L.title.x).toBeGreaterThanOrEqual(16);
    }
    const bg = coverRect(d.display, { width: 1242, height: 2688 }, L.focus);
    // 小橘的脸（耳朵尖 37.5% 到下巴 53%）一定在屏幕里、在按钮上面，左右也在屏幕里
    // （按钮、忠告已经占满整个窗口、连 24 高都留不出的除外）
    if (L.focus.bottom - 6 - (L.focus.top - 10 - L.focus.tuck) >= 24) {
      expect(bg.y + bg.h * 0.375).toBeGreaterThanOrEqual(-0.01);
      expect(bg.y + bg.h * 0.53).toBeLessThanOrEqual(L.button.y + 0.01);
      expect(bg.x + bg.w * 0.36).toBeGreaterThanOrEqual(-0.01);
      expect(bg.x + bg.w * 0.64).toBeLessThanOrEqual(w + 0.01);
    }
    if (bg.w >= w - 0.01) {
      // 铺满时：上沿和左右不露空，下沿至少垫到按钮下面（再往下是奶油色底）
      expect(bg.x).toBeLessThanOrEqual(0.01);
      expect(bg.y).toBeLessThanOrEqual(0.01);
      expect(bg.y + bg.h).toBeGreaterThanOrEqual(L.button.y + L.button.h - 0.01);
    }
    // 健康游戏忠告每句都画了，最后一句在屏幕里
    d.frame();
    drawLoading(d.display.ctx, d.display, { progress: 0.5, ready: false, pressed: false, privacy: null, bg: undefined, title: undefined, now: 0 });
    for (const line of HEALTH_ADVICE) expect(d.labels.some((x) => x.text === line && x.y <= h)).toBe(true);
  });

  it.each([[375, 667, 20, 0], [390, 844, 47, 34], [414, 896, 47, 34], [360, 780, 30, 0], [768, 1024, 24, 20]])('%i × %i：整本日记本露在按钮上面，小橘的耳朵不被标题挡住', (w, h, top, bottom) => {
    const d = fakeDisplay(w, h);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top, bottom };
    const L = loadingLayout(d.display);
    const bg = coverRect(d.display, { width: 1242, height: 2688 }, L.focus);
    // 整本日记本（下沿约 72.5%）露在按钮上面；猫耳朵尖（约 37.5%）最多伸进标题下沿 24（标题图下半部透明）
    expect(bg.y + bg.h * 0.725).toBeLessThanOrEqual(L.focus.bottom - 5.99);
    expect(bg.y + bg.h * 0.375).toBeGreaterThanOrEqual(L.focus.top - 24);
  });

  it.each([[327, 327, 20, 0], [896, 414, 0, 21], [400, 240, 0, 0], [320, 320, 20, 0], [400, 240, 20, 0]])('PR #59 审查：%i × %i（安全区上 %i 下 %i）：方形外屏、横屏、矮窗口也看得到小橘的脸（耳朵、下巴都在按钮上面、屏幕里）', (w, h, top, bottom) => {
    const d = fakeDisplay(w, h);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top, bottom };
    const L = loadingLayout(d.display);
    const bg = coverRect(d.display, { width: 1242, height: 2688 }, L.focus);
    const ear = bg.y + bg.h * 0.375;
    const chin = bg.y + bg.h * 0.53;
    expect(ear).toBeGreaterThanOrEqual(-0.01);
    expect(chin).toBeLessThanOrEqual(L.button.y + 0.01);
    expect(chin - ear).toBeGreaterThanOrEqual(24);
    expect(bg.x + bg.w * 0.36).toBeGreaterThanOrEqual(-0.01);
    expect(bg.x + bg.w * 0.64).toBeLessThanOrEqual(w + 0.01);
  });

  it.each([[320, 320, 20, 0], [320, 300, 20, 0], [360, 360, 0, 0]])('PR #59 审查：%i × %i 的隐私说明卡：正文区在「知道了」上面；放不下时可以往下拖，拖到底最后一句完整露在正文区里', (w, h, top, bottom) => {
    const d = fakeDisplay(w, h);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top, bottom };
    const sized = { font: '', measureText(t: string) { return { width: [...t].length * Number(/(\d+)px/.exec(this.font)![1]) }; } };
    const P = privacyLayout(sized as unknown as CanvasRenderingContext2D, d.display);
    expect(P.text.y + P.text.h).toBeLessThanOrEqual(P.close.y);
    expect(P.box.y + P.box.h).toBeLessThanOrEqual(h + 0.01);
    expect(P.size).toBeGreaterThanOrEqual(11);
    // 每段都是用最终字号量的（不是上一轮的）
    for (const para of P.lines) for (const line of para) expect([...line].length * P.size).toBeLessThanOrEqual(P.text.w + P.size + 0.01);
    // 拖到底：最后一行的下沿在正文区里
    const lastBottom = P.text.y - P.maxScroll + P.contentH;
    expect(lastBottom).toBeLessThanOrEqual(P.text.y + P.text.h + 0.01);
    expect(P.maxScroll).toBe(Math.max(0, P.contentH - P.text.h));
  });

  it('PR #59 审查：放不下时在隐私说明正文上往上拖能看到最后一句，拖动松手不会关上卡片；「知道了」照常关上', async () => {
    // 网页版隐私说明比微信版短，320 × 400 已经放得下：用更矮的窗口制造「放不下」
    const d = fakeDisplay(320, 320);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
    void startRender(newGame(), d.display, saver, { minSplashMs: 30 });
    await untilReady(d);
    d.tapLabel('隐私说明');
    const last = PRIVACY_LINES[PRIVACY_LINES.length - 1]!;
    d.frame();
    const P = privacyLayout(d.display.ctx, d.display);
    expect(P.maxScroll).toBeGreaterThan(0);
    const half = (P.size + 6) / 2;
    // 打开时最后一句不在正文区里（没画，或者只露出被裁掉的一截）
    const before = d.labels.filter((l) => last.includes(l.text) && l.text.length > 1).pop();
    expect(!before || before.y + half > P.text.y + P.text.h).toBe(true);
    const x = P.text.x + P.text.w / 2;
    d.touch('start', x, P.text.y + P.text.h - 10);
    d.touch('move', x, P.text.y + P.text.h - 100);
    d.touch('move', x, P.text.y - 400);
    d.touch('end', x, P.text.y - 400);
    const scrolled = d.frame();
    expect(scrolled.join('')).toContain(last);
    // 拖到底：最后一行完整在正文区里，在「知道了」上面
    const lastLine = d.labels.filter((l) => last.includes(l.text) && l.text.length > 1).pop()!;
    expect(lastLine.y + half).toBeLessThanOrEqual(P.text.y + P.text.h + 0.01);
    expect(lastLine.y).toBeLessThan(P.close.y);
    expect(scrolled).toContain('知道了');
    d.tapLabel('知道了');
    expect(d.frame()).not.toContain('知道了');
  });

  it.each([[327, 327], [320, 320], [400, 240]])('PR #59 复审：%i × %i（顶部安全区 20）封面上一直能点开「隐私说明」（挪到左上角，不挡小橘的脸），拖到底读完最后一句', async (w, h) => {
    const d = fakeDisplay(w, h);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
    void startRender(newGame(), d.display, saver, { minSplashMs: 30 });
    await untilReady(d);
    const L = loadingLayout(d.display);
    expect(L.privacy).not.toBeNull();
    // 入口在左上角那一列：不压小橘的脸，也不压按钮和忠告
    const bg = coverRect(d.display, { width: 1242, height: 2688 }, L.focus);
    const face = { x: bg.x + bg.w * 0.36, y: bg.y + bg.h * 0.375, w: bg.w * 0.28, h: bg.h * 0.155 };
    const P0 = L.privacy!;
    expect(P0.x + P0.w <= face.x || P0.y >= face.y + face.h || P0.y + P0.h <= face.y).toBe(true);
    expect(P0.y + P0.h).toBeLessThanOrEqual(L.button.y);
    d.tapLabel('隐私说明');
    d.frame();
    const P = privacyLayout(d.display.ctx, d.display);
    const x = P.text.x + P.text.w / 2;
    d.touch('start', x, P.text.y + P.text.h - 4);
    d.touch('move', x, P.text.y + P.text.h - 60);
    d.touch('move', x, P.text.y - 600);
    d.touch('end', x, P.text.y - 600);
    d.frame();
    const last = PRIVACY_LINES[PRIVACY_LINES.length - 1]!;
    const lines = d.labels.filter((l) => last.includes(l.text) && l.text.length > 1);
    expect(lines.map((l) => l.text).join('')).toBe(last);
    for (const l of lines) {
      expect(l.y + (P.size + 6) / 2).toBeLessThanOrEqual(P.text.y + P.text.h + 0.01);
      expect(l.y + (P.size + 6) / 2).toBeLessThanOrEqual(h);
    }
    d.tapLabel('知道了');
    expect(d.frame()).toContain('翻开日记');
  });

  it('PR #59 复审：400 × 240（顶部安全区 20）用紧凑排版：4 句健康忠告都在屏幕里、在按钮下面，给小橘的脸留出地方', () => {
    const d = fakeDisplay(400, 240);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
    const L = loadingLayout(d.display);
    expect(L.compact).toBe(true);
    expect(L.button.y + L.button.h).toBeLessThanOrEqual(L.adviceTop - 10);
    expect(L.adviceTop + 4 * L.lineH).toBeLessThanOrEqual(240 - 6);
    d.frame();
    drawLoading(d.display.ctx, d.display, { progress: 1, ready: true, pressed: false, privacy: null, bg: undefined, title: undefined, now: 0 });
    for (const line of HEALTH_ADVICE) expect(d.labels.some((x) => x.text === line && x.y <= 240 && x.y > L.button.y + L.button.h)).toBe(true);
    // 常规屏幕不用紧凑排版
    expect(loadingLayout(fakeDisplay(375, 667).display).compact).toBe(false);
  });

  it('PR #59 复审：360 × 240（顶部安全区 20）封面上有「隐私说明」（8+ 右边，按小橘的脸实际位置避开），点得开；340～420 宽都有', async () => {
    for (let w = 340; w <= 420; w += 4) {
      const d = fakeDisplay(w, 240);
      (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
      const L = loadingLayout(d.display);
      expect(L.privacy, `${w}`).not.toBeNull();
      const bg = coverRect(d.display, COVER_SIZE, L.focus);
      const face = { x: bg.x + bg.w * 0.36, y: bg.y + bg.h * 0.375, w: bg.w * 0.28, h: bg.h * 0.155 };
      const r = L.privacy!;
      expect(r.x + r.w <= face.x || r.x >= face.x + face.w || r.y + r.h <= face.y || r.y >= face.y + face.h, `${w}`).toBe(true);
      expect(r.y + r.h).toBeLessThanOrEqual(L.button.y);
      expect(r.x + r.w).toBeLessThanOrEqual(w);
    }
    const d = fakeDisplay(360, 240);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
    void startRender(newGame(), d.display, saver, { minSplashMs: 30 });
    await untilReady(d);
    d.tapLabel('隐私说明');
    expect(d.frame()).toContain('知道了');
  });

  it('PR #59 复审：320 × 304（顶部安全区 20）加载好后点隐私入口的下沿：打开说明，不会被「翻开日记」的外围热区抢走', async () => {
    const d = fakeDisplay(320, 304);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
    let done = false;
    void startRender(newGame(), d.display, saver, { minSplashMs: 30 }).then(() => (done = true));
    await untilReady(d);
    const L = loadingLayout(d.display);
    const r = L.privacy!;
    // 入口下沿离按钮不到 6 像素（按钮热区往上放大了 6）
    expect(L.button.y - (r.y + r.h)).toBeLessThan(6);
    d.tap(r.x + r.w / 2, r.y + r.h - 1);
    expect(d.frame()).toContain('知道了');
    await new Promise((res) => setTimeout(res, 10));
    expect(done).toBe(false);
    // 点按钮里面照常进游戏
    d.tapLabel('知道了');
    d.tap(L.button.x + L.button.w / 2, L.button.y + L.button.h / 2);
    await new Promise((res) => setTimeout(res, 10));
    expect(done).toBe(true);
  });

  it('PR #59 审查：隐私说明卡开着时，不再每帧重新量 5 段文字（打开时算一次）', async () => {
    const d = fakeDisplay(375, 667);
    // 在画布外面包一层，数 measureText 调了几次
    let measures = 0;
    const base = d.display.ctx as unknown as Record<string | symbol, unknown>;
    (d.display as { ctx: CanvasRenderingContext2D }).ctx = new Proxy(base, {
      get: (_t, k) => (k === 'measureText' ? (t: string) => ((measures++), (base.measureText as (t: string) => unknown)(t)) : base[k]),
      set: (_t, k, v) => ((base[k] = v), true),
    }) as unknown as CanvasRenderingContext2D;
    void startRender(newGame(), d.display, saver, { minSplashMs: 30 });
    await untilReady(d);
    d.tapLabel('隐私说明');
    expect(d.frame().join('')).toContain(PRIVACY_LINES[0]!);
    measures = 0;
    for (let i = 0; i < 5; i++) d.frame(16);
    // 每帧只剩按钮文字这类一两次
    expect(measures / 5).toBeLessThanOrEqual(3);
  });

  it('PR #59 审查：加载中按在进度条上、等出现「翻开日记」再松手：不进游戏；加载中照样能看隐私说明', async () => {
    const d = fakeDisplay();
    let done = false;
    const started = startRender(newGame(), d.display, saver, { minSplashMs: 30 }).then(() => (done = true));
    d.frame();
    const L = loadingLayout(d.display);
    d.touch('start', L.button.x + L.button.w / 2, L.button.y + L.button.h / 2);
    await untilReady(d);
    d.touch('end', L.button.x + L.button.w / 2, L.button.y + L.button.h / 2);
    await new Promise((r) => setTimeout(r, 10));
    expect(done).toBe(false);
    // 再按一次才进
    d.tapLabel('翻开日记');
    await started;
    expect(done).toBe(true);

    const e = fakeDisplay();
    void startRender(newGame(), e.display, saver, { minSplashMs: 300 });
    e.frame();
    e.tapLabel('隐私说明');
    expect(e.frame().join('')).toContain(PRIVACY_LINES[0]!);
  });

  it('PR #59 审查：按住「翻开日记」切到后台再回来：按钮不再画成按下的样子，迟到的松手也不进游戏', async () => {
    const d = fakeDisplay();
    let done = false;
    const app = startRender(newGame(), d.display, saver, { minSplashMs: 30 }).then(() => (done = true));
    await untilReady(d);
    const L = loadingLayout(d.display);
    // 按下时按钮里的字往下沉 2：按着时在 +2，没按着时在正中
    const labelY = () => d.labels.find((l) => l.text === '翻开日记')!.y;
    const mid = L.button.y + L.button.h / 2;
    d.touch('start', L.button.x + 20, L.button.y + 20);
    d.frame();
    expect(labelY()).toBeCloseTo(mid + 2, 5);
    d.setVisible(false);
    d.setVisible(true);
    d.frame();
    expect(labelY()).toBeCloseTo(mid, 5);
    d.frame(2000);
    expect(labelY()).toBeCloseTo(mid, 5);
    d.touch('end', L.button.x + 20, L.button.y + 20);
    await new Promise((r) => setTimeout(r, 10));
    expect(done).toBe(false);
    void app;
  });

  it('PR #59 审查：电脑上直接按回车、空格进游戏：音频也解锁了（有确认音）', async () => {
    for (const key of ['Enter', ' ']) {
      const d = fakeDisplay();
      const audio = new MockAudio();
      const started = startRender(newGame(), d.display, saver, { minSplashMs: 30, audio });
      await untilReady(d);
      expect(audio.unlocked).toBe(false);
      d.key(key);
      await started;
      expect(audio.unlocked).toBe(true);
      expect(audio.sounds).toContain('tap');
    }
  });

  it('PR #59 审查：进了游戏就放掉两张封面图，来回切场景、回到前台重试也不再加载', async () => {
    const d = fakeDisplay();
    const loaded: string[] = [];
    const load = d.display.loadImage;
    d.display.loadImage = async (p: string) => (loaded.push(p), load(p));
    const started = startRender(newGame(), d.display, saver, { minSplashMs: 30 });
    await untilReady(d);
    d.tapLabel('翻开日记');
    const app = await started;
    expect(app.images.get('cover_bg')).toBeUndefined();
    expect(app.images.get('cover_title')).toBeUndefined();
    for (const scene of ['home', 'workshop', 'diary', 'home'] as const) {
      app.go(scene);
      d.frame(16);
    }
    d.setVisible(false);
    d.setVisible(true);
    await app.images.loadSubpackages(d.display);
    d.frame(16);
    expect(app.images.get('cover_bg')).toBeUndefined();
    expect(app.images.ensure(d.display, 'cover_bg')).toBeUndefined();
    await new Promise((r) => setTimeout(r, 5));
    expect(app.images.get('cover_bg')).toBeUndefined();
    expect(loaded.filter((p) => p.includes('cover_'))).toHaveLength(2);
  });

  it('隐私说明卡在 320 × 480 上整张放得下，每行都在卡片里', () => {
    const d = fakeDisplay(320, 480);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
    const sized = { font: '', measureText(t: string) { return { width: [...t].length * Number(/(\d+)px/.exec(this.font)![1]) }; } };
    const P = privacyLayout(sized as unknown as CanvasRenderingContext2D, d.display);
    expect(P.box.y).toBeGreaterThanOrEqual(20);
    expect(P.box.y + P.box.h).toBeLessThanOrEqual(480);
    // 正文区在「知道了」上面，320 × 480 上不用拖就能读完
    expect(P.text.y + P.text.h).toBeLessThanOrEqual(P.close.y);
    expect(P.maxScroll).toBe(0);
    expect(P.contentH).toBeLessThanOrEqual(P.text.h);
    // 句号、逗号不放行首，一行最多多出一个字（两边各留 18，多出的这一个字仍在卡片里）
    for (const para of P.lines) for (const line of para) expect([...line].length * P.size).toBeLessThanOrEqual(P.box.w - 36 + P.size + 0.01);
    expect(P.size).toBeGreaterThanOrEqual(11);
  });

  it('进度向下取整：99.75% 显示 99%，走满才显示 100%', () => {
    const d = fakeDisplay();
    const pct = (progress: number) => {
      d.frame();
      drawLoading(d.display.ctx, d.display, { progress, ready: false, pressed: false, privacy: null, bg: undefined, title: undefined, now: 0 });
      return d.labels.find((x) => x.text.startsWith('正在翻开日记'))!.text;
    };
    expect(pct(0.9975)).toBe('正在翻开日记… 99%');
    expect(pct(1)).toBe('正在翻开日记… 100%');
  });

  it('加载完成后前台卡了一下（0.8 秒）：恢复画帧后照样走到 100%，再出现「翻开日记」', async () => {
    const d = fakeDisplay();
    const load = d.display.loadImage;
    d.display.loadImage = async (p: string) => {
      if (p.endsWith('cover_bg.jpg')) await new Promise((r) => setTimeout(r, 120));
      return load(p);
    };
    void startRender(newGame(), d.display, saver, { minSplashMs: 30 });
    const seen: string[] = [];
    let stalled = false;
    for (let i = 0; i < 400; i++) {
      const f = d.frame(16);
      if (f.includes('翻开日记')) break;
      const s = f.find((t) => t.startsWith('正在翻开日记'));
      if (s) seen.push(s);
      if (!stalled && s && /(\d+)%/.exec(s)![1] !== '0') {
        stalled = true;
        await new Promise((r) => setTimeout(r, 800));
      }
      await new Promise((r) => setTimeout(r, 4));
    }
    expect(stalled).toBe(true);
    expect(d.frame()).toContain('翻开日记');
    expect(seen[seen.length - 1]).toBe('正在翻开日记… 100%');
    const nums = seen.map((t) => Number(/(\d+)%/.exec(t)![1]));
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
  });

  it('400 × 240 的矮窗口：不卡在封面，按钮照常出现，点了能进游戏', async () => {
    const d = fakeDisplay(400, 240);
    let done = false;
    const started = startRender(newGame(), d.display, saver, { minSplashMs: 30 }).then(() => (done = true));
    for (let i = 0; i < 200 && !d.frame(16).includes('翻开日记'); i++) await new Promise((r) => setTimeout(r, 5));
    d.tapLabel('翻开日记');
    await started;
    expect(done).toBe(true);
  });
});

describe('设置', () => {
  it.each([1, 2, 2.625, 3])('居中的纸面在 %s 倍屏上沿整像素拼接', (pixelRatio) => {
    const drawImage = vi.fn<CanvasRenderingContext2D['drawImage']>();
    const ctx: CanvasRenderingContext2D = Object.create(fakeDisplay().display.ctx, { drawImage: { value: drawImage } });
    const paper = { width: 480, height: 480 } as ImageLike;
    paperPanel(ctx, paper, { x: 16.5, y: 156.5, w: 360, h: 540 }, pixelRatio);
    expect(drawImage).toHaveBeenCalledTimes(9);
    for (const [, , , , , x, y, w, h] of drawImage.mock.calls) {
      for (const edge of [x, y, x + w, y + h]) {
        expect(edge * pixelRatio).toBeCloseTo(Math.round(edge * pixelRatio), 8);
      }
    }
  });

  const w = Math.min(W - 32, 360);
  const box = { x: (W - w) / 2, y: (H - 400) / 2 };
  const row = (i: number) => ({ x: W / 2, y: box.y + 60 + i * 56 + 24 });
  const confirm = { x: box.x + 28 + (w - 44) / 2 + (w - 44) / 4, y: box.y + 400 - 62 + 23 };

  async function openSettings(width = W, height = H) {
    const state = freshState();
    state.home.lastVisitAt = T0;
    state.coins = 500;
    state.diary.photos.push('photo_toy_01');
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(width, height);
    const audio = new MockAudio();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio });
    app.go('home');
    d.frame();
    d.tapLabel('⚙');
    return { state, d, audio, app };
  }

  it('设置一级页面按「声音 / 关于 / 存档」分组，每行点进二级页面，「‹ 返回」回到一级', async () => {
    const { d } = await openSettings();
    const menu = d.frame();
    expect(menu).toContain('设置');
    for (const t of ['声音', '关于', '存档', '音乐与音效', '版本说明', '适龄提示', `${AGE_RATING.age}+`, '隐私说明', '健康游戏忠告', '重新开始']) expect(menu).toContain(t);
    expect(menu).toContain('音乐开 · 音效开');
    expect(menu.some((t) => t.startsWith('养猫日记本 · 版本'))).toBe(true);
    // 分组标题在它那组的行上面
    const y = (t: string) => d.labels.find((l) => l.text === t)!.y;
    expect(y('声音')).toBeLessThan(y('音乐与音效'));
    expect(y('音乐与音效')).toBeLessThan(y('关于'));
    expect(y('关于')).toBeLessThan(y('版本说明'));
    expect(y('健康游戏忠告')).toBeLessThan(y('存档'));
    expect(y('存档')).toBeLessThan(y('重新开始'));
    d.tapLabel('适龄提示');
    const age = d.frame();
    expect(age.join('')).toContain('适用于年满');
    expect(age).toContain('‹ 返回');
    d.tapLabel('‹ 返回');
    expect(d.frame()).toContain('版本说明');
  });

  it('版本说明：显示最近 2 次更新，日期和每条内容都完整', async () => {
    const { d } = await openSettings();
    d.frame();
    d.tapLabel('版本说明');
    const page = d.frame();
    const all = page.join('');
    expect(RELEASE_NOTES.length).toBeLessThanOrEqual(2);
    for (const note of RELEASE_NOTES) {
      expect(page.some((t) => t.startsWith(`${note.date} 更新`))).toBe(true);
      for (const item of note.items) expect(all).toContain(item);
    }
  });

  it('320 × 480 矮屏：一级列表放不下时上下拖动，最后的「重新开始」也能点进去；返回后列表停在原来的位置', async () => {
    const { d } = await openSettings(320, 480);
    d.frame();
    const lastBefore = d.labels.find((l) => l.text === '重新开始');
    for (let i = 0; i < 3; i++) d.swipe({ x: 160, y: 330 }, { x: 160, y: 300 }, { x: 160, y: 200 });
    d.frame();
    const last = d.labels.find((l) => l.text === '重新开始')!;
    expect(last.y).toBeLessThan(480 - 60);
    if (lastBefore) expect(last.y).toBeLessThan(lastBefore.y);
    d.tapLabel('重新开始');
    expect(d.frame()).toContain('确认重新开始');
    d.tapLabel('‹ 返回');
    d.frame();
    expect(d.labels.find((l) => l.text === '重新开始')!.y).toBeCloseTo(last.y, 5);
  });

  // 500、520：PR #52 复审时面板正好 380 高，没收紧行距，最后一句广告说明出了面板
  it.each([460, 480, 500, 520, 568, 640, 844])('320 × %i 窄屏完整显示隐私说明，每行都在面板内', async (height) => {
    const width = 320;
    const { d } = await openSettings(width, height);
    d.frame();
    d.tapLabel('隐私说明');
    const page = d.frame();
    const body = d.labels.slice(page.indexOf('‹ 返回') + 1);
    expect(body.map((line) => line.text).join('')).toBe(PRIVACY_LINES.join(''));
    const bottom = (height + Math.min(400, height - 120)) / 2;
    for (const line of body) {
      expect(line.x).toBeGreaterThan(16);
      expect(line.x + d.display.ctx.measureText(line.text).width).toBeLessThan(width - 16);
      expect(line.y + 7).toBeLessThan(bottom);
    }
  });

  it('「重新开始」要在确认页再点一次：清空进度，回到家里从见小橘开始新手教程', async () => {
    const { state, d } = await openSettings();
    d.frame();
    d.tapLabel('重新开始');
    expect(d.frame()).toContain('确认重新开始');
    expect(state.coins).toBe(500);
    d.tap(confirm.x, confirm.y);
    const after = d.frame();
    expect(state.coins).toBe(0);
    expect(state.tutorialActive).toBe(true);
    expect(state.diary.photos).toEqual([]);
    expect(after).toContain('这是小橘，摸摸它吧');
    expect(after).toContain('已经重新开始，先和小橘打个招呼吧');
  });

  it('快速划过「确认重新开始」不清空存档：最后一次移动只报了 3 像素、抬手时已划出 32 像素也不算点', async () => {
    const { state, d } = await openSettings();
    d.frame();
    d.tapLabel('重新开始');
    expect(d.frame()).toContain('确认重新开始');
    d.touch('start', confirm.x, confirm.y);
    d.touch('move', confirm.x + 3, confirm.y);
    d.touch('end', confirm.x + 32, confirm.y);
    d.frame();
    expect(state.coins).toBe(500);
    expect(state.tutorialActive).toBe(false);
    // 竖着划也一样
    d.touch('start', confirm.x, confirm.y);
    d.touch('end', confirm.x, confirm.y + 20);
    expect(state.coins).toBe(500);
    // 正常点照样能重新开始
    d.tap(confirm.x, confirm.y);
    expect(state.coins).toBe(0);
  });

  it('声音页分别开关音乐和音效，切场景和重置进度不会重新打开声音', async () => {
    const { d, audio, app } = await openSettings();
    expect(d.frame()).toContain('音乐与音效');
    d.tapLabel('音乐与音效');
    expect(d.frame()).toContain('背景音乐');
    expect(d.frame()).toContain('游戏音效');
    d.tap(row(0).x, row(0).y);
    expect(audio.musicEnabled).toBe(false);
    expect(audio.soundEnabled).toBe(true);
    d.tap(row(1).x, row(1).y);
    expect(audio.soundEnabled).toBe(false);
    const count = audio.sounds.length;
    app.go('workshop');
    app.go('home');
    expect(audio.track).toBe('home');
    app.go('diary');
    expect(audio.track).toBe('home');
    app.resetGame();
    expect(audio.track).toBe('home'); // 新手教程从家里开始
    expect(audio.musicEnabled).toBe(false);
    expect(audio.soundEnabled).toBe(false);
    expect(audio.sounds).toHaveLength(count);
  });

  it('声音页第三行是「震动」：默认开，点一下关掉；再点打开时轻震一下', async () => {
    const { d, audio } = await openSettings();
    d.frame();
    d.tapLabel('音乐与音效');
    expect(d.frame()).toContain('震动');
    d.tap(row(2).x, row(2).y);
    expect(audio.hapticsEnabled).toBe(false);
    expect(audio.vibrations).toBe(0);
    d.tap(row(2).x, row(2).y);
    expect(audio.hapticsEnabled).toBe(true);
    expect(audio.vibrations).toBe(1);
    expect(audio.musicEnabled).toBe(true);
    expect(audio.soundEnabled).toBe(true);
  });
});

it('生成、合成、卖出只在操作成功后响起，首次触摸解锁音频', async () => {
  const state = freshState();
  const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
  const audio = new MockAudio();
  const unlock = vi.spyOn(audio, 'unlock');
  const d = fakeDisplay();
  await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio });
  expect(audio.unlocked).toBe(false);
  d.tap(5, H / 2);
  expect(audio.unlocked).toBe(true);
  expect(unlock.mock.calls).toEqual([['start'], ['end']]);
  game.tapGenerator('cloth');
  game.tapGenerator('cloth');
  game.moveItem(0, 1);
  game.sellItem(1);
  expect(audio.sounds).toEqual(['place', 'place', 'merge', 'coins']);
  game.moveItem(0, 1);
  game.sellItem(1);
  state.energy.current = 0;
  game.tapGenerator('cloth');
  expect(audio.sounds).toHaveLength(4);
});

describe('分享照片', () => {
  async function diaryWith(share?: MockShare) {
    const state = freshState();
    state.diary.photos.push('photo_toy_01');
    const game = new Game(state, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share });
    app.go('diary');
    d.frame();
    const slot = firstDiarySlot();
    d.tap(slot.x, slot.y);
    return { d, game };
  }

  it('照片卡片上点「发给好友」：5:4 拍立得卡片，标题是「留白日记｜照片名」', async () => {
    const share = new MockShare();
    const { d, game } = await diaryWith(share);
    expect(d.frame()).toContain('发给好友');
    const before = JSON.stringify(game.state);
    d.tapLabel('发给好友');
    expect(share.shared).toEqual([{ title: '抱得太紧了，两只后脚还在空气里蹬｜抱住小布球', imageUrl: `mock://card/${share.renderCalls}` }]);
    expect(JSON.stringify(game.state)).toBe(before);
  });

  it('不能分享的环境不显示「分享」', async () => {
    const { d } = await diaryWith(new MockShare(false));
    const texts = d.frame();
    expect(texts).toContain('关闭');
    expect(texts).not.toContain('分享');
  });

  it('新拍到的稀有照片在窄屏显示标签，能分享也能直接收进日记', async () => {
    const morning = new Date(2026, 10, 16, 7).getTime();
    const game = new Game(freshState(morning), { now: () => morning, rng: sequenceRng([0]), adConfig: () => DEFAULT_AD_CONFIG });
    const share = new MockShare();
    const d = fakeDisplay(320, 360);
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame();
    const labels = d.frame(700);
    expect(labels).toContain('✦ 稀有瞬间');
    expect(labels).toContain('清晨伸懒腰');
    expect(labels).toContain('很少有人拍到这一幕');
    expect(labels).not.toContain('新的一页日记');
    const labelY = (name: string) => d.labels.find((l) => l.text === name)!.y;
    expect(labelY('✦ 稀有瞬间')).toBeLessThan(labelY('清晨伸懒腰'));
    expect(labelY('很少有人拍到这一幕')).toBeLessThan(labelY('发给好友') - 22);
    expect(labelY('收进日记') + 22).toBeLessThanOrEqual(360 - d.display.safeArea.bottom);
    expect(share.shared).toHaveLength(0);
    const before = JSON.stringify(game.state);
    d.tapLabel('发给好友');
    expect(share.shared).toEqual([{ title: '我家小橘今天被我抓拍到了：清晨伸懒腰', imageUrl: `mock://card/${share.renderCalls}` }]);
    expect(JSON.stringify(game.state)).toBe(before);
    d.tapLabel('收进日记');
    expect(d.frame()).not.toContain('收进日记');
  });

  it('日记只标记已收集的稀有照片，重看和分享时仍用该照片', async () => {
    const state = freshState();
    state.diary.photos.push('photo_daily_03', 'photo_daily_04');
    const game = new Game(state, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const share = new MockShare();
    const d = fakeDisplay();
    d.holdSubpackages();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share });
    app.go('diary');
    d.swipe({ x: 100, y: 650 }, { x: 100, y: -900 });
    const grid = d.frame();
    expect(grid).toContain('还没拍到');
    expect(grid).toContain('拖鞋失踪案');
    expect(grid.filter((s) => s === '✦')).toHaveLength(1);
    d.tapLabel('深夜跑酷');
    const replay = d.frame(700);
    expect(replay).toContain('关闭');
    expect(replay).toContain('✦ 稀有瞬间');
    expect(replay).not.toContain('很少有人拍到这一幕');
    const before = JSON.stringify(game.state);
    // 照片分包还没下载：没法画拍立得，也没有原图，不带图（微信截当前画面）
    d.tapLabel('发给好友');
    const title = '我家小橘今天被我抓拍到了：深夜跑酷';
    expect(share.shared).toEqual([{ title, imageUrl: undefined }]);
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    d.frame();
    d.tapLabel('发给好友');
    expect(share.shared[1]).toEqual({ title, imageUrl: `mock://card/${share.renderCalls}` });
    expect(JSON.stringify(game.state)).toBe(before);
  });
});

it('菜单在加载时有默认卡片，记住本次最近的小纸条，读档或重新开始会清除', async () => {
  let now = T0;
  let roll = 0.51;
  const deps = { now: () => now, rng: { next: () => roll }, adConfig: () => DEFAULT_AD_CONFIG };
  const game = new Game(freshState(), deps);
  const share = new MockShare();
  const options = { minSplashMs: 0, share };
  share.failRender = true;
  const saver = { saveFailed: false, save: () => true };
  const opening = startRender(game, fakeDisplay().display, saver, options);
  const fallback = { title: '来看看我家小橘今天又做了什么', imageUrl: 'images/photo_toy_01.jpg' };
  expect(share.defaultCard).toEqual(fallback);
  const app = await opening;
  app.go('home');
  expect(share.defaultCard).toEqual(fallback);
  // 离开家（去工作台）够久再回来才有纸条：离开的时间从真正离开家时算
  app.go('workshop');
  now += balance().home.offlineNoteAfterMs;
  app.go('home');
  expect(share.defaultCard?.title).toBe('我家小橘今天追着墙上的一小块反光跑了两圈');
  app.go('workshop');
  app.go('home');
  expect(share.defaultCard?.title).toBe('我家小橘今天追着墙上的一小块反光跑了两圈');
  roll = 0.99;
  app.go('workshop');
  now += balance().home.offlineNoteAfterMs;
  app.go('home');
  const before = JSON.stringify(game.state);
  expect(share.defaultCard).toEqual({ ...fallback, title: '我家小橘今天慢悠悠理完了全身的毛，顺便掉了一小撮在沙发上' });
  expect(before).not.toContain('慢悠悠理完了全身的毛');
  expect(JSON.stringify(game.state)).toBe(before);
  expect(share.shared).toHaveLength(0);

  const reopened = new MockShare();
  reopened.failRender = true;
  await startRender(new Game(JSON.parse(before), deps), fakeDisplay().display, saver, { ...options, share: reopened });
  expect(reopened.defaultCard).toEqual(fallback);
  app.resetGame();
  expect(share.defaultCard).toEqual(fallback);
});

describe('猫房名片和里程碑', () => {
  const saver = { saveFailed: false, save: () => true };

  async function launch(state = freshState(), share = new MockShare(), now = T0) {
    const game = new Game(state, { now: () => now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(320, 568);
    const analytics = new MemoryAnalytics();
    const audio = new MockAudio();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, share, analytics, audio });
    await app.images.loadSubpackages(d.display);
    return { state, game, d, analytics, app, share, audio };
  }

  it('卧室有睡猫的夜里，客厅名片只画房间和家具，卧室名片画睡姿', async () => {
    const night = new Date(2026, 10, 16, 23).getTime();
    const state = freshState(night);
    addXp(state.cats.xiaoju, balance().cat.levelXp[2]!);
    state.home.furnitureOwned.push('plant');
    state.home.layout.push(defaultPlacement('plant'));
    const { app, share } = await launch(state, new MockShare(), night);
    const card = fakeDisplay(CARD_W, CARD_H);
    vi.spyOn(share, 'renderImage').mockImplementation((_w, _h, draw) => {
      card.frame();
      draw(card.display.ctx);
      return 'mock://room';
    });
    app.shareHome('livingroom');
    expect(card.drawnImages()).toContain('content/images/furn_plant.png');
    expect(card.drawnImages().filter((p) => p.includes('/cat_'))).toEqual([]);
    app.shareHome('bedroom');
    expect(card.drawnImages()).toContain('content/images/cat_sleep.png');
  });

  it('相机分享当前房间，家具照片分享家具所在房间；日记菜单默认客厅，图片导出失败仍可分享', async () => {
    const state = freshState();
    addXp(state.cats.xiaoju, 260);
    state.diary.photos.push('photo_furn_cat_bed', 'photo_toy_01');
    const { app, d, share, analytics } = await launch(state);
    const peek = vi.spyOn(app.images, 'peekBackground');
    app.go('home');
    d.frame();
    d.tapLabel('卧室');
    d.frame();
    const before = JSON.stringify(state);
    const camera = homeTop(d.display, true, false).share!;
    d.tap(camera.x + camera.w / 2, camera.y + camera.h / 2);
    expect(share.shared[0]).toEqual({ title: '来看看我家小橘的小窝', imageUrl: 'mock://card/1' });
    expect(peek.mock.lastCall?.[0]).toBe('bg_home_bedroom');
    expect(share.defaultCard?.imageUrl).toBe('mock://card/2');
    expect(peek.mock.lastCall?.[0]).toBe('bg_home_bedroom');
    app.go('diary');
    expect(share.defaultCard?.imageUrl).toBe('mock://card/3');
    expect(peek.mock.lastCall?.[0]).toBe('bg_home_livingroom');
    app.showPhoto('photo_furn_cat_bed');
    expect(d.frame(500)).toContain('晒晒我家');
    share.failRender = true;
    d.tapLabel('晒晒我家');
    expect(share.shared[1]).toEqual({ title: '来看看我家小橘的小窝', imageUrl: 'images/photo_toy_01.jpg' });
    expect(peek.mock.lastCall?.[0]).toBe('bg_home_bedroom');
    d.tapLabel('关闭');
    app.showPhoto('photo_toy_01');
    d.frame(500);
    d.tapLabel('发给好友');
    expect(analytics.events.map((e) => e.event)).toEqual(['share_room', 'share_room', 'share_room', 'share_room', 'share_photo']);
    expect(JSON.stringify(state)).toBe(before);
  });

  it.each([[true, true], [false, false]])('教程 %s、分享能力 %s 时隐藏相机且原位置不能分享', async (tutorial, available) => {
    const state = freshState();
    state.tutorialActive = tutorial;
    const { app, d, share } = await launch(state, new MockShare(available));
    app.go('home');
    d.frame();
    expect(d.drawnImages()).not.toContain('images/ui_camera.png');
    // 能分享时相机所在的位置
    const camera = homeTop(d.display, true, false).share!;
    d.tap(camera.x + camera.w / 2, camera.y + camera.h / 2);
    expect(share.shared).toHaveLength(0);
    expect(share.renderCalls).toBe(0);
  });

  it('名片共用房间家具排序，缺图只跳过，也不会加载或替换屏幕背景', async () => {
    const { app, d, state } = await launch();
    state.home.furnitureOwned = ['plant', 'cardboard_box', 'cat_bed'];
    state.home.layout = state.home.furnitureOwned.map(defaultPlacement);
    const images = app.images;
    const get = images.get.bind(images);
    vi.spyOn(images, 'get').mockImplementation((key) => key === 'furn_cardboard_box' ? undefined : get(key));
    const load = vi.spyOn(d.display, 'loadImage');
    const background = get('bg_home_livingroom')!;
    const cat = get('cat_idle')!;
    drawHomeCard(d.display.ctx, images, state, 'livingroom', background, cat, 'day');
    expect(d.drawnImages()).toEqual(['images/bg_home_livingroom.jpg', 'content/images/furn_plant.png', 'images/cat_idle.png']);
    expect(d.labels.some((l) => l.text.includes('加载'))).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it.each(['wall_shelf', 'hammock'] as const)('从 %s 照片晒家时，家具与小橘都完整落在名片图内', async (id) => {
    const state = freshState();
    state.home.furnitureOwned.push(id);
    state.home.layout.push(defaultPlacement(id));
    state.diary.photos.push(`photo_furn_${id}`);
    const { app, d, share, analytics } = await launch(state);
    const background = { width: 750, height: 1625 } as ImageLike;
    vi.spyOn(app.images, 'peekBackground').mockReturnValue(background);
    const drawImage = vi.fn<(image: ImageLike, x: number, y: number, w: number, h: number) => void>();
    const ctx = { drawImage, fillRect: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D;
    vi.spyOn(share, 'renderImage').mockImplementation((_w, _h, draw) => { draw(ctx); return 'mock://room'; });
    app.showPhoto(`photo_furn_${id}`);
    d.frame(500);
    d.tapLabel('晒晒我家');
    for (const key of [`furn_${id}`, 'cat_idle']) {
      const call = drawImage.mock.calls.find(([img]) => img === app.images.get(key));
      expect(call).toBeDefined();
      const [, x, y, w, h] = call!;
      expect(w).toBeGreaterThan(60);
      expect(h).toBeGreaterThan(60);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(CARD_W);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y + h).toBeLessThanOrEqual(CARD_H - 64);
    }
    expect(share.shared[0]?.imageUrl).toBe('mock://room');
    expect(analytics.events.map((event) => event.event)).toEqual(['share_room']);
    const get = app.images.get.bind(app.images);
    vi.spyOn(app.images, 'get').mockImplementation((key) => key === `furn_${id}` ? undefined : get(key));
    d.tapLabel('晒晒我家');
    expect(share.shared[1]?.imageUrl).toBe(`photos/images/photo_furn_${id}.jpg`);
    expect(analytics.events.map((event) => event.event)).toEqual(['share_room', 'share_room']);
  });

  it('纪念卡使用最近四张已加载的不同照片，弱网仍可画出主包照片', async () => {
    const d = fakeDisplay();
    const images = new Images();
    await images.loadMain(d.display, () => {});
    const state = freshState();
    const ids = PHOTOS.slice(0, 6).map((p) => p.id);
    state.diary.photos = [...ids, ids[1]!];
    const draw = () => {
      d.frame();
      drawMilestoneCard(d.display.ctx, images, state, 'diaryHalf', new Date(T0), { x: 0, y: 0, w: CARD_W, h: CARD_H });
      return d.drawnImages();
    };
    expect(draw()).toEqual(['images/photo_toy_01.jpg']);
    await images.loadSubpackages(d.display);
    expect(draw()).toEqual(ids.slice(-4).map((key) => `photos/images/${key}.jpg`));
    state.diary.photos = [];
    expect(draw()).toEqual(['images/cat_idle.png']);
  });

  it('同一动作拍第 18 张并升到满级，先收照片和看升级提示，再逐张收纪念卡；日记徽章可重开', async () => {
    const state = freshState();
    state.diary.photos = PHOTOS.filter((p) => p.id !== 'photo_toy_01').slice(0, 17).map((p) => p.id);
    state.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    addXp(state.cats.xiaoju, balance().cat.levelXp[balance().cat.maxLevel - 1]! - 1);
    const { app, d, game, share, analytics, audio } = await launch(state);
    audio.unlock();
    // 9 级的老档：少年猫、大橘的成长卡算已经有了（徽章可看），不会弹
    expect(app.milestones).toEqual(['growJunior', 'growAdult']);
    game.playWithToy(0);
    d.frame();
    const first = d.frame(700);
    expect(first).toContain('收进日记');
    expect(first).not.toContain('收好');
    expect(first.join('')).toContain('升到 10 级'); // 窄屏上长提示会换成两行
    d.tapLabel('收进日记');
    expect(d.frame()).not.toContain('收好');
    d.frame(2600);
    expect(d.frame()).toContain('小橘的日记 · 上半本');
    expect(audio.sounds.filter((name) => name === 'photo')).toHaveLength(2);
    d.tap(2, 2);
    expect(d.frame()).toContain('收好');
    const before = JSON.stringify(state);
    d.tapLabel('分享');
    expect(share.shared).toEqual([{ title: '我和小橘的日记收集过半啦', imageUrl: 'mock://card/1' }]);
    d.tapLabel('收好');
    expect(d.frame()).toContain('和小橘最亲近的人');
    share.failRender = true;
    d.tapLabel('分享');
    expect(share.shared[1]).toEqual({ title: '我和小橘的亲密度满级啦', imageUrl: 'images/photo_toy_01.jpg' });
    d.tapLabel('收好');
    expect(d.frame()).not.toContain('收好');
    app.go('diary');
    const gallery = d.frame();
    expect(gallery).toContain('半册');
    expect(gallery).toContain('挚友');
    expect(gallery).not.toContain('全册');
    d.tapLabel('半册');
    expect(d.frame()).toContain('收好');
    d.tap(d.display.width / 2, d.display.height / 2);
    expect(d.frame()).toContain('收好');
    d.tap(2, 2);
    expect(d.frame()).not.toContain('收好');
    expect(audio.sounds.filter((name) => name === 'photo')).toHaveLength(3);
    expect(analytics.events.map((e) => e.event)).toEqual(['share_milestone', 'share_milestone']);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('读入全收集老档不自动弹窗；从全册徽章打开，在不能分享的环境只有「收好」', async () => {
    const state = freshState();
    state.diary.photos = PHOTOS.map((p) => p.id);
    const { app, d, share } = await launch(state, new MockShare(false));
    app.go('diary');
    expect(d.frame()).not.toContain('收好');
    d.tapLabel('全册');
    const view = d.frame();
    expect(view).toContain('小橘的日记 · 全部收齐');
    expect(view).toContain('收好');
    expect(view).not.toContain('分享');
    d.tapLabel('收好');
    expect(d.frame()).not.toContain('收好');
    app.resetGame();
    expect(app.milestones).toEqual([]);
    expect(share.renderCalls).toBe(0);
  });

  it.each([[16, undefined], [35, '小橘的日记 · 全部收齐']] as const)('已有 %i 张，只有跨过新门槛才出现对应纪念卡', async (count, title) => {
    const state = freshState();
    state.diary.photos = PHOTOS.filter((p) => p.id !== 'photo_toy_01').slice(0, count).map((p) => p.id);
    state.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    const { app, game, d, share } = await launch(state);
    game.playWithToy(0);
    d.frame();
    d.frame(700);
    d.tapLabel('收进日记');
    app.go('diary');
    // 手指按住「返回」期间可能刚好弹出全册纪念卡。
    if (title) d.touch('start', 160, 498);
    const after = d.frame(500);
    if (title) {
      expect(after).toContain(title);
      d.touch('end', 160, 498);
      d.tapLabel('分享');
      expect(share.shared[0]?.title).toBe('我把小橘的日记全部收齐了');
      d.tapLabel('收好');
      expect(d.frame()).toContain('小橘的日记');
      expect(app.milestones).toEqual(['diaryHalf', 'diaryFull']);
    } else expect(after).not.toContain('收好');
    expect(d.frame(500)).not.toContain('收好');
  });
});

describe('家具店的「当季」小标（主题家具整理）', () => {
  it('12 月暖冬页签旁边写「当季」，4 月是樱春，7 月不标；全年两页都能打开', async () => {
    const at = async (month: number) => {
      const now = new Date(2026, month - 1, 15, 12).getTime();
      const state = freshState(now);
      addXp(state.cats.xiaoju, balance().cat.levelXp[7]!);
      state.home.lastVisitAt = now;
      const game = new Game(state, { now: () => now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
      const d = fakeDisplay();
      const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio() });
      app.go('home');
      d.frame();
      d.frame(1600);
      d.tapLabel('家具店');
      const f = d.frame();
      const tag = d.labels.find((l) => l.text === '当季');
      const near = (name: string) => !!tag && Math.abs(tag.y - d.labels.find((l) => l.text === name)!.y) < 4
        && tag.x > d.labels.find((l) => l.text === name)!.x;
      return { f, tag, near };
    };
    const dec = await at(12);
    expect(dec.near('暖冬')).toBe(true);
    const apr = await at(4);
    expect(apr.near('樱春')).toBe(true);
    const jul = await at(7);
    expect(jul.tag).toBeUndefined();
    expect(jul.f).toContain('暖冬');
    expect(jul.f).toContain('樱春');
  });
});

describe('新手漏斗埋点', () => {
  const saver = { saveFailed: false, save: () => true };
  async function open(state: ReturnType<typeof createInitialState>, storage: MemoryStorage, newPlayer?: boolean, minSplashMs = 0) {
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const analytics = new MemoryAnalytics();
    const started = startRender(game, d.display, saver, { minSplashMs, audio: new MockAudio(), analytics, flags: storageFlags(storage), newPlayer });
    const app = minSplashMs ? null : await started;
    return { app, d, analytics, game, started };
  }
  const steps = (a: MemoryAnalytics) => a.events.filter((e) => e.event === 'tutorial').map((e) => e.props.step);

  it('新玩家：打开游戏、翻开日记，教程每走完一步报一次（见小橘、取料、合成、带回家、逗玩拍照、结束）', async () => {
    const state = createInitialState(T0);
    const { d, analytics } = await open(state, new MemoryStorage());
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter']);
    // 摸了小橘：见小橘这一步走完
    state.cats.xiaoju.lastPetAt = T0;
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter', 'meet']);
    // 取够布条：取料走完
    state.board.cells.fill(null);
    for (let i = 0; i < 4; i++) state.board.cells[i] = 'cloth_1';
    d.frame();
    // 合成出小布球：合成走完
    state.board.cells.fill(null);
    state.board.cells[0] = 'cloth_3';
    d.frame();
    // 带回家：带回家走完
    state.board.cells[0] = null;
    state.home.toys.push({ item: 'cloth_3', usesLeft: 3 } as never);
    d.frame();
    // 逗玩拍到「抱住小布球」：逗玩拍照走完；看完照片教程结束
    state.diary.photos.push('photo_toy_01');
    d.frame();
    state.tutorialActive = false;
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter', 'meet', 'gather', 'merge', 'bring_home', 'play', 'finish']);
    // 之后不再报
    d.frame(1000);
    expect(analytics.events.filter((e) => e.event === 'tutorial')).toHaveLength(8);
  });

  it('一下跨过几步（取料时直接拿到小布球）：中间的步骤也补上；往回退（合成过头）不报', async () => {
    const state = createInitialState(T0);
    const { d, analytics } = await open(state, new MemoryStorage(), true);
    state.cats.xiaoju.lastPetAt = T0;
    d.frame();
    state.board.cells[0] = 'cloth_3';
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter', 'meet', 'gather', 'merge']);
    // 合成过头做成了逗猫棒：回到取料，不报
    state.board.cells[0] = 'cloth_4';
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter', 'meet', 'gather', 'merge']);
  });

  it('PR #63 审查：只记走到过的最远一步——停在「带回家」进来，合成过头退回取料、再做出小布球，不补报之前就完成的取料和合成', async () => {
    const state = createInitialState(T0);
    state.cats.xiaoju.lastPetAt = T0;
    state.board.cells[0] = 'cloth_3';
    state.board.cells[1] = 'cloth_3';
    // 全新设备记过「打开」（漏斗里的设备），进来时教程已经在带回家
    const { d, analytics } = await open(state, new MemoryStorage(), true);
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter']);
    // 两颗小布球合成逗猫棒：教程退回取料
    state.board.cells[0] = 'cloth_4';
    state.board.cells[1] = null;
    d.frame();
    // 再取布条合成小布球：回到带回家，不报 gather、merge
    for (let i = 1; i < 5; i++) state.board.cells[i] = 'cloth_1';
    d.frame();
    state.board.cells[1] = 'cloth_3';
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter']);
    // 继续往前走（带回家）才报
    state.board.cells[1] = null;
    state.home.toys.push({ item: 'cloth_3', usesLeft: 3 } as never);
    d.frame();
    expect(steps(analytics)).toEqual(['launch', 'enter', 'bring_home']);
  });

  it('PR #63 审查：按读档结果认新玩家——已有存档（旧版打开过、没摸猫就退出）的不报打开和翻开，也不记教程步骤', async () => {
    const state = createInitialState(T0);
    const { d, analytics } = await open(state, new MemoryStorage(), false);
    d.frame();
    state.cats.xiaoju.lastPetAt = T0;
    d.frame();
    expect(steps(analytics)).toEqual([]);
  });

  it('PR #63 审查：全新玩家在封面就退出、下次再来（已有存档）点「翻开日记」：照样记到 enter 和之后的步骤', async () => {
    const storage = new MemoryStorage();
    const state = createInitialState(T0);
    const first = await open(state, storage, true, 30);
    first.d.frame();
    expect(steps(first.analytics)).toEqual(['launch']);
    // 没点「翻开日记」就退出；下次打开时已有存档
    const again = await open(state, storage, false);
    again.d.frame();
    expect(steps(again.analytics)).toEqual(['enter']);
    state.cats.xiaoju.lastPetAt = T0;
    again.d.frame();
    expect(steps(again.analytics)).toEqual(['enter', 'meet']);
  });

  it('PR #63 审查：摸完小橘、下一帧还没画就切后台退出：游戏状态一变就记到「见到小橘」，重开继续也不会跳过它', async () => {
    const storage = new MemoryStorage();
    const state = createInitialState(T0);
    const first = await open(state, storage, true);
    expect(steps(first.analytics)).toEqual(['launch', 'enter']);
    first.game.pet();
    // 没有再画一帧
    expect(steps(first.analytics)).toEqual(['launch', 'enter', 'meet']);
    const again = await open(state, storage, false);
    again.d.frame();
    for (let i = 0; i < 4; i++) state.board.cells[i] = 'cloth_1';
    again.d.frame();
    expect(steps(again.analytics)).toEqual(['gather']);
  });

  it('同一台设备上每步只报一次：教程中途退出再打开，报过的不重复；老玩家什么都不报', async () => {
    const storage = new MemoryStorage();
    const state = createInitialState(T0);
    const first = await open(state, storage);
    first.d.frame();
    state.cats.xiaoju.lastPetAt = T0;
    first.d.frame();
    expect(steps(first.analytics)).toEqual(['launch', 'enter', 'meet']);
    // 退出再打开同一份存档（还在取料）：不再报打开、翻开、见小橘
    const again = await open(state, storage);
    again.d.frame();
    expect(steps(again.analytics)).toEqual([]);
    for (let i = 0; i < 4; i++) state.board.cells[i] = 'cloth_1';
    again.d.frame();
    expect(steps(again.analytics)).toEqual(['gather']);

    const old = freshState();
    const veteran = await open(old as unknown as ReturnType<typeof createInitialState>, new MemoryStorage());
    veteran.d.frame(1000);
    expect(steps(veteran.analytics)).toEqual([]);
  });

});

describe('饿了的小橘不跟着换房间', () => {
  const saver = { saveFailed: false, save: () => true };
  /** 小橘（不算雪球）画在这一帧里了没有 */
  const xiaojuDrawn = (d: ReturnType<typeof fakeDisplay>) => d.drawnImages().some((p) => /cat_(?!xueqiu)/.test(p));
  async function launch(satiety: number, edit: (s: ReturnType<typeof freshState>) => void = () => {}) {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[4]!);
    state.cats.xiaoju.satiety = satiety;
    state.cats.xiaoju.updatedAt = T0;
    state.home.lastVisitAt = T0;
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame();
    d.frame(1600);
    // 饿着进家会拍到「空碗守候」：先收进日记，免得卡片挡住切房间
    for (let i = 0; i < 5 && d.frame(400).includes('收进日记'); i++) d.tapLabel('收进日记');
    d.frame(400);
    const home = (app as unknown as { scenes: { home: { catRoom: string | null; room: string } } }).scenes.home;
    return { app, d, state, home };
  }

  it('饿了在客厅：切到卧室它留在客厅（不瞬移到卧室），卧室写着它在哪；切回客厅还在原地', async () => {
    const { d, home } = await launch(5);
    expect(home.catRoom).toBe('livingroom');
    expect(xiaojuDrawn(d)).toBe(true);
    d.tapLabel('卧室');
    const bedroom = [...d.frame(), ...d.frame(400)];
    expect(home.catRoom).toBe('livingroom');
    expect(home.room).toBe('bedroom');
    expect(xiaojuDrawn(d)).toBe(false);
    expect(bedroom.join('')).toContain('小橘饿着肚子在客厅等你');
    d.tapLabel('客厅');
    d.frame();
    d.frame(400);
    expect(home.catRoom).toBe('livingroom');
    expect(xiaojuDrawn(d)).toBe(true);
  });

  type HomeX = { catRoom: string | null; room: string; closeShop(id: string | null): void; xueqiuRoom(): string | null };
  const homeOf = (app: unknown) => (app as { scenes: { home: HomeX } }).scenes.home;

  it('PR #65 审查：饿着守在客厅时买下卧室的猫窝：画面切到卧室，但小橘不在、不当场用（不拍照、不加亲密度）；喂饱后跟进卧室才用', async () => {
    const { app, d, state } = await launch(5, (s) => (s.coins = 1000));
    const home = homeOf(app);
    const game = (app as unknown as { game: Game }).game;
    const xp = state.cats.xiaoju.xp;
    expect(game.buyFurniture('cat_bed').ok).toBe(true);
    home.closeShop('cat_bed');
    d.frame();
    expect(home.room).toBe('bedroom');
    expect(home.catRoom).toBe('livingroom');
    expect(state.cats.xiaoju.furnitureUsed).not.toContain('cat_bed');
    expect(state.diary.photos).not.toContain('photo_furn_cat_bed');
    expect(state.cats.xiaoju.xp).toBe(xp);
    // 回客厅喂饱，再切到卧室：跟进来了，这时才用猫窝
    d.tapLabel('客厅');
    d.frame();
    state.cats.xiaoju.satiety = 90;
    d.frame();
    d.tapLabel('卧室');
    d.frame();
    expect(home.catRoom).toBe('bedroom');
    expect(state.cats.xiaoju.furnitureUsed).toContain('cat_bed');
  });

  it('PR #65 审查：雪球跟着小橘时，小橘饿着守在客厅、玩家去卧室：雪球也留在客厅，卧室里两只猫都没有', async () => {
    const { app, d } = await launch(5, (s) => {
      s.cats.xueqiu = { ...s.cats.xiaoju, id: 'xueqiu', level: 1, xp: 0, satiety: 80, feedCount: 0, playCount: 0, petCount: 0, itemsTried: [] };
    });
    const home = homeOf(app);
    (home as unknown as { xq: { hangout: string } }).xq.hangout = 'follow';
    // 两只猫都在：可能先拍到双猫照片，收进日记再切房间
    for (let i = 0; i < 8; i++) {
      const f = d.frame(400);
      if (f.includes('收进日记')) d.tapLabel('收进日记');
      else if (f.includes('收好')) d.tapLabel('收好');
    }
    expect(home.xueqiuRoom()).toBe('livingroom');
    d.tapLabel('卧室');
    d.frame(400);
    expect(home.room).toBe('bedroom');
    expect(home.catRoom).toBe('livingroom');
    expect(home.xueqiuRoom()).toBe('livingroom');
    expect(d.drawnImages().some((p) => p.includes('cat_'))).toBe(false);
  });

  it('PR #65 审查：托盘里带着猫饭去卧室找饿着的小橘：一进卧室就提示它在客厅（不用先点食物）', async () => {
    const { d } = await launch(5, (s) => s.home.food.push('food_3'));
    d.tapLabel('卧室');
    const seen = [...d.frame(), ...d.frame(300)].join('');
    expect(seen).toContain('小橘饿着肚子在客厅等你');
  });

  type HomeY = HomeX & { resume(now: number): void; xq: { hangout: string; walk: unknown; lastRoom: string } };
  const duo = (s: ReturnType<typeof freshState>) => {
    s.cats.xueqiu = { ...s.cats.xiaoju, id: 'xueqiu', level: 1, xp: 0, satiety: 80, feedCount: 0, playCount: 0, petCount: 0, itemsTried: [] };
  };
  const dismiss = (d: ReturnType<typeof fakeDisplay>) => {
    for (let i = 0; i < 8; i++) {
      const f = d.frame(400);
      if (f.includes('收进日记')) d.tapLabel('收进日记');
      else if (f.includes('收好')) d.tapLabel('收好');
    }
  };

  it('PR #65 复审：饿着守在客厅、隔房买了卧室猫窝后，去工作台再回家、切后台再回来：都不提前用掉猫窝', async () => {
    const { app, d, state } = await launch(5, (s) => (s.coins = 1000));
    const home = homeOf(app) as HomeY;
    const game = (app as unknown as { game: Game }).game;
    expect(game.buyFurniture('cat_bed').ok).toBe(true);
    home.closeShop('cat_bed');
    d.frame();
    const xp = state.cats.xiaoju.xp;
    app.go('workshop');
    d.frame();
    app.go('home');
    d.frame(400);
    expect(home.catRoom).toBe('livingroom');
    home.resume(d.frame.length);
    d.frame(400);
    expect(state.cats.xiaoju.furnitureUsed).not.toContain('cat_bed');
    expect(state.diary.photos).not.toContain('photo_furn_cat_bed');
    expect(state.cats.xiaoju.xp).toBe(xp);
  });

  it('PR #65 复审：通过「布置 → 卧室 → 完成」带吃饱的小橘到新猫窝：退出布置时当场用掉、拍到照片', async () => {
    const { app, d, state } = await launch(5, (s) => (s.coins = 1000));
    const home = homeOf(app) as HomeY;
    const game = (app as unknown as { game: Game }).game;
    expect(game.buyFurniture('cat_bed').ok).toBe(true);
    home.closeShop('cat_bed');
    d.frame();
    d.tapLabel('客厅');
    d.frame();
    state.cats.xiaoju.satiety = 90;
    d.frame(400);
    dismiss(d);
    d.tapLabel('布置');
    d.frame();
    d.tapLabel('卧室');
    d.frame();
    expect(state.cats.xiaoju.furnitureUsed).not.toContain('cat_bed');
    d.tapLabel('完成');
    d.frame();
    expect(state.cats.xiaoju.furnitureUsed).toContain('cat_bed');
  });

  it('PR #65 复审：小橘在门口变饿、雪球留在卧室，玩家去客厅后切后台再回来：雪球还在卧室，不跑到客厅', async () => {
    // 回前台时重新抽雪球跟不跟：这里固定为跟随（和审查复现的一样，前后都是跟随）
    configureBalance({ adoption: { followChance: 1 } });
    onTestFinished(() => resetBalance());
    const { app, d, state } = await launch(90, (s) => {
      addXp(s.cats.xiaoju, balance().cat.levelXp[6]!);
      duo(s);
    });
    const home = homeOf(app) as HomeY;
    home.xq.hangout = 'follow';
    dismiss(d);
    d.tapLabel('卧室');
    d.frame(400);
    d.tapLabel('门口');
    d.frame(400);
    expect(home.xueqiuRoom()).toBe('bedroom');
    // 小橘在门口饿了
    state.cats.xiaoju.satiety = 5;
    d.frame(400);
    dismiss(d);
    expect(home.catRoom).toBe('entrance');
    d.tapLabel('客厅');
    d.frame(400);
    expect(home.xueqiuRoom()).toBe('bedroom');
    home.resume(0);
    d.frame(400);
    expect(home.xq.hangout).toBe('follow');
    expect(home.xueqiuRoom()).toBe('bedroom');
  });

  it('PR #65 复审：雪球跟着守在客厅的小橘，玩家去卧室再回客厅：本来就在客厅的雪球不重新走进来', async () => {
    const { app, d } = await launch(5, duo);
    const home = homeOf(app) as HomeY;
    home.xq.hangout = 'follow';
    dismiss(d);
    d.tapLabel('卧室');
    d.frame(400);
    d.tapLabel('客厅');
    expect(home.xq.walk).toBeNull();
  });

  it('PR #65 复审：位置提示还在排队时回客厅喂饱了小橘：轮到它时不再显示', async () => {
    const { app, d, state } = await launch(5, (s) => s.home.food.push('food_3'));
    // 前面先排着一条别的提示
    (app as unknown as { toast(m: string): void }).toast('先来一条别的提示');
    d.frame();
    d.tapLabel('卧室');
    d.frame();
    d.tapLabel('客厅');
    d.frame();
    state.cats.xiaoju.satiety = 90;
    const seen: string[] = [];
    for (let i = 0; i < 20; i++) seen.push(...d.frame(300));
    expect(seen.join('')).toContain('先来一条别的提示');
    expect(seen.join('')).not.toContain('小橘饿着肚子在客厅等你');
  });

  it('PR #65 第三轮：夜里买下客厅的纸箱后重开游戏，小橘睡在卧室：不提前用掉纸箱、不加亲密度', async () => {
    const night = new Date(2026, 10, 16, 22, 30).getTime();
    const state = freshState(night);
    addXp(state.cats.xiaoju, balance().cat.levelXp[4]!);
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = night;
    state.home.lastVisitAt = night - 60_000;
    state.home.furnitureOwned.push('cardboard_box');
    state.home.layout.push(defaultPlacement('cardboard_box'));
    const xp = state.cats.xiaoju.xp;
    const game = new Game(state, { now: () => night, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame(400);
    expect(homeOf(app).catRoom).toBe('bedroom');
    expect(state.cats.xiaoju.furnitureUsed).not.toContain('cardboard_box');
    expect(state.diary.photos).not.toContain('photo_furn_cardboard_box');
    expect(state.cats.xiaoju.xp).toBe(xp);
  });

  it('PR #65 第三轮：在空卧室点过猫饭（位置提示在排队），回客厅喂饱小橘：轮到它时不再显示', async () => {
    const { app, d, state } = await launch(5, (s) => s.home.food.push('food_3'));
    (app as unknown as { toast(m: string): void }).toast('先来一条别的提示');
    d.frame();
    d.tapLabel('卧室');
    d.frame();
    // 在空卧室点托盘里的猫饭：没有猫可喂，弹位置提示（饭保留）
    (homeOf(app) as unknown as { useTrayEntry(i: number, now: number): void }).useTrayEntry(0, 0);
    expect(state.home.food).toHaveLength(1);
    d.tapLabel('客厅');
    d.frame();
    state.cats.xiaoju.satiety = 90;
    const seen: string[] = [];
    for (let i = 0; i < 20; i++) seen.push(...d.frame(300));
    expect(seen.join('')).toContain('先来一条别的提示');
    expect(seen.join('')).not.toContain('小橘饿着肚子在客厅等你');
  });

  it('PR #65 第四轮：夜里小橘睡卧室、雪球独自睡客厅，卧室有新猫窝：重开游戏后雪球不会用掉猫窝（还在客厅睡）', async () => {
    const base = freshState();
    addXp(base.cats.xiaoju, balance().cat.levelXp[4]!);
    // 挑一个雪球这次回家「独自待在客厅」的时间（23 点里找）
    let night = 0;
    for (let m = 0; m < 60 && !night; m++) {
      const t = new Date(2026, 10, 16, 23, m).getTime();
      if (xueqiuHangout(base, t) === 'livingroom') night = t;
    }
    expect(night).toBeGreaterThan(0);
    const state = freshState(night);
    addXp(state.cats.xiaoju, balance().cat.levelXp[4]!);
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = night;
    state.cats.xueqiu = { ...state.cats.xiaoju, id: 'xueqiu', level: 1, xp: 0, satiety: 90, feedCount: 0, playCount: 0, petCount: 0, itemsTried: [], furnitureUsed: [] };
    state.home.lastVisitAt = night - 60_000;
    state.home.furnitureOwned.push('cat_bed');
    state.home.layout.push(defaultPlacement('cat_bed'));
    // 买的时候小橘在卧室，已经用过了；雪球入住那张照片早就拍过（不让它带来的亲密度混进来）
    state.cats.xiaoju.furnitureUsed.push('cat_bed');
    state.diary.photos.push('photo_furn_cat_bed', 'photo_xq_01');
    const game = new Game(state, { now: () => night, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame(400);
    const home = homeOf(app);
    expect(home.catRoom).toBe('bedroom');
    expect(home.xueqiuRoom()).toBe('livingroom');
    expect(state.cats.xueqiu!.furnitureUsed).not.toContain('cat_bed');
    expect(state.diary.photos).not.toContain('photo_xq_08');
    expect(state.cats.xueqiu!.xp).toBe(0);
  });

  it('不饿时照旧跟着进新房间（从左边走进来）', async () => {
    const { d, home } = await launch(90);
    d.tapLabel('卧室');
    d.frame();
    d.frame(400);
    expect(home.catRoom).toBe('bedroom');
    expect(xiaojuDrawn(d)).toBe(true);
  });
});

describe('「小橘自己溜回来了」卡片排版', () => {
  const saver = { saveFailed: false, save: () => true };
  const full = {
    returnedAt: T0, spot: 'petshop_window', packedItem: 'food_4', treasure: 'tr_bellribbon', isNewTreasure: true, count: 1,
    bonusCoins: 0, bonusMood: 0, bonusPhoto: null,
    neighborNote: { customer: 'petshop', text: '它把脑袋贴在玻璃上哈气，店里的猫全都围过来看它。——宠物店' },
  } as unknown as Parameters<typeof arrivalLayout>[2];

  it.each([[320, 480, 20, 0], [320, 568, 20, 0], [375, 667, 20, 0], [390, 844, 47, 34], [414, 896, 47, 34]])('%i × %i（安全区上 %i 下 %i）：从上到下每一块都不压下一块（去了哪儿那行不被藏品图和「新发现」盖住）', (w, h, top, bottom) => {
    const d = fakeDisplay(w, h);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top, bottom };
    const L = arrivalLayout(d.display.ctx, d.display, full);
    // 「今天去了…」（12 号字，中心在 sub）的下沿在角标（图上沿往上 12）和图底板（往上 6）上面
    expect(L.sub + 7).toBeLessThanOrEqual(L.art.y - 12);
    // 名字在图下面；描述在名字下面；「揣走了」在描述下面；口信在「揣走了」下面；按钮在口信下面
    expect(L.nameY - 9).toBeGreaterThanOrEqual(L.art.y + L.art.h + 6);
    const descTop = L.descY;
    expect(descTop).toBeGreaterThanOrEqual(L.nameY + 9);
    const descBottom = L.descY + 7 + (L.content.desc.length - 1) * 19 + 7;
    expect(L.extrasY! - 7).toBeGreaterThanOrEqual(descBottom);
    expect(L.note!.y).toBeGreaterThanOrEqual(L.extrasY! + 7);
    expect(L.keep.y).toBeGreaterThanOrEqual(L.note!.y + L.note!.h);
    expect(L.keep.y + L.keep.h).toBeLessThanOrEqual(Math.min(h, L.box.y + L.box.h));
    // 口信每行都在纸条里
    expect(L.content.note!.length * 17).toBeLessThanOrEqual(L.note!.h);
  });

  it('描述短的卡片更矮：不按 3 行预留，块与块之间的空隙一样', () => {
    const d = fakeDisplay(390, 844);
    const long = arrivalLayout(d.display.ctx, d.display, full);
    const short = arrivalLayout(d.display.ctx, d.display, { ...full, treasure: 'tr_coin', packedItem: null, neighborNote: null } as typeof full);
    expect(long.content.desc.length).toBeGreaterThan(short.content.desc.length);
    expect(short.box.h).toBeLessThan(long.box.h);
    // 没有「揣走了」和口信：描述下沿到按钮之间只隔一个间距（14 + 按钮上方 6）
    const descBottom = short.descY + 7 + (short.content.desc.length - 1) * 19 + 7;
    expect(short.keep.y - descBottom).toBeLessThanOrEqual(14 + 6 + 2);
    expect(short.maxScroll).toBe(0);
  });

  it.each([[320, 360, 47, 34], [320, 400, 47, 34], [320, 420, 47, 34]])('矮屏 %i × %i（安全区上 %i 下 %i）：底部按钮固定不压口信，滚到底能读完口信末句', (w, h, top, bottom) => {
    const d = fakeDisplay(w, h);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top, bottom };
    const L = arrivalLayout(d.display.ctx, d.display, full);
    expect(L.box.y).toBeGreaterThanOrEqual(top + 8);
    expect(L.box.y + L.box.h).toBeLessThanOrEqual(h - bottom - 8);
    // 滚动正文区在固定标题下、固定按钮上，不与「收进藏宝盒」重叠
    expect(L.view.y).toBeGreaterThan(L.sub + 5);
    expect(L.view.y + L.view.h).toBeLessThanOrEqual(L.keep.y);
    expect(L.keep.y + L.keep.h).toBeLessThanOrEqual(L.box.y + L.box.h);
    expect(L.maxScroll).toBeGreaterThan(0);
    // 滚到底后，口信纸条整块落在可视区内，且仍在按钮上方
    const noteTop = L.note!.y - L.maxScroll;
    const noteBottom = noteTop + L.note!.h;
    expect(noteTop).toBeGreaterThanOrEqual(L.view.y);
    expect(noteBottom).toBeLessThanOrEqual(L.view.y + L.view.h);
    expect(noteBottom).toBeLessThan(L.keep.y);
  });

  it('矮屏 320 × 400 交互：上滑正文能读到口信末句且不压按钮，滚轮也能滚，点「收进藏宝盒」正常收取', async () => {
    const state = freshState();
    state.home.pendingArrival = { ...full };
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(320, 400);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 47, bottom: 34 };
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    app.go('home');
    const L = arrivalLayout(d.display.ctx, d.display, full);

    // 首帧：按钮在固定底部，显示下滑提示，口信末句尚未进入可视区（不会压在按钮上）
    const noteLines = L.content.note!;
    const lastNoteText = noteLines[noteLines.length - 1]!;
    const first = d.frame(16);
    expect(first).toContain('收进藏宝盒');
    expect(first).toContain('︾ 往上拖看更多');
    expect(first).not.toContain(lastNoteText);

    // 在卡片内上滑到底：不误触收取，口信每一行（含末句）完整落在可视区内且在按钮上方
    const dragX = L.box.x + L.box.w / 2;
    const startY = L.view.y + L.view.h - 10;
    d.touch('start', dragX, startY);
    for (let i = 1; i <= 12; i++) d.touch('move', dragX, startY - i * 16);
    d.touch('end', dragX, startY - 192);
    expect(state.home.pendingArrival).not.toBeNull();

    const scrolled = d.frame(400);
    expect(scrolled.join('')).toContain('——宠物店');
    for (const lineText of noteLines) {
      const label = d.labels.find((l) => l.text === lineText);
      expect(label).toBeDefined();
      expect(label!.y - 6).toBeGreaterThanOrEqual(L.view.y);
      expect(label!.y + 6).toBeLessThanOrEqual(L.view.y + L.view.h);
      expect(label!.y + 6).toBeLessThan(L.keep.y);
    }
    expect(scrolled).not.toContain('︾ 往上拖看更多');

    // 电脑滚轮往回滚再滚下去也生效
    d.wheel(-L.maxScroll);
    expect(d.frame(16)).not.toContain(lastNoteText);
    d.wheel(L.maxScroll);
    expect(d.frame(16)).toContain(lastNoteText);

    // 点固定在底部的「收进藏宝盒」仍可正常收下
    d.tapLabel('收进藏宝盒');
    expect(state.home.pendingArrival).toBeNull();
    expect(d.frame(16)).not.toContain('小橘自己溜回来了');
  });

  it('同一张礼物卡重绘、连续滑动 12 次与 cancel 都不重复调用 measureText，且 cancel 清掉按下状态', async () => {
    const state = freshState();
    state.home.pendingArrival = { ...full };
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(414, 896);
    let measureCalls = 0;
    const origCtx = d.display.ctx;
    (d.display as { ctx: CanvasRenderingContext2D }).ctx = new Proxy(origCtx, {
      get: (target, key) => {
        if (key === 'measureText') {
          return (s: string) => {
            measureCalls++;
            return target.measureText(s);
          };
        }
        return Reflect.get(target, key);
      },
    });
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    app.go('home');

    // 首帧测量礼物卡文字并缓存；第二帧命中缓存，不再测量礼物卡
    d.frame(16);
    const firstFrameCalls = measureCalls;
    d.frame(400);
    const secondFrameCalls = measureCalls - firstFrameCalls;
    expect(firstFrameCalls - secondFrameCalls).toBeGreaterThan(30);

    // 按住「收进藏宝盒」连续滑动 12 次后被 cancel：整个触摸过程 0 次额外 measureText
    const L = arrivalLayout(origCtx, d.display, full);
    const beforeTouch = measureCalls;
    const kx = L.keep.x + L.keep.w / 2;
    const ky = L.keep.y + L.keep.h / 2;
    d.touch('start', kx, ky);
    for (let i = 1; i <= 12; i++) d.touch('move', kx + i, ky);
    d.touch('cancel', kx + 12, ky);
    // cancel 已清掉按下状态，后续直接抬手不会误收
    d.touch('end', kx, ky);
    expect(state.home.pendingArrival).not.toBeNull();
    expect(measureCalls - beforeTouch).toBe(0);

    // 矮屏拖动滚动 12 次同样零额外 measureText
    const shortState = freshState();
    shortState.home.pendingArrival = { ...full };
    const shortGame = new Game(shortState, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const sd = fakeDisplay(320, 400);
    (sd.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 47, bottom: 34 };
    let shortMeasureCalls = 0;
    const origShortCtx = sd.display.ctx;
    (sd.display as { ctx: CanvasRenderingContext2D }).ctx = new Proxy(origShortCtx, {
      get: (target, key) => {
        if (key === 'measureText') {
          return (s: string) => {
            shortMeasureCalls++;
            return target.measureText(s);
          };
        }
        return Reflect.get(target, key);
      },
    });
    const shortApp = await startRender(shortGame, sd.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    shortApp.go('home');
    sd.frame(16);
    const beforeShortDrag = shortMeasureCalls;
    sd.touch('start', 160, 260);
    for (let i = 1; i <= 12; i++) sd.touch('move', 160, 260 - i * 10);
    sd.touch('end', 160, 140);
    expect(shortMeasureCalls - beforeShortDrag).toBe(0);
  });
});

describe('喂食与逗玩演出', () => {
  const saver = { saveFailed: false, save: () => true };

  it('按玩具类型匹配五种逗玩风格，并按猫站位决定道具在左侧还是右侧', () => {
    expect(playStyleOf('cloth_3')).toBe('ball');
    expect(playStyleOf('wood_3')).toBe('ball');
    expect(playStyleOf('cloth_4')).toBe('teaser');
    expect(playStyleOf('cloth_5')).toBe('cuddle');
    expect(playStyleOf('wood_4')).toBe('scratch');
    expect(playStyleOf('wood_5')).toBe('scratch');
    expect(playStyleOf('garden_3')).toBe('garden');
    expect(playStyleOf('garden_5')).toBe('garden');
    expect(interactSide(140, 390)).toBe(1);
    expect(interactSide(290, 390)).toBe(-1);
  });

  it('吃东西时身体有明显前探、咀嚼压扁与吃完轻弹，玩不同玩具各有蓄力与扑跳动作', () => {
    const r = { x: 120, y: 400, w: 120, h: 120 };
    const eatData = { item: 'food_4' as const, from: { x: 200, y: 760 }, side: 1 as const };
    const bite = catInteractMotion('eat', 0.25, r, eatData);
    expect(bite.dy).toBeGreaterThan(0);
    expect(bite.scaleY).toBeLessThan(0.92);
    expect(bite.rot).toBeGreaterThan(0.25);
    const finish = catInteractMotion('eat', 0.91, r, eatData);
    expect(finish.dy).toBeLessThan(0);

    // 球类：先压低蓄力，再扑起
    const ballData = { item: 'cloth_3' as const, from: { x: 200, y: 760 }, side: 1 as const };
    const crouch = catInteractMotion('play', 0.12, r, ballData);
    expect(crouch.scaleY).toBeLessThan(0.95);
    expect(crouch.scaleX).toBeGreaterThan(1.04);
    const pounce = catInteractMotion('play', 0.36, r, ballData);
    expect(pounce.dy).toBeLessThan(-10);
    expect(pounce.dx).toBeGreaterThan(8);

    // 逗猫棒：两段都在同一侧由低到高跃起，第二扑高于第一扑
    const teaserJump1 = catInteractMotion('play', 0.36, r, { item: 'cloth_4', from: { x: 200, y: 760 }, side: 1 });
    const teaserJump2 = catInteractMotion('play', 0.72, r, { item: 'cloth_4', from: { x: 200, y: 760 }, side: 1 });
    expect(teaserJump2.dy).toBeLessThan(teaserJump1.dy);
    expect(teaserJump2.dy).toBeLessThan(pounce.dy);

    // 抱枕与猫薄荷：左右摇摆倾斜明显
    const cuddleRock = catInteractMotion('play', 0.23, r, { item: 'cloth_5', from: { x: 200, y: 760 }, side: 1 });
    expect(Math.abs(cuddleRock.rot)).toBeGreaterThan(0.05);
    const gardenSway = catInteractMotion('play', 0.505, r, { item: 'garden_3', from: { x: 200, y: 760 }, side: 1 });
    expect(Math.abs(gardenSway.rot)).toBeGreaterThan(0.1);
  });

  it('给小橘喂食：食物图标飞到猫身边分口吃完消失；玩不同玩具时道具图在画面中出现', async () => {
    const state = freshState();
    // 跳过首次喂食/玩具拍照弹窗，专注验证连续喂食与 5 种玩具的演出
    state.diary.photos = ['photo_food_02', 'photo_toy_01', 'photo_toy_02', 'photo_toy_03', 'photo_toy_05'];
    state.cats.xiaoju.satiety = 30;
    state.home.food = ['food_4'];
    state.home.toys = [];
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    app.images.enablePackage(d.display, 'themes');
    await app.images.loadSubpackages(d.display);
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);

    const slot0 = () => traySlotAt(trayInner(homeDock(d.display, false).tray), 0, 0);

    // 喂「热乎猫饭」：不用自带饭碗的 cat_eat（避免两个碗），吃的过程中画面里画出了食物图，吃完收尾阶段切 happy 且食物消失
    const f0 = slot0();
    d.tap(f0.x + f0.w / 2, f0.y + f0.h / 2);
    d.frame(400); // p = 0.25，正在咬第一口
    expect(d.drawnImages().some((p) => p.includes('item_food_4'))).toBe(true);
    expect(d.drawnImages().some((p) => p.includes('cat_walk'))).toBe(true);
    expect(d.drawnImages().some((p) => p.includes('cat_eat'))).toBe(false);
    d.frame(1000); // p = 0.875，三口吃完，切到开心立绘且只剩满足弹跳和爱心
    expect(d.drawnImages().some((p) => p.includes('item_food_4'))).toBe(false);
    expect(d.drawnImages().some((p) => p.includes('cat_happy'))).toBe(true);
    expect(d.drawnImages().some((p) => p.includes('cat_eat'))).toBe(false);
    d.frame(300); // 吃食动画结束

    // 依次测试 5 种玩具：都能画出对应道具图并在动画结束后清理干净
    for (const item of ['cloth_3', 'cloth_4', 'cloth_5', 'wood_4', 'garden_3'] as const) {
      state.cats.xiaoju.satiety = 90;
      state.home.toys = [{ item, usesLeft: 3 }];
      d.frame(16);
      const t0 = slot0();
      d.tap(t0.x + t0.w / 2, t0.y + t0.h / 2);
      d.frame(350);
      // 画面中同时画出玩具图与小橘玩耍图（托盘里也会画 1 次，所以至少出现 2 次）
      const itemCount = d.drawnImages().filter((p) => p.includes(`item_${item}`)).length;
      expect(itemCount, `${item} 应在猫身边再画一次`).toBeGreaterThanOrEqual(2);
      d.frame(1200); // 动画结束
    }
  });

  it('给客厅的雪球喂食和逗玩：立绘翻转朝向左方道具，喂食不出现两个碗', async () => {
    const state = freshState();
    state.diary.photos = ['photo_food_01', 'photo_toy_02', 'photo_xq_01', 'photo_xq_03', 'photo_xq_07'];
    state.cats.xueqiu = { ...state.cats.xiaoju, id: 'xueqiu', satiety: 30, xp: 0, level: 1, feedCount: 0, playCount: 0, petCount: 0, lastPetAt: T0 - 60_000, itemsTried: [], furnitureUsed: [] };
    state.home.food = ['food_3'];
    state.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    app.images.enablePackage(d.display, 'second_cat');
    await app.images.loadSubpackages(d.display);
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);

    // 点中雪球（抚摸冷却中，只切换照顾对象、不进入抚摸动画）
    const h = (app as unknown as { scenes: { home: { layout(): { xueqiu: Rect | null }; selected: string; xqDrawn: { flip: boolean } } } }).scenes.home;
    const xq = h.layout().xueqiu!;
    d.tap(xq.x + xq.w / 2, xq.y + xq.h * 0.6);
    expect(h.selected).toBe('xueqiu');
    d.frame(16);

    const inner = trayInner(homeDock(d.display, false).tray);
    // 喂鱼干拼盘：用不含饭碗的 cat_xueqiu_walk 朝左吃，吃完切 cat_xueqiu_happy
    const foodRect = traySlotAt(inner, 1, 0);
    d.tap(foodRect.x + foodRect.w / 2, foodRect.y + foodRect.h / 2);
    d.frame(350);
    expect(d.drawnImages().some((p) => p.includes('item_food_3'))).toBe(true);
    expect(d.drawnImages().some((p) => p.includes('cat_xueqiu_walk'))).toBe(true);
    expect(d.drawnImages().some((p) => p.includes('cat_xueqiu_eat'))).toBe(false);
    expect(h.xqDrawn.flip).toBe(true);
    d.frame(1050); // p = 0.875，食物已吃光，切开心立绘
    expect(d.drawnImages().some((p) => p.includes('item_food_3'))).toBe(false);
    expect(d.drawnImages().some((p) => p.includes('cat_xueqiu_happy'))).toBe(true);
    d.frame(300);

    // 小布球逗右侧的雪球：立绘水平翻转朝左扑向球，前爪也在雪球左侧
    const toyRect = traySlotAt(inner, 0, 0);
    d.tap(toyRect.x + toyRect.w / 2, toyRect.y + toyRect.h / 2);
    d.frame(450); // t ≈ 0.32 拍击瞬间
    expect(d.drawnImages().filter((p) => p.includes('item_cloth_3')).length).toBeGreaterThanOrEqual(2);
    expect(d.drawnImages().some((p) => p.includes('cat_xueqiu_play'))).toBe(true);
    expect(h.xqDrawn.flip).toBe(true);
    const paw = playPawPoint(0.32, xq, { item: 'cloth_3', from: { x: 150, y: 760 }, side: -1 });
    expect(paw.x).toBeLessThan(xq.x + xq.w / 2);
  });

  it('PR #68 回归：两只猫重叠时点扑球中的小橘前爪不会误选雪球，后续喂食仍喂给小橘', async () => {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[7]!); // 成年小橘
    state.diary.photos = ['photo_food_01', 'photo_toy_01', 'photo_xq_01', 'photo_xq_03'];
    state.cats.xiaoju.satiety = 60;
    state.cats.xiaoju.feedCount = 3;
    state.cats.xueqiu = { ...state.cats.xiaoju, id: 'xueqiu', level: 1, xp: 0, satiety: 60, feedCount: 1, playCount: 0, petCount: 0, lastPetAt: T0 - 60_000, itemsTried: [], furnitureUsed: [] };
    state.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    state.home.food = ['food_3'];
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(414, 896);
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    app.images.enablePackage(d.display, 'growth');
    app.images.enablePackage(d.display, 'second_cat');
    await app.images.loadSubpackages(d.display);
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);

    const h = (app as unknown as {
      scenes: {
        home: {
          layout(): { cat: Rect; xueqiu: Rect | null; tray: Rect };
          selected: string;
          spots: Record<string, { x: number; y: number }>;
          xq: { hangout: string; spot: { x: number; y: number } };
          catDrawn: { flip: boolean; motion: { dx: number; dy: number; scaleX: number; scaleY: number; rot: number } };
        };
      };
    }).scenes.home;
    // 确保雪球在客厅并排在成年小橘右后方，使扑球时伸出的前爪确实叠在雪球身上
    h.xq.hangout = 'follow';
    h.spots.livingroom = { x: 0.48, y: 0.74 };
    h.xq.spot = { x: 0.72, y: 0.7 };
    d.frame(16);
    expect(h.layout().xueqiu).not.toBeNull();

    const inner = trayInner(homeDock(d.display, false).tray);
    const toyRect = traySlotAt(inner, 0, 0);
    d.tap(toyRect.x + toyRect.w / 2, toyRect.y + toyRect.h / 2);
    // 扑球开始后约 476 ms，小橘向右平移并伸出前爪
    d.frame(476);
    const L = h.layout();
    const paw = mapCatPoint(0.28, -0.55, L.cat, h.catDrawn.motion, h.catDrawn.flip);
    // 验证逆变换还原到原立绘内
    const back = inverseCatPoint(paw, L.cat, h.catDrawn.motion);
    expect(back.x).toBeCloseTo(L.cat.x + L.cat.w / 2 + 0.28 * L.cat.w, 4);
    expect(back.y).toBeCloseTo(L.cat.y + L.cat.h - 0.55 * L.cat.h, 4);

    // 点中正在扑球的小橘前爪：选中对象仍为小橘，不会变成雪球
    d.tap(paw.x, paw.y);
    expect(h.selected).toBe('xiaoju');

    // 点中雪球未被扑球中的小橘挡住的露出部位：又能准确选中雪球
    const xq = L.xueqiu!;
    const exposedX = xq.x + xq.w * 0.72;
    const exposedY = xq.y + xq.h * 0.62;
    d.tap(exposedX, exposedY);
    expect(h.selected).toBe('xueqiu');

    // 再点回正在扑球的小橘前爪：切回小橘，扑球结束后喂鱼干加在小橘身上（3 → 4），雪球保持 1 次
    d.tap(paw.x, paw.y);
    expect(h.selected).toBe('xiaoju');
    d.frame(1200);
    const foodRect = traySlotAt(inner, 1, 0);
    d.tap(foodRect.x + foodRect.w / 2, foodRect.y + foodRect.h / 2);
    expect(state.cats.xiaoju.feedCount).toBe(4);
    expect(state.cats.xueqiu!.feedCount).toBe(1);
  });

  it('PR #68 回归：小橘在右侧互动时翻转朝左，且所有吃/玩动作曲线在全过程无跳位', () => {
    const r = { x: 100, y: 360, w: 200, h: 200 };
    expect(eatInteractPose(0.5, { item: 'food_4', from: { x: 200, y: 760 }, side: 1 })).toBe('walk');
    expect(eatInteractPose(0.85, { item: 'food_4', from: { x: 200, y: 760 }, side: 1 })).toBe('happy');
    expect(catInteractFlip('play', 0.3, { item: 'cloth_3', from: { x: 200, y: 760 }, side: -1 })).toBe(true);
    expect(catInteractFlip('eat', 0.5, { item: 'food_3', from: { x: 200, y: 760 }, side: -1 })).toBe(true);
    expect(catInteractFlip('play', 0.3, { item: 'cloth_4', from: { x: 200, y: 760 }, side: 1 })).toBe(false);
    expect(catInteractFlip('play', 0.7, { item: 'cloth_4', from: { x: 200, y: 760 }, side: 1 })).toBe(false);
    expect(catInteractFlip('play', 0.7, { item: 'cloth_4', from: { x: 200, y: 760 }, side: -1 })).toBe(true);

    // 对全部 6 条互动曲线（含薄荷小盆栽 garden_3 与小猫爬架 wood_5）以 1% 步长检查头部位置连续性，无相邻帧突变
    const cases: Array<['eat' | 'play', 'food_4' | 'cloth_3' | 'cloth_4' | 'cloth_5' | 'wood_4' | 'wood_5' | 'garden_3']> = [
      ['eat', 'food_4'],
      ['play', 'cloth_3'],
      ['play', 'cloth_5'],
      ['play', 'wood_4'],
      ['play', 'wood_5'],
      ['play', 'garden_3'],
    ];
    for (const [kind, item] of cases) {
      const data = { item, from: { x: 200, y: 760 }, side: 1 as const };
      let prev = mapCatPoint(0.15, -0.65, r, catInteractMotion(kind, 0, r, data), false);
      for (let i = 1; i <= 100; i++) {
        const t = i / 100;
        const cur = mapCatPoint(0.15, -0.65, r, catInteractMotion(kind, t, r, data), false);
        const step = Math.hypot(cur.x - prev.x, cur.y - prev.y);
        expect(step, `${kind}/${item} at t=${t.toFixed(2)} 不应跳位`).toBeLessThan(12);
        prev = cur;
      }
    }
  });

  it('PR #68 二审回归：吃饭时按住小橘 100 毫秒再松手，外层按压逆变换仍命中小橘，鱼干不误给雪球', async () => {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[7]!); // 成年小橘
    state.diary.photos = ['photo_food_01', 'photo_food_02', 'photo_xq_01', 'photo_xq_03'];
    state.cats.xiaoju.satiety = 30;
    state.cats.xiaoju.feedCount = 2;
    state.cats.xueqiu = { ...state.cats.xiaoju, id: 'xueqiu', level: 1, xp: 0, satiety: 30, feedCount: 0, playCount: 0, petCount: 0, lastPetAt: T0 - 60_000, itemsTried: [], furnitureUsed: [] };
    state.home.toys = [];
    state.home.food = ['food_4', 'food_3'];
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(414, 896);
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    app.images.enablePackage(d.display, 'growth');
    app.images.enablePackage(d.display, 'second_cat');
    await app.images.loadSubpackages(d.display);
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);

    const h = (app as unknown as {
      scenes: {
        home: {
          layout(): { cat: Rect; xueqiu: Rect | null; tray: Rect };
          selected: string;
          spots: Record<string, { x: number; y: number }>;
          xq: { hangout: string; spot: { x: number; y: number } };
          catDrawn: { key: string; flip: boolean; motion: { dx: number; dy: number; scaleX: number; scaleY: number; rot: number }; squish: number };
        };
      };
    }).scenes.home;
    h.xq.hangout = 'follow';
    // 复现审查里的常规站位：小橘 (.62, .71) 在雪球 (.79, .67) 前面
    h.spots.livingroom = { x: 0.62, y: 0.71 };
    h.xq.spot = { x: 0.79, y: 0.67 };
    d.frame(16);

    const inner = trayInner(homeDock(d.display, false).tray);
    const f0 = traySlotAt(inner, 0, 0);
    // 先喂小橘热乎猫饭（feedCount: 2 → 3），再点雪球把选中切到雪球
    d.tap(f0.x + f0.w / 2, f0.y + f0.h / 2);
    expect(state.cats.xiaoju.feedCount).toBe(3);
    d.frame(16);
    const xq = h.layout().xueqiu!;
    d.tap(xq.x + xq.w * 0.75, xq.y + xq.h * 0.55);
    expect(h.selected).toBe('xueqiu');

    // 推进到第 400 毫秒，在两只猫重叠的同一固定屏幕坐标 (316, 536) 按下 100ms 后原地松手
    d.frame(384);
    const L = h.layout();
    const samePt = { x: 316, y: 536 };
    d.touch('start', samePt.x, samePt.y);
    d.frame(100);
    expect(h.catDrawn.squish).toBeGreaterThan(0.04);
    // 数学验证：外层 squish + 内层 motion 的正逆映射严格互逆
    const shifted = mapCatPoint(0.24, -0.42, L.cat, h.catDrawn.motion, h.catDrawn.flip, h.catDrawn.squish);
    const unmapped = inverseCatPoint(shifted, L.cat, h.catDrawn.motion, h.catDrawn.squish);
    expect(unmapped.x).toBeCloseTo(L.cat.x + L.cat.w / 2 + (h.catDrawn.flip ? -0.24 : 0.24) * L.cat.w, 4);
    expect(unmapped.y).toBeCloseTo(L.cat.y + L.cat.h - 0.42 * L.cat.h, 4);
    // 验证该固定点在有 squish 逆变换时命中小橘，若漏掉 squish 则会脱靶（确保回归用例能抓到旧 bug）
    expect(maskHit(h.catDrawn.key, L.cat, inverseCatPoint(samePt, L.cat, h.catDrawn.motion, h.catDrawn.squish), h.catDrawn.flip)).toBe(true);
    expect(maskHit(h.catDrawn.key, L.cat, inverseCatPoint(samePt, L.cat, h.catDrawn.motion, 0), h.catDrawn.flip)).toBe(false);

    // 同一屏幕坐标原地松手：命中仍是小橘，选中切回小橘
    d.touch('end', samePt.x, samePt.y);
    expect(h.selected).toBe('xiaoju');

    // 吃完后继续点鱼干：喂给小橘（3 → 4），雪球保持 0 次
    d.frame(1300);
    const f1 = traySlotAt(inner, 0, 0);
    d.tap(f1.x + f1.w / 2, f1.y + f1.h / 2);
    expect(state.cats.xiaoju.feedCount).toBe(4);
    expect(state.cats.xueqiu!.feedCount).toBe(0);
  });

  it('PR #68 二审/三审回归：小橘与雪球（含分包加载中退回端坐）三口嘴部贴近食物，逗猫棒换边用正面姿势承接', async () => {
    const cases: Array<{ label: string; r: Rect; side: 1 | -1 }> = [
      { label: '成年小橘', r: { x: 100, y: 380, w: 200, h: 200 }, side: 1 },
      { label: '雪球', r: { x: 230, y: 400, w: 160, h: 160 }, side: -1 },
    ];
    for (const { label, r, side } of cases) {
      const data = { item: 'food_4' as const, from: { x: 200, y: 780 }, side };
      // 正常走路立绘 & 弱网分包未到退回端坐立绘，三口咬下最深帧嘴部都紧贴食物上缘
      for (const usingWalk of [true, false]) {
        const anchor = eatFoodAnchor(r, 414, data, usingWalk);
        const biteScales = [1, 0.74, 0.46] as const;
        for (let b = 0; b < 3; b++) {
          const peakT = 0.18 + ((b + 0.28) / 3) * 0.64;
          const mouth = eatMouthPoint(peakT, r, data, usingWalk);
          const drawnSize = anchor.size * biteScales[b]!;
          expect(Math.abs(mouth.x - anchor.x), `${label}(walk=${usingWalk}) 第 ${b + 1} 口水平应对准食物`).toBeLessThanOrEqual(drawnSize * 0.4 + 4);
          expect(Math.abs(mouth.y - anchor.y), `${label}(walk=${usingWalk}) 第 ${b + 1} 口纵向应触及食物`).toBeLessThanOrEqual(10);
        }
      }

      // 逗猫棒全程保持同一侧 play 立绘不换图也不翻面，鼻尖和前爪在任意相邻帧与阶段边界均平滑无闪跳
      const teaserData = { item: 'cloth_4' as const, from: { x: 200, y: 780 }, side };
      const stepDt = 16 / 1400;
      let prevNose = mapCatPoint(0.24, -0.6, r, catInteractMotion('play', 0, r, teaserData), catInteractFlip('play', 0, teaserData));
      let prevPaw = playPawPoint(0, r, teaserData);
      for (let t = stepDt; t <= 1; t += stepDt) {
        expect(playInteractPose(t, teaserData)).toBe('play');
        expect(catInteractFlip('play', t, teaserData)).toBe(side < 0);
        const m = catInteractMotion('play', t, r, teaserData);
        const curNose = mapCatPoint(0.24, -0.6, r, m, side < 0);
        const curPaw = playPawPoint(t, r, teaserData);
        expect(Math.hypot(curNose.x - prevNose.x, curNose.y - prevNose.y), `${label} 逗猫棒 t=${t.toFixed(3)} 鼻尖不应跳位`).toBeLessThan(16);
        expect(Math.hypot(curPaw.x - prevPaw.x, curPaw.y - prevPaw.y), `${label} 逗猫棒 t=${t.toFixed(3)} 前爪不应跳位`).toBeLessThan(18);
        prevNose = curNose;
        prevPaw = curPaw;
      }
      // 单独采样所有阶段边界前后 0.2ms（0.2 / 1400），验证零突变
      for (const boundary of [0.18, 0.54, 0.9]) {
        const dt = 0.2 / 1400;
        const n1 = mapCatPoint(0.24, -0.6, r, catInteractMotion('play', boundary - dt, r, teaserData), side < 0);
        const n2 = mapCatPoint(0.24, -0.6, r, catInteractMotion('play', boundary + dt, r, teaserData), side < 0);
        expect(Math.hypot(n2.x - n1.x, n2.y - n1.y), `${label} 逗猫棒边界 ${boundary} 不应突变`).toBeLessThan(1);
      }
    }

    // 端到端验证：分包加载中立即喂热乎猫饭，小橘退回 cat_idle 且碗摆在端坐嘴边；进食中途分包到达后，已落地的碗不挪位，下一顿才用 cat_walk
    const state = freshState();
    state.diary.photos = ['photo_food_02'];
    state.cats.xiaoju.satiety = 30;
    state.home.food = ['food_4', 'food_4'];
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(414, 896);
    d.holdSubpackages();
    const drawnFoodAt: Array<{ x: number; y: number }> = [];
    const origCtx = d.display.ctx;
    let curX = 0;
    let curY = 0;
    const stack: Array<[number, number]> = [];
    (d.display as { ctx: CanvasRenderingContext2D }).ctx = new Proxy(origCtx, {
      get: (target, key) => {
        if (key === 'save') return () => (stack.push([curX, curY]), target.save());
        if (key === 'restore') return () => { const p = stack.pop(); if (p) [curX, curY] = p; return target.restore(); };
        if (key === 'translate') return (x: number, y: number) => { curX += x; curY += y; return target.translate(x, y); };
        if (key === 'drawImage') return (img: { path?: string }, ...rest: unknown[]) => {
          if (img?.path?.includes('item_food_4') && (curX !== 0 || curY !== 0)) drawnFoodAt.push({ x: curX, y: curY });
          return (target.drawImage as (...a: unknown[]) => void)(img, ...rest);
        };
        return Reflect.get(target, key);
      },
    });
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    app.go('home');
    d.frame(16);
    const h = (app as unknown as { scenes: { home: { layout(): { cat: Rect } } } }).scenes.home;
    const catR = h.layout().cat;
    const f0 = traySlotAt(trayInner(homeDock(d.display, false).tray), 0, 0);
    d.tap(f0.x + f0.w / 2, f0.y + f0.h / 2);
    drawnFoodAt.length = 0;
    const peakMs = Math.round((0.18 + (0.28 / 3) * 0.64) * 1600);
    d.frame(peakMs);
    expect(d.drawnImages()).toContain('images/cat_idle.png');
    expect(drawnFoodAt.length).toBeGreaterThan(0);
    const foodPos = drawnFoodAt[drawnFoodAt.length - 1]!;
    const side = interactSide(catR.x + catR.w / 2, 414);
    const idleMouth = eatMouthPoint(peakMs / 1600, catR, { item: 'food_4', from: { x: 200, y: 780 }, side }, false);
    // 碗中心就在端坐猫低头时的嘴边（远小于此前偏离走路立绘时的 57~64 像素）
    expect(Math.hypot(foodPos.x - idleMouth.x, foodPos.y - idleMouth.y)).toBeLessThan(12);

    // 进食中途（约 600ms）放行分包下载：本餐沿用开始时的端坐姿势与摆碗锚点，碗坐标零跳位
    d.frame(600 - peakMs);
    drawnFoodAt.length = 0;
    d.frame(1);
    const beforePkg = drawnFoodAt[drawnFoodAt.length - 1]!;
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    drawnFoodAt.length = 0;
    d.frame(17);
    const afterPkg = drawnFoodAt[drawnFoodAt.length - 1]!;
    expect(d.drawnImages()).toContain('images/cat_idle.png');
    expect(d.drawnImages().some((p) => p.includes('cat_walk'))).toBe(false);
    expect(Math.hypot(afterPkg.x - beforePkg.x, afterPkg.y - beforePkg.y)).toBeLessThan(1);

    // 这餐吃完后再喂下一份：自动改用新到达的 cat_walk 姿势
    d.frame(1200);
    d.tap(f0.x + f0.w / 2, f0.y + f0.h / 2);
    d.frame(300);
    expect(d.drawnImages()).toContain('content/images/cat_walk.png');
  });

  it('8 级存档在饭碗落地后才载入 growth 成长分包：本餐沿用开饭时的立绘、尺寸和饭碗位置，吃完再切大橘', async () => {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[7]!);
    expect(state.cats.xiaoju.level).toBe(8);
    state.diary.photos = ['photo_food_02'];
    state.cats.xiaoju.satiety = 30;
    state.home.food = ['food_4', 'food_4'];
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(414, 896);
    let releaseGrowth!: () => void;
    const growthPending = new Promise<void>((r) => (releaseGrowth = r));
    d.display.loadSubpackage = (pkg) => (pkg === 'growth' ? growthPending : Promise.resolve());

    const drawnFoodAt: Array<{ x: number; y: number }> = [];
    const origCtx = d.display.ctx;
    let curX = 0;
    let curY = 0;
    const stack: Array<[number, number]> = [];
    (d.display as { ctx: CanvasRenderingContext2D }).ctx = new Proxy(origCtx, {
      get: (target, key) => {
        if (key === 'save') return () => (stack.push([curX, curY]), target.save());
        if (key === 'restore') return () => { const p = stack.pop(); if (p) [curX, curY] = p; return target.restore(); };
        if (key === 'translate') return (x: number, y: number) => { curX += x; curY += y; return target.translate(x, y); };
        if (key === 'drawImage') return (img: { path?: string }, ...rest: unknown[]) => {
          if (img?.path?.includes('item_food_4') && (curX !== 0 || curY !== 0)) drawnFoodAt.push({ x: curX, y: curY });
          return (target.drawImage as (...a: unknown[]) => void)(img, ...rest);
        };
        return Reflect.get(target, key);
      },
    });

    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    // 等基础 content 分包（含 cat_walk）就绪，此时 growth 分包仍在下载中
    for (let i = 0; i < 16 && app.images.packageStatus('content') !== 'ready'; i++) await Promise.resolve();
    expect(app.images.packageStatus('content')).toBe('ready');
    expect(app.images.packageStatus('growth')).not.toBe('ready');

    app.go('home');
    d.frame(16);
    const home = (app as unknown as { scenes: { home: { catBounds: Rect } } }).scenes.home;
    const f0 = traySlotAt(trayInner(homeDock(d.display, false).tray), 0, 0);
    d.tap(f0.x + f0.w / 2, f0.y + f0.h / 2);

    // 饭碗落地后（600ms）：使用小奶猫走路图与小奶猫尺寸
    d.frame(599);
    drawnFoodAt.length = 0;
    d.frame(1);
    const beforeCat = { ...home.catBounds };
    const beforeBowl = drawnFoodAt[drawnFoodAt.length - 1]!;
    expect(beforeBowl).toBeDefined();
    expect(d.drawnImages()).toContain('content/images/cat_walk.png');
    expect(d.drawnImages().some((p) => p.includes('cat_adult_'))).toBe(false);

    // 600ms 放行 growth 分包，到下一帧（617ms）大橘立绘已加载完毕，但本餐仍沿用开饭时的小奶猫立绘、尺寸和饭碗落点
    releaseGrowth();
    await app.images.loadSubpackages(d.display);
    expect(app.images.packageStatus('growth')).toBe('ready');
    drawnFoodAt.length = 0;
    d.frame(17);
    const afterCat = { ...home.catBounds };
    const afterBowl = drawnFoodAt[drawnFoodAt.length - 1]!;
    expect(afterCat.w).toBeCloseTo(beforeCat.w, 5);
    expect(afterCat.x + afterCat.w / 2).toBeCloseTo(beforeCat.x + beforeCat.w / 2, 5);
    expect(afterCat.y + afterCat.h).toBeCloseTo(beforeCat.y + beforeCat.h, 5);
    expect(d.drawnImages()).toContain('content/images/cat_walk.png');
    expect(d.drawnImages().some((p) => p.includes('cat_adult_'))).toBe(false);
    expect(Math.hypot(afterBowl.x - beforeBowl.x, afterBowl.y - beforeBowl.y)).toBeLessThan(1);

    // 进食动画收尾阶段（1350ms，切 happy）也保持小奶猫尺寸与立绘，不中途突然变大
    d.frame(733);
    expect(home.catBounds.w).toBeCloseTo(beforeCat.w, 5);
    expect(d.drawnImages()).toContain('images/cat_happy.png');
    expect(d.drawnImages().some((p) => p.includes('cat_adult_'))).toBe(false);

    // 整顿饭吃完（超过 1600ms）：自动切到大橘并按 1.15 倍放大，下一餐用大橘走路图吃饭
    d.frame(400);
    expect(d.drawnImages()).toContain('growth/images/cat_adult_idle.png');
    expect(home.catBounds.w / beforeCat.w).toBeCloseTo(1.15, 5);
    d.tap(f0.x + f0.w / 2, f0.y + f0.h / 2);
    d.frame(300);
    expect(d.drawnImages()).toContain('growth/images/cat_adult_walk.png');
  });
});

describe('文字换行', () => {
  it('句号、逗号不放在行首', () => {
    // 每个字 14 宽：第 6 个字放不下时换行，但句号跟在上一行末尾
    const ctx = { measureText: (s: string) => ({ width: [...s].length * 14 }), font: '' } as unknown as CanvasRenderingContext2D;
    expect(wrapText(ctx, '一二三四五。六七', 70)).toEqual(['一二三四五。', '六七']);
    expect(wrapText(ctx, '一二三四五六七', 70)).toEqual(['一二三四五', '六七']);
  });
});

describe('新手教程：先见小橘', () => {
  /** 家里工具栏右边「工作台」按钮的中心（与 render/scenes/home.ts 的 homeDock 一致） */
  function workshopButton(display: IDisplay) {
    const w = homeDock(display, true).workshop;
    return { x: w.x + w.w / 2, y: w.y + 24 };
  }

  async function newPlayer(setupState: (s: ReturnType<typeof createInitialState>) => void = () => {}) {
    const state = createInitialState(T0); // 全新存档：教程从头开始
    setupState(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    d.holdSubpackages(); // 刚进游戏，分包还在下载
    const audio = new MockAudio();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio });
    return { state, d, audio, app };
  }

  it('一进游戏就在家里见到小橘，摸一下之后才引导去工作台合成', async () => {
    const { state, d, audio } = await newPlayer();
    const first = d.frame();
    expect(first).toContain('这是小橘，摸摸它吧');
    expect(first).toContain('工作台'); // 在家里
    expect(d.drawnImages()).toContain('images/bg_home_livingroom.jpg');
    expect(audio.track).toBe('home');

    d.tap(W / 2, H * 0.64);
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    // 抚摸动画播放中不盖引导；抚摸立绘在主包，分包没下载完也能显示
    const petting = d.frame(100);
    expect(petting).not.toContain('这是小橘，摸摸它吧');
    expect(petting).not.toContain('去工作台，给小橘做个小布球吧');
    expect(d.drawnImages()).toContain('images/cat_pet.png');

    expect(d.frame(1500)).toContain('去工作台，给小橘做个小布球吧');
    const btn = workshopButton(d.display);
    d.tap(btn.x, btn.y);
    expect(d.frame().some((t) => t.startsWith('点玩具盒，取出布条'))).toBe(true);
    expect(audio.track).toBe('workshop');
  });

  it('点新手引导画出来的圆点也能摸到小橘并继续教程', async () => {
    const { state, d } = await newPlayer();
    const arcs = vi.fn<CanvasRenderingContext2D['arc']>();
    d.display.ctx.arc = arcs;
    expect(d.frame()).toContain('这是小橘，摸摸它吧');
    const marker = arcs.mock.calls.find(([, , radius]) => radius === 10);
    expect(marker).toBeDefined();
    d.tap(marker![0], marker![1]);
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    expect(d.frame(1500)).toContain('去工作台，给小橘做个小布球吧');
  });

  it('见小橘这一步只能点小橘，点「去工作台」不会跳过', async () => {
    const { d } = await newPlayer();
    d.frame();
    const btn = workshopButton(d.display);
    d.tap(btn.x, btn.y);
    expect(d.frame()).toContain('这是小橘，摸摸它吧');
  });

  it('更新前已经开始取料的存档，进游戏仍在工作台接着做', async () => {
    const { d } = await newPlayer((s) => (s.board.cells[0] = 'cloth_1'));
    expect(d.frame().some((t) => t.startsWith('点玩具盒，取出布条'))).toBe(true);
  });

  it('万一在见小橘这一步停在工作台，引导先回家', async () => {
    const { d, app } = await newPlayer();
    d.frame();
    app.go('workshop');
    expect(d.frame()).toContain('先回家看看小橘吧');
  });
});

describe('相伴天数与纪念日卡', () => {
  const saver = { saveFailed: false, save: () => true };
  /** 2026-10-08 创建：到 T0（11-16）正好是第 40 天 */
  const DAY40_CREATED = new Date(2026, 9, 8, 9, 0).getTime();

  async function launch(createdAt: number, storage = new MemoryStorage(), edit: (s: ReturnType<typeof freshState>) => void = () => {}) {
    const state = freshState();
    state.createdAt = createdAt;
    state.home.lastVisitAt = T0; // 刚回过家：没有小纸条提示挡着
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const share = new MockShare();
    const app = await startRender(game, d.display, saver, {
      minSplashMs: 0, share, audio: new MockAudio(), seenMilestones: storageSeen(storage),
    });
    return { app, d, share, storage, state };
  }

  it('电脑端复审：纪念卡刚弹出 0.3 秒内按回车不算，过了 0.3 秒按回车收好', async () => {
    const { app, d } = await launch(DAY40_CREATED);
    app.go('home');
    d.frame();
    expect(d.frame(16)).toContain('满月纪念');
    d.key('Enter');
    expect(d.frame(16)).toContain('满月纪念');
    d.frame(400);
    d.key('Enter');
    expect(d.frame()).not.toContain('满月纪念');
  });

  it('第 40 天第一次进家只弹「满月纪念」一张，第一周直接记为看过；再进家、重开游戏都不再弹', async () => {
    const { app, d, storage } = await launch(DAY40_CREATED);
    d.frame();
    expect(d.frame()).not.toContain('收好'); // 在工作台不弹
    app.go('home');
    d.frame();
    const card = d.frame(400);
    expect(card).toContain('满月纪念');
    expect(card).not.toContain('相伴第一周');
    expect(card.some((t) => t.startsWith('已经相伴 30 天'))).toBe(true);
    expect(JSON.parse(storage.get(MILESTONES_SEEN_KEY)!)).toEqual(['day7', 'day30']);
    d.tapLabel('收好');
    expect(d.frame(3000)).not.toContain('收好');
    app.go('workshop');
    app.go('home');
    expect(d.frame(3000)).not.toContain('收好');

    const again = await launch(DAY40_CREATED, storage);
    again.app.go('home');
    again.d.frame();
    expect(again.d.frame(3000)).not.toContain('收好');
  });

  it('日记顶部显示第几天，纪念日徽章可以重看，分享用纪念日标题', async () => {
    const { app, d, share } = await launch(DAY40_CREATED);
    app.go('diary');
    const before = d.frame();
    expect(before).toContain('和小橘在一起的第 40 天 · 已收集 0 / 36');
    // 纪念卡还没弹过：徽章先不出现
    expect(before).not.toContain('7天');
    app.go('home');
    d.frame();
    d.frame(400);
    d.tapLabel('分享');
    expect(share.shared[0]?.title).toBe('我和小橘在一起整整一个月啦');
    d.tapLabel('收好');
    app.go('diary');
    const gallery = d.frame();
    expect(gallery).toContain('7天');
    expect(gallery).toContain('30天');
    expect(gallery).not.toContain('100天');
    d.tapLabel('7天');
    expect(d.frame()).toContain('相伴第一周');
  });

  it('第 1 天没有纪念卡；第 100 天的三个徽章在 320 宽的日记里排成一行不出界', async () => {
    const fresh = await launch(T0);
    fresh.app.go('home');
    fresh.d.frame();
    expect(fresh.d.frame(3000)).not.toContain('收好');
    fresh.app.go('diary');
    expect(fresh.d.frame()).toContain('和小橘在一起的第 1 天 · 已收集 0 / 36');

    const state = freshState();
    state.createdAt = new Date(2026, 7, 9, 9).getTime(); // 08-09 到 11-16 是第 100 天
    state.diary.photos = PHOTOS.map((p) => p.id);
    state.cats.xiaoju.level = balance().cat.maxLevel;
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(320, 568);
    const storage = new MemoryStorage();
    storage.set(MILESTONES_SEEN_KEY, JSON.stringify(['day7', 'day30', 'day100']));
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, seenMilestones: storageSeen(storage) });
    app.go('diary');
    d.frame();
    const names = ['半册', '全册', '少年', '大橘', '挚友', '7天', '30天', '100天'];
    const badges = names.map((t) => d.labels.find((l) => l.text === t));
    expect(badges.every(Boolean)).toBe(true);
    // 8 个徽章在 320 宽里一排放不下，折成两排；每个胶囊（按每字 11 宽 + 8，至少 32）都不出左右边界
    const ys = [...new Set(badges.map((b) => b!.y))].sort((a, b) => a - b);
    expect(ys).toHaveLength(2);
    badges.forEach((b, i) => {
      const w = Math.max(32, [...names[i]!].length * 11 + 8);
      expect(b!.x - w / 2).toBeGreaterThanOrEqual(16);
      expect(b!.x + w / 2).toBeLessThanOrEqual(320 - 16);
    });
    // 照片格子从第二排徽章下面开始
    const firstSlot = d.labels.find((l) => l.text === PHOTOS[0]!.title);
    if (firstSlot) expect(firstSlot.y).toBeGreaterThan(ys[1]! + 16);
  });

  /** 离家够久：进家先出小纸条提示 */
  const away = (s: ReturnType<typeof freshState>) => (s.home.lastVisitAt = T0 - balance().home.offlineNoteAfterMs);
  const noteShown = (f: string[]) => f.some((t) => t.startsWith('小橘'));

  it('进家先出小纸条：纸条显示时退出游戏，纪念卡不算看过，下次进家照样弹', async () => {
    const { app, d, storage } = await launch(DAY40_CREATED, new MemoryStorage(), away);
    app.go('home');
    const f = d.frame(500);
    expect(noteShown(f)).toBe(true);
    expect(f).not.toContain('满月纪念');
    expect(storage.get(MILESTONES_SEEN_KEY)).toBeNull();

    // 「退出」：用同一份本地记录重开
    const again = await launch(DAY40_CREATED, storage);
    again.app.go('home');
    again.d.frame();
    expect(again.d.frame(400)).toContain('满月纪念');
    expect(JSON.parse(storage.get(MILESTONES_SEEN_KEY)!)).toEqual(['day7', 'day30']);
  });

  it('纸条显示时切回工作台：不在工作台弹卡，回家后才弹', async () => {
    const { app, d, storage } = await launch(DAY40_CREATED, new MemoryStorage(), away);
    app.go('home');
    expect(noteShown(d.frame(500))).toBe(true);
    app.go('workshop');
    d.frame(3000);
    expect(d.frame(400)).not.toContain('满月纪念');
    expect(d.frame(3000)).not.toContain('收好');
    expect(storage.get(MILESTONES_SEEN_KEY)).toBeNull();
    app.go('home');
    d.frame();
    expect(d.frame(400)).toContain('满月纪念');
  });

  it('日期回拨到纪念日之前：领过的徽章照样在，也能重看，不会重新弹卡', async () => {
    const storage = new MemoryStorage();
    storage.set(MILESTONES_SEEN_KEY, JSON.stringify(['day7', 'day30']));
    const state = freshState();
    state.createdAt = DAY40_CREATED;
    state.home.lastVisitAt = T0;
    const back = new Date(2026, 9, 10, 12).getTime(); // 第 3 天
    const game = new Game(state, { now: () => back, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, seenMilestones: storageSeen(storage) });
    app.go('home');
    d.frame();
    expect(d.frame(3000)).not.toContain('收好');
    app.go('diary');
    const gallery = d.frame();
    expect(gallery).toContain('7天');
    expect(gallery).toContain('30天');
    d.tapLabel('30天');
    expect(d.frame()).toContain('满月纪念');
    expect(JSON.parse(storage.get(MILESTONES_SEEN_KEY)!)).toEqual(['day7', 'day30']);
  });

  it('新手教程期间不弹纪念卡', async () => {
    const { app, d, storage } = await launch(DAY40_CREATED, new MemoryStorage(), (s) => (s.tutorialActive = true));
    app.go('home');
    d.frame();
    expect(d.frame(3000)).not.toContain('满月纪念');
    expect(storage.get(MILESTONES_SEEN_KEY)).toBeNull();
  });

  it('设置里「重新开始」清空已看纪念日记录', async () => {
    const { app, d, storage } = await launch(DAY40_CREATED);
    app.go('home');
    d.frame();
    d.frame(400);
    expect(storage.get(MILESTONES_SEEN_KEY)).not.toBeNull();
    app.resetGame();
    expect(storage.get(MILESTONES_SEEN_KEY)).toBeNull();
    expect(app.milestones).toEqual([]);
  });
});

describe('小橘走动', () => {
  const saver = { saveFailed: false, save: () => true };
  afterEach(() => vi.restoreAllMocks());

  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, now = T0, hold = false) {
    const state = freshState();
    state.home.lastVisitAt = now;
    edit(state);
    const game = new Game(state, { now: () => now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    if (hold) d.holdSubpackages();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio() });
    if (!hold) await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: { catBounds: { x: number; y: number; w: number; h: number } } } }).scenes.home;
    return { app, d, state, home };
  }
  const feet = (r: { x: number; y: number; w: number; h: number }) => ({ x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h) });
  const walkFrames = (d: ReturnType<typeof fakeDisplay>) => d.drawnImages().filter((p) => /cat_walk_\d\.png$/.test(p));

  it('每次进家都走到另一个站位：逐帧播放 4 张走路图，走完换成待机', async () => {
    const { app, d, home } = await launch();
    app.go('home');
    d.frame();
    const start = feet(home.catBounds);
    const seen = new Set<string>();
    for (let t = 0; t < 4; t++) {
      d.frame(130);
      seen.add(walkFrames(d)[0]!);
    }
    expect(seen).toEqual(new Set([1, 2, 3, 4].map((i) => `content/images/cat_walk_${i}.png`)));
    d.frame(1600);
    expect(walkFrames(d)).toEqual([]);
    expect(d.drawnImages()).toContain('images/cat_idle.png');
    const first = feet(home.catBounds);
    expect(first).not.toEqual(start);
    let previous = first;
    for (let k = 0; k < 6; k++) {
      app.go('workshop');
      app.go('home');
      d.frame();
      d.frame(1600);
      const next = feet(home.catBounds);
      expect(next).not.toEqual(previous);
      previous = next;
    }
  });

  it('每个站位小橘都整只在画面里、不压底栏，点它可以摸', async () => {
    const W_ = 390;
    for (let k = 0; k < 12; k++) {
      vi.spyOn(Math, 'random').mockReturnValue((k % 4) / 4 + 0.01);
      const { app, d, home, state } = await launch();
      app.go('home');
      d.frame();
      d.frame(1600);
      const r = home.catBounds;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(W_);
      expect(r.y + r.h).toBeLessThanOrEqual(bottomBar(d.display, H - 34 - 84).y);
      d.tap(r.x + r.w / 2, r.y + r.h * 0.6);
      d.frame();
      expect(state.cats.xiaoju.lastPetAt, `第 ${k} 次`).toBe(T0);
      vi.restoreAllMocks();
    }
  });

  it('走到一半摸它：停在原地播放抚摸，不再继续走', async () => {
    const { app, d, home, state } = await launch();
    app.go('home');
    d.frame();
    d.frame(300);
    const mid = home.catBounds;
    d.tap(mid.x + mid.w / 2, mid.y + mid.h * 0.6);
    d.frame();
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    expect(d.drawnImages()).toContain('images/cat_pet.png');
    const stopped = feet(home.catBounds);
    d.frame(1600);
    expect(feet(home.catBounds)).toEqual(stopped);
    expect(walkFrames(d)).toEqual([]);
  });

  it('新手教程里、饿了、夜里睡着时进家都待在原地', async () => {
    const tutorial = await launch((s) => (s.tutorialActive = true));
    tutorial.app.go('home');
    tutorial.d.frame();
    const fixed = feet(tutorial.home.catBounds);
    tutorial.d.frame(130);
    expect(walkFrames(tutorial.d)).toEqual([]);
    expect(feet(tutorial.home.catBounds)).toEqual(fixed);

    const hungry = await launch((s) => {
      s.cats.xiaoju.satiety = 1;
      s.diary.photos.push('photo_food_06');
    });
    hungry.app.go('home');
    hungry.d.frame();
    hungry.d.frame(130);
    expect(walkFrames(hungry.d)).toEqual([]);
    expect(feet(hungry.home.catBounds)).toEqual(fixed);

    const night = new Date(2026, 10, 16, 23, 0).getTime();
    const sleepy = await launch((s) => (s.cats.xiaoju.updatedAt = night), night);
    sleepy.app.go('home');
    sleepy.d.frame();
    sleepy.d.frame(130);
    expect(walkFrames(sleepy.d)).toEqual([]);
    expect(sleepy.d.drawnImages()).toContain('content/images/cat_sleep.png');
  });

  it('卧室睡着时往返客厅和工作台：客厅没有猫也不能隔房互动，回卧室仍睡在原处', async () => {
    const night = new Date(2026, 10, 16, 23, 0).getTime();
    const { app, d, home, state } = await launch((s) => {
      s.cats.xiaoju.updatedAt = night;
      addXp(s.cats.xiaoju, balance().cat.levelXp[4]!);
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
      s.home.food = ['food_3'];
    }, night);
    app.go('home');
    d.frame();
    d.tapLabel('卧室');
    d.frame();
    const at = feet(home.catBounds);
    const sleep = 'growth/images/cat_junior_sleep.png';
    expect(d.drawnImages()).toContain(sleep);
    for (let t = 0; t < 2; t++) {
      d.tapLabel('客厅');
      d.frame();
      expect(d.drawnImages().filter((p) => p.includes('/cat_'))).toEqual([]);
      const r = home.catBounds;
      d.tap(r.x + r.w / 2, r.y + r.h / 2);
      d.tapLabel(itemName('cloth_3'));
      d.tapLabel(itemName('food_3'));
      expect(d.frame()).toContain('小橘在卧室休息');
      expect(state.cats.xiaoju.lastPetAt).toBeNull();
      expect(state.home.toys[0]?.usesLeft).toBe(3);
      expect(state.home.food).toEqual(['food_3']);
      app.go('workshop');
      d.frame(1600);
      app.go('home');
      d.frame();
      expect(d.drawnImages().filter((p) => p.includes('/cat_'))).toEqual([]);
      d.tapLabel('卧室');
      d.frame();
      expect(d.drawnImages()).toContain(sleep);
      expect(feet(home.catBounds)).toEqual(at);
    }
    const r = home.catBounds;
    d.tap(r.x + r.w / 2, r.y + r.h / 2);
    d.frame();
    expect(state.cats.xiaoju.lastPetAt).toBe(night);
    expect(d.drawnImages()).toContain('growth/images/cat_junior_pet.png');
    d.tapLabel('客厅');
    d.frame();
    expect(d.drawnImages().filter((p) => p.includes('/cat_'))).toEqual([]);
  });

  it('抚摸动画还在播时换房间：小橘不横着滑，抚摸播完也不再走', async () => {
    const { app, d, home, state } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]!; // 3 级：卧室开放
      s.cats.xiaoju.level = 3;
    });
    app.go('home');
    d.frame();
    d.frame(1600);
    const r = home.catBounds;
    d.tap(r.x + r.w / 2, r.y + r.h * 0.6);
    d.frame();
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    d.tapLabel('卧室');
    d.frame();
    const at = feet(home.catBounds);
    for (let t = 0; t < 10; t++) {
      d.frame(100);
      expect(feet(home.catBounds)).toEqual(at);
    }
    d.frame(1600);
    expect(walkFrames(d)).toEqual([]);
    expect(feet(home.catBounds)).toEqual(at);
  });

  it.each([
    { awayMs: 200, expected: 'images/cat_pet.png' },
    { awayMs: 2700, expected: 'content/images/cat_walk_1.png' },
  ])('刚摸完去工作台，停留 $awayMs 毫秒后回家按实际经过的时间选择动作', async ({ awayMs, expected }) => {
    const { app, d, home } = await launch();
    app.go('home');
    d.frame();
    d.frame(1600);
    const r = home.catBounds;
    d.tap(r.x + r.w / 2, r.y + r.h / 2);
    d.frame();
    expect(d.drawnImages()).toContain('images/cat_pet.png');
    app.go('workshop');
    d.frame(awayMs);
    app.go('home');
    d.frame();
    expect(d.drawnImages()).toContain(expected);
  });

  it('换房间时从左边走进来；分包没下载完时不报错，用主包立绘', async () => {
    const { app, d } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]!; // 3 级：卧室开放
      s.cats.xiaoju.level = 3;
    });
    app.go('home');
    d.frame(1600);
    d.frame();
    d.tapLabel('卧室');
    d.frame(130);
    expect(walkFrames(d).length).toBe(1);

    const slow = await launch(() => {}, T0, true);
    slow.app.go('home');
    slow.d.frame();
    slow.d.frame(130);
    expect(walkFrames(slow.d)).toEqual([]);
    expect(slow.d.drawnImages()).toContain('images/cat_idle.png');
  });
});

describe('小橘今日心愿', () => {
  const saver = { saveFailed: false, save: () => true };

  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, width = W, height = H) {
    const state = freshState();
    state.home.lastVisitAt = T0;
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(width, height);
    const audio = new MockAudio();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: { catBounds: { x: number; y: number; w: number; h: number } } } }).scenes.home;
    app.go('home');
    d.frame();
    d.frame(1600); // 等小橘走到站位
    return { app, d, state, audio, home };
  }
  const wish = (goal: WishGoal) => (s: ReturnType<typeof freshState>) => {
    s.home.wish = { dayKey: s.dayKey, goal, completed: false };
  };
  /** 名片下面说明纸条里的文字（多行拼起来；只看屏幕上半部分，底部工具栏的字不算） */
  const hintText = (d: ReturnType<typeof fakeDisplay>, hint: string) => {
    const cardBottom = hudRow(d.display).y + 114;
    return d.labels.filter((l) => l.y > cardBottom && l.y < d.display.height / 2 && l.text.length > 1 && hint.includes(l.text))
      .map((l) => l.text).join('');
  };

  it('名片里写今日心愿，点它在名片下面冒出说明纸条，再点收起', async () => {
    const { d, audio } = await launch(wish({ kind: 'play', item: 'cloth_4' }));
    const f = d.frame();
    expect(f).toContain('今日心愿');
    expect(f).toContain('玩流苏逗猫棒');
    audio.sounds.length = 0;
    d.tapLabel('玩流苏逗猫棒');
    d.frame();
    const hint = `去工作台做一个流苏逗猫棒，带回家陪小橘玩一次，亲密度 +${balance().cat.wishBonusXp}`;
    expect(hintText(d, hint)).toBe(hint);
    expect(audio.sounds).toEqual(['tap']);
    d.tapLabel('玩流苏逗猫棒');
    d.frame();
    expect(hintText(d, hint)).toBe('');
    expect(wishLabel({ kind: 'feed', item: 'food_4' })).toBe('吃热乎猫饭');
    expect(wishLabel({ kind: 'pet' })).toBe('被摸摸头');
  });

  it('说明纸条停留约 4 秒后自己收起', async () => {
    const { d } = await launch(wish({ kind: 'pet' }));
    d.tapLabel('被摸摸头');
    const hint = `摸摸小橘就能完成，亲密度 +${balance().cat.wishBonusXp}`;
    d.frame(3500);
    expect(hintText(d, hint)).toBe(hint);
    d.frame(600);
    expect(hintText(d, hint)).toBe('');
  });

  it('底部工具栏写物品名，今日心愿对应的物品标「✦ 心愿」', async () => {
    const { d } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[1]!;
      s.cats.xiaoju.level = 2;
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
      s.home.food = ['food_3', 'food_4'];
      wish({ kind: 'feed', item: 'food_4' })(s);
    });
    const f = d.frame();
    for (const t of ['日记', '家具店', '工作台', '小布球', '鱼干拼盘', '热乎猫饭', '零食', '✦ 心愿']) expect(f).toContain(t);
  });

  it('玩具心愿也有「✦ 心愿」标签，次数圆点照旧', async () => {
    const { d } = await launch((s) => {
      s.home.toys = [{ item: 'cloth_3', usesLeft: 2 }];
      wish({ kind: 'play', item: 'cloth_3' })(s);
    });
    const arcs = vi.fn<CanvasRenderingContext2D['arc']>();
    d.display.ctx.arc = arcs;
    const f = d.frame();
    expect(f).toContain('✦ 心愿');
    expect(f).toContain('小布球');
    // 三个次数圆点（半径 2.4）
    expect(arcs.mock.calls.filter(([, , r]) => r === 2.4)).toHaveLength(balance().cat.toyUses);
  });

  it('说明纸条盖在小橘上时，点纸条只收起纸条，不会摸到小橘', async () => {
    // 让小橘走到最靠里的站位，正好在 320 × 568 的说明纸条后面
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const { d, state, home } = await launch(wish({ kind: 'play', item: 'cloth_4' }), 320, 568);
    vi.restoreAllMocks();
    d.tapLabel('玩流苏逗猫棒');
    d.frame();
    const hint = `去工作台做一个流苏逗猫棒，带回家陪小橘玩一次，亲密度 +${balance().cat.wishBonusXp}`;
    const line = d.labels.find((l) => l.y > hudRow(d.display).y + 114 && hint.startsWith(l.text) && l.text.length > 1)!;
    const p = { x: home.catBounds.x + home.catBounds.w / 2, y: line.y };
    const cat = home.catBounds;
    // 这一点既在纸条里，也在小橘身上
    expect(p.y).toBeGreaterThan(cat.y);
    expect(p.y).toBeLessThan(cat.y + cat.h);
    d.tap(p.x, p.y);
    d.frame();
    expect(state.cats.xiaoju.lastPetAt).toBeNull();
    expect(hintText(d, hint)).toBe('');
  });

  it('说明纸条开着时完成心愿：纸条立即收起，不再提示再做一份', async () => {
    const { d, state } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[1]!;
      s.cats.xiaoju.level = 2;
      s.home.food = ['food_3'];
      wish({ kind: 'feed', item: 'food_3' })(s);
    });
    d.tapLabel('吃鱼干拼盘');
    d.frame();
    const hint = `去工作台做一份鱼干拼盘，带回家喂小橘吃一次，亲密度 +${balance().cat.wishBonusXp}`;
    expect(hintText(d, hint)).toBe(hint);
    d.tapLabel('鱼干拼盘');
    d.frame();
    expect(state.home.wish?.completed).toBe(true);
    expect(state.home.food).toEqual([]);
    expect(hintText(d, hint)).toBe('');
  });

  it('新手教程期间不显示心愿，名片只有一行，没有日记、家具店和右上角按钮', async () => {
    const { d, state } = await launch((s) => (s.tutorialActive = true));
    expect(state.home.wish).toBeNull();
    const f = d.frame();
    expect(f.some((t) => t.includes('今日心愿'))).toBe(false);
    expect(f).toContain('小橘 · 亲密度 1 级');
    for (const t of ['日记', '家具店', '⚙']) expect(f).not.toContain(t);
    expect(f).toContain('工作台');
  });

  it('摸小橘完成心愿：抚摸播完才弹庆祝提示，名片里打勾写「已完成」', async () => {
    const { d, home, state } = await launch(wish({ kind: 'pet' }));
    const r = home.catBounds;
    d.tap(r.x + r.w / 2, r.y + r.h * 0.6);
    const during = d.frame();
    expect(state.home.wish?.completed).toBe(true);
    expect(during).toContain('今日心愿 · 已完成');
    expect(during).toContain('✓');
    const done = `完成了小橘的今日心愿！亲密度 +${balance().cat.wishBonusXp}`;
    expect(during).not.toContain(done);
    d.frame(1400);
    expect(d.frame()).toContain(done);
    d.frame(3000);
    d.tapLabel('被摸摸头');
    d.frame();
    expect(hintText(d, '今天的心愿完成啦，明天再来看看小橘想要什么')).toBe('今天的心愿完成啦，明天再来看看小橘想要什么');
  });

  it('320 × 568 窄屏：名片和右上角按钮不重叠，「客厅 / 卧室」在工具栏上方，小橘头顶的气泡在名片下面', async () => {
    const { d } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]!; // 3 级：卧室开放
      s.cats.xiaoju.level = 3;
      s.cats.xiaoju.satiety = 1;
      s.diary.photos.push('photo_food_06');
      wish({ kind: 'play', item: 'cloth_4' })(s);
    }, 320, 568);
    d.frame();
    const label = (t: string) => d.labels.find((l) => l.text === t)!;
    const top = homeTop(d.display, false, false);
    const dock = homeDock(d.display, false);
    const cardBottom = top.hud.y + 114;
    expect(top.hud.left + top.cardW).toBeLessThanOrEqual(top.settings!.x - 8);
    const tab = label('客厅');
    expect(tab.y + 17).toBeLessThanOrEqual(dock.dock.y);
    expect(tab.y).toBeGreaterThan(568 / 2);
    expect(label('肚子饿了……').y - 17).toBeGreaterThanOrEqual(cardBottom + 6);
    expect(label('玩流苏逗猫棒').x + 6 * 14).toBeLessThanOrEqual(top.hud.left + top.cardW);
  });

  it('320 宽窄屏：心愿说明在纸条里换行，开头和结尾都完整，每行都在纸条里', async () => {
    const { d } = await launch(wish({ kind: 'play', item: 'cloth_4' }), 320, 568);
    d.tapLabel('玩流苏逗猫棒');
    d.frame();
    const hint = `去工作台做一个流苏逗猫棒，带回家陪小橘玩一次，亲密度 +${balance().cat.wishBonusXp}`;
    const cardBottom = hudRow(d.display).y + 114;
    const lines = d.labels.filter((l) => l.y > cardBottom && l.y < 568 / 2 && l.text.length > 1 && hint.includes(l.text));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map((l) => l.text).join('')).toBe(hint);
    // 假画布每个字宽 14：纸条宽 min(262, 320 - 28)，左右各留 12
    for (const l of lines) expect(l.x + l.text.length * 14).toBeLessThanOrEqual(14 + 262 - 12);
  });

  it('停在家里跨过 0 点：名片马上换成今天的心愿', async () => {
    let now = new Date(2026, 10, 16, 23, 59, 30).getTime();
    const state = freshState(now);
    state.home.lastVisitAt = now;
    state.cats.xiaoju.xp = balance().cat.levelXp[1]!;
    state.cats.xiaoju.level = 2;
    state.home.wish = { dayKey: state.dayKey, goal: { kind: 'feed', item: 'food_3' }, completed: false };
    const game = new Game(state, { now: () => now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0 });
    app.go('home');
    d.frame();
    expect(d.frame()).toContain('吃鱼干拼盘');
    const yesterday = state.dayKey;
    now += 60_000; // 过了 0 点，玩家什么都还没做
    const after = d.frame();
    expect(state.dayKey).toBeGreaterThan(yesterday);
    expect(state.home.wish?.dayKey).toBe(state.dayKey);
    expect(state.home.wish?.goal).not.toEqual({ kind: 'feed', item: 'food_3' });
    expect(after).not.toContain('吃鱼干拼盘');
    expect(after).toContain(wishLabel(state.home.wish!.goal));
  });

  /** 23:59:30 在家、心愿是「吃鱼干拼盘」，lastVisitAt 由 edit 决定 */
  async function beforeMidnight(edit: (s: ReturnType<typeof freshState>, now: number) => void = () => {}) {
    const clock = { now: new Date(2026, 10, 16, 23, 59, 30).getTime() };
    const state = freshState(clock.now);
    state.home.lastVisitAt = clock.now;
    state.cats.xiaoju.xp = balance().cat.levelXp[1]!;
    state.cats.xiaoju.level = 2;
    state.home.wish = { dayKey: state.dayKey, goal: { kind: 'feed', item: 'food_3' }, completed: false };
    edit(state, clock.now);
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0 });
    app.go('home');
    return { d, state, clock };
  }
  const OLD_HINT = '鱼干拼盘，带回家喂小橘吃一次';
  const hasOldHint = (f: string[]) => f.join('').includes(OLD_HINT);

  it('0 点前点开的心愿说明：过了 0 点立即收起，不再提示用昨天的食物', async () => {
    const { d, state, clock } = await beforeMidnight();
    d.frame();
    d.tapLabel('吃鱼干拼盘');
    expect(hasOldHint(d.frame())).toBe(true);
    clock.now += 60_000;
    const after = d.frame(100);
    expect(state.home.wish?.goal).not.toEqual({ kind: 'feed', item: 'food_3' });
    expect(hasOldHint(after)).toBe(false);
    for (let t = 0; t < 4; t++) expect(hasOldHint(d.frame(800))).toBe(false);
  });

  it('回家小纸条显示时点开说明：说明立即出现在名片下面、不排在纸条后面；过 0 点后收起', async () => {
    const { d, clock } = await beforeMidnight((s, now) => (s.home.lastVisitAt = now - balance().home.offlineNoteAfterMs));
    const note = d.frame();
    expect(note.some((t) => t.startsWith('小橘'))).toBe(true);
    d.tapLabel('吃鱼干拼盘');
    const both = d.frame(100);
    expect(hasOldHint(both)).toBe(true);
    expect(both.some((t) => t.startsWith('小橘') && t !== '小橘')).toBe(true);
    clock.now += 60_000;
    for (let t = 0; t < 8; t++) expect(hasOldHint(d.frame(800))).toBe(false);
  });
});

describe('珍藏相册', () => {
  const saver = { saveFailed: false, save: () => true };
  const ALL = PHOTOS.map((p) => p.id);
  const c = () => balance().album;
  const band = { cozy: () => c().dream + c().season + c().cozy / 2, dream: () => c().dream / 2 };

  async function launch(edit: (s: ReturnType<typeof freshState>) => void, opts: { now?: number; rng?: number[] } = {}) {
    const now = opts.now ?? T0;
    const state = freshState(now);
    state.home.lastVisitAt = now;
    edit(state);
    const game = new Game(state, { now: () => now, rng: sequenceRng(opts.rng ?? [0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const share = new MockShare();
    const audio = new MockAudio();
    audio.unlock();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, share, audio });
    await app.images.loadSubpackages(d.display);
    return { app, d, state, share, audio };
  }

  it('原来那本没集齐时日记页没有「珍藏相册」；集齐后顶部出现两个标签，切过去按级别分三段，没拍到的写怎么遇到', async () => {
    const before = await launch((s) => (s.diary.photos = ALL.slice(0, 35)));
    before.app.go('diary');
    expect(before.d.frame()).not.toContain('珍藏相册');

    const { app, d } = await launch((s) => (s.diary.photos = [...ALL, 'photo_cozy_16', 'photo_season_02']));
    app.go('diary');
    const diary = d.frame();
    expect(diary).toContain('小橘的日记');
    expect(diary).toContain('珍藏相册');
    expect(diary.some((t) => t.includes('已收集 36 / 36'))).toBe(true);
    d.tapLabel('珍藏相册');
    const seen = new Set(d.frame());
    expect(seen.has('珍藏相册已收集 2 / 36')).toBe(true);
    // 一屏放不下：往上滑着看完三段
    for (let i = 0; i < 6; i++) {
      d.swipe({ x: W / 2, y: 650 }, { x: W / 2, y: 400 }, { x: W / 2, y: 250 });
      for (const t of d.frame()) seen.add(t);
    }
    for (const t of ['★ 温馨', '★★ 珍贵', '★★★ 梦幻', '1 / 18', '1 / 12', '0 / 6', '摆上窗边坐垫', '追尾巴', '夏天的风', '小橘的梦']) {
      expect(seen.has(t), t).toBe(true);
    }
    d.tapLabel('小橘的日记');
    expect(d.frame().some((t) => t.includes('已收集 36 / 36'))).toBe(true);
  });

  it('在相册里点拍到的照片：卡片带级别角标，分享标题写相册和级别', async () => {
    const { app, d, share } = await launch((s) => (s.diary.photos = [...ALL, 'photo_season_02']));
    app.go('diary');
    d.frame();
    d.tapLabel('珍藏相册');
    d.frame();
    // 滑到「夏天的风」整格露在可视区里（不碰底部的「返回」）
    const visible = () => { d.frame(); return d.labels.find((l) => l.text === '夏天的风' && l.y < H - 200); };
    for (let i = 0; i < 10 && !visible(); i++) d.swipe({ x: W / 2, y: 650 }, { x: W / 2, y: 550 }, { x: W / 2, y: 500 });
    d.tapLabel('夏天的风');
    d.frame();
    // 珍藏照片按需加载：等这张图加载好
    for (let i = 0; i < 4; i++) await Promise.resolve();
    const card = d.frame(500);
    expect(card).toContain('★★ 珍贵');
    expect(card).toContain('关闭');
    d.tapLabel('发给好友');
    // 留白日记超过 18 字，标题只用照片名和级别；图片是拍立得卡片
    expect(share.shared[0]?.title).toBe('小橘的珍藏相册：夏天的风（★★ 珍贵）');
    expect(share.shared[0]?.imageUrl).toBe(`mock://card/${share.renderCalls}`);
  });

  it('回家拍到温馨照片：卡片写「珍藏相册新的一页」，按钮是「收进相册」', async () => {
    const { app, d, state } = await launch((s) => (s.diary.photos = [...ALL]), { rng: [0.99, band.cozy(), 0] });
    app.go('home');
    d.frame();
    const card = d.frame(700);
    expect(state.diary.photos.some((id) => id.startsWith('photo_cozy_'))).toBe(true);
    for (const t of ['★ 温馨', '珍藏相册新的一页', '收进相册']) expect(card).toContain(t);
  });

  it('第一次拍到梦幻照片：先暗场金光开场（约 1 秒），再出照片；音效更隆重', async () => {
    const night = new Date(2026, 10, 16, 23, 0).getTime();
    const { app, d, audio } = await launch((s) => {
      s.diary.photos = [...ALL];
      s.cats.xiaoju.mood = 95;
      s.cats.xiaoju.updatedAt = night;
    }, { now: night, rng: [0.99, band.dream(), 0] });
    app.go('home');
    d.frame();
    expect(d.frame(500)).not.toContain('收进相册');
    const card = d.frame(1000);
    for (const t of ['★★★ 梦幻', '小橘做了一个美梦', '收进相册', '星河纸船']) expect(card).toContain(t);
    expect(audio.sounds).toContain('levelUp');
  });

  it('新玩家（原来那本没集齐）不下载珍藏相册分包；集齐了才下载', async () => {
    const fresh = await launch((s) => (s.diary.photos = ALL.slice(0, 20)));
    fresh.app.go('home');
    fresh.d.frame();
    await fresh.app.images.loadSubpackages(fresh.d.display);
    expect(fresh.app.images.packageStatus('album')).toBe('waiting');
    expect(fresh.app.images.get('photo_cozy_01')).toBeUndefined();

    const done = await launch((s) => (s.diary.photos = [...ALL]));
    await done.app.images.loadSubpackages(done.d.display);
    expect(done.app.images.packageStatus('album')).toBe('ready');
    // 下载了也不一次解码：没打开过的珍藏照片还没加载
    expect(done.app.images.get('photo_cozy_01')).toBeUndefined();
  });

  it('梦幻金光开场时，点卡片按钮的位置不会收进相册或分享；照片出来后才能点', async () => {
    const night = new Date(2026, 10, 16, 23, 0).getTime();
    const { app, d, share, state } = await launch((s) => {
      s.diary.photos = [...ALL];
      s.cats.xiaoju.mood = 95;
      s.cats.xiaoju.updatedAt = night;
    }, { now: night, rng: [0.99, band.dream(), 0] });
    app.go('home');
    d.frame();
    d.frame(300);
    // 卡片出来以后按钮的位置（与 render/index.ts 的 photoLayout 一致）：左「分享」右「收进相册」
    const w = Math.min(W * 0.84, 360);
    const detailsH = 24 + 64 + 60 + 24;
    const imgH = Math.min((w - 24) * 0.75, H - 2 * Math.max(12, SAFE_TOP, 34) - detailsH);
    const by = (H - (imgH + detailsH)) / 2 + imgH + detailsH - 60 + 22;
    d.tap((W - w) / 2 + 16 + (w / 2 - 22) / 2, by);
    d.tap((W - w) / 2 + w / 2 + 6 + (w / 2 - 22) / 2, by);
    expect(share.shared).toEqual([]);
    const card = d.frame(1200);
    expect(card).toContain('收进相册');
    expect(state.diary.photos.some((id) => id.startsWith('photo_dream_'))).toBe(true);
    d.tapLabel('收进相册');
    expect(d.frame()).not.toContain('收进相册');
  });

  it('梦幻开场时按住按钮将出现的位置，等按钮出现后再松手：也不分享、不收进相册', async () => {
    const night = new Date(2026, 10, 16, 23, 0).getTime();
    const { app, d, share } = await launch((s) => {
      s.diary.photos = [...ALL];
      s.cats.xiaoju.mood = 95;
      s.cats.xiaoju.updatedAt = night;
    }, { now: night, rng: [0.99, band.dream(), 0] });
    app.go('home');
    d.frame();
    d.frame(300);
    // 三个按钮「发给好友」「存成明信片」「收进相册」：位置从照片卡的布局里读（按钮还没画出来，不能按文字找）
    type R = { x: number; y: number; w: number; h: number };
    const a = app as unknown as { photo: unknown; photoLayout(p: unknown): { share: R; button: R } };
    const L = a.photoLayout(a.photo);
    const shareAt = { x: L.share.x + L.share.w / 2, y: L.share.y + L.share.h / 2 };
    const keepAt = { x: L.button.x + L.button.w / 2, y: L.button.y + L.button.h / 2 };
    // 约 0.3 秒按下，按住到 1.45 秒（按钮已经出现）再松手
    d.touch('start', shareAt.x, shareAt.y);
    d.frame(1150);
    expect(d.frame()).toContain('收进相册');
    d.touch('end', shareAt.x, shareAt.y);
    expect(share.shared).toEqual([]);
    d.touch('start', keepAt.x, keepAt.y);
    d.frame(16);
    d.touch('end', keepAt.x, keepAt.y);
    expect(d.frame()).not.toContain('收进相册'); // 卡片出来以后按下的才算
  });

  it('照片还在加载（显示「照片加载中…」）时点分享：分包已经下载好，照样带上原图', async () => {
    const { app, d, share } = await launch((s) => (s.diary.photos = [...ALL, 'photo_season_02']));
    expect(app.images.packageStatus('album')).toBe('ready');
    app.showPhoto('photo_season_02');
    const loading = d.frame(500);
    expect(loading).toContain('照片加载中…');
    d.tapLabel('发给好友');
    expect(share.shared[0]).toEqual({ title: '小橘的珍藏相册：夏天的风（★★ 珍贵）', imageUrl: 'album/images/photo_season_02.jpg' });
  });

  it('原来那本的「全册」纪念卡只拼原来日记的照片，珍藏照片不会混进去', () => {
    const state = freshState();
    state.diary.photos = [...ALL, 'photo_cozy_01', 'photo_season_02', 'photo_dream_01'];
    const drawn: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => (key === 'drawImage' ? (img: { key: string }) => drawn.push(img.key) : key === 'measureText' ? () => ({ width: 10 }) : () => {}),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const images = { get: (key: string) => ({ key, width: 4, height: 3 }) } as unknown as Images;
    drawMilestoneCard(ctx, images, state, 'diaryFull', new Date(T0), { x: 0, y: 0, w: CARD_W, h: CARD_H });
    expect(drawn).toHaveLength(4);
    expect(drawn.every((k) => ALL.includes(k))).toBe(true);
  });

  it('动效只在珍贵和梦幻照片上画：珍贵有银边，梦幻有金边和往上飘的光粒；温馨没有', async () => {
    const { app, d } = await launch((s) => (s.diary.photos = [...ALL, 'photo_cozy_16', 'photo_season_02', 'photo_dream_01']));
    // 只数珍藏照片的银边、金边（后面的场景也会画别的描边）
    const ctx = d.display.ctx;
    const strokes = vi.fn(() => String(ctx.strokeStyle));
    const arcs = vi.fn<CanvasRenderingContext2D['arc']>();
    ctx.strokeRect = strokes;
    ctx.arc = arcs;
    const look = (id: string) => {
      app.showPhoto(id);
      d.frame(600);
      strokes.mockClear();
      arcs.mockClear();
      d.frame(300);
      const colors = strokes.mock.results.map((r) => r.value as string);
      const result = {
        silver: colors.filter((c) => c === '#b9c6d3').length,
        gold: colors.filter((c) => c === '#e6b94f').length,
        particles: arcs.mock.calls.filter(([, , r]) => r >= 1.4 && r <= 3.0).length,
      };
      d.tapLabel('关闭');
      d.frame();
      return result;
    };
    expect(look('photo_cozy_16')).toEqual({ silver: 0, gold: 0, particles: 0 });
    expect(look('photo_season_02')).toMatchObject({ silver: 1, gold: 0, particles: 0 });
    const dream = look('photo_dream_01');
    expect(dream).toMatchObject({ silver: 0, gold: 1 });
    expect(dream.particles).toBeGreaterThan(5);
  });
});

describe('推荐给朋友', () => {
  const saver = { saveFailed: false, save: () => true };
  const OTHER_PHOTOS = PHOTOS.map((p) => p.id).filter((id) => id !== 'photo_toy_01');
  const PROMPT = '喜欢小橘的话，可以推荐给好友哦';

  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, opts: {
    share?: MockShare; storage?: MemoryStorage;
  } = {}) {
    const state = freshState();
    state.home.lastVisitAt = T0;
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const share = opts.share ?? new MockShare();
    const analytics = new MemoryAnalytics();
    const storage = opts.storage ?? new MemoryStorage();
    const app = await startRender(game, d.display, saver, {
      minSplashMs: 0, share, analytics, flags: storageFlags(storage),
    });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame();
    d.frame(1600);
    return { app, d, state, game, share, analytics, storage };
  }
  const openSettings = (d: ReturnType<typeof fakeDisplay>) => {
    d.tapLabel('⚙');
    d.frame();
  };

  it('设置里「推荐给朋友」：拉起分享，卡片标题是推荐语', async () => {
    const { d, share, analytics } = await launch();
    openSettings(d);
    d.tapLabel('推荐给朋友');
    const page = d.frame();
    expect(page).toContain('推荐给好友');
    d.tapLabel('推荐给好友');
    expect(share.shared).toHaveLength(1);
    expect(share.shared[0]!.title).toBe(RECOMMEND_TITLE);
    expect(analytics.events.map((e) => e.event)).toEqual(['share_recommend']);
  });

  it('不能分享时，设置里没有「推荐给朋友」', async () => {
    const { d } = await launch(() => {}, { share: new MockShare(false) });
    openSettings(d);
    const menu = d.frame();
    expect(menu).toContain('音乐与音效');
    expect(menu).not.toContain('推荐给朋友');
  });

  it('收集到第 5 张照片：收好照片、提示放完后，工具栏上方温柔提示一次；点「推荐给好友」拉起转发，以后不再提示', async () => {
    const storage = new MemoryStorage();
    const { d, game, share, state } = await launch((s) => {
      s.diary.photos = OTHER_PHOTOS.slice(0, 4);
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    }, { storage });
    game.playWithToy(0);
    d.frame();
    d.frame(700);
    expect(d.frame()).not.toContain(PROMPT);
    d.tapLabel('收进日记');
    for (let t = 0; t < 4; t++) d.frame(1000);
    const f = d.frame();
    expect(new Set(state.diary.photos).size).toBe(5);
    expect(f).toContain(PROMPT);
    expect(f).toContain('下次再说');
    expect(JSON.parse(storage.get(UI_FLAGS_KEY)!)).toEqual(['recommendPrompted']);
    d.tapLabel('推荐给好友');
    expect(share.shared.map((c) => c.title)).toEqual([RECOMMEND_TITLE]);
    expect(d.frame()).not.toContain(PROMPT);

    // 同一份本地记录：再跨过亲密度 3 级也不会再提示
    const again = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]! - 1;
      s.cats.xiaoju.level = 2;
      s.home.wish = { dayKey: s.dayKey, goal: { kind: 'play', item: 'cloth_4' }, completed: false }; // 摸摸不顺带完成心愿
    }, { storage });
    again.game.pet();
    for (let t = 0; t < 5; t++) again.d.frame(1000);
    expect(again.d.frame()).not.toContain(PROMPT);
  });

  it('升到 3 级后马上打开设置：面板开着时不弹也不记，关掉设置后纸条才出现并记下', async () => {
    const storage = new MemoryStorage();
    const { d, game } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]! - 1;
      s.cats.xiaoju.level = 2;
      s.home.wish = { dayKey: s.dayKey, goal: { kind: 'play', item: 'cloth_4' }, completed: false };
    }, { storage });
    game.pet();
    d.frame();
    d.tapLabel('⚙');
    for (let t = 0; t < 5; t++) d.frame(1000);
    expect(d.frame()).not.toContain(PROMPT);
    expect(storage.get(UI_FLAGS_KEY)).toBeNull();
    d.tapLabel('×');
    d.frame();
    expect(d.frame()).toContain(PROMPT);
    expect(JSON.parse(storage.get(UI_FLAGS_KEY)!)).toEqual(['recommendPrompted']);
  });

  it('本地记录写不进去时，点了「下次再说」这一局也不会再弹', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    class FullStorage extends MemoryStorage {
      set(): void { throw Error('storage full'); }
    }
    const furniturePhotos = OTHER_PHOTOS.filter((id) => id.startsWith('photo_furn_')).slice(0, 4);
    const { d, game, state } = await launch((s) => {
      s.diary.photos = furniturePhotos;
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }, { item: 'cloth_4', usesLeft: 3 }];
    }, { storage: new FullStorage() });
    // 第 5 张
    game.playWithToy(0);
    d.frame();
    d.frame(700);
    d.tapLabel('收进日记');
    for (let t = 0; t < 4; t++) d.frame(1000);
    expect(d.frame()).toContain(PROMPT);
    d.tapLabel('下次再说');
    expect(d.frame()).not.toContain(PROMPT);
    // 第 6 张
    const toy = state.home.toys.findIndex((t) => t.item === 'cloth_4');
    game.playWithToy(toy);
    d.frame();
    d.frame(700);
    d.tapLabel('收进日记');
    for (let t = 0; t < 5; t++) d.frame(1000);
    expect(new Set(state.diary.photos).size).toBe(6);
    expect(d.frame()).not.toContain(PROMPT);
  });

  it('亲密度升到 3 级：升级提示放完后提示一次；「下次再说」只收起，不分享', async () => {
    const { d, game, share, state } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]! - 1;
      s.cats.xiaoju.level = 2;
      s.home.wish = { dayKey: s.dayKey, goal: { kind: 'play', item: 'cloth_4' }, completed: false }; // 摸摸不顺带完成心愿
    });
    game.pet();
    expect(state.cats.xiaoju.level).toBe(3);
    expect(d.frame().join('')).toContain('升到 3 级');
    for (let t = 0; t < 4; t++) d.frame(1000);
    expect(d.frame()).toContain(PROMPT);
    d.tapLabel('下次再说');
    expect(d.frame()).not.toContain(PROMPT);
    expect(share.shared).toEqual([]);
  });

  it('老玩家早就过了门槛：这次游戏里再拍照、升级都不提示（只在跨过门槛的那一刻提示）', async () => {
    const { d, game } = await launch((s) => {
      s.diary.photos = OTHER_PHOTOS.slice(0, 8);
      s.cats.xiaoju.xp = balance().cat.levelXp[3]! - 1;
      s.cats.xiaoju.level = 3;
    });
    game.pet(); // 升到 4 级
    for (let t = 0; t < 5; t++) d.frame(1000);
    expect(d.frame()).not.toContain(PROMPT);
  });

  it('不能分享的环境：跨过门槛也不提示', async () => {
    const { d, game } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]! - 1;
      s.cats.xiaoju.level = 2;
      s.home.wish = { dayKey: s.dayKey, goal: { kind: 'play', item: 'cloth_4' }, completed: false }; // 摸摸不顺带完成心愿
    }, { share: new MockShare(false) });
    game.pet();
    for (let t = 0; t < 5; t++) d.frame(1000);
    expect(d.frame()).not.toContain(PROMPT);
  });

  it('提示纸条在工具栏和「客厅 / 卧室」上方，不压名片；点纸条空白处不会摸到后面的小橘', async () => {
    const { d, game, state } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]! - 1;
      s.cats.xiaoju.level = 2;
      s.home.wish = { dayKey: s.dayKey, goal: { kind: 'play', item: 'cloth_4' }, completed: false }; // 摸摸不顺带完成心愿
    });
    game.pet();
    const petAt = state.cats.xiaoju.lastPetAt;
    for (let t = 0; t < 5; t++) d.frame(1000);
    d.frame();
    const prompt = d.labels.find((l) => l.text === PROMPT)!;
    const tab = d.labels.find((l) => l.text === '客厅')!;
    const dock = homeDock(d.display, false).dock;
    expect(prompt.y).toBeLessThan(tab.y);
    expect(prompt.y).toBeLessThan(dock.y);
    expect(prompt.y - 24).toBeGreaterThan(hudRow(d.display).y + 114);
    // 冷却已过：点纸条空白处（文字左边一点）不会再摸一次
    state.cats.xiaoju.lastPetAt = T0 - balance().cat.petCooldownMs;
    d.tap(30, prompt.y);
    d.frame();
    expect(state.cats.xiaoju.lastPetAt).toBe(T0 - balance().cat.petCooldownMs);
    expect(petAt).toBe(T0);
    expect(d.frame()).toContain(PROMPT);
  });
});


describe('小屋自由摆放', () => {
  const saver = { saveFailed: false, save: () => true };
  const IMG = { width: 100, height: 100 } as ImageLike;

  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, width = W, height = H) {
    const state = freshState();
    state.home.lastVisitAt = T0;
    edit(state);
    state.home.layout = state.home.furnitureOwned.map(defaultPlacement);
    // 家具都已经用过、照片也拍过：进家时不弹「第一次用」的照片卡挡住点击
    state.cats.xiaoju.furnitureUsed = [...state.home.furnitureOwned];
    state.diary.photos.push(...state.home.furnitureOwned.map((id) => `photo_furn_${id}`));
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(width, height);
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, share: new MockShare(), audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame();
    d.frame(1600);
    const frame = sceneFrame(d.display, ROOMS.livingroom.maxCropTop);
    /** 某件家具现在在屏幕上的中心 */
    const at = (id: FurnitureId) => {
      const p = placementOf(state, id)!;
      const r = furnitureRect(frame, p, IMG);
      return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    };
    const home = (app as unknown as { scenes: { home: { catBounds: { x: number; y: number; w: number; h: number } } } }).scenes.home;
    return { app, d, state, frame, at, home };
  }
  const owns = (...ids: FurnitureId[]) => (s: ReturnType<typeof freshState>) => s.home.furnitureOwned.push(...ids);
  /** 仓库里收着的家具名字 */
  const storedNames = (s: ReturnType<typeof freshState>) =>
    s.home.furnitureOwned.filter((id) => !s.home.layout.some((p) => p.id === id)).map((id) => FURNITURE.find((f) => f.id === id)!.name);
  const enter = (d: ReturnType<typeof fakeDisplay>) => {
    d.tapLabel('布置');
    return d.frame();
  };

  it('仓库分类：上面「全部 / 日常 / 暖冬」小标签写着收着几件（没买樱春就没有樱春），新买的排在前面；暖冬页第一格「整套摆出」，摆完变「整套收起」', async () => {
    const { d, state } = await launch((s) => {
      // 卧室开放了（纸灯笼的默认房间在卧室）
      addXp(s.cats.xiaoju, balance().cat.levelXp[4]!);
      s.home.furnitureOwned.push('rug', 'winter_kotatsu', 'plant', 'winter_heater', 'winter_lamp');
    });
    // 地毯、被炉、小暖炉、纸灯笼收在仓库，盆栽摆着
    state.home.layout = state.home.layout.filter((p) => p.id === 'plant');
    const f = enter(d);
    expect(f).toContain('全部 4');
    expect(f).toContain('日常 1');
    expect(f).toContain('暖冬 3');
    expect(f.some((t) => t.startsWith('樱春'))).toBe(false);
    // 全部：新买的在前（纸灯笼最后买的）
    const names = d.labels.filter((l) => ['纸灯笼落地灯', '复古小暖炉', '暖桌被炉', '地毯'].includes(l.text) || l.text.includes('地毯')).map((l) => l.text);
    expect(names[0]).toBe('纸灯笼落地灯');
    d.tapLabel('暖冬 3');
    const winter = d.frame();
    expect(winter).toContain('整套');
    expect(winter).toContain('摆出');
    expect(winter).not.toContain('盆栽');
    d.tapLabel('摆出');
    const placed = d.frame();
    expect(state.home.layout.map((p) => p.id).sort()).toEqual(['plant', 'winter_heater', 'winter_kotatsu', 'winter_lamp']);
    expect(placed.join('')).toContain('暖冬茶室 3 件摆回了默认位置');
    expect(placed).toContain('暖冬 0');
    expect(placed).toContain('收起');
    d.tapLabel('收起');
    const stored = d.frame();
    expect(state.home.layout.map((p) => p.id)).toEqual(['plant']);
    expect(stored).toContain('暖冬 3');
    // 上一条提示还在显示：这条排在它后面
    const later: string[] = [];
    for (let i = 0; i < 20; i++) later.push(...d.frame(300));
    expect(later.join('')).toContain('暖冬茶室 3 件收进了仓库');
  });

  type DrawerL = { chips: { group: string; r: { x: number; y: number; w: number; h: number } }[]; items: { x: number; y: number; w: number; h: number } };
  const drawerLayout = (app: unknown) => {
    const home = (app as { scenes: { home: { decor: { layout(F: unknown): DrawerL }; decorFrame(L: unknown): unknown; layout(): unknown } } }).scenes.home;
    return home.decor.layout(home.decorFrame(home.layout()));
  };
  const WINTER: FurnitureId[] = ['winter_kotatsu', 'winter_heater', 'winter_tea_tray', 'winter_knit_bed', 'winter_lamp', 'winter_blanket_rack', 'winter_fireplace_mat', 'winter_fairy_lights'];

  it('PR #64 审查：按住「整套收起」往上滑到房间里再松手：不收起，摆着的位置、朝向都不变', async () => {
    const { d, app, state } = await launch((s) => {
      addXp(s.cats.xiaoju, balance().cat.levelXp[4]!);
      s.home.furnitureOwned.push('winter_kotatsu', 'winter_heater');
    });
    state.home.layout = state.home.layout.map((p) => (p.id === 'winter_kotatsu' ? { ...p, x: 0.3, flip: true } : p));
    const before = JSON.stringify(state.home.layout);
    enter(d);
    d.tapLabel('暖冬 0');
    expect(d.frame()).toContain('收起');
    const L = drawerLayout(app);
    const tile = { x: L.items.x + 27, y: L.items.y + L.items.h / 2 };
    d.touch('start', tile.x, tile.y);
    d.touch('move', tile.x, tile.y - 40);
    d.touch('move', tile.x, 200);
    d.touch('end', tile.x, 200);
    d.frame();
    expect(JSON.stringify(state.home.layout)).toBe(before);
    // 在格子里点一下照常收起
    d.tap(tile.x, tile.y);
    expect(state.home.layout.some((p) => p.id.startsWith('winter_'))).toBe(false);
  });

  it('PR #64 审查：320 宽把暖冬仓库滑到底，再恢复客厅默认：仓库里照样看得到剩下的家具，不是一片空白', async () => {
    const { d, app, state } = await launch((s) => {
      addXp(s.cats.xiaoju, balance().cat.levelXp[7]!);
      s.home.furnitureOwned.push(...WINTER);
    }, 320, 568);
    state.home.layout = state.home.layout.filter((p) => !p.id.startsWith('winter_'));
    enter(d);
    d.tapLabel('暖冬 8');
    d.frame();
    // 仓库往左拖到底
    const L = drawerLayout(app);
    const y = L.items.y + L.items.h / 2;
    d.touch('start', L.items.x + L.items.w - 10, y);
    d.touch('move', L.items.x + L.items.w - 30, y);
    d.touch('move', L.items.x - 600, y);
    d.touch('end', L.items.x - 600, y);
    d.frame();
    // 恢复客厅默认：客厅的暖冬家具回到房间，仓库只剩卧室、阳台的
    d.tapLabel('恢复');
    d.frame();
    d.tapLabel('再点一次');
    const f = d.frame();
    const left = storedNames(state);
    expect(left.length).toBeGreaterThan(0);
    expect(f.some((t) => t.startsWith('暖冬 ') && t !== '暖冬 8')).toBe(true);
    const visible = d.labels.filter((l) => left.includes(l.text) && l.x >= L.items.x - 30 && l.x <= L.items.x + L.items.w + 30);
    expect(visible.length).toBeGreaterThan(0);
  });

  it('320 宽：仓库的分类小标签都在仓库那一行里，不出界', async () => {
    const { d, app } = await launch((s) => s.home.furnitureOwned.push('rug', 'winter_kotatsu', 'spring_sakura_pot', 'plant'), 320, 568);
    enter(d);
    type DM = { layout(F: unknown): { chips: { r: { x: number; w: number } }[]; items: { x: number; w: number } } };
    const home = (app as unknown as { scenes: { home: { decor: DM; decorFrame(L: unknown): unknown; layout(): unknown } } }).scenes.home;
    const L = home.decor.layout(home.decorFrame(home.layout()));
    expect(L.chips).toHaveLength(4);
    const last = L.chips[L.chips.length - 1]!.r;
    expect(L.chips[0]!.r.x).toBeGreaterThanOrEqual(L.items.x - 0.01);
    expect(last.x + last.w).toBeLessThanOrEqual(L.items.x + L.items.w + 0.01);
  });

  it('有家具、教程结束后右上角才有「布置」；进去后顶部是「布置中 / 完成」，底部换成仓库；「完成」回到原样', async () => {
    const none = await launch();
    expect(none.d.frame()).not.toContain('布置');
    const { d } = await launch(owns('window_cushion'));
    expect(d.frame()).toContain('布置');
    const f = enter(d);
    for (const t of ['布置中', '完成', '恢复', '默认', '按住家具拖动，点一下可以翻转或收起', '家具都摆出来了']) expect(f).toContain(t);
    for (const t of ['日记', '家具店', '工作台', '⚙']) expect(f).not.toContain(t);
    expect(f.some((t) => t.startsWith('亲密度'))).toBe(false);
    d.tapLabel('完成');
    const back = d.frame();
    expect(back).toContain('日记');
    expect(back).not.toContain('布置中');
  });

  it('按住家具拖动，松手就摆好并存档；拖到边外自动贴边', async () => {
    const { d, state, frame, at } = await launch(owns('window_cushion'));
    enter(d);
    const before = placementOf(state, 'window_cushion')!;
    const c = at('window_cushion');
    d.swipe(c, { x: c.x + 20, y: c.y + 10 }, { x: c.x + 40, y: c.y + 20 });
    d.frame();
    const moved = placementOf(state, 'window_cushion')!;
    expect(moved.x).toBeCloseTo(before.x + 40 / frame.w, 5);
    expect(moved.bottom).toBeCloseTo(before.bottom + 20 / frame.h, 5);
    const c2 = at('window_cushion');
    d.swipe(c2, { x: c2.x - 50, y: c2.y }, { x: -400, y: 2000 });
    const b = ROOM_BOUNDS.livingroom.floor;
    expect(placementOf(state, 'window_cushion')).toMatchObject({ x: b.minX, bottom: b.maxY });
  });

  it('点一下家具：出现「翻转 / 收起」；翻转会保存；收起后进仓库，在仓库里点它摆回房间中间并选中', async () => {
    const { d, state, at } = await launch(owns('window_cushion'));
    enter(d);
    const c = at('window_cushion');
    d.tap(c.x, c.y);
    expect(d.frame()).toContain('⇄ 翻转');
    d.tapLabel('⇄ 翻转');
    d.frame();
    expect(placementOf(state, 'window_cushion')?.flip).toBe(true);
    d.tapLabel('收起');
    const f = d.frame();
    expect(placementOf(state, 'window_cushion')).toBeUndefined();
    expect(state.home.furnitureOwned).toContain('window_cushion');
    expect(f).toContain('窗边坐垫');
    expect(f).not.toContain('⇄ 翻转');
    d.tapLabel('窗边坐垫');
    const b = ROOM_BOUNDS.livingroom.floor;
    expect(placementOf(state, 'window_cushion')).toMatchObject({ room: 'livingroom', x: (b.minX + b.maxX) / 2, bottom: (b.minY + b.maxY) / 2 });
    expect(d.frame()).toContain('⇄ 翻转');
  });

  it('仓库左右滑动不会把家具摆出来；点空白处取消选中', async () => {
    const ids: FurnitureId[] = ['window_cushion', 'cardboard_box', 'plant', 'tunnel', 'sofa_cover', 'food_bowl'];
    const { d, state, at } = await launch(owns(...ids));
    state.home.layout = [];
    enter(d);
    const dock = homeDock(d.display, false).dock;
    const y = dock.y + dock.h / 2;
    d.swipe({ x: 300, y }, { x: 200, y }, { x: 120, y });
    d.frame();
    expect(state.home.layout).toEqual([]);
    // 滑回来，「纸箱」重新露出来再点
    d.swipe({ x: 120, y }, { x: 250, y }, { x: 380, y });
    d.frame();
    d.tapLabel('纸箱');
    d.frame();
    expect(placementOf(state, 'cardboard_box')).toBeDefined();
    expect(d.frame()).toContain('⇄ 翻转');
    const c = at('cardboard_box');
    d.tap(c.x, 260); // 房间里的空处
    expect(d.frame()).not.toContain('⇄ 翻转');
  });

  it('跨房间：卧室开放后，把客厅的家具摆进卧室，只在卧室画', async () => {
    const { d, state } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]!;
      s.cats.xiaoju.level = 3;
      s.home.furnitureOwned.push('cardboard_box');
    });
    state.home.layout = [];
    enter(d);
    d.tapLabel('卧室');
    d.frame();
    d.tapLabel('纸箱');
    d.frame();
    expect(placementOf(state, 'cardboard_box')?.room).toBe('bedroom');
    expect(d.drawnImages()).toContain('content/images/furn_cardboard_box.png');
    d.tapLabel('客厅');
    d.frame();
    expect(d.drawnImages()).not.toContain('content/images/furn_cardboard_box.png');
  });

  it('平板 768 × 1024：墙上的家具往上拖到头，整件仍留在屏幕里，能点到、能拖回来', async () => {
    const { d, state, app, frame } = await launch(owns('wall_shelf'), 768, 1024);
    const img = app.images.get('furn_wall_shelf')!;
    // 这台设备上房间顶部被裁掉了一截：墙面可摆范围的上沿在屏幕外
    expect(frame.y + frame.h * ROOM_BOUNDS.livingroom.wall.minY).toBeLessThan(0);
    enter(d);
    const view = roomViewRect(d.display);
    const r0 = furnitureRect(frame, { id: 'wall_shelf', ...keepInView(frame, placementOf(state, 'wall_shelf')!, img, view) }, img);
    const c = { x: r0.x + r0.w / 2, y: r0.y + r0.h * 0.5 };
    d.swipe(c, { x: c.x, y: c.y - 300 }, { x: c.x, y: c.y - 900 });
    d.frame();
    const r = furnitureRect(frame, placementOf(state, 'wall_shelf')!, img);
    expect(r.y).toBeGreaterThanOrEqual(view.y - 0.01);
    expect(r.x + r.w / 2).toBeGreaterThanOrEqual(-0.01);
    expect(r.x + r.w / 2).toBeLessThanOrEqual(768.01);
    // 还能点到、拖回来
    d.tap(r.x + r.w / 2, r.y + r.h / 2);
    expect(d.frame()).toContain('⇄ 翻转');
    const before = placementOf(state, 'wall_shelf')!.bottom;
    d.swipe({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, { x: r.x + r.w / 2, y: r.y + r.h / 2 + 120 });
    d.frame();
    expect(placementOf(state, 'wall_shelf')!.bottom).toBeGreaterThan(before);
  });

  it('存档里的位置在这台设备上看不到（手机上摆在墙面最上沿、换到平板打开）：挪进屏幕画，点得到、拖得动', async () => {
    const { d, state, app, frame } = await launch(owns('wall_shelf'), 768, 1024);
    state.home.layout = [{ id: 'wall_shelf', room: 'livingroom', x: 0.72, bottom: ROOM_BOUNDS.livingroom.wall.minY }];
    d.frame();
    const img = app.images.get('furn_wall_shelf')!;
    expect(furnitureRect(frame, placementOf(state, 'wall_shelf')!, img).y + furnitureRect(frame, placementOf(state, 'wall_shelf')!, img).h).toBeLessThan(0);
    const shown = furnitureRect(frame, { id: 'wall_shelf', ...keepInView(frame, placementOf(state, 'wall_shelf')!, img, roomViewRect(d.display)) }, img);
    expect(shown.y).toBeGreaterThanOrEqual(roomViewRect(d.display).y - 0.01);
    enter(d);
    const c = { x: shown.x + shown.w / 2, y: shown.y + shown.h / 2 };
    d.tap(c.x, c.y);
    expect(d.frame()).toContain('⇄ 翻转');
    d.swipe(c, { x: c.x, y: c.y + 40 }, { x: c.x, y: c.y + 80 });
    d.frame();
    const r = furnitureRect(frame, placementOf(state, 'wall_shelf')!, img);
    expect(r.y).toBeGreaterThanOrEqual(roomViewRect(d.display).y - 0.01);
    expect(r.y).toBeGreaterThan(shown.y);
    // 手机上本来就看得到的位置不受影响
    expect(keepInView(frame, defaultPlacement('wall_shelf'), img, { x: -1e4, y: -1e4, w: 2e4, h: 2e4 })).toEqual({ x: 0.72, bottom: 0.33 });
  });

  it.each(['wall_shelf', 'sofa_cover'] as const)('短屏 375 × 667：%s 拖到右上角后避开「完成」按钮，点中心或从中心拖动都不会退出布置', async (id) => {
    const { d, state, app, frame } = await launch(owns(id), 375, 667);
    const img = app.images.get(`furn_${id}`)!;
    const doneTouchBottom = hudRow(d.display).y + 36 + 4;
    enter(d);
    const startRect = furnitureRect(frame, { id, ...keepInView(frame, placementOf(state, id)!, img, roomViewRect(d.display)) }, img);
    const c0 = { x: startRect.x + startRect.w / 2, y: startRect.y + startRect.h / 2 };
    d.swipe(c0, { x: 360, y: 120 }, { x: 360, y: 10 });
    d.frame();
    const r = furnitureRect(frame, placementOf(state, id)!, img);
    // 整件家具都在「完成」按钮触控区下面
    expect(r.y).toBeGreaterThan(doneTouchBottom);
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    // 点家具中心：选中它，不会误点「完成」退出布置
    d.tap(c.x, c.y);
    const afterTap = d.frame();
    expect(afterTap).toContain('布置中');
    expect(afterTap).toContain('⇄ 翻转');
    // 从中心按住拖动：能顺利移走，不会退出布置
    const before = { ...placementOf(state, id)! };
    d.swipe(c, { x: c.x - 40, y: c.y + 40 }, { x: c.x - 80, y: c.y + 80 });
    expect(d.frame()).toContain('布置中');
    expect(placementOf(state, id)!.bottom).toBeGreaterThan(before.bottom);
    expect(placementOf(state, id)!.x).toBeLessThan(before.x);
  });

  it('同一份存档换到平板 768 × 1024：墙面跳台和沙发罩都被挪到顶边时，保留存档里原本的前后顺序，跳台仍能点到', async () => {
    // 存档里沙发罩在更上面（bottom 0.24）、跳台在更下面（bottom 0.33），手机上跳台画在沙发罩前面
    const { d, state, app, frame } = await launch(owns('sofa_cover', 'wall_shelf'), 768, 1024);
    state.home.layout = [
      { id: 'sofa_cover', room: 'livingroom', x: 0.72, bottom: ROOM_BOUNDS.livingroom.wall.minY },
      { id: 'wall_shelf', room: 'livingroom', x: 0.72, bottom: 0.33 },
    ];
    d.frame();
    const view = roomViewRect(d.display);
    const shelfImg = app.images.get('furn_wall_shelf')!;
    const sofaImg = app.images.get('furn_sofa_cover')!;
    const shelfRect = furnitureRect(frame, { id: 'wall_shelf', ...keepInView(frame, placementOf(state, 'wall_shelf')!, shelfImg, view) }, shelfImg);
    const sofaRect = furnitureRect(frame, { id: 'sofa_cover', ...keepInView(frame, placementOf(state, 'sofa_cover')!, sofaImg, view) }, sofaImg);
    // 两件家具都被挪到了同一顶边，且沙发罩比跳台更宽更高
    expect(shelfRect.y).toBeCloseTo(view.y, 1);
    expect(sofaRect.y).toBeCloseTo(view.y, 1);
    expect(sofaRect.h).toBeGreaterThan(shelfRect.h);

    // 点跳台的中心和四角都能选中跳台（翻转后改的是跳台，不是沙发罩）
    enter(d);
    const points = [
      { x: shelfRect.x + shelfRect.w / 2, y: shelfRect.y + shelfRect.h / 2 },
      { x: shelfRect.x + 12, y: shelfRect.y + 12 },
      { x: shelfRect.x + shelfRect.w - 12, y: shelfRect.y + 12 },
      { x: shelfRect.x + 12, y: shelfRect.y + shelfRect.h - 12 },
      { x: shelfRect.x + shelfRect.w - 12, y: shelfRect.y + shelfRect.h - 12 },
    ];
    for (const pt of points) {
      d.tap(pt.x, pt.y);
      d.frame();
      const beforeFlip = !!placementOf(state, 'wall_shelf')!.flip;
      d.tapLabel('⇄ 翻转');
      d.frame();
      expect(!!placementOf(state, 'wall_shelf')!.flip).toBe(!beforeFlip);
      expect(placementOf(state, 'sofa_cover')!.flip).toBeUndefined();
    }

    // 存档里两件 bottom 相同、跳台排在沙发罩后面时，挪到顶边后同样保留跳台在前
    state.home.layout = [
      { id: 'sofa_cover', room: 'livingroom', x: 0.72, bottom: ROOM_BOUNDS.livingroom.wall.minY },
      { id: 'wall_shelf', room: 'livingroom', x: 0.72, bottom: ROOM_BOUNDS.livingroom.wall.minY },
    ];
    d.frame();
    const centerPt = points[0]!;
    const beforeBottom = placementOf(state, 'wall_shelf')!.bottom;
    d.swipe(centerPt, { x: centerPt.x, y: centerPt.y + 50 }, { x: centerPt.x, y: centerPt.y + 100 });
    d.frame();
    expect(placementOf(state, 'wall_shelf')!.bottom).toBeGreaterThan(beforeBottom);
    expect(placementOf(state, 'sofa_cover')!.bottom).toBe(ROOM_BOUNDS.livingroom.wall.minY);
  });

  it('「恢复默认」要点两次：第一次变「再点一次 确认」，第二次把这个房间恢复成默认摆法', async () => {
    const { d, state, at } = await launch(owns('window_cushion', 'plant'));
    enter(d);
    const c = at('window_cushion');
    d.swipe(c, { x: c.x + 30, y: c.y }, { x: c.x + 60, y: c.y });
    d.frame();
    d.tapLabel('恢复');
    expect(d.frame()).toContain('再点一次');
    expect(placementOf(state, 'window_cushion')).not.toEqual(defaultPlacement('window_cushion'));
    d.tapLabel('再点一次');
    d.frame();
    expect(placementOf(state, 'window_cushion')).toEqual(defaultPlacement('window_cushion'));
    expect(d.frame()).toContain('这个房间恢复成默认摆法了');
  });

  it('客厅点了一次「恢复」再切到卧室：确认取消，卧室要重新点两次，卧室的摆放不会被一下子重置', async () => {
    const { d, state } = await launch((s) => {
      s.cats.xiaoju.xp = balance().cat.levelXp[2]!;
      s.cats.xiaoju.level = 3;
      s.home.furnitureOwned.push('window_cushion', 'cardboard_box');
    });
    // 纸箱被搬进了卧室
    state.home.layout = [defaultPlacement('window_cushion'), { id: 'cardboard_box', room: 'bedroom', x: 0.4, bottom: 0.85 }];
    enter(d);
    d.tapLabel('恢复');
    expect(d.frame()).toContain('再点一次');
    d.tapLabel('卧室');
    const bedroom = d.frame();
    expect(bedroom).not.toContain('再点一次');
    expect(bedroom).toContain('恢复');
    d.tapLabel('恢复');
    expect(d.frame()).toContain('再点一次');
    expect(placementOf(state, 'cardboard_box')).toEqual({ id: 'cardboard_box', room: 'bedroom', x: 0.4, bottom: 0.85 });
    d.tapLabel('再点一次');
    d.frame();
    expect(placementOf(state, 'cardboard_box')).toEqual(defaultPlacement('cardboard_box'));
  });

  it('老存档拥有不认识的家具编号：读档后打开布置，仓库正常显示、不会卡住', async () => {
    const raw = freshState();
    raw.home.furnitureOwned = ['window_cushion', 'retired_sofa' as FurnitureId];
    raw.home.layout = [];
    raw.cats.xiaoju.furnitureUsed = ['window_cushion'];
    raw.diary.photos.push('photo_furn_window_cushion');
    raw.home.lastVisitAt = T0;
    const loaded = loadSave(JSON.stringify(raw), T0);
    if (loaded.kind !== 'ok') throw new Error(loaded.kind);
    const game = new Game(loaded.state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, share: new MockShare(), audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    d.frame();
    d.frame(1600);
    enter(d);
    const f = d.frame();
    expect(f).toContain('布置中');
    expect(f).toContain('窗边坐垫');
    d.tapLabel('窗边坐垫');
    d.frame();
    expect(placementOf(loaded.state, 'window_cushion')?.room).toBe('livingroom');
  });

  it('布置时点小橘不会摸到它', async () => {
    const { d, state, home } = await launch(owns('window_cushion'));
    enter(d);
    const r = home.catBounds;
    d.tap(r.x + r.w / 2, r.y + r.h / 2);
    d.frame();
    expect(state.cats.xiaoju.lastPetAt).toBeNull();
  });

  it('320 宽窄屏：相机、布置、设置三个圆按钮和名片互不重叠；名片进度改用短说法', async () => {
    const { d } = await launch(owns('window_cushion'), 320, 568);
    const top = homeTop(d.display, true, false, true);
    expect(top.decorate).not.toBeNull();
    expect(top.share!.x + top.share!.w).toBeLessThanOrEqual(top.decorate!.x);
    expect(top.decorate!.x + top.decorate!.w).toBeLessThanOrEqual(top.settings!.x);
    expect(top.hud.left + top.cardW).toBeLessThanOrEqual(top.share!.x - 8);
    expect(top.cardW).toBeGreaterThanOrEqual(150);
    expect(d.frame().some((t) => t.startsWith('还差 ') && t.endsWith(' 级'))).toBe(true);
  });
});

describe('房间按存档的摆放画家具', () => {
  it('只画这个房间的，翻转的左右镜像；按画的先后返回区域', () => {
    const calls: unknown[][] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => (...args: unknown[]) => { calls.push([key, ...args]); },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const images = { get: () => ({ width: 100, height: 50 }) } as unknown as Images;
    const frame = { x: 0, y: 0, w: 400, h: 800 };
    const rects = drawRoomContents(ctx, images, 'livingroom', [
      { id: 'tunnel', room: 'livingroom', x: 0.5, bottom: 0.8, flip: true },
      { id: 'rug', room: 'bedroom', x: 0.5, bottom: 0.87 },
      { id: 'plant', room: 'livingroom', x: 0.2, bottom: 0.7 },
    ], frame, 0, () => {});
    expect(rects.map((r) => r.id)).toEqual(['plant', 'tunnel']);
    const tunnelW = 400 * FURNITURE_SPOTS.tunnel.w;
    expect(rects[1]!.rect).toEqual({ x: 200 - tunnelW / 2, y: 640 - tunnelW / 2, w: tunnelW, h: tunnelW / 2 });
    expect(calls.some(([k, a, b]) => k === 'scale' && a === -1 && b === 1)).toBe(true);
    expect(calls.filter(([k]) => k === 'drawImage')).toHaveLength(2);
  });
});

describe('小猫会长大', () => {
  const saver = { saveFailed: false, save: () => true };
  const xpFor = (level: number) => balance().cat.levelXp[level - 1]!;
  type Bounds = { x: number; y: number; w: number; h: number };

  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, hold = false) {
    const state = freshState();
    state.home.lastVisitAt = T0;
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    if (hold) d.holdSubpackages();
    const share = new MockShare();
    const app = await startRender(game, d.display, saver, { minSplashMs: 0, share, audio: new MockAudio() });
    if (!hold) await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: { catBounds: Bounds } } }).scenes.home;
    return { app, d, state, game, share, home };
  }
  const goHome = (app: { go(s: 'home'): void }, d: ReturnType<typeof fakeDisplay>) => {
    app.go('home');
    d.frame();
    d.frame(1600);
  };
  /** 玩一次玩具升级：照片卡先收进日记，再等升级提示过去，直到出现纪念卡 */
  function untilCard(d: ReturnType<typeof fakeDisplay>): string[] {
    for (let i = 0; i < 12; i++) {
      const f = d.frame(700);
      if (f.includes('收进日记')) d.tapLabel('收进日记');
      else if (f.includes('收好')) return f;
      d.frame(2600);
    }
    throw new Error('没有出现纪念卡');
  }
  const cat = (drawn: string[]) => drawn.filter((p) => /\/cat_|^images\/cat_/.test(p));

  it('从 3 级升到 4 级：升级提示之后弹「小橘长大了」成长卡（小奶猫 → 少年猫），可分享，日记里有「少年」徽章', async () => {
    const { app, d, game, share } = await launch((s) => {
      addXp(s.cats.xiaoju, xpFor(4) - 1);
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    });
    expect(app.milestones).toEqual([]);
    goHome(app, d);
    game.playWithToy(0);
    d.frame();
    const card = untilCard(d);
    expect(card).toContain('小橘长大了 · 少年猫');
    expect(card).toContain('小奶猫');
    expect(card).toContain('少年猫');
    expect(card.join('')).toContain('小橘从毛茸茸的小奶猫');
    expect(d.drawnImages()).toEqual(expect.arrayContaining(['images/cat_idle.png', 'growth/images/cat_junior_idle.png']));
    d.tapLabel('分享');
    expect(share.shared[share.shared.length - 1]!.title).toBe('小橘从小奶猫长成少年猫啦');
    d.tapLabel('收好');
    expect(d.frame()).not.toContain('收好');
    app.go('diary');
    d.frame();
    d.tapLabel('少年');
    expect(d.frame()).toContain('小橘长大了 · 少年猫');
  });

  it('从 7 级升到 8 级：弹「小橘长大了 · 大橘」（少年猫 → 大橘）', async () => {
    const { app, d, game } = await launch((s) => {
      addXp(s.cats.xiaoju, xpFor(8) - 1);
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
    });
    expect(app.milestones).toEqual(['growJunior']);
    goHome(app, d);
    game.playWithToy(0);
    d.frame();
    const card = untilCard(d);
    expect(card).toContain('小橘长大了 · 大橘');
    expect(card.join('')).toContain('谢谢你一直陪着它');
    expect(d.drawnImages()).toEqual(expect.arrayContaining(['growth/images/cat_junior_idle.png', 'growth/images/cat_adult_idle.png']));
  });

  it('老档读入时已经 10 级：不弹成长卡，直接是大橘；日记里「少年」「大橘」徽章都能重看', async () => {
    const { app, d } = await launch((s) => addXp(s.cats.xiaoju, xpFor(10)));
    goHome(app, d);
    const f = d.frame(3000);
    expect(f).not.toContain('收好');
    expect(cat(d.drawnImages()).every((p) => p.startsWith('growth/images/cat_adult_'))).toBe(true);
    app.go('diary');
    d.frame();
    d.tapLabel('大橘');
    expect(d.frame()).toContain('小橘长大了 · 大橘');
    d.tapLabel('收好');
    d.frame();
    d.tapLabel('少年');
    expect(d.frame()).toContain('小橘长大了 · 少年猫');
  });

  it('成长分包没下载好时画小奶猫、体型不放大；下载好后换成少年猫，以脚底为准放大 1.08 倍', async () => {
    const { app, d, home } = await launch((s) => addXp(s.cats.xiaoju, xpFor(5)), true);
    goHome(app, d);
    d.frame();
    const before = cat(d.drawnImages());
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((p) => p.startsWith('images/cat_'))).toBe(true);
    const small = { ...home.catBounds };
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    d.frame();
    d.frame();
    const after = cat(d.drawnImages());
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((p) => p.startsWith('growth/images/cat_junior_'))).toBe(true);
    const big = home.catBounds;
    expect(big.w / small.w).toBeCloseTo(1.08, 5);
    expect(big.y + big.h).toBeCloseTo(small.y + small.h, 5);
    expect(big.x + big.w / 2).toBeCloseTo(small.x + small.w / 2, 5);
  });

  it('成长分包没好时打开「大橘」成长卡：两边写「加载中…」、不画小奶猫顶替，「分享」点不动；下载好后才能分享', async () => {
    const { app, d, share } = await launch((s) => addXp(s.cats.xiaoju, xpFor(10)), true);
    app.go('diary');
    d.frame();
    d.tapLabel('大橘');
    const card = d.frame();
    expect(card).toContain('小橘长大了 · 大橘');
    expect(card.filter((t) => t === '加载中…')).toHaveLength(2);
    expect(cat(d.drawnImages())).toEqual([]);
    d.tapLabel('分享');
    expect(share.shared).toEqual([]);
    expect(d.frame()).toContain('小橘长大了 · 大橘');
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    const ready = d.frame();
    expect(ready).not.toContain('加载中…');
    expect(d.drawnImages()).toEqual(expect.arrayContaining(['growth/images/cat_junior_idle.png', 'growth/images/cat_adult_idle.png']));
    d.tapLabel('分享');
    expect(share.shared).toHaveLength(1);
  });

  it('大橘的一张图首次解码失败：整只先画小奶猫（摸的时候不会来回变），切换场景重试成功后换成大橘', async () => {
    const { app, d } = await launch((s) => addXp(s.cats.xiaoju, xpFor(10)), true);
    const load = d.display.loadImage;
    let fail = true;
    d.display.loadImage = async (p: string) => {
      if (fail && p.endsWith('cat_adult_pet.png')) {
        fail = false;
        throw new Error('decode');
      }
      return load(p);
    };
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    goHome(app, d);
    d.frame();
    expect(cat(d.drawnImages()).every((p) => p.startsWith('images/cat_') || p.startsWith('content/images/cat_'))).toBe(true);
    app.go('diary');
    d.frame();
    app.go('home');
    for (let i = 0; i < 4; i++) await Promise.resolve();
    d.frame();
    d.frame();
    const after = cat(d.drawnImages());
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((p) => p.startsWith('growth/images/cat_adult_'))).toBe(true);
  });

  it('按在灰着的「分享」上、松手前立绘加载好：不分享；按钮位置固定，按「收好」松手不会落到「分享」上', async () => {
    const { app, d, share } = await launch((s) => addXp(s.cats.xiaoju, xpFor(10)), true);
    app.go('diary');
    d.frame();
    d.tapLabel('大橘');
    d.frame();
    const shareAt = d.labels.find((l) => l.text === '分享')!;
    const keepAt = d.labels.find((l) => l.text === '收好')!;
    d.touch('start', shareAt.x, shareAt.y);
    d.releaseSubpackages();
    await app.images.loadSubpackages(d.display);
    d.frame();
    // 加载前后两个按钮都在原来的位置
    expect(d.labels.find((l) => l.text === '分享')).toMatchObject({ x: shareAt.x, y: shareAt.y });
    expect(d.labels.find((l) => l.text === '收好')).toMatchObject({ x: keepAt.x, y: keepAt.y });
    d.touch('end', shareAt.x, shareAt.y);
    expect(share.shared).toEqual([]);
    expect(d.frame()).toContain('收好');
    // 现在能分享了：在「收好」上按下、滑到「分享」松手也不算
    d.swipe({ x: keepAt.x, y: keepAt.y }, { x: shareAt.x, y: shareAt.y });
    expect(share.shared).toEqual([]);
    d.tapLabel('分享');
    expect(share.shared).toHaveLength(1);
    d.tapLabel('收好');
    expect(d.frame()).not.toContain('收好');
  });

  it('同一局里摸猫从 2 级升到 3 级（没拍新照片）：马上开始预下载成长立绘，到 4 级时少年猫已就绪', async () => {
    const { app, d, game, state } = await launch((s) => addXp(s.cats.xiaoju, xpFor(3) - 1));
    goHome(app, d);
    expect(state.cats.xiaoju.level).toBe(2);
    expect(app.images.packageStatus('growth')).toBe('waiting');
    const photos = state.diary.photos.length;
    expect(game.pet().ok).toBe(true);
    expect(state.cats.xiaoju.level).toBe(3);
    expect(state.diary.photos.length).toBe(photos);
    await app.images.loadSubpackages(d.display);
    expect(app.images.packageStatus('growth')).toBe('ready');
  });

  it('低等级（1～2 级）不下载成长分包，日记照片先下；3 级起预下载', async () => {
    const low = await launch((s) => addXp(s.cats.xiaoju, xpFor(2)));
    expect(low.app.images.packageStatus('photos')).toBe('ready');
    expect(low.app.images.packageStatus('growth')).toBe('waiting');
    const near = await launch((s) => addXp(s.cats.xiaoju, xpFor(3)));
    await near.app.images.loadSubpackages(near.d.display);
    expect(near.app.images.packageStatus('growth')).toBe('ready');
  });

  it('大橘放大 1.15 倍后脚底不踩到工具栏', async () => {
    const { app, d, home } = await launch((s) => addXp(s.cats.xiaoju, xpFor(9)));
    goHome(app, d);
    const r = home.catBounds;
    expect(r.y + r.h).toBeLessThanOrEqual(homeDock(d.display, false).dock.y);
  });

  it('猫房名片按现在的成长阶段画小橘', async () => {
    const { app, d, state } = await launch((s) => addXp(s.cats.xiaoju, xpFor(9)));
    goHome(app, d);
    const images = app.images;
    d.frame();
    drawHomeCard(d.display.ctx, images, state, 'livingroom', images.get('bg_home_livingroom')!, images.get('cat_adult_idle')!, 'day');
    expect(d.drawnImages()).toContain('growth/images/cat_adult_idle.png');
  });
});

describe('照片卡：留白日记、拍摄日期与拍立得明信片', () => {
  type Rect = { x: number; y: number; w: number; h: number };
  type Layout = { card: Rect; button: Rect; share: Rect | null; save: Rect | null };
  async function open(id: string, share: MockShare, width = W, height = H, edit: (s: ReturnType<typeof freshState>) => void = () => {}) {
    const state = freshState();
    state.home.lastVisitAt = T0;
    state.diary.photos.push(id);
    edit(state);
    const game = new Game(state, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(width, height);
    const analytics = new MemoryAnalytics();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share, analytics });
    await app.images.loadSubpackages(d.display);
    app.go('diary');
    d.frame();
    app.showPhoto(id);
    const labels = d.frame(500);
    const a = app as unknown as { photo: unknown; photoLayout(p: unknown): Layout };
    return { app, d, state, analytics, labels, layout: () => a.photoLayout(a.photo) };
  }
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

  it('标题下面是留白日记；老照片没有日期写「回忆里的某一天」，有日期写「YYYY.MM.DD · 第 N 天」', async () => {
    const old = await open('photo_daily_04', new MockShare());
    expect(old.labels).toContain('拖鞋失踪案');
    expect(old.labels.join('')).toContain('找了二十分钟，它一直坐在床边看着我。');
    expect(old.labels).toContain('回忆里的某一天');
    const dated = await open('photo_daily_04', new MockShare(), W, H, (s) => (s.diary.photoDates.photo_daily_04 = new Date(2026, 10, 18, 10).getTime()));
    expect(dated.labels.some((t) => /^2026\.11\.18 · 第 \d+ 天$/.test(t))).toBe(true);
  });

  it.each([320, 375])('%i 宽：「发给好友」「存成明信片」「关闭」一排三个，互不重叠、都在卡片里、放得下五个字', async (width) => {
    const { labels, layout } = await open('photo_toy_01', new MockShare(), width, 640);
    for (const t of ['发给好友', '存成明信片', '关闭']) expect(labels).toContain(t);
    const L = layout();
    const rs = [L.share!, L.save!, L.button];
    for (let i = 0; i < rs.length; i++) {
      expect(rs[i]!.x).toBeGreaterThanOrEqual(L.card.x);
      expect(rs[i]!.x + rs[i]!.w).toBeLessThanOrEqual(L.card.x + L.card.w);
      expect(rs[i]!.w).toBeGreaterThanOrEqual(5 * 15);
      if (i > 0) expect(rs[i]!.x).toBeGreaterThanOrEqual(rs[i - 1]!.x + rs[i - 1]!.w + 6);
      expect(rs[i]!.y).toBe(L.button.y);
    }
  });

  it.each([[320, 568], [375, 667], [390, 844]])('%i × %i：标题、说明、两行留白日记、日期、按钮从上到下不重叠（新照片、带角标的也一样）', async (width, height) => {
    const { app } = await open('photo_toy_01', new MockShare(), width, height);
    type R = { x: number; y: number; w: number; h: number };
    const a = app as unknown as { photoLayout(p: unknown): { titleY: number; subY: number; captionY: number; dateY: number; button: R; card: R } };
    for (const id of ['photo_toy_01', 'photo_daily_03', 'photo_dream_01']) {
      for (const fresh of [false, true]) {
        const L = a.photoLayout({ id, fresh, start: 0 });
        if (fresh) {
          expect(L.subY - 7).toBeGreaterThanOrEqual(L.titleY + 9);
          expect(L.captionY).toBeGreaterThanOrEqual(L.subY + 6);
        } else expect(L.captionY).toBeGreaterThanOrEqual(L.titleY + 9);
        // 两行留白日记（每行 18）在日期上面，日期（11 号字）在按钮上面
        expect(L.captionY + 36).toBeLessThanOrEqual(L.dateY - 6);
        expect(L.dateY + 6).toBeLessThanOrEqual(L.button.y - 4);
        expect(L.button.y + L.button.h).toBeLessThanOrEqual(L.card.y + L.card.h);
      }
    }
  });

  it('从「关闭」按下滑到「存成明信片」松手：不存、不关；反过来也不关', async () => {
    const share = new MockShare();
    const { d, app } = await open('photo_toy_01', share);
    type R = { x: number; y: number; w: number; h: number };
    const a = app as unknown as { photo: unknown; photoLayout(p: unknown): { button: R; save: R } };
    const L = a.photoLayout(a.photo);
    const c = (r: R) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    d.swipe(c(L.button), c(L.save));
    await Promise.resolve();
    expect(share.savedToAlbum).toEqual([]);
    expect(d.frame()).toContain('存成明信片');
    d.swipe(c(L.save), c(L.button));
    await Promise.resolve();
    expect(share.savedToAlbum).toEqual([]);
    expect(d.frame()).toContain('关闭');
  });

  it('家具照片保留「晒晒我家」', async () => {
    const { labels } = await open('photo_furn_window_cushion', new MockShare(), W, H, (s) => {
      s.home.furnitureOwned.push('window_cushion');
      s.home.layout.push(defaultPlacement('window_cushion'));
    });
    expect(labels).toContain('晒晒我家');
    expect(labels).not.toContain('发给好友');
    expect(labels).toContain('存成明信片');
  });

  it('存成明信片：存好提示可以发朋友圈并上报 save_postcard；拒绝相册权限只柔和提示、不上报', async () => {
    const share = new MockShare();
    const ok = await open('photo_toy_01', share);
    ok.d.tapLabel('存成明信片');
    await flush();
    expect(share.savedToAlbum).toEqual([`mock://card/${share.renderCalls}`]);
    expect(ok.d.frame(16).join('')).toContain('明信片已保存，可以发给朋友晒晒啦');
    expect(ok.analytics.events.map((e) => e.event)).toContain('save_postcard');

    const denied = new MockShare();
    denied.saveResult = 'denied';
    const no = await open('photo_toy_01', denied);
    no.d.tapLabel('存成明信片');
    await flush();
    expect(denied.savedToAlbum).toEqual([]);
    expect(no.d.frame(16).join('')).toContain('没有相册权限，下次想存图时可以在右上角设置里打开哦');
    expect(no.analytics.events.map((e) => e.event)).not.toContain('save_postcard');
  });

  it('平台不提供存相册（现在的微信版，隐私条款补好前）：不显示「存成明信片」，两个按钮', async () => {
    const share = new MockShare();
    (share as { saveToAlbum?: unknown }).saveToAlbum = undefined;
    const { labels, layout } = await open('photo_toy_01', share);
    expect(labels).toContain('发给好友');
    expect(labels).not.toContain('存成明信片');
    expect(layout().save).toBeNull();
  });

  it('不能分享但能存图（网页版普通网址）：照样显示「存成明信片」，排在左边，点了能存', async () => {
    const share = new MockShare(false);
    const { d, labels, layout } = await open('photo_toy_01', share);
    expect(labels).not.toContain('发给好友');
    expect(labels).toContain('存成明信片');
    const L = layout();
    expect(L.share).toBeNull();
    expect(L.save).not.toBeNull();
    expect(L.save!.x).toBeLessThan(L.button.x);
    d.tapLabel('存成明信片');
    await flush();
    expect(share.savedToAlbum.length).toBe(1);
  });
});

describe('门边便利贴', () => {
  type Rect = { x: number; y: number; w: number; h: number };
  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, d = fakeDisplay()) {
    const state = freshState();
    state.home.lastVisitAt = T0 - 2 * balance().home.offlineNoteAfterMs;
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.3]), adConfig: () => DEFAULT_AD_CONFIG });
    const share = new MockShare();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: { layout(): { notePin: Rect | null; hint: Rect | null; dock: Rect } } } }).scenes.home;
    return { app, d, state, share, home };
  }
  const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

  it('回家看到小纸条后，工具栏上方左边有便利贴；点开重看，能「转发这句话」，「收起」关掉', async () => {
    const { app, d, share, home } = await launch();
    expect(home.layout().notePin).toBeNull();
    app.go('home');
    d.frame();
    for (let i = 0; i < 4; i++) d.frame(1000);
    const note = (app as unknown as { offlineNote: string }).offlineNote;
    expect(note).toBeTruthy();
    const pin = home.layout().notePin!;
    expect(pin).not.toBeNull();
    expect(pin.y + pin.h).toBeLessThanOrEqual(home.layout().dock.y);
    expect(pin.x).toBeGreaterThanOrEqual(12);
    d.tap(center(pin).x, center(pin).y);
    const paper = d.frame();
    expect(paper).toContain('今天的小纸条');
    expect(paper.join('')).toContain(note);
    d.tapLabel('转发这句话');
    expect(share.shared[share.shared.length - 1]!.title.startsWith('我家小橘今天')).toBe(true);
    d.tapLabel('收起');
    expect(d.frame()).not.toContain('今天的小纸条');
  });

  it.each(['游戏先跨天', '分享先读取标题'])('跨过零点再回拨：昨天的便利贴和分享标题均已过期（%s）', async (first) => {
    const state = freshState();
    const yesterday = new Date(2026, 10, 16, 23, 59).getTime();
    let now = yesterday;
    state.home.lastVisitAt = now - 2 * balance().home.offlineNoteAfterMs;
    const game = new Game(state, { now: () => now, rng: sequenceRng([0.3]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const share = new MockShare();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: { layout(): { notePin: Rect | null } } } }).scenes.home;
    app.go('home');
    d.frame();
    const note = app.offlineNote;
    expect(note).toBeTruthy();
    expect(home.layout().notePin).not.toBeNull();
    expect(share.defaultCard?.title).toBe(noteShareTitle(note!));
    const fallback = '来看看我家小橘今天又做了什么';
    now = new Date(2026, 10, 17, 0, 1).getTime();
    if (first === '游戏先跨天') game.refreshDay();
    else {
      expect(share.defaultCard?.title).toBe(fallback);
      expect(home.layout().notePin).toBeNull();
    }
    now = yesterday;
    expect(app.offlineNote).toBeNull();
    expect(home.layout().notePin).toBeNull();
    expect(share.defaultCard?.title).toBe(fallback);

    app.go('workshop');
    now = yesterday + 2 * balance().home.offlineNoteAfterMs;
    app.go('home');
    expect(home.layout().notePin).not.toBeNull();
    expect(share.defaultCard?.title).toBe(noteShareTitle(app.offlineNote!));
  });

  it('矮屏上便签图标落在心愿说明上时：点图标一次就能展开或收起纸条', async () => {
    // 便签图标和心愿说明是否重叠取决于屏幕高度：扫一遍矮屏，重叠的那些都要验证
    let found = 0;
    for (const height of [320, 340, 360, 380, 400, 420, 440]) {
      const { app, d, home } = await launch((s) => { s.cats.xiaoju.level = 3; }, fakeDisplay(320, height));
      app.go('home');
      d.frame();
      d.tapLabel('今日心愿');
      d.frame();
      const { notePin, hint } = home.layout();
      if (!notePin || !hint) continue;
      const p = center(notePin);
      if (!inside(p, hint)) continue;
      found++;
      d.tap(p.x, p.y);
      expect(d.frame(), `${height}`).toContain('今天的小纸条');
      d.tap(p.x, p.y);
      expect(d.frame(), `${height}`).not.toContain('今天的小纸条');
      expect(home.layout().hint, `${height}`).not.toBeNull();
    }
    expect(found).toBeGreaterThan(0);
  });

  it('短屏上纸条盖住了名片下面的心愿说明：点「转发这句话」是转发，不会点到心愿说明', async () => {
    type L = { notePin: Rect | null; notePaper: { share: Rect } | null; hint: Rect | null; wish: Rect | null };
    let found = false;
    for (const height of [480, 440, 400, 380, 360]) {
      const state = freshState();
      state.home.lastVisitAt = T0 - 2 * balance().home.offlineNoteAfterMs;
      const game = new Game(state, { now: () => T0, rng: sequenceRng([0.3]), adConfig: () => DEFAULT_AD_CONFIG });
      const d = fakeDisplay(320, height);
      const share = new MockShare();
      const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share, audio: new MockAudio() });
      await app.images.loadSubpackages(d.display);
      const home = (app as unknown as { scenes: { home: { layout(): L } } }).scenes.home;
      app.go('home');
      d.frame();
      for (let i = 0; i < 4; i++) d.frame(1000);
      const wish = home.layout().wish;
      const pin = home.layout().notePin;
      if (!wish || !pin) continue;
      d.tap(center(wish).x, center(wish).y);
      d.frame();
      d.tap(center(pin).x, center(pin).y);
      d.frame();
      const L = home.layout();
      if (!L.hint || !L.notePaper) continue;
      const s = L.notePaper.share;
      const overlap = s.x < L.hint.x + L.hint.w && L.hint.x < s.x + s.w && s.y < L.hint.y + L.hint.h && L.hint.y < s.y + s.h;
      if (!overlap) continue;
      found = true;
      // 点在按钮和心愿说明重叠的那一块
      const x = (Math.max(s.x, L.hint.x) + Math.min(s.x + s.w, L.hint.x + L.hint.w)) / 2;
      const y = (Math.max(s.y, L.hint.y) + Math.min(s.y + s.h, L.hint.y + L.hint.h)) / 2;
      d.tap(x, y);
      expect(share.shared).toHaveLength(1);
      expect(share.shared[0]!.title.startsWith('我家小橘今天')).toBe(true);
      break;
    }
    expect(found).toBe(true);
  });

  it('新手教程、布置模式时不显示便利贴', async () => {
    const tut = await launch((s) => (s.tutorialActive = true));
    tut.app.go('home');
    tut.d.frame();
    expect(tut.home.layout().notePin).toBeNull();
    const deco = await launch((s) => {
      s.home.furnitureOwned.push('window_cushion');
      s.home.layout.push(defaultPlacement('window_cushion'));
      s.cats.xiaoju.furnitureUsed.push('window_cushion');
      s.diary.photos.push('photo_furn_window_cushion');
    });
    deco.app.go('home');
    deco.d.frame();
    for (let i = 0; i < 4; i++) deco.d.frame(1000);
    expect(deco.home.layout().notePin).not.toBeNull();
    deco.d.tapLabel('布置');
    deco.d.frame();
    expect(deco.home.layout().notePin).toBeNull();
  });
});

describe('门口与小橘自己溜出门', () => {
  afterEach(() => resetBalance());
  type R = { x: number; y: number; w: number; h: number };
  type HomeL = { tabs: R; tray: R; basket: { image: R; tag: R } | null; outBox: { left: R | null; right: R } | null; outChip: R | null; cat: R };
  const c = (r: R) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, width = W, clock = { now: T0 }, height = H) {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[5]!);
    state.home.lastVisitAt = clock.now - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = clock.now;
    edit(state);
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(width, height);
    const share = new MockShare();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: { random: () => number; layout(): HomeL; traySlot(tray: R, i: number): R } } }).scenes.home;
    app.go('home');
    d.frame();
    return { app, d, state, game, home, clock };
  }
  const catDrawn = (d: ReturnType<typeof fakeDisplay>) => d.drawnImages().some((p) => /\/cat_|^images\/cat_/.test(p));

  it.each([320, 390])('%i 宽：6 级时「客厅 / 卧室 / 门口」三格，都在屏幕里；5 级只有两格', async (width) => {
    const { d, home } = await launch(() => {}, width);
    const labels = d.frame();
    for (const t of ['客厅', '卧室', '门口']) expect(labels).toContain(t);
    const tabs = home.layout().tabs;
    expect(tabs.x).toBeGreaterThanOrEqual(12);
    expect(tabs.x + tabs.w).toBeLessThanOrEqual(width - 12);
    const low = await launch((s) => {
      s.cats.xiaoju.level = 5;
      s.cats.xiaoju.xp = balance().cat.levelXp[4]!;
    }, width);
    expect(low.d.frame()).not.toContain('门口');
  });

  it.each([[320, 568], [320, 844], [390, 844], [960, 540]])('%i × %i：成猫进门和走向右侧家具时，整段路都避开篮子和标签', async (width, height) => {
    const { app, d, home, state } = await launch((s) => {
      addXp(s.cats.xiaoju, balance().cat.levelXp[7]!);
      s.home.furnitureOwned.push('plant');
      s.home.layout.push({ ...defaultPlacement('plant'), room: 'entrance', x: 0.9, bottom: 0.82 });
      s.cats.xiaoju.furnitureUsed.push('plant');
      s.diary.photos.push('photo_furn_plant');
    }, width, { now: T0 }, height);
    home.random = () => 0;
    d.tapLabel('门口');
    d.frame();
    const { image, tag } = home.layout().basket!;
    const tabs = home.layout().tabs;
    for (const r of [image, tag]) {
      expect(r.x).toBeGreaterThan(width / 2);
      expect(r.x + r.w).toBeLessThanOrEqual(width - 8);
      expect(r.y + r.h).toBeLessThanOrEqual(tabs.y - 8);
    }
    const walk = () => {
      const startX = c(home.layout().cat).x;
      for (let i = 0; i < 16; i++) {
        d.frame(100);
        const cat = home.layout().cat;
        expect(cat.x).toBeGreaterThanOrEqual(0);
        // 整张立绘加上按压、回弹各自向外的余量，标签也算在内
        expect(cat.x + cat.w * 1.05 + 6).toBeLessThanOrEqual(Math.min(image.x, tag.x));
        expect(home.layout().basket).toEqual({ image, tag });
      }
      expect(c(home.layout().cat).x - startX).toBeGreaterThan(4);
    };
    walk();
    app.go('workshop');
    app.go('home');
    expect(d.frame()).toContain('偷偷闻了一下猫草');
    walk();
    const cat = c(home.layout().cat);
    d.tap(cat.x, cat.y);
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    expect(d.frame()).not.toContain('门口小篮子');
    d.tap(tag.x + 2, tag.y + tag.h - 1);
    expect(d.frame()).toContain('门口小篮子');
  });

  it('门口的小篮子：点开面板，放一件鱼干拼盘，篮子显示装好了；再「取回」放回家里', async () => {
    const { d, state, home } = await launch((s) => (s.home.food = ['food_2', 'food_3']));
    d.tapLabel('门口');
    d.frame();
    const basket = home.layout().basket!;
    expect(basket).not.toBeNull();
    expect(d.drawnImages()).toContain('growth/images/ui_basket_empty.png');
    d.tap(c(basket.image).x, c(basket.image).y);
    const sheet = d.frame();
    expect(sheet).toContain('门口小篮子');
    expect(sheet).toContain('篮子还空着');
    // 只列 3 级以上：鱼干拼盘一格
    const slot = (home as unknown as { basket: { layout(): { slot(i: number): R } } }).basket.layout().slot(0);
    d.tap(c(slot).x, c(slot).y);
    expect(state.home.basket).toEqual({ item: 'food_3' });
    expect(state.home.food).toEqual(['food_2']);
    expect(d.frame()).toContain('篮子里：鱼干拼盘');
    d.tapLabel('取回');
    expect(state.home.basket).toBeNull();
    expect(state.home.food).toEqual(['food_2', 'food_3']);
    d.tapLabel('好了');
    d.frame();
    expect(d.frame()).not.toContain('门口小篮子');
  });

  it('小橘在外面：所有房间都没有它，门边纸条说它溜出去了；玩具零食栏提示它出门了', async () => {
    const { d, home } = await launch((s) => {
      s.home.food = ['food_3'];
      s.home.outing = { departAt: T0 - 30 * 60_000, returnAt: T0 + 2 * 3_600_000, packedItem: 'food_4', spot: 'garden' };
    });
    const f = d.frame();
    expect(f.join('')).toContain('窗纱被顶开了一道缝，小橘自己溜出去逛了');
    expect(f.join('')).toContain('门口篮子里的热乎猫饭不见了');
    expect(catDrawn(d)).toBe(false);
    const L = home.layout();
    const slot = home.traySlot(L.tray, 0);
    d.tap(c(slot).x, c(slot).y);
    expect(d.frame().join('')).toContain('小橘溜出门玩啦，等它回来再给它吧');
    d.tapLabel('收起');
    const closed = d.frame();
    expect(closed).toContain('小橘出门了');
    d.tapLabel('小橘出门了');
    expect(d.frame().join('')).toContain('窗纱被顶开了一道缝');
  });

  it('摇摇零食袋：先问一句，再点「叫它回来」它就回家了（有点不情愿）；当天不能再摇', async () => {
    const { d, state } = await launch((s) => {
      s.home.outing = { departAt: T0 - 30 * 60_000, returnAt: T0 + 2 * 3_600_000, packedItem: null, spot: 'alley' };
    });
    d.frame();
    d.tapLabel('摇摇零食袋');
    expect(d.frame().join('')).toContain('摇响零食袋把小橘叫回来？叫回来就没有散步小礼物哦');
    d.tapLabel('叫它回来');
    const back = d.frame(16);
    expect(state.home.outing).toBeNull();
    expect(state.home.recallUsedToday).toBe(true);
    expect(back).toContain('本来还想再逛一会儿的……');
    expect(catDrawn(d)).toBe(true);
    state.home.outing = { departAt: T0, returnAt: T0 + 3_600_000, packedItem: null, spot: 'alley' };
    const again = d.frame();
    expect(again.join('')).toContain('窗纱被顶开了一道缝');
    expect(again).not.toContain('摇摇零食袋');
  });

  it('回家时它已经自己回来了：先弹「小橘自己溜回来了」（照片、纪念卡排在后面），收进藏宝盒后日记里能看到', async () => {
    // 这里看常驻藏品（「1 / 18」）；四季拾遗另有测试
    configureBalance({ outing: { seasonChance: 0, seasonChanceGarden: 0 } });
    const { app, d, state } = await launch((s) => {
      s.home.outing = { departAt: T0 - 3 * 3_600_000, returnAt: T0 - 3_600_000, packedItem: 'cloth_3', spot: 'garden' };
    });
    const card = d.frame(100);
    expect(card).toContain('小橘自己溜回来了');
    expect(card).toContain('今天去了巷口的花坛');
    expect(card).toContain('新发现');
    const a = state.home.pendingArrival!;
    // 秋天出门也可能叼回四季拾遗，按全部 30 件查名字
    const name = treasureDef(a.treasure).name;
    expect(card).toContain(name);
    expect(card.join('')).toContain('揣走了篮子里的小布球');
    // 刚出现 0.3 秒内按下的不算
    d.tapLabel('收进藏宝盒');
    expect(state.home.pendingArrival).not.toBeNull();
    d.frame(400);
    d.tapLabel('收进藏宝盒');
    expect(state.home.pendingArrival).toBeNull();
    expect(d.frame()).not.toContain('小橘自己溜回来了');
    app.go('diary');
    d.frame();
    d.tapLabel('藏宝盒');
    const box = d.frame();
    expect(box).toContain('小橘往家里叼回了 1 / 18 件宝贝');
    expect(box).toContain(name);
    expect(box).toContain('×1');
    d.tapLabel(name);
    const detail = d.frame();
    expect(detail.some((t) => t.includes('已叼回 1 次'))).toBe(true);
    d.tap(5, 5);
    expect(d.frame().some((t) => t.includes('已叼回 1 次'))).toBe(false);
  });

  it('待在家里到了回来的时间：小橘回来、弹出它叼回来的东西', async () => {
    const clock = { now: T0 };
    const { d, state } = await launch((s) => {
      s.home.outing = { departAt: T0 - 30 * 60_000, returnAt: T0 + 60_000, packedItem: null, spot: 'alley' };
    }, W, clock);
    d.frame();
    expect(catDrawn(d)).toBe(false);
    clock.now = T0 + 2 * 60_000;
    d.frame(16);
    const f = d.frame(400);
    expect(state.home.outing).toBeNull();
    expect(f).toContain('小橘自己溜回来了');
  });

  it('320 宽：收起纸条后的「小橘出门了」在切换栏上方，点「门口」正中能进门口', async () => {
    const { d, home } = await launch((s) => {
      s.home.outing = { departAt: T0 - 30 * 60_000, returnAt: T0 + 2 * 3_600_000, packedItem: null, spot: 'alley' };
    }, 320);
    d.frame();
    d.tapLabel('收起');
    d.frame();
    const L = home.layout();
    expect(L.outChip!.y + L.outChip!.h).toBeLessThanOrEqual(L.tabs.y - 4);
    const door = d.labels.find((l) => l.text === '门口')!;
    d.tap(door.x, door.y);
    d.frame();
    expect((home as unknown as { room: string }).room).toBe('entrance');
  });

  it.each([390, 320])('%i 宽：篮子面板里库存多（12 份食物 + 1 件玩具），往上拖能选到最后一件玩具', async (width) => {
    const { d, state, home } = await launch((s) => {
      s.home.food = Array.from({ length: 12 }, () => 'food_3' as const);
      s.home.toys = [{ item: 'wood_4', usesLeft: 2 }];
    }, width);
    d.tapLabel('门口');
    d.frame();
    const b = home.layout().basket!;
    d.tap(c(b.tag).x, b.tag.y + b.tag.h - 1);
    d.frame();
    const sheet = (home as unknown as { basket: { layout(): { view: R; slot(i: number): R } } }).basket;
    const view = sheet.layout().view;
    for (let i = 0; i < 4; i++) {
      d.swipe({ x: c(view).x, y: view.y + view.h - 10 }, { x: c(view).x, y: view.y + view.h - 60 }, { x: c(view).x, y: view.y + 10 });
      d.frame();
    }
    const last = sheet.layout().slot(12);
    expect(last.y).toBeGreaterThanOrEqual(view.y - 1);
    expect(last.y + last.h).toBeLessThanOrEqual(view.y + view.h + 1);
    d.tap(c(last).x, c(last).y);
    expect(state.home.basket).toEqual({ item: 'wood_4', usesLeft: 2 });
  });

  it('在家里切到后台两小时再回来：补一次回家结算，小橘可能已经趁这段时间溜出门', async () => {
    const clock = { now: T0 };
    configureBalance({ outing: { baseChance: 1, basketChance: 1, minDurationMs: 120 * 60_000, maxDurationMs: 180 * 60_000 } });
    try {
      const { d, state } = await launch(() => {}, W, clock);
      d.frame();
      expect(state.home.outing).toBeNull();
      d.setVisible(false);
      clock.now = T0 + 2 * 3_600_000;
      d.setVisible(true);
      const f = d.frame();
      expect(state.home.outing).not.toBeNull();
      expect(f.join('')).toContain('窗纱被顶开了一道缝');
    } finally {
      resetBalance();
    }
  });

  it('读档时礼物里的携带物品编号坏了：进家照常弹出「小橘自己溜回来了」，不卡住', async () => {
    const raw = freshState();
    addXp(raw.cats.xiaoju, balance().cat.levelXp[5]!);
    raw.home.lastVisitAt = T0;
    raw.home.treasures = { tr_ginkgo: { count: 1, firstAt: T0 - 3_600_000 } };
    (raw.home as unknown as Record<string, unknown>).pendingArrival = {
      returnedAt: T0 - 3_600_000, spot: 'garden', packedItem: 'pizza_9', treasure: 'tr_ginkgo', isNewTreasure: true,
      count: 1, bonusCoins: 0, bonusMood: 0, bonusPhoto: null, neighborNote: null,
    };
    const loaded = loadSave(JSON.stringify(raw), T0);
    if (loaded.kind !== 'ok') throw new Error(loaded.kind);
    const game = new Game(loaded.state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    app.go('home');
    expect(() => d.frame(400)).not.toThrow();
    expect(d.frame()).toContain('小橘自己溜回来了');
  });

  it('日记：6 级有「小橘的日记 / 藏宝盒」两个标签；5 级、没有藏品时没有藏宝盒', async () => {
    const { app, d } = await launch();
    app.go('diary');
    const f = d.frame();
    expect(f).toContain('小橘的日记');
    expect(f).toContain('藏宝盒');
    const low = await launch((s) => {
      s.cats.xiaoju.level = 5;
      s.cats.xiaoju.xp = balance().cat.levelXp[4]!;
    });
    low.app.go('diary');
    expect(low.d.frame()).not.toContain('藏宝盒');
  });
});

describe('PR C：邻居口信、久别重逢、家具偏爱站位、藏宝盒晒图', () => {
  type R = { x: number; y: number; w: number; h: number };
  type Spot = { x: number; y: number };
  type HomeInternals = { random: () => number; walk: { to: Spot } | null; spots: Record<string, Spot>; bubble: { text: string } | null };
  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, share = new MockShare(), clock = { now: T0 }, size?: { w: number; h: number }) {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[5]!);
    state.home.lastVisitAt = clock.now - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = clock.now;
    edit(state);
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = size ? fakeDisplay(size.w, size.h) : fakeDisplay();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, share, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: HomeInternals } }).scenes.home;
    return { app, d, state, home, share };
  }

  /** 离开 hours 小时；这些测试只看久别重逢，今天的出门次数先占满，小橘不会趁机出门 */
  const away = (hours: number) => (s: ReturnType<typeof freshState>) => {
    s.home.lastVisitAt = T0 - hours * 3_600_000;
    s.home.outingsDay = dayKeyOf(T0);
    s.home.outingsToday = balance().outing.maxPerDay;
  };

  it('小橘回来时带了邻居的口信：礼物卡下面是口信纸条和邻居头像', async () => {
    const text = NEIGHBOR_NOTES.ajian[0]!;
    const { app, d } = await launch((s) => {
      s.home.treasures = { tr_woodcurl: { count: 1, firstAt: T0 - 3_600_000 } };
      s.home.pendingArrival = {
        returnedAt: T0 - 3_600_000, spot: 'workshop_ajian', packedItem: null, treasure: 'tr_woodcurl', isNewTreasure: true,
        count: 1, bonusCoins: 0, bonusMood: 0, bonusPhoto: null, neighborNote: { customer: 'ajian', text },
      };
    });
    app.go('home');
    const f = d.frame(400);
    expect(f).toContain('小橘自己溜回来了');
    expect(f.join('')).toContain(text.slice(0, 10));
    expect(d.drawnImages()).toContain('images/npc_ajian.png');
    // 卡片变高了，「收进藏宝盒」照样点得到
    d.frame(400);
    d.tapLabel('收进藏宝盒');
    expect(d.frame()).not.toContain('小橘自己溜回来了');
  });

  it('离开 6 小时以上回家：先「……」愣 0.9 秒，再走过来冒一句；离开 2 小时没有', async () => {
    const long = await launch(away(7));
    long.app.go('home');
    expect(long.d.frame()).toContain('……');
    expect(long.home.walk).toBeNull();
    const after = long.d.frame(1000);
    expect(after).not.toContain('……');
    expect(after.some((t) => ['哼，终于想起回家啦', '装作不在意，其实尾巴已经翘起来了', '慢吞吞蹭过来靠在你脚边'].includes(t))).toBe(true);
    const short = await launch(away(2));
    short.app.go('home');
    expect(short.d.frame()).not.toContain('……');
  });

  it('复审回归：矮窗口里带口信的礼物卡整张放进安全区，「收进藏宝盒」点得到、能关掉', async () => {
    const arrival = (s: ReturnType<typeof freshState>) => {
      s.home.treasures = { tr_woodcurl: { count: 1, firstAt: T0 - 3_600_000 } };
      s.home.pendingArrival = {
        returnedAt: T0 - 3_600_000, spot: 'workshop_ajian', packedItem: null, treasure: 'tr_woodcurl', isNewTreasure: true,
        count: 1, bonusCoins: 0, bonusMood: 0, bonusPhoto: null, neighborNote: { customer: 'ajian', text: NEIGHBOR_NOTES.ajian[0]! },
      };
    };
    for (const size of [{ w: 375, h: 560 }, { w: 320, h: 480 }, { w: 320, h: 420 }]) {
      const { app, d } = await launch(arrival, new MockShare(), { now: T0 }, size);
      app.go('home');
      d.frame(400);
      expect(d.frame(400)).toContain('小橘自己溜回来了');
      const keep = d.labels.find((l) => l.text === '收进藏宝盒')!;
      expect(keep.y + 23, `${size.w}×${size.h}`).toBeLessThanOrEqual(size.h - d.display.safeArea.bottom);
      expect(keep.y - 23).toBeGreaterThanOrEqual(d.display.safeArea.top);
      d.tapLabel('收进藏宝盒');
      expect(d.frame(), `${size.w}×${size.h}`).not.toContain('小橘自己溜回来了');
    }
  });

  it('复审回归：久别重逢愣着的时候切房间，小橘跟着走进新房间，不会在 0.9 秒后瞬移', async () => {
    const { app, d, home } = await launch(away(7));
    app.go('home');
    expect(d.frame()).toContain('……');
    // 愣到一半（0.5 秒）切到卧室：小橘跟着走进卧室，这段路要走 0.65 秒，0.9 秒到点时还在路上
    for (let t = 0; t < 500; t += 16) d.frame(16);
    d.tapLabel('卧室');
    d.frame(16);
    const walking = home.walk;
    expect(walking).not.toBeNull();
    const before = { ...home.spots };
    for (let t = 0; t < 450; t += 16) d.frame(16);
    // 还是同一段路，没被跳到终点、也没换成新的一段
    expect(home.walk).toBe(walking);
    expect(home.spots).toEqual(before);
    expect(home.bubble?.text).toMatch(/哼，终于想起回家啦|装作不在意|慢吞吞蹭过来/);
  });

  it('第二轮复审：切后台 7 小时再回来，第一帧是「……」，不跳过 0.9 秒的愣神', async () => {
    const clock = { now: T0 };
    const { app, d, home } = await launch(away(0.5), new MockShare(), clock);
    app.go('home');
    d.frame();
    d.setVisible(false);
    clock.now += 7 * 3_600_000;
    d.setVisible(true);
    // 后台期间画面时钟照走：回到前台后的第一帧比切走时晚了好几秒
    expect(d.frame(5000)).toContain('……');
    expect(home.walk).toBeNull();
    const after = d.frame(1000);
    expect(after).not.toContain('……');
    expect(after.some((t) => /哼，终于想起回家啦|装作不在意|慢吞吞蹭过来/.test(t))).toBe(true);
  });

  it('第二轮复审：有礼物卡时重逢先等着，读完口信收下后才「……」再冒那句话', async () => {
    const { app, d } = await launch((s) => {
      away(7)(s);
      s.home.treasures = { tr_woodcurl: { count: 1, firstAt: T0 - 3_600_000 } };
      s.home.pendingArrival = {
        returnedAt: T0 - 3_600_000, spot: 'workshop_ajian', packedItem: null, treasure: 'tr_woodcurl', isNewTreasure: true,
        count: 1, bonusCoins: 0, bonusMood: 0, bonusPhoto: null, neighborNote: { customer: 'ajian', text: NEIGHBOR_NOTES.ajian[0]! },
      };
    });
    app.go('home');
    for (let t = 0; t < 4400; t += 200) expect(d.frame(200)).not.toContain('……');
    d.tapLabel('收进藏宝盒');
    expect(d.frame()).toContain('……');
    expect(d.frame(1000).some((t) => /哼，终于想起回家啦|装作不在意|慢吞吞蹭过来/.test(t))).toBe(true);
  });

  it('第二轮复审：已经站在偏爱的家具旁，再次挑中同一处时不原地踏步', async () => {
    const { app, d, state, home } = await launch((s) => {
      s.home.furnitureOwned.push('window_cushion');
      s.home.layout.push(defaultPlacement('window_cushion'));
      s.cats.xiaoju.furnitureUsed.push('window_cushion');
      s.diary.photos.push('photo_furn_window_cushion');
    });
    home.random = () => 0;
    const p = placementOf(state, 'window_cushion')!;
    home.spots.livingroom = { x: Math.max(0.3, Math.min(0.66, p.x)), y: Math.max(0.66, Math.min(0.82, p.bottom + 0.05)) };
    app.go('home');
    d.frame();
    expect(home.walk).toBeNull();
  });

  it('第三轮复审：礼物附带照片时，看照片期间重逢先等着，点「收进日记」后才「……」再冒那句话', async () => {
    let photo = '';
    const { app, d } = await launch((s) => {
      away(7)(s);
      // 复审时附带的照片是《拖鞋失踪案》
      photo = 'photo_daily_04';
      expect(PHOTOS.some((p) => p.id === photo)).toBe(true);
      s.diary.photos = s.diary.photos.filter((id) => id !== photo).concat(photo);
      s.home.treasures = { tr_ginkgo: { count: 1, firstAt: T0 - 3_600_000 } };
      s.home.pendingArrival = {
        returnedAt: T0 - 3_600_000, spot: 'garden', packedItem: null, treasure: 'tr_ginkgo', isNewTreasure: true,
        count: 1, bonusCoins: 0, bonusMood: 0, bonusPhoto: photo, neighborNote: null,
      };
    });
    app.go('home');
    d.frame(400);
    d.frame(400);
    d.tapLabel('收进藏宝盒');
    let saw = false;
    for (let t = 0; t < 4400; t += 200) {
      const f = d.frame(200);
      saw ||= f.includes('收进日记');
      expect(f).not.toContain('……');
      expect(f.some((x) => /哼，终于想起回家啦|装作不在意|慢吞吞蹭过来/.test(x))).toBe(false);
    }
    expect(saw).toBe(true);
    d.tapLabel('收进日记');
    expect(d.frame()).toContain('……');
    expect(d.frame(1000).some((x) => /哼，终于想起回家啦|装作不在意|慢吞吞蹭过来/.test(x))).toBe(true);
  });

  it('第三轮复审：开着家具店切后台 7 小时，回来时重逢等着，关店后才「……」再冒那句话', async () => {
    const clock = { now: T0 };
    const { app, d } = await launch(away(0.5), new MockShare(), clock);
    app.go('home');
    d.frame();
    d.tapLabel('家具店');
    d.frame();
    d.setVisible(false);
    clock.now += 7 * 3_600_000;
    d.setVisible(true);
    for (let t = 0; t < 3000; t += 200) expect(d.frame(200)).not.toContain('……');
    d.tapLabel('×');
    expect(d.frame()).toContain('……');
    expect(d.frame(1000).some((x) => /哼，终于想起回家啦|装作不在意|慢吞吞蹭过来/.test(x))).toBe(true);
  });

  it('久别重逢时也能直接摸小橘，不被演出挡住', async () => {
    const { app, d, state, home } = await launch(away(7));
    app.go('home');
    d.frame();
    const cat = (home as unknown as { catBounds: R }).catBounds;
    d.tap(cat.x + cat.w / 2, cat.y + cat.h / 2);
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
  });

  it('白天进家：摆了窗边坐垫时偏爱走到它旁边，站位夹在安全范围里；没摆时照旧随机', async () => {
    const { app, d, state, home } = await launch((s) => {
      s.home.furnitureOwned.push('window_cushion');
      s.home.layout.push(defaultPlacement('window_cushion'));
      s.cats.xiaoju.furnitureUsed.push('window_cushion');
      s.diary.photos.push('photo_furn_window_cushion');
    });
    home.random = () => 0;
    app.go('home');
    d.frame();
    const p = placementOf(state, 'window_cushion')!;
    const to = home.walk?.to ?? home.spots.livingroom!;
    expect(to.x).toBeCloseTo(Math.max(0.3, Math.min(0.66, p.x)), 5);
    expect(to.y).toBeCloseTo(Math.max(0.66, Math.min(0.82, p.bottom + 0.05)), 5);
    const plain = await launch();
    plain.home.random = () => 0;
    plain.app.go('home');
    plain.d.frame();
    const t2 = plain.home.walk?.to ?? plain.home.spots.livingroom!;
    expect(ROOMS.livingroom.catSpots.some((c) => c.x === t2.x && c.y === t2.y)).toBe(true);
  });

  it('摆了猫草：偶尔停在旁边冒一句「偷偷闻了一下猫草」', async () => {
    const { app, d, home } = await launch((s) => {
      s.home.furnitureOwned.push('plant');
      s.home.layout.push(defaultPlacement('plant'));
      s.cats.xiaoju.furnitureUsed.push('plant');
      s.diary.photos.push('photo_furn_plant');
    });
    home.random = () => 0.1;
    app.go('home');
    expect(d.frame()).toContain('偷偷闻了一下猫草');
  });

  it('藏宝盒叼回 6 件以上：「晒晒藏宝盒」出来预览，能发给好友、存成海报；不到 6 件没有这个按钮', async () => {
    const share = new MockShare();
    const { app, d, state } = await launch((s) => {
      TREASURES.slice(0, 7).forEach((t, i) => (s.home.treasures[t.id] = { count: 1 + i, firstAt: T0 - i * 1000 }));
    }, share);
    app.go('diary');
    d.frame();
    d.tapLabel('藏宝盒');
    expect(d.frame()).toContain('晒晒藏宝盒');
    d.tapLabel('晒晒藏宝盒');
    const preview = d.frame();
    for (const t of ['发给好友', '存成海报', '关闭', '小橘的私房藏宝盒']) expect(preview).toContain(t);
    d.tapLabel('发给好友');
    expect(share.shared[share.shared.length - 1]).toEqual({ title: '小橘往家里叼回了 7 件宝贝，谁也不知道它每天出门在忙什么', imageUrl: `mock://card/${share.renderCalls}` });
    d.tapLabel('存成海报');
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(share.savedToAlbum).toHaveLength(1);
    expect(d.frame(16).join('')).toContain('藏宝盒海报已保存');
    // 第二轮复审：从「发给好友」上横划 32 像素松手（最后一次移动只报了 3 像素）不算点；在海报上竖划，背后的列表不滚
    const before = share.shared.length;
    const btn = d.labels.find((l) => l.text === '发给好友')!;
    d.touch('start', btn.x, btn.y);
    d.touch('move', btn.x + 3, btn.y);
    d.touch('end', btn.x + 32, btn.y);
    expect(share.shared).toHaveLength(before);
    const diary = (app as unknown as { scenes: { diary: { scroll: number } } }).scenes.diary;
    const scroll0 = diary.scroll;
    const title = d.labels.find((l) => l.text === '小橘的私房藏宝盒');
    const sx = d.display.width / 2;
    const sy = title ? title.y + 120 : d.display.height / 2;
    d.touch('start', sx, sy);
    d.touch('move', sx, sy - 64);
    d.touch('move', sx, sy - 128);
    d.touch('end', sx, sy - 128);
    expect(diary.scroll).toBe(scroll0);
    expect(d.frame()).toContain('存成海报');
    d.tapLabel('关闭');
    expect(d.frame()).not.toContain('存成海报');
    void state;
    const few = await launch((s) => {
      TREASURES.slice(0, 5).forEach((t) => (s.home.treasures[t.id] = { count: 1, firstAt: T0 }));
    });
    few.app.go('diary');
    few.d.frame();
    few.d.tapLabel('藏宝盒');
    expect(few.d.frame()).not.toContain('晒晒藏宝盒');
  });
});

describe('PR C 第四轮复审：藏品详情', () => {
  it('次数坏了的藏品，点开详情是「已叼回 1 次」，不出现 NaN', async () => {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[5]!);
    state.home.treasures = { tr_ginkgo: { count: Number.NaN, firstAt: T0 } };
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio() });
    await app.images.loadSubpackages(d.display);
    app.go('diary');
    d.frame();
    d.tapLabel('藏宝盒');
    d.frame();
    d.tapLabel('银杏叶');
    const f = d.frame().join(' ');
    expect(f).toContain('已叼回 1 次');
    expect(f).not.toContain('NaN');
  });
});

describe('工作台手感', () => {
  type Rect = { x: number; y: number; w: number; h: number };
  type Ws = {
    layout(): { grid: { x: number; y: number; cell: number; cols: number }; gens: Record<string, Rect>; home: Rect; panel: Rect; hud: { coins: Rect } };
    cardBounce: { get(k: number, now: number): number | null };
    checkAnims: { get(k: number, now: number): number | null };
    idleHint: { a: number; b: number } | null;
  };
  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, rng = seededRng(1)) {
    const state = freshState();
    state.orders.active = [
      { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 10 },
      { id: 'o2', customer: 'grandma', items: ['cloth_4'], wage: 20 },
      { id: 'o3', customer: 'ajian', items: ['wood_3'], wage: 20 },
    ];
    state.orders.nextId = 4;
    state.board.cells.fill(null);
    edit(state);
    const game = new Game(state, { now: () => T0, rng, adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const audio = new MockAudio();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio });
    app.go('workshop');
    d.frame();
    const ws = (app as unknown as { scenes: { workshop: Ws } }).scenes.workshop;
    const cellAt = (i: number) => {
      const g = ws.layout().grid;
      return { x: g.x + ((i % g.cols) + 0.5) * g.cell, y: g.y + (Math.floor(i / g.cols) + 0.5) * g.cell };
    };
    const drag = (from: { x: number; y: number }, to: { x: number; y: number }) =>
      d.swipe(from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to);
    return { app, d, audio, state, ws, cellAt, drag };
  }
  const mid = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

  it('5 秒内连续合成：音调 1.0 → 1.06 → 1.12 → 1.18 封顶，每次轻震；停 5 秒后从原调重来', async () => {
    const { d, audio, cellAt, drag } = await launch((s) => {
      for (let i = 0; i < 12; i++) s.board.cells[i] = 'wood_1';
    });
    const merge = (k: number) => drag(cellAt(2 * k), cellAt(2 * k + 1));
    for (let k = 0; k < 5; k++) {
      merge(k);
      d.frame(500);
    }
    const rates = () => audio.sounds.flatMap((s, i) => (s === 'merge' ? [audio.rates[i] ?? 1] : []));
    expect(rates().map((r) => r.toFixed(2))).toEqual(['1.00', '1.06', '1.12', '1.18', '1.18']);
    expect(audio.vibrations).toBe(5);
    d.frame(5100);
    merge(5);
    expect(rates()[5]).toBe(1);
  });

  it('合出订单要的东西：格子闪小绿勾，那张订单卡弹一下；合出没人要的不弹', async () => {
    const { d, ws, cellAt, drag } = await launch((s) => {
      s.board.cells[0] = 'cloth_2';
      s.board.cells[1] = 'cloth_2';
      s.board.cells[2] = 'wood_1';
      s.board.cells[3] = 'wood_1';
    });
    const now = () => (ws as unknown as { now: number }).now;
    drag(cellAt(2), cellAt(3));
    expect(ws.checkAnims.get(3, now())).toBeNull();
    expect([0, 1, 2].every((k) => ws.cardBounce.get(k, now()) === null)).toBe(true);
    drag(cellAt(0), cellAt(1));
    expect(ws.checkAnims.get(1, now())).not.toBeNull();
    expect(ws.cardBounce.get(0, now())).not.toBeNull();
    expect(ws.cardBounce.get(2, now())).toBeNull();
  });

  it('生成器直接出 2 级：落地后飘「幸运!」并叮一声；出 1 级时没有', async () => {
    const lucky = await launch(() => {}, sequenceRng([0.05]));
    const gen = mid(lucky.ws.layout().gens.cloth!);
    lucky.d.tap(gen.x, gen.y);
    expect(lucky.state.board.cells[0]).toBe('cloth_2');
    expect(lucky.d.frame(100)).not.toContain('幸运!');
    const f = lucky.d.frame(300);
    expect(f).toContain('幸运!');
    expect(lucky.audio.sounds).toContain('photo');
    const plain = await launch(() => {}, sequenceRng([0.9]));
    const g2 = mid(plain.ws.layout().gens.cloth!);
    plain.d.tap(g2.x, g2.y);
    expect(plain.state.board.cells[0]).toBe('cloth_1');
    plain.d.frame(100);
    expect(plain.d.frame(300)).not.toContain('幸运!');
    expect(plain.audio.sounds).not.toContain('photo');
  });

  it('复审回归：把幸运出的 2 级材料挪走，原格新放进的 1 级材料不标「幸运」', async () => {
    const { d, state, ws, cellAt, drag } = await launch(() => {}, sequenceRng([0.05, 0.9]));
    const gen = mid(ws.layout().gens.cloth!);
    d.tap(gen.x, gen.y);
    expect(state.board.cells[0]).toBe('cloth_2');
    d.frame(100);
    drag(cellAt(0), cellAt(10));
    d.tap(gen.x, gen.y);
    expect(state.board.cells[0]).toBe('cloth_1');
    const seen: string[] = [];
    for (let t = 0; t < 900; t += 100) seen.push(...d.frame(100));
    expect(seen).not.toContain('幸运!');
  });

  it('第二轮复审：幸运材料挪走后，把另一件同级的普通材料挪进原格，也不冒「幸运!」', async () => {
    const { d, state, ws, cellAt, drag } = await launch((s) => (s.board.cells[5] = 'cloth_2'), sequenceRng([0.05]));
    const gen = mid(ws.layout().gens.cloth!);
    d.tap(gen.x, gen.y);
    expect(state.board.cells[0]).toBe('cloth_2');
    d.frame(100);
    drag(cellAt(0), cellAt(10));
    drag(cellAt(5), cellAt(0));
    expect(state.board.cells[0]).toBe('cloth_2');
    const seen: string[] = [];
    for (let t = 0; t < 900; t += 100) seen.push(...d.frame(100));
    expect(seen).not.toContain('幸运!');
  });

  it('生成器按下就出料，抬手不再多出；快速连点 6 次出 6 件', async () => {
    const { d, state, ws } = await launch();
    const gen = mid(ws.layout().gens.cloth!);
    d.touch('start', gen.x, gen.y);
    expect(state.board.cells.filter(Boolean)).toHaveLength(1);
    d.touch('end', gen.x, gen.y);
    expect(state.board.cells.filter(Boolean)).toHaveLength(1);
    for (let i = 0; i < 5; i++) d.tap(gen.x, gen.y);
    expect(state.board.cells.filter(Boolean)).toHaveLength(6);
  });

  it('停手 2.5 秒：一对能合成的物品（最近的一对）呼吸两下；一碰屏幕就停、重新计时', async () => {
    const { d, ws } = await launch((s) => {
      s.board.cells[0] = 'wood_2';
      s.board.cells[20] = 'wood_2';
      // 一行 6 格：7、8 号格左右相邻
      s.board.cells[7] = 'cloth_1';
      s.board.cells[8] = 'cloth_1';
    });
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    expect(ws.idleHint).toBeNull();
    for (let t = 0; t < 700; t += 100) d.frame(100);
    expect(ws.idleHint).toMatchObject({ a: 7, b: 8 });
    d.tap(5, 5);
    expect(ws.idleHint).toBeNull();
    d.frame(100);
    expect(ws.idleHint).toBeNull();
  });

  it('停手提示：新手教程里不出现；棋盘上没有能合成的对子时也不出现', async () => {
    const tut = await launch((s) => {
      s.tutorialActive = true;
      s.board.cells[0] = 'cloth_1';
      s.board.cells[1] = 'cloth_1';
    });
    for (let t = 0; t < 4000; t += 100) tut.d.frame(100);
    expect(tut.ws.idleHint).toBeNull();
    const none = await launch((s) => {
      s.board.cells[0] = 'cloth_1';
      s.board.cells[1] = 'wood_1';
      s.board.cells[2] = 'cloth_5';
      s.board.cells[3] = 'cloth_5';
    });
    for (let t = 0; t < 4000; t += 100) none.d.frame(100);
    expect(none.ws.idleHint).toBeNull();
  });

  it('把 3 级物品拖到「回家」上直接带回家；1 级的弹回原位并提示', async () => {
    const { d, state, ws, cellAt, drag } = await launch((s) => {
      s.board.cells[0] = 'cloth_3';
      s.board.cells[1] = 'wood_1';
    });
    const home = mid(ws.layout().home);
    drag(cellAt(0), home);
    expect(state.board.cells[0]).toBeNull();
    expect(state.home.toys.some((t) => t.item === 'cloth_3')).toBe(true);
    expect(d.frame().join('')).toContain('带回家了');
    drag(cellAt(1), home);
    expect(state.board.cells[1]).toBe('wood_1');
    const f = d.frame(2600).concat(d.frame());
    expect(f.join('')).toContain('合成到 3 级才能带回家');
  });

  it('直接交货：交掉的物品飞向订单卡，金币数字从原来的滚上去，旁边飘「+工资」', async () => {
    const { d, state, ws } = await launch((s) => {
      s.board.cells[7] = 'cloth_3';
      s.coins = 100;
    });
    const card = ws.layout().panel;
    d.tap(card.x + 20, card.y + card.h / 2);
    expect(state.coins).toBe(110);
    expect(d.frame(16)).toContain('100');
    const later = [...d.frame(700), ...d.frame(200)];
    expect(later).toContain('+10');
    d.frame(1000);
    expect(d.frame()).toContain('110');
  });
});

describe('mergeablePair', () => {
  it('挑离得最近的一对；满级（5 级）不算', async () => {
    const { mergeablePair } = await import('../src/render/scenes/workshop');
    const cells = Array(42).fill(null) as (string | null)[];
    cells[0] = 'wood_2';
    cells[41] = 'wood_2';
    cells[10] = 'cloth_1';
    cells[17] = 'cloth_1';
    cells[3] = 'cloth_5';
    cells[4] = 'cloth_5';
    expect(mergeablePair(cells as never)).toEqual([10, 17]);
    expect(mergeablePair([null, 'cloth_5', 'cloth_5'] as never)).toBeNull();
  });
});

describe('摸猫手感', () => {
  type Rect = { x: number; y: number; w: number; h: number };
  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}) {
    const state = freshState();
    state.home.lastVisitAt = T0 - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = T0;
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const audio = new MockAudio();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio });
    app.go('home');
    d.frame();
    const home = (app as unknown as { scenes: { home: { catBounds: Rect; squishAmount(now: number): number; squish: unknown; clock: number } } }).scenes.home;
    const cat = () => ({ x: home.catBounds.x + home.catBounds.w / 2, y: home.catBounds.y + home.catBounds.h / 2 });
    return { d, audio, state, home, cat };
  }

  it('摸成功：3 下间隔 120 毫秒的轻震（配呼噜和爱心）；冷却中再点不震', async () => {
    const { d, audio, state, cat } = await launch();
    d.tap(cat().x, cat().y);
    expect(state.cats.xiaoju.lastPetAt).toBe(T0);
    d.frame(1);
    expect(audio.vibrations).toBe(1);
    d.frame(120);
    expect(audio.vibrations).toBe(2);
    d.frame(120);
    expect(audio.vibrations).toBe(3);
    d.frame(500);
    expect(audio.vibrations).toBe(3);
    expect(audio.sounds).toContain('pet');
    for (let i = 0; i < 4; i++) d.frame(500);
    d.tap(cat().x, cat().y);
    for (let i = 0; i < 5; i++) d.frame(100);
    expect(audio.vibrations).toBe(3);
  });

  it('复审回归：摸完立刻切后台，5 秒后回来不补震', async () => {
    const { d, audio, cat } = await launch();
    d.tap(cat().x, cat().y);
    d.frame(1);
    expect(audio.vibrations).toBe(1);
    d.setVisible(false);
    d.setVisible(true);
    d.frame(5000);
    d.frame(16);
    expect(audio.vibrations).toBe(1);
  });

  it('复审回归：画面卡住一会儿（没切后台）再继续，晚了太多的呼噜震动也不补', async () => {
    const { d, audio, cat } = await launch();
    d.tap(cat().x, cat().y);
    d.frame(1);
    d.frame(5000);
    expect(audio.vibrations).toBe(1);
  });

  it('关了震动：摸成功也不震', async () => {
    const { d, audio, cat } = await launch();
    audio.setHapticsEnabled(false);
    d.tap(cat().x, cat().y);
    for (let i = 0; i < 5; i++) d.frame(100);
    expect(audio.vibrations).toBe(0);
  });

  it('按住小橘时压扁约 6%，抬手后 Q 弹（略微反弹）再回正', async () => {
    const { d, home, cat } = await launch();
    d.touch('start', cat().x, cat().y);
    d.frame(100);
    expect(home.squishAmount(home.clock)).toBeCloseTo(0.06, 2);
    d.touch('end', cat().x, cat().y);
    const seen: number[] = [];
    for (let t = 0; t < 400; t += 20) {
      d.frame(20);
      seen.push(home.squishAmount(home.clock));
    }
    expect(Math.min(...seen)).toBeLessThan(0);
    expect(seen[seen.length - 1]).toBe(0);
    expect(home.squish).toBeNull();
  });

  it('按着小橘时手势被取消（比如弹出了照片）：照样回弹，不会一直压扁', async () => {
    const { d, home, cat } = await launch();
    d.touch('start', cat().x, cat().y);
    d.frame(100);
    d.touch('cancel', cat().x, cat().y);
    for (let t = 0; t < 500; t += 50) d.frame(50);
    expect(home.squish).toBeNull();
  });
});

describe('电脑端：最小化、键盘、滚轮', () => {
  async function launch(edit: (s: ReturnType<typeof freshState>) => void = () => {}, opts: { ads?: MockAdPlayer; height?: number; clock?: { now: number } } = {}) {
    const state = freshState();
    state.home.lastVisitAt = T0 - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = T0;
    edit(state);
    const clock = opts.clock ?? { now: T0 };
    const cfg = { ...DEFAULT_AD_CONFIG, adEnabled: true };
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => cfg });
    const d = fakeDisplay(W, opts.height ?? H);
    const audio = new MockAudio();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio, ads: opts.ads });
    await app.images.loadSubpackages(d.display);
    return { app, d, state, audio, clock, game };
  }

  it('最小化（切到后台）期间不画画面，家里「还在家」的计时也停：离开时刻停在最小化那一刻', async () => {
    const clock = { now: T0 };
    const { app, d, state } = await launch(() => {}, { clock });
    app.go('home');
    d.frame();
    d.setVisible(false);
    const leftAt = state.home.lastVisitAt;
    for (let i = 0; i < 5; i++) {
      clock.now += 60_000;
      // 最小化期间这一帧什么都没画
      expect(d.frame(60_000)).toEqual([]);
    }
    expect(state.home.lastVisitAt).toBe(leftAt);
    d.setVisible(true);
    expect(d.frame().length).toBeGreaterThan(0);
  });

  it('Esc：设置二级页回到一级，再按关掉；家具店、篮子之外没东西可关时不出错', async () => {
    const { app, d } = await launch();
    app.go('home');
    d.frame();
    d.tapLabel('⚙');
    d.frame();
    d.tapLabel('音乐与音效');
    expect(d.frame()).toContain('背景音乐');
    d.key('Escape');
    expect(d.frame()).toContain('重新开始');
    d.key('Escape');
    expect(d.frame()).not.toContain('重新开始');
    d.tapLabel('家具店');
    d.frame();
    d.key('Escape');
    expect(d.frame()).not.toContain('×');
    expect(() => d.key('Escape')).not.toThrow();
  });

  it('Esc / 回车：收下照片卡片；回车收下「小橘自己溜回来了」，刚弹出 0.3 秒内不算', async () => {
    const { app, d, state } = await launch((s) => {
      addXp(s.cats.xiaoju, balance().cat.levelXp[5]!);
      s.home.treasures = { tr_ginkgo: { count: 1, firstAt: T0 - 3_600_000 } };
      s.home.pendingArrival = {
        returnedAt: T0 - 3_600_000, spot: 'garden', packedItem: null, treasure: 'tr_ginkgo', isNewTreasure: true,
        count: 1, bonusCoins: 0, bonusMood: 0, bonusPhoto: null, neighborNote: null,
      };
    });
    app.go('home');
    d.frame(100);
    d.key('Enter');
    expect(state.home.pendingArrival).not.toBeNull();
    d.frame(400);
    d.key('Enter');
    expect(state.home.pendingArrival).toBeNull();
    // 日记里点开照片，Esc 关掉；再按 Esc 返回上一个场景
    state.diary.photos.push('photo_toy_01');
    app.go('diary');
    d.frame();
    d.tap(firstDiarySlot().x, firstDiarySlot().y);
    expect(d.frame()).toContain('关闭');
    d.key('Escape');
    expect(d.frame()).not.toContain('关闭');
    d.key('Escape');
    expect(d.frame()).not.toContain('小橘的日记');
  });

  it('广告入口：Esc 算「不看」关掉；回车不会替玩家去看广告', async () => {
    const ads = new MockAdPlayer();
    const { app, d, state } = await launch((s) => {
      s.energy = { current: 0, updatedAt: T0 };
      s.orders.completedTotal = 2;
      s.orders.active = [{ id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 30 }];
    }, { ads });
    app.go('workshop');
    d.frame();
    const ws = (app as unknown as { scenes: { workshop: { layout(): { gens: Record<string, { x: number; y: number; w: number; h: number }> } } } }).scenes.workshop;
    const g = ws.layout().gens.cloth!;
    d.tap(g.x + g.w / 2, g.y + g.h / 2);
    expect(d.frame(400).join('|')).toContain('先回家陪小橘');
    d.key('Enter');
    expect(ads.plays).toBe(0);
    expect(d.frame().join('|')).toContain('先回家陪小橘');
    d.key('Escape');
    expect(d.frame().join('|')).not.toContain('先回家陪小橘');
    expect(state.ads.refusals.material).toBe(1);
  });

  it('滚轮：日记往下滚、往上滚回顶；设置一级列表在矮屏上能滚', async () => {
    const { app, d } = await launch((s) => {
      s.diary.photos.push(...PHOTOS.slice(0, 30).map((p) => p.id));
    }, { height: 420 });
    app.go('diary');
    d.frame();
    const diary = (app as unknown as { scenes: { diary: { scroll: number } } }).scenes.diary;
    d.wheel(120);
    expect(diary.scroll).toBe(120);
    d.wheel(-500);
    expect(diary.scroll).toBe(0);
    app.go('home');
    d.frame();
    d.tapLabel('⚙');
    const home = (app as unknown as { scenes: { home: { settings: { menuScroll: number } | null } } }).scenes.home;
    d.wheel(80);
    expect(home.settings!.menuScroll).toBeGreaterThan(0);
  });

  it('电脑端复审：把布拖到另一块布上时最小化、再松手：不合成；恢复后下一次点击照常', async () => {
    const { app, d, state } = await launch((s) => {
      s.board.cells.fill(null);
      s.board.cells[0] = 'cloth_1';
      s.board.cells[1] = 'cloth_1';
    });
    app.go('workshop');
    d.frame();
    const ws = (app as unknown as { scenes: { workshop: { layout(): { grid: { x: number; y: number; cell: number; cols: number } }; press: unknown; selected: number | null } } }).scenes.workshop;
    const g = ws.layout().grid;
    const at = (i: number) => ({ x: g.x + ((i % g.cols) + 0.5) * g.cell, y: g.y + (Math.floor(i / g.cols) + 0.5) * g.cell });
    d.touch('start', at(0).x, at(0).y);
    d.touch('move', at(0).x + 20, at(0).y);
    d.touch('move', at(1).x, at(1).y);
    d.setVisible(false);
    d.touch('end', at(1).x, at(1).y);
    expect(state.board.cells[0]).toBe('cloth_1');
    expect(state.board.cells[1]).toBe('cloth_1');
    expect(ws.press).toBeNull();
    d.setVisible(true);
    d.frame();
    d.tap(at(1).x, at(1).y);
    expect(ws.selected).toBe(1);
  });

  it('电脑端复审：「小橘自己溜回来了」盖在家具店上面时，回车收下礼物，滚轮不滚后面的家具列表', async () => {
    const { app, d, state } = await launch((s) => addXp(s.cats.xiaoju, balance().cat.levelXp[5]!));
    app.go('home');
    d.frame();
    d.tapLabel('家具店');
    d.frame();
    const shop = () => (app as unknown as { scenes: { home: { shop: { scroll: number } | null } } }).scenes.home.shop;
    expect(shop()).not.toBeNull();
    state.home.treasures = { tr_ginkgo: { count: 1, firstAt: T0 - 3_600_000 } };
    state.home.pendingArrival = {
      returnedAt: T0 - 3_600_000, spot: 'garden', packedItem: null, treasure: 'tr_ginkgo', isNewTreasure: true,
      count: 1, bonusCoins: 0, bonusMood: 0, bonusPhoto: null, neighborNote: null,
    };
    d.frame(16);
    d.frame(400);
    d.wheel(200);
    expect(shop()!.scroll).toBe(0);
    d.key(' ');
    expect(state.home.pendingArrival).toBeNull();
  });

  it('电脑端复审：按着日记里的一张照片滚滚轮再松手，不会打开别的照片（按着时不滚）', async () => {
    const { app, d } = await launch((s) => s.diary.photos.push(...PHOTOS.slice(0, 30).map((p) => p.id)), { height: 420 });
    app.go('diary');
    d.frame();
    const diary = (app as unknown as { scenes: { diary: { scroll: number } } }).scenes.diary;
    const slot = firstDiarySlot();
    d.touch('start', slot.x, slot.y);
    d.wheel(150);
    expect(diary.scroll).toBe(0);
    d.touch('end', slot.x, slot.y);
  });

  it('按着鼠标时按键不响应（避免拖到一半被关掉）', async () => {
    const { app, d } = await launch();
    app.go('home');
    d.frame();
    d.tapLabel('⚙');
    d.frame();
    d.touch('start', 5, 5);
    d.key('Escape');
    expect(d.frame()).toContain('重新开始');
    d.touch('end', 5, 5);
  });
});

describe('雪球：门口偶遇与入住（PR A1）', () => {
  // 这些测试里雪球每次回家都跟着小橘（待在玩家看的房间）；分房见「双猫同居」那一组
  beforeEach(() => configureBalance({ adoption: { followChance: 1 } }));
  afterEach(() => resetBalance());
  type Rect = { x: number; y: number; w: number; h: number };
  type HomeI = { layout(): { stray: Rect | null; xueqiu: Rect | null; cat: Rect; basket: { tag: Rect } | null } };
  const mid = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h * 0.6 });
  async function launch(edit: (s: ReturnType<typeof freshState>) => void, clock = { now: T0 }) {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[6]!);
    state.home.lastVisitAt = clock.now - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = clock.now;
    // 这些测试只看雪球：今天的出门次数先占满，小橘不会趁机出门
    state.home.outingsDay = dayKeyOf(clock.now);
    state.home.outingsToday = balance().outing.maxPerDay;
    edit(state);
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const share = new MockShare();
    const analytics = new MemoryAnalytics();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), share, analytics });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: HomeI } }).scenes.home;
    return { app, d, state, home, share, analytics, clock, game };
  }
  /** 雪球旧的点击区：立绘中间六成宽 */
  const oldBody = (r: Rect) => ({ x: r.x + r.w * 0.2, y: r.y + r.h * 0.25, w: r.w * 0.6, h: r.h * 0.65 });
  const isIn = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  const resident = (s: ReturnType<typeof freshState>) => {
    s.cats.xueqiu = { ...s.cats.xiaoju, id: 'xueqiu', level: 1, xp: 0, satiety: 80 };
    s.home.stray = null;
    // 住进来那一刻已经拍到「第一次进门」
    s.diary.photos.push('photo_xq_01');
  };

  it('雪球的立绘都在 second_cat 分包（主包零增量），6 级起才下载', () => {
    const xq = ASSETS.filter((a) => a.key.startsWith('cat_xueqiu_'));
    expect(xq.map((a) => a.key).sort()).toEqual([
      'cat_xueqiu_eat', 'cat_xueqiu_happy', 'cat_xueqiu_hungry', 'cat_xueqiu_idle', 'cat_xueqiu_peek', 'cat_xueqiu_pet', 'cat_xueqiu_play',
      'cat_xueqiu_sleep', 'cat_xueqiu_walk', 'cat_xueqiu_walk_1', 'cat_xueqiu_walk_2', 'cat_xueqiu_walk_3', 'cat_xueqiu_walk_4',
    ]);
    expect(xq.every((a) => a.pkg === 'second_cat')).toBe(true);
  });

  it('7 级回家：雪球第一次来门口，提示去看看；门口画它探头偷看，点它冒「盯……」并提示放食物', async () => {
    const { app, d, state, home } = await launch(() => {});
    app.go('home');
    const f = [...d.frame(), ...d.frame(100)].join('');
    expect(f).toContain('门口好像多了一只小白猫');
    expect(state.home.stray).toMatchObject({ trust: 0, present: true });
    d.tapLabel('门口');
    d.frame();
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_peek.png');
    const stray = home.layout().stray!;
    d.tap(mid(stray).x, mid(stray).y);
    expect(state.home.stray).toMatchObject({ trust: 1, present: false });
    const after = [...d.frame(100), ...d.frame(100)];
    expect(after).toContain('盯……');
    // 提示排在「门口好像多了一只小白猫」后面
    const later: string[] = [];
    for (let t = 0; t < 6000; t += 200) later.push(...d.frame(200));
    expect(later.join('')).toContain('在门口小篮子里放点吃的');
    expect(home.layout().stray).toBeNull();
  });

  it('门口有雪球时，点篮子标签照样打开篮子', async () => {
    const { app, d, home } = await launch((s) => (s.home.stray = { trust: 2, lastSeenAt: T0 - 5 * 3_600_000, present: true, ate: 'food_3' }));
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_eat.png');
    const tag = home.layout().basket!.tag;
    d.tap(tag.x + tag.w / 2, tag.y + tag.h / 2);
    expect(d.frame()).toContain('门口小篮子');
  });

  it('第 5 次点它：弹出入住纪念卡（0.3 秒内点不算），「欢迎回家」后回到客厅，雪球在右边、小橘在它左边', async () => {
    const { app, d, state, home, share } = await launch((s) => (s.home.stray = { trust: 4, lastSeenAt: T0 - 5 * 3_600_000, present: true, ate: 'food_4' }));
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    const stray = home.layout().stray!;
    d.tap(mid(stray).x, mid(stray).y);
    expect(state.cats.xueqiu).toBeDefined();
    const card = d.frame(16);
    expect(card).toContain('家里多了一位新成员 · 雪球');
    d.tapLabel('欢迎回家');
    expect(d.frame(16)).toContain('家里多了一位新成员 · 雪球');
    d.frame(400);
    d.tapLabel('分享给好友');
    expect(share.shared[share.shared.length - 1]?.title).toBe('家里多了一位新成员 · 雪球');
    d.tapLabel('欢迎回家');
    expect(d.frame()).not.toContain('家里多了一位新成员 · 雪球');
    // 收下纪念卡后才弹出住进来那一刻拍到的「第一次进门」；雪球从右边走进客厅
    const later: string[] = [];
    for (let t = 0; t < 2000; t += 100) later.push(...d.frame(100));
    expect(later).toContain('第一次进门');
    expect(state.diary.photos).toContain('photo_xq_01');
    d.frame(400);
    d.tapLabel('收进日记');
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_idle.png');
    const L = home.layout();
    expect(L.xueqiu).not.toBeNull();
    expect(L.cat.x + L.cat.w / 2).toBeLessThan(L.xueqiu!.x + L.xueqiu!.w / 2);
  });

  it('住进来以后：客厅里点雪球先是摸它；冷却中再点冒一句、开心一下；门口不再有流浪猫；它也会饿', async () => {
    const { app, d, state, home, clock } = await launch(resident);
    app.go('home');
    d.frame();
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    let xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    d.frame(16);
    expect(state.cats.xueqiu!.lastPetAt).toBe(clock.now);
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_pet.png');
    // 摸完的动作做完后，冷却中再点：冒一句、开心一下
    for (let t = 0; t < 1500; t += 100) d.frame(100);
    xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    const f = d.frame(16);
    expect(f.some((t) => XUEQIU_BUBBLES.normal.includes(t as never))).toBe(true);
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_happy.png');
    clock.now += 30 * 3_600_000;
    d.setVisible(false);
    d.setVisible(true);
    d.frame();
    expect(state.home.stray).toBeNull();
    expect(state.cats.xueqiu!.satiety).toBeLessThan(80);
  });

  it('第 5 次时点篮身：打开篮子，不会把雪球收养进来', async () => {
    const { app, d, state, home } = await launch((s) => (s.home.stray = { trust: 4, lastSeenAt: T0 - 5 * 3_600_000, present: true, ate: 'food_4' }));
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    const L = home.layout() as unknown as { stray: Rect; basket: { image: Rect } };
    const p = { x: L.basket.image.x + L.basket.image.w * 0.3, y: L.basket.image.y + L.basket.image.h * 0.6 };
    // 篮身这一点也落在雪球身上（雪球蹲在篮子后面）
    expect(isIn(p, oldBody(L.stray))).toBe(true);
    d.tap(p.x, p.y);
    expect(state.cats.xueqiu).toBeUndefined();
    expect(state.home.stray).toMatchObject({ trust: 4, present: true });
    expect(d.frame()).toContain('门口小篮子');
  });

  it('第一次探头偷看：点它的眼睛也有反应', async () => {
    const { app, d, state, home } = await launch(() => {});
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    const r = home.layout().stray!;
    // 偷看图右边那只眼睛
    const eye = { x: r.x + r.w * 0.84, y: r.y + r.h * 0.38 };
    expect(isIn(eye, oldBody(r))).toBe(false);
    d.tap(eye.x, eye.y);
    expect(state.home.stray).toMatchObject({ trust: 1, present: false });
  });

  it('隔够了时间、篮子里放好食物：切到门口时雪球就来，不用等下次回家', async () => {
    const { app, d, state, home } = await launch((s) => (s.home.stray = { trust: 1, lastSeenAt: T0 - 5 * 3_600_000, present: false, ate: null }));
    app.go('home');
    d.frame();
    expect(home.layout().stray).toBeNull();
    // 回家时篮子是空的，雪球没来；之后放好食物
    expect(state.home.stray).toMatchObject({ trust: 1, present: false });
    state.home.basket = { item: 'food_3' };
    d.tapLabel('门口');
    d.frame();
    expect(state.home.stray).toMatchObject({ trust: 1, present: true, ate: 'food_3' });
    expect(state.home.basket).toBeNull();
    expect(home.layout().stray).not.toBeNull();
    const later: string[] = [];
    for (let t = 0; t < 1000; t += 200) later.push(...d.frame(200));
    expect(later.join('')).toContain('门口的小白猫吃掉了篮子里的');
  });

  /** 在矩形里按 2px 步长找第一个满足条件的点 */
  const findPoint = (r: Rect, ok: (p: { x: number; y: number }) => boolean) => {
    for (let y = r.y; y <= r.y + r.h; y += 2) for (let x = r.x; x <= r.x + r.w; x += 2) if (ok({ x, y })) return { x, y };
    return null;
  };
  async function livingRoomBoth(level = 7) {
    const ctx = await launch((s) => {
      resident(s);
      if (level > 7) addXp(s.cats.xiaoju, balance().cat.levelXp[level - 1]! - s.cats.xiaoju.xp);
    });
    const petted: string[] = [];
    ctx.game.on((e) => { if (e.type === 'catPetted') petted.push(e.cat); });
    ctx.app.go('home');
    ctx.d.frame();
    // 小橘站在客厅靠右的位置（最靠近雪球），端坐不走动
    const h = ctx.home as unknown as { spots: Record<string, { x: number; y: number }>; walk: unknown };
    h.walk = null;
    h.spots.livingroom = { x: 0.62, y: 0.71 };
    // 雪球站在它最常待的位置，也不走动
    const xq = (ctx.home as unknown as { xq: { spot: { x: number; y: number }; walk: unknown } }).xq;
    xq.walk = null;
    xq.spot = { x: 0.76, y: 0.7 };
    ctx.d.frame(16);
    const home = ctx.home as unknown as {
      catDrawn: { key: string; flip: boolean; dy: number; motion: { dx: number; dy: number; scaleX: number; scaleY: number; rot: number } };
      xqDrawn: { key: string };
    };
    // 每一帧都会换成新的记录：按需读最新的
    const drawn = { get catDrawn() { return home.catDrawn; }, get xqDrawn() { return home.xqDrawn.key; } };
    return { ...ctx, petted, drawn, L: ctx.home.layout() };
  }

  it('客厅里小橘的透明边盖在雪球身上：点雪球真正露出来的地方是点雪球，不会摸到小橘', async () => {
    const { d, petted, drawn, L } = await livingRoomBoth();
    const p = findPoint(L.cat, (q) => isIn(q, L.cat) && maskHit(drawn.xqDrawn, L.xueqiu!, q) === true
      && maskHit(drawn.catDrawn.key, L.cat, q, drawn.catDrawn.flip) === false);
    expect(p).not.toBeNull();
    d.tap(p!.x, p!.y);
    // 点到的是雪球：摸的是雪球，不是小橘
    expect(petted).toEqual(['xueqiu']);
  });

  it('客厅里小橘画在雪球前面：点小橘盖在雪球身上的尾巴、身子，回应的是小橘', async () => {
    // 8 级长成大橘，身子更大，尾巴盖到雪球身上
    const { d, petted, drawn, L, state } = await livingRoomBoth(8);
    expect(state.cats.xiaoju.level).toBe(8);
    // 这一点在雪球的身子中间、也在小橘真正画出来的轮廓里
    const p = findPoint(oldBody(L.xueqiu!), (q) => maskHit(drawn.xqDrawn, L.xueqiu!, q) === true
      && maskHit(drawn.catDrawn.key, L.cat, q, drawn.catDrawn.flip) === true);
    expect(p).not.toBeNull();
    d.tap(p!.x, p!.y);
    expect(petted).toEqual(['xiaoju']);
    expect(d.frame(16).some((t) => XUEQIU_BUBBLES.normal.includes(t as never))).toBe(false);
  });

  it('客厅里两只猫挨着：点雪球清楚露出来的地方（比如鼻尖），不会被小橘外扩的点击余量抢走', async () => {
    const { d, petted, drawn, L } = await livingRoomBoth();
    // 小橘原图在这一格完全透明，只是挨着小橘的轮廓；雪球真正画在这里
    const p = findPoint(L.xueqiu!, (q) => maskHit(drawn.xqDrawn, L.xueqiu!, q) === true
      && maskHit(drawn.catDrawn.key, L.cat, q, drawn.catDrawn.flip) === false
      && maskHit(drawn.catDrawn.key, L.cat, q, drawn.catDrawn.flip, true) === true);
    expect(p).not.toBeNull();
    d.tap(p!.x, p!.y);
    // 点到的是雪球：摸的是雪球，不是小橘
    expect(petted).toEqual(['xueqiu']);
  });

  it('小橘跳起来扑玩具时：点雪球从小橘原来位置露出来的地方，回应的是雪球', async () => {
    const { d, petted, drawn, L, home } = await livingRoomBoth();
    const h = home as unknown as { catAnim: { play(k: string, now: number, ms: number): void }; clock: number };
    h.catAnim.play('play', h.clock, 1400);
    d.frame(350);
    // 跳到最高处：这一帧画的小橘比站在地上时高；用完整逆变换找雪球真正露出来的地方
    expect(drawn.catDrawn.dy).toBeLessThan(-10);
    const p = findPoint(L.xueqiu!, (q) => maskHit(drawn.xqDrawn, L.xueqiu!, q) === true
      && maskHit(drawn.catDrawn.key, L.cat, q, drawn.catDrawn.flip) === true
      && maskHit(drawn.catDrawn.key, L.cat, inverseCatPoint(q, L.cat, drawn.catDrawn.motion), drawn.catDrawn.flip, true) === false);
    expect(p).not.toBeNull();
    const playing = petted.length;
    d.tap(p!.x, p!.y);
    expect(petted.slice(playing)).toEqual(['xueqiu']);
  });

  it('门口篮子的图还没下载完（画棕色占位）时，第 5 次点篮身只开篮子，不会收养雪球', async () => {
    const { app, d, state, home } = await launch((s) => (s.home.stray = { trust: 4, lastSeenAt: T0 - 5 * 3_600_000, present: true, ate: 'food_4' }));
    const get = app.images.get.bind(app.images);
    vi.spyOn(app.images, 'get').mockImplementation((key) => key.startsWith('ui_basket_') ? undefined : get(key));
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    const L = home.layout() as unknown as { stray: Rect; basket: { image: Rect } };
    const r = L.basket.image;
    // 占位方块的中央，也正好落在雪球身上
    const p = { x: r.x + r.w * 0.5, y: r.y + r.h * 0.65 };
    expect(maskHit('cat_xueqiu_eat', L.stray, p) === true || isIn(p, oldBody(L.stray))).toBe(true);
    d.tap(p.x, p.y);
    expect(state.cats.xueqiu).toBeUndefined();
    expect(state.home.stray).toMatchObject({ trust: 4, present: true });
    expect(d.frame()).toContain('门口小篮子');
  });

  it('门口雪球蹲在篮子后面吃东西：点它从篮子图透明处露出来的眼睛、脑袋是点雪球，不会打开篮子', async () => {
    const { app, d, state, home } = await launch((s) => (s.home.stray = { trust: 2, lastSeenAt: T0 - 5 * 3_600_000, present: true, ate: 'food_3' }));
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    const L = home.layout() as unknown as { stray: Rect; basket: { image: Rect } };
    const basketKey = state.home.basket ? 'ui_basket_full' : 'ui_basket_empty';
    const p = findPoint(L.basket.image, (q) => maskHit('cat_xueqiu_eat', L.stray, q) === true && maskHit(basketKey, L.basket.image, q) === false);
    expect(p).not.toBeNull();
    d.tap(p!.x, p!.y);
    expect(state.home.stray).toMatchObject({ trust: 3, present: false });
    expect(d.frame()).not.toContain('门口小篮子');
  });

  it('晒客厅的猫房名片：雪球入住后也画上它，站在小橘右边；立绘没下载完就不画', async () => {
    const { app, share, analytics } = await launch(resident);
    app.go('home');
    const background = { width: 750, height: 1625 } as ImageLike;
    vi.spyOn(app.images, 'peekBackground').mockReturnValue(background);
    const drawImage = vi.fn<(image: ImageLike, x: number, y: number, w: number, h: number) => void>();
    const ctx = { drawImage, fillRect: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D;
    vi.spyOn(share, 'renderImage').mockImplementation((_w, _h, draw) => { draw(ctx); return 'mock://room'; });
    app.shareHome('livingroom');
    const xq = drawImage.mock.calls.find(([img]) => img === app.images.get('cat_xueqiu_idle'));
    const cat = drawImage.mock.calls.find(([img]) => img === app.images.get('cat_junior_idle') || img === app.images.get('cat_idle'));
    expect(xq).toBeDefined();
    expect(cat).toBeDefined();
    expect(xq![1] + xq![3] / 2).toBeGreaterThan(cat![1] + cat![3] / 2);
    expect(xq![1] + xq![3]).toBeLessThanOrEqual(CARD_W + xq![3] * 0.15);
    expect(analytics.events.map((e) => e.event)).toEqual(['share_room']);
    // 弱网：雪球立绘还没到，名片上照样只画小橘
    const get = app.images.get.bind(app.images);
    vi.spyOn(app.images, 'get').mockImplementation((key) => key.startsWith('cat_xueqiu_') ? undefined : get(key));
    drawImage.mockClear();
    app.shareHome('livingroom');
    expect(drawImage.mock.calls.length).toBeGreaterThan(0);
    expect(drawImage.mock.calls.some(([img]) => img === undefined)).toBe(false);
  });

  /** 晒客厅：把名片画到一个只记 drawImage 的画布上 */
  function captureRoomCard(app: Awaited<ReturnType<typeof launch>>['app'], share: MockShare) {
    vi.spyOn(app.images, 'peekBackground').mockReturnValue({ width: 750, height: 1625 } as ImageLike);
    const drawImage = vi.fn<(image: ImageLike, x: number, y: number, w: number, h: number) => void>();
    const ctx = { drawImage, fillRect: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D;
    vi.spyOn(share, 'renderImage').mockImplementation((_w, _h, draw) => { draw(ctx); return 'mock://room'; });
    return drawImage;
  }

  it('小橘出门、雪球独自在家：名片画雪球；雪球立绘没下载完就不导出空房间，用默认分享图', async () => {
    const { app, share, state, clock } = await launch((s) => {
      resident(s);
      s.home.outing = { departAt: T0 - 3_600_000, returnAt: T0 + 3 * 3_600_000, packedItem: null, spot: 'garden' };
    });
    app.go('home');
    expect(clock.now).toBeLessThan(state.home.outing!.returnAt);
    const drawImage = captureRoomCard(app, share);
    app.shareHome('livingroom');
    expect(share.shared[0]?.imageUrl).toBe('mock://room');
    expect(drawImage.mock.calls.some(([img]) => img === app.images.get('cat_xueqiu_idle') || img === app.images.get('cat_xueqiu_sleep'))).toBe(true);
    // 弱网：雪球立绘还没到
    const get = app.images.get.bind(app.images);
    vi.spyOn(app.images, 'get').mockImplementation((key) => key.startsWith('cat_xueqiu_') ? undefined : get(key));
    app.shareHome('livingroom');
    expect(share.shared[1]?.imageUrl).not.toBe('mock://room');
  });

  it('夜里晒客厅：名片上的雪球和屏幕上一样在睡觉', async () => {
    const { app, share, game } = await launch(resident);
    app.go('home');
    vi.spyOn(game, 'sceneLight', 'get').mockReturnValue('night');
    const drawImage = captureRoomCard(app, share);
    app.shareHome('livingroom');
    const xq = drawImage.mock.calls.map(([img]) => img);
    expect(xq).toContain(app.images.get('cat_xueqiu_sleep'));
    expect(xq).not.toContain(app.images.get('cat_xueqiu_idle'));
  });

  it('入住纪念卡分享：记一次 share_adoption；弱网立绘没到时分享按钮显示加载中，点了不发占位图', async () => {
    const { app, d, home, share, analytics } = await launch((s) => (s.home.stray = { trust: 4, lastSeenAt: null, present: true, ate: null }));
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    const stray = home.layout().stray!;
    d.tap(mid(stray).x, mid(stray).y);
    d.frame(400);
    const get = app.images.get.bind(app.images);
    const spy = vi.spyOn(app.images, 'get').mockImplementation((key) => key.startsWith('cat_xueqiu_') ? undefined : get(key));
    const f = d.frame(16);
    expect(f).toContain('照片加载中…');
    expect(f).not.toContain('分享给好友');
    d.tapLabel('照片加载中…');
    expect(share.shared).toHaveLength(0);
    // 不当成「欢迎回家」，卡还开着
    expect(d.frame(16)).toContain('家里多了一位新成员 · 雪球');
    spy.mockRestore();
    d.frame(400);
    d.tapLabel('分享给好友');
    expect(share.shared[share.shared.length - 1]?.title).toBe('家里多了一位新成员 · 雪球');
    expect(analytics.events.map((e) => e.event)).toContain('share_adoption');
  });

  it('Esc / 回车收下入住纪念卡（刚弹出 0.3 秒内不算）', async () => {
    const { app, d, home } = await launch((s) => (s.home.stray = { trust: 4, lastSeenAt: null, present: true, ate: null }));
    app.go('home');
    d.frame();
    d.tapLabel('门口');
    d.frame();
    const stray = home.layout().stray!;
    d.tap(mid(stray).x, mid(stray).y);
    d.frame(16);
    d.key('Enter');
    expect(d.frame(16)).toContain('欢迎回家');
    d.frame(400);
    d.key('Escape');
    expect(d.frame()).not.toContain('欢迎回家');
  });
});

describe('雪球与小橘：双猫同居（PR A2）', () => {
  afterEach(() => resetBalance());
  type Rect = { x: number; y: number; w: number; h: number };
  type HomeI = {
    layout(): { xueqiu: Rect | null; cat: Rect; tray: Rect };
    xueqiuIn(room: string): boolean;
    xq: { walk: unknown; spot: { x: number; y: number } };
  };
  const mid = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h * 0.6 });
  async function launch(follow: number, edit: (s: ReturnType<typeof freshState>) => void = () => {}, size: [number, number] = [W, H]) {
    configureBalance({ adoption: { followChance: follow } });
    const clock = { now: T0 };
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[6]!);
    state.home.lastVisitAt = clock.now - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = clock.now;
    state.home.outingsDay = dayKeyOf(clock.now);
    state.home.outingsToday = balance().outing.maxPerDay;
    state.cats.xueqiu = { ...state.cats.xiaoju, id: 'xueqiu', level: 1, xp: 0, satiety: 80, feedCount: 0, playCount: 0, petCount: 0, itemsTried: [] };
    state.diary.photos.push('photo_xq_01');
    edit(state);
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(...size);
    const share = new MockShare();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), share });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: HomeI } }).scenes.home;
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    return { app, d, state, home, clock, game, share };
  }
  const settle = (d: ReturnType<typeof fakeDisplay>) => { for (let t = 0; t < 2000; t += 100) d.frame(100); };
  const traySlot = (home: HomeI, i: number) => traySlotAt(trayInner(home.layout().tray), i, 0);

  it('跟着小橘：切到卧室时雪球一起从右边走进来；去门口时它不跟，留在卧室', async () => {
    const { d, home } = await launch(1);
    expect(home.layout().xueqiu).not.toBeNull();
    d.tapLabel('卧室');
    d.frame(100);
    expect(home.xueqiuIn('bedroom')).toBe(true);
    expect(home.xq.walk).not.toBeNull();
    expect(d.drawnImages().some((src) => /cat_xueqiu_walk/.test(src))).toBe(true);
    settle(d);
    expect(home.xq.walk).toBeNull();
    d.tapLabel('门口');
    d.frame();
    expect(home.layout().xueqiu).toBeNull();
    expect(home.xueqiuIn('bedroom')).toBe(true);
  });

  it('这次回家没跟着：雪球一直待在定下的那间，切过去才看得到（像找猫）', async () => {
    const { d, home } = await launch(0);
    const room = home.xueqiuIn('bedroom') ? 'bedroom' : 'livingroom';
    const other = room === 'bedroom' ? '客厅' : '卧室';
    d.tapLabel(other);
    settle(d);
    expect(home.layout().xueqiu).toBeNull();
    d.tapLabel(room === 'bedroom' ? '卧室' : '客厅');
    settle(d);
    expect(home.layout().xueqiu).not.toBeNull();
  });

  it('点哪只照顾哪只：点了雪球，名片换成雪球，底部的零食喂给它；再点小橘，零食给小橘', async () => {
    const { d, state, home } = await launch(1, (s) => {
      s.home.food = ['food_3', 'food_3'];
      s.home.toys = [];
      s.cats.xueqiu!.satiety = 50;
    });
    const xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    const card = d.frame(16).join('|');
    expect(card).toContain('雪球');
    expect(card).toContain('亲密度 1 级');
    settle(d);
    let slot = traySlot(home, 0);
    d.tap(slot.x + slot.w / 2, slot.y + slot.h / 2);
    expect(state.cats.xueqiu!.feedCount).toBe(1);
    expect(state.cats.xiaoju.feedCount).toBe(0);
    expect(state.home.food).toEqual(['food_3']);
    // 第一次喂雪球鱼干拼盘：拍到「优雅吃鱼干」，先收进日记
    settle(d);
    expect(state.diary.photos).toContain('photo_xq_03');
    // 照片等雪球吃完才弹出，再等它完全出来
    settle(d);
    d.tapLabel('收进日记');
    settle(d);
    const cat = home.layout().cat;
    d.tap(cat.x + cat.w / 2, cat.y + cat.h * 0.6);
    expect(d.frame(16).join('|')).toContain('亲密度 7 级');
    settle(d);
    slot = traySlot(home, 0);
    d.tap(slot.x + slot.w / 2, slot.y + slot.h / 2);
    expect(state.cats.xiaoju.feedCount).toBe(1);
    expect(state.cats.xueqiu!.feedCount).toBe(1);
  });

  it('小橘溜出门了：雪球在家，底部的玩具直接给雪球，不再提示「等它回来」', async () => {
    const { d, state, home } = await launch(1, (s) => {
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
      s.home.food = [];
      s.home.outing = { departAt: T0 - 3_600_000, returnAt: T0 + 3 * 3_600_000, packedItem: null, spot: 'garden' };
    });
    expect(home.layout().xueqiu).not.toBeNull();
    const slot = traySlot(home, 0);
    d.tap(slot.x + slot.w / 2, slot.y + slot.h / 2);
    expect(state.cats.xueqiu!.playCount).toBe(1);
    expect(state.home.toys[0]?.usesLeft).toBe(2);
    expect(d.frame(16).join('')).not.toContain('等它回来');
  });

  it('雪球饿了不肯玩：提示写的是雪球', async () => {
    const { d, state, home } = await launch(1, (s) => {
      s.home.toys = [{ item: 'cloth_3', usesLeft: 3 }];
      s.home.food = [];
      s.cats.xueqiu!.satiety = 5;
      s.cats.xueqiu!.lastPetAt = T0;
    });
    const xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    expect(d.frame(16).some((t) => XUEQIU_BUBBLES.hungry.includes(t as never))).toBe(true);
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_hungry.png');
    settle(d);
    const slot = traySlot(home, 0);
    d.tap(slot.x + slot.w / 2, slot.y + slot.h / 2);
    const later: string[] = [];
    for (let t = 0; t < 1000; t += 100) later.push(...d.frame(100));
    expect(later.join('')).toContain('雪球饿了，不肯玩');
    expect(state.cats.xueqiu!.playCount).toBe(0);
  });

  it('雪球的话画在小橘和家具之后，不被前面的小橘尾巴盖住', async () => {
    const { d, home } = await launch(1, (s) => { s.cats.xueqiu!.lastPetAt = T0; });
    const xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    d.frame(16);
    const order = d.drawOrder();
    const bubble = order.findIndex((o) => XUEQIU_BUBBLES.normal.some((l) => o === `text:${l}`));
    // 小橘的立绘（不论哪个成长阶段、哪个姿势）
    const xiaoju = order.map((o, i) => (/^img:.*\/cat_(?!xueqiu)/.test(o) ? i : -1)).filter((i) => i >= 0);
    expect(bubble).toBeGreaterThan(-1);
    expect(xiaoju.length).toBeGreaterThan(0);
    expect(bubble).toBeGreaterThan(Math.max(...xiaoju));
  });

  it('日记里多了「雪球与小橘」：18 张单独计数，点开看照片', async () => {
    const { app, d } = await launch(1);
    app.go('diary');
    // 标签：日记、雪球、藏宝盒（门口开放了）
    expect(d.frame()).toEqual(expect.arrayContaining(['日记', '雪球', '藏宝盒']));
    d.tapLabel('雪球');
    const f = d.frame();
    expect(f).toContain('雪球与小橘 · 已收集 1 / 18');
    expect(f).toContain('第一次进门');
    // 原来那本照旧只数小橘的 36 张
    d.tapLabel('日记');
    expect(d.frame().join('')).toContain('已收集 0 / 36');
  });

  it('名片和底部给的是同一只：点了雪球再去只有小橘的门口，名片换回小橘，零食也给小橘', async () => {
    const { d, state, home } = await launch(1, (s) => { s.home.food = ['food_4']; s.home.toys = []; });
    const xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    expect(d.frame(16).join('|')).toContain('雪球');
    settle(d);
    d.tapLabel('门口');
    settle(d);
    const f = d.frame(16);
    expect(home.layout().xueqiu).toBeNull();
    expect(f).toContain('小橘');
    expect(f).not.toContain('雪球');
    const slot = traySlot(home, 0);
    d.tap(slot.x + slot.w / 2, slot.y + slot.h / 2);
    expect(state.cats.xiaoju.feedCount).toBe(1);
    expect(state.cats.xueqiu!.feedCount).toBe(0);
  });

  it('小橘溜出门、只有雪球在家：名片自动显示雪球；托盘空了也提示去做，不说等小橘回来', async () => {
    const { d, home } = await launch(1, (s) => {
      s.home.toys = [];
      s.home.food = [];
      s.home.outing = { departAt: T0 - 3_600_000, returnAt: T0 + 3 * 3_600_000, packedItem: null, spot: 'garden' };
    });
    expect(home.layout().xueqiu).not.toBeNull();
    const f = d.frame(16).join('');
    expect(f).toContain('雪球');
    expect(f).toContain('做个三级以上的玩具或零食带回来');
    expect(f).not.toContain('等它回来再给它吧');
  });

  it('夜里睡着的雪球不跟着切房间搬家：小橘睡在门口时，雪球睡在原来的客厅，切去卧室看不到它', async () => {
    const { d, home, clock } = await launch(1);
    const day = new Date(T0);
    clock.now = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 21, 59).getTime();
    d.tapLabel('门口');
    settle(d);
    clock.now += 60_000; // 22:00，小橘就在门口睡着了
    settle(d);
    expect(home.xueqiuIn('livingroom')).toBe(true);
    d.tapLabel('客厅');
    settle(d);
    expect(home.layout().xueqiu).not.toBeNull();
    d.tapLabel('卧室');
    settle(d);
    expect(home.layout().xueqiu).toBeNull();
    expect(home.xueqiuIn('livingroom')).toBe(true);
  });

  it('小橘出门时雪球独自在客厅：到了 22:00 就在客厅睡着，不会消失、跑去卧室', async () => {
    const { d, home, clock, state } = await launch(1);
    const day = new Date(T0);
    clock.now = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 21, 59).getTime();
    state.home.outing = { departAt: clock.now - 3_600_000, returnAt: clock.now + 3 * 3_600_000, packedItem: null, spot: 'garden' };
    // 拨钟过去不让雪球饿着（饿了画的是饿的样子）
    state.cats.xueqiu!.satiety = 95;
    state.cats.xueqiu!.updatedAt = clock.now;
    settle(d);
    expect(home.layout().xueqiu).not.toBeNull();
    clock.now += 60_000; // 22:00，雪球睡着了
    settle(d);
    expect(home.xueqiuIn('livingroom')).toBe(true);
    expect(home.layout().xueqiu).not.toBeNull();
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_sleep.png');
    d.tapLabel('卧室');
    settle(d);
    expect(home.layout().xueqiu).toBeNull();
  });

  it('买了圆形猫窝自动进卧室、雪球跟过来；再去门口等小橘睡着，雪球睡在卧室，不回到先前的客厅', async () => {
    const { d, home, clock, state } = await launch(1, (s) => {
      // 两只都用过猫窝，不弹家具照片
      s.cats.xiaoju.furnitureUsed.push('cat_bed');
      s.cats.xueqiu!.furnitureUsed = ['cat_bed'];
      s.diary.photos.push('photo_furn_cat_bed', 'photo_xq_08');
    });
    state.home.furnitureOwned.push('cat_bed');
    state.home.layout.push(defaultPlacement('cat_bed'));
    (home as unknown as { closeShop(id: FurnitureId): void }).closeShop('cat_bed');
    settle(d);
    expect(home.xueqiuIn('bedroom')).toBe(true);
    d.tapLabel('门口');
    settle(d);
    expect(home.xueqiuIn('bedroom')).toBe(true);
    const day = new Date(T0);
    clock.now = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 22, 0).getTime();
    settle(d);
    expect(home.xueqiuIn('bedroom')).toBe(true);
    expect(home.xueqiuIn('livingroom')).toBe(false);
  });

  it('布置里切到卧室也一样：雪球跟过来，去门口后睡在卧室', async () => {
    const { d, home, clock } = await launch(1);
    // 布置模式里切房间只改看的房间（DecorateMode 的房间标签）
    (home as unknown as { room: string }).room = 'bedroom';
    d.frame(16);
    expect(home.xueqiuIn('bedroom')).toBe(true);
    d.tapLabel('门口');
    settle(d);
    const day = new Date(T0);
    clock.now = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 22, 0).getTime();
    settle(d);
    expect(home.xueqiuIn('bedroom')).toBe(true);
  });

  it('卧室的猫房名片把雪球整只放进画面：端坐不裁耳尖，饿了不裁尾巴尖', async () => {
    for (const hungry of [false, true]) {
      const { app, d, share } = await launch(1, (s) => { if (hungry) s.cats.xueqiu!.satiety = 3; });
      d.tapLabel('卧室');
      settle(d);
      vi.spyOn(app.images, 'peekBackground').mockReturnValue({ width: 750, height: 1625 } as ImageLike);
      const drawImage = vi.fn<(image: ImageLike, x: number, y: number, w: number, h: number) => void>();
      const ctx = { drawImage, fillRect: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D;
      vi.spyOn(share, 'renderImage').mockImplementation((_w, _h, draw) => { draw(ctx); return 'mock://room'; });
      app.shareHome('bedroom');
      const key = hungry ? 'cat_xueqiu_hungry' : 'cat_xueqiu_idle';
      const call = drawImage.mock.calls.find(([img]) => img === app.images.get(key));
      expect(call, key).toBeTruthy();
      const [, x, y, w, h] = call!;
      const b = maskBounds(key)!;
      expect(y + h * b.top, `${key} 上沿`).toBeGreaterThanOrEqual(0);
      expect(x + w * b.right, `${key} 右沿`).toBeLessThanOrEqual(CARD_W);
      expect(x + w * b.left, `${key} 左沿`).toBeGreaterThanOrEqual(0);
      expect(y + h * b.bottom, `${key} 下沿`).toBeLessThanOrEqual(CARD_H - 64);
    }
  });

  it('窄屏名片放不下名字时，标签写上是哪只（「雪球 1 级」）', async () => {
    const { d, home } = await launch(1, (s) => {
      // 有家具才有「布置」按钮，名片更窄；两只猫都已经用过它（不弹家具照片）
      s.home.furnitureOwned.push('plant');
      s.home.layout.push(defaultPlacement('plant'));
      s.cats.xiaoju.furnitureUsed.push('plant');
      s.cats.xueqiu!.furnitureUsed = ['plant'];
      s.diary.photos.push('photo_furn_plant');
    }, [320, 568]);
    expect(d.frame(16)).toContain('小橘 7 级');
    const xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    expect(d.frame(16)).toContain('雪球 1 级');
  });

  it('雪球站在猫草后面：猫草画在雪球前面，不被雪球的脚和尾巴截掉', async () => {
    const { d, home } = await launch(1, (s) => {
      s.home.furnitureOwned.push('plant');
      s.home.layout.push({ id: 'plant', room: 'livingroom', x: 0.77, bottom: 0.695 });
    });
    const xq = (home as unknown as { xq: { spot: { x: number; y: number }; walk: unknown } }).xq;
    xq.walk = null;
    xq.spot = { x: 0.76, y: 0.68 };
    d.frame(16);
    const order = d.drawOrder();
    const plant = order.findIndex((o) => o.includes('furn_plant'));
    const xueqiu = order.findIndex((o) => o.includes('cat_xueqiu_'));
    expect(plant).toBeGreaterThan(-1);
    expect(xueqiu).toBeGreaterThan(-1);
    expect(plant).toBeGreaterThan(xueqiu);
  });

  it('夜里饿着的雪球：屏幕上和晒出去的猫房名片上都是饿了的样子，不是睡觉', async () => {
    const { app, d, game, share, state } = await launch(1, (s) => { s.cats.xueqiu!.satiety = 3; });
    vi.spyOn(game, 'sceneLight', 'get').mockReturnValue('night');
    d.frame(16);
    expect(state.cats.xueqiu!.satiety).toBeLessThan(balance().cat.hungryBelow);
    expect(d.drawnImages()).toContain('second_cat/images/cat_xueqiu_hungry.png');
    vi.spyOn(app.images, 'peekBackground').mockReturnValue({ width: 750, height: 1625 } as ImageLike);
    const drawImage = vi.fn<(image: ImageLike) => void>();
    const ctx = { drawImage, fillRect: vi.fn(), fillText: vi.fn() } as unknown as CanvasRenderingContext2D;
    vi.spyOn(share, 'renderImage').mockImplementation((_w, _h, draw) => { draw(ctx); return 'mock://room'; });
    app.shareHome('livingroom');
    const drawn = drawImage.mock.calls.map(([img]) => img);
    expect(drawn).toContain(app.images.get('cat_xueqiu_hungry'));
    expect(drawn).not.toContain(app.images.get('cat_xueqiu_sleep'));
  });

  it('心愿说明：雪球住进来以后写明任一只都能完成', () => {
    expect(wishHint({ kind: 'feed', item: 'food_3' }, 15, true)).toBe('去工作台做一份鱼干拼盘，带回家喂小橘或雪球吃一次，做到的那只亲密度 +15');
    expect(wishHint({ kind: 'pet' }, 15, true)).toBe('摸摸小橘或雪球就能完成，做到的那只亲密度 +15');
    // 只有小橘时照旧
    expect(wishHint({ kind: 'feed', item: 'food_3' }, 15)).toBe('去工作台做一份鱼干拼盘，带回家喂小橘吃一次，亲密度 +15');
  });

  it('雪球帮忙完成今日心愿：提示写雪球的亲密度', async () => {
    const { d, state, home } = await launch(1, (s) => {
      s.home.wish = { dayKey: s.dayKey, goal: { kind: 'pet' }, completed: false };
    });
    const xq = home.layout().xueqiu!;
    d.tap(mid(xq).x, mid(xq).y);
    expect(state.home.wish?.completed).toBe(true);
    const later: string[] = [];
    for (let t = 0; t < 3000; t += 100) later.push(...d.frame(100));
    expect(later.join('')).toContain(`完成了今日心愿！雪球的亲密度 +${balance().cat.wishBonusXp}`);
  });
});

describe('阳光阳台、主题家具与墙地换色（PR B）', () => {
  afterEach(() => resetBalance());
  type Rect = { x: number; y: number; w: number; h: number };
  type HomeI = { layout(): { tabs: Rect; shop: Rect | null; notePin: Rect | null; dock: Rect }; room: string };
  /** 小橘 level 级、白天 15:00（at 给了就用那个时刻）；xueqiu 给了就让雪球住进来、到那一级 */
  async function launch(level: number, opts: { at?: number; xueqiu?: number; size?: [number, number]; edit?: (s: ReturnType<typeof freshState>) => void } = {}) {
    const day = new Date(T0);
    const clock = { now: opts.at ?? new Date(day.getFullYear(), day.getMonth(), day.getDate(), 15, 0).getTime() };
    const state = freshState(clock.now);
    addXp(state.cats.xiaoju, balance().cat.levelXp[level - 1]!);
    state.home.lastVisitAt = clock.now - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = clock.now;
    state.home.outingsDay = dayKeyOf(clock.now);
    state.home.outingsToday = balance().outing.maxPerDay;
    state.coins = 20_000;
    // 有一件家具才有「布置」，日常家具都买齐、用过（不弹照片）
    state.home.furnitureOwned.push('plant');
    state.home.layout.push(defaultPlacement('plant'));
    state.cats.xiaoju.furnitureUsed.push('plant');
    state.diary.photos.push('photo_furn_plant');
    if (opts.xueqiu) {
      state.cats.xueqiu = { ...state.cats.xiaoju, id: 'xueqiu', level: opts.xueqiu, xp: balance().cat.levelXp[opts.xueqiu - 1]!, satiety: 80, feedCount: 0, playCount: 0, petCount: 0, itemsTried: [], furnitureUsed: ['plant'] };
      state.diary.photos.push('photo_xq_01');
    }
    opts.edit?.(state);
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(...(opts.size ?? [W, H]));
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), share: new MockShare() });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: HomeI } }).scenes.home;
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    return { app, d, state, home, clock, game };
  }
  const settle = (d: ReturnType<typeof fakeDisplay>) => { for (let t = 0; t < 2000; t += 100) d.frame(100); };
  const openShop = (d: ReturnType<typeof fakeDisplay>, home: HomeI) => {
    const s = home.layout().shop!;
    d.tap(s.x + s.w / 2, s.y + s.h / 2);
    return d.frame();
  };

  it('7 级只有三个房间；8 级多出「阳台」，切过去画阳台背景', async () => {
    const low = await launch(7);
    expect(low.d.frame()).not.toContain('阳台');
    const { d, home, app } = await launch(8);
    expect(app.images.packageStatus('themes')).toBe('ready');
    expect(d.frame()).toContain('阳台');
    // 阳台日景按需解码：7 级就下载了 themes 分包，但进阳台之前没有解码这张大图
    expect(app.images.get('bg_home_balcony')).toBeUndefined();
    d.tapLabel('阳台');
    settle(d);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    settle(d);
    expect(home.room).toBe('balcony');
    expect(d.drawnImages()).toContain('themes/images/bg_home_balcony.jpg');
  });

  it('320 宽窄屏：四个房间的切换栏收窄，在屏幕里，不压门边便利贴', async () => {
    const { d, home, app } = await launch(8, { size: [320, 568] });
    (app as unknown as { lastOfflineNote: { text: string; dayKey: number } }).lastOfflineNote = { text: '在窗台上睡了一下午', dayKey: dayKeyOf(T0) };
    const labels = d.frame();
    expect(home.layout().notePin).not.toBeNull();
    expect(labels).toContain('阳台');
    const L = home.layout();
    expect(L.tabs.x).toBeGreaterThanOrEqual(0);
    expect(L.tabs.x + L.tabs.w).toBeLessThanOrEqual(320);
    expect(L.tabs.w / 4).toBeGreaterThanOrEqual(44);
    if (L.notePin) expect(L.notePin.x + L.notePin.w).toBeLessThanOrEqual(L.tabs.x);
  });

  it('家具店四个页签：7 级时主题页签能翻看，写着几级开放，点「买下」也买不了', async () => {
    const { d, home, state } = await launch(7);
    const shop = openShop(d, home);
    for (const tab of ['日常', '暖冬', '樱春', '墙地']) expect(shop).toContain(tab);
    d.tapLabel('暖冬');
    const winter = d.frame();
    expect(winter).toContain('暖桌被炉');
    expect(winter).toContain('亲密度 8 级开放主题家具和墙地换色，先攒点金币吧');
    // 列表只画看得到的几件：看得到的都写着几级开放和价格，没有一个能买
    expect(winter).toContain('8 级开放 · 780');
    expect(winter.filter((l) => /^8 级开放 · \d+$/.test(l)).length).toBeGreaterThanOrEqual(4);
    expect(winter.some((l) => l.startsWith('买下'))).toBe(false);
    d.tapLabel('墙地');
    const skins = d.frame();
    expect(skins).toContain('蜂蜜暖茶');
    expect(skins).toContain('正在用 ✓');
    expect(state.home.furnitureOwned).toEqual(['plant']);
  });

  it('8 级买主题家具：要雪球亲密度的写在按钮上；买下复古小暖炉，摆进客厅', async () => {
    const { d, home, state } = await launch(8, { xueqiu: 3 });
    openShop(d, home);
    d.tapLabel('暖冬');
    const winter = d.frame();
    // 雪球 3 级：毛线猫窝能买，被炉要 5 级
    expect(winter).toContain('雪球 5 级 · 780');
    expect(winter).toContain('买下 · 680');
    d.tapLabel('买下 · 620');
    settle(d);
    expect(state.home.furnitureOwned).toContain('winter_heater');
    expect(state.coins).toBe(20_000 - 620);
    expect(state.home.layout.find((p) => p.id === 'winter_heater')?.room).toBe('livingroom');
    expect(d.drawnImages()).toContain('themes/images/furn_winter_heater.png');
  });

  it('买下樱春的风铃：自动切到阳台，挂在阳台墙上', async () => {
    const { d, home, state } = await launch(8);
    openShop(d, home);
    d.tapLabel('樱春');
    d.frame();
    d.tapLabel('买下 · 460');
    settle(d);
    expect(home.room).toBe('balcony');
    expect(state.home.layout.find((p) => p.id === 'spring_windchime')?.room).toBe('balcony');
    expect(d.drawnImages()).toContain('themes/images/furn_spring_windchime.png');
  });

  it('夜里 22:30：打折的几件标「六折」和原价，按折后价买下；页签上有小红点提示', async () => {
    const day = new Date(T0);
    const night = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 22, 30).getTime();
    const sale = nightSale(night);
    const id = sale[0]!;
    const isSkin = id.startsWith('skin_');
    const def = isSkin ? ROOM_SKINS.find((s) => s.id === id)! : FURNITURE.find((f) => f.id === id)!;
    const tab = isSkin ? '墙地' : def && 'theme' in def && def.theme === 'winter' ? '暖冬' : '樱春';
    const { d, home, state } = await launch(8, { at: night, xueqiu: 5 });
    openShop(d, home);
    d.tapLabel(tab);
    const labels = d.frame();
    expect(labels).toContain('夜间六折：今晚 24 点前，标着「六折」的几件打六折');
    expect(labels.filter((l) => l === '六折').length).toBe(sale.filter((x) => (isSkin ? x.startsWith('skin_') : FURNITURE.find((f) => f.id === x)?.theme === (def as { theme?: string }).theme)).length);
    expect(labels).toContain(`原价 ${def.price}`);
    const price = salePrice(def.price!);
    // 打折的那件可能在列表下面：滚到看得到
    for (let i = 0; i < 10 && !d.labels.some((l) => l.text === `买下 · ${price}` && l.y < H - 120); i++) {
      d.wheel(120);
      d.frame();
    }
    d.tapLabel(`买下 · ${price}`);
    settle(d);
    expect(state.coins).toBe(20_000 - price);
  });

  it('白天没有「六折」', async () => {
    const { d, home } = await launch(8, { xueqiu: 5 });
    openShop(d, home);
    for (const tab of ['暖冬', '樱春', '墙地']) {
      d.tapLabel(tab);
      expect(d.frame()).not.toContain('六折');
    }
  });

  it('墙地换色：买下青柠薄荷就换上，关掉商店，房间墙上挂起小藤蔓；再换回原木奶油', async () => {
    const { d, home, state } = await launch(8);
    openShop(d, home);
    d.tapLabel('墙地');
    d.frame();
    d.tapLabel('买下 · 800');
    const after = d.frame();
    expect(after).not.toContain('墙地');
    expect(state.home.activeSkin).not.toBe('skin_default');
    const skin = state.home.activeSkin.replace('skin_', '');
    expect(d.drawnImages()).toContain(`themes/images/skin_deco_${skin}.png`);
    openShop(d, home);
    d.tapLabel('墙地');
    d.frame();
    d.tapLabel('换上');
    d.frame();
    expect(state.home.activeSkin).toBe('skin_default');
    expect(d.drawnImages().some((p) => p.includes('skin_deco'))).toBe(false);
  });

  it('升到 8 级：提示解锁了阳光阳台、主题家具和墙地换色', async () => {
    const { d, state, game } = await launch(7);
    const need = balance().cat.levelXp[7]! - state.cats.xiaoju.xp;
    state.cats.xiaoju.xp += need - 1;
    state.cats.xiaoju.lastPetAt = null;
    game.pet();
    const seen: string[] = [];
    for (let t = 0; t < 1500; t += 100) seen.push(...d.frame(100));
    // 提示较长时会折行，拼起来再看
    expect(seen.join('')).toContain('解锁了阳光阳台、主题家具和墙地换色');
  });

  it('雪球升到 3 级、主题已开放：提示能买粗毛线猫窝、格子野餐垫了', async () => {
    const { d, state, game } = await launch(8, { xueqiu: 2 });
    state.cats.xueqiu!.xp = balance().cat.levelXp[2]! - 1;
    game.pet('xueqiu');
    const seen: string[] = [];
    for (let t = 0; t < 1500; t += 100) seen.push(...d.frame(100));
    expect(seen.join('')).toContain('雪球的亲密度升到 3 级，能买粗毛线猫窝、格子野餐垫了');
  });

  it('换色叠在背景上、家具下面：淡色铺满房间，挂饰排在墙面家具前面画', () => {
    const fills: { style: unknown; rect: number[] }[] = [];
    const drawn: string[] = [];
    let style: unknown = '';
    const ctx = {
      set fillStyle(v: unknown) { style = v; },
      fillRect(x: number, y: number, w: number, h: number) { fills.push({ style, rect: [x, y, w, h] }); },
      drawImage: (img: { path: string }) => drawn.push(img.path),
      save() {}, restore() {}, translate() {}, scale() {},
    } as unknown as CanvasRenderingContext2D;
    const img = (path: string) => ({ width: 100, height: 100, path }) as unknown as ImageLike;
    const images = { get: (k: string) => (k === 'skin_deco_honey' || k === 'furn_spring_curtain' ? img(k) : undefined) } as unknown as Images;
    const frame = { x: 0, y: 0, w: 300, h: 650 };
    drawRoomContents(ctx, images, 'bedroom', [{ id: 'spring_curtain', room: 'bedroom', x: 0.2, bottom: 0.25 }], frame, 500, () => drawn.push('cat'), { skin: 'skin_honey' });
    expect(fills[0]).toEqual({ style: 'rgba(214, 138, 58, 0.11)', rect: [0, 0, 300, 650] });
    expect(drawn).toEqual(['skin_deco_honey', 'furn_spring_curtain', 'cat']);
    fills.length = 0;
    drawn.length = 0;
    drawRoomContents(ctx, images, 'bedroom', [], frame, 500, () => drawn.push('cat'), { skin: 'skin_default' });
    expect(fills).toEqual([]);
    expect(drawn).toEqual(['cat']);
  });
});

describe('PR #51 审查回归', () => {
  afterEach(() => resetBalance());
  type Rect = { x: number; y: number; w: number; h: number };
  type HomeI = { layout(): { tabs: Rect; shop: Rect | null; frame: Rect }; room: string };
  async function launch(level: number, at: number, edit: (s: ReturnType<typeof freshState>) => void = () => {}) {
    const clock = { now: at };
    const state = freshState(clock.now);
    addXp(state.cats.xiaoju, balance().cat.levelXp[level - 1]!);
    state.home.lastVisitAt = clock.now - 10 * 60_000;
    state.cats.xiaoju.satiety = 90;
    state.cats.xiaoju.updatedAt = clock.now;
    state.home.outingsDay = dayKeyOf(clock.now);
    state.home.outingsToday = balance().outing.maxPerDay;
    state.coins = 1000;
    state.home.furnitureOwned.push('plant');
    state.home.layout.push(defaultPlacement('plant'));
    state.cats.xiaoju.furnitureUsed.push('plant');
    state.diary.photos.push('photo_furn_plant');
    edit(state);
    const game = new Game(state, { now: () => clock.now, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), share: new MockShare() });
    await app.images.loadSubpackages(d.display);
    const home = (app as unknown as { scenes: { home: HomeI } }).scenes.home;
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    return { app, d, state, home, clock };
  }
  const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  const openShop = (d: ReturnType<typeof fakeDisplay>, home: HomeI) => {
    const s = home.layout().shop!;
    d.tap(s.x + s.w / 2, s.y + s.h / 2);
    return d.frame();
  };

  it('零点前按下樱花风铃（280）、零点后松手：不买、不多扣，提示特价结束和现在的价格', async () => {
    let night = 0;
    // 从 1 月 4 日找起：1.1～1.3 是圣诞活动期，进家会先出节日提示纸条
    for (let d = 4; d < 800 && !night; d++) {
      const t = new Date(2026, 0, d, 23, 59, 59).getTime();
      if (nightSale(t).includes('spring_windchime')) night = t;
    }
    const { d, home, state, clock } = await launch(8, night);
    openShop(d, home);
    d.tapLabel('樱春');
    d.frame();
    const label = d.labels.find((l) => l.text === '买下 · 280')!;
    expect(label).toBeTruthy();
    d.touch('start', label.x, label.y);
    clock.now += 2000; // 过了零点
    // 零点一过「夜间六折」那行换成平时的说明，列表不上下跳，手指还按在同一个按钮上
    const after = d.frame();
    expect(after).toContain('每晚 22:00～24:00 随机几件打六折');
    expect(d.labels.find((l) => l.text === '买下 · 460')?.y).toBe(label.y);
    d.touch('end', label.x, label.y);

    const seen: string[] = [];
    for (let t = 0; t < 600; t += 100) seen.push(...d.frame(100));
    expect(state.coins).toBe(1000);
    expect(state.home.furnitureOwned).not.toContain('spring_windchime');
    expect(seen.join('')).toContain('夜间特价刚刚结束，现在是 460 金币，再点一次就按这个价格买');
    // 再点一次按 460 买下
    d.tapLabel('买下 · 460');
    expect(state.coins).toBe(540);
  });

  it('二审：23:59:59.990 那一帧画的是「买下 · 280」，00:00:00.006 按下松手（中间没刷新）：不扣 460，提示后再点才按 460 买', async () => {
    let night = 0;
    for (let day = 4; day < 800 && !night; day++) {
      const t = new Date(2026, 0, day, 23, 59, 59, 990).getTime();
      if (nightSale(t).includes('spring_windchime')) night = t;
    }
    const { d, home, state, clock } = await launch(8, night, (s) => (s.coins = 2000));
    openShop(d, home);
    d.tapLabel('樱春');
    d.frame();
    const label = d.labels.find((l) => l.text === '买下 · 280')!;
    expect(label).toBeTruthy();
    clock.now += 16; // 00:00:00.006，还没画下一帧
    d.touch('start', label.x, label.y);
    d.touch('end', label.x, label.y);
    expect(state.coins).toBe(2000);
    expect(state.home.furnitureOwned).not.toContain('spring_windchime');
    const seen: string[] = [];
    for (let t = 0; t < 600; t += 100) seen.push(...d.frame(100));
    expect(seen.join('')).toContain('夜间特价刚刚结束，现在是 460 金币');
    d.tapLabel('买下 · 460');
    expect(state.coins).toBe(1540);
  });

  it('三审：夜里进阳台，夜景和兜底的日景都加载失败一次；之后从微信后台回到前台就重试，夜景画出来（不用先去工作台）', async () => {
    const day = new Date(T0);
    // 23:00 是夜景（22 点起）
    const night = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 0).getTime();
    const { d, home, app } = await launch(8, night);
    const original = d.display.loadImage;
    const fails = new Set(['themes/images/bg_home_balcony_night.jpg', 'themes/images/bg_home_balcony.jpg']);
    d.display.loadImage = async (path: string) => {
      if (fails.delete(path)) throw Error('decode');
      return original(path);
    };
    d.tapLabel('阳台');
    for (let i = 0; i < 4; i++) { d.frame(100); await flush(); }
    expect(home.room).toBe('balcony');
    expect(fails.size).toBe(0);
    const stuck = d.frame(100);
    expect(stuck).toContain('房间布置中…');
    // 停在阳台，切到后台再回来
    d.setVisible(false);
    d.setVisible(true);
    for (let i = 0; i < 4; i++) { d.frame(100); await flush(); }
    const back = d.frame(100);
    expect(back).not.toContain('房间布置中…');
    expect(d.drawnImages()).toContain('themes/images/bg_home_balcony_night.jpg');
    expect(app.images.packageStatus('themes')).toBe('ready');
  });

  it('6 级打开「暖冬」：开始下载主题家具，下载完画出图片；没开放的也写着价格', async () => {
    const day = new Date(T0);
    const { app, d, home } = await launch(6, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 15, 0).getTime());
    expect(app.images.packageStatus('themes')).toBe('waiting');
    openShop(d, home);
    d.tapLabel('暖冬');
    d.frame();
    await flush();
    await app.images.loadSubpackages(d.display);
    const labels = d.frame();
    expect(app.images.packageStatus('themes')).toBe('ready');
    expect(d.drawnImages()).toContain('themes/images/furn_winter_kotatsu.png');
    expect(labels).not.toContain('加载中');
    expect(labels).toContain('8 级开放 · 780');
    expect(labels).toContain('8 级开放 · 620');
    d.tapLabel('墙地');
    expect(d.frame()).toContain('8 级开放 · 800');
  });

  it('7 级下载了 themes 分包，但不解码阳台日景大图（进阳台才加载）', async () => {
    const day = new Date(T0);
    const { app } = await launch(7, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 15, 0).getTime());
    expect(app.images.packageStatus('themes')).toBe('ready');
    expect(app.images.get('furn_winter_kotatsu')).toBeDefined();
    expect(app.images.get('bg_home_balcony')).toBeUndefined();
  });

  it('卧室默认摆的云朵抱枕不被房间切换栏挡住（抱枕图里画出东西的下沿约在 77%）', async () => {
    const day = new Date(T0);
    const { d, home } = await launch(8, new Date(day.getFullYear(), day.getMonth(), day.getDate(), 15, 0).getTime());
    d.tapLabel('卧室');
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    const L = home.layout();
    const p = defaultPlacement('spring_cloud_pillow');
    const w = L.frame.w * FURNITURE_SPOTS.spring_cloud_pillow.w;
    const bottom = L.frame.y + L.frame.h * p.bottom;
    const visibleBottom = bottom - w * (1 - 0.77);
    const left = L.frame.x + L.frame.w * p.x - w / 2;
    const overlapsX = left < L.tabs.x + L.tabs.w && left + w > L.tabs.x;
    expect(overlapsX && visibleBottom > L.tabs.y).toBe(false);
  });

  it('奖金弹窗的「还差多少」按 offer 里的价格（今晚特价）算，和是否给奖金的判断一致', () => {
    const state = freshState();
    const copy = adCopy(state, {
      offer: { slot: 'wage', orderId: 'o1', amount: 20, wishlistShortAfter: 0, furniture: 'spring_windchime', price: 280 },
      start: 0, playing: false, hungry: false, customer: '阿健', coinsAfterWage: 260,
    });
    expect(copy.body).toBe('看完就够买下樱花风铃了');
    expect(copy.progress).toBe('樱花风铃：260 → 280 / 280 金币');
  });
});

describe('设置页高度扫描：推荐给朋友、隐私说明（PR #52 复审）', () => {
  it('320 宽、高 360～900 每隔 20：推荐给朋友的按钮不盖说明、都在屏幕里；隐私说明每行都在面板里', async () => {
    for (let h = 360; h <= 900; h += 20) {
      const state = freshState();
      state.home.lastVisitAt = T0;
      const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
      const d = fakeDisplay(320, h);
      const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, {
        minSplashMs: 0, share: new MockShare(), audio: new MockAudio(),
      });
      app.go('home');
      d.frame();
      d.frame(1600);
      d.tapLabel('⚙');
      d.frame();
      type S = { layout(): { box: Rect; back: Rect }; friendsLayout(L: unknown): { recommend: Rect }; wheel(dy: number): void };
      type Rect = { x: number; y: number; w: number; h: number };
      const settings = (app as unknown as { scenes: { home: { settings: S } } }).scenes.home.settings;
      d.tapLabel('推荐给朋友');
      d.frame();
      const L = settings.layout();
      const F = settings.friendsLayout(L);
      const buttons = [F.recommend];
      const firstTop = Math.min(...buttons.map((r) => r.y));
      // 面板里的说明文字（底下家里的字不算）
      const prose = d.labels.filter((l) => l.y > L.box.y + 50 && l.y < L.box.y + L.box.h && l.text.length >= 4
        && l.text !== '推荐给好友'
        && '喜欢小橘的话，可以把养猫日记本推荐给好友。'.includes(l.text));
      for (const l of prose) expect(l.y + 8, `${h}：${l.text}`).toBeLessThanOrEqual(firstTop);
      for (const r of buttons) expect(r.y + r.h, `${h}`).toBeLessThanOrEqual(L.box.y + L.box.h);
      // 矮屏上一级列表要往下拖才看得到「隐私说明」：直接切到那一页
      (settings as unknown as { page: string }).page = 'privacy';
      d.frame();
      const P = settings.layout();
      const bodyNow = () => d.labels.filter((l) => l.y > P.box.y + 50 && l.text.length > 1 && PRIVACY_LINES.join('').includes(l.text));
      // 画出来的每行都在面板里；460 起不用拖就完整（包括 PR #52 复审发现的 320 × 500）
      const first = bodyNow();
      if (h >= 460) {
        for (const l of first) expect(l.y + 7, `${h}：${l.text}`).toBeLessThan(P.box.y + P.box.h);
        expect(first.map((l) => l.text).join('')).toBe(PRIVACY_LINES.join(''));
      }
      // 更矮的放不下：一点点往下滚（露出一半的行被正文区裁掉），完整露在正文区里的行拼起来是完整的隐私说明（PR #59 复审：327 × 327 读得完）
      const full = (l: { y: number }) => l.y - 7 >= P.box.y + 50 && l.y + 7 <= P.box.y + P.box.h - 12;
      const seen: string[] = first.filter(full).map((l) => l.text);
      for (let i = 0; i < 40; i++) {
        settings.wheel(30);
        d.frame();
        for (const l of bodyNow()) if (full(l) && !seen.includes(l.text)) seen.push(l.text);
      }
      expect(seen.join(''), `${h}`).toBe(PRIVACY_LINES.join(''));
    }
  });
});

describe('设置 › 隐私说明在矮屏上读得完（PR #59 复审）', () => {
  it.each([[327, 327], [320, 320]])('%i × %i：从家里的 ⚙ 进设置、翻到「隐私说明」点进去，按住正文往上拖到底，最后一句完整露在面板里、屏幕里', async (w, h) => {
    const state = freshState();
    state.home.lastVisitAt = T0;
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(w, h);
    (d.display as { safeArea: { top: number; bottom: number } }).safeArea = { top: 20, bottom: 0 };
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio() });
    app.go('home');
    d.frame();
    d.tapLabel('⚙');
    // 一级列表矮屏上要往下翻才看得到「隐私说明」：翻一点点就点一下，直到进了二级页
    for (let i = 0; i < 30 && !d.frame().includes('‹ 返回'); i++) {
      d.wheel(20);
      if (d.frame().includes('隐私说明')) d.tapLabel('隐私说明');
    }
    expect(d.frame()).toContain('‹ 返回');
    type S = { layout(): { box: { x: number; y: number; w: number; h: number } } };
    const settings = (app as unknown as { scenes: { home: { settings: S } } }).scenes.home.settings;
    const box = settings.layout().box;
    const last = PRIVACY_LINES[PRIVACY_LINES.length - 1]!;
    const x = box.x + box.w / 2;
    d.touch('start', x, box.y + box.h - 20);
    d.touch('move', x, box.y + box.h - 60);
    d.touch('move', x, box.y - 600);
    d.touch('end', x, box.y - 600);
    d.frame();
    const lines = d.labels.filter((l) => l.text.length > 1 && last.includes(l.text));
    expect(lines.map((l) => l.text).join('')).toBe(last);
    for (const l of lines) {
      expect(l.y + 7).toBeLessThanOrEqual(box.y + box.h - 12 + 0.01);
      expect(l.y + 7).toBeLessThanOrEqual(h);
    }
    // 拖动松手不会关掉设置，也不会返回一级
    expect(d.frame()).toContain('‹ 返回');
  });
});

describe('花草园艺链：工作台第 4 个生成器（PR C1）', () => {
  type Rect = { x: number; y: number; w: number; h: number };
  type WS = { layout(): { gens: Partial<Record<string, Rect>>; diary: Rect; home: Rect } };
  async function launch(level: number, size: [number, number] = [W, H], edit: (s: ReturnType<typeof freshState>) => void = () => {}) {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[level - 1]!);
    state.home.lastVisitAt = T0;
    edit(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(...size);
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), share: new MockShare() });
    await app.images.loadSubpackages(d.display);
    app.go('workshop');
    d.frame();
    const ws = (app as unknown as { scenes: { workshop: WS } }).scenes.workshop;
    return { app, d, state, ws };
  }
  const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('7 级只有玩具盒、食材篮、工具箱三个；8 级多出小花盆架，排在最后', async () => {
    const low = await launch(7);
    expect(Object.keys(low.ws.layout().gens)).toEqual(['cloth', 'food', 'wood']);
    expect(low.d.drawnImages()).not.toContain('themes/images/gen_garden.png');
    const { ws, d } = await launch(8);
    const gens = ws.layout().gens;
    expect(Object.keys(gens)).toEqual(['cloth', 'food', 'wood', 'garden']);
    expect(gens.garden!.x).toBeGreaterThan(gens.wood!.x);
    expect(d.drawnImages()).toContain('themes/images/gen_garden.png');
  });

  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [768, 1024]] as const) {
    it(`${w} × ${h}：四个生成器点击区至少 44、互不重叠，不压日记和回家按钮，都在屏幕里`, async () => {
      const { ws } = await launch(8, [w, h]);
      const L = ws.layout();
      const gens = Object.values(L.gens) as Rect[];
      expect(gens).toHaveLength(4);
      for (const [i, g] of gens.entries()) {
        expect(g.w).toBeGreaterThanOrEqual(44);
        expect(g.h).toBeGreaterThanOrEqual(44);
        expect(g.x).toBeGreaterThanOrEqual(0);
        expect(g.x + g.w).toBeLessThanOrEqual(w);
        expect(overlap(g, L.diary)).toBe(false);
        expect(overlap(g, L.home)).toBe(false);
        for (const other of gens.slice(i + 1)) expect(overlap(g, other)).toBe(false);
      }
    });
  }

  it('点小花盆架取出花草种子，扣 1 点体力', async () => {
    const { ws, d, state } = await launch(8, [W, H], (s) => s.board.cells.fill(null));
    const before = state.energy.current;
    const g = ws.layout().gens.garden!;
    d.tap(g.x + g.w / 2, g.y + g.h / 2);
    expect(state.board.cells.filter((c) => c === 'garden_1')).toHaveLength(1);
    expect(state.energy.current).toBe(before - 1);
  });

  it('家里用薄荷小盆栽逗小橘：「闻到猫薄荷，小橘晕乎乎地打了个滚」', async () => {
    const { app, d, state } = await launch(8, [W, H], (s) => {
      s.home.toys = [{ item: 'garden_3', usesLeft: 3 }];
      s.home.food = [];
      s.cats.xiaoju.satiety = 90;
      s.cats.xiaoju.updatedAt = T0;
      s.home.outingsDay = dayKeyOf(T0);
      s.home.outingsToday = balance().outing.maxPerDay;
    });
    app.go('home');
    for (let t = 0; t < 2000; t += 100) d.frame(100);
    const slot = traySlotAt(trayInner(homeDock(d.display, false).tray), 0, 0);
    d.tap(slot.x + slot.w / 2, slot.y + slot.h / 2);
    const seen: string[] = [];
    for (let t = 0; t < 3000; t += 100) seen.push(...d.frame(100));
    expect(state.cats.xiaoju.playCount).toBe(1);
    expect(seen.join('')).toContain('闻到猫薄荷，小橘晕乎乎地打了个滚');
  });

  it('PR #54 审查：320 × 568 窄屏，点在每个生成器左右边缘内 1 像素，取出的就是这个生成器的材料（不会被邻居扩大的点击区抢走）', async () => {
    const { ws, d, state } = await launch(8, [320, 568], (s) => s.board.cells.fill(null));
    const L = ws.layout();
    const order = ['cloth', 'food', 'wood', 'garden'] as const;
    let energy = state.energy.current;
    for (const chain of order) {
      const g = L.gens[chain]!;
      for (const x of [g.x + 1, g.x + g.w - 1]) {
        const before = state.board.cells.filter((c) => c === `${chain}_1`).length;
        d.tap(x, g.y + g.h / 2);
        d.frame(400);
        expect(state.board.cells.filter((c) => c === `${chain}_1`).length, `${chain} @ x=${x}`).toBe(before + 1);
        expect(state.energy.current).toBe(--energy);
      }
    }
    // 按钮之间的缝隙：最多只归一个生成器，左右两边各取各的
    for (let i = 0; i + 1 < order.length; i++) {
      const a = L.gens[order[i]!]!;
      const b = L.gens[order[i + 1]!]!;
      expect(b.x - (a.x + a.w)).toBeGreaterThanOrEqual(0);
    }
  });

  it('PR #54 审查：themes 分包还没到时，小花盆架的位置画「园艺」占位（点它取种子）；分包到了换成图片', async () => {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[7]!);
    state.home.lastVisitAt = T0;
    state.board.cells.fill(null);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(320, 568);
    d.holdSubpackages();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), share: new MockShare() });
    const loading = app.images.loadSubpackages(d.display);
    app.go('workshop');
    d.frame();
    const ws = (app as unknown as { scenes: { workshop: WS } }).scenes.workshop;
    const g = ws.layout().gens.garden!;
    d.frame();
    expect(d.drawnImages()).not.toContain('themes/images/gen_garden.png');
    const tag = d.labels.find((l) => l.text === '园艺');
    expect(tag, '生成器位置要有「园艺」字样').toBeDefined();
    expect(tag!.x).toBeGreaterThan(g.x);
    expect(tag!.x).toBeLessThan(g.x + g.w);
    d.tap(g.x + g.w / 2, g.y + g.h / 2);
    expect(state.board.cells).toContain('garden_1');
    // 棋盘上的种子也画成「种子」占位
    d.frame(400);
    expect(d.labels.map((l) => l.text)).toContain('种子');
    d.releaseSubpackages();
    await loading;
    for (let t = 0; t < 1000; t += 100) d.frame(100);
    expect(d.drawnImages()).toContain('themes/images/gen_garden.png');
    expect(d.frame()).not.toContain('园艺');
  });

  it('PR #54 审查：园艺图片没到时，门口篮子的候选格、订单材料格都写着物品短名（盆栽、花束、香包），分得清', async () => {
    const state = freshState();
    addXp(state.cats.xiaoju, balance().cat.levelXp[7]!);
    state.home.lastVisitAt = T0;
    state.home.food = [];
    state.home.toys = [{ item: 'garden_3', usesLeft: 3 }, { item: 'garden_5', usesLeft: 3 }];
    state.orders.active = [{ id: 'o1', customer: 'ajian', items: ['garden_4', 'garden_5'], wage: 40 }];
    state.orders.nextId = 2;
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(W, H);
    d.holdSubpackages();
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), share: new MockShare() });
    void app.images.loadSubpackages(d.display);
    app.go('workshop');
    const ws = d.frame();
    expect(ws).toContain('香包');
    expect(ws).toContain('花束');
    app.go('home');
    for (let t = 0; t < 1000; t += 100) d.frame(100);
    d.tapLabel('门口');
    d.frame();
    const home = (app as unknown as { scenes: { home: { layout(): { basket: { image: Rect; tag: Rect } | null } } } }).scenes.home;
    const basket = home.layout().basket!;
    d.tap(basket.image.x + basket.image.w / 2, basket.image.y + basket.image.h / 2);
    const sheet = d.frame();
    expect(sheet).toContain('门口小篮子');
    expect(sheet).toContain('盆栽');
    expect(sheet).toContain('花束');
  });

  it('用逗猫语：不是园艺物品没有专属那句', () => {
    expect(gardenPlayLine('garden_4', '雪球')).toBe('雪球凑过去闻了闻干花香包，打了个小喷嚏');
    expect(gardenPlayLine('garden_5', '小橘')).toBe('小橘从花束里叼出一片薄荷叶，得意地看着你');
    expect(gardenPlayLine('cloth_3', '小橘')).toBeNull();
  });
});

describe('街坊小故事与周末邻里小委托（PR C2）', () => {
  type Rect = { x: number; y: number; w: number; h: number };
  type WS = {
    layout(): { weekend: Rect | null; panel: Rect; hud: { energy: Rect; coins: Rect }; grid: Rect & { cell: number; cols: number } };
    story: { last: { box: Rect; close: Rect; prev: Rect | null; next: Rect | null } | null } | null;
    sheet: unknown;
  };
  const DAY = 86_400_000;
  /** T0 是 2026-11-16 周一中午 */
  const SAT = T0 + 5 * DAY;
  const c = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

  async function launch(opts: { level?: number; at?: number; size?: [number, number]; ads?: MockAdPlayer; edit?: (s: ReturnType<typeof freshState>) => void } = {}) {
    const clock = { now: opts.at ?? T0 };
    const state = freshState(clock.now);
    addXp(state.cats.xiaoju, balance().cat.levelXp[(opts.level ?? 5) - 1]!);
    state.home.lastVisitAt = clock.now;
    state.orders.active = [
      { id: 'o1', customer: 'ajian', items: ['cloth_3'], wage: 30 },
      { id: 'o2', customer: 'grandma', items: ['cloth_4'], wage: 20 },
      { id: 'o3', customer: 'petshop', items: ['food_3'], wage: 10 },
    ];
    state.orders.nextId = 4;
    state.orders.completedTotal = 5;
    state.board.cells.fill(null);
    opts.edit?.(state);
    const cfg = { ...DEFAULT_AD_CONFIG, adEnabled: true };
    const game = new Game(state, { now: () => clock.now, rng: seededRng(1), adConfig: () => cfg });
    // 和 main.ts 一样启动时先跑一次（补订单、周末委托）
    game.start();
    const d = fakeDisplay(...(opts.size ?? [W, H]));
    const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, {
      minSplashMs: 0, audio: new MockAudio(), ads: opts.ads ?? new MockAdPlayer(), analytics: new MemoryAnalytics(),
    });
    await app.images.loadSubpackages(d.display);
    app.go('workshop');
    d.frame();
    const ws = (app as unknown as { scenes: { workshop: WS } }).scenes.workshop;
    return { app, d, state, ws, clock };
  }
  const frames = (d: ReturnType<typeof fakeDisplay>, ms: number) => {
    const seen: string[] = [];
    for (let t = 0; t < ms; t += 100) seen.push(...d.frame(100));
    return seen;
  };

  it('交满第 10 单：弹出「新的街坊小故事」卡，写着阿健的第一段；订单奖金等按了「收下」才弹', async () => {
    const { d, state, ws } = await launch({ edit: (s) => { s.orders.customerProgress.ajian = 9; s.board.cells[0] = 'cloth_3'; } });
    const panel = ws.layout().panel;
    d.tap(panel.x + 60, panel.y + panel.h / 2);
    expect(state.orders.customerProgress.ajian).toBe(10);
    const shown = frames(d, 1500).join('|');
    expect(shown).toContain('新的街坊小故事');
    expect(shown).toContain('阿健 · 交满 10 单');
    expect(shown).toContain('收下');
    expect(shown).toContain('监工');
    // 订单奖金被压后，等小故事关掉
    expect(shown).not.toContain('收工回家');
    d.tapLabel('收下');
    expect(ws.story).toBeNull();
    expect(frames(d, 1000).join('|')).toContain('收工回家');
  });

  it('交满第 35 单：卡上写老朋友心意红包 +150，金币已经到账；第 20 单的家具写在卡上，不再另外提示', async () => {
    const a = await launch({ edit: (s) => { s.orders.customerProgress.ajian = 34; s.board.cells[0] = 'cloth_3'; s.coins = 0; } });
    a.d.tap(a.ws.layout().panel.x + 60, a.ws.layout().panel.y + 30);
    expect(a.state.coins).toBe(30 + 150);
    expect(frames(a.d, 500).join('|')).toContain('老朋友心意红包 +150 金币，已经到账');

    const b = await launch({ edit: (s) => { s.orders.customerProgress.ajian = 19; s.board.cells[0] = 'cloth_3'; } });
    b.d.tap(b.ws.layout().panel.x + 60, b.ws.layout().panel.y + 30);
    const seen = frames(b.d, 3000);
    expect(seen).toContain('送你「阿健的手工猫屋」，已经放进家里');
    expect(seen.join('|')).not.toContain('阿健送了你');
    expect(b.state.home.furnitureOwned).toContain('gift_ajian');
  });

  it('订单详情里「街坊小故事」：写着解锁了几段、还差几单；点开左右翻，没解锁的写交满几单解锁', async () => {
    const { d, ws } = await launch({ edit: (s) => (s.orders.customerProgress.grandma = 23) });
    const card = ws.layout().panel;
    // 第二张是奶奶的单（没凑齐，点开详情）
    const w = (card.w - 16) / 3;
    d.tap(card.x + w + 8 + 60, card.y + 30);
    const sheet = d.frame();
    expect(sheet).toContain('街坊小故事 2/4 · 再交 12 单 ›');
    d.tapLabel('街坊小故事 2/4 · 再交 12 单 ›');
    let shown = d.frame().join('|');
    expect(shown).toContain('便利店奶奶的小故事');
    expect(shown).toContain('第 2 段 / 共 4 段');
    expect(shown).toContain('竹坐垫');
    const L = ws.story!.last!;
    d.tap(c(L.next!).x, c(L.next!).y);
    shown = d.frame().join('|');
    expect(shown).toContain('第 3 段 / 共 4 段');
    expect(shown).toContain('还没解锁');
    expect(shown).toContain('交满 35 单解锁（还差 12 单）');
    expect(shown).not.toContain('招财猫');
    d.tap(c(L.prev!).x, c(L.prev!).y);
    d.tap(c(L.prev!).x, c(L.prev!).y);
    expect(d.frame().join('|')).toContain('小橘前两天来讨鱼干');
    // 关上后回到订单详情
    d.tapLabel('关上');
    expect(ws.story).toBeNull();
    expect(d.frame()).toContain('街坊小故事 2/4 · 再交 12 单 ›');
  });

  for (const [w, h] of [[320, 480], [320, 568], [375, 667]] as const) {
    it(`${w} × ${h}：小故事卡和按钮都在屏幕里，正文每行都在卡片内`, async () => {
      const { d, ws } = await launch({ size: [w, h], edit: (s) => { s.orders.customerProgress.grandma = 49; s.board.cells[0] = 'cloth_4'; } });
      const panel = ws.layout().panel;
      const cw = (panel.w - 16) / 3;
      d.tap(panel.x + cw + 8 + 60, panel.y + 30);
      d.frame(400);
      const L = ws.story!.last!;
      expect(L.box.y).toBeGreaterThanOrEqual(0);
      expect(L.box.y + L.box.h).toBeLessThanOrEqual(h);
      expect(L.close.y + L.close.h).toBeLessThanOrEqual(L.box.y + L.box.h);
      // 正文和附注是按宽度换行的那几行（左对齐在卡片左边 24 处）：每行都不出卡片右边
      const wrapped = d.labels.filter((l) => l.x === L.box.x + 24);
      expect(wrapped.length).toBeGreaterThanOrEqual(3);
      for (const l of wrapped) {
        expect(l.y).toBeGreaterThan(L.box.y);
        expect(l.y).toBeLessThan(L.close.y);
        expect(l.x + l.text.length * 14, l.text).toBeLessThanOrEqual(L.box.x + L.box.w - 20);
      }
      expect(d.frame().join('')).toContain('真好呀');
    });
  }

  it('周六 7 级：订单栏上方出「周末邻里小委托」横条；工作日、6 级没有', async () => {
    const weekday = await launch({ level: 7, at: T0 + 4 * DAY });
    expect(weekday.ws.layout().weekend).toBeNull();
    expect(weekday.d.frame()).not.toContain('周末邻里小委托');
    const low = await launch({ level: 6, at: SAT });
    expect(low.ws.layout().weekend).toBeNull();
    const { d, ws, state } = await launch({ level: 7, at: SAT });
    expect(state.orders.weekendOrder).not.toBeNull();
    expect(ws.layout().weekend).not.toBeNull();
    expect(d.frame()).toContain('周末邻里小委托');
  });

  for (const [w, h] of [[320, 480], [320, 568], [375, 667], [390, 844], [768, 1024]] as const) {
    it(`${w} × ${h}：周末横条在状态栏下面、订单栏上面，不重叠、不出屏`, async () => {
      const { ws } = await launch({ level: 7, at: SAT, size: [w, h] });
      const L = ws.layout();
      const s = L.weekend!;
      expect(s.y).toBeGreaterThanOrEqual(L.hud.energy.y + L.hud.energy.h + 4);
      expect(s.y + s.h).toBeLessThanOrEqual(L.panel.y - 4);
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x + s.w).toBeLessThanOrEqual(w);
      expect(L.panel.y + L.panel.h).toBeLessThanOrEqual(L.grid.y);
    });
  }

  it('没凑齐点横条打开详情：写周末限定、×1.6、不扣东西，没有「换一张」；凑齐了点「交货」，工资到账、不弹订单奖金', async () => {
    const { d, ws, state } = await launch({ level: 7, at: SAT });
    const w = state.orders.weekendOrder!;
    d.tap(c(ws.layout().weekend!).x, c(ws.layout().weekend!).y);
    // 说明会换行：拼起来再找
    const sheet = d.frame().join('');
    expect(sheet).toContain('周末限定');
    expect(sheet).toContain('工资 ×1.6');
    expect(sheet).toContain('不扣任何东西');
    expect(sheet).not.toContain('换一张');
    expect(sheet).toContain(`工资 ${w.wage}`);
    w.items.forEach((it, i) => (state.board.cells[i] = it));
    d.frame();
    const coins = state.coins;
    d.tapLabel('交货');
    expect(state.coins - coins).toBe(w.wage);
    expect(state.orders.weekendOrder).toBeNull();
    const after = frames(d, 2000).join('|');
    expect(after).not.toContain('收工回家');
    expect(after).not.toContain('周末邻里小委托');
    expect(ws.layout().weekend).toBeNull();
  });

  it('PR #55 审查：上周的详情还开着，跨周回到前台、画面没刷新就点「交货」：不替新一周的委托扣材料，详情收起', async () => {
    const { d, ws, state, app, clock } = await launch({ level: 7, at: SAT });
    const old = state.orders.weekendOrder!;
    d.tap(c(ws.layout().weekend!).x, c(ws.layout().weekend!).y);
    expect(d.frame().join('')).toContain('东西还没齐');
    // 下周六回到前台：委托换成新的一单，棋盘上正好有新一单要的东西
    clock.now = SAT + 7 * DAY;
    (app as unknown as { game: Game }).game.start();
    const fresh = state.orders.weekendOrder!;
    expect(fresh.id).not.toBe(old.id);
    fresh.items.forEach((it, i) => (state.board.cells[i] = it));
    const board = [...state.board.cells];
    const coins = state.coins;
    d.tapLabel('东西还没齐');
    expect(state.board.cells).toEqual(board);
    expect(state.coins).toBe(coins);
    expect(state.orders.weekendDoneWeek).toBeNull();
    expect(ws.sheet).toBeNull();
  });

  it('PR #55 审查：横条也一样，跨周后没重画就点：这一下不算，重画后再点才交新的一单', async () => {
    const { d, ws, state, app, clock } = await launch({ level: 7, at: SAT });
    d.frame();
    clock.now = SAT + 7 * DAY;
    (app as unknown as { game: Game }).game.start();
    const fresh = state.orders.weekendOrder!;
    fresh.items.forEach((it, i) => (state.board.cells[i] = it));
    const coins = state.coins;
    const strip = c(ws.layout().weekend!);
    d.tap(strip.x + 40, strip.y);
    expect(state.coins).toBe(coins);
    expect(state.orders.weekendOrder).toEqual(fresh);
    d.frame();
    d.tap(strip.x + 40, strip.y);
    expect(state.coins - coins).toBe(fresh.wage);
  });

  it('PR #55 审查：前一单的订单奖金已经在排队，紧接着交满第 10 单：故事卡开着时奖金不弹，按「收下」后才弹', async () => {
    const { d, state, ws } = await launch({
      edit: (s) => {
        s.orders.customerProgress.grandma = 9;
        s.board.cells[0] = 'cloth_3';
        s.board.cells[1] = 'cloth_4';
      },
    });
    const panel = ws.layout().panel;
    const cw = (panel.w - 16) / 3;
    // 先交阿健（工资 30，排队等金币飞完弹奖金），100 毫秒后交奶奶的第 10 单
    d.tap(panel.x + 50, panel.y + 30);
    d.frame(100);
    d.tap(panel.x + cw + 8 + 50, panel.y + 30);
    expect(state.orders.customerProgress.grandma).toBe(10);
    const shown = frames(d, 2000).join('|');
    expect(shown).toContain('新的街坊小故事');
    expect(shown).not.toContain('收工回家');
    d.tapLabel('收下');
    expect(frames(d, 500).join('|')).toContain('收工回家');
  });

  it('PR #55 审查：奖金在排队时打开旧故事回看：翻看期间不弹，关上后再弹', async () => {
    const { d, ws } = await launch({ edit: (s) => { s.orders.customerProgress.grandma = 12; s.board.cells[0] = 'cloth_3'; } });
    const panel = ws.layout().panel;
    const cw = (panel.w - 16) / 3;
    d.tap(panel.x + 50, panel.y + 30);
    d.frame(100);
    d.tap(panel.x + cw + 8 + 50, panel.y + 30);
    d.frame();
    d.tapLabel('街坊小故事 1/4 · 再交 8 单 ›');
    const reading = frames(d, 2000).join('|');
    expect(reading).toContain('便利店奶奶的小故事');
    expect(reading).not.toContain('收工回家');
    d.tapLabel('关上');
    // PR #55 复审：回到订单详情（详情也是弹窗），详情开着时奖金也不盖上来；关掉详情后才弹
    const back = frames(d, 2000).join('|');
    expect(back).toContain('街坊小故事 1/4 · 再交 8 单 ›');
    expect(back).not.toContain('收工回家');
    d.tap(2, 2);
    expect(frames(d, 500).join('|')).toContain('收工回家');
  });

  it('PR #55 复审：周五离开、周六回来，横条还没画出来就按下、画出来后再松手：这一下不算，不扣材料、不发工资、不用掉本周委托', async () => {
    const { d, ws, state, app, clock } = await launch({ level: 7, at: SAT - DAY });
    expect(state.orders.weekendOrder).toBeNull();
    expect(ws.layout().weekend).toBeNull();
    d.frame();
    // 周六回到前台：存档里出现周末委托，棋盘上正好有它要的两件 4 级材料
    clock.now = SAT;
    (app as unknown as { game: Game }).game.start();
    const w = state.orders.weekendOrder!;
    expect(w).not.toBeNull();
    w.items.forEach((it, i) => (state.board.cells[i] = it));
    const board = [...state.board.cells];
    const coins = state.coins;
    // 画面上还是没有横条的排版：按在横条将要出现的位置（现在是空白）
    const p = c(ws.layout().weekend!);
    d.touch('start', p.x, p.y);
    d.frame();
    expect(d.frame().join('')).toContain('周末');
    d.touch('end', p.x, p.y);
    expect(state.board.cells).toEqual(board);
    expect(state.coins).toBe(coins);
    expect(state.orders.weekendOrder).toEqual(w);
    expect(state.orders.weekendDoneWeek).toBeNull();
    expect(ws.sheet).toBeNull();
    // 横条画出来之后再点：正常交货
    d.tap(p.x, p.y);
    expect(state.coins - coins).toBe(w.wage);
    expect(state.orders.weekendDoneWeek).toBe(20261116);
  });

  /** 委托收起后工作台照常能用：点生成器出料、拖两件同级合成、点回家能走 */
  const workshopWorks = (d: ReturnType<typeof fakeDisplay>, ws: WS, state: ReturnType<typeof freshState>, app: { current: string }) => {
    const L = ws.layout() as ReturnType<WS['layout']> & { gens: Record<string, Rect>; home: Rect };
    const before = state.board.cells.filter(Boolean).length;
    const g = c(L.gens.cloth!);
    d.tap(g.x, g.y);
    d.frame();
    expect(state.board.cells.filter(Boolean).length).toBe(before + 1);
    // 摆两件同级布料，拖一件到另一件上合成
    state.board.cells.fill(null);
    state.board.cells[0] = 'cloth_1';
    state.board.cells[1] = 'cloth_1';
    d.frame();
    const cell = (i: number) => ({ x: L.grid.x + (i % L.grid.cols + 0.5) * L.grid.cell, y: L.grid.y + (Math.floor(i / L.grid.cols) + 0.5) * L.grid.cell });
    d.touch('start', cell(0).x, cell(0).y);
    d.touch('move', cell(0).x + 20, cell(0).y);
    d.touch('move', cell(1).x, cell(1).y);
    d.touch('end', cell(1).x, cell(1).y);
    d.frame();
    expect(state.board.cells.filter(Boolean)).toEqual(['cloth_2']);
    d.tap(c(L.home).x, c(L.home).y);
    expect(app.current).toBe('home');
  };

  it('PR #55 复审 P1：凑齐了点横条交完周末委托，横条收起后工作台照常能点能拖', async () => {
    const { d, ws, state, app } = await launch({ level: 7, at: SAT });
    state.orders.weekendOrder!.items.forEach((it, i) => (state.board.cells[i] = it));
    d.frame();
    d.tap(c(ws.layout().weekend!).x, c(ws.layout().weekend!).y);
    expect(state.orders.weekendOrder).toBeNull();
    frames(d, 1500);
    workshopWorks(d, ws, state, app as unknown as { current: string });
  });

  it('PR #55 复审 P1：周日离开、周一回来委托自然收起，工作台照常能点能拖', async () => {
    const { d, ws, state, app, clock } = await launch({ level: 7, at: SAT + DAY });
    expect(state.orders.weekendOrder).not.toBeNull();
    d.frame();
    clock.now = SAT + 2 * DAY;
    (app as unknown as { game: Game }).game.start();
    expect(state.orders.weekendOrder).toBeNull();
    d.frame();
    workshopWorks(d, ws, state, app as unknown as { current: string });
  });

  it('PR #55 复审：320 × 360 周末委托详情里规则那句完整显示（行数不够时先省掉顾客的话）', async () => {
    const { d, ws } = await launch({ level: 7, at: SAT, size: [320, 360] });
    d.tap(c(ws.layout().weekend!).x + 40, c(ws.layout().weekend!).y);
    const sheet = d.frame().join('');
    expect(sheet).toContain('周末限定，工资 ×1.6；没做完周一自然收起，不扣任何东西');
  });

  it('PR #55 审查：订单凑齐了长按卡片（按住 0.45 秒以上再松手）打开详情、能翻街坊小故事，不直接交货；点一下照旧直接交', async () => {
    const { d, ws, state } = await launch({ edit: (s) => { s.orders.customerProgress.ajian = 12; s.board.cells[0] = 'cloth_3'; } });
    const panel = ws.layout().panel;
    const p = { x: panel.x + 20, y: panel.y + panel.h / 2 };
    d.touch('start', p.x, p.y);
    d.frame(300);
    d.frame(300);
    d.touch('end', p.x, p.y);
    expect(state.orders.customerProgress.ajian).toBe(12);
    expect(ws.sheet).not.toBeNull();
    expect(d.frame()).toContain('街坊小故事 1/4 · 再交 8 单 ›');
    d.tap(2, 2);
    d.frame();
    d.tap(p.x, p.y);
    expect(state.orders.customerProgress.ajian).toBe(13);
  });

  it('PR #55 审查：周末横条凑齐了长按也是打开详情', async () => {
    const { d, ws, state } = await launch({ level: 7, at: SAT });
    state.orders.weekendOrder!.items.forEach((it, i) => (state.board.cells[i] = it));
    d.frame();
    const p = c(ws.layout().weekend!);
    d.touch('start', p.x, p.y);
    d.frame(500);
    d.touch('end', p.x, p.y);
    expect(state.orders.weekendOrder).not.toBeNull();
    expect(d.frame().join('')).toContain('周末限定');
  });

  for (const [w, h] of [[320, 340], [320, 360], [667, 375], [320, 420], [320, 480], [414, 896]] as const) {
    it(`PR #55 审查：${w} × ${h}：周末委托和普通订单的详情，底部按钮整行都在屏幕里，物品行不压按钮`, async () => {
      const { d, ws, state } = await launch({ level: 7, at: SAT, size: [w, h], edit: (s) => (s.orders.active[1]!.items = ['cloth_4', 'wood_4']) });
      type SheetL = { box: Rect; deliver: Rect; reroll: Rect };
      const sheetLayout = () => (ws.sheet as unknown as { layout(): SheetL }).layout();
      expect(state.orders.weekendOrder!.items).toHaveLength(2);
      const open = [() => d.tap(c(ws.layout().weekend!).x + 40, c(ws.layout().weekend!).y),
        () => { const p = ws.layout().panel; d.tap(p.x + (p.w - 16) / 3 + 8 + 60, p.y + 30); }];
      for (const tap of open) {
        tap();
        d.frame();
        const L = sheetLayout();
        expect(L.deliver.y).toBeGreaterThanOrEqual(0);
        expect(L.deliver.y + L.deliver.h).toBeLessThanOrEqual(h);
        expect(L.box.y + L.box.h).toBeLessThanOrEqual(h);
        // 「东西还没齐」画在按钮里；物品行的「还没有」都在按钮上面
        const rows = d.labels.filter((l) => l.text === '还没有');
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) expect(r.y).toBeLessThan(L.deliver.y);
        d.tap(1, 1);
        d.frame();
        expect(ws.sheet).toBeNull();
      }
    });
  }

  it('老存档升级补发了红包：进游戏提示一次「街坊们补上了老朋友心意红包 +150 金币」，金币不再重复加，之后不再提示', async () => {
    const { d, state } = await launch({ edit: (s) => { s.orders.storyBackpay = 150; s.coins = 190; } });
    const seen = frames(d, 1500).join('|');
    expect(seen).toContain('街坊们补上了老朋友心意红包 +150 金币');
    expect(state.coins).toBe(190);
    expect(state.orders.storyBackpay).toBe(0);
    // 提示自己消失后不再出现
    frames(d, 20000);
    expect(frames(d, 3000).join('|')).not.toContain('补上了老朋友心意红包');
  });

  it('凑齐了直接点横条就交货（和普通订单一样）', async () => {
    const { d, ws, state } = await launch({ level: 7, at: SAT, edit: (s) => (s.orders.customerProgress.petshop = 0) });
    const w = state.orders.weekendOrder!;
    w.items.forEach((it, i) => (state.board.cells[i] = it));
    const coins = state.coins;
    d.frame();
    d.tap(c(ws.layout().weekend!).x, c(ws.layout().weekend!).y);
    expect(state.coins - coins).toBe(w.wage);
    expect(ws.sheet).toBeNull();
    expect(state.orders.weekendDoneWeek).toBe(20261116);
  });
});

describe('四季拾遗、相伴两个月与相伴月报（PR D）', () => {
  const saver = { saveFailed: false, save: () => true };
  const DAY = 86_400_000;
  /** 让 T0（2026-11-16）正好是相伴第 n 天 */
  const createdFor = (n: number) => new Date(2026, 10, 16 - (n - 1), 9, 0).getTime();

  async function launch(o: { days: number; seen?: string[]; size?: [number, number]; edit?: (s: ReturnType<typeof freshState>) => void }) {
    const state = freshState();
    state.createdAt = createdFor(o.days);
    state.home.lastVisitAt = T0;
    o.edit?.(state);
    const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
    const d = fakeDisplay(...(o.size ?? [W, H]));
    const share = new MockShare();
    const analytics = new MemoryAnalytics();
    const storage = new MemoryStorage();
    if (o.seen) storage.set(MILESTONES_SEEN_KEY, JSON.stringify(o.seen));
    const app = await startRender(game, d.display, saver, {
      minSplashMs: 0, share, analytics, audio: new MockAudio(), seenMilestones: storageSeen(storage),
    });
    return { app, d, share, analytics, storage, state };
  }

  it('第 60 天进家：不弹纪念卡，直接弹《小橘家月报》第 60 天特刊，「发给好友」「收好」；收好后不再弹', async () => {
    const { app, d, storage, state } = await launch({ days: 60, seen: ['day7', 'day30'], edit: (s) => (s.orders.completedTotal = 42) });
    app.go('home');
    d.frame();
    const shown = d.frame(400);
    expect(shown).toContain('《小橘家月报》');
    expect(shown.some((t) => t.startsWith('第 60 天特刊'))).toBe(true);
    expect(shown).toContain('42 笔');
    expect(shown).toContain('发给好友');
    expect(shown).toContain('收好');
    expect(shown).not.toContain('满月纪念');
    expect(shown).not.toContain('返回');
    expect(JSON.parse(storage.get(MILESTONES_SEEN_KEY)!)).toEqual(['day7', 'day30', 'day60']);
    d.tapLabel('收好');
    expect(d.frame(3000)).not.toContain('《小橘家月报》');
    expect(state.createdAt).toBe(createdFor(60));
  });

  it('满月卡下面「看看这个月 ›」：展开月报，「返回」回到满月卡；月报里「发给好友」发横版 500×400 图', async () => {
    const { app, d, share, analytics } = await launch({ days: 40 });
    app.go('home');
    d.frame();
    const card = d.frame(400);
    expect(card).toContain('满月纪念');
    expect(card).toContain('看看这个月 ›');
    d.tapLabel('看看这个月 ›');
    const report = d.frame();
    expect(report).toContain('《小橘家月报》');
    expect(report.some((t) => t.startsWith('第 30 天特刊'))).toBe(true);
    expect(report).toContain('返回');
    expect(report).not.toContain('看看这个月 ›');
    d.tapLabel('发给好友');
    expect(share.renderCalls).toBe(1);
    // 第 40 天回看满月特刊（数字是截至今天的累计）：标题写「回看」
    expect(share.shared[share.shared.length - 1]).toEqual({ title: '回看我和小橘的相伴满月特刊', imageUrl: 'mock://card/1' });
    expect(analytics.events.some((e) => e.event === 'share_report')).toBe(true);
    d.tapLabel('返回');
    const back = d.frame();
    expect(back).toContain('满月纪念');
    expect(back).not.toContain('《小橘家月报》');
    d.tapLabel('收好');
    expect(d.frame(3000)).not.toContain('满月纪念');
  });

  it('百日卡是「看看这一百天 ›」；雪球住进来后月报报头写两只猫；第一周卡没有月报', async () => {
    const { app, d } = await launch({ days: 100, seen: ['day7', 'day30', 'day60'], edit: (s) => (s.cats.xueqiu = { ...s.cats.xiaoju, id: 'xueqiu' }) });
    app.go('home');
    d.frame();
    // 雪球刚住进来的存档会先弹它的新照片：收进日记后才轮到百日卡
    let seen: string[] = [];
    for (let i = 0; i < 30 && !seen.includes('看看这一百天 ›'); i++) {
      seen = d.frame(400);
      if (seen.includes('收进日记')) d.tapLabel('收进日记');
    }
    expect(seen).toContain('看看这一百天 ›');
    d.tapLabel('看看这一百天 ›');
    const report = d.frame();
    expect(report).toContain('《小橘与雪球的小家月报》');
    expect(report.some((t) => t.startsWith('第 100 天特刊'))).toBe(true);

    const week = await launch({ days: 8 });
    week.app.go('home');
    week.d.frame();
    const card = week.d.frame(400);
    expect(card).toContain('相伴第一周');
    expect(card.join('')).not.toContain('看看这');
  });

  it('日记里的「60天」徽章点开就是月报', async () => {
    const { app, d } = await launch({ days: 75, seen: ['day7', 'day30', 'day60'] });
    app.go('diary');
    d.frame();
    d.tapLabel('60天');
    const shown = d.frame(400);
    expect(shown).toContain('《小橘家月报》');
    expect(shown.some((t) => t.startsWith('第 60 天特刊'))).toBe(true);
    expect(shown).toContain('收好');
  });

  for (const [w, h] of [[320, 480], [320, 568], [375, 667], [414, 896], [667, 375]] as const) {
    it(`${w} × ${h}：月报页和按钮都在屏幕里`, async () => {
      const { app, d } = await launch({ days: 60, seen: ['day7', 'day30'], size: [w, h] });
      app.go('home');
      d.frame();
      d.frame(400);
      const L = (await import('../src/render/overlays/milestone')).reportLayout(d.display, true);
      for (const r of [L.panel, L.keep, L.share!]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(w);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.h).toBeLessThanOrEqual(h);
      }
      // 按钮在小报下面，不压在小报上
      expect(L.keep.y).toBeGreaterThanOrEqual(L.art.y + L.art.h);
      expect(L.art.h / L.art.w).toBeCloseTo(4 / 3, 5);
    });
  }

  it('藏宝盒：常驻还是「X / 18」，下面「四季拾遗 n / 12」，没捡到的写哪个季节限定；点开写四季拾遗和月份', async () => {
    const { app, d } = await launch({
      days: 20, seen: ['day7'],
      edit: (s) => {
        addXp(s.cats.xiaoju, balance().cat.levelXp[5]!);
        s.home.treasures = { tr_ginkgo: { count: 2, firstAt: T0 - DAY }, tr_au_maple: { count: 1, firstAt: T0 - DAY } };
      },
    });
    app.go('diary');
    d.frame();
    d.tapLabel('藏宝盒');
    const box = d.frame();
    expect(box).toContain('小橘往家里叼回了 1 / 18 件宝贝');
    expect(box).toContain('银杏叶');
    // 一点点往下滚到底：小标题和四季拾遗四行都会出现
    const scrolled: string[] = [];
    for (let i = 0; i < 30; i++) {
      d.wheel(60);
      scrolled.push(...d.frame());
    }
    expect(scrolled).toContain('四季拾遗');
    expect(scrolled).toContain('1 / 12');
    expect(scrolled).toContain('小红枫叶');
    expect(scrolled).toContain('春天限定');
    expect(scrolled).toContain('夏天限定');
    expect(scrolled).toContain('冬天限定');
    d.tapLabel('小红枫叶');
    const detail = d.frame();
    expect(detail).toContain('四季拾遗 · 秋天（9～11 月） · 已叼回 1 次');
    expect(detail.join('')).toContain('红得发亮的五角小枫叶，刚好和橘毛配成一对。');
  });

  it('PR #58 审查：已经领过百日卡的第 120 天老存档：进家不弹东西，日记里多了「60天」徽章，重启后还在，点开是两个月月报', async () => {
    const storage = new MemoryStorage();
    storage.set(MILESTONES_SEEN_KEY, JSON.stringify(['day7', 'day30', 'day100']));
    const open = async () => {
      const state = freshState();
      state.createdAt = createdFor(120);
      state.home.lastVisitAt = T0;
      const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
      const d = fakeDisplay();
      const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio(), seenMilestones: storageSeen(storage) });
      return { app, d };
    };
    const first = await open();
    first.app.go('home');
    first.d.frame();
    const home = [...first.d.frame(400), ...first.d.frame(1000)];
    expect(home).not.toContain('收好');
    expect(home).not.toContain('《小橘家月报》');
    expect(JSON.parse(storage.get(MILESTONES_SEEN_KEY)!)).toEqual(['day7', 'day30', 'day60', 'day100']);
    first.app.go('diary');
    expect(first.d.frame()).toContain('60天');
    // 重启：日记里照样有，点开是月报
    const again = await open();
    again.app.go('diary');
    expect(again.d.frame()).toContain('60天');
    again.d.tapLabel('60天');
    expect(again.d.frame(400)).toContain('《小橘家月报》');
  });

  it('PR #58 复审：第 120 天、看过百日卡的老存档，从工作台直接进日记就有「60天」徽章（不用先回家），只保存一次，重启后还在', async () => {
    const storage = new MemoryStorage();
    storage.set(MILESTONES_SEEN_KEY, JSON.stringify(['day7', 'day30', 'day100']));
    let saves = 0;
    const set = storage.set.bind(storage);
    storage.set = (k: string, v: string) => ((k === MILESTONES_SEEN_KEY && saves++), set(k, v));
    const open = async () => {
      const state = freshState();
      state.createdAt = createdFor(120);
      state.home.lastVisitAt = T0;
      const game = new Game(state, { now: () => T0, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
      const d = fakeDisplay();
      const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio(), seenMilestones: storageSeen(storage) });
      return { app, d };
    };
    const first = await open();
    first.d.frame();
    // 一进游戏在工作台，直接点日记
    first.app.go('diary');
    expect(first.d.frame()).toContain('60天');
    expect(JSON.parse(storage.get(MILESTONES_SEEN_KEY)!)).toEqual(['day7', 'day30', 'day60', 'day100']);
    expect(saves).toBe(1);
    const again = await open();
    again.app.go('diary');
    expect(again.d.frame()).toContain('60天');
    expect(saves).toBe(1);
    again.d.tapLabel('60天');
    expect(again.d.frame(400)).toContain('《小橘家月报》');
  });

  it('PR #58 审查：5 件常驻 + 1 片小红枫叶（一共 6 件）就能「晒晒藏宝盒」；日记分区还是 5 / 18 和 1 / 12', async () => {
    const { app, d } = await launch({
      days: 20, seen: ['day7'],
      edit: (s) => {
        addXp(s.cats.xiaoju, balance().cat.levelXp[5]!);
        for (const t of TREASURES.slice(0, 5)) s.home.treasures[t.id] = { count: 1, firstAt: T0 - DAY };
        s.home.treasures.tr_au_maple = { count: 1, firstAt: T0 };
      },
    });
    app.go('diary');
    d.frame();
    d.tapLabel('藏宝盒');
    const box = d.frame();
    expect(box).toContain('晒晒藏宝盒');
    expect(box).toContain('小橘往家里叼回了 5 / 18 件宝贝');
  });

  it('PR #58 审查：满月卡展开的月报，回车、Esc 和点「返回」一样回到满月卡；60 天的月报回车直接收好', async () => {
    const { app, d } = await launch({ days: 40 });
    app.go('home');
    d.frame();
    d.frame(400);
    d.tapLabel('看看这个月 ›');
    d.frame(400);
    for (const key of ['Enter', 'Escape']) {
      expect(d.frame()).toContain('返回');
      d.key(key);
      const back = d.frame();
      expect(back).toContain('满月纪念');
      expect(back).not.toContain('《小橘家月报》');
      d.tapLabel('看看这个月 ›');
      d.frame(400);
    }
    const sixty = await launch({ days: 60, seen: ['day7', 'day30'] });
    sixty.app.go('home');
    sixty.d.frame();
    expect(sixty.d.frame(400)).toContain('《小橘家月报》');
    sixty.d.key('Enter');
    expect(sixty.d.frame(3000)).not.toContain('《小橘家月报》');
  });

  it('PR #58 审查：夏天夜里客厅的夜景加载失败、退回日景：不在晴天的图上画萤火虫；夜景好了才画', async () => {
    const run = async (failNight: boolean) => {
      const state = freshState();
      const night = new Date(2026, 6, 15, 22, 0).getTime();
      state.createdAt = night - 20 * DAY;
      state.home.lastVisitAt = night;
      const game = new Game(state, { now: () => night, rng: sequenceRng([0.99]), adConfig: () => DEFAULT_AD_CONFIG });
      const d = fakeDisplay();
      const load = d.display.loadImage;
      d.display.loadImage = async (p: string) => {
        if (failNight && p.includes('_night')) throw new Error('解码失败');
        return load(p);
      };
      const app = await startRender(game, d.display, saver, { minSplashMs: 0, audio: new MockAudio(), seenMilestones: storageSeen(new MemoryStorage()) });
      await app.images.loadSubpackages(d.display);
      app.go('home');
      for (let i = 0; i < 5; i++) {
        d.frame(100);
        await new Promise((r) => setTimeout(r, 1));
      }
      // 粒子裁在窗户里：画之前先 rect + clip。数一帧里 rect 的次数（家里没有别的地方用 rect）
      let rects = 0;
      (d.display.ctx as unknown as { rect: () => void }).rect = () => void rects++;
      d.frame(100);
      return rects;
    };
    expect(await run(false)).toBeGreaterThan(0);
    expect(await run(true)).toBe(0);
  });

  it('月报在单猫、双猫、没有藏品、藏品很多时横版竖版都能画（不抛错），最常叼回的宝贝画它的图', async () => {
    const { drawCompanionReport } = await import('../src/render/reportCard');
    const d = fakeDisplay();
    const images = new Images();
    await images.loadSubpackages(d.display);
    const states = [freshState(), freshState(), freshState(), freshState()];
    states[1]!.cats.xueqiu = { ...states[1]!.cats.xiaoju, id: 'xueqiu' };
    for (const t of [...TREASURES].slice(0, 10)) states[2]!.home.treasures[t.id] = { count: 4, firstAt: T0 };
    states[3]!.home.treasures = { tr_su_cap: { count: 9, firstAt: T0 } };
    for (const s of states) {
      for (const [w, h] of [[500, 400], [300, 400], [600, 800]] as const) {
        expect(() => drawCompanionReport(d.display.ctx, images, s, 30, new Date(T0), w, h)).not.toThrow();
      }
    }
    d.frame();
    d.labels.length = 0;
    drawCompanionReport(d.display.ctx, images, states[3]!, 30, new Date(T0), 500, 400);
    expect(d.labels.map((l) => l.text)).toContain('橘子汽水盖 ×9');
  });
});

describe('圣诞节集章（圣诞节活动开发包 PR A）', () => {
  /** 2026-12-20 周日中午，圣诞活动期间 */
  const DEC20 = new Date(2026, 11, 20, 12).getTime();
  type WS = { layout(): { festival: Rect | null; weekend: Rect | null; panel: Rect; hud: { energy: Rect } } };
  async function launch(opts: { at?: number; level?: number; tutorial?: boolean; size?: [number, number]; safe?: { top: number; bottom: number }; share?: MockShare; saver?: { saveFailed: boolean; save: () => boolean }; scene?: 'home' | 'workshop'; edit?: (s: ReturnType<typeof freshState>) => void } = {}) {
    const clock = { now: opts.at ?? DEC20 };
    const state = freshState(clock.now);
    if ((opts.level ?? 1) > 1) addXp(state.cats.xiaoju, balance().cat.levelXp[(opts.level ?? 1) - 1]!);
    if (opts.tutorial) state.tutorialActive = true;
    state.home.lastVisitAt = clock.now;
    opts.edit?.(state);
    const game = new Game(state, { now: () => clock.now, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
    game.start();
    const d = fakeDisplay(...(opts.size ?? [W, H]));
    if (opts.safe) (d.display as { safeArea: { top: number; bottom: number } }).safeArea = opts.safe;
    const analytics = new MemoryAnalytics();
    const app = await startRender(game, d.display, opts.saver ?? { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio(), analytics, share: opts.share });
    await app.images.loadSubpackages(d.display);
    app.go(opts.scene ?? 'home');
    d.frame();
    d.frame(1600);
    // 回家拍到的照片先收进日记（照片卡开着时提示纸条排队）
    for (let i = 0; i < 5 && d.frame(400).includes('收进日记'); i++) d.tapLabel('收进日记');
    const ws = (app as unknown as { scenes: { workshop: WS } }).scenes.workshop;
    return { app, d, state, game, clock, analytics, ws };
  }
  const entry = (d: ReturnType<typeof fakeDisplay>, state: ReturnType<typeof freshState>) =>
    homeTop(d.display, false, state.tutorialActive, state.home.furnitureOwned.length > 0, true).festival!;
  const tapRect = (d: ReturnType<typeof fakeDisplay>, r: Rect) => d.tap(r.x + r.w / 2, r.y + r.h / 2);

  it('活动期第一次回家：底部纸条提一句入口在哪（每期一次）；右上角设置下面有「暖袜夜」入口', async () => {
    const { d, state } = await launch();
    const seen = [...d.frame(), ...d.frame(400), ...d.frame(400)].join('|');
    expect(seen).toContain('小橘好像在和街坊们偷偷准备圣诞惊喜');
    expect(seen).toContain('暖袜夜');
    expect(state.festival?.introShown).toBe(true);
    const top = homeTop(d.display, false, false, false, true);
    expect(top.festival!.y).toBeGreaterThanOrEqual(top.settings!.y + top.settings!.h);
    expect(top.festival!.x).toBe(top.settings!.x);
    // 不挤占名片的宽度
    expect(top.cardW).toBe(homeTop(d.display, false, false, false, false).cardW);
  });

  it('教程中、活动外都没有入口', async () => {
    const tut = await launch({ tutorial: true });
    expect([...tut.d.frame(), ...tut.d.frame(400)].join('|')).not.toContain('暖袜夜');
    const nov = await launch({ at: new Date(2026, 10, 30, 12).getTime() });
    expect([...nov.d.frame(), ...nov.d.frame(400)].join('|')).not.toContain('暖袜夜');
  });

  it('打开面板：标题、日期和小姜饼、5 站；摸 1 次 + 交 1 单后第 1 站能领，领了圣诞袜摆进客厅墙上，盖章、显示小橘的话', async () => {
    const { d, state, game, analytics } = await launch();
    d.frame(400);
    tapRect(d, entry(d, state));
    const labels = d.frame();
    let f = labels.join('|');
    expect(f).toContain('小橘的圣诞暖袜夜');
    expect(f).toContain('12.18～1.3 · 已有 0 块小姜饼');
    for (const t of ['挂上圣诞袜', '奶奶的小手套', '搬来小圣诞树', '袜子里的惊喜', '谢谢你每天回家']) expect(f).toContain(t);
    // 还没有能领的站（说明里提到「领取」，但没有领取按钮）
    expect(labels).not.toContain('领取');
    expect(analytics.events.map((e) => e.event)).toContain('festival_open');
    d.tapLabel('好了');
    expect(game.pet().ok).toBe(true);
    const o = state.orders.active[0]!;
    o.items.forEach((it, i) => (state.board.cells[i] = it));
    expect(game.deliverOrder(o.id).ok).toBe(true);
    // 第一次摸拍到的照片先收进日记
    for (let i = 0; i < 5 && d.frame(400).includes('收进日记'); i++) d.tapLabel('收进日记');
    d.frame(400);
    tapRect(d, entry(d, state));
    f = d.frame().join('|');
    // 摸猫 3 + 顺便完成今日心愿 10 + 交单 6
    expect(f).toContain('已有 19 块小姜饼');
    expect(f).toContain('达成了！送 毛线圣诞袜壁挂');
    d.tapLabel('领取');
    expect(placementOf(state, 'xmas_stocking')?.room).toBe('livingroom');
    f = d.frame(500).join('|');
    expect(f).toContain('已领');
    expect(f).toContain('小橘踮起脚');
  });

  it('5 站领完：照片弹出（节日限定的一页），礼物盒猫窝 1 级时收进仓库并提示；日记多一页「节日」', async () => {
    const { app, d, state, game } = await launch({
      edit: (s) => (s.festival = { cycleKey: 'christmas:2026', points: 100, orders: 3, pets: 1, feeds: 2, interacts: 6, claimed: [1, 2, 3], orderDoneDay: null, order: null, introShown: true }),
    });
    d.frame(400);
    tapRect(d, entry(d, state));
    d.frame();
    d.tapLabel('领取');
    let seen = [...d.frame(), ...d.frame(600)].join('|');
    expect(seen).toContain('袜子里的惊喜');
    expect(seen).toContain('节日限定的一页');
    for (let i = 0; i < 3 && d.frame(400).includes('收进日记'); i++) d.tapLabel('收进日记');
    d.frame(400);
    if (!d.frame().includes('领取')) tapRect(d, entry(d, state));
    d.frame();
    d.tapLabel('领取');
    seen = [...d.frame(), ...d.frame(600), ...d.frame(600)].join('|');
    expect(seen).toContain('礼物盒猫窝」收进仓库了');
    expect(state.festivalCards).toEqual(['christmas']);
    for (let i = 0; i < 3 && d.frame(400).includes('收进日记'); i++) d.tapLabel('收进日记');
    // 照片收好以后接着弹圣诞卡（PR B）
    const card = [...d.frame(), ...d.frame(400)].join('|');
    expect(card).toContain('给最温柔的铲屎官 · 圣诞快乐');
    d.tapLabel('收好');
    expect(d.frame(400).join('|')).not.toContain('给最温柔的铲屎官');
    app.go('diary');
    d.frame();
    d.tapLabel('节日');
    const diary = d.frame().join('|');
    expect(diary).toContain('袜子里的惊喜');
    expect(diary).toContain('平安夜等你回家');
    expect(diary).toContain('节日限定 · 已收集 2 / 3');
    expect(game.state.diary.photos).toContain('photo_xmas_02');
  });

  for (const [w, h] of [[320, 480], [320, 568], [375, 667], [390, 844]] as const) {
    it(`${w} × ${h}：集章面板和按钮都在屏幕里；入口不压名片、不出屏`, async () => {
      const { d, state, app } = await launch({ size: [w, h] });
      d.frame(400);
      const top = entry(d, state);
      expect(top.x + top.w).toBeLessThanOrEqual(w);
      tapRect(d, top);
      d.frame();
      const sheet = (app as unknown as { scenes: { home: { festivalSheet: { layout(): { box: Rect; rows: Rect[]; close: Rect } } } } }).scenes.home.festivalSheet;
      const L = sheet.layout();
      expect(L.box.y).toBeGreaterThanOrEqual(0);
      expect(L.box.y + L.box.h).toBeLessThanOrEqual(h);
      expect(L.close.y + L.close.h).toBeLessThanOrEqual(L.box.y + L.box.h);
      expect(L.rows[4]!.y + L.rows[4]!.h).toBeLessThanOrEqual(L.close.y);
    });
  }

  type SheetL = { box: Rect; rows: Rect[]; message: Rect; close: Rect; claim(r: Rect): Rect };
  type Sheet = { layout(): SheetL; draw(ctx: CanvasRenderingContext2D, now: number): void };
  /** 只数 measureText、记 fillText 的画布：直接拿来画面板 */
  function countingCtx() {
    const out = { measured: 0, texts: [] as { text: string; x: number; y: number }[] };
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, key) => {
        if (key === 'measureText') return (str: string) => (out.measured++, { width: str.length * 14 });
        if (key === 'fillText') return (text: string, x: number, y: number) => out.texts.push({ text, x, y });
        return key in target ? target[key] : () => {};
      },
      set: (target, key, value) => ((target[key] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, out };
  }

  for (const where of ['左缘', '中心'] as const) {
    it(`320 × 360（顶部安全区 20）：第 5 站能领时点按钮${where}就领到，各段不重叠、回礼的话全在面板和屏幕里`, async () => {
      const { d, state, app } = await launch({
        size: [320, 360],
        safe: { top: 20, bottom: 0 },
        edit: (s) => (s.festival = { cycleKey: 'christmas:2026', points: 100, orders: 3, pets: 1, feeds: 2, interacts: 6, claimed: [1, 2, 3, 4], orderDoneDay: null, order: null, introShown: true }),
      });
      d.frame(400);
      tapRect(d, entry(d, state));
      d.frame();
      const sheet = (app as unknown as { scenes: { home: { festivalSheet: Sheet } } }).scenes.home.festivalSheet;
      const L = sheet.layout();
      expect(L.box.y).toBeGreaterThanOrEqual(0);
      expect(L.box.y + L.box.h).toBeLessThanOrEqual(360);
      for (let i = 0; i < 4; i++) expect(L.rows[i]!.y + L.rows[i]!.h).toBeLessThanOrEqual(L.rows[i + 1]!.y);
      expect(L.rows[4]!.y + L.rows[4]!.h).toBeLessThanOrEqual(L.message.y);
      expect(L.message.y + L.message.h).toBeLessThanOrEqual(L.close.y);
      expect(L.close.y + L.close.h).toBeLessThanOrEqual(L.box.y + L.box.h);
      const c = L.claim(L.rows[4]!);
      expect(c.y).toBeGreaterThanOrEqual(L.rows[4]!.y);
      expect(c.y + c.h).toBeLessThanOrEqual(L.rows[4]!.y + L.rows[4]!.h);
      if (where === '左缘') d.tap(c.x + 2, c.y + c.h / 2);
      else tapRect(d, c);
      expect(state.festival!.claimed).toContain(5);
      // 回礼的话（宠物店店员那句）每一行都画在留言框里
      const { ctx, out } = countingCtx();
      sheet.draw(ctx, 10_000);
      const lines = out.texts.filter((t) => t.y >= L.message.y && t.y <= L.message.y + L.message.h);
      expect(lines.map((t) => t.text).join('')).toBe('宠物店店员：圣诞快乐！这一年看你把小橘照顾得圆滚滚的，整条街都跟着暖和。');
      for (const t of out.texts) expect(t.y).toBeLessThanOrEqual(360);
    });
  }

  it('面板静止时不重复测量文字：同样的进度第二帧起不再调用 measureText', async () => {
    const { d, state, app } = await launch({
      edit: (s) => (s.festival = { cycleKey: 'christmas:2026', points: 100, orders: 3, pets: 1, feeds: 2, interacts: 6, claimed: [], orderDoneDay: null, order: null, introShown: true }),
    });
    d.frame(400);
    tapRect(d, entry(d, state));
    d.frame();
    const sheet = (app as unknown as { scenes: { home: { festivalSheet: Sheet } } }).scenes.home.festivalSheet;
    const { ctx, out } = countingCtx();
    sheet.draw(ctx, 1000);
    out.measured = 0;
    for (let i = 0; i < 30; i++) sheet.draw(ctx, 1000 + i * 16);
    expect(out.measured).toBe(0);
  });

  const ALL_CLAIMED = (s: ReturnType<typeof freshState>) => {
    s.festival = { cycleKey: 'christmas:2026', points: 120, orders: 5, pets: 3, feeds: 2, interacts: 8, claimed: [1, 2, 3, 4, 5], orderDoneDay: null, order: null, introShown: true };
    s.festivalCards = ['christmas'];
  };

  it('PR B：活动结束后日记顶部还有金色「圣诞」徽章，点开圣诞卡；「发给好友」带分享标题、不发奖励', async () => {
    const share = new MockShare();
    // 不能存相册的平台（微信版现在）：没有「存成图片」
    Object.assign(share, { saveToAlbum: undefined });
    const { app, d, game, analytics } = await launch({ at: new Date(2027, 0, 10, 12).getTime(), share, edit: ALL_CLAIMED });
    app.go('diary');
    const labels = d.frame();
    expect(labels).toContain('圣诞');
    d.tapLabel('圣诞');
    const card = d.frame(400);
    expect(card.join('|')).toContain('给最温柔的铲屎官 · 圣诞快乐');
    expect(card).toContain('发给好友');
    expect(card).not.toContain('存成图片 ›');
    const before = JSON.stringify(game.state);
    d.tapLabel('发给好友');
    expect(share.shared).toEqual([{ title: '圣诞快乐！小橘往我的圣诞袜里塞了一条小鱼干 🎄', imageUrl: `mock://card/${share.renderCalls}` }]);
    expect(analytics.events.map((e) => e.event)).toContain('festival_card_share');
    expect(JSON.stringify(game.state)).toBe(before);
    d.tapLabel('收好');
    expect(d.frame(400).join('|')).not.toContain('给最温柔的铲屎官');
    // 没拿到过圣诞卡的存档：没有徽章
    const fresh = await launch({ at: new Date(2027, 0, 10, 12).getTime() });
    fresh.app.go('diary');
    expect(fresh.d.frame()).not.toContain('圣诞');
  });

  it('PR B：5 站领完后集章面板底部有「重看圣诞卡」，点开圣诞卡；能存相册的平台多一个「存成图片」', async () => {
    const share = new MockShare();
    const { d, state } = await launch({ share, edit: ALL_CLAIMED });
    d.frame(400);
    tapRect(d, entry(d, state));
    const sheet = d.frame();
    expect(sheet).toContain('重看圣诞卡');
    expect(sheet).toContain('好了');
    d.tapLabel('重看圣诞卡');
    const card = d.frame(400);
    expect(card.join('|')).toContain('给最温柔的铲屎官 · 圣诞快乐');
    expect(card).toContain('存成图片 ›');
    d.tapLabel('存成图片 ›');
    await new Promise((r) => setTimeout(r, 0));
    expect(share.savedToAlbum).toHaveLength(1);
    d.tapLabel('收好');
    // 收好回到集章面板
    expect(d.frame(400)).toContain('重看圣诞卡');
  });

  for (const [w, h, safe] of [[414, 896, undefined], [320, 360, { top: 20, bottom: 0 }]] as const) {
    it(`PR #70 审查：${w} × ${h} 圣诞卡开着时点「进度没有保存成功」重试条：照常重试保存，卡片留着`, async () => {
      let writes = 0;
      const saver = { saveFailed: false, save: () => (writes++, (saver.saveFailed = false), true) };
      const { app, d } = await launch({ size: [w, h], safe, saver, share: new MockShare(), edit: ALL_CLAIMED });
      app.go('diary');
      d.frame();
      d.tapLabel('圣诞');
      d.frame(400);
      saver.saveFailed = true;
      expect(d.frame()).toContain('进度没有保存成功，点这里重试');
      d.tapLabel('进度没有保存成功，点这里重试');
      expect(writes).toBe(1);
      const after = d.frame().join('|');
      expect(after).toContain('给最温柔的铲屎官 · 圣诞快乐');
      expect(after).not.toContain('进度没有保存成功');
    });
  }

  it('PR #70 审查：照片分包还没好时「发给好友」变灰，点了只提示「照片还在加载」，不发、不记；照片好了再发', async () => {
    const share = new MockShare();
    const { app, d, analytics } = await launch({ share, edit: ALL_CLAIMED });
    app.go('diary');
    d.frame();
    d.tapLabel('圣诞');
    d.frame(400);
    const photo = app.images.get('photo_xmas_02');
    app.images.release(['photo_xmas_02']);
    d.frame();
    d.tapLabel('发给好友');
    expect(share.shared).toEqual([]);
    expect(analytics.events.map((e) => e.event)).not.toContain('festival_card_share');
    expect([...d.frame(), ...d.frame(400)].join('|')).toContain('照片还在加载，稍等一下再发');
    expect(d.frame().join('|')).toContain('给最温柔的铲屎官 · 圣诞快乐');
    // 照片到了：同一张卡上再点就发
    (app.images as unknown as { map: Map<string, unknown> }).map.set('photo_xmas_02', photo);
    d.tapLabel('发给好友');
    expect(share.shared).toHaveLength(1);
    expect(analytics.events.filter((e) => e.event === 'festival_card_share')).toHaveLength(1);
  });

  it('PR #70 审查：小屏卡面缩小时有「读信 ›」，点了换大字读信（卡面也能点）；再点回到卡片', async () => {
    const { app, d } = await launch({ size: [320, 360], safe: { top: 20, bottom: 0 }, share: new MockShare(), edit: ALL_CLAIMED });
    app.go('diary');
    d.frame();
    d.tapLabel('圣诞');
    let f = d.frame(400);
    expect(f).toContain('读信 ›');
    d.tapLabel('读信 ›');
    f = d.frame();
    expect(f).toContain('看卡片 ›');
    expect(f).not.toContain('MERRY XMAS');
    expect(f.join('')).toContain('和你在一起的第 1 天。');
    d.tapLabel('看卡片 ›');
    expect(d.frame()).toContain('MERRY XMAS');
    // 点卡面本身也能切
    d.tapLabel('给最温柔的铲屎官 · 圣诞快乐');
    expect(d.frame()).toContain('看卡片 ›');
  });

  it('工作台：订单栏上方出「圣诞小委托」横条；周末和周末委托一起时圣诞委托在下面，两条都不重叠', async () => {
    const { d, ws, state } = await launch({ level: 7, scene: 'workshop' });
    const f = d.frame().join('|');
    expect(f).toContain('圣诞小委托 +15小姜饼');
    expect(f).toContain('周末邻里小委托');
    const L = ws.layout();
    expect(L.festival!.y).toBeGreaterThanOrEqual(L.weekend!.y + L.weekend!.h + 4);
    expect(L.festival!.y + L.festival!.h).toBeLessThanOrEqual(L.panel.y - 4);
    expect(L.weekend!.y).toBeGreaterThanOrEqual(L.hud.energy.y + L.hud.energy.h + 4);
    // 没凑齐：点横条打开详情，写圣诞限定、+15 块小姜饼，没有「换一张」
    tapRect(d, L.festival!);
    const sheet = d.frame().join('');
    expect(sheet).toContain('圣诞限定');
    expect(sheet).toContain('+15 块小姜饼');
    expect(sheet).not.toContain('换一张');
    const o = state.festival!.order!;
    o.items.forEach((it, i) => (state.board.cells[i] = it));
    d.frame();
    const coins = state.coins;
    d.tapLabel('交货');
    expect(state.coins - coins).toBe(o.wage);
    expect(state.festival).toMatchObject({ points: 15, order: null });
    expect(d.frame(2000).join('|')).not.toContain('圣诞小委托');
    expect(ws.layout().festival).toBeNull();
  });

  it('凑齐了直接点横条就交；1 级（工作日）只有圣诞委托一条', async () => {
    const mon = new Date(2026, 11, 21, 12).getTime();
    const { d, ws, state } = await launch({ at: mon, scene: 'workshop' });
    const L = ws.layout();
    expect(L.weekend).toBeNull();
    expect(L.festival).not.toBeNull();
    const o = state.festival!.order!;
    o.items.forEach((it, i) => (state.board.cells[i] = it));
    d.frame();
    tapRect(d, L.festival!);
    expect(state.festival!.order).toBeNull();
    expect(state.festival!.points).toBe(15);
  });

  it('布置模式的仓库多一个「圣诞」分类（有圣诞家具时）', async () => {
    const { d, state } = await launch({
      edit: (s) => { s.home.furnitureOwned.push('xmas_tree', 'rug'); },
    });
    expect(placementOf(state, 'xmas_tree')).toBeUndefined();
    d.frame(400);
    d.tapLabel('布置');
    const f = d.frame().join('|');
    expect(f).toContain('圣诞 1');
  });
});

describe('存档部分损坏', () => {
  it('任何一个字段换成错误类型：读档后建游戏、补订单、画三个场景都不出错', async () => {
    const base = freshState();
    base.diary.photos.push('photo_toy_01', 'photo_toy_02');
    const g0 = new Game(base, { now: () => T0, rng: seededRng(3), adConfig: () => DEFAULT_AD_CONFIG });
    g0.start();
    addXp(base.cats.xiaoju, 5000);
    base.cats.xueqiu = { ...base.cats.xiaoju, id: 'xueqiu' } as never;
    base.board.cells[0] = 'cloth_1'; base.board.cells[1] = 'wood_2'; base.board.pending.push('food_1', 'food_2');
    base.home.food.push('food_1', 'food_2'); base.home.toys.push({ item: 'cloth_3', usesLeft: 2 }, { item: 'cloth_4', usesLeft: 1 });
    base.home.wish = { dayKey: dayKeyOf(T0), goal: { kind: 'play', item: 'cloth_3' }, completed: false };
    base.home.furnitureOwned.push('window_cushion'); base.home.layout.push(defaultPlacement('window_cushion'));
    base.diary.photoDates = { photo_toy_01: dayKeyOf(T0) } as never;
    base.target = { id: 1, item: 'cloth_3', orderId: null };
    base.home.wishlist = 'window_cushion';
    base.ads.lastOfferAt = T0 - 1000;
    base.cats.xiaoju.lastPetAt = T0 - 1000;
    const json = JSON.parse(serialize(base));
    const paths: (string | number)[][] = [];
    const walk = (v: unknown, p: (string | number)[]) => {
      if (p.length) paths.push(p);
      if (Array.isArray(v)) v.slice(0, 2).forEach((x, i) => walk(x, [...p, i]));
      else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk((v as never)[k], [...p, k]);
    };
    walk(json, []);
    const bad: unknown[] = ['x', 5, -1, null, [], {}, true, ['x', 5, null, {}], 1e309];
    const fails: string[] = [];
    for (const p of paths) {
      if (p[0] === 'version') continue;
      for (const b of bad) {
        const d0 = JSON.parse(JSON.stringify(json));
        let o = d0; for (const k of p.slice(0, -1)) o = o[k];
        o[p[p.length - 1]!] = b;
        const r = loadSave(JSON.stringify(d0), T0);
        if (r.kind !== 'ok') continue;
        try {
          const game = new Game(r.state, { now: () => T0, rng: seededRng(1), adConfig: () => DEFAULT_AD_CONFIG });
          game.start();
          const d = fakeDisplay();
          const app = await startRender(game, d.display, { saveFailed: false, save: () => true }, { minSplashMs: 0, audio: new MockAudio() });
          for (const s of ['home', 'workshop', 'diary'] as const) { app.go(s); d.frame(); }
          serialize(game.state);
        } catch (e) {
          fails.push(`${p.join('.')} = ${JSON.stringify(b)}: ${(e as Error).message.slice(0, 80)}`);
        }
      }
    }
    expect(paths.length).toBeGreaterThan(100);
    expect(fails).toEqual([]);
  }, 600000);
});
