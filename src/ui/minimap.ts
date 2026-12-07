// Zoomed local top-right minimap + [M] Full-Floor Explored Map overlay.
import { isTownRoom, type DungeonPlan, type RoomType } from "../dungeon/generator";

export interface MinimapMarker {
  x: number;
  z: number;
  color: string;
  label?: string;
}

export interface MinimapState {
  playerX: number;
  playerZ: number;
  explored: Set<number>;
  bountyTarget?: { x: number; z: number; label: string } | null;
}

export interface Minimap {
  update: (state: MinimapState) => void;
  toggleFullMap: (force?: boolean) => void;
  isFullMapOpen: () => boolean;
  dispose: () => void;
}

const MINI_SIZE = 196;
const FULL_SIZE = 520;
const LOCAL_VIEW_TILES = 16; // shows ~16x16 tiles around the player in the local minimap

function roomColors(type: RoomType): { fill: string; stroke: string; shortLabel?: string; fullLabel?: string } {
  switch (type) {
    case "start":
      return { fill: "rgba(92,158,104,0.9)", stroke: "rgba(176,242,184,0.95)", shortLabel: "SQ", fullLabel: "Square" };
    case "town_tavern":
      return { fill: "rgba(184,126,72,0.88)", stroke: "rgba(255,216,154,0.95)", shortLabel: "TAV", fullLabel: "Tavern" };
    case "town_market":
      return { fill: "rgba(196,154,62,0.88)", stroke: "rgba(255,232,140,0.95)", shortLabel: "MKT", fullLabel: "Bazaar" };
    case "town_barracks":
      return { fill: "rgba(78,136,156,0.88)", stroke: "rgba(164,228,248,0.95)", shortLabel: "WTC", fullLabel: "Watch" };
    case "stairs":
      return { fill: "rgba(140,100,204,0.92)", stroke: "rgba(224,194,255,0.95)", fullLabel: "Descent" };
    case "treasure":
      return { fill: "rgba(212,152,52,0.9)", stroke: "rgba(255,220,136,0.95)" };
    default:
      return { fill: "rgba(154,122,78,0.84)", stroke: "rgba(238,208,154,0.88)" };
  }
}

