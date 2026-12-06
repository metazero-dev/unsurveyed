// Mobile & tablet touch controls overlay: ghosted analog joystick, collapsible drawer, contextual interact pill, and jump chip.

export interface TouchControlsActions {
  onInteract: () => void;
  onJump: () => void;
  onToggleInventory: () => void;
  onToggleCharacter: () => void;
  onToggleSkillbook: () => void;
  onToggleQuests: () => void;
  onRecall: () => void;
  onPause: () => void;
  onToggleFullscreen: () => void;
}

export interface TouchControls {
  readonly enabled: boolean;
  getMove: () => { x: number; y: number; active: boolean; run: boolean };
  setVisible: (visible: boolean) => void;
  setInteractPrompt: (label: string | null) => void;
  reset: () => void;
  dispose: () => void;
}

function makeTouchBtn(label: string, css: string, onPress: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.style.cssText =
    "pointer-events:auto;touch-action:manipulation;font-family:system-ui,-apple-system,sans-serif;color:#f0d9a8;background:rgba(16,12,24,0.74);border:1px solid #6b5433;border-radius:8px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;box-shadow:0 4px 12px rgba(0,0,0,0.45);cursor:pointer;" +
    css;
  btn.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    onPress();
  });
  return btn;
}

function makeClickTouchBtn(label: string, css: string, onPress: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.style.cssText =
    "pointer-events:auto;touch-action:manipulation;font-family:system-ui,-apple-system,sans-serif;color:#f0d9a8;background:rgba(16,12,24,0.74);border:1px solid #6b5433;border-radius:8px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;box-shadow:0 4px 12px rgba(0,0,0,0.45);cursor:pointer;" +
    css;
  btn.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
  });
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onPress();
  });
  return btn;
}

