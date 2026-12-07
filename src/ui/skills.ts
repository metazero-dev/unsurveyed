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

export interface SkillsHudCallbacks {
  onActivate?: (id: string) => void;
  onHoldChange?: (id: string, holding: boolean) => void;
  onDragCamera?: (dx: number, dy: number) => void;
}

export interface SkillsHud {
  root: HTMLElement;
  update: (slots: SkillSlotData[]) => void;
}

function slotEl(slot: SkillSlotData, cbs: SkillsHudCallbacks): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "skill-slot";
  el.style.cssText =
    "position:relative;width:52px;height:52px;border-radius:8px;border:1px solid #4a3b26;background:rgba(22,18,30,0.82);box-shadow:0 2px 10px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;overflow:hidden;pointer-events:auto;cursor:pointer;touch-action:manipulation;";
  if (slot.id === "melee") {
    let holdPointerId: number | null = null;
    let lastX = 0;
    let lastY = 0;
    el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      holdPointerId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic events
      }
      el.classList.add("is-holding");
      cbs.onActivate?.("melee");
      cbs.onHoldChange?.("melee", true);
    });
    el.addEventListener("pointermove", (e) => {
      if (e.pointerId !== holdPointerId) return;
      e.stopPropagation();
      if (e.pointerType === "touch") {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        cbs.onDragCamera?.(dx * 1.25, dy * 1.25);
      }
    });
    const endHold = (e: PointerEvent) => {
      if (e.pointerId !== holdPointerId) return;
      holdPointerId = null;
      el.classList.remove("is-holding");
      cbs.onHoldChange?.("melee", false);
    };
    el.addEventListener("pointerup", endHold);
    el.addEventListener("pointercancel", endHold);
    el.addEventListener("lostpointercapture", endHold);
  } else {
    el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      cbs.onActivate?.(el.dataset.slotId ?? slot.id);
    });
  }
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

