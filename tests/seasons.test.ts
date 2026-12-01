import { afterEach, describe, expect, it } from 'vitest';
import {
  addXp, allTreasureCount, backfillSeenDays, balance, companionReport, pickNeighborNote, configureBalance, DAY_MILESTONES, isTreasureId, loadSave, nextDayMilestone, pickSeasonTreasure,
  REPORT_CLOSINGS, resetBalance, rollDay, seasonOf, SEASON_TREASURE_IDS, SEASON_TREASURES, seasonTreasureCount, seasonTreasures,
  serialize, TREASURE_IDS, TREASURES, treasureCount, treasureDef, visitHome, seededRng, type GameState, type OutingState, type Season,
} from '../src/core';
import { SEASON_TREASURE_IMAGE_IDS } from '../src/render/assetList';
import { seasonParticleKind, seasonParticles } from '../src/render/overlays/seasonParticles';
import { reportShareTitle } from '../src/render/reportCard';
import { boardShareTitle, boardTreasures } from '../src/render/treasureBoard';
import { freshState } from './helpers';

afterEach(() => resetBalance());

const DAY = 86_400_000;
/** 某年某月某日的本地中午 */
const on = (month: number, day = 15, year = 2026) => new Date(year, month - 1, day, 12).getTime();

const SEASON_OF_MONTH: Record<number, Season> = {
  1: 'winter', 2: 'winter', 3: 'spring', 4: 'spring', 5: 'spring', 6: 'summer',
  7: 'summer', 8: 'summer', 9: 'autumn', 10: 'autumn', 11: 'autumn', 12: 'winter',
};

function trip(returnAt: number, packedItem: OutingState['packedItem'] = null): OutingState {
  return { departAt: returnAt - 2 * 3_600_000, returnAt, packedItem, spot: 'garden' };
}

