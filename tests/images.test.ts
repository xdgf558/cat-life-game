import { describe, expect, it } from 'vitest';
import type { IDisplay, ImageLike } from '../src/platform/types';
import { assetsIn, packageOfFile } from '../src/render/assetList';
import { Images } from '../src/render/images';

/** 分包前 failures 次下载失败的假画面；记录加载过哪些图 */
function display(failures: Record<string, number> = {}) {
  const loaded: string[] = [];
  const calls: string[] = [];
  const d = {
    loadImage: async (path: string) => {
      loaded.push(path);
      return { width: 1, height: 1 } as unknown as ImageLike;
    },
    loadSubpackage: async (name: string) => {
      calls.push(name);
      if ((failures[name] ?? 0) > 0) {
        failures[name]!--;
        throw new Error('network');
      }
    },
  } as unknown as IDisplay;
  return { d, loaded, calls };
}

const noWait = () => Promise.resolve();

describe('主包', () => {
  it('启动封面的背景和标题（cover_bg、cover_title）最先加载，两张都好了才加载其余主包图片；进度最后到 1', async () => {
    const order: string[] = [];
    const firsts = new Set<string>();
    const d = {
      loadImage: async (path: string) => {
        order.push(`${path}:${firsts.size}`);
        if (path.includes('/cover_')) firsts.add(path);
        return { width: 1, height: 1 } as unknown as ImageLike;
      },
      loadSubpackage: async () => {},
    } as unknown as IDisplay;
    const progress: number[] = [];
    const images = new Images(noWait);
    await images.loadMain(d, (p) => progress.push(p));
    expect(order.slice(0, 2).map((o) => o.split(':')[0]).sort()).toEqual(['images/cover_bg.jpg', 'images/cover_title.png']);
    expect(order.slice(2).every((o) => o.endsWith(':2'))).toBe(true);
    expect(order).toHaveLength(assetsIn('main').length);
    expect(progress[progress.length - 1]).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });
});

