// Custom stylized fantasy RPG cursor (hides the OS cursor via CSS and hides itself while orbiting the camera).
export interface CustomCursor {
  setPosition(x: number, y: number): void;
  setOrbiting(orbiting: boolean): void;
  setTargeting(targeting: boolean): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export function createCustomCursor(parent: HTMLElement): CustomCursor {
  const isCoarsePointer = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (isCoarsePointer) {
    return {
      setPosition() {},
      setOrbiting() {},
      setTargeting() {},
      setVisible() {},
      dispose() {},
    };
  }

  const style = document.createElement("style");
  style.textContent = `
    html, body, #app, #app *, canvas, button {
      cursor: none !important;
    }
  `;
  document.head.appendChild(style);

  const el = document.createElement("div");
  el.id = "hc-custom-cursor";
  el.style.cssText =
    "position:fixed;left:0;top:0;width:28px;height:28px;pointer-events:none;z-index:9999;transform:translate3d(-100px,-100px,0);transition:opacity 0.08s ease;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.85));";

  el.innerHTML = `
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M3 2L22 12.5L13.2 14.8L10.4 23.5L3 2Z" fill="url(#hcCurGrad)" stroke="#1b1208" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M5.2 4.8L17.8 12.1L12.3 13.5L10.2 19.6L5.2 4.8Z" fill="rgba(255,250,230,0.28)"/>
      <circle cx="11.5" cy="11.5" r="1.4" fill="#fff4cf" opacity="0.9"/>
      <defs>
        <linearGradient id="hcCurGrad" x1="3" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#fff0c4"/>
          <stop offset="55%" stop-color="#e8b85a"/>
          <stop offset="100%" stop-color="#9e6d24"/>
        </linearGradient>
      </defs>
    </svg>
  `;
  parent.appendChild(el);

  const path = el.querySelector("path")!;
  let visible = false;
  let orbiting = false;
  let targeting = false;

  function syncVisibility(): void {
    el.style.opacity = visible && !orbiting ? "1" : "0";
  }

  return {
    setPosition(x, y) {
      visible = true;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      syncVisibility();
    },
    setOrbiting(o) {
      if (orbiting === o) return;
      orbiting = o;
      syncVisibility();
    },
    setTargeting(t) {
      if (targeting === t) return;
      targeting = t;
      path.setAttribute("fill", t ? "#ff6852" : "url(#hcCurGrad)");
      el.style.filter = t
        ? "drop-shadow(0 0 6px rgba(255,84,64,0.85)) drop-shadow(0 2px 4px rgba(0,0,0,0.9))"
        : "drop-shadow(0 2px 4px rgba(0,0,0,0.85))";
    },
    setVisible(v) {
      visible = v;
      syncVisibility();
    },
    dispose() {
      style.remove();
      el.remove();
    },
  };
}