describe('四季与四季拾遗（PR D）', () => {
  it('按本地月份分四季：3～5 春、6～8 夏、9～11 秋、12～2 冬（月初月末都对）', () => {
    for (let m = 1; m <= 12; m++) {
      expect(seasonOf(on(m, 1))).toBe(SEASON_OF_MONTH[m]);
      expect(seasonOf(new Date(2026, m, 0, 23, 59).getTime())).toBe(SEASON_OF_MONTH[m]);
    }
  });

  it('12 件四季拾遗每季 3 件、编号和图片清单一致；常驻还是 18 件，「X / 18」不变', () => {
    expect(SEASON_TREASURES).toHaveLength(12);
    for (const s of ['spring', 'summer', 'autumn', 'winter'] as const) expect(seasonTreasures(s)).toHaveLength(3);
    expect([...SEASON_TREASURE_IMAGE_IDS]).toEqual([...SEASON_TREASURE_IDS]);
    expect(TREASURE_IDS).toHaveLength(18);
    expect(TREASURES.some((t) => t.season)).toBe(false);
    // 名字不和常驻的重复，描述都写了
    const names = [...TREASURES, ...SEASON_TREASURES].map((t) => t.name);
    expect(new Set(names).size).toBe(30);
    for (const t of SEASON_TREASURES) {
      expect(t.first.length).toBeGreaterThan(8);
      expect(t.repeat.length).toBeGreaterThan(8);
      expect(isTreasureId(t.id)).toBe(true);
      expect(treasureDef(t.id)).toBe(t);
    }
  });

  it('月份隔离：每个月出门回来，叼回的拾遗只会是当季的 3 件', () => {
    configureBalance({ outing: { seasonChance: 1 } });
    const s = freshState();
    for (let m = 1; m <= 12; m++) {
      const allowed = seasonTreasures(SEASON_OF_MONTH[m]!).map((t) => t.id);
      for (let i = 0; i < 40; i++) {
        s.home.lastVisitAt = on(m, 1 + (i % 27)) + i * 997;
        const got = pickSeasonTreasure(s, trip(s.home.lastVisitAt + 3 * 3_600_000 + i * 60_000));
        expect(allowed).toContain(got);
      }
    }
  });

  it('默认大约四分之一的外出叼回当季拾遗；篮子里放了园艺物品时大约一半', () => {
    const s = freshState();
    const rate = (packed: OutingState['packedItem']) => {
      let hit = 0;
      for (let i = 0; i < 2000; i++) {
        s.home.lastVisitAt = on(4) + i * 7_919_000;
        if (pickSeasonTreasure(s, trip(on(4, 1) + (i % 600) * 3_600_000, packed))) hit++;
      }
      return hit / 2000;
    };
    expect(rate(null)).toBeGreaterThan(0.2);
    expect(rate(null)).toBeLessThan(0.3);
    expect(rate('garden_4')).toBeGreaterThan(0.45);
    expect(rate('garden_4')).toBeLessThan(0.55);
    expect(rate('food_4')).toBeLessThan(0.3);
  });

  it('当季还没捡到的那几件更容易叼回：捡到 2 件后，第三件约占六成', () => {
    configureBalance({ outing: { seasonChance: 1 } });
    const s = freshState();
    s.home.treasures = { tr_au_maple: { count: 3, firstAt: on(10) }, tr_au_acorn: { count: 1, firstAt: on(10) } };
    let missing = 0;
    for (let i = 0; i < 2000; i++) {
      s.home.lastVisitAt = on(10) + i * 7_919_000;
      // 回来的时间都在 10 月里（600 小时以内）
      if (pickSeasonTreasure(s, trip(on(10, 1) + (i % 600) * 3_600_000)) === 'tr_au_chestnut') missing++;
    }
    expect(missing / 2000).toBeGreaterThan(0.52);
    expect(missing / 2000).toBeLessThan(0.68);
  });

  it('一季 3 个月里按每 2 天出门 1 次（约 45 次）算，200 份存档几乎都能集齐当季 3 件', () => {
    let complete = 0;
    for (let seed = 0; seed < 200; seed++) {
      const s = freshState();
      for (let i = 0; i < 45; i++) {
        s.home.lastVisitAt = on(3, 1) + i * 2 * DAY + seed * 104_729;
        const id = pickSeasonTreasure(s, trip(s.home.lastVisitAt + 3 * 3_600_000));
        if (id) s.home.treasures[id] = { count: (s.home.treasures[id]?.count ?? 0) + 1, firstAt: s.home.lastVisitAt };
      }
      if (seasonTreasureCount(s, 'spring') === 3) complete++;
    }
    expect(complete).toBeGreaterThanOrEqual(190);
  });

  it('真实外出回来：秋天能叼回秋季拾遗，记进藏宝盒、不算进常驻的 18 件；拾遗关掉时抽到的和原来完全一样', () => {
    const at = (day: number, hour: number) => new Date(2026, 10, 16 + day, hour).getTime();
    const level6 = (): GameState => {
      const s = freshState(at(0, 8));
      addXp(s.cats.xiaoju, balance().cat.levelXp[5]!);
      s.cats.xiaoju.satiety = 90;
      s.cats.xiaoju.updatedAt = at(0, 8);
      s.home.lastVisitAt = at(0, 8);
      rollDay(s, at(0, 8));
      return s;
    };
    configureBalance({ outing: { baseChance: 1, basketChance: 1, minDurationMs: 7_200_000, maxDurationMs: 10_800_000, seasonChance: 1 } });
    const s = level6();
    visitHome(s, at(0, 18), seededRng(1));
    const got = s.home.pendingArrival!.treasure;
    expect(seasonTreasures('autumn').map((t) => t.id)).toContain(got);
    expect(seasonTreasureCount(s)).toBe(1);
    expect(treasureCount(s)).toBe(0);

    // 拾遗概率为 0：和这个 PR 之前一样，叼回常驻的那件、后面的照片和口信也一样
    configureBalance({ outing: { baseChance: 1, basketChance: 1, minDurationMs: 7_200_000, maxDurationMs: 10_800_000, seasonChance: 0, seasonChanceGarden: 0 } });
    const a = level6();
    visitHome(a, at(0, 18), seededRng(1));
    configureBalance({ outing: { baseChance: 1, basketChance: 1, minDurationMs: 7_200_000, maxDurationMs: 10_800_000, seasonChance: 1 } });
    const b = level6();
    visitHome(b, at(0, 18), seededRng(1));
    expect(TREASURE_IDS).toContain(a.home.pendingArrival!.treasure);
    expect({ ...b.home.pendingArrival, treasure: null, isNewTreasure: null, count: null })
      .toEqual({ ...a.home.pendingArrival, treasure: null, isNewTreasure: null, count: null });
  });

  it('存档里的四季拾遗读档后原样保留', () => {
    const s = freshState();
    s.home.treasures = { tr_wi_bell: { count: 2, firstAt: on(1), lastAt: on(2) }, tr_ginkgo: { count: 1, firstAt: on(1) } };
    const r = loadSave(serialize(s), on(2) + DAY);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.state.home.treasures.tr_wi_bell).toEqual({ count: 2, firstAt: on(1), lastAt: on(2) });
    expect(seasonTreasureCount(r.state, 'winter')).toBe(1);
  });
});

