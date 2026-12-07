// Refined 3D Combat VFX: pooled HTML floating numbers, pulsing telegraph rings,
// multi-ring + particle burst shockwaves, dual-layer crescent slash arcs,
// trailing glowing projectiles, and soft-orb particle bursts.
import * as THREE from "three";

// Shared soft radial-glow particle texture (created once)
let _orbTex: THREE.CanvasTexture | null = null;
function orbTexture(): THREE.CanvasTexture {
  if (_orbTex) return _orbTex;
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.75)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  _orbTex = new THREE.CanvasTexture(c);
  _orbTex.needsUpdate = true;
  return _orbTex;
}

// Shared reusable geometries (hoisted to module scope - zero per-shot leaks)
const PROJ_CORE_GEO = new THREE.SphereGeometry(0.08, 8, 6);
const PROJ_AURA_GEO = new THREE.SphereGeometry(0.17, 10, 8);
const PROJ_TRAIL_GEO = new THREE.SphereGeometry(0.095, 8, 6);

// ---------- Floating damage numbers (HTML) ----------
const FLOAT_COLORS: Record<string, string> = {
  melee: "#ffe9b0",
  crit: "#ffb347",
  bolt: "#d4b2ff",
  heal: "#8dffa0",
  player: "#ff7a6b",
  info: "#f0e6d2",
};

export class FloatingNumbers {
  private container: HTMLDivElement;
  private items: { el: HTMLDivElement; world: THREE.Vector3; age: number; life: number }[] = [];
  private pool: HTMLDivElement[] = [];
  private tmp = new THREE.Vector3();

  constructor(parent: HTMLElement) {
    this.container = document.createElement("div");
    this.container.style.cssText =
      "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:60;";
    parent.appendChild(this.container);
  }

  spawn(
    worldPos: { x: number; y: number; z: number },
    text: string,
    kind: "melee" | "crit" | "bolt" | "heal" | "player" | "info"
  ): void {
    let el = this.pool.pop();
    if (!el) {
      el = document.createElement("div");
      el.style.cssText =
        "position:absolute;left:0;top:0;font:700 18px/1.1 Georgia,serif;text-shadow:0 2px 3px #000,0 0 10px rgba(0,0,0,0.75);white-space:nowrap;letter-spacing:0.5px;will-change:transform,opacity;";
      this.container.appendChild(el);
    }
    el.textContent = text;
    el.style.color = FLOAT_COLORS[kind];
    el.style.fontSize = kind === "crit" ? "25px" : "18px";
    el.style.opacity = "1";
    el.style.display = "block";
    if (!el.parentNode) this.container.appendChild(el);
    this.items.push({
      el,
      world: new THREE.Vector3(worldPos.x, worldPos.y + 1.45, worldPos.z),
      age: 0,
      life: kind === "crit" ? 1.1 : 0.85,
    });
  }

