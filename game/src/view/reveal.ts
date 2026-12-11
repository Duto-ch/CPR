import type { Rarity } from '../data/schema.ts';
import type { AudioDirector, Cue } from './audio.ts';
import type { CardView } from './cardView.ts';
import type { Fx } from './fx.ts';
import { easeInOut, linear, type Scene3D, type Ticker } from './scene3d.ts';
import { RARITY_COLOR } from './textures.ts';

export interface RevealContext {
  scene: Scene3D;
  fx: Fx;
  audio: AudioDirector;
  intensity: number;   // 0..1: lowered when the same rarity comes up again in a row (GDD 9)
  seconds: number;     // rarities.json revealSeconds
}

/** GDD 11-2: one interface, implemented where the reveal can't be expressed as a TierReveal style. */
export interface IRevealEffect {
  play(card: CardView, ctx: RevealContext): Promise<void>;
}

/** What a tier does before and at the flip (GDD 9 table). */
interface TierStyle {
  cue: Cue;
  pre?: 'leak' | 'shake' | 'rays' | 'storm';  // hint while still face down
  silhouette?: boolean;                        // flips in dark, then lights up
  spin?: boolean;                              // 360 before landing face up
  glow?: string;
  foil?: number;                               // frame foil, kept weak so the frame material still shows
  pulse?: number;                              // tinted screen pulse
  flash?: number;                              // white screen flash
  zoom?: number;
  shake?: number;
  stamp?: boolean;
  burst?: { colors: string[]; count: number; confetti?: boolean };
  stop?: number;                               // hit-stop at the impact (real seconds)
  vibe?: number | number[];                    // phone vibration at the impact (ms)
  glare?: boolean;                             // a light band sweeps across the face as it lands
}

/**
 * Rarity climb before a rare flips (GDD 9): the face-down glow starts blue like any R, then steps up
 * purple, pink, red, gold, one step per rank above R, so every rare is a run of "is it going higher?".
 */
const LADDER: Rarity[] = ['R', 'SR', 'SSR', 'UR', 'GR'];
const LADDER_GLOW = ['#4aa3ff', '#a46bff', '#ff7ad9', '#ff3b4f', '#f2c94c'];

async function climb(card: CardView, ctx: RevealContext, rarity: Rarity): Promise<void> {
  const top = LADDER.indexOf(rarity);
  if (top < 1) return;
  const { ticker } = ctx.scene;
  const k = ctx.intensity;
  const base = card.group.scale.x;
  ctx.audio.cue('hum', k);
  await ticker.tween(0.3, (t) => card.setGlow(LADDER_GLOW[0], 0.9 * k * t));
  for (let i = 1; i <= top; i++) {
    ctx.audio.cue('promo', k, i);
    void ctx.fx.flash(LADDER_GLOW[i], 0.14 * k, 0.25);
    ctx.scene.shake(0.02 * i * k);
    card.glow.scale.setScalar(1 + 0.15 * i);
    await ticker.tween(0.32, (t) => {
      card.setGlow(LADDER_GLOW[i], k * (0.9 + 0.4 * Math.sin(t * Math.PI)));
      card.group.scale.setScalar(base * (1 + 0.05 * Math.sin(t * Math.PI)));
    }, linear);
  }
  await ticker.wait(0.12); // a held breath before the flip
}

