// Unified KayKit Skeleton + Quaternius Monster enemy system.
// Pure three.js + AnimationMixer; game logic (damage, knockback) injected via callbacks.
import * as THREE from "three";
import { loadGLTF, cloneActor } from "../assets/loader";
import { createContactShadow } from "../vfx/contactShadow";
import type { ColliderBox } from "../dungeon/builder";

export type EnemyKind =
  | "minion"
  | "rogue"
  | "mage"
  | "warrior"
  | "green_blob"
  | "spiky_blob"
  | "mushnub"
  | "ghost"
  | "ghost_skull"
  | "orc_skull"
  | "mushroom_king"
  | "demon"
  | "blue_demon";

export interface EnemyArchetype {
  kind: EnemyKind;
  label: string;
  url: string;
  /** Normalized world height in meters. */
  height: number;
  hp: number;
  /** Melee / slam damage (pre-armor). */
  damage: number;
  speed: number;
  aggroRadius: number;
  attackRange: number;
  attackCooldown: number;
  windup: number;
  /** Seconds after attack clip starts when damage lands. */
  hitDelay: number;
  /** Heavy telegraphed AoE slam instead of single-target melee. */
  heavy: boolean;
  /** Fires a projectile instead of melee. */
  caster: boolean;
  /** Flying / hovering (ghost). */
  fly: boolean;
  hoverHeight: number;
  idleClip: string;
  walkClip: string;
  attackClip: string;
  hitClip: string;
  deathClip: string;
  xpValue: number;
}

