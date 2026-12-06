// Character (C) and Inventory (I) panels with tooltips + equip/unequip.
import type { LootItem } from "../rpg/loot";
import { itemTooltip, resolveItemIcon } from "../rpg/loot";
import type { Stats } from "../rpg/stats";
import type { GearSlot } from "../rpg/inventory";

export interface PanelData {
  className: string;
  level: number;
  xp: number;
  xpNext: number;
  statPoints: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  gold: number;
  potionsHp: number;
  potionsMp: number;
  stats: Stats; // base stats
  gear: Partial<Stats>; // equipment bonuses
  weapon: LootItem | null;
  armor: LootItem | null;
  items: LootItem[];
}

export interface PanelActions {
  onAllocate: (stat: keyof Stats) => boolean;
  onEquip: (id: string) => void;
  onUnequip: (slot: GearSlot) => void;
}

export interface Panels {
  toggle: (name: "character" | "inventory") => void;
  isOpen: (name: "character" | "inventory") => boolean;
  openPanels: () => string[];
  /** Cheap per-frame vitals update (no DOM rebuild). */
  update: (d: PanelData) => void;
  /** Full rebuild of dynamic content (on state changes). */
  refresh: (d: PanelData) => void;
}

const RARITY_CSS: Record<string, string> = {
  common: "#b8b8c0",
  uncommon: "#5ee06a",
  rare: "#4fa8ff",
  epic: "#c77bff",
};

function rarityColor(rarity: string): string {
  return RARITY_CSS[rarity] ?? "#f4efe6";
}

