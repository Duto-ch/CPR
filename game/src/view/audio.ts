// shortcut: every cue is synthesized with Web Audio oscillators and noise; swap in recorded sounds at M5 (sound polish).
export type Cue =
  | 'flip' | 'tick' | 'chime' | 'arp3' | 'coin' | 'hit' | 'choir' | 'drop' | 'fanfare' | 'hum' | 'thunder'
  | 'promo' | 'freeze' | 'crack' | 'shatter' | 'tear' | 'whoosh' | 'tang' | 'god' | 'shimmer' | 'stage' | 'complete' | 'cash' | 'pip';

const n = (semis: number) => 440 * 2 ** (semis / 12); // semitones from A4
const SCALE = [3, 5, 7, 8, 10, 12, 14, 15, 17, 19];    // C major from C5: each card of a pack turns one note higher

/**
 * Synth sounds through one bus: master gain -> compressor -> speakers, with a short reverb send,
 * so stacked layers hit hard without clipping and ring in a small room. Rarer cards stack more layers (thump, chord, bells, sparkles, crash).
 */
export class AudioDirector {
  muted = false;
  private ctx?: AudioContext;
  private out!: GainNode;
  private wet!: GainNode;
  private noiseBuf?: AudioBuffer;

  /** Browsers only allow audio after a user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const c = (this.ctx = new AudioContext());
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      comp.connect(c.destination);
      this.out = c.createGain();
      this.out.gain.value = 0.9;
      this.out.connect(comp);
      // the room: 0.7 s of noise dying away, as the reverb's impulse response
      const len = Math.floor(c.sampleRate * 0.7);
      const ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
      }
      const verb = c.createConvolver();
      verb.buffer = ir;
      this.wet = c.createGain();
      this.wet.gain.value = 0.2;
      this.wet.connect(verb).connect(this.out);
    }
    void this.ctx.resume();
  }

  /** `step` raises the pitch by semitones (sale count-up, rollup), or is the card's number in its pack (`flip`). */
  cue(name: Cue, intensity = 1, step = 0): void {
    const c = this.ctx;
    if (!c || this.muted || c.state !== 'running') return;
    const v = 0.25 * Math.max(0.3, intensity);
    switch (name) {
      case 'flip': // a card comes up: paper flick plus a note climbing the scale through the pack
        this.noise(0, 0.06, v * 0.5, 1500, 'bandpass', 6000);
        this.bell(n(SCALE[step % SCALE.length]), 0.01, 0.12, v * 0.55);
        break;
      case 'tick': this.noise(0, 0.04, v * 0.6, 3500, 'highpass'); this.tone(900, 0, 0.05, 'sine', v * 0.4, 0.002, 600); break;
      case 'pip': this.bell(n(SCALE[step % SCALE.length] + 12), 0, 0.12, v * 0.45); this.noise(0, 0.03, v * 0.3, 6000, 'highpass'); break; // rarity pips, one note higher each
      case 'chime': this.bell(n(19), 0, 0.3, v); this.bell(n(24), 0.07, 0.4, v * 0.8); break;
      case 'arp3':
        [7, 12, 16, 19].forEach((s, i) => this.bell(n(s), i * 0.06, 0.35, v * 0.8));
        this.sparkle(0.2, 4, v);
        break;
      case 'coin':
        this.thump(0, v * 0.5);
        this.bell(n(26), 0, 0.1, v * 0.6);
        this.bell(n(31), 0.07, 0.5, v);
        this.sparkle(0.12, 5, v);
        break;
      case 'hit':
        this.thump(0, v);
        this.stab([-5, -1, 2, 7], 0, 0.5, v * 0.5);
        this.noise(0, 0.25, v * 0.6, 3000, 'lowpass', 400);
        this.sparkle(0.08, 7, v);
        break;
      case 'choir':
        this.thump(0, v * 1.2);
        this.stab([0, 4, 7, 12], 0, 0.9, v * 0.55);
        [12, 16, 19, 24].forEach((s, i) => this.bell(n(s), 0.05 + i * 0.07, 0.7, v * 0.6));
        this.sparkle(0.1, 12, v);
        this.crash(0, 0.6, v * 0.35);
        break;
      case 'drop':
        this.thump(0, v * 1.6);
        this.tone(220, 0, 0.8, 'sine', v * 1.4, 0.002, 38);
        this.crash(0, 1.2, v * 0.5);
        this.stab([-12, -5, 0, 4, 7], 0.05, 1.4, v * 0.5);
        [12, 16, 19, 24, 28].forEach((s, i) => this.bell(n(s), 0.2 + i * 0.08, 1.0, v * 0.6));
        this.sparkle(0.3, 16, v);
        break;
      case 'fanfare':
        this.thump(0, v * 1.6);
        this.crash(0, 1.4, v * 0.5);
        [[0, 4, 7], [5, 9, 12], [7, 11, 14], [12, 16, 19, 24]].forEach((ch, i) => this.stab(ch, i * 0.22, i === 3 ? 1.6 : 0.2, v * 0.5));
        [24, 28, 31, 36].forEach((s, i) => this.bell(n(s), 0.7 + i * 0.09, 1.2, v * 0.6));
        this.sparkle(0.7, 20, v);
        break;
      case 'promo': { // the face-down glow climbs a rarity: a brighter chord each step
        const r = [3, 7, 10, 15, 19][Math.min(step, 4)];
        this.noise(0, 0.25, v * 0.8, 400, 'bandpass', 3000 + step * 1000);
        this.stab([r - 12, r - 8, r - 5], 0, 0.3, v * 0.4);
        this.bell(n(r + 12), 0.02, 0.4, v * 0.6);
        this.sparkle(0.05, 2 + step * 2, v);
        break;
      }
      case 'hum': this.tone(n(-21), 0, 0.5, 'sine', v * 0.6, 0.2, n(-16)); break;
      case 'thunder': this.thump(0, v * 1.2); this.noise(0, 1.0, v * 1.4, 300); break;
      case 'freeze': this.tone(1760, 0, 0.5, 'sine', v * 0.5, 0.005, 220); this.noise(0, 0.5, v * 0.4, 8000, 'highpass', 2000); break;
      case 'crack': this.noise(0, 0.08, v * 1.2, 5000, 'highpass'); this.tone(3000 + Math.random() * 1500, 0, 0.05, 'square', v * 0.2); break;
      case 'shatter':
        this.crash(0, 0.9, v);
        [24, 27, 31, 36].forEach((s, i) => this.bell(n(s), i * 0.04, 0.6, v * 0.4));
        this.sparkle(0, 10, v);
        break;
      case 'tear': this.noise(0, 0.22, v * 1.5, 700, 'bandpass', 5000); this.noise(0.18, 0.08, v * 0.6, 2000, 'highpass'); break;
      case 'whoosh': this.noise(0, 0.2, v * 1.6, 300, 'bandpass', 2400); break;
      case 'cash': this.bell(n(step + 26), 0, 0.12, v * 0.7); break;
      case 'tang': this.bell(n(step), 0, 0.15, v); break;
      case 'god':
        this.thump(0, v);
        [0, 4, 7, 11, 14, 19, 23, 26].forEach((s, i) => this.bell(n(s), i * 0.09, 0.6, v * 0.7));
        this.sparkle(0.6, 14, v);
        break;
      case 'shimmer': [24, 28, 31, 36].forEach((s, i) => this.bell(n(s), i * 0.05, 0.3, v * 0.35)); this.sparkle(0, 6, v * 0.7); break;
      case 'stage': this.bell(n(0), 0, 0.2, v * 0.6); this.bell(n(7), 0.12, 0.35, v * 0.6); break;
      case 'complete':
        this.stab([0, 4, 7], 0, 0.25, v * 0.4);
        [12, 16, 19, 24].forEach((s, i) => this.bell(n(s), i * 0.07, 0.4, v * 0.6));
        break;
    }
  }