describe('相伴两个月与相伴月报（PR D）', () => {
  const created = on(1, 1);
  const dayN = (n: number) => created + (n - 1) * DAY + 3_600_000;

  it('纪念日多了第 60 天；第 59 天不弹，第 60 天弹两个月，之后不重复弹', () => {
    expect(DAY_MILESTONES.map((m) => m.days)).toEqual([7, 30, 60, 100]);
    const s = freshState(created);
    expect(nextDayMilestone(s, dayN(59), ['day7', 'day30']).show).toBeNull();
    expect(nextDayMilestone(s, dayN(60), ['day7', 'day30'])).toEqual({ show: 'day60', seen: ['day7', 'day30', 'day60'] });
    expect(nextDayMilestone(s, dayN(61), ['day7', 'day30', 'day60']).show).toBeNull();
  });

  it('已经看过百日卡的老玩家：不倒回去补弹两个月，直接记为看过（日记里的徽章照样能看）', () => {
    const s = freshState(created);
    expect(nextDayMilestone(s, dayN(120), ['day7', 'day30', 'day100'])).toEqual({ show: null, seen: ['day7', 'day30', 'day60', 'day100'] });
    // 第 70 天才回来、只看过满月：弹两个月
    expect(nextDayMilestone(s, dayN(70), ['day7', 'day30']).show).toBe('day60');
    // 一次跨过满月、两个月、百日：只弹百日
    expect(nextDayMilestone(s, dayN(130), []).show).toBe('day100');
  });

  it('月报用存档里已有的计数：交单、两只猫的喂饭、外出（藏品叼回次数）、最常叼回的宝贝', () => {
    const s = freshState(created);
    s.orders.completedTotal = 128;
    s.cats.xiaoju.feedCount = 40;
    s.cats.xiaoju.petCount = 12;
    s.home.treasures = {
      tr_ginkgo: { count: 3, firstAt: on(1, 3), lastAt: on(1, 9) },
      tr_wi_wool: { count: 3, firstAt: on(1, 4), lastAt: on(1, 20) },
      tr_coin: { count: 1, firstAt: on(1, 5) },
    };
    const r = companionReport(s, 30);
    expect(r.title).toBe('《小橘家月报》');
    expect(r.duo).toBe(false);
    expect(r.stats.map((x) => x.value)).toEqual(['128 笔', '40 顿', '7 次', '暖红毛绒球 ×3']);
    expect(r.stats[3]!.treasure).toBe('tr_wi_wool');
    expect(r.closing).toBe(REPORT_CLOSINGS.plain);
  });

  it('雪球住进来：报头换成两只猫，喂饭、摸摸把两只加起来；摸得比喂得多时结语说呼噜声', () => {
    const s = freshState(created);
    s.cats.xueqiu = { ...s.cats.xiaoju, id: 'xueqiu', feedCount: 5, petCount: 30 };
    s.cats.xiaoju.feedCount = 10;
    s.cats.xiaoju.petCount = 1;
    const r = companionReport(s, 60);
    expect(r.title).toBe('《小橘与雪球的小家月报》');
    expect(r.stats[1]!.value).toBe('15 顿');
    // 还没出过门：第三格换成摸摸头，第四格换成日记照片
    expect(r.stats[2]).toEqual({ label: '摸摸它们的头', value: '31 次' });
    expect(r.stats[3]!.label).toBe('日记里收进的照片');
    expect(r.closing).toBe(REPORT_CLOSINGS.pets);
  });

  it('家具买得多（10 件以上）、摸得不多：结语说家具；计数坏了（负数、NaN）按 0 算', () => {
    const s = freshState(created);
    s.home.furnitureOwned = ['rug', 'plant', 'cat_bed', 'lamp', 'sofa_cover', 'wall_shelf', 'hammock', 'cardboard_box', 'window_cushion', 'scratcher'] as GameState['home']['furnitureOwned'];
    s.cats.xiaoju.feedCount = Number.NaN;
    s.cats.xiaoju.petCount = -4;
    s.orders.completedTotal = -1;
    const r = companionReport(s, 100);
    expect(r.closing).toBe(REPORT_CLOSINGS.decor);
    expect(r.stats.slice(0, 3).map((x) => x.value)).toEqual(['0 笔', '0 顿', '0 次']);
  });
});

