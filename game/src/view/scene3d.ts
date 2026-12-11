import * as THREE from 'three';
import { roomTexture } from './textures.ts';

type Task = (dt: number) => boolean | void; // return true when finished

export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const linear = (t: number) => t;

/** Runs every animation. `speed` is the 1x / 2x / skip setting: Infinity finishes everything on the next frame. */
export class Ticker {
  speed = 1;
  private readonly tasks = new Set<Task>();
  private hold = 0; // hit-stop: real seconds left with every animation frozen

  /** Freezes every animation for a beat, as a hit lands. Skipping runs straight through it. */
  hitStop(seconds: number): void {
    this.hold = Math.max(this.hold, seconds);
  }

  add(task: Task): void {
    this.tasks.add(task);
  }

  update(realDt: number): void {
    if (this.speed === Infinity) this.hold = 0;
    if (this.hold > 0) {
      this.hold -= realDt;
      return;
    }
    const dt = this.speed === Infinity ? 1e3 : realDt * this.speed;
    for (const t of [...this.tasks]) if (t(dt)) this.tasks.delete(t);
  }

  tween(seconds: number, fn: (t: number) => void, ease = easeOut): Promise<void> {
    return new Promise((resolve) => {
      let elapsed = 0;
      this.add((dt) => {
        elapsed += dt;
        const t = seconds <= 0 ? 1 : Math.min(1, elapsed / seconds);
        fn(ease(t));
        if (t < 1) return false;
        resolve();
        return true;
      });
    });
  }

  wait(seconds: number): Promise<void> {
    return this.tween(seconds, () => {});
  }
}

/** Shared clock for card shaders (holo shimmer). */
export const TIME = { value: 0 };

/** Renderer, camera and frame loop. The camera backs off on narrow screens so the play area always fits. */
export class Scene3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  readonly ticker = new Ticker();
  zoom = 0;                       // 0..1, pushes the camera in a little
  /** Keeps the revealed card clear of the HUD: `band()` gives the free screen rows (px) for it; `y`, `z`, `height` place the card in the world. */
  focus?: { band: () => [number, number]; y: number; z: number; height: number };
  /** World y (z = 0) at the middle of that band when the camera had to move for it: table packs gather there. */
  focusY?: number;
  private distance = 10;
  private lift = 0;                // portrait: aim lower so the cards sit above the bottom panels
  private shakeAmp = 0;
  private readonly timer = new THREE.Timer();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = roomTexture();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }

  /** Point on the plane z = `z` under screen position (nx, ny) in -1..1. */
  toWorld(nx: number, ny: number, z = 0): THREE.Vector3 {
    const cam = this.camera.position;
    const dir = new THREE.Vector3(nx, ny, 0.5).unproject(this.camera).sub(cam).normalize();
    return cam.clone().add(dir.multiplyScalar((z - cam.z) / dir.z));
  }

  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  /** Frames the table for the window size and the HUD around it (call again when the HUD changes size). */
  resize(): void {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const portrait = this.camera.aspect < 1;
    this.distance = Math.max(4.8 / t, (portrait ? 3.6 : 6.4) / t / this.camera.aspect); // landscape fits 12.8 x 9.6
    this.lift = portrait ? -0.34 * this.distance * t : 0;
    this.focusY = undefined;
    const f = this.focus;
    if (f) {
      const [top, bottom] = f.band();
      const ppu = (d: number) => h / (2 * d * t);   // px per world unit at z = 0
      const grow = (d: number) => d / (d - f.z);   // perspective: the card sits nearer the camera
      const k = grow(this.distance) * ppu(this.distance);
      const center = h / 2 - (f.y - this.lift) * k;
      // portrait: always centre the card in the band; landscape: only when the default view runs it into the HUD
      if (portrait || center - (f.height / 2) * k < top || center + (f.height / 2) * k > bottom) {
        this.distance = Math.max(this.distance, f.z + (f.height * h) / (2 * t * 0.94 * Math.max(40, bottom - top)));
        const mid = (top + bottom) / 2;
        this.lift = f.y - (h / 2 - mid) / (grow(this.distance) * ppu(this.distance));
        this.focusY = this.lift + (h / 2 - mid) / ppu(this.distance);
      }
    }
    this.camera.updateProjectionMatrix();
  }

  private frame(time: number): void {
    this.timer.update(time);
    const dt = Math.min(this.timer.getDelta(), 0.1);
    TIME.value += dt;
    this.ticker.update(dt);
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 0.6);
    const s = this.shakeAmp;
    this.camera.position.set((Math.random() - 0.5) * s, this.lift + (Math.random() - 0.5) * s, this.distance * (1 - 0.08 * this.zoom));
    this.camera.lookAt(0, this.lift, 0);
    this.renderer.render(this.scene, this.camera);
  }
}