describe('分包下载', () => {
  it('先 content 后 photos 依次下载，下载完成后才加载里面的图；成长立绘 growth、珍藏相册 album 默认不下载', async () => {
    const { d, calls, loaded } = display();
    const images = new Images(noWait);
    expect(images.get('furn_rug')).toBeUndefined();
    await images.loadSubpackages(d);
    expect(calls).toEqual(['content', 'photos']);
    expect(images.packageStatus('growth')).toBe('waiting');
    expect(images.packageStatus('content')).toBe('ready');
    expect(images.packageStatus('photos')).toBe('ready');
    expect(images.packageStatus('album')).toBe('waiting');
    expect(images.get('furn_rug')).toBeDefined();
    expect(images.get('photo_daily_04')).toBeDefined();
    expect(loaded.some((p) => p.startsWith('album/'))).toBe(false);
  });

  it('growth 分包要 enablePackage 后才下载：24 张成长立绘和门口的日景、篮子、18 件藏品和 12 件四季拾遗一起解码；门口的夜景雨景按需加载', async () => {
    const { d, calls, loaded } = display();
    const images = new Images(noWait);
    await images.loadSubpackages(d);
    images.enablePackage(d, 'growth');
    await images.loadSubpackages(d);
    expect(calls).toEqual(['content', 'photos', 'growth']);
    expect(loaded.filter((p) => p.startsWith('growth/'))).toHaveLength(24 + 1 + 2 + 18 + 12);
    expect(images.get('cat_adult_pet')).toBeDefined();
    expect(images.get('tr_wi_citrus')).toBeDefined();
    expect(images.get('bg_home_entrance')).toBeDefined();
    expect(images.get('tr_seashell')).toBeDefined();
    expect(loaded.some((p) => p.includes('bg_home_entrance_night') || p.includes('bg_home_entrance_rain'))).toBe(false);
  });

  it('后台正在下载时才允许下载的延后分包：这一轮结束后接着下载，不会漏掉', async () => {
    const { d, calls } = display();
    const images = new Images(noWait);
    const first = images.loadSubpackages(d);
    images.enablePackage(d, 'growth');
    await first;
    await images.loadSubpackages(d);
    expect(calls.filter((c) => c === 'growth')).toHaveLength(1);
    expect(images.packageStatus('growth')).toBe('ready');
  });

  it('随分包解码失败的图记下来，retryFailed（切换场景、回到前台）时重新加载', async () => {
    const { d, loaded } = display();
    let fail = true;
    const load = d.loadImage.bind(d);
    d.loadImage = async (path: string) => {
      if (fail && path.endsWith('cat_adult_idle.png')) {
        fail = false;
        loaded.push(path);
        throw new Error('decode');
      }
      return load(path);
    };
    const images = new Images(noWait);
    images.enablePackage(d, 'growth');
    await images.loadSubpackages(d);
    expect(images.get('cat_adult_idle')).toBeUndefined();
    images.retryFailed(d);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(images.get('cat_adult_idle')).toBeDefined();
    expect(loaded.filter((p) => p.endsWith('cat_adult_idle.png'))).toHaveLength(2);
  });

  it('解码失败后、分包还在解码其他图时就切场景：失败记录保留，分包好了之后再切场景会重试', async () => {
    const { d, loaded } = display();
    let fail = true;
    let gate: () => void = () => {};
    const slow = new Promise<void>((r) => (gate = r));
    const load = d.loadImage.bind(d);
    d.loadImage = async (path: string) => {
      if (fail && path.endsWith('cat_adult_idle.png')) {
        fail = false;
        loaded.push(path);
        throw new Error('decode');
      }
      if (path.endsWith('cat_adult_pet.png')) await slow;
      return load(path);
    };
    const images = new Images(noWait);
    images.enablePackage(d, 'growth');
    const done = images.loadSubpackages(d);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(images.packageStatus('growth')).toBe('loading');
    images.retryFailed(d); // 分包还没好：这次不能重试，但不能把记录丢掉
    gate();
    await done;
    expect(images.get('cat_adult_idle')).toBeUndefined();
    images.retryFailed(d);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(images.get('cat_adult_idle')).toBeDefined();
    expect(loaded.filter((p) => p.endsWith('cat_adult_idle.png'))).toHaveLength(2);
  });

  it('珍藏相册开放后才下载 album；下载完不一次解码 36 张，打开哪张加载哪张', async () => {
    const { d, calls, loaded } = display();
    const images = new Images(noWait);
    await images.loadSubpackages(d);
    images.enablePackage(d, 'album');
    images.enablePackage(d, 'album');
    await images.loadSubpackages(d);
    expect(calls.filter((c) => c === 'album')).toHaveLength(1);
    expect(images.packageStatus('album')).toBe('ready');
    expect(loaded.filter((p) => p.startsWith('album/'))).toEqual([]);
    expect(images.ensure(d, 'photo_dream_06')).toBeUndefined();
    await Promise.resolve();
    await Promise.resolve();
    expect(images.ensure(d, 'photo_dream_06')).toBeDefined();
    expect(loaded.filter((p) => p.startsWith('album/'))).toEqual(['album/images/photo_dream_06.jpg']);
  });

  it('album 还没下载时打开珍藏照片：先排队下载分包，下载好之后再加载这张', async () => {
    const { d, calls } = display();
    const images = new Images(noWait);
    expect(images.ensure(d, 'photo_cozy_01')).toBeUndefined();
    await images.loadSubpackages(d);
    expect(calls).toContain('album');
    images.ensure(d, 'photo_cozy_01');
    await Promise.resolve();
    await Promise.resolve();
    expect(images.get('photo_cozy_01')).toBeDefined();
  });

  it('单张珍藏照片加载失败：同一次不反复重试，切换场景（retryFailed）后会再试', async () => {
    let fail = true;
    const tries: string[] = [];
    const d = {
      loadImage: async (path: string) => {
        tries.push(path);
        if (fail && path.includes('photo_season_02')) throw new Error('decode');
        return { width: 1, height: 1 } as unknown as ImageLike;
      },
      loadSubpackage: async () => {},
    } as unknown as IDisplay;
    const images = new Images(noWait);
    images.enablePackage(d, 'album');
    await images.loadSubpackages(d);
    const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
    const warn = console.warn;
    console.warn = () => {};
    try {
      images.ensure(d, 'photo_season_02');
      await flush();
      images.ensure(d, 'photo_season_02');
      await flush();
      expect(tries.filter((p) => p.includes('photo_season_02'))).toHaveLength(1);
      expect(images.get('photo_season_02')).toBeUndefined();
      fail = false;
      images.retryFailed(d);
      images.ensure(d, 'photo_season_02');
      await flush();
      expect(images.get('photo_season_02')).toBeDefined();
    } finally {
      console.warn = warn;
    }
  });

  it('下载失败会重试，重试几次后成功', async () => {
    const { d, calls } = display({ content: 2 });
    const images = new Images(noWait);
    await images.loadSubpackages(d);
    expect(calls.filter((c) => c === 'content')).toHaveLength(3);
    expect(images.packageStatus('content')).toBe('ready');
  });

  it('一直失败就标记 failed，不影响下一个分包；之后 retryFailed 能补上', async () => {
    const { d, calls } = display({ content: 4 });
    const images = new Images(noWait);
    await images.loadSubpackages(d);
    expect(images.packageStatus('content')).toBe('failed');
    expect(images.packageStatus('photos')).toBe('ready');
    expect(images.get('furn_rug')).toBeUndefined();

    images.retryFailed(d);
    await images.loadSubpackages(d);
    expect(images.packageStatus('content')).toBe('ready');
    expect(images.get('furn_rug')).toBeDefined();
    // 已经好了的 photos 不会再下一次
    expect(calls.filter((c) => c === 'photos')).toHaveLength(1);
  });

  it('主包只加载主包的图', async () => {
    const { d, loaded } = display();
    await new Images(noWait).loadMain(d, () => {});
    expect(loaded).toHaveLength(assetsIn('main').length);
    expect(loaded.every((p) => p.startsWith('images/'))).toBe(true);
  });
});

