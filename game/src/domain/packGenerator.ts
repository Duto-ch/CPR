import type { Card, CardId, Rarity } from '../data/schema.ts';
import type { GameData } from './data.ts';
import type { Effects, OddsTable } from './effects.ts';
import type { Rng } from './rng.ts';

export class PackGenerator {
  private readonly data: GameData;

  constructor(data: GameData) {
    this.data = data;
  }

  generate(god: boolean, fx: Effects, rng: Rng): CardId[] {
    return (god ? fx.godTables : fx.tables).map((t) => this.pickCard(t, fx, rng).id);
  }

  private pickCard(table: OddsTable, fx: Effects, rng: Rng): Card {
    const entries = Object.entries(table) as [Rarity, number][];
    const rarity = entries[rng.weightedIndex(entries.map(([, w]) => w))]![0];
    const pool = this.data.byRarity[rarity];
    const w = fx.attrWeight;
    if (w.RED === 1 && w.GREEN === 1 && w.BLUE === 1) return rng.pick(pool);
    return pool[rng.weightedIndex(pool.map((c) => w[c.attr]))]!;
  }
}
