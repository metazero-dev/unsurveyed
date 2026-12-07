// Physical world loot: gold coins, potions, tiered gear with rarity beams.
// Pure three.js visuals; game logic (pickup, inventory) stays in main.ts.
import * as THREE from "three";
import {
  RARITY_COLORS,
  hasBeam,
  type LootItem,
  type Rarity,
} from "../rpg/loot";

// Shared loot geometries & Lambert materials (hoisted once - zero per-drop allocation or shadow draw calls)
const COIN_GEO = new THREE.CylinderGeometry(0.24, 0.24, 0.07, 14);
const POTION_SPHERE_GEO = new THREE.SphereGeometry(0.17, 12, 10);
const CORK_GEO = new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8);
const KEY_RING_GEO = new THREE.TorusGeometry(0.14, 0.045, 8, 16);
const KEY_SHAFT_GEO = new THREE.CylinderGeometry(0.045, 0.045, 0.34, 8);
const KEY_TOOTH1_GEO = new THREE.BoxGeometry(0.12, 0.05, 0.05);
const KEY_TOOTH2_GEO = new THREE.BoxGeometry(0.1, 0.05, 0.05);
const GEM_GEO = new THREE.OctahedronGeometry(0.28, 0);
const BEAM_GEO = new THREE.CylinderGeometry(0.16, 0.34, 2.7, 10, 1, true);

const GOLD_MAT = new THREE.MeshLambertMaterial({ color: 0xffd24a, emissive: 0x8a5a00 });
const HP_POTION_MAT = new THREE.MeshLambertMaterial({ color: 0xff3b30, emissive: 0x7a0e08 });
const MP_POTION_MAT = new THREE.MeshLambertMaterial({ color: 0x3b8cff, emissive: 0x0e3a7a });
const CORK_MAT = new THREE.MeshLambertMaterial({ color: 0x9a6b3f });
const GEM_MATS: Partial<Record<Rarity, THREE.MeshLambertMaterial>> = {};
function getGemMat(rarity: Rarity): THREE.MeshLambertMaterial {
  let m = GEM_MATS[rarity];
  if (!m) {
    const color = RARITY_COLORS[rarity];
    m = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.55 });
    GEM_MATS[rarity] = m;
  }
  return m;
}

export class WorldLoot {
  readonly item: LootItem;
  readonly group: THREE.Group;
  private readonly beam: THREE.Mesh | null = null;
  private readonly spinner: THREE.Object3D;
  private readonly baseY: number;
  private readonly phase: number;

  constructor(scene: THREE.Scene, item: LootItem, position: THREE.Vector3) {
    this.item = item;
    this.group = new THREE.Group();
    this.group.position.copy(position);
    this.group.name = `loot_${item.kind}`;
    this.spinner = new THREE.Group();
    this.baseY = 0.35;
    this.phase = Math.random() * Math.PI * 2;

    if (item.kind === "gold") {
      const coin = new THREE.Mesh(COIN_GEO, GOLD_MAT);
      coin.rotation.x = Math.PI / 2;
      this.spinner.add(coin);
    } else if (item.kind === "potion_hp" || item.kind === "potion_mp") {
      const isHp = item.kind === "potion_hp";
      const liquid = new THREE.Mesh(POTION_SPHERE_GEO, isHp ? HP_POTION_MAT : MP_POTION_MAT);
      const cork = new THREE.Mesh(CORK_GEO, CORK_MAT);
      cork.position.y = 0.19;
      this.spinner.add(liquid, cork);
    } else if (item.kind === "key") {
      const ring = new THREE.Mesh(KEY_RING_GEO, GOLD_MAT);
      ring.position.y = 0.18;
      const shaft = new THREE.Mesh(KEY_SHAFT_GEO, GOLD_MAT);
      shaft.position.y = -0.08;
      const tooth1 = new THREE.Mesh(KEY_TOOTH1_GEO, GOLD_MAT);
      tooth1.position.set(0.07, -0.24, 0);
      const tooth2 = new THREE.Mesh(KEY_TOOTH2_GEO, GOLD_MAT);
      tooth2.position.set(0.06, -0.15, 0);
      const key = new THREE.Group();
      key.add(ring, shaft, tooth1, tooth2);
      this.spinner.add(key);
    } else {
      const gem = new THREE.Mesh(GEM_GEO, getGemMat(item.rarity));
      this.spinner.add(gem);
    }

    this.spinner.position.y = this.baseY;
    this.group.add(this.spinner);

    if (item.kind === "key" || item.kind === "weapon" || item.kind === "armor") {
      if (hasBeam(item.rarity)) {
        const beam = new THREE.Mesh(
          BEAM_GEO,
          new THREE.MeshBasicMaterial({
            color: RARITY_COLORS[item.rarity],
            transparent: true,
            opacity: 0.16,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        beam.position.y = 1.35;
        this.beam = beam;
        this.group.add(beam);
      }
    }

    scene.add(this.group);
  }

  update(dt: number, time: number): void {
    this.spinner.rotation.y += dt * 1.8;
    this.spinner.position.y = this.baseY + Math.sin(time * 2.4 + this.phase) * 0.09;
    if (this.beam) {
      (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.13 + 0.05 * Math.sin(time * 3 + this.phase);
    }
  }

  dispose(): void {
    if (this.beam) {
      (this.beam.material as THREE.Material).dispose();
    }
    this.group.parent?.remove(this.group);
  }
}
