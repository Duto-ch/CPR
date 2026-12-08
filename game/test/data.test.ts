import { describe, expect, it } from 'vitest';
import { loadGameData, matches, RARITIES } from '../src/domain/data.ts';

const data = loadGameData();
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('data integrity', () => {
  it('스타터팩: 120 unique cards with the GDD rarity spread', () => {
    expect(data.cards).toHaveLength(120);
    expect(new Set(data.cards.map((c) => c.id)).size).toBe(120);
    const counts = Object.fromEntries(RARITIES.map((r) => [r, data.byRarity[r].length]));
    expect(counts).toEqual({ C: 39, U: 30, R: 18, RR: 12, SR: 9, SSR: 6, UR: 3, GR: 3 });
    const chars = new Set(data.characters.map((c) => c.id));
    for (const c of data.cards) expect(chars.has(c.char), c.id).toBe(true);
  });

  it('58 combos, every slot fillable by some card', () => {
    expect(data.combos).toHaveLength(58);
    expect(new Set(data.combos.map((c) => c.id)).size).toBe(58);
    for (const combo of data.combos) {
      combo.slots.forEach((req, i) => expect(data.cards.some((c) => matches(req, c)), `${combo.id}[${i}]`).toBe(true));
    }
  });

  it('36 goods with unique ids and 1-4 stars', () => {
    expect(data.goods).toHaveLength(36);
    expect(new Set(data.goods.map((g) => g.id)).size).toBe(36);
    for (const g of data.goods) expect([1, 2, 3, 4]).toContain(g.star);
  });

  it('every odds table sums to 100', () => {
    for (const [id, t] of Object.entries(data.packs.tables)) expect(sum(Object.values(t)), id).toBeCloseTo(100, 9);
    expect(data.packs.layout).toHaveLength(7);
    expect(data.packs.godLayout).toHaveLength(7);
  });

  it('QSA: 10 grades summing to 100%, EV x2.255 (GDD rounds to 2.26), grade 5 = x1', () => {
    const g = data.grading.grades;
    expect(g.map((x) => x.grade)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(sum(g.map((x) => x.pct))).toBeCloseTo(100, 9);
    expect(sum(g.map((x) => (x.pct / 100) * x.mult))).toBeCloseTo(2.255, 9);
    expect(g.find((x) => x.grade === 5)!.mult).toBe(1);
  });

  it('25 quotas from $20 to $1T, strictly rising', () => {
    const q = data.economy.quotas;
    expect(q).toHaveLength(25);
    expect(q[0]).toBe(20);
    expect(q[24]).toBe(1e12);
    for (let i = 1; i < q.length; i++) expect(q[i]!).toBeGreaterThan(q[i - 1]!);
  });
});
