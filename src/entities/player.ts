import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { loadGLTF, cloneActor, pruneWeaponSlots, attachWeaponTip } from "../assets/loader";
import type { ClassDef } from "../rpg/classes";

export const HERO_HEIGHT = 1.5;
const WALK_SPEED = 3.2;
const RUN_SPEED = 5.6;

export interface PlayerInput {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  analogX?: number;
  analogY?: number;
}

export class Player {
  readonly mesh: THREE.Group;
  readonly capsuleHalfHeight = 0.35;
  readonly capsuleRadius = 0.4;

  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<string, THREE.AnimationAction> = {};
  private currentAnim = "Idle";
  private readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly world: RAPIER.World;
  private yaw = 0; // rendered facing yaw (radians)
  speed = 0;
  combatLock = 0; // seconds remaining of locked combat pose
  dodgeT = 0;
  dodgeDir = new THREE.Vector3();
  private jumpY = 0;
  private jumpVy = 0;
  private shadowDisc: THREE.Mesh | null = null;

  private static readonly _forward = new THREE.Vector3();
  private static readonly _right = new THREE.Vector3();
  private static readonly _move = new THREE.Vector3();

  private constructor(
    mesh: THREE.Group,
    mixer: THREE.AnimationMixer,
    actions: Record<string, THREE.AnimationAction>,
    collider: RAPIER.Collider,
    controller: RAPIER.KinematicCharacterController,
    world: RAPIER.World
  ) {
    this.mesh = mesh;
    this.mixer = mixer;
    this.actions = actions;
    this.collider = collider;
    this.controller = controller;
    this.world = world;
  }

  static async create(
    world: RAPIER.World,
    scene: THREE.Scene,
    spawn: { x: number; z: number },
    classDef: ClassDef
  ): Promise<Player> {
    const gltf = await loadGLTF(classDef.url);
    const root = cloneActor(gltf) as THREE.Group;

    // Prune unused weapon variants per class.
    const kept = pruneWeaponSlots(root, { right: classDef.keep.right ?? [], left: classDef.keep.left ?? [] });

    // Normalize to 1.5 m tall, feet on y=0.
    const box = new THREE.Box3().setFromObject(root);
    const height = box.max.y - box.min.y;
    const scale = HERO_HEIGHT / height;
    root.scale.setScalar(scale);
    root.position.y = -box.min.y * scale;

    const holder = new THREE.Group();
    holder.add(root);
    holder.name = "playerHero";
    holder.position.set(spawn.x, 0, spawn.z);
    scene.add(holder);

    // Soft lantern glow so the hero reads in dark corridors + grounded contact shadow disc.
    const lantern = new THREE.PointLight(0xffd9a0, 7.5, 8.5, 1.7);
    lantern.position.set(0, 1.9, 0);
    holder.add(lantern);

    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.52, 20),
      new THREE.MeshBasicMaterial({ color: 0x05030a, transparent: true, opacity: 0.42, depthWrite: false })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.02;
    holder.add(shadowDisc);

    // Muzzle socket on the kept sword.
    if (kept.right) attachWeaponTip(scene, kept.right, "Muzzle");