export function createSkillsHud(
  container: HTMLElement,
  onActivateOrCallbacks?: ((id: string) => void) | SkillsHudCallbacks
): SkillsHud {
  const cbs: SkillsHudCallbacks =
    typeof onActivateOrCallbacks === "function"
      ? { onActivate: onActivateOrCallbacks }
      : (onActivateOrCallbacks ?? {});

  if (!document.getElementById("hc-skills-responsive")) {
    const style = document.createElement("style");
    style.id = "hc-skills-responsive";
    style.textContent = `
      #hud-skills .skill-slot.is-holding {
        transform: scale(0.94);
        border-color: #ffe8a3 !important;
        box-shadow: 0 0 22px rgba(255, 212, 108, 0.72), 0 4px 16px rgba(0, 0, 0, 0.65) !important;
      }
      @media (max-width: 960px), (pointer: coarse) {
        #hud-skills {
          right: max(12px, min(env(safe-area-inset-right), 18px)) !important;
          bottom: max(12px, env(safe-area-inset-bottom)) !important;
        }
        #hud-skills > div {
          position: relative !important;
          display: block !important;
          width: 214px !important;
          height: 204px !important;
          pointer-events: none !important;
        }
        #hud-skills .skill-slot {
          position: absolute !important;
          border-radius: 50% !important;
          width: 48px !important;
          height: 48px !important;
          background: rgba(16, 12, 24, 0.78) !important;
          border: 1.5px solid rgba(180, 146, 86, 0.65) !important;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55) !important;
          transition: transform 0.08s ease, box-shadow 0.08s ease;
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
          right: 8px !important;
          bottom: 8px !important;
          width: 72px !important;
          height: 72px !important;
          touch-action: none !important;
          border: 2px solid #e2b862 !important;
          background: radial-gradient(circle at 35% 30%, rgba(92, 62, 24, 0.9), rgba(20, 14, 28, 0.88)) !important;
          box-shadow: 0 0 14px rgba(226, 184, 98, 0.35), 0 4px 16px rgba(0, 0, 0, 0.6) !important;
        }
        #hud-skills .skill-slot[data-slot-id="melee"] img {
          width: 42px !important;
          height: 42px !important;
        }
        #hud-skills .skill-slot[data-slot-id="dodge"] {
          right: 92px !important;
          bottom: 12px !important;
          width: 54px !important;
          height: 54px !important;
          border: 2px solid rgba(126, 224, 255, 0.8) !important;
          background: radial-gradient(circle at 35% 30%, rgba(28, 66, 94, 0.9), rgba(16, 14, 28, 0.88)) !important;
          box-shadow: 0 0 12px rgba(126, 224, 255, 0.3), 0 4px 14px rgba(0, 0, 0, 0.6) !important;
          overflow: visible !important;
        }
        #hud-skills .skill-slot[data-slot-id="dodge"]::after {
          content: "";
          position: absolute;
          inset: -6px;
          border-radius: 50%;
        }
        #hud-skills .skill-slot[data-slot-id="dodge"] img {
          width: 30px !important;
          height: 30px !important;
        }
        #hud-skills .skill-slot[data-slot-id="cleave"] { right: 154px !important; bottom: 50px !important; }
        #hud-skills .skill-slot[data-slot-id="bolt"] { right: 94px !important; bottom: 84px !important; }
        #hud-skills .skill-slot[data-slot-id="heal"] { right: 20px !important; bottom: 96px !important; }
        #hud-skills .skill-slot[data-slot-id="potion"] {
          right: 84px !important;
          bottom: 148px !important;
          width: 38px !important;
          height: 38px !important;
        }
        #hud-skills .skill-slot[data-slot-id="mana_potion"] {
          right: 26px !important;
          bottom: 158px !important;
          width: 38px !important;
          height: 38px !important;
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

  interface SlotCache {
    el: HTMLDivElement;
    cdOverlay: HTMLElement;
    count: HTMLElement;
    img: HTMLImageElement;
    keyEl: HTMLElement;
    lastIcon: string;
    lastKey: string;
    lastPct: string;
    lastCdText: string;
    lastCount: string;
    lastLocked: number;
    lastDimmed: boolean;
    lastTitle: string;
  }
  const slotEls = new Map<string, SlotCache>();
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
        let cache = slotEls.get(slot.id);
        if (!cache) {
          const el = slotEl(slot, cbs);
          cache = {
            el,
            cdOverlay: el.querySelector<HTMLElement>(".cd-overlay")!,
            count: el.querySelector<HTMLElement>(".slot-count")!,
            img: el.querySelector<HTMLImageElement>("img")!,
            keyEl: el.querySelector<HTMLElement>("span")!,
            lastIcon: slot.icon,
            lastKey: slot.key,
            lastPct: "",
            lastCdText: "",
            lastCount: "",
            lastLocked: -1,
            lastDimmed: false,
            lastTitle: "",
          };
          slotEls.set(slot.id, cache);
          wrap.appendChild(el);
        }
        const { el, cdOverlay, count, img, keyEl } = cache;
        if (cache.lastIcon !== slot.icon) {
          cache.lastIcon = slot.icon;
          img.src = slot.icon;
          img.alt = slot.name;
        }
        if (cache.lastKey !== slot.key) {
          cache.lastKey = slot.key;
          keyEl.textContent = slot.key;
        }

        if (slot.lockedLevel && slot.lockedLevel > 1) {
          if (cache.lastLocked !== slot.lockedLevel) {
            cache.lastLocked = slot.lockedLevel;
            cdOverlay.style.setProperty("--pct", "100%");
            cdOverlay.style.fontSize = "10px";
            cdOverlay.style.color = "#ff9f8e";
            cdOverlay.textContent = `LV ${slot.lockedLevel}`;
            count.textContent = "";
            img.style.opacity = "0.24";
            el.style.borderColor = "#342a3a";
            cache.lastPct = "100%";
            cache.lastCdText = `LV ${slot.lockedLevel}`;
            cache.lastCount = "";
            cache.lastDimmed = true;
          }
          const title = `${slot.name} (${slot.key}) - Unlocks at Level ${slot.lockedLevel}`;
          if (cache.lastTitle !== title) {
            cache.lastTitle = title;
            el.title = title;
          }
        } else {
          if (cache.lastLocked !== 0) {
            cache.lastLocked = 0;
            cdOverlay.style.fontSize = "13px";
            cdOverlay.style.color = "#d8cfc0";
            el.style.borderColor = "#4a3b26";
          }
          const pctNum = slot.cdMax > 0 ? Math.max(0, Math.min(1, slot.cd / slot.cdMax)) : 0;
          const pctStr = pctNum > 0 ? `${(pctNum * 100).toFixed(1)}%` : "0%";
          if (cache.lastPct !== pctStr) {
            cache.lastPct = pctStr;
            cdOverlay.style.setProperty("--pct", pctStr);
          }
          const cdText = pctNum > 0 ? slot.cd.toFixed(1) : "";
          if (cache.lastCdText !== cdText) {
            cache.lastCdText = cdText;
            cdOverlay.textContent = cdText;
          }
          const countText = slot.count !== undefined ? `x${slot.count}` : "";
          if (cache.lastCount !== countText) {
            cache.lastCount = countText;
            count.textContent = countText;
          }
          const dimmed = slot.count !== undefined && slot.count <= 0;
          if (cache.lastDimmed !== dimmed) {
            cache.lastDimmed = dimmed;
            img.style.opacity = dimmed ? "0.3" : "1";
          }
          const title = `${slot.name} (${slot.key})${slot.cost > 0 ? ` - ${slot.cost} MP` : ""}`;
          if (cache.lastTitle !== title) {
            cache.lastTitle = title;
            el.title = title;
          }
        }
      }
      // remove stale slots
      for (const [id, cache] of slotEls) {
        if (!seen.has(id)) {
          cache.el.remove();
          slotEls.delete(id);
        }
      }
    },
  };
}
