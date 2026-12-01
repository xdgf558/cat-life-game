import { describe, expect, it } from 'vitest';
import { ALBUM, EXTRA_PHOTOS, FESTIVAL_PHOTOS, FESTIVAL_TREASURES, FESTIVALS, FURNITURE, PHOTOS } from '../src/core';
import {
  ALBUM_PHOTO_IDS, ASSETS, assetPath, assetsIn, EXTRA_PHOTO_IDS, FESTIVAL_FURNITURE_IDS, FESTIVAL_PHOTO_IDS, FESTIVAL_TREASURE_IMAGE_IDS, FURNITURE_IDS, PHOTO_IDS, THEME_FURNITURE_IDS,
} from '../src/render/assetList';
import { FURNITURE_SPOTS } from '../src/render/furniture';
import { MUSIC_FILES, SOUNDS } from '../src/platform/audioAssets';

declare global {
  interface ImportMeta {
    /** 不加载文件内容，只列出匹配的路径 */
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}

/** art/raw/ 下的所有原图，键形如 ../art/raw/items/item_cloth_1.png */
const RAW = new Set(Object.keys(import.meta.glob('../art/raw/**/*.png')));
const AUDIO = new Set(Object.keys(import.meta.glob('../audio/*.{m4a,wav}')));

/** 新手前三分钟（工作台、客厅、拍照、日记）要用到的图，必须在主包 */
const TUTORIAL = [
  'bg_workshop', 'bg_home_livingroom', 'gen_toybox', 'item_cloth_1', 'item_cloth_2', 'item_cloth_3',
  'cat_idle', 'cat_play', 'cat_happy', 'photo_toy_01',
  'ui_energy', 'ui_coin', 'ui_home', 'ui_heart', 'ui_diary',
];

describe('分包', () => {
  it('新手前三分钟用到的图都在主包', () => {
    const main = new Set(assetsIn('main').map((a) => a.key));
    for (const key of TUTORIAL) expect(main.has(key), key).toBe(true);
  });

  it('照片清单和 core/content.ts 的 36 张照片一致；除了「抱住小布球」都在照片分包', () => {
    expect([...PHOTO_IDS].sort()).toEqual(PHOTOS.map((p) => p.id).sort());
    for (const id of PHOTO_IDS) {
      const a = ASSETS.find((x) => x.key === id);
      expect(a?.pkg, id).toBe(id === 'photo_toy_01' ? 'main' : 'photos');
    }
  });

  it('珍藏相册 36 张和 core/album.ts 一致，都在 album 分包', () => {
    expect([...ALBUM_PHOTO_IDS].sort()).toEqual(ALBUM.map((p) => p.id).sort());
    // 「雪球与小橘」18 张：在 second_cat 分包，看到哪张加载哪张
    expect([...EXTRA_PHOTO_IDS].sort()).toEqual(EXTRA_PHOTOS.map((p) => p.id).sort());
    for (const id of EXTRA_PHOTO_IDS) expect(ASSETS.find((x) => x.key === id), id).toMatchObject({ pkg: 'second_cat', onDemand: true });
    for (const id of ALBUM_PHOTO_IDS) expect(ASSETS.find((x) => x.key === id)?.pkg, id).toBe('album');
  });

  it('分包里的图放在分包目录下，主包的图在根目录', () => {
    for (const a of ASSETS) {
      const path = assetPath(a);
      if (a.pkg === 'main') expect(path.startsWith('images/'), path).toBe(true);
      else expect(path.startsWith(`${a.pkg}/images/`), path).toBe(true);
    }
  });
});

describe('资源清单', () => {
  it('音乐分包和主包的音效均有本地文件', () => {
    for (const path of [...MUSIC_FILES, ...Object.values(SOUNDS)]) {
      expect(AUDIO.has(`../audio/${path.split('/').pop()}`), path).toBe(true);
    }
    expect(MUSIC_FILES.every((p) => p.startsWith('music/'))).toBe(true);
    expect(Object.values(SOUNDS).every((p) => p.startsWith('audio/'))).toBe(true);
  });
  it('assetList 里的家具编号和 core/content.ts 一致（日常家具在 content 分包，主题家具在 themes 分包）', () => {
    expect([...FURNITURE_IDS].sort()).toEqual(FURNITURE.filter((f) => !f.theme && !f.festival).map((f) => f.id).sort());
    expect([...THEME_FURNITURE_IDS].sort()).toEqual(FURNITURE.filter((f) => f.theme).map((f) => f.id).sort());
    expect([...FESTIVAL_FURNITURE_IDS].sort()).toEqual(FURNITURE.filter((f) => f.festival).map((f) => f.id).sort());
  });

  it('节日限定的图：家具、藏品、入口图标在 content 分包（1 级也能参加），照片在 photos 分包，和 core 一致', () => {
    const pkg = (key: string) => ASSETS.find((a) => a.key === key)?.pkg;
    for (const id of FESTIVAL_FURNITURE_IDS) expect(pkg(`furn_${id}`), id).toBe('content');
    expect([...FESTIVAL_TREASURE_IMAGE_IDS]).toEqual(FESTIVAL_TREASURES.map((t) => t.id));
    for (const id of FESTIVAL_TREASURE_IMAGE_IDS) expect(pkg(id), id).toBe('content');
    expect([...FESTIVAL_PHOTO_IDS]).toEqual(FESTIVAL_PHOTOS.map((p) => p.id));
    for (const id of FESTIVAL_PHOTO_IDS) expect(pkg(id), id).toBe('photos');
    for (const f of FESTIVALS) expect(pkg(f.icon), f.icon).toBe('content');
  });

  it('每件家具都有摆放位置和图片', () => {
    const keys = new Set(ASSETS.map((a) => a.key));
    for (const f of FURNITURE) {
      expect(FURNITURE_SPOTS[f.id], f.id).toBeDefined();
      expect(keys.has(`furn_${f.id}`), f.id).toBe(true);
    }
  });

  it('清单里的原图都在 art/raw/ 里，编号不重复', () => {
    expect(RAW.size).toBeGreaterThan(90);
    for (const a of ASSETS) expect(RAW.has(`../art/raw/${a.src}`), a.src).toBe(true);
    expect(new Set(ASSETS.map((a) => a.key)).size).toBe(ASSETS.length);
  });

  it('定稿都进入构建（含少年猫、大橘的成长立绘），只有绘画参考和后续广告图标不打包', () => {
    const packaged = new Set(ASSETS.map((a) => `../art/raw/${a.src}`));
    const growth = /^\.\.\/art\/raw\/cat\/cat_(junior|adult)_/;
    expect([...RAW].filter((p) => !packaged.has(p)).sort()).toEqual([
      '../art/raw/cat/cat_reference.png', '../art/raw/cat/cat_xueqiu_reference.png', '../art/raw/ui/ui_ad_tv.png',
    ]);
    const poses = ['idle', 'happy', 'hungry', 'sleep', 'pet', 'play', 'eat', 'walk', 'walk_1', 'walk_2', 'walk_3', 'walk_4'];
    expect([...RAW].filter((p) => growth.test(p)).sort()).toEqual(
      ['adult', 'junior'].flatMap((stage) => poses.map((pose) => `../art/raw/cat/cat_${stage}_${pose}.png`)).sort(),
    );
  });
});