export function createTouchControls(parent: HTMLElement, actions: TouchControlsActions): TouchControls {
  let touchDetected =
    (window.matchMedia?.("(pointer: coarse)").matches ?? false) || (navigator.maxTouchPoints ?? 0) > 0;
  let desiredVisible = false;
  let menuOpen = false;
  let lastPromptText: string | null = null;

  const root = document.createElement("div");
  root.id = "hud-touch-controls";
  root.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:61;display:none;";

  // ---- Dynamic Floating Left Virtual Analog Joystick ----
  const joyRadius = 52;
  const maxTravel = 38;
  const deadzone = 0.12;
  const joyZone = document.createElement("div");
  joyZone.style.cssText =
    "position:fixed;left:0;bottom:0;width:min(42vw,240px);height:min(52vh,280px);pointer-events:auto;touch-action:none;";
  root.appendChild(joyZone);

  const joyBase = document.createElement("div");
  const restingJoyCss = `position:fixed;left:66px;top:auto;bottom:max(66px,calc(env(safe-area-inset-bottom) + 56px));transform:translate(-50%,50%);width:${joyRadius * 2}px;height:${joyRadius * 2}px;border-radius:50%;background:rgba(16,12,24,0.46);border:1.5px solid rgba(214,178,110,0.55);box-shadow:0 6px 18px rgba(0,0,0,0.42);pointer-events:none;touch-action:none;opacity:0.16;transition:opacity 0.16s ease;`;
  joyBase.style.cssText = restingJoyCss;

  const joyKnob = document.createElement("div");
  joyKnob.style.cssText =
    "position:absolute;left:50%;top:50%;width:40px;height:40px;border-radius:50%;transform:translate(-50%,-50%);background:radial-gradient(circle at 35% 30%,rgba(255,228,168,0.9),rgba(176,122,46,0.75));border:1.5px solid #f0d9a8;box-shadow:0 2px 10px rgba(0,0,0,0.65);pointer-events:none;";
  joyBase.appendChild(joyKnob);
  root.appendChild(joyBase);

  let joyPointerId: number | null = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  let joyX = 0;
  let joyY = 0;
  let joyMag = 0;

  function updateStick(clientX: number, clientY: number): void {
    const rawDx = clientX - joyOriginX;
    const rawDy = clientY - joyOriginY;
    const dist = Math.hypot(rawDx, rawDy);
    const clamped = Math.min(dist, maxTravel);
    const scale = dist > 1e-4 ? clamped / dist : 0;
    const kx = rawDx * scale;
    const ky = rawDy * scale;
    joyKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;

    const normMag = clamped / maxTravel;
    if (normMag < deadzone) {
      joyX = 0;
      joyY = 0;
      joyMag = 0;
    } else {
      joyX = kx / maxTravel;
      joyY = -ky / maxTravel;
      joyMag = normMag;
    }
  }

  function resetStick(): void {
    joyPointerId = null;
    joyX = 0;
    joyY = 0;
    joyMag = 0;
    joyBase.style.cssText = restingJoyCss;
    joyKnob.style.transform = "translate(-50%,-50%)";
  }

  joyZone.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (joyPointerId !== null) return;
    joyPointerId = e.pointerId;
    joyOriginX = Math.max(joyRadius + 8, Math.min(window.innerWidth * 0.45, e.clientX));
    joyOriginY = Math.max(joyRadius + 8, Math.min(window.innerHeight - joyRadius - 8, e.clientY));
    joyBase.style.left = `${joyOriginX}px`;
    joyBase.style.top = `${joyOriginY}px`;
    joyBase.style.bottom = "auto";
    joyBase.style.transform = "translate(-50%,-50%)";
    joyBase.style.opacity = "0.88";
    try {
      joyZone.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }
    updateStick(e.clientX, e.clientY);
  });

  joyZone.addEventListener("pointermove", (e) => {
    if (e.pointerId !== joyPointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  });

  const endStick = (e: PointerEvent) => {
    if (e.pointerId !== joyPointerId) return;
    e.stopPropagation();
    resetStick();
  };
  joyZone.addEventListener("pointerup", endStick);
  joyZone.addEventListener("pointercancel", endStick);

  // ---- Round Jump Button in Outer Right Thumb Arc ----
  const jumpBtn = makeTouchBtn(
    "JMP",
    "position:fixed;right:calc(max(12px,min(env(safe-area-inset-right),18px)) + 124px);bottom:calc(max(12px,env(safe-area-inset-bottom)) + 72px);width:42px;height:42px;padding:0;font-size:10px;font-weight:800;border-radius:50%;opacity:0.82;border-width:1.5px;border-color:rgba(180,146,86,0.65);z-index:2;",
    actions.onJump
  );
  root.appendChild(jumpBtn);

  // ---- Contextual-Only Bottom-Center Interact Pill ----
  const interactBtn = makeTouchBtn(
    "Interact",
    "display:none;position:fixed;left:50%;bottom:calc(max(14px,env(safe-area-inset-bottom)) + 156px);transform:translateX(-50%);height:34px;max-width:min(280px,68vw);padding:0 14px;font-size:11px;border-radius:999px;border-color:#ffd24a;color:#fff2c6;background:rgba(92,62,22,0.92);box-shadow:0 0 14px rgba(255,208,90,0.42),0 4px 12px rgba(0,0,0,0.55);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;z-index:2;",
    actions.onInteract
  );
  root.appendChild(interactBtn);

  // ---- Top-Left Collapsible Menu (☰) + Fullscreen (⛶) cleanly below compact vitals ----
  const menuWrap = document.createElement("div");
  menuWrap.style.cssText =
    "position:fixed;left:max(10px,min(env(safe-area-inset-left),16px));top:calc(max(8px,env(safe-area-inset-top)) + 58px);display:flex;flex-direction:column;align-items:flex-start;gap:5px;pointer-events:none;z-index:2;";

  const menuDrawer = document.createElement("div");
  menuDrawer.style.cssText =
    "display:none;grid-template-columns:repeat(2,auto);gap:5px;padding:6px;border-radius:9px;background:rgba(12,10,18,0.88);border:1px solid rgba(214,178,110,0.45);box-shadow:0 8px 20px rgba(0,0,0,0.55);pointer-events:auto;";

  const syncMenu = (open: boolean) => {
    menuOpen = open;
    menuDrawer.style.display = open ? "grid" : "none";
    menuToggleBtn.textContent = open ? "✕" : "☰";
    menuToggleBtn.style.borderColor = open ? "#d4af64" : "#6b5433";
  };

  const menuToggleBtn = makeTouchBtn(
    "☰",
    "width:32px;height:30px;padding:0;font-size:14px;line-height:1;opacity:0.78;border-radius:7px;",
    () => syncMenu(!menuOpen)
  );

  const menuRow = document.createElement("div");
  menuRow.style.cssText = "display:flex;align-items:center;gap:6px;pointer-events:none;";

  const fsBtn = makeClickTouchBtn(
    "⛶",
    "width:32px;height:30px;padding:0;font-size:15px;line-height:1;opacity:0.78;border-radius:7px;",
    () => {
      syncMenu(false);
      actions.onToggleFullscreen();
    }
  );
  fsBtn.title = "Toggle Fullscreen";

  const drawerItemCss = "font-size:10px;padding:6px 10px;border-radius:6px;";
  const makeMenuAction = (label: string, fn: () => void) =>
    makeTouchBtn(label, drawerItemCss, () => {
      syncMenu(false);
      fn();
    });

  menuDrawer.append(
    makeMenuAction("Bag", actions.onToggleInventory),
    makeMenuAction("Stats", actions.onToggleCharacter),
    makeMenuAction("Skills", actions.onToggleSkillbook),
    makeMenuAction("Quests", actions.onToggleQuests),
    makeMenuAction("Recall", actions.onRecall),
    makeMenuAction("Pause", actions.onPause)
  );

  menuRow.append(menuToggleBtn, fsBtn);
  menuWrap.append(menuRow, menuDrawer);
  root.appendChild(menuWrap);
  parent.appendChild(root);

  const syncFullscreenBtn = () => {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement);
    fsBtn.textContent = isFs ? "⤢" : "⛶";
    fsBtn.style.borderColor = isFs ? "#d4af64" : "#6b5433";
  };
  document.addEventListener("fullscreenchange", syncFullscreenBtn);
  document.addEventListener("webkitfullscreenchange", syncFullscreenBtn);
  syncFullscreenBtn();

  function syncVisibility(): void {
    root.style.display = touchDetected && desiredVisible ? "block" : "none";
  }

  const onFirstTouch = () => {
    if (!touchDetected) {
      touchDetected = true;
      syncVisibility();
    }
  };
  window.addEventListener("touchstart", onFirstTouch, { passive: true, once: true });

  return {
    get enabled() {
      return touchDetected;
    },
    getMove() {
      return {
        x: joyX,
        y: joyY,
        active: joyPointerId !== null && joyMag >= deadzone,
        run: joyMag > 0.42,
      };
    },
    setVisible(visible) {
      if (desiredVisible === visible) return;
      desiredVisible = visible;
      if (!visible) {
        resetStick();
        syncMenu(false);
      }
      syncVisibility();
    },
    setInteractPrompt(label) {
      const clean = label ? label.replace(/^\s*\[(?:F|E)\]\s*/i, "").trim() : null;
      const next = clean && clean.length > 0 ? clean : null;
      if (next === lastPromptText) return;
      lastPromptText = next;
      if (!next) {
        interactBtn.style.display = "none";
        return;
      }
      interactBtn.textContent = next;
      interactBtn.style.display = "block";
    },
    reset() {
      resetStick();
      syncMenu(false);
    },
    dispose() {
      window.removeEventListener("touchstart", onFirstTouch);
      document.removeEventListener("fullscreenchange", syncFullscreenBtn);
      document.removeEventListener("webkitfullscreenchange", syncFullscreenBtn);
      root.remove();
    },
  };
}
