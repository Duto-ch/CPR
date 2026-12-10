import type { Card, Grade } from '../data/schema.ts';
import type { OpenSlot } from './comboBook.ts';
import type { GameData } from './data.ts';
import type { Effects } from './effects.ts';
import type { CounterItem, EventBus, HandCard, Source } from './events.ts';
import { PackGenerator } from './packGenerator.ts';
import { PriceCalculator, type PriceBreakdown } from './price.ts';
import type { Profile } from './profile.ts';
import { Run } from './run.ts';
import { Merchant } from './shop.ts';

export type { Source } from './events.ts';

/** Every player command of a run. Throws on a move the rules don't allow; the UI only offers allowed moves. */
export class StageController {
  readonly run: Run;
  private readonly data: GameData;
  private readonly profile: Profile;
  private readonly bus: EventBus;
  private readonly packs: PackGenerator;
  private readonly prices = new PriceCalculator();
  private readonly merchant: Merchant;

  /** `packs` is replaceable so a dev preview can deal chosen rarities. */
  constructor(data: GameData, profile: Profile, bus: EventBus, seed: number, packs = new PackGenerator(data)) {
    this.data = data;
    this.profile = profile;
    this.bus = bus;
    this.run = new Run(data, seed);
    this.packs = packs;
    this.merchant = new Merchant(data);
    this.startStage();
  }

  // --- reads for the UI and the bot ---

  get fx(): Effects { return this.run.goods.effects; }
  get quota(): number { return this.data.economy.quotas[this.run.stage - 1]!; }
  get lastStage(): number { return this.data.economy.quotas.length; }
  get front(): HandCard | undefined { return this.run.hand[0]; }
  get packPrice(): number { return this.run.shelf.price(this.quota, this.data.economy, this.fx); }

  /** A bought pack goes onto the table, so buying is allowed mid-pack too. */
  get canBuyPack(): boolean {
    const r = this.run;
    return r.status === 'playing' && r.shelf.inStock(this.fx) && r.money >= this.packPrice;
  }

  /** Once per stage, with the pack done and the counter covering the quota. */
  get canSettle(): boolean {
    const r = this.run;
    return r.status === 'playing' && !r.hand.length && this.projectedMoney >= this.quota;
  }

  /** Exactly what settlement's sales will pay. */
  get counterValue(): number {
    return this.saleValue(this.run.counter);
  }

  /** Money after settlement's sales, before the quota is paid. */
  get projectedMoney(): number {
    return this.run.money + this.counterValue;
  }

  /** Grading is open this stage (the first submission may be the free tutorial). */
  get gradingOpen(): boolean {
    const s = this.run.stage;
    return s >= this.profile.gradeUnlockStage(this.data.grading) && s <= this.data.grading.lastStageAllowed;
  }

  get tutorialPending(): boolean {
    return this.gradingOpen && !this.profile.gradingTutorialDone;
  }

  openSlots(from: Source = 'hand'): OpenSlot[] {
    const { card, kind } = this.resolve(from);
    return kind === 'slab' ? [] : this.run.binder.book.openSlotsFor(card);
  }

  /** Current sale price of a card, step by step (no randomness). */
  quote(from: Source = 'hand'): PriceBreakdown {
    const { card, isNew, grade } = this.resolve(from);
    return this.priceOf({ card: card.id, isNew, grade });
  }

  quoteCounter(index: number): PriceBreakdown {
    return this.priceOf(this.counterItem(index));
  }

  // --- packs ---

  /** Opens the chosen table pack. */
  openPack(index = 0): void {
    const r = this.run;
    const pack = r.table[index];
    this.expect(r.status === 'playing' && !r.hand.length && !!pack, 'no such pack on the table');
    r.table.splice(index, 1);
    this.deal(index, pack!.god, pack!.bought);
  }

