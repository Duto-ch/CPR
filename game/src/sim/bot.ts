import type { Goods } from '../data/schema.ts';
import type { OpenSlot } from '../domain/comboBook.ts';
import type { GameData } from '../domain/data.ts';
import type { StageController } from '../domain/stageController.ts';

/** Policy of the Python balance sim (design/balance_sim.py v0.7), on v0.13 rules: packs wait on the table, cards go on the counter and sell at settlement. */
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
  const s: StageState = { pending: 0, packEv: 0 };
  for (let i = r.binder.storage.length - 1; i >= 0; i--) {
    if (r.binder.item(i).state === 'slab') { s.pending += c.quote(i).total; c.toCounter(i); }
  }
  while (r.status === 'playing' && r.stage === stage) {
    const projected = r.money + s.pending;
    if (r.table.length) c.openPack();
    else {
      if (!c.canBuyPack) break;
      if (projected >= c.quota && c.packPrice > o.buyFrac * (projected - c.quota)) break;
      c.openPack(c.buyPack());
    }
    const before = r.money + s.pending;
    while (r.hand.length && r.status === 'playing') playCard(c, data, o, s);
    const gain = r.money + s.pending - before;
    s.packEv = s.packEv === 0 ? gain : 0.7 * s.packEv + 0.3 * gain;
  }
  if (c.canSettle) c.settle();
  else if (r.status === 'playing') throw new Error(`bot stuck at stage ${stage}`); // short with nothing left: the domain should have ended the run
}

/** `pending`: what the counter will fetch at settlement (the bot's running sum of quotes). */
interface StageState { pending: number; packEv: number }

function playCard(c: StageController, data: GameData, o: BotOptions, s: StageState): void {
  const r = c.run;
  const gap = c.quota * (1 + o.reserve) - (r.money + s.pending);
  const slots = o.skilled ? c.openSlots() : [];
  if (slots.length && (gap <= 0 || r.table.length * s.packEv >= 1.5 * gap)) {
    const best = slots.reduce((a, b) => (score(b) > score(a) ? b : a));
    c.register(best.state.def.id, best.slot);
    return;
  }
  if (o.skilled && o.grading && c.gradingOpen) {
    if (c.tutorialPending) {
      const i = c.store();
      if (r.status === 'playing') c.submitGrading(i); // storing the last card can end a run that can't make the quota
      return;
    }
    const v = c.quote().total;
    const fee = data.grading.feeRate * v;
    if (r.binder.hasRoom(c.fx.storageSlots) && v >= o.gradeMin * c.quota && r.money >= fee
      && r.money + s.pending - fee >= c.quota * (1 + o.gradeReserve)) {
      c.submitGrading(c.store());
      return;
    }
  }
  s.pending += c.quote().total;
  c.toCounter();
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
