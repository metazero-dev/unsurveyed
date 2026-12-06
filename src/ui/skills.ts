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
          right: max(10px, env(safe-area-inset-right)) !important;
          bottom: max(10px, env(safe-area-inset-bottom)) !important;
        }
        #hud-skills > div {
          display: grid !important;
          grid-template-columns: repeat(4, 40px) !important;
          gap: 5px !important;
          justify-items: end !important;
        }
        #hud-skills .skill-slot {
          width: 40px !important;
          height: 40px !important;
        }
        #hud-skills .skill-slot[data-slot-id="melee"] {
          border-color: #d4af64 !important;
          box-shadow: 0 0 8px rgba(212, 175, 100, 0.35) !important;
        }
        #hud-skills .skill-slot img {
          width: 26px !important;
          height: 26px !important;
        }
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