describe('场景差分解码', () => {
  it('六张差分不预解码；快速换房时旧请求不会替换新背景', async () => {
    const { d, loaded } = display();
    const images = new Images(noWait);
    await images.loadMain(d, () => {});
    await images.loadSubpackages(d);
    expect(loaded.some((p) => /_(night|rain)\.jpg$/.test(p))).toBe(false);
    const pending: ((img: ImageLike) => void)[] = [];
    d.loadImage = () => new Promise((resolve) => pending.push(resolve));
    const room = () => images.getBackground(d, 'bg_home_bedroom', 'night');
    expect(images.getBackground(d, 'bg_workshop', 'rain')).toBe(images.get('bg_workshop'));
    expect(room()).toBe(images.get('bg_home_bedroom'));
    expect(room()).toBe(images.get('bg_home_bedroom'));
    expect(pending).toHaveLength(2);
    const bedroom = { width: 750, height: 1625 } as ImageLike;
    pending[1]!(bedroom);
    await Promise.resolve();
    pending[0]!({} as ImageLike);
    await Promise.resolve();
    expect(room()).toBe(bedroom);
    expect(images.getBackground(d, 'bg_home_bedroom', 'day')).toBe(images.get('bg_home_bedroom'));
  });

  it('解码失败时继续显示日景，不逐帧重试；重新进入场景后能恢复', async () => {
    const { d } = display();
    const images = new Images(noWait);
    await images.loadMain(d, () => {});
    await images.loadSubpackages(d);
    const day = images.get('bg_home_livingroom');
    const rain = { width: 750, height: 1625 } as ImageLike;
    let tries = 0;
    d.loadImage = async () => {
      if (++tries === 1) throw Error('decode');
      return rain;
    };
    const draw = () => images.getBackground(d, 'bg_home_livingroom', 'rain');
    expect(draw()).toBe(day);
    await Promise.resolve();
    expect(draw()).toBe(day);
    expect(tries).toBe(1);
    images.retryFailed(d);
    expect(draw()).toBe(day);
    await Promise.resolve();
    expect(draw()).toBe(rain);
  });
});

