// Title / Pause / Game Over / Victory overlays.
// Pure DOM - no three.js. Uses the generated portraits + banner.
import { CLASSES, type ClassDef, type ClassId } from "../rpg/classes";

export interface RunStats {
  floorsCleared: number;
  kills: number;
  gold: number;
  level: number;
  timeSec: number;
}

export type GraphicsQuality = "low" | "medium" | "high";

export interface TitleActions {
  onStart: (classId: ClassId) => void;
  onContinue?: () => void;
  onSave?: () => boolean;
  onResume: () => void;
  onQuitToTitle: () => void;
  initialQuality?: GraphicsQuality;
  onCycleQuality?: () => GraphicsQuality;
  onToggleFullscreen?: () => void;
}

const BASE_CSS = `
  .hc-overlay { position:fixed; inset:0; z-index:80; display:flex; align-items:center; justify-content:center; flex-direction:column; font-family:system-ui,sans-serif; color:#f4efe6; overflow-y:auto; box-sizing:border-box; padding:max(12px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom)) 12px; }
  .hc-hidden { display:none !important; }
  .hc-btn { pointer-events:auto; cursor:pointer; touch-action:manipulation; border:1px solid #6b5433; background:rgba(20,14,24,0.9); color:#f0d9a8; letter-spacing:0.14em; text-transform:uppercase; font-size:13px; padding:10px 22px; border-radius:6px; transition:all 0.15s ease; }
  .hc-btn:hover { background:rgba(60,40,30,0.95); border-color:#c79a4a; color:#ffe9b8; transform:translateY(-1px); }
`;

function ensureStyle(): void {
  if (document.getElementById("hc-overlay-style")) return;
  const style = document.createElement("style");
  style.id = "hc-overlay-style";
  style.textContent = BASE_CSS + `
    .hc-title-bg { position:absolute; inset:0; background:radial-gradient(ellipse at 50% 30%, #1a1424 0%, #0d0a14 70%, #070509 100%); }
    .hc-title-bg img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0.42; filter:saturate(0.9) brightness(0.85); }
    .hc-title-inner { position:relative; z-index:2; text-align:center; padding:12px 20px; max-width:960px; width:100%; box-sizing:border-box; }
    .hc-title { font-size:clamp(26px,4.5vw,52px); letter-spacing:0.26em; text-transform:uppercase; color:#f0d9a8; text-shadow:0 0 24px rgba(255,176,96,0.35), 0 4px 18px #000; margin:0 0 2px 0; font-weight:800; }
    .hc-chapter { font-size:13px; letter-spacing:0.34em; text-transform:uppercase; color:#e6b86a; margin:0 0 16px 0; font-weight:700; text-shadow:0 2px 10px rgba(0,0,0,0.85); }
    .hc-class-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:0 auto 12px auto; max-width:920px; }
    .hc-class-card { pointer-events:auto; cursor:pointer; background:rgba(18,12,22,0.92); border:1px solid #3a2c40; border-radius:10px; padding:10px 10px 11px 10px; text-align:center; transition:all 0.18s ease; display:flex; flex-direction:column; align-items:center; gap:5px; }
    .hc-class-card:hover { border-color:#c79a4a; background:rgba(34,22,30,0.96); transform:translateY(-4px); box-shadow:0 12px 30px rgba(0,0,0,0.5), 0 0 18px rgba(255,176,96,0.15); }
    .hc-portrait { width:72px; height:72px; border-radius:8px; border:1px solid #4a3a52; object-fit:cover; background:#221a2c; }
    .hc-class-name { font-size:13px; letter-spacing:0.12em; text-transform:uppercase; color:#f4efe6; font-weight:700; }
    .hc-class-tagline { font-size:9px; color:#b7a98c; letter-spacing:0.04em; min-height:22px; line-height:1.25; }
    .hc-stat-row { display:flex; justify-content:space-between; width:100%; font-size:10px; color:#c9bda8; padding:1px 2px; }
    .hc-stat-row b { color:#f0d9a8; font-weight:600; }
    .hc-weapon { font-size:10px; color:#9fe8ff; letter-spacing:0.04em; margin-top:2px; }
    .hc-pots { font-size:9px; color:#b8a888; letter-spacing:0.04em; }
    .hc-foot { font-size:11px; color:#8a7e6c; letter-spacing:0.18em; text-transform:uppercase; }
    .hc-pause { background:rgba(8,6,12,0.82); backdrop-filter:blur(3px); }
    .hc-pause-title { font-size:38px; letter-spacing:0.3em; text-transform:uppercase; color:#f0d9a8; text-shadow:0 0 20px rgba(255,176,96,0.3), 0 4px 16px #000; margin-bottom:18px; }
    .hc-pause-hint { font-size:12px; color:#b7a98c; letter-spacing:0.14em; text-transform:uppercase; margin-bottom:20px; }
    .hc-over { background:rgba(14,5,8,0.85); backdrop-filter:blur(3px); }
    .hc-over-title { font-size:clamp(30px,5vw,52px); letter-spacing:0.22em; text-transform:uppercase; margin-bottom:10px; }
    .hc-over-title.death { color:#ff8a70; text-shadow:0 0 26px rgba(255,90,60,0.4), 0 4px 18px #000; }
    .hc-over-title.victory { color:#ffe9b8; text-shadow:0 0 30px rgba(255,200,90,0.45), 0 4px 18px #000; }
    .hc-over-sub { font-size:13px; color:#c9bda8; letter-spacing:0.1em; text-transform:uppercase; margin-bottom:20px; }
    .hc-stats { display:flex; gap:26px; margin-bottom:26px; }
    .hc-stat { text-align:center; }
    .hc-stat-num { font-size:26px; font-weight:700; color:#f0d9a8; }
    .hc-stat-label { font-size:9px; letter-spacing:0.16em; text-transform:uppercase; color:#8a7e6c; margin-top:3px; }
    @media (max-width: 960px) {
      .hc-title-inner { padding:8px 8px; }
      .hc-title { font-size:clamp(22px,6.5vw,38px); letter-spacing:0.16em; }
      .hc-chapter { font-size:11px; letter-spacing:0.22em; margin-bottom:10px; }
      .hc-class-grid { grid-template-columns:repeat(2,1fr); gap:8px; max-width:440px; }
      .hc-class-card { padding:8px; gap:3px; }
      .hc-portrait { width:52px; height:52px; }
      .hc-stats { flex-wrap:wrap; justify-content:center; gap:14px; }
      .hc-over-sub { padding:0 12px; text-align:center; }
    }
    @media (max-height: 500px) {
      .hc-class-grid { grid-template-columns:repeat(4,1fr); max-width:96vw; gap:6px; }
      .hc-portrait { width:40px; height:40px; }
      .hc-title { font-size:22px; }
      .hc-chapter { margin-bottom:6px; }
      .hc-class-tagline { display:none; }
    }
  `;
  document.head.appendChild(style);
}

