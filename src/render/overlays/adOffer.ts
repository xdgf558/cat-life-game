import { energyValue, furnitureDef, itemName, materialGap, priceNow, type AdOffer, type GameState } from '../../core';
import type { IDisplay } from '../../platform/types';
import type { SceneContext } from '../scene';
import { card, COLORS, drawContain, fillRound, pillButton, text, wrapText, type Rect } from '../ui/draw';

/** 正在显示的广告入口。playing 时广告正在加载或播放，按钮不接点击 */
export interface AdSheet {
  offer: AdOffer;
  start: number;
  playing: boolean;
  /** 弹窗打开时小橘是否在饿（材料补给用专属喂食文案） */
  hungry: boolean;
  /** 订单奖金：交货时顾客是谁、交货后（已经到账工资）有多少金币 */
  customer?: string;
  coinsAfterWage?: number;
}

/**
 * 两个按钮一样大、一样的颜色，不用颜色诱导（设计文档 3.3）。
 * 上下排成两整行：窄屏上「看广告再领 30 金币」这类文字也放得下
 */
export function adSheetLayout(display: IDisplay) {
  const { width: W, height: H } = display;
  const w = Math.min(W - 32, 340);
  const h = 340;
  const box = { x: (W - w) / 2, y: (H - h) / 2, w, h };
  return {
    box,
    watch: { x: box.x + 16, y: box.y + h - 116, w: w - 32, h: 46 },
    skip: { x: box.x + 16, y: box.y + h - 60, w: w - 32, h: 46 },
    icon: { x: box.x + 16, y: box.y + 84, w: 56, h: 56 },
  };
}

export interface AdCopy {
  title: string;
  /** 进度那一行：已完成多少 / 金币进度 */
  progress: string;
  /** 0～1 的已完成比例，看完后到达的比例 */
  done: number;
  after: number;
  /** 图标：目标物品或目标家具 */
  icon: string | null;
  body: string;
  watch: string;
  skip: string;
}

/**
 * 弹窗文案（设计文档 3.3 与阶段 1 体验备忘）：按钮写明「看广告」和确切数量；
 * 重点展示已完成的进度，而不是只写缺口
 */
export function adCopy(state: GameState, sheet: AdSheet, now: number | null = null): AdCopy {
  const o = sheet.offer;
  if (o.slot === 'material') {
    const target = itemName(o.target);
    const need = energyValue(o.target);
    const gap = materialGap(state, o.target);
    const have = Math.max(0, need - gap);
    const material = itemName(o.item);
    const hungryFood = sheet.hungry && o.item.startsWith('food_');
    return {
      title: `${target}：已完成 ${have}/${need}`,
      progress: `还差 ${o.count} 个${material}`,
      done: have / need,
      after: Math.min(1, (have + o.count) / need),
      icon: `item_${o.target}`,
      body: hungryFood
        ? `小橘肚子饿了，看广告领 ${o.count} 个${material}，马上做${target}喂它`
        : `看完广告领 ${o.count} 个${material}，马上就能合成${target}`,
      watch: `看广告领 ${o.count} 个${material}`,
      skip: '先回家陪小橘',
    };
  }
  const coins = sheet.coinsAfterWage ?? state.coins;
  const title = `${sheet.customer ?? '顾客'}的订单已完成，工资 ${o.amount} 金币已到账`;
  const base = { title, watch: `看广告再领 ${o.amount} 金币`, skip: '收工回家' };
  if (!o.furniture) {
    return { ...base, progress: `现在有 ${coins} 金币`, done: 1, after: 1, icon: 'ui_coin', body: `看完广告再领 ${o.amount} 金币` };
  }
  const def = furnitureDef(o.furniture);
  // 按现在的价格写（夜间特价按折后价；弹窗开着跨过零点，特价结束了就按原价，不承诺过期的折扣）
  const price = now !== null ? priceNow(o.furniture, now) : o.price ?? def.price ?? 0;
  const afterCoins = coins + o.amount;
  const short = Math.max(0, price - afterCoins);
  // 按夜间特价算的：写明特价到今晚 24 点（广告看到一半跨过零点，到账时可能已经恢复原价）
  const onSale = now !== null && price < (def.price ?? 0);
  const deadline = onSale ? '（夜间特价到今晚 24 点）' : '';
  const body = coins >= price
    ? `已经够买${def.name}了，看完再多领 ${o.amount} 金币${deadline}`
    : short === 0
      ? `看完就够买下${def.name}了${deadline}`
      : `看完还差 ${short} 金币就能买${def.name}${deadline}`;
  return {
    ...base,
    progress: `${def.name}：${coins} → ${afterCoins} / ${price} 金币`,
    done: price > 0 ? Math.min(1, coins / price) : 1,
    after: price > 0 ? Math.min(1, afterCoins / price) : 1,
    icon: `furn_${o.furniture}`,
    body,
  };
}

export function drawAdSheet(ctx: CanvasRenderingContext2D, scene: SceneContext, sheet: AdSheet): void {
  const { display, images, game } = scene;
  const L = adSheetLayout(display);
  const copy = adCopy(game.state, sheet, game.time);
  ctx.fillStyle = 'rgba(40, 25, 15, 0.55)';
  ctx.fillRect(0, 0, display.width, display.height);
  card(ctx, L.box, 18, COLORS.paper);
  const lines = wrapText(ctx, copy.title, L.box.w - 32, { size: 16, bold: true });
  lines.slice(0, 2).forEach((line, i) => text(ctx, line, L.box.x + L.box.w / 2, L.box.y + 30 + i * 22, { size: 16, bold: true }));

  // 进度：图标 + 一行说明 + 进度条（已完成的实心，看完能到的位置淡一点）
  fillRound(ctx, L.icon, 12, '#f6ead8');
  if (copy.icon) drawContain(ctx, images.get(copy.icon), { x: L.icon.x + 6, y: L.icon.y + 6, w: 44, h: 44 });
  const tx = L.icon.x + L.icon.w + 12;
  const tw = L.box.x + L.box.w - 16 - tx;
  text(ctx, copy.progress, tx, L.icon.y + 16, { size: 13, bold: true, align: 'left' });
  const bar: Rect = { x: tx, y: L.icon.y + 34, w: tw, h: 10 };
  fillRound(ctx, bar, 5, 'rgba(104, 74, 55, 0.12)');
  if (copy.after > 0) fillRound(ctx, { ...bar, w: Math.max(10, bar.w * copy.after) }, 5, 'rgba(232, 137, 74, 0.35)');
  if (copy.done > 0) fillRound(ctx, { ...bar, w: Math.max(10, bar.w * copy.done) }, 5, COLORS.orange);

  wrapText(ctx, copy.body, L.box.w - 32, { size: 14 }).slice(0, 2)
    .forEach((line, i) => text(ctx, line, L.box.x + L.box.w / 2, L.box.y + 168 + i * 20, { size: 14, color: COLORS.inkSoft }));

  if (sheet.playing) {
    text(ctx, '广告加载中…', L.box.x + L.box.w / 2, L.watch.y + L.watch.h / 2, { size: 15, color: COLORS.inkSoft });
    return;
  }
  pillButton(ctx, L.watch, copy.watch, false);
  pillButton(ctx, L.skip, copy.skip, false);
}