export const ENEMY_ARCHETYPES: Record<EnemyKind, EnemyArchetype> = {
  minion: {
    kind: "minion",
    label: "Skeleton Minion",
    url: "assets/kaykit/skeletons/Skeleton_Minion.glb",
    height: 1.55,
    hp: 42,
    damage: 8,
    speed: 2.6,
    aggroRadius: 7.5,
    attackRange: 2.0,
    attackCooldown: 1.2,
    windup: 0.32,
    hitDelay: 0.19,
    heavy: false,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walking_A",
    attackClip: "1H_Melee_Attack_Slice_Diagonal",
    hitClip: "Hit_A",
    deathClip: "Death_A",
    xpValue: 24,
  },
  rogue: {
    kind: "rogue",
    label: "Skeleton Rogue",
    url: "assets/kaykit/skeletons/Skeleton_Rogue.glb",
    height: 1.5,
    hp: 34,
    damage: 11,
    speed: 3.6,
    aggroRadius: 9,
    attackRange: 1.9,
    attackCooldown: 0.85,
    windup: 0.25,
    hitDelay: 0.14,
    heavy: false,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walking_A",
    attackClip: "1H_Melee_Attack_Stab",
    hitClip: "Hit_A",
    deathClip: "Death_B",
    xpValue: 30,
  },
  mage: {
    kind: "mage",
    label: "Skeleton Mage",
    url: "assets/kaykit/skeletons/Skeleton_Mage.glb",
    height: 1.55,
    hp: 30,
    damage: 14,
    speed: 2.0,
    aggroRadius: 11,
    attackRange: 9.5,
    attackCooldown: 2.4,
    windup: 0.7,
    hitDelay: 0.5,
    heavy: false,
    caster: true,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walking_A",
    attackClip: "Spellcast_Shoot",
    hitClip: "Hit_A",
    deathClip: "Death_A",
    xpValue: 36,
  },
  warrior: {
    kind: "warrior",
    label: "Skeleton Warrior",
    url: "assets/kaykit/skeletons/Skeleton_Warrior.glb",
    height: 1.75,
    hp: 70,
    damage: 13,
    speed: 2.2,
    aggroRadius: 8,
    attackRange: 2.2,
    attackCooldown: 1.35,
    windup: 0.38,
    hitDelay: 0.22,
    heavy: false,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walking_A",
    attackClip: "2H_Melee_Attack_Chop",
    hitClip: "Hit_B",
    deathClip: "Death_C_Skeletons",
    xpValue: 40,
  },
  green_blob: {
    kind: "green_blob",
    label: "Green Blob",
    url: "assets/quaternius/monsters/Blob/glTF/GreenBlob.gltf",
    height: 1.0,
    hp: 30,
    damage: 9,
    speed: 3.0,
    aggroRadius: 8,
    attackRange: 1.85,
    attackCooldown: 0.95,
    windup: 0.30,
    hitDelay: 0.17,
    heavy: false,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walk",
    attackClip: "Bite_Front",
    hitClip: "HitRecieve",
    deathClip: "Death",
    xpValue: 26,
  },
  spiky_blob: {
    kind: "spiky_blob",
    label: "Spiky Blob",
    url: "assets/quaternius/monsters/Blob/glTF/GreenSpikyBlob.gltf",
    height: 1.25,
    hp: 46,
    damage: 13,
    speed: 2.4,
    aggroRadius: 8.5,
    attackRange: 2.0,
    attackCooldown: 1.3,
    windup: 0.35,
    hitDelay: 0.20,
    heavy: false,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walk",
    attackClip: "Bite_Front",
    hitClip: "HitRecieve",
    deathClip: "Death",
    xpValue: 34,
  },
  mushnub: {
    kind: "mushnub",
    label: "Mushnub",
    url: "assets/quaternius/monsters/Blob/glTF/Mushnub.gltf",
    height: 1.05,
    hp: 36,
    damage: 10,
    speed: 2.8,
    aggroRadius: 8,
    attackRange: 1.85,
    attackCooldown: 1.05,
    windup: 0.32,
    hitDelay: 0.19,
    heavy: false,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walk",
    attackClip: "Bite_Front",
    hitClip: "HitRecieve",
    deathClip: "Death",
    xpValue: 30,
  },
  ghost: {
    kind: "ghost",
    label: "Crypt Ghost",
    url: "assets/quaternius/monsters/Flying/glTF/Ghost.gltf",
    height: 1.6,
    hp: 36,
    damage: 12,
    speed: 2.9,
    aggroRadius: 10,
    attackRange: 2.2,
    attackCooldown: 1.35,
    windup: 0.35,
    hitDelay: 0.20,
    heavy: false,
    caster: false,
    fly: true,
    hoverHeight: 1.35,
    idleClip: "Flying_Idle",
    walkClip: "Fast_Flying",
    attackClip: "Headbutt",
    hitClip: "HitReact",
    deathClip: "Death",
    xpValue: 38,
  },
  ghost_skull: {
    kind: "ghost_skull",
    label: "Ghost Skull",
    url: "assets/quaternius/monsters/Flying/glTF/Ghost_Skull.gltf",
    height: 1.5,
    hp: 32,
    damage: 12,
    speed: 3.2,
    aggroRadius: 10,
    attackRange: 2.2,
    attackCooldown: 1.3,
    windup: 0.32,
    hitDelay: 0.19,
    heavy: false,
    caster: false,
    fly: true,
    hoverHeight: 1.3,
    idleClip: "Flying_Idle",
    walkClip: "Fast_Flying",
    attackClip: "Headbutt",
    hitClip: "HitReact",
    deathClip: "Death",
    xpValue: 40,
  },
  orc_skull: {
    kind: "orc_skull",
    label: "Orc Skull",
    url: "assets/quaternius/monsters/Big/glTF/Orc_Skull.gltf",
    height: 1.9,
    hp: 85,
    damage: 22,
    speed: 1.9,
    aggroRadius: 8.5,
    attackRange: 2.4,
    attackCooldown: 1.85,
    windup: 0.68,
    hitDelay: 0.40,
    heavy: true,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walk",
    attackClip: "Punch",
    hitClip: "HitReact",
    deathClip: "Death",
    xpValue: 70,
  },
  mushroom_king: {
    kind: "mushroom_king",
    label: "Mushroom King",
    url: "assets/quaternius/monsters/Big/glTF/MushroomKing.gltf",
    height: 2.3,
    hp: 130,
    damage: 30,
    speed: 1.5,
    aggroRadius: 10,
    attackRange: 2.8,
    attackCooldown: 2.1,
    windup: 0.80,
    hitDelay: 0.48,
    heavy: true,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walk",
    attackClip: "Punch",
    hitClip: "HitReact",
    deathClip: "Death",
    xpValue: 110,
  },
  demon: {
    kind: "demon",
    label: "Demon",
    url: "assets/quaternius/monsters/Big/glTF/Demon.gltf",
    height: 2.4,
    hp: 150,
    damage: 34,
    speed: 1.8,
    aggroRadius: 10,
    attackRange: 2.6,
    attackCooldown: 1.9,
    windup: 0.75,
    hitDelay: 0.44,
    heavy: true,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walk",
    attackClip: "Weapon",
    hitClip: "HitReact",
    deathClip: "Death",
    xpValue: 130,
  },
  blue_demon: {
    kind: "blue_demon",
    label: "Blue Demon",
    url: "assets/quaternius/monsters/Big/glTF/BlueDemon.gltf",
    height: 2.2,
    hp: 110,
    damage: 26,
    speed: 2.1,
    aggroRadius: 10,
    attackRange: 2.3,
    attackCooldown: 1.6,
    windup: 0.64,
    hitDelay: 0.36,
    heavy: true,
    caster: false,
    fly: false,
    hoverHeight: 0,
    idleClip: "Idle",
    walkClip: "Walk",
    attackClip: "Weapon",
    hitClip: "HitReact",
    deathClip: "Death",
    xpValue: 95,
  },
};