describe('四季氛围粒子（PR D）', () => {
  const frame = { x: -20, y: -100, w: 420, h: 910 };

  it('春天白天樱花瓣、夏天夜里萤火虫、秋天白天银杏叶、冬天下雨雪花；其他时候不飘', () => {
    expect(seasonParticleKind('spring', 'day')).toBe('petal');
    expect(seasonParticleKind('summer', 'night')).toBe('firefly');
    expect(seasonParticleKind('autumn', 'day')).toBe('leaf');
    expect(seasonParticleKind('winter', 'rain')).toBe('snow');
    expect(seasonParticleKind('spring', 'night')).toBeNull();
    expect(seasonParticleKind('summer', 'day')).toBeNull();
    expect(seasonParticleKind('autumn', 'rain')).toBeNull();
    expect(seasonParticleKind('winter', 'day')).toBeNull();
  });

  it('只在客厅窗户（6 颗、裁在窗框里）和阳台（10 颗）飘，最多 12 颗；卧室、门口不飘', () => {
    for (const kind of ['petal', 'firefly', 'leaf', 'snow'] as const) {
      const living = seasonParticles('livingroom', frame, kind, 12_345)!;
      expect(living.clip).toBe(true);
      expect(living.list).toHaveLength(6);
      // 窗户在背景左上：区域不超过背景宽度的三成
      expect(living.area.x + living.area.w).toBeLessThanOrEqual(frame.x + frame.w * 0.3);
      const balcony = seasonParticles('balcony', frame, kind, 12_345)!;
      expect(balcony.list.length).toBeLessThanOrEqual(12);
      expect(seasonParticles('bedroom', frame, kind, 0)).toBeNull();
      expect(seasonParticles('entrance', frame, kind, 0)).toBeNull();
    }
    expect(seasonParticles('livingroom', frame, null, 0)).toBeNull();
  });

  it('粒子随时间移动、首尾淡入淡出，同一时刻位置固定（不存状态）', () => {
    const a = seasonParticles('balcony', frame, 'petal', 1000)!.list;
    const b = seasonParticles('balcony', frame, 'petal', 1500)!.list;
    expect(seasonParticles('balcony', frame, 'petal', 1000)!.list).toEqual(a);
    expect(a.some((p, i) => p.y !== b[i]!.y)).toBe(true);
    for (let t = 0; t < 20_000; t += 250) {
      for (const p of seasonParticles('balcony', frame, 'snow', t)!.list) {
        expect(p.alpha).toBeGreaterThanOrEqual(0);
        expect(p.alpha).toBeLessThanOrEqual(1);
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      }
    }
  });
});