    // Animation clips (include optional Jump clips).
    const mixer = new THREE.AnimationMixer(holder);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const name of [
      "Idle", "Walking_A", "Running_A",
      "1H_Melee_Attack_Slice_Diagonal", "2H_Melee_Attack_Spin", "Spellcast_Shoot",
      "Use_Item", "Dodge_Forward", "Dodge_Backward",
      "Jump_Full_Short", "Jump_Start", "Jump_Idle",
    ]) {
      const clip = gltf.animations.find((a) => a.name === name);
      if (clip) actions[name] = mixer.clipAction(clip);
    }
    actions.Idle?.play();
    actions.Idle?.fadeIn(0.15);

    // Parentless capsule collider + character controller (slides against walls).
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.35, 0.4)
        .setFriction(0)
        .setRestitution(0)
        .setTranslation(spawn.x, 0.75, spawn.z)
    );
    const controller = new RAPIER.KinematicCharacterController(
      0.02,
      world.integrationParameters,
      world.broadPhase,
      world.narrowPhase,
      world.bodies,
      world.colliders
    );

    const player = new Player(holder, mixer, actions, collider, controller, world);
    player.shadowDisc = shadowDisc;
    return player;
  }

  get physicsCollider(): RAPIER.Collider {
    return this.collider;
  }

  get pos(): { x: number; y: number; z: number } {
    const t = this.collider.translation();
    return { x: t.x, y: t.y, z: t.z };
  }

  get yawRad(): number {
    return this.yaw;
  }

  get currentActionName(): string {
    return this.currentAnim;
  }

  get muzzleWorldPosition(): THREE.Vector3 {
    const m = this.mesh.getObjectByName("Muzzle");
    if (!m) return this.mesh.position.clone();
    return m.getWorldPosition(new THREE.Vector3());
  }

  setFacing(yaw: number): void {
    this.yaw = yaw;
    this.mesh.rotation.y = yaw;
  }

  /** Teleport back to a spawn position (used by warp/reset debug helpers). */
  resetTo(x: number, z: number): void {
    this.collider.setTranslation({ x, y: 0.75, z });
    this.mesh.position.set(x, 0, z);
  }

  private setAnim(name: string): void {
    if (name === this.currentAnim) return;
    const next = this.actions[name];
    if (!next) return;
    for (const [k, act] of Object.entries(this.actions)) {
      if (k !== name && (act.isRunning() || act.getEffectiveWeight() > 0)) {
        act.paused = false;
        act.fadeOut(0.14);
      }
    }
    next.setLoop(THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = false;
    next.timeScale = 1;
    next.enabled = true;
    next.reset().fadeIn(0.14).play();
    this.currentAnim = name;
  }

  /** One-shot attack/cast/jump clip, fading out all looping locomotion clips cleanly. */
  playOneShot(name: string, timeScale = 1.6): void {
    const action = this.actions[name];
    if (!action) return;
    for (const [k, act] of Object.entries(this.actions)) {
      if (k !== name && (act.isRunning() || act.getEffectiveWeight() > 0)) {
        act.paused = false;
        act.fadeOut(0.08);
      }
    }
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = false;
    action.timeScale = timeScale;
    action.enabled = true;
    action.fadeIn(0.08).play();
    this.currentAnim = name;
  }

  /** Trigger a crisp arcade jump (Spacebar). Returns true if jumped. */
  jump(): boolean {
    if (this.jumpY > 0.02 || this.dodgeT > 0) return false;
    this.jumpVy = 7.6;
    if (this.actions.Jump_Full_Short) {
      this.playOneShot("Jump_Full_Short", 1.3);
    } else if (this.actions.Jump_Start) {
      this.playOneShot("Jump_Start", 1.4);
    }
    return true;
  }

  /** Instant physics-checked dash/leap along (dirX, dirZ) by distance meters. */
  dash(dirX: number, dirZ: number, distance: number, hop = false): void {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-4) return;
    const nx = dirX / len;
    const nz = dirZ / len;
    this.yaw = Math.atan2(nx, nz);
    this.mesh.rotation.y = this.yaw;
    const t = this.collider.translation();
    this.controller.computeColliderMovement(this.collider, { x: nx * distance, y: 0, z: nz * distance });
    const mv = this.controller.computedMovement();
    this.collider.setTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    this.world.step();
    if (hop && this.jumpY <= 0.02) this.jumpVy = 6.2;
  }

  get isAirborne(): boolean {
    return this.jumpY > 0.02;
  }

  /** Begin a dodge roll in the given world direction (unit vector). */
  startDodge(dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-4) {
      this.dodgeDir.set(0, 0, -1);
    } else {
      this.dodgeDir.set(dirX / len, 0, dirZ / len);
    }
    this.dodgeT = 0.34;
    this.combatLock = 0;
    // Face the dodge direction
    this.yaw = Math.atan2(this.dodgeDir.x, this.dodgeDir.z);
    this.mesh.rotation.y = this.yaw;
    const movingForward = this.dodgeDir.x * Math.sin(this.yaw) + this.dodgeDir.z * Math.cos(this.yaw) > 0;
    this.playOneShot(movingForward ? "Dodge_Forward" : "Dodge_Backward", 1.5);
  }

  /** Whether the player is currently in a combat one-shot. */
  get inCombatLock(): boolean {
    return this.combatLock > 0;
  }

  private applyDodgeMove(dt: number): void {
    const t = this.collider.translation();
    this.controller.computeColliderMovement(this.collider, {
      x: this.dodgeDir.x * 7.2 * dt,
      y: 0,
      z: this.dodgeDir.z * 7.2 * dt,
    });
    const mv = this.controller.computedMovement();
    this.collider.setTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    this.world.step();
  }

  private stepJumpArc(dt: number): void {
    if (this.jumpY > 0 || this.jumpVy > 0) {
      this.jumpY += this.jumpVy * dt;
      this.jumpVy -= 21 * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpVy = 0;
      }
    }
    const t = this.collider.translation();
    this.mesh.position.set(t.x, t.y - 0.75 + this.jumpY, t.z);
    if (this.shadowDisc) {
      this.shadowDisc.position.y = 0.02 - this.jumpY;
      const s = Math.max(0.55, 1 - this.jumpY * 0.22);
      this.shadowDisc.scale.setScalar(s);
    }
  }

  update(dt: number, input: PlayerInput, cameraYaw: number, speedMult = 1): void {
    if (this.combatLock > 0) {
      this.combatLock -= dt;
      this.stepJumpArc(dt);
      this.mixer.update(dt);
      return;
    }
    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      this.applyDodgeMove(dt);
      this.stepJumpArc(dt);
      this.mixer.update(dt);
      return;
    }
    // Camera-relative ground movement (supports keyboard booleans + analog virtual stick).
    const forward = Player._forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    const right = Player._right.set(-forward.z, 0, forward.x); // forward x up = right
    const move = Player._move.set(0, 0, 0);
    if (input.forward) move.add(forward);
    if (input.back) move.sub(forward);
    if (input.right) move.add(right);
    if (input.left) move.sub(right);

    const ax = input.analogX ?? 0;
    const ay = input.analogY ?? 0;
    if (ax * ax + ay * ay > 0.0064) {
      move.addScaledVector(right, ax);
      move.addScaledVector(forward, ay);
    }

    const rawLen = move.length();
    const moving = rawLen > 0.01;
    if (moving) move.divideScalar(rawLen);

    const analogScale = Math.min(1, rawLen);
    const speed = (input.run ? RUN_SPEED : WALK_SPEED) * speedMult * analogScale;
    this.speed = moving ? speed : 0;

    if (moving) {
      // Smooth facing: rotate toward movement direction (shortest arc).
      const targetYaw = Math.atan2(move.x, move.z);
      let delta = targetYaw - this.yaw;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const k = 1 - Math.exp(-dt * 12);
      this.yaw += delta * k;
      this.mesh.rotation.y = this.yaw;

      const t = this.collider.translation();
      this.controller.computeColliderMovement(this.collider, {
        x: move.x * speed * dt,
        y: 0,
        z: move.z * speed * dt,
      });
      const mv = this.controller.computedMovement();
      this.collider.setTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    }

    this.world.step();

    this.stepJumpArc(dt);

    // Animation state machine.
    if (this.jumpY > 0.05) {
      if (this.actions.Jump_Idle && this.currentAnim !== "Jump_Full_Short") this.setAnim("Jump_Idle");
    } else if (!moving) this.setAnim("Idle");
    else if (speed <= WALK_SPEED + 0.01) this.setAnim("Walking_A");
    else this.setAnim("Running_A");

    this.mixer.update(dt);
  }

  /** Remove from scene and dispose the per-instance resources (geometry is shared). */
  dispose(): void {
    this.mesh.removeFromParent();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mesh);
    // The lantern light is owned by the holder; removing the holder drops it.
  }
}
