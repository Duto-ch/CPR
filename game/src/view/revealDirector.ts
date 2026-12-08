import * as THREE from 'three';
import type { Rarity } from '../data/schema.ts';
import type { GameData } from '../domain/data.ts';
import type { GameEvent, HandCard } from '../domain/events.ts';
import type { StageController } from '../domain/stageController.ts';
import type { AudioDirector } from './audio.ts';
import { CardView } from './cardView.ts';
import type { Fx } from './fx.ts';
import { fmt, type Hud } from './hud.ts';
import { GRReveal, TierReveal, type IRevealEffect } from './reveal.ts';
import { easeInOut, linear, type Scene3D } from './scene3d.ts';
import { glowTexture, packTexture } from './textures.ts';

const STACK = new THREE.Vector3(0, 0.55, 0);
const REVEAL = new THREE.Vector3(0, 0.25, 2);

/** A sealed pack with a tear strip on top. */
class PackView {
  readonly group = new THREE.Group();
  readonly body: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial[]>;
  readonly strip: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  readonly glow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    const side = new THREE.MeshBasicMaterial({ color: '#8f9bb8' });
    const front = new THREE.MeshBasicMaterial({ map: packTexture() });
    this.body = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.9, 0.16), [side, side, side, side, front, side]);
    this.strip = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.36, 0.17), new THREE.MeshBasicMaterial({ color: '#e6ebf5', transparent: true }));
    this.strip.position.y = 1.95 - 0.18;
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(6, 7.5), new THREE.MeshBasicMaterial({
      map: glowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.glow.position.z = -0.2;
    this.group.add(this.glow, this.body, this.strip);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of [this.body, this.strip, this.glow]) m.geometry.dispose();
    for (const m of [...this.body.material, this.strip.material, this.glow.material]) m.dispose();
  }
}

/**
 * Plays domain events one after another (GDD 11-4). The domain has already moved on when an event arrives;
 * the player can't act until the queue drains, so the table catches up before the next command.
 */
export class RevealDirector {
  private ctrl?: StageController;
  private readonly queue: GameEvent[] = [];
  private running = false;
  private stack: CardView[] = [];     // stack[0] = the front card (domain hand[0])
  private pack?: PackView;
  private lastRarity?: Rarity;
  private streak = 0;
  private quotaMet = false;
  private readonly effects: Record<Rarity, IRevealEffect>;
  private readonly data: GameData;
  private readonly scene: Scene3D;
  private readonly fx: Fx;
  private readonly audio: AudioDirector;
  private readonly hud: Hud;

  constructor(data: GameData, scene: Scene3D, fx: Fx, audio: AudioDirector, hud: Hud) {
    this.data = data;
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.hud = hud;
    this.effects = {
      C: new TierReveal('C'), U: new TierReveal('U'), R: new TierReveal('R'), RR: new TierReveal('RR'),
      SR: new TierReveal('SR'), SSR: new TierReveal('SSR'), UR: new TierReveal('UR'), GR: new GRReveal(),
    };
  }

  get busy(): boolean {
    return this.running || this.queue.length > 0;
  }

  /** New run: clear the table. Events queue up until bind(). */
  reset(): void {
    this.ctrl = undefined;
    this.queue.length = 0;
    for (const c of this.stack) c.dispose();
    this.stack = [];
    this.pack?.dispose();
    this.pack = undefined;
    this.lastRarity = undefined;
  }

  bind(ctrl: StageController): void {
    this.ctrl = ctrl;
    if (!this.running) void this.drain();
  }

  push(e: GameEvent): void {
    this.queue.push(e);
    if (this.ctrl && !this.running) void this.drain();
  }

  /** Click during an animation: finish everything queued right away. */
  skip(): void {
    if (this.busy) this.scene.ticker.speed = Infinity;
  }

  private async drain(): Promise<void> {
    this.running = true;
    while (this.queue.length) {
      try {
        await this.play(this.queue.shift()!);
        this.hud.refresh();
      } catch (err) {
        console.error(err); // keep draining: a stuck queue would lock all input
      }
    }
    this.running = false;
    this.scene.ticker.speed = this.hud.speed;
    this.hud.refresh();
  }

  private async play(e: GameEvent): Promise<void> {
    const c = this.ctrl!;
    switch (e.type) {
      case 'stageStarted':
        this.quotaMet = c.run.money >= c.quota;
        this.audio.cue('stage');
        await this.hud.banner(`스테이지 ${e.stage}`, `납부금 ${fmt(e.quota)} · 무료 팩 ${e.freePacks}`);
        break;
      case 'packOpened': await this.openPack(e.cards, e.god); break;
      case 'cardRevealed': await this.reveal(); break;
      case 'cardSold':
        if (e.from === 'hand') void this.fly('sale');
        await this.hud.rollup(e.price);
        if (!this.quotaMet && c.run.money >= c.quota) {
          this.quotaMet = true;
          this.audio.cue('complete');
          void this.fx.flash('#ffd75e', 0.25, 0.4);
          await this.hud.banner('납부금 달성!', '결산할 수 있어요');
        }
        break;
      case 'cardStored': await this.fly('binder'); break;
      case 'comboRegistered': if (e.from === 'hand') await this.fly('binder'); break;
      case 'comboCompleted':
        this.audio.cue('complete');
        await this.hud.banner(`족보 완성! ${c.run.binder.book.get(e.combo).def.name}`, e.tickets ? `결산 때 티켓 +${e.tickets}` : '');
        break;
      case 'packBought': this.audio.cue('coin', 0.5); break;
      case 'stageSettled':
        this.audio.cue('coin');
        await this.hud.banner('결산', `납부 ${fmt(e.paid)} · 이자 +${fmt(e.interest)} · 티켓 +${e.tickets}`);
        break;
      case 'merchantOpened': this.hud.merchant(e.offer); break;
      case 'runEnded': this.hud.runEnded(e.cleared, e.stagesCleared); break;
      default: break; // market, QSA and goods views arrive with M3 (binder) and M4 (merchant, QSA)
    }
  }

