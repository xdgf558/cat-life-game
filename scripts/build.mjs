/**
 * 构建脚本。
 *   node scripts/build.mjs dev    浏览器预览：压缩图片，打包代码并监听改动，http://localhost:8080
 *   node scripts/build.mjs build  生成 build/web/（图片、音频、代码、页面），可用任意静态服务器打开
 *   node scripts/build.mjs code   只打包代码、不处理图片（CI 用，CI 不下载 LFS 原图）
 * 正式发布用的压缩构建（dist/web/）在 M1 加入。
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { ASSETS, PACKAGES, assetPath } from '../src/render/assetList.ts';
import { MUSIC_FILES, MUSIC_PACKAGE, SOUNDS } from '../src/platform/audioAssets.ts';
import { buildMaskSource, MASK_FILE } from './masks.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(root, 'art/raw');
const CACHE = join(root, 'build/cache/images');
const WEB_OUT = join(root, 'build/web');

const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

const common = {
  bundle: true,
  // 设置页显示的版本号（src/render/compliance.ts）
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  format: 'iife',
  target: 'es2018',
  logLevel: 'warning',
};

const webOptions = {
  ...common,
  entryPoints: [join(root, 'src/entry/web.ts')],
  outfile: join(WEB_OUT, 'game.js'),
  sourcemap: true,
};

/* ---------- 图片 ---------- */

const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1';

/** 把清单里的图片压缩到缓存目录，原图和参数都没变时直接用缓存。返回 [输出相对路径, 缓存文件] */
async function buildImages() {
  const sharp = (await import('sharp')).default;
  // 猫和门口篮子的点击轮廓要和原图一致：换了图没重新生成就停下
  const masks = await buildMaskSource(sharp, RAW, ASSETS);
  if (masks !== (await readFile(MASK_FILE, 'utf8').catch(() => ''))) {
    throw new Error('猫或门口篮子的图换过了，点击轮廓过期：先运行 node scripts/masks.mjs，再把 src/render/spriteMasks.ts 一起提交');
  }
  await mkdir(CACHE, { recursive: true });
  const out = [];
  let fresh = 0;
  for (const spec of ASSETS) {
    const srcFile = join(RAW, spec.src);
    const src = await readFile(srcFile).catch(() => {
      throw new Error(`找不到原图 art/raw/${spec.src}`);
    });
    if (src.subarray(0, LFS_POINTER.length).toString() === LFS_POINTER) {
      throw new Error(`art/raw/${spec.src} 还是 LFS 指针，先运行 git lfs install && git lfs pull`);
    }
    const hash = createHash('sha256')
      .update(src)
      .update(JSON.stringify({ width: spec.width, format: spec.format, sharp: sharp.versions.sharp }))
      .digest('hex')
      .slice(0, 16);
    const cached = join(CACHE, `${spec.key}.${hash}.${spec.format}`);
    if (!(await exists(cached))) {
      const img = sharp(src).resize({ width: spec.width, withoutEnlargement: true });
      if (spec.format === 'jpg') await img.flatten({ background: '#ffffff' }).jpeg({ quality: 82, mozjpeg: true }).toFile(cached);
      else await img.png({ palette: true, quality: 85, effort: 8 }).toFile(cached);
      fresh++;
    }
    out.push([assetPath(spec), cached]);
  }
  console.log(`图片：${out.length} 张（新压缩 ${fresh} 张）`);
  return out;
}

async function copyImages(images, dest) {
  // 每个包各自的 images/ 目录先清空，删掉已经从清单里去掉的旧图
  for (const { root } of Object.values(PACKAGES)) {
    await rm(join(dest, root, 'images'), { recursive: true, force: true });
  }
  for (const [rel, file] of images) {
    await mkdir(dirname(join(dest, rel)), { recursive: true });
    await cp(file, join(dest, rel));
  }
}

async function copyAudio(dest) {
  for (const dir of ['audio', MUSIC_PACKAGE.root]) {
    // 保留音乐分包的 game.js，只清理此前构建的音频文件。
    const folder = join(dest, dir);
    await mkdir(folder, { recursive: true });
    for (const file of await readdir(folder)) {
      if (/\.(m4a|wav)$/.test(file)) await rm(join(folder, file));
    }
  }
  let bytes = 0;
  for (const rel of [...MUSIC_FILES, ...Object.values(SOUNDS)]) {
    const source = join(root, 'audio', basename(rel));
    const data = await readFile(source);
    if (data.subarray(0, LFS_POINTER.length).toString() === LFS_POINTER) {
      throw new Error(`audio/${basename(rel)} 还是 LFS 指针，请先运行 git lfs pull`);
    }
    bytes += data.length;
    await cp(source, join(dest, rel));
  }
  console.log(`音频：${MUSIC_FILES.length} 首音乐、${Object.keys(SOUNDS).length} 个音效，${kb(bytes)}`);
}

/* ---------- 命令 ---------- */

async function buildCode() {
  await esbuild.build(webOptions);
  console.log('代码：build/web/game.js');
}

async function build() {
  const images = await buildImages();
  await buildCode();
  await copyImages(images, WEB_OUT);
  await copyAudio(WEB_OUT);
  await cp(join(root, 'web/index.html'), join(WEB_OUT, 'index.html'));
  const files = await walk(WEB_OUT);
  const bytes = (await Promise.all(files.map(async (f) => (await stat(f)).size))).reduce((a, b) => a + b, 0);
  console.log(`完成：build/web/ 共 ${files.length} 个文件，${kb(bytes)}`);
}

async function dev() {
  await copyImages(await buildImages(), WEB_OUT);
  await copyAudio(WEB_OUT);
  await cp(join(root, 'web/index.html'), join(WEB_OUT, 'index.html'));
  const ctx = await esbuild.context({ ...webOptions, logLevel: 'info' });
  // 退出时一并关掉 esbuild 的子进程，否则它会一直占着 8080 端口，下次启动报「端口被占用」
  const stop = async () => {
    await ctx.dispose();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    await ctx.watch();
    const { port } = await ctx.serve({ servedir: WEB_OUT, port: 8080 });
    console.log(`浏览器预览：http://localhost:${port}`);
  } catch (e) {
    await ctx.dispose();
    throw e;
  }
}

const commands = { dev, build, code: buildCode };
const cmd = process.argv[2] ?? 'build';
if (!commands[cmd]) {
  console.error(`未知命令 ${cmd}，可用：${Object.keys(commands).join('、')}`);
  process.exit(1);
}
commands[cmd]().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});

/* ---------- 工具 ---------- */

async function exists(p) {
  return stat(p).then(() => true, () => false);
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])),
  );
  return nested.flat();
}

function kb(n) {
  return `${(n / 1024).toFixed(1)} KB`;
}
