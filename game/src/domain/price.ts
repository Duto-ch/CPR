import type { Card, CardId, Grade } from '../data/schema.ts';
import type { ComboBook } from './comboBook.ts';
import type { Effects } from './effects.ts';
import type { Market } from './market.ts';

export interface PriceStep { label: string; mult: number }
/** The sale animation replays these steps: base -> x market -> x goods -> x each combo -> x grade. */
export interface PriceBreakdown { card: CardId; base: number; steps: PriceStep[]; total: number }

export interface PriceContext { market: Market; book: ComboBook; fx: Effects; isNew: boolean; grade?: Grade }

export class PriceCalculator {
  price(card: Card, { market, book, fx, isNew, grade }: PriceContext): PriceBreakdown {
    const steps: PriceStep[] = [{ label: '시세', mult: market.quote(card.id) }];
    const goods = fx.allMult * fx.attrMult[card.attr] * fx.rarMult[card.rarity];
    if (goods !== 1) steps.push({ label: '굿즈', mult: goods });
    if (isNew && fx.newMult !== 1) steps.push({ label: 'NEW', mult: fx.newMult });
    if (fx.perCombo && book.completedCount) steps.push({ label: '완성 족보 보너스', mult: 1 + fx.perCombo * book.completedCount });
    for (const s of book.activeFor(card.id)) steps.push({ label: s.def.name, mult: s.multiplier(fx) });
    if (grade) steps.push({ label: `QSA ${grade.grade} ${grade.label}`, mult: grade.mult });
    return { card: card.id, base: card.price, steps, total: steps.reduce((v, s) => v * s.mult, card.price) };
  }
}
