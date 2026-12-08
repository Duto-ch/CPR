import type { Card, CardId } from '../data/schema.ts';
import type { Effects } from './effects.ts';
import type { Rng } from './rng.ts';

/** Each card's price factor, re-rolled at every stage start (Q8). */
export class Market {
  private prices = new Map<CardId, number>();
  private prev = new Map<CardId, number>();

  roll(cards: readonly Card[], fx: Effects, rng: Rng): void {
    this.prev = this.prices;
    this.prices = new Map(cards.map((c) => [c.id, rng.uniform(fx.marketLo, fx.marketHi)]));
  }

  quote(card: CardId): number {
    return this.prices.get(card) ?? 1;
  }

  /** 1 up, -1 down, 0 unchanged or first stage (binder ▲▼). */
  trend(card: CardId): number {
    const before = this.prev.get(card);
    return before === undefined ? 0 : Math.sign(this.quote(card) - before);
  }
}