  /** Puts a pack on the table. Returns its table index. */
  buyPack(): number {
    this.expect(this.canBuyPack, 'cannot buy a pack');
    const r = this.run;
    const price = this.packPrice;
    r.money -= price;
    r.shelf.bought++;
    const fx = this.fx;
    const god = (r.shelf.bought === 1 && r.rng.next() < fx.godFirst) || r.rng.next() < this.data.packs.godRate * fx.godMult;
    r.table.push({ bought: true, god });
    this.bus.emit({ type: 'packBought', price, stockLeft: fx.stock - r.shelf.bought });
    return r.table.length - 1;
  }

  // --- card actions ---

  /** Front card or a binder card (stored or slab) -> the counter. Nothing is paid until settlement. */
  toCounter(from: Source = 'hand'): void {
    const { card, isNew, grade } = this.resolve(from);
    this.take(from);
    this.run.counter.push(grade ? { card: card.id, isNew, grade } : { card: card.id, isNew });
    this.bus.emit({ type: 'cardToCounter', card: card.id, from });
    this.after();
  }

  /** Counter -> a binder storage pocket. Returns the pocket index. */
  storeFromCounter(index: number): number {
    const r = this.run;
    const it = this.counterItem(index);
    this.expect(r.status === 'playing' && r.binder.hasRoom(this.fx.storageSlots), 'cannot store');
    r.counter.splice(index, 1);
    const pocket = r.binder.storage.push(it.grade ? { card: it.card, state: 'slab', grade: it.grade } : { card: it.card, state: 'stored', isNew: it.isNew }) - 1;
    this.bus.emit({ type: 'cardStored', card: it.card, index: pocket, from: 'counter' });
    return pocket;
  }

  /** Returns true when the combo is completed. */
  register(comboId: string, slot: number, from: Source = 'hand'): boolean {
    const { card, kind } = this.resolve(from);
    this.expect(kind !== 'slab', 'slabs cannot be registered');
    const book = this.run.binder.book;
    const done = book.register(card, comboId, slot, this.fx, this.data.economy.masteryGrowth);
    this.take(from);
    this.bus.emit({ type: 'comboRegistered', card: card.id, combo: comboId, slot, from });
    if (done) {
      const tickets = book.get(comboId).def.tickets;
      this.run.comboTickets += tickets;
      this.bus.emit({ type: 'comboCompleted', combo: comboId, tickets });
    }
    this.after();
    return done;
  }

  /** Front card -> a binder storage pocket. Returns the pocket index. */
  store(): number {
    const r = this.run;
    const h = r.hand[0];
    this.expect(r.status === 'playing' && !!h && r.binder.hasRoom(this.fx.storageSlots), 'cannot store');
    r.hand.shift();
    const index = r.binder.storage.push({ card: h!.card, state: 'stored', isNew: h!.isNew }) - 1;
    this.bus.emit({ type: 'cardStored', card: h!.card, index, from: 'hand' });
    this.after();
    return index;
  }

  /** Sends a stored card to QSA. The tutorial submission is free and opens grading from stage 1 in later runs. */
  submitGrading(index: number): number {
    const r = this.run;
    const it = r.binder.item(index);
    this.expect(r.status === 'playing' && it.state === 'stored' && this.gradingOpen, 'cannot grade');
    const tutorial = this.tutorialPending;
    const fee = tutorial ? 0 : this.data.grading.feeRate * this.quote(index).total;
    this.expect(r.money >= fee, 'not enough money for the QSA fee');
    r.money -= fee;
    r.binder.storage[index] = { card: it.card, state: 'grading' };
    if (tutorial) this.profile.gradingTutorialDone = true;
    this.bus.emit({ type: 'gradingSubmitted', card: it.card, index, fee });
    this.after();
    return fee;
  }

  // --- settlement and merchant ---

