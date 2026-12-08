import * as THREE from 'three';
import type { Card, Character } from '../data/schema.ts';
import { TIME } from './scene3d.ts';
import { CARD_H, CARD_W, cardArtTexture, cardBackTexture, cardFaceTexture, glowTexture, raysTexture } from './textures.ts';

const plane = new THREE.PlaneGeometry(CARD_W, CARD_H);

const vertex = /* glsl */ `
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 n = normalize(mat3(modelMatrix) * normal);
    vFacing = dot(n, normalize(cameraPosition - world.xyz));
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

// holo: rainbow foil that shifts with the viewing angle; rainbow: rainbow edge; dark: silhouette before the reveal
const fragment = /* glsl */ `
  uniform sampler2D map;
  uniform float holo, rainbow, dark, time, edge;
  varying vec2 vUv;
  varying float vFacing;
  vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
  void main() {
    vec4 c = texture2D(map, vUv);
    if (c.a < 0.01) discard;
    float band = fract((vUv.x + vUv.y) * 1.3 + vFacing * 2.5 + time * 0.12);
    float sparkle = pow(max(0.0, sin((vUv.x * 40.0 + time) * 3.1) * sin((vUv.y * 55.0 - time) * 2.7)), 14.0);
    c.rgb = mix(c.rgb, c.rgb * 0.55 + hue(band) * 0.55, holo * 0.5) + sparkle * holo * 0.7;
    float d = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    c.rgb = mix(c.rgb, hue(fract(vUv.y * 2.0 + vUv.x - time * 0.5)), smoothstep(0.04, 0.0, d) * rainbow * edge);
    c.rgb = mix(c.rgb, vec3(0.02, 0.02, 0.04), dark);
    gl_FragColor = c;
    #include <colorspace_fragment>
  }`;

/** One card on the table. `group` moves and scales it; `body` (back, art, frame) flips; glow and rays stay behind it. */
export class CardView {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly card: Card;
  readonly art: THREE.Mesh;
  readonly glow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly rays: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly fx = { holo: { value: 0 }, rainbow: { value: 0 }, dark: { value: 0 } };
  revealed = false;
  private readonly owned: { dispose(): void }[] = [];

  constructor(card: Card, char: Character, isNew: boolean) {
    this.card = card;
    const material = (map: THREE.Texture, edge: number, transparent: boolean) => this.own(new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, time: TIME, edge: { value: edge }, ...this.fx },
      vertexShader: vertex, fragmentShader: fragment, transparent,
    }));
    this.art = new THREE.Mesh(plane, material(this.own(cardArtTexture(card, char)), 0, false));
    const face = new THREE.Mesh(plane, material(this.own(cardFaceTexture(card, char, isNew)), 1, true));
    face.position.z = 0.004;
    const back = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: cardBackTexture() }));
    back.rotation.y = Math.PI;
    back.position.z = -0.004;
    const additive = (map: THREE.Texture) => this.own(new THREE.MeshBasicMaterial({
      map, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * 2, CARD_H * 1.7), additive(glowTexture()));
    this.glow.position.z = -0.02;
    this.rays = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), additive(raysTexture()));
    this.rays.position.z = -0.03;
    this.owned.push(this.glow.geometry, this.rays.geometry, back.material);
    this.body.add(back, this.art, face);
    this.body.rotation.y = Math.PI; // face down
    this.group.add(this.rays, this.glow, this.body);
  }

  setGlow(color: string, opacity: number): void {
    this.glow.material.color.set(color);
    this.glow.material.opacity = opacity;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
  }

  private own<T extends { dispose(): void }>(o: T): T {
    this.owned.push(o);
    return o;
  }
}
