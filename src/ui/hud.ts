// RPG HUD: HP/MP/XP bars, gold, class/level. Cooldown hotbar lives in skills.ts.

export interface HudData {
  className: string;
  level: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  xp: number;
  xpNext: number;
  gold: number;
  statPoints: number;
  floor: number;
}

export interface TargetHudData {
  name: string;
  icon: string;
  hp: number;
  maxHp: number;
  locked: boolean;
  boss?: boolean;
}

export interface Hud {
  update: (d: HudData) => void;
  setTarget: (target: TargetHudData | null) => void;
  setBannerText: (text: string) => void;
  flashScreen: (kind: "damage" | "heal") => void;
}

export function createHud(container: HTMLElement): Hud {
  const root = document.createElement("div");
  root.id = "hud-vitals";
  root.style.cssText =
    "position:fixed;left:14px;bottom:14px;display:flex;flex-direction:column;gap:6px;pointer-events:none;font-family:system-ui,-apple-system,sans-serif;color:#f4efe6;z-index:60;width:196px;";

  root.innerHTML = `
    <div class="class-line" style="display:flex;align-items:center;gap:10px;font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#f0d9a8;text-shadow:0 1px 3px rgba(0,0,0,0.8);">
      <span class="class-name"></span>
      <span class="level-badge" style="background:#33262a;border:1px solid #6b5433;color:#f0d9a8;border-radius:4px;padding:1px 7px;font-size:11px;"></span>
      <span class="floor-badge" style="background:#1d2432;border:1px solid #3d4a63;color:#a9c3ff;border-radius:4px;padding:1px 7px;font-size:11px;"></span>
      <span class="gold-line" style="margin-left:auto;display:flex;align-items:center;gap:5px;color:#ffd24a;text-transform:none;letter-spacing:0;font-size:13px;">
        <img src="assets/ui/icon_gold.png" style="width:16px;height:16px;object-fit:contain;" alt="">
        <span class="gold-text">0</span>
      </span>
    </div>
    <div class="statpoints-line" style="font-size:11px;color:#ffd24a;display:none;"></div>
    <div class="hp-wrap" style="position:relative;">
      <div style="display:flex;justify-content:space-between;font-size:10px;letter-spacing:0.12em;color:#e8b4a0;margin-bottom:3px;text-shadow:0 1px 2px rgba(0,0,0,0.9);"><span>HP</span><span class="hp-text"></span></div>
      <div style="height:15px;background:rgba(24,18,26,0.75);border:1px solid #5a3230;border-radius:4px;overflow:hidden;box-shadow:inset 0 2px 5px rgba(0,0,0,0.6);">
        <div class="hp-fill" style="height:100%;width:100%;background:linear-gradient(180deg,#ff6a4d 0%,#c93a22 60%,#8a1f12 100%);transition:width 0.15s ease;"></div>
      </div>
    </div>
    <div class="mp-wrap" style="position:relative;">
      <div style="display:flex;justify-content:space-between;font-size:10px;letter-spacing:0.12em;color:#a8c4e8;margin-bottom:3px;text-shadow:0 1px 2px rgba(0,0,0,0.9);"><span>MP</span><span class="mp-text"></span></div>
      <div style="height:12px;background:rgba(24,22,34,0.75);border:1px solid #2e4463;border-radius:4px;overflow:hidden;box-shadow:inset 0 2px 5px rgba(0,0,0,0.6);">
        <div class="mp-fill" style="height:100%;width:100%;background:linear-gradient(180deg,#5bb6ff 0%,#2571d1 60%,#124a8a 100%);transition:width 0.15s ease;"></div>
      </div>
    </div>
    <div class="xp-wrap" style="">
      <div style="display:flex;justify-content:space-between;font-size:9px;letter-spacing:0.12em;color:#b9a8d8;margin-bottom:2px;text-shadow:0 1px 2px rgba(0,0,0,0.9);"><span>XP</span><span class="xp-text"></span></div>
      <div style="height:6px;background:rgba(24,20,34,0.8);border:1px solid #3d3260;border-radius:3px;overflow:hidden;">
        <div class="xp-fill" style="height:100%;width:0%;background:linear-gradient(90deg,#7a4fd0,#b07cff);transition:width 0.15s ease;"></div>
      </div>
    </div>
  `;

  const banner = document.createElement("div");
  banner.id = "hud-banner";
  banner.style.cssText =
    "position:fixed;top:22px;left:50%;transform:translateX(-50%);padding:10px 26px;background:rgba(14,10,20,0.78);border:1px solid #6b5433;border-radius:8px;font-size:16px;letter-spacing:0.28em;text-transform:uppercase;color:#f0d9a8;text-shadow:0 2px 6px rgba(0,0,0,0.8);opacity:1;transition:opacity 0.4s ease;pointer-events:none;z-index:60;font-family:system-ui,-apple-system,sans-serif;white-space:nowrap;";
  banner.textContent = "Floor 1 · Lanternhearth";

  if (!document.getElementById("hc-hud-responsive")) {
    const style = document.createElement("style");
    style.id = "hc-hud-responsive";
    style.textContent = `
      @media (max-width: 960px), (pointer: coarse) {
        #hud-vitals {
          top: max(8px, env(safe-area-inset-top)) !important;
          bottom: auto !important;
          left: max(10px, min(env(safe-area-inset-left), 16px)) !important;
          width: 148px !important;
          gap: 3px !important;
        }
        #hud-vitals .class-line { font-size: 11px !important; gap: 5px !important; line-height: 1.1 !important; }
        #hud-vitals .statpoints-line,
        #hud-vitals .hp-wrap > div:first-child,
        #hud-vitals .mp-wrap > div:first-child,
        #hud-vitals .xp-wrap { display: none !important; }
        #hud-vitals .hp-wrap > div:last-child { height: 10px !important; }
        #hud-vitals .mp-wrap > div:last-child { height: 7px !important; }
        #hud-target {
          top: max(8px, env(safe-area-inset-top)) !important;
          left: 50% !important;
          transform: translateX(-50%) !important;
          min-width: 144px !important;
          max-width: 42vw !important;
          padding: 4px 8px !important;
          gap: 6px !important;
        }
        #hud-target .target-icon { width: 30px !important; height: 30px !important; }
        #hud-target .target-hint { display: none !important; }
        #hud-banner {
          top: max(10px, env(safe-area-inset-top)) !important;
          padding: 5px 12px !important;
          font-size: 11px !important;
          letter-spacing: 0.14em !important;
          max-width: calc(100vw - 300px) !important;
          overflow: hidden !important;
          text-overflow: ellipsis !important;
        }
      }
      @media (max-width: 960px) and (orientation: portrait), (pointer: coarse) and (orientation: portrait) {
        #hud-banner {
          top: calc(max(10px, env(safe-area-inset-top)) + 108px) !important;
          max-width: 86vw !important;
        }
      }
      @media (max-width: 480px) {
        #hud-vitals .class-name { display: none !important; }
      }
    `;
    document.head.appendChild(style);
  }

  const vignette = document.createElement("div");
  vignette.style.cssText =
    "position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%);z-index:50;";

  const flashDamage = document.createElement("div");
  flashDamage.style.cssText =
    "position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center, rgba(255,40,20,0) 45%, rgba(255,40,20,0.55) 100%);opacity:0;transition:opacity 0.15s ease;z-index:55;";

  const flashHeal = document.createElement("div");
  flashHeal.style.cssText =
    "position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center, rgba(60,255,140,0) 50%, rgba(60,255,140,0.4) 100%);opacity:0;transition:opacity 0.2s ease;z-index:55;";

  const targetFrame = document.createElement("div");
  targetFrame.id = "hud-target";
  targetFrame.style.cssText =
    "position:fixed;left:14px;top:14px;display:none;align-items:center;gap:10px;padding:8px 12px 8px 8px;background:rgba(16,13,24,0.86);border:1px solid #6b5433;border-radius:10px;box-shadow:0 8px 22px rgba(0,0,0,0.45);pointer-events:none;font-family:system-ui,-apple-system,sans-serif;color:#f4efe6;z-index:60;min-width:224px;max-width:290px;";
  targetFrame.innerHTML = `
    <img class="target-icon" src="" alt="" style="width:44px;height:44px;border-radius:8px;object-fit:cover;border:1px solid #6b5433;background:#1a1f2c;flex-shrink:0;" />
    <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <span class="target-name" style="font-size:13px;font-weight:700;letter-spacing:0.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#f0d9a8;"></span>
      </div>
      <div style="height:11px;background:rgba(24,18,26,0.85);border:1px solid #5a3230;border-radius:4px;overflow:hidden;">
        <div class="target-hp-fill" style="height:100%;width:100%;background:linear-gradient(180deg,#ff6a4d 0%,#c93a22 65%,#8a1f12 100%);transition:width 0.12s ease;"></div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:10px;color:#e8b4a0;">
        <span class="target-hp-text"></span>
        <span class="target-hint" style="color:#9e9284;">[TAB] Next</span>
      </div>
    </div>
  `;

  container.appendChild(vignette);
  container.appendChild(banner);
  container.appendChild(flashDamage);
  container.appendChild(flashHeal);
  container.appendChild(root);
  container.appendChild(targetFrame);

  const targetIcon = targetFrame.querySelector<HTMLImageElement>(".target-icon")!;
  const targetName = targetFrame.querySelector<HTMLElement>(".target-name")!;
  const targetHpFill = targetFrame.querySelector<HTMLElement>(".target-hp-fill")!;
  const targetHpText = targetFrame.querySelector<HTMLElement>(".target-hp-text")!;
  const targetHint = targetFrame.querySelector<HTMLElement>(".target-hint")!;
  targetIcon.onerror = () => {
    targetIcon.style.display = "none";
  };

  const hpFill = root.querySelector<HTMLElement>(".hp-fill")!;
  const mpFill = root.querySelector<HTMLElement>(".mp-fill")!;
  const xpFill = root.querySelector<HTMLElement>(".xp-fill")!;
  const hpText = root.querySelector<HTMLElement>(".hp-text")!;
  const mpText = root.querySelector<HTMLElement>(".mp-text")!;
  const xpText = root.querySelector<HTMLElement>(".xp-text")!;
  const className = root.querySelector<HTMLElement>(".class-name")!;
  const levelBadge = root.querySelector<HTMLElement>(".level-badge")!;
  const floorBadge = root.querySelector<HTMLElement>(".floor-badge")!;
  const goldText = root.querySelector<HTMLElement>(".gold-text")!;
  const statpointsLine = root.querySelector<HTMLElement>(".statpoints-line")!;

  let bannerTimeout: ReturnType<typeof setTimeout> | null = null;

  let prevClassName = "";
  let prevLevel = -1;
  let prevFloor = -1;
  let prevGold = -1;
  let prevHp = -1;
  let prevMaxHp = -1;
  let prevMp = -1;
  let prevMaxMp = -1;
  let prevXp = -1;
  let prevXpNext = -1;
  let prevStatPoints = -1;

  let prevTargetVisible = false;
  let prevTargetName = "";
  let prevTargetIcon = "";
  let prevTargetHp = -1;
  let prevTargetMaxHp = -1;
  let prevTargetBorder = "";
  let prevTargetColor = "";
  let prevTargetHint = "";

  return {
    update(d) {
      if (d.className !== prevClassName) {
        prevClassName = d.className;
        className.textContent = d.className;
      }
      if (d.level !== prevLevel) {
        prevLevel = d.level;
        levelBadge.textContent = `Lv ${d.level}`;
      }
      if (d.floor !== prevFloor) {
        prevFloor = d.floor;
        floorBadge.textContent = `Floor ${d.floor}`;
      }
      if (d.gold !== prevGold) {
        prevGold = d.gold;
        goldText.textContent = `${d.gold}`;
      }
      const hpCeil = Math.ceil(d.hp);
      if (hpCeil !== prevHp || d.maxHp !== prevMaxHp) {
        prevHp = hpCeil;
        prevMaxHp = d.maxHp;
        hpFill.style.width = `${Math.max(0, Math.min(100, (d.hp / d.maxHp) * 100)).toFixed(1)}%`;
        hpText.textContent = `${hpCeil} / ${d.maxHp}`;
      }
      const mpFloor = Math.floor(d.mp);
      if (mpFloor !== prevMp || d.maxMp !== prevMaxMp) {
        prevMp = mpFloor;
        prevMaxMp = d.maxMp;
        mpFill.style.width = `${Math.max(0, Math.min(100, (d.mp / d.maxMp) * 100)).toFixed(1)}%`;
        mpText.textContent = `${mpFloor} / ${d.maxMp}`;
      }
      if (d.xp !== prevXp || d.xpNext !== prevXpNext) {
        prevXp = d.xp;
        prevXpNext = d.xpNext;
        xpFill.style.width = `${Math.max(0, Math.min(100, (d.xp / Math.max(1, d.xpNext)) * 100)).toFixed(1)}%`;
        xpText.textContent = `${d.xp} / ${d.xpNext}`;
      }
      if (d.statPoints !== prevStatPoints) {
        prevStatPoints = d.statPoints;
        if (d.statPoints > 0) {
          statpointsLine.style.display = "block";
          statpointsLine.textContent = `${d.statPoints} stat point${d.statPoints > 1 ? "s" : ""} - press C`;
        } else {
          statpointsLine.style.display = "none";
        }
      }
    },
    setTarget(target) {
      if (!target || target.hp <= 0) {
        if (prevTargetVisible) {
          prevTargetVisible = false;
          targetFrame.style.display = "none";
        }
        return;
      }
      if (!prevTargetVisible) {
        prevTargetVisible = true;
        targetFrame.style.display = "flex";
      }
      const border = target.boss ? "#ff9d3b" : target.locked ? "#ffd24a" : "#6b5433";
      if (border !== prevTargetBorder) {
        prevTargetBorder = border;
        targetFrame.style.borderColor = border;
      }
      if (prevTargetIcon !== target.icon) {
        prevTargetIcon = target.icon;
        targetIcon.style.display = "block";
        targetIcon.src = target.icon;
      }
      if (target.name !== prevTargetName) {
        prevTargetName = target.name;
        targetName.textContent = target.name;
      }
      const color = target.boss ? "#ffcf7a" : "#f0d9a8";
      if (color !== prevTargetColor) {
        prevTargetColor = color;
        targetName.style.color = color;
      }
      const hint = target.locked ? "[TAB] Next · [ESC] Clear" : "[TAB] Lock";
      if (hint !== prevTargetHint) {
        prevTargetHint = hint;
        targetHint.textContent = hint;
      }
      const hpCeil = Math.ceil(target.hp);
      if (hpCeil !== prevTargetHp || target.maxHp !== prevTargetMaxHp) {
        prevTargetHp = hpCeil;
        prevTargetMaxHp = target.maxHp;
        const pct = Math.max(0, Math.min(100, (target.hp / Math.max(1, target.maxHp)) * 100));
        targetHpFill.style.width = `${pct.toFixed(1)}%`;
        targetHpText.textContent = `${hpCeil} / ${target.maxHp}`;
      }
    },
    setBannerText(text) {
      banner.textContent = text;
      banner.style.opacity = "1";
      if (bannerTimeout) clearTimeout(bannerTimeout);
      bannerTimeout = setTimeout(() => {
        banner.style.opacity = "0";
      }, 2200);
    },
    flashScreen(kind) {
      const el = kind === "damage" ? flashDamage : flashHeal;
      el.style.opacity = "1";
      setTimeout(() => {
        el.style.opacity = "0";
      }, 180);
    },
  };
}