  private async openPack(cards: HandCard[], god: boolean): Promise<void> {
    const { ticker } = this.scene;
    const pack = (this.pack = new PackView());
    this.scene.scene.add(pack.group);
    this.audio.cue('whoosh');
    await ticker.tween(0.35, (t) => { pack.group.position.y = -7 + (7 + STACK.y) * t; });

    // pack-level hints: god pack = rainbow aura, any SSR+ inside = gold glow (GDD 9)
    const order = (r: Rarity) => this.data.rarities.find((x) => x.id === r)!.order;
    const top = Math.max(...cards.map((h) => order(this.data.card.get(h.card)!.rarity)));
    const glow = pack.glow.material;
    if (god) {
      this.audio.cue('god');
      void this.hud.banner('갓팩!', '7장 모두 SR 이상');
      await ticker.tween(1.6, (t) => { glow.color.setHSL((t * 2.5) % 1, 1, 0.6); glow.opacity = Math.min(1, t * 3); }, linear);
    } else if (top >= order('SSR')) {
      this.audio.cue('shimmer');
      glow.color.set('#ffd75e');
      await ticker.tween(0.8, (t) => { glow.opacity = 0.4 + 0.6 * Math.sin(t * Math.PI * 1.5); }, linear);
    }

    // tear the strip, cards slide out of the top, the pack drops away
    const views = cards.map((h, i) => {
      const card = this.data.card.get(h.card)!;
      const v = new CardView(card, this.data.characters.find((ch) => ch.id === card.char)!, h.isNew);
      v.group.position.set(0, STACK.y, -0.05 - 0.004 * i);
      this.scene.scene.add(v.group);
      return v;
    });
    this.audio.cue('tear');
    await ticker.tween(0.3, (t) => {
      pack.strip.position.set(1.4 * t, 1.77 + 1.6 * t, 0);
      pack.strip.rotation.z = -0.9 * t;
      pack.strip.material.opacity = 1 - t;
    });
    const glowFrom = glow.opacity;
    await ticker.tween(0.45, (t) => {
      pack.body.position.y = -7 * t;
      glow.opacity = glowFrom * (1 - t);
      for (const v of views) v.group.position.y = STACK.y + 1.6 * Math.min(1, t * 2);
    });
    pack.dispose();
    this.pack = undefined;
    await ticker.tween(0.25, (t) => views.forEach((v, i) => {
      v.group.position.set(i * 0.03 * t, STACK.y + 1.6 * (1 - t) - i * 0.03 * t, (0.2 - i * 0.02) * t);
    }), easeInOut);
    this.stack = views;
  }

  private async reveal(): Promise<void> {
    const card = this.stack[0];
    if (!card || card.revealed) return this.hud.showHint(); // same front card again (e.g. after a storage action)
    const rarity = card.card.rarity;
    this.streak = rarity === this.lastRarity ? this.streak + 1 : 0;
    this.lastRarity = rarity;
    const from = card.group.position.clone();
    this.audio.cue('whoosh', 0.4);
    await this.scene.ticker.tween(0.22, (t) => {
      card.group.position.lerpVectors(from, REVEAL, t);
      card.group.scale.setScalar(1 + 0.12 * t);
    });
    await this.effects[rarity].play(card, {
      scene: this.scene, fx: this.fx, audio: this.audio,
      intensity: Math.max(0.55, 1 - 0.15 * this.streak),
      seconds: this.data.rarities.find((r) => r.id === rarity)!.revealSeconds,
    });
    card.revealed = true;
    this.hud.showHint();
  }

  /** Front card flies to the sale counter or the binder panel. */
  private async fly(to: 'sale' | 'binder'): Promise<void> {
    const card = this.stack.shift();
    if (!card) return;
    this.hud.hideHint();
    const right = to === 'sale';
    const target = this.scene.toWorld(...this.hud.anchor(to));
    const from = card.group.position.clone();
    const scale = card.group.scale.x;
    this.audio.cue('whoosh', 0.6);
    await this.scene.ticker.tween(0.3, (t) => {
      card.group.position.lerpVectors(from, target, t);
      card.group.scale.setScalar(scale * (1 - 0.7 * t));
      card.group.rotation.z = (right ? -0.4 : 0.4) * t;
    }, easeInOut);
    card.dispose();
  }
}