  /** Gain envelope into the bus (dry and reverb send): up in `attack`, dies away over `dur`. */
  private env(t: number, gain: number, attack: number, dur: number): GainNode {
    const c = this.ctx!;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
    g.connect(this.out);
    g.connect(this.wet);
    return g;
  }

  /** One oscillator note; `to` slides the pitch there over the note. */
  private tone(freq: number, at: number, dur: number, type: OscillatorType, gain: number, attack = 0.005, to?: number): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + dur);
    o.connect(this.env(t, gain, attack, dur));
    o.start(t);
    o.stop(t + attack + dur + 0.05);
  }

  /** Metal ring: a triangle plus a slightly sharp octave. */
  private bell(freq: number, at: number, dur: number, gain: number): void {
    this.tone(freq, at, dur, 'triangle', gain);
    this.tone(freq * 2.01, at, dur * 0.6, 'sine', gain * 0.5);
  }

  /** Low body blow: a falling sine and a puff of dark noise. */
  private thump(at: number, gain: number): void {
    this.tone(150, at, 0.35, 'sine', gain * 1.6, 0.002, 42);
    this.noise(at, 0.08, gain * 0.8, 500);
  }

  /** Sawtooth chord (semitones from A4) through one lowpass. */
  private stab(semis: number[], at: number, dur: number, gain: number): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const f = c.createBiquadFilter();
    f.frequency.value = 3200;
    f.connect(this.env(t, gain / Math.sqrt(semis.length), 0.005, dur));
    for (const s of semis) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = n(s);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.06);
    }
  }

  /** High glints at random pitches. */
  private sparkle(at: number, count: number, gain: number): void {
    for (let i = 0; i < count; i++) this.tone(2600 + Math.random() * 3600, at + i * 0.035 + Math.random() * 0.03, 0.12, 'sine', gain * 0.25);
  }

  private crash(at: number, dur: number, gain: number): void {
    this.noise(at, dur, gain, 4000, 'highpass');
  }

  /** Filtered noise burst; `to` sweeps the filter there. */
  private noise(at: number, dur: number, gain: number, cutoff: number, type: BiquadFilterType = 'lowpass', to?: number): void {
    const c = this.ctx!;
    if (!this.noiseBuf) {
      this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    const f = c.createBiquadFilter();
    src.buffer = this.noiseBuf;
    f.type = type;
    f.frequency.setValueAtTime(cutoff, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    src.connect(f).connect(this.env(t, gain, 0.003, dur));
    src.start(t);
    src.stop(t + dur + 0.05);
  }
}
