import type { CardId, Goods, Grade } from '../data/schema.ts';
import type { GameData } from '../domain/data.ts';
import type { Source } from '../domain/events.ts';
import type { PriceBreakdown } from '../domain/price.ts';
import type { Profile } from '../domain/profile.ts';
import type { StageController } from '../domain/stageController.ts';
import type { AudioDirector } from './audio.ts';
import type { RevealDirector } from './revealDirector.ts';
import { linear, type Ticker } from './scene3d.ts';
import { cardThumb, RARITY_COLOR } from './textures.ts';

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
export const fmt = (v: number) => (Math.abs(v) < 1000 ? `$${v.toFixed(2)}` : `$${compact.format(v)}`);
const $ = (id: string) => document.getElementById(id)!;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Shakes an element with random jumps that die down: `amp` px, `rot` deg. Uses translate/rotate, so its own transform stays. */
function jolt(el: HTMLElement, amp: number, rot: number, duration: number): void {
  if (reducedMotion()) return;
  const n = Math.round(duration / 35);
  const frames = Array.from({ length: n + 1 }, (_, i) => {
    const d = 1 - i / n;
    const j = () => (Math.random() * 2 - 1) * d;
    return { translate: `${(amp * j()).toFixed(1)}px ${(amp * j()).toFixed(1)}px`, rotate: `${(rot * j()).toFixed(2)}deg` };
  });
  el.animate(frames, { duration });
}

interface MenuOption { label: string; sub?: string; disabled?: boolean; action: () => void }

/** DOM overlay: numbers, buttons, the card menu, the sale rollup and banners. Commands go straight to the controller. */
export class Hud {
  speed = 1.5;
  onNewRun = () => {};
  /** This pointerdown only closed the card menu: the table click must not also sell. */
  dismissed = false;
  private ctrl!: StageController;
  private director!: RevealDirector;
  private profile!: Profile;
  private readonly data: GameData;
  private readonly ticker: Ticker;
  private readonly audio: AudioDirector;
  private rollupId = 0;
  private bannerId = 0;
  private justDragged = false;   // the click that follows a drag must not also move the card
  private lastFill = Infinity;   // quota bar share at the last refresh: the bill twitches when it rises
  private money = 0;             // on display: follows the replayed events, so a settlement counts up sale by sale
  private moneyId = 0;
  private pipId = 0;             // bumps when the hint changes: pip sounds of an older hint are dropped
  private flights: Promise<void>[] = []; // sale money still in the air
  private dex = new Set<CardId>(); // cards ever revealed, on display: the profile already has the pack's unrevealed ones

  constructor(data: GameData, ticker: Ticker, audio: AudioDirector) {
    this.data = data;
    this.ticker = ticker;
    this.audio = audio;
    $('buy').onclick = () => this.act(() => this.ctrl.buyPack());
    $('settle').onclick = () => this.act(() => this.ctrl.settle());
    $('go').onclick = () => this.go();
    for (const b of $('speed').querySelectorAll<HTMLButtonElement>('button')) {
      b.onclick = () => this.setSpeed(Number(b.dataset.speed));
    }
    addEventListener('pointerdown', (e) => {
      const menu = $('menu');
      this.dismissed = !menu.hidden && !menu.contains(e.target as Node);
      if (this.dismissed) this.closeMenu();
    }, true);
    this.setSpeed(this.speed);
  }

  bind(ctrl: StageController, director: RevealDirector, profile: Profile): void {
    this.ctrl = ctrl;
    this.director = director;
    this.profile = profile;
    $('modal').hidden = true;
    this.hideHint();
    this.lastFill = Infinity;
    this.money = ctrl.run.money;
    this.moneyId++; // the last run's count-up must not land on the new run's money
    $('money').textContent = fmt(this.money);
    this.dex = new Set(profile.collection);
    $('dex').textContent = `${this.dex.size}/${this.data.cards.length}`;
    this.refresh();
  }

