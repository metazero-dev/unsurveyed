// Friendly sanctuary NPCs (Vaelen the Crypt Merchant & Archivist Lyra) built from KayKit Adventurers.
import * as THREE from "three";
import { loadGLTF, cloneActor, pruneWeaponSlots } from "../assets/loader";

export type NpcRole =
  | "merchant"
  | "blacksmith"
  | "lore"
  | "guard"
  | "innkeeper"
  | "mushroom_elder"
  | "ninja_hermit"
  | "cactus_bandit"
  | "chicken_knight";

export interface NpcSpec {
  id: string;
  name: string;
  title: string;
  role: NpcRole;
  badge: string;
  url: string;
  keep: { left?: string[]; right?: string[] };
  glowColor: number;
}

export const NPC_SPECS: Record<NpcRole, NpcSpec> = {
  merchant: {
    id: "vaelen",
    name: "Vaelen",
    title: "Refuge Peddler",
    role: "merchant",
    badge: "Shop",
    url: "assets/kaykit/adventurers/Rogue_Hooded.glb",
    keep: { right: [], left: ["Knife_Offhand"] },
    glowColor: 0xffd26a,
  },
  blacksmith: {
    id: "orin",
    name: "Blacksmith Orin",
    title: "Master Forgesmith",
    role: "blacksmith",
    badge: "Forge",
    url: "assets/kaykit/adventurers/Barbarian.glb",
    keep: { right: [], left: ["1H_Axe_Offhand"] },
    glowColor: 0xff7b38,
  },
  lore: {
    id: "lyra",
    name: "Archivist Lyra",
    title: "Keeper of the Miasma Chronicle",
    role: "lore",
    badge: "Archive · Quest",
    url: "assets/kaykit/adventurers/Mage.glb",
    keep: { right: ["2H_Staff"], left: [] },
    glowColor: 0x7ce8ff,
  },
  guard: {
    id: "thorne",
    name: "Captain Thorne",
    title: "Watchman & Bounty Master",
    role: "guard",
    badge: "Bounties",
    url: "assets/kaykit/adventurers/Knight.glb",
    keep: { right: ["1H_Sword"], left: ["Round_Shield"] },
    glowColor: 0x8cff9c,
  },
  innkeeper: {
    id: "bram",
    name: "Innkeeper Bram",
    title: "Host of the Amber Flagon",
    role: "innkeeper",
    badge: "Tavern · Rest",
    url: "assets/kaykit/adventurers/Rogue.glb",
    keep: { right: [], left: [] },
    glowColor: 0xffb86b,
  },
  mushroom_elder: {
    id: "mycelius",
    name: "Elder Mycelius",
    title: "Hermit of the Spore-Web",
    role: "mushroom_elder",
    badge: "Hermit · Quest",
    url: "assets/quaternius/monsters/Big/glTF/MushroomKing.gltf",
    keep: {},
    glowColor: 0xb04aff,
  },
  ninja_hermit: {
    id: "kage",
    name: "Master Kage",
    title: "Lost Shadow of the Vaults",
    role: "ninja_hermit",
    badge: "Ninja · Quest",
    url: "assets/quaternius/monsters/Big/glTF/Ninja.gltf",
    keep: {},
    glowColor: 0x4ee6ff,
  },
  cactus_bandit: {
    id: "pinchos",
    name: "Don Pinchos",
    title: "Spiky Treasure Hunter",
    role: "cactus_bandit",
    badge: "Bandit · Quest",
    url: "assets/quaternius/monsters/Big/glTF/Cactoro.gltf",
    keep: {},
    glowColor: 0x7ef06a,
  },
  chicken_knight: {
    id: "clucksworth",
    name: "Sir Clucksworth",
    title: "Champion of the Coop",
    role: "chicken_knight",
    badge: "Hero · Quest",
    url: "assets/quaternius/monsters/Blob/glTF/Chicken.gltf",
    keep: {},
    glowColor: 0xffe066,
  },
};

export class SanctuaryNpc {
  readonly spec: NpcSpec;
  readonly mesh: THREE.Group;
  readonly pos: THREE.Vector3;
  private readonly mixer: THREE.AnimationMixer;
  private readonly hasClip: boolean;
  private readonly actorRoot: THREE.Object3D;
  private readonly baseScale: number;
  private readonly spores: THREE.Points | null;
  private readonly sporeBaseY: Float32Array | null;
  private elapsed = 0;
  private readonly labelEl: HTMLDivElement;
  private labelVisible = true;
  private lastLabelTransform = "";
  private readonly tmp = new THREE.Vector3();

  private constructor(
    spec: NpcSpec,
    mesh: THREE.Group,
    actorRoot: THREE.Object3D,
    baseScale: number,
    mixer: THREE.AnimationMixer,
    hasClip: boolean,
    spores: THREE.Points | null,
    sporeBaseY: Float32Array | null,
    labelEl: HTMLDivElement
  ) {
    this.spec = spec;
    this.mesh = mesh;
    this.pos = mesh.position;
    this.actorRoot = actorRoot;
    this.baseScale = baseScale;
    this.mixer = mixer;
    this.hasClip = hasClip;
    this.spores = spores;
    this.sporeBaseY = sporeBaseY;
    this.labelEl = labelEl;
  }