export function createPanels(container: HTMLElement, actions: PanelActions): Panels {
  if (!document.getElementById("hc-panels-responsive")) {
    const style = document.createElement("style");
    style.id = "hc-panels-responsive";
    style.textContent = `
      @media (max-width: 960px), (pointer: coarse) {
        #panel-character, #panel-inventory {
          left: 50% !important;
          right: auto !important;
          top: 50% !important;
          transform: translate(-50%, -50%) !important;
          width: min(320px, 92vw) !important;
          max-height: 80dvh !important;
          overflow-y: auto !important;
          touch-action: pan-y !important;
          box-sizing: border-box !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  const root = document.createElement("div");
  root.style.cssText =
    "position:fixed;inset:0;pointer-events:none;font-family:system-ui,-apple-system,sans-serif;color:#f4efe6;z-index:70;";

  const backdrop = document.createElement("div");
  backdrop.id = "panels-backdrop";
  backdrop.style.cssText =
    "position:fixed;inset:0;background:rgba(8,6,12,0.52);display:none;pointer-events:auto;touch-action:manipulation;";
  root.appendChild(backdrop);

  // Tooltip (shared)
  const tooltip = document.createElement("div");
  tooltip.style.cssText =
    "position:fixed;display:none;max-width:260px;pointer-events:none;background:rgba(16,12,22,0.95);border:1px solid #5a4c3e;border-radius:6px;padding:8px 10px;font-size:12px;line-height:1.5;box-shadow:0 4px 16px rgba(0,0,0,0.6);z-index:90;white-space:pre-line;";
  root.appendChild(tooltip);

  // Character panel
  const character = document.createElement("div");
  character.id = "panel-character";
  character.style.cssText =
    "position:absolute;top:50%;left:24px;transform:translateY(-50%);width:300px;pointer-events:auto;display:none;background:rgba(18,14,26,0.92);border:1px solid #4a3b26;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,0.6);padding:16px;";
  character.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #3d3348;padding-bottom:8px;margin-bottom:10px;gap:8px;">
      <div class="char-title" style="font-size:18px;letter-spacing:0.12em;text-transform:uppercase;color:#f0d9a8;"></div>
      <div style="display:flex;align-items:center;gap:8px;">
        <div class="char-level" style="font-size:12px;color:#d8cfc0;"></div>
        <button type="button" data-close-char style="min-width:34px;min-height:34px;background:rgba(48,36,24,0.88);border:1px solid #8a6c3e;color:#f0d9a8;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:14px;font-weight:700;touch-action:manipulation;">✕</button>
      </div>
    </div>
    <div class="xp-wrap" style="margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;font-size:10px;color:#b8ad9d;margin-bottom:3px;"><span>XP</span><span class="xp-text"></span></div>
      <div style="height:7px;background:#1d1728;border:1px solid #3d3348;border-radius:3px;overflow:hidden;"><div class="xp-fill" style="height:100%;width:0%;background:linear-gradient(90deg,#7a4fd0,#b07cff);transition:width 0.2s ease;"></div></div>
    </div>
    <div class="stat-points" style="margin-bottom:8px;font-size:12px;color:#ffd24a;"></div>
    <div class="stats-list"></div>
    <div class="char-gold" style="margin-top:10px;font-size:13px;color:#ffd24a;display:flex;align-items:center;gap:6px;"></div>
    <div style="margin-top:8px;font-size:10px;color:#8b8172;letter-spacing:0.06em;">[C] close · spend points with +</div>
  `;
  root.appendChild(character);

  // Inventory panel
  const inventory = document.createElement("div");
  inventory.id = "panel-inventory";
  inventory.style.cssText =
    "position:absolute;top:50%;right:24px;transform:translateY(-50%);width:320px;pointer-events:auto;display:none;background:rgba(18,14,26,0.92);border:1px solid #4a3b26;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,0.6);padding:16px;max-height:82vh;overflow-y:auto;";
  inventory.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #3d3348;padding-bottom:8px;margin-bottom:10px;">
      <span style="font-size:18px;letter-spacing:0.12em;text-transform:uppercase;color:#f0d9a8;">Inventory</span>
      <button type="button" data-close-inv style="min-width:34px;min-height:34px;background:rgba(48,36,24,0.88);border:1px solid #8a6c3e;color:#f0d9a8;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:14px;font-weight:700;touch-action:manipulation;">✕</button>
    </div>
    <div class="inv-gold" style="display:flex;align-items:center;gap:6px;font-size:14px;color:#ffd24a;margin-bottom:8px;"></div>
    <div class="inv-potions" style="display:flex;gap:10px;margin-bottom:10px;font-size:12px;"></div>
    <div style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#b8ad9d;margin-bottom:6px;">Equipped</div>
    <div class="inv-equipped" style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px;"></div>
    <div style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#b8ad9d;margin-bottom:6px;">Bag</div>
    <div class="inv-items" style="display:flex;flex-direction:column;gap:6px;"></div>
    <div style="margin-top:10px;font-size:10px;color:#8b8172;letter-spacing:0.06em;">[I] close · hover items for details</div>
  `;
  root.appendChild(inventory);

  container.appendChild(root);

  const open = { character: false, inventory: false };
  let openedAt = 0;

  const STAT_LABEL: Record<keyof Stats, string> = { str: "STR", int: "INT", dex: "DEX", vit: "VIT" };
  const RARITY_BG: Record<string, string> = {
    common: "rgba(184,184,192,0.10)",
    uncommon: "rgba(94,224,106,0.10)",
    rare: "rgba(79,168,255,0.12)",
    epic: "rgba(199,123,255,0.14)",
  };

  function fmtStat(d: PanelData, key: keyof Stats): string {
    const base = d.stats[key];
    const gear = d.gear[key] ?? 0;
    return gear > 0 ? `${base} <span style="color:#7dffb0">+${gear}</span>` : `${base}`;
  }

  function potionIcon(): string {
    return "assets/ui/icon_potion.png";
  }

  function manaIcon(): string {
    return "assets/ui/icon_mana.png";
  }

  function goldIcon(): string {
    return "assets/ui/icon_gold.png";
  }

  function showTooltip(e: MouseEvent, html: string): void {
    tooltip.innerHTML = html;
    tooltip.style.display = "block";
    const pad = 14;
    const x = e.clientX + pad;
    const y = e.clientY + pad;
    const rect = tooltip.getBoundingClientRect();
    tooltip.style.left = `${Math.min(x, window.innerWidth - rect.width - 8)}px`;
    tooltip.style.top = `${Math.min(y, window.innerHeight - rect.height - 8)}px`;
  }

  function hideTooltip(): void {
    tooltip.style.display = "none";
  }

  function renderCharacter(d: PanelData): void {
    character.querySelector<HTMLElement>(".char-title")!.textContent = d.className;
    character.querySelector<HTMLElement>(".char-level")!.textContent = `Lv ${d.level}`;
    character.querySelector<HTMLElement>(".xp-text")!.textContent = `${d.xp} / ${d.xpNext}`;
    character.querySelector<HTMLElement>(".xp-fill")!.style.width = `${Math.round((d.xp / Math.max(1, d.xpNext)) * 100)}%`;
    character.querySelector<HTMLElement>(".stat-points")!.innerHTML =
      d.statPoints > 0
        ? `<span style="color:#ffd24a">${d.statPoints} stat point${d.statPoints > 1 ? "s" : ""} available</span>`
        : `<span style="color:#8b8172">No unspent stat points</span>`;
    const list = character.querySelector<HTMLElement>(".stats-list")!;
    list.innerHTML = "";
    for (const key of ["str", "int", "dex", "vit"] as (keyof Stats)[]) {
      const row = document.createElement("div");
      row.style.cssText =
        "display:flex;align-items:center;justify-content:space-between;padding:5px 8px;border:1px solid #2c2536;border-radius:6px;margin-bottom:5px;background:rgba(28,22,38,0.6);";
      const label = document.createElement("div");
      label.style.cssText = "font-size:13px;letter-spacing:0.08em;";
      label.innerHTML = `<strong style="color:#f0d9a8">${STAT_LABEL[key]}</strong> <span style="color:#b8ad9d;margin-left:8px">${fmtStat(d, key)}</span>`;
      const btn = document.createElement("button");
      btn.textContent = "+";
      btn.style.cssText =
        `width:26px;height:26px;border-radius:5px;border:1px solid ${d.statPoints > 0 ? "#6b5433" : "#3d3348"};background:${d.statPoints > 0 ? "#33262a" : "#1d1728"};color:${d.statPoints > 0 ? "#ffd24a" : "#5a4c5e"};font-size:16px;font-weight:700;cursor:${d.statPoints > 0 ? "pointer" : "default"};`;
      btn.disabled = d.statPoints <= 0;
      btn.addEventListener("click", () => {
        if (actions.onAllocate(key)) refreshLast();
      });
      row.appendChild(label);
      row.appendChild(btn);
      list.appendChild(row);
    }
    character.querySelector<HTMLElement>(".char-gold")!.innerHTML = `<img src="${goldIcon()}" style="width:18px;height:18px;object-fit:contain;" alt=""> <span>${d.gold} gold</span>`;
  }

  function gearCard(item: LootItem, slot: GearSlot, equipped: boolean): HTMLDivElement {
    const row = document.createElement("div");
    row.style.cssText = `display:flex;align-items:center;gap:8px;padding:6px;border:1px solid ${rarityColor(item.rarity)}44;border-radius:6px;background:${RARITY_BG[item.rarity] ?? "rgba(28,22,38,0.6)"};`;
    const img = document.createElement("img");
    img.src = resolveItemIcon(item);
    img.style.cssText = "width:34px;height:34px;object-fit:contain;";
    const info = document.createElement("div");
    info.style.cssText = "flex:1;min-width:0;";
    info.innerHTML = `<div style="font-size:12px;font-weight:700;color:${rarityColor(item.rarity)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${item.name}</div><div style="font-size:10px;color:#b8ad9d;">${item.kind === "weapon" ? "Weapon" : "Armor"}</div>`;
    const btn = document.createElement("button");
    btn.textContent = equipped ? "Unequip" : "Equip";
    btn.style.cssText =
      "padding:4px 8px;font-size:10px;border-radius:4px;border:1px solid #6b5433;background:#33262a;color:#f0d9a8;cursor:pointer;";
    btn.addEventListener("click", () => {
      if (equipped) actions.onUnequip(slot);
      else actions.onEquip(item.id);
      refreshLast();
    });
    row.appendChild(img);
    row.appendChild(info);
    row.appendChild(btn);
    row.addEventListener("mouseenter", (e) => showTooltip(e, itemTooltip(item)));
    row.addEventListener("mousemove", (e) => showTooltip(e, itemTooltip(item)));
    row.addEventListener("mouseleave", hideTooltip);
    return row;
  }

  function renderInventory(d: PanelData): void {
    inventory.querySelector<HTMLElement>(".inv-gold")!.innerHTML = `<img src="${goldIcon()}" style="width:20px;height:20px;object-fit:contain;" alt=""> <span>${d.gold} gold</span>`;
    inventory.querySelector<HTMLElement>(".inv-potions")!.innerHTML = `
      <span style="display:flex;align-items:center;gap:4px;"><img src="${potionIcon()}" style="width:18px;height:18px;object-fit:contain;" alt=""> HP x${d.potionsHp}</span>
      <span style="display:flex;align-items:center;gap:4px;"><img src="${manaIcon()}" style="width:18px;height:18px;object-fit:contain;" alt=""> MP x${d.potionsMp}</span>
    `;
    const equipped = inventory.querySelector<HTMLElement>(".inv-equipped")!;
    equipped.innerHTML = "";
    if (!d.weapon && !d.armor) {
      equipped.innerHTML = `<div style="font-size:11px;color:#8b8172;padding:4px 0;">No gear equipped</div>`;
    }
    if (d.weapon) equipped.appendChild(gearCard(d.weapon, "weapon", true));
    if (d.armor) equipped.appendChild(gearCard(d.armor, "armor", true));

    const items = inventory.querySelector<HTMLElement>(".inv-items")!;
    items.innerHTML = "";
    if (d.items.length === 0) {
      items.innerHTML = `<div style="font-size:11px;color:#8b8172;padding:4px 0;">Bag is empty - loot barrels, chests and slain foes</div>`;
    }
    for (const item of d.items) {
      if (item.kind !== "weapon" && item.kind !== "armor") continue;
      items.appendChild(gearCard(item, item.kind, false));
    }
  }

  let lastData: PanelData | null = null;

  function refresh(d: PanelData): void {
    lastData = d;
    renderCharacter(d);
    renderInventory(d);
  }

  function refreshLast(): void {
    if (lastData) refresh(lastData);
  }

  function updateVitals(d: PanelData): void {
    // Cheap vitals refresh without rebuilding the stat rows
    if (!lastData) lastData = d;
    const xpText = character.querySelector<HTMLElement>(".xp-text");
    if (xpText && d.xp !== lastData.xp) refresh(d);
  }

  const isCompactViewport = () =>
    window.innerWidth <= 960 || (window.matchMedia?.("(pointer: coarse)").matches ?? false);

  const setPanelDisplay = () => {
    character.style.display = open.character ? "block" : "none";
    inventory.style.display = open.inventory ? "block" : "none";
    backdrop.style.display = (open.character || open.inventory) && isCompactViewport() ? "block" : "none";
    if (!open.character && !open.inventory) hideTooltip();
  };

  const closeAll = (e: Event) => {
    e.stopPropagation();
    if (e.type === "pointerdown") e.preventDefault();
    if (performance.now() - openedAt < 280) return;
    open.character = false;
    open.inventory = false;
    setPanelDisplay();
  };
  backdrop.addEventListener("pointerdown", closeAll);
  backdrop.addEventListener("click", closeAll);

  const closeChar = (e: Event) => {
    e.stopPropagation();
    if (e.type === "pointerdown") e.preventDefault();
    open.character = false;
    setPanelDisplay();
  };
  const closeInv = (e: Event) => {
    e.stopPropagation();
    if (e.type === "pointerdown") e.preventDefault();
    open.inventory = false;
    setPanelDisplay();
  };

  const charCloseBtn = character.querySelector("[data-close-char]");
  charCloseBtn?.addEventListener("pointerdown", closeChar);
  charCloseBtn?.addEventListener("click", closeChar);

  const invCloseBtn = inventory.querySelector("[data-close-inv]");
  invCloseBtn?.addEventListener("pointerdown", closeInv);
  invCloseBtn?.addEventListener("click", closeInv);

  return {
    toggle(name) {
      open[name] = !open[name];
      if (open[name]) {
        openedAt = performance.now();
        if (window.innerWidth <= 960) {
          const other = name === "character" ? "inventory" : "character";
          open[other] = false;
        }
      }
      setPanelDisplay();
    },
    isOpen(name) {
      return open[name];
    },
    openPanels() {
      const out: string[] = [];
      if (open.character) out.push("character");
      if (open.inventory) out.push("inventory");
      return out;
    },
    update(d) {
      if (!lastData) lastData = d;
      if (open.character) updateVitals(d);
      if (open.inventory) {
        // gold/potions can change via pickups - refresh cheap lines
        const goldLine = inventory.querySelector<HTMLElement>(".inv-gold");
        if (goldLine && d.gold !== lastData.gold) refresh(d);
        const pot = inventory.querySelector<HTMLElement>(".inv-potions");
        if (pot && (d.potionsHp !== lastData.potionsHp || d.potionsMp !== lastData.potionsMp)) refresh(d);
      }
    },
    refresh,
  };
}