describe('PR #58 审查', () => {
  it('季节拾遗和邻居口信各用各的随机数：四种组合都会出现，叼回拾遗时附口信的比例和平时一样（约 35%）', () => {
    const s = freshState();
    s.orders.completedTotal = 50; // 认识几位邻居
    const combos = { both: 0, season: 0, note: 0, none: 0 };
    for (const packed of [null, 'garden_4'] as const) {
      for (let i = 0; i < 1000; i++) {
        s.home.lastVisitAt = on(10, 1) + i * 7_919_000;
        const o = trip(on(10, 1) + (i % 600) * 3_600_000, packed);
        const season = !!pickSeasonTreasure(s, o);
        const note = !!pickNeighborNote(s, o);
        combos[season && note ? 'both' : season ? 'season' : note ? 'note' : 'none']++;
      }
    }
    for (const n of Object.values(combos)) expect(n).toBeGreaterThan(50);
    const withSeason = combos.both / (combos.both + combos.season);
    expect(withSeason).toBeGreaterThan(0.27);
    expect(withSeason).toBeLessThan(0.43);
  });

  it('晒藏宝盒按常驻 + 四季拾遗一共几件算：5 件常驻 + 1 片枫叶就是 6 件；展板里有枫叶，分享标题写 7 件', () => {
    const s = freshState();
    const at = on(10);
    for (const t of TREASURES.slice(0, 5)) s.home.treasures[t.id] = { count: 1, firstAt: at - DAY };
    s.home.treasures.tr_au_maple = { count: 1, firstAt: at };
    expect(treasureCount(s)).toBe(5);
    expect(allTreasureCount(s)).toBe(6);
    s.home.treasures[TREASURES[5]!.id] = { count: 1, firstAt: at - DAY };
    expect(boardTreasures(s).map((t) => t.id)).toContain('tr_au_maple');
    expect(boardShareTitle(s)).toBe('小橘往家里叼回了 7 件宝贝，谁也不知道它每天出门在忙什么');
  });

  it('摸摸和喂饭一样多：不选呼噜声结语，按家具数量或默认文案', () => {
    const s = freshState();
    s.cats.xiaoju.feedCount = 5;
    s.cats.xiaoju.petCount = 5;
    expect(companionReport(s, 30).closing).toBe(REPORT_CLOSINGS.plain);
    s.home.furnitureOwned = Array.from({ length: 10 }, (_, i) => `f${i}`) as GameState['home']['furnitureOwned'];
    expect(companionReport(s, 30).closing).toBe(REPORT_CLOSINGS.decor);
    s.cats.xiaoju.petCount = 6;
    expect(companionReport(s, 30).closing).toBe(REPORT_CLOSINGS.pets);
  });

  it('阳台的粒子只在右边敞开的那一块（背景宽度 70% 往右），裁在开口里，不落到室内的墙和地板上', () => {
    const frame = { x: -20, y: -100, w: 420, h: 910 };
    for (const kind of ['petal', 'firefly', 'leaf', 'snow'] as const) {
      for (let t = 0; t < 20_000; t += 500) {
        const p = seasonParticles('balcony', frame, kind, t)!;
        expect(p.clip).toBe(true);
        expect(p.area.x).toBeGreaterThanOrEqual(frame.x + frame.w * 0.7);
        expect(p.area.y + p.area.h).toBeLessThanOrEqual(frame.y + frame.h * 0.56);
        expect(p.list.length).toBeLessThanOrEqual(12);
      }
    }
  });

  it('月报分享标题：当天发写「相伴第 N 天」；过了这天回看写「回看……特刊」（数字是截至今天的累计）', () => {
    const s = freshState();
    expect(reportShareTitle(companionReport(s, 30), 30)).toBe('我和小橘相伴第 30 天，翻翻我们的小家月报');
    expect(reportShareTitle(companionReport(s, 30), 120)).toBe('回看我和小橘的相伴满月特刊');
    expect(reportShareTitle(companionReport(s, 60), 61)).toBe('回看我和小橘的相伴两个月特刊');
    s.cats.xueqiu = { ...s.cats.xiaoju, id: 'xueqiu' };
    expect(reportShareTitle(companionReport(s, 100), 120)).toBe('回看小橘、雪球和我的相伴百日特刊');
  });

  it('复审：读入已看记录时补齐比已看最高节点低的纪念日（看过百日 → 补上两个月）；新达成的不补（照旧回家时弹）', () => {
    const created = on(1, 1);
    const s = freshState(created);
    const day = (n: number) => created + (n - 1) * DAY + 3_600_000;
    expect(backfillSeenDays(s, day(120), ['day7', 'day30', 'day100'])).toEqual(['day7', 'day30', 'day60', 'day100']);
    expect(backfillSeenDays(s, day(70), ['day7', 'day30'])).toEqual(['day7', 'day30']);
    expect(backfillSeenDays(s, day(130), [])).toEqual([]);
    expect(backfillSeenDays(s, day(120), ['day7', 'day30', 'day60', 'day100'])).toEqual(['day7', 'day30', 'day60', 'day100']);
  });

  it('复审：阳台粒子区域在开口里面，不包含右上的木檐和栏杆前挂着的花盆，包含天空', () => {
    const frame = { x: 0, y: 0, w: 1000, h: 2000 };
    const area = seasonParticles('balcony', frame, 'leaf', 0)!.area;
    const at = (u: number, v: number) => ({ x: u * 1000, y: v * 2000 });
    const inArea = (p: { x: number; y: number }) => p.x >= area.x && p.x <= area.x + area.w && p.y >= area.y && p.y <= area.y + area.h;
    // 审查里落叶盖住的木檐和粉色花盆（按背景图比例），以及左边的绿萝花盆、栏杆上沿
    for (const p of [at(0.81, 0.186), at(0.9, 0.49), at(0.74, 0.43), at(0.85, 0.4), at(0.72, 0.21)]) expect(inArea(p)).toBe(false);
    expect(inArea(at(0.86, 0.3))).toBe(true);
    // 粒子半径也不伸出木檐下沿、栏杆上沿
    for (let t = 0; t < 20_000; t += 250) {
      for (const q of seasonParticles('balcony', frame, 'leaf', t)!.list) {
        if (q.alpha <= 0.01) continue;
        expect(q.y).toBeGreaterThanOrEqual(area.y - q.size);
        expect(q.y).toBeLessThanOrEqual(area.y + area.h + q.size);
      }
    }
  });
});