export interface EnemyHitContext {
  /** Player ground position (x,z). */
  playerPos: THREE.Vector3;
  /** Player-facing direction from the enemy. */
  /** Resulting damage/knockback applied via callback. */
  onPlayerDamage: (amount: number, sourcePos: THREE.Vector3, heavy: boolean) => void;
  onProjectile: (from: THREE.Vector3, dir: THREE.Vector3, damage: number) => void;
  /** Heavy AoE slam landing (VFX/shake). */
  onSlam?: (pos: THREE.Vector3, radius: number) => void;
}

export interface EnemyCallbacks {
  onDeath: (enemy: Enemy) => void;
}

type EnemyState = "idle" | "chase" | "windup" | "attack" | "hit" | "death";

const _dir = new THREE.Vector3();
const _tmp = new THREE.Vector3();

export class Enemy {
  readonly id: number;
  readonly archetype: EnemyArchetype;
  readonly label: string;
  mesh: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction> = {};
  hp: number;
  maxHp: number;
  alive = true;
  state: EnemyState = "idle";
  private stateT = 0;
  private cooldown = 0;
  private hitFlashT = 0;
  deathT = 0;
  private knockback = new THREE.Vector3();
  private hpBar: HTMLDivElement;
  private hpFill: HTMLDivElement;
  private idlePhase = Math.random() * Math.PI * 2;
  private yaw = 0;
  private currentAnimName: string | null = null;
  private removed = false;
  private materials: THREE.Material[] = [];
  private animAccum = 0;
  private hpBarVisible = false;
  private lastHpTransform = "";
  private lastHpScale = "";

  private constructor(id: number, archetype: EnemyArchetype, mesh: THREE.Group, mixer: THREE.AnimationMixer, actions: Record<string, THREE.AnimationAction>, hpBar: HTMLDivElement, hpFill: HTMLDivElement) {
    this.id = id;
    this.archetype = archetype;
    this.label = archetype.label;
    this.mesh = mesh;
    this.mixer = mixer;
    this.actions = actions;
    this.hp = archetype.hp;
    this.maxHp = archetype.hp;
    this.hpBar = hpBar;
    this.hpFill = hpFill;
  }

