import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { computeSpatialAudit, installDebugHook, type CameraPreset, type EnemyStateSnapshot } from "./debug/harness";
import { loadGLTF } from "./assets/loader";
import { generateDungeon, worldToTile, tileToWorld, isTownRoom } from "./dungeon/generator";
import type { DungeonPlan } from "./dungeon/generator";
import { buildDungeon, updateTorchFlicker, type BuiltDungeon, type PropRef } from "./dungeon/builder";
import { Player, type PlayerInput } from "./entities/player";
import { Enemy, ENEMY_ARCHETYPES, type EnemyKind } from "./entities/enemies";
import { Boss } from "./entities/boss";
import { SanctuaryNpc } from "./entities/npc";
import { FollowCamera } from "./camera/followCamera";
import { createHud, type Hud } from "./ui/hud";
import { createMinimap, type Minimap } from "./ui/minimap";
import { createSkillsHud, type SkillsHud } from "./ui/skills";
import { PlayerCombat, SKILL_SLOTS, segmentHitsCylinder } from "./combat/combat";
import {
  FloatingNumbers,
  TelegraphRing,
  ShockwaveRing,
  SparkleBurst,
  Projectile,
  SlashArc,
  RecallChannelVfx,
  ImpactBurstVfx,
  LightningArcVfx,
  BeamVfx,
  GroundZoneManager,
  SkyfallManager,
} from "./combat/vfx";
import { CursorAim, type AimTarget } from "./combat/aim";
import { DungeonAtmosphere } from "./vfx/atmosphere";
import { sfx } from "./combat/sfx";
import { WorldLoot } from "./entities/loot";
import { Inventory } from "./rpg/inventory";
import { rollLootDrop, rollKey, itemSellValue, upgradeGearItem, type LootItem } from "./rpg/loot";
import { allocateStat } from "./rpg/progression";
import { createPanels, type Panels } from "./ui/panels";
import { createNpcModal, type NpcModal, type ShopAction } from "./ui/npcModal";
import { createSkillbookModal, type SkillbookModal } from "./ui/skillbook";
import { createCustomCursor, type CustomCursor } from "./ui/cursor";
import { getClass, type ClassDef, type ClassId, type ClassSkillDef, type SkillSlotKey } from "./rpg/classes";
import { getFloor, GUARDIAN_KIND, MAX_FLOOR, type FloorTheme, type FloorId } from "./dungeon/floors";
import { createPortal, type Portal } from "./dungeon/portal";
import { BgmEngine, type BgmTrack } from "./audio/bgm";
import { createTitleScreen, type GraphicsQuality, type TitleScreen } from "./ui/title";
import { saveRun, loadRun, hasSavedRun, clearSavedRun } from "./rpg/save";
import {
  createFloorProgression,
  acceptQuest,
  recordKill,
  recordChambersExplored,
  recordTownNpcSpoken,
  recordPropSmashed,
  claimQuest,
  isDescentReady,
  descentLockReason,
  type FloorProgression,
  type QuestId,
} from "./rpg/quests";
import { createQuestTracker, type QuestTracker } from "./ui/questTracker";
import { createTouchControls, type TouchControls } from "./ui/touchControls";

type GameMode = "boot" | "title" | "playing" | "paused" | "gameover" | "victory";

const PRELOAD_ASSETS = [
  "assets/kaykit/dungeon/floor_tile_large.gltf.glb",
  "assets/kaykit/dungeon/wall.gltf.glb",
  "assets/kaykit/dungeon/wall_doorway.glb",
  "assets/kaykit/dungeon/stairs.gltf.glb",
  "assets/kaykit/dungeon/torch_mounted.gltf.glb",
  "assets/kaykit/dungeon/pillar_decorated.gltf.glb",
  "assets/kaykit/dungeon/barrel_large_decorated.gltf.glb",
  "assets/kaykit/dungeon/crates_stacked.gltf.glb",
  "assets/kaykit/dungeon/table_medium_decorated_A.gltf.glb",
  "assets/kaykit/dungeon/chest_gold.glb",
  "assets/kaykit/dungeon/chest.glb",
  "assets/kaykit/dungeon/shelf_small_candles.gltf.glb",
  "assets/kaykit/dungeon/keg_decorated.gltf.glb",
  "assets/kaykit/dungeon/chair.gltf.glb",
  "assets/kaykit/dungeon/rubble_half.gltf.glb",
  "assets/kaykit/dungeon/candle_triple.gltf.glb",
  "assets/kaykit/dungeon/sword_shield_gold.gltf.glb",
  "assets/kaykit/dungeon/bed_decorated.gltf.glb",
  "assets/kaykit/dungeon/shelf_large.gltf.glb",
  "assets/kaykit/dungeon/stool.gltf.glb",
  "assets/kaykit/adventurers/Rogue_Hooded.glb",
  "assets/kaykit/adventurers/Mage.glb",
  "assets/kaykit/skeletons/Skeleton_Minion.glb",
  "assets/kaykit/skeletons/Skeleton_Rogue.glb",
  "assets/kaykit/skeletons/Skeleton_Warrior.glb",
  "assets/kaykit/skeletons/Skeleton_Mage.glb",
];

const FLOOR_ENEMY_POOLS: Record<FloorId, [EnemyKind, number][]> = {
  1: [
    ["minion", 3],
    ["rogue", 2],
    ["green_blob", 2],
    ["spiky_blob", 1],
    ["mushnub", 1],
    ["ghost", 1],
  ],
  2: [
    ["warrior", 2],
    ["mage", 2],
    ["orc_skull", 2],
    ["ghost_skull", 2],
    ["mushnub", 1],
  ],
  3: [
    ["warrior", 2],
    ["mage", 2],
    ["orc_skull", 2],
    ["demon", 2],
    ["ghost_skull", 1],
  ],
  4: [
    ["warrior", 2],
    ["mage", 2],
    ["demon", 3],
    ["blue_demon", 3],
    ["mushroom_king", 1],
  ],
  5: [
    ["warrior", 2],
    ["mage", 2],
    ["demon", 3],
    ["blue_demon", 3],
    ["orc_skull", 1],
  ],
};

const HEAVY_SLAM_RADIUS: Partial<Record<EnemyKind, number>> = {
  mushroom_king: 2.7,
  demon: 2.7,
  orc_skull: 2.2,
  blue_demon: 2.3,
};

function pickEnemyKind(floorId: FloorId): EnemyKind {
  const pool = FLOOR_ENEMY_POOLS[floorId] ?? FLOOR_ENEMY_POOLS[1];
  const total = pool.reduce((s, [, w]) => s + w, 0);
  let roll = Math.random() * total;
  for (const [kind, w] of pool) {
    roll -= w;
    if (roll <= 0) return kind;
  }
  return pool[0][0];
}

interface TrackedProjectile {
  proj: Projectile;
  damage: number;
  crit: boolean;
  hostile: boolean;
  piercing?: boolean;
  hitIds?: Set<string>;
}

interface FloorState {
  floorId: FloorId;
  theme: FloorTheme;
  plan: DungeonPlan;
  dungeon: BuiltDungeon;
  minimap: Minimap;
  portal: Portal;
  returnPortal: Portal | null;
  returnPortalPos: THREE.Vector3 | null;
  npcs: SanctuaryNpc[];
  enemies: Enemy[];
  boss: Boss | null;
  rapierColliders: RAPIER.Collider[];
  guardianId: number | null;
  bountyEnemyId: number | null;
  guardianDefeated: boolean;
  keyCollected: boolean;
  bossDefeated: boolean;
  spokenTownNpcs: Set<string>;
  progression: FloorProgression;
}

const _playerPosVec = new THREE.Vector3();
const _projDir = new THREE.Vector3();
const _wallRayOrigin = { x: 0, y: 0, z: 0 };
const _wallRayDir = { x: 0, y: 0, z: 1 };
const _wallRay = new RAPIER.Ray(_wallRayOrigin, _wallRayDir);
const _aimTargets: AimTarget[] = [];

