import type { Attr, Goods, OddsTableId, Rarity } from '../data/schema.ts';
import { ATTRS, RARITIES, type GameData } from './data.ts';

export type OddsTable = Partial<Record<Rarity, number>>;

/** All owned goods folded into one record; rebuilt whenever the goods change. */
export interface Effects {
  attrMult: Record<Attr, number>;
  rarMult: Record<Rarity, number>;
  allMult: number;
  newMult: number;
  perCombo: number;
  marketLo: number;
  marketHi: number;
  escalation: number;
  interest: number;
  settleTickets: number;
  unboughtTickets: number;
  attrWeight: Record<Attr, number>;
  growthMult: number;
  storageSlots: number;
  masteryOnComplete: number;
  comboBaseAdd: number;
  freePacks: number;
  stock: number;
  godMult: number;
  godFirst: number;
  tables: OddsTable[];     // the 7 slots of a normal pack
  godTables: OddsTable[];
}

const HIGH: readonly Rarity[] = ['SR', 'SSR', 'UR', 'GR'];
const ones = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 1])) as Record<K, number>;

export function foldEffects(goods: readonly Goods[], data: GameData): Effects {
  const eco = data.economy;
  const t = Object.fromEntries(
    Object.entries(data.packs.tables).map(([k, v]) => [k, { ...v }]),
  ) as Record<OddsTableId, OddsTable>;
  const fx: Effects = {
    attrMult: ones(ATTRS), rarMult: ones(RARITIES), allMult: 1, newMult: 1, perCombo: 0,
    marketLo: eco.market.lo, marketHi: eco.market.hi, escalation: eco.shelf.escalation, interest: eco.interest,
    settleTickets: eco.tickets.settle, unboughtTickets: eco.tickets.perUnboughtPack, attrWeight: ones(ATTRS),
    growthMult: 1, storageSlots: eco.binder.storageSlots, masteryOnComplete: 0, comboBaseAdd: 0,
    freePacks: eco.shelf.freePacks, stock: eco.shelf.stock, godMult: 1, godFirst: 0, tables: [], godTables: [],
  };
  let lowSlotsRPlus = 0;
  for (const { effect: e } of goods) {
    switch (e.type) {
      case 'attrSaleMult': fx.attrMult[e.attr] *= e.mult; break;
      case 'raritySaleMult': for (const r of e.rarities) fx.rarMult[r] *= e.mult; break;
      case 'allSaleMult': fx.allMult *= e.mult; break;
      case 'newSaleMult': fx.newMult *= e.mult; break;
      case 'perComboSaleBonus': fx.perCombo += e.perCombo; break;
      case 'marketRange':
        if (e.lo !== undefined) fx.marketLo = Math.max(fx.marketLo, e.lo);
        if (e.hi !== undefined) fx.marketHi = Math.max(fx.marketHi, e.hi);
        break;
      case 'packEscalation': fx.escalation = Math.min(fx.escalation, e.total); break;
      case 'interestRate': fx.interest = Math.max(fx.interest, e.total); break;
      case 'settleTickets': fx.settleTickets = e.total; break;
      case 'unboughtTickets': fx.unboughtTickets = e.total; break;
      case 'attrWeightAndSale': fx.attrWeight[e.attr] *= e.weight; fx.attrMult[e.attr] *= e.mult; break;
      case 'masteryGrowthMult': fx.growthMult *= e.mult; break;
      case 'storageSlots': fx.storageSlots += e.add; break;
      case 'masteryOnComplete': fx.masteryOnComplete += e.sales; break;
      case 'comboBaseAdd': fx.comboBaseAdd += e.add; break;
      case 'freePacks': fx.freePacks += e.add; break;
      case 'shelfStock': fx.stock += e.add; break;
      case 'godRateMult': fx.godMult *= e.mult; break;
      case 'lowSlotsRPlus': lowSlotsRPlus = Math.max(lowSlotsRPlus, e.slots); break;
      case 'firstPackGodChance': fx.godFirst = Math.max(fx.godFirst, e.chance); break;
      case 'slot5HighOddsMult': for (const r of HIGH) if (t.slot5[r] !== undefined) t.slot5[r] *= e.mult; break;
      case 'slot67HighOddsMult':
        for (const s of [t.slot6, t.slot7]) for (const r of HIGH) if (s[r] !== undefined) s[r] *= e.mult;
        break;
      case 'grOddsAndSaleMult':
        for (const id of ['low', 'slot5', 'slot6', 'slot7'] as const) if (t[id].GR !== undefined) t[id].GR *= e.mult;
        fx.rarMult.GR *= e.mult;
        break;
      case 'slot7NoRR': delete t.slot7.RR; break;
    }
  }
  // Slots 4, 3.. switch to the slot-5 table (R+) with 골드 탑로더.
  fx.tables = data.packs.layout.map((id, i) => t[id === 'low' && i >= 4 - lowSlotsRPlus ? 'slot5' : id]);
  fx.godTables = data.packs.godLayout.map((id) => data.packs.tables[id]);
  return fx;
}