  /** The big button does whatever comes next; Enter presses it too. */
  go(): void {
    const go = $('go') as HTMLButtonElement;
    const c = this.ctrl;
    const kind = go.dataset.kind;
    if (!go.disabled && !this.director.locked) this.act(() => (kind === 'counter' ? c.toCounter() : kind === 'open' ? c.openPack(0) : kind === 'buy' ? c.buyPack() : c.settle()));
  }

  /** A card revealed for the first time ever: the dex count goes up with a bump. */
  collect(id: CardId): void {
    if (this.dex.has(id)) return;
    this.dex.add(id);
    $('dex').textContent = `${this.dex.size}/${this.data.cards.length}`;
    $('dex').animate([{ transform: 'scale(1.7)', color: '#ff3b5c' }, { transform: 'none' }], { duration: 500, easing: 'ease-out' });
  }

  get canAct(): boolean {
    return !this.director.busy && this.ctrl.run.status === 'playing';
  }

  /** Runs a player command if nothing is animating. */
  act(command: () => void): void {
    if (!this.canAct) return;
    this.closeMenu();
    command();
    this.refresh();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.ticker.speed = speed;
    for (const b of $('speed').querySelectorAll<HTMLButtonElement>('button')) {
      b.classList.toggle('on', Number(b.dataset.speed) === speed);
    }
  }

  refresh(): void {
    const c = this.ctrl;
    const r = c.run;
    const busy = this.director.busy;
    $('stage').textContent = `${r.stage} / ${c.lastStage}`;
    $('quota').textContent = fmt(c.quota);
    if (!busy) this.showMoney(r.money); // mid-replay, the events move it
    $('tickets').textContent = String(r.tickets);
    const projected = r.status === 'playing' ? c.projectedMoney : r.money;
    const fill = Math.min(1, projected / c.quota);
    $('bar').style.width = `${fill * 100}%`;
    if (r.status === 'playing' && fill > this.lastFill) this.twitch(fill);
    this.lastFill = fill;
    $('top').classList.toggle('met', projected >= c.quota);
    const buy = $('buy') as HTMLButtonElement;
    buy.disabled = busy || !c.canBuyPack;
    buy.textContent = r.shelf.inStock(c.fx) ? `팩 구매 ${fmt(c.packPrice)} · 재고 ${c.fx.stock - r.shelf.bought}` : '진열대 품절';
    const settle = $('settle') as HTMLButtonElement;
    settle.disabled = busy || !c.canSettle;
    const short = c.quota - projected;
    settle.textContent = short > 0 ? `결산 · ${fmt(short)} 부족` : `결산 −${fmt(c.quota)}`;
    const go = $('go') as HTMLButtonElement;
    const kind = c.front ? 'counter' : r.table.length ? 'open' : c.canSettle || !c.canBuyPack ? 'settle' : 'buy';
    go.dataset.kind = kind;
    go.textContent = { counter: '계산대로 →', open: `팩 뜯기 · ${r.table.length}`, buy: buy.textContent, settle: settle.textContent }[kind];
    go.disabled = busy || r.status !== 'playing' || (kind === 'buy' && buy.disabled) || (kind === 'settle' && settle.disabled);
    buy.hidden = kind === 'buy';
    settle.hidden = kind === 'settle';
    this.renderPockets(busy);
    this.renderCounter(busy);
  }

  /** The quota bill jolts as the bar fills: the fuller it gets, the harder it shakes. */
  private twitch(fill: number): void {
    const k = fill ** 2;
    jolt($('bill'), 1.5 + 10 * k, 0.6 + 5 * k, 220 + 380 * fill);
    $('bar').animate([{ filter: `brightness(${1.6 + fill})` }, { filter: 'none' }], { duration: 300 + 300 * fill });
  }