async function boot(): Promise<void> {
  await RAPIER.init();

  const root = document.getElementById("app")!;

  const loading = document.createElement("div");
  loading.style.cssText =
    "position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#101222;color:#f0d9a8;font-family:system-ui,sans-serif;letter-spacing:0.2em;text-transform:uppercase;font-size:13px;z-index:95;";
  loading.innerHTML = `
    <div>Unsurveyed: The First Descent</div>
    <div class="load-sub" style="font-size:11px;color:#b7a98c;letter-spacing:0.14em;">Preloading crypt assets… 0%</div>
    <div style="width:240px;height:6px;background:#241c30;border-radius:4px;overflow:hidden;border:1px solid #5a4630;">
      <div class="load-bar" style="width:0%;height:100%;background:linear-gradient(90deg,#c79a4a,#ffe4a8);transition:width 0.12s ease;"></div>
    </div>
  `;
  root.appendChild(loading);
  const loadSub = loading.querySelector<HTMLElement>(".load-sub")!;
  const loadBar = loading.querySelector<HTMLElement>(".load-bar")!;

  // Parallel startup asset preload to eliminate mid-run hitching
  let loadedCount = 0;
  await Promise.all(
    PRELOAD_ASSETS.map((url) =>
      loadGLTF(url)
        .catch(() => null)
        .finally(() => {
          loadedCount += 1;
          const pct = Math.round((loadedCount / PRELOAD_ASSETS.length) * 100);
          loadSub.textContent = `Preloading crypt assets… ${pct}%`;
          loadBar.style.width = `${pct}%`;
        })
    )
  );

  // Smooth fade-to-black floor transition curtain
  const fadeOverlay = document.createElement("div");
  fadeOverlay.style.cssText =
    "position:fixed;inset:0;background:#08060e;opacity:0;pointer-events:none;transition:opacity 0.35s ease;z-index:75;";
  root.appendChild(fadeOverlay);

  const GFX_STORAGE_KEY = "unsurveyed_gfx_v1";
  let savedQuality: GraphicsQuality | null = null;
  try {
    const raw = localStorage.getItem(GFX_STORAGE_KEY);
    if (raw === "low" || raw === "medium" || raw === "high") savedQuality = raw;
  } catch {
    // ignore storage failures
  }

  const renderer = new THREE.WebGLRenderer({
    antialias: savedQuality !== "low",
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101222);
  scene.fog = new THREE.FogExp2(0x121426, 0.021);

  const hemi = new THREE.HemisphereLight(0x7b8fd4, 0x241c2e, 0.95);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0x3b4a78, 0.52);
  scene.add(ambient);

  const dir = new THREE.DirectionalLight(0xb7c6f5, 1.55);
  dir.position.set(8, 16, 10);
  dir.shadow.camera.left = -13;
  dir.shadow.camera.right = 13;
  dir.shadow.camera.top = 13;
  dir.shadow.camera.bottom = -13;
  dir.shadow.camera.near = 1;
  dir.shadow.camera.far = 38;
  dir.shadow.bias = -0.0005;
  dir.shadow.normalBias = 0.03;
  scene.add(dir);
  scene.add(dir.target);

  if (!savedQuality) {
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "") : "";
      const isMobile =
        (window.matchMedia?.("(pointer: coarse)").matches ?? false) ||
        /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
      savedQuality =
        isMobile || /intel|uhd|hd graphics|swiftshader|llvmpipe|mesa/i.test(gpuName) ? "low" : "medium";
    } catch {
      savedQuality = "medium";
    }
  }

  let graphicsQuality: GraphicsQuality = savedQuality;
  let maxTorchLights = 4;
  let activeDungeon: BuiltDungeon | null = null;
  let enemyCullDist = 34;
  let onQualityChanged: ((q: GraphicsQuality) => void) | null = null;

  function applyGraphicsQuality(q: GraphicsQuality): void {
    graphicsQuality = q;
    let dpr = 1;
    let shadowSize = 1024;
    if (q === "low") {
      dpr = 1;
      renderer.shadowMap.enabled = false;
      dir.castShadow = false;
      maxTorchLights = 2;
      enemyCullDist = 26;
    } else if (q === "medium") {
      dpr = Math.min(window.devicePixelRatio, 1.25);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      dir.castShadow = true;
      shadowSize = 1024;
      maxTorchLights = 4;
      enemyCullDist = 34;
    } else {
      dpr = Math.min(window.devicePixelRatio, 1.75);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      dir.castShadow = true;
      shadowSize = 2048;
      maxTorchLights = 6;
      enemyCullDist = 42;
    }
    activeDungeon?.setActiveTorchLights(maxTorchLights);
    onQualityChanged?.(q);
    if (dir.shadow.mapSize.x !== shadowSize) {
      dir.shadow.mapSize.set(shadowSize, shadowSize);
      dir.shadow.map?.dispose();
      dir.shadow.map = null;
    }
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    try {
      localStorage.setItem(GFX_STORAGE_KEY, q);
    } catch {
      // ignore storage failures
    }
  }

  applyGraphicsQuality(graphicsQuality);

  const world = new RAPIER.World(new RAPIER.Vector3(0, 0, 0));
  const followCamera = new FollowCamera(window.innerWidth / window.innerHeight);
  followCamera.setPhysics(world, null);

  const bgm = new BgmEngine();
  const atmosphere = new DungeonAtmosphere(scene, 220);
  onQualityChanged = (q) => atmosphere.setQuality(q);
  atmosphere.setQuality(graphicsQuality);
  const cursorAim = new CursorAim(scene);
  let lockedTargetId: string | null = null;
  const floats = new FloatingNumbers(root);
  const telegraph = new TelegraphRing(scene);
  const shockwave = new ShockwaveRing(scene);
  const slashArc = new SlashArc(scene);
  const healSpark = new SparkleBurst(scene, 0x7dffb0, 0.7);
  const dodgeSpark = new SparkleBurst(scene, 0x9fe8ff, 0.55);
  const wallImpactSpark = new SparkleBurst(scene, 0xd8a8ff, 0.42);
  const recallVfx = new RecallChannelVfx(scene);
  const impactBurst = new ImpactBurstVfx(scene, 8);
  const lightningArcs = new LightningArcVfx(scene);
  const beamVfx = new BeamVfx(scene);
  const groundZones = new GroundZoneManager(scene);
  const skyfalls = new SkyfallManager(scene);

  // Channeled Recall cast bar HUD (centered above hotbar)
  const recallBarWrap = document.createElement("div");
  recallBarWrap.id = "hud-recall-bar";
  recallBarWrap.style.cssText =
    "position:fixed;left:50%;bottom:164px;transform:translateX(-50%);width:270px;background:rgba(12,10,20,0.88);border:1px solid rgba(110,203,255,0.65);border-radius:8px;padding:7px 10px;display:none;pointer-events:none;z-index:62;box-shadow:0 6px 22px rgba(0,0,0,0.6);font-family:system-ui,sans-serif;";
  const recallLabel = document.createElement("div");
  recallLabel.style.cssText =
    "display:flex;justify-content:space-between;font-size:11px;font-weight:700;letter-spacing:0.08em;color:#bdeeff;margin-bottom:5px;";
  const recallTrack = document.createElement("div");
  recallTrack.style.cssText =
    "height:7px;background:rgba(255,255,255,0.1);border-radius:4px;overflow:hidden;";
  const recallFill = document.createElement("div");
  recallFill.style.cssText =
    "height:100%;width:0%;background:linear-gradient(90deg,#4eb8ff,#b88cff);box-shadow:0 0 10px #6ecbff;transition:width 0.04s linear;";
  recallTrack.appendChild(recallFill);
  recallBarWrap.append(recallLabel, recallTrack);
  root.appendChild(recallBarWrap);

  const hud: Hud = createHud(root);
  const skillsHud: SkillsHud = createSkillsHud(root, {
    onActivate: (id) => {
      if (mode !== "playing" || npcModal.isOpen() || skillbook.isOpen() || floorState?.minimap.isFullMapOpen()) return;
      if (id === "melee") requestPrimary();
      else if (id === "cleave") doSkill1();
      else if (id === "bolt") doSkill2();
      else if (id === "heal") doSkill3();
      else if (id === "dodge") requestDodge();
      else if (id === "potion") doPotion();
      else if (id === "mana_potion") doManaPotion();
    },
    onHoldChange: (id, holding) => {
      if (id === "melee") primaryBtnHeld = holding;
    },
    onDragCamera: (dx, dy) => {
      if (mode === "playing" && !npcModal.isOpen() && !skillbook.isOpen() && !floorState?.minimap.isFullMapOpen()) {
        followCamera.orbit(dx, dy);
      }
    },
  });

  const panels: Panels = createPanels(root, {
    onAllocate: (stat) => {
      if (!combat) return false;
      const ok = allocateStat(combat.progression, combat.stats, stat);
      if (!ok) return false;
      combat.clampVitals();
      sfx.play("ui");
      return true;
    },
    onEquip: (id) => {
      if (!combat || !inventory) return;
      const prevMaxHp = combat.maxHp;
      inventory.equip(id);
      combat.setGear(inventory.statBonuses());
      combat.hp = Math.min(combat.maxHp, combat.hp + Math.max(0, combat.maxHp - prevMaxHp));
      sfx.play("ui");
    },
    onUnequip: (slot) => {
      if (!combat || !inventory) return;
      inventory.unequip(slot);
      combat.setGear(inventory.statBonuses());
      sfx.play("ui");
    },
  });

  const promptEl = document.createElement("div");
  promptEl.id = "hud-prompt";
  promptEl.style.cssText =
    "position:fixed;left:50%;bottom:96px;transform:translateX(-50%);padding:7px 18px;background:rgba(14,10,20,0.88);border:1px solid #8a6c3e;border-radius:6px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#f0d9a8;pointer-events:auto;cursor:pointer;touch-action:manipulation;z-index:60;display:none;font-family:system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,0.6);";
  promptEl.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (mode === "playing" && !npcModal.isOpen() && !skillbook.isOpen()) interact();
  });
  root.appendChild(promptEl);

  const questTracker: QuestTracker = createQuestTracker(root);
  const customCursor: CustomCursor = createCustomCursor(root);

  const buffPillEl = document.createElement("div");
  buffPillEl.id = "hud-buff-pills";
  buffPillEl.style.cssText =
    "position:fixed;right:18px;bottom:84px;display:none;gap:8px;align-items:center;pointer-events:none;z-index:55;font-family:system-ui,sans-serif;";
  root.appendChild(buffPillEl);

  if (!document.getElementById("hc-main-hud-responsive")) {
    const style = document.createElement("style");
    style.id = "hc-main-hud-responsive";
    style.textContent = `
      @media (max-width: 960px), (pointer: coarse) {
        #hud-prompt {
          bottom: calc(max(10px, env(safe-area-inset-bottom)) + 154px) !important;
          max-width: 84vw !important;
          font-size: 11px !important;
          padding: 6px 12px !important;
          text-align: center !important;
        }
        #hud-buff-pills {
          bottom: calc(max(10px, env(safe-area-inset-bottom)) + 168px) !important;
          right: max(10px, env(safe-area-inset-right)) !important;
        }
        #hud-recall-bar {
          bottom: calc(max(10px, env(safe-area-inset-bottom)) + 174px) !important;
          width: min(240px, 72vw) !important;
        }
      }
      @media (pointer: coarse) {
        #hud-prompt {
          display: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function showFullscreenBlockedHint(): void {
    if (player) {
      floats.spawn(player.pos, "Browser blocked fullscreen — try Add to Home Screen", "info");
    }
  }

  function requestGameFullscreen(): void {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (typeof el.requestFullscreen === "function") {
      try {
        Promise.resolve(el.requestFullscreen()).catch(() => {
          showFullscreenBlockedHint();
        });
      } catch {
        showFullscreenBlockedHint();
      }
      return;
    }
    if (typeof el.webkitRequestFullscreen === "function") {
      try {
        Promise.resolve(el.webkitRequestFullscreen()).catch(() => {
          showFullscreenBlockedHint();
        });
      } catch {
        showFullscreenBlockedHint();
      }
      return;
    }
    showFullscreenBlockedHint();
  }

  function toggleGameFullscreen(): void {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (doc.fullscreenElement) {
      doc.exitFullscreen?.().catch(() => {});
    } else if (doc.webkitFullscreenElement) {
      try {
        Promise.resolve(doc.webkitExitFullscreen?.()).catch(() => {});
      } catch {
        // Ignore webkit exit fullscreen errors
      }
    } else {
      requestGameFullscreen();
    }
  }

  const touchControls: TouchControls = createTouchControls(root, {
    onInteract: () => {
      if (mode === "playing" && !npcModal.isOpen() && !skillbook.isOpen()) interact();
    },
    onToggleInventory: () => {
      if (mode !== "playing" || npcModal.isOpen()) return;
      panels.toggle("inventory");
      refreshPanels();
      sfx.play("ui");
    },
    onToggleCharacter: () => {
      if (mode !== "playing" || npcModal.isOpen()) return;
      panels.toggle("character");
      refreshPanels();
      sfx.play("ui");
    },
    onToggleSkillbook: () => {
      if (mode !== "playing" || npcModal.isOpen() || !currentClass || !combat || !activeSkills) return;
      skillbook.update(currentClass, combat.level, activeSkills);
      skillbook.toggle();
      sfx.play("ui");
    },
    onToggleQuests: () => {
      if (mode !== "playing" || npcModal.isOpen()) return;
      document.getElementById("hud-quests")?.classList.toggle("hc-mobile-open");
      sfx.play("ui");
    },
    onRecall: () => {
      if (mode === "playing" && !npcModal.isOpen() && !skillbook.isOpen()) recallToSanctuary();
    },
    onPause: () => {
      if (mode === "playing" || mode === "paused") togglePause();
    },
    onToggleFullscreen: () => toggleGameFullscreen(),
  });

  // ---- Mutable run state ----
  let mode: GameMode = "title";
  let currentClass: ClassDef | null = null;
  let combat: PlayerCombat | null = null;
  let inventory: Inventory | null = null;
  let player: Player | null = null;
  let floorState: FloorState | null = null;
  let projectiles: TrackedProjectile[] = [];
  let lootEntities: WorldLoot[] = [];
  let exploredRooms = new Set<number>();
  let playerDied = false;
  let potionCd = 0;
  let manaPotionCd = 0;
  const POTION_CD = 2.5;
  let comboStep = 0;
  let enemyIdCounter = 0;
  let runKills = 0;
  let runGold = 0;
  let floorsCleared = 0;
  let maxFloorReached: FloorId = 1;
  let tomesBought = 0;
  let activeSkills: Record<SkillSlotKey, ClassSkillDef> | null = null;
  let runStartTime = 0;
  let savedElapsedSec = 0;
  let victoryTriggered = false;
  let bossDeathTimer = -1;
  let pendingZoneBanner = "";
  let transitioningFloor = false;

  const keys = { forward: false, back: false, left: false, right: false };
  const input: PlayerInput = { forward: false, back: false, left: false, right: false, run: false };
  let primaryBtnHeld = false;
  let primaryKeyHeld = false;
  let bufferedDodgeT = 0;
  let bufferedPrimaryT = 0;
  const INPUT_BUFFER_SEC = 0.15;

  const runtimeErrors: string[] = [];
  window.addEventListener("error", (e) => runtimeErrors.push(e.message));
  window.addEventListener("unhandledrejection", (e) =>
    runtimeErrors.push(String(e.reason ?? "unhandledrejection"))
  );

  function buildShopGear(slot: "weapon" | "armor", floorId: FloorId): LootItem {
    const isEpic = Math.random() < 0.35 || floorId >= 4;
    const rarity = isEpic ? "epic" : "rare";
    const tier = floorId + (isEpic ? 2 : 1);
    const id = `shop_${slot}_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    if (slot === "weapon") {
      const byClass: Record<ClassId, string[]> = {
        knight: ["Runeforged Sword", "Abyssal Blade", "Templar Edge", "Aegis Saber", "Sovereign Blade"],
        mage: ["Arcane Staff", "Astral Scepter", "Void Staff", "Starweaver Rod", "Archmage Staff"],
        rogue: ["Shadow Crossbow", "Gale Crossbow", "Viper Crossbow", "Phantom Crossbow", "Sovereign Crossbow"],
        barbarian: ["Cryptbreaker Axe", "Bloodfury Axe", "Obsidian War Axe", "Titan Cleaver", "Sovereign Axe"],
      };
      const pool = byClass[currentClass?.id ?? "knight"];
      const name = `${isEpic ? "Mythic " : "Tempered "}${pool[(floorId - 1) % pool.length]}`;
      return {
        id,
        kind: "weapon",
        name,
        rarity,
        amount: 1,
        stats: { str: tier * 3, int: tier * 2, dex: tier * 2 },
        value: 95 + floorId * 35,
      };
    }
    const byClassArmor: Record<ClassId, string[]> = {
      knight: ["Warden Plate", "Catacomb Plate", "Sunsteel Cuirass", "Citadel Plate", "Aegis Cuirass"],
      mage: ["Apprentice Robe", "Starweaver Robe", "Obsidian Mantle", "Voidweaver Robe", "Astral Shroud Robe"],
      rogue: ["Scout Leather Vest", "Shadowguard Leather", "Drake-Scale Vest", "Nightstalker Tunic", "Phantom Vest"],
      barbarian: ["Ironhide Mail", "Warlord Mail", "Crimson Plate", "Titan Mail", "Sovereign Plate"],
    };
    const pool = byClassArmor[currentClass?.id ?? "knight"];
    const name = `${isEpic ? "Mythic " : "Tempered "}${pool[(floorId - 1) % pool.length]}`;
    return {
      id,
      kind: "armor",
      name,
      rarity,
      amount: 1,
      stats: { vit: tier * 4, dex: tier },
      value: 95 + floorId * 35,
    };
  }

  const skillbook: SkillbookModal = createSkillbookModal(root, (slot, skill) => {
    if (!activeSkills || !currentClass || !combat) return;
    activeSkills[slot] = skill;
    skillbook.update(currentClass, combat.level, activeSkills);
    sfx.play("ui");
    floats.spawn(player?.pos ?? new THREE.Vector3(), `EQUIPPED: ${skill.name.toUpperCase()}`, "info");
  });

  const npcModal: NpcModal = createNpcModal(root, {
    getGold: () => inventory?.gold ?? 0,
    getFloor: () => floorState?.floorId ?? 1,
    getProgression: () => floorState?.progression ?? null,
    getTomesBought: () => tomesBought,
    getSellableItems: () =>
      (inventory?.items ?? []).filter((i) => i.kind === "weapon" || i.kind === "armor"),
    getUpgradeableItems: () => {
      if (!inventory) return [];
      const out: Array<{ item: LootItem; equipped: boolean }> = [];
      if (inventory.weapon) out.push({ item: inventory.weapon, equipped: true });
      if (inventory.armor) out.push({ item: inventory.armor, equipped: true });
      for (const it of inventory.items) {
        if (it.kind === "weapon" || it.kind === "armor") out.push({ item: it, equipped: false });
      }
      return out;
    },
    onAcceptQuest: (id: QuestId) => {
      if (!floorState) return { ok: false, message: "No active floor." };
      const ok = acceptQuest(floorState.progression, id);
      if (!ok) return { ok: false, message: "Quest already accepted." };
      sfx.play("ui");
      const q = floorState.progression.quests[id];
      questTracker.update(floorState.progression, floorState.bossDefeated);
      return {
        ok: true,
        message:
          q.status === "completed"
            ? `Accepted & Ready to Claim: ${q.title}!`
            : `Accepted: ${q.title} - tracked on your HUD!`,
      };
    },
    onClaimQuest: (id: QuestId) => {
      if (!floorState || !inventory || !combat || !player) return { ok: false, message: "No active run." };
      const q = claimQuest(floorState.progression, id);
      if (!q) return { ok: false, message: "Quest is not completed yet." };
      inventory.gold += q.rewardGold;
      runGold += q.rewardGold;
      const { leveled, newLevel } = combat.gainXp(q.rewardXp);
      if (q.rewardPotions) inventory.potionsHp += q.rewardPotions;
      let extra = "";
      if (q.rewardGear) {
        const gear = buildShopGear(Math.random() < 0.5 ? "weapon" : "armor", floorState.floorId);
        inventory.add(gear);
        extra = ` + ${gear.name}`;
      }
      sfx.play("heal");
      hud.flashScreen("heal");
      healSpark.fire(player.pos.x, player.pos.z, 0xffd26a);
      if (leveled) {
        floats.spawn(player.pos, `LEVEL ${newLevel}!`, "info");
        hud.setBannerText(`Level ${newLevel} - 3 Stat Points (C)`);
      }
      if (isDescentReady(floorState.progression, floorState.bossDefeated)) {
        floorState.portal.setLocked(false);
      }
      questTracker.update(floorState.progression, floorState.bossDefeated);
      refreshPanels();
      return {
        ok: true,
        message: `Claimed +${q.rewardGold}g, +${q.rewardXp} XP${q.rewardPotions ? `, +${q.rewardPotions} Potions` : ""}${extra}!`,
      };
    },
    onSell: (itemId: string) => {
      if (!inventory) return { ok: false, message: "No active run." };
      const removed = inventory.remove(itemId);
      if (!removed) return { ok: false, message: "Item not found in bag." };
      const val = itemSellValue(removed);
      inventory.gold += val;
      runGold += val;
      sfx.play("ui");
      refreshPanels();
      return { ok: true, message: `Sold ${removed.name} for +${val}g.` };
    },
    onSellAllCommon: () => {
      if (!inventory) return { ok: false, message: "No active run." };
      const commons = inventory.items.filter(
        (i) => i.rarity === "common" && (i.kind === "weapon" || i.kind === "armor")
      );
      if (commons.length === 0) return { ok: false, message: "No Common gear in bag." };
      let total = 0;
      for (const it of commons) {
        inventory.remove(it.id);
        total += itemSellValue(it);
      }
      inventory.gold += total;
      runGold += total;
      sfx.play("ui");
      refreshPanels();
      return { ok: true, message: `Sold ${commons.length} Common item(s) for +${total}g.` };
    },
    onBuy: (action: ShopAction) => {
      if (!inventory || !combat || !player) return { ok: false, message: "No active run." };
      if (inventory.gold < action.cost) return { ok: false, message: "Not enough gold!" };
      inventory.gold -= action.cost;
      sfx.play("ui");

      if (action.kind === "potion_hp") {
        inventory.potionsHp += 1;
        refreshPanels();
        return { ok: true, message: "Bought 1 Health Potion." };
      }
      if (action.kind === "potion_mp") {
        inventory.potionsMp += 1;
        refreshPanels();
        return { ok: true, message: "Bought 1 Mana Elixir." };
      }
      if (action.kind === "rest") {
        combat.hp = combat.maxHp;
        combat.mp = combat.maxMp;
        hud.flashScreen("heal");
        sfx.play("heal");
        refreshPanels();
        return { ok: true, message: "Rested by the Amber Flagon hearth - HP & MP 100% restored!" };
      }
      if (action.kind === "upgrade_item") {
        const target =
          (inventory.weapon?.id === action.itemId ? inventory.weapon : null) ??
          (inventory.armor?.id === action.itemId ? inventory.armor : null) ??
          inventory.items.find((i) => i.id === action.itemId) ??
          null;
        if (!target) {
          inventory.gold += action.cost;
          return { ok: false, message: "Selected item not found." };
        }
        const prevMaxHp = combat.maxHp;
        const nextLv = upgradeGearItem(target);
        combat.setGear(inventory.statBonuses());
        combat.hp = Math.min(combat.maxHp, combat.hp + Math.max(0, combat.maxHp - prevMaxHp));
        combat.clampVitals();
        hud.flashScreen("heal");
        sfx.play("heal");
        healSpark.fire(player.pos.x, player.pos.z, 0xff8c3a);
        refreshPanels();
        return { ok: true, message: `Tempered ${target.name} (+${nextLv})!` };
      }
      if (action.kind === "tome") {
        tomesBought += 1;
        combat.stats[action.stat] += 1;
        if (action.stat === "vit") combat.baseMaxHp += 6;
        if (action.stat === "int") combat.baseMaxMp += 4;
        combat.clampVitals();
        hud.flashScreen("heal");
        sfx.play("heal");
        refreshPanels();
        return { ok: true, message: `Permanent +1 ${action.stat.toUpperCase()} gained!` };
      }
      const gear = buildShopGear(action.slot, floorState?.floorId ?? 1);
      inventory.add(gear);
      refreshPanels();
      return { ok: true, message: `Purchased ${gear.name} - equip it in Inventory (I)!` };
    },
  });

  function persistCurrentRun(): boolean {
    if (!currentClass || !combat || !inventory || !floorState) return false;
    return saveRun({
      version: 1,
      savedAt: Date.now(),
      classId: currentClass.id,
      floorId: floorState.floorId,
      level: combat.level,
      xp: combat.xp,
      xpNext: combat.xpNext,
      statPoints: combat.statPoints,
      stats: { ...combat.stats },
      hp: combat.hp,
      mp: combat.mp,
      gold: inventory.gold,
      potionsHp: inventory.potionsHp,
      potionsMp: inventory.potionsMp,
      weapon: inventory.weapon,
      armor: inventory.armor,
      items: [...inventory.items],
      runKills,
      runGold,
      floorsCleared,
      elapsedSec: savedElapsedSec + (performance.now() - runStartTime) / 1000,
      tomesBought,
      activeSkillVariants: activeSkills
        ? {
            melee: activeSkills.melee.variantId,
            cleave: activeSkills.cleave.variantId,
            bolt: activeSkills.bolt.variantId,
            heal: activeSkills.heal.variantId,
          }
        : undefined,
      maxFloorReached,
    });
  }

  const title: TitleScreen = createTitleScreen(root, {
    onStart: (classId) => void startRun(classId),
    onContinue: () => void continueSavedRun(),
    onSave: () => persistCurrentRun(),
    onResume: () => togglePause(false),
    onQuitToTitle: () => quitToTitle(),
    onToggleFullscreen: () => toggleGameFullscreen(),
    initialQuality: graphicsQuality,
    onCycleQuality: () => {
      const order: GraphicsQuality[] = ["low", "medium", "high"];
      const next = order[(order.indexOf(graphicsQuality) + 1) % order.length];
      applyGraphicsQuality(next);
      return next;
    },
  });

  function panelData() {
    if (!combat || !inventory || !currentClass) {
      return {
        className: "Knight", level: 1, xp: 0, xpNext: 1, statPoints: 0,
        hp: 100, maxHp: 100, mp: 50, maxMp: 50, gold: 0, potionsHp: 0, potionsMp: 0,
        stats: { str: 18, int: 14, dex: 16, vit: 18 }, gear: {}, weapon: null, armor: null, items: [],
      };
    }
    return {
      className: currentClass.name,
      level: combat.level,
      xp: combat.xp,
      xpNext: combat.xpNext,
      statPoints: combat.statPoints,
      hp: combat.hp,
      maxHp: combat.maxHp,
      mp: combat.mp,
      maxMp: combat.maxMp,
      gold: inventory.gold,
      potionsHp: inventory.potionsHp,
      potionsMp: inventory.potionsMp,
      stats: combat.stats,
      gear: inventory.statBonuses(),
      weapon: inventory.weapon,
      armor: inventory.armor,
      items: inventory.items,
    };
  }

  function refreshPanels(): void {
    panels.refresh(panelData());
  }

  function spawnLootDrop(item: LootItem, x: number, z: number): void {
    const pos = new THREE.Vector3(x + (Math.random() - 0.5) * 0.9, 0, z + (Math.random() - 0.5) * 0.9);
    lootEntities.push(new WorldLoot(scene, item, pos));
  }

  function openLootSource(source: "enemy" | "barrel" | "crate" | "chest", x: number, z: number): void {
    const drops = rollLootDrop(Math.random, source);
    for (const item of drops) spawnLootDrop(item, x, z);
  }

  function applyTheme(theme: FloorTheme): void {
    scene.background = new THREE.Color(theme.sky);
    scene.fog = new THREE.FogExp2(theme.fog.color, theme.fog.density);
    ambient.color.setHex(theme.ambient.color);
    ambient.intensity = theme.ambient.intensity;
    hemi.color.setHex(theme.hemi.sky);
    hemi.groundColor.setHex(theme.hemi.ground);
    hemi.intensity = theme.hemi.intensity;
    dir.color.setHex(theme.dir.color);
    dir.intensity = theme.dir.intensity;
    atmosphere.setColor(theme.particleColor);
  }

  function desiredBgmTrack(fs: FloorState, inStartRoom: boolean): BgmTrack {
    if (fs.floorId === 1 && inStartRoom) return "town1";
    if (fs.floorId === 4 && inStartRoom) return "town4";
    if (fs.floorId === 5) return "boss";
    if (fs.floorId === 3 && fs.boss?.alive && fs.boss.state !== "idle") return "boss";
    if (fs.floorId === 1) return "floor1";
    if (fs.floorId === 2) return "floor2";
    if (fs.floorId === 3) return "floor3";
    return "floor4";
  }

  let lastBgmTrack: BgmTrack = "none";

  function syncBgm(fs: FloorState, inStartRoom: boolean): void {
    const next = desiredBgmTrack(fs, inStartRoom);
    if (next !== lastBgmTrack) {
      lastBgmTrack = next;
      bgm.play(next);
    }
  }

  function makeColliders(dungeon: BuiltDungeon): RAPIER.Collider[] {
    return dungeon.colliders.map((c) =>
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(c.halfExtents.x, c.halfExtents.y, c.halfExtents.z)
          .setTranslation(c.position.x, c.position.y, c.position.z)
          .setFriction(0)
          .setRestitution(0)
      )
    );
  }

  function disposeFloor(fs: FloorState): void {
    lockedTargetId = null;
    hud.setTarget(null);
    cancelRecall();
    groundZones.dispose();
    skyfalls.dispose();
    lightningArcs.dispose();
    beamVfx.dispose();
    for (const n of fs.npcs) n.dispose();
    fs.npcs = [];
    for (const e of fs.enemies) e.dispose();
    fs.enemies = [];
    if (fs.boss) {
      fs.boss.dispose();
      fs.boss = null;
    }
    for (const l of lootEntities) l.dispose();
    lootEntities = [];
    for (const tp of projectiles) tp.proj.kill();
    projectiles = [];
    fs.portal.dispose();
    fs.returnPortal?.dispose();
    for (const c of fs.rapierColliders) {
      if (c) world.removeCollider(c, true);
    }
    fs.rapierColliders = [];
    if (activeDungeon === fs.dungeon) activeDungeon = null;
    fs.dungeon.disposeOwned();
    scene.remove(fs.dungeon.group);
    fs.minimap.dispose();
  }

  function scaledArchetype(kind: EnemyKind, theme: FloorTheme, elite = false) {
    const base = ENEMY_ARCHETYPES[kind];
    const multHp = theme.hpMult * 1.55 * (elite ? 3.2 : 1.0);
    const multDmg = theme.dmgMult * 2.7 * (elite ? 1.45 : 1.0);
    return {
      ...base,
      label: elite ? `Guardian - ${base.label}` : base.label,
      hp: Math.round(base.hp * multHp),
      damage: Math.round(base.damage * multDmg),
      xpValue: Math.round(base.xpValue * theme.xpMult * (elite ? 2.6 : 1.0)),
    };
  }

  async function spawnEnemyAt(kind: EnemyKind, x: number, z: number, fs: FloorState, elite = false): Promise<Enemy | null> {
    if (!ENEMY_ARCHETYPES[kind]) return null;
    const arch = scaledArchetype(kind, fs.theme, elite);
    const enemy = await Enemy.create(enemyIdCounter++, arch, scene, root, { x, z });
    enemy.mesh.scale.multiplyScalar(fs.theme.enemyScale * (elite ? 1.18 : 1.0));
    fs.enemies.push(enemy);
    return enemy;
  }

  async function spawnEnemiesForFloor(fs: FloorState): Promise<void> {
    const theme = fs.theme;
    // Keep any peaceful mid-floor NPC chambers (Elder Mycelius F2, Don Pinchos F4) free of monsters!
    const hermitRoles = new Set(["mushroom_elder", "cactus_bandit"]);
    const peacefulRoomIds = new Set<number>();
    for (const n of fs.npcs) {
      if (!hermitRoles.has(n.spec.role)) continue;
      const found = fs.plan.rooms.find((r) => {
        const minX = (r.x - fs.plan.gridW / 2) * 4;
        const maxX = (r.x + r.w - fs.plan.gridW / 2) * 4;
        const minZ = (r.z - fs.plan.gridH / 2) * 4;
        const maxZ = (r.z + r.h - fs.plan.gridH / 2) * 4;
        return n.pos.x >= minX && n.pos.x <= maxX && n.pos.z >= minZ && n.pos.z <= maxZ;
      });
      if (found) peacefulRoomIds.add(found.id);
    }

    const combatRooms = fs.plan.rooms
      .filter((r) => (r.type === "combat" || r.type === "treasure") && !peacefulRoomIds.has(r.id))
      .sort((a, b) => {
        const ac = tileToWorld(fs.plan, a.x + a.w / 2, a.z + a.h / 2);
        const bc = tileToWorld(fs.plan, b.x + b.w / 2, b.z + b.h / 2);
        const da = Math.hypot(ac.x - fs.dungeon.spawnPos.x, ac.z - fs.dungeon.spawnPos.z);
        const db = Math.hypot(bc.x - fs.dungeon.spawnPos.x, bc.z - fs.dungeon.spawnPos.z);
        return da - db;
      });
    const guardianRoom =
      theme.bossKind === "none" && combatRooms.length > 0
        ? combatRooms[combatRooms.length - 1]
        : null;
    const bountyRoom =
      combatRooms.length >= 2
        ? combatRooms[Math.floor(combatRooms.length / 2)]
        : combatRooms[0] ?? null;

    for (const room of fs.plan.rooms) {
      if (isTownRoom(room.type) || room.type === "stairs" || peacefulRoomIds.has(room.id)) continue;

      if (guardianRoom && room.id === guardianRoom.id) {
        const guardianKind = GUARDIAN_KIND[fs.floorId];
        const center = tileToWorld(fs.plan, room.x + Math.floor(room.w / 2), room.z + Math.floor(room.h / 2));
        const guardian = await spawnEnemyAt(guardianKind, center.x, center.z, fs, true);
        if (guardian) fs.guardianId = guardian.id;
        for (let k = 0; k < 2; k++) {
          const escort = pickEnemyKind(fs.floorId);
          await spawnEnemyAt(escort, center.x + (k === 0 ? -2.2 : 2.2), center.z + 1.4, fs, false);
        }
        continue;
      }

      if (bountyRoom && room.id === bountyRoom.id && (!guardianRoom || bountyRoom.id !== guardianRoom.id)) {
        const bountyKind = GUARDIAN_KIND[fs.floorId];
        const center = tileToWorld(fs.plan, room.x + Math.floor(room.w / 2), room.z + Math.floor(room.h / 2));
        const bountyTarget = await spawnEnemyAt(bountyKind, center.x, center.z, fs, true);
        if (bountyTarget) {
          fs.bountyEnemyId = bountyTarget.id;
          bountyTarget.archetype.label = `Bounty - ${fs.progression.quests.bounty_elite.targetName ?? "Elite"}`;
          bountyTarget.mesh.scale.multiplyScalar(1.08);
        }
        for (let k = 0; k < 2; k++) {
          const escort = pickEnemyKind(fs.floorId);
          await spawnEnemyAt(escort, center.x + (k === 0 ? -2.4 : 2.4), center.z - 1.4, fs, false);
        }
        continue;
      }

      const count = room.type === "treasure" ? 3 : 3 + (fs.floorId >= 3 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const kind = pickEnemyKind(fs.floorId);
        const tx = room.x + 1 + Math.random() * Math.max(0.5, room.w - 2);
        const tz = room.z + 1 + Math.random() * Math.max(0.5, room.h - 2);
        const pos = tileToWorld(fs.plan, tx, tz);
        if (Math.hypot(pos.x - fs.dungeon.spawnPos.x, pos.z - fs.dungeon.spawnPos.z) < 6.5) continue;
        await spawnEnemyAt(kind, pos.x, pos.z, fs, false);
      }
    }
  }

  async function loadFloor(floorId: FloorId): Promise<void> {
    const theme = getFloor(floorId);
    if (floorState) disposeFloor(floorState);

    npcModal.close();
    playerDied = false;
    victoryTriggered = false;
    bossDeathTimer = -1;
    exploredRooms = new Set<number>();

    applyTheme(theme);

    const isTown = floorId === 1 || floorId === 4;
    const plan = generateDungeon(theme.seed, isTown);
    const dungeon = await buildDungeon(scene, plan, theme, maxTorchLights);
    activeDungeon = dungeon;
    const minimap = createMinimap(root, plan);
    const portal = createPortal(scene, new THREE.Vector3(dungeon.stairsPos.x, 0, dungeon.stairsPos.z), theme.portal);
    const rapierColliders = makeColliders(dungeon);

    if (player) {
      player.resetTo(dungeon.spawnPos.x, dungeon.spawnPos.z);
      followCamera.setPhysics(world, player.physicsCollider);
      followCamera.reset();
      followCamera.snapToTarget(player.pos);
    }

    // Spawn 5 Town NPCs across the 4-room Refuge Town (Floors 1 & 4), or 2 camp NPCs on Floors 2, 3, 5
    const npcs: SanctuaryNpc[] = [];
    const roomWorld = (r: { x: number; z: number; w: number; h: number }) => {
      const minX = (r.x - plan.gridW / 2) * 4;
      const maxX = (r.x + r.w - plan.gridW / 2) * 4;
      const minZ = (r.z - plan.gridH / 2) * 4;
      const maxZ = (r.z + r.h - plan.gridH / 2) * 4;
      return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
    };

    const startRoom = plan.rooms.find((r) => r.type === "start")!;
    const tavernRoom = plan.rooms.find((r) => r.type === "town_tavern");
    const marketRoom = plan.rooms.find((r) => r.type === "town_market");
    const barracksRoom = plan.rooms.find((r) => r.type === "town_barracks");

    if (isTown && tavernRoom && marketRoom && barracksRoom) {
      const sq = roomWorld(startRoom);
      const tav = roomWorld(tavernRoom);
      const mkt = roomWorld(marketRoom);
      const bar = roomWorld(barracksRoom);
      const lyra = await SanctuaryNpc.create("lore", scene, root, { x: sq.minX + 3.8, z: sq.minZ + 3.0 });
      const bram = await SanctuaryNpc.create("innkeeper", scene, root, { x: tav.cx + 2.4, z: tav.minZ + 3.6 });
      const vaelen = await SanctuaryNpc.create("merchant", scene, root, { x: mkt.minX + 4.4, z: mkt.minZ + 4.1 });
      const orin = await SanctuaryNpc.create("blacksmith", scene, root, { x: mkt.maxX - 3.8, z: mkt.minZ + 5.6 });
      const thorne = await SanctuaryNpc.create("guard", scene, root, { x: bar.cx, z: bar.cz });
      npcs.push(lyra, bram, vaelen, orin, thorne);
      if (floorId === 4) {
        const midRooms = plan.rooms.filter((r) => !isTownRoom(r.type) && r.type !== "stairs");
        const chosen =
          midRooms.find((r) => r.type === "treasure") ??
          midRooms[Math.floor(midRooms.length / 2)];
        if (chosen) {
          const rm = roomWorld(chosen);
          const pinchos = await SanctuaryNpc.create("cactus_bandit", scene, root, {
            x: rm.cx - 3.2,
            z: rm.cz - 0.8,
          });
          npcs.push(pinchos);
        }
      }
      for (const r of plan.rooms) {
        if (isTownRoom(r.type)) exploredRooms.add(r.id);
      }
    } else {
      const merchant = await SanctuaryNpc.create("merchant", scene, root, {
        x: dungeon.spawnPos.x - 2.9,
        z: dungeon.spawnPos.z - 2.3,
      });
      npcs.push(merchant);

      if (floorId === 2) {
        const midRooms = plan.rooms.filter((r) => r.type !== "start" && r.type !== "stairs");
        const chosen =
          midRooms.find((r) => r.type === "treasure") ??
          midRooms[Math.floor(midRooms.length / 2)];
        if (chosen) {
          const rm = roomWorld(chosen);
          // Place Elder Mycelius beside the center shrine so both are easy to interact with independently
          const elder = await SanctuaryNpc.create("mushroom_elder", scene, root, {
            x: rm.cx - 3.2,
            z: rm.cz - 0.8,
          });
          npcs.push(elder);
        }
      } else if (floorId === 3) {
        const kage = await SanctuaryNpc.create("ninja_hermit", scene, root, {
          x: dungeon.spawnPos.x + 2.9,
          z: dungeon.spawnPos.z - 2.3,
        });
        npcs.push(kage);
      } else if (floorId === 5) {
        const cluck = await SanctuaryNpc.create("chicken_knight", scene, root, {
          x: dungeon.spawnPos.x + 2.9,
          z: dungeon.spawnPos.z - 2.3,
        });
        npcs.push(cluck);
      }

      exploredRooms.add(startRoom.id);
    }

    const progression = createFloorProgression(floorId, theme.bossKind !== "none");
    if (floorId > maxFloorReached) maxFloorReached = floorId;
    const alreadyCleared = floorId < maxFloorReached;
    portal.setLocked(!alreadyCleared);

    // Return / Ascend Waystone Portal on Floors 2–5 so players can travel back up to town anytime!
    let returnPortal: Portal | null = null;
    let returnPortalPos: THREE.Vector3 | null = null;
    if (floorId > 1) {
      returnPortalPos = new THREE.Vector3(
        dungeon.spawnPos.x,
        0,
        isTown ? dungeon.spawnPos.z + 3.8 : dungeon.spawnPos.z - 3.6
      );
      returnPortal = createPortal(scene, returnPortalPos, 0x6ecbff);
      returnPortal.setLocked(false);
    }

    const fs: FloorState = {
      floorId,
      theme,
      plan,
      dungeon,
      minimap,
      portal,
      returnPortal,
      returnPortalPos,
      npcs,
      enemies: [],
      boss: null,
      rapierColliders,
      guardianId: null,
      bountyEnemyId: null,
      guardianDefeated: false,
      keyCollected: alreadyCleared,
      bossDefeated: false,
      spokenTownNpcs: new Set(),
      progression,
    };
    floorState = fs;
    questTracker.setVisible(true);
    questTracker.update(progression, false);

    await spawnEnemiesForFloor(fs);

    if (theme.bossKind !== "none") {
      const stairsRoom = plan.rooms.find((r) => r.type === "stairs");
      const bossWorld = stairsRoom
        ? tileToWorld(plan, stairsRoom.x + Math.floor(stairsRoom.w / 2), stairsRoom.z + Math.floor(stairsRoom.h / 2))
        : { x: dungeon.stairsPos.x, z: dungeon.stairsPos.z + 2 };
      const boss = await Boss.create(scene, root, bossWorld, theme.bossKind);
      fs.boss = boss;
      portal.setLocked(true);
    }

    hud.setBannerText(theme.zoneBanner);
    pendingZoneBanner = theme.zoneBanner;
    lastBgmTrack = "none";
    syncBgm(fs, true);
  }

  async function descendToNextFloor(): Promise<void> {
    if (!floorState || transitioningFloor) return;
    if (floorState.floorId === MAX_FLOOR) {
      if (floorState.bossDefeated) showVictory();
      return;
    }
    const unlocked =
      floorState.floorId < maxFloorReached || isDescentReady(floorState.progression, floorState.bossDefeated);
    if (!unlocked) {
      const msg = descentLockReason(floorState.progression, floorState.bossDefeated);
      floats.spawn(player!.pos, msg, "info");
      sfx.play("ui");
      return;
    }
    transitioningFloor = true;
    floorsCleared = Math.max(floorsCleared, floorState.floorId);
    sfx.play("ui");
    fadeOverlay.style.opacity = "1";
    await new Promise((r) => setTimeout(r, 340));
    const nextFloor = Math.min(MAX_FLOOR, floorState.floorId + 1) as FloorId;
    await loadFloor(nextFloor);
    persistCurrentRun();
    fadeOverlay.style.opacity = "0";
    transitioningFloor = false;
  }

  async function ascendToPrevFloor(): Promise<void> {
    if (!floorState || transitioningFloor || floorState.floorId <= 1) return;
    transitioningFloor = true;
    sfx.play("ui");
    fadeOverlay.style.opacity = "1";
    await new Promise((r) => setTimeout(r, 340));
    const prevFloor = Math.max(1, floorState.floorId - 1) as FloorId;
    await loadFloor(prevFloor);
    persistCurrentRun();
    fadeOverlay.style.opacity = "0";
    transitioningFloor = false;
  }

  const RECALL_DURATION = 2.5;
  let recallChanneling = false;
  let recallElapsed = 0;

  function cancelRecall(reason?: string): void {
    if (!recallChanneling) return;
    recallChanneling = false;
    recallElapsed = 0;
    recallBarWrap.style.display = "none";
    recallVfx.update(0, false, 0, 0, 0);
    if (reason && player) {
      floats.spawn(player.pos, reason, "info");
    }
  }

  function completeRecall(): void {
    if (!floorState || !player) return;
    const sp = floorState.dungeon.spawnPos;
    recallChanneling = false;
    recallElapsed = 0;
    recallBarWrap.style.display = "none";
    recallVfx.update(0, false, 0, 0, 0);

    shockwave.fire(player.pos.x, player.pos.z, 2.8, 0x6ecbff);
    player.resetTo(sp.x, sp.z);
    followCamera.snapToTarget(player.pos);
    shockwave.fire(sp.x, sp.z, 2.6, 0x9be2ff);
    healSpark.fire(sp.x, 0.8, sp.z);
    sfx.play("heal");
    floats.spawn(player.pos, "RECALLED TO SANCTUARY", "info");
    hud.setBannerText(
      floorState.floorId === 1
        ? "Recalled to Lanternhearth Town"
        : floorState.floorId === 4
          ? "Recalled to Deepwatch Outpost"
          : `Recalled to Floor ${floorState.floorId} Camp`
    );
  }

  function recallToSanctuary(): void {
    if (!floorState || !player || playerDied || mode !== "playing") return;
    if (recallChanneling) {
      cancelRecall("RECALL CANCELED");
      return;
    }
    const sp = floorState.dungeon.spawnPos;
    if (Math.hypot(player.pos.x - sp.x, player.pos.z - sp.z) < 6) {
      floats.spawn(player.pos, "Already in Sanctuary", "info");
      return;
    }
    recallChanneling = true;
    recallElapsed = 0;
    recallBarWrap.style.display = "block";
    recallFill.style.width = "0%";
    recallLabel.innerHTML = `<span>RECALLING…</span><span>${RECALL_DURATION.toFixed(1)}s</span>`;
    player.playOneShot("Spellcast_Raise", 0.9);
    sfx.play("cast");
    floats.spawn(player.pos, "CHANNELING RECALL…", "info");
  }

  // ---- Run lifecycle ----
  async function startRun(classId: ClassId | string): Promise<void> {
    const classDef = getClass(classId as ClassId);
    currentClass = classDef;

    if (floorState) {
      disposeFloor(floorState);
      floorState = null;
    }
    if (player) {
      player.dispose();
      player = null;
    }

    runKills = 0;
    runGold = 0;
    floorsCleared = 0;
    maxFloorReached = 1;
    tomesBought = 0;
    activeSkills = { ...classDef.skills };
    savedElapsedSec = 0;
    runStartTime = performance.now();
    victoryTriggered = false;
    playerDied = false;
    potionCd = 0;
    manaPotionCd = 0;
    lootEntities = [];

    combat = new PlayerCombat();
    combat.stats = { ...classDef.stats };
    combat.primaryStat = classDef.id === "mage" ? "int" : classDef.id === "rogue" ? "dex" : "str";
    combat.hp = combat.maxHp;
    combat.mp = combat.maxMp;

    inventory = new Inventory();
    inventory.potionsHp = classDef.startHpPotions;
    inventory.potionsMp = classDef.startMpPotions;

    player = await Player.create(world, scene, { x: 0, z: 0 }, classDef);
    followCamera.setPhysics(world, player.physicsCollider);

    title.hide();
    title.hidePause();
    title.hideGameOver();
    title.hideVictory();

    mode = "playing";
    bgm.unlock();

    await loadFloor(1);
    refreshPanels();
  }

  async function continueSavedRun(): Promise<void> {
    const saved = loadRun();
    if (!saved) return;
    await startRun(saved.classId);
    if (!combat || !inventory) return;
    combat.progression.level = saved.level;
    combat.progression.xp = saved.xp;
    combat.progression.xpNext = saved.xpNext;
    combat.progression.statPoints = saved.statPoints;
    combat.stats = { ...saved.stats };
    tomesBought = saved.tomesBought ?? 0;
    maxFloorReached = saved.maxFloorReached ?? saved.floorId;
    combat.baseMaxHp = 100 + (saved.level - 1) * 12;
    combat.baseMaxMp = 50 + (saved.level - 1) * 6;
    if (currentClass && activeSkills && saved.activeSkillVariants) {
      for (const slot of ["melee", "cleave", "bolt", "heal"] as SkillSlotKey[]) {
        const vid = saved.activeSkillVariants[slot];
        const found = currentClass.skillBook[slot].find((s) => s.variantId === vid);
        if (found && saved.level >= found.unlockLevel) {
          activeSkills[slot] = found;
        }
      }
    }
    inventory.gold = saved.gold;
    inventory.potionsHp = saved.potionsHp;
    inventory.potionsMp = saved.potionsMp;
    inventory.weapon = saved.weapon;
    inventory.armor = saved.armor;
    inventory.items = [...saved.items];
    combat.setGear(inventory.statBonuses());
    combat.hp = Math.min(combat.maxHp, Math.max(20, saved.hp));
    combat.mp = Math.min(combat.maxMp, saved.mp);
    runKills = saved.runKills;
    runGold = saved.runGold;
    floorsCleared = saved.floorsCleared;
    savedElapsedSec = saved.elapsedSec;
    runStartTime = performance.now();

    if (saved.floorId !== 1) {
      await loadFloor(saved.floorId);
    }
    refreshPanels();
  }

  function quitToTitle(): void {
    npcModal.close();
    if (floorState) {
      disposeFloor(floorState);
      floorState = null;
    }
    if (player) {
      player.dispose();
      player = null;
    }
    followCamera.setPhysics(world, null);
    cursorAim.clearPointer();
    combat = null;
    inventory = null;
    currentClass = null;
    mode = "title";
    playerDied = false;
    promptEl.style.display = "none";
    questTracker.setVisible(false);
    lastBgmTrack = "title";
    bgm.play("title");
    title.show(hasSavedRun());
  }

  function togglePause(force?: boolean): void {
    if (mode !== "playing" && mode !== "paused") return;
    const next = force !== undefined ? force : mode === "playing";
    if (next) {
      mode = "paused";
      title.showPause();
      lastBgmTrack = "none";
      bgm.play("none");
    } else {
      mode = "playing";
      title.hidePause();
      lastBgmTrack = "none";
      if (floorState && player) {
        const t = worldToTile(floorState.plan, player.pos.x, player.pos.z);
        const r0 = floorState.plan.rooms[0];
        const inStart = !!t && !!r0 && t.x >= r0.x && t.x < r0.x + r0.w && t.z >= r0.z && t.z < r0.z + r0.h;
        syncBgm(floorState, inStart);
      }
    }
  }

  function showGameOver(): void {
    npcModal.close();
    mode = "gameover";
    title.showGameOver();
    lastBgmTrack = "none";
    bgm.play("none");
  }

  function showVictory(): void {
    if (victoryTriggered) return;
    victoryTriggered = true;
    npcModal.close();
    clearSavedRun();
    floorsCleared = MAX_FLOOR;
    mode = "victory";
    const timeSec = savedElapsedSec + (performance.now() - runStartTime) / 1000;
    title.showVictory({
      floorsCleared,
      kills: runKills,
      gold: runGold,
      level: combat?.level ?? 1,
      timeSec,
    });
    lastBgmTrack = "title";
    bgm.play("title");
  }

  // ---- Boss / Guardian / Enemy callbacks ----
  function onBossDeath(): void {
    if (!floorState) return;
    floorState.bossDefeated = true;
    floorState.portal.setLocked(false);
    runKills += 1;
    sfx.play("death");
    followCamera.addShake(0.65, 0.35);
    const boss = floorState.boss;
    if (boss) {
      const xp = boss.archetype.xpValue;
      if (combat) {
        const { leveled } = combat.gainXp(xp);
        if (leveled && player) {
          floats.spawn(player.pos, `LEVEL ${combat.level}!`, "info");
          sfx.play("heal");
        }
      }
      floats.spawn(boss.pos, `+${xp} XP`, "info");
      openLootSource("chest", boss.pos.x, boss.pos.z);
      openLootSource("chest", boss.pos.x + 1, boss.pos.z);
    }
    if (floorState.theme.bossKind === "sovereign") {
      hud.setBannerText("Malakor Vanquished - The Five Seals Hold!");
      bossDeathTimer = 2.4;
    } else {
      hud.setBannerText("Ignis Slain - Descent Portal Unlocked!");
    }
  }

  function onGuardianDeath(enemy: Enemy): void {
    if (!floorState) return;
    floorState.guardianDefeated = true;
    const key = rollKey();
    spawnLootDrop(key, enemy.pos.x, enemy.pos.z);
    floats.spawn(enemy.pos, "CRYPT KEY DROPPED!", "info");
    hud.setBannerText("Guardian Slain - Collect the Crypt Key!");
    sfx.play("heal");
  }

  function onEnemyDeath(enemy: Enemy): void {
    const xp = enemy.archetype.xpValue;
    const isGuardian = floorState?.guardianId === enemy.id;
    const isBounty = floorState?.bountyEnemyId === enemy.id;
    runKills += 1;
    if (floorState) {
      const wasReady = isDescentReady(floorState.progression, floorState.bossDefeated);
      recordKill(floorState.progression, isBounty, isGuardian);
      const nowReady = isDescentReady(floorState.progression, floorState.bossDefeated);
      if (!wasReady && nowReady) {
        floorState.portal.setLocked(false);
        hud.setBannerText("Descent Seal Broken - Exit Stairs Unlocked!");
        sfx.play("heal");
      }
      questTracker.update(floorState.progression, floorState.bossDefeated);
    }
    if (combat) {
      const { leveled, newLevel } = combat.gainXp(xp);
      floats.spawn(enemy.pos, `+${xp} XP`, "info");
      sfx.play("death");
      openLootSource(isBounty ? "chest" : "enemy", enemy.pos.x, enemy.pos.z);
      refreshPanels();
      if (isBounty && player) {
        floats.spawn(enemy.pos, "BOUNTY SLAIN!", "info");
        hud.setBannerText("Bounty Complete - Return to Captain Thorne!");
        sfx.play("heal");
      }
      if (leveled && player && currentClass) {
        floats.spawn(player.pos, `LEVEL ${newLevel}!`, "info");
        hud.flashScreen("heal");
        sfx.play("heal");
        const unlockedAny = Object.values(currentClass.skillBook)
          .flat()
          .some((s) => s.unlockLevel === newLevel);
        hud.setBannerText(
          unlockedAny
            ? `Level ${newLevel} - New Skill Unlocked (K) & 3 Stat Points (C)!`
            : `Level ${newLevel} - 3 Stat Points (C)`
        );
        if (activeSkills) skillbook.update(currentClass, newLevel, activeSkills);
        refreshPanels();
      }
    }
    if (isGuardian) onGuardianDeath(enemy);
  }

  // ---- Combat & Class-Unique Skills ----
  function faceTowards(tx: number, tz: number): void {
    if (!player) return;
    const dx = tx - player.pos.x;
    const dz = tz - player.pos.z;
    if (Math.hypot(dx, dz) < 1e-4) return;
    player.setFacing(Math.atan2(dx, dz));
  }

  function resolveTargetInfo(targetId: string | null): {
    id: string;
    pos: THREE.Vector3;
    name: string;
    icon: string;
    hp: number;
    maxHp: number;
    boss: boolean;
  } | null {
    if (!targetId || !floorState) return null;
    if (floorState.boss?.alive) {
      const bid = `boss_${floorState.boss.archetype.variant}`;
      if (targetId === bid) {
        return {
          id: bid,
          pos: floorState.boss.pos,
          name: floorState.boss.archetype.label,
          icon: `assets/ui/enemy_${floorState.boss.archetype.variant}.png`,
          hp: floorState.boss.hp,
          maxHp: floorState.boss.maxHp,
          boss: true,
        };
      }
    }
    for (const e of floorState.enemies) {
      if (!e.alive) continue;
      if (String(e.id) === targetId) {
        return {
          id: String(e.id),
          pos: e.pos,
          name: e.label,
          icon: `assets/ui/enemy_${e.archetype.kind}.png`,
          hp: e.hp,
          maxHp: e.maxHp,
          boss: false,
        };
      }
    }
    return null;
  }

  function cycleTabTarget(): void {
    if (!player || !floorState) return;
    const candidates: Array<{ id: string; dist: number }> = [];
    for (const e of floorState.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      if (d <= 26) candidates.push({ id: String(e.id), dist: d });
    }
    if (floorState.boss?.alive) {
      const b = floorState.boss;
      const d = Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z);
      if (d <= 34) candidates.push({ id: `boss_${b.archetype.variant}`, dist: d });
    }
    if (candidates.length === 0) {
      lockedTargetId = null;
      return;
    }
    candidates.sort((a, b) => a.dist - b.dist);
    const curIdx = lockedTargetId ? candidates.findIndex((c) => c.id === lockedTargetId) : -1;
    const next = candidates[(curIdx + 1) % candidates.length];
    lockedTargetId = next.id;
    sfx.play("ui");
  }

  function resolveAimPoint(maxAutoDist: number): { x: number; z: number } | null {
    if (!player || !floorState) return null;
    const lockMax = Math.max(maxAutoDist, 22);
    const locked = resolveTargetInfo(lockedTargetId);
    if (locked) {
      const d = Math.hypot(locked.pos.x - player.pos.x, locked.pos.z - player.pos.z);
      if (d <= lockMax) return { x: locked.pos.x, z: locked.pos.z };
    }
    if (cursorAim.hoveredTarget?.alive) {
      const ht = cursorAim.hoveredTarget;
      const d = Math.hypot(ht.pos.x - player.pos.x, ht.pos.z - player.pos.z);
      if (d <= lockMax) return { x: ht.pos.x, z: ht.pos.z };
    }
    const fx = Math.sin(player.yawRad);
    const fz = Math.cos(player.yawRad);
    let best: { x: number; z: number } | null = null;
    let bestD = maxAutoDist;
    for (const e of floorState.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - player.pos.x;
      const dz = e.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > bestD || d < 1e-4) continue;
      const dot = (fx * dx + fz * dz) / d;
      if (dot >= 0.72) {
        bestD = d;
        best = { x: e.pos.x, z: e.pos.z };
      }
    }
    if (floorState.boss?.alive) {
      const b = floorState.boss;
      const dx = b.pos.x - player.pos.x;
      const dz = b.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d <= bestD + 0.8 && d > 1e-4) {
        const dot = (fx * dx + fz * dz) / d;
        if (dot >= 0.65) best = { x: b.pos.x, z: b.pos.z };
      }
    }
    // Mobile soft auto-aim fallback: if no enemy is inside the forward cone, pick the nearest within 7m
    if (!best && touchControls.enabled) {
      let nearD = Math.min(maxAutoDist, 7.0);
      for (const e of floorState.enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
        if (d <= nearD && d > 1e-4) {
          nearD = d;
          best = { x: e.pos.x, z: e.pos.z };
        }
      }
      if (floorState.boss?.alive) {
        const b = floorState.boss;
        const d = Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z);
        if (d <= nearD + 0.8 && d > 1e-4) {
          best = { x: b.pos.x, z: b.pos.z };
        }
      }
    }
    return best;
  }

  function aimDirection(maxAutoDist: number): THREE.Vector3 {
    const aimPt = resolveAimPoint(maxAutoDist);
    if (aimPt && player) {
      _projDir.set(aimPt.x - player.pos.x, 0, aimPt.z - player.pos.z);
      if (_projDir.lengthSq() > 1e-4) return _projDir.normalize();
    }
    return _projDir.set(Math.sin(player!.yawRad), 0, Math.cos(player!.yawRad));
  }

  function firePlayerBolt(dirVec: THREE.Vector3, color: number, speed: number, dmgMult = 1.0, piercing = false): void {
    if (!player || !combat) return;
    const from = player.muzzleWorldPosition.clone();
    from.y = Math.max(0.85, from.y);
    const roll = combat.rollBolt();
    const proj = new Projectile(scene, from, dirVec, color, speed);
    projectiles.push({
      proj,
      damage: Math.max(1, Math.round(roll.damage * dmgMult)),
      crit: roll.crit,
      hostile: false,
      piercing,
      hitIds: piercing ? new Set<string>() : undefined,
    });
  }

  function hitRadiusAt(
    cx: number,
    cz: number,
    radius: number,
    dmgMult: number,
    heavy: boolean,
    useSpellScale = false,
    impactColor = 0xffd27a,
    pullStrength = 0
  ): number {
    if (!player || !floorState || !combat) return 0;
    let hits = 0;
    const centerVec = new THREE.Vector3(cx, 0, cz);
    for (const e of floorState.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - cx;
      const dz = e.pos.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      if (pullStrength > 0 && d > 0.7) {
        const pull = Math.min(d - 0.6, pullStrength);
        e.mesh.position.x -= (dx / d) * pull;
        e.mesh.position.z -= (dz / d) * pull;
      }
      const roll = useSpellScale ? combat.rollBolt() : combat.rollCleave();
      const dmg = Math.max(1, Math.round(roll.damage * dmgMult));
      const died = e.damage(dmg, centerVec, heavy);
      combat.registerHit();
      hits += 1;
      impactBurst.fire(e.pos.x, 0.9, e.pos.z, impactColor, roll.crit);
      floats.spawn(e.pos, `${dmg}`, roll.crit ? "crit" : useSpellScale ? "bolt" : "melee");
      sfx.play(roll.crit ? "crit" : "hit");
      combat.hitstop = Math.max(combat.hitstop, roll.crit ? 0.08 : 0.035);
      if (died) onEnemyDeath(e);
    }
    if (floorState.boss?.alive) {
      const b = floorState.boss;
      const d = Math.hypot(b.pos.x - cx, b.pos.z - cz);
      if (d <= radius + 0.65) {
        const roll = useSpellScale ? combat.rollBolt() : combat.rollCleave();
        const dmg = Math.max(1, Math.round(roll.damage * dmgMult));
        const died = b.damage(dmg, centerVec, heavy);
        hits += 1;
        impactBurst.fire(b.pos.x, 1.3, b.pos.z, impactColor, roll.crit);
        floats.spawn(b.pos, `${dmg}`, roll.crit ? "crit" : useSpellScale ? "bolt" : "melee");
        sfx.play(roll.crit ? "crit" : "hit");
        if (died) onBossDeath();
      }
    }
    return hits;
  }

  function hitRadiusAoE(
    radius: number,
    dmgMult: number,
    heavy: boolean,
    useSpellScale = false,
    impactColor = 0xffd27a
  ): void {
    if (!player) return;
    hitRadiusAt(player.pos.x, player.pos.z, radius, dmgMult, heavy, useSpellScale, impactColor);
  }

  function fireChainAttack(maxJumps: number, dmgMult: number, color: number, useSpellScale: boolean): void {
    if (!player || !floorState || !combat) return;
    const hitSet = new Set<number>();
    let prev = player.muzzleWorldPosition.clone();
    prev.y = Math.max(1.0, prev.y);
    let anchorX = player.pos.x;
    let anchorZ = player.pos.z;
    const aimPt = resolveAimPoint(14);
    if (aimPt) {
      anchorX = aimPt.x;
      anchorZ = aimPt.z;
    }

    for (let j = 0; j < maxJumps; j++) {
      let best: Enemy | null = null;
      let bestD = j === 0 ? 11.5 : 7.5;
      for (const e of floorState.enemies) {
        if (!e.alive || hitSet.has(e.id)) continue;
        const d = Math.hypot(e.pos.x - anchorX, e.pos.z - anchorZ);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (!best) break;
      hitSet.add(best.id);
      const targetPt = new THREE.Vector3(best.pos.x, 1.0, best.pos.z);
      lightningArcs.fire(prev, targetPt, color, 8, j === 0 ? 0.45 : 0.32);
      impactBurst.fire(best.pos.x, 1.0, best.pos.z, color, j === 0);
      const roll = useSpellScale ? combat.rollBolt() : combat.rollMelee();
      const dmg = Math.max(1, Math.round(roll.damage * dmgMult * Math.pow(0.88, j)));
      const died = best.damage(dmg, player.mesh.position, false);
      combat.registerHit();
      floats.spawn(best.pos, `${dmg}`, roll.crit ? "crit" : useSpellScale ? "bolt" : "melee");
      sfx.play(roll.crit ? "crit" : "hit");
      if (died) onEnemyDeath(best);
      prev = targetPt;
      anchorX = best.pos.x;
      anchorZ = best.pos.z;
    }
    if (hitSet.size === 0 && floorState.boss?.alive) {
      const b = floorState.boss;
      if (Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z) < 15) {
        const targetPt = new THREE.Vector3(b.pos.x, 1.4, b.pos.z);
        lightningArcs.fire(prev, targetPt, color, 10, 0.5);
        impactBurst.fire(b.pos.x, 1.4, b.pos.z, color, true);
        const roll = useSpellScale ? combat.rollBolt() : combat.rollMelee();
        const dmg = Math.max(1, Math.round(roll.damage * dmgMult));
        const died = b.damage(dmg, player.mesh.position, false);
        floats.spawn(b.pos, `${dmg}`, roll.crit ? "crit" : "bolt");
        if (died) onBossDeath();
      }
    }
  }

  function firePiercingBeam(
    dir: THREE.Vector3,
    range: number,
    dmgMult: number,
    color: number,
    guaranteedCrit = false
  ): void {
    if (!player || !floorState || !combat) return;
    const from = player.muzzleWorldPosition.clone();
    from.y = Math.max(1.0, from.y);
    const to = from.clone().addScaledVector(dir, range);
    beamVfx.fire(from, to, color);
    followCamera.addShake(0.22, 0.16);
    for (const e of floorState.enemies) {
      if (!e.alive) continue;
      if (segmentHitsCylinder(from, to, e.pos, 1.05, e.archetype.height + 0.8)) {
        const roll = combat.rollBolt();
        const crit = guaranteedCrit || roll.crit;
        const dmg = Math.max(1, Math.round(roll.damage * dmgMult * (guaranteedCrit && !roll.crit ? 1.5 : 1)));
        const died = e.damage(dmg, player.mesh.position, true);
        combat.registerHit();
        impactBurst.fire(e.pos.x, 1.0, e.pos.z, color, crit);
        floats.spawn(e.pos, `${dmg}`, crit ? "crit" : "bolt");
        sfx.play(crit ? "crit" : "hit");
        if (died) onEnemyDeath(e);
      }
    }
    if (floorState.boss?.alive && segmentHitsCylinder(from, to, floorState.boss.pos, 1.7, floorState.boss.archetype.height + 1)) {
      const b = floorState.boss;
      const roll = combat.rollBolt();
      const crit = guaranteedCrit || roll.crit;
      const dmg = Math.max(1, Math.round(roll.damage * dmgMult * (guaranteedCrit && !roll.crit ? 1.5 : 1)));
      const died = b.damage(dmg, player.mesh.position, true);
      impactBurst.fire(b.pos.x, 1.4, b.pos.z, color, crit);
      floats.spawn(b.pos, `${dmg}`, crit ? "crit" : "bolt");
      if (died) onBossDeath();
    }
  }

  // ---- Skill Slot 1: Class-unique Primary Attack ----
  function doPrimary(): boolean {
    if (!combat || !player || !floorState || !currentClass || !activeSkills || playerDied || player.dodgeT > 0) {
      return false;
    }
    cancelRecall("RECALL INTERRUPTED");
    const sk = activeSkills.melee;
    if (!combat.use("melee", sk.cooldown, sk.mpCost)) return false;
    const mult = sk.dmgMult ?? 1.0;

    if (currentClass.id === "mage") {
      const dir = aimDirection(16);
      player.combatLock = 0.24;
      player.playOneShot("Spellcast_Shoot", 1.8);
      sfx.play("cast");
      if (sk.variantId === "mage_lance") {
        // Chain Lightning: jumps across up to 4 enemies!
        fireChainAttack(4, mult, 0x7ef5ff, true);
      } else {
        firePlayerBolt(dir, 0xc77bff, 19, 0.85 * mult, false);
      }
      return true;
    }

    if (currentClass.id === "rogue") {
      const dir = aimDirection(15);
      player.combatLock = 0.2;
      player.playOneShot("Spellcast_Shoot", 2.0);
      sfx.play("slash");
      if (sk.variantId === "ranger_twin") {
        // Ricochet Shot: bounces across up to 3 enemies with emerald spark trails!
        fireChainAttack(3, mult, 0x66ffb2, false);
      } else {
        const roll = combat.rollMelee();
        const from = player.muzzleWorldPosition.clone();
        from.y = Math.max(0.85, from.y);
        projectiles.push({
          proj: new Projectile(scene, from, dir, 0x7ef5ff, 23),
          damage: Math.max(1, Math.round(roll.damage * mult)),
          crit: roll.crit,
          hostile: false,
          piercing: false,
        });
      }
      return true;
    }

    // Knight Lv5: Holy Smite (delayed radiant sky-pillar at target!)
    if (sk.variantId === "knight_templar") {
      const aimPt = resolveAimPoint(9) ?? {
        x: player.pos.x + Math.sin(player.yawRad) * 4,
        z: player.pos.z + Math.cos(player.yawRad) * 4,
      };
      faceTowards(aimPt.x, aimPt.z);
      player.combatLock = 0.34;
      player.playOneShot("Spellcast_Raise", 1.8);
      sfx.play("cast");
      skyfalls.spawn({
        x: aimPt.x,
        z: aimPt.z,
        radius: 2.5,
        delay: 0.28,
        color: 0xffe47a,
        pillar: true,
        onImpact: (ix, iz, r) => {
          shockwave.fire(ix, iz, r, 0xffe47a);
          followCamera.addShake(0.2, 0.14);
          hitRadiusAt(ix, iz, r, mult, true, false, 0xffe47a);
        },
      });
      return true;
    }

    // Barbarian Lv5: Sunder Wave (ground slam launches fiery piercing fissure!)
    if (sk.variantId === "barb_exec") {
      const dir = aimDirection(10);
      player.combatLock = 0.42;
      player.playOneShot("2H_Melee_Attack_Spin", 1.6);
      sfx.play("slam");
      shockwave.fire(player.pos.x, player.pos.z, 2.2, 0xff6b3a);
      firePiercingBeam(dir, 8.5, mult, 0xff6b3a, false);
      return true;
    }

    // Knight & Barbarian default: Melee 3-hit combo with 3D Crescent SlashArc + Impact Sparks
    const aimPt = resolveAimPoint(3.4);
    if (aimPt) faceTowards(aimPt.x, aimPt.z);
    const isBarb = currentClass.id === "barbarian";
    comboStep = (comboStep + 1) % 3;
    player.combatLock = isBarb ? 0.42 : 0.34;
    const clip = comboStep === 2 ? "2H_Melee_Attack_Spin" : "1H_Melee_Attack_Slice_Diagonal";
    player.playOneShot(clip, isBarb ? 1.5 : 1.8);
    slashArc.fire(
      player.pos.x,
      0,
      player.pos.z,
      player.yawRad,
      comboStep,
      isBarb ? 0xff7b42 : 0xffe8b8
    );
    sfx.play("slash");

    const range = isBarb ? 2.75 : 2.4;
    const cone = isBarb ? 0.02 : 0.25;

    combat.schedule(0.14, () => {
      if (!player || !floorState || !combat) return;
      const fx = Math.sin(player.yawRad);
      const fz = Math.cos(player.yawRad);
      for (const e of floorState.enemies) {
        if (!e.alive) continue;
        const dx = e.pos.x - player.pos.x;
        const dz = e.pos.z - player.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > range) continue;
        const dot = (fx * dx + fz * dz) / Math.max(1e-4, d);
        if (dot < cone) continue;
        const roll = combat.rollMelee();
        const dmg = Math.round(roll.damage * mult);
        const died = e.damage(dmg, player.mesh.position, isBarb || comboStep === 2);
        combat.registerHit();
        impactBurst.fire(e.pos.x, 0.9, e.pos.z, isBarb ? 0xff7b42 : 0xffe49c, roll.crit);
        floats.spawn(e.pos, `${dmg}`, roll.crit ? "crit" : "melee");
        sfx.play(roll.crit ? "crit" : "hit");
        combat.hitstop = roll.crit ? 0.1 : 0.045;
        if (roll.crit) followCamera.addShake(0.18, 0.12);
        if (died) onEnemyDeath(e);
      }
      if (floorState.boss?.alive) {
        const b = floorState.boss;
        const dx = b.pos.x - player.pos.x;
        const dz = b.pos.z - player.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < range + 0.85) {
          const dot = (fx * dx + fz * dz) / Math.max(1e-4, d);
          if (dot >= cone - 0.1) {
            const roll = combat.rollMelee();
            const dmg = Math.round(roll.damage * mult);
            const died = b.damage(dmg, player.mesh.position, false);
            impactBurst.fire(b.pos.x, 1.3, b.pos.z, isBarb ? 0xff7b42 : 0xffe49c, roll.crit);
            floats.spawn(b.pos, `${dmg}`, roll.crit ? "crit" : "melee");
            sfx.play(roll.crit ? "crit" : "hit");
            if (died) onBossDeath();
          }
        }
      }
    });
    return true;
  }

  function requestPrimary(): void {
    if (!doPrimary()) bufferedPrimaryT = INPUT_BUFFER_SEC;
  }

  // ---- Skill Slot 2: Class-unique AoE / Persistent Ground Zones ----
  function doSkill1(): void {
    if (!combat || !player || !floorState || !currentClass || !activeSkills || playerDied) return;
    cancelRecall("RECALL INTERRUPTED");
    const sk = activeSkills.cleave;
    if (combat.level < sk.unlockLevel) {
      floats.spawn(player.pos, `UNLOCKS AT LV ${sk.unlockLevel}`, "info");
      sfx.play("ui");
      return;
    }
    if (!combat.use("cleave", sk.cooldown, sk.mpCost)) return;
    const mult = sk.dmgMult ?? 1.0;

    if (currentClass.id === "mage") {
      player.combatLock = 0.4;
      player.playOneShot("Spellcast_Shoot", 1.5);
      sfx.play("cast");
      if (sk.variantId === "mage_tempest") {
        // Gravity Singularity: persistent 3.5s void vortex at cursor that pulls & crushes enemies!
        const aimPt = resolveAimPoint(11) ?? {
          x: player.pos.x + Math.sin(player.yawRad) * 5,
          z: player.pos.z + Math.cos(player.yawRad) * 5,
        };
        faceTowards(aimPt.x, aimPt.z);
        groundZones.spawn({
          kind: "singularity",
          x: aimPt.x,
          z: aimPt.z,
          radius: 4.5,
          duration: 3.5,
          tickInterval: 0.55,
          color: 0xb86bff,
          onTick: (zx, zz, r) => hitRadiusAt(zx, zz, r, mult, false, true, 0xc77bff, 1.15),
        });
      } else {
        shockwave.fire(player.pos.x, player.pos.z, 3.9, 0x5ee8ff);
        followCamera.addShake(0.2, 0.16);
        combat.schedule(0.15, () => hitRadiusAoE(3.9, mult, true, true, 0x5ee8ff));
      }
      return;
    }

    if (currentClass.id === "rogue") {
      if (sk.variantId === "ranger_barbed") {
        // Venom Trap: 4.5s glowing emerald poison cloud at cursor!
        const aimPt = resolveAimPoint(11) ?? {
          x: player.pos.x + Math.sin(player.yawRad) * 5,
          z: player.pos.z + Math.cos(player.yawRad) * 5,
        };
        faceTowards(aimPt.x, aimPt.z);
        player.combatLock = 0.28;
        player.playOneShot("Spellcast_Shoot", 1.7);
        sfx.play("cast");
        groundZones.spawn({
          kind: "venom",
          x: aimPt.x,
          z: aimPt.z,
          radius: 4.0,
          duration: 4.5,
          tickInterval: 0.65,
          color: 0x4dff94,
          onTick: (zx, zz, r) => hitRadiusAt(zx, zz, r, mult, false, false, 0x4dff94),
        });
        return;
      }
      // Fan of Knives (5-dagger piercing spread)
      const baseDir = aimDirection(14);
      player.combatLock = 0.3;
      player.playOneShot("2H_Melee_Attack_Spin", 1.8);
      sfx.play("slash");
      const angles = [-0.36, -0.18, 0, 0.18, 0.36];
      const up = new THREE.Vector3(0, 1, 0);
      for (const a of angles) {
        const d = baseDir.clone().applyAxisAngle(up, a);
        const from = player.muzzleWorldPosition.clone();
        from.y = Math.max(0.85, from.y);
        const roll = combat.rollMelee();
        projectiles.push({
          proj: new Projectile(scene, from, d, 0x7ef5ff, 21),
          damage: Math.max(1, Math.round(roll.damage * mult)),
          crit: roll.crit,
          hostile: false,
          piercing: true,
          hitIds: new Set<string>(),
        });
      }
      return;
    }

    // Knight Lv7: Consecrated Ground (5s golden sanctuary zone: burns enemies + heals Knight!)
    if (sk.variantId === "knight_consecrate") {
      player.combatLock = 0.42;
      player.playOneShot("Spellcast_Raise", 1.5);
      sfx.play("heal");
      shockwave.fire(player.pos.x, player.pos.z, 4.4, 0xffe47a);
      groundZones.spawn({
        kind: "consecrate",
        x: player.pos.x,
        z: player.pos.z,
        radius: 4.4,
        duration: 5.0,
        tickInterval: 0.85,
        color: 0xffe47a,
        onTick: (zx, zz, r) => {
          hitRadiusAt(zx, zz, r, mult, false, false, 0xffe47a);
          if (player && combat && Math.hypot(player.pos.x - zx, player.pos.z - zz) <= r) {
            const h = combat.heal(Math.max(4, Math.round(combat.maxHp * 0.05)));
            if (h > 0) floats.spawn(player.pos, `+${h}`, "heal");
          }
        },
      });
      return;
    }

    // Barbarian Lv7: Molten Caldera (4.5s burning lava pool!)
    if (sk.variantId === "barb_earth") {
      player.combatLock = 0.46;
      player.playOneShot("2H_Melee_Attack_Spin", 1.4);
      sfx.play("slam");
      shockwave.fire(player.pos.x, player.pos.z, 4.6, 0xff5a28);
      followCamera.addShake(0.3, 0.22);
      groundZones.spawn({
        kind: "caldera",
        x: player.pos.x,
        z: player.pos.z,
        radius: 4.6,
        duration: 4.5,
        tickInterval: 0.65,
        color: 0xff5a28,
        onTick: (zx, zz, r) => hitRadiusAt(zx, zz, r, mult, false, false, 0xff6b3a),
      });
      return;
    }

    // Knight Shield Slam & Barbarian Whirlwind
    const isBarb = currentClass.id === "barbarian";
    const aimPt = resolveAimPoint(4.5);
    if (aimPt) faceTowards(aimPt.x, aimPt.z);
    player.combatLock = 0.5;
    player.playOneShot("2H_Melee_Attack_Spin", 1.5);
    sfx.play("slash");
    const radius = isBarb ? 3.7 : 3.0;
    shockwave.fire(player.pos.x, player.pos.z, radius, isBarb ? 0xff6b3a : 0xffd27a);
    followCamera.addShake(0.24, 0.18);
    combat.schedule(0.18, () => hitRadiusAoE(radius, mult, true, false, isBarb ? 0xff6b3a : 0xffd27a));
  }

  // ---- Skill Slot 3: Class-unique Signature Skill ----
  function doSkill2(): void {
    if (!combat || !player || !floorState || !currentClass || !activeSkills || playerDied) return;
    cancelRecall("RECALL INTERRUPTED");
    const sk = activeSkills.bolt;
    if (combat.level < sk.unlockLevel) {
      floats.spawn(player.pos, `UNLOCKS AT LV ${sk.unlockLevel}`, "info");
      sfx.play("ui");
      return;
    }
    if (!combat.use("bolt", sk.cooldown, sk.mpCost)) return;
    const mult = sk.dmgMult ?? 1.0;

    const dir = aimDirection(16);

    if (currentClass.id === "knight") {
      player.combatLock = 0.34;
      player.playOneShot("1H_Melee_Attack_Slice_Diagonal", 1.5);
      sfx.play("cast");
      if (sk.variantId === "knight_lances") {
        // Judgment Beam: instant piercing solar beam!
        firePiercingBeam(dir, 14, mult, 0xffe47a, false);
      } else {
        firePlayerBolt(dir, 0xffd966, 18, mult, true);
      }
      return;
    }

    if (currentClass.id === "mage") {
      player.combatLock = 0.36;
      player.playOneShot("Spellcast_Shoot", 1.6);
      sfx.play("cast");
      if (sk.variantId === "mage_meteor") {
        // Skyfall Meteor: blazing meteor crashes down at cursor after 0.6s!
        const aimPt = resolveAimPoint(13) ?? {
          x: player.pos.x + dir.x * 6,
          z: player.pos.z + dir.z * 6,
        };
        faceTowards(aimPt.x, aimPt.z);
        skyfalls.spawn({
          x: aimPt.x,
          z: aimPt.z,
          radius: 4.5,
          delay: 0.6,
          color: 0xff7838,
          pillar: false,
          onImpact: (ix, iz, r) => {
            shockwave.fire(ix, iz, r, 0xff6b2e);
            followCamera.addShake(0.4, 0.28);
            sfx.play("slam");
            hitRadiusAt(ix, iz, r, mult, true, true, 0xff7838);
          },
        });
      } else {
        const up = new THREE.Vector3(0, 1, 0);
        for (const a of [-0.2, 0, 0.2]) {
          firePlayerBolt(dir.clone().applyAxisAngle(up, a), 0xc77bff, 18, mult, false);
        }
      }
      return;
    }

    if (currentClass.id === "rogue") {
      if (sk.variantId === "ranger_phantom") {
        // Snipe Railbolt: instant hyper-velocity piercing beam with guaranteed crit!
        player.combatLock = 0.3;
        player.playOneShot("Spellcast_Shoot", 1.8);
        sfx.play("crit");
        firePiercingBeam(dir, 18, mult, 0x5ef2ff, true);
        return;
      }
      // Shadowstep
      player.dash(dir.x, dir.z, 4.4, false);
      combat.iframes = Math.max(combat.iframes, 0.42);
      dodgeSpark.fire(player.pos.x, 0.8, player.pos.z);
      slashArc.fire(player.pos.x, 0, player.pos.z, player.yawRad, 2, 0x5ef2ff);
      sfx.play("dodge");
      hitRadiusAoE(2.8, mult, false, false, 0x5ef2ff);
      return;
    }

    // Barbarian: Seismic Leap OR Iron Hook Slam (yanks enemies in + slams!)
    if (sk.variantId === "barb_titan") {
      const aimPt = resolveAimPoint(11) ?? {
        x: player.pos.x + dir.x * 6,
        z: player.pos.z + dir.z * 6,
      };
      faceTowards(aimPt.x, aimPt.z);
      player.combatLock = 0.4;
      player.playOneShot("2H_Melee_Attack_Spin", 1.5);
      sfx.play("slam");
      beamVfx.fire(
        new THREE.Vector3(player.pos.x, 1.0, player.pos.z),
        new THREE.Vector3(aimPt.x, 0.9, aimPt.z),
        0xff8c42
      );
      // Pull enemies near aimPt straight to the Barbarian and slam!
      for (const e of floorState.enemies) {
        if (!e.alive) continue;
        if (Math.hypot(e.pos.x - aimPt.x, e.pos.z - aimPt.z) <= 4.2) {
          e.mesh.position.x = player.pos.x + dir.x * 1.8 + (Math.random() - 0.5) * 0.7;
          e.mesh.position.z = player.pos.z + dir.z * 1.8 + (Math.random() - 0.5) * 0.7;
        }
      }
      shockwave.fire(player.pos.x, player.pos.z, 4.2, 0xff5a3a);
      followCamera.addShake(0.32, 0.22);
      hitRadiusAoE(4.2, mult, true, false, 0xff5a3a);
      return;
    }

    player.dash(dir.x, dir.z, 4.2, true);
    player.combatLock = 0.42;
    player.playOneShot("2H_Melee_Attack_Spin", 1.4);
    sfx.play("slam");
    combat.schedule(0.24, () => {
      if (!player) return;
      shockwave.fire(player.pos.x, player.pos.z, 3.8, 0xff5a3a);
      followCamera.addShake(0.32, 0.24);
      hitRadiusAoE(3.8, mult, true, false, 0xff5a3a);
    });
  }

  // ---- Skill Slot 4: Class-unique Defensive / Utility Skill ----
  function doSkill3(): void {
    if (!combat || !player || !currentClass || !activeSkills || playerDied) return;
    cancelRecall("RECALL INTERRUPTED");
    const sk = activeSkills.heal;
    if (combat.level < sk.unlockLevel) {
      floats.spawn(player.pos, `UNLOCKS AT LV ${sk.unlockLevel}`, "info");
      sfx.play("ui");
      return;
    }
    if (!combat.use("heal", sk.cooldown, sk.mpCost)) return;

    player.combatLock = 0.36;
    player.playOneShot("Use_Item", 1.5);
    sfx.play("heal");
    hud.flashScreen("heal");
    healSpark.fire(player.pos.x, 0.75, player.pos.z);

    if (currentClass.id === "knight") {
      const healed = combat.healPlayerFromSkill();
      combat.ironGuardT = sk.variantId === "knight_bastion" ? 7.0 : 5.0;
      if (sk.variantId === "knight_bastion") {
        combat.furyT = Math.max(combat.furyT, 6.0);
        skyfalls.spawn({
          x: player.pos.x,
          z: player.pos.z,
          radius: 6.0,
          delay: 0.16,
          color: 0xffe47a,
          pillar: true,
          onImpact: (ix, iz, r) => {
            shockwave.fire(ix, iz, r, 0xffe47a);
            shockwave.fire(ix, iz, 3.4, 0xffffff);
            followCamera.addShake(0.4, 0.28);
            hitRadiusAt(ix, iz, r, 2.2, true, false, 0xffe47a);
          },
        });
        floats.spawn(player.pos, "VALKYRIE RETRIBUTION!", "crit");
      } else {
        floats.spawn(player.pos, healed > 0 ? `+${healed} · ${sk.name.toUpperCase()}` : sk.name.toUpperCase(), "heal");
      }
    } else if (currentClass.id === "mage") {
      if (sk.variantId === "mage_conduit") {
        // Blink Nova: instant teleport toward cursor + blast at departure + Arcane Surge!
        const dir = aimDirection(12);
        shockwave.fire(player.pos.x, player.pos.z, 3.6, 0xb87cff);
        hitRadiusAoE(3.6, 1.15, true, true, 0xb87cff);
        player.dash(dir.x, dir.z, 6.2, false);
        dodgeSpark.fire(player.pos.x, 0.9, player.pos.z);
        combat.shrineBlessingT = Math.max(combat.shrineBlessingT, 20);
        floats.spawn(player.pos, "BLINK NOVA!", "bolt");
      } else {
        // Arcane Barrier: 5s -50% damage ward + knockback pulse + +20 MP
        combat.arcaneBarrierT = 5.0;
        combat.mp = Math.min(combat.maxMp, combat.mp + 20);
        shockwave.fire(player.pos.x, player.pos.z, 3.8, 0x9b7cff);
        hitRadiusAoE(3.8, 0.95, true, true, 0x9b7cff);
        floats.spawn(player.pos, "ARCANE BARRIER · +20 MP", "bolt");
      }
    } else if (currentClass.id === "rogue") {
      if (sk.variantId === "ranger_focus") {
        combat.cooldowns.dodge = 0;
        combat.furyT = Math.max(combat.furyT, 6.0);
        shockwave.fire(player.pos.x, player.pos.z, 4.2, 0xa87aff);
        hitRadiusAoE(4.2, 0.9, true, false, 0xa87aff);
        floats.spawn(player.pos, "SMOKE BOMB · FURY!", "crit");
      } else {
        // Gale Vault: vault backward while firing a piercing emerald bolt + 4s Swiftness
        const dir = aimDirection(14);
        faceTowards(player.pos.x + dir.x, player.pos.z + dir.z);
        firePlayerBolt(dir.clone(), 0x7ef09c, 22, sk.dmgMult ?? 1.3, true);
        sfx.play("cast");
        player.dash(-dir.x, -dir.z, 5.4, false);
        combat.swiftnessT = 4.0;
        dodgeSpark.fire(player.pos.x, 0.9, player.pos.z);
        shockwave.fire(player.pos.x, player.pos.z, 2.8, 0x7ef09c);
        floats.spawn(player.pos, "GALE VAULT!", "crit");
      }
    } else {
      const healed = combat.healPlayerFromSkill();
      combat.furyT = 6.5;
      if (sk.variantId === "barb_berserk") {
        combat.ironGuardT = Math.max(combat.ironGuardT, 5.5);
        shockwave.fire(player.pos.x, player.pos.z, 4.8, 0xff3b2e);
        followCamera.addShake(0.35, 0.24);
        hitRadiusAoE(4.8, 1.35, true, false, 0xff3b2e);
        floats.spawn(player.pos, "AVATAR OF FURY!", "crit");
      } else {
        shockwave.fire(player.pos.x, player.pos.z, 2.8, 0xff5a3a);
        floats.spawn(player.pos, healed > 0 ? `+${healed} · FURY!` : "BLOOD FURY!", "crit");
      }
    }
  }

  function doDodge(): boolean {
    if (!combat || !player || playerDied || !combat.use("dodge")) return false;
    cancelRecall("RECALL INTERRUPTED");
    let dx = 0;
    let dz = 0;
    const cy = followCamera.yawRad;
    const forwardX = -Math.sin(cy);
    const forwardZ = -Math.cos(cy);
    const rightX = Math.cos(cy);
    const rightZ = -Math.sin(cy);
    if (keys.forward) { dx += forwardX; dz += forwardZ; }
    if (keys.back) { dx -= forwardX; dz -= forwardZ; }
    if (keys.left) { dx -= rightX; dz -= rightZ; }
    if (keys.right) { dx += rightX; dz += rightZ; }
    const joy = touchControls.getMove();
    if (joy.active) {
      dx += rightX * joy.x + forwardX * joy.y;
      dz += rightZ * joy.x + forwardZ * joy.y;
    }
    const len = Math.hypot(dx, dz);
    if (len > 0.01) { dx /= len; dz /= len; }
    else { dx = Math.sin(player.yawRad); dz = Math.cos(player.yawRad); }
    player.startDodge(dx, dz);
    combat.dodgeT = 0.34;
    combat.iframes = 0.44;
    dodgeSpark.fire(player.pos.x, 0.75, player.pos.z);
    sfx.play("dodge");
    return true;
  }

  function requestDodge(): void {
    if (!doDodge()) bufferedDodgeT = INPUT_BUFFER_SEC;
  }

  function doPotion(): void {
    if (!combat || !player || !inventory || potionCd > 0 || playerDied) return;
    if (inventory.potionsHp <= 0) {
      floats.spawn(player.pos, "NO POTIONS", "player");
      return;
    }
    if (combat.hp >= combat.maxHp) {
      floats.spawn(player.pos, "HP FULL", "player");
      return;
    }
    inventory.usePotion("potion_hp");
    potionCd = POTION_CD;
    const healed = combat.heal(Math.round(combat.maxHp * 0.42));
    floats.spawn(player.pos, `+${healed}`, "heal");
    hud.flashScreen("heal");
    healSpark.fire(player.pos.x, 0.75, player.pos.z);
    sfx.play("heal");
    refreshPanels();
  }

  function doManaPotion(): void {
    if (!combat || !player || !inventory || manaPotionCd > 0 || playerDied) return;
    if (inventory.potionsMp <= 0) {
      floats.spawn(player.pos, "NO MANA POTIONS", "player");
      return;
    }
    if (combat.mp >= combat.maxMp) {
      floats.spawn(player.pos, "MP FULL", "player");
      return;
    }
    inventory.usePotion("potion_mp");
    manaPotionCd = POTION_CD;
    const restored = Math.min(combat.maxMp - combat.mp, Math.round(combat.maxMp * 0.5));
    combat.mp += restored;
    floats.spawn(player.pos, `+${Math.round(restored)} MP`, "bolt");
    healSpark.fire(player.pos.x, 0.75, player.pos.z);
    sfx.play("heal");
    refreshPanels();
  }

  // ---- Props, NPCs & Loot interaction ----
  function nearestNpc(maxDist: number): SanctuaryNpc | null {
    if (!floorState || !player) return null;
    let best: SanctuaryNpc | null = null;
    let bestD = maxDist;
    for (const n of floorState.npcs) {
      const d = Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  function nearestProp(maxDist: number): PropRef | null {
    if (!floorState || !player) return null;
    let best: PropRef | null = null;
    let bestD = maxDist;
    for (const p of floorState.dungeon.props) {
      if (p.used) continue;
      const d = Math.hypot(p.pos.x - player.pos.x, p.pos.z - player.pos.z);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  function breakProp(prop: PropRef): void {
    prop.used = true;
    const idx = prop.colliderIndex;
    if (idx >= 0 && floorState && idx < floorState.rapierColliders.length) {
      const col = floorState.rapierColliders[idx];
      if (col) world.removeCollider(col, true);
      floorState.rapierColliders[idx] = undefined as unknown as RAPIER.Collider;
    }
    prop.mesh.parent?.remove(prop.mesh);
    openLootSource(prop.kind === "crate" ? "crate" : "barrel", prop.pos.x, prop.pos.z);
    let foundQuestItem: string | undefined;
    if (floorState) {
      const res = recordPropSmashed(floorState.progression);
      foundQuestItem = res.foundItem;
      questTracker.update(floorState.progression, floorState.bossDefeated);
    }
    floats.spawn(new THREE.Vector3(prop.pos.x, 0.8, prop.pos.z), foundQuestItem ? `FOUND ${foundQuestItem}!` : "SMASH!", foundQuestItem ? "info" : "melee");
    sfx.play(foundQuestItem ? "heal" : "rattle");
  }

  function openChest(prop: PropRef): void {
    prop.used = true;
    prop.mesh.scale.y = 0.85;
    let dropX = prop.pos.x;
    let dropZ = prop.pos.z + 1.25;
    if (player) {
      const dx = player.pos.x - prop.pos.x;
      const dz = player.pos.z - prop.pos.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-3) {
        dropX = prop.pos.x + (dx / len) * 1.25;
        dropZ = prop.pos.z + (dz / len) * 1.25;
      }
    }
    openLootSource("chest", dropX, dropZ);
    floats.spawn(new THREE.Vector3(prop.pos.x, 0.8, prop.pos.z), "CHEST OPEN!", "info");
    sfx.play("ui");
  }

  function pickupLoot(idx: number): void {
    if (!inventory || !player || !floorState) return;
    const wl = lootEntities[idx];
    const item = wl.item;
    if (item.kind === "key") {
      floorState.keyCollected = true;
      if (isDescentReady(floorState.progression, floorState.bossDefeated)) {
        floorState.portal.setLocked(false);
        hud.setBannerText("Exit Stairs Unlocked - Descend Deeper!");
      } else {
        hud.setBannerText(descentLockReason(floorState.progression, floorState.bossDefeated));
      }
      floats.spawn(player.pos, "CRYPT KEY ACQUIRED!", "info");
      hud.flashScreen("heal");
      sfx.play("heal");
    } else if (item.kind === "gold") {
      inventory.add(item);
      runGold += item.amount;
      floats.spawn(player.pos, `+${item.amount}G`, "melee");
      sfx.play("ui");
    } else {
      inventory.add(item);
      floats.spawn(player.pos, item.name, "info");
      sfx.play("ui");
    }
    wl.dispose();
    lootEntities.splice(idx, 1);
    refreshPanels();
  }

  function interact(): void {
    if (playerDied || mode !== "playing" || !player || !floorState) return;
    const npc = nearestNpc(2.6);
    const propNear = nearestProp(2.3);
    const npcDist = npc ? Math.hypot(npc.pos.x - player.pos.x, npc.pos.z - player.pos.z) : Infinity;
    const propDist = propNear ? Math.hypot(propNear.pos.x - player.pos.x, propNear.pos.z - player.pos.z) : Infinity;

    // 1. Friendly Sanctuary NPCs (yield to an adjacent Shrine/Chest if player is closer to it)
    if (npc && npcDist <= propDist) {
      sfx.play("ui");
      if (
        floorState.floorId === 1 &&
        (npc.spec.role === "merchant" ||
          npc.spec.role === "blacksmith" ||
          npc.spec.role === "guard" ||
          npc.spec.role === "innkeeper")
      ) {
        floorState.spokenTownNpcs.add(npc.spec.role);
        recordTownNpcSpoken(floorState.progression, floorState.spokenTownNpcs.size);
        questTracker.update(floorState.progression, floorState.bossDefeated);
      }
      npcModal.openDialogue(npc.spec.role, floorState.floorId);
      return;
    }
    // 2. Exit Descent Portal & Return/Ascend Portal
    const portalDist = Math.hypot(
      floorState.dungeon.stairsPos.x - player.pos.x,
      floorState.dungeon.stairsPos.z - player.pos.z
    );
    if (portalDist < 2.6) {
      void descendToNextFloor();
      return;
    }
    if (floorState.returnPortalPos) {
      const retDist = Math.hypot(
        floorState.returnPortalPos.x - player.pos.x,
        floorState.returnPortalPos.z - player.pos.z
      );
      if (retDist < 2.6) {
        void ascendToPrevFloor();
        return;
      }
    }
    // 3. Nearby loot
    for (let i = 0; i < lootEntities.length; i++) {
      const l = lootEntities[i];
      if (Math.hypot(l.group.position.x - player.pos.x, l.group.position.z - player.pos.z) < 2.2) {
        pickupLoot(i);
        return;
      }
    }
    // 4. Shrine / Chest / Barrel / Crate
    const prop = nearestProp(2.3);
    if (!prop) return;
    if (prop.kind === "shrine") {
      prop.used = true;
      if (combat) {
        combat.shrineBlessingT = 45;
        combat.heal(Math.round(combat.maxHp * 0.45));
        combat.mp = Math.min(combat.maxMp, combat.mp + Math.round(combat.maxMp * 0.5));
      }
      prop.mesh.scale.setScalar(0.82);
      shockwave.fire(prop.pos.x, prop.pos.z, 3.4, 0x7ce8ff);
      healSpark.fire(player.pos.x, player.pos.z, 0x7ce8ff);
      hud.flashScreen("heal");
      sfx.play("heal");
      floats.spawn(player.pos, "LANTERN BLESSING (+25% DMG · 45s)", "info");
      hud.setBannerText("Lantern Shrine Activated - +25% Damage & MP Regen!");
    } else if (prop.kind === "chest") openChest(prop);
    else breakProp(prop);
  }

  function onPlayerDamage(amount: number, _sourcePos: THREE.Vector3, heavy: boolean): void {
    if (!combat || !player || combat.iframes > 0 || playerDied) return;
    const { died, applied } = combat.damagePlayer(amount);
    if (applied > 0) {
      cancelRecall("RECALL INTERRUPTED");
      floats.spawn(player.pos, `-${applied}`, "player");
      hud.flashScreen("damage");
      sfx.play("playerHurt");
      followCamera.addShake(heavy ? 0.42 : 0.24, heavy ? 0.3 : 0.15);
    }
    if (died) {
      playerDied = true;
      sfx.play("death");
      showGameOver();
    }
  }

  const enemyCtx = {
    playerPos: new THREE.Vector3(),
    onPlayerDamage: (amount: number, sourcePos: THREE.Vector3, heavy: boolean) =>
      onPlayerDamage(amount, sourcePos, heavy),
    onProjectile: (from: THREE.Vector3, dirVec: THREE.Vector3, damage: number) => {
      const proj = new Projectile(scene, from, dirVec, 0x7dff9f, 11.5);
      projectiles.push({ proj, damage, crit: false, hostile: true });
    },
    onSlam: (pos: THREE.Vector3, radius: number) => {
      shockwave.fire(pos.x, pos.z, radius, 0xff6a3c);
      sfx.play("slam");
      followCamera.addShake(0.32, 0.2);
    },
  };

  const bossCtx = {
    playerPos: new THREE.Vector3(),
    onPlayerDamage: (amount: number, sourcePos: THREE.Vector3, heavy: boolean) =>
      onPlayerDamage(amount, sourcePos, heavy),
    onProjectile: (from: THREE.Vector3, dirVec: THREE.Vector3, damage: number) => {
      const boss = floorState?.boss;
      const isSovereign = boss?.archetype.variant === "sovereign";
      const enraged = boss ? boss.hp < boss.maxHp * 0.5 : false;
      const angles = isSovereign
        ? enraged
          ? [-0.5, -0.25, 0, 0.25, 0.5]
          : [-0.28, 0, 0.28]
        : enraged
          ? [-0.24, 0, 0.24]
          : [0];
      const up = new THREE.Vector3(0, 1, 0);
      for (const a of angles) {
        const d = dirVec.clone().applyAxisAngle(up, a);
        projectiles.push({
          proj: new Projectile(scene, from, d, isSovereign ? 0xff3040 : 0xff5a3a, isSovereign ? 14.5 : 13.5),
          damage: a === 0 ? damage : Math.round(damage * 0.8),
          crit: false,
          hostile: true,
        });
      }
    },
    onSlam: (pos: THREE.Vector3, radius: number) => {
      shockwave.fire(pos.x, pos.z, radius, 0xff4030);
      sfx.play("slam");
      followCamera.addShake(0.5, 0.3);
    },
    onSummon: (pos: THREE.Vector3) => {
      if (!floorState) return;
      hud.setBannerText("Malakor Summons the Fallen!");
      shockwave.fire(pos.x, pos.z, 4.5, 0xc77bff);
      sfx.play("cast");
      void spawnEnemyAt("minion", pos.x - 2.6, pos.z + 1.5, floorState, false);
      void spawnEnemyAt("rogue", pos.x + 2.6, pos.z + 1.5, floorState, false);
    },
  };

  function onProjectileHitPlayer(tp: TrackedProjectile): void {
    if (!player || !combat) return;
    onPlayerDamage(tp.damage, tp.proj.pos, false);
  }

  function onProjectileHitEnemy(tp: TrackedProjectile, e: Enemy | Boss): void {
    if (!combat || !player) return;
    const died = e.damage(tp.damage, player.mesh.position, false);
    combat.registerHit();
    impactBurst.fire(e.pos.x, 0.95, e.pos.z, tp.crit ? 0xffc864 : 0xc77bff, tp.crit);
    floats.spawn(e.pos, `${tp.damage}`, tp.crit ? "crit" : "bolt");
    sfx.play(tp.crit ? "crit" : "hit");
    combat.hitstop = Math.max(combat.hitstop, tp.crit ? 0.08 : 0.04);
    if (died) {
      if (e instanceof Boss) onBossDeath();
      else onEnemyDeath(e);
    }
  }

  // ---- Input listeners (LMB & RMB reserved for camera orbit; skills on 1–4, Space = Continue Dialogue) ----
  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape") {
      if (skillbook.isOpen()) {
        skillbook.toggle(false);
        return;
      }
      if (floorState?.minimap.isFullMapOpen()) {
        floorState.minimap.toggleFullMap(false);
        return;
      }
      if (npcModal.isOpen()) {
        npcModal.close();
        return;
      }
      if (panels.openPanels().length > 0) {
        if (panels.isOpen("character")) panels.toggle("character");
        if (panels.isOpen("inventory")) panels.toggle("inventory");
        return;
      }
      if (lockedTargetId && mode === "playing") {
        lockedTargetId = null;
        return;
      }
      if (mode === "playing" || mode === "paused") togglePause();
      return;
    }
    if (e.code === "Tab" && mode === "playing" && !npcModal.isOpen() && !skillbook.isOpen()) {
      e.preventDefault();
      cycleTabTarget();
      return;
    }
    if (e.code === "KeyK" && mode === "playing" && !npcModal.isOpen() && currentClass && combat && activeSkills) {
      skillbook.update(currentClass, combat.level, activeSkills);
      skillbook.toggle();
      sfx.play("ui");
      return;
    }
    if (skillbook.isOpen()) return;
    if (e.code === "KeyM" && mode === "playing" && !npcModal.isOpen() && floorState) {
      floorState.minimap.toggleFullMap();
      sfx.play("ui");
      return;
    }
    if (floorState?.minimap.isFullMapOpen()) return;
    if (npcModal.isOpen()) {
      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        npcModal.advanceDialogue();
      }
      return;
    }
    if (mode !== "playing") return;
    switch (e.code) {
      case "KeyW": case "ArrowUp": keys.forward = true; break;
      case "KeyS": case "ArrowDown": keys.back = true; break;
      case "KeyA": case "ArrowLeft": keys.left = true; break;
      case "KeyD": case "ArrowRight": keys.right = true; break;
      case "ShiftLeft": case "ShiftRight":
        if (!e.repeat) requestDodge();
        break;
      case "Space":
        e.preventDefault();
        break;
      case "Digit1": case "KeyJ":
        primaryKeyHeld = true;
        if (!e.repeat) requestPrimary();
        break;
      case "Digit2": doSkill1(); break;
      case "Digit3": doSkill2(); break;
      case "Digit4": doSkill3(); break;
      case "KeyQ": doPotion(); break;
      case "KeyR": doManaPotion(); break;
      case "KeyT": if (!e.repeat) recallToSanctuary(); break;
      case "KeyF": case "KeyE": interact(); break;
      case "KeyC": panels.toggle("character"); refreshPanels(); sfx.play("ui"); break;
      case "KeyI": panels.toggle("inventory"); refreshPanels(); sfx.play("ui"); break;
    }
  });

  window.addEventListener("keyup", (e) => {
    switch (e.code) {
      case "KeyW": case "ArrowUp": keys.forward = false; break;
      case "KeyS": case "ArrowDown": keys.back = false; break;
      case "KeyA": case "ArrowLeft": keys.left = false; break;
      case "KeyD": case "ArrowRight": keys.right = false; break;
      case "Digit1": case "KeyJ": primaryKeyHeld = false; break;
    }
  });

  let lmbDown = false;
  let rmbDown = false;
  let orbitingCamera = false;
  const touchPointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist = 0;
  let lastTouchMs = 0;
  const getTouchPairDist = (): number => {
    const pts = [...touchPointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  };
  const clearMovementInputs = (): void => {
    keys.forward = false;
    keys.back = false;
    keys.left = false;
    keys.right = false;
    primaryBtnHeld = false;
    primaryKeyHeld = false;
    bufferedDodgeT = 0;
    bufferedPrimaryT = 0;
    lmbDown = false;
    rmbDown = false;
    orbitingCamera = false;
    touchPointers.clear();
    lastPinchDist = 0;
    touchControls.reset();
    customCursor.setOrbiting(false);
  };
  const syncMouseButtons = (buttons: number): void => {
    lmbDown = (buttons & 1) !== 0;
    rmbDown = (buttons & 2) !== 0;
    orbitingCamera = lmbDown || rmbDown;
    customCursor.setOrbiting(orbitingCamera);
  };
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    customCursor.setPosition(e.clientX, e.clientY);
    if (mode === "playing" && !npcModal.isOpen()) {
      // Browsers report chorded second-button presses (LMB+RMB hold-to-walk) via buttons bitmask on pointermove!
      if (orbitingCamera || e.buttons !== 0) syncMouseButtons(e.buttons);
    }
  });
  document.addEventListener("mouseleave", () => customCursor.setVisible(false));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearMovementInputs();
  });
  window.addEventListener("blur", () => {
    clearMovementInputs();
  });
  // Track mousedown/mouseup too because browsers don't fire a second pointerdown while a button is already held
  renderer.domElement.addEventListener("mousedown", (e) => {
    if (performance.now() - lastTouchMs < 900) return;
    if (mode !== "playing" || npcModal.isOpen()) return;
    if (e.button === 2) e.preventDefault();
    syncMouseButtons(e.buttons);
  });
  window.addEventListener("mouseup", (e) => {
    if (performance.now() - lastTouchMs < 900) return;
    if (orbitingCamera || lmbDown || rmbDown) syncMouseButtons(e.buttons);
  });
  let touchTapCandidate: { id: number; x: number; y: number; t: number } | null = null;
  renderer.domElement.addEventListener("pointerdown", (e) => {
    bgm.unlock();
    if (e.pointerType === "touch") {
      lastTouchMs = performance.now();
      e.preventDefault();
      if (mode !== "playing" || npcModal.isOpen()) return;
      touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointers.size === 1) {
        touchTapCandidate = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
      } else {
        touchTapCandidate = null;
      }
      if (touchPointers.size === 2) lastPinchDist = getTouchPairDist();
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
      return;
    }
    customCursor.setPosition(e.clientX, e.clientY);
    if (e.button === 2) e.preventDefault();
    if (mode !== "playing" || npcModal.isOpen()) return;
    syncMouseButtons(e.buttons);
    if (e.button === 0 || e.button === 2) {
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if already captured
      }
    }
  });
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") {
      const prev = touchPointers.get(e.pointerId);
      if (!prev) return;
      if (
        touchTapCandidate &&
        touchTapCandidate.id === e.pointerId &&
        Math.hypot(e.clientX - touchTapCandidate.x, e.clientY - touchTapCandidate.y) > 12
      ) {
        touchTapCandidate = null;
      }
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;
      if (mode === "playing" && !npcModal.isOpen()) {
        if (touchPointers.size === 1) {
          followCamera.orbit(dx * 1.35, dy * 1.35);
        } else if (touchPointers.size === 2) {
          const dist = getTouchPairDist();
          if (lastPinchDist > 0 && dist > 0) {
            followCamera.zoom((lastPinchDist - dist) * 2.4);
          }
          lastPinchDist = dist;
        }
      }
      return;
    }
    if (orbitingCamera) followCamera.orbit(e.movementX, e.movementY);
  });
  const endTouchPointer = (e: PointerEvent) => {
    lastTouchMs = performance.now();
    touchPointers.delete(e.pointerId);
    if (touchPointers.size < 2) lastPinchDist = 0;
    if (touchTapCandidate?.id === e.pointerId) touchTapCandidate = null;
  };
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (e.pointerType === "touch") {
      const tap = touchTapCandidate;
      const wasTap =
        !!tap &&
        tap.id === e.pointerId &&
        touchPointers.size <= 1 &&
        Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 12 &&
        performance.now() - tap.t < 350;
      endTouchPointer(e);
      if (wasTap && mode === "playing" && !npcModal.isOpen() && !skillbook.isOpen() && floorState) {
        cursorAim.setPointer(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
        cursorAim.update(followCamera.camera, _aimTargets, performance.now() * 0.001, null);
        const picked = cursorAim.hoveredTarget;
        if (picked && picked.alive) {
          lockedTargetId = picked.id;
          sfx.play("ui");
        } else if (lockedTargetId) {
          lockedTargetId = null;
        }
        cursorAim.clearPointer();
      }
      return;
    }
    syncMouseButtons(e.buttons);
  });
  renderer.domElement.addEventListener("pointercancel", endTouchPointer);
  renderer.domElement.addEventListener("pointerleave", () => {
    if (!orbitingCamera) cursorAim.clearPointer();
  });
  window.addEventListener(
    "contextmenu",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true }
  );
  window.addEventListener(
    "wheel",
    (e) => {
      if (mode !== "playing" || npcModal.isOpen()) return;
      e.preventDefault();
      followCamera.zoom(e.deltaY);
    },
    { passive: false }
  );

  const handleViewportResize = () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    followCamera.setAspect(w / h);
    renderer.setSize(w, h);
  };
  window.addEventListener("resize", handleViewportResize);
  window.addEventListener("orientationchange", () => setTimeout(handleViewportResize, 80));
  window.visualViewport?.addEventListener("resize", handleViewportResize);
  document.addEventListener("fullscreenchange", handleViewportResize);
  document.addEventListener("webkitfullscreenchange", handleViewportResize);

  // ---- Debug harness ----
  let frameCount = 0;
  let fps = 60;
  let fpsAccum = 0;
  let lastTime = performance.now();
  const startTime = lastTime;

  installDebugHook({
    getState: () => {
      const pPos = player?.pos ?? { x: 0, y: 0, z: 0 };
      const enemiesSnap: EnemyStateSnapshot[] = (floorState?.enemies ?? []).map((e) => ({
        id: String(e.id),
        kind: e.archetype.kind,
        hp: Math.ceil(e.hp),
        maxHp: e.maxHp,
        alive: e.alive,
        pos: { x: Number(e.pos.x.toFixed(2)), y: Number(e.pos.y.toFixed(2)), z: Number(e.pos.z.toFixed(2)) },
        distanceToPlayer: Number(Math.hypot(e.pos.x - pPos.x, e.pos.z - pPos.z).toFixed(2)),
      }));
      if (floorState?.boss) {
        const b = floorState.boss;
        enemiesSnap.push({
          id: `boss_${b.archetype.variant}`,
          kind: `boss_${b.archetype.variant}`,
          hp: Math.ceil(b.hp),
          maxHp: b.maxHp,
          alive: b.alive,
          pos: { x: Number(b.pos.x.toFixed(2)), y: Number(b.pos.y.toFixed(2)), z: Number(b.pos.z.toFixed(2)) },
          distanceToPlayer: Number(Math.hypot(b.pos.x - pPos.x, b.pos.z - pPos.z).toFixed(2)),
        });
      }
      return {
        ready: true,
        mode,
        floor: floorState?.floorId ?? 0,
        fps: Math.round(fps),
        elapsedSec: Number(((performance.now() - startTime) / 1000).toFixed(2)),
        renderStats: {
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
        },
        player: {
          className: currentClass?.name ?? "Knight",
          level: combat?.level ?? 1,
          xp: combat?.xp ?? 0,
          hp: Math.ceil(combat?.hp ?? 100),
          maxHp: combat?.maxHp ?? 100,
          mp: Math.floor(combat?.mp ?? 50),
          maxMp: combat?.maxMp ?? 50,
          gold: inventory?.gold ?? 0,
          pos: { x: Number(pPos.x.toFixed(2)), y: Number(pPos.y.toFixed(2)), z: Number(pPos.z.toFixed(2)) },
          yaw: Number((player?.yawRad ?? 0).toFixed(2)),
          anim: player?.currentActionName ?? "Idle",
        },
        enemies: enemiesSnap,
        loot: lootEntities.map((l, i) => ({
          id: String(i),
          kind: l.item.kind,
          name: l.item.name,
          pos: {
            x: Number(l.group.position.x.toFixed(2)),
            y: Number(l.group.position.y.toFixed(2)),
            z: Number(l.group.position.z.toFixed(2)),
          },
          distanceToPlayer: Number(
            Math.hypot(l.group.position.x - pPos.x, l.group.position.z - pPos.z).toFixed(2)
          ),
        })),
        ui: {
          openPanels: [
            ...panels.openPanels(),
            ...(npcModal.isOpen() ? ["npc_modal"] : []),
          ],
          zoneBanner: pendingZoneBanner || null,
        },
        errors: [...runtimeErrors],
      };
    },
    spatialAudit: () => computeSpatialAudit(scene),
    setCamera: (pos, lookAt) => followCamera.snapTo(pos, lookAt),
    resetCamera: () => {
      followCamera.reset();
      if (player) followCamera.snapToTarget(player.pos);
    },
    setCameraPreset: (preset: CameraPreset) => {
      const p = player?.pos ?? { x: 0, y: 0, z: 0 };
      if (preset === "follow") {
        followCamera.reset();
        followCamera.snapToTarget(p);
      } else if (preset === "low_ground") {
        followCamera.snapTo({ x: p.x, y: 0.65, z: p.z + 5.5 }, { x: p.x, y: 0.65, z: p.z - 2 });
      } else if (preset === "top_down") {
        followCamera.snapTo({ x: p.x, y: 16, z: p.z + 2 }, { x: p.x, y: 0, z: p.z });
      } else if (preset === "closeup") {
        followCamera.snapTo({ x: p.x + 1.8, y: 1.4, z: p.z + 2.6 }, { x: p.x, y: 0.85, z: p.z });
      }
    },
    getDungeonState: () =>
      floorState
        ? {
            rooms: floorState.plan.rooms.map((r) => ({ id: r.id, type: r.type, x: r.x, z: r.z, w: r.w, h: r.h })),
            spawn: floorState.plan.spawn,
            stairs: floorState.plan.stairs,
          }
        : { rooms: [], spawn: { x: 0, z: 0 }, stairs: { x: 0, z: 0 } },
    warpTo: (x: number, z: number) => {
      if (!player) return;
      player.resetTo(x, z);
      followCamera.reset();
      followCamera.snapToTarget(player.pos);
    },
    warpToFloor: async (floor: number) => {
      const id = Math.min(MAX_FLOOR, Math.max(1, Math.round(floor))) as FloorId;
      if (mode !== "playing" || !player) {
        await startRun("knight");
      }
      if (floorState?.floorId !== id) {
        await loadFloor(id);
      }
      if (floorState?.boss && player) {
        const bx = floorState.boss.pos.x;
        const bz = floorState.boss.pos.z + 4.4;
        player.resetTo(bx, bz);
        player.setFacing(Math.PI);
        followCamera.reset();
        followCamera.snapTo(
          { x: bx + 3.2, y: 4.8, z: bz + 4.4 },
          { x: bx, y: 1.8, z: floorState.boss.pos.z }
        );
      }
    },
    spawnEnemy: (kind: string, offsetX = 2.8, offsetZ = -2.2) => {
      if (!floorState || !player) return;
      void spawnEnemyAt(kind as EnemyKind, player.pos.x + offsetX, player.pos.z + offsetZ, floorState);
    },
    healPlayer: () => {
      if (combat) combat.hp = combat.maxHp;
    },
    triggerAction: (action: string) => {
      if (action.startsWith("start_")) void startRun(action.slice(6));
      else if (action === "melee") doPrimary();
      else if (action === "cleave") doSkill1();
      else if (action === "bolt") doSkill2();
      else if (action === "heal") doSkill3();
      else if (action === "dodge") doDodge();
      else if (action === "jump") player?.jump();
      else if (action === "interact") interact();
      else if (action === "shop") npcModal.openShop();
      else if (action === "lore") npcModal.openDialogue("lore", floorState?.floorId ?? 1);
      else if (action === "warp_elder" && floorState && player) {
        const elder = floorState.npcs.find((n) => n.spec.role === "mushroom_elder");
        if (elder) {
          player.resetTo(elder.pos.x, elder.pos.z + 2.2);
          player.setFacing(Math.PI);
          followCamera.reset();
          followCamera.snapToTarget(player.pos);
        }
      } else if (action === "warp_stairs" && floorState && player) {
        const s = floorState.dungeon.stairsPos;
        player.resetTo(s.x, s.z - 1.8);
        player.setFacing(Math.PI);
        followCamera.reset();
        followCamera.snapToTarget(player.pos);
      }
      else if (action === "victory") showVictory();
      else if (action === "pause") togglePause(true);
      else if (action === "descend") void descendToNextFloor();
    },
  });

  loading.remove();
  title.show(hasSavedRun());
  lastBgmTrack = "title";
  bgm.play("title");
  // If browser autoplay policy defers audio on initial load, unlock immediately on any gesture anywhere (including title screen).
  const unlockAudioOnce = () => bgm.unlock();
  window.addEventListener("pointerdown", unlockAudioOnce, { capture: true });
  window.addEventListener("keydown", unlockAudioOnce, { capture: true });

  let lastPromptVisible = false;
  let lastPromptContent = "";
  let lastBuffHtml = "";

  // ---- Main game loop ----
  function animate(now: number): void {
    requestAnimationFrame(animate);
    const rawDt = Math.min((now - lastTime) / 1000, 0.08);
    lastTime = now;
    const tSec = now / 1000;

    frameCount += 1;
    fpsAccum += rawDt;
    if (fpsAccum >= 0.5) {
      fps = frameCount / fpsAccum;
      frameCount = 0;
      fpsAccum = 0;
    }

    if (mode === "playing" && player && combat && floorState && inventory && currentClass) {
      const modalPaused = npcModal.isOpen() || floorState.minimap.isFullMapOpen() || skillbook.isOpen();
      if (modalPaused) clearMovementInputs();
      touchControls.setVisible(!modalPaused && panels.openPanels().length === 0);
      let dt = modalPaused ? 0 : rawDt;
      if (combat.hitstop > 0) {
        combat.hitstop = Math.max(0, combat.hitstop - rawDt);
        dt = rawDt * 0.12;
      }

      if (!modalPaused) {
        const joy = touchControls.getMove();
        input.forward = keys.forward || (lmbDown && rmbDown);
        input.back = keys.back;
        input.left = keys.left;
        input.right = keys.right;
        input.analogX = joy.x;
        input.analogY = joy.y;
        const hasKeyMove = input.forward || input.back || input.left || input.right;
        input.run = hasKeyMove || joy.run;
        if (recallChanneling) {
          if (input.forward || input.back || input.left || input.right || joy.active || playerDied) {
            cancelRecall("RECALL CANCELED");
          } else {
            recallElapsed += dt;
            const prog = Math.min(1, recallElapsed / RECALL_DURATION);
            recallFill.style.width = `${(prog * 100).toFixed(1)}%`;
            const rem = Math.max(0, RECALL_DURATION - recallElapsed);
            recallLabel.innerHTML = `<span>RECALLING…</span><span>${rem.toFixed(1)}s</span>`;
            if (recallElapsed >= RECALL_DURATION) {
              completeRecall();
            }
          }
        }
        potionCd = Math.max(0, potionCd - rawDt);
        manaPotionCd = Math.max(0, manaPotionCd - rawDt);
        combat.update(dt);
        player.update(dt, input, followCamera.yawRad, combat.swiftnessT > 0 ? 1.45 : 1);
        if (!playerDied) {
          if (bufferedDodgeT > 0) {
            bufferedDodgeT = Math.max(0, bufferedDodgeT - rawDt);
            if (doDodge()) bufferedDodgeT = 0;
          }
          if (bufferedPrimaryT > 0) {
            bufferedPrimaryT = Math.max(0, bufferedPrimaryT - rawDt);
          }
          const wantPrimary = primaryBtnHeld || primaryKeyHeld || bufferedPrimaryT > 0;
          if (wantPrimary && !player.inCombatLock && player.dodgeT <= 0) {
            if (doPrimary()) bufferedPrimaryT = 0;
          }
        }
      }

      _playerPosVec.copy(player.mesh.position);
      followCamera.update(rawDt, _playerPosVec);

      // Keep directional shadow frustum centered on hero
      const snap = 0.25;
      const sx = Math.round(_playerPosVec.x / snap) * snap;
      const sz = Math.round(_playerPosVec.z / snap) * snap;
      dir.position.set(sx + 8, 16, sz + 10);
      dir.target.position.set(sx, 0, sz);
      dir.target.updateMatrixWorld();

      atmosphere.update(rawDt, tSec, _playerPosVec.x, _playerPosVec.z);

      // Friendly Sanctuary NPCs
      for (const npc of floorState.npcs) {
        npc.update(rawDt, _playerPosVec, followCamera.camera);
      }

      // Cursor aim & proxy-cylinder picking
      _aimTargets.length = 0;
      for (const e of floorState.enemies) {
        if (!e.alive) continue;
        _aimTargets.push({ id: String(e.id), pos: e.pos, radius: 0.75, height: e.archetype.height, alive: true });
      }
      if (floorState.boss?.alive) {
        _aimTargets.push({
          id: `boss_${floorState.boss.archetype.variant}`,
          pos: floorState.boss.pos,
          radius: 1.6,
          height: floorState.boss.archetype.height,
          alive: true,
        });
      }
      const lockedInfo = resolveTargetInfo(lockedTargetId);
      if (lockedTargetId && !lockedInfo) lockedTargetId = null;
      const lockedAimTarget = lockedInfo ? _aimTargets.find((t) => t.id === lockedInfo.id) ?? null : null;
      cursorAim.update(followCamera.camera, _aimTargets, tSec, lockedAimTarget);
      customCursor.setTargeting(!!(cursorAim.hoveredTarget?.alive || lockedInfo));
      const hudInfo = lockedInfo ?? (cursorAim.hoveredTarget?.alive ? resolveTargetInfo(cursorAim.hoveredTarget.id) : null);
      hud.setTarget(
        hudInfo
          ? {
              name: hudInfo.name,
              icon: hudInfo.icon,
              hp: hudInfo.hp,
              maxHp: hudInfo.maxHp,
              locked: hudInfo.id === lockedTargetId,
              boss: hudInfo.boss,
            }
          : null
      );

      // Enemies & Boss AI
      enemyCtx.playerPos.copy(_playerPosVec);
      bossCtx.playerPos.copy(_playerPosVec);
      let activeTelegraph: { x: number; z: number; radius: number } | null = null;

      const cullSq = enemyCullDist * enemyCullDist;
      for (const e of floorState.enemies) {
        const dx = e.pos.x - _playerPosVec.x;
        const dz = e.pos.z - _playerPosVec.z;
        const near = dx * dx + dz * dz < cullSq;
        e.mesh.visible = near;
        if (near || !e.alive) {
          if (!modalPaused) e.update(dt, enemyCtx, floorState.dungeon.colliders);
        }
        if (near) {
          e.updateHpBar(followCamera.camera);
        } else {
          e.hideHpBar();
        }
        if (near && e.alive && e.state === "windup" && e.archetype.heavy) {
          activeTelegraph = {
            x: e.pos.x,
            z: e.pos.z,
            radius: HEAVY_SLAM_RADIUS[e.archetype.kind] ?? 2.2,
          };
        }
      }

      if (floorState.boss) {
        if (!modalPaused) floorState.boss.update(dt, bossCtx, floorState.dungeon.colliders);
        floorState.boss.updateHpBar(followCamera.camera);
        if (floorState.boss.alive && floorState.boss.state === "telegraph") {
          activeTelegraph = {
            x: floorState.boss.pos.x,
            z: floorState.boss.pos.z,
            radius: floorState.boss.archetype.slamRadius,
          };
        }
      }

      if (activeTelegraph) {
        telegraph.show(activeTelegraph.x, activeTelegraph.z, activeTelegraph.radius);
        telegraph.update(tSec, activeTelegraph.radius);
      } else {
        telegraph.hide();
      }

      // Swept projectiles with Rapier3D wall raycasting
      if (!modalPaused) {
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const tp = projectiles[i];
          const seg = tp.proj.step(dt);
          if (!seg) {
            projectiles.splice(i, 1);
            continue;
          }
          const segDx = seg.to.x - seg.from.x;
          const segDy = seg.to.y - seg.from.y;
          const segDz = seg.to.z - seg.from.z;
          const segLen = Math.hypot(segDx, segDy, segDz);
          if (segLen > 1e-4) {
            _wallRayOrigin.x = seg.from.x;
            _wallRayOrigin.y = seg.from.y;
            _wallRayOrigin.z = seg.from.z;
            _wallRayDir.x = segDx / segLen;
            _wallRayDir.y = segDy / segLen;
            _wallRayDir.z = segDz / segLen;
            _wallRay.origin = _wallRayOrigin;
            _wallRay.dir = _wallRayDir;
            const wallHit = world.castRay(_wallRay, segLen, true, undefined, undefined, player.physicsCollider);
            if (wallHit) {
              wallImpactSpark.fire(seg.to.x, seg.to.y, seg.to.z);
              tp.proj.kill();
              projectiles.splice(i, 1);
              continue;
            }
          }

          if (tp.hostile) {
            if (segmentHitsCylinder(seg.from, seg.to, _playerPosVec, 0.55, 1.5)) {
              onProjectileHitPlayer(tp);
              tp.proj.kill();
              projectiles.splice(i, 1);
            }
          } else {
            let consumed = false;
            for (const e of floorState.enemies) {
              if (!e.alive) continue;
              const eid = String(e.id);
              if (tp.hitIds?.has(eid)) continue;
              if (segmentHitsCylinder(seg.from, seg.to, e.pos, 0.78, e.archetype.height + 0.4)) {
                onProjectileHitEnemy(tp, e);
                if (tp.piercing && tp.hitIds) {
                  tp.hitIds.add(eid);
                } else {
                  consumed = true;
                  break;
                }
              }
            }
            if (!consumed && floorState.boss?.alive && !tp.hitIds?.has("boss")) {
              if (segmentHitsCylinder(seg.from, seg.to, floorState.boss.pos, 1.5, floorState.boss.archetype.height + 1.0)) {
                onProjectileHitEnemy(tp, floorState.boss);
                if (tp.piercing && tp.hitIds) tp.hitIds.add("boss");
                else consumed = true;
              }
            }
            if (consumed) {
              tp.proj.kill();
              projectiles.splice(i, 1);
            }
          }
        }
      }

      // World loot bobbing & automatic pickup
      for (let i = lootEntities.length - 1; i >= 0; i--) {
        const l = lootEntities[i];
        l.update(dt, tSec);
        if (Math.hypot(l.group.position.x - _playerPosVec.x, l.group.position.z - _playerPosVec.z) < 1.35) {
          pickupLoot(i);
        }
      }

      shockwave.update(rawDt);
      slashArc.update(rawDt);
      healSpark.update(rawDt);
      dodgeSpark.update(rawDt);
      wallImpactSpark.update(rawDt);
      recallVfx.update(rawDt, recallChanneling, _playerPosVec.x, _playerPosVec.z, recallElapsed / RECALL_DURATION);
      impactBurst.update(rawDt);
      lightningArcs.update(rawDt);
      beamVfx.update(rawDt);
      if (!modalPaused) {
        groundZones.update(dt);
        skyfalls.update(dt);
      }
      floats.update(rawDt, followCamera.camera);
      updateTorchFlicker(
        floorState.dungeon.torches,
        tSec,
        _playerPosVec,
        floorState.dungeon.torchLightPool,
        maxTorchLights
      );
      floorState.portal.update(tSec);
      floorState.returnPortal?.update(tSec);

      // Minimap room exploration + dynamic Town <-> Dungeon BGM switching across all 4 town wings
      const tile = worldToTile(floorState.plan, _playerPosVec.x, _playerPosVec.z);
      let inTownArea = false;
      if (tile) {
        for (const room of floorState.plan.rooms) {
          if (tile.x >= room.x && tile.x < room.x + room.w && tile.z >= room.z && tile.z < room.z + room.h) {
            if (isTownRoom(room.type)) inTownArea = true;
            if (!exploredRooms.has(room.id)) {
              exploredRooms.add(room.id);
              const dungeonExplored = floorState.plan.rooms.filter(
                (r) => !isTownRoom(r.type) && exploredRooms.has(r.id)
              ).length;
              recordChambersExplored(floorState.progression, dungeonExplored);
              questTracker.update(floorState.progression, floorState.bossDefeated);
            }
            break;
          }
        }
        // Keep town BGM playing inside the short connecting archways between the 4 town rooms
        if (!inTownArea && (floorState.floorId === 1 || floorState.floorId === 4)) {
          const sq = floorState.plan.rooms[0];
          if (sq && tile.x >= sq.x - 5 && tile.x <= sq.x + sq.w + 4 && tile.z >= sq.z - 4 && tile.z <= sq.z + sq.h + 1) {
            inTownArea = true;
          }
        }
      }
      syncBgm(floorState, inTownArea);

      let bountyTarget: { x: number; z: number; label: string } | null = null;
      if (
        floorState.bountyEnemyId !== null &&
        floorState.progression.quests.bounty_elite.status === "active"
      ) {
        const be = floorState.enemies.find((e) => e.id === floorState!.bountyEnemyId && e.alive);
        if (be) {
          bountyTarget = { x: be.pos.x, z: be.pos.z, label: be.archetype.label };
        }
      }
      floorState.minimap.update({
        playerX: _playerPosVec.x,
        playerZ: _playerPosVec.z,
        explored: exploredRooms,
        bountyTarget,
      });

      // Context-sensitive HUD prompt (closest of NPC / Prop, or Portals)
      const npc = nearestNpc(2.6);
      const prop = nearestProp(2.3);
      const npcDist = npc ? Math.hypot(npc.pos.x - _playerPosVec.x, npc.pos.z - _playerPosVec.z) : Infinity;
      const propDist = prop ? Math.hypot(prop.pos.x - _playerPosVec.x, prop.pos.z - _playerPosVec.z) : Infinity;
      const portalDist = Math.hypot(
        floorState.dungeon.stairsPos.x - _playerPosVec.x,
        floorState.dungeon.stairsPos.z - _playerPosVec.z
      );
      const returnDist = floorState.returnPortalPos
        ? Math.hypot(floorState.returnPortalPos.x - _playerPosVec.x, floorState.returnPortalPos.z - _playerPosVec.z)
        : 999;
      let nextPromptContent = "";
      if (!modalPaused) {
        if (npc && npcDist <= propDist) {
          const roleAction: Record<typeof npc.spec.role, string> = {
            merchant: `Trade with ${npc.spec.name} (Bazaar)`,
            blacksmith: `Temper Gear at ${npc.spec.name} (Forge)`,
            guard: `Bounty Board - ${npc.spec.name}`,
            innkeeper: `Rest & Quests - ${npc.spec.name}`,
            lore: `Speak with ${npc.spec.name}`,
            mushroom_elder: `Commune with ${npc.spec.name} (Hermit Quest)`,
            ninja_hermit: `Speak with ${npc.spec.name} (Ninja Quest)`,
            cactus_bandit: `Speak with ${npc.spec.name} (Bandit Quest)`,
            chicken_knight: `Speak with ${npc.spec.name} (Hero Quest)`,
          };
          nextPromptContent = `[F] ${roleAction[npc.spec.role]}`;
        } else if (portalDist < 2.6) {
          if (floorState.floorId === MAX_FLOOR) {
            nextPromptContent = floorState.bossDefeated
              ? "[F] Restore the Five Seals (Victory)"
              : "LOCKED - Slay Malakor, the Hollow Sovereign";
          } else if (floorState.floorId < maxFloorReached || isDescentReady(floorState.progression, floorState.bossDefeated)) {
            nextPromptContent = `[F] Descend to Floor ${floorState.floorId + 1}`;
          } else {
            nextPromptContent = descentLockReason(floorState.progression, floorState.bossDefeated);
          }
        } else if (returnDist < 2.6 && floorState.floorId > 1) {
          const dest = floorState.floorId - 1 === 1 ? "Lanternhearth (Floor 1)" : floorState.floorId - 1 === 4 ? "Deepwatch (Floor 4)" : `Floor ${floorState.floorId - 1}`;
          nextPromptContent = `[F] Return Portal - Ascend to ${dest}`;
        } else if (prop) {
          nextPromptContent =
            prop.kind === "shrine"
              ? "[F] Activate Ancient Lantern Shrine (+25% DMG & Heal)"
              : prop.kind === "chest"
                ? "[F] Open Treasure Chest"
                : `[F] Smash ${prop.kind}`;
        }
      }
      const showPrompt = nextPromptContent.length > 0;
      if (showPrompt !== lastPromptVisible) {
        lastPromptVisible = showPrompt;
        promptEl.style.display = showPrompt ? "block" : "none";
      }
      if (showPrompt && nextPromptContent !== lastPromptContent) {
        lastPromptContent = nextPromptContent;
        promptEl.textContent = nextPromptContent;
      }

      // Live Combo Streak & Lantern Shrine Blessing HUD pill
      let nextBuffHtml = "";
      if (!modalPaused) {
        if (combat.comboCount >= 3) {
          const bonus = combat.comboBonusPct > 0 ? ` (+${combat.comboBonusPct}% DMG)` : "";
          nextBuffHtml += `<span style="padding:3px 9px;border-radius:6px;background:rgba(120,42,18,0.88);border:1px solid #ff9b42;color:#ffe6b8;font-size:11px;font-weight:800;letter-spacing:0.08em;">${combat.comboCount}x COMBO${bonus}</span>`;
        }
        if (combat.shrineBlessingT > 0) {
          nextBuffHtml += `<span style="padding:3px 9px;border-radius:6px;background:rgba(18,62,88,0.88);border:1px solid #7ce8ff;color:#d6f7ff;font-size:11px;font-weight:800;letter-spacing:0.08em;">✦ BLESSING ${Math.ceil(combat.shrineBlessingT)}s</span>`;
        }
      }
      if (nextBuffHtml !== lastBuffHtml) {
        lastBuffHtml = nextBuffHtml;
        if (nextBuffHtml.length > 0) {
          buffPillEl.style.display = "flex";
          buffPillEl.innerHTML = nextBuffHtml;
        } else {
          buffPillEl.style.display = "none";
        }
      }

      if (bossDeathTimer > 0) {
        bossDeathTimer -= rawDt;
        if (bossDeathTimer <= 0) {
          bossDeathTimer = -1;
          showVictory();
        }
      }

      hud.update({
        className: currentClass.name,
        level: combat.level,
        hp: combat.hp,
        maxHp: combat.maxHp,
        mp: combat.mp,
        maxMp: combat.maxMp,
        xp: combat.xp,
        xpNext: combat.xpNext,
        gold: inventory.gold,
        statPoints: combat.statPoints,
        floor: floorState.floorId,
      });

      const cs = activeSkills ?? currentClass.skills;
      const dodgeDef = SKILL_SLOTS.find((s) => s.id === "dodge")!;
      skillsHud.update([
        { id: "melee", name: cs.melee.name, key: cs.melee.key, icon: cs.melee.icon, cd: combat.cooldowns.melee, cdMax: cs.melee.cooldown, cost: cs.melee.mpCost, lockedLevel: combat.level < cs.melee.unlockLevel ? cs.melee.unlockLevel : undefined },
        { id: "cleave", name: cs.cleave.name, key: cs.cleave.key, icon: cs.cleave.icon, cd: combat.cooldowns.cleave, cdMax: cs.cleave.cooldown, cost: cs.cleave.mpCost, lockedLevel: combat.level < cs.cleave.unlockLevel ? cs.cleave.unlockLevel : undefined },
        { id: "bolt", name: cs.bolt.name, key: cs.bolt.key, icon: cs.bolt.icon, cd: combat.cooldowns.bolt, cdMax: cs.bolt.cooldown, cost: cs.bolt.mpCost, lockedLevel: combat.level < cs.bolt.unlockLevel ? cs.bolt.unlockLevel : undefined },
        { id: "heal", name: cs.heal.name, key: cs.heal.key, icon: cs.heal.icon, cd: combat.cooldowns.heal, cdMax: cs.heal.cooldown, cost: cs.heal.mpCost, lockedLevel: combat.level < cs.heal.unlockLevel ? cs.heal.unlockLevel : undefined },
        { id: "dodge", name: dodgeDef.name, key: dodgeDef.key, icon: dodgeDef.icon, cd: combat.cooldowns.dodge, cdMax: dodgeDef.cooldown, cost: 0 },
        { id: "potion", name: "Potion", key: "Q", icon: "assets/ui/icon_potion.png", cd: potionCd, cdMax: POTION_CD, cost: 0, count: inventory.potionsHp },
        { id: "mana_potion", name: "Mana Potion", key: "R", icon: "assets/ui/icon_mana.png", cd: manaPotionCd, cdMax: POTION_CD, cost: 0, count: inventory.potionsMp },
      ]);

      if (panels.openPanels().length > 0) {
        panels.update(panelData());
      }
      touchControls.setInteractPrompt(promptEl.style.display !== "none" ? promptEl.textContent : null);
    } else {
      touchControls.setVisible(false);
    }

    renderer.render(scene, followCamera.camera);
  }

  requestAnimationFrame(animate);
}

boot().catch((err) => {
  const root = document.getElementById("app")!;
  const div = document.createElement("pre");
  div.style.cssText =
    "position:fixed;inset:0;padding:24px;color:#ffb0a0;background:#1a1014;font-size:13px;overflow:auto;white-space:pre-wrap;z-index:99;";
  div.textContent = `Unsurveyed failed to boot:\n\n${err?.stack ?? err}`;
  root.appendChild(div);
  console.error(err);
});
