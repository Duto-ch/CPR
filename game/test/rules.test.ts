import { describe, expect, it } from 'vitest';
import type { CardId } from '../src/data/schema.ts';
import { ComboBook } from '../src/domain/comboBook.ts';
import { loadGameData } from '../src/domain/data.ts';
import { foldEffects } from '../src/domain/effects.ts';
import { EventBus } from '../src/domain/events.ts';
import { Market } from '../src/domain/market.ts';
import { PriceCalculator } from '../src/domain/price.ts';
import { Profile } from '../src/domain/profile.ts';
import { StageController } from '../src/domain/stageController.ts';

const data = loadGameData();
const card = (id: string) => data.card.get(id as CardId)!;

function game(opts: { tutorialDone?: boolean; stage?: number; money?: number; seed?: number } = {}) {
  const profile = new Profile();
  profile.gradingTutorialDone = opts.tutorialDone ?? false;
  const c = new StageController(data, profile, new EventBus(), opts.seed ?? 1);
  if (opts.stage) c.run.stage = opts.stage;
  if (opts.money !== undefined) c.run.money = opts.money;
  return { c, r: c.run, profile };
}
const hold = (c: StageController, id = 'ST-001') => { c.run.hand = [{ card: id as CardId, isNew: false }]; };

describe('shelf and settlement', () => {
  it('pack price climbs x1.5 per pack bought; stock runs out after 5', () => {
    const { c, r } = game({ money: 1e6 });
    r.shelf.freeLeft = 0;
    const prices: number[] = [];
    while (c.canBuyPack) { prices.push(c.packPrice); c.buyPack(); r.hand = []; }
    expect(prices).toEqual([5, 7.5, 11.25, 16.875, 25.3125]);
  });

  it('settling pays the quota, adds interest on the rest, and pays tickets per unbought pack', () => {
    const { c, r } = game({ money: 100 });
    c.settle();
    expect(r.money).toBeCloseTo((100 - 20) * 1.1);
    expect(r.tickets).toBe(1 + 5);
    expect(r.stage).toBe(2);
  });

  it('the merchant opens after stage 3 with 4 offers', () => {
    const { c, r } = game({ stage: 3, money: 1e6 });
    c.settle();
    expect(r.status).toBe('merchant');
    expect(r.offer).toHaveLength(4);
    c.leaveMerchant();
    expect([r.status, r.stage]).toEqual(['playing', 4]);
  });

  it('a run ends when the quota can no longer be reached', () => {
    const { c, r, profile } = game({ stage: 2, money: 0 });
    r.shelf.freeLeft = 0;
    hold(c);
    c.sell();
    expect(r.status).toBe('gameOver');
    expect([profile.runsPlayed, profile.bestStage]).toEqual([1, 1]);
  });

  it('paying the $1T quota at stage 25 clears the run', () => {
    const { c, r, profile } = game({ stage: 25, money: 2e12 });
    c.settle();
    expect(r.status).toBe('cleared');
    expect([profile.clears, profile.bestStage]).toEqual([1, 25]);
  });
});

