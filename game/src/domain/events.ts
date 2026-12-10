import type { CardId, Goods, Grade } from '../data/schema.ts';
import type { PriceBreakdown } from './price.ts';

export interface HandCard { card: CardId; isNew: boolean }
/** On the counter: sold only at settlement. `grade` = a slab put back up for sale. */
export interface CounterItem { card: CardId; isNew: boolean; grade?: Grade }
/** An unopened pack lying on the table. `god` is rolled when it is bought and stays hidden until it is opened. */
export interface TablePack { bought: boolean; god: boolean }
/** Which card an action uses: the front card of the opened pack, or a binder storage pocket. */
export type Source = 'hand' | number;

/** Domain -> view events (GDD 11-4). */
export type GameEvent =
  | { type: 'stageStarted'; stage: number; quota: number; freePacks: number }  // freePacks: added to the table
  | { type: 'slabDelivered'; index: number; card: CardId; grade: Grade }
  | { type: 'marketRolled' }
  | { type: 'packOpened'; index: number; cards: HandCard[]; god: boolean; bought: boolean } // index: which table pack
  | { type: 'cardRevealed'; card: CardId; isNew: boolean }
  | { type: 'cardToCounter'; card: CardId; from: Source }
  | { type: 'cardSold'; price: PriceBreakdown; money: number }      // at settlement, off the counter; money: after this sale
  | { type: 'cardStored'; card: CardId; index: number; from: 'hand' | 'counter' }
  | { type: 'comboRegistered'; card: CardId; combo: string; slot: number; from: Source }
  | { type: 'comboCompleted'; combo: string; tickets: number }
  | { type: 'gradingSubmitted'; card: CardId; index: number; fee: number }
  | { type: 'packBought'; price: number; stockLeft: number }
  | { type: 'stageSettled'; paid: number; interest: number; tickets: number; money: number } // money: carried to the next stage
  | { type: 'merchantOpened'; offer: Goods[] }
  | { type: 'goodsChanged'; owned: Goods[] }
  | { type: 'tutorialStarted'; kind: 'grading' }
  | { type: 'runEnded'; cleared: boolean; stagesCleared: number; shortBy?: number }; // shortBy: even selling every card left the quota this far off

type Handler<T extends GameEvent['type']> = (e: Extract<GameEvent, { type: T }>) => void;

export class EventBus {
  private readonly handlers = new Map<string, ((e: GameEvent) => void)[]>();
  private readonly any: ((e: GameEvent) => void)[] = [];

  on<T extends GameEvent['type']>(type: T, handler: Handler<T>): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler as (e: GameEvent) => void);
    this.handlers.set(type, list);
  }

  /** Every event, in order (the view's RevealDirector). */
  onAny(handler: (e: GameEvent) => void): void {
    this.any.push(handler);
  }

  emit(e: GameEvent): void {
    for (const h of this.handlers.get(e.type) ?? []) h(e);
    for (const h of this.any) h(e);
  }
}
