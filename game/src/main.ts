import './style.css';
import type { CardId, Rarity, SaveProfile } from './data/schema.ts';
import { loadGameData, RARITIES, type GameData } from './domain/data.ts';
import type { Effects } from './domain/effects.ts';
import { EventBus } from './domain/events.ts';
import { PackGenerator } from './domain/packGenerator.ts';
import { Profile } from './domain/profile.ts';
import type { Rng } from './domain/rng.ts';
import { StageController } from './domain/stageController.ts';
import { AudioDirector } from './view/audio.ts';
import { Fx } from './view/fx.ts';
import { Hud } from './view/hud.ts';
import { RevealDirector } from './view/revealDirector.ts';
import { Scene3D } from './view/scene3d.ts';

const PROFILE_KEY = 'cpr.profile';
const data = loadGameData();
const query = new URLSearchParams(location.search);

function loadProfile(): Profile {
  try {
    const save = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Partial<SaveProfile> | null;
    if (save?.version !== 1) return new Profile();
    // user-editable storage: default bad fields instead of dropping the whole save (the collection is progress)
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    return Profile.fromSave({
      version: 1,
      gradingTutorialDone: save.gradingTutorialDone === true,
      collection: (Array.isArray(save.collection) ? save.collection : []).filter((id): id is CardId => typeof id === 'string' && data.card.has(id as CardId)),
      runsPlayed: num(save.runsPlayed), bestStage: num(save.bestStage), clears: num(save.clears),
    });
  } catch {
    return new Profile(); // unreadable save: start fresh rather than refuse to load
  }
}

/** Dev preview: `?pack=GR,UR,SSR|SR,SR` deals these rarities in the first packs; `?god` makes the first bought pack a god pack. */
class PreviewPacks extends PackGenerator {
  private readonly queue: Rarity[][];
  private readonly pool: GameData['byRarity'];

  constructor(d: GameData, spec: string) {
    super(d);
    this.pool = d.byRarity;
    this.queue = spec.split('|').map((p) => p.split(',').filter((r): r is Rarity => RARITIES.includes(r as Rarity)));
  }

  override generate(god: boolean, fx: Effects, rng: Rng): CardId[] {
    const next = this.queue.shift();
    return next?.length ? next.map((r) => rng.pick(this.pool[r]).id) : super.generate(god, fx, rng);
  }
}

const profile = loadProfile();
const save = () => {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile.toSave()));
  } catch {
    // storage blocked or full (e.g. a sandboxed frame): progress lasts until the tab closes instead of crashing the run
  }
};
const scene = new Scene3D(document.getElementById('scene') as HTMLCanvasElement);
const audio = new AudioDirector();
const fx = new Fx(scene, document.getElementById('fx')!);
const hud = new Hud(data, scene.ticker, audio);
const director = new RevealDirector(data, scene, fx, audio, hud);
let ctrl: StageController;

function newRun(): void {
  director.reset();
  const bus = new EventBus();
  bus.onAny((e) => director.push(e));
  bus.on('stageSettled', save);
  bus.on('runEnded', save);
  const seed = query.has('seed') ? Number(query.get('seed')) : (Math.random() * 2 ** 31) >>> 0;
  const packs = import.meta.env.DEV && query.get('pack') ? new PreviewPacks(data, query.get('pack')!) : undefined;
  ctrl = new StageController(data, profile, bus, seed, packs);
  if (import.meta.env.DEV && query.has('god')) {
    ctrl.run.goods.add({ id: 'preview-god', name: '미리보기', star: 1, effect: { type: 'firstPackGodChance', chance: 1 } });
    ctrl.run.money = Math.max(ctrl.run.money, 1000);
  }
  hud.bind(ctrl, director, profile);
  director.bind(ctrl);
}
hud.onNewRun = newRun;
// the HUD panels change size (fonts load, binder pockets fill in, goods add pockets): reframe the table around them
const reframe = new ResizeObserver(() => scene.resize());
for (const id of ['top', 'binder', 'actions']) reframe.observe(document.getElementById(id)!);

// Click a table pack = open it; left click = card onto the counter, right click = binder menu; on touch, swipe right = counter, swipe left = menu (GDD 8).
const canvas = scene.renderer.domElement;
let down: { x: number; y: number; cut?: boolean } | undefined; // cut: this press cut the pack open, so lifting it does nothing more
addEventListener('pointerdown', () => audio.unlock());
canvas.addEventListener('pointerdown', (e) => {
  down = hud.dismissed ? undefined : { x: e.clientX, y: e.clientY, cut: director.tearing };
  if (down?.cut) director.cutTo(e.clientX);
});
canvas.addEventListener('pointerup', (e) => {
  if (!down || e.button === 2) return;
  const dx = e.clientX - down.x;
  const cut = down.cut;
  down = undefined;
  if (director.tearing) return director.finishCut(); // a tap tears it too
  if (cut) return;
  if (director.locked) return;
  if (director.busy) return director.skip();
  if (Math.abs(dx) > 60 && ctrl.front) {
    return dx > 0 ? hud.act(() => ctrl.toCounter()) : hud.openCardMenu('hand', innerWidth / 2 - 120, innerHeight / 2);
  }
  if (ctrl.front) return hud.act(() => ctrl.toCounter());
  const pack = director.packAt(e.clientX, e.clientY);
  if (pack >= 0) hud.act(() => ctrl.openPack(pack));
});
canvas.addEventListener('pointermove', (e) => {
  if (down && director.tearing) { // the pack being opened: drag across it to cut
    down.cut = true;
    director.cutTo(e.clientX);
  }
  const pack = ctrl.front ? -1 : director.packAt(e.clientX, e.clientY);
  director.hover(pack);
  canvas.style.cursor = pack >= 0 ? 'pointer' : '';
});
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  down = undefined; // touch long-press: the finger lifting after the menu opens must not also move the card
  hud.openCardMenu('hand', e.clientX, e.clientY);
});
// Keyboard: Enter / Space = the big button (skips an animation), M = card menu, Esc = close it.
addEventListener('keydown', (e) => {
  if (e.repeat || e.isComposing) return;
  if (e.key === 'Escape') return hud.closeMenu();
  if (e.code === 'KeyM') { // code, not key: the Korean layout types ㅡ there
    hud.openCardMenu('hand', innerWidth / 2 - 120, innerHeight / 2);
    return document.querySelector<HTMLElement>('#menu:not([hidden]) button:not(:disabled)')?.focus();
  }
  if ((e.key !== 'Enter' && e.key !== ' ') || e.target instanceof HTMLButtonElement) return; // a focused button handles its own
  e.preventDefault();
  if (director.tearing) return director.finishCut();
  if (director.locked) return;
  if (director.busy) return director.skip();
  hud.go();
});
addEventListener('pagehide', save);

newRun();
