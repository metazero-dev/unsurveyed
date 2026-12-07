// Builds the generated dungeon in three.js: seamless instanced floors/walls,
// animated stylized torch flames, themed banners, props, and Rapier static colliders.
import * as THREE from "three";
import { loadGLTF } from "../assets/loader";
import { TILE, type DungeonPlan, type RoomDef, tileToWorld, worldToTile } from "./generator";
import type { FloorTheme } from "./floors";

export interface ColliderBox {
  position: { x: number; y: number; z: number };
  halfExtents: { x: number; y: number; z: number };
}

export interface PropRef {
  kind: "barrel" | "crate" | "chest" | "shrine";
  pos: THREE.Vector3;
  mesh: THREE.Object3D;
  /** Index into the BuiltDungeon.colliders array (barrel/crate only). */
  colliderIndex: number;
  /** Treasure chests are gold chests. */
  gold: boolean;
  used: boolean;
}

export interface TorchRef {
  pos: THREE.Vector3;
  color: number;
  distance: number;
  decay: number;
  flameCore: THREE.Mesh;
  flameOuter: THREE.Mesh;
  glowSprite?: THREE.Sprite;
  baseIntensity: number;
  phase: number;
}

export interface BuiltDungeon {
  group: THREE.Group;
  colliders: ColliderBox[];
  torches: TorchRef[];
  torchLightPool: THREE.PointLight[];
  spawnPos: THREE.Vector3;
  stairsPos: THREE.Vector3;
  rooms: RoomDef[];
  plan: DungeonPlan;
  props: PropRef[];
  setActiveTorchLights(count: number): void;
  disposeOwned(): void;
}

// Shared lightweight flame geometries (hoisted once - zero per-floor allocation leak).
const FLAME_CORE_GEO = new THREE.OctahedronGeometry(0.11, 1);
FLAME_CORE_GEO.scale(0.85, 1.55, 0.85);
const FLAME_OUTER_GEO = new THREE.OctahedronGeometry(0.18, 1);
FLAME_OUTER_GEO.scale(0.95, 1.8, 0.95);

