// Hotbar: 1=Cleave, 2=Bolt, 3=Heal, Q=Potion. Slash/Dodge shown as info chips.
// Cooldown sweeps via conic-gradient overlay.

export interface SkillSlotData {
  id: string;
  name: string;
  key: string;
  icon: string;
  cd: number;
  cdMax: number;
  cost: number;
  count?: number;
  lockedLevel?: number;
}

export interface SkillsHud {
  root: HTMLElement;
  update: (slots: SkillSlotData[]) => void;
}

function slotEl(slot: SkillSlotData, onActivate?: (id: string) => void): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "skill-slot";
  el.style.cssText =
    "position:relative;width:52px;height:52px;border-radius:8px;border:1px solid #4a3b26;background:rgba(22,18,30,0.82);box-shadow:0 2px 10px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;overflow:hidden;pointer-events:auto;cursor:pointer;touch-action:manipulation;";
  el.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    onActivate?.(el.dataset.slotId ?? slot.id);
  });
  el.dataset.slotId = slot.id;
  const img = document.createElement("img");
  img.src = slot.icon;
  img.alt = slot.name;
  img.style.cssText = "width:36px;height:36px;object-fit:contain;filter:drop-shadow(0 0 4px rgba(0,0,0,0.6));";
  const key = document.createElement("span");
  key.className = "slot-key";
  key.textContent = slot.key;
  key.style.cssText =
    "position:absolute;top:2px;left:4px;font-size:10px;font-weight:700;color:#f0d9a8;text-shadow:0 1px 2px rgba(0,0,0,0.9);";
  const cd = document.createElement("div");
  cd.className = "cd-overlay";
  cd.style.cssText =
    "position:absolute;inset:0;background:conic-gradient(rgba(8,6,12,0.82) var(--pct,0%), transparent var(--pct,0%));display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;color:#d8cfc0;";
  const count = document.createElement("span");
  count.className = "slot-count";
  count.style.cssText =
    "position:absolute;bottom:2px;right:4px;font-size:10px;font-weight:700;color:#f4efe6;text-shadow:0 1px 2px rgba(0,0,0,0.9);";
  el.appendChild(img);
  el.appendChild(key);
  el.appendChild(cd);
  el.appendChild(count);
  return el;
}

