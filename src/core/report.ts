import { PRIMARY_CAT, SECOND_CAT } from './content';
import { photoProgress } from './home';
import { CARRIED_TREASURES, treasureTimes, type TreasureId } from './outing';
import type { GameState } from './state';

/**
 * 相伴月报（长线留存开发包 PR D）：满月（30）/ 100 天纪念卡上的「看看这个月」展开页，60 天进家时直接弹。
 * 全部从存档里已有的计数算，不联网、不新增存档字段：
 * 交单数、两只猫的喂饭 / 摸摸次数、藏品叼回次数（每次出门回来必定叼回 1 件，所以就是外出次数）
 */

export interface ReportStat {
  /** 小字说明，例如「一起完成的手工订单」 */
  label: string;
  /** 大字数值，例如「128 笔」 */
  value: string;
  /** 最常叼回的宝贝：画它的图 */
  treasure?: TreasureId;
}

export interface CompanionReport {
  days: number;
  /** 雪球住进来了：报头写「小橘与雪球的小家月报」 */
  duo: boolean;
  title: string;
  stats: ReportStat[];
  closing: string;
}

export const REPORT_CLOSINGS = {
  pets: '“你总记得停下来摸摸它们的头，家里每天都响着呼噜声。”',
  decor: '“每一件家具摆在哪里，它们其实都默默记住了。”',
  plain: '“平平淡淡的日子里，谢谢你一直推开这扇亮灯的门。”',
} as const;

/** 买了这么多件家具算「装修多」 */
const DECOR_MANY = 10;

/** 最常叼回的宝贝：次数最多的；一样多时选最近叼回的 */
function topTreasure(state: GameState): { id: TreasureId; name: string; count: number } | null {
  let best: { id: TreasureId; name: string; count: number; at: number } | null = null;
  // 只算小橘自己叼回来的（节日限定是街坊送的）
  for (const t of CARRIED_TREASURES) {
    const count = treasureTimes(state, t.id);
    if (count <= 0) continue;
    const rec = state.home.treasures[t.id]!;
    const at = Number(rec.lastAt ?? rec.firstAt) || 0;
    if (!best || count > best.count || (count === best.count && at > best.at)) best = { id: t.id, name: t.name, count, at };
  }
  return best && { id: best.id, name: best.name, count: best.count };
}

export function companionReport(state: GameState, days: number): CompanionReport {
  const cats = [state.cats[PRIMARY_CAT], state.cats[SECOND_CAT]].filter((c) => !!c);
  const sum = (f: (c: (typeof cats)[number]) => number) => cats.reduce((a, c) => a + Math.max(0, Math.floor(f(c) || 0)), 0);
  const feeds = sum((c) => c.feedCount);
  const pets = sum((c) => c.petCount);
  const outings = CARRIED_TREASURES.reduce((a, t) => a + treasureTimes(state, t.id), 0);
  const top = topTreasure(state);
  const duo = !!state.cats[SECOND_CAT];
  const stats: ReportStat[] = [
    { label: '一起完成的手工订单', value: `${Math.max(0, state.orders.completedTotal)} 笔` },
    { label: '亲手准备的猫饭', value: `${feeds} 顿` },
    // 还没出过门（6 级前）：换成摸摸头的次数；还没叼回过宝贝：换成日记照片
    outings > 0 ? { label: '小橘自己溜出门巡逻', value: `${outings} 次` } : { label: '摸摸它们的头', value: `${pets} 次` },
    top ? { label: '最常叼回来的宝贝', value: `${top.name} ×${top.count}`, treasure: top.id }
      : { label: '日记里收进的照片', value: `${photoProgress(state).got} 张` },
  ];
  // 摸得比喂得多（严格多于，一样多时看家具）才说呼噜声（PR #58 审查）
  const closing = pets > 0 && pets > feeds ? REPORT_CLOSINGS.pets
    : state.home.furnitureOwned.length >= DECOR_MANY ? REPORT_CLOSINGS.decor
      : REPORT_CLOSINGS.plain;
  return { days, duo, title: duo ? '《小橘与雪球的小家月报》' : '《小橘家月报》', stats, closing };
}
