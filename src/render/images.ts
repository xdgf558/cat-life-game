import type { SceneLight } from '../core';
import type { IDisplay, ImageLike } from '../platform/types';
import { ASSETS, assetPath, assetsIn, backgroundPackage, backgroundVariant, SUBPACKAGE_ORDER, type AssetSpec, type BackgroundKey, type PackageName } from './assetList';

export type PackageStatus = 'waiting' | 'loading' | 'ready' | 'failed';

/** 启动加载页要画的小橘，主包里第一个加载 */
/** 启动封面的背景和标题最先加载，好让封面尽早完整 */
const FIRST_KEYS: readonly string[] = ['cover_bg', 'cover_title'];

/** 分包下载失败后，隔多久再试（毫秒）。试完还失败就标记 failed，等 retryFailed() */
const RETRY_DELAYS = [2000, 5000, 15000];

/**
 * 不在后台自动下载的分包，要 enablePackage 之后才下载：
 * 珍藏相册等原来那本日记集齐；成长立绘等小橘快长大（3 级起），低等级玩家先下日记照片
 */
const DEFERRED: readonly PackageName[] = ['growth', 'second_cat', 'themes', 'album'];

/**
 * 已加载的图片，按 key 取。主包的图启动时加载；分包在后台依次下载，
 * 下载完成后再加载里面的图。还没加载到的图 get() 返回 undefined，界面留空或画占位，
 * 加载完成后下一帧自动画出来。
 */
export class Images {
  private map = new Map<string, ImageLike>();
  private status = new Map<PackageName, PackageStatus>([['main', 'waiting']]);
  private background: Promise<void> | null = null;
  private backdrop?: { base: BackgroundKey; light: SceneLight; image?: ImageLike; failed?: boolean };
  /** 下载进行中又收到了请求（例如切换场景时要重试失败的分包），这一轮结束后再来一轮 */
  private again = false;
  /** 已经允许下载的延后分包 */
  private enabled = new Set<PackageName>();
  /** 按需加载的单张图：正在加载的、加载失败的（失败的等 retryFailed 再试） */
  private pending = new Set<string>();
  private failedKeys = new Set<string>();
  /** 放掉了的图（启动封面）：不再加载、不再重试 */
  private released = new Set<string>();

