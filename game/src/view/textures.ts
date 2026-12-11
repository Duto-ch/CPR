import * as THREE from 'three';
import type { Attr, Card, Character, Rarity } from '../data/schema.ts';

// Placeholder art: frames and illustrations are drawn here until the ChatGPT frames and NAIA art exist (GDD 10, 10-1).
// Texts are always drawn by the game, never baked into art (GDD 8).

export const CARD_W = 2.5;
export const CARD_H = 3.49; // 63 x 88 mm
export const RIM_PAD = 0.1; // world units of edge glow around a rare card in the stack
const W = 512;
const H = 715;
export const ART_WINDOW = { x: 34, y: 92, w: W - 68, h: 470 };

export const ATTR_COLOR: Record<Attr, string> = { RED: '#e2453c', GREEN: '#36a85a', BLUE: '#3b7de0' };
const ATTR_GLYPH: Record<Attr, string> = { RED: '홍', GREEN: '신', BLUE: '청' };
/** Rarity label colors matched to each frame (v0.11), brightened to read on the dark band; drawn as a gradient across the text. */
export const RARITY_COLOR: Record<Rarity, string[]> = {
  C: ['#c4c8ce'],
  U: ['#ffffff', '#b9c2cc', '#eef2f6'],
  R: ['#8fc3ff', '#d6e8fa', '#6fa4d8'],
  RR: ['#ffe08a', '#fff1b8', '#d9a640'],                       // gold
  SR: ['#d3c2f6', '#f3edfd', '#b9a2ec'],                       // light lavender
  SSR: ['#ffd1f2', '#c6f4ff', '#fff6b8', '#d3c6ff'],           // pastel holo
  UR: ['#e77781', '#eac086', '#8ee0a3', '#76c0e7', '#af90eb'], // rainbow at 70% saturation
  GR: ['#f2c94c', '#fff1b8', '#c9a227'],                       // the gold line on the black frame
};

function canvas(w = W, h = H): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function gradient(ctx: CanvasRenderingContext2D, stops: string[], x1 = 0, y1 = 0, x2 = W, y2 = H): CanvasGradient {
  const g = ctx.createLinearGradient(x1, y1, x2, y2);
  stops.forEach((s, i) => g.addColorStop(i / Math.max(1, stops.length - 1), s));
  return g;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Cuts the card's corners round (about 3 mm of 63, as on a real card) and makes the texture. */
function cardTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const ctx = c.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = '#000';
  roundRect(ctx, 0, 0, W, H, 26);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  return texture(c);
}

/** Frame materials from rarities.json: 무광 회색, 은박, 푸른 금속, 금박 장식, 연보라 그라데이션, 홀로 포일, 무지개 테두리, 흑금. */
function frameFill(ctx: CanvasRenderingContext2D, r: Rarity): string | CanvasGradient {
  switch (r) {
    case 'C': return '#7d828a';
    case 'U': return gradient(ctx, ['#eef2f6', '#a9b2bc', '#e3e8ee', '#9aa3ad']);
    case 'R': return gradient(ctx, ['#24507f', '#6fa4d8', '#2d5f93', '#9cc3e6']);
    case 'RR': return gradient(ctx, ['#8a5a12', '#ffe08a', '#b8862b', '#fff1b8', '#9c6b1c']); // v0.11: RR and SSR frames swapped
    case 'SR': return gradient(ctx, ['#b9a2ec', '#e6dbfb', '#a98fe3', '#efe7fd', '#bfa8ef']); // light lavender
    case 'SSR': return gradient(ctx, ['#ffd1f2', '#c6f4ff', '#fff6b8', '#d3c6ff', '#bff7e1']); // pastel holo foil print
    case 'UR': return gradient(ctx, ['#e77781', '#eac086', '#8ee0a3', '#76c0e7', '#af90eb', '#e77781']); // rainbow at 70% saturation
    case 'GR': return gradient(ctx, ['#0b0b0d', '#2a2416', '#0b0b0d']);
  }
}

