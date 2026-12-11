import * as THREE from 'three';
import { easeInOut, linear, type Scene3D } from './scene3d.ts';
import { dotTexture, pillarTexture } from './textures.ts';

export interface BurstOptions {
  at: THREE.Vector3;
  count: number;
  colors: string[];
  speed?: number;
  gravity?: number;
  life?: number;
  size?: number;
  rain?: boolean;      // fall from above across the screen (coin shower, confetti) instead of exploding outward
  additive?: boolean;
}

/** Screen effects shared by every reveal: particles and light in 3D, flash, stamp, lightning and cracks in the DOM overlay. */
export class Fx {
  private readonly scene: Scene3D;
  private readonly overlay: HTMLElement;

  constructor(scene: Scene3D, overlay: HTMLElement) {
    this.scene = scene;
    this.overlay = overlay;
  }

  burst(o: BurstOptions): void {
    const { scene, ticker } = this.scene;
    const n = Math.max(1, Math.round(o.count));
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const vel: THREE.Vector3[] = [];
    const color = new THREE.Color();
    const speed = o.speed ?? 4;
    for (let i = 0; i < n; i++) {
      if (o.rain) {
        pos.set([o.at.x + (Math.random() - 0.5) * 14, o.at.y + 5 + Math.random() * 3, o.at.z + Math.random()], i * 3);
        vel.push(new THREE.Vector3((Math.random() - 0.5) * 0.6, -(1.5 + Math.random() * 2.5), 0));
      } else {
        pos.set([o.at.x, o.at.y, o.at.z], i * 3);
        const dir = new THREE.Vector3().randomDirection();
        dir.z *= 0.4;
        vel.push(dir.multiplyScalar(speed * (0.35 + Math.random() * 0.65)));
      }
      color.set(o.colors[i % o.colors.length]!);
      col.set([color.r, color.g, color.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: o.size ?? 0.14, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false,
      blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    scene.add(points);
    const life = o.life ?? 1;
    const gravity = o.gravity ?? 3;
    let t = 0;
    ticker.add((dt) => {
      t += dt;
      for (let i = 0; i < n; i++) {
        const v = vel[i]!;
        v.y -= gravity * dt * (o.rain ? 0.2 : 1);
        pos[i * 3]! += v.x * dt;
        pos[i * 3 + 1]! += v.y * dt;
        pos[i * 3 + 2]! += v.z * dt;
      }
      geo.attributes.position!.needsUpdate = true;
      mat.opacity = 1 - (t / life) ** 2;
      if (t < life) return false;
      points.removeFromParent();
      geo.dispose();
      mat.dispose();
      return true;
    });
  }

  /** GR light pillar behind a card: rises, holds, fades. */
  async pillar(at: THREE.Vector3, color: string, seconds: number): Promise<void> {
    const mat = new THREE.MeshBasicMaterial({
      map: pillarTexture(), color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 16), mat);
    mesh.position.set(at.x, at.y + 4, at.z - 0.5);
    this.scene.scene.add(mesh);
    const { ticker } = this.scene;
    await ticker.tween(0.35, (t) => { mat.opacity = t; mesh.scale.x = 0.2 + 0.8 * t; });
    await ticker.wait(Math.max(0, seconds - 0.85));
    await ticker.tween(0.5, (t) => { mat.opacity = 1 - t; });
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mat.dispose();
  }

  /** Room light to `level` (1 = normal); back again is the caller's job (UR darkens the room). */
  darken(level: number, seconds: number): Promise<void> {
    const room = this.scene.scene;
    const from = room.backgroundIntensity;
    return this.scene.ticker.tween(seconds, (t) => { room.backgroundIntensity = from + (level - from) * t; }, easeInOut);
  }

  async flash(color: string, peak: number, seconds = 0.35): Promise<void> {
    const el = this.layer('flash');
    el.style.background = color;
    await this.scene.ticker.tween(seconds, (t) => { el.style.opacity = String(peak * (1 - t)); }, linear);
    el.remove();
  }

  /** Rarity stamp: slams down from large, holds, fades. */
  async stamp(text: string, color: string): Promise<void> {
    const el = this.layer('stamp');
    el.textContent = text;
    el.style.color = color;
    const { ticker } = this.scene;
    await ticker.tween(0.18, (t) => { el.style.transform = `translate(-50%,-50%) scale(${2.4 - 1.4 * t}) rotate(-8deg)`; el.style.opacity = String(t); });
    this.scene.shake(0.12);
    await ticker.wait(0.5);
    await ticker.tween(0.3, (t) => { el.style.opacity = String(1 - t); });
    el.remove();
  }

  async lightning(): Promise<void> {
    const el = this.layer('bolt');
    let x = 30 + Math.random() * 40;
    let d = `M ${x} 0`;
    for (let y = 8; y <= 100; y += 8) d += ` L ${(x += (Math.random() - 0.5) * 12)} ${y}`;
    el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${d}" /></svg>`;
    void this.flash('#cfe0ff', 0.5, 0.25);
    await this.scene.ticker.tween(0.3, (t) => { el.style.opacity = String(1 - t); }, linear);
    el.remove();
  }

  /** GR: the frozen screen cracks a little more with each call (1..3). */
  crack(stage: number): void {
    let el = this.overlay.querySelector<HTMLElement>('.crack');
    if (!el) {
      el = this.layer('crack');
      el.style.opacity = '1';
      el.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none"></svg>';
    }
    const svg = el.firstElementChild!;
    for (let i = 0; i < stage * 3; i++) {
      let x = 50;
      let y = 45;
      const a = Math.random() * Math.PI * 2;
      let d = `M ${x} ${y}`;
      for (let s = 0; s < 6; s++) {
        x += Math.cos(a + (Math.random() - 0.5)) * (4 + stage * 2);
        y += Math.sin(a + (Math.random() - 0.5)) * (4 + stage * 2);
        d += ` L ${x} ${y}`;
      }
      svg.insertAdjacentHTML('beforeend', `<path d="${d}" />`);
    }
  }

  clearCrack(): void {
    this.overlay.querySelector('.crack')?.remove();
  }

  /** GR "time stop": the whole frame drains to grayscale. */
  timeStop(on: boolean): void {
    this.scene.renderer.domElement.classList.toggle('frozen', on);
  }

  private layer(kind: string): HTMLElement {
    const el = document.createElement('div');
    el.className = `fx-${kind} ${kind}`;
    el.style.opacity = '0';
    this.overlay.append(el);
    return el;
  }
}
