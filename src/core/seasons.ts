/**
 * 四季（长线留存开发包 PR D）：按本地真实月份分，和珍藏相册的季节照片一致
 * 3～5 月春、6～8 月夏、9～11 月秋、12～2 月冬
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_NAMES: Readonly<Record<Season, string>> = {
  spring: '春天',
  summer: '夏天',
  autumn: '秋天',
  winter: '冬天',
};

/** 每季的月份范围，写在藏宝盒「四季拾遗」的提示里 */
export const SEASON_MONTHS: Readonly<Record<Season, string>> = {
  spring: '3～5 月',
  summer: '6～8 月',
  autumn: '9～11 月',
  winter: '12～2 月',
};

export function seasonOf(at: number): Season {
  const month = new Date(at).getMonth() + 1;
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}