  /** Sells everything on the counter, then pays the quota. */
  settle(): void {
    this.expect(this.canSettle, 'cannot settle');
    const r = this.run;
    const fx = this.fx;
    const quota = this.quota;
    let sales = 0;
    for (const it of this.saleOrder(r.counter.splice(0))) {
      const price = this.priceOf(it);
      sales += price.total;
      r.binder.book.recordSale(price.card, fx, this.data.economy.masteryGrowth);
      this.bus.emit({ type: 'cardSold', price, money: r.money + sales });
    }
    r.money += sales; // summed as saleValue() sums, so money >= quota exactly when canSettle said so
    const interest = (r.money - quota) * fx.interest;
    r.money = r.money - quota + interest;
    const tickets = fx.settleTickets + fx.unboughtTickets * Math.max(0, fx.stock - r.shelf.bought) + r.comboTickets;
    r.tickets += tickets;
    r.comboTickets = 0;
    this.bus.emit({ type: 'stageSettled', paid: quota, interest, tickets, money: r.money });
    if (r.stage === this.lastStage) return this.endRun(true);
    if (this.data.economy.merchant.afterStages.includes(r.stage)) {
      r.status = 'merchant';
      r.offer = this.merchant.offer(r.merchantVisits++, r.goods.owned, r.rng);
      this.bus.emit({ type: 'merchantOpened', offer: r.offer });
      return;
    }
    this.nextStage();
  }

  goodsCost(id: string): number {
    return this.merchant.cost(this.goodsDef(id));
  }

  buyGoods(id: string): void {
    const r = this.run;
    const g = r.offer.find((x) => x.id === id);
    this.expect(r.status === 'merchant' && !!g && !r.goods.full && r.tickets >= this.merchant.cost(g!), 'cannot buy goods');
    r.tickets -= this.merchant.cost(g!);
    r.offer = r.offer.filter((x) => x !== g);
    r.goods.add(g!);
    this.bus.emit({ type: 'goodsChanged', owned: r.goods.owned });
  }

  sellGoods(id: string): void {
    const r = this.run;
    this.expect(r.status === 'merchant', 'goods are sold at the merchant');
    r.tickets += this.merchant.refund(r.goods.remove(id));
    this.bus.emit({ type: 'goodsChanged', owned: r.goods.owned });
  }

  rerollOffer(): void {
    const r = this.run;
    const cost = this.data.economy.goods.reroll;
    this.expect(r.status === 'merchant' && r.tickets >= cost, 'cannot reroll');
    r.tickets -= cost;
    r.offer = this.merchant.offer(r.merchantVisits - 1, r.goods.owned, r.rng);
    this.bus.emit({ type: 'merchantOpened', offer: r.offer });
  }

  leaveMerchant(): void {
    this.expect(this.run.status === 'merchant', 'not at the merchant');
    this.run.status = 'playing';
    this.nextStage();
  }

  // --- internals ---

  private startStage(): void {
    const r = this.run;
    r.shelf.restock();
    for (let i = 0; i < this.fx.freePacks; i++) r.table.push({ bought: false, god: false }); // unopened ones stay from earlier stages
    r.market.roll(this.data.cards, this.fx, r.rng);
    for (const { index, grade } of r.qsa.deliver(r.binder, r.rng)) {
      this.bus.emit({ type: 'slabDelivered', index, card: r.binder.item(index).card, grade });
    }
    this.bus.emit({ type: 'marketRolled' });
    this.bus.emit({ type: 'stageStarted', stage: r.stage, quota: this.quota, freePacks: this.fx.freePacks });
    if (this.tutorialPending) this.bus.emit({ type: 'tutorialStarted', kind: 'grading' });
  }

  private nextStage(): void {
    this.run.stage++;
    this.startStage();
  }

  private deal(index: number, god: boolean, bought: boolean): void {
    const r = this.run;
    r.hand = this.packs.generate(god, this.fx, r.rng).map((card) => {
      const isNew = !r.seen.has(card);
      r.seen.add(card);
      this.profile.collection.add(card);
      return { card, isNew };
    });
    this.bus.emit({ type: 'packOpened', index, cards: r.hand, god, bought });
    this.after();
  }