  constructor(private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {
    for (const p of SUBPACKAGE_ORDER) this.status.set(p, 'waiting');
  }

  /** 逐个加载，onProgress 收到 0~1 的进度。单张失败不影响其他图片，画面上留空 */
  async load(display: IDisplay, specs: readonly AssetSpec[], onProgress: (p: number) => void = () => {}) {
    let done = 0;
    await Promise.all(
      specs.map(async (s) => {
        try {
          const img = await display.loadImage(assetPath(s));
          if (!this.released.has(s.key)) this.map.set(s.key, img);
        } catch (e) {
          // 记下来，切换场景、回到前台时（retryFailed）再加载
          if (!this.released.has(s.key)) this.failedKeys.add(s.key);
          console.warn(e);
        }
        onProgress(++done / specs.length);
      }),
    );
  }

  /** 启动时加载主包的图。封面的背景和标题先加载 */
  async loadMain(display: IDisplay, onProgress: (p: number) => void): Promise<void> {
    this.status.set('main', 'loading');
    const all = assetsIn('main');
    const first = all.filter((a) => FIRST_KEYS.includes(a.key));
    const rest = all.filter((a) => !FIRST_KEYS.includes(a.key));
    await this.load(display, first);
    onProgress(first.length / all.length);
    await this.load(display, rest, (p) => onProgress((first.length + p * rest.length) / all.length));
    this.status.set('main', 'ready');
  }

  /**
   * 在后台依次下载分包并加载里面的图。已经在下载时不会再开一个任务：
   * 这期间的请求记下来，当前这一轮结束后，再把没好的分包从头试一轮
   */
  loadSubpackages(display: IDisplay): Promise<void> {
    if (this.background) {
      this.again = true;
      return this.background;
    }
    this.background = (async () => {
      do {
        this.again = false;
        for (const pkg of SUBPACKAGE_ORDER) {
          if (this.status.get(pkg) === 'ready') continue;
          if (DEFERRED.includes(pkg) && !this.enabled.has(pkg)) continue;
          await this.loadPackage(display, pkg);
        }
      } while (this.again && this.hasUnfinished());
    })().finally(() => (this.background = null));
    return this.background;
  }

  /** 允许下载延后的分包（例如珍藏相册开放了），在后台排队下载；下载完不解码里面的图，按需加载 */
  enablePackage(display: IDisplay, pkg: PackageName): void {
    if (this.enabled.has(pkg)) return;
    this.enabled.add(pkg);
    void this.loadSubpackages(display);
  }

  /**
   * 按需加载一张图（珍藏照片这种不随分包一起解码的）：已经有、正在加载、刚失败过的都直接返回。
   * 分包还没下载时先排队下载（延后的分包顺便允许下载），下载完下一次调用再加载。
   * 返回现在能画的图，没有就是 undefined，界面画「加载中」。
   */
  ensure(display: IDisplay, key: string): ImageLike | undefined {
    const have = this.map.get(key);
    if (have || this.pending.has(key) || this.failedKeys.has(key) || this.released.has(key)) return have;
    const spec = ASSETS.find((a) => a.key === key);
    if (!spec) return undefined;
    if (spec.pkg !== 'main' && this.status.get(spec.pkg) !== 'ready') {
      if (DEFERRED.includes(spec.pkg)) this.enablePackage(display, spec.pkg);
      return undefined;
    }
    this.pending.add(key);
    void display.loadImage(assetPath(spec)).then(
      (image) => { this.map.set(key, image); },
      (error) => { this.failedKeys.add(key); console.warn(assetPath(spec), error); },
    ).finally(() => this.pending.delete(key));
    return undefined;
  }

  /** 下载失败的分包和加载失败的单张图再试一次（切换场景、回到前台时调用）。其他分包正在下载时，等它下载完再试 */
  retryFailed(display: IDisplay): void {
    if (this.backdrop?.failed) this.backdrop = undefined;
    // 按需加载的图：清掉失败记录，界面下次 ensure 时再加载。
    // 随分包一起解码、当时失败的图：分包已经好了的现在就重新加载；分包还在解码其他图时保留记录，下次再试
    for (const key of [...this.failedKeys]) {
      const spec = ASSETS.find((a) => a.key === key);
      if (spec?.onDemand) this.failedKeys.delete(key);
      else if (spec && (spec.pkg === 'main' || this.status.get(spec.pkg) === 'ready')) {
        this.failedKeys.delete(key);
        this.ensure(display, key);
      }
    }
    // 正在下载时先记下来（这时可能还没有分包失败，但这一轮里可能会失败）
    if (this.background) this.again = true;
    else if (this.hasFailed()) void this.loadSubpackages(display);
  }

  /** 还有该下载却没好的分包：失败的，或下载途中才允许下载的延后分包 */
  private hasUnfinished(): boolean {
    return SUBPACKAGE_ORDER.some((p) => this.status.get(p) !== 'ready' && (!DEFERRED.includes(p) || this.enabled.has(p)));
  }

  private hasFailed(): boolean {
    return [...this.status.values()].includes('failed');
  }

  packageStatus(pkg: PackageName): PackageStatus {
    return this.status.get(pkg) ?? 'waiting';
  }

  get(key: string): ImageLike | undefined {
    return this.map.get(key);
  }

  /** 放掉只在某个时候用的图（进游戏后的启动封面）：删掉缓存和失败记录，之后也不再加载、重试 */
  release(keys: readonly string[]): void {
    for (const key of keys) {
      this.map.delete(key);
      this.failedKeys.delete(key);
      this.released.add(key);
    }
  }

  /** 离屏名片只读当前已解码的背景，不触发换图或下载。 */
  peekBackground(base: BackgroundKey, light: SceneLight): ImageLike | undefined {
    const slot = this.backdrop;
    return (slot?.base === base && slot.light === light ? slot.image : undefined) ?? this.get(base);
  }

  /** 只保留当前可见的差分，等待下载或解码时仍绘制同一场景的日景。 */
  getBackground(display: IDisplay, base: BackgroundKey, light: SceneLight): ImageLike | undefined {
    if (light === 'day' || this.status.get(backgroundPackage(base)) !== 'ready') {
      this.backdrop = undefined;
      // 按需解码的日景（阳台）：进了这个房间才加载
      if (ASSETS.find((a) => a.key === base)?.onDemand) this.ensure(display, base);
    } else if (this.backdrop?.base !== base || this.backdrop.light !== light) {
      const slot: NonNullable<typeof this.backdrop> = { base, light };
      this.backdrop = slot;
      const path = assetPath(backgroundVariant(base, light));
      void display.loadImage(path).then(
        (image) => { slot.image = image; }, // 切房间后，旧请求只会写回旧 slot
        (error) => { slot.failed = true; console.warn(path, error); },
      );
    }
    // 夜景、雨景加载失败时画日景兜底；按需解码的日景（阳台）这时才加载。切场景、回前台时 retryFailed 会再试差分图
    if (this.backdrop?.failed && ASSETS.find((a) => a.key === base)?.onDemand) this.ensure(display, base);
    return this.peekBackground(base, light);
  }

  private async loadPackage(display: IDisplay, pkg: PackageName): Promise<void> {
    this.status.set(pkg, 'loading');
    for (let attempt = 0; ; attempt++) {
      try {
        await display.loadSubpackage(pkg);
        break;
      } catch (e) {
        console.warn(`分包 ${pkg} 下载失败（第 ${attempt + 1} 次）`, e);
        const delay = RETRY_DELAYS[attempt];
        if (delay === undefined) {
          this.status.set(pkg, 'failed');
          return;
        }
        await this.sleep(delay);
      }
    }
    await this.load(display, assetsIn(pkg).filter((a) => !a.onDemand));
    this.status.set(pkg, 'ready');
  }
}