/** Card front: frame with a transparent art window, name band, attribute emblem, NEW badge, HP/ATK, rarity. */
export function cardFaceTexture(card: Card, char: Character, isNew: boolean): THREE.CanvasTexture {
  const [c, ctx] = canvas();
  const full = card.rarity === 'GR'; // 풀아트: the art fills the whole card
  ctx.fillStyle = frameFill(ctx, card.rarity);
  roundRect(ctx, 0, 0, W, H, 26);
  ctx.fill();
  if (full) {
    ctx.clearRect(22, 22, W - 44, H - 44);
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 4;
    roundRect(ctx, 14, 14, W - 28, H - 28, 20);
    ctx.stroke();
  } else {
    ctx.fillStyle = ATTR_COLOR[card.attr];
    ctx.fillRect(ART_WINDOW.x - 6, ART_WINDOW.y - 6, ART_WINDOW.w + 12, ART_WINDOW.h + 12);
    ctx.clearRect(ART_WINDOW.x, ART_WINDOW.y, ART_WINDOW.w, ART_WINDOW.h);
  }

  // name band + attribute emblem (top-left)
  ctx.fillStyle = full ? 'rgba(0,0,0,0.45)' : 'rgba(10,12,20,0.72)';
  roundRect(ctx, 24, 24, W - 48, 60, 14);
  ctx.fill();
  ctx.fillStyle = ATTR_COLOR[card.attr];
  ctx.beginPath();
  ctx.arc(60, 54, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(ATTR_GLYPH[card.attr], 60, 55);
  ctx.textAlign = 'left';
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText(char.name, 94, 55);

  if (isNew) { // NEW badge, top-right (Q10)
    ctx.fillStyle = '#ff3b5c';
    roundRect(ctx, W - 132, 32, 96, 44, 12);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('NEW', W - 84, 55);
  }

  // bottom band: HP/ATK (small), card number, rarity (bottom-right)
  ctx.fillStyle = full ? 'rgba(0,0,0,0.5)' : 'rgba(10,12,20,0.72)';
  roundRect(ctx, 24, 574, W - 48, 116, 14);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e9ecf2';
  ctx.font = '22px sans-serif';
  ctx.fillText(`HP ${card.hp}   ATK ${card.atk}`, 44, 606);
  ctx.fillStyle = '#9aa3b5';
  ctx.font = '18px sans-serif';
  ctx.fillText(`${card.id} · 스타터팩`, 44, 656);
  ctx.textAlign = 'right';
  ctx.font = 'bold 56px sans-serif';
  const right = W - 44;
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText(card.rarity, right, 640);
  ctx.fillStyle = gradient(ctx, RARITY_COLOR[card.rarity], right - ctx.measureText(card.rarity).width, 0, right, 0);
  ctx.fillText(card.rarity, right, 640);
  return cardTexture(c);
}

/** Placeholder illustration: attribute gradient and a bust silhouette. Same size as the card so the window lines up. */
export function cardArtTexture(card: Card, char: Character): THREE.CanvasTexture {
  const [c, ctx] = canvas();
  const color = new THREE.Color(ATTR_COLOR[card.attr]);
  const shade = (k: number) => `#${color.clone().multiplyScalar(k).getHexString()}`;
  ctx.fillStyle = gradient(ctx, [shade(0.35), shade(0.9), '#ffffff'], 0, 0, 0, H * 1.3);
  ctx.fillRect(0, 0, W, H);
  let seed = card.no * 9301 + 49297;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 14; i++) { // bokeh
    ctx.fillStyle = `rgba(255,255,255,${0.05 + rand() * 0.12})`;
    ctx.beginPath();
    ctx.arc(rand() * W, rand() * H, 10 + rand() * 50, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = card.rarity === 'GR' ? 'rgba(20,14,4,0.9)' : shade(0.25);
  ctx.beginPath();
  ctx.arc(W / 2, 300, 82, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(W / 2, 600, 170, 190, 0, Math.PI, 0);
  ctx.fill();
  if (card.rarity === 'GR') { // gold rim light
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(W / 2, 300, 82, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.font = 'bold 150px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(char.name[0]!, W / 2, 230);
  if (card.artVariant !== card.rarity) {
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(card.artVariant, W - 70, 540);
  }
  return cardTexture(c);
}

const thumbs = new Map<string, string>();
/** Small picture of the card (art under the frame) for the binder and the counter, as a cached data URL. */
export function cardThumb(card: Card, char: Character, isNew: boolean): string {
  const key = `${card.id}${isNew ? '+new' : ''}`;
  let url = thumbs.get(key);
  if (!url) {
    const [c, ctx] = canvas(W / 4, Math.round(H / 4));
    for (const t of [cardArtTexture(card, char), cardFaceTexture(card, char, isNew)]) {
      ctx.drawImage(t.image as HTMLCanvasElement, 0, 0, c.width, c.height);
      t.dispose();
    }
    url = c.toDataURL();
    thumbs.set(key, url);
  }
  return url;
}

let back: THREE.CanvasTexture | undefined;
export function cardBackTexture(): THREE.CanvasTexture {
  if (back) return back;
  const [c, ctx] = canvas();
  ctx.fillStyle = '#1b2340';
  roundRect(ctx, 0, 0, W, H, 26);
  ctx.fill();
  ctx.strokeStyle = 'rgba(242,201,76,0.25)';
  ctx.lineWidth = 2;
  for (let x = -H; x < W; x += 36) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + H, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + H, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  ctx.strokeStyle = '#f2c94c';
  ctx.lineWidth = 6;
  roundRect(ctx, 18, 18, W - 36, H - 36, 18);
  ctx.stroke();
  ctx.fillStyle = '#1b2340';
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 110, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f2c94c';
  ctx.font = 'bold 40px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('스타터팩', W / 2, H / 2);
  return (back = cardTexture(c));
}

let pack: THREE.CanvasTexture | undefined;
export function packTexture(): THREE.CanvasTexture {
  if (pack) return pack;
  const [c, ctx] = canvas();
  ctx.fillStyle = gradient(ctx, ['#c9d3e6', '#6d7ea6', '#e7ecf6', '#7f8fb4', '#d6deee']);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (let i = 0; i < 12; i++) ctx.fillRect(0, i * 64, W, 18);
  ctx.fillStyle = '#1b2340';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 74px sans-serif';
  ctx.fillText('스타터팩', W / 2, H / 2 - 30);
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('7 CARDS · STARTER SET', W / 2, H / 2 + 40);
  for (const [i, a] of (['RED', 'GREEN', 'BLUE'] as const).entries()) {
    ctx.fillStyle = ATTR_COLOR[a];
    ctx.beginPath();
    ctx.arc(W / 2 + (i - 1) * 70, H / 2 + 120, 24, 0, Math.PI * 2);
    ctx.fill();
  }
  return (pack = texture(c));
}

const cached = new Map<string, THREE.CanvasTexture>();
function once(key: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w = 256, h = 256) {
  let t = cached.get(key);
  if (!t) {
    const [c, ctx] = canvas(w, h);
    draw(ctx, w, h);
    cached.set(key, (t = texture(c)));
  }
  return t;
}

/** The room behind the table: blue, brighter at the top left, deeper toward the bottom right (stretched to the screen, so corner to corner). */
export const roomTexture = () => once('room', (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#4271c4');
  g.addColorStop(0.5, '#2a4f9e');
  g.addColorStop(1, '#16306f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}, 512, 512);

/** Soft white radial glow, tinted by the material color. */
export const glowTexture = () => once('glow', (ctx, w, h) => {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
});

/** Card-shaped white glow with a soft edge RIM_PAD wide: a rare card's rim in the stack. */
export const rimTexture = () => once('rim', (ctx, w, h) => {
  const pad = (w * RIM_PAD) / (CARD_W + 2 * RIM_PAD);
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = pad * 1.2;
  ctx.fillStyle = '#fff';
  roundRect(ctx, pad, pad, w - 2 * pad, h - 2 * pad, pad * 1.3);
  ctx.fill();
}, 256, Math.round((256 * (CARD_H + 2 * RIM_PAD)) / (CARD_W + 2 * RIM_PAD)));

/** Light rays leaking from behind a card. */
export const raysTexture = () => once('rays', (ctx, w, h) => {
  ctx.translate(w / 2, h / 2);
  for (let i = 0; i < 18; i++) {
    ctx.rotate((Math.PI * 2) / 18);
    const g = ctx.createLinearGradient(0, 0, w / 2, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w / 2, -12);
    ctx.lineTo(w / 2, 12);
    ctx.fill();
  }
}, 512, 512);

export const dotTexture = () => once('dot', (ctx, w, h) => {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}, 64, 64);

/** Vertical light pillar (GR). */
export const pillarTexture = () => once('pillar', (ctx, w, h) => {
  const gx = ctx.createLinearGradient(0, 0, w, 0);
  gx.addColorStop(0, 'rgba(255,255,255,0)');
  gx.addColorStop(0.5, 'rgba(255,255,255,1)');
  gx.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gx;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  const gy = ctx.createLinearGradient(0, 0, 0, h);
  gy.addColorStop(0, 'rgba(0,0,0,0)');
  gy.addColorStop(0.3, 'rgba(0,0,0,1)');
  gy.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = gy;
  ctx.fillRect(0, 0, w, h);
}, 64, 512);