  update(dt: number, camera: THREE.Camera): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (it.age >= it.life) {
        if (this.pool.length < 32) {
          it.el.style.display = "none";
          this.pool.push(it.el);
        } else {
          it.el.remove();
        }
        this.items.splice(i, 1);
        continue;
      }
      const t = it.age / it.life;
      it.world.y += dt * 1.15;
      this.tmp.copy(it.world).project(camera);
      const sx = (this.tmp.x * 0.5 + 0.5) * w;
      const sy = (-this.tmp.y * 0.5 + 0.5) * h;
      it.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%,-50%) scale(${(1 + (1 - t) * 0.16).toFixed(2)})`;
      it.el.style.opacity = `${(1 - t * t).toFixed(2)}`;
    }
  }

  dispose(): void {
    for (const it of this.items) it.el.remove();
    for (const el of this.pool) el.remove();
    this.items = [];
    this.pool = [];
    this.container.remove();
  }
}

// ---------- Telegraph ring (heavy brute / boss slam warning) ----------
export class TelegraphRing {
  readonly group: THREE.Group;
  private readonly outerRing: THREE.Mesh;
  private readonly fillDisc: THREE.Mesh;
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly fillMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.position.y = 0.06;
    this.group.visible = false;

    this.outerMat = new THREE.MeshBasicMaterial({
      color: 0xff3b2e,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.outerRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 48), this.outerMat);
    this.outerRing.rotation.x = -Math.PI / 2;

    this.fillMat = new THREE.MeshBasicMaterial({
      color: 0xff281a,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.fillDisc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), this.fillMat);
    this.fillDisc.rotation.x = -Math.PI / 2;

    this.group.add(this.outerRing, this.fillDisc);
    scene.add(this.group);
  }

  show(x: number, z: number, radius: number): void {
    this.group.position.set(x, 0.06, z);
    this.group.scale.setScalar(radius);
    this.group.visible = true;
  }

  hide(): void {
    this.group.visible = false;
  }

  update(t: number, radius: number): void {
    if (!this.group.visible) return;
    const pulse = 0.5 + 0.5 * Math.sin(t * 12);
    this.outerMat.opacity = 0.55 + pulse * 0.4;
    this.fillMat.opacity = 0.14 + pulse * 0.16;
    this.group.scale.setScalar(radius * (0.85 + 0.15 * pulse));
  }

  dispose(): void {
    this.outerRing.geometry.dispose();
    this.fillDisc.geometry.dispose();
    this.outerMat.dispose();
    this.fillMat.dispose();
    this.group.removeFromParent();
  }
}

// ---------- Multi-ring + radial spark burst shockwave (cleave / frost nova / slam) ----------
export class ShockwaveRing {
  private readonly group: THREE.Group;
  private readonly ringOuter: THREE.Mesh;
  private readonly ringInner: THREE.Mesh;
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private readonly sparks: THREE.Points;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkMat: THREE.PointsMaterial;
  private readonly sparkPos: Float32Array;
  private readonly sparkVel: Float32Array;
  private readonly sparkCount = 32;
  private readonly flashLight: THREE.PointLight;
  private readonly ringHalo: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;

  private age = 0;
  private readonly maxAge = 0.54;
  private radius = 2;
  private active = false;

  constructor(scene: THREE.Scene, color = 0xffb347) {
    this.group = new THREE.Group();
    this.group.visible = false;

    this.outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ringOuter = new THREE.Mesh(new THREE.RingGeometry(0.76, 1.0, 48), this.outerMat);
    this.ringOuter.rotation.x = -Math.PI / 2;

    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ringInner = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.72, 36), this.innerMat);
    this.ringInner.rotation.x = -Math.PI / 2;

    this.haloMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ringHalo = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.0, 0.65, 32, 1, true), this.haloMat);
    this.ringHalo.position.y = 0.32;

    this.flashLight = new THREE.PointLight(color, 0, 9, 1.7);
    this.flashLight.position.y = 1.1;

    this.sparkPos = new Float32Array(this.sparkCount * 3);
    this.sparkVel = new Float32Array(this.sparkCount * 3);
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute("position", new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkMat = new THREE.PointsMaterial({
      color,
      map: orbTexture(),
      size: 0.42,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sparks = new THREE.Points(this.sparkGeo, this.sparkMat);

    this.group.add(this.ringOuter, this.ringInner, this.ringHalo, this.flashLight, this.sparks);
    scene.add(this.group);
  }

  fire(x: number, z: number, radius: number, color = 0xffb347): void {
    this.outerMat.color.setHex(color);
    this.haloMat.color.setHex(color);
    this.sparkMat.color.setHex(color);
    this.flashLight.color.setHex(color);
    this.flashLight.intensity = 18;
    this.radius = radius;
    this.group.position.set(x, 0.08, z);
    this.group.visible = true;
    this.age = 0;
    this.active = true;

    for (let i = 0; i < this.sparkCount; i++) {
      const a = (i / this.sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const spd = radius * 2.1 * (0.65 + Math.random() * 0.65);
      this.sparkPos[i * 3] = Math.cos(a) * 0.25;
      this.sparkPos[i * 3 + 1] = 0.16;
      this.sparkPos[i * 3 + 2] = Math.sin(a) * 0.25;
      this.sparkVel[i * 3] = Math.cos(a) * spd;
      this.sparkVel[i * 3 + 1] = 1.8 + Math.random() * 2.4;
      this.sparkVel[i * 3 + 2] = Math.sin(a) * spd;
    }
    (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.age += dt;
    const t = this.age / this.maxAge;
    if (t >= 1) {
      this.active = false;
      this.flashLight.intensity = 0;
      this.group.visible = false;
      return;
    }
    const ease = 1 - (1 - t) * (1 - t);
    const rScale = 0.32 + ease * this.radius;
    this.ringOuter.scale.setScalar(rScale);
    this.ringInner.scale.setScalar(0.2 + ease * this.radius * 0.85);
    this.ringHalo.scale.set(rScale * 0.92, 0.6 + ease * 1.4, rScale * 0.92);
    this.outerMat.opacity = 0.95 * (1 - t);
    this.innerMat.opacity = 0.65 * (1 - t) * (1 - t);
    this.haloMat.opacity = 0.42 * (1 - t) * (1 - t);
    this.sparkMat.opacity = 0.95 * (1 - t);
    this.flashLight.intensity = 18 * (1 - t) * (1 - t);

    for (let i = 0; i < this.sparkCount; i++) {
      const idx = i * 3;
      this.sparkPos[idx] += this.sparkVel[idx] * dt;
      this.sparkPos[idx + 1] = Math.max(0.05, this.sparkPos[idx + 1] + this.sparkVel[idx + 1] * dt);
      this.sparkPos[idx + 2] += this.sparkVel[idx + 2] * dt;
      this.sparkVel[idx + 1] -= 6.8 * dt;
    }
    (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.ringOuter.geometry.dispose();
    this.ringInner.geometry.dispose();
    this.ringHalo.geometry.dispose();
    this.outerMat.dispose();
    this.innerMat.dispose();
    this.haloMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.group.removeFromParent();
  }
}

// ---------- Multi-layer glowing projectile with tapered energy trail (pooled - zero shader/GC lag!) ----------
interface PooledProjVisual {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  auraMat: THREE.MeshBasicMaterial;
  halo: THREE.Sprite;
  haloMat: THREE.SpriteMaterial;
  trailMeshes: THREE.Mesh[];
  trailMats: THREE.MeshBasicMaterial[];
}

const _projPool: PooledProjVisual[] = [];
const TRAIL_NODES = 6;

function acquireProjVisual(scene: THREE.Scene, color: number): PooledProjVisual {
  let v = _projPool.pop();
  if (!v) {
    const group = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const core = new THREE.Mesh(PROJ_CORE_GEO, coreMat);
    const auraMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const aura = new THREE.Mesh(PROJ_AURA_GEO, auraMat);
    const haloMat = new THREE.SpriteMaterial({
      map: orbTexture(),
      color,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(0.85);
    group.add(core, aura, halo);

    const trailMeshes: THREE.Mesh[] = [];
    const trailMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < TRAIL_NODES; i++) {
      const tMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.34 * (1 - i / TRAIL_NODES),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const tMesh = new THREE.Mesh(PROJ_TRAIL_GEO, tMat);
      tMesh.scale.setScalar(0.85 - i * 0.11);
      trailMeshes.push(tMesh);
      trailMats.push(tMat);
    }
    v = { group, coreMat, auraMat, halo, haloMat, trailMeshes, trailMats };
  }
  v.auraMat.color.setHex(color);
  v.haloMat.color.setHex(color);
  for (let i = 0; i < TRAIL_NODES; i++) {
    v.trailMats[i].color.setHex(color);
    v.trailMeshes[i].visible = true;
    if (!v.trailMeshes[i].parent) scene.add(v.trailMeshes[i]);
  }
  v.group.visible = true;
  if (!v.group.parent) scene.add(v.group);
  return v;
}

function releaseProjVisual(v: PooledProjVisual): void {
  v.group.visible = false;
  for (let i = 0; i < v.trailMeshes.length; i++) {
    v.trailMeshes[i].visible = false;
  }
  _projPool.push(v);
}

export class Projectile {
  private readonly visual: PooledProjVisual;
  private readonly trailHistory: THREE.Vector3[] = [];
  pos: THREE.Vector3;
  private prev: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
  private age = 0;
  private maxAge = 1.45;
  private active = true;

  constructor(scene: THREE.Scene, start: THREE.Vector3, dir: THREE.Vector3, color = 0xc77bff, speed = 17) {
    this.pos = start.clone();
    this.prev = start.clone();
    this.dir = dir.clone().normalize();
    this.speed = speed;

    this.visual = acquireProjVisual(scene, color);
    this.visual.group.position.copy(this.pos);
    for (let i = 0; i < TRAIL_NODES; i++) {
      this.visual.trailMeshes[i].position.copy(this.pos);
      this.trailHistory.push(this.pos.clone());
    }
  }

  get alive(): boolean {
    return this.active;
  }

  step(dt: number): { from: THREE.Vector3; to: THREE.Vector3 } | null {
    if (!this.active) return null;
    this.age += dt;
    if (this.age > this.maxAge) {
      this.kill();
      return null;
    }
    this.prev.copy(this.pos);
    this.pos.addScaledVector(this.dir, this.speed * dt);
    this.visual.group.position.copy(this.pos);

    const pulse = 0.8 + Math.sin(this.age * 28) * 0.12;
    this.visual.halo.scale.setScalar(pulse);

    for (let i = this.trailHistory.length - 1; i > 0; i--) {
      this.trailHistory[i].copy(this.trailHistory[i - 1]);
    }
    this.trailHistory[0].copy(this.prev);
    for (let i = 0; i < this.visual.trailMeshes.length; i++) {
      this.visual.trailMeshes[i].position.copy(this.trailHistory[i]);
    }

    return { from: this.prev, to: this.pos };
  }

  kill(): void {
    if (!this.active) return;
    this.active = false;
    releaseProjVisual(this.visual);
  }
}

// ---------- Soft-orb rising particle burst (heal / dodge / wall impact) ----------
export class SparkleBurst {
  private readonly points: THREE.Points;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.PointsMaterial;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly count = 14;
  private readonly spread: number;
  private age = 0;
  private readonly maxAge = 0.58;
  private active = false;

  constructor(scene: THREE.Scene, color: number, radius = 0.85) {
    this.spread = radius;
    this.pos = new Float32Array(this.count * 3);
    this.vel = new Float32Array(this.count * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({
      color,
      map: orbTexture(),
      size: 0.36,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.visible = false;
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  fire(x: number, y: number, z: number): void {
    for (let i = 0; i < this.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * this.spread * 0.45;
      this.pos[i * 3] = x + Math.cos(a) * r;
      this.pos[i * 3 + 1] = y + (Math.random() - 0.3) * 0.35;
      this.pos[i * 3 + 2] = z + Math.sin(a) * r;
      const spd = this.spread * (1.2 + Math.random() * 1.4);
      this.vel[i * 3] = Math.cos(a) * spd;
      this.vel[i * 3 + 1] = 1.4 + Math.random() * 1.8;
      this.vel[i * 3 + 2] = Math.sin(a) * spd;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.points.visible = true;
    this.age = 0;
    this.active = true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.age += dt;
    const t = this.age / this.maxAge;
    if (t >= 1) {
      this.active = false;
      this.points.visible = false;
      return;
    }
    for (let i = 0; i < this.count; i++) {
      const idx = i * 3;
      this.pos[idx] += this.vel[idx] * dt;
      this.pos[idx + 1] += this.vel[idx + 1] * dt;
      this.pos[idx + 2] += this.vel[idx + 2] * dt;
      this.vel[idx] *= 0.94;
      this.vel[idx + 2] *= 0.94;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.mat.opacity = 0.9 * (1 - t);
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.points.removeFromParent();
  }
}

// ---------- Dual-layer 3D Crescent Weapon Slash Arc ----------
export class SlashArc {
  private readonly group: THREE.Group;
  private readonly outerMesh: THREE.Mesh;
  private readonly innerMesh: THREE.Mesh;
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private age = 0;
  private readonly maxAge = 0.22;
  private active = false;
  private baseYaw = 0;
  private flip = 1;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.name = "vfx_slash_arc";

    this.outerMat = new THREE.MeshBasicMaterial({
      color: 0xffd28a,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.outerMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 2.05, 24, 1, -Math.PI * 0.42, Math.PI * 0.84),
      this.outerMat
    );

    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.innerMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.45, 1.92, 24, 1, -Math.PI * 0.36, Math.PI * 0.72),
      this.innerMat
    );
    this.innerMesh.position.z = 0.02;

    this.group.add(this.outerMesh, this.innerMesh);
    scene.add(this.group);
  }

  fire(x: number, y: number, z: number, yaw: number, comboStep: number, color = 0xffd28a): void {
    this.active = true;
    this.age = 0;
    this.baseYaw = yaw;
    this.flip = comboStep % 2 === 0 ? 1 : -1;
    this.outerMat.color.setHex(color);
    this.outerMat.opacity = 0.92;
    this.innerMat.opacity = 0.95;
    this.group.position.set(x, y + 0.88, z);
    this.group.rotation.set(-Math.PI / 2 + this.flip * 0.22, 0, yaw - Math.PI / 2);
    this.group.scale.setScalar(0.85);
    this.group.visible = true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.age += dt;
    if (this.age >= this.maxAge) {
      this.active = false;
      this.group.visible = false;
      return;
    }
    const t = this.age / this.maxAge;
    this.group.scale.setScalar(0.85 + t * 0.42);
    this.group.rotation.z = this.baseYaw - Math.PI / 2 + this.flip * (t - 0.5) * 1.05;
    const fade = (1 - t) * (1 - t);
    this.outerMat.opacity = fade * 0.9;
    this.innerMat.opacity = fade * 0.95;
  }

  dispose(): void {
    this.outerMesh.geometry.dispose();
    this.innerMesh.geometry.dispose();
    this.outerMat.dispose();
    this.innerMat.dispose();
    this.group.removeFromParent();
  }
}

// ---------- Channeled Recall VFX (dual counter-rotating rune rings + rising pillar + vortex motes) ----------
export class RecallChannelVfx {
  private readonly group: THREE.Group;
  private readonly outerRing: THREE.Mesh;
  private readonly innerRing: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly light: THREE.PointLight;
  private readonly motes: THREE.Points;
  private readonly moteGeo: THREE.BufferGeometry;
  private readonly moteMat: THREE.PointsMaterial;
  private readonly motePos: Float32Array;
  private readonly motePhase: Float32Array;
  private readonly moteCount = 28;
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    this.group = new THREE.Group();
    this.group.visible = false;

    this.outerMat = new THREE.MeshBasicMaterial({
      color: 0x6ecbff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.outerRing = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.38, 6), this.outerMat);
    this.outerRing.rotation.x = -Math.PI / 2;
    this.outerRing.position.y = 0.06;

    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xc294ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.innerRing = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.84, 36), this.innerMat);
    this.innerRing.rotation.x = -Math.PI / 2;
    this.innerRing.position.y = 0.08;

    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0x8be2ff,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.05, 4.8, 24, 1, true), this.beamMat);
    this.beam.position.y = 2.4;

    this.light = new THREE.PointLight(0x6ecbff, 0, 8, 1.6);
    this.light.position.y = 1.4;

    this.motePos = new Float32Array(this.moteCount * 3);
    this.motePhase = new Float32Array(this.moteCount);
    for (let i = 0; i < this.moteCount; i++) {
      this.motePhase[i] = (i / this.moteCount) * Math.PI * 2;
    }
    this.moteGeo = new THREE.BufferGeometry();
    this.moteGeo.setAttribute("position", new THREE.BufferAttribute(this.motePos, 3));
    this.moteMat = new THREE.PointsMaterial({
      color: 0xbef0ff,
      map: orbTexture(),
      size: 0.26,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.motes = new THREE.Points(this.moteGeo, this.moteMat);

    this.group.add(this.outerRing, this.innerRing, this.beam, this.light, this.motes);
    scene.add(this.group);
  }

  update(dt: number, active: boolean, x: number, z: number, progress: number): void {
    if (!active) {
      this.group.visible = false;
      this.light.intensity = 0;
      return;
    }
    this.group.visible = true;
    this.group.position.set(x, 0, z);
    this.elapsed += dt;
    const p = Math.max(0, Math.min(1, progress));
    const spin = 1.6 + p * 5.2;
    this.outerRing.rotation.z += dt * spin;
    this.innerRing.rotation.z -= dt * spin * 1.4;
    this.outerRing.scale.setScalar(0.85 + p * 0.35);
    this.innerRing.scale.setScalar(0.65 + p * 0.45);
    this.beam.scale.set(1.1 - p * 0.55, 0.4 + p * 1.0, 1.1 - p * 0.55);
    this.beamMat.opacity = 0.14 + p * 0.42;
    this.light.intensity = 6 + p * 16;

    for (let i = 0; i < this.moteCount; i++) {
      const a = this.motePhase[i] + this.elapsed * (2.4 + p * 4.0);
      const y = ((this.elapsed * (1.2 + p * 1.8) + i * 0.21) % 3.6) + 0.1;
      const rad = (1.15 - p * 0.45) * (1 - y / 5.2);
      this.motePos[i * 3] = Math.cos(a) * rad;
      this.motePos[i * 3 + 1] = y;
      this.motePos[i * 3 + 2] = Math.sin(a) * rad;
    }
    (this.moteGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.outerRing.geometry.dispose();
    this.innerRing.geometry.dispose();
    this.beam.geometry.dispose();
    this.outerMat.dispose();
    this.innerMat.dispose();
    this.beamMat.dispose();
    this.moteGeo.dispose();
    this.moteMat.dispose();
    this.group.removeFromParent();
  }
}

// ---------- Pooled Hit Impact Spark + Flash Burst (fires on every melee/crit/projectile hit) ----------
interface ImpactSlot {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  sparks: THREE.Points;
  sparkGeo: THREE.BufferGeometry;
  sparkMat: THREE.PointsMaterial;
  pos: Float32Array;
  vel: Float32Array;
  age: number;
  maxAge: number;
  active: boolean;
}

const IMPACT_RING_GEO = new THREE.RingGeometry(0.12, 0.28, 20);

export class ImpactBurstVfx {
  private readonly slots: ImpactSlot[] = [];
  private readonly flashLight: THREE.PointLight;
  private cursor = 0;

  constructor(scene: THREE.Scene, poolSize = 6) {
    this.flashLight = new THREE.PointLight(0xffd27a, 0, 6, 2);
    scene.add(this.flashLight);

    const count = 12;
    for (let s = 0; s < poolSize; s++) {
      const group = new THREE.Group();
      group.visible = false;
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(IMPACT_RING_GEO, ringMat);
      const pos = new Float32Array(count * 3);
      const vel = new Float32Array(count * 3);
      const sparkGeo = new THREE.BufferGeometry();
      sparkGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const sparkMat = new THREE.PointsMaterial({
        color: 0xffe4a8,
        map: orbTexture(),
        size: 0.28,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sparks = new THREE.Points(sparkGeo, sparkMat);
      group.add(ring, sparks);
      scene.add(group);
      this.slots.push({
        group,
        ring,
        ringMat,
        sparks,
        sparkGeo,
        sparkMat,
        pos,
        vel,
        age: 0,
        maxAge: 0.28,
        active: false,
      });
    }
  }

  fire(x: number, y: number, z: number, color = 0xffd27a, crit = false): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = crit ? 0.36 : 0.24;
    slot.group.position.set(x, y, z);
    slot.group.visible = true;
    slot.ring.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    slot.ringMat.color.setHex(color);
    slot.sparkMat.color.setHex(color);
    slot.sparkMat.size = crit ? 0.38 : 0.26;
    this.flashLight.position.set(x, y, z);
    this.flashLight.color.setHex(color);
    this.flashLight.intensity = Math.max(this.flashLight.intensity, crit ? 14 : 7);

    const count = slot.pos.length / 3;
    const boost = crit ? 1.55 : 1.0;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const spd = (2.2 + Math.random() * 2.8) * boost;
      slot.pos[i * 3] = 0;
      slot.pos[i * 3 + 1] = 0;
      slot.pos[i * 3 + 2] = 0;
      slot.vel[i * 3] = Math.cos(a) * spd;
      slot.vel[i * 3 + 1] = (1.0 + Math.random() * 2.4) * boost;
      slot.vel[i * 3 + 2] = Math.sin(a) * spd;
    }
    (slot.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  update(dt: number): void {
    if (this.flashLight.intensity > 0.05) {
      this.flashLight.intensity *= Math.max(0, 1 - dt * 12);
    } else if (this.flashLight.intensity !== 0) {
      this.flashLight.intensity = 0;
    }
    for (const s of this.slots) {
      if (!s.active) continue;
      s.age += dt;
      const t = s.age / s.maxAge;
      if (t >= 1) {
        s.active = false;
        s.group.visible = false;
        continue;
      }
      const ease = 1 - (1 - t) * (1 - t);
      s.ring.scale.setScalar(0.5 + ease * 2.6);
      s.ringMat.opacity = (1 - t) * 0.9;
      s.sparkMat.opacity = 1 - t;
      const count = s.pos.length / 3;
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        s.pos[idx] += s.vel[idx] * dt;
        s.pos[idx + 1] += s.vel[idx + 1] * dt;
        s.pos[idx + 2] += s.vel[idx + 2] * dt;
        s.vel[idx + 1] -= 7.5 * dt;
      }
      (s.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.flashLight.removeFromParent();
    for (const s of this.slots) {
      s.ringMat.dispose();
      s.sparkGeo.dispose();
      s.sparkMat.dispose();
      s.group.removeFromParent();
    }
  }
}

// ---------- Jagged 3D Lightning Arcs (Chain Lightning / Holy Smite) ----------
interface ActiveArc {
  line: THREE.Line;
  geo: THREE.BufferGeometry;
  mat: THREE.LineBasicMaterial;
  age: number;
  maxAge: number;
}

export class LightningArcVfx {
  private readonly scene: THREE.Scene;
  private readonly arcs: ActiveArc[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  fire(from: THREE.Vector3, to: THREE.Vector3, color = 0x7ef5ff, segments = 8, jitter = 0.45): void {
    const pts = new Float32Array((segments + 1) * 3);
    for (let i = 0; i <= segments; i++) {
      const f = i / segments;
      const j = i === 0 || i === segments ? 0 : jitter;
      pts[i * 3] = from.x + (to.x - from.x) * f + (Math.random() - 0.5) * j;
      pts[i * 3 + 1] = from.y + (to.y - from.y) * f + (Math.random() - 0.5) * j * 0.8;
      pts[i * 3 + 2] = from.z + (to.z - from.z) * f + (Math.random() - 0.5) * j;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.arcs.push({ line, geo, mat, age: 0, maxAge: 0.28 });
  }

  update(dt: number): void {
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.age += dt;
      if (a.age >= a.maxAge) {
        a.geo.dispose();
        a.mat.dispose();
        a.line.removeFromParent();
        this.arcs.splice(i, 1);
        continue;
      }
      a.mat.opacity = 1 - a.age / a.maxAge;
    }
  }

  dispose(): void {
    for (const a of this.arcs) {
      a.geo.dispose();
      a.mat.dispose();
      a.line.removeFromParent();
    }
    this.arcs.length = 0;
  }
}

// ---------- High-Energy Piercing Beam (Snipe Railbolt / Grappling Chain) ----------
interface ActiveBeam {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  outerMat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

const BEAM_CORE_GEO = new THREE.CylinderGeometry(0.06, 0.06, 1, 8, 1, true);
const BEAM_OUTER_GEO = new THREE.CylinderGeometry(0.2, 0.2, 1, 10, 1, true);
BEAM_CORE_GEO.rotateX(Math.PI / 2);
BEAM_OUTER_GEO.rotateX(Math.PI / 2);

export class BeamVfx {
  private readonly scene: THREE.Scene;
  private readonly beams: ActiveBeam[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  fire(from: THREE.Vector3, to: THREE.Vector3, color = 0x7ef5ff): void {
    const group = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(BEAM_CORE_GEO, coreMat);
    const outer = new THREE.Mesh(BEAM_OUTER_GEO, outerMat);
    group.add(core, outer);

    const midX = (from.x + to.x) * 0.5;
    const midY = (from.y + to.y) * 0.5;
    const midZ = (from.z + to.z) * 0.5;
    const len = Math.max(0.2, from.distanceTo(to));
    group.position.set(midX, midY, midZ);
    group.lookAt(to);
    group.scale.set(1, 1, len);
    this.scene.add(group);
    this.beams.push({ group, coreMat, outerMat, age: 0, maxAge: 0.34 });
  }

  update(dt: number): void {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      const t = b.age / b.maxAge;
      if (t >= 1) {
        b.coreMat.dispose();
        b.outerMat.dispose();
        b.group.removeFromParent();
        this.beams.splice(i, 1);
        continue;
      }
      const w = 1 - t * 0.7;
      b.group.scale.x = w;
      b.group.scale.y = w;
      b.coreMat.opacity = 1 - t;
      b.outerMat.opacity = 0.65 * (1 - t);
    }
  }

  dispose(): void {
    for (const b of this.beams) {
      b.coreMat.dispose();
      b.outerMat.dispose();
      b.group.removeFromParent();
    }
    this.beams.length = 0;
  }
}

// ---------- Persistent Ground AoE Zones (Consecrated Ground / Singularity / Venom Trap / Molten Caldera) ----------
export type GroundZoneKind = "consecrate" | "singularity" | "venom" | "caldera";

interface ActiveGroundZone {
  kind: GroundZoneKind;
  x: number;
  z: number;
  radius: number;
  age: number;
  duration: number;
  tickTimer: number;
  tickInterval: number;
  onTick: (x: number, z: number, radius: number) => void;
  group: THREE.Group;
  ringOuter: THREE.Mesh;
  ringInner: THREE.Mesh;
  disc: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  discMat: THREE.MeshBasicMaterial;
  motes: THREE.Points;
  moteGeo: THREE.BufferGeometry;
  moteMat: THREE.PointsMaterial;
  motePos: Float32Array;
  motePhase: Float32Array;
  light: THREE.PointLight;
}

export class GroundZoneManager {
  private readonly scene: THREE.Scene;
  private readonly zones: ActiveGroundZone[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  spawn(opts: {
    kind: GroundZoneKind;
    x: number;
    z: number;
    radius: number;
    duration: number;
    tickInterval: number;
    color: number;
    onTick: (x: number, z: number, radius: number) => void;
  }): void {
    const group = new THREE.Group();
    group.position.set(opts.x, 0.06, opts.z);

    const outerMat = new THREE.MeshBasicMaterial({
      color: opts.color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringOuter = new THREE.Mesh(new THREE.RingGeometry(opts.radius * 0.88, opts.radius, 36), outerMat);
    ringOuter.rotation.x = -Math.PI / 2;

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringInner = new THREE.Mesh(new THREE.RingGeometry(opts.radius * 0.48, opts.radius * 0.56, 6), innerMat);
    ringInner.rotation.x = -Math.PI / 2;
    ringInner.position.y = 0.02;

    const discMat = new THREE.MeshBasicMaterial({
      color: opts.color,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(opts.radius * 0.9, 32), discMat);
    disc.rotation.x = -Math.PI / 2;

    const count = 24;
    const motePos = new Float32Array(count * 3);
    const motePhase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      motePhase[i] = (i / count) * Math.PI * 2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: opts.color,
      map: orbTexture(),
      size: 0.28,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    const light = new THREE.PointLight(opts.color, 10, opts.radius * 2.5, 1.8);
    light.position.y = 0.9;

    group.add(ringOuter, ringInner, disc, motes, light);
    this.scene.add(group);

    this.zones.push({
      kind: opts.kind,
      x: opts.x,
      z: opts.z,
      radius: opts.radius,
      age: 0,
      duration: opts.duration,
      tickTimer: 0.1,
      tickInterval: opts.tickInterval,
      onTick: opts.onTick,
      group,
      ringOuter,
      ringInner,
      disc,
      outerMat,
      innerMat,
      discMat,
      motes,
      moteGeo,
      moteMat,
      motePos,
      motePhase,
      light,
    });
  }

  update(dt: number): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.age += dt;
      if (z.age >= z.duration) {
        z.ringOuter.geometry.dispose();
        z.ringInner.geometry.dispose();
        z.disc.geometry.dispose();
        z.outerMat.dispose();
        z.innerMat.dispose();
        z.discMat.dispose();
        z.moteGeo.dispose();
        z.moteMat.dispose();
        z.group.removeFromParent();
        this.zones.splice(i, 1);
        continue;
      }

      const fade = z.duration - z.age < 0.6 ? (z.duration - z.age) / 0.6 : 1;
      z.ringOuter.rotation.z += dt * (z.kind === "singularity" ? -2.8 : 0.9);
      z.ringInner.rotation.z -= dt * (z.kind === "singularity" ? -4.2 : 1.6);
      z.outerMat.opacity = 0.85 * fade;
      z.innerMat.opacity = 0.45 * fade;
      z.discMat.opacity = (0.15 + 0.06 * Math.sin(z.age * 6)) * fade;
      z.moteMat.opacity = 0.9 * fade;
      z.light.intensity = 10 * fade;

      const count = z.motePhase.length;
      for (let m = 0; m < count; m++) {
        const p = (z.age * 0.9 + m * 0.17) % 1;
        const a = z.motePhase[m] + z.age * (z.kind === "singularity" ? 3.8 : 1.1);
        const r = z.kind === "singularity" ? z.radius * (1 - p) : z.radius * (0.25 + (m % 5) * 0.17);
        const y = z.kind === "singularity" ? 0.25 + Math.sin(p * Math.PI) * 1.1 : 0.1 + p * 1.8;
        z.motePos[m * 3] = Math.cos(a) * r;
        z.motePos[m * 3 + 1] = y;
        z.motePos[m * 3 + 2] = Math.sin(a) * r;
      }
      (z.moteGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        z.tickTimer = z.tickInterval;
        z.onTick(z.x, z.z, z.radius);
      }
    }
  }

  dispose(): void {
    for (const z of this.zones) {
      z.ringOuter.geometry.dispose();
      z.ringInner.geometry.dispose();
      z.disc.geometry.dispose();
      z.outerMat.dispose();
      z.innerMat.dispose();
      z.discMat.dispose();
      z.moteGeo.dispose();
      z.moteMat.dispose();
      z.group.removeFromParent();
    }
    this.zones.length = 0;
  }
}

// ---------- Delayed Skyfall Strikes (Skyfall Meteor / Holy Smite Pillar) ----------
interface ActiveSkyfall {
  x: number;
  z: number;
  radius: number;
  age: number;
  delay: number;
  impacted: boolean;
  onImpact: (x: number, z: number, radius: number) => void;
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  projectile: THREE.Mesh;
  projMat: THREE.MeshBasicMaterial;
  pillar: boolean;
}

const METEOR_GEO = new THREE.DodecahedronGeometry(0.55, 1);
const SMITE_PILLAR_GEO = new THREE.CylinderGeometry(0.55, 0.75, 12, 16, 1, true);

export class SkyfallManager {
  private readonly scene: THREE.Scene;
  private readonly strikes: ActiveSkyfall[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  spawn(opts: {
    x: number;
    z: number;
    radius: number;
    delay: number;
    color: number;
    pillar?: boolean;
    onImpact: (x: number, z: number, radius: number) => void;
  }): void {
    const group = new THREE.Group();
    group.position.set(opts.x, 0.06, opts.z);

    const ringMat = new THREE.MeshBasicMaterial({
      color: opts.color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(opts.radius * 0.82, opts.radius, 36), ringMat);
    ring.rotation.x = -Math.PI / 2;

    const projMat = new THREE.MeshBasicMaterial({
      color: opts.color,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const projectile = new THREE.Mesh(opts.pillar ? SMITE_PILLAR_GEO : METEOR_GEO, projMat);
    projectile.position.y = opts.pillar ? 6 : 13;
    if (opts.pillar) projectile.scale.set(0.25, 1, 0.25);

    group.add(ring, projectile);
    this.scene.add(group);
    this.strikes.push({
      x: opts.x,
      z: opts.z,
      radius: opts.radius,
      age: 0,
      delay: opts.delay,
      impacted: false,
      onImpact: opts.onImpact,
      group,
      ring,
      ringMat,
      projectile,
      projMat,
      pillar: Boolean(opts.pillar),
    });
  }

  update(dt: number): void {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.age += dt;
      const total = s.delay + 0.35;
      if (s.age >= total) {
        s.ring.geometry.dispose();
        s.ringMat.dispose();
        s.projMat.dispose();
        s.group.removeFromParent();
        this.strikes.splice(i, 1);
        continue;
      }

      if (!s.impacted) {
        const p = Math.min(1, s.age / s.delay);
        s.ring.rotation.z += dt * 4.5;
        s.ring.scale.setScalar(0.35 + p * 0.65);
        if (s.pillar) {
          s.projectile.scale.set(0.25 + p * 1.1, 1, 0.25 + p * 1.1);
          s.projMat.opacity = 0.25 + p * 0.75;
        } else {
          s.projectile.position.y = 13 * (1 - p * p) + 0.5;
          s.projectile.rotation.x += dt * 7;
          s.projectile.rotation.z += dt * 5;
        }
        if (s.age >= s.delay) {
          s.impacted = true;
          s.onImpact(s.x, s.z, s.radius);
        }
      } else {
        const f = (s.age - s.delay) / 0.35;
        s.ringMat.opacity = (1 - f) * 0.85;
        s.projMat.opacity = (1 - f) * 0.9;
        if (s.pillar) {
          s.projectile.scale.set(1.35 * (1 - f * 0.6), 1, 1.35 * (1 - f * 0.6));
        } else {
          s.projectile.scale.setScalar(1 + f * 1.6);
        }
      }
    }
  }

  dispose(): void {
    for (const s of this.strikes) {
      s.ring.geometry.dispose();
      s.ringMat.dispose();
      s.projMat.dispose();
      s.group.removeFromParent();
    }
    this.strikes.length = 0;
  }
}
