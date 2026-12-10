// shortcut: every cue is synthesized with Web Audio oscillators and noise; swap in recorded sounds at M5 (sound polish).
export type Cue =
  | 'flip' | 'chime' | 'arp3' | 'coin' | 'hit' | 'choir' | 'drop' | 'fanfare' | 'hum' | 'thunder'
  | 'freeze' | 'crack' | 'shatter' | 'tear' | 'whoosh' | 'tang' | 'god' | 'shimmer' | 'stage' | 'complete' | 'cash';

export class AudioDirector {
  muted = false;
  private ctx?: AudioContext;
  private noiseBuf?: AudioBuffer;

  /** Browsers only allow audio after a user gesture. */
  unlock(): void {
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
  }

  /** `step` raises the pitch by semitones (sale rollup: one step per multiplier). */
  cue(name: Cue, intensity = 1, step = 0): void {
    const c = this.ctx;
    if (!c || this.muted || c.state !== 'running') return;
    const v = 0.25 * Math.max(0.3, intensity);
    const n = (semis: number) => 440 * 2 ** (semis / 12);
    switch (name) {
      case 'flip': this.noise(0, 0.06, v * 0.5, 3000); this.tone(1800, 0.04, 0.04, 'sine', v * 0.6); break;
      case 'chime': this.tone(n(19), 0, 0.3, 'sine', v); this.tone(n(24), 0.06, 0.35, 'sine', v * 0.8); break;
      case 'arp3': [3, 7, 10].forEach((s, i) => this.tone(n(s + 12), i * 0.08, 0.25, 'triangle', v)); break;
      case 'coin':
        this.tone(1976, 0, 0.08, 'square', v * 0.4); this.tone(2637, 0.06, 0.25, 'square', v * 0.4);
        [7, 11, 14, 19].forEach((s, i) => this.tone(n(s), 0.1 + i * 0.07, 0.25, 'triangle', v));
        break;
      case 'hit':
        [-17, -13, -10, -5].forEach((s) => this.tone(n(s), 0, 0.6, 'sawtooth', v * 0.35));
        this.noise(0, 0.25, v, 900);
        break;
      case 'choir':
        this.sweep(55, 110, 0, 0.6, 'sine', v);
        [0, 4, 7, 12].forEach((s) => this.tone(n(s), 0.55, 1.1, 'triangle', v * 0.5, 0.15));
        break;
      case 'drop': this.sweep(220, 38, 0, 0.7, 'sine', v * 1.6); this.noise(0, 0.12, v, 400); break;
      case 'fanfare':
        [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => this.tone(n(s), i * 0.1, 0.4, 'triangle', v));
        [0, 0.35, 0.7].forEach((t) => { this.tone(2093, 0.8 + t, 0.9, 'sine', v * 0.6); this.tone(2960, 0.8 + t, 0.6, 'sine', v * 0.3); });
        break;
      case 'hum': this.tone(n(-21), 0, 0.5, 'sine', v * 0.6, 0.2); break;
      case 'thunder': this.noise(0, 1.0, v * 1.4, 300); break;
      case 'freeze': this.sweep(1760, 220, 0, 0.5, 'sine', v * 0.5); break;
      case 'crack': this.noise(0, 0.08, v * 1.2, 6000); this.tone(3000 + Math.random() * 1500, 0, 0.05, 'square', v * 0.2); break;
      case 'shatter': this.noise(0, 0.6, v * 1.4, 5000); [0, 3, 7].forEach((s, i) => this.tone(n(s + 24), i * 0.05, 0.5, 'sine', v * 0.4)); break;
      case 'tear': this.noise(0, 0.25, v, 2500); break;
      case 'whoosh': this.noise(0, 0.18, v * 0.4, 1200); break;
      case 'cash': this.tone(n(step + 19), 0, 0.05, 'square', v * 0.3); this.tone(n(step + 26), 0.03, 0.14, 'triangle', v * 0.8); break;
      case 'tang': this.tone(n(step), 0, 0.12, 'triangle', v); this.tone(n(step + 12), 0, 0.08, 'sine', v * 0.4); break;
      case 'god': [0, 4, 7, 11, 14, 19, 23, 26].forEach((s, i) => this.tone(n(s), i * 0.09, 0.6, 'sine', v * 0.7)); break;
      case 'shimmer': [12, 16, 19, 24].forEach((s, i) => this.tone(n(s + 12), i * 0.05, 0.3, 'sine', v * 0.35)); break;
      case 'stage': this.tone(n(0), 0, 0.15, 'triangle', v * 0.6); this.tone(n(7), 0.12, 0.25, 'triangle', v * 0.6); break;
      case 'complete': [0, 4, 7, 12].forEach((s, i) => this.tone(n(s + 12), i * 0.07, 0.35, 'square', v * 0.25)); break;
    }
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, gain: number, attack = 0.005): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + attack + dur + 0.05);
  }

  private sweep(from: number, to: number, at: number, dur: number, type: OscillatorType, gain: number): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(at: number, dur: number, gain: number, cutoff: number): void {
    const c = this.ctx!;
    if (!this.noiseBuf) {
      this.noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    src.buffer = this.noiseBuf;
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
    src.stop(t + dur + 0.05);
  }
}