export const TIER_STYLES: Record<Exclude<Rarity, 'GR'>, TierStyle> = {
  C: { cue: 'tick', burst: { colors: ['#ffffff'], count: 16 } },
  U: { cue: 'chime', glow: '#4cff8a' },
  R: { cue: 'arp3', pre: 'leak', glow: '#4aa3ff', pulse: 0.16 },
  RR: { cue: 'coin', pre: 'shake', glow: '#ffffff', zoom: 0.6, stop: 0.04 },
  SR: { cue: 'hit', pre: 'rays', silhouette: true, glow: '#b9a2ec', shake: 0.08, stamp: true, stop: 0.07, vibe: 30, glare: true, // light lavender, as the frame
    burst: { colors: ['#b9a2ec', '#e6dbfb', '#d3c2f6'], count: 70 } },
  SSR: { cue: 'choir', glow: '#d9b8ff', flash: 0.85, stamp: true, stop: 0.11, vibe: 60, glare: true, // pastel holo, as the frame
    burst: { colors: ['#ffd1f2', '#c6f4ff', '#fff6b8', '#d3c6ff', '#bff7e1'], count: 150 } },
  UR: { cue: 'drop', pre: 'storm', spin: true, glow: '#c9b6ff', foil: 0.3, flash: 0.6, shake: 0.14, stamp: true, stop: 0.16, vibe: [80, 40, 140], glare: true,
    burst: { colors: ['#ff5f6d', '#ffc371', '#7cf29b', '#5ec8ff', '#c9b6ff'], count: 170, confetti: true } },
};

/** A light band sweeps diagonally across the card face. */
const glare = (card: CardView, ticker: Ticker) => ticker.tween(0.45, (t) => { card.fx.glare.value = -0.3 + 1.6 * t; }, linear);

/** C..UR: one parametrized reveal. Timing comes from rarities.json, style from TIER_STYLES. */
export class TierReveal implements IRevealEffect {
  private readonly style: TierStyle;
  private readonly rarity: Rarity;

  constructor(rarity: Exclude<Rarity, 'GR'>) {
    this.rarity = rarity;
    this.style = TIER_STYLES[rarity];
  }

  async play(card: CardView, ctx: RevealContext): Promise<void> {
    const s = this.style;
    const k = ctx.intensity;
    const { ticker } = ctx.scene;
    const pre = s.pre ? 0.35 * ctx.seconds : 0;
    const flip = s.spin ? 0.45 * ctx.seconds : Math.min(0.3, 0.6 * ctx.seconds);
    const hold = Math.max(0, ctx.seconds - pre - flip);
    const bg = ctx.scene.scene.backgroundIntensity;

    // 1. hint while face down: rares climb the glow colors first
    await climb(card, ctx, this.rarity);
    if (s.pre === 'leak') {
      ctx.audio.cue('hum', k);
      await ticker.tween(pre, (t) => card.setGlow(s.glow!, 0.9 * k * Math.sin(t * Math.PI)), linear);
    } else if (s.pre === 'shake') {
      await ticker.tween(pre, (t) => { card.group.rotation.z = Math.sin(t * 60) * 0.05 * k * (1 - t); }, linear);
      card.group.rotation.z = 0;
    } else if (s.pre === 'rays') {
      await ticker.tween(pre, (t) => { card.rays.material.opacity = 0.7 * k * t; card.rays.rotation.z = t; });
    } else if (s.pre === 'storm') {
      ctx.audio.cue('thunder', k);
      await ctx.fx.darken(0.1, pre * 0.4);
      await ctx.fx.lightning();
      await ctx.fx.lightning();
    }

    // 2. flip (UR spins a full turn first; SR flips as a silhouette)
    if (s.silhouette) card.fx.dark.value = 1;
    const turn = s.spin ? Math.PI * 3 : Math.PI;
    await ticker.tween(flip, (t) => { card.body.rotation.y = Math.PI - turn * t; }, easeInOut);
    card.body.rotation.y = 0;

    // 3. impact: rares freeze a beat (hit-stop) with the card punched up, then everything flies
    const base = card.group.scale.x;
    ctx.audio.cue(s.cue, k);
    if (s.stop) {
      ctx.scene.ticker.hitStop(s.stop);
      card.group.scale.setScalar(base * 1.12);
    }
    if (s.vibe) navigator.vibrate?.(s.vibe);
    if (s.glare) void glare(card, ticker);
    if (s.flash) void ctx.fx.flash('#ffffff', s.flash * k);
    if (s.pulse) void ctx.fx.flash(s.glow!, s.pulse * k, 0.3);
    if (s.shake) ctx.scene.shake(s.shake * k);
    if (s.stamp) void ctx.fx.stamp(this.rarity, RARITY_COLOR[this.rarity][0]);
    if (s.burst) {
      const at = card.group.position.clone();
      at.z += 0.3;
      ctx.fx.burst({ at, count: s.burst.count * k, colors: s.burst.colors, ...(s.burst.confetti ? { additive: false, size: 0.18, gravity: 2 } : {}) });
    }
    const zoom = s.zoom ? s.zoom * k : 0;
    await ticker.tween(Math.max(0.25, hold * 0.6), (t) => {
      if (s.silhouette) card.fx.dark.value = 1 - t;
      if (s.stop) card.group.scale.setScalar(base * (1 + 0.12 * (1 - t)));
      if (s.glow) card.setGlow(s.glow, k * (1 - 0.6 * t));
      if (s.foil) card.fx.holo.value = s.foil * t;
      ctx.scene.zoom = zoom * Math.sin(t * Math.PI);
      if (s.pre === 'rays') card.rays.rotation.z += 0.004;
    });

    // 4. settle: rays out, room back to normal
    await Promise.all([
      ticker.tween(Math.max(0.1, hold * 0.4), (t) => { if (s.pre === 'rays') card.rays.material.opacity = 0.7 * k * (1 - t); }),
      s.pre === 'storm' ? ctx.fx.darken(bg, 0.4) : Promise.resolve(),
    ]);
    ctx.scene.zoom = 0;
  }
}

