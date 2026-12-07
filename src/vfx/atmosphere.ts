// Atmospheric floating dust motes / catacomb spores / rising sanctum embers
// that follow the player's neighborhood with zero per-frame garbage.
import * as THREE from "three";

function makeSoftGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.7)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export class DungeonAtmosphere {
  private readonly points: THREE.Points;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.PointsMaterial;
  private readonly tex: THREE.CanvasTexture;
  private readonly positions: Float32Array;
  private readonly speeds: Float32Array;
  private readonly phases: Float32Array;
  private readonly count: number;
  private activeCount: number;
  private updateStride = 1;
  private frameTick = 0;
  private accumDt = 0;
  private readonly radius = 16;
  private readonly height = 4.6;

  constructor(scene: THREE.Scene, count = 220) {
    this.count = count;
    this.activeCount = count;
    this.positions = new Float32Array(count * 3);
    this.speeds = new Float32Array(count);
    this.phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      this.positions[i * 3] = (Math.random() - 0.5) * this.radius * 2;
      this.positions[i * 3 + 1] = 0.25 + Math.random() * this.height;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * this.radius * 2;
      this.speeds[i] = 0.18 + Math.random() * 0.42;
      this.phases[i] = Math.random() * Math.PI * 2;
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    this.tex = makeSoftGlowTexture();

    this.mat = new THREE.PointsMaterial({
      color: 0xffcc7a,
      map: this.tex,
      size: 0.22,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.name = "dungeon_atmosphere";
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setColor(hex: number): void {
    this.mat.color.setHex(hex);
  }

  setQuality(q: "low" | "medium" | "high"): void {
    if (q === "low") {
      this.activeCount = Math.min(this.count, 65);
      this.updateStride = 2;
    } else if (q === "medium") {
      this.activeCount = Math.min(this.count, 130);
      this.updateStride = 1;
    } else {
      this.activeCount = this.count;
      this.updateStride = 1;
    }
    this.geo.setDrawRange(0, this.activeCount);
  }

  update(dt: number, time: number, centerX: number, centerZ: number): void {
    this.accumDt += dt;
    this.frameTick += 1;
    if (this.updateStride > 1 && this.frameTick % this.updateStride !== 0) {
      return;
    }
    const stepDt = this.accumDt;
    this.accumDt = 0;
    const pos = this.positions;
    const r = this.radius;
    const h = this.height;
    const n = this.activeCount;
    for (let i = 0; i < n; i++) {
      const idx = i * 3;
      let x = pos[idx] + Math.sin(time * 0.7 + this.phases[i]) * stepDt * 0.22;
      let y = pos[idx + 1] + this.speeds[i] * stepDt;
      let z = pos[idx + 2] + Math.cos(time * 0.6 + this.phases[i]) * stepDt * 0.22;

      if (y > h) y -= h - 0.2;
      if (x - centerX > r) x -= r * 2;
      else if (x - centerX < -r) x += r * 2;
      if (z - centerZ > r) z -= r * 2;
      else if (z - centerZ < -r) z += r * 2;

      pos[idx] = x;
      pos[idx + 1] = y;
      pos[idx + 2] = z;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
