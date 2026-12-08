import type { Goods } from '../data/schema.ts';
import type { OpenSlot } from '../domain/comboBook.ts';
import type { GameData } from '../domain/data.ts';
import type { StageController } from '../domain/stageController.ts';

/** Same policy as the Python balance sim (design/balance_sim.py v0.7). */
export interface BotOptions {
  skilled: boolean;          // false: sells everything, never registers or grades
  grading: boolean;          // skilled only
  reserve: number;           // keeps selling until money >= quota x (1 + reserve)
  buyFrac: number;           // optional pack only if it costs <= this share of the surplus
  gradeMin: number;          // grades cards worth >= this share of the quota
  gradeReserve: number;      // ...only with this much spare cash above the quota
}

export const SKILLED: BotOptions = { skilled: true, grading: true, reserve: 0.5, buyFrac: 0.3, gradeMin: 0.02, gradeReserve: 0.5 };
export const NAIVE: BotOptions = { ...SKILLED, skilled: false, grading: false };

const SALE_EFFECTS = new Set(['attrSaleMult', 'raritySaleMult', 'allSaleMult', 'perComboSaleBonus',
  'masteryGrowthMult', 'comboBaseAdd', 'masteryOnComplete']);

export function playRun(c: StageController, data: GameData, o: BotOptions): void {
  const r = c.run;
  while (r.status === 'playing' || r.status === 'merchant') {
    if (r.status === 'merchant') shop(c, data);
    else playStage(c, data, o);
  }
}

function playStage(c: StageController, data: GameData, o: BotOptions): void {
  const r = c.run;
  const stage = r.stage;
  for (let i = r.binder.storage.length - 1; i >= 0; i--) if (r.binder.item(i).state === 'slab') c.sell(i);
  let packEv = 0; // running estimate of one pack's sale value this stage
  while (r.status === 'playing' && r.stage === stage) {
    if (r.shelf.freeLeft > 0) c.openPack();
    else {
      if (!c.canBuyPack) break;
      if (r.money >= c.quota && c.packPrice > o.buyFrac * (r.money - c.quota)) break;
      c.buyPack();
    }
    const before = r.money;
    while (r.hand.length && r.status === 'playing') playCard(c, data, o, packEv);
    const gain = r.money - before;
    packEv = packEv === 0 ? gain : 0.7 * packEv + 0.3 * gain;
  }
  if (c.canSettle) c.settle();
  else if (r.status === 'playing') throw new Error(`bot stuck at stage ${stage}`); // the domain should have ended the run
}

function playCard(c: StageController, data: GameData, o: BotOptions, packEv: number): void {
  const r = c.run;
  const gap = c.quota * (1 + o.reserve) - r.money;
  const slots = o.skilled ? c.openSlots() : [];
  if (slots.length && (gap <= 0 || r.shelf.freeLeft * packEv >= 1.5 * gap)) {
    const best = slots.reduce((a, b) => (score(b) > score(a) ? b : a));
    c.register(best.state.def.id, best.slot);
    return;
  }
  if (o.skilled && o.grading && c.gradingOpen) {
    if (c.tutorialPending) return void c.submitGrading(c.store());
    const v = c.quote().total;
    if (r.binder.hasRoom(c.fx.storageSlots) && v >= o.gradeMin * c.quota
      && r.money - data.grading.feeRate * v >= c.quota * (1 + o.gradeReserve)) {
      c.submitGrading(c.store());
      return;
    }
  }
  c.sell();
}

const score = (s: OpenSlot) => s.state.def.baseMult / s.state.emptySlots;

function shop(c: StageController, data: GameData): void {
  const r = c.run;
  const counts = { RED: 0, GREEN: 0, BLUE: 0 };
  for (const id of r.binder.book.activeCards()) counts[data.card.get(id)!.attr]++;
  const max = Math.max(counts.RED, counts.GREEN, counts.BLUE);
  const value = (g: Goods) => {
    const e = g.effect;
    let s = g.star * 10 + (SALE_EFFECTS.has(e.type) ? 3 : 0) - (e.type === 'storageSlots' ? 8 : 0);
    if (e.type === 'attrSaleMult' || e.type === 'attrWeightAndSale') s += counts[e.attr] === max && max ? 4 : -2;
    return s;
  };
  for (const g of [...r.offer].sort((a, b) => value(b) - value(a))) {
    if (r.tickets < c.goodsCost(g.id)) continue;
    if (r.goods.full) {
      const worst = r.goods.owned.reduce((a, b) => (value(b) < value(a) ? b : a));
      if (value(worst) >= value(g)) continue;
      c.sellGoods(worst.id);
    }
    c.buyGoods(g.id);
  }
  c.leaveMerchant();
}