  private resolve(from: Source): { card: Card; isNew: boolean; grade?: Grade; kind: 'hand' | 'stored' | 'slab' } {
    const r = this.run;
    this.expect(r.status === 'playing', 'not playing');
    if (from === 'hand') {
      const h = r.hand[0];
      this.expect(!!h, 'no card in hand');
      return { card: this.data.card.get(h!.card)!, isNew: h!.isNew, kind: 'hand' };
    }
    const it = r.binder.item(from);
    const card = this.data.card.get(it.card)!;
    if (it.state === 'stored') return { card, isNew: it.isNew, kind: 'stored' };
    if (it.state === 'slab') return { card, isNew: false, grade: it.grade, kind: 'slab' };
    throw new Error('that card is out at QSA');
  }

  /** Sells `items` as settlement would on the real book (each sale raises mastery for the next), then rolls the book back. */
  private saleValue(items: readonly CounterItem[]): number {
    const book = this.run.binder.book;
    const mults = book.states.map((s) => s.mult);
    let sum = 0;
    for (const it of this.saleOrder(items)) {
      const price = this.priceOf(it);
      sum += price.total;
      book.recordSale(price.card, this.fx, this.data.economy.masteryGrowth);
    }
    book.states.forEach((s, i) => { s.mult = mults[i]!; });
    return sum;
  }

  /** Cheapest first: a sale raises the combo mastery of the cards sold after it, so the dear ones get the raise whatever order they went up in. */
  private saleOrder(items: readonly CounterItem[]): CounterItem[] {
    return [...items].sort((a, b) => this.priceOf(a).total - this.priceOf(b).total);
  }

  private priceOf(it: CounterItem): PriceBreakdown {
    const r = this.run;
    return this.prices.price(this.data.card.get(it.card)!, { market: r.market, book: r.binder.book, fx: this.fx, isNew: it.isNew, grade: it.grade });
  }

  private counterItem(index: number): CounterItem {
    const it = this.run.counter[index];
    this.expect(!!it, `no counter item ${index}`);
    return it!;
  }

  private take(from: Source): void {
    if (from === 'hand') this.run.hand.shift();
    else this.run.binder.storage.splice(from, 1);
  }

  /** Reveals the next card, or ends the run when no pack is left to open or buy and selling every card can't make the quota. */
  private after(): void {
    const r = this.run;
    const h = r.hand[0];
    if (h) return this.bus.emit({ type: 'cardRevealed', card: h.card, isNew: h.isNew });
    if (r.status !== 'playing' || r.table.length || this.canBuyPack) return;
    const binder: CounterItem[] = r.binder.storage.flatMap((it) =>
      it.state === 'stored' ? [{ card: it.card, isNew: it.isNew }] : it.state === 'slab' ? [{ card: it.card, isNew: false, grade: it.grade }] : []);
    const best = r.money + this.saleValue([...r.counter, ...binder]);
    if (best < this.quota) this.endRun(false, this.quota - best);
  }

  private endRun(cleared: boolean, shortBy?: number): void {
    const r = this.run;
    r.status = cleared ? 'cleared' : 'gameOver';
    const stagesCleared = cleared ? this.lastStage : r.stage - 1;
    this.profile.runsPlayed++;
    this.profile.bestStage = Math.max(this.profile.bestStage, stagesCleared);
    if (cleared) this.profile.clears++;
    this.bus.emit(shortBy === undefined ? { type: 'runEnded', cleared, stagesCleared } : { type: 'runEnded', cleared, stagesCleared, shortBy });
  }

  private goodsDef(id: string) {
    const g = this.data.goods.find((x) => x.id === id);
    if (!g) throw new Error(`unknown goods ${id}`);
    return g;
  }

  private expect(ok: boolean, msg: string): void {
    if (!ok) throw new Error(msg);
  }
}
