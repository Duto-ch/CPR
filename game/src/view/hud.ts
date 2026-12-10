import type { Goods } from '../data/schema.ts';
import type { GameData } from '../domain/data.ts';
import type { Source } from '../domain/events.ts';
import type { PriceBreakdown } from '../domain/price.ts';
import type { Profile } from '../domain/profile.ts';
import type { StageController } from '../domain/stageController.ts';
import type { AudioDirector } from './audio.ts';
import type { RevealDirector } from './revealDirector.ts';
import { linear, type Ticker } from './scene3d.ts';

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
export const fmt = (v: number) => (Math.abs(v) < 1000 ? `$${v.toFixed(2)}` : `$${compact.format(v)}`);
const $ = (id: string) => document.getElementById(id)!;

interface MenuOption { label: string; sub?: string; disabled?: boolean; action: () => void }

/** DOM overlay: numbers, buttons, the card menu, the sale rollup and banners. Commands go straight to the controller. */
export class Hud {
  speed = 1;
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

  constructor(data: GameData, ticker: Ticker, audio: AudioDirector) {
    this.data = data;
    this.ticker = ticker;
    this.audio = audio;
    $('open').onclick = () => this.act(() => this.ctrl.openPack());
    $('buy').onclick = () => this.act(() => this.ctrl.buyPack());
    $('settle').onclick = () => this.act(() => this.ctrl.settle());
    for (const b of $('speed').querySelectorAll<HTMLButtonElement>('button')) {
      b.onclick = () => this.setSpeed(Number(b.dataset.speed) || Infinity);
    }
    addEventListener('pointerdown', (e) => {
      const menu = $('menu');
      this.dismissed = !menu.hidden && !menu.contains(e.target as Node);
      if (this.dismissed) this.closeMenu();
    }, true);
    this.setSpeed(1);
  }

  bind(ctrl: StageController, director: RevealDirector, profile: Profile): void {
    this.ctrl = ctrl;
    this.director = director;
    this.profile = profile;
    $('modal').hidden = true;
    this.hideHint();
    this.refresh();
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
      b.classList.toggle('on', (Number(b.dataset.speed) || Infinity) === speed);
    }
  }

  refresh(): void {
    const c = this.ctrl;
    const r = c.run;
    const busy = this.director.busy;
    $('stage').textContent = `${r.stage} / ${c.lastStage}`;
    $('quota').textContent = fmt(c.quota);
    $('money').textContent = fmt(r.money);
    $('tickets').textContent = String(r.tickets);
    $('bar').style.width = `${Math.min(100, (r.money / c.quota) * 100)}%`;
    $('top').classList.toggle('met', r.money >= c.quota);
    const idle = !busy && r.status === 'playing' && !r.hand.length;
    const open = $('open') as HTMLButtonElement;
    open.disabled = !(idle && r.shelf.freeLeft > 0);
    open.textContent = `무료 팩 뜯기 (${r.shelf.freeLeft})`;
    const buy = $('buy') as HTMLButtonElement;
    buy.disabled = !(idle && c.canBuyPack);
    buy.textContent = r.shelf.inStock(c.fx) ? `팩 구매 ${fmt(c.packPrice)} · 재고 ${c.fx.stock - r.shelf.bought}` : '진열대 품절';
    const settle = $('settle') as HTMLButtonElement;
    settle.disabled = busy || !c.canSettle;
    settle.textContent = `결산 −${fmt(c.quota)}`;
    this.renderPockets(busy);
  }

  /** Under the revealed card: its sale price and the combos it could join (GDD 8 족보 하이라이트). */
  showHint(): void {
    const c = this.ctrl;
    if (!c.front) return this.hideHint();
    const seen = new Set<string>();
    const combos: string[] = [];
    for (const { state } of c.openSlots()) {
      if (seen.has(state.def.id)) continue;
      seen.add(state.def.id);
      const total = state.def.slots.length;
      combos.push(`<span class="${state.emptySlots === 1 ? 'near' : ''}">${state.def.name} <small>${total - state.emptySlots}/${total}</small></span>`);
    }
    $('hint').innerHTML = `<b><small>판매가</small> ${fmt(c.quote().total)}</b>${combos.length ? `<div class="combos">${combos.join('')}</div>` : ''}`;
    $('hint').classList.add('show');
  }

  /** Screen position (-1..1) of the sale counter or the binder panel: where a card flies to. */
  anchor(panel: 'sale' | 'binder'): [number, number] {
    const r = $(panel).getBoundingClientRect();
    return [(r.left + r.right) / innerWidth - 1, 1 - (r.top + r.bottom) / innerHeight];
  }

  hideHint(): void {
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
    options.push({ label: '판매', sub: fmt(c.quote(from).total), action: () => c.sell(from) });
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

  runEnded(cleared: boolean, stagesCleared: number): void {
    this.modal(cleared ? '최종 클리어!' : '게임 오버',
      `<p>${stagesCleared} / ${this.ctrl.lastStage} 스테이지 클리어</p><p>도감 ${this.profile.collection.size} / ${this.data.cards.length}</p>`,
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
        const card = this.data.card.get(it.card)!;
        const name = this.data.characters.find((ch) => ch.id === card.char)!.name;
        const price = it.state === 'grading' ? 'QSA 감정 중' : r.status === 'playing' ? fmt(c.quote(i).total) : ''; // quote() only works mid-stage
        b.innerHTML = `<b>${name}</b> <i class="r-${card.rarity}">${card.rarity}</i><small>${price}</small>`;
        b.disabled = busy || it.state === 'grading';
        b.title = '클릭: 판매 · 우클릭: 족보 등록';
        b.onclick = () => this.act(() => c.sell(i));
        b.oncontextmenu = (e) => { e.preventDefault(); this.openCardMenu(i, e.clientX, e.clientY); };
      }
      pockets.push(b);
    }
    $('pockets').replaceChildren(...pockets);
  }
}
