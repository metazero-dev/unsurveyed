// Mobile & tablet touch controls overlay: virtual analog joystick, utility pills, and jump/target/interact buttons.

export interface TouchControlsActions {
  onInteract: () => void;
  onJump: () => void;
  onCycleTarget: () => void;
  onToggleInventory: () => void;
  onToggleCharacter: () => void;
  onToggleSkillbook: () => void;
  onRecall: () => void;
  onPause: () => void;
}

export interface TouchControls {
  readonly enabled: boolean;
  getMove: () => { x: number; y: number; active: boolean; run: boolean };
  setVisible: (visible: boolean) => void;
  setInteractHighlighted: (active: boolean) => void;
  reset: () => void;
  dispose: () => void;
}

function makeTouchBtn(label: string, css: string, onPress: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.style.cssText =
    "pointer-events:auto;touch-action:manipulation;font-family:system-ui,-apple-system,sans-serif;color:#f0d9a8;background:rgba(16,12,24,0.78);border:1px solid #6b5433;border-radius:8px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;box-shadow:0 4px 12px rgba(0,0,0,0.5);cursor:pointer;" +
    css;
  btn.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    onPress();
  });
  return btn;
}

export function createTouchControls(parent: HTMLElement, actions: TouchControlsActions): TouchControls {
  let touchDetected =
    (window.matchMedia?.("(pointer: coarse)").matches ?? false) || (navigator.maxTouchPoints ?? 0) > 0;
  let desiredVisible = false;

  const root = document.createElement("div");
  root.id = "hud-touch-controls";
  root.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:61;display:none;";

  // ---- Left Virtual Analog Joystick ----
  const joyRadius = 56;
  const maxTravel = 42;
  const deadzone = 0.12;
  const joyBase = document.createElement("div");
  joyBase.style.cssText = `position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(14px,env(safe-area-inset-bottom));width:${joyRadius * 2}px;height:${joyRadius * 2}px;border-radius:50%;background:rgba(16,12,24,0.48);border:1.5px solid rgba(214,178,110,0.55);box-shadow:0 6px 20px rgba(0,0,0,0.45);pointer-events:auto;touch-action:none;`;

  const joyKnob = document.createElement("div");
  joyKnob.style.cssText =
    "position:absolute;left:50%;top:50%;width:44px;height:44px;border-radius:50%;transform:translate(-50%,-50%);background:radial-gradient(circle at 35% 30%,rgba(255,228,168,0.9),rgba(176,122,46,0.75));border:1.5px solid #f0d9a8;box-shadow:0 2px 10px rgba(0,0,0,0.65);pointer-events:none;";
  joyBase.appendChild(joyKnob);
  root.appendChild(joyBase);

  let joyPointerId: number | null = null;
  let joyX = 0;
  let joyY = 0;
  let joyMag = 0;

  function updateStick(clientX: number, clientY: number): void {
    const rect = joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rawDx = clientX - cx;
    const rawDy = clientY - cy;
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
    joyKnob.style.transform = "translate(-50%,-50%)";
  }

  joyBase.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (joyPointerId !== null) return;
    joyPointerId = e.pointerId;
    try {
      joyBase.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }
    updateStick(e.clientX, e.clientY);
  });

  joyBase.addEventListener("pointermove", (e) => {
    if (e.pointerId !== joyPointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  });

  const endStick = (e: PointerEvent) => {
    if (e.pointerId !== joyPointerId) return;
    e.stopPropagation();
    resetStick();
  };
  joyBase.addEventListener("pointerup", endStick);
  joyBase.addEventListener("pointercancel", endStick);

  // ---- Right Utility Action Cluster (just above the 2x4 skill hotbar) ----
  const rightActions = document.createElement("div");
  rightActions.style.cssText =
    "position:fixed;right:max(10px,env(safe-area-inset-right));bottom:calc(max(10px,env(safe-area-inset-bottom)) + 106px);display:flex;gap:6px;pointer-events:none;";

  const interactBtn = makeTouchBtn("Interact", "height:38px;padding:0 11px;font-size:11px;", actions.onInteract);
  const targetBtn = makeTouchBtn("Target", "height:38px;padding:0 10px;font-size:11px;", actions.onCycleTarget);
  const jumpBtn = makeTouchBtn("Jump", "height:38px;padding:0 10px;font-size:11px;", actions.onJump);
  rightActions.append(interactBtn, targetBtn, jumpBtn);
  root.appendChild(rightActions);

  // ---- Top-Left Compact Panel / Menu Pills (below mobile vitals) ----
  const menuBar = document.createElement("div");
  menuBar.style.cssText =
    "position:fixed;left:max(10px,env(safe-area-inset-left));top:calc(max(8px,env(safe-area-inset-top)) + 98px);display:flex;flex-wrap:wrap;gap:5px;max-width:190px;pointer-events:none;";

  const pillCss = "font-size:10px;padding:4px 8px;border-radius:6px;";
  menuBar.append(
    makeTouchBtn("Bag", pillCss, actions.onToggleInventory),
    makeTouchBtn("Stats", pillCss, actions.onToggleCharacter),
    makeTouchBtn("Skills", pillCss, actions.onToggleSkillbook),
    makeTouchBtn("Recall", pillCss, actions.onRecall),
    makeTouchBtn("Pause", pillCss, actions.onPause)
  );
  root.appendChild(menuBar);

  parent.appendChild(root);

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
      if (!visible) resetStick();
      syncVisibility();
    },
    setInteractHighlighted(active) {
      interactBtn.style.borderColor = active ? "#ffd24a" : "#6b5433";
      interactBtn.style.color = active ? "#fff2c6" : "#f0d9a8";
      interactBtn.style.background = active ? "rgba(92,62,22,0.9)" : "rgba(16,12,24,0.78)";
      interactBtn.style.boxShadow = active
        ? "0 0 12px rgba(255,208,90,0.45), 0 4px 12px rgba(0,0,0,0.5)"
        : "0 4px 12px rgba(0,0,0,0.5)";
    },
    reset: resetStick,
    dispose() {
      window.removeEventListener("touchstart", onFirstTouch);
      root.remove();
    },
  };
}