describe('阳台：日景按需解码，夜景失败时用日景兜底（PR #51 复审）', () => {
  it('themes 已下载、日景没解码：夜里第一次进阳台夜景加载失败，接着加载日景画出来，不一直显示占位；回前台再试夜景', async () => {
    const { d } = display();
    const images = new Images(noWait);
    await images.loadMain(d, () => {});
    images.enablePackage(d, 'themes');
    await images.loadSubpackages(d);
    expect(images.packageStatus('themes')).toBe('ready');
    expect(images.get('bg_home_balcony')).toBeUndefined();
    const day = { width: 750, height: 1625, tag: 'day' } as unknown as ImageLike;
    const night = { width: 750, height: 1625, tag: 'night' } as unknown as ImageLike;
    let nightFails = 1;
    const asked: string[] = [];
    d.loadImage = async (path: string) => {
      asked.push(path);
      if (path.endsWith('bg_home_balcony_night.jpg') && nightFails-- > 0) throw Error('decode');
      return path.endsWith('_night.jpg') ? night : day;
    };
    const draw = () => images.getBackground(d, 'bg_home_balcony', 'night');
    expect(draw()).toBeUndefined();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    draw();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(draw()).toBe(day);
    expect(asked).toEqual(['themes/images/bg_home_balcony_night.jpg', 'themes/images/bg_home_balcony.jpg']);
    images.retryFailed(d);
    draw();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(draw()).toBe(night);
  });
});

describe('其他分包下载期间请求重试', () => {
  it('content 重试用完后、photos 还在下载时切换场景：photos 下完后自动再试 content', async () => {
    let contentFails = 4; // 用完全部重试
    let releasePhotos: () => void = () => {};
    const photosGate = new Promise<void>((r) => (releasePhotos = r));
    let photosStarted: () => void = () => {};
    const photosStartedP = new Promise<void>((r) => (photosStarted = r));
    const calls: string[] = [];
    const d = {
      loadImage: async () => ({ width: 1, height: 1 }) as unknown as ImageLike,
      loadSubpackage: async (name: string) => {
        calls.push(name);
        if (name === 'content' && contentFails-- > 0) throw new Error('network');
        if (name === 'photos') {
          photosStarted();
          await photosGate;
        }
      },
    } as unknown as IDisplay;
    const images = new Images(() => Promise.resolve());

    const done = images.loadSubpackages(d);
    await photosStartedP;
    expect(images.packageStatus('content')).toBe('failed');
    images.retryFailed(d); // 切换场景：这时 photos 还在下载
    releasePhotos();
    await done;

    expect(images.packageStatus('content')).toBe('ready');
    expect(images.packageStatus('photos')).toBe('ready');
    expect(calls.filter((c) => c === 'content')).toHaveLength(5);
    expect(calls.filter((c) => c === 'photos')).toHaveLength(1);
  });
});

describe('构建统计体积时判断文件属于哪个包', () => {
  it('斜杠和 Windows 的反斜杠路径都能分对', () => {
    expect(packageOfFile('content/images/furn_rug.png')).toBe('content');
    expect(packageOfFile('content\\images\\furn_rug.png')).toBe('content');
    expect(packageOfFile('photos\\images\\photo_daily_01.jpg')).toBe('photos');
    expect(packageOfFile('content\\game.js')).toBe('content');
    expect(packageOfFile('images\\bg_workshop.jpg')).toBe('main');
    expect(packageOfFile('game.js')).toBe('main');
  });
});
