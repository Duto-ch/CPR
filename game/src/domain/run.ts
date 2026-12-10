import type { CardId, Goods } from '../data/schema.ts';
import { Binder, QSA } from './binder.ts';
import type { GameData } from './data.ts';
import type { CounterItem, HandCard, TablePack } from './events.ts';
import { Market } from './market.ts';
import { Rng } from './rng.ts';
import { GoodsRack, Shelf } from './shop.ts';

export type RunStatus = 'playing' | 'merchant' | 'cleared' | 'gameOver';

/** One run's state. StageController is the only thing that changes it. */
export class Run {
  stage = 1;
  money: number;
  tickets = 0;
  status: RunStatus = 'playing';
  hand: HandCard[] = [];          // cards of the opened pack, revealed front first
  counter: CounterItem[] = [];    // put up for sale; sold all at once when the stage is settled
  table: TablePack[] = [];        // unopened packs: free ones each stage, bought ones; kept until opened
  comboTickets = 0;               // earned this stage, paid at settlement
  merchantVisits = 0;
  offer: Goods[] = [];
  readonly rng: Rng;
  readonly seen = new Set<CardId>();   // NEW = first time this run
  readonly binder: Binder;
  readonly goods: GoodsRack;
  readonly market = new Market();
  readonly qsa: QSA;
  readonly shelf = new Shelf();

  constructor(data: GameData, seed: number) {
    this.rng = new Rng(seed);
    this.money = data.economy.startMoney;
    this.binder = new Binder(data.combos);
    this.goods = new GoodsRack(data);
    this.qsa = new QSA(data.grading.grades);
  }
}
