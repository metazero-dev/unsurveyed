// Dragon boss for Floor 3 (The Hollow Sanctum).
// Telegraphed ground AoE slam + fireball breath. Pure three.js + AnimationMixer;
// game logic injected via callbacks.
import * as THREE from "three";
import { loadGLTF, cloneActor } from "../assets/loader";
import { createContactShadow } from "../vfx/contactShadow";
import type { ColliderBox } from "../dungeon/builder";

export type BossVariant = "wyrm" | "sovereign";

export interface BossArchetype {
  variant: BossVariant;
  url: string;
  label: string;
  height: number;
  flying: boolean;
  hp: number;
  damage: number;
  breathDamage: number;
  speed: number;
  aggroRadius: number;
  slamRadius: number;
  idleClip: string;
  walkClip: string;
  attackClip: string;
  hitClip: string;
  deathClip: string;
  breatheClip: string;
  xpValue: number;
}

export const BOSS_ARCHETYPES: Record<BossVariant, BossArchetype> = {
  wyrm: {
    variant: "wyrm",
    url: "assets/quaternius/monsters/Flying/glTF/Dragon_Evolved.gltf",
    label: "Ignis - The Arcane Wyrm",
    height: 2.9,
    flying: true,
    hp: 5120,
    damage: 114,
    breathDamage: 90,
    speed: 2.7,
    aggroRadius: 16,
    slamRadius: 3.7,
    idleClip: "Flying_Idle",
    walkClip: "Fast_Flying",
    attackClip: "Headbutt",
    hitClip: "HitReact",
    deathClip: "Death",
    breatheClip: "Yes",
    xpValue: 550,
  },
  sovereign: {
    variant: "sovereign",
    url: "assets/quaternius/monsters/Big/glTF/Demon.gltf",
    label: "Malakor - The Hollow Sovereign",
    height: 4.15,
    flying: false,
    hp: 11600,
    damage: 162,
    breathDamage: 114,
    speed: 3.1,
    aggroRadius: 18,
    slamRadius: 4.4,
    idleClip: "Idle",
    walkClip: "Run",
    attackClip: "Punch",
    hitClip: "HitReact",
    deathClip: "Death",
    breatheClip: "Wave",
    xpValue: 1500,
  },
};

export const BOSS_ARCHETYPE: BossArchetype = BOSS_ARCHETYPES.wyrm;

export interface BossHitContext {
  playerPos: THREE.Vector3;
  onPlayerDamage: (amount: number, sourcePos: THREE.Vector3, heavy: boolean) => void;
  onProjectile: (from: THREE.Vector3, dir: THREE.Vector3, damage: number) => void;
  onSlam: (pos: THREE.Vector3, radius: number) => void;
  onSummon?: (pos: THREE.Vector3) => void;
}

export interface BossCallbacks {
  onDeath: (boss: Boss) => void;
}

export type BossState = "idle" | "chase" | "telegraph" | "slam" | "breathe" | "hit" | "death";

const _dir = new THREE.Vector3();
const _tmp = new THREE.Vector3();

export class Boss {
  readonly archetype: BossArchetype;
  mesh: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction> = {};
  hp: number;
  maxHp: number;
  alive = true;
  state: BossState = "idle";
  private stateT = 0;
  private cooldown = 0;
  private breatheCooldown = 0;
  private hitFlashT = 0;
  private deathT = 0;
  private yaw = 0;
  private currentAnimName: string | null = null;
  private removed = false;
  private materials: THREE.Material[] = [];
  private idlePhase = Math.random() * Math.PI * 2;
  private hpBar: HTMLDivElement;
  private hpFill: HTMLDivElement;
  private hpText: HTMLDivElement;
  hoverHeight = 1.9;
  private summonedPhase2 = false;
  private summonedPhase3 = false;
  private ownedGeos: THREE.BufferGeometry[] = [];
  private auraGroup: THREE.Group | null = null;
  private auraOuterRing: THREE.Mesh | null = null;
  private auraInnerRing: THREE.Mesh | null = null;
  private auraLight: THREE.PointLight | null = null;
  private auraWisps: Array<{
    mesh: THREE.Mesh;
    angle: number;
    radius: number;
    speed: number;
    riseSpeed: number;
    phase: number;
  }> = [];

