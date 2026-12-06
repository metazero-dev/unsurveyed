// Compact top-right Quest & Floor Objective tracker (below the minimap).
import { completedQuestCount, type FloorProgression } from "../rpg/quests";

export interface QuestTracker {
  update(prog: FloorProgression | null, bossDefeated: boolean): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export function createQuestTracker(parent: HTMLElement): QuestTracker {
  if (!document.getElementById("hc-quests-responsive")) {
    const style = document.createElement("style");
    style.id = "hc-quests-responsive";
    style.textContent = `
      @media (max-width: 960px), (pointer: coarse) {
        #hud-quests {
          top: calc(max(8px, env(safe-area-inset-top)) + 102px) !important;
          right: max(8px, env(safe-area-inset-right)) !important;
          width: min(210px, 60vw) !important;
          padding: 6px 8px !important;
          z-index: 62 !important;
        }
        #hud-quests:not(.hc-mobile-open) {
          display: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  const el = document.createElement("div");
  el.id = "hud-quests";
  el.style.cssText =
    "position:fixed;top:220px;right:14px;width:214px;background:rgba(12,10,18,0.82);border:1px solid rgba(138,108,62,0.45);border-radius:8px;padding:8px 10px;font-family:system-ui,sans-serif;color:#f4efe6;pointer-events:none;z-index:44;display:none;box-shadow:0 4px 16px rgba(0,0,0,0.45);";
  parent.appendChild(el);

  let lastHtml = "";

  return {
    setVisible(visible) {
      el.style.display = visible ? "block" : "none";
    },
    update(prog, bossDefeated) {
      if (!prog) return;
      const lines: string[] = [];

      // Floor Descent Trial
      if (prog.bossFloor) {
        const done = bossDefeated;
        lines.push(
          `<div style="font-size:11px;color:${done ? "#7ef09c" : "#ffd27a"};font-weight:700;">${done ? "✓" : "◆"} ${done ? "Descent Unlocked!" : "Slay the Floor Boss"}</div>`
        );
      } else {
        const kDone = prog.killsDone >= prog.killsRequired;
        const gDone = prog.guardianSlain;
        const qDone = completedQuestCount(prog) >= 1;
        lines.push(
          `<div style="font-size:11px;color:${kDone ? "#7ef09c" : "#e8dcc6"};">${kDone ? "✓" : "•"} Cull Monsters: <b>${Math.min(prog.killsDone, prog.killsRequired)}/${prog.killsRequired}</b></div>`
        );
        lines.push(
          `<div style="font-size:11px;color:${qDone ? "#7ef09c" : "#9ec9ff"};">${qDone ? "✓" : "•"} Finish 1 Quest/Bounty: <b>${Math.min(1, completedQuestCount(prog))}/1</b></div>`
        );
        lines.push(
          `<div style="font-size:11px;color:${gDone ? "#7ef09c" : "#ffd27a"};">${gDone ? "✓" : "•"} Slay Floor Guardian</div>`
        );
      }

      // Active / Completed Quests & Bounties
      for (const q of Object.values(prog.quests)) {
        if (q.status === "available" || q.status === "claimed") continue;
        if (q.status === "completed") {
          lines.push(
            `<div style="font-size:11px;color:#7ef09c;margin-top:4px;font-weight:700;">★ ${q.title} - Return!</div>`
          );
        } else {
          lines.push(
            `<div style="font-size:11px;color:#9ec9ff;margin-top:4px;">▸ ${q.title}: <b>${q.progress}/${q.goal}</b></div>`
          );
        }
      }

      const html = `
        <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#d6b26e;text-transform:uppercase;margin-bottom:4px;border-bottom:1px solid rgba(138,108,62,0.3);padding-bottom:3px;">Floor ${prog.floorId} Objectives</div>
        ${lines.join("")}
        <div style="margin-top:6px;padding-top:4px;border-top:1px solid rgba(138,108,62,0.25);font-size:10px;color:#9d9282;">[T] Recall · [K] Skills · [M] Map</div>
      `;
      if (html !== lastHtml) {
        lastHtml = html;
        el.innerHTML = html;
      }
    },
    dispose() {
      el.remove();
    },
  };
}
