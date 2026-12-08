// Types for design/data/*.json and the save file.
// The JSON is written by export_data.py until M1; from M1 on the JSON files are the source.

export type Attr = 'RED' | 'GREEN' | 'BLUE';
export type Rarity = 'C' | 'U' | 'R' | 'RR' | 'SR' | 'SSR' | 'UR' | 'GR';
export type CardId = string;      // 'ST-001' .. 'ST-120' (set code + number)
export type CharId = string;      // 'R0' .. 'B9' (attribute letter + character index)
export type UnitId = string;      // 'U0' .. 'U9'

// rarities.json
export interface RarityDef {
  id: Rarity;
  order: number;                  // 0 = C .. 7 = GR
  basePrice: number;              // $ before popularity
  hp: [number, number];           // display-only range (Q7)
  atk: [number, number];
  frame: string;                  // frame material (GDD 10-1)
  revealSeconds: number;          // reveal length (GDD 9)
}
export interface RaritiesFile { rarities: RarityDef[] }

// characters.json
export interface Unit { id: UnitId; name: string; members: CharId[] }   // one member per attribute
export interface Character {
  id: CharId;
  attr: Attr;
  index: number;                  // 0 = main heroine .. 9 = spirit caller
  name: string;
  role: string;
  unit: UnitId;
  popularity: number;             // price factor
  rarities: Rarity[];             // her 4 cards
  naiaTags: string;               // {CHARACTER} part of the NAIA prompt (GDD 10)
}
export interface CharactersFile { units: Unit[]; characters: Character[] }

// cards.json — the 스타터팩 set
export interface Card {
  id: CardId;
  set: 'starter';
  no: number;                     // 1..120
  char: CharId;
  attr: Attr;
  rarity: Rarity;
  artVariant: string;             // rarity, or 'C2'/'C3' when a character has several cards of one rarity
  price: number;                  // base sale price = rarity base x popularity
  hp: number;                     // display only
  atk: number;
}
export interface CardsFile { cards: Card[] }

// combos.json — one card fills one slot; registered cards stay forever (Q6)
export type SlotReq =
  | { card: CardId }                      // album, grand: that exact card
  | { attr: Attr; rarity: Rarity }        // straight / high / royal / tri
  | { char: CharId };                     // unit: any card of that character
export interface Combo {
  id: string;
  type: 'album' | 'straight' | 'high' | 'royal' | 'tri' | 'unit' | 'grand';
  name: string;
  baseMult: number;               // multiplier = baseMult x (1 + masteryGrowth x member sales)
  tickets: number;                // tickets on completion
  slots: SlotReq[];
}
export interface CombosFile { combos: Combo[] }

// goods.json — effects fold into one record when goods change.
// Stacking: *Mult multiply; add/sales/perCombo add up; marketRange and interestRate take the max;
// packEscalation takes the min; settleTickets / unboughtTickets replace the base value.
export type Effect =
  | { type: 'attrSaleMult'; attr: Attr; mult: number }
  | { type: 'raritySaleMult'; rarities: Rarity[]; mult: number }
  | { type: 'allSaleMult'; mult: number }
  | { type: 'newSaleMult'; mult: number }                    // cards first seen this run
  | { type: 'perComboSaleBonus'; perCombo: number }          // sale x (1 + perCombo x completed combos)
  | { type: 'marketRange'; lo?: number; hi?: number }
  | { type: 'packEscalation'; total: number }                // shelf price x total per pack bought this stage
  | { type: 'interestRate'; total: number }
  | { type: 'settleTickets'; total: number }
  | { type: 'unboughtTickets'; total: number }               // per shelf pack left unbought
  | { type: 'attrWeightAndSale'; attr: Attr; weight: number; mult: number }  // draw weight within a rarity, and sale
  | { type: 'masteryGrowthMult'; mult: number }
  | { type: 'storageSlots'; add: number }                    // binder storage (also holds cards out at QSA)
  | { type: 'masteryOnComplete'; sales: number }             // a combo completes with this many sales of mastery
  | { type: 'comboBaseAdd'; add: number }                    // every combo: baseMult + add (mastery scales with it)
  | { type: 'freePacks'; add: number }
  | { type: 'shelfStock'; add: number }
  | { type: 'godRateMult'; mult: number }
  | { type: 'lowSlotsRPlus'; slots: number }                 // slots 4, 3.. roll on the slot5 table
  | { type: 'firstPackGodChance'; chance: number }           // first pack bought each stage
  | { type: 'slot5HighOddsMult'; mult: number }              // SR+ weights in slot 5
  | { type: 'slot67HighOddsMult'; mult: number }             // SR+ weights in slots 6, 7
  | { type: 'grOddsAndSaleMult'; mult: number }              // GR weight in normal packs, and GR sale
  | { type: 'slot7NoRR' };                                   // slot 7 is SR+
export interface Goods { id: string; name: string; star: 1 | 2 | 3 | 4; effect: Effect }
export interface GoodsFile { goods: Goods[] }

// packs.json — weights in percent
export type OddsTableId = 'low' | 'slot5' | 'slot6' | 'slot7' | 'godLow' | 'godHigh';
export interface PacksFile {
  layout: OddsTableId[];          // 7 slots of a normal pack
  godLayout: OddsTableId[];
  tables: Record<OddsTableId, Partial<Record<Rarity, number>>>;
  godRate: number;
  godOnBoughtPacksOnly: boolean;
}

// economy.json
export interface EconomyFile {
  startMoney: number;
  quotas: number[];               // stage 1..25, paid at settlement
  masteryGrowth: number;
  interest: number;               // on money left after paying the quota
  market: { lo: number; hi: number; reroll: 'perStage' };   // per card, re-rolled at stage start (Q8)
  shelf: { freePacks: number; stock: number; minPrice: number; quotaFrac: number; escalation: number };
  tickets: { settle: number; perUnboughtPack: number };
  goods: { slots: number; costByStar: Record<'1' | '2' | '3' | '4', number>; sellBack: number; reroll: number };
  merchant: { afterStages: number[]; offers: number; starWeightsByVisit: number[][] };
  binder: { storageSlots: number };
}

// grading.json
export interface Grade { grade: number; label: string; pct: number; mult: number }   // mult on the sale price; 5 = x1
export interface GradingFile {
  company: 'QSA';
  unlockStage: number;            // until the tutorial is done
  feeRate: number;                // x current sale price, paid when submitting
  tutorialFree: boolean;
  lastStageAllowed: number;       // results arrive next stage, so not on the final stage
  grades: Grade[];
}

// Save file (localStorage). Bump version when the shape changes.
export interface SaveProfile {
  version: 1;
  gradingTutorialDone: boolean;   // grading opens from stage 1 once true
  collection: CardId[];           // permanent card book (Q10)
  runsPlayed: number;
  bestStage: number;
  clears: number;
}