let sharedTorchGlowTex: THREE.CanvasTexture | null = null;
function getTorchGlowTexture(): THREE.CanvasTexture {
  if (sharedTorchGlowTex) return sharedTorchGlowTex;
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  grad.addColorStop(0, "rgba(255,245,210,1)");
  grad.addColorStop(0.35, "rgba(255,165,70,0.62)");
  grad.addColorStop(1, "rgba(255,100,20,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  sharedTorchGlowTex = new THREE.CanvasTexture(c);
  sharedTorchGlowTex.needsUpdate = true;
  return sharedTorchGlowTex;
}

function convertSingleToLambert(
  mat: THREE.Material,
  cache: Map<THREE.Material, THREE.Material>,
  ownedMats: THREE.Material[]
): THREE.Material {
  const cached = cache.get(mat);
  if (cached) return cached;
  if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat;
  const src = mat as THREE.MeshStandardMaterial;
  const lambert = new THREE.MeshLambertMaterial({
    color: src.color,
    map: src.map,
    emissive: src.emissive,
    emissiveMap: src.emissiveMap,
    emissiveIntensity: src.emissiveIntensity,
    vertexColors: src.vertexColors,
    side: src.side,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest,
    flatShading: src.flatShading,
  });
  cache.set(mat, lambert);
  ownedMats.push(lambert);
  return lambert;
}

function convertToLambert(
  mat: THREE.Material | THREE.Material[],
  cache: Map<THREE.Material, THREE.Material>,
  ownedMats: THREE.Material[]
): THREE.Material | THREE.Material[] {
  if (Array.isArray(mat)) {
    return mat.map((m) => convertSingleToLambert(m, cache, ownedMats));
  }
  return convertSingleToLambert(mat, cache, ownedMats);
}

function findMesh(root: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  root.traverse((node) => {
    if (!found && (node as THREE.Mesh).isMesh) found = node as THREE.Mesh;
  });
  return found;
}

function roomWorldBounds(plan: DungeonPlan, room: RoomDef) {
  const minX = (room.x - plan.gridW / 2) * TILE;
  const maxX = (room.x + room.w - plan.gridW / 2) * TILE;
  const minZ = (room.z - plan.gridH / 2) * TILE;
  const maxZ = (room.z + room.h - plan.gridH / 2) * TILE;
  return { minX, maxX, minZ, maxZ, centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2 };
}

function isVoid(plan: DungeonPlan, tx: number, tz: number): boolean {
  return tx < 0 || tz < 0 || tx >= plan.gridW || tz >= plan.gridH || !plan.walkable[tz][tx];
}

const _topTorch: TorchRef[] = [];
const _topDSq: number[] = [];
const _topFlicker: number[] = [];

export function updateTorchFlicker(
  torches: TorchRef[],
  time: number,
  focusPos?: THREE.Vector3,
  lightPool?: THREE.PointLight[],
  maxLights?: number
): void {
  const flameCullSq = 30 * 30;
  const hasPool = !!(lightPool && lightPool.length > 0);
  const limit = hasPool ? Math.min(maxLights ?? lightPool!.length, lightPool!.length, torches.length) : 0;
  let topCount = 0;

  for (let idx = 0; idx < torches.length; idx++) {
    const t = torches[idx];
    let dSq = 0;
    if (focusPos) {
      const dx = t.pos.x - focusPos.x;
      const dz = t.pos.z - focusPos.z;
      dSq = dx * dx + dz * dz;
    }
    const nearFlame = !focusPos || dSq < flameCullSq;
    t.flameCore.visible = nearFlame;
    t.flameOuter.visible = nearFlame;
    if (t.glowSprite) t.glowSprite.visible = nearFlame;

    let f = 1;
    if (nearFlame) {
      const n =
        Math.sin(time * 6.7 + t.phase) * 0.5 +
        Math.sin(time * 14.3 + t.phase * 1.7) * 0.3 +
        Math.sin(time * 2.4 + t.phase * 0.6) * 0.2;
      const norm = n * 0.5 + 0.5;
      f = 0.84 + 0.16 * norm;
      const stretch = 0.88 + 0.24 * norm;
      t.flameCore.scale.set(0.95, stretch, 0.95);
      t.flameOuter.scale.set(0.92 + 0.12 * f, stretch * 1.06, 0.92 + 0.12 * f);
      t.flameOuter.rotation.y = time * 1.8 + t.phase;
      if (t.glowSprite) {
        const gs = 1.24 + 0.24 * f;
        t.glowSprite.scale.set(gs, gs, 1);
      }
    }

    if (limit > 0) {
      if (topCount < limit || dSq < _topDSq[topCount - 1]) {
        let ins = topCount < limit ? topCount : limit - 1;
        if (topCount < limit) topCount++;
        while (ins > 0 && dSq < _topDSq[ins - 1]) {
          _topTorch[ins] = _topTorch[ins - 1];
          _topDSq[ins] = _topDSq[ins - 1];
          _topFlicker[ins] = _topFlicker[ins - 1];
          ins--;
        }
        _topTorch[ins] = t;
        _topDSq[ins] = dSq;
        _topFlicker[ins] = f;
      }
    }
  }

  if (hasPool) {
    for (let i = 0; i < topCount; i++) {
      const c = _topTorch[i];
      const light = lightPool![i];
      light.position.copy(c.pos);
      light.color.setHex(c.color);
      light.distance = c.distance;
      light.decay = c.decay;
      light.intensity = c.baseIntensity * _topFlicker[i];
    }
    for (let i = topCount; i < lightPool!.length; i++) {
      lightPool![i].intensity = 0;
    }
  }
}

export async function buildDungeon(
  scene: THREE.Scene,
  plan: DungeonPlan,
  theme?: FloorTheme,
  maxTorchLights = 5
): Promise<BuiltDungeon> {
  const bannerUrl = theme?.bannerAsset ?? "assets/kaykit/dungeon/banner_red.gltf.glb";
  const torchColor = theme?.torch.color ?? 0xff9a3e;
  const torchIntensity = theme?.torch.intensity ?? 30;
  const torchDistance = theme?.torch.distance ?? 15;
  const flameCoreColor = theme?.torch.flameCore ?? 0xfff0b8;
  const flameOuterColor = theme?.torch.flameOuter ?? 0xff6b1a;

  const [
    floorGltf,
    wallGltf,
    doorwayGltf,
    stairsGltf,
    torchMountedGltf,
    pillarGltf,
    barrelGltf,
    cratesGltf,
    bannerGltf,
    chestGoldGltf,
    chestGltf,
    shelfGltf,
    kegGltf,
    chairGltf,
    rubbleGltf,
    candleGltf,
    swordShieldGltf,
    bedGltf,
    stoolGltf,
    tableLongGltf,
    bedFloorGltf,
    boxStackedGltf,
    barrelStackGltf,
    coinStackGltf,
    trunkLargeGltf,
    barrierHalfGltf,
    bannerBlueGltf,
    bannerYellowGltf,
    bannerGreenGltf,
    foundationGltf,
    torchLitGltf,
    tableMediumEmptyGltf,
    tableLongEmptyGltf,
  ] = await Promise.all([
    loadGLTF("assets/kaykit/dungeon/floor_tile_large.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/wall.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/wall_doorway.glb"),
    loadGLTF("assets/kaykit/dungeon/stairs.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/torch_mounted.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/pillar_decorated.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/barrel_large_decorated.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/crates_stacked.gltf.glb"),
    loadGLTF(bannerUrl),
    loadGLTF("assets/kaykit/dungeon/chest_gold.glb"),
    loadGLTF("assets/kaykit/dungeon/chest.glb"),
    loadGLTF("assets/kaykit/dungeon/shelf_small_candles.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/keg_decorated.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/chair.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/rubble_half.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/candle_triple.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/sword_shield_gold.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/bed_decorated.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/stool.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/table_long_tablecloth_decorated_A.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/bed_floor.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/box_stacked.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/barrel_small_stack.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/coin_stack_large.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/trunk_large_A.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/barrier_half.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/banner_patternA_blue.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/banner_patternA_yellow.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/banner_patternA_green.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/floor_foundation_allsides.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/torch_lit.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/table_medium.gltf.glb"),
    loadGLTF("assets/kaykit/dungeon/table_long.gltf.glb"),
  ]);

  const group = new THREE.Group();
  group.name = "dungeon";
  scene.add(group);
  const colliders: ColliderBox[] = [];
  const torches: TorchRef[] = [];
  const props: PropRef[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const lambertCache = new Map<THREE.Material, THREE.Material>();

  const freezeStatic = (obj: THREE.Object3D): void => {
    obj.traverse((node) => {
      node.updateMatrix();
      node.matrixAutoUpdate = false;
    });
  };

  const cloneMesh = (src: THREE.Mesh, castShadow = true): THREE.Mesh => {
    const m = new THREE.Mesh(src.geometry, convertToLambert(src.material, lambertCache, ownedMats));
    m.castShadow = castShadow;
    m.receiveShadow = true;
    return m;
  };

  const cloneScene = (src: THREE.Object3D, castShadow = true): THREE.Object3D => {
    const clone = src.clone(true);
    clone.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = convertToLambert(mesh.material, lambertCache, ownedMats);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
      }
    });
    return clone;
  };

  const floorSrc = findMesh(floorGltf.scene)!;
  const wallSrc = findMesh(wallGltf.scene)!;
  const stairsSrc = findMesh(stairsGltf.scene)!;
  const torchMountedSrc = findMesh(torchMountedGltf.scene)!;
  const pillarSrc = findMesh(pillarGltf.scene)!;
  const barrelSrc = findMesh(barrelGltf.scene)!;
  const cratesSrc = findMesh(cratesGltf.scene)!;
  const bannerSrc = findMesh(bannerGltf.scene)!;
  const chestGoldSrc = chestGoldGltf.scene;
  const chestSrc = chestGltf.scene;
  const shelfSrc = shelfGltf.scene;
  const kegSrc = kegGltf.scene;
  const chairSrc = findMesh(chairGltf.scene)!;
  const rubbleSrc = findMesh(rubbleGltf.scene)!;
  const candleSrc = candleGltf.scene;
  const swordShieldSrc = findMesh(swordShieldGltf.scene)!;
  const bedSrc = bedGltf.scene;
  const stoolSrc = findMesh(stoolGltf.scene)!;
  const tableLongSrc = tableLongGltf.scene;
  const bedFloorSrc = bedFloorGltf.scene;
  const boxStackedSrc = boxStackedGltf.scene;
  const barrelStackSrc = barrelStackGltf.scene;
  const coinStackSrc = coinStackGltf.scene;
  const trunkLargeSrc = trunkLargeGltf.scene;
  const barrierHalfSrc = barrierHalfGltf.scene;
  const bannerBlueSrc = findMesh(bannerBlueGltf.scene)!;
  const bannerYellowSrc = findMesh(bannerYellowGltf.scene)!;
  const bannerGreenSrc = findMesh(bannerGreenGltf.scene)!;
  const foundationSrc = foundationGltf.scene;
  const torchLitSrc = torchLitGltf.scene;
  const tableMediumEmptySrc = tableMediumEmptyGltf.scene;
  const tableLongEmptySrc = tableLongEmptyGltf.scene;

  // Shared per-floor flame & additive halo materials (disposed on floor unload).
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: flameCoreColor });
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: flameOuterColor,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const torchGlowMat = new THREE.SpriteMaterial({
    map: getTorchGlowTexture(),
    color: flameOuterColor,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMats.push(flameCoreMat, flameOuterMat, torchGlowMat);

  // ---- Abyssal sub-floor below the sunken stairwell (1.012 XZ tile overlap seals all floor seams) ----
  const subFloorGeo = new THREE.PlaneGeometry(plan.gridW * TILE + 8, plan.gridH * TILE + 8);
  const subFloorMat = new THREE.MeshLambertMaterial({
    color: 0x07050c,
  });
  ownedGeos.push(subFloorGeo);
  ownedMats.push(subFloorMat);
  const subFloor = new THREE.Mesh(subFloorGeo, subFloorMat);
  subFloor.name = "dungeon_subfloor";
  subFloor.rotation.x = -Math.PI / 2;
  subFloor.position.y = -3.95;
  subFloor.receiveShadow = true;
  subFloor.updateMatrix();
  subFloor.matrixAutoUpdate = false;
  group.add(subFloor);

  // Identify the single tile in the stairs room where the real sunken downward staircase opens
  const stairsRoom = plan.rooms.find((r) => r.type === "stairs")!;
  const doorwayEdge = {
    x: stairsRoom.x + Math.floor(stairsRoom.w / 2),
    z: stairsRoom.z,
    dir: "n" as const,
  };

  // ---- Floor tiles (InstancedMesh, 1.012 XZ overlap seals seams; skip the stair shaft tile!) ----
  const walkCells: { x: number; z: number }[] = [];
  const floorCells: { x: number; z: number }[] = [];
  for (let j = 0; j < plan.gridH; j++) {
    for (let i = 0; i < plan.gridW; i++) {
      if (plan.walkable[j][i]) {
        walkCells.push({ x: i, z: j });
        if (!(i === doorwayEdge.x && j === doorwayEdge.z)) {
          floorCells.push({ x: i, z: j });
        }
      }
    }
  }

  const floorInst = new THREE.InstancedMesh(
    floorSrc.geometry,
    convertToLambert(floorSrc.material, lambertCache, ownedMats),
    floorCells.length
  );
  floorInst.name = "dungeon_floors";
  const m4 = new THREE.Matrix4();
  floorCells.forEach((cell, idx) => {
    const w = tileToWorld(plan, cell.x, cell.z);
    // 1.012 XZ scale overlaps past the chamfered stone bevel so tiles form a seamless stone floor
    m4.makeScale(1.012, 1, 1.012).setPosition(w.x, 0, w.z);
    floorInst.setMatrixAt(idx, m4);
  });
  floorInst.instanceMatrix.needsUpdate = true;
  floorInst.receiveShadow = true;
  floorInst.frustumCulled = false;
  floorInst.computeBoundingSphere();
  floorInst.updateMatrix();
  floorInst.matrixAutoUpdate = false;
  group.add(floorInst);

  // ---- Walls around the walkable region (InstancedMesh) ----

  const wallEdges: { x: number; z: number; rotY: number; dir: "n" | "s" | "e" | "w" }[] = [];

  function addEdge(cell: { x: number; z: number }, dir: "n" | "s" | "e" | "w") {
    const w = tileToWorld(plan, cell.x, cell.z);
    if (dir === "n") {
      // Always place a full upper wall at y=0; the sunken doorway sits below at y=-4 at the foot of the stairs
      wallEdges.push({ x: w.x, z: w.z - TILE / 2, rotY: 0, dir });
    } else if (dir === "s") {
      wallEdges.push({ x: w.x, z: w.z + TILE / 2, rotY: 0, dir });
    } else if (dir === "e") {
      wallEdges.push({ x: w.x + TILE / 2, z: w.z, rotY: Math.PI / 2, dir });
    } else {
      wallEdges.push({ x: w.x - TILE / 2, z: w.z, rotY: Math.PI / 2, dir });
    }
  }

  for (const cell of walkCells) {
    if (isVoid(plan, cell.x, cell.z - 1)) addEdge(cell, "n");
    if (isVoid(plan, cell.x, cell.z + 1)) addEdge(cell, "s");
    if (isVoid(plan, cell.x + 1, cell.z)) addEdge(cell, "e");
    if (isVoid(plan, cell.x - 1, cell.z)) addEdge(cell, "w");
  }

  const wallInst = new THREE.InstancedMesh(
    wallSrc.geometry,
    convertToLambert(wallSrc.material, lambertCache, ownedMats),
    wallEdges.length
  );
  wallInst.name = "dungeon_walls";
  wallEdges.forEach((edge, idx) => {
    m4.makeRotationY(edge.rotY).setPosition(edge.x, 0, edge.z);
    wallInst.setMatrixAt(idx, m4);
    const halfX = edge.rotY === 0 ? 2 : 0.48;
    const halfZ = edge.rotY === 0 ? 0.48 : 2;
    colliders.push({ position: { x: edge.x, y: 2, z: edge.z }, halfExtents: { x: halfX, y: 2, z: halfZ } });
  });
  wallInst.instanceMatrix.needsUpdate = true;
  wallInst.castShadow = true;
  wallInst.receiveShadow = true;
  wallInst.frustumCulled = false;
  wallInst.computeBoundingSphere();
  wallInst.updateMatrix();
  wallInst.matrixAutoUpdate = false;
  group.add(wallInst);

  // ---- Big floor collider ----
  colliders.push({
    position: { x: 0, y: -0.2, z: 0 },
    halfExtents: { x: (plan.gridW * TILE) / 2, y: 0.2, z: (plan.gridH * TILE) / 2 },
  });

  // ---- Wall-mounted torches with glowing 3D flames ----
  const addWallTorch = (x: number, y: number, z: number, rotY: number, intensity = torchIntensity) => {
    const torch = cloneMesh(torchMountedSrc);
    torch.castShadow = false;
    torch.receiveShadow = false;
    torch.position.set(x, y, z);
    torch.rotation.y = rotY;
    freezeStatic(torch);
    group.add(torch);

    // Offset flame & point light slightly off the wall in the torch's forward (+Z local) direction
    const fx = Math.sin(rotY);
    const fz = Math.cos(rotY);
    const flameCore = new THREE.Mesh(FLAME_CORE_GEO, flameCoreMat);
    flameCore.position.set(x + fx * 0.26, y + 0.42, z + fz * 0.26);
    const flameOuter = new THREE.Mesh(FLAME_OUTER_GEO, flameOuterMat);
    flameOuter.position.copy(flameCore.position);
    const glowSprite = new THREE.Sprite(torchGlowMat);
    glowSprite.position.copy(flameCore.position);
    glowSprite.scale.set(1.35, 1.35, 1);
    group.add(flameCore, flameOuter, glowSprite);

    torches.push({
      pos: new THREE.Vector3(x + fx * 0.65, y + 0.55, z + fz * 0.65),
      color: torchColor,
      distance: torchDistance,
      decay: 1.7,
      flameCore,
      flameOuter,
      glowSprite,
      baseIntensity: intensity,
      phase: Math.random() * Math.PI * 2,
    });
  };

  const occupiedWallSlots = new Set<string>();

  const addBanner = (room: RoomDef, bounds: ReturnType<typeof roomWorldBounds>) => {
    const centerTileX = room.x + Math.floor(room.w / 2);
    if (!isVoid(plan, centerTileX, room.z - 1)) return;
    if (room.type === "stairs") return; // doorway occupies north center in stairs room
    occupiedWallSlots.add(`${centerTileX},${room.z},N`);
    if (room.w % 2 === 0) {
      occupiedWallSlots.add(`${centerTileX - 1},${room.z},N`);
    }
    const banner = cloneMesh(bannerSrc);
    banner.castShadow = false;
    banner.position.set(bounds.centerX, 0, bounds.minZ + 0.35);
    freezeStatic(banner);
    group.add(banner);
  };

  const addTorchPair = (room: RoomDef, bounds: ReturnType<typeof roomWorldBounds>) => {
    const centerTileX = room.x + Math.floor(room.w / 2);
    const halfSpan = Math.min(3.4, (bounds.maxX - bounds.minX) / 2 - 1.2);
    const tryNorth = isVoid(plan, centerTileX, room.z - 1);
    const trySouth = !tryNorth && isVoid(plan, centerTileX, room.z + room.h);
    if (!tryNorth && !trySouth) return;

    const adjZ = tryNorth ? room.z - 1 : room.z + room.h;
    const z = tryNorth ? bounds.minZ + 0.34 : bounds.maxZ - 0.34;
    const rotY = tryNorth ? 0 : Math.PI;
    for (const x of [bounds.centerX - halfSpan, bounds.centerX + halfSpan]) {
      const tile = worldToTile(plan, x, bounds.centerZ);
      if (tile && isVoid(plan, tile.x, adjZ)) {
        addWallTorch(x, 2.35, z, rotY);
      }
    }
  };

  // ---- Props per room type ----
  const brazierPedGeo = new THREE.CylinderGeometry(0.28, 0.38, 0.88, 8);
  const brazierPedMat = new THREE.MeshLambertMaterial({ color: 0x3a3d4a });
  ownedGeos.push(brazierPedGeo);
  ownedMats.push(brazierPedMat);

  const pillarAt = (x: number, z: number, rotY = 0) => {
    const pillar = cloneMesh(pillarSrc);
    pillar.name = "prop_pillar";
    pillar.position.set(x, 0, z);
    pillar.rotation.y = rotY;
    freezeStatic(pillar);
    group.add(pillar);
    colliders.push({ position: { x, y: 2, z }, halfExtents: { x: 0.72, y: 2, z: 0.72 } });
  };
  const barrelAt = (x: number, z: number) => {
    const barrel = cloneMesh(barrelSrc);
    barrel.name = "prop_barrel";
    barrel.position.set(x, 0, z);
    barrel.rotation.y = Math.random() * Math.PI * 2;
    group.add(barrel);
    const colliderIndex = colliders.length;
    colliders.push({ position: { x, y: 1, z }, halfExtents: { x: 0.85, y: 1, z: 0.85 } });
    props.push({ kind: "barrel", pos: new THREE.Vector3(x, 0, z), mesh: barrel, colliderIndex, gold: false, used: false });
  };
  const cratesAt = (x: number, z: number) => {
    const crates = cloneMesh(cratesSrc);
    crates.name = "prop_crates";
    crates.position.set(x, 0, z);
    crates.rotation.y = Math.random() * Math.PI * 2;
    group.add(crates);
    const colliderIndex = colliders.length;
    colliders.push({ position: { x, y: 1.07, z }, halfExtents: { x: 1.0, y: 1.07, z: 1.05 } });
    props.push({ kind: "crate", pos: new THREE.Vector3(x, 0, z), mesh: crates, colliderIndex, gold: false, used: false });
  };
  const chestAt = (x: number, z: number, gold: boolean) => {
    const src = gold ? chestGoldSrc : chestSrc;
    const chest = cloneScene(src);
    chest.name = gold ? "prop_chest_gold" : "prop_chest";
    chest.position.set(x, 0, z);
    chest.rotation.y = Math.random() * Math.PI * 2;
    group.add(chest);
    colliders.push({ position: { x, y: 0.65, z }, halfExtents: { x: 0.8, y: 0.65, z: 0.7 } });
    props.push({ kind: "chest", pos: new THREE.Vector3(x, 0, z), mesh: chest, colliderIndex: -1, gold, used: false });
  };
  const tableAt = (x: number, z: number, rotY: number) => {
    const table = cloneScene(tableMediumEmptySrc);
    table.name = "prop_table";
    table.position.set(x, 0, z);
    table.rotation.y = rotY;

    const candles = cloneScene(candleSrc, false);
    candles.position.set(-0.42, 0.92, -0.15);
    candles.rotation.y = 0.4;
    candles.scale.setScalar(0.9);
    table.add(candles);

    const coins = cloneScene(coinStackSrc, false);
    coins.position.set(0.42, 0.92, 0.14);
    coins.rotation.y = -0.35;
    coins.scale.setScalar(0.85);
    table.add(coins);

    const lockbox = cloneScene(chestSrc, false);
    lockbox.position.set(0.05, 0.92, -0.18);
    lockbox.rotation.y = 0.22;
    lockbox.scale.setScalar(0.24);
    table.add(lockbox);

    freezeStatic(table);
    group.add(table);
    const halfX = Math.abs(Math.sin(rotY)) > 0.5 ? 1.15 : 0.75;
    const halfZ = Math.abs(Math.sin(rotY)) > 0.5 ? 0.75 : 1.15;
    colliders.push({ position: { x, y: 0.5, z }, halfExtents: { x: halfX, y: 0.5, z: halfZ } });
  };
  const shelfAt = (x: number, z: number, rotY: number) => {
    const shelf = cloneScene(shelfSrc);
    shelf.name = "prop_shelf";
    shelf.position.set(x, 0, z);
    shelf.rotation.y = rotY;
    freezeStatic(shelf);
    group.add(shelf);
    colliders.push({ position: { x, y: 1.1, z }, halfExtents: { x: 0.7, y: 1.1, z: 0.45 } });
  };
  const kegAt = (x: number, z: number, rotY?: number) => {
    const keg = cloneScene(kegSrc);
    keg.name = "prop_keg";
    keg.position.set(x, 0, z);
    keg.rotation.y = rotY ?? Math.random() * Math.PI * 2;
    freezeStatic(keg);
    group.add(keg);
    colliders.push({ position: { x, y: 0.8, z }, halfExtents: { x: 0.65, y: 0.8, z: 0.65 } });
  };
  const isClosedCorner = (tx: number, tz: number, dx: -1 | 1, dz: -1 | 1) =>
    isVoid(plan, tx + dx, tz) &&
    isVoid(plan, tx, tz + dz) &&
    isVoid(plan, tx + dx, tz - dz) &&
    isVoid(plan, tx - dx, tz + dz);
  const decorAt = (src: THREE.Object3D, x: number, z: number, rotY = 0, name = "prop_decor") => {
    const m = src instanceof THREE.Mesh ? cloneMesh(src, false) : cloneScene(src, false);
    m.name = name;
    m.position.set(x, 0, z);
    m.rotation.y = rotY;
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    group.add(m);
  };

  for (const room of plan.rooms) {
    const bounds = roomWorldBounds(plan, room);
    const inset = 1.85;
    const tableInset = 2.65; // generous clearance so decorated tables NEVER clip into walls
    const c0 = { x: bounds.minX + inset, z: bounds.minZ + inset };
    const c1 = { x: bounds.maxX - inset, z: bounds.minZ + inset };
    const c2 = { x: bounds.minX + inset, z: bounds.maxZ - inset };
    const c3 = { x: bounds.maxX - inset, z: bounds.maxZ - inset };

    addTorchPair(room, bounds);
    addBanner(room, bounds);

    const addStandingBrazier = (bx: number, bz: number, lightPower = 0.72) => {
      const pedestal = new THREE.Mesh(brazierPedGeo, brazierPedMat);
      pedestal.name = "prop_brazier_pedestal";
      pedestal.position.set(bx, 0.44, bz);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      freezeStatic(pedestal);
      group.add(pedestal);
      colliders.push({ position: { x: bx, y: 0.75, z: bz }, halfExtents: { x: 0.42, y: 0.75, z: 0.42 } });

      const brazier = cloneScene(torchLitSrc);
      brazier.name = "prop_brazier";
      brazier.position.set(bx, 1.35, bz);
      brazier.scale.setScalar(1.2);
      freezeStatic(brazier);
      group.add(brazier);
      const core = new THREE.Mesh(FLAME_CORE_GEO, flameCoreMat);
      core.position.set(bx, 1.88, bz);
      core.scale.setScalar(1.3);
      const outer = new THREE.Mesh(FLAME_OUTER_GEO, flameOuterMat);
      outer.position.copy(core.position);
      outer.scale.setScalar(1.4);
      group.add(core, outer);
      torches.push({
        pos: new THREE.Vector3(bx, 2.15, bz),
        color: torchColor,
        distance: 15,
        decay: 1.65,
        flameCore: core,
        flameOuter: outer,
        baseIntensity: torchIntensity * lightPower,
        phase: Math.random() * Math.PI * 2,
      });
    };

    const addSolidProp = (
      src: THREE.Object3D,
      x: number,
      z: number,
      rotY: number,
      hx: number,
      hy: number,
      hz: number,
      name = "prop_town",
      scale = 1
    ) => {
      const m = src instanceof THREE.Mesh ? cloneMesh(src) : cloneScene(src);
      m.name = name;
      m.position.set(x, 0, z);
      m.rotation.y = rotY;
      if (scale !== 1) m.scale.setScalar(scale);
      freezeStatic(m);
      group.add(m);
      colliders.push({ position: { x, y: hy, z }, halfExtents: { x: hx, y: hy, z: hz } });
    };

    const placeWallBanner = (src: THREE.Mesh, tx: number, tz: number, side: "N" | "S" | "W" | "E") => {
      const checkX = side === "W" ? tx - 1 : side === "E" ? tx + 1 : tx;
      const checkZ = side === "N" ? tz - 1 : side === "S" ? tz + 1 : tz;
      if (!isVoid(plan, checkX, checkZ)) return;
      const slotKey = `${tx},${tz},${side}`;
      if (occupiedWallSlots.has(slotKey)) return;
      occupiedWallSlots.add(slotKey);
      const wpos = tileToWorld(plan, tx, tz);
      const b = cloneMesh(src);
      b.castShadow = false;
      if (side === "N") { b.position.set(wpos.x, 0, wpos.z - 1.65); b.rotation.y = 0; }
      else if (side === "S") { b.position.set(wpos.x, 0, wpos.z + 1.65); b.rotation.y = Math.PI; }
      else if (side === "W") { b.position.set(wpos.x - 1.65, 0, wpos.z); b.rotation.y = Math.PI / 2; }
      else { b.position.set(wpos.x + 1.65, 0, wpos.z); b.rotation.y = -Math.PI / 2; }
      freezeStatic(b);
      group.add(b);
    };

    const placeWallTrophy = (tx: number, tz: number, side: "N" | "S" | "W" | "E") => {
      const checkX = side === "W" ? tx - 1 : side === "E" ? tx + 1 : tx;
      const checkZ = side === "N" ? tz - 1 : side === "S" ? tz + 1 : tz;
      if (!isVoid(plan, checkX, checkZ)) return;
      const slotKey = `${tx},${tz},${side}`;
      if (occupiedWallSlots.has(slotKey)) return;
      occupiedWallSlots.add(slotKey);
      const wpos = tileToWorld(plan, tx, tz);
      const t = cloneMesh(swordShieldSrc);
      t.name = "prop_wall_trophy";
      t.castShadow = false;
      if (side === "N") { t.position.set(wpos.x, 2.05, wpos.z - 1.56); t.rotation.y = 0; }
      else if (side === "S") { t.position.set(wpos.x, 2.05, wpos.z + 1.56); t.rotation.y = Math.PI; }
      else if (side === "W") { t.position.set(wpos.x - 1.56, 2.05, wpos.z); t.rotation.y = Math.PI / 2; }
      else { t.position.set(wpos.x + 1.56, 2.05, wpos.z); t.rotation.y = -Math.PI / 2; }
      freezeStatic(t);
      group.add(t);
    };

    const hasFullTown = plan.rooms.some((r) => r.type === "town_tavern");

    if (room.type === "start") {
      if (hasFullTown) {
        // ---- Town Square / Eternal Hearth Plaza (4x4, 16m x 16m) ----
        // Central Eternal Hearth north of spawn so player spawns cleanly facing the firepit
        const hearthX = bounds.centerX;
        const hearthZ = bounds.centerZ - 2.6;
        const dais = cloneScene(foundationSrc);
        dais.name = "prop_hearth_dais";
        dais.position.set(hearthX, -0.35, hearthZ);
        dais.scale.set(0.56, 0.3, 0.56);
        freezeStatic(dais);
        group.add(dais);
        colliders.push({ position: { x: hearthX, y: 0.5, z: hearthZ }, halfExtents: { x: 1.1, y: 0.5, z: 1.1 } });

        const bowlGeo = new THREE.CylinderGeometry(0.64, 0.44, 0.34, 8);
        const bowlMat = new THREE.MeshLambertMaterial({ color: 0x2a2430 });
        const emberGeo = new THREE.CylinderGeometry(0.52, 0.48, 0.08, 8);
        const emberMat = new THREE.MeshBasicMaterial({ color: flameOuterColor });
        ownedGeos.push(bowlGeo, emberGeo);
        ownedMats.push(bowlMat, emberMat);
        const bowl = new THREE.Mesh(bowlGeo, bowlMat);
        bowl.position.set(hearthX, 0.42, hearthZ);
        bowl.castShadow = true;
        bowl.receiveShadow = true;
        freezeStatic(bowl);
        const embers = new THREE.Mesh(emberGeo, emberMat);
        embers.position.set(hearthX, 0.57, hearthZ);
        freezeStatic(embers);
        group.add(bowl, embers);

        const hearthRingGeo = new THREE.RingGeometry(1.3, 1.68, 36);
        const hearthRingMat = new THREE.MeshBasicMaterial({
          color: torchColor,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        ownedGeos.push(hearthRingGeo);
        ownedMats.push(hearthRingMat);
        const hearthRing = new THREE.Mesh(hearthRingGeo, hearthRingMat);
        hearthRing.rotation.x = -Math.PI / 2;
        hearthRing.position.set(hearthX, 0.025, hearthZ);
        freezeStatic(hearthRing);
        group.add(hearthRing);

        const hearthCore = new THREE.Mesh(FLAME_CORE_GEO, flameCoreMat);
        hearthCore.position.set(hearthX, 0.85, hearthZ);
        hearthCore.scale.set(2.2, 2.7, 2.2);
        const hearthOuter = new THREE.Mesh(FLAME_OUTER_GEO, flameOuterMat);
        hearthOuter.position.set(hearthX, 0.93, hearthZ);
        hearthOuter.scale.set(2.7, 3.2, 2.7);
        group.add(hearthCore, hearthOuter);
        torches.push({
          pos: new THREE.Vector3(hearthX, 2.4, hearthZ),
          color: torchColor,
          distance: 22,
          decay: 1.5,
          flameCore: hearthCore,
          flameOuter: hearthOuter,
          baseIntensity: torchIntensity * 1.4,
          phase: 0.7,
        });

        // Plaza seating, candles, and Archivist Lyra's Scriptorium nook (north-west corner)
        decorAt(candleSrc, hearthX - 1.05, hearthZ + 0.95, 0.3, "prop_hearth_candles");
        decorAt(candleSrc, hearthX + 1.05, hearthZ + 0.95, -0.4, "prop_hearth_candles");
        decorAt(stoolSrc, hearthX - 2.1, hearthZ + 1.4, 0.5, "prop_plaza_stool");
        decorAt(stoolSrc, hearthX + 2.1, hearthZ + 1.4, -0.5, "prop_plaza_stool");
        addSolidProp(shelfSrc, bounds.minX + 5.2, bounds.minZ + 1.1, 0, 0.7, 1.0, 0.45, "prop_lyra_shelf");
        decorAt(trunkLargeSrc, bounds.maxX - 2.2, bounds.minZ + 1.8, -Math.PI / 4, "prop_plaza_trunk");
        decorAt(barrelStackSrc, bounds.minX + 1.8, bounds.maxZ - 1.8, 0.4, "prop_plaza_barrels");
        placeWallTrophy(room.x + room.w - 1, room.z + room.h - 1, "S");

        placeWallBanner(bannerBlueSrc, room.x, room.z, "N");
        placeWallBanner(bannerYellowSrc, room.x + room.w - 1, room.z, "N");
        placeWallBanner(bannerYellowSrc, room.x + 1, room.z + room.h - 1, "S");
        placeWallBanner(bannerYellowSrc, room.x + room.w - 2, room.z + room.h - 1, "S");
      } else {
        // Expedition Camp on Floors 2, 3, 5
        barrelAt(c0.x, c0.z);
        const kegCorners: Array<{ pos: { x: number; z: number }; tx: number; tz: number; dx: -1 | 1; dz: -1 | 1; rotY: number }> = [
          { pos: c1, tx: room.x + room.w - 1, tz: room.z, dx: 1, dz: -1, rotY: Math.PI / 4 },
          { pos: c3, tx: room.x + room.w - 1, tz: room.z + room.h - 1, dx: 1, dz: 1, rotY: (3 * Math.PI) / 4 },
          { pos: c2, tx: room.x, tz: room.z + room.h - 1, dx: -1, dz: 1, rotY: (-3 * Math.PI) / 4 },
        ];
        const openKegCorner = kegCorners.find((c) => isClosedCorner(c.tx, c.tz, c.dx, c.dz));
        if (openKegCorner) {
          kegAt(openKegCorner.pos.x, openKegCorner.pos.z, openKegCorner.rotY);
        }
        if (isVoid(plan, room.x + 1, room.z - 1)) {
          shelfAt(bounds.minX + 3.2, bounds.minZ + 0.9, 0);
        }
        decorAt(candleSrc, c0.x + 1.1, c0.z + 0.6, 0, "prop_candles");
        placeWallTrophy(room.x + room.w - 1, room.z, "N");
      }
    } else if (room.type === "town_tavern") {
      // ---- The Amber Flagon Tavern & Refugee Quarters (4x3, 16m x 12m, West wing) ----
      // Communal Feast Table in the center-north (chair.gltf.glb faces -X at rotY=0, so +PI/2 faces +Z south)
      addSolidProp(tableLongSrc, bounds.centerX - 0.8, bounds.minZ + 3.2, 0, 1.65, 0.55, 0.8, "prop_tavern_feast");
      decorAt(chairSrc, bounds.centerX - 1.6, bounds.minZ + 2.0, Math.PI / 2, "prop_tavern_chair_1");
      decorAt(chairSrc, bounds.centerX, bounds.minZ + 2.0, Math.PI / 2, "prop_tavern_chair_2");
      decorAt(stoolSrc, bounds.centerX - 1.6, bounds.minZ + 4.4, Math.PI, "prop_tavern_stool_1");
      decorAt(stoolSrc, bounds.centerX, bounds.minZ + 4.4, Math.PI, "prop_tavern_stool_2");
      // Innkeeper Bram's Tap & Kegs (north-west)
      kegAt(bounds.minX + 1.9, bounds.minZ + 2.0);
      addSolidProp(barrelStackSrc, bounds.minX + 1.9, bounds.minZ + 4.2, 0.3, 0.8, 0.8, 0.8, "prop_tavern_barrels");
      decorAt(candleSrc, bounds.centerX - 0.8, bounds.minZ + 4.2, 0, "prop_tavern_candles");
      // Cozy Refugee Bunks along the south wall (spaced cleanly with footlocker at the end)
      addSolidProp(bedSrc, bounds.minX + 2.2, bounds.maxZ - 2.0, Math.PI / 2, 1.05, 0.55, 0.65, "prop_tavern_bed_1");
      addSolidProp(bedSrc, bounds.minX + 5.0, bounds.maxZ - 2.0, Math.PI / 2, 1.05, 0.55, 0.65, "prop_tavern_bed_2");
      decorAt(trunkLargeSrc, bounds.minX + 7.2, bounds.maxZ - 1.8, Math.PI, "prop_tavern_trunk");
      decorAt(bedFloorSrc, bounds.minX + 9.4, bounds.maxZ - 2.0, Math.PI / 2, "prop_tavern_bedroll");
      addStandingBrazier(bounds.maxX - 2.4, bounds.minZ + 2.2, 0.75);
      placeWallBanner(bannerYellowSrc, room.x + 1, room.z, "N");
      placeWallBanner(bannerYellowSrc, room.x, room.z + 1, "W");
    } else if (room.type === "town_market") {
      // ---- Vaelen's Bazaar & Blacksmith Orin's Forge (4x3, 16m x 12m, North wing) ----
      // West half: Vaelen's Bazaar Stall (clean empty table clear of the gold chest)
      addSolidProp(tableMediumEmptySrc, bounds.minX + 4.4, bounds.minZ + 2.4, 0, 1.15, 0.5, 0.75, "prop_bazaar_counter");
      const coins = cloneScene(coinStackSrc);
      coins.name = "prop_bazaar_coins";
      coins.position.set(bounds.minX + 4.15, 0.92, bounds.minZ + 2.4);
      freezeStatic(coins);
      group.add(coins);
      const bazaarCandles = cloneScene(candleSrc);
      bazaarCandles.name = "prop_bazaar_candles";
      bazaarCandles.position.set(bounds.minX + 5.05, 0.92, bounds.minZ + 2.2);
      freezeStatic(bazaarCandles);
      group.add(bazaarCandles);
      addSolidProp(chestGoldSrc, bounds.minX + 1.8, bounds.minZ + 1.8, Math.PI / 4, 0.7, 0.6, 0.6, "prop_bazaar_chest");
      addSolidProp(boxStackedSrc, bounds.minX + 1.8, bounds.maxZ - 2.0, 0.2, 0.85, 0.9, 0.85, "prop_bazaar_boxes");
      // East half: Blacksmith Orin's Forge (clean empty workbench)
      addStandingBrazier(bounds.maxX - 2.0, bounds.minZ + 2.0, 1.1);
      addSolidProp(tableLongEmptySrc, bounds.maxX - 4.2, bounds.minZ + 2.1, 0, 1.6, 0.55, 0.85, "prop_forge_bench");
      placeWallTrophy(room.x + room.w - 1, room.z + 1, "E");
      placeWallTrophy(room.x + room.w - 1, room.z + 2, "E");
      kegAt(bounds.maxX - 2.2, bounds.maxZ - 2.0);
      addSolidProp(shelfSrc, bounds.centerX, bounds.minZ + 1.1, 0, 0.7, 1.0, 0.45, "prop_market_shelves");
      placeWallBanner(bannerYellowSrc, room.x + 1, room.z, "N");
      placeWallBanner(bannerBlueSrc, room.x + room.w - 1, room.z, "N");
    } else if (room.type === "town_barracks") {
      // ---- Watch Gatehouse & Bounty Post (4x3, 16m x 12m, East gateway to dungeon) ----
      cratesAt(bounds.minX + 2.0, bounds.minZ + 2.0);
      addSolidProp(boxStackedSrc, bounds.minX + 2.0, bounds.maxZ - 2.0, -0.2, 0.85, 0.9, 0.85, "prop_gate_boxes");
      placeWallTrophy(room.x, room.z, "N");
      placeWallTrophy(room.x + room.w - 1, room.z, "N");
      decorAt(barrierHalfSrc, bounds.centerX, bounds.maxZ - 2.0, 0, "prop_gate_barricade");
      kegAt(bounds.maxX - 2.2, bounds.maxZ - 2.0);
      addStandingBrazier(bounds.maxX - 2.2, bounds.minZ + 2.2, 0.85);
      placeWallBanner(bannerGreenSrc, room.x + 1, room.z, "N");
      placeWallBanner(bannerGreenSrc, room.x + room.w - 2, room.z + room.h - 1, "S");
    } else if (room.type === "combat") {
      barrelAt(c0.x, c0.z);
      cratesAt(c1.x, c1.z);
      if (isClosedCorner(room.x, room.z + room.h - 1, -1, 1)) {
        pillarAt(c2.x, c2.z, (3 * Math.PI) / 4);
      }
      if (isClosedCorner(room.x + room.w - 1, room.z + room.h - 1, 1, 1)) {
        if (room.w >= 4 && room.h >= 4) {
          tableAt(bounds.maxX - tableInset, bounds.maxZ - tableInset, 0);
          decorAt(chairSrc, bounds.maxX - tableInset - 1.1, bounds.maxZ - tableInset, Math.PI, "prop_chair");
        } else {
          const rubbleGroup = new THREE.Group();
          rubbleGroup.name = "prop_rubble";
          const rubbleMesh = cloneMesh(rubbleSrc);
          rubbleMesh.position.set(-2.0, 0, 0);
          rubbleGroup.add(rubbleMesh);
          rubbleGroup.scale.setScalar(0.52);
          rubbleGroup.rotation.y = Math.PI / 4;
          const rx = bounds.maxX - 2.15;
          const rz = bounds.maxZ - 2.15;
          rubbleGroup.position.set(rx, 0.08, rz);
          freezeStatic(rubbleGroup);
          group.add(rubbleGroup);
          colliders.push({ position: { x: rx, y: 0.95, z: rz }, halfExtents: { x: 0.9, y: 0.95, z: 0.8 } });
        }
      }
    } else if (room.type === "treasure") {
      chestAt(c0.x, c0.z, true);
      if (isClosedCorner(room.x + room.w - 1, room.z, 1, -1)) {
        tableAt(bounds.maxX - tableInset, bounds.minZ + tableInset, 0);
        decorAt(chairSrc, bounds.maxX - tableInset - 1.1, bounds.minZ + tableInset, Math.PI, "prop_chair");
        decorAt(candleSrc, bounds.maxX - tableInset, bounds.minZ + tableInset + 1.1, 0, "prop_candles");
      }
      if (isClosedCorner(room.x, room.z + room.h - 1, -1, 1)) {
        kegAt(c2.x, c2.z, (-3 * Math.PI) / 4);
      }
      barrelAt(c3.x, c3.z);

      // Ancient Lantern Shrine in the center of treasure rooms (+25% Damage & Heal Blessing)
      const shrineGroup = new THREE.Group();
      shrineGroup.name = "prop_shrine";
      shrineGroup.position.set(bounds.centerX, 0, bounds.centerZ);
      const ped = cloneScene(foundationSrc);
      ped.position.set(0, -0.36, 0);
      ped.scale.set(0.32, 0.28, 0.32);
      const orbGeo = new THREE.OctahedronGeometry(0.28, 1);
      const orbMat = new THREE.MeshBasicMaterial({ color: 0x7ce8ff });
      ownedGeos.push(orbGeo);
      ownedMats.push(orbMat);
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(0, 1.05, 0);
      const shrineGlowMat = new THREE.SpriteMaterial({
        map: getTorchGlowTexture(),
        color: 0x7ce8ff,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      ownedMats.push(shrineGlowMat);
      const shrineGlow = new THREE.Sprite(shrineGlowMat);
      shrineGlow.position.set(0, 1.1, 0);
      shrineGlow.scale.set(1.8, 1.8, 1);
      shrineGroup.add(ped, orb, shrineGlow);
      group.add(shrineGroup);
      colliders.push({ position: { x: bounds.centerX, y: 0.6, z: bounds.centerZ }, halfExtents: { x: 0.65, y: 0.6, z: 0.65 } });
      props.push({
        kind: "shrine",
        pos: new THREE.Vector3(bounds.centerX, 0, bounds.centerZ),
        mesh: shrineGroup,
        colliderIndex: -1,
        gold: false,
        used: false,
      });
    } else if (room.type === "stairs") {
      // Real recessed 4m x 4m downward stairwell carved into the north floor tile (doorwayEdge)
      const stairTileW = tileToWorld(plan, doorwayEdge.x, doorwayEdge.z);
      const stairs = cloneMesh(stairsSrc);
      stairs.name = "prop_stairs_down";
      // Top step flush with south floor edge (z = stairTileW.z + TILE/2, y = 0), descending DOWN toward north!
      stairs.rotation.y = Math.PI;
      stairs.position.set(stairTileW.x, -4.0, stairTileW.z);
      stairs.updateMatrixWorld(true);
      const sb = new THREE.Box3().setFromObject(stairs);
      const centerX = (sb.min.x + sb.max.x) * 0.5;
      stairs.position.x += stairTileW.x - centerX;
      stairs.position.z += stairTileW.z + TILE / 2 - sb.max.z;
      freezeStatic(stairs);
      group.add(stairs);

      // Clone full wall_doorway.glb scene (preserves door hinge local transform!) at bottom of the steps
      const lowerDoorway = doorwayGltf.scene.clone(true);
      lowerDoorway.name = "dungeon_lower_doorway";
      lowerDoorway.position.set(stairTileW.x, -4.0, stairTileW.z - TILE / 2);
      lowerDoorway.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.material = convertToLambert(mesh.material, lambertCache, ownedMats);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      freezeStatic(lowerDoorway);
      group.add(lowerDoorway);

      // Sunken side walls lining the stairwell shaft so zero void shows beside the steps
      for (const side of [-1, 1] as const) {
        const shaftWall = cloneMesh(wallSrc);
        shaftWall.name = side < 0 ? "stair_shaft_wall_w" : "stair_shaft_wall_e";
        shaftWall.rotation.y = Math.PI / 2;
        shaftWall.position.set(stairTileW.x + side * (TILE / 2), -4.0, stairTileW.z);
        freezeStatic(shaftWall);
        group.add(shaftWall);
      }

      // Stone balustrade railings flanking the stair shaft so you can't slip off the sides
      addSolidProp(barrierHalfSrc, stairTileW.x - 2.15, stairTileW.z, Math.PI / 2, 0.35, 0.7, 1.7, "prop_stair_rail_l");
      addSolidProp(barrierHalfSrc, stairTileW.x + 2.15, stairTileW.z, Math.PI / 2, 0.35, 0.7, 1.7, "prop_stair_rail_r");
      pillarAt(stairTileW.x - 3.4, stairTileW.z + 0.4, Math.PI / 6);
      pillarAt(stairTileW.x + 3.4, stairTileW.z + 0.4, -Math.PI / 6);
      decorAt(candleSrc, stairTileW.x - 2.2, stairTileW.z + 2.1, 0, "prop_candles");
      decorAt(candleSrc, stairTileW.x + 2.2, stairTileW.z + 2.1, 0, "prop_candles");
    }
  }

  // ---- Corridor torches (staggered, only placed if a real wall exists on that side) ----
  for (const corridor of plan.corridors) {
    const length = Math.max(corridor.w, corridor.h);
    if (length < 2) continue;
    const horizontal = corridor.w >= corridor.h;
    const steps = Math.max(1, Math.floor(length / 3));
    for (let i = 0; i < steps; i++) {
      const t = steps === 1 ? 0.5 : i / (steps - 1);
      const side = i % 2 === 0 ? 0 : 1;
      const tx = Math.floor(horizontal ? corridor.x + (corridor.w - 1) * t : corridor.x);
      const tz = Math.floor(horizontal ? corridor.z : corridor.z + (corridor.h - 1) * t);
      if (isVoid(plan, tx, tz)) continue;
      const w = tileToWorld(plan, tx, tz);
      if (horizontal) {
        const wallZ = side === 0 ? tz - 1 : tz + 1;
        if (!isVoid(plan, tx, wallZ)) continue;
        const z = side === 0 ? w.z - TILE / 2 + 0.34 : w.z + TILE / 2 - 0.34;
        addWallTorch(w.x, 2.35, z, side === 0 ? 0 : Math.PI, torchIntensity * 0.85);
      } else {
        const wallX = side === 0 ? tx - 1 : tx + 1;
        if (!isVoid(plan, wallX, tz)) continue;
        const x = side === 0 ? w.x - TILE / 2 + 0.34 : w.x + TILE / 2 - 0.34;
        addWallTorch(x, 2.35, w.z, side === 0 ? Math.PI / 2 : -Math.PI / 2, torchIntensity * 0.85);
      }
    }
  }

  const torchLightPool: THREE.PointLight[] = [];
  for (let i = 0; i < 8; i++) {
    const poolLight = new THREE.PointLight(torchColor, 0, torchDistance, 1.7);
    torchLightPool.push(poolLight);
  }

  const setActiveTorchLights = (count: number) => {
    const clamped = Math.max(0, Math.min(torchLightPool.length, count));
    for (let i = 0; i < torchLightPool.length; i++) {
      const light = torchLightPool[i];
      if (i < clamped) {
        if (light.parent !== group) group.add(light);
      } else {
        light.intensity = 0;
        if (light.parent === group) group.remove(light);
      }
    }
  };
  setActiveTorchLights(maxTorchLights);

  const spawn = tileToWorld(plan, plan.spawn.x, plan.spawn.z);
  const stairsPos = tileToWorld(plan, plan.stairs.x, plan.stairs.z);

  return {
    group,
    colliders,
    torches,
    torchLightPool,
    spawnPos: new THREE.Vector3(spawn.x, 0, spawn.z),
    stairsPos: new THREE.Vector3(stairsPos.x, 0, stairsPos.z),
    rooms: plan.rooms,
    plan,
    props,
    setActiveTorchLights,
    disposeOwned() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}
