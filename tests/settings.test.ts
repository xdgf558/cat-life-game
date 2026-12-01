import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES, RELEASE_NOTES_KEPT } from '../src/render/changelog';

describe('版本说明的数据（src/render/changelog.ts）', () => {
  it('只保留最近 2 次，新的在前；日期写成 2026.11.24', () => {
    expect(RELEASE_NOTES_KEPT).toBe(2);
    expect(RELEASE_NOTES.length).toBeGreaterThan(0);
    expect(RELEASE_NOTES.length).toBeLessThanOrEqual(RELEASE_NOTES_KEPT);
    for (const n of RELEASE_NOTES) expect(n.date).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
    const dates = RELEASE_NOTES.map((n) => n.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('每次 1～6 条，每条 28 字以内', () => {
    for (const n of RELEASE_NOTES) {
      expect(n.items.length).toBeGreaterThanOrEqual(1);
      expect(n.items.length).toBeLessThanOrEqual(6);
      for (const item of n.items) expect([...item].length, item).toBeLessThanOrEqual(28);
    }
  });
});