/** GR: time stops, the screen cracks and shatters, the art bursts out of the frame (GDD 9). */
export class GRReveal implements IRevealEffect {
  async play(card: CardView, ctx: RevealContext): Promise<void> {
    const { ticker } = ctx.scene;
    const { fx, audio } = ctx;
    await climb(card, ctx, 'GR');
    fx.timeStop(true);
    audio.cue('freeze');
    await ticker.wait(0.5);
    for (let i = 1; i <= 3; i++) {
      fx.crack(i);
      audio.cue('crack');
      ctx.scene.shake(0.04 * i);
      await ticker.wait(0.28);
    }
    await ticker.wait(0.15);
    fx.clearCrack();
    fx.timeStop(false);
    audio.cue('shatter');
    ticker.hitStop(0.22);
    navigator.vibrate?.([100, 50, 100, 50, 220]);
    void fx.flash('#ffffff', 1, 0.5);
    const at = card.group.position.clone();
    fx.burst({ at, count: 120, colors: ['#ffffff', '#f2c94c', '#d0d8ff'], speed: 7, life: 0.9 });
    await ticker.tween(0.35, (t) => { card.body.rotation.y = Math.PI * (1 - t); }, easeInOut);

    // full art pops out of the frame, light pillar, coin shower
    audio.cue('fanfare');
    ctx.scene.shake(0.16);
    void fx.stamp('GR', RARITY_COLOR.GR[0]);
    void glare(card, ticker);
    void fx.pillar(at, '#f2c94c', 2.2);
    fx.burst({ at, count: 220, colors: ['#f2c94c', '#ffe08a', '#b8862b'], rain: true, life: 2.4, size: 0.2, gravity: 2 });
    await ticker.tween(0.6, (t) => {
      card.art.position.z = 0.45 * t;
      card.art.scale.setScalar(1 + 0.12 * t);
      card.setGlow('#f2c94c', t);
      card.fx.holo.value = 0.3 * t; // weak frame foil, as UR
    });
    // sway so the popped-out art separates from the frame (parallax), then settle back so name and rarity show
    await ticker.tween(1.0, (t) => { card.body.rotation.y = 0.28 * Math.sin(t * Math.PI * 2); }, linear);
    await ticker.tween(0.4, (t) => {
      card.art.position.z = 0.45 * (1 - t);
      card.art.scale.setScalar(1.12 - 0.12 * t);
      card.setGlow('#f2c94c', 1 - 0.5 * t);
    });
  }
}
