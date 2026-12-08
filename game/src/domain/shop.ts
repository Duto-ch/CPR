import type { EconomyFile, Goods } from '../data/schema.ts';
import type { GameData } from './data.ts';
import { foldEffects, type Effects } from './effects.ts';
import type { Rng } from './rng.ts';

/** This stage's free packs and the pack shelf (capped stock, price climbs with each pack bought). */
export class Shelf {
  freeLeft = 0;
  bought = 0;

  restock(fx: Effects): void {
    this.freeLeft = fx.freePacks;
    this.bought = 0;
  }

  price(quota: number, eco: EconomyFile, fx: Effects): number {
    return Math.max(eco.shelf.minPrice, eco.shelf.quotaFrac * quota) * fx.escalation ** this.bought;
  }

  inStock(fx: Effects): boolean {
    return this.bought < fx.stock;
  }
}

/** Owned goods (8 slots) and their folded effects. */
export class GoodsRack {
  owned: Goods[] = [];
  effects: Effects;
  private readonly data: GameData;

  constructor(data: GameData) {
    this.data = data;
    this.effects = foldEffects([], data);
  }

  get full(): boolean {
    return this.owned.length >= this.data.economy.goods.slots;
  }

  add(g: Goods): void {
    this.owned.push(g);
    this.effects = foldEffects(this.owned, this.data);
  }

  remove(id: string): Goods {
    const g = this.owned.find((x) => x.id === id);
    if (!g) throw new Error(`goods ${id} not owned`);
    this.owned = this.owned.filter((x) => x !== g);
    this.effects = foldEffects(this.owned, this.data);
    return g;
  }
}

/** The merchant after stages 3, 6, ... 24: offers goods for tickets; higher stars show up on later visits. */
export class Merchant {
  private readonly data: GameData;

  constructor(data: GameData) {
    this.data = data;
  }

  offer(visit: number, owned: readonly Goods[], rng: Rng): Goods[] {
    const m = this.data.economy.merchant;
    const weights = m.starWeightsByVisit[Math.min(visit, m.starWeightsByVisit.length - 1)]!;
    const offer: Goods[] = [];
    for (let i = 0; i < m.offers; i++) {
      const star = rng.weightedIndex(weights) + 1;
      const pool = this.data.goods.filter((g) => g.star === star && !owned.includes(g) && !offer.includes(g));
      if (pool.length) offer.push(rng.pick(pool));
    }
    return offer;
  }

  cost(g: Goods): number {
    return this.data.economy.goods.costByStar[String(g.star) as '1' | '2' | '3' | '4'];
  }

  refund(g: Goods): number {
    return Math.floor(this.cost(g) * this.data.economy.goods.sellBack);
  }
}
