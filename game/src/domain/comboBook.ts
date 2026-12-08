import type { Card, CardId, Combo } from '../data/schema.ts';
import { matches } from './data.ts';
import type { Effects } from './effects.ts';

export class ComboState {
  readonly def: Combo;
  readonly filled: (CardId | null)[];
  /** Current multiplier with mastery, before 사인 색지 (comboBaseAdd). */
  mult: number;

  constructor(def: Combo) {
    this.def = def;
    this.filled = def.slots.map(() => null);
    this.mult = def.baseMult;
  }

  get complete(): boolean {
    return !this.filled.includes(null);
  }

  get emptySlots(): number {
    return this.filled.filter((c) => c === null).length;
  }

  multiplier(fx: Effects): number {
    return (this.mult * (this.def.baseMult + fx.comboBaseAdd)) / this.def.baseMult;
  }
}

export interface OpenSlot { state: ComboState; slot: number }

/** Registered cards stay forever (Q6): there is no way to take one back out. */
export class ComboBook {
  readonly states: ComboState[];
  private readonly byId: Map<string, ComboState>;
  private readonly active = new Map<CardId, ComboState[]>();
  completedCount = 0;

  constructor(combos: readonly Combo[]) {
    this.states = combos.map((c) => new ComboState(c));
    this.byId = new Map(this.states.map((s) => [s.def.id, s]));
  }

  get(id: string): ComboState {
    const s = this.byId.get(id);
    if (!s) throw new Error(`unknown combo ${id}`);
    return s;
  }

  openSlotsFor(card: Card): OpenSlot[] {
    const out: OpenSlot[] = [];
    for (const state of this.states) {
      state.def.slots.forEach((req, slot) => {
        if (state.filled[slot] === null && matches(req, card)) out.push({ state, slot });
      });
    }
    return out;
  }

  /** Returns true when this registration completes the combo. */
  register(card: Card, comboId: string, slot: number, fx: Effects, growth: number): boolean {
    const state = this.get(comboId);
    const req = state.def.slots[slot];
    if (!req || state.filled[slot] !== null || !matches(req, card)) throw new Error(`${card.id} can't fill ${comboId}[${slot}]`);
    state.filled[slot] = card.id;
    if (!state.complete) return false;
    this.completedCount++;
    state.mult += state.def.baseMult * growth * fx.growthMult * fx.masteryOnComplete; // 완성 트로피
    for (const id of state.filled as CardId[]) {
      const list = this.active.get(id) ?? [];
      list.push(state);
      this.active.set(id, list);
    }
    return true;
  }

  /** Complete combos whose registered cards include this card id: copies of it sell with their multipliers. */
  activeFor(card: CardId): readonly ComboState[] {
    return this.active.get(card) ?? [];
  }

  /** Card ids registered in complete combos. */
  activeCards(): IterableIterator<CardId> {
    return this.active.keys();
  }

  recordSale(card: CardId, fx: Effects, growth: number): void {
    for (const s of this.activeFor(card)) s.mult += s.def.baseMult * growth * fx.growthMult;
  }
}