  /** Money on display. A rise counts up in hops, each one ticking and popping the number; the bigger the gain, the harder the wallet twitches. */
  showMoney(v: number): void {
    const from = this.money;
    const gain = v - from;
    if (Math.abs(gain) < 0.005) return;
    this.money = v;
    const el = $('money');
    const id = ++this.moneyId;
    // "+$4.70" / "−$20.00" under the money, one at a time
    el.parentElement!.querySelector('.gain')?.remove();
    const tag = document.createElement('i');
    tag.className = gain > 0 ? 'gain' : 'gain loss';
    tag.textContent = `${gain > 0 ? '+' : '−'}${fmt(Math.abs(gain))}`;
    tag.onanimationend = () => tag.remove();
    el.parentElement!.append(tag);
    if (gain < 0) { el.textContent = fmt(v); return; }
    const k = Math.min(1, gain / Math.max(1, from)); // relative to what was there
    const hops = 3 + Math.round(4 * k);
    for (let i = 1; i <= hops; i++) {
      setTimeout(() => { // real time, like the rollup: readable at skip speed
        if (id !== this.moneyId) return;
        el.textContent = fmt(from + (gain * i) / hops);
        this.audio.cue('cash', 0.5 + 0.5 * k, i * 2);
        if (reducedMotion()) return;
        el.animate([{ scale: '1' }, { scale: `${1.15 + 0.25 * k + 0.05 * i}` }, { scale: '1' }], { duration: 150, easing: 'ease-out' });
        if (i === hops) jolt($('wallet'), 2 + 8 * k, 1 + 4 * k, 260 + 240 * k);
      }, i * 80);
    }
  }

