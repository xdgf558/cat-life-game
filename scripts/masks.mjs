/**
 * 生成立绘的点击轮廓 src/render/spriteMasks.ts。
 *   node scripts/masks.mjs   换了猫或门口篮子的图之后运行一次，把生成的文件一起提交
 *
 * 两张立绘叠在一起时（客厅里小橘和雪球、门口雪球和篮子），只按矩形判断会把透明边当成身子，
 * 点小橘的尾巴回应的是雪球、点雪球露出的眼睛开的是篮子。这里把每张图缩成 32×32 格，
 * 格子里有不透明的像素就算「有东西」。不在这里外扩：点击时先比各自的真实轮廓，
 * 都没点中才放宽一格给手指留余量（src/render/hitMask.ts），免得扩出来的一格抢走另一只猫露出的鼻尖。
 * 用原图逐像素取最大值，不依赖缩放算法，换机器生成结果也一样（构建时会检查是否过期）。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MASK_GRID = 32;
const ALPHA = 64;

/** 哪些图要轮廓：小橘（三个阶段）、雪球、门口篮子 */
export function maskSpecs(assets) {
  return assets.filter((a) => a.key.startsWith('cat_') || a.key.startsWith('ui_basket_'));
}

async function maskOf(sharp, file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  const G = MASK_GRID;
  const grid = Array.from({ length: G }, () => new Array(G).fill(false));
  for (let y = 0; y < h; y++) {
    const row = grid[Math.min(G - 1, Math.floor((y * G) / h))];
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * channels + channels - 1] > ALPHA) row[Math.min(G - 1, Math.floor((x * G) / w))] = true;
    }
  }
  const rows = grid.map((row) => {
    let n = 0;
    for (let x = 0; x < G; x++) n = n * 2 + (row[x] ? 1 : 0);
    return n.toString(16).padStart(G / 4, '0');
  }).join('');
  return [w, h, rows];
}

/** 生成文件的全文 */
export async function buildMaskSource(sharp, rawDir, assets) {
  const lines = [];
  for (const spec of maskSpecs(assets)) {
    const [w, h, rows] = await maskOf(sharp, join(rawDir, spec.src));
    lines.push(`  ${spec.key}: [${w}, ${h}, '${rows}'],`);
  }
  return [
    '// 由 scripts/masks.mjs 生成，不要手改。换了猫或门口篮子的图之后运行 node scripts/masks.mjs',
    '/** 立绘的点击轮廓：[原图宽, 原图高, 32 行 × 每行 8 位十六进制（1 = 这一格有东西）] */',
    `export const SPRITE_MASKS: Readonly<Record<string, readonly [number, number, string]>> = {`,
    ...lines,
    '};',
    '',
  ].join('\n');
}

export const MASK_FILE = join(dirname(fileURLToPath(import.meta.url)), '../src/render/spriteMasks.ts');

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { ASSETS } = await import('../src/render/assetList.ts');
  const sharp = (await import('sharp')).default;
  const src = await buildMaskSource(sharp, join(dirname(MASK_FILE), '../../art/raw'), ASSETS);
  const old = await readFile(MASK_FILE, 'utf8').catch(() => '');
  if (old === src) console.log('点击轮廓没有变化');
  else {
    await writeFile(MASK_FILE, src);
    console.log(`已更新 ${MASK_FILE}（${maskSpecs(ASSETS).length} 张图）`);
  }
}