  private constructor(
    archetype: BossArchetype,
    mesh: THREE.Group,
    mixer: THREE.AnimationMixer,
    actions: Record<string, THREE.AnimationAction>,
    hpBar: HTMLDivElement,
    hpFill: HTMLDivElement,
    hpText: HTMLDivElement
  ) {
    this.archetype = archetype;
    this.mesh = mesh;
    this.mixer = mixer;
    this.actions = actions;
    this.hp = archetype.hp;
    this.maxHp = archetype.hp;
    this.hoverHeight = archetype.flying ? 1.85 : 0;
    this.hpBar = hpBar;
    this.hpFill = hpFill;
    this.hpText = hpText;
  }

  static async create(
    scene: THREE.Scene,
    hpBarParent: HTMLElement,
    spawn: { x: number; z: number },
    variant: BossVariant = "wyrm"
  ): Promise<Boss> {
    const arch = BOSS_ARCHETYPES[variant];
    const gltf = await loadGLTF(arch.url);
    const root = cloneActor(gltf) as THREE.Group;

    // Clone materials so hit-flash doesn't leak across instances.
    const materials: THREE.Material[] = [];
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          mesh.material = mat.map((m) => { const c = m.clone(); materials.push(c); return c; });
        } else if (mat) {
          const c = mat.clone(); materials.push(c); mesh.material = c;
        }
      }
    });

    // Normalize to target height; feet grounded via Box3.min.y.
    const box = new THREE.Box3().setFromObject(root);
    const height = box.max.y - box.min.y;
    const scale = arch.height / height;
    root.scale.setScalar(scale);
    root.position.y = -box.min.y * scale;

    const holder = new THREE.Group();
    holder.add(root);
    holder.name = variant === "sovereign" ? "boss_sovereign" : "boss_wyrm";
    holder.position.set(spawn.x, arch.flying ? 1.85 : 0, spawn.z);
    const shadowY = arch.flying ? -1.85 + 0.03 : 0.03;
    holder.add(createContactShadow(arch.height * 0.38, shadowY));
    // Boss aura light so Malakor / Ignis looks imposing in the arena
    const auraLight = new THREE.PointLight(
      variant === "sovereign" ? 0xa8143c : 0xff7b2e,
      variant === "sovereign" ? 26 : 20,
      variant === "sovereign" ? 15 : 12,
      1.6
    );
    auraLight.position.set(0, arch.height * 0.55, 0);
    holder.add(auraLight);

    const ownedGeos: THREE.BufferGeometry[] = [];
    let auraGroup: THREE.Group | null = null;
    let auraOuterRing: THREE.Mesh | null = null;
    let auraInnerRing: THREE.Mesh | null = null;
    const auraWisps: Boss["auraWisps"] = [];

    if (variant === "sovereign") {
      auraGroup = new THREE.Group();
      auraGroup.name = "boss_dark_aura";
      holder.add(auraGroup);

      // No ground ring: aura is just the orbiting wisps + pulsing light

      const wispGeo = new THREE.OctahedronGeometry(0.17, 0);
      const darkWispMat = new THREE.MeshBasicMaterial({
        color: 0x2b0842,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      const crimsonWispMat = new THREE.MeshBasicMaterial({
        color: 0xd91c4e,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      ownedGeos.push(wispGeo);

      for (let i = 0; i < 14; i++) {
        const wisp = new THREE.Mesh(wispGeo, i % 2 === 0 ? darkWispMat : crimsonWispMat);
        const angle = (i / 14) * Math.PI * 2;
        const radius = 1.35 + (i % 3) * 0.48;
        const phase = (i * 0.17) % 1;
        wisp.position.set(Math.cos(angle) * radius, 0.25 + phase * (arch.height * 0.85), Math.sin(angle) * radius);
        auraGroup.add(wisp);
        auraWisps.push({
          mesh: wisp,
          angle,
          radius,
          speed: (i % 2 === 0 ? 1 : -1) * (1.2 + (i % 4) * 0.28),
          riseSpeed: 0.38 + (i % 3) * 0.14,
          phase,
        });
      }
    }

    scene.add(holder);

    const mixer = new THREE.AnimationMixer(holder);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clipName of [arch.idleClip, arch.walkClip, arch.attackClip, arch.hitClip, arch.deathClip, arch.breatheClip]) {
      const clip = gltf.animations.find((a) => a.name === clipName);
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      action.enabled = true;
      actions[clipName] = action;
    }

    // Boss HP bar (fixed top-center below zone banner, zero overlap with minimap).
    const hpBar = document.createElement("div");
    hpBar.id = "hud-boss-bar";
    hpBar.style.cssText =
      "position:fixed;left:50%;top:68px;transform:translateX(-50%);width:min(440px,52vw);height:24px;border-radius:8px;background:rgba(10,8,14,0.85);border:1px solid rgba(255,90,58,0.75);pointer-events:none;z-index:58;display:none;overflow:hidden;box-shadow:0 4px 16px rgba(0,0,0,0.65);";
    const hpFill = document.createElement("div");
    hpFill.style.cssText =
      variant === "sovereign"
        ? "position:absolute;inset:2px;width:100%;border-radius:6px;background:linear-gradient(90deg,#c9182b,#ff5a3a,#ffd24a);transform-origin:left center;"
        : "position:absolute;inset:2px;width:100%;border-radius:6px;background:linear-gradient(90deg,#ff5a3a,#ffb347);transform-origin:left center;";
    const hpText = document.createElement("div");
    hpText.style.cssText =
      "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.14em;color:#fff;text-shadow:0 1px 2px #000;";
    hpText.textContent = arch.label.toUpperCase();
    hpBar.appendChild(hpFill);
    hpBar.appendChild(hpText);
    hpBarParent.appendChild(hpBar);

    const boss = new Boss(arch, holder, mixer, actions, hpBar, hpFill, hpText);
    boss.materials = materials;
    boss.idlePhase = Math.random() * Math.PI * 2;
    boss.ownedGeos = ownedGeos;
    boss.auraGroup = auraGroup;
    boss.auraOuterRing = auraOuterRing;
    boss.auraInnerRing = auraInnerRing;
    boss.auraLight = auraLight;
    boss.auraWisps = auraWisps;

    const idle = actions[arch.idleClip];
    if (idle) { idle.play(); idle.fadeIn(0.15); }
    return boss;
  }

  get pos(): THREE.Vector3 {
    return this.mesh.position;
  }

  get isFlying(): boolean {
    return true;
  }

  private setAnim(name: string, oneShot = false): void {
    const next = this.actions[name];
    if (!next) return;
    if (this.currentAnimName === name && !oneShot) return;
    next.reset();
    if (oneShot) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
    }
    next.fadeIn(0.12).play();
    if (this.currentAnimName && this.currentAnimName !== name) {
      this.actions[this.currentAnimName]?.fadeOut(0.12);
    }
    this.currentAnimName = name;
  }

  damage(amount: number, _fromPos: THREE.Vector3, _heavyHit: boolean): boolean {
    if (!this.alive) return false;
    this.hp -= amount;
    this.hitFlashT = 0.14;
    this.flashMaterial();
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.state = "death";
      this.deathT = 0;
      this.setAnim(this.archetype.deathClip, true);
      this.hpBar.style.display = "none";
      return true;
    }
    this.state = "hit";
    this.stateT = 0;
    this.setAnim(this.archetype.hitClip, true);
    return false;
  }

  private flashMaterial(): void {
    for (const mat of this.materials) {
      const m = mat as THREE.MeshStandardMaterial;
      if ("emissive" in m) {
        m.emissive = new THREE.Color(0xffffff);
        m.emissiveIntensity = 0.9;
      }
    }
  }

  private restoreMaterial(): void {
    for (const mat of this.materials) {
      const m = mat as THREE.MeshStandardMaterial;
      if ("emissive" in m) {
        m.emissive = new THREE.Color(0x000000);
        m.emissiveIntensity = 1;
      }
    }
  }

  update(dt: number, ctx: BossHitContext, colliders: ColliderBox[]): void {
    this.mixer.update(dt);
    this.stateT += dt;

    if (this.hitFlashT > 0) {
      this.hitFlashT -= dt;
      if (this.hitFlashT <= 0) this.restoreMaterial();
    }

    // Animate Sovereign dark aura (rings, orbiting shadow/ember wisps, pulsing crimson light)
    if (this.auraGroup) {
      if (!this.alive) {
        this.auraGroup.visible = false;
        if (this.auraLight) this.auraLight.intensity = Math.max(0, this.auraLight.intensity - dt * 28);
      } else {
        if (this.auraOuterRing) this.auraOuterRing.rotation.z += dt * 0.65;
        if (this.auraInnerRing) this.auraInnerRing.rotation.z -= dt * 1.15;
        if (this.auraLight) {
          this.auraLight.intensity = 24 + Math.sin(performance.now() * 0.0034 + this.idlePhase) * 6;
        }
        for (const w of this.auraWisps) {
          w.angle += w.speed * dt;
          w.phase = (w.phase + w.riseSpeed * dt) % 1;
          w.mesh.position.set(
            Math.cos(w.angle) * w.radius,
            0.2 + w.phase * (this.archetype.height * 0.9),
            Math.sin(w.angle) * w.radius
          );
          const s = Math.max(0.05, Math.sin(w.phase * Math.PI) * 1.15);
          w.mesh.scale.setScalar(s);
          w.mesh.rotation.y += dt * 2.4;
        }
      }
    }

    // Push boss out of walls/pillars only (skip the giant floor collider at y < 0.5).
    const r = 1.05;
    for (const box of colliders) {
      if (box.position.y < 0.5) continue;
      const boxMinX = box.position.x - box.halfExtents.x;
      const boxMaxX = box.position.x + box.halfExtents.x;
      const boxMinZ = box.position.z - box.halfExtents.z;
      const boxMaxZ = box.position.z + box.halfExtents.z;
      if (
        this.mesh.position.x + r > boxMinX &&
        this.mesh.position.x - r < boxMaxX &&
        this.mesh.position.z + r > boxMinZ &&
        this.mesh.position.z - r < boxMaxZ
      ) {
        const pushRight = boxMaxX - (this.mesh.position.x - r);
        const pushLeft = (this.mesh.position.x + r) - boxMinX;
        const pushSouth = boxMaxZ - (this.mesh.position.z - r);
        const pushNorth = (this.mesh.position.z + r) - boxMinZ;
        const minX = Math.min(pushRight, pushLeft);
        const minZ = Math.min(pushSouth, pushNorth);
        if (minX < minZ) {
          this.mesh.position.x += pushRight < pushLeft ? pushRight : -pushLeft;
        } else {
          this.mesh.position.z += pushSouth < pushNorth ? pushSouth : -pushNorth;
        }
      }
    }

    const dist = Math.hypot(ctx.playerPos.x - this.mesh.position.x, ctx.playerPos.z - this.mesh.position.z);

    if (!this.alive) {
      this.deathT += dt;
      if (this.deathT > 1.6) {
        this.mesh.position.y = Math.max(-2.4, this.mesh.position.y - dt * 0.9);
      }
      return;
    }

    // Phase 2 & 3 summon triggers for the Final Boss (Malakor)
    const hpRatio = this.hp / this.maxHp;
    if (this.archetype.variant === "sovereign" && this.state !== "idle") {
      if (!this.summonedPhase2 && hpRatio < 0.65) {
        this.summonedPhase2 = true;
        ctx.onSummon?.(this.mesh.position.clone());
      }
      if (!this.summonedPhase3 && hpRatio < 0.3) {
        this.summonedPhase3 = true;
        ctx.onSummon?.(this.mesh.position.clone());
      }
    }

    const enraged = hpRatio < 0.45;
    this.cooldown -= dt * (enraged ? 1.4 : 1.0);
    this.breatheCooldown -= dt * (enraged ? 1.35 : 1.0);

    // Face player
    const targetYaw = Math.atan2(ctx.playerPos.x - this.mesh.position.x, ctx.playerPos.z - this.mesh.position.z);
    let delta = targetYaw - this.yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    this.yaw += delta * Math.min(1, dt * 8);
    this.mesh.rotation.y = this.yaw;

    switch (this.state) {
      case "idle": {
        if (dist <= this.archetype.aggroRadius) {
          this.state = "chase";
          this.setAnim(this.archetype.walkClip);
        }
        break;
      }
      case "chase": {
        // Decide next attack.
        if (dist < this.archetype.slamRadius * 1.15 && this.cooldown <= 0) {
          this.state = "telegraph";
          this.stateT = 0;
          this.setAnim(this.archetype.idleClip);
          break;
        }
        if (this.breatheCooldown <= 0 && dist < 13 && dist > 4) {
          this.state = "breathe";
          this.stateT = 0;
          this.setAnim(this.archetype.breatheClip, true);
          break;
        }
        // Move toward player.
        _dir.set(ctx.playerPos.x - this.mesh.position.x, 0, ctx.playerPos.z - this.mesh.position.z).normalize();
        this.mesh.position.x += _dir.x * this.archetype.speed * dt;
        this.mesh.position.z += _dir.z * this.archetype.speed * dt;
        break;
      }
      case "telegraph": {
        // Flying boss descends; grounded boss stays firmly at y = 0.
        const t = Math.min(1, this.stateT / 1.05);
        this.mesh.position.y = this.archetype.flying ? this.hoverHeight - t * 1.35 : 0;
        if (this.stateT >= 1.05) {
          this.state = "slam";
          this.stateT = 0;
          this.setAnim(this.archetype.attackClip, true);
          ctx.onSlam(this.mesh.position.clone(), this.archetype.slamRadius);
          if (dist <= this.archetype.slamRadius + 0.6) {
            ctx.onPlayerDamage(this.archetype.damage, this.mesh.position.clone(), true);
          }
        }
        break;
      }
      case "slam": {
        if (this.archetype.flying) {
          this.mesh.position.y = Math.min(this.hoverHeight, this.mesh.position.y + dt * 2.4);
        }
        if (this.stateT >= 0.78) {
          this.state = "chase";
          this.cooldown = this.archetype.variant === "sovereign" ? 1.85 : 2.1;
          this.setAnim(this.archetype.walkClip);
        }
        break;
      }
      case "breathe": {
        if (this.stateT >= 0.55 && this.stateT - dt < 0.55) {
          // Fire breath once
          _tmp.set(ctx.playerPos.x - this.mesh.position.x, 0.6, ctx.playerPos.z - this.mesh.position.z).normalize();
          ctx.onProjectile(this.mesh.position.clone().setY(this.mesh.position.y + 0.4), _tmp.clone(), this.archetype.breathDamage);
        }
        if (this.stateT >= 1.15) {
          this.state = "chase";
          this.breatheCooldown = 3.2;
          this.setAnim(this.archetype.walkClip);
        }
        break;
      }
      case "hit": {
        if (this.stateT >= 0.45) {
          this.state = "chase";
          this.setAnim(this.archetype.walkClip);
        }
        break;
      }
      case "death":
        break;
    }

    // Hover bob for flying bosses only (grounded Sovereign stays at y = 0)
    if (this.alive && this.archetype.flying && this.state !== "telegraph" && this.state !== "slam") {
      this.mesh.position.y = this.hoverHeight + Math.sin(performance.now() / 380 + this.idlePhase) * 0.22;
    } else if (this.alive && !this.archetype.flying) {
      this.mesh.position.y = 0;
    }
  }

  /** HTML HP bar projection - called per frame from main loop. */
  updateHpBar(_camera: THREE.Camera): void {
    if (!this.alive) {
      this.hpBar.style.display = "none";
      return;
    }
    this.hpBar.style.display = "block";
    this.hpFill.style.transform = `scaleX(${Math.max(0, this.hp / this.maxHp).toFixed(3)})`;
    this.hpText.textContent = `${this.archetype.label.toUpperCase()}  ${Math.ceil(this.hp)} / ${this.maxHp}`;
  }

  dispose(): void {
    if (this.removed) return;
    this.removed = true;
    this.hpBar.remove();
    this.mesh.removeFromParent();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mesh);
    for (const g of this.ownedGeos) g.dispose();
    this.ownedGeos = [];
    // Geometry is shared with the cached GLTF - only dispose the cloned/aura materials.
    this.mesh.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m?.dispose();
      }
    });
  }
}