  /** A sale's money flies in an arc from the receipt into the wallet, coins trailing, and counts up there as it lands. */
  flyMoney(amount: number, money: number): void {
    if (reducedMotion()) return this.showMoney(money);
    const from = ($('rollup').querySelector('.r-total') ?? $('sale')).getBoundingClientRect();
    const to = $('money').getBoundingClientRect();
    const [x0, y0, x1, y1] = [from.left + from.width / 2, from.top + from.height / 2, to.left + to.width / 2, to.top + to.height / 2];
    const bits = Array.from({ length: 5 }, (_, i) => {
      const el = document.createElement('b');
      el.className = i ? 'coin' : 'fly';
      el.textContent = i ? '' : `+${fmt(amount)}`;
      document.body.append(el);
      return { el, lag: i * 0.05, side: (Math.random() - 0.5) * 60 };
    });
    const lift = 70 + Math.random() * 40;
    const flight = 0.5;
    this.flights.push(this.ticker.tween(flight + 0.2, (T) => {
      for (const b of bits) {
        const t = Math.min(1, Math.max(0, (T * (flight + 0.2) - b.lag) / flight));
        const e = t * t; // speeds up into the wallet
        const x = x0 + (x1 - x0) * e + b.side * Math.sin(t * Math.PI);
        const y = y0 + (y1 - y0) * e - lift * Math.sin(t * Math.PI);
        b.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${1 - 0.5 * e})`;
        b.el.style.opacity = t > 0 && t < 1 ? '1' : '0';
      }
    }, linear).then(() => {
      for (const b of bits) b.el.remove();
      this.showMoney(money);
    }));
  }

  /** Waits for the sale money in the air to land (before the quota goes out). */
  async landed(): Promise<void> {
    await Promise.all(this.flights);
    this.flights = [];
  }

  /** Under the revealed card: its rarity pips, sale price and the combos it could join (GDD 8 족보 하이라이트). `fresh`: just revealed, the pips pop in one by one. */
  showHint(fresh = false): void {
    const c = this.ctrl;
    if (!c.front) return this.hideHint();
    const rarity = this.data.card.get(c.front.card)!.rarity;
    const rank = this.data.rarities.find((r) => r.id === rarity)!.order + 1;
    const pips = this.data.rarities.map((_, i) => `<i style="--i:${i}"${i < rank ? ' class="on"' : ''}></i>`).join('');
    const id = ++this.pipId;
    if (fresh) for (let i = 0; i < rank; i++) setTimeout(() => { if (id === this.pipId) this.audio.cue('pip', 0.7, i); }, 100 + 70 * i);
    const seen = new Set<string>();
    const combos: string[] = [];
    for (const { state } of c.openSlots()) {
      if (seen.has(state.def.id)) continue;
      seen.add(state.def.id);
      const total = state.def.slots.length;
      combos.push(`<span class="${state.emptySlots === 1 ? 'near' : ''}">${state.def.name} <small>${total - state.emptySlots}/${total}</small></span>`);
    }
    $('hint').innerHTML = `<div class="pips${fresh ? ' fresh' : ''}" style="--c:${RARITY_COLOR[rarity][0]}">${pips}</div><b><small>판매가</small> ${fmt(c.quote().total)}</b>${combos.length ? `<div class="combos">${combos.join('')}</div>` : ''}`;
    $('hint').classList.add('show');
  }

  /**
   * Screen rows (px) the revealed card may use: below any part of the top bar over the middle of the screen, above the price hint.
   * Also parks the hint just above the binder strip (portrait) or the buttons, so it never runs into them.
   */
  cardBand(): [number, number] {
    const floor = $(matchMedia('(max-aspect-ratio: 3/4)').matches ? 'binder' : 'actions').getBoundingClientRect().top;
    $('hint').style.bottom = `${innerHeight - floor + 8}px`;
    let top = 10;
    for (const id of ['bill', 'wallet', 'speed']) {
      const r = $(id).getBoundingClientRect();
      if (r.right > innerWidth * 0.32 && r.left < innerWidth * 0.68) top = Math.max(top, r.bottom + 6);
    }
    return [top, floor - 8 - 130]; // 130: the rarity pips, the price tag and up to three lines of combos
  }

  /** Screen position (-1..1) of the sale counter or the binder panel: where a card flies to. */
  anchor(panel: 'sale' | 'binder'): [number, number] {
    const r = $(panel).getBoundingClientRect();
    return [(r.left + r.right) / innerWidth - 1, 1 - (r.top + r.bottom) / innerHeight];
  }

  hideHint(): void {
    this.pipId++; // pips still to ring stay quiet
    $('hint').classList.remove('show');
  }

  /** Right click / swipe left: register in a combo, store, or sell (GDD 8 바인더 우클릭 메뉴). */
  openCardMenu(from: Source, x: number, y: number): void {
    if (!this.canAct) return;
    const c = this.ctrl;
    const r = c.run;
    if (from === 'hand' ? !c.front : r.binder.item(from).state === 'grading') return;
    const options: MenuOption[] = [];
    for (const { state, slot } of c.openSlots(from)) {
      const total = state.def.slots.length;
      const after = total - state.emptySlots + 1;
      options.push({
        label: `족보 등록 · ${state.def.name}`,
        sub: after === total ? `${after}/${total} 완성! ×${state.def.baseMult}` : `${after}/${total}`,
        action: () => c.register(state.def.id, slot, from),
      });
    }
    if (from === 'hand') {
      const room = r.binder.hasRoom(c.fx.storageSlots);
      options.push({ label: '보관', sub: `${r.binder.storage.length}/${c.fx.storageSlots}칸`, disabled: !room, action: () => c.store() });
    }
    options.push({ label: '계산대에 올리기', sub: fmt(c.quote(from).total), action: () => c.toCounter(from) });
    const menu = $('menu');
    menu.replaceChildren(...options.map((o) => {
      const b = document.createElement('button');
      b.innerHTML = `${o.label}${o.sub ? `<small>${o.sub}</small>` : ''}`;
      b.disabled = !!o.disabled;
      b.onclick = () => this.act(o.action);
      return b;
    }));
    menu.hidden = false;
    menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(y, innerHeight - menu.offsetHeight - 8)}px`;
  }

  closeMenu(): void {
    $('menu').hidden = true;
  }

  /** Sale price rollup: base, then one step per multiplier with a rising "탕" (GDD 9 판매 연출). */
  async rollup(price: PriceBreakdown): Promise<void> {
    const id = ++this.rollupId;
    const card = this.data.card.get(price.card)!;
    const name = this.data.characters.find((ch) => ch.id === card.char)!.name;
    const el = $('rollup');
    el.innerHTML = `<div class="r-name">${name} <small>${card.rarity}</small></div><div class="r-lines"><div>${fmt(price.base)} <span>기본가</span></div></div><div class="r-total">${fmt(price.base)}</div>`;
    el.classList.add('show');
    const lines = el.querySelector('.r-lines')!;
    const total = el.querySelector<HTMLElement>('.r-total')!;
    let v = price.base;
    for (const [i, s] of price.steps.entries()) {
      const from = v;
      v *= s.mult;
      lines.insertAdjacentHTML('beforeend', `<div>×${s.mult.toFixed(2)} <span>${s.label}</span></div>`);
      this.audio.cue('tang', 1, i);
      await this.ticker.tween(0.16, (t) => { total.textContent = fmt(from + (v - from) * t); }, linear);
    }
    total.textContent = fmt(price.total);
    setTimeout(() => { if (id === this.rollupId) el.classList.remove('show'); }, 1600); // real time: stays readable at skip speed
  }

  async banner(title: string, sub = ''): Promise<void> {
    const el = $('banner');
    el.innerHTML = `<b>${title}</b><span>${sub}</span>`;
    el.classList.add('show');
    const id = ++this.bannerId;
    setTimeout(() => { if (id === this.bannerId) el.classList.remove('show'); }, 1100); // real time, like the rollup
    await this.ticker.wait(1.1);
  }

  /** shortcut: the merchant only lists its offer; buying goods comes with M4. */
  merchant(offer: readonly Goods[]): void {
    this.modal('잡상인', `<p>굿즈 거래는 M4에서 열립니다.</p><ul>${offer.map((g) => `<li>${'★'.repeat(g.star)} ${g.name} <small>티켓 ${this.ctrl.goodsCost(g.id)}</small></li>`).join('')}</ul><p>보유 티켓 ${this.ctrl.run.tickets}</p>`,
      '다음 스테이지', () => this.ctrl.leaveMerchant());
  }

  runEnded(cleared: boolean, stagesCleared: number, shortBy?: number): void {
    this.modal(cleared ? '최종 클리어!' : '게임 오버',
      `${shortBy ? `<p>가진 카드를 모두 팔아도 납부금이 ${fmt(shortBy)} 모자라요.</p>` : ''}<p>${stagesCleared} / ${this.ctrl.lastStage} 스테이지 클리어</p><p>도감 ${this.profile.collection.size} / ${this.data.cards.length}</p>`,
      '새 런', () => this.onNewRun());
  }

  private modal(title: string, body: string, button: string, action: () => void): void {
    const el = $('modal');
    el.innerHTML = `<div class="panel"><h2>${title}</h2>${body}<button>${button}</button></div>`;
    el.querySelector('button')!.onclick = () => {
      if (this.director.busy) return;
      el.hidden = true;
      action();
      this.refresh();
    };
    el.hidden = false;
    el.querySelector('button')!.focus(); // keyboard: Enter goes on
  }

  private renderPockets(busy: boolean): void {
    const c = this.ctrl;
    const r = c.run;
    const pockets: HTMLElement[] = [];
    for (let i = 0; i < c.fx.storageSlots; i++) {
      const it = r.binder.storage[i];
      const b = document.createElement('button');
      b.className = 'pocket';
      if (!it) {
        b.disabled = true;
      } else {
        const price = it.state === 'grading' ? 'QSA 감정 중' : r.status === 'playing' ? fmt(c.quote(i).total) : ''; // quote() only works mid-stage
        b.innerHTML = `${this.thumb(it.card, it.state === 'stored' && it.isNew, it.state === 'slab' ? it.grade : undefined)}<small>${price}</small>`;
        b.classList.toggle('grading', it.state === 'grading');
        b.disabled = busy || it.state === 'grading';
        b.title = `${this.label(it.card)} · 클릭 또는 계산대로 끌기: 계산대에 올리기 · 우클릭: 족보 등록`;
        b.onclick = () => { if (!this.justDragged) this.act(() => c.toCounter(i)); };
        b.oncontextmenu = (e) => { e.preventDefault(); this.openCardMenu(i, e.clientX, e.clientY); };
        this.draggable(b, 'sale', () => c.toCounter(i));
      }
      pockets.push(b);
    }
    $('pockets').replaceChildren(...pockets);
  }

  /** The counter: cards put up for sale this stage, each back to the binder by click or drag. */
  private renderCounter(busy: boolean): void {
    const c = this.ctrl;
    const r = c.run;
    const room = r.binder.hasRoom(c.fx.storageSlots);
    $('counter').replaceChildren(...r.counter.map((it, i) => {
      const card = this.data.card.get(it.card)!;
      const name = this.data.characters.find((ch) => ch.id === card.char)!.name;
      const b = document.createElement('button');
      b.className = 'line';
      b.innerHTML = `${this.thumb(it.card, it.isNew, it.grade)}<b>${name}</b> <i class="r-${card.rarity}">${card.rarity}${it.grade ? ` · ${it.grade.grade}등급` : ''}</i><span>${fmt(c.quoteCounter(i).total)}</span>`;
      b.disabled = busy || r.status !== 'playing';
      b.title = room ? '클릭 또는 바인더로 끌기: 보관' : '바인더 보관 칸이 꽉 찼어요';
      const store = () => { if (room) c.storeFromCounter(i); };
      b.onclick = () => { if (!this.justDragged) this.act(store); };
      this.draggable(b, 'binder', store);
      return b;
    }));
    $('counter-total').textContent = r.counter.length ? fmt(c.counterValue) : '';
  }

  /** Card picture; a slab carries its QSA grade in the corner. */
  private thumb(id: CardId, isNew: boolean, grade?: Grade): string {
    const card = this.data.card.get(id)!;
    const char = this.data.characters.find((ch) => ch.id === card.char)!;
    return `<span class="thumb"><img src="${cardThumb(card, char, isNew)}" alt="${this.label(id)}" draggable="false">${grade ? `<em>${grade.grade}</em>` : ''}</span>`;
  }

  private label(id: CardId): string {
    const card = this.data.card.get(id)!;
    return `${this.data.characters.find((ch) => ch.id === card.char)!.name} ${card.rarity}`;
  }

  /** Drag `el` onto the `target` panel to run `drop`; a press that doesn't move stays a plain click. */
  private draggable(el: HTMLElement, target: 'binder' | 'sale', drop: () => void): void {
    el.onpointerdown = (down) => {
      if (down.button !== 0 || !this.canAct) return;
      const panel = $(target);
      const over = (e: PointerEvent) => !!document.elementFromPoint(e.clientX, e.clientY)?.closest(`#${target}`);
      let ghost: HTMLElement | undefined;
      const move = (e: PointerEvent) => {
        if (!ghost && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6) return;
        if (!ghost) {
          ghost = (el.querySelector('.thumb') ?? el).cloneNode(true) as HTMLElement; // the card picture, whichever panel it leaves
          ghost.classList.add('ghost');
          document.body.append(ghost);
          el.classList.add('lifted');
        }
        ghost.style.left = `${e.clientX}px`;
        ghost.style.top = `${e.clientY}px`;
        panel.classList.toggle('drop', over(e));
      };
      const up = (e: PointerEvent) => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
        panel.classList.remove('drop');
        if (!ghost) return;
        ghost.remove();
        el.classList.remove('lifted');
        this.justDragged = true;
        setTimeout(() => { this.justDragged = false; });
        if (e.type === 'pointerup' && over(e)) this.act(drop);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    };
  }
}