export function createSkillsHud(container: HTMLElement, onActivate?: (id: string) => void): SkillsHud {
  if (!document.getElementById("hc-skills-responsive")) {
    const style = document.createElement("style");
    style.id = "hc-skills-responsive";
    style.textContent = `
      @media (max-width: 960px), (pointer: coarse) {
        #hud-skills {
          right: max(12px, min(env(safe-area-inset-right), 18px)) !important;
          bottom: max(12px, env(safe-area-inset-bottom)) !important;
        }
        #hud-skills > div {
          position: relative !important;
          display: block !important;
          width: 196px !important;
          height: 190px !important;
          pointer-events: none !important;
        }
        #hud-skills .skill-slot {
          position: absolute !important;
          border-radius: 50% !important;
          width: 46px !important;
          height: 46px !important;
          background: rgba(16, 12, 24, 0.78) !important;
          border: 1.5px solid rgba(180, 146, 86, 0.65) !important;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55) !important;
        }
        #hud-skills .skill-slot img {
          width: 28px !important;
          height: 28px !important;
        }
        #hud-skills .skill-slot .cd-overlay {
          border-radius: 50% !important;
          font-size: 11px !important;
        }
        #hud-skills .skill-slot .slot-count {
          bottom: 3px !important;
          right: 6px !important;
          font-size: 9px !important;
        }
        #hud-skills .skill-slot[data-slot-id="melee"] {
          right: 4px !important;
          bottom: 4px !important;
          width: 64px !important;
          height: 64px !important;
          border: 2px solid #e2b862 !important;
          background: radial-gradient(circle at 35% 30%, rgba(92, 62, 24, 0.9), rgba(20, 14, 28, 0.88)) !important;
          box-shadow: 0 0 14px rgba(226, 184, 98, 0.35), 0 4px 16px rgba(0, 0, 0, 0.6) !important;
        }
        #hud-skills .skill-slot[data-slot-id="melee"] img {
          width: 38px !important;
          height: 38px !important;
        }
        #hud-skills .skill-slot[data-slot-id="cleave"] { right: 91px !important; bottom: 13px !important; }
        #hud-skills .skill-slot[data-slot-id="bolt"] { right: 68px !important; bottom: 68px !important; }
        #hud-skills .skill-slot[data-slot-id="heal"] { right: 13px !important; bottom: 91px !important; }
        #hud-skills .skill-slot[data-slot-id="dodge"] {
          right: 146px !important;
          bottom: 12px !important;
          width: 42px !important;
          height: 42px !important;
        }
        #hud-skills .skill-slot[data-slot-id="dodge"] img {
          width: 24px !important;
          height: 24px !important;
        }
        #hud-skills .skill-slot[data-slot-id="potion"] {
          right: 76px !important;
          bottom: 126px !important;
          width: 36px !important;
          height: 36px !important;
        }
        #hud-skills .skill-slot[data-slot-id="mana_potion"] {
          right: 26px !important;
          bottom: 148px !important;
          width: 36px !important;
          height: 36px !important;
        }
        #hud-skills .skill-slot[data-slot-id="potion"] img,
        #hud-skills .skill-slot[data-slot-id="mana_potion"] img {
          width: 22px !important;
          height: 22px !important;
        }
      }
      @media (pointer: coarse) {
        #hud-skills .slot-key { display: none !important; }
      }
    `;
    document.head.appendChild(style);
  }

  const root = document.createElement("div");
  root.id = "hud-skills";
  root.style.cssText =
    "position:fixed;right:16px;bottom:14px;display:flex;gap:8px;pointer-events:none;z-index:60;font-family:system-ui,-apple-system,sans-serif;align-items:flex-end;";

  const slotEls = new Map<string, HTMLDivElement>();
  const wrap = document.createElement("div");
  wrap.style.cssText = "display:flex;gap:8px;";
  root.appendChild(wrap);

  container.appendChild(root);

  return {
    root,
    update(slots) {
      const seen = new Set<string>();
      for (const slot of slots) {
        seen.add(slot.id);
        let el = slotEls.get(slot.id);
        if (!el) {
          el = slotEl(slot, onActivate);
          slotEls.set(slot.id, el);
          wrap.appendChild(el);
        }
        const cdOverlay = el.querySelector<HTMLElement>(".cd-overlay")!;
        const count = el.querySelector<HTMLElement>(".slot-count")!;
        const img = el.querySelector<HTMLImageElement>("img")!;
        if (img.getAttribute("src") !== slot.icon) img.src = slot.icon;
        img.alt = slot.name;
        const keyEl = el.querySelector<HTMLElement>("span")!;
        keyEl.textContent = slot.key;

        if (slot.lockedLevel && slot.lockedLevel > 1) {
          cdOverlay.style.setProperty("--pct", "100%");
          cdOverlay.style.fontSize = "10px";
          cdOverlay.style.color = "#ff9f8e";
          cdOverlay.textContent = `LV ${slot.lockedLevel}`;
          count.textContent = "";
          img.style.opacity = "0.24";
          el.style.borderColor = "#342a3a";
          el.title = `${slot.name} (${slot.key}) - Unlocks at Level ${slot.lockedLevel}`;
        } else {
          const pct = slot.cdMax > 0 ? Math.max(0, Math.min(1, slot.cd / slot.cdMax)) : 0;
          cdOverlay.style.setProperty("--pct", `${pct * 100}%`);
          cdOverlay.style.fontSize = "13px";
          cdOverlay.style.color = "#d8cfc0";
          cdOverlay.textContent = pct > 0 ? slot.cd.toFixed(1) : "";
          count.textContent = slot.count !== undefined ? `x${slot.count}` : "";
          img.style.opacity = slot.count !== undefined && slot.count <= 0 ? "0.3" : "1";
          el.style.borderColor = "#4a3b26";
          el.title = `${slot.name} (${slot.key})${slot.cost > 0 ? ` - ${slot.cost} MP` : ""}`;
        }
      }
      // remove stale slots
      for (const [id, el] of slotEls) {
        if (!seen.has(id)) {
          el.remove();
          slotEls.delete(id);
        }
      }
    },
  };
}