  static async create(
    id: number,
    archetype: EnemyArchetype,
    scene: THREE.Scene,
    hpBarParent: HTMLElement,
    spawn: { x: number; z: number }
  ): Promise<Enemy> {
    const gltf = await loadGLTF(archetype.url);
    const root = cloneActor(gltf) as THREE.Group;

    // Clone materials so hit-flash doesn't leak across instances.
    const materials: THREE.Material[] = [];
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          mesh.material = mat.map((m) => {
            const c = m.clone();
            materials.push(c);
            return c;
          });
        } else if (mat) {
          const c = mat.clone();
          materials.push(c);
          mesh.material = c;
        }
      }
    });

    // Normalize to target height, feet on y=0.
    const box = new THREE.Box3().setFromObject(root);
    const height = box.max.y - box.min.y;
    const scale = archetype.height / height;
    root.scale.setScalar(scale);
    root.position.y = -box.min.y * scale;

    const holder = new THREE.Group();
    holder.add(root);
    holder.name = `enemy_${archetype.kind}`;
    holder.position.set(spawn.x, archetype.fly ? archetype.hoverHeight : 0, spawn.z);
    const shadowY = archetype.fly ? -archetype.hoverHeight + 0.025 : 0.025;
    const shadowR = Math.max(0.42, archetype.height * 0.36);
    holder.add(createContactShadow(shadowR, shadowY));
    scene.add(holder);

    const mixer = new THREE.AnimationMixer(holder);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clipName of [archetype.idleClip, archetype.walkClip, archetype.attackClip, archetype.hitClip, archetype.deathClip]) {
      const clip = gltf.animations.find((a) => a.name === clipName);
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      action.enabled = true;
      actions[clipName] = action;
    }

    // HP bar (HTML, updated per frame).
    const hpBar = document.createElement("div");
    hpBar.style.cssText =
      "position:fixed;left:0;top:0;width:56px;height:6px;border-radius:3px;background:rgba(10,8,14,0.75);border:1px solid rgba(0,0,0,0.6);pointer-events:none;z-index:55;will-change:transform;display:none;";
    const hpFill = document.createElement("div");
    hpFill.style.cssText = `position:absolute;inset:1px;width:100%;border-radius:2px;background:linear-gradient(180deg,#ff8a5c,#e0442e);transform-origin:left center;`;
    hpBar.appendChild(hpFill);
    hpBarParent.appendChild(hpBar);

    const enemy = new Enemy(id, archetype, holder, mixer, actions, hpBar, hpFill);
    enemy.materials = materials;
    enemy.mesh = holder;
    enemy.mixer = mixer;
    enemy.actions = actions;
    enemy.idlePhase = Math.random() * Math.PI * 2;

    const idle = actions[archetype.idleClip];
    if (idle) {
      idle.play();
      idle.fadeIn(0.15);
    }

    return enemy;
  }

  get pos(): THREE.Vector3 {
    return this.mesh.position;
  }

  get isFlying(): boolean {
    return this.archetype.fly;
  }

  /** Normalized forward (x,z) toward `target`. */
  facingYaw(target: THREE.Vector3): number {
    const dx = target.x - this.mesh.position.x;
    const dz = target.z - this.mesh.position.z;
    return Math.atan2(dx, dz);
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

  /** Apply damage; returns true if the enemy died. */
  damage(amount: number, fromPos: THREE.Vector3, heavyHit: boolean): boolean {
    if (!this.alive) return false;
    this.hp -= amount;
    this.hitFlashT = 0.14;
    this.flashMaterial();

    // Knockback away from source.
    _dir.set(this.mesh.position.x - fromPos.x, 0, this.mesh.position.z - fromPos.z).normalize();
    const kb = heavyHit ? 5.2 : 2.6;
    this.knockback.set(_dir.x * kb, 0, _dir.z * kb);

    if (this.state !== "death" && this.hp > 0) {
      this.state = "hit";
      this.stateT = 0;
      this.setAnim(this.archetype.hitClip, true);
    }

    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.state = "death";
      this.deathT = 0;
      this.setAnim(this.archetype.deathClip, true);
      this.hideHpBar();
      return true;
    }
    return false;
  }

  private flashMaterial(): void {
    for (const mat of this.materials) {
      const m = mat as THREE.MeshStandardMaterial;
      if (m.emissive) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 0.9;
      }
    }
  }

  private restoreMaterial(): void {
    for (const mat of this.materials) {
      const m = mat as THREE.MeshStandardMaterial;
      if (m.emissive) {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 1;
      }
    }
  }

  /**
   * Advance the enemy. Returns nothing; callbacks carry effects.
   * Movement is applied directly to the mesh (no Rapier bodies for enemies).
   */
  update(dt: number, ctx: EnemyHitContext, colliders: ColliderBox[]): void {
    if (this.removed) return;
    const dist = Math.hypot(ctx.playerPos.x - this.mesh.position.x, ctx.playerPos.z - this.mesh.position.z);
    if (this.alive && this.state === "idle" && dist > 18) {
      this.animAccum += dt;
      if (this.animAccum >= 0.05) {
        this.mixer.update(this.animAccum);
        this.animAccum = 0;
      }
    } else {
      this.mixer.update(dt + this.animAccum);
      this.animAccum = 0;
    }
    this.stateT += dt;

    // Hit flash decay
    if (this.hitFlashT > 0) {
      this.hitFlashT -= dt;
      if (this.hitFlashT <= 0) this.restoreMaterial();
    }

    const prevX = this.mesh.position.x;
    const prevZ = this.mesh.position.z;

    // Knockback decay
    if (this.knockback.lengthSq() > 0.001) {
      this.mesh.position.x += this.knockback.x * dt;
      this.mesh.position.z += this.knockback.z * dt;
      this.knockback.multiplyScalar(Math.max(0, 1 - dt * 6));
    }

    if (!this.alive) {
      this.deathT += dt;
      // Sink into the floor after the death animation, then remove and dispose.
      if (this.deathT > 1.2) {
        this.mesh.position.y = Math.max(-2.6, this.mesh.position.y - dt * 1.2);
      }
      if (this.deathT >= 3.4) {
        this.dispose();
      }
      return;
    }

    this.cooldown -= dt;

    // Face player (shortest arc)
    const targetYaw = this.facingYaw(ctx.playerPos);
    let delta = targetYaw - this.yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    this.yaw += delta * Math.min(1, dt * 10);
    this.mesh.rotation.y = this.yaw;

    switch (this.state) {
      case "idle": {
        if (dist < this.archetype.aggroRadius) {
          this.state = "chase";
          this.setAnim(this.archetype.walkClip);
        }
        break;
      }
      case "chase": {
        if (dist <= this.archetype.attackRange && this.cooldown <= 0) {
          this.state = "windup";
          this.stateT = 0;
          this.setAnim(this.archetype.idleClip); // plant feet
          break;
        }
        // Casters kite while on cooldown: back away when the player closes in below the kite line.
        const kiteLine = 6.5;
        if (this.archetype.caster && dist < kiteLine) {
          _dir.set(ctx.playerPos.x - this.mesh.position.x, 0, ctx.playerPos.z - this.mesh.position.z);
          if (_dir.lengthSq() > 1e-6) {
            _dir.normalize();
            this.mesh.position.x -= _dir.x * this.archetype.speed * dt;
            this.mesh.position.z -= _dir.z * this.archetype.speed * dt;
          }
          break;
        }
        if (dist > this.archetype.aggroRadius * 1.6) {
          this.state = "idle";
          this.setAnim(this.archetype.idleClip);
          break;
        }
        // Hold natural melee spacing while waiting for attack cooldown instead of walking inside the player.
        const stopDist = Math.max(1.25, this.archetype.attackRange * 0.72);
        if (dist <= stopDist) {
          this.setAnim(this.archetype.idleClip);
          break;
        }
        // Move toward player
        this.setAnim(this.archetype.walkClip);
        _dir.set(ctx.playerPos.x - this.mesh.position.x, 0, ctx.playerPos.z - this.mesh.position.z).normalize();
        this.mesh.position.x += _dir.x * this.archetype.speed * dt;
        this.mesh.position.z += _dir.z * this.archetype.speed * dt;
        break;
      }
      case "windup": {
        if (this.stateT >= this.archetype.windup) {
          this.state = "attack";
          this.stateT = 0;
          this.setAnim(this.archetype.attackClip, true);
        }
        break;
      }
      case "attack": {
        if (this.stateT >= this.archetype.hitDelay && this.stateT - dt < this.archetype.hitDelay) {
          // Hit frame - apply effect once
          this.applyAttack(ctx, dist);
        }
        if (this.stateT >= 1.6) {
          this.state = "chase";
          this.cooldown = this.archetype.attackCooldown;
          this.setAnim(this.archetype.walkClip);
        }
        break;
      }
      case "hit": {
        if (this.stateT >= 0.4) {
          this.state = dist < this.archetype.aggroRadius ? "chase" : "idle";
          this.setAnim(this.state === "chase" ? this.archetype.walkClip : this.archetype.idleClip);
        }
        break;
      }
      case "death":
        break;
    }

    // Resolve static dungeon colliders only when the enemy actually moved.
    if (this.mesh.position.x !== prevX || this.mesh.position.z !== prevZ) {
      const r = this.archetype.heavy ? 0.85 : 0.55;
      for (const box of colliders) {
        const boxMinX = box.position.x - box.halfExtents.x;
        const boxMaxX = box.position.x + box.halfExtents.x;
        const boxMinZ = box.position.z - box.halfExtents.z;
        const boxMaxZ = box.position.z + box.halfExtents.z;
        const boxMinY = box.position.y - box.halfExtents.y;
        const boxMaxY = box.position.y + box.halfExtents.y;
        if (
          this.mesh.position.x + r > boxMinX &&
          this.mesh.position.x - r < boxMaxX &&
          this.mesh.position.z + r > boxMinZ &&
          this.mesh.position.z - r < boxMaxZ &&
          this.mesh.position.y < boxMaxY - 0.2 &&
          this.mesh.position.y + 1.4 > boxMinY
        ) {
          // Push back toward the side the enemy came from (prevents tunneling through thin walls).
          const penX = prevX <= box.position.x
            ? (this.mesh.position.x + r) - boxMinX
            : boxMaxX - (this.mesh.position.x - r);
          const penZ = prevZ <= box.position.z
            ? (this.mesh.position.z + r) - boxMinZ
            : boxMaxZ - (this.mesh.position.z - r);
          if (penX < penZ) {
            this.mesh.position.x = prevX <= box.position.x ? boxMinX - r : boxMaxX + r;
          } else {
            this.mesh.position.z = prevZ <= box.position.z ? boxMinZ - r : boxMaxZ + r;
          }
        }
      }
    }

    // Flying bob
    if (this.archetype.fly && this.alive) {
      this.idlePhase += dt * 2.6;
      this.mesh.position.y = this.archetype.hoverHeight + Math.sin(this.idlePhase) * 0.18;
    }
  }

  private applyAttack(ctx: EnemyHitContext, dist: number): void {
    const a = this.archetype;
    if (a.caster) {
      // Fire projectile at player chest height (player collider spans y = 0..1.5)
      const spawnY = 1.05;
      const targetY = ctx.playerPos.y + 0.85;
      _tmp.set(
        ctx.playerPos.x - this.mesh.position.x,
        targetY - spawnY,
        ctx.playerPos.z - this.mesh.position.z
      ).normalize();
      ctx.onProjectile(this.mesh.position.clone().setY(spawnY), _tmp.clone(), a.damage);
      return;
    }
    if (a.heavy) {
      // AoE slam - heavy damage if player within radius
      const radius = a.kind === "mushroom_king" || a.kind === "demon" ? 2.6 : 2.1;
      ctx.onSlam?.(this.mesh.position.clone(), radius);
      if (dist <= radius + 0.5) {
        ctx.onPlayerDamage(a.damage, this.mesh.position.clone(), true);
      }
      return;
    }
    if (dist <= a.attackRange + 0.7) {
      ctx.onPlayerDamage(a.damage, this.mesh.position.clone(), false);
    }
  }

  hideHpBar(): void {
    if (this.hpBarVisible) {
      this.hpBar.style.display = "none";
      this.hpBarVisible = false;
    }
  }

  /** HTML HP bar projection - called per frame from main loop. */
  updateHpBar(camera: THREE.Camera): void {
    if (!this.alive || this.hp >= this.maxHp) {
      this.hideHpBar();
      return;
    }
    _tmp.copy(this.mesh.position).setY(this.mesh.position.y + (this.archetype.fly ? this.archetype.hoverHeight + 1.1 : 1.75));
    _tmp.project(camera);
    if (_tmp.z > 1) {
      this.hideHpBar();
      return;
    }
    const sx = (_tmp.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-_tmp.y * 0.5 + 0.5) * window.innerHeight;
    if (!this.hpBarVisible) {
      this.hpBar.style.display = "block";
      this.hpBarVisible = true;
    }
    const tr = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%,-50%)`;
    if (tr !== this.lastHpTransform) {
      this.lastHpTransform = tr;
      this.hpBar.style.transform = tr;
    }
    const sc = `scaleX(${Math.max(0, this.hp / this.maxHp).toFixed(3)})`;
    if (sc !== this.lastHpScale) {
      this.lastHpScale = sc;
      this.hpFill.style.transform = sc;
    }
  }

  /** Remove from scene and dispose. */
  dispose(): void {
    if (this.removed) return;
    this.removed = true;
    this.hpBar.remove();
    this.mesh.removeFromParent();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mesh);
    // Geometry is shared with the cached GLTF - only dispose the cloned materials.
    this.mesh.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m?.dispose();
      }
    });
  }
}
