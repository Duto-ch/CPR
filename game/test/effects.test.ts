import { describe, expect, it } from 'vitest';
import type { Goods } from '../src/data/schema.ts';
import { loadGameData } from '../src/domain/data.ts';
import { foldEffects } from '../src/domain/effects.ts';
import { PackGenerator } from '../src/domain/packGenerator.ts';
import { Rng } from '../src/domain/rng.ts';

const data = loadGameData();
const goods = (effect: Goods['effect'], star: Goods['star'] = 1): Goods => ({ id: `t-${effect.type}`, name: 't', star, effect });

describe('foldEffects', () => {
  it('no goods = economy defaults and the plain pack layout', () => {
    const fx = foldEffects([], data);
    expect(fx.freePacks).toBe(3);
    expect(fx.stock).toBe(5);
    expect(fx.storageSlots).toBe(8);
    expect(fx.tables).toEqual(data.packs.layout.map((id) => data.packs.tables[id]));
  });

  it('sale multipliers stack, ranges and rates take the best', () => {
    const fx = foldEffects([
      goods({ type: 'attrSaleMult', attr: 'RED', mult: 1.5 }),
      goods({ type: 'attrWeightAndSale', attr: 'RED', weight: 2, mult: 1.2 }),
      goods({ type: 'marketRange', lo: 1.0 }),
      goods({ type: 'marketRange', lo: 0.95, hi: 1.3 }),
      goods({ type: 'interestRate', total: 0.2 }),
      goods({ type: 'interestRate', total: 0.15 }),
    ], data);
    expect(fx.attrMult.RED).toBeCloseTo(1.8);
    expect(fx.attrMult.BLUE).toBe(1);
    expect(fx.attrWeight.RED).toBe(2);
    expect([fx.marketLo, fx.marketHi]).toEqual([1.0, 1.3]);
    expect(fx.interest).toBe(0.2);
  });

  it('table edits: low slots on the slot5 table, slot 7 without RR; data is not mutated', () => {
    const fx = foldEffects([goods({ type: 'lowSlotsRPlus', slots: 2 }), goods({ type: 'slot7NoRR' })], data);
    const t = data.packs.tables;
    expect(fx.tables.slice(0, 4)).toEqual([t.low, t.low, t.slot5, t.slot5]);
    expect(fx.tables[6]!.RR).toBeUndefined();
    expect(t.slot7.RR).toBe(50);
  });
});

describe('PackGenerator', () => {
  const gen = new PackGenerator(data);
  const rarity = (id: string) => data.card.get(id as never)!.rarity;

  it('each slot only draws rarities its table allows', () => {
    const fx = foldEffects([], data);
    const rng = new Rng(1);
    for (let n = 0; n < 500; n++) {
      const pack = gen.generate(false, fx, rng);
      expect(pack).toHaveLength(7);
      pack.forEach((id, i) => expect(fx.tables[i]![rarity(id)], `slot ${i + 1}`).toBeGreaterThan(0));
    }
  });

  it('god packs are SR+ throughout; the playmat makes slot 7 SR+', () => {
    const rng = new Rng(2);
    const plain = foldEffects([], data);
    const mat = foldEffects([goods({ type: 'slot7NoRR' })], data);
    for (let n = 0; n < 300; n++) {
      for (const id of gen.generate(true, plain, rng)) expect(['SR', 'SSR', 'UR', 'GR']).toContain(rarity(id));
      expect(rarity(gen.generate(false, mat, rng)[6]!)).not.toBe('RR');
    }
  });
});