describe('QSA', () => {
  it('first run: closed until stage 4, the tutorial submission is free and unlocks stage 1 for later runs', () => {
    const { c, r, profile } = game({ money: 1000 });
    expect(c.gradingOpen).toBe(false);
    r.stage = 4;
    expect(c.tutorialPending).toBe(true);
    hold(c);
    expect(c.submitGrading(c.store())).toBe(0);
    expect(profile.gradingTutorialDone).toBe(true);
    expect(c.tutorialPending).toBe(false);
    hold(c);
    const i = c.store();
    const price = c.quote(i).total;
    expect(c.submitGrading(i)).toBeCloseTo(0.2 * price);
    expect(game({ tutorialDone: true }).c.gradingOpen).toBe(true);
  });

  it('a run that never reaches stage 4 keeps it locked', () => {
    const { c, profile } = game({ stage: 3, money: 0 });
    c.run.shelf.freeLeft = 0;
    hold(c);
    c.sell(); // game over at stage 3
    expect(profile.gradingTutorialDone).toBe(false);
    expect(new StageController(data, profile, new EventBus(), 2).gradingOpen).toBe(false);
  });

  it('no grading at stage 25', () => {
    expect(game({ tutorialDone: true, stage: 24 }).c.gradingOpen).toBe(true);
    expect(game({ tutorialDone: true, stage: 25 }).c.gradingOpen).toBe(false);
  });

  it('the slab arrives at the next stage start; it sells with its grade but never registers', () => {
    const { c, r } = game({ tutorialDone: true, money: 1000 });
    hold(c, 'ST-001');
    c.submitGrading(c.store());
    expect(() => c.sell(0)).toThrow(/QSA/);
    c.settle();
    const slab = r.binder.item(0);
    expect(slab.state).toBe('slab');
    if (slab.state !== 'slab') return;
    expect(c.openSlots(0)).toEqual([]);
    expect(() => c.register('album-R0', 0, 0)).toThrow();
    const p = c.quote(0);
    expect(p.total).toBeCloseTo(card('ST-001').price * r.market.quote('ST-001' as CardId) * slab.grade.mult);
    c.sell(0);
    expect(r.binder.storage).toHaveLength(0);
  });

  it('storage holds 8 cards (stored or out at QSA)', () => {
    const { c } = game();
    for (let i = 0; i < 8; i++) { hold(c); c.store(); }
    hold(c);
    expect(() => c.store()).toThrow();
  });
});

describe('combos and prices', () => {
  const fx = foldEffects([], data);

  it('registration is permanent and a slot takes one card', () => {
    const book = new ComboBook(data.combos);
    book.register(card('ST-001'), 'album-R0', 0, fx, 0.6);
    expect(() => book.register(card('ST-001'), 'album-R0', 0, fx, 0.6)).toThrow();
    expect(book.openSlotsFor(card('ST-001')).some((s) => s.state.def.id === 'album-R0')).toBe(false);
  });

  it('a complete combo multiplies its cards, and each sale raises mastery by base x growth', () => {
    const book = new ComboBook(data.combos);
    const ids = ['ST-001', 'ST-002', 'ST-003', 'ST-004'];
    const done = ids.map((id, slot) => book.register(card(id), 'album-R0', slot, fx, 0.6));
    expect(done).toEqual([false, false, false, true]);
    expect(book.completedCount).toBe(1);
    const prices = new PriceCalculator();
    const market = new Market(); // not rolled: every quote is x1
    const ctx = { market, book, fx, isNew: false };
    const base = book.get('album-R0').def.baseMult;
    expect(prices.price(card('ST-001'), ctx).total).toBeCloseTo(card('ST-001').price * base);
    book.recordSale('ST-001' as CardId, fx, 0.6);
    expect(prices.price(card('ST-002'), ctx).total).toBeCloseTo(card('ST-002').price * base * 1.6);
    expect(prices.price(card('ST-005'), ctx).steps.map((s) => s.label)).toEqual(['시세']);
  });

  it('the market re-rolls every stage', () => {
    const { c, r } = game({ money: 1000 });
    const before = data.cards.map((x) => r.market.quote(x.id));
    c.settle();
    const after = data.cards.map((x) => r.market.quote(x.id));
    expect(after.filter((v, i) => v !== before[i]).length).toBeGreaterThan(100);
    for (const v of after) expect(v >= 0.9 && v <= 1.1).toBe(true);
  });
});

describe('determinism', () => {
  it('the same seed deals the same packs', () => {
    const deal = (seed: number) => { const { c, r } = game({ seed }); c.openPack(); return r.hand.map((h) => h.card); };
    expect(deal(42)).toEqual(deal(42));
    expect(deal(42)).not.toEqual(deal(43));
  });
});
