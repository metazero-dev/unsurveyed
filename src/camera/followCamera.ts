// Third-person follow camera with true zero-GC Rapier3D multi-ray wall occlusion,
// asymmetric spring smoothing (fast pull-in, smooth recovery), and screen shake.
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import type { ColliderBox } from "../dungeon/builder";

export class FollowCamera {
  readonly camera: THREE.PerspectiveCamera;
  private yaw = 0; // 0 => camera sits south of target, looking north
  private pitch = 0.46; // ~26 deg above horizon for crisp RPG readability
  private distance = 7.4;
  private portraitDistBonus = 0;
  private currentDist = 7.4;

  // Hoisted scratch objects - zero per-frame allocations.
  private readonly target = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly rayOrigin = { x: 0, y: 0, z: 0 };
  private readonly rayDir = { x: 0, y: 0, z: 0 };
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private readonly shakeOffset = new THREE.Vector3();

  private world: RAPIER.World | null = null;
  private excludeCollider: RAPIER.Collider | null = null;
  private shakeT = 0;
  private shakeMag = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(54, aspect, 0.12, 120);
    this.camera.position.set(0, 5, 12);
    this.camera.lookAt(0, 1, 0);
    this.setAspect(aspect);
  }

  /** Updates camera aspect, widening FOV and distance slightly in portrait viewports. */
  setAspect(aspect: number): void {
    const safeAspect = Math.max(0.3, aspect);
    this.camera.aspect = safeAspect;
    if (safeAspect < 1) {
      this.camera.fov = Math.min(76, 54 / Math.pow(Math.max(0.4, safeAspect), 0.42));
      this.portraitDistBonus = 1.8 * Math.min(1, (1 - safeAspect) / 0.55);
    } else {
      this.camera.fov = 54;
      this.portraitDistBonus = 0;
    }
    this.camera.updateProjectionMatrix();
  }

  get yawRad(): number {
    return this.yaw;
  }

  /** Bind Rapier world + player collider so camera raycasts ignore the hero capsule. */
  setPhysics(world: RAPIER.World, excludeCollider?: RAPIER.Collider | null): void {
    this.world = world;
    this.excludeCollider = excludeCollider ?? null;
  }

  /** Kept for compatibility with existing callers. */
  setColliders(_colliders: ColliderBox[]): void {
    // Occlusion uses Rapier3D world.castRay directly.
  }

  addShake(duration: number, magnitude: number): void {
    this.shakeT = Math.max(this.shakeT, duration);
    this.shakeMag = Math.max(this.shakeMag, magnitude);
  }

  /** Right-drag orbit: yaw spins around the target, pitch tilts. */
  orbit(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * 0.0045;
    this.pitch = THREE.MathUtils.clamp(this.pitch + deltaY * 0.0035, 0.16, 1.22);
  }

  zoom(deltaY: number): void {
    this.distance = THREE.MathUtils.clamp(this.distance * (1 + deltaY * 0.0011), 3.6, 14.5);
  }

  /** Smoothly follow the player each frame with multi-ray Rapier wall occlusion. */
  update(dt: number, playerPos: THREE.Vector3): void {
    this.target.set(playerPos.x, playerPos.y + 1.1, playerPos.z);
    const cp = Math.cos(this.pitch);
    this.dir.set(
      Math.sin(this.yaw) * cp,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cp
    ).normalize();

    const safeDist = this.castOcclusionDistance(this.distance + this.portraitDistBonus);
    // Asymmetric spring: pull in immediately on wall hit, ease back out smoothly.
    const rate = safeDist < this.currentDist ? 18 : 6;
    this.currentDist += (safeDist - this.currentDist) * (1 - Math.exp(-dt * rate));

    this.desired.copy(this.target).addScaledVector(this.dir, this.currentDist);

    const k = 1 - Math.exp(-dt * 9);
    this.camera.position.lerp(this.desired, k);
    this.lookAt.lerp(this.target, k);

    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      const decay = this.shakeT > 0 ? this.shakeMag * Math.min(1, this.shakeT * 3.5) : 0;
      this.shakeOffset.set(
        (Math.random() - 0.5) * 2 * decay,
        (Math.random() - 0.5) * 1.4 * decay,
        (Math.random() - 0.5) * 2 * decay
      );
      this.camera.position.add(this.shakeOffset);
    }

    this.camera.lookAt(this.lookAt);
  }

  reset(): void {
    this.yaw = 0;
    this.pitch = 0.46;
    this.distance = 7.4;
    this.currentDist = 7.4;
    this.shakeT = 0;
    this.shakeMag = 0;
  }

  /** Snap the camera immediately to the player's follow position. */
  snapToTarget(playerPos: { x: number; y: number; z: number }): void {
    this.target.set(playerPos.x, playerPos.y + 1.1, playerPos.z);
    const cp = Math.cos(this.pitch);
    this.dir.set(
      Math.sin(this.yaw) * cp,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cp
    ).normalize();
    this.currentDist = this.castOcclusionDistance(this.distance + this.portraitDistBonus);
    this.desired.copy(this.target).addScaledVector(this.dir, this.currentDist);
    this.camera.position.copy(this.desired);
    this.lookAt.copy(this.target);
    this.camera.lookAt(this.lookAt);
  }

  /**
   * 3-ray Rapier3D sweep (center + left/right shoulder offsets) from target -> camera
   * so the near plane never pokes through dungeon walls or pillars.
   */
  private castOcclusionDistance(maxDist: number): number {
    if (!this.world) return maxDist;

    // Horizontal right vector perpendicular to camera dir
    this.right.set(this.dir.z, 0, -this.dir.x);
    const rLen = this.right.length();
    if (rLen > 1e-4) this.right.multiplyScalar(1 / rLen);
    else this.right.set(1, 0, 0);

    let bestDist = maxDist;
    const offsets = [0, -0.32, 0.32];
    const padding = 0.38;

    for (let i = 0; i < 3; i++) {
      const off = offsets[i];
      this.rayOrigin.x = this.target.x + this.right.x * off;
      this.rayOrigin.y = this.target.y;
      this.rayOrigin.z = this.target.z + this.right.z * off;
      this.rayDir.x = this.dir.x;
      this.rayDir.y = this.dir.y;
      this.rayDir.z = this.dir.z;

      this.ray.origin = this.rayOrigin;
      this.ray.dir = this.rayDir;

      const hit = this.world.castRay(
        this.ray,
        maxDist,
        true,
        undefined,
        undefined,
        this.excludeCollider ?? undefined
      );
      if (hit && hit.timeOfImpact > 0.25) {
        const clamped = Math.max(0.95, hit.timeOfImpact - padding);
        if (clamped < bestDist) bestDist = clamped;
      }
    }
    return bestDist;
  }

  snapTo(pos: { x: number; y: number; z: number }, lookAt: { x: number; y: number; z: number }): void {
    this.camera.position.set(pos.x, pos.y, pos.z);
    this.camera.lookAt(lookAt.x, lookAt.y, lookAt.z);
  }
}