export function createMinimap(container: HTMLElement, plan: DungeonPlan): Minimap {
  if (!document.getElementById("hc-minimap-responsive")) {
    const style = document.createElement("style");
    style.id = "hc-minimap-responsive";
    style.textContent = `
      @media (max-width: 960px), (pointer: coarse) {
        #hud-minimap {
          transform: scale(0.48);
          transform-origin: top right;
          top: max(8px, env(safe-area-inset-top)) !important;
          right: max(10px, min(env(safe-area-inset-right), 16px)) !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // ---- Local Top-Right Minimap ----
  const wrap = document.createElement("div");
  wrap.id = "hud-minimap";
  wrap.style.cssText =
    `position:fixed;top:14px;right:14px;width:${MINI_SIZE}px;height:${MINI_SIZE}px;pointer-events:auto;cursor:pointer;touch-action:manipulation;font-family:system-ui,sans-serif;z-index:45;`;

  const frame = document.createElement("div");
  frame.style.cssText =
    "position:absolute;inset:0;background:rgba(12,10,18,0.86);border:1px solid #59462c;border-radius:9px;box-shadow:0 4px 20px rgba(0,0,0,0.55);overflow:hidden;";

  const miniCanvas = document.createElement("canvas");
  miniCanvas.width = MINI_SIZE * 2;
  miniCanvas.height = MINI_SIZE * 2;
  miniCanvas.style.cssText = `width:${MINI_SIZE}px;height:${MINI_SIZE}px;display:block;`;
  frame.appendChild(miniCanvas);

  const hint = document.createElement("div");
  hint.style.cssText =
    "position:absolute;right:6px;bottom:4px;font-size:10px;font-weight:700;letter-spacing:0.08em;color:rgba(240,217,168,0.85);background:rgba(12,10,18,0.75);padding:1px 5px;border-radius:4px;";
  hint.textContent = "[M] MAP";
  frame.appendChild(hint);

  wrap.appendChild(frame);
  container.appendChild(wrap);

  // ---- Full-Floor Explored Map Modal ([M]) ----
  const fullBackdrop = document.createElement("div");
  fullBackdrop.style.cssText =
    "position:fixed;inset:0;z-index:82;display:none;align-items:center;justify-content:center;background:rgba(7,5,12,0.72);font-family:system-ui,sans-serif;color:#f4efe6;";

  const fullBox = document.createElement("div");
  fullBox.style.cssText =
    "background:rgba(16,12,24,0.97);border:1px solid #8a6c3e;border-radius:12px;padding:16px 20px;box-shadow:0 18px 56px rgba(0,0,0,0.82);display:flex;flex-direction:column;align-items:center;gap:10px;";

  const fullHeader = document.createElement("div");
  fullHeader.style.cssText =
    "width:100%;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(138,108,62,0.45);padding-bottom:8px;";
  fullHeader.innerHTML = `
    <span style="font-size:15px;font-weight:800;letter-spacing:0.14em;color:#f3d286;text-transform:uppercase;">Explored Floor Map</span>
    <button data-close style="background:transparent;border:1px solid #6b5634;color:#f0d9a8;border-radius:6px;padding:3px 10px;cursor:pointer;font-size:11px;">[M / ESC] Close</button>
  `;
  fullBox.appendChild(fullHeader);

  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = FULL_SIZE * 2;
  fullCanvas.height = FULL_SIZE * 2;
  fullCanvas.style.cssText = `width:min(${FULL_SIZE}px,78vw);height:min(${FULL_SIZE}px,78vw);background:rgba(9,7,14,0.9);border:1px solid rgba(138,108,62,0.35);border-radius:8px;display:block;`;
  fullBox.appendChild(fullCanvas);

  const legend = document.createElement("div");
  legend.style.cssText =
    "display:flex;flex-wrap:wrap;gap:14px;font-size:11px;color:#c7bba8;justify-content:center;";
  legend.innerHTML = `
    <span><b style="color:#7ef09c;">■</b> Town</span>
    <span><b style="color:#d8b074;">■</b> Crypt</span>
    <span><b style="color:#f5b842;">■</b> Treasure</span>
    <span><b style="color:#c9a2ff;">◆</b> Descent</span>
    <span><b style="color:#ff5a5a;">★</b> Bounty</span>
    <span><b style="color:#ffd27a;">●</b> You</span>
  `;
  fullBox.appendChild(legend);

  fullBackdrop.appendChild(fullBox);
  container.appendChild(fullBackdrop);

  const miniCtx = miniCanvas.getContext("2d")!;
  miniCtx.scale(2, 2);
  const fullCtx = fullCanvas.getContext("2d")!;
  fullCtx.scale(2, 2);

  const worldW = plan.gridW * 4;
  const worldH = plan.gridH * 4;
  const minX = -worldW / 2;
  const minZ = -worldH / 2;

  const stairsRoom = plan.rooms.find((r) => r.type === "stairs");
  const stairsWx = (plan.stairs.x - plan.gridW / 2 + 0.5) * 4;
  const stairsWz = (plan.stairs.z - plan.gridH / 2 + 0.5) * 4;

  let pulse = 0;
  let fullOpen = false;
  let lastState: MinimapState | null = null;
  let lastDrawMs = 0;
  let lastPlayerX = NaN;
  let lastPlayerZ = NaN;
  let lastExploredSize = -1;
  let lastBountyKey = "";

  // Precompute adjacent room IDs per corridor once at floor load (eliminates triple nested loop every frame).
  const corridorAdjRooms: number[][] = plan.corridors.map((corridor) => {
    const adj = new Set<number>();
    for (let dz = 0; dz < corridor.h; dz++) {
      for (let dx = 0; dx < corridor.w; dx++) {
        const cx = corridor.x + dx;
        const cy = corridor.z + dz;
        for (const room of plan.rooms) {
          if (
            cx >= room.x - 1 &&
            cx < room.x + room.w + 1 &&
            cy >= room.z - 1 &&
            cy < room.z + room.h + 1
          ) {
            adj.add(room.id);
          }
        }
      }
    }
    return [...adj];
  });

  function corridorVisible(corridorIdx: number, explored: Set<number>): boolean {
    const adj = corridorAdjRooms[corridorIdx];
    for (let i = 0; i < adj.length; i++) {
      if (explored.has(adj[i])) return true;
    }
    return false;
  }

  function renderMap(
    ctx: CanvasRenderingContext2D,
    size: number,
    state: MinimapState,
    scale: number,
    originWx: number,
    originWz: number,
    isFull: boolean
  ): void {
    ctx.clearRect(0, 0, size, size);
    const toPx = (wx: number, wz: number) => ({
      x: (wx - originWx) * scale,
      y: (wz - originWz) * scale,
    });

    // Explored corridors
    ctx.fillStyle = "rgba(154,124,84,0.48)";
    for (let ci = 0; ci < plan.corridors.length; ci++) {
      if (!corridorVisible(ci, state.explored)) continue;
      const corridor = plan.corridors[ci];
      const p = toPx(minX + corridor.x * 4, minZ + corridor.z * 4);
      ctx.fillRect(p.x, p.y, corridor.w * 4 * scale, corridor.h * 4 * scale);
    }

    // Explored rooms (town rooms always visible once floor loaded)
    for (const room of plan.rooms) {
      if (!state.explored.has(room.id) && !isTownRoom(room.type)) continue;
      const p = toPx(minX + room.x * 4, minZ + room.z * 4);
      const rw = room.w * 4 * scale;
      const rh = room.h * 4 * scale;
      const col = roomColors(room.type);
      ctx.fillStyle = col.fill;
      ctx.fillRect(p.x, p.y, rw, rh);
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(p.x + 0.5, p.y + 0.5, rw - 1, rh - 1);

      const label = isFull ? col.fullLabel : col.shortLabel;
      if (label && rw >= 16) {
        ctx.fillStyle = "rgba(16,12,22,0.88)";
        ctx.font = `700 ${isFull ? 10 : 8}px system-ui,sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, p.x + rw / 2, p.y + rh / 2);
      }
    }

    // Stairs diamond marker
    if (stairsRoom && state.explored.has(stairsRoom.id)) {
      const sp = toPx(stairsWx, stairsWz);
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#c9a2ff";
      const d = isFull ? 5.2 : 3.8;
      ctx.fillRect(-d, -d, d * 2, d * 2);
      ctx.restore();
    }

    // Bounty target pulsing crimson beacon (visible once bounty accepted)
    if (state.bountyTarget) {
      const bp = toPx(state.bountyTarget.x, state.bountyTarget.z);
      const r = (isFull ? 6.5 : 4.5) + Math.sin(pulse * 1.4) * 1.8;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, r + 3, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,68,68,0.28)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, isFull ? 4.4 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = "#ff4e4e";
      ctx.fill();
      ctx.strokeStyle = "#fff1c2";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Player pulsing gold marker
    const pp = toPx(state.playerX, state.playerZ);
    const glow = (isFull ? 5.5 : 4.2) + Math.sin(pulse) * 1.5;
    ctx.beginPath();
    ctx.arc(pp.x, pp.y, glow + 3, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,188,80,0.26)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(pp.x, pp.y, isFull ? 4.5 : 3.6, 0, Math.PI * 2);
    ctx.fillStyle = "#ffd27a";
    ctx.fill();
    ctx.strokeStyle = "#1a1206";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  function toggleFullMap(force?: boolean): void {
    const next = force !== undefined ? force : !fullOpen;
    fullOpen = next;
    fullBackdrop.style.display = fullOpen ? "flex" : "none";
    if (fullOpen && lastState) {
      const fullScale = (FULL_SIZE - 20) / Math.max(worldW, worldH);
      renderMap(fullCtx, FULL_SIZE, lastState, fullScale, minX - 10 / fullScale, minZ - 10 / fullScale, true);
    }
  }

  wrap.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFullMap();
  });
  fullHeader.querySelector("[data-close]")?.addEventListener("click", () => toggleFullMap(false));
  fullBackdrop.addEventListener("click", (e) => {
    if (e.target === fullBackdrop) toggleFullMap(false);
  });

  return {
    toggleFullMap,
    isFullMapOpen: () => fullOpen,
    dispose: () => {
      wrap.remove();
      fullBackdrop.remove();
    },
    update: (state) => {
      lastState = state;
      const now = performance.now();
      const bountyKey = state.bountyTarget
        ? `${state.bountyTarget.x.toFixed(1)},${state.bountyTarget.z.toFixed(1)}`
        : "";
      const moved =
        Math.abs(state.playerX - lastPlayerX) > 0.35 ||
        Math.abs(state.playerZ - lastPlayerZ) > 0.35;
      const changed =
        state.explored.size !== lastExploredSize ||
        bountyKey !== lastBountyKey ||
        moved;
      if (!changed && now - lastDrawMs < 66) return;

      const elapsedMs = lastDrawMs > 0 ? Math.min(200, now - lastDrawMs) : 16.6;
      pulse += elapsedMs * 0.0036;
      lastDrawMs = now;
      lastPlayerX = state.playerX;
      lastPlayerZ = state.playerZ;
      lastExploredSize = state.explored.size;
      lastBountyKey = bountyKey;

      // Zoomed local minimap centered smoothly on the player
      const localSpanWorld = LOCAL_VIEW_TILES * 4;
      const localScale = MINI_SIZE / localSpanWorld;
      const localOriginX = state.playerX - localSpanWorld / 2;
      const localOriginZ = state.playerZ - localSpanWorld / 2;
      renderMap(miniCtx, MINI_SIZE, state, localScale, localOriginX, localOriginZ, false);

      if (fullOpen) {
        const fullScale = (FULL_SIZE - 20) / Math.max(worldW, worldH);
        renderMap(fullCtx, FULL_SIZE, state, fullScale, minX - 10 / fullScale, minZ - 10 / fullScale, true);
      }
    },
  };
}
