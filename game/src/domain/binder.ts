import type { CardId, Combo, Grade } from '../data/schema.ts';
import { ComboBook } from './comboBook.ts';
import type { Rng } from './rng.ts';

export type StorageItem =
  | { card: CardId; state: 'stored'; isNew: boolean }
  | { card: CardId; state: 'grading' }               // out at QSA, still takes its pocket
  | { card: CardId; state: 'slab'; grade: Grade };   // sell or keep only, never registered

export class Binder {
  readonly storage: StorageItem[] = [];
  readonly book: ComboBook;

  constructor(combos: readonly Combo[]) {
    this.book = new ComboBook(combos);
  }

  hasRoom(capacity: number): boolean {
    return this.storage.length < capacity;
  }

  item(index: number): StorageItem {
    const it = this.storage[index];
    if (!it) throw new Error(`no storage item ${index}`);
    return it;
  }
}

/** The grading company. Cards sent this stage come back as slabs at the next stage start. */
export class QSA {
  private readonly grades: readonly Grade[];

  constructor(grades: readonly Grade[]) {
    this.grades = grades;
  }

  deliver(binder: Binder, rng: Rng): { index: number; grade: Grade }[] {
    const out: { index: number; grade: Grade }[] = [];
    binder.storage.forEach((it, index) => {
      if (it.state !== 'grading') return;
      const grade = this.grades[rng.weightedIndex(this.grades.map((g) => g.pct))]!;
      binder.storage[index] = { card: it.card, state: 'slab', grade };
      out.push({ index, grade });
    });
    return out;
  }
}