function statBar(label: string, value: number, max = 30): string {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return `<div class="hc-stat-row"><span>${label}</span><b>${value}</b></div>
    <div style="height:3px;background:#2a2230;border-radius:2px;overflow:hidden;margin:1px 0 4px 0;"><div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#c79a4a,#ffe9b8);"></div></div>`;
}

function statHtml(c: ClassDef): string {
  return `
    ${statBar("STR", c.stats.str)}
    ${statBar("INT", c.stats.int)}
    ${statBar("DEX", c.stats.dex)}
    ${statBar("VIT", c.stats.vit)}
  `;
}

export interface TitleScreen {
  root: HTMLDivElement;
  show(hasSave?: boolean): void;
  hide(): void;
  showPause(): void;
  hidePause(): void;
  showGameOver(): void;
  hideGameOver(): void;
  showVictory(stats: RunStats): void;
  hideVictory(): void;
  dispose(): void;
}

export function createTitleScreen(parent: HTMLElement, actions: TitleActions): TitleScreen {
  ensureStyle();

  const root = document.createElement("div");
  root.className = "hc-overlay";
  root.style.cssText = "z-index:80;";

  // ---- Title ----
  const title = document.createElement("div");
  title.className = "hc-title-bg";
  const bgImg = document.createElement("img");
  bgImg.src = "assets/ui/banner_title.png";
  bgImg.alt = "";
  bgImg.onerror = () => { bgImg.style.display = "none"; };
  title.appendChild(bgImg);
  root.appendChild(title);

  const inner = document.createElement("div");
  inner.className = "hc-title-inner";
  const h1 = document.createElement("h1");
  h1.className = "hc-title";
  h1.textContent = "Unsurveyed";
  const chapter = document.createElement("div");
  chapter.className = "hc-chapter";
  chapter.textContent = "The First Descent";
  const continueBtn = document.createElement("button");
  continueBtn.className = "hc-btn hc-hidden";
  continueBtn.style.cssText = "margin-bottom:12px;border-color:#5ef2c8;color:#c9fff0;";
  continueBtn.textContent = "Continue Saved Run";
  continueBtn.addEventListener("click", () => actions.onContinue?.());
  const grid = document.createElement("div");
  grid.className = "hc-class-grid";
  for (const c of CLASSES) {
    const card = document.createElement("div");
    card.className = "hc-class-card";
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.innerHTML = `
      <img class="hc-portrait" src="${c.portrait}" alt="${c.name}" onerror="this.style.display='none'" />
      <div class="hc-class-name">${c.name}</div>
      <div class="hc-class-tagline">${c.tagline}</div>
      ${statHtml(c)}
      <div class="hc-weapon">⚔ ${c.startingWeapon}</div>
      <div class="hc-pots">${c.skills.cleave.name} · ${c.skills.bolt.name}</div>
    `;
    const start = () => actions.onStart(c.id);
    card.addEventListener("click", start);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); start(); }
    });
    grid.appendChild(card);
  }
  const foot = document.createElement("div");
  foot.className = "hc-foot";
  foot.textContent = "Click a class to begin · Five floors await";
  const formatQuality = (q: GraphicsQuality) => `Graphics: ${q.charAt(0).toUpperCase()}${q.slice(1)}`;
  const initialQ: GraphicsQuality = actions.initialQuality ?? "medium";
  const titleGfxBtn = document.createElement("button");
  titleGfxBtn.className = "hc-btn";
  titleGfxBtn.style.cssText = "font-size:11px;padding:6px 14px;";
  titleGfxBtn.textContent = formatQuality(initialQ);
  const titleFsBtn = document.createElement("button");
  titleFsBtn.className = "hc-btn";
  titleFsBtn.style.cssText = "font-size:11px;padding:6px 14px;";
  titleFsBtn.textContent = "Fullscreen";
  const titleControlsRow = document.createElement("div");
  titleControlsRow.style.cssText = "display:flex;justify-content:center;gap:8px;margin-top:10px;flex-wrap:wrap;";
  titleControlsRow.append(titleGfxBtn, titleFsBtn);
  inner.appendChild(h1);
  inner.appendChild(chapter);
  inner.appendChild(continueBtn);
  inner.appendChild(grid);
  inner.appendChild(foot);
  inner.appendChild(titleControlsRow);
  root.appendChild(inner);

  // ---- Pause ----
  const pause = document.createElement("div");
  pause.className = "hc-overlay hc-pause hc-hidden";
  pause.innerHTML = `
    <div class="hc-pause-title">Paused</div>
    <div class="hc-pause-hint">Esc to resume</div>
    <div class="hc-save-msg" style="min-height:18px;font-size:12px;color:#7dffb0;margin-bottom:10px;letter-spacing:0.1em;"></div>
    <div style="display:flex;flex-direction:column;gap:10px;min-width:220px;">
      <button class="hc-btn" data-act="resume">Resume</button>
      <button class="hc-btn" data-act="save">Save Run</button>
      <button class="hc-btn" data-act="gfx">${formatQuality(initialQ)}</button>
      <button class="hc-btn" data-act="fs">Fullscreen</button>
      <button class="hc-btn" data-act="quit">Character Select</button>
    </div>
  `;
  const saveMsgEl = pause.querySelector<HTMLElement>(".hc-save-msg")!;
  const pauseGfxBtn = pause.querySelector<HTMLElement>('[data-act="gfx"]')!;
  const pauseFsBtn = pause.querySelector<HTMLElement>('[data-act="fs"]')!;
  const handleCycleQuality = () => {
    const next = actions.onCycleQuality?.();
    if (next) {
      const label = formatQuality(next);
      titleGfxBtn.textContent = label;
      pauseGfxBtn.textContent = label;
    }
  };
  titleGfxBtn.addEventListener("click", handleCycleQuality);
  pauseGfxBtn.addEventListener("click", handleCycleQuality);
  titleFsBtn.addEventListener("click", () => actions.onToggleFullscreen?.());
  pauseFsBtn.addEventListener("click", () => actions.onToggleFullscreen?.());
  const syncFsLabels = () => {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const label = doc.fullscreenElement || doc.webkitFullscreenElement ? "Exit Fullscreen" : "Fullscreen";
    titleFsBtn.textContent = label;
    pauseFsBtn.textContent = label;
  };
  document.addEventListener("fullscreenchange", syncFsLabels);
  document.addEventListener("webkitfullscreenchange", syncFsLabels);
  syncFsLabels();
  pause.querySelector('[data-act="resume"]')!.addEventListener("click", () => actions.onResume());
  pause.querySelector('[data-act="save"]')!.addEventListener("click", () => {
    const ok = actions.onSave?.() ?? false;
    saveMsgEl.textContent = ok ? "Run saved locally!" : "Could not save run";
  });
  pause.querySelector('[data-act="quit"]')!.addEventListener("click", () => actions.onQuitToTitle());
  root.appendChild(pause);

  // ---- Game over ----
  const over = document.createElement("div");
  over.className = "hc-overlay hc-over hc-hidden";
  over.innerHTML = `
    <div class="hc-over-title death">The crypt claims you…</div>
    <div class="hc-over-sub">Your torch fades into the abyss</div>
    <button class="hc-btn" data-act="retry">Return to Character Select</button>
  `;
  over.querySelector('[data-act="retry"]')!.addEventListener("click", () => actions.onQuitToTitle());
  root.appendChild(over);

  // ---- Victory ----
  const victory = document.createElement("div");
  victory.className = "hc-overlay hc-over hc-hidden";
  victory.innerHTML = `
    <div class="hc-over-title victory">The Deep Seal Holds</div>
    <div class="hc-over-sub">You conquered the uncharted depths — Lanternhearth endures!</div>
    <div class="hc-stats">
      <div class="hc-stat"><div class="hc-stat-num" data-stat="floors">0</div><div class="hc-stat-label">Floors Cleared</div></div>
      <div class="hc-stat"><div class="hc-stat-num" data-stat="kills">0</div><div class="hc-stat-label">Enemies Slain</div></div>
      <div class="hc-stat"><div class="hc-stat-num" data-stat="gold">0</div><div class="hc-stat-label">Gold</div></div>
      <div class="hc-stat"><div class="hc-stat-num" data-stat="level">1</div><div class="hc-stat-label">Level</div></div>
      <div class="hc-stat"><div class="hc-stat-num" data-stat="time">0:00</div><div class="hc-stat-label">Time</div></div>
    </div>
    <button class="hc-btn" data-act="again">Play Again</button>
  `;
  victory.querySelector('[data-act="again"]')!.addEventListener("click", () => actions.onQuitToTitle());
  root.appendChild(victory);

  function fmtTime(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  parent.appendChild(root);

  return {
    root,
    show(hasSave = false) {
      root.classList.remove("hc-hidden");
      title.classList.remove("hc-hidden");
      inner.classList.remove("hc-hidden");
      continueBtn.classList.toggle("hc-hidden", !hasSave);
      pause.classList.add("hc-hidden");
      over.classList.add("hc-hidden");
      victory.classList.add("hc-hidden");
    },
    hide() {
      root.classList.add("hc-hidden");
    },
    showPause() {
      saveMsgEl.textContent = "";
      root.classList.remove("hc-hidden");
      title.classList.add("hc-hidden");
      inner.classList.add("hc-hidden");
      pause.classList.remove("hc-hidden");
      over.classList.add("hc-hidden");
      victory.classList.add("hc-hidden");
    },
    hidePause() {
      pause.classList.add("hc-hidden");
      root.classList.add("hc-hidden");
    },
    showGameOver() {
      root.classList.remove("hc-hidden");
      title.classList.add("hc-hidden");
      inner.classList.add("hc-hidden");
      over.classList.remove("hc-hidden");
      pause.classList.add("hc-hidden");
      victory.classList.add("hc-hidden");
    },
    hideGameOver() {
      over.classList.add("hc-hidden");
    },
    showVictory(stats: RunStats) {
      victory.querySelector('[data-stat="floors"]')!.textContent = String(stats.floorsCleared);
      victory.querySelector('[data-stat="kills"]')!.textContent = String(stats.kills);
      victory.querySelector('[data-stat="gold"]')!.textContent = String(stats.gold);
      victory.querySelector('[data-stat="level"]')!.textContent = String(stats.level);
      victory.querySelector('[data-stat="time"]')!.textContent = fmtTime(stats.timeSec);
      root.classList.remove("hc-hidden");
      title.classList.add("hc-hidden");
      inner.classList.add("hc-hidden");
      victory.classList.remove("hc-hidden");
      pause.classList.add("hc-hidden");
      over.classList.add("hc-hidden");
    },
    hideVictory() {
      victory.classList.add("hc-hidden");
    },
    dispose() {
      document.removeEventListener("fullscreenchange", syncFsLabels);
      document.removeEventListener("webkitfullscreenchange", syncFsLabels);
      root.remove();
    },
  };
}