  static async create(
    role: NpcRole,
    scene: THREE.Scene,
    uiRoot: HTMLElement,
    spawn: { x: number; z: number }
  ): Promise<SanctuaryNpc> {
    const spec = NPC_SPECS[role];
    const gltf = await loadGLTF(spec.url);
    const root = cloneActor(gltf) as THREE.Group;
    if (spec.keep.left || spec.keep.right) {
      pruneWeaponSlots(root, spec.keep);
    }

    const box = new THREE.Box3().setFromObject(root);
    const height = Math.max(0.1, box.max.y - box.min.y);
    const targetH =
      role === "chicken_knight"
        ? 1.05
        : role === "mushroom_elder" || role === "ninja_hermit" || role === "cactus_bandit"
          ? 1.45
          : 1.52;
    const scale = targetH / height;
    root.scale.setScalar(scale);
    root.position.y = -box.min.y * scale;

    const holder = new THREE.Group();
    holder.name = `npc_${spec.id}`;
    holder.add(root);
    holder.position.set(spawn.x, 0, spawn.z);

    // Subtle sanctuary halo ring + warm lantern glow
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(role === "mushroom_elder" ? 0.72 : 0.55, role === "mushroom_elder" ? 0.92 : 0.68, 32),
      new THREE.MeshBasicMaterial({
        color: spec.glowColor,
        transparent: true,
        opacity: role === "mushroom_elder" ? 0.72 : 0.45,
        side: THREE.DoubleSide,
        blending: role === "mushroom_elder" ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    holder.add(ring);

    let spores: THREE.Points | null = null;
    let sporeBaseY: Float32Array | null = null;
    if (role === "mushroom_elder") {
      const count = 32;
      const positions = new Float32Array(count * 3);
      sporeBaseY = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const rad = 0.55 + (i % 4) * 0.26;
        positions[i * 3] = Math.cos(angle) * rad;
        const y = 0.25 + ((i * 0.37) % 1.65);
        positions[i * 3 + 1] = y;
        sporeBaseY[i] = y;
        positions[i * 3 + 2] = Math.sin(angle) * rad;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color: 0xcf7dff,
        size: 0.11,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      spores = new THREE.Points(geo, mat);
      holder.add(spores);
    }

    scene.add(holder);

    const mixer = new THREE.AnimationMixer(holder);
    const idleClip = gltf.animations.find((a) => a.name === "Idle") ?? gltf.animations[0];
    if (idleClip) mixer.clipAction(idleClip).play();

    const labelEl = document.createElement("div");
    labelEl.style.cssText =
      "position:fixed;left:0;top:0;will-change:transform;padding:2px 8px;border-radius:4px;background:rgba(12,10,18,0.78);border:1px solid rgba(240,217,168,0.45);color:#f5e4b8;font:700 10px/1.2 system-ui,sans-serif;letter-spacing:0.1em;text-transform:uppercase;pointer-events:none;z-index:52;white-space:nowrap;";
    labelEl.textContent = `${spec.name} · ${spec.badge}`;
    uiRoot.appendChild(labelEl);

    return new SanctuaryNpc(spec, holder, root, scale, mixer, Boolean(idleClip), spores, sporeBaseY, labelEl);
  }

  update(dt: number, playerPos: THREE.Vector3, camera: THREE.Camera): void {
    const dx = playerPos.x - this.pos.x;
    const dz = playerPos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const nearRender = dist < 32;
    this.mesh.visible = nearRender;
    if (!nearRender) {
      if (this.labelVisible) {
        this.labelEl.style.display = "none";
        this.labelVisible = false;
      }
      return;
    }

    this.elapsed += dt;
    if (this.hasClip) {
      this.mixer.update(dt);
    } else {
      // Gentle mystical breathing + sway for custom sculpted NPCs without baked clips
      const breathe = 1 + Math.sin(this.elapsed * 2.2) * 0.025;
      this.actorRoot.scale.set(this.baseScale, this.baseScale * breathe, this.baseScale);
      this.actorRoot.rotation.z = Math.sin(this.elapsed * 1.3) * 0.03;
    }

    if (this.spores && this.sporeBaseY && dist < 18) {
      this.spores.rotation.y += dt * 0.35;
      const posAttr = this.spores.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < this.sporeBaseY.length; i++) {
        const y = ((this.sporeBaseY[i] + this.elapsed * 0.22 + i * 0.13) % 1.65) + 0.25;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }
    // Gently turn to face the player when nearby
    if (dist < 7 && dist > 0.1) {
      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - this.mesh.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.mesh.rotation.y += diff * Math.min(1, dt * 5);
    }

    if (dist > 14) {
      if (this.labelVisible) {
        this.labelEl.style.display = "none";
        this.labelVisible = false;
      }
      return;
    }
    this.tmp.set(this.pos.x, 1.95, this.pos.z).project(camera);
    if (this.tmp.z > 1) {
      if (this.labelVisible) {
        this.labelEl.style.display = "none";
        this.labelVisible = false;
      }
      return;
    }
    if (!this.labelVisible) {
      this.labelEl.style.display = "block";
      this.labelVisible = true;
    }
    const sx = (this.tmp.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-this.tmp.y * 0.5 + 0.5) * window.innerHeight;
    const tr = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%,-100%)`;
    if (tr !== this.lastLabelTransform) {
      this.lastLabelTransform = tr;
      this.labelEl.style.transform = tr;
    }
  }

  dispose(): void {
    this.labelEl.remove();
    this.mesh.removeFromParent();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mesh);
  }
}
